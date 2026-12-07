/* OBX Junk Co. crew app — sign-in, today's jobs, the clock, Help. Loaded last by junk.html. */
function jkGo(v, id) { JK.view = v; JK.jobId = id || null; JK.draft = null; JK.msg = ""; jkRender(); window.scrollTo(0, 0); }

/* what the crew is told about location: in the Android app the truck is tracked while clocked in; in a browser only actions are stamped */
function jkLocNote() { return typeof JKN !== "undefined" && JKN.on && !JK.tok ? "The truck's location is tracked while anyone is clocked in." : "Location is saved with clock and job actions."; }

function jkLoginHTML() {
  return '<h1>Crew sign-in</h1><div class="card"><label for="jk_u">Username</label><input id="jk_u" autocomplete="username" autocapitalize="none">' +
    '<label for="jk_p">Password</label><input id="jk_p" type="password" autocomplete="current-password">' +
    '<button class="btn acc wide" style="margin-top:14px" onclick="jkSignIn()">Sign in</button>' + (JK.msg ? '<p class="err">' + jkEsc(JK.msg) + '</p>' : "") + '</div>';
}
function jkSignIn() {
  var u = document.getElementById("jk_u").value.trim(), p = document.getElementById("jk_p").value;
  if (!u || !p) { JK.msg = "Enter your username and password."; return jkRender(); }
  JK.msg = ""; jkLogin(u, p).then(jkRefresh, function (e) { JK.msg = e.status === 401 ? "Wrong username or password." : e.message; jkRender(); });
}

function jkListHTML() {
  var d = JK.data, h = '<h1>Today</h1><div class="muted">Signed in as ' + jkEsc(d.me.name) + ' · ' + (typeof JKN !== "undefined" && JKN.on && !JK.tok ? '<a href="#" onclick="jknSwitch();return false">Not ' + jkEsc(d.me.name) + '? Switch</a>' : '<a href="#" onclick="jkLogout();return false">Sign out</a>') + ' · <a href="#" onclick="jkRefresh();return false">Refresh</a></div><div class="muted small">' + jkLocNote() + '</div>';
  h += typeof jkNewBtnHTML === "function" ? jkNewBtnHTML() + jkSavedHTML() : "";
  if (!d.jobs.length) h += '<div class="card" style="margin-top:12px">No jobs on the schedule today. Ray adds them in j-Suite.</div>';
  d.jobs.forEach(function (j) {
    var s = j.state.status || {}, pc = typeof jkPaidChip === "function" ? jkPaidChip(j) : "", chip = pc ? pc : j.state.pay ? '<span class="chip ok">Paid</span>' : s.done ? '<span class="chip ok">Done</span>' : s.started ? '<span class="chip warn">Working</span>' : s.arrived ? '<span class="chip warn">On site</span>' : (j.date < d.day ? '<span class="chip warn">From ' + jkEsc(j.date) + '</span>' : "");
    h += '<button class="card job" style="margin-top:10px" onclick="jkGo(\'job\',\'' + jkEsc(j.id) + '\')"><div class="row"><span class="t grow">' + jkEsc(j.customer || j.title) + '</span>' + chip + '</div>' +
      '<div class="muted">' + (j.time ? jkEsc(j.time) + " · " : "") + jkEsc(j.address || "") + '</div><div class="muted small">' + jkEsc(j.title) + '</div>' + (j.keep && j.keep.length ? '<span class="chip warn">♻️ Keep ' + j.keep.length + ' for resale</span>' : "") + '</button>';
  });
  return h;
}

function jkClockPill() {
  var b = document.getElementById("clock"); if (!b) return;
  if (!JK.data) { b.style.display = "none"; return; }
  var c = JK.data.clock; b.style.display = "";
  if (c) { var m = Math.max(0, Math.round((Date.now() - c.clockIn) / 60000)); b.className = "pill on"; b.textContent = "⏱ " + Math.floor(m / 60) + "h " + (m % 60) + "m · Clock out"; }
  else { b.className = "pill"; b.textContent = "⏱ Clock in"; }
  b.onclick = function () {
    var out = !!JK.data.clock; if (!confirm(out ? "Clock out now?" : "Clock in now?")) return;
    jkAct({ act: out ? "clockout" : "clockin", jobId: JK.view === "job" ? JK.jobId : undefined }).then(function () {
      if (typeof JKN !== "undefined" && JKN.on && !JK.tok) { jknTracking(); if (out) return jknSwitch(); }   // after a clock-out the tablet asks who's working again
      jkRender();
    }, function (e) { JK.msg = e.message; jkRender(); });
  };
}

