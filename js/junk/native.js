/* OBX Junk Co. crew app — the Android app's bridge (window.JunkNative, added by the app's WebView). In a plain
   browser JKN.on is false and nothing here changes how the page works.
   Inside the app (Ray, 2026-12-02: no passwords, the truck keys are the security, but always know WHO):
   - the tablet holds one DEVICE token (paired once with a 6-digit code from j-Suite → Team),
   - "Who's working?" is asked when the app opens, after 10+ minutes away, and after every clock-out,
   - picking a name asks for that person's 4-digit PIN (set the first time; Ray, "Pin"). A right PIN gets a person
     SESSION (X-Junk-Session) the server takes the actor from, and a TRACK token for the GPS service. Five wrong
     PINs lock that person on this tablet for 5 minutes. Switching people or clocking out ends the session,
   - location comes from the app (GPS + network), and Square opens with the amount filled in. */
var JKN = { on: false, cbs: {}, n: 0 };
try { JKN.on = !!(window.JunkNative && typeof window.JunkNative.getDeviceToken === "function"); } catch (e) {}
if (JKN.on) {
  try { JK.devTok = window.JunkNative.getDeviceToken() || ""; } catch (e) { JK.devTok = ""; }
  JK.person = null;   // never remembered across app launches: asked again every time
  if (JK.devTok) JK.tok = "";   // a paired TABLET never holds an owner login; Ray's phone (no device token) keeps his
}
/* Ray's phone runs the same app in OWNER mode: his own j-Suite login (owner/admin only), the owner screens, no person
   picker and no truck tracking. A device never holds both: owner sign-in drops the device token, pairing drops the login. */
function jknOwner() { return JKN.on && !!JK.tok; }
function jknOwnerSignIn() { JK.ownerLogin = true; JK.msg = ""; jkRender(); }
/* call an async bridge method; the app answers through window.jkNativeCb(id, json) */
function jknCall(fn, args, timeoutMs) {
  return new Promise(function (ok) {
    var id = String(++JKN.n), done = false, fin = function (v) { if (!done) { done = true; delete JKN.cbs[id]; ok(v); } };
    JKN.cbs[id] = fin;
    if (timeoutMs) setTimeout(function () { fin(null); }, timeoutMs);
    try { window.JunkNative[fn].apply(window.JunkNative, (args || []).concat([id])); } catch (e) { fin(null); }
  });
}
window.jkNativeCb = function (id, json) { var f = JKN.cbs[id]; if (!f) return; var v = null; try { v = JSON.parse(json); } catch (e) {} f(v); };
/* the app calls this when it comes back after 10+ minutes away: ask who's working again */
window.jkForcePick = function () { if (!JKN.on) return; jknLock(); JK.data = null; JK.view = "list"; JK.draft = null; jkRender(); };

function jknPerson(p) {
  JK.person = p || null;   // {id, name, sess, trk}; the tokens stay in the page, the app only hears id + name
  try { window.JunkNative.setPerson(p ? JSON.stringify({ id: p.id, name: p.name }) : ""); } catch (e) {}
}
/* end the person session on the server (best effort) and forget it here */
function jknLock() {
  var p = JK.person; jknPerson(null); JKN_PIN = null;
  if (p && p.sess && JK.devTok) {
    try { fetch("/api/junk/lock", { method: "POST", headers: { "Authorization": "Device " + JK.devTok, "X-Junk-Session": p.sess }, cache: "no-store" }).catch(function () {}); } catch (e) {}
  }
}
/* the foreground tracking service runs while the picked person is clocked in (it keeps its own copy of who) */
function jknTracking() {
  if (!JKN.on || jknOwner() || !JK.data || !JK.person) return;
  var on = JK.data.truck && JK.data.truck.on && JK.data.truck.on.length;   // the TRUCK is tracked while anyone is clocked in on this tablet
  try { window.JunkNative.setTracking(on ? "1" : "", JK.person.trk || "truck"); } catch (e) {}   // the GPS service carries the person's track token, not a bare id
}

