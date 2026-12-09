/* Gemini calls, Node side (runs inside the CEP panel with Node enabled, and
   under plain node for tests). Uses only the https and fs modules, so it works
   on the older Node that ships inside Premiere's panel runtime.

   transcribe(): uploads the audio through the Files API (no 20 MB inline limit),
   asks for timed Sinhala segments as JSON, returns [{start, end, text}] in seconds.
   speak():      text to speech, returns a WAV Buffer. */
(function (root) {
  var req = typeof cep_node !== "undefined" ? cep_node.require : require;
  var https = req("https");
  var fs = req("fs");
  var HOST = "generativelanguage.googleapis.com";

  function call(method, path, headers, body, cb) {
    var r = https.request({ hostname: HOST, port: 443, path: path, method: method, headers: headers }, function (res) {
      var chunks = [];
      res.on("data", function (c) { chunks.push(c); });
      res.on("end", function () {
        var buf = Buffer.concat(chunks);
        cb(null, res, buf);
      });
    });
    r.on("error", function (e) { cb(e); });
    r.setTimeout(600000, function () { r.destroy(new Error("Gemini did not answer within 10 minutes.")); });
    if (body) r.write(body);
    r.end();
  }

  function apiError(res, buf) {
    var msg = "HTTP " + res.statusCode;
    try { var j = JSON.parse(buf.toString("utf8")); if (j.error && j.error.message) msg += ": " + j.error.message; } catch (e) {}
    return new Error(msg);
  }

  /* Files API: resumable upload in one shot. */
  function upload(key, filePath, mime, cb) {
    var data;
    try { data = fs.readFileSync(filePath); } catch (e) { return cb(e); }
    var meta = JSON.stringify({ file: { display_name: "sinhala-subs-audio" } });
    call("POST", "/upload/v1beta/files", {
      "x-goog-api-key": key,
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(data.length),
      "X-Goog-Upload-Header-Content-Type": mime,
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(meta)
    }, meta, function (err, res, buf) {
      if (err) return cb(err);
      if (res.statusCode >= 300) return cb(apiError(res, buf));
      var url = res.headers["x-goog-upload-url"];
      if (!url) return cb(new Error("Gemini gave no upload address."));
      var u = new URL(url);
      call("POST", u.pathname + u.search, {
        "Content-Length": String(data.length),
        "X-Goog-Upload-Offset": "0",
        "X-Goog-Upload-Command": "upload, finalize"
      }, data, function (err2, res2, buf2) {
        if (err2) return cb(err2);
        if (res2.statusCode >= 300) return cb(apiError(res2, buf2));
        var f;
        try { f = JSON.parse(buf2.toString("utf8")).file; } catch (e) { return cb(e); }
        waitActive(key, f, cb);
      });
    });
  }

  function waitActive(key, f, cb, tries) {
    tries = tries || 0;
    if (!f.state || f.state === "ACTIVE") return cb(null, f);
    if (f.state === "FAILED") return cb(new Error("Gemini could not process the audio file."));
    if (tries > 60) return cb(new Error("Gemini took too long to process the audio."));
    setTimeout(function () {
      call("GET", "/v1beta/" + f.name, { "x-goog-api-key": key }, null, function (err, res, buf) {
        if (err) return cb(err);
        if (res.statusCode >= 300) return cb(apiError(res, buf));
        waitActive(key, JSON.parse(buf.toString("utf8")), cb, tries + 1);
      });
    }, 2000);
  }

  function removeFile(key, f) {
    if (f && f.name) call("DELETE", "/v1beta/" + f.name, { "x-goog-api-key": key }, null, function () {});
  }

  var PROMPT = [
    "Transcribe the speech in this audio as subtitles.",
    "The speaker talks mostly in Sinhala, possibly mixed with English words.",
    "Rules:",
    "- Write Sinhala in correct Sinhala Unicode script with standard spelling, as it is actually spoken (do not translate, do not formalise).",
    "- Keep English words that the speaker says in English, in Latin letters.",
    "- One segment per subtitle line, at most about {MAX} characters, broken at natural pauses.",
    "- start and end are timestamps from the beginning of the audio in the form MM:SS.mmm (for example 01:07.250 is one minute seven and a quarter seconds), matching exactly when the words are spoken.",
    "- Segments must not overlap and must be in order. Do not leave out any speech. Skip music and silence.",
    "- If several people speak, set speaker to S1, S2 and so on; otherwise S1."
  ].join("\n");

  var SCHEMA = {
    type: "OBJECT",
    properties: {
      segments: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            start: { type: "STRING" },
            end: { type: "STRING" },
            text: { type: "STRING" },
            speaker: { type: "STRING" }
          },
          required: ["start", "end", "text"]
        }
      }
    },
    required: ["segments"]
  };

  /* opts: { key, model, file, mime, maxChars, onStatus } */
  function transcribe(opts, cb) {
    var status = opts.onStatus || function () {};
    status("Uploading audio to Gemini…");
    upload(opts.key, opts.file, opts.mime || "audio/wav", function (err, f) {
      if (err) return cb(err);
      status("Transcribing with " + opts.model + "…");
      var body = JSON.stringify({
        contents: [{ role: "user", parts: [
          { file_data: { mime_type: f.mimeType, file_uri: f.uri } },
          { text: PROMPT.replace("{MAX}", String(opts.maxChars || 42)) }
        ] }],
        generationConfig: { responseMimeType: "application/json", responseSchema: SCHEMA, temperature: 0.2 }
      });
      call("POST", "/v1beta/models/" + encodeURIComponent(opts.model) + ":generateContent", {
        "x-goog-api-key": opts.key, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body)
      }, body, function (err2, res, buf) {
        removeFile(opts.key, f);
        if (err2) return cb(err2);
        if (res.statusCode >= 300) return cb(apiError(res, buf));
        var segs;
        try {
          var j = JSON.parse(buf.toString("utf8"));
          var cand = j.candidates && j.candidates[0];
          if (!cand || !cand.content) return cb(new Error("Gemini returned no transcript" + (cand && cand.finishReason ? " (" + cand.finishReason + ")" : "") + "."));
          var text = cand.content.parts.map(function (p) { return p.text || ""; }).join("");
          segs = JSON.parse(text).segments || [];
        } catch (e) { return cb(new Error("Could not read Gemini's answer: " + e.message)); }
        cb(null, splitLong(clean(segs), opts.maxChars || 42));
      });
    });
  }

  /* Gemini often ignores the line-length rule, so long segments are split here:
     at sentence/comma breaks first, then between words, into pieces no longer than
     max characters. Each piece gets a share of the segment's time by its length. */
  function splitLong(segs, max) {
    var out = [];
    segs.forEach(function (s) {
      if (s.text.length <= max) { out.push(s); return; }
      var pieces = [], line = "";
      var tokens = s.text.split(/(?<=[.,!?;:…])\s+|\s+/).filter(Boolean);
      tokens.forEach(function (w) {
        var joined = line ? line + " " + w : w;
        if (line && joined.length > max) { pieces.push(line); line = w; }
        else line = joined;
        if (/[.!?…]$/.test(w) && line.length >= max * 0.5) { pieces.push(line); line = ""; }
      });
      if (line) {
        // a short tail rides with the line before it if they fit together loosely
        if (pieces.length && line.length < max * 0.3 && (pieces[pieces.length - 1] + " " + line).length <= max * 1.25) pieces[pieces.length - 1] += " " + line;
        else pieces.push(line);
      }
      var total = pieces.reduce(function (a, p) { return a + p.length; }, 0), t = s.start, span = s.end - s.start;
      pieces.forEach(function (p, i) {
        var e = i === pieces.length - 1 ? s.end : t + span * p.length / total;
        out.push({ start: t, end: e, text: p, speaker: s.speaker });
        t = e;
      });
    });
    return out;
  }

  /* "MM:SS.mmm", "H:MM:SS.mmm", "SS.mmm" or a number -> seconds. */
  function toSec(v) {
    if (typeof v === "number") return v;
    var parts = String(v).trim().replace(",", ".").split(":"), t = 0;
    for (var i = 0; i < parts.length; i++) t = t * 60 + parseFloat(parts[i]);
    return t;
  }

  /* Parse times, drop empties, keep speech order, clamp overlaps. */
  function clean(segs) {
    segs = segs.map(function (s) { return s && { start: toSec(s.start), end: toSec(s.end), text: String(s.text || "").trim(), speaker: s.speaker || "S1" }; })
      .filter(function (s) { return s && s.text && isFinite(s.start) && isFinite(s.end); })
      .sort(function (a, b) { return a.start - b.start; });
    for (var i = 0; i < segs.length; i++) {
      if (segs[i].end <= segs[i].start) segs[i].end = segs[i].start + 1;
      if (i + 1 < segs.length && segs[i].end > segs[i + 1].start) segs[i].end = Math.max(segs[i].start + 0.2, segs[i + 1].start);
    }
    return segs;
  }

  /* Text to speech. opts: { key, model, text, voice, style } -> WAV Buffer (24 kHz mono 16-bit). */
  function speak(opts, cb) {
    var prompt = (opts.style ? opts.style + ": " : "") + opts.text;
    var body = JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: opts.voice || "Kore" } } }
      }
    });
    call("POST", "/v1beta/models/" + encodeURIComponent(opts.model) + ":generateContent", {
      "x-goog-api-key": opts.key, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body)
    }, body, function (err, res, buf) {
      if (err) return cb(err);
      if (res.statusCode >= 300) return cb(apiError(res, buf));
      try {
        var j = JSON.parse(buf.toString("utf8"));
        var part = j.candidates[0].content.parts.filter(function (p) { return p.inlineData; })[0];
        var pcm = Buffer.from(part.inlineData.data, "base64");
        var rate = +(/rate=(\d+)/.exec(part.inlineData.mimeType || "") || [0, 24000])[1];
        cb(null, wav(pcm, rate));
      } catch (e) { cb(new Error("Gemini returned no audio: " + e.message)); }
    });
  }

  function wav(pcm, rate) {
    var h = Buffer.alloc(44);
    h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8);
    h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
    h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
    h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
    return Buffer.concat([h, pcm]);
  }

  /* Cheap key check: list models. */
  function testKey(key, cb) {
    call("GET", "/v1beta/models?pageSize=1", { "x-goog-api-key": key }, null, function (err, res, buf) {
      if (err) return cb(err);
      if (res.statusCode >= 300) return cb(apiError(res, buf));
      cb(null, true);
    });
  }

  var api = { transcribe: transcribe, speak: speak, testKey: testKey, clean: clean, splitLong: splitLong };
  root.Gemini = api; // the page needs the global even when Node is on
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
