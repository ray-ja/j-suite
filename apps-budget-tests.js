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
  const stray = own.filter(r => !(r === "js/apps/core.js" || r.indexOf("js/apps/" + app + "/") === 0 || r.indexOf("assets/apps/") === 0));
  ok(app + ": loads no main-app module outside the allowlist" + (stray.length ? " (" + stray.join(", ") + ")" : ""), !stray.length);
  own.concat([shell]).forEach(r => ok(app + ": " + r + " ≤ 15 KB (" + size(r) + ")", size(r) <= FILE_MAX));
  const total = own.concat([shell]).reduce((s, r) => s + size(r), 0);
  ok(app + ": whole app ≤ 60 KB, shared modules not counted (" + total + ")", total <= APP_MAX);
  ok(app + ": no ES modules / imports", !/type=["']module["']/.test(html) && own.filter(r => /\.js$/.test(r)).every(r => !/^\s*(import|export)\s/m.test(fs.readFileSync(path.join(__dirname, r), "utf8"))));
});
console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
