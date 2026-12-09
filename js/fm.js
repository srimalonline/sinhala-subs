/* Unicode Sinhala -> FM Abhaya (legacy font encoding).
   Cheapest split over FM_ABHAYA_MAP (js/fm-map.js). Characters with no
   entry (Latin, digits, punctuation not in the map) pass through unchanged. */
(function (root) {
  var MAP = root.FM_ABHAYA_MAP || (typeof require === "function" ? loadMapNode() : {});
  var MAXLEN = 0;
  for (var k in MAP) if (k.length > MAXLEN) MAXLEN = k.length;

  function loadMapNode() {
    var src = require("fs").readFileSync(require("path").join(__dirname, "fm-map.js"), "utf8");
    return JSON.parse(src.slice(src.indexOf("{"), src.lastIndexOf("}") + 1));
  }

  // Cost of one map entry: fewer, plainer pieces win; the alternate glyph keys
  // (A = +) are a last resort. Unmatched characters cost most, so a stray
  // zero-width joiner never leaks into the FM text.
  var PLAIN = /^[\x20-\x7e]*$/;
  function pieceCost(fm) {
    var c = 10;
    if (/[A=+]/.test(fm)) c += 50;
    if (!PLAIN.test(fm)) c += NONASCII;
    return c;
  }
  var NONASCII = 0;

  function toFM(text) {
    text = String(text || "").normalize("NFC");
    var n = text.length, best = new Array(n + 1), from = new Array(n + 1);
    best[0] = 0;
    for (var i = 0; i < n; i++) {
      if (best[i] === undefined) continue;
      // unmatched character: pass through (a lone ZWJ/ZWNJ is dropped)
      var ch = text.charAt(i), skip = best[i] + (/[\u200c\u200d]/.test(ch) ? 500 : 1000);
      if (best[i + 1] === undefined || skip < best[i + 1]) { best[i + 1] = skip; from[i + 1] = [i, null]; }
      for (var L = 1; L <= MAXLEN && i + L <= n; L++) {
        var piece = text.substr(i, L);
        if (!Object.prototype.hasOwnProperty.call(MAP, piece)) continue;
        var c = best[i] + pieceCost(MAP[piece]);
        if (best[i + L] === undefined || c < best[i + L]) { best[i + L] = c; from[i + L] = [i, MAP[piece]]; }
      }
    }
    var parts = [], j = n;
    while (j > 0) {
      var f = from[j], src = text.substring(f[0], j);
      parts.push(f[1] !== null ? f[1] : (/[\u200c\u200d]/.test(src) ? "" : src));
      j = f[0];
    }
    return parts.reverse().join("");
  }

  var api = { toFM: toFM };
  root.FM = api; // the page needs the global even when Node is on
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
