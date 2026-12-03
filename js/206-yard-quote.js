/* ---------- YARD QUOTE — ON-SITE PACKAGE PRICER (js/206) ----------------------------------------------
   Ray, 2026-12-03: "we just need a good quote tool so I can quote it while I'm there."
   He stands in the yard, taps the packages, and saves a real quote (send it / take payment from the
   wizard's done screen). ONE screen: customer + packages + price + Save.

   Hosted inside the guided quote wizard (like js/171 handyman), NOT the junk builder: junk is priced by
   volume/items, yard work is flat packages, so a mode inside js/21 would fight its volume math. Reusing the
   wizard means the quote goes through the one save path (wizFinish → wizPersist), customer
   create/link (wizResolveCust), locks and the send/pay screen. No new data: plain quote items.

   Cost = hard costs only (CLAUDE.md): disposal by weight at the close station (yard waste $75/ton,
   litter as mixed C&D $90/ton, every pound billable) + mileage at the IRS rate (which absorbs fuel; no
   separate gas line) for the drive plus one 14-mi dump run per trailer load. No labor line. */

if (typeof window === "undefined") { var window = {}; }   // node test shim

/* ⭐ PRICES — the one block to change. */
const YQ_PRICES = {
  leafLight: 195,     // small yard, light leaves, up to 1/4 trailer (lowest leaf tier)
  leafSmall: 350,     // up to 1/4 acre, up to 1/2 trailer
  leafBig: 550,       // up to 1/2 acre, 1 trailer
  extraLoad: 275,     // each extra trailer load of leaves
  treeFirst: 175,     // small tree down + hauled (under 6 in., under 20 ft, open ground)
  treeExtra: 100,     // each extra tree, same visit
  rental: 375,        // holiday rental refresh, up to 1/2 trailer
  sweep: 150,         // commercial lot sweep, per visit
  hedgePerFt: 3,      // hedge trimming from the ground, up to 6 ft, clippings hauled
  hedgeMin: 75,
  gutterBase: 150,    // gutter cleaning, one-story from the ground: $150 covers up to 120 ft
  gutterBaseFt: 120,
  gutterPerFt: 1.25   // each foot over 120
};
/* hard-cost assumptions: disposal pounds + trailer fraction per unit */
const YQ_LEAF_LOAD_LBS = 2250;   // 250 cu ft trailer × ~9 lb/cu ft loose leaves ≈ 1.1 ton
const YQ_WEIGHTS = {
  leafLight: { lbs: 562.5, load: 0.25, stream: "veg" },
  leafSmall: { lbs: 1125, load: 0.5, stream: "veg" },
  leafBig:   { lbs: 2250, load: 1,   stream: "veg" },
  extraLoad: { lbs: 2250, load: 1,   stream: "veg" },
  tree:      { lbs: 400,  load: 0.25, stream: "veg" },
  rental:    { lbs: 1125, load: 0.5, stream: "veg" },
  sweep:     { lbs: 100,  load: 0.1, stream: "cd" },
  hedgeFt:   { lbs: 8,    load: 1 / 150, stream: "veg" },
  gutterFt:  { lbs: 1,    load: 1 / 1200, stream: "veg" }   // wet leaves/grit, bagged: ~120 lb per 120 ft
};
const YQ_VEG_TON = 75, YQ_CD_TON = 90, YQ_MILE = 0.725, YQ_DUMP_RT = 14, YQ_FLOOR = 0.35, YQ_MILES_DEF = 20;

/* the leaf tiers, cheapest first: both pickers (this file + js/apps/obx/quote.js) draw their tiles from this */
const YQ_LEAF = [
  { k: "light", key: "leafLight", label: "Light leaves", sub: "small yard", name: "Light leaf cleanup (small yard, light leaves)" },
  { k: "small", key: "leafSmall", label: "Small yard", sub: "≤ ¼ acre", name: "Leaf cleanup, small yard (up to 1/4 acre)" },
  { k: "big", key: "leafBig", label: "Big yard", sub: "≤ ½ acre", name: "Leaf cleanup, large yard (up to 1/2 acre)" }
];

function yqR2(n) { return Math.round((+n || 0) * 100) / 100; }
function yqDump(w, q) { return yqR2(w.lbs * (q || 1) / 2000 * (w.stream === "cd" ? YQ_CD_TON : YQ_VEG_TON)); }   // round once, after × feet

