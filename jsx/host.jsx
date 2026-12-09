/* Premiere Pro side (ExtendScript). Every function returns a JSON string:
   {ok:true, ...} or {ok:false, error:"..."}. Called from the panel via evalScript. */

var TICKS = 254016000000;

function _json(o) {
  // ExtendScript has no JSON in older hosts; tiny serialiser for our flat objects.
  function enc(v) {
    if (v === null || v === undefined) return "null";
    var t = typeof v;
    if (t === "number") return isFinite(v) ? String(v) : "null";
    if (t === "boolean") return v ? "true" : "false";
    if (t === "string") return '"' + v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t") + '"';
    if (v instanceof Array) { var a = []; for (var i = 0; i < v.length; i++) a.push(enc(v[i])); return "[" + a.join(",") + "]"; }
    var p = []; for (var k in v) if (v.hasOwnProperty(k)) p.push(enc(k) + ":" + enc(v[k])); return "{" + p.join(",") + "}";
  }
  return enc(o);
}
function _ok(o) { o = o || {}; o.ok = true; return _json(o); }
function _err(e) { return _json({ ok: false, error: String(e && e.message ? e.message : e) }); }
function _sec(time) { return parseFloat(time.seconds); }
function _seq() {
  var s = app.project.activeSequence;
  if (!s) throw new Error("Open a sequence first.");
  return s;
}

/* What the panel needs to show: tracks, in/out, selection, playhead. */
function ssInfo() {
  try {
    var s = _seq(), tracks = [], i;
    for (i = 0; i < s.audioTracks.numTracks; i++) {
      var t = s.audioTracks[i];
      tracks.push({ index: i, name: t.name || ("A" + (i + 1)), clips: t.clips.numItems, muted: !!t.isMuted() });
    }
    var sel = _selection(s);
    return _ok({
      name: s.name,
      tracks: tracks,
      videoTracks: s.videoTracks.numTracks,
      inPoint: _sec(s.getInPointAsTime()),
      outPoint: _sec(s.getOutPointAsTime()),
      end: s.end ? parseFloat(s.end) / TICKS : _sec(s.getOutPointAsTime()),
      playhead: _sec(s.getPlayerPosition()),
      selection: sel
    });
  } catch (e) { return _err(e); }
}

function _selection(s) {
  var sel = s.getSelection(), start = null, end = null, n = 0;
  if (!sel) return null;
  for (var i = 0; i < sel.length; i++) {
    var c = sel[i];
    if (!c || !c.start) continue;
    var a = _sec(c.start), b = _sec(c.end);
    if (start === null || a < start) start = a;
    if (end === null || b > end) end = b;
    n++;
  }
  return n ? { start: start, end: end, count: n } : null;
}

/* Export audio to a WAV.
   range: "all" | "inout" | "clip";  track: -1 for the full mix, else the track index to keep (others muted). */
function ssExportAudio(outPath, presetPath, range, track) {
  var s, saved = [], savedIn = null, savedOut = null, offset = 0, i;
  try {
    s = _seq();
    var preset = new File(presetPath);
    if (!preset.exists) throw new Error("Audio export preset not found: " + presetPath);

    var work = 0; // 0 entire sequence, 1 in to out
    if (range === "clip") {
      var sel = _selection(s);
      if (!sel) throw new Error("Select a clip on the timeline first.");
      savedIn = s.getInPointAsTime(); savedOut = s.getOutPointAsTime();
      s.setInPoint(sel.start); s.setOutPoint(sel.end);
      offset = sel.start; work = 1;
    } else if (range === "inout") {
      offset = _sec(s.getInPointAsTime()); work = 1;
    }

    if (track >= 0) {
      for (i = 0; i < s.audioTracks.numTracks; i++) {
        var t = s.audioTracks[i];
        saved.push(t.isMuted());
        t.setMute(i === track ? 0 : 1);
      }
    }

    var f = new File(outPath);
    if (f.exists) f.remove();
    var ok = s.exportAsMediaDirect(outPath, presetPath, work);
    if (!new File(outPath).exists) throw new Error("Premiere did not write the audio file" + (ok ? " (" + ok + ")" : "") + ".");
    return _ok({ path: outPath, offset: offset });
  } catch (e) {
    return _err(e);
  } finally {
    try {
      if (s && saved.length) for (i = 0; i < saved.length; i++) s.audioTracks[i].setMute(saved[i] ? 1 : 0);
      if (s && savedIn) { s.setInPoint(savedIn.seconds); s.setOutPoint(savedOut.seconds); }
    } catch (e2) {}
  }
}

function _bin(name) {
  var root = app.project.rootItem;
  for (var i = 0; i < root.children.numItems; i++) {
    var c = root.children[i];
    if (c.type === ProjectItemType.BIN && c.name === name) return c;
  }
  return root.createBin(name);
}

function _importOne(path) {
  var bin = _bin("Sinhala Subtitles");
  var name = new File(path).displayName;
  app.project.importFiles([path], true, bin, false);
  for (var i = bin.children.numItems - 1; i >= 0; i--) {
    var c = bin.children[i];
    if (c.name === name || c.name === name.replace(/\.[^.]+$/, "")) return c;
  }
  throw new Error("Premiere imported the file but it could not be found in the bin.");
}

/* Import an SRT (times already relative to the sequence start) as a caption track. */
function ssAddCaptions(srtPath) {
  try {
    var s = _seq();
    var item = _importOne(srtPath);
    var fmt = (typeof Sequence !== "undefined" && Sequence.CAPTION_FORMAT_SUBTITLE !== undefined) ? Sequence.CAPTION_FORMAT_SUBTITLE : 0;
    var r = s.createCaptionTrack(item, 0, fmt);
    if (r === false) throw new Error("Premiere refused to create the caption track.");
    return _ok({});
  } catch (e) { return _err(e); }
}

/* Place a media file (TTS wav, rendered overlay) on a track at a time. kind: "audio" | "video". */
function ssPlaceMedia(path, kind, trackIndex, atSec) {
  try {
    var s = _seq();
    var item = _importOne(path);
    var tracks = kind === "video" ? s.videoTracks : s.audioTracks;
    if (trackIndex < 0 || trackIndex >= tracks.numTracks) throw new Error("That track does not exist in this sequence.");
    tracks[trackIndex].overwriteClip(item, atSec);
    return _ok({});
  } catch (e) { return _err(e); }
}

function ssSetPlayhead(sec) {
  try { _seq().setPlayerPosition(String(Math.round(sec * TICKS))); return _ok({}); } catch (e) { return _err(e); }
}

function ssGetPlayhead() {
  try { return _ok({ t: _sec(_seq().getPlayerPosition()) }); } catch (e) { return _err(e); }
}
