/* Caption style: defaults, presets, fonts, and the frame renderer.
   Sizes are in fractions of the frame height (or width for x), so one style
   works for 16:9, 9:16 and square sequences alike. */
(function (root) {
  "use strict";
  var nreq = typeof cep_node !== "undefined" ? cep_node.require : require;
  var fs = nreq("fs"), path = nreq("path"), os = nreq("os");

  var DEFAULT = {
    font: "", fontLabel: "", size: 0.055, bold: false, lineGap: 1.25, align: "center",
    color: "#ffffff", outline: 0.006, outlineColor: "#000000",
    shadow: 0.35, shadowColor: "#000000", shadowY: 0.004,
    bg: "none", bgColor: "#000000", bgOpacity: 0.6, bgPad: 0.35, bgRadius: 0.25,
    karaoke: "off", hlColor: "#ffd54d", dimColor: "#ffffff", dimOpacity: 0.55, hlScale: 1.12, hlBox: "#2d7ff9",
    animIn: "pop", animOut: "fade", inMs: 220, outMs: 160,
    anchor: "bottom", x: 0.5, y: 0.12, maxWidth: 0.82, maxLines: 2
  };

  var PRESETS = {
    "Clean white": {},
    "Yellow karaoke": { karaoke: "color", hlColor: "#ffd54d", dimOpacity: 1, outline: 0.007 },
    "Word pop": { karaoke: "pop", hlColor: "#ffe14d", animIn: "words", size: 0.065, outline: 0.008 },
    "Sweep fill": { karaoke: "sweep", hlColor: "#5fd3ff", dimColor: "#ffffff", dimOpacity: 1 },
    "Box highlight": { karaoke: "box", hlBox: "#e53935", outline: 0, shadow: 0.2 },
    "Black bar": { bg: "line", bgOpacity: 0.7, outline: 0, shadow: 0, animIn: "fade" },
    "Reels centre": { anchor: "middle", y: 0.0, size: 0.07, karaoke: "pop", animIn: "words", maxWidth: 0.8, outline: 0.009 },
    "Typewriter": { animIn: "type", animOut: "fade", bg: "line", bgOpacity: 0.55, outline: 0 }
  };

  function merged(s) { var o = {}, k; for (k in DEFAULT) o[k] = DEFAULT[k]; for (k in s || {}) o[k] = s[k]; return o; }

  /* ---------------- fonts ---------------- */
  var FONT_DIRS = root.SSPlat ? root.SSPlat.fontDirs : [path.join(os.homedir(), "Library/Fonts"), "/Library/Fonts", "/System/Library/Fonts", "/System/Library/Fonts/Supplemental"];
  var SINHALA_NAME = /sinhala|abhaya|^un-|iskoola|iskpota|^nirmala|malithi|bhashitha|gemunu|noto.*sinh|^fm|^4u-|derana|ganganee|bindumathi|rashmi|samantha|basuru|arjunn|emanee|rajantha|disapamok|davasa/i;
  var LEGACY_NON_FM = /^dl[-_ ]|^aa[-_ ]|^a ?sinhala|^asinhala|kaputa|amalee|thibus|^e_sinhala|^copy|^tsinhala|^test/i;
  var loaded = {};

  function isFM(name) { return /^fm|^copy of fm/i.test(name); }

  /* Font files that look Sinhala, grouped. Unicode fonts are verified on load. */
  function listFonts(showAll) {
    var out = [], seen = {};
    FONT_DIRS.forEach(function (d) {
      var files = [];
      try { files = fs.readdirSync(d); } catch (e) { return; }
      files.forEach(function (f) {
        if (!/\.(ttf|otf|ttc)$/i.test(f)) return;
        var label = f.replace(/\.(ttf|otf|ttc)$/i, "");
        if (!showAll && (!SINHALA_NAME.test(label) || LEGACY_NON_FM.test(label))) return;
        var key = label.toLowerCase().replace(/[\s_-]+/g, "");
        if (seen[key]) return; seen[key] = 1;
        out.push({ label: label, file: path.join(d, f), fm: isFM(label), un: /^un-/i.test(label) });
      });
    });
    out.sort(function (a, b) { return (b.un - a.un) || (a.fm - b.fm) || a.label.localeCompare(b.label); });
    return out;
  }

  /* Load a font file under a private family name. Resolves to the family name. */
  function loadFont(file) {
    if (loaded[file]) return loaded[file];
    var fam = "ssf-" + Object.keys(loaded).length;
    var buf = fs.readFileSync(file);
    var face = new FontFace(fam, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    loaded[file] = face.load().then(function (f) { document.fonts.add(f); return fam; });
    return loaded[file];
  }

  /* True if the font draws Sinhala Unicode itself (not via a fallback). */
  function hasSinhala(fam) {
    var c = document.createElement("canvas").getContext("2d"), probe = "කගතපමසහළ";
    c.font = "40px monospace"; var a = c.measureText(probe).width;
    c.font = "40px '" + fam + "', monospace"; var b = c.measureText(probe).width;
    c.font = "40px serif"; var a2 = c.measureText(probe).width;
    c.font = "40px '" + fam + "', serif"; var b2 = c.measureText(probe).width;
    return Math.abs(a - b) > 0.5 || Math.abs(a2 - b2) > 0.5;
  }

  /* ---------------- word timing ---------------- */
  /* Words of a line with estimated times, shared by length (karaoke). A line can
     carry its own word times (seg.words) once they are adjusted by hand. */
  function wordsOf(seg, text) {
    var words = text.split(/\s+/).filter(Boolean);
    if (seg.words && seg.words.length === words.length) {
      return words.map(function (w, i) { return { text: w, start: seg.words[i][0], end: seg.words[i][1] }; });
    }
    var weights = words.map(function (w) { return w.replace(/[‌‍.,!?…"'()]/g, "").length + 2; });
    var total = weights.reduce(function (a, b) { return a + b; }, 0) || 1, t = seg.start, span = seg.end - seg.start;
    return words.map(function (w, i) { var e = t + span * weights[i] / total, o = { text: w, start: t, end: e }; t = e; return o; });
  }

  /* ---------------- layout ---------------- */
  function layout(ctx, words, st, W, H, fam) {
    var px = st.size * H;
    ctx.font = (st.bold ? "700 " : "400 ") + px + "px '" + fam + "', 'Iskoola Pota', sans-serif";
    var space = ctx.measureText(" ").width, maxW = st.maxWidth * W, lines = [[]], lw = [0];
    words.forEach(function (w) {
      w.w = ctx.measureText(w.text).width;
      var L = lines.length - 1, add = (lines[L].length ? space : 0) + w.w;
      if (lines[L].length && lw[L] + add > maxW) { lines.push([w]); lw.push(w.w); }
      else { lines[L].push(w); lw[L] += add; }
    });
    // too many lines: shrink to fit
    if (lines.length > st.maxLines && st._shrink !== false) {
      var s2 = merged(st); s2.size = st.size * 0.9; s2._depth = (st._depth || 0) + 1;
      if (s2._depth < 6) return layout(ctx, words, s2, W, H, fam);
    }
    var lh = px * st.lineGap, blockH = lh * lines.length;
    var cy;
    if (st.anchor === "top") cy = st.y * H + blockH / 2;
    else if (st.anchor === "middle") cy = H / 2 + st.y * H;
    else cy = H - st.y * H - blockH / 2;
    var cx = st.x * W;
    var placed = lines.map(function (ln, i) {
      var w = lw[i], x0 = st.align === "left" ? cx - maxW / 2 : st.align === "right" ? cx + maxW / 2 - w : cx - w / 2;
      var y = cy - blockH / 2 + lh * (i + 0.5), x = x0;
      ln.forEach(function (wd) { wd.x = x; wd.y = y; x += wd.w + space; });
      return { words: ln, x: x0, y: y, w: w };
    });
    return { lines: placed, px: px, lh: lh, font: ctx.font, space: space };
  }

  /* ---------------- drawing ---------------- */
  function ease(t) { t = Math.min(1, Math.max(0, t)); return 1 - Math.pow(1 - t, 3); }
  function back(t) { t = Math.min(1, Math.max(0, t)); var c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }
  function rgba(hex, a) {
    var n = parseInt(String(hex).replace("#", ""), 16);
    return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, h / 2, w / 2);
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  /* Draw the caption visible at time t. segs carry per-line overrides in seg.pos {x,y}.
     opts: { fam, fm (convert to FM), clear (default true) } */
  function drawFrame(ctx, W, H, t, segs, style, opts) {
    if (opts.clear !== false) ctx.clearRect(0, 0, W, H);
    var seg = null;
    for (var i = 0; i < segs.length; i++) if (t >= segs[i].start && t < segs[i].end) { seg = segs[i]; break; }
    if (!seg) return false;
    var st = merged(style);
    if (seg.pos) { st.x = seg.pos.x; st.y = seg.pos.y; st.anchor = seg.pos.anchor || st.anchor; }
    var text = opts.fm ? FM.toFM(seg.text) : seg.text;
    var words = wordsOf(seg, text);
    var L = layout(ctx, words, st, W, H, opts.fam);
    var px = L.px;

    var aIn = Math.min(1, (t - seg.start) * 1000 / Math.max(1, st.inMs));
    var aOut = Math.min(1, (seg.end - t) * 1000 / Math.max(1, st.outMs));
    var alpha = 1, scale = 1, dy = 0;
    if (st.animIn === "fade") alpha *= ease(aIn);
    if (st.animIn === "pop") { alpha *= ease(aIn * 1.6); scale *= 0.7 + 0.3 * back(aIn); }
    if (st.animIn === "slide") { alpha *= ease(aIn); dy += (1 - ease(aIn)) * px * 0.6; }
    if (st.animOut === "fade") alpha *= ease(aOut);
    if (st.animOut === "pop") { alpha *= ease(aOut); scale *= 0.85 + 0.15 * ease(aOut); }
    if (st.animOut === "slide") { alpha *= ease(aOut); dy -= (1 - ease(aOut)) * px * 0.4; }
    if (alpha <= 0.001) return true;

    // block centre for scaling
    var first = L.lines[0], last = L.lines[L.lines.length - 1];
    var bcx = st.x * W, bcy = (first.y + last.y) / 2;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(bcx, bcy + dy); ctx.scale(scale, scale); ctx.translate(-bcx, -bcy);
    ctx.font = L.font; ctx.textBaseline = "middle"; ctx.lineJoin = "round"; ctx.miterLimit = 2;

    // typewriter: characters revealed over the in-time window stretched to 60% of the line
    var typeChars = Infinity;
    if (st.animIn === "type") {
      var totalChars = words.reduce(function (a, w) { return a + w.text.length; }, 0);
      typeChars = Math.floor(totalChars * Math.min(1, (t - seg.start) / Math.max(0.3, (seg.end - seg.start) * 0.6)));
    }

    // background per line
    if (st.bg === "line") {
      var pad = px * st.bgPad;
      L.lines.forEach(function (ln) {
        ctx.fillStyle = rgba(st.bgColor, st.bgOpacity);
        rr(ctx, ln.x - pad, ln.y - L.lh / 2 - pad * 0.15, ln.w + pad * 2, L.lh + pad * 0.3, px * st.bgRadius);
        ctx.fill();
      });
    }

    var shown = 0;
    L.lines.forEach(function (ln) {
      ln.words.forEach(function (w) {
        var spoken = t >= w.end, active = t >= w.start && t < w.end, prog = active ? (t - w.start) / Math.max(0.01, w.end - w.start) : spoken ? 1 : 0;
        if (st.animIn === "words" && t < w.start) return;
        var txt = w.text;
        if (typeChars !== Infinity) {
          if (shown >= typeChars) return;
          if (shown + txt.length > typeChars) txt = txt.slice(0, typeChars - shown);
          shown += w.text.length;
        }
        var fill = st.color, wa = 1, ws = 1;
        if (st.karaoke !== "off") {
          if (st.karaoke === "color" || st.karaoke === "pop") { fill = (active || spoken) ? (active ? st.hlColor : st.color) : st.dimColor; wa = (active || spoken) ? 1 : st.dimOpacity; }
          if (st.karaoke === "sweep") { fill = st.dimColor; wa = st.dimOpacity; }
          if (st.karaoke === "pop" && active) ws = 1 + (st.hlScale - 1) * Math.sin(Math.min(1, prog * 3) * Math.PI / 2);
        }
        if (st.animIn === "words") { var wi = Math.min(1, (t - w.start) * 1000 / 160); ws *= 0.6 + 0.4 * back(wi); wa *= ease(wi * 1.5); }
        var wx = w.x + w.w / 2, wy = w.y;
        ctx.save();
        ctx.translate(wx, wy); ctx.scale(ws, ws); ctx.translate(-wx, -wy);
        ctx.globalAlpha = alpha * wa;
        if (st.bg === "word" || (st.karaoke === "box" && active)) {
          var p2 = px * 0.18;
          ctx.fillStyle = st.karaoke === "box" && active ? st.hlBox : rgba(st.bgColor, st.bgOpacity);
          rr(ctx, w.x - p2, wy - px * 0.62, w.w + p2 * 2, px * 1.24, px * st.bgRadius); ctx.fill();
        }
        if (st.shadow > 0) { ctx.shadowColor = rgba(st.shadowColor, Math.min(1, st.shadow * 2)); ctx.shadowBlur = px * st.shadow * 0.6; ctx.shadowOffsetY = st.shadowY * H; }
        if (st.outline > 0) { ctx.lineWidth = st.outline * H * 2; ctx.strokeStyle = st.outlineColor; ctx.strokeText(txt, w.x, wy); ctx.shadowColor = "transparent"; }
        ctx.fillStyle = fill;
        ctx.fillText(txt, w.x, wy);
        ctx.shadowColor = "transparent";
        if (st.karaoke === "sweep" && (active || spoken)) {
          ctx.save();
          ctx.beginPath(); ctx.rect(w.x - 2, wy - px, (w.w + 4) * prog, px * 2); ctx.clip();
          ctx.globalAlpha = alpha; ctx.fillStyle = st.hlColor; ctx.fillText(txt, w.x, wy);
          ctx.restore();
        }
        ctx.restore();
      });
    });
    ctx.restore();
    return true;
  }

  /* Where the line block sits (for hit-testing drags in the preview). */
  function blockRect(ctx, W, H, seg, style, opts) {
    var st = merged(style);
    if (seg.pos) { st.x = seg.pos.x; st.y = seg.pos.y; st.anchor = seg.pos.anchor || st.anchor; }
    var text = opts.fm ? FM.toFM(seg.text) : seg.text;
    var L = layout(ctx, wordsOf(seg, text), st, W, H, opts.fam);
    var minX = Infinity, maxX = -Infinity;
    L.lines.forEach(function (l) { minX = Math.min(minX, l.x); maxX = Math.max(maxX, l.x + l.w); });
    return { x: minX, y: L.lines[0].y - L.lh / 2, w: maxX - minX, h: L.lh * L.lines.length };
  }

  root.CapStyle = { DEFAULT: DEFAULT, PRESETS: PRESETS, merged: merged, listFonts: listFonts, loadFont: loadFont, hasSinhala: hasSinhala, isFM: isFM, drawFrame: drawFrame, blockRect: blockRect, wordsOf: wordsOf };
})(typeof window !== "undefined" ? window : globalThis);
