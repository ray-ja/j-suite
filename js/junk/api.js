/* OBX Junk Co. crew app — talking to the server. Plain script (no modules, no build). Crew-scoped endpoints only:
   the tablet never downloads the full j-Suite store. */
var JK = { tok: "", me: null, data: null, view: "list", jobId: null, draft: null, busy: false, msg: "" };
try { JK.tok = localStorage.getItem("junk_tok") || ""; } catch (e) {}

function jkEsc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function jkMoney(n) { n = Math.round((+n || 0) * 100) / 100; return "$" + (n % 1 ? n.toFixed(2) : String(n)); }
function jkTime(ms) { return ms ? new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : ""; }

function jkFetch(method, url, body) {
  var h = { "Content-Type": "application/json" };
  if (JK.tok) h.Authorization = "Bearer " + JK.tok;   // a browser, or Ray's phone in owner mode (never set on a paired tablet)
  else if (JK.devTok) { h.Authorization = "Device " + JK.devTok; if (JK.person && JK.person.sess) h["X-Junk-Session"] = JK.person.sess; }   // the truck tablet (js/junk/native.js): the session from the person's PIN
  return fetch(url, { method: method, headers: h, body: body ? JSON.stringify(body) : undefined, cache: "no-store" })
    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || ("error " + r.status)); e.status = r.status; throw e; } return j; }); }, function () { throw new Error("No signal. Check the hotspot and try again."); });
}
function jkLogin(user, pass) {
  return jkFetch("POST", "/login", { username: user, password: pass }).then(function (j) {
    if (!j.token) throw new Error("Sign-in failed");
    JK.tok = j.token; try { localStorage.setItem("junk_tok", j.token); } catch (e) {}
    if (typeof JKN === "undefined" || !JKN.on) return;
    // the app: owner/admin only (crew use the tablet's pair + PIN). The junk owner API refuses anyone else.
    return jkFetch("GET", "/api/app/junk/today").then(function () {
      JK.devTok = ""; JK.person = null; JK.ownerLogin = false; try { window.JunkNative.setDeviceToken(""); } catch (e) {}
    }, function (e) {
      JK.tok = ""; try { localStorage.removeItem("junk_tok"); } catch (x) {}
      var err = new Error(e.status === 403 || e.status === 401 ? "This sign-in is for Ray and admins. Crew: use the truck tablet." : e.message); err.status = 0; throw err;
    });
  });
}
function jkLogout() { JK.tok = ""; JK.data = null; if (typeof JK_OWNER !== "undefined") { JK_OWNER = null; JK_NJ = null; JK_SAVED = null; } JK.view = "list"; try { localStorage.removeItem("junk_tok"); } catch (e) {} jkRender(); }
function jkLoad() { return jkFetch("GET", "/api/junk/today").then(function (j) { JK.data = j; JK.me = j.me; return j; }); }
/* GPS stamp for clock, status and payment actions: one-shot, high accuracy, 10 s cap. Never blocks the action:
   denied, no GPS chip (the TB301FU may be Wi-Fi location only) or a timeout all resolve to null. */
var JK_GEO_ACTS = ["clockin", "clockout", "arrived", "started", "done", "pay"];
function jkGeo() {
  if (typeof JKN !== "undefined" && JKN.on) return jknGeo();   // the Android app: GPS + network location from the tablet
  return new Promise(function (ok) {
    if (!navigator.geolocation) return ok(null);
    var done = false, fin = function (v) { if (!done) { done = true; ok(v); } };
    setTimeout(function () { fin(null); }, 11000);
    try {
      navigator.geolocation.getCurrentPosition(function (p) {
        fin({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, at: p.timestamp || Date.now() });
      }, function () { fin(null); }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
    } catch (e) { fin(null); }
  });
}
function jkAct(body) {
  if (JK_GEO_ACTS.indexOf(body.act) >= 0 && !body.geo) return jkGeo().then(function (g) { if (g) body.geo = g; return jkAct2(body); });
  return jkAct2(body);
}
function jkAct2(body) {
  return jkFetch("POST", "/api/junk/act", body).then(function (j) {
    if (j.job && JK.data) JK.data.jobs = JK.data.jobs.map(function (x) { return x.id === j.job.id ? j.job : x; });
    if ("clock" in j && JK.data) JK.data.clock = j.clock;
    return j;
  });
}
function jkHelp(body) { return jkFetch("POST", "/api/junk/help", body); }

/* photos: shrink on the tablet first (a 4 MB camera shot over a hotspot is slow), then the shared /api/upload */
function jkShrink(file) {
  return new Promise(function (ok, bad) {
    var img = new Image(), url = URL.createObjectURL(file);
    img.onload = function () {
      var max = 1600, w = img.naturalWidth, h = img.naturalHeight, s = Math.min(1, max / Math.max(w, h));
      var c = document.createElement("canvas"); c.width = Math.round(w * s); c.height = Math.round(h * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      ok(c.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = function () { URL.revokeObjectURL(url); bad(new Error("Couldn't read that photo")); };
    img.src = url;
  });
}
function jkUpload(file) {
  return jkShrink(file).then(function (dataUrl) { return jkFetch("POST", JK.devTok ? "/api/junk/upload" : "/api/upload", { dataUrl: dataUrl }); }).then(function (j) { if (!j.id) throw new Error("Upload failed"); return j.id; });
}
/* pick a photo from the camera, upload it, hand back its id */
function jkPickPhoto() {
  return new Promise(function (ok, bad) {
    var inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*"; inp.capture = "environment";
    inp.onchange = function () { var f = inp.files && inp.files[0]; if (!f) return bad(new Error("No photo")); jkUpload(f).then(ok, bad); };
    inp.click();
  });
}
