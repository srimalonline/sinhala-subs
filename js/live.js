/* Live preview on the Subtitles tab: the frame under Premiere's playhead with the
   caption drawn on it in the Style tab's look. Follows Premiere's own playhead too,
   so scrubbing the Premiere timeline shows the exact line here. */
(function () {
  "use strict";
  var nreq = typeof cep_node !== "undefined" ? cep_node.require : require;
  var path = nreq("path"), fs = nreq("fs");
  var $ = function (id) { return document.getElementById(id); };
  var App = window.SSApp, St = window.SSStyle;
  var cv = $("live"), ctx = cv.getContext("2d");
  var frame = null, frameAt = null, grabbing = false, grabAgain = false, grabTimer = null, lastFile = null;

  function size() {
    var i = App.info(), W = (i && i.width) || 1920, H = (i && i.height) || 1080;
    var scale = Math.min(1, 720 / Math.max(W, H));
    cv.width = Math.round(W * scale); cv.height = Math.round(H * scale);
    var maxH = 300, wrapW = $("liveWrap").clientWidth || 380;
    var h = Math.min(maxH, wrapW * H / W);
    cv.style.height = h + "px"; cv.style.width = (h * W / H) + "px";
  }

  function draw() {
    if ($("editor").classList.contains("hidden")) return;
    var W = cv.width, H = cv.height, t = App.cur(), S = App.state();
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
    if (frame && $("liveFrame").checked) ctx.drawImage(frame, 0, 0, W, H);
    else { ctx.fillStyle = "#151515"; ctx.fillRect(0, 0, W, H); }
    var drew = CapStyle.drawFrame(ctx, W, H, t, S.segs, St.style(), { fam: St.fam(), fm: St.fm(), clear: false });
    var tag = fmt(S.offset + t);
    if (!drew) tag += " · no line here";
    if (frame && frameAt !== null && Math.abs(frameAt - t) > 0.25 && $("liveFrame").checked) tag += " · frame updates when you stop";
    $("liveTag").textContent = tag;
  }
  function fmt(s) { s = Math.max(0, s); var m = Math.floor(s / 60), r = s - m * 60; return m + ":" + (r < 10 ? "0" : "") + r.toFixed(2); }

  /* grab a fresh frame once the playhead settles; never two at once */
  function scheduleGrab() {
    if (!$("liveFrame").checked || !App.info()) return;
    clearTimeout(grabTimer);
    grabTimer = setTimeout(grab, App.playing() ? 900 : 160);
  }
  function grab() {
    if (grabbing) { grabAgain = true; return; }
    if (App.playing()) return;
    grabbing = true;
    var want = App.cur(), out = path.join(App.tmp, "live-" + Date.now());
    App.host("ssGrabFrame", [out]).then(function (r) {
      var img = new Image();
      img.onload = function () {
        frame = img; frameAt = want; draw();
        if (lastFile && lastFile !== r.path) { try { fs.unlinkSync(lastFile); } catch (e) {} }
        lastFile = r.path;
      };
      img.src = "file://" + encodeURI(r.path);
    }).catch(function () {}).then(function () {
      grabbing = false;
      if (grabAgain) { grabAgain = false; scheduleGrab(); }
    });
  }

  /* follow Premiere's playhead when the panel is idle */
  var lastHost = null;
  setInterval(function () {
    if (!$("followPlay").checked || App.busy() || !App.info() || document.hidden) return;
    if ($("editor").classList.contains("hidden")) return;
    App.host("ssGetPlayhead").then(function (r) {
      if (App.busy()) return;
      if (lastHost !== null && Math.abs(r.t - lastHost) < 0.001) return;
      lastHost = r.t;
      var t = r.t - App.state().offset;
      if (t < -0.05 || t > App.dur() + 0.05) { $("liveTag").textContent = fmt(r.t) + " · outside the transcribed part"; return; }
      if (Math.abs(t - App.cur()) > 0.02) App.follow(t);
    }).catch(function () {});
  }, 250);

  App.onTime(function () { draw(); scheduleGrab(); });
  App.onEdit(draw);
  App.onInfo(function () { size(); draw(); scheduleGrab(); });
  St.onChange(draw);
  $("liveFrame").addEventListener("change", function () { draw(); scheduleGrab(); });
  window.addEventListener("resize", function () { size(); draw(); });
  size();
})();
