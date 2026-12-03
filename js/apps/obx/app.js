/* js/apps/obx/app.js — the OBX sales app: sign-in and the tab bar. The quote page (Book & Pay) is js/apps/quote-page.js.
   Spin-offs cover only the daily jobs; everything else is a link to j-Suite. */
AP.brandOf = function (q) { return q && q.kind === "junk" ? "OBX Junk Co." : "OBX Lot Solutions"; };
var VIEW = document.getElementById("view");

function apGo(view, arg) { AP.view = view; AP.arg = arg || null; window.scrollTo(0, 0); apLoadView(); }
function apLoadView() {
  if (!AP.tok) return apRender();
  if (AP.view === "today") return otLoad().then(apRender, apFail);
  if (AP.view === "quote") return qpLoad(AP.arg);
  if (AP.view === "pay") { apRender(); return prLoad().then(apRender, apFail); }
  if (AP.view === "new" && !(OT.data && OT.data.junk)) return otLoad().then(apRender, apRender);
  apRender();
}
function apFail(e) { AP.err = e.message; apRender(); }

function apRender() {
  if (!AP.tok) { VIEW.innerHTML = oaLoginView(); document.getElementById("tabs").hidden = true; return; }
  document.getElementById("tabs").hidden = false;
  var pb = document.getElementById("tab_pay"); if (pb) pb.hidden = !(AP.me && AP.me.role === "owner");   // owner only (the server refuses anyone else)
  ["today", "custs", "new", "pay"].forEach(function (k) { var b = document.getElementById("tab_" + k); if (b) b.className = AP.view === k ? "on" : ""; });
  var ob = apOutbox(), h = "";
  if (AP.err) h += '<div class="note bad" onclick="AP.err=\'\';apRender()">' + apEsc(AP.err) + ' ✕</div>';
  if (AP.msg) h += '<div class="note" onclick="AP.msg=\'\';apRender()">' + apEsc(AP.msg) + ' ✕</div>';
  if (ob.length) h += '<div class="note">⏳ ' + ob.length + ' waiting to send: ' + apEsc(ob.map(function (x) { return x.label; }).join(", ")) + ' <button class="btn" onclick="apFlush().then(apLoadView)">Send now</button></div>';
  if (AP.view === "today") h += otTodayView();
  else if (AP.view === "custs") h += otCustsView();
  else if (AP.view === "new") h += oqView();
  else if (AP.view === "quote") h += qpView();
  else if (AP.view === "pay") h += prView();
  VIEW.innerHTML = h;
}

/* --- sign in (the normal j-Suite login) --- */
function oaLoginView() {
  return '<div class="card login"><h2>Sign in</h2><input id="lu" class="big" autocomplete="username" placeholder="Username"><input id="lp" class="big" type="password" autocomplete="current-password" placeholder="Password">'
    + '<button class="btn acc big" onclick="oaLogin()">Sign in</button><div class="sub">' + apEsc(AP.err) + '</div></div>';
}
function oaLogin() {
  AP.err = "";
  apLogin(document.getElementById("lu").value.trim(), document.getElementById("lp").value).then(function () { apGo("today"); apFlush(); }, function (e) { AP.err = e.status === 401 ? "Wrong username or password." : e.message; apRender(); });
}

apGo("today");
apFlush();
