/* ---------- GUIDED QUOTE WIZARD ---------- */
let WZON=false,WZ=null;
const WZ_SVC={obx:[["yard","🍂 Yard quote (leaves, trees, gutters)"],["softwash","🏠 House soft wash"],["roofwash","🧽 Roof soft wash"],["pressure","🚗 Driveway / concrete"],["deck","🪵 Deck / patio"],["windows","🪟 Windows"],["gutters","🏚️ Gutters"],["downspout","🔧 Gutter / downspout repair"],["lotclear","🌲 Lot / land clearing"],["brush","🍂 Brush & yard debris"],["storm","🌀 Storm cleanup"],["parking","🅿️ Parking lot"],["housewatch","👁️ House-watch"],["junk","🗑️ Junk removal"],["demo","🏚️ Shed / structure demo"],["teardown","🔨 Deck / fence / concrete teardown"],["paver","🧱 Paver patio / pad"],["frenchdrain","💧 French drain"],["steppath","🪨 Stepping-stone path"],["landscape","🌿 Landscaping / plant care"],["handyman","🔧 Handyman / custom job"],["custom","✏️ Custom line"]],
  jam:[["rental","🏠 Rental-Ready (per door)"],["lock","🔒 Smart locks"],["camera","🎥 Cameras"],["network","📶 Networking / WiFi"],["starlink","🛰️ Starlink"],["labor","🔧 Tech labor"],["custom","✏️ Custom line"]],
  /* lights: every line is a flat rate-card item (js/01 CATALOG.lights) picked on the review screen; the wizard only needs
     the custom-line calculator to get there. stone quotes live in jam (Ray, 2026-09-22) but the org must not crash. */
  lights:[["custom","🎄 Lights line (rate card on the next screen)"]],
  stone:[["custom","✏️ Custom line"]]};
const WZ_FIELDS={
 softwash:[{k:"qty",t:"num",label:"Wall area (sq ft)",ph:"e.g. 2000",warn:8000},{k:"stories",t:"sel",label:"Stories",opts:[["1","1 story"],["2","2 stories"],["3","3 stories"]]},{k:"heavy",t:"chk",label:"Heavy algae / soiling"}],
 roofwash:[{k:"qty",t:"num",label:"Roof area (sq ft)",ph:"e.g. 2000",warn:8000},{k:"steep",t:"chk",label:"Steep or hard access"},{k:"heavy",t:"chk",label:"Heavy soiling"}],
 pressure:[{k:"qty",t:"num",label:"Concrete area (sq ft)",ph:"e.g. 600",warn:6000},{k:"oil",t:"chk",label:"Oil / rust stains"}],
 deck:[{k:"qty",t:"num",label:"Deck area (sq ft)",ph:"e.g. 300",warn:2000}],
 windows:[{k:"qty",t:"num",label:"Number of panes",ph:"e.g. 24",warn:120},{k:"intext",t:"chk",label:"Interior + exterior"},{k:"upper",t:"num",label:"Upper-floor panes",ph:"0"}],
 gutters:[{k:"qty",t:"num",label:"Linear feet of gutter",ph:"e.g. 160",warn:600},{k:"stories",t:"sel",label:"Stories",opts:[["1","1 story"],["2","2 stories"]]}],
 parking:[{k:"qty",t:"num",label:"Number of spaces",ph:"e.g. 80",warn:800},{k:"freq",t:"sel",label:"Frequency",opts:[["one-time","One-time"],["weekly","Weekly"],["daily","Daily"]]}],
 housewatch:[{k:"size",t:"sel",label:"Home size",opts:[["small","Up to 4 bedrooms"],["medium","5–8 bedrooms"],["large","9+ / estate"]]},{k:"freq",t:"sel",label:"Frequency",opts:[["monthly","Monthly"],["bi-weekly","Bi-weekly"],["weekly","Weekly"]]},{k:"access",t:"sel",label:"Area",opts:[["","Standard: Moyock–Duck, Manteo–Nags Head"],["north","North of Duck (Corolla)"],["south","South of Nags Head (Hatteras Island)"],["carova","Carova"],["ocracoke","Ocracoke"]]},{k:"miles",t:"num",label:"Miles from Harbinger, one-way",ph:"only for north / south"}],
 junk:[{k:"eighths",t:"num",label:"Truck fraction (1–8 eighths)",ph:"e.g. 4",warn:8}],
 lock:[{k:"count",t:"num",label:"How many locks?",ph:"1",warn:30},{k:"type",t:"sel",label:"Lock type",opts:[["wifi","Wi-Fi deadbolt (Yale/Schlage)"],["retrofit","Retrofit (August — keeps key)"],["budget","Budget (Ultraloq/Wyze)"],["customer-supplied","Customer-supplied (install only)"]]},{k:"hub",t:"chk",label:"Z-Wave/Zigbee hub needed"},{k:"code",t:"chk",label:"PIN / PMS code setup"},{k:"weakwifi",t:"chk",label:"Weak Wi-Fi at the door"}],
 camera:[{k:"count",t:"num",label:"How many cameras?",ph:"4",warn:32},{k:"runs",t:"num",label:"Cable runs (blank = same as cameras)",ph:""}],
 network:[{k:"aps",t:"num",label:"WiFi access points",ph:"0"},{k:"drops",t:"num",label:"Cat6 data drops",ph:"0"},{k:"design",t:"chk",label:"Network design + config"}],
 starlink:[{k:"mount",t:"sel",label:"Mount type",opts:[["eave","Eave / ground (simple)"],["roof","Roof pivot mount"],["pole","Pole / mast"]]},{k:"ext",t:"num",label:"50-ft cable extensions",ph:"0"}],
 labor:[{k:"hours",t:"num",label:"Hours",ph:"2",warn:40}],
 custom:[{k:"name",t:"txt",label:"Describe the line item",ph:"e.g. Travel surcharge"},{k:"price",t:"num",label:"Price ($)",ph:"0"}]
};
window.startWizard=function(){if(typeof navRecordOrigin==="function")navRecordOrigin("quotes");/* the wizard takes over the Quotes tab — remember where we came from (e.g. a quote row tapped from the Jobs table) so exit/delete return there, not always Quotes */WZ={step:"cust",cust:{name:"",phone:"",address:"",source:"",notes:"",id:"",propertyId:"",soldBy:""},items:[],recurring:false,disc:0,discPct:null,miles:0,days:1,hours:0,haul:"pickup",zone:"local",travelMiles:null,svc:null,inp:{},deep:{},deepMods:{},deepSearch:"",id:null,invoiced:false,paid:false,paymentLink:"",finalPrice:0,adjNote:""};WZON=true;TAB="quotes";render();};
/* Open a saved quote (or a preset line / known customer) straight INTO the wizard — the
   single quote editor. Replaces the retired standalone modal that used to live in js/08. */
window.openQuote=function(id,customerId,preset){
  const d=D();const q=id?d.quotes.find(x=>x.id===id):null;
  startWizard();
  if(q){
    WZ.id=q.id;
    WZ.cust={id:q.customerId||"",name:q.cust||(q.customerId?custName(q.customerId):""),phone:"",address:q.address||"",source:"",soldBy:"",notes:"",propertyId:q.propertyId||""};
    if(q.customerId){const c=d.customers.find(x=>x.id===q.customerId);if(c){WZ.cust.phone=c.phone||"";WZ.cust.source=c.source||"";WZ.cust.soldBy=c.soldBy||"";}}
    WZ.items=JSON.parse(JSON.stringify(q.items||[]));
    // WRITE-IN PRICE title: a custom/retroactive quote's flat line should read as the job it was for, not the
    // generic "Custom price". Carry the quote/job title, and HEAL legacy quotes saved before the _flat marker was
    // persisted (a lone "Custom price" line on a titled quote): re-mark it flat + adopt the title.
    WZ.title=q.title||"";
    if(WZ.items.length===1&&WZ.items[0]&&(WZ.items[0]._flat||WZ.items[0].name==="Custom price")){WZ.items[0]._flat=true;if(WZ.title&&(!WZ.items[0].name||WZ.items[0].name==="Custom price"))WZ.items[0].name=WZ.title;}
    WZ.recurring=!!q.recurring;WZ.miles=q.miles||0;WZ.days=q.estDays||1;WZ.hours=q.hours||0;WZ.crewN=q.crewN||1;WZ.disposalTrip=!!q.disposalTrip;WZ.haul=q.haul||"pickup";
    WZ.disc=q.manualDisc!=null?q.manualDisc:Math.max(0,(q.discount||0)-(q.recurring?Math.round((q.subtotal||0)*0.2):0));
    WZ.discPct=null;WZ.invoiced=!!q.invoiced;WZ.paid=!!q.paid;WZ.paymentLink=q.paymentLink||"";WZ.finalPrice=q.finalPrice||0;WZ.adjNote=q.adjNote||"";WZ.taxable=!!q.taxable;
    WZ.accepted=!!q.accepted;WZ.jobId=q.jobId||"";WZ.acceptedDate=q.acceptedDate||"";
    WZ.digRentKind=q.digRentKind||"";WZ.digRentDays=+q.digRentDays||0;WZ.digRentRate=+q.digRentRate||0;   // js/120 machine rental
    if(q.pv){WZ.pv=JSON.parse(JSON.stringify(q.pv));WZ._pvFromSave=true;}else{WZ._pvFromSave=false;}   // builder inputs for change-order editing
    if(q.fd){WZ.fd=JSON.parse(JSON.stringify(q.fd));WZ._fdFromSave=true;}else{WZ._fdFromSave=false;}   // french-drain builder inputs (change-order editing)
    if(q.sp){WZ.sp=JSON.parse(JSON.stringify(q.sp));WZ._spFromSave=true;}else{WZ._spFromSave=false;}   // stepping-stone-path builder inputs (change-order editing)
    if(q.survey)WZ.surveyId=q.survey;   // LANDSCAPE (js/113): back-link to the site survey this quote was assembled from (Phase 2 can reopen it)
    WZ.step="review";
  } else {
    if(preset)WZ.items=JSON.parse(JSON.stringify(preset));
    if(customerId){const c=d.customers.find(x=>x.id===customerId);if(c){WZ.cust.id=c.id;WZ.cust.name=c.name||c.company||"";WZ.cust.phone=c.phone||"";WZ.cust.source=c.source||"";WZ.cust.soldBy=c.soldBy||"";const ps=propsForCust(c.id);if(ps[0]){WZ.cust.address=ps[0].address||"";WZ.cust.propertyId=ps[0].id||"";}}}
    WZ.step=(WZ.items&&WZ.items.length)?"review":(customerId?"pick":"cust");
  }
  wizLockReconcile();
  render();
};
/* ---- in-use soft lock for the quote being edited (js/35-locks.js) ---- */
function wizAlive(){return !!(typeof WZON!=="undefined"&&WZON&&TAB==="quotes"&&WZ&&WZ.id&&!WZ.readonly);}
function wizOnLost(){if(WZON&&WZ){WZ.readonly=true;WZ.lockBy=(typeof findLockRec==="function")?findLockRec("quote",WZ.id):null;render();}}
function wizLockReconcile(){
  if(typeof lockAcquire!=="function")return;
  if(!WZON||!WZ||!WZ.id||WZ.readonly)return;
  const other=otherActiveLock("quote",WZ.id);
  if(other){WZ.readonly=true;WZ.lockBy=other;return;}
  if(!lockHeld("quote",WZ.id))lockAcquire("quote",WZ.id,{onLost:wizOnLost,alive:wizAlive});
}
function wizLockedAlert(){if(WZ&&WZ.readonly){alert("This quote is being edited by "+((WZ.lockBy&&WZ.lockBy.name)||"another user")+". Take over editing to make changes.");return true;}return false;}
window.wizTakeOver=function(){if(!WZ||!WZ.id)return;WZ.readonly=false;WZ.lockBy=null;
  if(typeof lockAcquire==="function")lockAcquire("quote",WZ.id,{onLost:wizOnLost,alive:wizAlive});render();};