/* HELP: a question + optional photo to the "Truck" thread Ray reads in j-Suite */
var JK_HELP = { photo: null };
function jkHelpOpen() {
  var s = document.getElementById("sheet"); s.hidden = false;
  s.innerHTML = '<div class="in"><h1>Ask for help</h1><div class="muted">Goes to Ray. Add a photo if it helps.</div><label for="jk_q">What\'s going on?</label><textarea id="jk_q"></textarea>' +
    '<div class="row" style="margin-top:10px"><button class="btn ghost grow" onclick="jkHelpPhoto()">' + (JK_HELP.photo ? "✅ Photo added" : "📷 Add photo") + '</button><button class="btn acc grow" onclick="jkHelpSend()">Send</button></div>' +
    '<button class="btn ghost wide" style="margin-top:8px" onclick="jkHelpClose()">Cancel</button><p id="jk_herr" class="err"></p></div>';
}
function jkHelpClose() { JK_HELP.photo = null; document.getElementById("sheet").hidden = true; }
function jkHelpPhoto() { var t = (document.getElementById("jk_q") || {}).value || ""; jkPickPhoto().then(function (id) { JK_HELP.photo = id; jkHelpOpen(); document.getElementById("jk_q").value = t; }, function () {}); }
function jkHelpSend() {
  var t = (document.getElementById("jk_q") || {}).value || "";
  jkHelp({ text: t, photoId: JK_HELP.photo || undefined, jobId: JK.view === "job" ? JK.jobId : undefined }).then(function () { jkHelpClose(); JK.msg = "Sent to Ray."; jkRender(); }, function (e) { document.getElementById("jk_herr").textContent = e.message; });
}

function jkRender() {
  var v = document.getElementById("view"), hb = document.getElementById("helpbtn");
  if (typeof JKN !== "undefined" && JKN.on && !JK.tok) {   // the truck tablet: pair once, then Who's working? (no passwords). Ray's phone signs in instead.
    if (!JK.devTok && JK.ownerLogin) { hb.style.display = "none"; v.innerHTML = jkLoginHTML() + '<button class="btn ghost wide" style="margin-top:10px" onclick="JK.ownerLogin=false;JK.msg=\'\';jkRender()">← Pair a truck tablet instead</button>'; JK.data = null; jkClockPill(); return; }
    if (!JK.devTok) { hb.style.display = "none"; v.innerHTML = jknPairHTML(); JK.data = null; jkClockPill(); return; }
    if (!JK.person) { hb.style.display = "none"; v.innerHTML = jknPickHTML(); JK.data = null; jkClockPill(); return; }
  } else if (!JK.tok) { hb.style.display = "none"; v.innerHTML = jkLoginHTML(); jkClockPill(); return; }
  if (!JK.data) { v.innerHTML = '<p class="muted pad">Loading…</p>' + (JK.msg ? '<p class="err pad">' + jkEsc(JK.msg) + '</p><button class="btn wide" onclick="jkRefresh()">Try again</button>' : ""); return; }
  hb.style.display = ""; hb.onclick = jkHelpOpen;
  var j = JK.view === "job" ? jkJob() : null;
  var msg = JK.msg ? '<p class="' + (/^(Sent|Saved)/.test(JK.msg) ? "chip ok" : "err") + '">' + jkEsc(JK.msg) + '</p>' : "";
  v.innerHTML = msg + (JK.view === "new" ? jkNewHTML() : j ? jkJobHTML(j) : jkListHTML());
  jkClockPill();
}
function jkRefresh() {
  JK.msg = "";
  return jkLoad().then(function () { if (typeof JKN !== "undefined" && JKN.on && !JK.tok) jknTracking(); if (typeof jkOwnerCheck === "function") jkOwnerCheck(); if (JK.view !== "new") jkRender(); }, function (e) {
    if (typeof JKN !== "undefined" && JKN.on && !JK.tok && e.status === 403) { JK.msg = e.message; JKN_CREW = null; if (/pick/i.test(e.message)) return jknSwitch(); JK.devTok = ""; try { window.JunkNative.setDeviceToken(""); } catch (x) {} JK.msg = "This tablet isn't paired any more. Pair it again."; return jkRender(); }
    if (e.status === 401 || e.status === 403) { JK.tok = ""; try { localStorage.removeItem("junk_tok"); } catch (x) {} JK.msg = e.status === 403 ? "This account can't use the crew app. Ask Ray." : "Please sign in again."; }
    else JK.msg = e.message;
    jkRender();
  });
}
setInterval(function () { if (JK.data && JK.data.clock) jkClockPill(); }, 60000);
document.addEventListener("visibilitychange", function () { if (!document.hidden && (JK.tok || JK.person) && !JK.draft && JK.view !== "new") jkRefresh(); });
jkRender(); if (JK.tok || JK.person) jkRefresh();
