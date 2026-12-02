/* OBX Junk Co. crew app — the Android app's bridge (window.JunkNative, added by the app's WebView). In a plain
   browser JKN.on is false and nothing here changes how the page works.
   Inside the app (Ray, 2026-12-02: no passwords, the truck keys are the security, but always know WHO):
   - the tablet holds one DEVICE token (paired once with a 6-digit code from j-Suite → Team),
   - "Who's working?" is asked when the app opens, after 10+ minutes away, and after every clock-out,
   - every request names the picked person (X-Junk-Person); the server checks them against the obx crew,
   - location comes from the app (GPS + network), and Square opens with the amount filled in. */
var JKN = { on: false, cbs: {}, n: 0 };
try { JKN.on = !!(window.JunkNative && typeof window.JunkNative.getDeviceToken === "function"); } catch (e) {}
if (JKN.on) {
  try { JK.devTok = window.JunkNative.getDeviceToken() || ""; } catch (e) { JK.devTok = ""; }
  JK.person = null;   // never remembered across app launches: asked again every time
  JK.tok = "";        // the password login is not used inside the app
}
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
window.jkForcePick = function () { if (!JKN.on) return; JK.person = null; JK.data = null; JK.view = "list"; JK.draft = null; jkRender(); };

function jknPerson(p) {
  JK.person = p || null;
  try { window.JunkNative.setPerson(p ? JSON.stringify(p) : ""); } catch (e) {}
}
/* the foreground tracking service runs while the picked person is clocked in (it keeps its own copy of who) */
function jknTracking() {
  if (!JKN.on || !JK.data || !JK.person) return;
  try { window.JunkNative.setTracking(JK.data.clock ? "1" : "", JK.person.id); } catch (e) {}
}

/* ---- screens: pair the tablet, then Who's working? ---- */
function jknPairHTML() {
  return '<h1>Set up this tablet</h1><div class="card"><div class="muted">Ray: in j-Suite open Team → Truck tablet → Pair truck tablet, and type the 6-digit code here. You only do this once.</div>' +
    '<label for="jk_code">Pairing code</label><input id="jk_code" inputmode="numeric" maxlength="6" autocomplete="off" style="font-size:28px;letter-spacing:6px">' +
    '<label for="jk_dn">Tablet name</label><input id="jk_dn" value="F-150 tablet">' +
    '<button class="btn acc wide" style="margin-top:14px" onclick="jknPair()">Pair</button>' + (JK.msg ? '<p class="err">' + jkEsc(JK.msg) + '</p>' : "") + '</div>';
}
function jknPair() {
  var code = (document.getElementById("jk_code").value || "").replace(/\D/g, ""), name = document.getElementById("jk_dn").value || "Truck tablet";
  if (code.length !== 6) { JK.msg = "The code is 6 digits."; return jkRender(); }
  JK.msg = "";
  jkFetch("POST", "/api/junk/pair", { code: code, name: name }).then(function (j) {
    JK.devTok = j.token; try { window.JunkNative.setDeviceToken(j.token); } catch (e) {}
    jkRender();
  }, function (e) { JK.msg = e.message; jkRender(); });
}
var JKN_CREW = null;
function jknPickHTML() {
  if (!JKN_CREW) {
    jkFetch("GET", "/api/junk/crew").then(function (j) { JKN_CREW = j.crew || []; jkRender(); }, function (e) {
      if (e.status === 403) { JK.devTok = ""; try { window.JunkNative.setDeviceToken(""); } catch (x) {} JK.msg = "This tablet was unpaired. Pair it again."; }
      else JK.msg = e.message;
      JKN_CREW = null; jkRender();
    });
    return '<h1>Who\'s working?</h1><p class="muted pad">Loading the crew…</p>' + (JK.msg ? '<p class="err pad">' + jkEsc(JK.msg) + '</p>' : "");
  }
  return '<h1>Who\'s working?</h1><div class="muted">Tap your name. Everything you do is saved under it.</div><div style="display:flex;flex-direction:column;gap:12px;margin-top:14px">' +
    JKN_CREW.map(function (c) { return '<button class="btn wide" style="font-size:24px;padding:22px" onclick="jknPick(\'' + jkEsc(c.id) + '\')">' + jkEsc(c.name) + '</button>'; }).join("") + '</div>' +
    (JK.msg ? '<p class="err">' + jkEsc(JK.msg) + '</p>' : "");
}
function jknPick(id) {
  var p = (JKN_CREW || []).filter(function (c) { return c.id === id; })[0]; if (!p) return;
  jknPerson(p); JK.msg = ""; JKN_CREW = null; jkRefresh();
}
function jknSwitch() { jknPerson(null); JK.data = null; JK.view = "list"; JK.draft = null; JK.msg = ""; jkRender(); }

/* ---- location + Square through the app ---- */
function jknGeo() { return jknCall("getLocation", [], 11000).then(function (g) { return g && g.lat != null ? g : null; }); }
/* Square Point of Sale with the amount filled in. Result: {ok, txId} | {launched} (no Square app id set yet:
   it only opened Square) | {error, code} */
function jknSquare(amount, note) { return jknCall("openSquareCharge", [Math.round(amount * 100), String(note || "").slice(0, 200)], 0); }
function jknChargeCard(j) {
  if (JK.draft) { JK.msg = "Save the price first."; return jkRender(); }
  var amt = parseFloat((document.getElementById("jk_amt") || {}).value), tip = parseFloat((document.getElementById("jk_tip") || {}).value) || 0;
  if (!(amt > 0)) { JK.msg = "Enter the amount."; return jkRender(); }
  jknSquare(amt, "OBX Junk Co. · " + (j.customer || j.title)).then(function (r) {
    if (r && r.ok) return jkDo({ act: "pay", method: "card", amount: amt, tip: tip, squareTx: r.txId || "" }).catch(function () {});
    if (r && r.launched) { JK.msg = "Square is open: charge " + jkMoney(amt) + " there, then tap Record card."; return jkRender(); }
    JK.msg = "Square didn't take the payment" + (r && r.error ? ": " + r.error : "") + ". Nothing was recorded."; jkRender();
  });
}
