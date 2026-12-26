import {blank,secondExample,readProject,evaluateProject,recordRevision,recordLink,recordApproval,recordPackage,projectCsv,serialize,checkList} from "./project-model.mjs";
const $=s=>document.querySelector(s);const esc=x=>String(x??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
const label=(r)=>({ready:r.print?"Print ready":"Settled",update:"Link recheck",waiting:"Upstream hold",approval:"Approval due",blocked:"Blocked",package:"Package due"})[r.effective];
let p=secondExample(),selected=p.items[0].id;
function msg(text,ok=true){$("#message").textContent=text;$("#message").style.color=ok?"#425c48":"#aa321e"}
function dl(text,mime,file){const u=URL.createObjectURL(new Blob([text],{type:mime}));const a=document.createElement("a");a.href=u;a.download=file;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000)}
const setJson=()=>$("#json-input").value=serialize(p);
function render(){
 const a=evaluateProject(p);if(!a.ok){msg("Project checks failed; review JSON.",false);return}
 $("#project-name").textContent=p.meta.name;$("#project-ready").textContent=a.release.length;$("#project-hold").textContent=a.hold.length;$("#project-assets").textContent=a.rows.length;
 if(!a.rows.some(r=>r.id===selected))selected=a.rows[0]?.id;
 $("#asset-list").innerHTML=a.rows.map(r=>'<button class="asset-row '+(selected===r.id?'selected':'')+'" type="button" data-asset="'+esc(r.id)+'"><span><span class="title">'+esc(r.title)+'</span><span class="meta-id">'+esc(r.id)+' · REV '+r.revision+' · '+esc(r.file)+'</span></span><span class="badge '+esc(r.effective)+'">'+esc(label(r))+'</span><span>›</span></button>').join("");
 $("#project-history").innerHTML=p.history.length?p.history.map(x=>'<li><b>'+esc(x.type)+' · '+esc(x.asset)+'</b> — '+esc(x.reviewer)+': '+esc(x.note)+'</li>').join(""):"<li>No local activity recorded.</li>";
 const r=a.rows.find(x=>x.id===selected),x=p.items.find(x=>x.id===selected);if(!r)return;
 const field=(name,title,value="",limit=180)=>'<label class="project-field">'+title+'<input name="'+name+'" value="'+esc(value)+'" maxlength="'+limit+'" required></label>';
 const roles=p.roles.filter(y=>y.kind===r.kind&&y.role!=="none"),upstream=p.links.filter(l=>l.to===x.id),pack=p.packages.find(y=>y.id===x.id);
 const links=upstream.map(l=>'<div class="edge-row"><b>'+esc(l.label)+'</b><div>'+esc(l.from)+(l.basedOn===0?' → '+esc(l.to)+' · Not checked':' r'+l.basedOn+' → '+esc(l.to)+' r'+l.targetRevision)+'</div><div>Last recorded by '+esc(l.reviewer||'Nobody yet')+'</div><form data-action="link" data-from="'+esc(l.from)+'">'+field("reviewer","Manual link reviewer")+'<button class="btn outline" type="submit">Record current source-to-proof check</button></form></div>').join("")||'<p class="plain">No declared upstream edges.</p>';
 const approvals=roles.length?'<form data-action="approval"><label class="project-field">Role<select name="role">'+roles.map(y=>'<option>'+esc(y.role)+'</option>').join("")+'</select></label>'+field("reviewer","Recorded approving reviewer")+'<button class="btn outline" type="submit">Record approval for this revision</button></form>':'<p class="plain">No approval roles required for this kind.</p>';
 const packageForm=x.kind==="source"?"":'<form data-action="package"><p class="sub">Manual package checklist</p>'+checkList(x).map((t,i)=>'<label class="project-field pkg-checks"><span><input name="check" value="'+i+'" type="checkbox" required class="confirm-check"> '+esc(t)+'</span></label>').join("")+field("reviewer","Package reviewer")+'<button type="submit" class="btn outline">Record checked package</button></form>';
 $("#project-inspector").innerHTML='<span class="badge '+esc(r.effective)+'">'+esc(label(r))+'</span><h3>'+esc(r.title)+'</h3><p class="plain">'+esc(r.file)+' · r'+r.revision+'<br>Fingerprint: '+esc(r.hash)+'</p>'+(r.holdReason?'<p class="plain">'+esc(r.holdReason)+'</p>':'')+'<ul>'+r.checks.map(c=>'<li>'+esc(c.msg)+'</li>').join("")+'</ul><p class="plain">Package: '+(r.packageReady&&pack?'Recorded by '+esc(pack.reviewer):r.kind==="source"?"Source only":"Current package not checked")+'</p>'+
 '<form data-action="revision"><p class="sub">Record a new proof/source revision (metadata only)</p>'+field("hash","New fingerprint",x.hash,120)+field("file","New filename",x.file,200)+field("reviewer","Recorded by")+field("summary","What changed?","",300)+'<button type="submit" class="btn hot">Record next revision ↗</button></form><p class="sub">Declared source relationships</p>'+links+'<p class="sub">Named revision approvals</p>'+approvals+packageForm;
}
function load(raw){const r=readProject(raw);if(!r.ok){msg(r.errors.join("\n"),false);return false}p=r.project;selected=p.items[0].id;setJson();msg("Project validated and loaded. All records remain local.");render();return true}
$("#load").addEventListener("click",()=>load($("#json-input").value));
$("#second").addEventListener("click",()=>load(serialize(secondExample())));
$("#template").addEventListener("click",()=>dl(serialize(blank()),"application/json","exhibitthread-project-template.json"));
$("#project-file").addEventListener("change",async e=>{const f=e.target.files?.[0];if(!f)return;try{if(f.size>1000000)throw Error();load(await f.text())}catch{msg("File could not be read or is too large.",false)}finally{e.target.value=""}});
$("#asset-list").addEventListener("click",e=>{const b=e.target.closest("[data-asset]");if(b){selected=b.dataset.asset;render();}});
$("#project-inspector").addEventListener("submit",e=>{
 e.preventDefault();const form=e.target.closest("form[data-action]");if(!form)return;const d=new FormData(form),who=String(d.get("reviewer")||"").trim();let ok=false;
 if(form.dataset.action==="revision")ok=recordRevision(p,selected,String(d.get("hash")||"").trim(),String(d.get("file")||"").trim(),who,String(d.get("summary")||"").trim());
 else if(form.dataset.action==="link")ok=recordLink(p,form.dataset.from,selected,who);
 else if(form.dataset.action==="approval")ok=recordApproval(p,selected,String(d.get("role")||""),who);
 else if(form.dataset.action==="package"){const x=p.items.find(x=>x.id===selected);if(d.getAll("check").length===checkList(x).length)ok=recordPackage(p,selected,who,checkList(x));}
 if(ok){setJson();render();msg("Local review record updated.");}else msg("Review not recorded. Confirm current revision, source dependencies, exact role and checklist. For changed upstream content, record a new target proof revision before checking its link.",false);
});
$("#save-project").addEventListener("click",()=>dl(serialize(p),"application/json","exhibitthread-local-project.json"));
$("#export-project").addEventListener("click",()=>dl(projectCsv(p),"text/csv;charset=utf-8","exhibitthread-recorded-proof-register.csv"));
setJson();render();
