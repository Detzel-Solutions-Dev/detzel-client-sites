import {analyze} from "./engine.mjs";
import {initial,correct} from "./sample.mjs";
export const PEOPLE={curator:"Mara Ellis · fictional curator",editor:"Jon Park · fictional editor",translator:"Lea Martin · fictional translator",digital:"Imani Cole · fictional digital lead",production:"Ari Lin · fictional production lead"};
export const CHECKS={
 label:["Attribution matches updated source","Layout and copy checked on rendered proof","Dimensions, substrate and bleed reviewed"],
 translation:["Translated attribution reviewed","Layout and text fit checked on rendered proof","Dimensions, substrate and bleed reviewed"],
 guide:["Corrected text checked","Digital screen reviewed","Published destination checked"],
 qr:["QR destination checked after guide update","Printed marker still matches destination","Size and contrast reviewed"],
 panel:["Copy proof reviewed","Dimensions, substrate and bleed reviewed","Approved export filename checked"]
};
const clone=x=>JSON.parse(JSON.stringify(x));
const baseline=initial();
export function newState(){return {ws:initial(),packages:Object.fromEntries(baseline.items.filter(x=>x.kind!=="source").map(x=>[x.id,{revision:x.revision,checked:true,reviewer:PEOPLE.production}])),events:[]}}
export function evaluate(state){
 const raw=analyze(state.ws);if(!raw.ok)return raw;
 const affected=new Set(raw.impact.flatMap(x=>x.affected.map(y=>y.id)));
 const results=raw.results.map(r=>{const pack=state.packages[r.id];const packageReady=r.kind==="source"||(pack?.checked&&pack.revision===r.revision);return {...r,packageReady,printState:r.status==="ready"&&packageReady?"ready":r.status==="ready"?"package":r.status};});
 // A QR depends on a settled digital guide and its package review in addition to the engine's declared relationship.
 for(const r of results){if(r.kind==="qr"&&["ready","package"].includes(r.printState)&&r.upstream.some(id=>results.find(x=>x.id===id)?.printState!=="ready"))r.printState="waiting";}
 const physical=results.filter(x=>x.print&&x.kind!=="source");
 return {...raw,results,release:physical.filter(x=>x.printState==="ready").map(x=>x.id),hold:physical.filter(x=>x.printState!=="ready").map(x=>x.id),affected:[...affected]};
}
export function transition(state,event){
 const r=evaluate(state),row=r.results?.find(x=>x.id===event.id),item=state.ws.items.find(x=>x.id===event.id);
 const depsOK=row?.upstream.every(id=>r.results.find(x=>x.id===id)?.printState==="ready");
 if(event.type==="source-correction"&&Object.keys(event).length===1){
  if(!correct(state.ws))return false;
  const changed=evaluate(state).affected;for(const id of changed)delete state.packages[id];
 }else if(event.type==="render-proof"&&Object.keys(event).length===2&&row?.status==="update"&&depsOK){
  item.revision++;item.hash=item.id.toLowerCase()+"-v"+item.revision;
  for(const link of state.ws.links.filter(x=>x.to===item.id)){const src=state.ws.items.find(x=>x.id===link.from);link.basedOn=src.revision;link.basedOnHash=src.hash;}
  delete state.packages[item.id];
 }else if(event.type==="role-approval"&&Object.keys(event).length===3&&row?.status==="approval"&&depsOK&&state.ws.roles.some(x=>x.kind===row.kind&&x.role===event.role)&&PEOPLE[event.role]){
  if(state.ws.approvals.some(x=>x.id===item.id&&x.revision===item.revision&&x.role===event.role&&x.hash===item.hash))return false;
  state.ws.approvals.push({id:item.id,revision:item.revision,hash:item.hash,target:item.target||"",role:event.role,name:PEOPLE[event.role],date:"2027-03-01",revoked:""});
 }else if(event.type==="package-checked"&&Object.keys(event).length===3&&row?.status==="ready"&&row.kind!=="source"&&!row.packageReady&&depsOK&&Array.isArray(event.checks)&&JSON.stringify(event.checks)===JSON.stringify(CHECKS[row.kind])){
  state.packages[item.id]={revision:item.revision,checked:true,reviewer:PEOPLE.production};
 }else return false;
 state.events.push(clone(event));return true;
}
export function save(state){return JSON.stringify({format:"ExhibitThread-fictional-v1",events:state.events},null,2)}
export function restore(raw){
 if(typeof raw!=="string"||raw.length>24000)return null;
 try{
  const x=JSON.parse(raw);
  if(!x||x.format!=="ExhibitThread-fictional-v1"||Object.keys(x).length!==2||!Array.isArray(x.events)||x.events.length>30)return null;
  let st=newState();
  for(const e of x.events){if(!e||typeof e!=="object"||Array.isArray(e)||!transition(st,e))return null;}
  return st;
 }catch{return null}
}
const cell=x=>{const s=String(x??"");return '"'+(/^[\s\x00-\x1f]*[=+\-@]/.test(s)?"'":"")+s.replaceAll('"','""')+'"'};
export function packetCsv(state){
 const r=evaluate(state);const out=[["Sample only","Asset","Proof file","Proof revision","Physical print","Disposition","Affected","Package reviewer","Approval records","Outstanding proof actions"]];
 for(const v of r.results){
  let pack=state.packages[v.id];let approvals=state.ws.approvals.filter(x=>x.id===v.id&&x.revision===v.revision).map(x=>x.role+": "+x.name).join(" / ");
  out.push(["FICTIONAL",v.id,v.id+"_r"+v.revision+(v.kind==="guide"?".html":v.kind==="source"?".txt":".pdf"),v.revision,v.print?"YES":"NO",v.printState==="ready"?(v.print?"READY FOR HUMAN RELEASE":"SETTLED"):v.printState.toUpperCase(),r.affected.includes(v.id)?"YES":"NO",pack?.reviewer||"NOT CHECKED",approvals,v.actions.join("; ")+(v.packageReady?"":"; package review required")]);
 }
 return out.map(x=>x.map(cell).join(",")).join("\r\n")+"\r\n";
}
export function historyText(e){
 if(e.type==="source-correction")return "OBJ-112 — attribution correction recorded (source r2). Downstream packages held.";
 if(e.type==="render-proof")return e.id+" — revised fictional artwork generated; previous proof approvals do not transfer.";
 if(e.type==="role-approval")return e.id+" — "+PEOPLE[e.role]+" recorded a mock approval for this proof revision.";
 return e.id+" — "+PEOPLE.production+" confirmed the fictional release checklist.";
}
const html=s=>String(s??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
export function packetHtml(state,proofContent={}){
 const r=evaluate(state),ready=r.release,held=r.hold;
 return '<!doctype html><html lang="en"><meta charset="utf-8"><title>ExhibitThread fictional release packet</title><style>body{font-family:Arial,sans-serif;color:#241e32;max-width:800px;margin:40px auto;padding:20px}h1,h2{font-family:Georgia,serif}h1{font-size:42px}h2{font-size:26px}.badge{background:#f9dfd3;padding:10px;font-weight:bold}.proof{border:1px solid #bbb;padding:18px;margin:18px 0;break-inside:avoid}.meta{font-size:12px;color:#555}.hold{color:#8d2d1d}li{margin:6px 0}@media print{body{margin:0}h2{break-after:avoid}}</style><body><div class="badge">FICTIONAL SAMPLE · NOT PRODUCTION ARTWORK · HUMAN CHECK REQUIRED</div><h1>Rivers of Glass<br>Release packet</h1><p>'+ready.length+' physical proofs eligible for simulated human release. '+held.length+' held.</p><h2>Ready proof schedule</h2>'+r.results.filter(x=>ready.includes(x.id)).map(x=>'<article class="proof"><p class="meta">'+html(x.id)+'_r'+x.revision+'.pdf · FICTIONAL FILE REFERENCE</p><h3>'+html(x.title)+'</h3><p>'+html(proofContent[x.id]||'Sample proof text')+'</p><p class="meta">Package checked by '+html(state.packages[x.id]?.reviewer)+'</p><ul>'+state.ws.approvals.filter(a=>a.id===x.id&&a.revision===x.revision).map(a=>'<li>'+html(a.role)+': '+html(a.name)+'</li>').join('')+'</ul><p class="meta">Recorded checklist:</p><ul>'+CHECKS[x.kind].map(c=>'<li>'+html(c)+'</li>').join('')+'</ul></article>').join('')+
 '<h2>Held proofs — do not release</h2><ul>'+r.results.filter(x=>held.includes(x.id)).map(x=>'<li class="hold">'+html(x.title)+' · '+html(x.printState)+'</li>').join('')+'</ul><h2>Revision and sign-off history</h2><ol>'+state.events.map(e=>'<li>'+html(historyText(e))+'</li>').join('')+'</ol><p class="meta">The illustrative proofs, filenames and reviews in this packet are simulated. No actual PDF artwork, measurements or print quality were inspected.</p></body></html>';
}
