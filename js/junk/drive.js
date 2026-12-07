/* OBX Junk Co. — the far-drive lookup for "+ New job" (Ray 2026-12-07: "consider the drive"). Same rule as js/21
   junkDriveCharge and js/62's routing: Nominatim geocode → OSRM road route from home base, one-way miles ×2 for the
   round trip, minutes at js/62's 35 mph convention. No guessing: if the address or route can't be found, the drive
   is simply not counted and the screen says so. */
var JK_DRIVE_CACHE = {};

function jkGeocode(addr) {
  var g1 = function (q) { return fetch("https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=us&q=" + encodeURIComponent(q)).then(function (r) { return r.json(); }); };
  var coarse = addr.split(",").slice(1).join(",").trim();   // drop the street line when OSM doesn't know the street
  return g1(addr).then(function (g) { return g && g[0] ? g : (coarse && coarse !== addr ? g1(coarse) : null); })
    .then(function (g) { return g && g[0] ? { lat: +g[0].lat, lng: +g[0].lon } : null; });
}
function jkRoadMiles(a, b) {
  var url = "https://router.project-osrm.org/route/v1/driving/" + a.lng + "," + a.lat + ";" + b.lng + "," + b.lat + "?overview=false";
  return fetch(url).then(function (r) { return r.json(); }).then(function (j) {
    return j && j.code === "Ok" && j.routes && j.routes[0] && j.routes[0].distance != null ? (+j.routes[0].distance || 0) / 1609.34 : null;
  });
}
function jkWithin(p, ms) { return Promise.race([p, new Promise(function (ok) { setTimeout(function () { ok(null); }, ms); })]); }

/* → Promise of {rt, min} (round-trip miles and minutes) or null when it can't be found */
function jkDriveFor(addr, home) {
  addr = String(addr || "").trim();
  if (!addr || !home || home.lat == null) return Promise.resolve(null);
  if (JK_DRIVE_CACHE[addr] !== undefined) return Promise.resolve(JK_DRIVE_CACHE[addr]);
  return jkWithin(jkGeocode(addr).then(function (pt) { return pt ? jkRoadMiles(home, pt) : null; }), 9000)
    .then(function (mi) {
      var d = mi != null && isFinite(mi) && mi >= 0 ? { rt: Math.round(mi * 2 * 10) / 10, min: Math.max(1, Math.round(mi / 35 * 60)) * 2 } : null;
      JK_DRIVE_CACHE[addr] = d; return d;
    }, function () { return null; });
}
/* the "Drive (far)" charge, the same formula RC.junkCalc uses on the server */
function jkDriveCharge(D, d, crew) {
  if (!D || !d) return 0;
  return Math.round(Math.max(0, d.rt - D.inclRt) * D.mileage + (crew === 1 ? 1 : 2) * Math.max(0, d.min - D.inclMin) / 60 * D.loaded);
}
