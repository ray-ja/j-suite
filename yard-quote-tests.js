/* yard-quote-tests.js — the on-site yard pricer (js/206). Pure node. Run: node yard-quote-tests.js */
const y = require("./js/206-yard-quote.js");
let pass = 0, fail = 0;
function ok(n, c, got) { if (c) { pass++; console.log("  ✓ " + n); } else { fail++; console.log("  ✗ " + n + "  got " + JSON.stringify(got)); } }
const P = y.YQ_PRICES;
ok("prices per Ray 2026-12-03", P.leafSmall === 350 && P.leafBig === 475 && P.extraLoad === 275 && P.treeFirst === 175 && P.treeExtra === 100 && P.rental === 375 && P.sweep === 150 && P.hedgePerFt === 3 && P.hedgeMin === 75, P);
const e = y.yqCalc({});
ok("nothing picked → $0, no cost, no lines", e.price === 0 && e.cost === 0 && e.lines.length === 0, e);
const s = y.yqCalc({ leaf: "small", miles: 20 });
ok("small yard = $350", s.price === 350, s);
ok("small yard disposal: 1,125 lb leaves at $75/ton = $42.19 (every pound billable)", s.dumpFee === 42.19, s);
ok("one dump run: 20 mi + 14 mi dump RT at 72.5¢ = $24.65", s.runs === 1 && s.miles === 34 && s.mileage === 24.65, s);
ok("cost = disposal + mileage only (no labor line)", s.cost === 66.84 && !s.underFloor, s);
const b = y.yqCalc({ leaf: "big", extraLoads: 2, miles: 10 });
ok("big + 2 extra loads = 475 + 550", b.price === 1025, b);
ok("3 trailer loads → 3 dump runs", b.runs === 3 && b.miles === 52, b);
const t = y.yqCalc({ trees: 3 });
ok("3 trees = 175 + 2×100", t.price === 375 && t.lines.length === 2 && t.lines[1].qty === 2, t.lines);
ok("hedge 10 ft hits the $75 minimum", y.yqCalc({ hedgeFt: 10 }).price === 75);
ok("hedge 40 ft = $120", y.yqCalc({ hedgeFt: 40 }).price === 120);
ok("lot sweep × 4 visits = $600", y.yqCalc({ sweep: 4 }).price === 600);
ok("rental refresh = $375", y.yqCalc({ rental: 1 }).price === 375);
const c = y.yqCalc({ custom: [{ desc: "Gutter scoop", price: 90 }, { desc: "", price: 50 }, { desc: "no price" }] });
ok("custom line: only complete lines count, zero cost", c.price === 90 && c.lines.length === 1 && c.cost === c.mileage, c);
const lowM = y.yqCalc({ custom: [{ desc: "x", price: 20 }], miles: 30 });
ok("35% floor warning fires when mileage eats the price", lowM.underFloor === true, lowM);
const items = y.yqItems(y.yqCalc({ leaf: "small", trees: 2 }));
ok("quote items: plain names, per-unit cost, bandKey yard", items.length === 3 && items[0].name === "Leaf cleanup, small yard (up to 1/4 acre)" && items[0].unit === "quote" && items.every(i => i.bandKey === "yard" && typeof i.cost === "number"), items);
console.log("=========  " + pass + " passed, " + fail + " failed  ========="); process.exit(fail ? 1 : 0);