/* ---- screens: pair the tablet, then Who's working? ---- */
function jknPairHTML() {
  return '<h1>Set up this tablet</h1><div class="card"><div class="muted">Ray: in j-Suite open Team → Truck tablet → Pair truck tablet, and type the 6-digit code here. You only do this once.</div>' +
    '<label for="jk_code">Pairing code</label><input id="jk_code" inputmode="numeric" maxlength="6" autocomplete="off" style="font-size:28px;letter-spacing:6px">' +
    '<label for="jk_dn">Tablet name</label><input id="jk_dn" value="F-150 tablet">' +
    '<button class="btn acc wide" style="margin-top:14px" onclick="jknPair()">Pair</button>' + (JK.msg ? '<p class="err">' + jkEsc(JK.msg) + '</p>' : "") + '</div>' +
    '<button class="btn ghost wide" style="margin-top:10px" onclick="jknOwnerSignIn()">Ray\'s phone? Sign in</button>';
}
function jknPair() {
  var code = (document.getElementById("jk_code").value || "").replace(/\D/g, ""), name = document.getElementById("jk_dn").value || "Truck tablet";
  if (code.length !== 6) { JK.msg = "The code is 6 digits."; return jkRender(); }
  JK.msg = "";
  jkFetch("POST", "/api/junk/pair", { code: code, name: name }).then(function (j) {
    JK.devTok = j.token; try { window.JunkNative.setDeviceToken(j.token); } catch (e) {}
    JK.tok = ""; JK.ownerLogin = false; try { localStorage.removeItem("junk_tok"); } catch (e) {}
    jkRender();
  }, function (e) { JK.msg = e.message; jkRender(); });
}
var JKN_CREW = null;
var JKN_PIN = null;   // {p, mode: "enter" | "set" | "confirm", digits, first, err, busy}
function jknPickHTML() {
  if (JKN_PIN) return jknPinHTML();
  if (!JKN_CREW) {
    jkFetch("GET", "/api/junk/crew").then(function (j) { JKN_CREW = j.crew || []; jkRender(); }, function (e) {
      if (e.status === 403) { JK.devTok = ""; try { window.JunkNative.setDeviceToken(""); } catch (x) {} JK.msg = "This tablet was unpaired. Pair it again."; }
      else JK.msg = e.message;
      JKN_CREW = null; jkRender();
    });
    return '<h1>Who\'s working?</h1><p class="muted pad">Loading the crew…</p>' + (JK.msg ? '<p class="err pad">' + jkEsc(JK.msg) + '</p>' : "");
  }
  return '<h1>Who\'s working?</h1><div class="muted">Tap your name, then your PIN. Everything you do is saved under it.</div><div style="display:flex;flex-direction:column;gap:12px;margin-top:14px">' +
    JKN_CREW.map(function (c) { return '<button class="btn wide" style="font-size:24px;padding:22px" onclick="jknPick(\'' + jkEsc(c.id) + '\')">' + jkEsc(c.name) + '</button>'; }).join("") + '</div>' +
    (JK.msg ? '<p class="err">' + jkEsc(JK.msg) + '</p>' : "");
}
function jknPick(id) {
  var p = (JKN_CREW || []).filter(function (c) { return c.id === id; })[0]; if (!p) return;
  JK.msg = ""; JKN_PIN = { p: p, mode: p.hasPin ? "enter" : "set", digits: "", first: "", err: "" }; jkRender();
}
/* ---- the PIN pad: big buttons, four dots ---- */
function jknPinHTML() {
  var P = JKN_PIN, name = jkEsc(P.p.name);
  var title = P.mode === "enter" ? "Hi " + name + ", your PIN" : (P.mode === "set" ? "Hi " + name + ", pick a 4-number PIN" : "Type it again to be sure");
  var sub = P.mode === "set" ? "You'll use it every time you pick your name. Keep it to yourself." : "";
  var dots = ""; for (var i = 0; i < 4; i++) dots += '<span style="display:inline-block;width:22px;height:22px;margin:0 9px;border-radius:50%;border:3px solid currentColor;' + (i < P.digits.length ? "background:currentColor" : "") + '"></span>';
  var key = function (k, label) { return '<button class="btn" style="font-size:30px;padding:20px 0;min-height:76px" onclick="jknPinKey(\'' + k + '\')"' + (P.busy ? " disabled" : "") + '>' + (label || k) + '</button>'; };
  var pad = '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:18px">' +
    ["1", "2", "3", "4", "5", "6", "7", "8", "9"].map(function (k) { return key(k); }).join("") +
    '<button class="btn ghost" style="font-size:18px;min-height:76px" onclick="jknPinBack()">Not me</button>' + key("0") + key("del", "⌫") + '</div>';
  return '<h1>' + title + '</h1>' + (sub ? '<div class="muted">' + sub + '</div>' : "") +
    '<div style="text-align:center;margin:22px 0 4px">' + dots + '</div>' +
    (P.err ? '<p class="err" style="text-align:center">' + jkEsc(P.err) + '</p>' : "") + pad;
}
function jknPinBack() { JKN_PIN = null; JKN_CREW = null; JK.msg = ""; jkRender(); }
function jknPinKey(k) {
  var P = JKN_PIN; if (!P || P.busy) return;
  if (k === "del") { P.digits = P.digits.slice(0, -1); return jkRender(); }
  if (P.digits.length >= 4) return;
  P.digits += k; P.err = "";
  if (P.digits.length < 4) return jkRender();
  if (P.mode === "set") { P.first = P.digits; P.digits = ""; P.mode = "confirm"; return jkRender(); }
  if (P.mode === "confirm" && P.digits !== P.first) { P.mode = "set"; P.first = ""; P.digits = ""; P.err = "Those didn't match. Pick one again."; return jkRender(); }
  P.busy = true; jkRender();
  jkFetch("POST", "/api/junk/unlock", { person: P.p.id, pin: P.digits, set: P.mode === "confirm" }).then(function (j) {
    JKN_PIN = null; JKN_CREW = null;
    jknPerson({ id: j.person.id, name: j.person.name, sess: j.session, trk: j.track });
    JK.msg = ""; jkRefresh();
  }, function (e) {
    P.busy = false; P.digits = "";
    if (e.status === 409) { P.mode = "set"; P.first = ""; P.err = "Pick a PIN first."; }
    else if (e.status === 403) { JKN_PIN = null; JKN_CREW = null; JK.msg = e.message; }
    else P.err = e.status === 401 ? "Wrong PIN" : e.message;   // 429 reads "Too many tries, wait 5 minutes."
    jkRender();
  });
}
function jknSwitch() { jknLock(); JK.data = null; JK.view = "list"; JK.draft = null; JK.msg = ""; jkRender(); }

