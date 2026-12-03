/* js/apps/jam/app.js — the Jamieson Automation app: sign-in and the tab bar. Today + Customers & Leads are
   js/apps/jam/today.js, Quote is js/apps/jam/quote.js, the quote page (Book & Pay) is js/apps/quote-page.js.
   Spin-offs cover only the daily jobs; everything else is a link to j-Suite. */
AP.brandOf = function () { return "Jamieson Automation"; };
var VIEW = document.getElementById("view");

function apGo(view, arg) { AP.view = view; AP.arg = arg || null; window.scrollTo(0, 0); apLoadView(); }
function apLoadView() {
  if (!AP.tok) return apRender();
  if (AP.view === "today") return jtLoad().then(apRender, apFail);
  if (AP.view === "quote") return qpLoad(AP.arg);
  apRender();
}
function apFail(e) { AP.err = e.message; apRender(); }

function apRender() {
  if (!AP.tok) { VIEW.innerHTML = jaLoginView(); document.getElementById("tabs").hidden = true; return; }
  document.getElementById("tabs").hidden = false;
  ["today", "custs", "new"].forEach(function (k) { var b = document.getElementById("tab_" + k); if (b) b.className = AP.view === k ? "on" : ""; });
  var ob = apOutbox(), h = "";
  if (AP.err) h += '<div class="note bad" onclick="AP.err=\'\';apRender()">' + apEsc(AP.err) + ' ✕</div>';
  if (AP.msg) h += '<div class="note" onclick="AP.msg=\'\';apRender()">' + apEsc(AP.msg) + ' ✕</div>';
  if (ob.length) h += '<div class="note">⏳ ' + ob.length + ' waiting to send: ' + apEsc(ob.map(function (x) { return x.label; }).join(", ")) + ' <button class="btn" onclick="apFlush().then(apLoadView)">Send now</button></div>';
  if (AP.view === "today") h += jtTodayView();
  else if (AP.view === "custs") h += jtCustsView();
  else if (AP.view === "new") h += jqView();
  else if (AP.view === "quote") h += qpView();
  VIEW.innerHTML = h;
}

function jaLoginView() {
  return '<div class="card login"><h2>Sign in</h2><input id="lu" class="big" autocomplete="username" placeholder="Username"><input id="lp" class="big" type="password" autocomplete="current-password" placeholder="Password">'
    + '<button class="btn acc big" onclick="jaLogin()">Sign in</button><div class="sub">' + apEsc(AP.err) + '</div></div>';
}
function jaLogin() {
  AP.err = "";
  apLogin(document.getElementById("lu").value.trim(), document.getElementById("lp").value).then(function () { apGo("today"); apFlush(); }, function (e) { AP.err = e.status === 401 ? "Wrong username or password." : e.message; apRender(); });
}

apGo("today");
apFlush();
