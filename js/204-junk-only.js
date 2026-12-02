/* TRUCK-ONLY LOGIN SCREEN (Ray, 2026-12-02). An account marked "Truck tablet only" (junkOnly) may use ONLY the
   OBX Junk Co. crew app at /junk; the server refuses its token everywhere else (junk-crew.js gate). If one signs
   in to the main app anyway, show one short screen pointing at /junk instead of the app. Nothing syncs. */
window.JUNK_ONLY = (function () { try { return localStorage.getItem("jra_junk_only") === "1"; } catch (e) { return false; } })();
function junkOnlySet(on) {
  window.JUNK_ONLY = !!on;
  try { if (on) localStorage.setItem("jra_junk_only", "1"); else localStorage.removeItem("jra_junk_only"); } catch (e) {}
}
function junkOnlySignOut() {
  junkOnlySet(false);
  try { localStorage.removeItem("jra_session"); } catch (e) {}
  if (typeof S !== "undefined" && S.sync) { S.sync.token = ""; if (typeof save === "function") save(); }
  if (typeof render === "function") render();
}
function renderJunkOnly() {
  document.body.classList.add("signedout");
  var v = document.getElementById("view"); if (!v) return;
  v.innerHTML = '<div class="card" style="max-width:420px;margin:40px auto;text-align:center">' +
    '<h2 style="margin-top:0">This login is for the truck tablet</h2>' +
    '<p class="muted">It only works in the OBX Junk Co. crew app.</p>' +
    '<a class="btn" style="display:block;margin:14px 0" href="/junk">Open the crew app</a>' +
    '<button class="btn ghost" style="width:100%" onclick="junkOnlySignOut()">Sign out</button></div>';
}
(function () {
  if (typeof window.render !== "function" || window.__junkOnlyWrapped) return;
  window.__junkOnlyWrapped = true;
  var _r = window.render;
  window.render = function () { if (window.JUNK_ONLY) return renderJunkOnly(); return _r.apply(this, arguments); };
})();
