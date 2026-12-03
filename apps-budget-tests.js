// node apps-budget-tests.js — ANTI-BLOAT guard for the spin-off apps (obx.html …). Ray, 2026-12-03: j-Suite got so
// big he was scared to open it; the spin-offs must stay small. Fails if any app file is over 15 KB, an app is over
// 60 KB in all, or an app page loads a main-app module outside the allowlist (spin-offs cover only daily jobs;
// everything else links to j-Suite).
const fs = require("fs"), path = require("path");
const { APPS } = require("./apps-api.js");
const FILE_MAX = 15 * 1024, APP_MAX = 60 * 1024;
const SHARED_OK = ["js/206-yard-quote.js", "js/apps/record-core.js"];   // main-app modules an app page may load (pure pricing / record builders)
let pass = 0, fail = 0;
const ok = (n, c) => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL " + n); } };
const size = rel => fs.statSync(path.join(__dirname, rel)).size;

fs.readdirSync(path.join(__dirname, "js", "apps")).forEach(f => { const rel = "js/apps/" + f; if (/\.js$/.test(f)) ok(rel + " ≤ 15 KB (" + size(rel) + ")", size(rel) <= FILE_MAX); });
Object.keys(APPS).forEach(app => {
  const shell = APPS[app].shell, html = fs.readFileSync(path.join(__dirname, shell), "utf8");
  const refs = []; let m; const re = /(?:src|href)=["']([^"']+\.(?:js|css))["']/g;
  while ((m = re.exec(html))) refs.push(m[1].split("?")[0].replace(/^\//, ""));
  const own = refs.filter(r => SHARED_OK.indexOf(r) < 0);
  const stray = own.filter(r => !(/^js\/apps\/[a-z-]+\.js$/.test(r) || r.indexOf("js/apps/" + app + "/") === 0 || r.indexOf("assets/apps/") === 0));   // shared spin-off files (core, quote-page) + its own
  ok(app + ": loads no main-app module outside the allowlist" + (stray.length ? " (" + stray.join(", ") + ")" : ""), !stray.length);
  own.concat([shell]).forEach(r => ok(app + ": " + r + " ≤ 15 KB (" + size(r) + ")", size(r) <= FILE_MAX));
  const total = own.concat([shell]).reduce((s, r) => s + size(r), 0);
  ok(app + ": whole app ≤ 60 KB, shared modules not counted (" + total + ")", total <= APP_MAX);
  ok(app + ": no ES modules / imports", !/type=["']module["']/.test(html) && own.filter(r => /\.js$/.test(r)).every(r => !/^\s*(import|export)\s/m.test(fs.readFileSync(path.join(__dirname, r), "utf8"))));
});
// /jam: Jamieson Automation (org jam). Its own files + the shared spin-off ones only, and licensing: the package
// list never offers cameras, locks, access control, line-voltage work or dimmers.
ok("jam is a spin-off app on org jam (jam.html)", APPS.jam && APPS.jam.org === "jam" && APPS.jam.shell === "jam.html");
{ const html = fs.readFileSync(path.join(__dirname, "jam.html"), "utf8");
  ok("jam: loads no OBX file (yard/junk pricing, obx screens)", !/js\/apps\/obx\/|206-yard|21-junk/.test(html)); }
{ const JP = require("./js/apps/jam/packages.js"), words = /camera|cctv|nvr|doorbell|\block|access control|keypad|line[- ]?voltage|dimmer|hardwir/i;
  ok("jam: no package offers cameras, locks, access control, line voltage or dimmers", JP.list().length >= 5 && JP.list().every(p => !words.test([p.name, p.line, p.moreLine || ""].join(" "))));
  ok("jam: a banned package added to the block is dropped from the list", !JP.legal({ name: "Smart lock install", line: "x" }) && !JP.legal({ name: "Camera kit", line: "x" }) && !JP.legal({ name: "x", line: "Dimmer switch" }));
  ok("jam: every package has a price and a hardware cost in the one block", JP.JAM_PKGS.every(p => p.price > 0 && p.cost >= 0 && p.k && p.line)); }
console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
