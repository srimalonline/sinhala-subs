/* Sinhala Subs panel: UI, editor timeline, Premiere glue. */
(function () {
  "use strict";
  var cs = new CSInterface();
  var nreq = typeof cep_node !== "undefined" ? cep_node.require : require;
  var fs = nreq("fs"), path = nreq("path"), os = nreq("os");
  var $ = function (id) { return document.getElementById(id); };
  var TMP = path.join(os.tmpdir(), "sinhala-subs");
  try { fs.mkdirSync(TMP, { recursive: true }); } catch (e) {}

  /* ---------------- settings ---------------- */
  var LS = "sinhalaSubs.";
  function get(k, d) { var v = localStorage.getItem(LS + k); return v === null ? d : v; }
  function set(k, v) { localStorage.setItem(LS + k, v); }

  /* ---------------- host calls ---------------- */
  function host(fn, args) {
    var call = fn + "(" + (args || []).map(function (a) { return JSON.stringify(a); }).join(",") + ")";
    return new Promise(function (resolve, reject) {
      cs.evalScript(call, function (res) {
        var j;
        try { j = JSON.parse(res); } catch (e) { return reject(new Error("Premiere said: " + res)); }
        if (!j.ok) return reject(new Error(j.error || "Premiere reported an error."));
        resolve(j);
      });
    });
  }

  function status(el, msg, cls) { el = $(el); el.textContent = msg || ""; el.className = "status" + (cls ? " " + cls : ""); }

  /* ---------------- tabs ---------------- */
  document.querySelectorAll(".tabs button").forEach(function (b) {
    b.onclick = function () {
      document.querySelectorAll(".tabs button").forEach(function (x) { x.classList.toggle("on", x === b); });
      document.querySelectorAll(".tab").forEach(function (t) { t.classList.toggle("on", t.id === "tab-" + b.dataset.tab); });
      if (b.dataset.tab === "subs") renderTrack();
    };
  });

  /* ---------------- preset detection ---------------- */
  function findPreset() {
    var saved = get("preset", "");
    if (saved && fs.existsSync(saved)) return saved;
    var rel = "Contents/Settings/EncoderPresets/WAV_Mono_16bit_16kHz.epr";
    var bundles = [];
    var ep = process.execPath || "";
    var i = ep.indexOf(".app/");
    if (i > 0) bundles.push(ep.slice(0, i + 5));
    try {
      var major = parseInt(cs.getHostEnvironment().appVersion, 10);
      fs.readdirSync("/Applications").filter(function (d) { return /^Adobe Premiere Pro/.test(d); }).forEach(function (d) {
        var b = path.join("/Applications", d, d + ".app/");
        if (String(d).indexOf(String(2000 + major)) >= 0) bundles.unshift(b); else bundles.push(b);
      });
    } catch (e) {}
    for (var k = 0; k < bundles.length; k++) {
      var p = path.join(bundles[k], rel);
      if (fs.existsSync(p)) return p;
    }
    return "";
  }

  /* ---------------- sequence info ---------------- */
  var seqInfo = null;
  function refresh() {
    return host("ssInfo").then(function (info) {
      seqInfo = info;
      infoListeners.forEach(function (f) { try { f(info); } catch (e) {} });
      var keep = $("srcTrack").value;
      var opts = '<option value="-1">Whole mix</option>';
      info.tracks.forEach(function (t) { opts += '<option value="' + t.index + '">' + esc(t.name) + (t.clips ? "" : " (empty)") + "</option>"; });
      $("srcTrack").innerHTML = opts;
      if ([].some.call($("srcTrack").options, function (o) { return o.value === keep; })) $("srcTrack").value = keep;
      var topts = "";
      info.tracks.forEach(function (t) { topts += '<option value="' + t.index + '">' + esc(t.name) + "</option>"; });
      $("ttsTrack").innerHTML = topts;
      if (info.tracks.length > 1) $("ttsTrack").value = String(info.tracks.length - 1);
      if (!info.selection && $("srcRange").value === "clip") $("srcRange").value = info.outPoint > info.inPoint && info.inPoint > 0 ? "inout" : "all";
      if (!S.segs.length) status("status", "Sequence: " + info.name + (info.selection ? " · " + info.selection.count + " clip(s) selected" : ""));
      return info;
    }).catch(function (e) { status("status", e.message, "err"); });
  }
  $("refreshBtn").onclick = refresh;

  /* ---------------- state + history ---------------- */
  var S = { segs: [], audio: "", offset: 0, dur: 0 };
  var past = [], future = [];
  function snap() { return JSON.stringify(S.segs); }
  function pushHistory(s) { past.push(s || snap()); if (past.length > 200) past.shift(); future = []; save(); }
  function undo() { if (!past.length) return; future.push(snap()); S.segs = JSON.parse(past.pop()); afterEdit(); }
  function redo() { if (!future.length) return; past.push(snap()); S.segs = JSON.parse(future.pop()); afterEdit(); }
  function save() { try { set("session", JSON.stringify(S)); } catch (e) {} }
  function afterEdit() { renderTrack(); renderLines(); save(); editListeners.forEach(function (f) { try { f(); } catch (e) {} }); }
  $("undoBtn").onclick = undo; $("redoBtn").onclick = redo;

  /* Bridge for the Style tab (js/styletab.js). */
  var timeListeners = [], infoListeners = [], editListeners = [];
  window.SSApp = {
    state: function () { return S; },
    info: function () { return seqInfo; },
    cur: function () { return cur; },
    host: host, tmp: TMP,
    pushHistory: function () { pushHistory(); },
    changed: function () { afterEdit(); },
    playing: function () { return playing; },
    togglePlay: function () { $("playBtn").click(); },
    busy: function () { return !!drag || playing; },
    follow: function (t) { seek(t, true); },
    dur: function () { return dur(); },
    onTime: function (f) { timeListeners.push(f); },
    onInfo: function (f) { infoListeners.push(f); if (seqInfo) f(seqInfo); },
    onEdit: function (f) { editListeners.push(f); }
  };

  /* ---------------- transcribe ---------------- */
  $("transcribeBtn").onclick = function () {
    var key = get("key", "");
    if (!key) { status("status", "Add your Gemini key in Settings first.", "err"); return; }
    var preset = findPreset();
    if (!preset) { status("status", "Could not find Premiere's WAV preset. Choose one in Settings.", "err"); return; }
    var btn = $("transcribeBtn"); btn.disabled = true;
    var out = path.join(TMP, "audio-" + Date.now() + ".wav");
    var range = $("srcRange").value, track = parseInt($("srcTrack").value, 10);
    status("status", "Exporting audio from Premiere…");
    host("ssExportAudio", [out, preset, range, track]).then(function (r) {
      return new Promise(function (resolve, reject) {
        Gemini.transcribe({
          key: key, model: get("model", "gemini-3.5-flash"), file: r.path, mime: "audio/wav",
          maxChars: parseInt(get("maxChars", "42"), 10),
          onStatus: function (m) { status("status", m); }
        }, function (err, segs) { if (err) reject(err); else resolve({ segs: segs, r: r }); });
      });
    }).then(function (x) {
      if (S.segs.length) pushHistory();
      S.segs = x.segs; S.audio = x.r.path; S.offset = x.r.offset;
      return loadAudio(S.audio);
    }).then(function () {
      afterEdit(); fitZoom();
      status("status", S.segs.length + " lines. Check them, then add to the timeline.", "ok");
    }).catch(function (e) {
      status("status", e.message, "err");
    }).then(function () { btn.disabled = false; });
  };

  /* ---------------- audio + waveform ---------------- */
  var audio = $("audio"), peaks = null, PEAKS_PER_SEC = 100;
  function loadAudio(p) {
    $("editor").classList.remove("hidden");
    peaks = null;
    if (!p || !fs.existsSync(p)) { S.dur = Math.max(S.dur, lastEnd() + 1); return Promise.resolve(); }
    audio.src = "file://" + encodeURI(p);
    var buf = fs.readFileSync(p);
    var ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    var AC = window.AudioContext || window.webkitAudioContext;
    var ctx = new AC();
    return ctx.decodeAudioData(ab).then(function (decoded) {
      S.dur = decoded.duration;
      var ch = decoded.getChannelData(0), step = Math.max(1, Math.floor(decoded.sampleRate / PEAKS_PER_SEC));
      peaks = new Float32Array(Math.ceil(ch.length / step));
      for (var i = 0, j = 0; i < ch.length; i += step, j++) {
        var m = 0;
        for (var k = i; k < i + step && k < ch.length; k++) { var v = Math.abs(ch[k]); if (v > m) m = v; }
        peaks[j] = m;
      }
      ctx.close();
    }).catch(function () { S.dur = Math.max(S.dur, lastEnd() + 1); });
  }
  function lastEnd() { return S.segs.length ? S.segs[S.segs.length - 1].end : 0; }

  /* ---------------- timeline ---------------- */
  var scroller = $("trackScroll"), inner = $("trackInner"), chipsEl = $("chips"), wave = $("wave"), playhead = $("playhead");
  var zoom = 1, dragMode = false, drag = null, cur = 0;
  function dur() { return Math.max(1, S.dur || 0, lastEnd() + 0.5); }
  function pps() { return (scroller.clientWidth || 300) / dur() * zoom; }
  function maxZoom() { return Math.max(20, Math.min(2000, dur() * 6)); }
  function fmt(t) { t = Math.max(0, t); var m = Math.floor(t / 60), s = t - m * 60; return m + ":" + (s < 10 ? "0" : "") + s.toFixed(1); }

  function setZoom(z, anchorX) {
    var old = pps(), rect = scroller.getBoundingClientRect();
    var ax = anchorX != null ? anchorX - rect.left : scroller.clientWidth / 2;
    var tAt = (scroller.scrollLeft + ax) / old;
    zoom = Math.min(maxZoom(), Math.max(1, z));
    renderTrack();
    scroller.scrollLeft = Math.max(0, tAt * pps() - ax);
    $("zoomLbl").textContent = zoom.toFixed(zoom < 10 ? 1 : 0) + "×";
  }
  function fitZoom() { setZoom(1); }
  $("zoomIn").onclick = function () { setZoom(zoom * 1.6); };
  $("zoomOut").onclick = function () { setZoom(zoom / 1.6); };
  $("zoomFit").onclick = fitZoom;
  scroller.addEventListener("wheel", function (ev) {
    if (Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return; // trackpad sideways: native pan
    ev.preventDefault();
    if (ev.metaKey || ev.ctrlKey) { scroller.scrollLeft += ev.deltaY; return; }
    setZoom(zoom * (ev.deltaY < 0 ? 1.15 : 1 / 1.15), ev.clientX);
  }, { passive: false });

  $("dragModeBtn").onclick = function () {
    dragMode = !dragMode;
    this.classList.toggle("on", dragMode);
    chipsEl.classList.toggle("editable", dragMode);
    $("trackHint").textContent = dragMode
      ? "Drag mode on: drag the middle of a chip to move it, its edges to trim it. Double-click for more."
      : "Drag a chip's edges to trim it, drag the middle to scrub, double-click for more. Drag mode moves whole chips. Scroll to zoom, ⌘+scroll to pan.";
  };

  function renderTrack() {
    if ($("editor").classList.contains("hidden")) return;
    var W = Math.max(scroller.clientWidth, Math.ceil(dur() * pps()));
    inner.style.width = W + "px";
    drawWave(W);
    var p = pps(), html = "";
    S.segs.forEach(function (s, i) {
      html += '<div class="chip" data-i="' + i + '" style="left:' + (s.start * p) + "px;width:" + Math.max(6, (s.end - s.start) * p) + 'px" title="' + esc(s.text) + '">' +
        '<i class="l"></i><span>' + esc(s.text) + '</span><i class="r"></i></div>';
      // seams only once both neighbours are wide enough to tell apart
      if (i < S.segs.length - 1 && (s.end - s.start) * p >= 44 && (S.segs[i + 1].end - S.segs[i + 1].start) * p >= 44) {
        var x = (s.end + S.segs[i + 1].start) / 2 * p;
        html += '<div class="seam" data-i="' + i + '" style="left:' + x + 'px" title="Insert a line here">+</div>';
      }
    });
    chipsEl.innerHTML = html;
    movePlayhead(cur);
  }

  function drawWave(W) {
    var H = scroller.clientHeight || 92, dpr = Math.min(window.devicePixelRatio || 1, 2);
    var maxPx = 16000; // canvas limit: draw only the visible window when zoomed far in
    var x0 = 0, w = W;
    if (W > maxPx) { x0 = Math.max(0, scroller.scrollLeft - 2000); w = Math.min(W - x0, maxPx); }
    wave.style.left = x0 + "px"; wave.style.width = w + "px";
    wave.width = Math.round(w * dpr); wave.height = Math.round(H * dpr);
    var g = wave.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, H);
    if (!peaks) return;
    var p = pps(), mid = H / 2;
    g.fillStyle = "rgba(120,170,255,.35)";
    for (var x = 0; x < w; x++) {
      var t0 = (x0 + x) / p, t1 = (x0 + x + 1) / p;
      var a = Math.floor(t0 * PEAKS_PER_SEC), b = Math.max(a + 1, Math.floor(t1 * PEAKS_PER_SEC)), m = 0;
      for (var k = a; k < b && k < peaks.length; k++) if (peaks[k] > m) m = peaks[k];
      var h = Math.max(1, m * (H - 8));
      g.fillRect(x, mid - h / 2, 1, h);
    }
  }
  scroller.addEventListener("scroll", function () { if (inner.offsetWidth > 16000) drawWave(inner.offsetWidth); });
  window.addEventListener("resize", function () { renderTrack(); });

  function movePlayhead(t) {
    cur = t;
    timeListeners.forEach(function (f) { try { f(t); } catch (e) {} });
    playhead.style.left = (t * pps()) + "px";
    $("timeLbl").textContent = fmt(t);
    var ai = activeIndex(t);
    if (ai !== lastActive) {
      lastActive = ai;
      var row = ai >= 0 && $("lines").querySelector('.ln[data-i="' + ai + '"]');
      var typing = document.activeElement && document.activeElement.tagName === "TEXTAREA";
      if (row && !typing) {
        var box = $("lines"), top = row.offsetTop - box.offsetTop;
        if (top < box.scrollTop || top + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top - box.clientHeight / 3;
      }
    }
    document.querySelectorAll(".chip.active,.ln.active").forEach(function (e) { e.classList.remove("active"); });
    if (ai >= 0) {
      var c = chipsEl.querySelector('.chip[data-i="' + ai + '"]'); if (c) c.classList.add("active");
      var l = $("lines").querySelector('.ln[data-i="' + ai + '"]'); if (l) l.classList.add("active");
    }
  }
  var lastActive = -2;
  function activeIndex(t) { for (var i = 0; i < S.segs.length; i++) if (t >= S.segs[i].start && t < S.segs[i].end) return i; return -1; }

  /* Premiere's playhead: only one move in flight, and only the latest position is
     sent, so a fast scrub never builds a queue behind it. */
  var phBusy = false, phPending = null;
  function pushPremiere(t) {
    phPending = t;
    if (phBusy) return;
    phBusy = true;
    var v = phPending; phPending = null;
    host("ssSetPlayhead", [S.offset + v]).catch(function () {}).then(function () {
      phBusy = false;
      if (phPending !== null) pushPremiere(phPending);
    });
  }
  function seek(t, fromPlayback) {
    t = Math.max(0, Math.min(dur(), t));
    if (!fromPlayback && audio.src && !playing) { try { audio.currentTime = t; } catch (e) {} }
    movePlayhead(t);
    if ($("followPlay").checked && !fromPlayback) pushPremiere(t);
  }
  function timeAt(clientX) { return (clientX - inner.getBoundingClientRect().left) / pps(); }

  /* chip interactions */
  chipsEl.addEventListener("pointerdown", function (ev) {
    hideMenu();
    var seam = ev.target.closest(".seam");
    if (seam) { insertAtSeam(+seam.dataset.i); ev.preventDefault(); return; }
    if (playing) stop();
    var chip = ev.target.closest(".chip");
    if (!chip) { seek(timeAt(ev.clientX)); startScrub(ev); return; }
    var i = +chip.dataset.i, s = S.segs[i];
    var mode = ev.target.tagName === "I" ? (ev.target.classList.contains("l") ? "l" : "r") : (dragMode ? "move" : "scrub");
    drag = { i: i, mode: mode, x: ev.clientX, s0: s.start, e0: s.end, before: snap(), moved: false, chip: chip };
    chip.setPointerCapture(ev.pointerId);
    chip.classList.add("drag");
    if (mode === "scrub") seek(timeAt(ev.clientX));
    ev.preventDefault();
  });
  function startScrub(ev) {
    drag = { mode: "bg" };
    scroller.setPointerCapture(ev.pointerId);
  }
  window.addEventListener("pointermove", function (ev) {
    if (!drag) return;
    if (drag.mode === "bg" || drag.mode === "scrub") { seek(timeAt(ev.clientX)); return; }
    var dt = (ev.clientX - drag.x) / pps();
    if (Math.abs(ev.clientX - drag.x) > 2) drag.moved = true;
    var s = S.segs[drag.i], prev = S.segs[drag.i - 1], next = S.segs[drag.i + 1];
    var lo = prev ? prev.end : 0, hi = next ? next.start : dur(), MIN = 0.2;
    if (drag.mode === "l") s.start = Math.min(drag.e0 - MIN, Math.max(lo, drag.s0 + dt));
    else if (drag.mode === "r") s.end = Math.max(drag.s0 + MIN, Math.min(hi, drag.e0 + dt));
    else if (drag.mode === "move") {
      var len = drag.e0 - drag.s0, ns = Math.max(lo, Math.min(hi - len, drag.s0 + dt));
      s.start = ns; s.end = ns + len;
    }
    var p = pps();
    drag.chip.style.left = (s.start * p) + "px";
    drag.chip.style.width = Math.max(6, (s.end - s.start) * p) + "px";
    seek(drag.mode === "r" ? s.end - 0.05 : s.start);
  });
  window.addEventListener("pointerup", function () {
    if (!drag) return;
    var d = drag; drag = null;
    if (d.chip) d.chip.classList.remove("drag");
    if (d.moved && d.mode !== "scrub") { pushHistory(d.before); afterEdit(); }
  });
  chipsEl.addEventListener("dblclick", function (ev) {
    var chip = ev.target.closest(".chip"); if (!chip) return;
    showMenu(ev.clientX, ev.clientY, +chip.dataset.i, timeAt(ev.clientX));
  });

  function insertAtSeam(i) {
    var a = S.segs[i], b = S.segs[i + 1];
    pushHistory();
    if (b.start - a.end >= 0.3) S.segs.splice(i + 1, 0, { start: a.end, end: b.start, text: "New line", speaker: a.speaker });
    else {
      var mid = Math.max(a.start + 0.2, a.end - Math.min(1, (a.end - a.start) / 2));
      S.segs.splice(i + 1, 0, { start: mid, end: a.end, text: "New line", speaker: a.speaker });
      a.end = mid;
    }
    afterEdit();
    focusLine(i + 1);
  }

  /* context menu */
  var menu = $("chipMenu"), menuI = -1, menuT = 0;
  function showMenu(x, y, i, t) {
    menuI = i; menuT = t; menu.classList.add("on");
    menu.style.left = Math.min(x, window.innerWidth - menu.offsetWidth - 8) + "px";
    menu.style.top = Math.min(y, window.innerHeight - menu.offsetHeight - 8) + "px";
  }
  function hideMenu() { menu.classList.remove("on"); }
  document.addEventListener("pointerdown", function (ev) { if (!menu.contains(ev.target)) hideMenu(); }, true);
  menu.addEventListener("click", function (ev) {
    var act = ev.target.dataset.act, i = menuI; if (!act || i < 0) return;
    hideMenu();
    var s = S.segs[i];
    if (act === "play") { playRange(s.start, s.end); return; }
    pushHistory();
    if (act === "delete") S.segs.splice(i, 1);
    else if (act === "insert") {
      var nx = S.segs[i + 1] ? S.segs[i + 1].start : dur();
      if (nx - s.end >= 0.3) S.segs.splice(i + 1, 0, { start: s.end, end: Math.min(nx, s.end + 2), text: "New line", speaker: s.speaker });
      else { insertAtSeamNoHistory(i); }
    } else if (act === "split") {
      if (s.end - s.start < 0.4) { status("status", "That line is too short to split.", "err"); past.pop(); return; }
      var sp = Math.min(s.end - 0.2, Math.max(s.start + 0.2, menuT));
      var words = s.text.split(/\s+/).filter(Boolean);
      var cut = Math.max(1, Math.min(words.length - 1, Math.round(words.length * (sp - s.start) / (s.end - s.start))));
      var t1 = words.length > 1 ? words.slice(0, cut).join(" ") : s.text, t2 = words.length > 1 ? words.slice(cut).join(" ") : "";
      S.segs.splice(i, 1, { start: s.start, end: sp, text: t1, speaker: s.speaker }, { start: sp, end: s.end, text: t2 || "New line", speaker: s.speaker });
    }
    afterEdit();
  });
  function insertAtSeamNoHistory(i) {
    var a = S.segs[i], mid = Math.max(a.start + 0.2, a.end - Math.min(1, (a.end - a.start) / 2));
    S.segs.splice(i + 1, 0, { start: mid, end: a.end, text: "New line", speaker: a.speaker });
    a.end = mid;
  }

  /* playback
     "premiere": Premiere plays (video and sound together); the panel polls its
     playhead ~8 times a second and glides between polls on its own clock.
     "local": the panel plays its copy of the audio (no sequence open, or an .srt). */
  var raf = null, stopAt = null, playing = false, mode = "local", clock = { t: 0, at: 0 }, poll = null, still = 0;
  function nowT() { return mode === "local" ? audio.currentTime : clock.t + (performance.now() - clock.at) / 1000; }
  function tick() {
    if (!playing) { raf = null; return; }
    var t = nowT();
    if (stopAt !== null && t >= stopAt) { stop(); seek(stopAt, true); return; }
    if (mode === "local" && audio.paused) { stop(); return; }
    seek(t, true);
    var x = cur * pps();
    if (x < scroller.scrollLeft || x > scroller.scrollLeft + scroller.clientWidth - 20) scroller.scrollLeft = x - 40;
    raf = requestAnimationFrame(tick);
  }
  function startTick() { playing = true; $("playBtn").textContent = "❚❚"; if (!raf) raf = requestAnimationFrame(tick); }
  function play() {
    var from = cur;
    if ($("followPlay").checked && seqInfo) {
      host("ssPlay", [S.offset + from]).then(function () {
        mode = "premiere"; clock = { t: from, at: performance.now() }; still = 0; startTick();
        clearInterval(poll);
        poll = setInterval(function () {
          host("ssGetPlayhead").then(function (r) {
            if (!playing || mode !== "premiere") return;
            var t = r.t - S.offset, guess = nowT();
            if (Math.abs(t - clock.t) < 0.001) { if (++still >= 3) { stop(true); seek(t, true); } return; } // stopped in Premiere
            still = 0;
            // small drift: ease toward Premiere; a jump (someone scrubbed in Premiere): snap
            clock = Math.abs(t - guess) > 0.5 ? { t: t, at: performance.now() } : { t: guess + (t - guess) * 0.5, at: performance.now() };
          }).catch(function () {});
        }, 120);
      }).catch(function () { playLocal(from); });
    } else playLocal(from);
  }
  function playLocal(from) {
    if (!audio.src) { status("status", "Nothing to play: open a sequence, or transcribe to get the audio.", "err"); return; }
    mode = "local"; audio.currentTime = from; audio.play(); startTick();
  }
  function stop(alreadyStopped) {
    playing = false; clearInterval(poll); poll = null; stopAt = null; $("playBtn").textContent = "▶";
    if (mode === "local") audio.pause();
    else if (!alreadyStopped) host("ssStop").catch(function () {});
  }
  function playRange(a, b) { stop(); cur = a; stopAt = b; play(); }
  $("playBtn").onclick = function () { if (!playing) { stopAt = null; play(); } else stop(); };

  /* ---------------- lines list ---------------- */
  function renderLines() {
    var html = "";
    S.segs.forEach(function (s, i) {
      html += '<div class="ln" data-i="' + i + '"><div class="t" title="Play this line">' + fmt(s.start) + "<br>" + fmt(s.end) +
        '</div><textarea rows="1" data-i="' + i + '">' + esc(s.text) + "</textarea></div>";
    });
    $("lines").innerHTML = html;
    $("lines").querySelectorAll("textarea").forEach(autoSize);
    movePlayhead(cur);
  }
  function autoSize(t) { t.style.height = "auto"; t.style.height = (t.scrollHeight + 2) + "px"; }
  var typingSnap = null;
  $("lines").addEventListener("focusin", function (ev) {
    if (ev.target.tagName === "TEXTAREA") { typingSnap = snap(); var i = +ev.target.dataset.i; seek(S.segs[i].start); }
  });
  $("lines").addEventListener("input", function (ev) {
    var t = ev.target; if (t.tagName !== "TEXTAREA") return;
    S.segs[+t.dataset.i].text = t.value; autoSize(t);
    var chip = chipsEl.querySelector('.chip[data-i="' + t.dataset.i + '"] span'); if (chip) chip.textContent = t.value;
  });
  $("lines").addEventListener("focusout", function (ev) {
    if (ev.target.tagName === "TEXTAREA" && typingSnap && typingSnap !== snap()) { pushHistory(typingSnap); }
    typingSnap = null;
  });
  $("lines").addEventListener("click", function (ev) {
    var t = ev.target.closest(".t"); if (!t) return;
    var s = S.segs[+t.parentNode.dataset.i]; playRange(s.start, s.end);
  });
  function focusLine(i) { var t = $("lines").querySelector('textarea[data-i="' + i + '"]'); if (t) { t.focus(); t.select(); } }

  /* ---------------- output ---------------- */
  function outputSegs() {
    var fm = $("fmOut").checked;
    return S.segs.map(function (s) { return { start: s.start, end: s.end, text: fm ? FM.toFM(s.text) : s.text }; });
  }
  $("addCaptionsBtn").onclick = function () {
    if (!S.segs.length) return;
    var p = path.join(TMP, "captions-" + Date.now() + ".srt");
    fs.writeFileSync(p, SRT.build(outputSegs(), S.offset), "utf8");
    status("status", "Adding captions…");
    host("ssAddCaptions", [p]).then(function () {
      status("status", "Captions added as a new caption track." + ($("fmOut").checked ? " Set their font to FM Abhaya in Properties." : ""), "ok");
    }).catch(function (e) { status("status", e.message, "err"); });
  };
  $("saveSrtBtn").onclick = function () {
    if (!S.segs.length) return;
    var name = (seqInfo ? seqInfo.name : "subtitles").replace(/[\/:*?"<>|]/g, "-") + ".srt";
    var r = window.cep.fs.showSaveDialogEx("Save subtitles", os.homedir() + "/Desktop", ["srt"], name);
    if (!r || !r.data) return;
    var target = /\.srt$/i.test(r.data) ? r.data : r.data + ".srt";
    fs.writeFileSync(target, SRT.build(outputSegs(), S.offset), "utf8");
    status("status", "Saved " + path.basename(target), "ok");
  };
  $("loadSrtBtn").onclick = function () {
    var r = window.cep.fs.showOpenDialogEx(false, false, "Open subtitles", os.homedir(), ["srt"]);
    if (!r || !r.data || !r.data.length) return;
    var segs = SRT.parse(fs.readFileSync(r.data[0], "utf8"));
    if (!segs.length) { status("status", "No subtitles found in that file.", "err"); return; }
    if (S.segs.length) pushHistory();
    S.segs = segs; S.offset = 0; S.audio = ""; S.dur = 0; audio.removeAttribute("src");
    loadAudio("").then(function () { afterEdit(); fitZoom(); status("status", segs.length + " lines loaded. Times are sequence times.", "ok"); });
  };

  /* ---------------- converter ---------------- */
  $("convIn").addEventListener("input", function () { $("convOut").value = FM.toFM(this.value); });
  function copy(text) {
    var ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand("copy"); ta.remove();
  }
  $("convCopy").onclick = function () { copy($("convOut").value); this.textContent = "Copied"; var b = this; setTimeout(function () { b.textContent = "Copy FM text"; }, 1200); };
  $("convCopyRaw").onclick = function () { copy($("convOut").value); };

  /* ---------------- voice ---------------- */
  var lastTts = "";
  $("ttsGo").onclick = function () {
    var key = get("key", ""), text = $("ttsText").value.trim();
    if (!key) { status("ttsStatus", "Add your Gemini key in Settings first.", "err"); return; }
    if (!text) return;
    var b = this; b.disabled = true; status("ttsStatus", "Generating voice…");
    Gemini.speak({ key: key, model: get("ttsModel", "gemini-3.8-flash-tts"), text: text, voice: $("ttsVoice").value, style: $("ttsStyle").value.trim() }, function (err, wavBuf) {
      b.disabled = false;
      if (err) { status("ttsStatus", err.message, "err"); return; }
      lastTts = path.join(TMP, "voice-" + Date.now() + ".wav");
      fs.writeFileSync(lastTts, wavBuf);
      $("ttsAudio").src = "file://" + encodeURI(lastTts);
      $("ttsResult").classList.remove("hidden");
      status("ttsStatus", "Done. Listen, then place it or save it.", "ok");
    });
  };
  $("ttsPlace").onclick = function () {
    if (!lastTts) return;
    host("ssGetPlayhead").then(function (r) {
      return host("ssPlaceMedia", [lastTts, "audio", parseInt($("ttsTrack").value, 10), r.t]);
    }).then(function () { status("ttsStatus", "Placed on the timeline at the playhead.", "ok"); })
      .catch(function (e) { status("ttsStatus", e.message, "err"); });
  };
  $("ttsSave").onclick = function () {
    if (!lastTts) return;
    var r = window.cep.fs.showSaveDialogEx("Save voice", os.homedir() + "/Desktop", ["wav"], "voice.wav");
    if (!r || !r.data) return;
    fs.copyFileSync(lastTts, /\.wav$/i.test(r.data) ? r.data : r.data + ".wav");
    status("ttsStatus", "Saved.", "ok");
  };

  /* ---------------- settings ---------------- */
  $("apiKey").value = get("key", "");
  $("apiKey").addEventListener("change", function () { set("key", this.value.trim()); });
  $("keyTest").onclick = function () {
    set("key", $("apiKey").value.trim());
    status("setStatus", "Checking…");
    Gemini.testKey(get("key", ""), function (err) { status("setStatus", err ? err.message : "The key works.", err ? "err" : "ok"); });
  };
  ["model", "ttsModel", "maxChars"].forEach(function (k) {
    var el = $(k), d = el.value; el.value = get(k, d);
    el.addEventListener("change", function () { set(k, el.value); });
  });
  $("presetPath").value = findPreset();
  $("presetPick").onclick = function () {
    var r = window.cep.fs.showOpenDialogEx(false, false, "Choose an audio-only .epr preset", "/Applications", ["epr"]);
    if (!r || !r.data || !r.data.length) return;
    set("preset", r.data[0]); $("presetPath").value = r.data[0];
  };

  /* ---------------- keys ---------------- */
  document.addEventListener("keydown", function (ev) {
    var typing = /^(TEXTAREA|INPUT|SELECT)$/.test(document.activeElement.tagName);
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "z" && !typing) { ev.preventDefault(); if (ev.shiftKey) redo(); else undo(); }
    else if (ev.key === " " && !typing && !$("editor").classList.contains("hidden")) { ev.preventDefault(); $("playBtn").click(); }
  });
  try {
    cs.registerKeyEventsInterest(JSON.stringify([{ keyCode: 6, metaKey: true }, { keyCode: 6, metaKey: true, shiftKey: true }, { keyCode: 49 }]));
  } catch (e) {}

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  /* ---------------- start ---------------- */
  (function restore() {
    try {
      var j = JSON.parse(get("session", "null"));
      if (j && j.segs && j.segs.length) {
        S = j;
        loadAudio(S.audio).then(function () { afterEdit(); fitZoom(); status("status", "Restored your last " + S.segs.length + " lines."); });
      }
    } catch (e) {}
  })();
  refresh();
  if (!get("key", "")) status("status", "First, add your Gemini key in Settings.");
})();
