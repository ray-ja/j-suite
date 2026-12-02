/* TRUCK TABLET (Ray, 2026-12-02): the OBX Junk Co. Android app on the truck tablet has no passwords. It is paired
   ONCE with a 6-digit code made here (10-minute, one-time), then asks "Who's working?" every time. This card sits
   at the bottom of Team for owners in the OBX org: make a code, see the paired tablets, revoke one, get the app.
   Server side: junk-device.js (/api/junk/paircode, /api/junk/devices, /api/junk/devices/revoke). */
var TT = { code: null, exp: 0, devices: null, msg: "" };
function ttBase() { return ((S.sync && S.sync.url) || location.origin).replace(/\/+$/, ""); }
function ttHdr() { return { "Content-Type": "application/json", "Authorization": "Bearer " + ((S.sync && S.sync.token) || "") }; }
function ttApi(method, route, body) {
  return fetch(ttBase() + "/api/junk/" + route, { method: method, headers: ttHdr(), body: body ? JSON.stringify(body) : undefined, cache: "no-store" })
    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || ("error " + r.status)); return j; }); });
}
function ttShow() { return S.biz === "obx" && typeof isOwner === "function" && isOwner(); }
function ttCardHTML() {
  var h = '<div class="card" id="tt_card" style="margin-top:16px"><div class="nm">🚚 Truck tablet</div>' +
    '<div class="sub" style="white-space:normal">The OBX Junk Co. app on the truck tablet. No passwords: pair it once with a code, then it asks who\'s working every time.</div>';
  if (TT.code && Date.now() < TT.exp) h += '<div style="font-size:40px;font-weight:800;letter-spacing:8px;margin:12px 0 2px">' + esc(TT.code) + '</div><div class="sub">Type this on the tablet. Works once, for ' + Math.max(1, Math.round((TT.exp - Date.now()) / 60000)) + ' more min.</div>';
  h += '<div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn" onclick="ttNewCode()">Pair truck tablet</button><a class="btn ghost" href="' + esc(ttBase()) + '/junk/app.apk">⬇ Android app</a></div>';
  if (TT.devices && TT.devices.length) {
    h += '<div style="margin-top:12px">' + TT.devices.map(function (d) {
      return '<div class="row" style="align-items:center;gap:8px;padding:6px 0;border-top:1px solid var(--line,#ddd)"><div class="grow"><b>' + esc(d.name) + '</b><div class="sub">' + (d.revoked ? "revoked" : "paired " + new Date(d.createdAt).toLocaleDateString() + (d.lastSeen ? " · last seen " + new Date(d.lastSeen).toLocaleString() : "")) + '</div></div>' +
        (d.revoked ? "" : '<button class="btn ghost sm" onclick="ttRevoke(\'' + esc(d.id) + '\')">Revoke</button>') + '</div>';
    }).join("") + '</div>';
  }
  if (TT.msg) h += '<div class="sub" style="color:var(--danger)">' + esc(TT.msg) + '</div>';
  return h + '</div>';
}
function ttPaint() { var el = document.getElementById("tt_card"); if (el) el.outerHTML = ttCardHTML(); }
function ttLoad() { ttApi("GET", "devices").then(function (j) { TT.devices = j.devices || []; TT.msg = ""; ttPaint(); }, function (e) { TT.msg = e.message; ttPaint(); }); }
window.ttNewCode = function () { ttApi("POST", "paircode").then(function (j) { TT.code = j.code; TT.exp = j.expiresAt; TT.msg = ""; ttPaint(); setTimeout(ttLoad, 60000); }, function (e) { TT.msg = e.message; ttPaint(); }); };
window.ttRevoke = function (id) { if (!confirm("Revoke this tablet? It stops working right away and must be paired again.")) return; ttApi("POST", "devices/revoke", { id: id }).then(ttLoad, function (e) { TT.msg = e.message; ttPaint(); }); };
if (typeof teamRenderDirectory === "function") {
  var _ttDir = teamRenderDirectory;
  teamRenderDirectory = function () {
    _ttDir();
    if (!ttShow() || typeof view === "undefined" || !view) return;
    view.insertAdjacentHTML("beforeend", ttCardHTML());
    if (TT.devices === null) ttLoad();
  };
}