/* ---- location + Square through the app ---- */
function jknGeo() { return jknCall("getLocation", [], 11000).then(function (g) { return g && g.lat != null ? g : null; }); }
/* Square Point of Sale with the amount filled in. Result: {ok, txId} | {launched} (no Square app id set yet:
   it only opened Square) | {error, code} */
function jknSquare(amount, note) { return jknCall("openSquareCharge", [Math.round(amount * 100), String(note || "").slice(0, 200)], 0); }
function jknChargeCard(j) {
  if (JK.draft) { JK.msg = "Save the price first."; return jkRender(); }
  var amt = parseFloat((document.getElementById("jk_amt") || {}).value), tip = parseFloat((document.getElementById("jk_tip") || {}).value) || 0;
  if (!(amt > 0)) { JK.msg = "Enter the amount."; return jkRender(); }
  if (jkCardTipBlocked(tip)) return;
  if (!jkUnderOK(amt)) return;
  jknSquare(amt, "OBX Junk Co. · " + (j.customer || j.title)).then(function (r) {
    if (r && r.ok) return jkDo({ act: "pay", method: "card", amount: amt, tip: 0, squareTx: r.txId || "" }).catch(function () {});
    if (r && r.launched) { JK.msg = "Square is open: charge " + jkMoney(amt) + " there, then tap Record card."; return jkRender(); }
    JK.msg = "Square didn't take the payment" + (r && r.error ? ": " + r.error : "") + ". Nothing was recorded."; jkRender();
  });
}
