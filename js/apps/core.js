/* js/apps/core.js — shared plumbing for the spin-off apps (obx.html …). Plain script, no modules, no build.
   Sign-in uses the normal j-Suite login (a per-user Bearer token). The phone never downloads the store: every
   screen asks /api/app/<app>/* for just what it shows, and keeps the last answer as a read cache for no-signal.
   Writes go through an OUTBOX: each carries ids chosen here (quote, customer, job, payment) plus an op id, so a
   replay after a dropped connection updates the same records on the server instead of duplicating them. */
var AP = { app: document.body.getAttribute("data-app") || "obx", tok: "", me: null, view: "today", arg: null, msg: "", err: "", flushing: false, onSent: null };
try { AP.tok = localStorage.getItem("apps_tok") || ""; } catch (e) {}

function apEsc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function apMoney(n) { n = Math.round((+n || 0) * 100) / 100; return "$" + (n % 1 ? n.toFixed(2) : String(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
function apId(p) { var r = ""; try { var a = new Uint8Array(6); crypto.getRandomValues(a); for (var i = 0; i < a.length; i++) r += ("0" + a[i].toString(16)).slice(-2); } catch (e) { r = Math.random().toString(16).slice(2, 14); } return p + "_" + Date.now().toString(36) + r; }
function apTel(p) { return "tel:" + String(p || "").replace(/[^\d+]/g, ""); }
function apMap(a) { return "https://maps.google.com/?q=" + encodeURIComponent(a || ""); }
function apToday() { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
function apDay(d) { if (!d) return ""; var t = new Date(d + "T12:00:00"); return d === apToday() ? "Today" : t.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }); }
function apTime(t) { if (!t) return ""; var h = +t.slice(0, 2), m = t.slice(3, 5); return (h % 12 || 12) + (m !== "00" ? ":" + m : "") + (h < 12 ? "am" : "pm"); }

/* --- read cache: the last good answer per screen, for no-signal --- */
function apCacheGet(k) { try { return JSON.parse(localStorage.getItem("apps_c_" + AP.app + "_" + k) || "null"); } catch (e) { return null; } }
function apCacheSet(k, v) { try { localStorage.setItem("apps_c_" + AP.app + "_" + k, JSON.stringify(v)); } catch (e) {} }

function apFetch(method, url, body) {
  var h = { "Content-Type": "application/json" }; if (AP.tok) h.Authorization = "Bearer " + AP.tok;
  return fetch(url, { method: method, headers: h, body: body ? JSON.stringify(body) : undefined, cache: "no-store" }).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (j) {
      if (r.status === 401) { apSignOut(); }
      if (!r.ok) { var e = new Error(j.error || ("error " + r.status)); e.status = r.status; throw e; }
      return j;
    });
  }, function () { var e = new Error("No signal."); e.offline = true; throw e; });
}
function apGet(route, cacheKey) {
  return apFetch("GET", "/api/app/" + AP.app + "/" + route).then(function (j) { if (cacheKey) apCacheSet(cacheKey, j); return j; }, function (e) {
    var c = cacheKey && apCacheGet(cacheKey); if (e.offline && c) { c._stale = true; return c; } throw e;
  });
}
function apLogin(user, pass) {
  return apFetch("POST", "/login", { username: user, password: pass }).then(function (j) {
    if (!j.token) throw new Error("Sign-in failed"); if (j.user && j.user.junkOnly) throw new Error("This login is for the truck tablet.");
    AP.tok = j.token; try { localStorage.setItem("apps_tok", j.token); } catch (e) {}
  });
}
function apSignOut() { AP.tok = ""; AP.me = null; try { localStorage.removeItem("apps_tok"); } catch (e) {} }

/* --- the outbox --- */
function apOutbox() { try { return JSON.parse(localStorage.getItem("apps_ob_" + AP.app) || "[]"); } catch (e) { return []; } }
function apOutboxSave(list) { try { localStorage.setItem("apps_ob_" + AP.app, JSON.stringify(list)); } catch (e) {} }
/* queue a write and try to send it now. Resolves with the server's answer, or {queued:true} with no signal.
   Rejects on a refusal (4xx): that item is dropped, since replaying it would be refused again. */
function apSend(route, body, label) {
  body.op = apId("op");
  var list = apOutbox(); list.push({ op: body.op, route: route, body: body, label: label || route, at: Date.now() }); apOutboxSave(list);
  return apFlush().then(function (res) {
    if (res[body.op] && res[body.op].ok) return res[body.op].result;
    if (res[body.op] && res[body.op].error) throw res[body.op].error;
    return { queued: true };
  });
}
function apFlush() {
  var out = {};
  if (AP.flushing || !AP.tok) return Promise.resolve(out);
  AP.flushing = true;
  function next() {
    var list = apOutbox(); if (!list.length) return out;
    var it = list[0];
    return apFetch("POST", "/api/app/" + AP.app + "/" + it.route, it.body).then(function (j) {
      apOutboxSave(apOutbox().filter(function (x) { return x.op !== it.op; })); out[it.op] = { ok: true, result: j };
      if (AP.onSent) try { AP.onSent(it, j); } catch (e) {}
      return next();
    }, function (e) {
      if (e.offline || !e.status || e.status >= 500 || e.status === 401) return out;   // keep it; try again later
      apOutboxSave(apOutbox().filter(function (x) { return x.op !== it.op; })); out[it.op] = { error: e };
      AP.err = it.label + ": " + e.message;
      return next();
    });
  }
  return Promise.resolve().then(next).then(function (r) { AP.flushing = false; return r; }, function () { AP.flushing = false; return out; });
}
window.addEventListener("online", function () { apFlush().then(function () { if (typeof apRender === "function") apRender(); }); });
setInterval(function () { if (apOutbox().length) apFlush().then(function () { if (typeof apRender === "function") apRender(); }); }, 30000);
if ("serviceWorker" in navigator && window.isSecureContext) { try { navigator.serviceWorker.register("/sw.js"); } catch (e) {} }   // the main app's network-first worker: last-seen pages open with no signal

/* --- small view helpers --- */
function apStep(label, sub, val, onMinus, onPlus) {
  return '<div class="step"><div class="grow"><b>' + apEsc(label) + '</b>' + (sub ? '<div class="sub">' + apEsc(sub) + '</div>' : '') + '</div>'
    + '<button class="sq" onclick="' + onMinus + '">−</button><b class="n">' + val + '</b><button class="sq' + (val ? " on" : "") + '" onclick="' + onPlus + '">+</button></div>';
}
function apMoneyStrip(m) {
  if (!m || !m.price) return "";
  return '<div class="strip"><span>Cost <b>' + apMoney(m.cost) + '</b></span><span>Profit <b>' + apMoney(m.profit) + '</b></span><span class="' + (m.underFloor ? "warn" : "") + '">Margin <b>' + Math.round(m.margin * 100) + '%</b></span></div>'
    + (m.underFloor ? '<div class="warn">Under the 35% margin floor.</div>' : '');
}