/* ---- THE CORE. Pure: selections in, quote lines + money out. Node-testable. ---- */
function yqCalc(yq) {
  yq = yq || {};
  const P = YQ_PRICES, W = YQ_WEIGHTS, n = k => Math.max(0, Math.floor(+yq[k] || 0));
  const lines = []; let lbs = 0, load = 0;
  function add(key, name, price, qty, w, wq) {
    if (!(qty > 0)) return;
    const unitCost = w ? yqDump(w, wq) : 0;
    lines.push({ key: key, name: name, price: price, qty: qty, cost: unitCost });
    if (w) { lbs += w.lbs * (wq || 1) * qty; load += w.load * (wq || 1) * qty; }
  }
  YQ_LEAF.forEach(t => { if (yq.leaf === t.k) add(t.key, t.name, P[t.key], 1, W[t.key]); });
  add("extraLoad", "Extra trailer load of leaves", P.extraLoad, n("extraLoads"), W.extraLoad);
  const trees = n("trees");
  if (trees) add("treeFirst", "Small tree removal and haul-away", P.treeFirst, 1, W.tree);
  if (trees > 1) add("treeExtra", "Additional small tree", P.treeExtra, trees - 1, W.tree);
  add("rental", "Holiday rental refresh", P.rental, n("rental"), W.rental);
  add("sweep", "Commercial lot sweep", P.sweep, n("sweep"), W.sweep);
  const ft = Math.max(0, Math.round(+yq.hedgeFt || 0));
  if (ft) add("hedge", "Hedge trimming, " + ft + " ft", Math.max(P.hedgeMin, ft * P.hedgePerFt), 1, W.hedgeFt, ft);
  const gft = Math.max(0, Math.round(+yq.gutterFt || 0));
  if (gft) add("gutter", "Gutter cleaning (one-story, ground level), " + gft + " ft, debris bagged and hauled",
    yqR2(P.gutterBase + Math.max(0, gft - P.gutterBaseFt) * P.gutterPerFt), 1, W.gutterFt, gft);
  (yq.custom || []).forEach(c => {
    const d = String((c && c.desc) || "").trim(), p = Math.max(0, +(c && c.price) || 0);
    if (d && p) lines.push({ key: "custom", name: d, price: p, qty: 1, cost: 0 });
  });

  const price = yqR2(lines.reduce((s, l) => s + l.price * l.qty, 0));
  const dumpFee = yqR2(lines.reduce((s, l) => s + l.cost * l.qty, 0));
  const runs = load > 0 ? Math.ceil(load - 1e-9) : 0;
  const driveMiles = price > 0 ? Math.max(0, +(yq.miles != null ? yq.miles : YQ_MILES_DEF) || 0) : 0;
  const miles = yqR2(driveMiles + runs * YQ_DUMP_RT);
  const mileage = yqR2(miles * YQ_MILE);
  const cost = yqR2(dumpFee + mileage), profit = yqR2(price - cost);
  const margin = price > 0 ? profit / price : 0;
  return { lines: lines, price: price, lbs: Math.round(lbs), loads: yqR2(load), runs: runs, dumpFee: dumpFee,
    miles: miles, mileage: mileage, cost: cost, profit: profit, margin: margin, underFloor: price > 0 && margin < YQ_FLOOR };
}

