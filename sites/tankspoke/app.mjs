import {analyze,vendorQuery,VERSION,isDate,daysBetween} from "./engine.mjs";
import {SAMPLE} from "./sample.mjs";
import {SECTIONS,TEMPLATE,validateWorkspace} from "./intake.mjs";
const $=id=>document.getElementById(id), dollars=n=>n==null?"Not verified":new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n);
const statusLabels={over:"Needs review",under:"Lower than records",unknown:"Can't verify",match:"Matches"};
const tone={over:"warning",under:"under",unknown:"unknown",match:"match"};
let state=structuredClone(SAMPLE), baseProject=structuredClone(SAMPLE), mode="sample", staged=null, intakeSource="new", intakeRow=0, selected=0, result=null, pickups=[], decisions=[], counter=0;
const stageLabels={open:"Open",reviewing:"In review",question:"Question prepared",waiting:"Awaiting evidence",resolved:"Review closed"};
const lineId=inv=>[inv.vendor,inv.account,inv.gas,inv.invoice.trim().toUpperCase(),inv.from,inv.to].join("|");
const selectedInv=()=>result?.ok?result.invoices[selected]:null;
const signature=inv=>JSON.stringify([inv.status,inv.billed,inv.expected,inv.reasons]);
const message=t=>{$("workflow-message").textContent=t};
const el=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e};
function rebuild(){
 state=structuredClone(baseProject);
 $("workspace-name").textContent=baseProject.meta.name;
 $("active-project").textContent=(mode==="sample"?"Sample project: ":"Practice workspace: ")+baseProject.meta.company;
 $("sample-edits").hidden=mode!=="sample";$("return-sample").hidden=mode==="sample";$("open-intake").textContent=mode==="custom"?"Edit practice workspace":"Build your own practice workspace";
 if(mode==="sample"){
 const amount=$("billed").value, qty=$("return-qty").value, date=$("return-date").value;
 state.invoices[0].billed=amount;
 state.events[0].qty=qty;
 state.events[0].date=$("missing").checked?"":date;
 // Preserve originally recorded second return count; contradictions must be reported rather than concealed.
 if($("duplicate").checked)state.invoices.push({...state.invoices[0],invoice:" nl-501 "});
 }
 for(const p of pickups.filter(x=>x.receiptRef))state.events.push({id:"PICKUP-"+p.id,date:p.receiptDate,vendor:p.vendor,account:p.account,gas:p.gas,type:"return",qty:p.qty,site:p.site,doc:"Receipt "+p.receiptRef+" · pickup "+p.ref,sequence:null});
 result=analyze(state);
 paint();
}
function paint(){
 const errs=$("errors");errs.replaceChildren();
 if(!result.ok){
  errs.hidden=false;errs.append(el("strong",null,"The sample needs correction."));
  for(const x of result.errors)errs.append(el("div",null,x.where+": "+x.msg));
  for(const id of ["total","difference","unknown","matched","detail-billed","detail-expected"])$(id).textContent="—";
  $("invoice-table").replaceChildren();$("line-count").textContent="Not checked";$("detail-title").textContent="Review unavailable";$("detail-status").className="status unknown";$("detail-status").textContent="Correct inputs";$("calc").textContent="No result until the inputs are corrected.";$("day-bars").replaceChildren();$("evidence-list").replaceChildren();$("vendor-question").textContent="No supplier question until valid input is provided.";$("packet").disabled=true;$("csv").disabled=true; renderWorkflow();return;
 }
 errs.hidden=false;if(result.totals.duplicateLines){errs.append(el("strong",null,"Possible duplicate invoice line detected. "),el("span",null,"Repeated amounts are excluded from the billed total; both copies need confirmation. Repeat amount: "+dollars(result.totals.duplicateBilled)+"."));}else errs.hidden=true;
 $("total").textContent=dollars(result.totals.billed);$("difference").textContent=dollars(result.totals.over);$("unknown").textContent=result.counts.unknown;$("matched").textContent=result.counts.match;$("line-count").textContent=result.invoices.length+" lines";
 selected=Math.min(selected,result.invoices.length-1);
 const list=$("invoice-table");list.replaceChildren();
 result.invoices.forEach((inv,i)=>{
  const row=el("button","invoice-row"+(i===selected?" active":""));row.type="button";row.setAttribute("aria-pressed",i===selected?"true":"false");
  const title=el("span");title.append(el("strong",null,inv.invoice),el("small",null,inv.vendor+" · "+inv.gas));
  const amt=el("span","amount",dollars(inv.billed));const badge=el("span","status "+tone[inv.status],statusLabels[inv.status]);
  row.append(title,amt,badge);row.addEventListener("click",()=>{selected=i;paint();list.querySelectorAll("button")[i]?.focus()});list.append(row);
 });
 renderDetail(result.invoices[selected]);$("packet").disabled=false;$("csv").disabled=false;renderWorkflow();
}
function refsFor(inv){
 const evidence=[];
 for(const o of state.opening.filter(v=>v.vendor===inv.vendor&&v.account===inv.account&&v.gas===inv.gas)) evidence.push(["Opening balance",o.qty+" cylinders · "+o.date+" · "+o.site]);
 for(const e of state.events.filter(v=>v.vendor===inv.vendor&&v.account===inv.account&&v.gas===inv.gas)) evidence.push([e.doc||e.id,e.qty+" · "+e.type+" · "+(e.date||"DATE MISSING")+" · "+e.site]);
 const vendor=state.vendors.find(v=>v.vendor===inv.vendor), rate=state.rates.find(v=>v.vendor===inv.vendor&&v.gas===inv.gas);
 evidence.push(["Billing rule",vendor?.method+" method · "+(rate?dollars(Number(rate.rate)):"rate missing")+(vendor?.method==="daily"?" per cylinder-day":" per billable cylinder")+" · "+(vendor?.allowance||0)+" free"]);
 return evidence;
}
function renderDetail(inv){
 $("detail-title").textContent=inv.invoice+" · "+inv.account;
 $("detail-status").textContent=statusLabels[inv.status];$("detail-status").className="status "+tone[inv.status];
 $("detail-billed").textContent=dollars(inv.billed);$("detail-expected").textContent=dollars(inv.expected);
 $("calc").textContent=inv.reasons.join(" ");
 const bars=$("day-bars");bars.replaceChildren();
 if(inv.status!=="unknown"){
  const k=[inv.vendor.toLowerCase(),inv.account,inv.gas].join("|"), map=result.closes.get(k);
  for(const [date,c] of [...(map||[])].filter(([date])=>date>=inv.from&&date<=inv.to).slice(-31)){
   const b=el("span","day-bar"),i=el("i");i.style.setProperty("--h",String(Math.min(c.close,11)));b.append(el("b",null,c.close),i,el("small",null,date.slice(-2)));b.setAttribute("aria-label",date+": "+c.close+" cylinders closing");bars.append(b);
  }
 }
 const evidence=$("evidence-list");evidence.replaceChildren();
 for(const [title,desc] of refsFor(inv)){const item=el("div","evidence-item"),body=el("div");body.append(el("b",null,title),el("span",null,desc));item.append(el("span","doc-icon","▤"),body);evidence.append(item)}
 $("vendor-question").textContent=inv.status==="match"?"The line matches the entered records and terms. No vendor question indicated.":inv.status==="under"?"The amount is below the entered records. Confirm the rental coverage with the supplier before drawing a conclusion.":"Could you provide the cylinder-level rental detail used for "+inv.invoice+" so we can reconcile the difference against our records?";
}
function download(name,mime,data){const blob=new Blob([data],{type:mime}),u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
const q=v=>{let s=String(v??"");if(/^[\s]*[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};
const csvRows=rows=>rows.map(r=>r.map(q).join(",")).join("\r\n")+"\r\n";
$("csv").addEventListener("click",()=>{if(!result?.ok)return;download("fictional-tankspoke-review.csv","text/csv;charset=utf-8",csvRows([["Invoice","Supplier","Account","Gas","Start","End","Status","Billed USD","Record-supported USD","Difference USD","Review notes"],...result.invoices.map(v=>[v.invoice,v.vendor,v.account,v.gas,v.from,v.to,statusLabels[v.status],v.billed,v.expected,v.diff,v.reasons.join(" ")])]))});
$("packet").addEventListener("click",()=>{if(!result?.ok)return;const inv=result.invoices[selected],packet=["TANKSPOKE | FICTIONAL EVIDENCE PACKET","Sample only. Not a claim, financial advice or verified balance.","Engine "+VERSION,"",inv.invoice+" | "+inv.vendor,inv.account+" | "+inv.gas+" | "+inv.from+" to "+inv.to,"Status: "+statusLabels[inv.status],"Billed: "+dollars(inv.billed),"Supported by entered records: "+dollars(inv.expected),"","WORKING",...inv.reasons,"","SOURCE RECORD REFERENCES",...refsFor(inv).map(([t,d])=>t+": "+d),"","SUPPLIER QUESTION",vendorQuery(inv,state.meta.company)||$("vendor-question").textContent,"","REVIEW ACTIVITY",...decisions.filter(d=>d.key===lineId(inv)).map(d=>stageLabels[d.stage]+": "+d.note),"","No supplier contacted. Human review required."];download("fictional-evidence-packet-"+inv.invoice.replace(/[^a-z0-9_-]/gi,"")+"-review.txt","text/plain;charset=utf-8",packet.join("\n"))});
for(const id of ["billed","return-qty","return-date","missing","duplicate"])$(id).addEventListener("change",rebuild);
$("reset").addEventListener("click",()=>{$("billed").value="84";$("return-qty").value="2";$("return-date").value="2026-12-04";$("missing").checked=false;$("duplicate").checked=false;mode="sample";baseProject=structuredClone(SAMPLE);selected=0;pickups=[];decisions=[];counter=0;message("Sample reset. No external communication.");rebuild()});


const knownDate=d=>isDate(d)&&d<=baseProject.meta.asOf&&daysBetween(d,baseProject.meta.asOf)<=730;
const validLineDate=(d,inv)=>knownDate(d)&&d>=inv.from&&d<=inv.to;
const sitesFor=inv=>String(inv.site||"").split(";").map(x=>x.trim()).filter(Boolean);
const tidy=(x,n=40)=>typeof x==="string"&&x.trim().length>0&&x.trim().length<=n?x.trim():"";
function renderWorkflow(){
 const inv=selectedInv(), can=!!inv;
 for(const id of ["log-pickup","confirm-receipt","record-review"])$(id).disabled=!can;
 $("pickup-for").textContent=inv?"Selected: "+inv.invoice+" · "+inv.site:"Select a valid invoice line to continue.";
 const sites=$("pickup-site"), previousSite=sites.value, siteList=can?sitesFor(inv):[];sites.replaceChildren();for(const site of siteList){const o=el("option",null,site);o.value=site;sites.append(o)}sites.value=siteList.includes(previousSite)?previousSite:(siteList[0]||"");$("log-pickup").disabled=!can||!siteList.length;
 if(inv){for(const id of ["pickup-date","receipt-date"]){const d=$(id);d.min=inv.from;d.max=inv.to;if(!validLineDate(d.value,inv))d.value=inv.to;}}
 const list=$("pickup-list");list.replaceChildren();const related=can?pickups.filter(p=>p.key===lineId(inv)):[];
 if(!related.length)list.append(el("p","history-empty","No extra pickup records yet. Log a fictional pickup to begin."));
 for(const p of related){
  const row=el("div","pickup-item");row.append(el("b",null,p.ref+" · "+p.qty+" cylinders"),el("span","status "+(p.receiptRef?"match":"unknown"),p.receiptRef?"Receipt recorded":"Pending receipt"),el("small",null,p.date+" · "+(p.receiptRef?"Receipt "+p.receiptRef+" / "+p.receiptDate:"No reduction to rental count yet.")));list.append(row);
 }
 const pending=related.filter(p=>!p.receiptRef), select=$("confirm-pickup"), previous=select.value;select.replaceChildren();
 for(const p of pending){let o=el("option",null,p.ref+" · "+p.qty);o.value=String(p.id);select.append(o)}
 if(pending.some(p=>String(p.id)===previous))select.value=previous;else if(pending.length)select.value=String(pending[0].id);
 $("receipt-confirm").hidden=!pending.length;$("confirm-receipt").disabled=!pending.length;
 let history=can?decisions.filter(d=>d.key===lineId(inv)):[];
 const last=history.at(-1);$("review-stage").textContent=last?(last.sig===signature(inv)?stageLabels[last.stage]:"Evidence changed · reopen"):"Open";
 const hist=$("action-history");hist.replaceChildren();
 if(!history.length)hist.append(el("p","history-empty","No decisions recorded yet."));
 for(const d of history.slice().reverse()){const row=el("div","history-item");row.append(el("b",null,stageLabels[d.stage]),el("span",null,d.note),el("small",null,"Action "+d.id+" · "+(d.sig===signature(inv)?"current evidence":"earlier evidence")));hist.append(row)}
}
$("log-pickup").addEventListener("click",()=>{
 const inv=selectedInv();if(!inv)return;const ref=tidy($("pickup-ref").value),date=$("pickup-date").value,qty=Number($("pickup-qty").value);
 const site=$("pickup-site").value;if(!ref||!validLineDate(date,inv)||!sitesFor(inv).includes(site)||!Number.isInteger(qty)||qty<1||qty>10000){message("Enter a distinct pickup reference, site, date within the selected invoice period and a positive whole quantity (max 10,000).");return}
 if(pickups.length>=50||pickups.some(p=>p.vendor===inv.vendor&&p.ref.toLowerCase()===ref.toLowerCase())||state.events.some(e=>e.vendor===inv.vendor&&(e.id.toLowerCase()===ref.toLowerCase()||e.doc.toLowerCase().includes(ref.toLowerCase())))){message("Duplicate pickup reference or project limit. Use a distinct fictional pickup reference.");return}
 pickups.push({id:++counter,key:lineId(inv),vendor:inv.vendor,account:inv.account,gas:inv.gas,site,ref,date,qty,receiptRef:"",receiptDate:""});
 $("pickup-ref").value="";message("Pickup "+ref+" logged. The rental calculation remains unchanged until receipt evidence is recorded.");rebuild();
});
$("confirm-receipt").addEventListener("click",()=>{
 const inv=selectedInv(),p=pickups.find(p=>String(p.id)===$("confirm-pickup").value&&p.key===lineId(inv)&&!p.receiptRef);
 const ref=tidy($("receipt-ref").value),date=$("receipt-date").value;
 if(!p||!ref||!validLineDate(date,inv)||date<p.date){message("Choose a pending pickup, a unique receipt reference, and a confirmation date on or after pickup.");return}
 if(pickups.some(x=>x.vendor===p.vendor&&(x.receiptRef.toLowerCase()===ref.toLowerCase()||x.ref.toLowerCase()===ref.toLowerCase()))||baseProject.events.some(e=>e.vendor===p.vendor&&(e.id.toLowerCase()===ref.toLowerCase()||e.doc.toLowerCase().includes(ref.toLowerCase())))){message("That reference is already used by a pickup or receipt. Do not double-count returns.");return}
 p.receiptRef=ref;p.receiptDate=date;$("receipt-ref").value="";
 message("Receipt "+ref+" recorded. Rental calculation updated; any resulting conflict is marked can't verify. Review the line before closing.");rebuild();
});
$("record-review").addEventListener("click",()=>{
 const inv=selectedInv(),stage=$("review-action").value,note=tidy($("review-note").value,400);
 if(!inv||!Object.hasOwn(stageLabels,stage)||!note){message("Select a review action and enter a short explanation or next step.");return}
 if(decisions.length>=200){message("Decision history limit reached. Save the project file before resetting.");return}
 decisions.push({id:++counter,key:lineId(inv),stage,note,sig:signature(inv)});
 $("review-note").value="";message("Recorded: "+stageLabels[stage]+". No email was sent and no financial adjustment was made.");renderWorkflow();
});
const sampleEditState=()=>({billed:$("billed").value,qty:$("return-qty").value,date:$("return-date").value,missing:$("missing").checked,duplicate:$("duplicate").checked});
$("save-project").addEventListener("click",()=>download("tankspoke-fictional-project.json","application/json",JSON.stringify({schema:"tankspoke-fictional-v2",mode,baseProject,edits:mode==="sample"?sampleEditState():null,pickups,decisions,counter},null,2)));
function readProject(x){
 if(!x||x.schema!=="tankspoke-fictional-v2"||!["sample","custom"].includes(x.mode)||!Array.isArray(x.pickups)||x.pickups.length>50||!Array.isArray(x.decisions)||x.decisions.length>200||!Number.isInteger(x.counter)||x.counter<0||x.counter>10000)throw Error("Unsupported project format.");
 const base=x.mode==="sample"?structuredClone(SAMPLE):validateWorkspace(x.baseProject),e=x.edits;if(x.mode==="sample"&&(!e||typeof e.billed!=="string"||!/^[0-9]{1,7}([.][0-9]{1,2})?$/.test(e.billed)||typeof e.qty!=="string"||!/^([1-9]|10)$/.test(e.qty)||!/^2026-12-0[1-7]$/.test(e.date)||typeof e.missing!=="boolean"||typeof e.duplicate!=="boolean"))throw Error("Invalid sample edit values.");
 const invoices=analyze(base).invoices, validKeys=new Map(invoices.map(i=>[lineId(i),i])), refs=new Set(), ids=new Set();
 const pp=x.pickups.map(p=>{
  const inv=validKeys.get(p.key);
  if(!inv||!Number.isInteger(p.id)||p.id<1||p.id>x.counter||ids.has(p.id)||p.vendor!==inv.vendor||p.account!==inv.account||p.gas!==inv.gas||!sitesFor(inv).includes(p.site)||!tidy(p.ref)||(!isDate(p.date)||p.date<inv.from||p.date>inv.to)||!Number.isInteger(p.qty)||p.qty<1||p.qty>10000||typeof p.receiptRef!=="string"||typeof p.receiptDate!=="string"||(p.receiptRef&&(!tidy(p.receiptRef)||(!isDate(p.receiptDate)||p.receiptDate<inv.from||p.receiptDate>inv.to)||p.receiptDate<p.date))||(!p.receiptRef&&p.receiptDate))throw Error("Invalid pickup entry.");
  ids.add(p.id);
  for(const ref of [p.ref,p.receiptRef].filter(Boolean)){const k=p.vendor+"|"+ref.toLowerCase();if(refs.has(k)||base.events.some(t=>t.vendor===p.vendor&&(t.id.toLowerCase()===ref.toLowerCase()||t.doc.toLowerCase().includes(ref.toLowerCase()))))throw Error("Repeated evidence reference.");refs.add(k)}
  return {id:p.id,key:p.key,vendor:p.vendor,account:p.account,gas:p.gas,site:p.site,ref:tidy(p.ref),date:p.date,qty:p.qty,receiptRef:p.receiptRef.trim(),receiptDate:p.receiptDate}
 });
 const dd=x.decisions.map(d=>{if(!validKeys.has(d.key)||!Number.isInteger(d.id)||d.id<1||d.id>x.counter||ids.has(d.id)||!Object.hasOwn(stageLabels,d.stage)||!tidy(d.note,400)||typeof d.sig!=="string"||d.sig.length>3000)throw Error("Invalid review history.");ids.add(d.id);return{id:d.id,key:d.key,stage:d.stage,note:tidy(d.note,400),sig:d.sig}});
 return {mode:x.mode,baseProject:base,edits:e,pickups:pp,decisions:dd,counter:x.counter}
}
$("open-project").addEventListener("change",async()=>{
 const input=$("open-project"),file=input.files?.[0];if(!file)return;
 try{if(file.size>250000)throw Error("Project file is too large.");const x=readProject(JSON.parse(await file.text()));mode=x.mode;baseProject=x.baseProject;if(mode==="sample"){$("billed").value=x.edits.billed;$("return-qty").value=x.edits.qty;$("return-date").value=x.edits.date;$("missing").checked=x.edits.missing;$("duplicate").checked=x.edits.duplicate;}pickups=x.pickups;decisions=x.decisions;counter=x.counter;selected=0;message("Fictional project restored locally. Evidence remains unverified sample information.");rebuild()}catch(e){message("Project not opened: "+e.message)}finally{input.value=""}
});
rebuild();

const intakeMsg=t=>{$("intake-message").textContent=t};
const section=()=>$("intake-section").value||"meta";
function records(){let k=section();return k==="meta"?[staged.meta]:staged[k]}
function renderIntake(){
 const k=section(),rows=records(),item=rows[intakeRow]||{};const nav=$("intake-records");nav.replaceChildren();
 rows.forEach((row,i)=>{const vals=SECTIONS[k].fields.slice(0,3).map(([key])=>row[key]).filter(Boolean);const b=el("button",i===intakeRow?"active":"",vals.join(" · ")||"New record "+(i+1));b.type="button";b.addEventListener("click",()=>{intakeRow=i;renderIntake()});nav.append(b)});
 $("intake-record-title").textContent=SECTIONS[k].label+(k==="meta"?"":" · record "+(intakeRow+1));
 $("intake-add").disabled=k==="meta";$("intake-delete").disabled=k==="meta"||!rows.length;
 const fields=$("intake-fields");fields.replaceChildren();
 for(const [key,title,type,choices] of SECTIONS[k].fields){const label=el("label",null,title),input=el(type==="select"?"select":"input");input.dataset.field=key;if(type==="select"){for(const choice of choices.split("|")){const opt=el("option",null,choice||"Not specified");opt.value=choice;input.append(opt)}}else{input.type=type;input.maxLength=120;if(type==="number")input.step="any"}input.value=String(item[key]??"");label.append(input);fields.append(label);}
}
function saveIntakeRow(){const k=section(),row={};for(const label of $("intake-fields").children){const input=label.children[0];row[input.dataset.field]=input.value}if(k==="meta")staged.meta=row;else if(staged[k][intakeRow])staged[k][intakeRow]=row;else staged[k].push(row);}
$("open-intake").addEventListener("click",()=>{intakeSource=mode==="custom"?"edit":"new";staged=structuredClone(mode==="custom"?baseProject:TEMPLATE);intakeRow=0;$("intake-section").value="meta";$("intake-panel").hidden=false;renderIntake();intakeMsg("Staged workspace. Apply each record edit, then Run review when ready.")});
$("intake-section").addEventListener("change",()=>{intakeRow=0;renderIntake()});
$("intake-add").addEventListener("click",()=>{const k=section();if(k==="meta"||staged[k].length>=300)return;staged[k].push({});intakeRow=staged[k].length-1;renderIntake()});
$("intake-delete").addEventListener("click",()=>{const k=section();if(k==="meta")return;staged[k].splice(intakeRow,1);intakeRow=Math.max(0,Math.min(intakeRow,staged[k].length-1));renderIntake()});
$("intake-save-row").addEventListener("click",()=>{saveIntakeRow();renderIntake();intakeMsg("Staged record applied. Run review to validate the complete workspace.")});
$("intake-cancel").addEventListener("click",()=>{staged=null;$("intake-panel").hidden=true});
$("download-template").addEventListener("click",()=>download("tankspoke-workspace-template.json","application/json",JSON.stringify(TEMPLATE,null,2)));
$("intake-file").addEventListener("change",async()=>{const file=$("intake-file").files?.[0];if(!file)return;try{if(file.size>250000)throw Error("File exceeds 250 KB.");const parsed=validateWorkspace(JSON.parse(await file.text()));staged=parsed;intakeSource="new";intakeRow=0;$("intake-section").value="meta";renderIntake();intakeMsg("Valid fictional workspace imported into staging. Review it, then Run review.")}catch(e){intakeMsg("Import rejected: "+e.message)}finally{$("intake-file").value=""}});
$("intake-run").addEventListener("click",()=>{try{saveIntakeRow();const next=validateWorkspace(staged);if(intakeSource==="edit"&&mode==="custom"){
 const keys=new Set(analyze(next).invoices.map(lineId));
 if(pickups.some(p=>!keys.has(p.key))||decisions.some(d=>!keys.has(d.key)))throw Error("An edited invoice identity has associated workflow history. Save the active project and import a new workspace to replace that history.");
 for(const p of pickups){const inv=analyze(next).invoices.find(i=>lineId(i)===p.key);if(!sitesFor(inv).includes(p.site))throw Error("An edited site has associated pickup history. Save and reopen a new workspace to change it.");}
 }else{if(pickups.length||decisions.length){intakeMsg("Save the active session's project file before replacing it. Click Run review again to replace the active history.");if(!staged.replaceConfirmed){staged.replaceConfirmed=true;return}}pickups=[];decisions=[];counter=0;}
 mode="custom";baseProject=next;selected=0;$("intake-panel").hidden=true;message("Fictional workspace activated. Original sample available via Return to sample.");rebuild()}catch(e){intakeMsg("Review not run: "+e.message)}});
$("return-sample").addEventListener("click",()=>{if((pickups.length||decisions.length)&&$("return-sample").textContent!=="Confirm return to sample"){$("return-sample").textContent="Confirm return to sample";message("Save the active project file first if needed, then confirm return to sample.");return}$("return-sample").textContent="Return to sample";$("intake-panel").hidden=true;$("reset").click()});