window.exitWizard=function(){if(typeof lockReleaseCurrent==="function")lockReleaseCurrent();wizClearDraft();WZON=false;if(typeof navReturn==="function"){navReturn("quotes");}else{render();}};   // close/cancel/delete/done → return to the list we opened the wizard from (e.g. Jobs table), falling back to the Quotes tab
/* Save & go back — the bottom (always-visible sticky-footer) exit for an editing session, so you don't have to
   scroll back up to the top "Close". Persists the current edits first (so nothing typed is lost), then returns. */
window.wizBack=function(){if(typeof wizLockedAlert==="function"&&wizLockedAlert())return;if(WZ&&WZ.id&&WZ.items&&WZ.items.length&&typeof wizPersist==="function")wizPersist();exitWizard();};
/* ---- draft autosave + resume (survive back / close) ---- */
const WZ_DRAFT_KEY="jsuite_wzdraft";
window.wizAutosave=function(){try{if(WZON&&WZ&&WZ.step&&WZ.step!=="done")localStorage.setItem(WZ_DRAFT_KEY,JSON.stringify({biz:S.biz,ts:now(),wz:WZ}));}catch(e){}};
function wzDraftMeta(){try{const d=JSON.parse(localStorage.getItem(WZ_DRAFT_KEY)||"null");if(!d||!d.wz||d.biz!==S.biz)return null;const wz=d.wz;let sub=0;(wz.items||[]).forEach(it=>sub+=(it.price||0)*(it.qty||1));return{name:(wz.cust&&wz.cust.name)||"",items:(wz.items||[]).length,total:sub,editing:!!wz.id};}catch(e){return null;}}
window.wizResumeDraft=function(){try{const d=JSON.parse(localStorage.getItem(WZ_DRAFT_KEY)||"null");if(!d||!d.wz)return;if(d.biz&&d.biz!==S.biz)setBiz(d.biz);WZ=d.wz;if(!WZ.step||WZ.step==="done")WZ.step=(WZ.items&&WZ.items.length)?"review":"cust";WZON=true;TAB="quotes";render();}catch(e){}};
window.wizDiscardDraft=function(){wizClearDraft();WZON=false;render();};
function wizHead(n,total,title){return `<div class="row" style="margin:0 2px 10px"><div class="grow"><div class="sub">Step ${n} of ${total}</div><div class="nm" style="font-size:18px">${title}</div></div><button class="btn ghost sm" onclick="exitWizard()">Cancel</button></div>`;}
function wizRender(){wizAutosave();const f={cust:wizCust,pick:wizPick,calc:wizCalc,review:wizReview,done:wizDone}[WZ.step];view.innerHTML=f();}
function wizCust(){const c=WZ.cust;
  return wizHead(1,5,"Who's the quote for?")+`<div class="card">
    <label>Find an existing customer</label>
    <div class="acwrap"><input id="wc_search" placeholder="Type a name, or tap to browse…" autocomplete="off" oninput="wizCustSearch()" onfocus="wizCustSearch()" onblur="setTimeout(function(){var b=document.getElementById('wc_sbox');if(b)b.innerHTML='';},200)"><div class="acbox" id="wc_sbox" style="max-height:260px;overflow-y:auto"></div></div>
    ${c.id?`<div class="muted" style="margin-top:4px">Linked: <b>${esc(c.name)}</b> — <a href="#" onclick="wizClearCust();return false">clear</a></div>`:""}
    <div id="wc_propwrap">${wizPropPicker()}</div>
    <div style="border-top:1px solid var(--line);margin:14px 0"></div>
    <label>Name *</label><input id="wc_name" value="${esc(c.name)}" placeholder="Customer or property name">
    <label>Phone *</label><input id="wc_phone" value="${esc(c.phone)}" inputmode="tel" placeholder="(252) ___-____">
    <label>Property address *</label><div class="acwrap"><input id="wc_address" value="${esc(c.address)}" placeholder="Start typing the address…" oninput="addrSuggest('wc_address','wc_abox')"><div class="acbox" id="wc_abox"></div></div>
    <label>How'd they find us?</label><select id="wc_source" onchange="WZ.cust.source=this.value;var w=document.getElementById('wc_soldwrap');if(w)w.innerHTML=wizSoldPicker()">${SOURCES.map(o=>`<option value="${o}" ${c.source===o?"selected":""}>${o||"— select —"}</option>`).join("")}</select>
    <div id="wc_soldwrap">${wizSoldPicker()}</div>
    <label>Notes (gate code, pets, access…)</label><textarea id="wc_notes">${esc(c.notes)}</textarea>
    <p class="muted" id="wc_err" style="margin-top:8px"></p>
    <button class="btn acc" style="margin-top:6px" onclick="wizCustNext()">Next: pick services →</button>
  </div>`;}
function wizPropPicker(){const c=WZ.cust;if(!c.id)return"";const ps=propsForCust(c.id);if(ps.length<2)return"";
  return `<label>Which property is this job for? <span class="sub">(${ps.length} on file)</span></label><div style="display:flex;flex-direction:column;gap:6px;margin:2px 0 4px">${ps.map(p=>`<button class="btn ${c.propertyId===p.id?"acc":"ghost"} sm" style="text-align:left;justify-content:flex-start;white-space:normal" onclick="wizPickProp('${p.id}')">${c.propertyId===p.id?"✓ ":""}<b>${esc(p.label||"Property")}</b>${p.address?" — "+esc(p.address):""}</button>`).join("")}</div>`;}
function wizSoldPicker(){const c=WZ.cust;if(c.source!=="Cold call / in-person")return"";
  return `<label>Which team member made this sale? (credit)</label><select id="wc_sold"><option value="">— none —</option>${users().map(u=>`<option value="${u.id}" ${c.soldBy===u.id?"selected":""}>${esc(u.username)}</option>`).join("")}</select>`;}
window.wizCustSearch=function(){
  const q=val("wc_search").toLowerCase().trim();const box=document.getElementById("wc_sbox");if(!box)return;
  let m=actC().slice().sort((a,b)=>(a.name||a.company||"").toLowerCase().localeCompare((b.name||b.company||"").toLowerCase()));   // alphabetical — browse the whole list on focus
  if(q)m=m.filter(c=>((c.name||"")+" "+(c.company||"")+" "+(c.phone||"")).toLowerCase().indexOf(q)>=0);                          // …and filter as you type
  m=m.slice(0,50);
  box.innerHTML=m.length?m.map(c=>`<div class="acitem" onclick="wizPickCust('${c.id}')">${esc(c.name||c.company)}${c.phone?" · "+esc(typeof fmtPhone==="function"?fmtPhone(c.phone):c.phone):""}</div>`).join(""):`<div class="acitem muted">No match — just fill in the fields below to add new.</div>`;};
window.wizPickCust=function(id){const cust=D().customers.find(x=>x.id===id);if(!cust)return;
  const ps=propsForCust(cust.id);const prop=ps[0]||{address:"",id:""};
  WZ.cust={id:cust.id,name:cust.name||cust.company||"",phone:cust.phone||"",address:prop.address||"",propertyId:prop.id||"",source:cust.source||"",soldBy:cust.soldBy||"",notes:""};render();};
window.wizClearCust=function(){WZ.cust={name:"",phone:"",address:"",source:"",notes:"",id:"",propertyId:"",soldBy:""};render();};
window.wizPickProp=function(pid){const p=D().properties.find(x=>x.id===pid);if(p){WZ.cust.propertyId=p.id;WZ.cust.address=p.address;render();}};
window.wizCustNext=function(){
  WZ.cust.name=val("wc_name");WZ.cust.phone=val("wc_phone");WZ.cust.address=val("wc_address");WZ.cust.source=val("wc_source");WZ.cust.notes=val("wc_notes");
  const sold=document.getElementById("wc_sold");if(sold)WZ.cust.soldBy=sold.value;
  const miss=[];if(!WZ.cust.name)miss.push("name");if(!WZ.cust.phone)miss.push("phone");if(!WZ.cust.address)miss.push("address");
  if(miss.length){document.getElementById("wc_err").innerHTML='<span style="color:var(--danger)">Please fill in: '+miss.join(", ")+" (required).</span>";return;}
  WZ.step=(WZ.items&&WZ.items.length)?"review":"pick";render();
};
function wizPick(){const list=WZ_SVC[S.biz]||WZ_SVC.stone;
  return wizHead(2,5,"What do they need?")+`<div class="card"><div class="muted" style="margin-bottom:8px">Tap a service to price it. You can add several.</div>
    <div class="grid2">`+list.map(s=>`<button class="btn ghost" style="text-align:left;margin-bottom:8px" onclick="wizSetSvc('${s[0]}')">${s[1]}</button>`).join("")+`</div></div>
    ${WZ.items.length?`<button class="btn acc" style="margin-top:4px" onclick="WZ.step='review';render()">Review ${WZ.items.length} item(s) →</button>`:""}`;}
