/* drive-lookup.js — the server's road drive from home base (2026-12-07). Ray: "j-Suite is the single source of truth; the
   junk app is just an interface", so the spin-off screens send an address and the SERVER works out the drive.
   Same method as the main app (js/62): OSRM real-road miles, minutes at js/62's DRIVE_MPH. Geocoding = Nominatim
   (needs a User-Agent from a server). Any failure → null (the quote then carries no drive line; never a guess).
   Results are memoised per address / point for the life of the process. */
const fs = require("fs"), path = require("path");
const UA = "j-suite/1.0 (sales@obxlotsolutions.com)", TIMEOUT = 6000, cache = new Map();

function mph(root) {
  try { return +((/const DRIVE_MPH=([\d.]+)/.exec(fs.readFileSync(path.join(root, "js", "62-homebase.js"), "utf8")) || [])[1]) || 35; } catch (e) { return 35; }
}
function getJSON(url) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), TIMEOUT);
  return fetch(url, { headers: { "User-Agent": UA, "Accept": "application/json" }, signal: ac.signal })
    .then(r => r.ok ? r.json() : null).catch(() => null).finally(() => clearTimeout(t));
}
function geocode(address) {
  const q = String(address || "").trim(); if (q.length < 5) return Promise.resolve(null);
  const one = s => getJSON("https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=us&q=" + encodeURIComponent(s))
    .then(g => (g && g[0] && isFinite(+g[0].lat)) ? { lat: +g[0].lat, lng: +g[0].lon } : null);
  const coarse = q.split(",").slice(1).join(",").trim();   // drop the street line when OSM doesn't know the exact house
  return one(q).then(g => g || (coarse && coarse !== q ? one(coarse) : null));
}
function roadMiles(a, b) {
  return getJSON("https://router.project-osrm.org/route/v1/driving/" + a.lng + "," + a.lat + ";" + b.lng + "," + b.lat + "?overview=false")
    .then(j => (j && j.code === "Ok" && j.routes && j.routes[0] && j.routes[0].distance != null) ? j.routes[0].distance / 1609.34 : null);
}
/* base {lat,lng}; to = {lat,lng} or {address} → {rt, min, miles, lat, lng} (rt/min round trip) or null */
function driveFor(root, base, to) {
  if (!base || base.lat == null || !to) return Promise.resolve(null);
  const key = to.lat != null ? "p:" + (+to.lat).toFixed(5) + "," + (+to.lng).toFixed(5) : "a:" + String(to.address || "").trim().toLowerCase();
  const k = key + "|" + base.lat + "," + base.lng;
  if (cache.has(k)) return cache.get(k);
  const pr = (to.lat != null ? Promise.resolve({ lat: +to.lat, lng: +to.lng }) : geocode(to.address)).then(pt => {
    if (!pt) return null;
    return roadMiles(base, pt).then(mi => {
      if (mi == null) return null;
      const one = Math.round(mi * 10) / 10, min = Math.max(1, Math.round(mi / mph(root) * 60));
      return { miles: one, rt: Math.round(mi * 2 * 10) / 10, min: min * 2, lat: pt.lat, lng: pt.lng };
    });
  }).then(r => { if (!r) cache.delete(k); return r; });
  cache.set(k, pr);
  return pr;
}
module.exports = { driveFor, geocode, mph };
