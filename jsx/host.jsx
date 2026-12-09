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
    var sel = _selection(s), vtracks = [];
    for (i = 0; i < s.videoTracks.numTracks; i++) vtracks.push({ index: i, name: s.videoTracks[i].name || ("V" + (i + 1)), clips: s.videoTracks[i].clips.numItems });
    var fps = 30;
    try { fps = TICKS / parseFloat(s.timebase); } catch (e) {}
    return _ok({
      width: s.frameSizeHorizontal, height: s.frameSizeVertical, fps: fps, vtracks: vtracks,
      name: s.name,
      tracks: tracks,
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

/* Still of the frame under the playhead, for the style preview background. */
function ssGrabFrame(outPathNoExt) {
  try {
    var s = _seq();
    app.enableQE();
    var q = qe.project.getActiveSequence();
    q.exportFramePNG(s.getPlayerPosition().getFormatted(s.getSettings().videoFrameRate, s.getSettings().videoDisplayFormat), outPathNoExt);
    var f = new File(outPathNoExt + ".png");
    if (!f.exists) f = new File(outPathNoExt);
    var waited = 0;
    while (!f.exists && waited < 5000) { $.sleep(100); waited += 100; f = new File(outPathNoExt + ".png"); }
    if (!f.exists) throw new Error("Premiere did not write the frame.");
    return _ok({ path: f.fsName });
  } catch (e) { return _err(e); }
}

/* Add one empty video track on top; returns its index. */
function ssAddVideoTrack() {
  try {
    var s = _seq(), n = s.videoTracks.numTracks;
    app.enableQE();
    qe.project.getActiveSequence().addTracks(1, n, 0);
    if (s.videoTracks.numTracks <= n) throw new Error("Premiere did not add the track.");
    return _ok({ index: s.videoTracks.numTracks - 1 });
  } catch (e) { return _err(e); }
}

/* Premiere's own playback, through the QE layer (no public call exists). */
function ssPlay(fromSec) {
  try {
    var s = _seq();
    s.setPlayerPosition(String(Math.round(fromSec * TICKS)));
    app.enableQE();
    qe.startPlayback();
    return _ok({});
  } catch (e) { return _err(e); }
}
function ssStop() {
  try { app.enableQE(); qe.stopPlayback(); return _ok({}); } catch (e) { return _err(e); }
}

/* Video clips in the sequence, top track first, with media and proxy paths, so the
   panel can play the real footage in sync. Times in seconds. */
function ssMedia() {
  try {
    var s = _seq(), out = [];
    for (var ti = s.videoTracks.numTracks - 1; ti >= 0; ti--) {
      var tr = s.videoTracks[ti];
      for (var ci = 0; ci < tr.clips.numItems; ci++) {
        var c = tr.clips[ci], pi = c.projectItem, media = "", proxy = "", speed = 1;
        if (!pi) continue;
        try { media = pi.getMediaPath(); } catch (e) {}
        try { if (pi.hasProxy()) proxy = pi.getProxyPath(); } catch (e) {}
        try { speed = c.getSpeed(); } catch (e) {}
        if (!media) continue; // titles, graphics, adjustment layers
        out.push({ track: ti, start: _sec(c.start), end: _sec(c.end), inPoint: _sec(c.inPoint), speed: speed, media: media, proxy: proxy, name: c.name });
      }
    }
    return _ok({ clips: out });
  } catch (e) { return _err(e); }
}

/* Export a range of the sequence (seconds) with a preset: the timeline proxy. */
function ssExportRange(outPath, presetPath, startSec, endSec) {
  var s, savedIn = null, savedOut = null;
  try {
    s = _seq();
    if (!new File(presetPath).exists) throw new Error("Preset not found: " + presetPath);
    savedIn = s.getInPointAsTime(); savedOut = s.getOutPointAsTime();
    s.setInPoint(startSec); s.setOutPoint(endSec);
    var f = new File(outPath); if (f.exists) f.remove();
    var r = s.exportAsMediaDirect(outPath, presetPath, 1);
    if (!new File(outPath).exists) throw new Error("Premiere did not write the preview" + (r ? " (" + r + ")" : "") + ".");
    return _ok({ path: outPath });
  } catch (e) {
    return _err(e);
  } finally {
    try { if (s && savedIn) { s.setInPoint(savedIn.seconds); s.setOutPoint(savedOut.seconds); } } catch (e2) {}
  }
}