window.wizSetSvc=function(k){if(k==="demo"){openDemoEst();return;}if(k==="teardown"){if(typeof openTeardownEst==="function")openTeardownEst();return;}if(k==="paver"){openPaverEst();return;}if(k==="frenchdrain"){openFrenchDrainEst();return;}if(k==="steppath"){openStepPathEst();return;}if(k==="downspout"){if(typeof openDownspoutEst==="function")openDownspoutEst();return;}if(k==="handyman"){if(typeof wizHandymanStart==="function")wizHandymanStart();return;}if(k==="yard"){if(typeof wizYardStart==="function")wizYardStart();return;}if(k==="landscape"){if(typeof openLandscapeSurvey==="function")openLandscapeSurvey();return;}if(k==="parking"){if(typeof openParkingLotEst==="function")openParkingLotEst();return;}   /* ⛔ used to do TAB="map" — it threw away the quote you were building. js/158 keeps you in it. */WZ.svc=k;WZ.inp={};WZ.deepSearch="";render2calc();};   /* junk falls through to wizCalc → wizJunkUI (the comprehensive item builder) */
function render2calc(){WZ.step="calc";render();setTimeout(wizLive,20);}
/* CHANGE SERVICE TYPE — from the review of an existing quote, clear the line item(s) and go back to the service
   picker to rebuild it as a real service (French drain, paver, junk…). Keeps the customer + quote id; receipts live
   on the JOB, not the quote line, so they're untouched. */
window.wizChangeServiceType=function(){
  if(typeof wizLockedAlert==="function"&&wizLockedAlert())return;
  if(WZ.items&&WZ.items.length&&!confirm("Rebuild this quote as a different service?\n\nThe current line item(s) will be cleared and you'll pick a new service to build. The customer, the quote, and any attached receipts all stay (receipts live on the job, not the quote line)."))return;
  WZ.items=[];WZ.svc=null;WZ.inp={};WZ.deep={};WZ.deepMods={};WZ.deepSearch="";WZ.disc=0;WZ.discPct=null;WZ.digRentKind="";WZ.digRentDays=0;WZ.digRentRate=0;
  WZ.step="pick";wizAutosave();render();
};
function wizCalc(){const k=WZ.svc,R=getRates(),r=R[k],fields=WZ_FIELDS[k];
  if(k==="junk")return wizJunkUI();
  if(k==="paver")return wizPaverUI();
  if(k==="frenchdrain")return wizFrenchDrainUI();
  if(k==="steppath")return wizStepPathUI();
  if(k==="downspout")return (typeof wizDownspoutUI==="function")?wizDownspoutUI():"";
  if(k==="handyman")return (typeof wizHandymanUI==="function")?wizHandymanUI():"";
  if(k==="yard")return (typeof wizYardUI==="function")?wizYardUI():"";
  if(k==="landscape")return (typeof wizLandscapeUI==="function")?wizLandscapeUI():"";
  if(k==="shrubrem")return wizBrushUI();
  if(DEEP[k])return wizDeepUI(k);
  const hint=(r&&r.hint)?`<p class="muted" style="margin-bottom:8px">${esc(r.hint)}</p>`:"";
  const f=fields.map(fl=>{
    const v=WZ.inp[fl.k]!=null?WZ.inp[fl.k]:"";
    if(fl.t==="num"||fl.t==="txt")return `<label>${fl.label}</label><input id="wf_${fl.k}" ${fl.t==="num"?'type="number" inputmode="decimal"':""} value="${esc(v)}" placeholder="${fl.ph||""}" oninput="wizLive()">`;
    if(fl.t==="sel")return `<label>${fl.label}</label><select id="wf_${fl.k}" onchange="wizLive()">${fl.opts.map(o=>`<option value="${o[0]}" ${v===o[0]?"selected":""}>${o[1]}</option>`).join("")}</select>`;
    if(fl.t==="chk")return `<div class="toggle"><input type="checkbox" id="wf_${fl.k}" ${v?"checked":""} onchange="wizLive()"><label style="margin:0">${fl.label}</label></div>`;
    return "";
  }).join("");
  return wizHead(3,5,(r?r.label:"Custom line"))+crewAidCard(k)+`<div class="card">${hint}${f}
    <div class="totbar" style="border-top-color:var(--accent)"><span class="lab">This line</span><span class="amt" id="wz_live">$0</span></div>
    <div id="wz_note" class="muted" style="font-size:13px"></div>
  </div>
  <div class="wizfoot"><div class="wf-amt"><span class="wf-lab">This line</span><b id="wz_foot">$0</b></div><button class="btn ghost sm" onclick="WZ.step='pick';render()">← Back</button><button class="btn acc grow" onclick="wizAddItem()">Add to quote</button></div>`;}
function wizReadInp(){const fields=WZ_FIELDS[WZ.svc];if(!fields)return WZ.inp||{};const o={};fields.forEach(fl=>{const e=document.getElementById("wf_"+fl.k);if(!e)return;o[fl.k]=fl.t==="chk"?e.checked:(fl.t==="num"?parseFloat(e.value)||0:e.value);});WZ.inp=o;return o;}
window.wizLive=function(){if(!WZ_FIELDS[WZ.svc])return;const inp=wizReadInp();let res;
  if(WZ.svc==="custom")res={name:inp.name||"Custom line",price:rnd5(inp.price||0),notes:[]};
  else res=calcQuote(WZ.svc,inp)||{price:0,notes:[]};
  const el=document.getElementById("wz_live");if(el)el.textContent=money(res.price);
  const ft=document.getElementById("wz_foot");if(ft)ft.textContent=money(res.price);
  const nb=document.getElementById("wz_note");if(nb){let notes=(res.notes||[]).slice();
    const fl=WZ_FIELDS[WZ.svc].find(x=>x.warn);if(fl&&(inp[fl.k]||0)>fl.warn)notes.unshift("⚠ That's a big number ("+inp[fl.k]+") — double-check before quoting.");
    nb.innerHTML=notes.map(n=>"• "+esc(n)).join("<br>");}
};
window.wizAddItem=function(){const inp=wizReadInp();let res;
  if(WZ.svc==="custom"){if(!inp.name||!inp.price){alert("Add a description and price.");return;}res={name:inp.name,price:rnd5(inp.price),notes:[]};}
  else{if(!inp.qty&&!inp.count&&!inp.hours&&WZ.svc!=="housewatch"&&WZ.svc!=="starlink"&&WZ.svc!=="network"){alert("Enter the amount of work first.");return;}res=calcQuote(WZ.svc,inp);}
  WZ.items.push({name:res.name,price:res.price,cost:(res.cost||0),notes:res.notes||[],qty:1,unit:"quote",serviceId:""});
  WZ.step="review";render();
};
window.wizRemItem=function(i){WZ.items.splice(i,1);render();};
/* discount: chips re-render (to re-highlight); the live %/flat inputs update in place to keep focus */
window.wizDiscPct=function(p){p=p||0;let s=0;(WZ.items||[]).forEach(it=>s+=(it.price||0)*(it.qty||1));WZ.discPct=p;WZ.disc=Math.round(s*p/100);render();};
window.wizDiscPctLive=function(v){let p=parseFloat(v)||0,s=0;(WZ.items||[]).forEach(it=>s+=(it.price||0)*(it.qty||1));WZ.discPct=p;WZ.disc=Math.round(s*p/100);const fl=document.getElementById("wz_disc");if(fl)fl.value=WZ.disc;wizReviewTotals();};
window.wizDiscFlat=function(v){WZ.disc=parseFloat(v)||0;WZ.discPct=null;wizReviewTotals();};
/* the price dial: sets the final price directly. disc = quote − price (negative disc = markup). updates inputs + live summary */
window.wizPriceSlide=function(price,sub){price=parseFloat(price)||0;WZ.disc=Math.round((sub||0)-price);WZ.discPct=null;
  const fl=document.getElementById("wz_disc");if(fl)fl.value=WZ.disc>0?WZ.disc:"";const pf=document.getElementById("wz_discpct");if(pf)pf.value="";
  wizReviewTotals();};
/* WRITE-IN PRICE — for a custom / retroactive quote with no line items (the slider needs line items to work off,
   and negative-discount "markup" is nonsense at a $0 subtotal). Type the total → it becomes a single flat line
   item (_flat), so the whole pricing/finance/invoice chain treats it as a normal quote (sub=price, no discount).
   Only offered when there are NO real line items; clearing the box drops the flat line. */
window.wizSetFlatPrice=function(v){
  if(typeof wizLockedAlert==="function"&&wizLockedAlert())return;
  let p=parseFloat(v);if(!isFinite(p)||p<0)p=0;
  WZ.items=WZ.items||[];
  const fi=WZ.items.findIndex(it=>it&&it._flat);
  const _nm=(WZ.title||"").trim()||"Custom price";   // name the line after the job it was for, not a generic label
  if(p>0){
    if(fi>=0){const c=WZ.items[fi];c.price=p;c.qty=1;c.cost=0;c.unit="flat";c._flat=true;if(!c.name||c.name==="Custom price")c.name=_nm;}
    else WZ.items.push({name:_nm,price:p,qty:1,cost:0,unit:"flat",_flat:true});
    WZ.disc=0;WZ.discPct=null;   // the number you typed IS the price — nothing stacked on top
  } else if(fi>=0){WZ.items.splice(fi,1);}
  if(typeof wizAutosave==="function")wizAutosave();
  render();
};
/* ← from the review back to the load builder; drop the line being edited so re-adding doesn't duplicate (the builder still holds WZ.junk / WZ.inp) */
window.wizBackToBuild=function(){WZ.items=[];WZ.step="calc";render();setTimeout(function(){if(typeof wizLive==="function")wizLive();},20);};   // one service per quote — drop this build's lines; the builder keeps its state (WZ.junk/WZ.deep/WZ.brush). Hidden for the modal tools (paver/demo).

