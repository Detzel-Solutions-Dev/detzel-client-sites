import { newState, evaluate, transition, PEOPLE, CHECKS, save, restore, packetCsv, packetHtml, historyText } from "./workflow.mjs";
const $=s=>document.querySelector(s);
const label=r=>r.printState==="ready"?(r.print&&r.kind!=="source"?"Ready to print":"Settled"):{update:"Re-render proof",waiting:"Waiting upstream",approval:"Approval due",blocked:"Blocked",package:"Package check due"}[r.printState]||"Review";
const esc=x=>String(x??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
let st=newState(),filter="all",selected="LBL-112-EN",result;
const contents={
 "OBJ-112":["Named maker, c. 1892","Workshop attribution, c. 1892"],
 "LBL-112-EN":["Named maker, c. 1892","Workshop attribution, c. 1892"],
 "LBL-112-FR":["Artisan nommé, vers 1892","Attribution à l’atelier, vers 1892"],
 "GUIDE-112":["Crafted by the named maker","Attributed to the workshop"],
 "QR-112":["Gallery guide · target GUIDE-112","Gallery guide · unchanged target"],
 "PANEL-INTRO":["Discover the craft of glass","Discover the craft of glass"]
};
function render(){
 result=evaluate(st);if(!result.ok){$("#rows").innerHTML='<p class="empty">The fictional register could not be checked.</p>';return;}
 const revised=st.ws.changes.length>0,affected=new Set(result.affected),n=result.release.length+result.hold.length;
 $("#revision-value").innerHTML=revised?'<div><del>Named maker, c. 1892 · rev 01</del></div><div class="after">Workshop attribution, c. 1892 · rev 02</div>':'<div>Named maker, c. 1892 · rev 01</div><div class="after">A correction just arrived.</div>';
 $("#apply-change").disabled=revised;$("#apply-change").innerHTML=revised?'Correction recorded <span>✓</span>':'Apply attribution correction <span>↗</span>';
 $("#ready-count").textContent=result.release.length;$("#held-count").textContent=result.hold.length;$("#affected-count").textContent=affected.size;$("#physical-caption").textContent='Of '+n+' physical proofs';
 for(const b of document.querySelectorAll(".filters button"))b.setAttribute("aria-pressed",String(b.dataset.filter===filter));
 const rows=result.results.filter(r=>filter==="all"||(filter==="held"&&result.hold.includes(r.id))||(filter==="ready"&&result.release.includes(r.id))||(filter==="affected"&&affected.has(r.id)));
 if(!rows.some(r=>r.id===selected)&&rows.length)selected=rows[0].id;
 $("#rows").innerHTML=rows.length?rows.map(r=>'<button class="asset-row '+(selected===r.id?'selected':'')+'" type="button" data-id="'+esc(r.id)+'" aria-pressed="'+(selected===r.id)+'"><span><span class="title">'+esc(r.title)+'</span><span class="meta-id">'+esc(r.id)+' · REV '+r.revision+' · '+(r.print&&r.kind!=="source"?'PRINT':'NON-PRINT')+'</span></span><span class="badge '+esc(r.printState)+'">'+esc(label(r))+'</span><span aria-hidden="true">›</span></button>').join(""):'<p class="empty">No assets match this view.</p>';
 $("#history").innerHTML=st.events.length?st.events.map((e,i)=>'<li><span>0'+(i+1)+'</span> '+esc(historyText(e))+'</li>').join(""):'<li>Baseline proof records settled before the fictional correction. No new activity yet.</li>';
 renderInspector();
}
function renderInspector(){
 const r=result.results.find(x=>x.id===selected),el=$("#inspector");
 if(!r){el.innerHTML='<p class="empty">Select an asset.</p>';return;}
 const dependencies=r.upstream.map(id=>result.results.find(x=>x.id===id)).filter(Boolean),depsOK=dependencies.every(x=>x.printState==="ready");
 const deps=dependencies.length?dependencies.map(x=>'<button type="button" data-related="'+esc(x.id)+'">'+esc(x.title)+' ↗</button>').join(""):'<p class="plain">No upstream relationships recorded.</p>';
 const descendants=r.downstream.map(id=>result.results.find(x=>x.id===id)).filter(Boolean);
 const down=descendants.length?'<div class="sub">Direct downstream</div><div class="dep-list">'+descendants.map(x=>'<button type="button" data-related="'+esc(x.id)+'">'+esc(x.title)+' ↗</button>').join("")+'</div>':'';
 const allChecks=r.checks.map(c=>'<li class="'+(c.status==="ready"?'ok':'')+'"><strong>'+esc(c.status==="ready"?"Check recorded":c.status==="update"?"Revision mismatch":c.status==="waiting"?"Upstream unsettled":c.status==="approval"?"Approval missing":"Block")+'</strong>'+esc(c.msg)+'</li>').join("");
 const base=contents[r.id]||["Fictional content","Fictional content"],affected=result.affected.includes(r.id),rerendered=st.events.some(e=>e.type==="render-proof"&&e.id===r.id),currentText=rerendered||r.kind==="source"&&st.ws.changes.length?base[1]:base[0];
 const preview='<div class="proof-preview"><div class="proof-top"><span>RIVERS OF GLASS</span><span>'+esc(r.id)+'_r'+r.revision+(r.kind==="guide"?".html":r.kind==="source"?".txt":".pdf")+'</span></div><strong>'+esc(r.title)+'</strong><div class="proof-copy">'+esc(currentText)+'</div>'+(affected&&!rerendered&&r.kind!=="qr"&&r.kind!=="source"?'<div class="proof-delta">Requested change: '+esc(base[1])+'</div>':'')+'<div class="proof-bottom">'+(rerendered?'UPDATED SAMPLE PROOF':r.kind==="qr"?'DESTINATION VALIDATION':'SAMPLE PROOF')+' · NOT PRODUCTION ARTWORK</div></div>';
 let action='';
 if(r.status==="update"&&depsOK)action='<button type="button" class="btn" id="re-render">Render updated sample proof <span>↗</span></button><p class="plain">Creates the next fictional proof revision. Earlier approvals will no longer apply.</p>';
 else if(r.status==="approval"&&depsOK){const roles=st.ws.roles.filter(x=>x.kind===r.kind&&x.role!=="none"&&!st.ws.approvals.some(a=>a.id===r.id&&a.revision===r.revision&&a.role===x.role));action='<div class="sub">Named fictional approvals</div>'+roles.map(x=>'<button type="button" class="btn role-button" data-approve="'+esc(x.role)+'">Approve as '+esc(PEOPLE[x.role])+' <span>✓</span></button>').join("")+'<p class="plain">Each mock reviewer must confirm this exact proof revision.</p>';}
 else if(r.status==="ready"&&!r.packageReady&&r.kind!=="source"&&depsOK){action='<div class="sub">Release package checklist</div><div class="pkg-checks">'+CHECKS[r.kind].map((x,i)=>'<label><input type="checkbox" data-check="'+i+'"> <span>'+esc(x)+'</span></label>').join("")+'</div><button type="button" class="btn" id="package-check" disabled>Confirm as '+PEOPLE.production+' <span>✓</span></button><p class="plain">A human role checks the fictional package. No automatic technical prepress.</p>';}
 else if(!depsOK||r.printState==="waiting")action='<p class="plain proof-reminder">Settle the upstream proof and its release package first. This output may still change.</p>';
 else if(r.printState==="ready")action='<p class="plain proof-reminder">The declared proof and package checks are settled. Human artwork/prepress approval remains required. '+(st.packages[r.id]?.reviewer?'Package reviewer: '+esc(st.packages[r.id].reviewer):'')+'</p>';
 el.innerHTML='<span class="badge '+esc(r.printState)+'">'+esc(label(r))+'</span><h4>'+esc(r.title)+'</h4><p class="inspector-id">'+esc(r.id)+' · Revision '+r.revision+' · '+(r.print&&r.kind!=="source"?"Physical proof":"Non-print content")+'</p>'+preview+'<div class="sub">Built from</div><div class="dep-list">'+deps+'</div>'+down+'<div class="sub">Recorded checks</div><ul class="checks">'+(allChecks||'<li>No roles or upstream checks required for this source in the fictional register.</li>')+'</ul>'+action;
}
function step(e){if(transition(st,e)){render();document.querySelector('.asset-row.selected')?.focus({preventScroll:true})}}
$("#apply-change").addEventListener("click",()=>{if(transition(st,{type:"source-correction"})){filter="affected";selected="LBL-112-EN";render();}});
$("#reset").addEventListener("click",()=>{st=newState();filter="all";selected="LBL-112-EN";$("#restore-msg").textContent="";render();});
$(".filters").addEventListener("click",e=>{const b=e.target.closest("[data-filter]");if(b){filter=b.dataset.filter;render()}});
$("#rows").addEventListener("click",e=>{const b=e.target.closest("[data-id]");if(b){selected=b.dataset.id;render();document.querySelector('.asset-row.selected')?.focus({preventScroll:true});}});
$("#inspector").addEventListener("change",e=>{if(e.target.closest("[data-check]")){const all=[...$("#inspector").querySelectorAll("[data-check]")];const btn=$("#package-check");if(btn)btn.disabled=!all.length||!all.every(x=>x.checked)}});
$("#inspector").addEventListener("click",e=>{
 const b=e.target.closest("[data-related]"),role=e.target.closest("[data-approve]");
 if(b){selected=b.dataset.related;filter="all";render();document.querySelector('.asset-row.selected')?.focus({preventScroll:true});}
 else if(e.target.closest("#re-render"))step({type:"render-proof",id:selected});
 else if(role)step({type:"role-approval",id:selected,role:role.dataset.approve});
 else if(e.target.closest("#package-check")){const all=[...$("#inspector").querySelectorAll("[data-check]")];if(all.length&&all.every(x=>x.checked))step({type:"package-checked",id:selected,checks:CHECKS[result.results.find(x=>x.id===selected).kind]})}
});
function download(text,type,name){const blob=new Blob([text],{type});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
$("#export").addEventListener("click",()=>download(packetCsv(st),"text/csv;charset=utf-8","exhibitthread-fictional-release-packet.csv"));
$("#packet").addEventListener("click",()=>{const proofs=Object.fromEntries(Object.entries(contents).map(([id,x])=>[id,st.events.some(e=>e.type==="render-proof"&&e.id===id)?x[1]:x[0]]));download(packetHtml(st,proofs),"text/html;charset=utf-8","exhibitthread-fictional-release-packet.html")});
$("#save").addEventListener("click",()=>download(save(st),"application/json","exhibitthread-fictional-sample.json"));
$("#restore").addEventListener("change",async e=>{const f=e.target.files?.[0];$("#restore-msg").textContent="";if(!f)return;try{if(f.size>24000)throw Error();const next=restore(await f.text());if(!next)throw Error();st=next;selected="LBL-112-EN";filter="all";render();$("#restore-msg").textContent="Fictional sample restored.";}catch{$("#restore-msg").textContent="Not a valid ExhibitThread fictional save. Existing sample unchanged."}finally{e.target.value=""}});
render();
