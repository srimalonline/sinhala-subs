/* SRT build and parse. Segments are {start, end, text} in seconds. */
(function (root) {
  function stamp(sec) {
    sec = Math.max(0, sec);
    var ms = Math.round(sec * 1000);
    var h = Math.floor(ms / 3600000); ms -= h * 3600000;
    var m = Math.floor(ms / 60000); ms -= m * 60000;
    var s = Math.floor(ms / 1000); ms -= s * 1000;
    function p(n, w) { n = String(n); while (n.length < w) n = "0" + n; return n; }
    return p(h, 2) + ":" + p(m, 2) + ":" + p(s, 2) + "," + p(ms, 3);
  }

  /* offset: seconds added to every time (where the audio sits in the sequence). */
  function build(segs, offset) {
    offset = offset || 0;
    return segs.map(function (s, i) {
      return (i + 1) + "\n" + stamp(s.start + offset) + " --> " + stamp(s.end + offset) + "\n" + String(s.text).trim() + "\n";
    }).join("\n");
  }

  function parseStamp(t) {
    var m = /(\d+):(\d{1,2}):(\d{1,2})[,.](\d{1,3})/.exec(t);
    if (!m) return NaN;
    return (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+(m[4] + "00").slice(0, 3)) / 1000;
  }

  function parse(text) {
    var out = [];
    String(text).replace(/\r/g, "").replace(/^﻿/, "").split(/\n\s*\n/).forEach(function (block) {
      var lines = block.split("\n").filter(function (l) { return l.trim() !== ""; });
      var ti = -1;
      for (var i = 0; i < lines.length; i++) if (lines[i].indexOf("-->") >= 0) { ti = i; break; }
      if (ti < 0) return;
      var parts = lines[ti].split("-->");
      var a = parseStamp(parts[0]), b = parseStamp(parts[1]);
      var txt = lines.slice(ti + 1).join("\n").trim();
      if (isFinite(a) && isFinite(b) && txt) out.push({ start: a, end: b, text: txt, speaker: "S1" });
    });
    return out;
  }

  var api = { build: build, parse: parse, stamp: stamp };
  root.SRT = api; // the page needs the global even when Node is on
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