/* ---- the single editable review/edit screen ---- */
/* infer a market-band key from the line-item name — fallback for legacy quotes saved before bandKey was persisted */
function guessBandKey(name){ name=String(name||"").toLowerCase(); if(/paver/.test(name))return "paver"; if(/stepping.?stone|stepping stone|stone path|rock path/.test(name))return "steppath"; if(/french ?drain|trench drain/.test(name))return "frenchdrain"; if(/downspout|gutter repair|gutter.*(repair|reroute|relocat)/.test(name))return "downspout"; if(/handyman/.test(name))return "handyman"; if(/hot tub/.test(name))return "hottubdemo"; if(/paver.*(removal|demo)/.test(name))return "paverdemo"; if(/deck removal|deck demo/.test(name))return "deckdemo"; if(/fence removal|fence demo/.test(name))return "fencedemo"; if(/strip.?out|interior demo|gut/.test(name))return "intdemo"; if(/concrete (slab|wall) removal/.test(name))return "concdemo"; if(/demo|demolition/.test(name))return "demo"; if(/brush|shrub|stump|tree/.test(name))return "brush"; if(/junk|clean.?out|move.?out|haul/.test(name))return "junk"; return null; }
/* MARKET-VALUE band (paver): a multi-colored gradient = the NATIONAL market (red below → green good →
   yellow high → orange above); the OBX premium range is the outlined region between its two markers;
   ▲ = your price, ▼ = the price that clears Ray's $45/hr. The look Ray liked, with the market data. */
function pvBandHTML(mkt, total){
  const pay45=+mkt.pay45||0, natMid=(mkt.natLo+mkt.natHi)/2;
  const lo=Math.min(mkt.natLo,total)*0.85, hi=Math.max(mkt.obxHi,pay45,total)*1.05, span=(hi-lo)||1;
  const pos=v=>Math.min(100,Math.max(0,(v-lo)/span*100));
  const z1=pos(mkt.natLo),z2=pos(natMid),z3=pos(mkt.natHi),pP=pos(total),payP=pos(pay45),oL=pos(mkt.obxLo),oR=pos(mkt.obxHi);
  const v=total<mkt.natLo?["below market — underpriced","#c1121f"]:total<=mkt.natHi?["fair national market","#1a7f37"]:total<=mkt.obxHi?["Outer Banks premium","#0e7c86"]:["above OBX market","#c1121f"];
  return `<div style="position:relative;height:36px;margin-top:12px">
    <div style="position:absolute;top:-2px;left:${payP}%;transform:translateX(-50%);font-size:9px;color:#b8860b;white-space:nowrap;font-weight:700">▼ $45/hr</div>
    <div style="position:absolute;top:10px;left:${(oL+oR)/2}%;transform:translateX(-50%);font-size:8.5px;color:#0e7c86;font-weight:800;white-space:nowrap">◀ OBX ▶</div>
    <div style="position:absolute;top:18px;left:0;right:0;height:13px;background:linear-gradient(90deg,#f1a9a9 0 ${z1}%,#9ed89e ${z1}% ${z2}%,#ffd97a ${z2}% ${z3}%,#ef9a6b ${z3}% 100%);border-radius:7px"></div>
    <div style="position:absolute;top:16px;height:17px;left:${oL}%;width:${Math.max(1,oR-oL)}%;border:2px solid #0e7c86;border-radius:4px;box-sizing:border-box"></div>
    <div style="position:absolute;top:15px;height:19px;left:${pP}%;width:3px;background:#0b1f3a;border-radius:2px"></div>
  </div>
  <div class="sub" style="font-size:11.5px"><b style="color:${v[1]}">📊 ${v[0]}</b> · <span style="color:#1a7f37">national ${money(mkt.natLo)}–${money(mkt.natHi)}</span> · <span style="color:#0e7c86">OBX ${money(mkt.obxLo)}–${money(mkt.obxHi)}</span> · clears $45/hr at <b>${money(pay45)}</b></div>`;
}
/* Recover the market band for paver quotes saved before mkt existed: parse the sq ft out of the line
   breakdown and recompute it (in-memory; persists if re-saved). Idempotent — skips if mkt is already set. */
function pvEnsureMkt(){
  if(typeof WZ==="undefined" || !WZ) return;   // null-safe: nothing to enrich without an active quote
  const it = WZ.items && WZ.items[0]; if(!it || it.mkt) return;
  if(!(it.bandKey==="paver" || (typeof guessBandKey==="function" && guessBandKey(it.name)==="paver"))) return;
  if(typeof pvMarketBand !== "function") return;
  const m = /(\d+(?:\.\d+)?)\s*sq\.?\s?ft/i.exec([].concat(it.breakdown||[], it.notes||[]).join(" "));
  const area = m ? Math.round(+m[1]) : 0; if(!(area>0)) return;
  const cost = (typeof itemsCost==="function") ? itemsCost(WZ.items) : 0;
  const personHrs = Math.max(1, WZ.crewN||1) * (WZ.hours||0);
  it.mkt = pvMarketBand(area, cost, personHrs);
}
/* Multi-day SITE travel: the linked property round-trip is driven ONCE PER DAY. The base quote already
   covers ~1 trip (deep/junk/paver each bake in one site round-trip in both price and cost), so the EXTRA
   hard cost of a multi-day job = (days−1) × site round-trip miles × IRS rate. SITE travel ONLY — the
   dump/disposal mileage (WZ.miles / DISPOSAL_TRIP_MILES) is NEVER multiplied. Reuses wizSiteDriveRT()/QE.MILEAGE. */