/* the wizard quote lines (cost per unit = disposal; mileage goes on WZ.miles, which wizPersist costs) */
function yqItems(c) {
  return c.lines.map(l => ({ serviceId: "", name: l.name, unit: "quote", price: l.price, qty: l.qty, cost: l.cost, notes: [], bandKey: "yard" }));
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  const rr = () => { if (typeof render === "function") render(); };
  function yqNew() { return { leaf: "", extraLoads: 0, trees: 0, rental: 0, sweep: 0, hedgeFt: 0, gutterFt: 0, miles: YQ_MILES_DEF, custom: [] }; }

  /* entry from the Quotes tab: a fresh wizard straight onto the yard screen */
  window.openYardQuote = function () {
    if (typeof startWizard !== "function") return;
    startWizard(); WZ.svc = "yard"; WZ.yq = yqNew(); WZ.step = "calc"; rr();
  };
  window.wizYardStart = function () { if (!WZ) return; WZ.svc = "yard"; if (!WZ.yq) WZ.yq = yqNew(); WZ.step = "calc"; rr(); };

  window.yqLeaf = function (k) { WZ.yq.leaf = (WZ.yq.leaf === k) ? "" : k; rr(); };
  window.yqStep = function (k, d) { WZ.yq[k] = Math.max(0, (+WZ.yq[k] || 0) + d); rr(); };
  window.yqNum = function (k, v) { WZ.yq[k] = Math.max(0, parseFloat(v) || 0); rr(); };
  window.yqCustAdd = function () { (WZ.yq.custom = WZ.yq.custom || []).push({ desc: "", price: "" }); rr(); };
  window.yqCustSet = function (i, k, v) { const c = WZ.yq.custom[i]; if (!c) return; c[k] = (k === "price") ? Math.max(0, parseFloat(v) || 0) : String(v || ""); rr(); };
  window.yqCustDel = function (i) { WZ.yq.custom.splice(i, 1); rr(); };
  window.yqCustField = function (k, v) { WZ.cust[k] = String(v || ""); };

  function yqReadCust() {
    ["name", "phone", "address"].forEach(k => { const e = document.getElementById("wc_" + k); if (e) WZ.cust[k] = e.value.trim(); });
  }
  window.yqSave = function () {
    yqReadCust();
    const c = yqCalc(WZ.yq), miss = [];
    if (!WZ.cust.name) miss.push("name"); if (!WZ.cust.phone && !WZ.cust.id) miss.push("phone"); if (!WZ.cust.address) miss.push("address");
    if (!c.lines.length) { alert("Tap at least one package."); return; }
    if (miss.length) { alert("Customer needs: " + miss.join(", ")); return; }
    WZ.items = yqItems(c); WZ.miles = c.miles;
    if (typeof wizFinish === "function") wizFinish();
  };

  const BIG = "min-height:48px;font-size:16px";
  function stepper(label, sub, k, val) {
    return '<div class="row" style="align-items:center;gap:8px;padding:8px 0;border-top:1px solid var(--line)">'
      + '<div class="grow"><b>' + esc(label) + '</b><div class="sub" style="white-space:normal">' + sub + '</div></div>'
      + '<button class="btn ghost" style="' + BIG + ';min-width:48px" onclick="yqStep(\'' + k + '\',-1)">−</button>'
      + '<b style="min-width:28px;text-align:center;font-size:18px">' + val + '</b>'
      + '<button class="btn ' + (val ? "acc" : "ghost") + '" style="' + BIG + ';min-width:48px" onclick="yqStep(\'' + k + '\',1)">+</button></div>';
  }

  window.wizYardUI = function () {
    if (!WZ.yq) WZ.yq = yqNew();
    const yq = WZ.yq, P = YQ_PRICES, c = yqCalc(yq), cu = WZ.cust || {};
    WZ.items = yqItems(c); WZ.miles = c.miles;
    if (typeof wizAutosave === "function") wizAutosave();
    const $ = n => (typeof money === "function") ? money(n) : "$" + n;

    let h = '<div class="row" style="margin:0 2px 10px"><div class="grow nm" style="font-size:18px">🍂 Yard quote</div>'
      + '<button class="btn ghost sm" onclick="exitWizard()">Cancel</button></div>';

    /* customer */
    h += '<div class="card">';
    if (cu.id) {
      h += '<div class="row" style="align-items:center"><div class="grow"><b>' + esc(cu.name) + '</b><div class="sub">' + esc(cu.address || "no address on file") + '</div></div>'
        + '<button class="btn ghost sm" onclick="wizClearCust()">Change</button></div>'
        + (cu.address ? "" : '<input id="wc_address" placeholder="Property address" style="margin-top:6px" oninput="yqCustField(\'address\',this.value)">');
    } else {
      h += '<div class="acwrap"><input id="wc_search" placeholder="🔍 Existing customer…" autocomplete="off" oninput="wizCustSearch()" onfocus="wizCustSearch()" onblur="setTimeout(function(){var b=document.getElementById(\'wc_sbox\');if(b)b.innerHTML=\'\';},200)"><div class="acbox" id="wc_sbox" style="max-height:240px;overflow-y:auto"></div></div>'
        + '<div class="sub" style="margin:6px 0 2px">or new:</div>'
        + '<input id="wc_name" value="' + esc(cu.name || "") + '" placeholder="Name" oninput="yqCustField(\'name\',this.value)">'
        + '<input id="wc_phone" value="' + esc(cu.phone || "") + '" inputmode="tel" placeholder="Phone" style="margin-top:6px" oninput="yqCustField(\'phone\',this.value)">'
        + '<div class="acwrap" style="margin-top:6px"><input id="wc_address" value="' + esc(cu.address || "") + '" placeholder="Address" oninput="yqCustField(\'address\',this.value);if(typeof addrSuggest===\'function\')addrSuggest(\'wc_address\',\'wc_abox\')"><div class="acbox" id="wc_abox"></div></div>';
    }
    h += '</div>';

    /* packages */
    h += '<div class="card"><div style="font-weight:800;margin-bottom:6px">Leaf cleanup</div><div class="row" style="gap:8px;flex-wrap:wrap">'
      + YQ_LEAF.map(t => [t.k, t.label, t.sub, P[t.key]]).map(o =>
        '<button class="btn ' + (yq.leaf === o[0] ? "acc" : "ghost") + ' grow" style="min-height:64px;font-size:16px;line-height:1.2" onclick="yqLeaf(\'' + o[0] + '\')">'
        + (yq.leaf === o[0] ? "✓ " : "") + o[1] + '<br><b>' + $(o[3]) + '</b> <span style="font-size:12px;opacity:.8">' + o[2] + '</span></button>').join("")
      + '</div>'
      + stepper("Extra trailer load", $(P.extraLoad) + " each", "extraLoads", +yq.extraLoads || 0)
      + stepper("Small trees", $(P.treeFirst) + " first · " + $(P.treeExtra) + " each extra · under 6 in., under 20 ft, open ground", "trees", +yq.trees || 0)
      + stepper("Holiday rental refresh", $(P.rental) + " · up to ½ trailer", "rental", +yq.rental || 0)
      + stepper("Commercial lot sweep", $(P.sweep) + " per visit", "sweep", +yq.sweep || 0)
      + '<div class="row" style="align-items:center;gap:8px;padding:8px 0;border-top:1px solid var(--line)"><div class="grow"><b>Hedge trimming</b><div class="sub" style="white-space:normal">$' + P.hedgePerFt + '/ft, ' + $(P.hedgeMin) + ' min · from the ground, up to 6 ft</div></div>'
      + '<input type="number" inputmode="numeric" min="0" value="' + (+yq.hedgeFt || "") + '" placeholder="0" style="width:80px;' + BIG + '" onchange="yqNum(\'hedgeFt\',this.value)"><span class="sub">ft</span></div>'
      + '<div class="row" style="align-items:center;gap:8px;padding:8px 0;border-top:1px solid var(--line)"><div class="grow"><b>Gutter cleaning</b><div class="sub" style="white-space:normal">' + $(P.gutterBase) + ' up to ' + P.gutterBaseFt + ' ft, $' + P.gutterPerFt + '/ft over · one-story, ground level, debris bagged and hauled</div></div>'
      + '<input type="number" inputmode="numeric" min="0" value="' + (+yq.gutterFt || "") + '" placeholder="0" style="width:80px;' + BIG + '" onchange="yqNum(\'gutterFt\',this.value)"><span class="sub">ft</span></div>'
      + '</div>';

    /* custom lines */
    h += '<div class="card"><div style="font-weight:800;margin-bottom:4px">Custom line</div>';
    (yq.custom || []).forEach((x, i) => {
      h += '<div class="row" style="gap:6px;align-items:center;margin-bottom:6px">'
        + '<input class="grow" value="' + esc(x.desc || "") + '" placeholder="Description" onchange="yqCustSet(' + i + ',\'desc\',this.value)">'
        + '<input type="number" inputmode="decimal" value="' + (x.price || "") + '" placeholder="$" style="width:84px" onchange="yqCustSet(' + i + ',\'price\',this.value)">'
        + '<button class="btn ghost sm" onclick="yqCustDel(' + i + ')">✕</button></div>';
    });
    h += '<button class="btn ghost" style="' + BIG + ';width:100%" onclick="yqCustAdd()">+ Add a line</button></div>';

    /* money */
    h += '<div class="card"><div class="row" style="align-items:center;gap:8px"><div class="grow sub">Round-trip miles to this yard</div>'
      + '<input type="number" inputmode="decimal" value="' + (yq.miles != null ? yq.miles : YQ_MILES_DEF) + '" style="width:80px" onchange="yqNum(\'miles\',this.value)"></div>'
      + (typeof cogsStrip === "function" ? cogsStrip(c.price, c.cost) : "")
      + '<div class="sub" style="white-space:normal">Hard costs: disposal ~' + (Math.round(c.lbs / 200) / 10) + ' ton = ' + $(c.dumpFee)
      + ' · ' + c.miles + ' mi (' + c.runs + ' dump run' + (c.runs === 1 ? "" : "s") + ') = ' + $(c.mileage) + '. No labor line.</div>'
      + (c.underFloor && typeof cogsStrip !== "function" ? '<div style="color:var(--danger)">⚠ Under the 35% margin floor.</div>' : '')
      + '</div>';

    h += '<div class="wizfoot"><div class="wf-amt"><span class="wf-lab">Quote</span><b>' + esc($(c.price)) + '</b></div>'
      + '<button class="btn acc grow" style="' + BIG + '" onclick="yqSave()">Save quote →</button></div>';
    return h;
  };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { yqCalc: yqCalc, YQ_LEAF: YQ_LEAF, yqItems: yqItems, YQ_PRICES: YQ_PRICES, YQ_WEIGHTS: YQ_WEIGHTS, YQ_DUMP_RT: YQ_DUMP_RT, YQ_MILES_DEF: YQ_MILES_DEF };
}
