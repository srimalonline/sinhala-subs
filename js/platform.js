/* Everything that differs between macOS and Windows lives here, so the rest of
   the panel never tests the platform itself. Exposes window.SSPlat. */
(function (root) {
  "use strict";
  var nreq = typeof cep_node !== "undefined" ? cep_node.require : require;
  var fs = nreq("fs"), path = nreq("path"), os = nreq("os");
  var win = process.platform === "win32";
  var env = process.env || {};

  function exists(p) { try { return !!p && fs.existsSync(p); } catch (e) { return false; } }

  /* file:// URL for a local path. "C:\a b\c.mp4" -> "file:///C:/a%20b/c.mp4" */
  function fileUrl(p) {
    var s = String(p).replace(/\\/g, "/");
    if (!/^\//.test(s)) s = "/" + s;
    return "file://" + encodeURI(s).replace(/#/g, "%23").replace(/\?/g, "%3F");
  }

  /* An executable on PATH or in the usual install places. "" if not found. */
  function findTool(name) {
    var exe = win ? name + ".exe" : name;
    var dirs = String(env.PATH || env.Path || "").split(win ? ";" : ":");
    if (win) {
      var la = env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
      dirs = dirs.concat([
        path.join(la, "Microsoft", "WinGet", "Links"),
        path.join(os.homedir(), "scoop", "shims"),
        "C:\\ProgramData\\chocolatey\\bin",
        "C:\\ffmpeg\\bin",
        path.join(env.ProgramFiles || "C:\\Program Files", "ffmpeg", "bin")
      ]);
    } else {
      dirs = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"].concat(dirs);
    }
    for (var i = 0; i < dirs.length; i++) {
      var d = dirs[i] && dirs[i].replace(/^"|"$/g, "");
      if (d && exists(path.join(d, exe))) return path.join(d, exe);
    }
    // WinGet without links: the package folder holds ffmpeg-<ver>\bin\ffmpeg.exe
    if (win) {
      try {
        var pk = path.join(env.LOCALAPPDATA || "", "Microsoft", "WinGet", "Packages");
        var hits = fs.readdirSync(pk).filter(function (d) { return d.toLowerCase().indexOf(name) >= 0; });
        for (var h = 0; h < hits.length; h++) {
          var sub = fs.readdirSync(path.join(pk, hits[h]));
          for (var s = 0; s < sub.length; s++) {
            var c = path.join(pk, hits[h], sub[s], "bin", exe);
            if (exists(c)) return c;
          }
        }
      } catch (e) {}
    }
    return "";
  }

  /* Premiere's resource folders, newest-matching first. On macOS this is the
     app bundle's Contents folder; on Windows the install folder. Both hold
     Settings/EncoderPresets and MediaIO/systempresets. */
  function premiereRoots(major) {
    var out = [], want = major ? String(2000 + major) : "";
    function add(p, first) { if (exists(p) && out.indexOf(p) < 0) { if (first) out.unshift(p); else out.push(p); } }
    var ep = process.execPath || "";
    if (win) {
      var m = ep.match(/^(.*?Adobe Premiere Pro[^\\\/]*)/i);
      if (m) add(m[1], true);
      [env.ProgramFiles, env["ProgramW6432"], "C:\\Program Files"].forEach(function (pf) {
        if (!pf) return;
        var base = path.join(pf, "Adobe");
        try {
          fs.readdirSync(base).filter(function (d) { return /^Adobe Premiere Pro/i.test(d); }).forEach(function (d) {
            add(path.join(base, d), want && d.indexOf(want) >= 0);
          });
        } catch (e) {}
      });
    } else {
      var i = ep.indexOf(".app/");
      if (i > 0) add(path.join(ep.slice(0, i + 4), "Contents"), true);
      try {
        fs.readdirSync("/Applications").filter(function (d) { return /^Adobe Premiere Pro/.test(d); }).forEach(function (d) {
          add(path.join("/Applications", d, d + ".app", "Contents"), want && d.indexOf(want) >= 0);
        });
      } catch (e) {}
    }
    return out;
  }

  /* The Premiere root a preset file sits in: <root>/Settings/EncoderPresets/x.epr */
  function rootOfPreset(presetFile) {
    return presetFile ? path.dirname(path.dirname(path.dirname(presetFile))) : "";
  }

  var fontDirs = win
    ? [path.join(env.WINDIR || "C:\\Windows", "Fonts"),
       path.join(env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Microsoft", "Windows", "Fonts")]
    : [path.join(os.homedir(), "Library/Fonts"), "/Library/Fonts", "/System/Library/Fonts", "/System/Library/Fonts/Supplemental"];

  var api = {
    win: win,
    mac: process.platform === "darwin",
    fileUrl: fileUrl,
    findTool: findTool,
    premiereRoots: premiereRoots,
    rootOfPreset: rootOfPreset,
    fontDirs: fontDirs,
    videosDir: path.join(os.homedir(), win ? "Videos" : "Movies"),
    mod: win ? "Ctrl" : "⌘",
    /* Fast H.264 for the scrub proxy: the Mac's hardware encoder, libx264 elsewhere. */
    h264Args: win
      ? ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-g", "15"]
      : ["-c:v", "h264_videotoolbox", "-b:v", "4000k", "-g", "15"],
    ffmpegHint: win ? "winget install ffmpeg" : "brew install ffmpeg"
  };
  root.SSPlat = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : this);
