/* Live preview on the Subtitles tab: plays a proxy of the transcribed part of the
   timeline inside the panel, with the caption drawn on top in the Style tab's look.

   The proxy is the timeline itself: Premiere exports the same range the audio came
   from (every cut, track and effect) with its own H.264 "Match Source - Medium
   bitrate" preset, then ffmpeg re-encodes it with a keyframe every half second so
   scrubbing is instant. Proxy time 0 is the range start, so time maps one to one. */
(function () {
  "use strict";
  var nreq = typeof cep_node !== "undefined" ? cep_node.require : require;
  var path = nreq("path"), fs = nreq("fs"), cp = nreq("child_process");
  var $ = function (id) { return document.getElementById(id); };
  var App = window.SSApp, St = window.SSStyle;
  var video = $("liveVideo"), cv = $("live"), ctx = cv.getContext("2d");
  var ready = false, building = false;

  /* ---------------- proxy ---------------- */
  function tool(name) {
    var c = ["/opt/homebrew/bin/" + name, "/usr/local/bin/" + name, "/usr/bin/" + name];
    for (var i = 0; i < c.length; i++) if (fs.existsSync(c[i])) return c[i];
    return "";
  }
  function h264Preset() {
    var wav = $("presetPath").value || "";
    var app = wav.indexOf(".app/") > 0 ? wav.slice(0, wav.indexOf(".app/") + 5) : "";
    var c = path.join(app, "Contents/MediaIO/systempresets/4E49434B_48323634/01 - Match Source - Medium bitrate.epr");
    return app && fs.existsSync(c) ? c : "";
  }

  function buildProxy() {
    var S = App.state();
    if (building || !S.segs.length || !App.info()) return;
    var preset = h264Preset();
    if (!preset) { tag("Premiere's H.264 preset was not found, so there is no video preview."); return; }
    var ff = tool("ffmpeg");
    building = true; ready = false;
    var start = S.offset, end = S.offset + App.dur();
    var raw = path.join(App.tmp, "timeline-" + Date.now() + ".mp4");
    var out = raw.replace(/\.mp4$/, "-scrub.mp4");
    tag("Exporting a preview of this part of the timeline…");
    $("proxyBtn").disabled = true;
    App.host("ssExportRange", [raw, preset, start, end]).then(function () {
      if (!ff) return raw; // no ffmpeg: use Premiere's file as it is
      tag("Making the preview quick to scrub…");
      return new Promise(function (resolve) {
        var p = cp.spawn(ff, ["-hide_banner", "-loglevel", "error", "-y", "-i", raw, "-c:v", "h264_videotoolbox", "-b:v", "4000k", "-g", "15",
          "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", out]);
        p.on("close", function (code) {
          if (code === 0 && fs.existsSync(out)) { try { fs.unlinkSync(raw); } catch (e) {} resolve(out); }
          else resolve(raw);
        });
        p.on("error", function () { resolve(raw); });
      });
    }).then(function (file) {
      var old = S.preview;
      S.preview = { file: file, start: start, end: end, made: Date.now() };
      App.save();
      if (old && old.file && old.file !== file) { try { fs.unlinkSync(old.file); } catch (e) {} }
      load();
    }).catch(function (e) { tag("Preview failed: " + e.message); })
      .then(function () { building = false; $("proxyBtn").disabled = false; });
  }

  function load() {
    var S = App.state(), pv = S.preview;
    ready = false;
    if (!pv || !pv.file || !fs.existsSync(pv.file)) {
      video.removeAttribute("src"); video.load();
      tag(S.segs.length ? "No video preview yet. Press Make preview." : "");
      return;
    }
    video.src = "file://" + encodeURI(pv.file);
    video.addEventListener("loadedmetadata", function f() {
      video.removeEventListener("loadedmetadata", f);
      ready = true; tag(""); seekTo(App.cur());
    });
  }

  /* panel time t (seconds from the transcribed range start) -> proxy time */
  function proxyT(t) { var S = App.state(); return t + (S.offset - (S.preview ? S.preview.start : S.offset)); }
  function seekTo(t) {
    if (!ready) return;
    var pt = proxyT(t);
    if (pt < 0 || pt > video.duration) return;
    if (Math.abs(video.currentTime - pt) > 0.01) video.currentTime = pt;
  }

  /* ---------------- the player the editor drives ---------------- */
  var playingHere = false;
  App.setPlayer({
    ready: function () { return ready; },
    play: function (t) {
      var pt = proxyT(t);
      if (!ready || pt < 0 || pt >= video.duration) return false;
      playingHere = true; video.currentTime = pt;
      video.play().catch(function () { playingHere = false; });
      return true;
    },
    pause: function () { playingHere = false; video.pause(); },
    paused: function () { return !playingHere || video.ended; },
    seek: seekTo,
    time: function () { return video.currentTime - proxyT(0); }
  });
  video.addEventListener("ended", function () { playingHere = false; });

  /* ---------------- caption overlay ---------------- */
  function size() {
    var i = App.info(), W = (i && i.width) || 1920, H = (i && i.height) || 1080;
    var maxH = 340, wrapW = $("liveWrap").clientWidth || 380;
    var h = Math.min(maxH, wrapW * H / W), w = h * W / H;
    [video, cv].forEach(function (el) { el.style.width = w + "px"; el.style.height = h + "px"; });
    var scale = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(w * scale); cv.height = Math.round(h * scale);
    draw();
  }
  function draw() {
    if ($("editor").classList.contains("hidden")) return;
    var W = cv.width, H = cv.height, t = App.cur(), S = App.state();
    ctx.clearRect(0, 0, W, H);
    CapStyle.drawFrame(ctx, W, H, t, S.segs, St.style(), { fam: St.fam(), fm: St.fm(), clear: false });
    if (!busyTag) $("liveTag").textContent = fmt(S.offset + t);
  }
  var busyTag = "";
  function tag(msg) { busyTag = msg; $("liveTag").textContent = msg || fmt(App.state().offset + App.cur()); }
  function fmt(s) { s = Math.max(0, s); var m = Math.floor(s / 60), r = s - m * 60; return m + ":" + (r < 10 ? "0" : "") + r.toFixed(2); }

  /* ---------------- follow Premiere's playhead when idle ---------------- */
  var lastHost = null;
  setInterval(function () {
    if (!$("followPlay").checked || App.busy() || !App.info() || document.hidden) return;
    if ($("editor").classList.contains("hidden")) return;
    App.host("ssGetPlayhead").then(function (r) {
      if (App.busy()) return;
      if (lastHost !== null && Math.abs(r.t - lastHost) < 0.001) return;
      lastHost = r.t;
      var t = r.t - App.state().offset;
      if (t < -0.05 || t > App.dur() + 0.05) return;
      if (Math.abs(t - App.cur()) > 0.02) App.follow(t);
    }).catch(function () {});
  }, 250);

  $("proxyBtn").onclick = buildProxy;
  App.onTime(function (t) { draw(); if (!App.playing()) seekTo(t); });
  App.onEdit(draw);
  App.onTranscribed(function () { buildProxy(); });
  App.onRestored(function () { size(); load(); });
  App.onInfo(function () { size(); });
  St.onChange(draw);
  window.addEventListener("resize", size);
  size();
})();