function wizExtraDaysCost(){const days=Math.max(1,+((typeof WZ!=="undefined"&&WZ&&WZ.days)||1));if(days<=1)return 0;const rt=(typeof wizSiteDriveRT==="function")?(wizSiteDriveRT().rt||0):0;const MIL=(typeof QE!=="undefined"?QE.MILEAGE:0.725);return Math.round((days-1)*rt*MIL);}
window.wizSetDays=function(v){if(wizLockedAlert&&wizLockedAlert())return;WZ.days=Math.max(1,parseInt(v,10)||1);wizAutosave();render();};
function reviewSummaryHTML(){
  if(typeof WZ==="undefined" || !WZ || !Array.isArray(WZ.items)) return "";   // null-safe: no active quote → nothing to summarize
  pvEnsureMkt();
  let sub=0;WZ.items.forEach(it=>sub+=(it.price||0)*(it.qty||1));
  const total=Math.max(0,sub-(WZ.disc||0));
  const cost=itemsCost(WZ.items)+wizExtraDaysCost()+(typeof digRentCostWZ==="function"?digRentCostWZ():0);   // + machine rental on digging jobs (js/120)     // hard cost (disposal + 1 site trip baked into line) + extra multi-day SITE round-trips
  const profit=total-cost;
  const crewN=Math.max(1,WZ.crewN||1), hrs=WZ.hours||0, personHrs=crewN*hrs;
  const fieldPool=Math.max(0,total-cost)*0.48;           // (revenue − hard costs) × 60% labor × 80% field work
  const perPersonField=fieldPool/crewN, perHr=hrs>0?perPersonField/hrs:0;
  const TGT=(typeof QE!=="undefined"?QE.TAKE_HOME:45), CF=(typeof QE!=="undefined"?QE.CREW_FLOOR:30);
  const tier=perHr>=TGT?2:perHr>=CF?1:0, tCol=["var(--danger)","#b8860b","var(--accent)"][tier], tIcon=["⚠","⚠","✓"][tier];
  const priceFor=rate=>Math.ceil((rate*personHrs/0.48+cost)/5)*5;   // price to clear a given $/hr each
  const notes=[].concat.apply([],WZ.items.map(it=>it.notes||[]));
  // market band (colored zones) — same look as the junk builder; the price marker slides as you discount
  const _bk=[(typeof WZ!=="undefined"&&WZ.svc),(WZ.items[0]&&WZ.items[0].bandKey),(WZ.items[0]&&guessBandKey(WZ.items[0].name)),"junk"].find(k=>k&&typeof MARKET_BANDS!=="undefined"&&MARKET_BANDS[k])||"junk";
  const B=(typeof MARKET_BANDS!=="undefined"&&MARKET_BANDS[_bk])?MARKET_BANDS[_bk]:{lo:150,hi:800};
  const bandLo=B.lo,bandHi=B.hi,bMid=(bandLo+bandHi)/2,bMax=bandHi*1.3;
  const z1=bandLo/bMax*100,z2=bMid/bMax*100,z3=bandHi/bMax*100,pPct=Math.min(99,Math.max(1,total/bMax*100));
  const zone=total<bandLo?["underpriced","#c1121f"]:total<bMid?["good value","#1a7f37"]:total<=bandHi?["premium","#b8860b"]:["above market","#c1121f"];
  let h=`<div class="card" style="margin-top:10px">
    <div class="row" style="justify-content:space-between;align-items:baseline"><div class="nm" style="font-size:26px">${money(total)}</div><div class="sub" style="text-align:right">${WZ.disc>0?`was ${money(sub)} · −${money(WZ.disc)}${WZ.discPct?` (${WZ.discPct}%)`:""}`:WZ.disc<0?`marked up +${money(-WZ.disc)} over ${money(sub)}`:`hard cost ${money(cost)}`}<br>profit ${money(profit)}</div></div>
    ${(WZ.items[0]&&WZ.items[0].mkt)?pvBandHTML(WZ.items[0].mkt,total):`<div style="position:relative;height:13px;margin-top:8px;background:linear-gradient(90deg,#f1a9a9 0 ${z1}%,#9ed89e ${z1}% ${z2}%,#ffd97a ${z2}% ${z3}%,#ef9a6b ${z3}% 100%);border-radius:7px"><div style="position:absolute;top:-3px;bottom:-3px;left:${pPct}%;width:3px;background:#0b1f3a"></div></div>
    <div class="sub" style="font-size:12px;margin-top:3px">📊 <b style="color:${zone[1]}">${zone[0]}</b> · ${money(bandLo)}–${money(bandHi)} market range</div>`}
    <div style="border-top:1px solid var(--line);margin-top:10px;padding-top:8px"><div class="row" style="gap:14px;flex-wrap:wrap"><div class="grow"><div class="sub">${crewN} ${crewN===1?"person":"people"} × ~${hrs||"?"} hr each${personHrs?` (${Math.round(personHrs*10)/10} crew-hrs · drive + load + 20-min on-site)`:""}</div><div class="nm" style="font-size:15px">${money(perPersonField)} each</div></div><div class="grow" style="text-align:right"><div class="sub">Per hour each</div><div class="nm" style="font-size:20px;color:${hrs>0?tCol:"var(--muted)"}">${hrs>0?money(Math.floor(perHr))+"/hr "+tIcon:"—"}</div></div></div>`;
  if(typeof digWizControlHTML==="function")h+=digWizControlHTML();   // js/120 — digging job: machine rental + NC811
  // # of days on site — multi-day jobs drive the SITE round-trip once per day (dump runs never multiplied)
  const _dDays=Math.max(1,+((WZ&&WZ.days)||1)),_dXt=wizExtraDaysCost(),_dRt=wizSiteDriveRT().rt;
  h+=`<div class="row" style="justify-content:space-between;align-items:center;gap:8px;margin-top:8px;border-top:1px dashed var(--line);padding-top:8px"><div class="grow"><div class="sub">📅 # of days on site</div>${_dXt>0?`<div class="sub" style="color:var(--muted)">🚗 Extra site trips: ${_dDays-1} × ${_dRt} mi RT = ${money(_dXt)} added to cost</div>`:`<div class="sub" style="color:var(--muted)">1 = single trip · dump runs are never multiplied</div>`}</div><input type="number" inputmode="numeric" min="1" step="1" value="${_dDays}" onchange="wizSetDays(this.value)" style="width:70px;text-align:center"></div>`;
  if(hrs>0){
    if(tier===2)h+=`<div class="sub" style="margin-top:4px;color:var(--accent)">✓ Clears your $${TGT}/hr floor — ${money(Math.floor(perHr))}/hr each.</div>`;
    else if(tier===1)h+=`<div class="note" style="margin-top:6px;white-space:normal;border-left-color:#b8860b">🟡 Below your <b>$${TGT}/hr</b>, but clears the <b>$${CF}/hr crew floor</b> — worth it for Chase/Pierce, not your own time. For you to clear $${TGT}/hr, price ~<b>${money(priceFor(TGT))}</b> (now ${money(total)}).</div>`;
    else h+=`<div class="note" style="margin-top:6px;white-space:normal">🔴 Below even the <b>$${CF}/hr crew floor</b> — pass, or price up: ~<b>${money(priceFor(CF))}</b> makes it worth the crew's time, ~${money(priceFor(TGT))} clears your $${TGT}/hr. ${(WZ.disc||0)>0?"Or ease off the discount.":""}</div>`;
  }
  // OWNER-ONLY internal breakdown: material cost + the labor-payout split (never shown to the customer)
  if(typeof finCanView!=="function"||finCanView()){
    const lv=Math.max(0,profit), pool=lv*0.6, fld=lv*0.48, sal=lv*0.09, adm=lv*0.03, tax=lv*0.25, biz=lv*0.15;
    h+=`<div style="border-top:2px solid var(--line);margin-top:10px;padding-top:8px" title="Owner-only — not on the customer's copy">
      <div class="sub" style="font-weight:800;letter-spacing:.06em;color:var(--muted)">💰 INTERNAL · YOUR EYES ONLY</div>
      <div class="row" style="justify-content:space-between;margin-top:3px"><span class="sub">Materials (cost)</span><b>${money(cost)}</b></div>
      <div class="row" style="justify-content:space-between"><span class="sub">Labor value (revenue − materials)</span><b>${money(lv)}</b></div>
      <div class="row" style="justify-content:space-between;margin-top:4px;border-top:1px dashed var(--line);padding-top:4px"><span class="sub"><b>Payout pool (60%)</b></span><b>${money(pool)}</b></div>
      <div class="sub" style="margin-left:6px">· Field 48% → <b>${money(fld)}</b>${crewN>0?` (${money(fld/crewN)}/ea × ${crewN})`:""}</div>
      <div class="sub" style="margin-left:6px">· Sales 9% → <b>${money(sal)}</b> · Admin 3% → <b>${money(adm)}</b></div>
      <div class="sub" style="margin-top:3px;color:var(--muted)">Set aside — tax 25%: ${money(tax)} · business fund 15%: ${money(biz)}</div>
    </div>`;
  }
  h+=`</div></div>`;
  if(notes.length)h+=`<div class="muted" style="font-size:13px;margin-top:6px"><b>To confirm on site:</b><br>`+notes.map(n=>"• "+esc(n)).join("<br>")+`</div>`;
  return h;
}
function wizReviewTotals(){
  const s=document.getElementById("wz_summary");if(s)s.innerHTML=reviewSummaryHTML();
  let sub=0;WZ.items.forEach(it=>sub+=(it.price||0)*(it.qty||1));
  const total=Math.max(0,sub-(WZ.disc||0));
  const f=document.getElementById("wz_rtotal");if(f)f.textContent=money(total);
  wizAutosave();
}
function wizReview(){
  if(!WZ.items)WZ.items=[]; pvEnsureMkt();
  if(typeof wizLockReconcile==="function")wizLockReconcile();
  const editing=!!WZ.id;
  let h=`<div class="row" style="margin:0 2px 10px"><div class="grow"><div class="sub">${editing?"Editing saved quote":"Review"}</div><div class="nm" style="font-size:18px">${editing?"Edit quote":"Review the quote"}</div></div><button class="btn ghost sm" onclick="exitWizard()">${editing?"Close":"Cancel"}</button></div>`;
  if(WZ.readonly)h=`<div class="lockbanner"><div class="grow">🔒 <b>${esc((WZ.lockBy&&WZ.lockBy.name)||"Someone")}</b>${WZ.lockBy&&WZ.lockBy.initials?` (${esc(WZ.lockBy.initials)})`:""} is editing this — read-only.</div><button class="btn acc sm" onclick="wizTakeOver()">Take over editing</button></div>`+h;
  // back to the builder — change order: re-open the full paver tool (size · materials · crew · pickup), keeping the customer + quote id
  if(editing && WZ.items[0] && (WZ.items[0].bandKey==="paver" || (typeof guessBandKey==="function" && guessBandKey(WZ.items[0].name)==="paver")) && typeof wizPaverEdit==="function")
    h+=`<button class="btn ghost" style="width:100%;margin-bottom:8px;text-align:left" onclick="wizPaverEdit()">← Edit the paver build — size · materials · crew · pickup (change order)</button>`;
  if(editing && WZ.items[0] && (WZ.items[0].bandKey==="frenchdrain" || (typeof guessBandKey==="function" && guessBandKey(WZ.items[0].name)==="frenchdrain")) && typeof wizFrenchDrainEdit==="function")
    h+=`<button class="btn ghost" style="width:100%;margin-bottom:8px;text-align:left" onclick="wizFrenchDrainEdit()">← Edit the French drain build — trench · materials · spoil · crew (change order)</button>`;
  if(editing && WZ.items[0] && (WZ.items[0].bandKey==="steppath" || (typeof guessBandKey==="function" && guessBandKey(WZ.items[0].name)==="steppath")) && typeof wizStepPathEdit==="function")
    h+=`<button class="btn ghost" style="width:100%;margin-bottom:8px;text-align:left" onclick="wizStepPathEdit()">← Edit the stepping-stone path — path · stones · materials · crew (change order)</button>`;
  // CHANGE SERVICE TYPE — rebuild a quote as a different service (e.g. a custom/placeholder quote → a real French
  // drain / paver / junk build). Replaces the line items only; the customer, the quote, and any attached receipts
  // (which live on the JOB, not the quote line) all stay put.
  if(editing)
    h+=`<button class="btn ghost" style="width:100%;margin-bottom:8px;text-align:left" onclick="wizChangeServiceType()">🔄 Change service type — rebuild as French drain, paver, junk…</button>`;
  // customer mini-form (full single flow — no bounce required)
  h+=`<div class="card"><label style="margin-top:0">Customer / name</label>
    <input id="r_name" value="${esc(WZ.cust.name||"")}" placeholder="Customer or property name" onchange="WZ.cust.name=this.value;wizAutosave()">
    <label>Phone</label><input id="r_phone" value="${esc(WZ.cust.phone||"")}" inputmode="tel" placeholder="(252) ___-____" onchange="WZ.cust.phone=this.value;wizAutosave()">
    <label>Property address</label><div class="acwrap"><input id="r_addr" value="${esc(WZ.cust.address||"")}" placeholder="Start typing the address or property name…" oninput="addrSuggest('r_addr','r_abox')" onchange="WZ.cust.address=this.value;if(this.dataset.pickPropId)WZ.cust.propertyId=this.dataset.pickPropId;wizAutosave()"><div class="acbox" id="r_abox"></div></div></div>`;
  // price dial — drag LEFT to discount (down to your good-value floor), RIGHT to mark up jobs you don't want (to +20%)
  let sub=0;WZ.items.forEach(it=>sub+=(it.price||0)*(it.qty||1));
  const _bk2=[(typeof WZ!=="undefined"&&WZ.svc),(WZ.items[0]&&WZ.items[0].bandKey),(WZ.items[0]&&guessBandKey(WZ.items[0].name)),"junk"].find(k=>k&&typeof MARKET_BANDS!=="undefined"&&MARKET_BANDS[k])||"junk";
  const _cost=itemsCost(WZ.items),_B=(typeof MARKET_BANDS!=="undefined"&&MARKET_BANDS[_bk2])?MARKET_BANDS[_bk2]:{lo:150,hi:800};
  // slider floor = cost+20% (never lose money), but cap the market-band floor so it can't exceed THIS job's price (a small/labor-only paver can sit below a whole-job band — that's the band's job to flag, not the slider's to break on).
  // slider ceiling = the higher of +20% markup OR the price that clears your $45/hr — so when a job is underpriced you can slide UP to fix it instead of being stuck at +20% of a bad number.
  const _ph=Math.max(1,WZ.crewN||1)*(WZ.hours||0), _payTarget=_ph>0?Math.ceil(((typeof QE!=="undefined"?QE.TAKE_HOME:45)*_ph/0.48+_cost)/5)*5:0;   // price that clears your $45/hr each
  const _mk=WZ.items[0]&&WZ.items[0].mkt;   // paver carries a market band → the slider spans the MARKET (national→OBX), not Ray's $45/hr floor
  const floorP=_mk?Math.max(Math.ceil(_cost*1.2/5)*5,Math.round(_mk.natLo*0.8/5)*5):Math.max(Math.ceil(_cost*1.2/5)*5,Math.min(_B.lo,Math.round(sub*0.6/5)*5));
  const ceilP=_mk?Math.max(floorP+5,Math.round(_mk.obxHi/5)*5,Math.round(sub*1.2/5)*5):Math.max(floorP+5,Math.round(sub*1.2/5)*5,_payTarget);
  const curP=Math.max(floorP,Math.min(ceilP,sub-(WZ.disc||0)));
  // WRITE-IN PRICE box — only when there are no real line items (a custom/retroactive quote). The slider works off
  // line-item subtotals, so with none it's dead; this lets you just type the price. Once typed it's a flat line and
  // the slider below fine-tunes it. Real service-wizard quotes (with line items) keep the slider-only UI unchanged.
  const _realItems=(WZ.items||[]).filter(it=>it&&!it._flat);
  const _flatItem=(WZ.items||[]).find(it=>it&&it._flat);
  const _showFlat=_realItems.length===0;
  h+=`<div class="card" style="margin-top:10px">`;
  if(_showFlat){
    h+=`<label style="margin-top:0">💵 Set the price <span class="sub" style="font-weight:400">· just write it in</span></label>
    <div class="row" style="gap:8px"><input type="number" id="wz_flat" inputmode="decimal" placeholder="e.g. 350" value="${_flatItem?_flatItem.price:''}" style="flex:1;font-size:18px" onchange="wizSetFlatPrice(this.value)"><button class="btn acc sm" onclick="wizSetFlatPrice(document.getElementById('wz_flat').value)">Set</button></div>
    <div class="sub muted" style="margin-top:4px;white-space:normal">Type the total price the job was charged at. The slider &amp; discount below are optional.</div>
    <div style="border-top:1px solid var(--line);margin:12px 0 2px"></div>`;
  }
  h+=`<label style="margin-top:0">${_showFlat?"Fine-tune":"Set the price"} — ◀ discount · mark up ▶</label>
    <input type="range" min="${floorP}" max="${ceilP}" step="5" value="${curP}" oninput="wizPriceSlide(this.value,${sub})" style="width:100%;accent-color:var(--accent)">
    <div class="row" style="justify-content:space-between"><span class="sub">◀ floor ${money(floorP)}</span><span class="sub">full ${money(sub)} · ${ceilP>Math.round(sub*1.2/5)*5?`up to ${money(ceilP)} (clears $45/hr)`:`+20% ${money(ceilP)}`} ▶</span></div>
    <div class="row" style="gap:8px;margin-top:6px"><div class="grow"><label style="margin-top:0">Custom % off</label><input type="number" id="wz_discpct" inputmode="decimal" value="${WZ.discPct||''}" placeholder="%" oninput="wizDiscPctLive(this.value)"></div><div class="grow"><label style="margin-top:0">Or flat $ off</label><input type="number" id="wz_disc" inputmode="decimal" value="${WZ.disc>0?WZ.disc:''}" oninput="wizDiscFlat(this.value)"></div></div></div>`;
  // live summary region (partial-updated to preserve input focus)
  h+=`<div id="wz_summary">${reviewSummaryHTML()}</div>`;
  // collateral
  h+=`<div class="row" style="gap:8px;margin-top:10px"><button class="btn ghost grow" onclick="wizPrint()">🖨 Print / PDF</button><button class="btn ghost grow" onclick="wizCopy()">Copy text</button></div>`;
  // edit-mode actions (only for a saved quote)
  if(editing){
    // Accept the quote → schedule a job (crew availability for the chosen date)
    h+=`<div class="card" style="margin-top:10px"><div style="font-weight:800;margin-bottom:6px">Accept &amp; schedule</div>`;
    const job=(WZ.accepted&&WZ.jobId)?D().jobs.find(j=>j.id===WZ.jobId&&!j.deleted):null;
    if(job){
      h+=`<div class="row"><div class="grow"><div class="nm" style="font-size:15px">✓ Scheduled — ${fmtDate(job.date)}${job.time?" · "+esc(job.time):""}</div><div class="sub" style="margin-top:2px">${(typeof crewChips==="function")?crewChips(job):""}</div></div><button class="btn ghost sm" onclick="closeWizToJob('${job.id}')">Open job</button></div>
        <button class="btn ghost sm" style="margin-top:8px" onclick="openAcceptSchedule('${WZ.id}')">Reschedule / reassign crew</button>
        <button class="btn acc" style="margin-top:8px;width:100%" onclick="closeWizToJob('${job.id}')">← Back to the job</button>
        <div class="sub" style="margin-top:4px;white-space:normal">Marking done, invoicing &amp; payment now live on the job page.</div>`;
    } else if(WZ.accepted&&WZ.jobId){
      h+=`<div class="muted" style="margin-bottom:8px">The linked job was removed.</div><button class="btn acc" onclick="openAcceptSchedule('${WZ.id}')">Schedule again →</button>`;
    } else {
      h+=`<div class="sub" style="white-space:normal;margin-bottom:8px">Customer accepted? Turn this quote into a scheduled job — it carries the customer &amp; address, and lets you assign crew for the date.</div>
        <button class="btn acc" onclick="openAcceptSchedule('${WZ.id}')">Accept &amp; schedule job →</button>`;
    }
    h+=`</div>`;
    // 💰 DEPOSIT — set on the QUOTE (covers materials). Read state from the real quote (deposit mutators in js/118
    // edit the quote directly; Object.assign in wizPersist preserves these fields). A required-but-unreceived
    // deposit puts the accepted quote in "Pending deposit" and clock-gates the job until it's marked received.
    const _dq = (typeof D === "function") ? (D().quotes.find(x => x && x.id === WZ.id) || {}) : {};
    h += `<div class="card" style="margin-top:10px${_dq.depositRequired && !_dq.depositReceived ? ";border-left:4px solid #c1121f" : ""}"><div style="font-weight:800;margin-bottom:6px">💰 Deposit</div>`;
    if (!_dq.depositRequired) {
      h += `<div class="sub" style="white-space:normal;margin-bottom:8px">Require a deposit before work starts — it's the crew's materials budget. Once accepted, the job stays <b>Pending deposit</b> (nobody can clock in) until you mark the deposit received.</div>`
        + `<button class="btn ghost" style="width:100%" onclick="depToggleRequired('${WZ.id}')">Require a deposit →</button>`;
    } else {
      h += `<div class="row" style="align-items:center;gap:8px;margin-bottom:8px"><span class="sub grow">Deposit amount (materials budget)</span><span>$<input type="number" step="0.01" value="${_dq.depositAmount || ''}" style="width:100px;text-align:right" onchange="depSetAmount('${WZ.id}',this.value)"></span></div>`;
      if (_dq.depositReceived) h += `<div class="nm" style="color:var(--accent)">✓ Deposit received${_dq.depositReceivedDate ? " · " + fmtDate(_dq.depositReceivedDate) : ""} — cleared to work.</div><div class="row" style="gap:8px;margin-top:8px"><button class="btn ghost sm" onclick="depUndoReceived('${WZ.id}')">Undo received</button><button class="btn ghost sm" onclick="depToggleRequired('${WZ.id}')">Remove requirement</button></div>`;
      else h += `<div class="nm" style="color:#c1121f">⏳ Pending deposit — work is on hold until it's in.</div><div class="row" style="gap:8px;margin-top:8px"><button class="btn acc grow" onclick="depMarkReceived('${WZ.id}')">✓ Deposit received</button><button class="btn ghost sm" onclick="depToggleRequired('${WZ.id}')">Remove</button></div>`;
    }
    h += `</div>`;
    // Invoice & payment card — DRAFTS only. For ACCEPTED quotes this lives on the unified job page (js/61);
    // hidden here to avoid a duplicate surface. The wizToggleInvoiced/Paid/SetFinal mutators stay defined.
    if(!WZ.accepted){
      let _qsub=0;WZ.items.forEach(it=>_qsub+=(it.price||0)*(it.qty||1));const _qtot=Math.max(0,_qsub-(WZ.disc||0));
      h+=`<div class="card" style="margin-top:10px"><div style="font-weight:800;margin-bottom:6px">Invoice &amp; payment</div>
        <div class="row" style="gap:8px"><button class="btn ghost sm grow" onclick="wizToggleInvoiced()">${WZ.invoiced?"✓ Invoiced":"Mark invoiced"}</button><button class="btn ghost sm grow" onclick="wizTogglePaid()">${WZ.paid?"✓ Paid":"Mark paid"}</button></div>
        <label style="margin-top:10px">Final price charged <span class="sub">— if different from the ${money(_qtot)} quote (add-ons, discount)</span></label>
        <div class="row" style="gap:8px"><input type="number" id="wz_final" inputmode="decimal" placeholder="${_qtot}" value="${WZ.finalPrice||''}" style="flex:1"><button class="btn ghost sm" onclick="wizSetFinal()">Save</button></div>
        <input id="wz_adjnote" placeholder="Reason (e.g. added interior door, gave a discount)" value="${esc(WZ.adjNote||'')}" style="margin-top:6px">
        ${WZ.finalPrice?`<div class="note" style="margin-top:6px">Charging <b>${money(WZ.finalPrice)}</b> (quote was ${money(_qtot)})${WZ.adjNote?" · "+esc(WZ.adjNote):""}</div>`:""}`;
      const _eff=WZ.finalPrice||_qtot, _stax=Math.round(_eff*0.0675*100)/100;
      h+=`<label class="li" style="cursor:pointer;margin-top:10px"><input type="checkbox" ${WZ.taxable?"checked":""} onchange="wizToggleTaxable()" style="width:20px;height:20px;flex:0 0 auto"><div class="grow"><div class="nm" style="font-size:14px;white-space:normal">🧾 Charge NC sales tax (6.75%)</div><div class="sub" style="white-space:normal">ON for a taxable RMI service — recurring maintenance, cleanups. OFF for a capital improvement (a NEW patio/walkway): you pay tax on the materials instead, not the customer. Confirm the service type with NCDOR if unsure.</div></div></label>`;
      if(WZ.taxable)h+=`<div class="note" style="margin-top:6px">+ ${money(_stax)} sales tax → customer pays <b>${money(Math.round((_eff+_stax)*100)/100)}</b>. The tax is held for NC (not income, not split).</div>`;
      if(WZ.paymentLink)h+=`<a class="btn acc" style="margin-top:8px" href="${esc(WZ.paymentLink)}" target="_blank" rel="noopener">💳 Pay now</a><button class="btn ghost sm" style="margin-top:6px" onclick="WZ.paymentLink='';wizPersist();render()">Remove link</button>`;
      else h+=`<div class="note" style="margin-top:8px">Add a Stripe Payment Link (no monthly fee, ~2.9%+30¢, one link per amount).</div><input id="wz_paylink" style="margin-top:6px" placeholder="https://buy.stripe.com/..." value=""><button class="btn ghost sm" style="margin-top:6px" onclick="wizSetPayLink()">Save link</button>`;
      h+=`</div>`;
    }
    // RECURRING — turn a one-off quote into a standing plan. The q.recurring flag keeps its existing behavior
    // (the "· recurring" tag + 20% off in pricing); the PLAN is the opt-in (Phase 2). Owner/admin + recurring-org.
    if(BIZ[S.biz]&&BIZ[S.biz].recurring&&(typeof canSee!=="function"||canSee("recurring"))){
      h+=`<div class="card" style="margin-top:10px"><label class="row" style="gap:8px;align-items:center;margin-top:0"><input type="checkbox" ${WZ.recurring?"checked":""} onchange="wizToggleRecurring()" style="width:auto"> 🔁 Recurring contract (20% off)</label>`;
      if(WZ.recurring)h+=`<button class="btn ghost sm" style="margin-top:8px;width:100%" onclick="recurPlanFromQuote()">🔁 Set up a recurring plan from this →</button><div class="sub" style="margin-top:4px;white-space:normal">Creates a standing plan that auto-schedules visits on a cadence.</div>`;
      h+=`</div>`;
    }
    h+=`<button class="btn danger" style="margin-top:10px" onclick="wizDelete()">Delete quote</button>`;
  }
  // sticky footer: back to the load + crew (−/+) + total + save
  const total=Math.max(0,sub-(WZ.disc||0)),cN=Math.max(1,WZ.crewN||1);
  h+=`<div class="wizfoot" style="gap:6px">${editing?`<button class="btn ghost sm" onclick="wizBack()" title="Save & go back">← Back</button>`:(WZ.modalBuilt?"":`<button class="btn ghost sm" onclick="wizBackToBuild()" title="Back to the load">←</button>`)}<span style="white-space:nowrap;font-size:12px">👷<button class="btn ghost sm" style="width:28px;padding:2px;margin:0 2px" onclick="WZ.crewN=Math.max(1,(WZ.crewN||2)-1);render()">−</button>${cN}<button class="btn ghost sm" style="width:28px;padding:2px;margin:0 2px" onclick="WZ.crewN=(WZ.crewN||1)+1;render()">+</button></span><div class="wf-amt"><span class="wf-lab">Total</span><b id="wz_rtotal">${money(total)}</b></div><button class="btn acc grow" onclick="wizFinish()" ${WZ.items.length?"":"disabled"}>${editing?"Save changes":"Save & present"} →</button></div>`;
  return h;
}
/* line editing */
window.wizItemField=function(i,field,v){if(!WZ.items[i])return;
  if(field==="qty")WZ.items[i].qty=Math.max(1,parseInt(v)||1);
  else if(field==="price")WZ.items[i].price=parseFloat(v)||0;
  else if(field==="cost")WZ.items[i].cost=parseFloat(v)||0;
  else WZ.items[i][field]=v;
  const lt=document.getElementById("lt_"+i);if(lt)lt.textContent=money((WZ.items[i].price||0)*(WZ.items[i].qty||1));
  wizReviewTotals();};
