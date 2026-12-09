/* Style tab: presets, font, look, karaoke, animation, placement, live preview,
   and the ProRes 4444 overlay render. */
(function () {
  "use strict";
  var nreq = typeof cep_node !== "undefined" ? cep_node.require : require;
  var fs = nreq("fs"), path = nreq("path"), os = nreq("os"), cp = nreq("child_process");
  var $ = function (id) { return document.getElementById(id); };
  var App = window.SSApp;
  var LS = "sinhalaSubs.";

  /* ---------------- style state ---------------- */
  var style = CapStyle.merged(JSON.parse(localStorage.getItem(LS + "style") || "{}"));
  var fam = "sans-serif";
  function saveStyle() { localStorage.setItem(LS + "style", JSON.stringify(style)); }
  function userPresets() { try { return JSON.parse(localStorage.getItem(LS + "presets") || "{}"); } catch (e) { return {}; } }

  var KEYS = ["size", "lineGap", "maxWidth", "maxLines", "align", "bold", "color", "outlineColor", "outline", "shadowColor", "shadow", "shadowY",
    "bg", "bgColor", "bgOpacity", "bgPad", "bgRadius", "karaoke", "hlColor", "dimColor", "dimOpacity", "hlScale", "hlBox",
    "animIn", "inMs", "animOut", "outMs", "anchor", "y", "x"];
  var NUM = { size: 1, lineGap: 1, maxWidth: 1, maxLines: 1, outline: 1, shadow: 1, shadowY: 1, bgOpacity: 1, bgPad: 1, bgRadius: 1, dimOpacity: 1, hlScale: 1, inMs: 1, outMs: 1, y: 1, x: 1 };

  function toControls() {
    KEYS.forEach(function (k) {
      var el = $("st-" + k); if (!el) return;
      if (el.type === "checkbox") el.checked = !!style[k]; else el.value = style[k];
    });
  }
  KEYS.forEach(function (k) {
    var el = $("st-" + k); if (!el) return;
    el.addEventListener("input", function () {
      style[k] = el.type === "checkbox" ? el.checked : (NUM[k] ? parseFloat(el.value) : el.value);
      saveStyle(); draw();
    });
  });

  /* ---------------- presets ---------------- */
  function fillPresets(selected) {
    var html = '<option value="">Choose…</option><optgroup label="Built in">';
    Object.keys(CapStyle.PRESETS).forEach(function (n) { html += '<option value="b:' + n + '">' + n + "</option>"; });
    html += "</optgroup>";
    var u = userPresets(), names = Object.keys(u);
    if (names.length) {
      html += '<optgroup label="Saved">';
      names.forEach(function (n) { html += '<option value="u:' + esc(n) + '">' + esc(n) + "</option>"; });
      html += "</optgroup>";
    }
    $("stPreset").innerHTML = html;
    if (selected) $("stPreset").value = selected;
  }
  $("stPreset").addEventListener("change", function () {
    var v = this.value; if (!v) return;
    var keepFont = { font: style.font, fontLabel: style.fontLabel };
    var p = v.slice(0, 2) === "b:" ? CapStyle.PRESETS[v.slice(2)] : userPresets()[v.slice(2)];
    style = CapStyle.merged(p);
    if (!p.font) { style.font = keepFont.font; style.fontLabel = keepFont.fontLabel; }
    saveStyle(); toControls(); applyFont(style.font).then(draw);
    $("stPresetName").value = v.slice(0, 2) === "u:" ? v.slice(2) : "";
  });
  $("stPresetSave").onclick = function () {
    var n = $("stPresetName").value.trim(); if (!n) { $("stPresetName").focus(); return; }
    var u = userPresets(); u[n] = JSON.parse(JSON.stringify(style)); localStorage.setItem(LS + "presets", JSON.stringify(u));
    fillPresets("u:" + n);
  };
  $("stPresetDel").onclick = function () {
    var v = $("stPreset").value; if (v.slice(0, 2) !== "u:") return;
    var u = userPresets(); delete u[v.slice(2)]; localStorage.setItem(LS + "presets", JSON.stringify(u)); fillPresets();
  };

  /* ---------------- fonts ---------------- */
  var fonts = [];
  function fillFonts() {
    fonts = CapStyle.listFonts($("stFontAll").checked);
    var html = "", groups = [["Unicode: UN fonts", function (f) { return f.un; }], ["Unicode: other Sinhala", function (f) { return !f.un && !f.fm; }], ["FM (text is converted to FM)", function (f) { return f.fm; }]];
    groups.forEach(function (g) {
      var list = fonts.filter(g[1]); if (!list.length) return;
      html += '<optgroup label="' + g[0] + '">';
      list.forEach(function (f) { html += '<option value="' + esc(f.file) + '">' + esc(f.label) + "</option>"; });
      html += "</optgroup>";
    });
    $("stFont").innerHTML = html;
    if (!style.font || !fonts.some(function (f) { return f.file === style.font; })) {
      var pick = fonts.filter(function (f) { return /UN-Abhaya-bold/i.test(f.label); })[0] || fonts.filter(function (f) { return f.un; })[0] || fonts[0];
      if (pick) { style.font = pick.file; style.fontLabel = pick.label; }
    }
    $("stFont").value = style.font;
  }
  function applyFont(file) {
    var f = fonts.filter(function (x) { return x.file === file; })[0];
    if (!f) return Promise.resolve();
    return CapStyle.loadFont(file).then(function (name) {
      fam = name; style.font = file; style.fontLabel = f.label; saveStyle();
      var note = "";
      if (f.fm) note = "FM font: the captions are converted to FM Abhaya encoding when drawn.";
      else if (!CapStyle.hasSinhala(name)) note = "This font has no Sinhala Unicode letters, so Sinhala falls back to another font. Pick a UN font, or an FM font.";
      $("stFontNote").textContent = note;
    }).catch(function (e) { $("stFontNote").textContent = "Could not load that font: " + e.message; });
  }
  $("stFont").addEventListener("change", function () { applyFont(this.value).then(draw); });
  $("stFontAll").addEventListener("change", function () { fillFonts(); applyFont(style.font).then(draw); });
  function isFMFont() { return CapStyle.isFM(style.fontLabel || ""); }

  /* ---------------- preview ---------------- */
  var pv = $("pv"), pctx = pv.getContext("2d"), bgImg = null, bgMode = "checker";
  function frameSize() { var i = App.info(); return { W: (i && i.width) || 1920, H: (i && i.height) || 1080 }; }
  function sizePreview() {
    var fsz = frameSize(), cssW = pv.clientWidth || 380, scale = Math.min(1, 900 / fsz.W);
    pv.width = Math.round(fsz.W * scale); pv.height = Math.round(fsz.H * scale);
    pv.style.height = Math.round(cssW * fsz.H / fsz.W) + "px";
    var tall = fsz.H > fsz.W; pv.style.maxWidth = tall ? "60%" : "100%"; pv.style.margin = tall ? "0 auto" : "0";
    if (tall) pv.style.height = Math.round(Math.min(cssW * 0.6, cssW) * fsz.H / fsz.W) + "px";
  }
  function previewSeg(t) {
    var segs = App.state().segs;
    for (var i = 0; i < segs.length; i++) if (t >= segs[i].start && t < segs[i].end) return i;
    return -1;
  }
  var pvTime = null;
  var draw = function () {
    if (!$("tab-style").classList.contains("on")) return;
    var W = pv.width, H = pv.height, segs = App.state().segs;
    pctx.clearRect(0, 0, W, H);
    if (bgMode === "frame" && bgImg) pctx.drawImage(bgImg, 0, 0, W, H);
    else if (bgMode === "dark") { pctx.fillStyle = "#202020"; pctx.fillRect(0, 0, W, H); }
    else { var c = Math.max(8, Math.round(W / 40)); for (var y = 0; y < H; y += c) for (var x = 0; x < W; x += c) { pctx.fillStyle = ((x + y) / c) % 2 ? "#2a2a2a" : "#1d1d1d"; pctx.fillRect(x, y, c, c); } }
    // safe-title guide
    pctx.strokeStyle = "rgba(255,255,255,.15)"; pctx.setLineDash([4, 4]); pctx.strokeRect(W * 0.05, H * 0.05, W * 0.9, H * 0.9); pctx.setLineDash([]);
    var t = pvTime != null ? pvTime : App.cur();
    var segsToUse = segs;
    if (!segs.length || previewSeg(t) < 0) {
      // nothing under the playhead: show the nearest line, held mid-way, so styling is never blind
      var sample = segs.length ? nearest(t) : { start: 0, end: 3, text: "සිංහල උපසිරැසි මෙතන පෙනේවි" };
      segsToUse = [sample]; t = sample.start + Math.min(1.2, (sample.end - sample.start) * 0.6);
    }
    CapStyle.drawFrame(pctx, W, H, t, segsToUse, style, { fam: fam, fm: isFMFont(), clear: false });
  };

  function nearest(t) {
    var segs = App.state().segs, best = segs[0], d = Infinity;
    segs.forEach(function (s) { var dd = Math.min(Math.abs(s.start - t), Math.abs(s.end - t)); if (dd < d) { d = dd; best = s; } });
    return best;
  }
  App.onTime(function () { if (!dragPos) draw(); });
  App.onEdit(draw);
  App.onInfo(function (info) {
    sizePreview(); draw();
    var html = '<option value="new">New video track on top</option>';
    (info.vtracks || []).slice().reverse().forEach(function (v) { html += '<option value="' + v.index + '">' + esc(v.name) + (v.clips ? " (has clips)" : "") + "</option>"; });
    $("rnTrack").innerHTML = html;
  });
  window.addEventListener("resize", function () { sizePreview(); draw(); });
  document.querySelector('.tabs button[data-tab="style"]').addEventListener("click", function () { setTimeout(function () { sizePreview(); draw(); }, 0); });

  $("pvBg").onclick = function () {
    bgMode = bgMode === "checker" ? "dark" : bgMode === "dark" && bgImg ? "frame" : "checker";
    this.textContent = "Background: " + (bgMode === "frame" ? "sequence frame" : bgMode);
    draw();
  };
  $("pvGrab").onclick = function () {
    var out = path.join(App.tmp, "frame-" + Date.now());
    App.host("ssGrabFrame", [out]).then(function (r) {
      var img = new Image();
      img.onload = function () { bgImg = img; bgMode = "frame"; $("pvBg").textContent = "Background: sequence frame"; draw(); };
      img.src = "file://" + encodeURI(r.path) + "?" + Date.now();
    }).catch(function (e) { $("pvHint").textContent = e.message; });
  };
  var pvRaf = null;
  $("pvPlay").onclick = function () {
    App.togglePlay();
    var btn = this;
    function loop() { if (!App.playing()) { btn.textContent = "▶ Preview"; pvRaf = null; return; } btn.textContent = "❚❚ Pause"; draw(); pvRaf = requestAnimationFrame(loop); }
    if (!pvRaf) pvRaf = requestAnimationFrame(loop);
  };

  /* drag to place */
  var dragPos = null;
  pv.addEventListener("pointerdown", function (ev) {
    var r = pv.getBoundingClientRect(), segs = App.state().segs;
    var i = previewSeg(App.cur()); if (i < 0 && segs.length) i = segs.indexOf(nearest(App.cur()));
    var lineOnly = $("pvLineOnly").checked && i >= 0;
    var base = lineOnly && segs[i].pos ? segs[i].pos : { x: style.x, y: style.y, anchor: style.anchor };
    dragPos = { sx: ev.clientX, sy: ev.clientY, x0: base.x, y0: base.y, anchor: base.anchor, rw: r.width, rh: r.height, i: i, lineOnly: lineOnly, before: JSON.stringify(segs) };
    pv.setPointerCapture(ev.pointerId);
  });
  pv.addEventListener("pointermove", function (ev) {
    if (!dragPos) return;
    var dx = (ev.clientX - dragPos.sx) / dragPos.rw, dy = (ev.clientY - dragPos.sy) / dragPos.rh;
    var nx = Math.min(1, Math.max(0, dragPos.x0 + dx));
    var ny = dragPos.anchor === "bottom" ? dragPos.y0 - dy : dragPos.y0 + dy; // bottom anchor counts up from the bottom edge
    ny = Math.round(ny * 200) / 200;
    if (Math.abs(nx - 0.5) < 0.012) nx = 0.5; // snap to centre
    if (dragPos.lineOnly) App.state().segs[dragPos.i].pos = { x: nx, y: ny, anchor: dragPos.anchor };
    else { style.x = nx; style.y = ny; toControls(); }
    draw();
  });
  pv.addEventListener("pointerup", function () {
    if (!dragPos) return;
    if (dragPos.lineOnly) { App.pushHistory(); App.changed(); } else saveStyle();
    dragPos = null;
  });
  $("pvResetPos").onclick = function () {
    var segs = App.state().segs, i = previewSeg(App.cur());
    if (i >= 0 && segs[i].pos) { App.pushHistory(); delete segs[i].pos; App.changed(); }
  };

  /* ---------------- render ---------------- */
  function ffmpegPath() {
    var c = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"];
    for (var i = 0; i < c.length; i++) if (fs.existsSync(c[i])) return c[i];
    return "";
  }
  function rate(fps) {
    var known = [[24000 / 1001, "24000/1001"], [30000 / 1001, "30000/1001"], [60000 / 1001, "60000/1001"]];
    for (var i = 0; i < known.length; i++) if (Math.abs(fps - known[i][0]) < 0.002) return known[i][1];
    return String(Math.round(fps * 1000) / 1000);
  }
  function rstat(msg, cls) { var el = $("rnStatus"); el.textContent = msg; el.className = "status grow" + (cls ? " " + cls : ""); }

  var job = null;
  $("rnCancel").onclick = function () { if (job) job.cancel = true; };
  $("rnGo").onclick = function () {
    var S = App.state(), info = App.info();
    if (!S.segs.length) { rstat("No lines to render yet.", "err"); return; }
    if (!info) { rstat("Open a sequence first.", "err"); return; }
    var ff = ffmpegPath(); if (!ff) { rstat("ffmpeg was not found (brew install ffmpeg).", "err"); return; }
    var W = info.width, H = info.height, fps = info.fps || 30;
    var t0 = Math.max(0, Math.floor(S.segs[0].start * fps) / fps), t1 = S.segs[S.segs.length - 1].end;
    var n = Math.ceil((t1 - t0) * fps) + 1;
    var dir = path.join(os.homedir(), "Movies", "Sinhala Subs");
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
    var out = path.join(dir, (info.name || "captions").replace(/[\/:*?"<>|]/g, "-") + " captions " + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-") + ".mov");

    var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    var ctx = cv.getContext("2d", { willReadFrequently: true });
    var blank = Buffer.alloc(W * H * 4);
    var args = ["-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", W + "x" + H, "-framerate", rate(fps), "-i", "-",
      "-c:v", "prores_ks", "-profile:v", "4", "-pix_fmt", "yuva444p10le", "-vendor", "apl0", "-alpha_bits", "16", out];
    var proc = cp.spawn(ff, args), errText = "";
    proc.stderr.on("data", function (d) { errText += d; });
    job = { cancel: false };
    $("rnGo").disabled = true; $("rnCancel").classList.remove("hidden"); $("rnProg").classList.remove("hidden");
    rstat("Rendering " + n + " frames at " + W + "×" + H + "…");
    var opts = { fam: fam, fm: isFMFont() }, f = 0, started = Date.now(), prevEmpty = false;

    function writeFrame(buf) {
      return new Promise(function (resolve) { if (proc.stdin.write(buf)) resolve(); else proc.stdin.once("drain", resolve); });
    }
    function step() {
      if (job.cancel) { proc.kill("SIGKILL"); return finish(new Error("Cancelled.")); }
      var chain = Promise.resolve(), batchEnd = Math.min(n, f + 8);
      for (; f < batchEnd; f++) {
        (function (fi) {
          chain = chain.then(function () {
            var drew = CapStyle.drawFrame(ctx, W, H, t0 + fi / fps, S.segs, style, opts);
            if (!drew) { prevEmpty = true; return writeFrame(blank); }
            prevEmpty = false;
            var d = ctx.getImageData(0, 0, W, H).data;
            return writeFrame(Buffer.from(d.buffer, d.byteOffset, d.byteLength));
          });
        })(f);
      }
      chain.then(function () {
        $("rnBar").style.width = (100 * f / n).toFixed(1) + "%";
        var el = (Date.now() - started) / 1000, left = el / f * (n - f);
        rstat("Rendering… " + Math.round(100 * f / n) + "% · about " + Math.ceil(left) + " s left");
        if (f < n) setTimeout(step, 0);
        else { proc.stdin.end(); }
      });
    }
    proc.on("close", function (code) {
      if (job && job.cancel) return;
      if (code !== 0) return finish(new Error("ffmpeg failed: " + (errText.trim().split("\n").pop() || code)));
      rstat("Placing on the timeline…");
      var trackSel = $("rnTrack").value;
      var place = trackSel === "new" ? App.host("ssAddVideoTrack").then(function (r) { return r.index; }) : Promise.resolve(parseInt(trackSel, 10));
      place.then(function (idx) { return App.host("ssPlaceMedia", [out, "video", idx, S.offset + t0]); })
        .then(function () { finish(null, "Done in " + Math.round((Date.now() - started) / 1000) + " s. Saved as " + path.basename(out) + "."); })
        .catch(function (e) { finish(new Error("Rendered " + path.basename(out) + ", but placing failed: " + e.message)); });
    });
    proc.on("error", function (e) { finish(e); });
    function finish(err, msg) {
      job = null; $("rnGo").disabled = false; $("rnCancel").classList.add("hidden"); $("rnProg").classList.add("hidden");
      rstat(err ? err.message : msg, err ? "err" : "ok");
    }
    setTimeout(step, 0);
  };

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  /* Shared with the live preview on the Subtitles tab (js/live.js). */
  var changeListeners = [];
  window.SSStyle = {
    style: function () { return style; }, fam: function () { return fam; }, fm: isFMFont,
    onChange: function (f) { changeListeners.push(f); }
  };
  var _draw = draw;
  draw = function () { _draw(); changeListeners.forEach(function (f) { try { f(); } catch (e) {} }); };

  /* ---------------- start ---------------- */
  fillPresets(); fillFonts(); toControls();
  applyFont(style.font).then(function () { sizePreview(); draw(); });
})();
