/* js/apps/jam/packages.js — Jamieson Automation's fixed-price packages (Ray's door/counter pitch, ~/jamrj/packages.md v2,
   2026-12-03). Isomorphic plain script: the jam app shows these tiles, and apps-api.js re-prices every save from this
   same file, so the phone can't drift from the server.
   Why a block here and not catalogSkus: the catalogue collection is empty, and js/01 CATALOG.jam is per-item install
   pricing (TV mount $149, mesh $499 …) that contradicts the v2 packages. ⚠ Ray hasn't OK'd every v2 price yet; change
   them HERE (one place). Packages are exempt from the 3-hour minimum (packages.md recommendation, Ray decides).
   LICENSING: never cameras, locks, access control, line-voltage work or dimmers. JAM_BANNED below is checked by the
   server (a package matching it is dropped) and by apps-api-tests. cost = the hardware we buy (packages.md "What's
   inside" midpoints; path lights and business Wi-Fi are estimates); the customer sees one price per package. */
(function (root) {
  "use strict";
  var JAM_PKGS = [
    // ---- PRICES: one block ----
    { k: "tv", grp: "Homes", name: "TV on the Wall", line: "TV mounted on the wall (up to 65 in.), mount included", price: 279, more: 179, moreLine: "Another TV, same visit", cost: 65 },
    { k: "wifi", grp: "Homes", name: "Wi-Fi Everywhere", line: "Whole-house mesh Wi-Fi, gear included", price: 449, cost: 230 },
    { k: "smart", grp: "Homes", name: "Smart Lighting Starter", line: "10 smart bulbs or plugs set up on your phone", price: 299, cost: 105 },
    { k: "slg", grp: "Homes", name: "Starlink setup, pole or ground", line: "Starlink setup on a pole or the ground (your Starlink kit)", price: 199, cost: 0 },
    { k: "slr", grp: "Homes", name: "Starlink setup, roof", line: "Starlink setup on the roof (your Starlink kit)", price: 449, cost: 0 },
    { k: "path", grp: "Homes", name: "Path Lights", line: "Six low-voltage path lights on a plug-in timer", price: 549, cost: 200 },
    { k: "menu", grp: "Businesses", name: "Menu Board Starter", line: "55 in. menu screen, mounted and set up with your menu", price: 1295, more: 795, moreLine: "Another menu screen", cost: 640 },
    { k: "music", grp: "Businesses", name: "Music Zone", line: "Four speakers and an amp for one room or patio", price: 1295, more: 795, moreLine: "Another music zone", cost: 600 },
    { k: "bizwifi", grp: "Businesses", name: "Business Wi-Fi Fix", line: "Business Wi-Fi with a separate guest network", price: 649, cost: 400 }
  ];
  var JAM_BANNED = /camera|cctv|nvr|doorbell|\block|access control|keypad|line[- ]?voltage|120 ?v|dimmer|hardwir|electrical|ev charger|fire|alarm/i;
  var JAM_MILES_DEF = 20;

  function r2(n) { return Math.round((+n || 0) * 100) / 100; }
  function legal(p) { return !JAM_BANNED.test([p.name, p.line, p.moreLine || ""].join(" ")); }
  function list() { return JAM_PKGS.filter(legal); }
  /* sel = {pk: {key: qty}, miles}. The first of a package is its price; each more is `more` (or the price again). */
  function calc(sel) {
    sel = sel || {}; var lines = [];
    list().forEach(function (p) {
      var n = Math.max(0, Math.min(20, Math.floor(+((sel.pk || {})[p.k]) || 0))); if (!n) return;
      lines.push({ serviceId: "jam_pkg_" + p.k, name: p.line, unit: "flat", price: p.price, qty: 1, cost: p.cost });
      if (n > 1) lines.push({ serviceId: "jam_pkg_" + p.k + "_more", name: p.more ? p.moreLine : p.line, unit: "flat", price: p.more || p.price, qty: n - 1, cost: p.cost });
    });
    var price = r2(lines.reduce(function (s, l) { return s + l.price * l.qty; }, 0)), cost = r2(lines.reduce(function (s, l) { return s + l.cost * l.qty; }, 0));
    var miles = price > 0 ? r2(Math.max(0, sel.miles != null && sel.miles !== "" ? +sel.miles || 0 : JAM_MILES_DEF)) : 0;
    return { lines: lines, price: price, cost: cost, miles: miles };
  }
  var JP = { JAM_PKGS: JAM_PKGS, JAM_BANNED: JAM_BANNED, JAM_MILES_DEF: JAM_MILES_DEF, list: list, calc: calc, legal: legal };
  if (typeof module !== "undefined" && module.exports) module.exports = JP; else root.JP = JP;
})(typeof window !== "undefined" ? window : this);