window.wizAddBlankLine=function(){WZ.items.push({serviceId:"",name:"",unit:"flat",price:0,qty:1,cost:0});render();};
window.wizLineSvc=function(i,sid){const s=cat().find(x=>x.id===sid);if(!s){WZ.items[i].serviceId="";render();return;}WZ.items[i]=Object.assign({},WZ.items[i],{serviceId:s.id,name:s.name,unit:s.unit,price:s.price,qty:WZ.items[i].qty||1});render();};
window.wizDumpFee=function(i){const e=document.getElementById("df_lbs_"+i);const lbs=parseFloat(e?e.value:"")||0;if(!lbs){alert("Enter a load weight in pounds first.");return;}const veg=!!(document.getElementById("df_veg_"+i)||{}).checked;WZ.items.splice(i+1,0,disposalLine(lbs,veg));if(!WZ.disposalTrip){WZ.miles=(WZ.miles||0)+DISPOSAL_TRIP_MILES;WZ.disposalTrip=true;}render();};
/* upsert WZ -> quotes (create or update), resolving customer + property */
function wizResolveCust(){
  const d=D();
  let cust=WZ.cust.id?d.customers.find(c=>c.id===WZ.cust.id):null;
  if(!cust&&WZ.cust.name)cust=d.customers.find(c=>!c.deleted&&(c.name||"").toLowerCase()===WZ.cust.name.toLowerCase());
  if(!cust){
    if(!WZ.cust.name)return{cust:null,prop:null};
    cust={id:uid(),name:WZ.cust.name,company:"",phone:WZ.cust.phone,email:"",town:"",type:"Residential",status:"Quoted",source:WZ.cust.source,soldBy:WZ.cust.soldBy,manager:WZ.cust.soldBy,notes:[],next:""};
    if(WZ.cust.notes)cust.notes.push({t:new Date().toLocaleString(),text:WZ.cust.notes});
    touch(cust);d.customers.push(cust);
  } else {
    cust.phone=cust.phone||WZ.cust.phone;if(WZ.cust.source&&!cust.source)cust.source=WZ.cust.source;if(WZ.cust.soldBy&&!cust.soldBy)cust.soldBy=WZ.cust.soldBy;
    if(cust.status==="Lead")cust.status="Quoted";if(WZ.cust.notes)cust.notes.push({t:new Date().toLocaleString(),text:WZ.cust.notes});touch(cust);
  }
  WZ.cust.notes="";WZ.cust.id=cust.id;
  let prop=WZ.cust.propertyId?d.properties.find(x=>x.id===WZ.cust.propertyId):null;
  if(!prop&&WZ.cust.address)prop=actProps().find(x=>(x.address||"").toLowerCase()===WZ.cust.address.toLowerCase()&&(x.customerIds||[]).indexOf(cust.id)>=0);
  if(!prop&&WZ.cust.address){prop={id:uid(),label:"Main",address:WZ.cust.address||"",accessNotes:"",lat:null,lng:null,customerIds:[cust.id],updatedAt:now()};d.properties.push(prop);geocodeProp(prop);}
  else if(prop&&(prop.customerIds||[]).indexOf(cust.id)<0){prop.customerIds.push(cust.id);touch(prop);}
  if(prop)WZ.cust.propertyId=prop.id;
  return{cust:cust,prop:prop};
}
window.wizPersist=function(){
  if(WZ&&WZ.readonly)return (D().quotes.find(x=>x.id===WZ.id))||{};   // read-only (someone else holds the lock): never write
  const d=D();const r=wizResolveCust(),cust=r.cust,prop=r.prop;
  let sub=0;WZ.items.forEach(it=>sub+=(it.price||0)*(it.qty||1));
  const rec=WZ.recurring&&BIZ[S.biz].recurring;const recDisc=rec?sub*0.2:0;const manual=(WZ.disc||0);const disc=recDisc+manual;const total=Math.max(0,sub-disc);
  const base=WZ.id?(d.quotes.find(x=>x.id===WZ.id)||{}):{};
  // QUOTE VERSIONING — capture the pre-edit state BEFORE Object.assign overwrites base. A version is recorded
  // only when the quote is ALREADY committed (accepted/invoiced/paid); pre-commit drafts overwrite silently.
  const _verWasCommitted=!!(base&&(base.accepted||base.invoiced||base.paid));
  const _verPrevTotal=base?(+(base.finalPrice||base.total)||0):0;
  const _verPrevItems=(base&&Array.isArray(base.items))?JSON.parse(JSON.stringify(base.items)):[];
  const q=Object.assign(base,{
    id:WZ.id||base.id||uid(),
    customerId:cust?cust.id:(base.customerId||null),
    cust:WZ.cust.name||(cust?cust.name:(base.cust||"")),
    propertyId:prop?prop.id:(base.propertyId||null),
    address:(prop&&prop.address)||WZ.cust.address||base.address||"",
    date:base.date||today(),
    items:WZ.items.map(it=>({serviceId:it.serviceId||"",name:it.name||"",unit:it.unit||"quote",price:+it.price||0,qty:it.qty||1,cost:+it.cost||0,notes:(it.notes&&it.notes.length?it.notes:undefined),breakdown:it.breakdown,bandKey:it.bandKey||undefined,mkt:it.mkt||undefined,_flat:it._flat||undefined,_pickup:it._pickup||undefined,estHours:it._pickup?(+it.estHours||0):undefined,estCrew:it._pickup?(+it.estCrew||2):undefined})),
    pv:(WZ.pv&&WZ.items[0]&&(WZ.items[0].bandKey==="paver"||(typeof guessBandKey==="function"&&guessBandKey(WZ.items[0].name)==="paver")))?JSON.parse(JSON.stringify(WZ.pv)):undefined,
    fd:(WZ.fd&&WZ.items[0]&&(WZ.items[0].bandKey==="frenchdrain"||(typeof guessBandKey==="function"&&guessBandKey(WZ.items[0].name)==="frenchdrain")))?JSON.parse(JSON.stringify(WZ.fd)):undefined,
    sp:(WZ.sp&&WZ.items[0]&&(WZ.items[0].bandKey==="steppath"||(typeof guessBandKey==="function"&&guessBandKey(WZ.items[0].name)==="steppath")))?JSON.parse(JSON.stringify(WZ.sp)):undefined,
    digRentKind:WZ.digRentKind||undefined,digRentDays:+WZ.digRentDays||undefined,digRentRate:+WZ.digRentRate||undefined,
    recurring:rec,subtotal:sub,discount:disc,manualDisc:manual,miles:(WZ.miles||0),estDays:Math.max(1,+WZ.days||1),disposalTrip:!!WZ.disposalTrip,total:total,
    cost:itemsCost(WZ.items)+mileageCost(WZ.miles)+wizExtraDaysCost()+(typeof digRentCostWZ==="function"?digRentCostWZ():0),
    paymentLink:WZ.paymentLink||base.paymentLink||"",invoiced:!!WZ.invoiced,paid:!!WZ.paid,finalPrice:+WZ.finalPrice||0,adjNote:WZ.adjNote||base.adjNote||"",taxable:!!WZ.taxable,hours:+WZ.hours||0,crewN:+WZ.crewN||1,haul:WZ.haul||base.haul||"pickup"
  });
  touch(q);
  if(!q.num){ const _ex=WZ.id?d.quotes.find(x=>x.id===WZ.id):null; q.num=(_ex&&_ex.num)||(typeof nextQuoteNum==="function"?nextQuoteNum():0); }
  if(WZ.id){const i=d.quotes.findIndex(x=>x.id===WZ.id);if(i>=0)d.quotes[i]=q;else d.quotes.push(q);
    if(typeof logChange==="function")logChange("update","quote",q.id,"Updated quote "+money(total)+(q.cust?" · "+q.cust:""));}
  else{d.quotes.push(q);WZ.id=q.id;if(typeof logChange==="function")logChange("create","quote",q.id,"Quoted "+money(total)+(q.cust?" · "+q.cust:""));}
  if(q.customerId){const c=d.customers.find(x=>x.id===q.customerId);if(c&&(c.status==="Lead"||c.status==="Contacted")){c.status="Quoted";touch(c);}}
  // QUOTE VERSIONING — on a COMMITTED quote, snapshot the change into q.versions[] (no-op if the effective total
  // AND line items are unchanged, or if it wasn't committed). Post-invoice edits ADJUST THE LIVE TOTAL IN PLACE
  // (AR/invoicing read finalPrice||total — one invoice per job, no new #); the version just records the change.
  if(WZ.id&&_verWasCommitted&&typeof snapshotQuoteVersion==="function"){
    snapshotQuoteVersion(q,WZ.adjNote||"",WZ._verSource||"edit",_verPrevTotal,_verPrevItems);
  }
  WZ._verSource=null;
  save();return q;
};
window.wizFinish=function(){if(wizLockedAlert())return;const q=wizPersist();if(q.paid&&typeof syncQuoteIncome==="function"){syncQuoteIncome(q);save();}/* A8: a change order on a PAID quote re-syncs its income to the new amount */CURQ=q;QITEMS=q.items;WZ.savedTotal=q.total;if(typeof lockReleaseCurrent==="function")lockReleaseCurrent();wizClearDraft();WZ.step="done";render();};
window.wizToggleTaxable=function(){if(wizLockedAlert())return;WZ.taxable=!WZ.taxable;const q=wizPersist();if(typeof logChange==="function")logChange("update","quote",q.id,(WZ.taxable?"Marked taxable (6.75% sales tax)":"Marked non-taxable")+(q.cust?" · "+q.cust:""));render();};
window.wizToggleRecurring=function(){if(wizLockedAlert&&wizLockedAlert())return;WZ.recurring=!WZ.recurring;if(typeof wizPersist==="function")wizPersist();render();};   /* recurring-contract toggle: flips q.recurring (20%-off pricing + label); the standing PLAN is the separate opt-in (js/103 recurPlanFromQuote) */
window.wizToggleInvoiced=function(){if(wizLockedAlert())return;WZ.invoiced=!WZ.invoiced;wizPersist();render();if(WZ.invoiced&&WZ.jobId&&typeof reviewPrompt==="function")reviewPrompt(WZ.jobId);};   /* ask for the review at the INVOICED moment, not at job-done (Ray) */
window.wizTogglePaid=function(){if(wizLockedAlert())return;WZ.paid=!WZ.paid;if(WZ.paid)WZ.invoiced=true;const q=wizPersist();if(typeof syncQuoteIncome==="function"){syncQuoteIncome(q);save();}if(typeof logChange==="function")logChange("update","quote",q.id,(WZ.paid?"Marked paid ":"Unmarked paid ")+money(q.finalPrice||q.total)+(q.cust?" · "+q.cust:""));render();};
window.wizSetFinal=function(){if(wizLockedAlert())return;const v=val("wz_final");WZ.finalPrice=(v===""||v==null)?0:Math.max(0,parseFloat(v)||0);WZ.adjNote=val("wz_adjnote")||"";WZ._verSource="final-price";const q=wizPersist();if(q.paid&&typeof syncQuoteIncome==="function"){syncQuoteIncome(q);save();}if(typeof logChange==="function")logChange("update","quote",q.id,"Final price "+money(q.finalPrice||q.total)+(q.cust?" · "+q.cust:""));render();};
window.wizSetPayLink=function(){if(wizLockedAlert())return;const e=document.getElementById("wz_paylink");if(e)WZ.paymentLink=e.value.trim();wizPersist();render();};
window.wizDelete=function(){if(!WZ.id){exitWizard();return;}if(wizLockedAlert())return;if(!confirm("Delete this quote? It (and its job) go to the Archive for 60 days — restore it there if needed."))return;const q=D().quotes.find(x=>x.id===WZ.id);const cn=q?q.cust:"";if(typeof archiveDeleteQuote==="function")archiveDeleteQuote(WZ.id);else if(q){q.deleted=true;q.deletedAt=now();touch(q);}if(typeof logChange==="function")logChange("delete","quote",WZ.id,"Deleted quote"+(cn?" · "+cn:""));save();wizClearDraft();exitWizard();};
/* feed the shared print/copy helpers (js/08) from the wizard's state */
function wizSyncLegacy(){
  let sub=0;WZ.items.forEach(it=>sub+=(it.price||0)*(it.qty||1));
  const rec=WZ.recurring&&BIZ[S.biz].recurring;const recDisc=rec?sub*0.2:0;const disc=recDisc+(WZ.disc||0);const total=Math.max(0,sub-disc);
  QITEMS=WZ.items.map(it=>({serviceId:it.serviceId||"",name:it.name||"",unit:it.unit||"quote",price:+it.price||0,qty:it.qty||1,cost:+it.cost||0}));
  CURQ={cust:WZ.cust.name||"",address:WZ.cust.address||"",invoiced:!!WZ.invoiced,paymentLink:WZ.paymentLink||"",subtotal:sub,discount:disc,total:total};
}
window.wizPrint=function(){wizSyncLegacy();printQuote();};
/* text the hosted quote page from the wizard's review screen; needs the quote saved so the link resolves */
window.wizTextLink=function(){
  if(typeof wizLockedAlert==="function"&&wizLockedAlert())return;
  const q=(typeof wizPersist==="function")?wizPersist():null;   // saves (or updates) the quote so the hosted link resolves
  if(!q||!q.id){alert("Couldn't save the quote, so there's nothing to link yet.");return;}
  if(typeof invTextLink==="function")invTextLink(q.id);
};
window.wizCopy=function(){wizSyncLegacy();copyQuote();};
/* draft autosave hook — fleshed out in the autosave chunk; safe no-op clear here */
function wizClearDraft(){try{localStorage.removeItem("jsuite_wzdraft");}catch(e){}}
function wizDone(){
  return `<div class="card" style="text-align:center;padding:30px 18px">
    <div style="font-size:40px">✅</div>
    <div class="nm" style="font-size:22px;margin:6px 0">Quote ready</div>
    <div style="font-size:34px;font-weight:800;color:var(--brand-text)">${money(WZ.savedTotal)}</div>
    <div class="muted">for ${esc(WZ.cust.name)}</div>
    <div class="row" style="gap:8px;margin-top:18px"><button class="btn acc grow" onclick="wizTextLink()">💬 Text the link</button><button class="btn ghost grow" onclick="printQuote()">🖨 Print / PDF</button><button class="btn ghost grow" onclick="copyQuote()">Copy text</button></div>
    <button class="btn ghost" style="margin-top:8px" onclick="startWizard()">+ New guided quote</button>
    <button class="btn" style="margin-top:8px" onclick="exitWizard()">Done</button>
    <p class="muted" style="margin-top:10px">Saved to ${esc(WZ.cust.name)}'s record — follow up from the Customers tab.</p>
  </div>`;}

