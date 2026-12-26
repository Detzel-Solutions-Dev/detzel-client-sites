import { analyze, LABEL } from './engine.mjs';
import {defaultProject,secondProject,fromJson} from './project-intake.mjs';
import { STORAGE_KEY,LEGACY_STORAGE_KEY,CREWS,makeState,workspace,setHours,setStock,setInspection,setCrew,reviewRun,validReview,cleanSnapshot } from './workflow.mjs';
const $ = (id) => document.getElementById(id);
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
const roomGlyph='<svg viewBox="0 0 58 30" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d="M2 2h54v26H2zM30 2v26M8 7h16v8H8zM36 7h14v8H36zM8 20h16M36 20h14" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
let selectedFloor='2',selectedRoom='L2-201',state=makeState(),ws=null,result=null;
function apply(){
 ws=workspace(state);result=analyze(ws);
 $('hours').textContent=state.hours;
 $('minus').disabled=state.hours<=1;$('plus').disabled=state.hours>=24;
 $('job-label').textContent='FICTIONAL PROJECT — '+ws.meta.job;
 $('job-name').textContent=ws.meta.name;
 $('job-date').textContent=ws.meta.date+(ws.meta.company?' · '+ws.meta.company:'');
 const quick=JSON.stringify(state.project)===JSON.stringify(defaultProject());
 document.querySelectorAll('.sample-quick').forEach(e=>e.hidden=!quick);
 $('arrival').checked=quick&&state.stock['CONN-4']===9;
 $('access').checked=quick&&state.rooms['L2-204'].access==='yes';
 $('damage').checked=quick&&state.rooms['L3-301'].damage==='no';
 if(!result.ok){$('errorbox').hidden=false;$('errorbox').textContent=result.errors.map(e=>e.where+': '+e.msg).join(' • ');$('export').disabled=true;return;}
 $('errorbox').hidden=true;$('export').disabled=false;
 if(state.review&&!validReview(state,result.today))state.review=null;
 renderStats();renderMap();renderDetail();renderPlan();renderOperations();renderReview();
}
function renderStats(){
 const c=result.counts;
 const stats=[['green',result.today.length,'rooms planned'],['amber',c.short,'short of parts'],['red',c.blocked+c.waiting,'blocked or waiting'],['',result.hoursLeft+'h','crew capacity left']];
 $('stats').replaceChildren(...stats.map(([cls,value,label])=>{const item=el('div','stat '+cls);item.append(el('strong','',String(value)),el('span','',label));return item;}));
}
function renderMap(){
 const levels=[...new Set(result.results.map(r=>r.floor))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
 if(!levels.includes(selectedFloor))selectedFloor=levels[0];
 $('floors').replaceChildren(...levels.map(f=>{const b=el('button',f===selectedFloor?'selected':'','Level '+f);b.type='button';b.dataset.floor=f;b.setAttribute('aria-pressed',String(f===selectedFloor));b.addEventListener('click',()=>{selectedFloor=f;renderMap();renderDetail();document.querySelector('[data-floor="'+f+'"]')?.focus({preventScroll:true})});return b}));

 const rs=result.results.filter(r=>r.floor===selectedFloor);
 if(!rs.some(r=>r.room===selectedRoom))selectedRoom=rs[0]?.room;
 const btns=rs.map(r=>{
  const b=el('button','room '+r.status);b.type='button';b.dataset.room=r.room;b.setAttribute('aria-pressed',String(r.room===selectedRoom));b.setAttribute('aria-label',r.name+', '+LABEL[r.status]+(r.today?', planned for today':''));
  const icon=el('span');icon.innerHTML=roomGlyph;
  b.append(el('span','room-id',r.room),icon,el('strong','',r.name),el('small','',r.today?'Planned • '+r.hours+'h':LABEL[r.status]));
  b.addEventListener('click',()=>{selectedRoom=r.room;renderMap();renderDetail();$('inspection-room').value=r.room;syncInspection();document.querySelector('[data-room="'+r.room+'"]')?.focus({preventScroll:true});});return b;
 });
 $('rooms').replaceChildren(...btns);
}
function renderDetail(){
 const r=result.results.find(r=>r.room===selectedRoom);if(!r){$('detail').replaceChildren(el('p','','Select a room'));return;}
 const doc=ws.rooms.find(x=>x.room===r.room),detail=$('detail');
 const title=el('div','eyebrow',r.room+' / LEVEL '+r.floor);const name=el('h4','',r.name);const pill=el('span','pill '+r.status,r.today?'PLANNED FOR NEXT SHIFT':LABEL[r.status].toUpperCase());
 const reasons=el('ul');r.reasons.forEach(x=>reasons.append(el('li','',x)));
 const items=[title,name,pill,reasons];
 if(doc.note)items.push(el('p','note','Original site note: '+doc.note));
 if(r.parts.length){const parts=el('div','partlist');parts.append(el('strong','','Required kit / available at evaluation'));r.parts.forEach(p=>{const row=el('div','part-row'+(p.short?' short':''));row.append(el('span','',p.sku+(p.desc?' · '+p.desc:'')),el('strong','',p.available+' / '+p.need+(p.reserved?' planned':'')));parts.append(row)});items.push(parts);}
 if(r.actions.length)items.push(el('div','action','Next: '+r.actions.join(' ')));
 detail.replaceChildren(...items);
}
function option(v,label){const o=el('option','',label??v);o.value=v;return o}
function renderPlan(){
 const load=$('load');load.replaceChildren(...result.today.map(id=>{const r=result.results.find(x=>x.room===id);const li=el('li');const room=el('div');room.append(el('strong','',r.room+' · '+r.name),el('small','',r.hours+' crew hours'));const sel=el('select','crew-select');sel.setAttribute('aria-label','Assign sample crew to '+r.room);sel.append(option('','Choose crew'),...CREWS.map(x=>option(x)));sel.value=state.crew[id]||'';sel.addEventListener('change',()=>{setCrew(state,id,sel.value,result.today);$('review-confirm').checked=false;renderReview();renderHistory()});li.append(room,sel);return li;}));
 if(!result.today.length)load.append(el('p','note','No rooms fit these recorded constraints and crew capacity. Review the inputs.'));
 const gaps=$('shortages');gaps.replaceChildren(...result.shortages.map(s=>{const g=el('div','gapline');const label=el('div');label.append(el('strong','',s.sku),el('small','',s.desc+' · '+s.have+' stock / '+s.need+' needed'));g.append(label,el('b','','+'+s.gap+' needed'));return g;}));
 if(!result.shortages.length)gaps.append(el('p','note','No calculated aggregate supply gaps among ready and short rooms.'));
}
function syncInspection(){
 const id=$('inspection-room').value;const room=state.rooms[id];if(!room)return;
 $('inspection-access').value=room.access;$('inspection-damage').value=room.damage;
}
function renderHistory(){
 const history=$('history-log');
 if(!state.history.length){history.replaceChildren(el('li','empty-log','No changes recorded. Try receiving a part or recording access.'));return}
 history.replaceChildren(...[...state.history].reverse().map(h=>{const li=el('li','log-row');li.append(el('span','log-num',String(h.entry).padStart(2,'0')),el('div','log-body'));const d=li.children[1];d.append(el('strong','',h.subject+' · '+h.kind),el('span','',h.before+' → '+h.after),el('small','',h.by));return li}));
}
function renderOperations(){
 const ed=$('stock-editor');ed.replaceChildren(...state.project.stock.map(x=>{const row=el('label','stock-edit');const text=el('span');text.append(el('strong','',x.sku),el('small','',x.desc));const input=el('input');input.type='number';input.min=0;input.max=100000;input.step=1;input.value=String(state.stock[x.sku]);input.setAttribute('aria-label','Usable count for '+x.sku);input.dataset.sku=x.sku;input.addEventListener('change',()=>{const n=Number(input.value);if(input.value.trim()===''||!Number.isInteger(n)||n<0||n>100000){$('inspection-msg').textContent='Enter a whole usable count from 0 to 100000.';input.value=String(state.stock[x.sku]);return;}setStock(state,x.sku,n);$('review-confirm').checked=false;apply()});row.append(text,input);return row}));
 const sel=$('inspection-room');const previously=sel.value||selectedRoom;sel.replaceChildren(...state.project.rooms.filter(x=>x.status!=='complete').map(x=>option(x.room,x.room+' · '+x.name)));sel.value=state.project.rooms.some(x=>x.room===previously&&x.status!=='complete')?previously:(state.project.rooms.find(x=>x.status!=='complete')?.room||'');$('record-inspection').disabled=!sel.value;syncInspection();
 const blockers=result.results.filter(r=>['blocked','short','waiting'].includes(r.status));
 $('blocker-list').replaceChildren(...blockers.map(r=>{const b=el('button','blocker '+r.status);b.type='button';b.setAttribute('aria-label','Review blocker '+r.room);b.append(el('b','',r.room),el('span','',LABEL[r.status]));b.addEventListener('click',()=>{selectedRoom=r.room;selectedFloor=r.floor;renderMap();renderDetail();$('inspection-room').value=r.room;syncInspection()});return b}));
 if(!blockers.length)$('blocker-list').append(el('p','op-help','No calculated blockers in this sample.'));
 renderHistory();
}
function renderReview(){
 const reviewed=validReview(state,result.today);
 const missing=result.today.filter(id=>!state.crew[id]).length;
 $('review-status').className='review-status '+(reviewed?'reviewed':'');
 $('review-status').textContent=reviewed?'SAMPLE REVIEW RECORDED · '+state.review.reviewer:missing?('DRAFT · '+missing+' proposed room'+(missing===1?' needs':'s need')+' a sample crew.'):('DRAFT · '+result.today.length+' rooms assigned for human review.');
 $('approve-run').disabled=!result.today.length||missing>0||reviewed;
}
function openProject(project,message){
 state=makeState(project);selectedFloor=project.meta.job==='HP-114'?'2':project.rooms[0].floor;selectedRoom=project.meta.job==='HP-114'?'L2-201':project.rooms[0].room;$('review-confirm').checked=false;$('reviewer').value='';$('inspection-msg').textContent='';
 $('project-json').value=JSON.stringify(state.project,null,2);$('intake-status').textContent=message;apply();
}
function confirmReplace(){return (!state.history.length && state.project.meta.job==='HP-114') || window.confirm('Replace this working board? Download JSON first to preserve current work. Your saved browser snapshot is unchanged.');}
function reset(){if(!confirmReplace())return;openProject(defaultProject(),'Default fictional project restored. Any previously saved snapshot is unchanged.');}
function setTemplate(project,msg){$('project-json').value=JSON.stringify(project,null,2);$('intake-status').textContent=msg;}

function csvCell(x){let s=String(x??'');if(/^[\s]*[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
function download(content,mime,filename){const blob=new Blob([content],{type:mime});const url=URL.createObjectURL(blob);const a=el('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function exportPlan(){
 if(!result?.ok)return;
 const reviewed=validReview(state,result.today);const rows=[['FICTIONAL DISPATCH RUN SHEET',ws.meta.job,ws.meta.date,'Human sign-off required for actual dispatch'],['Review status',reviewed?'Sample review recorded':'Draft only','Sample reviewer',reviewed?state.review.reviewer:'Not reviewed'],['Assumption','Only inspected usable unreserved stock','No physical inventory verification','No actual part reservation or crew notification'],['Crew hours input',state.hours,'Crew hours left',result.hoursLeft],['Room','Name','Floor','Status','Planned','Assigned sample crew','Hours','Reasons','Actions'],...result.results.map(r=>[r.room,r.name,r.floor,r.status,r.today?'yes':'no',r.today?state.crew[r.room]||'Unassigned':'',r.hours,r.reasons.join(' • '),r.actions.join(' • ')]),[],['Load order','Room','Name','Sample crew','Hours'],...result.today.map((id,i)=>{const r=result.results.find(x=>x.room===id);return[i+1,r.room,r.name,state.crew[id]||'Unassigned',r.hours]}),[],['SKU','Description','Usable on hand','Demand','Gap'],...result.shortages.map(s=>[s.sku,s.desc,s.have,s.need,s.gap]),[],['Entry','Kind','Subject','Before','After','Recorded by'],...state.history.map(h=>[h.entry,h.kind,h.subject,h.before,h.after,h.by])];
 download(rows.map(x=>x.map(csvCell).join(',')).join('\r\n'),'text/csv;charset=utf-8','fitoutfuse-'+ws.meta.job.toLowerCase()+'-fictional-run-sheet.csv');
}
$('minus').addEventListener('click',()=>{setHours(state,Math.max(1,state.hours-1));$('review-confirm').checked=false;apply();});
$('plus').addEventListener('click',()=>{setHours(state,Math.min(24,state.hours+1));$('review-confirm').checked=false;apply();});
$('arrival').addEventListener('change',()=>{if(!state.project.stock.some(x=>x.sku==='CONN-4'))return;setStock(state,'CONN-4',$('arrival').checked?9:5);$('review-confirm').checked=false;apply()});
$('access').addEventListener('change',()=>{if(!state.rooms['L2-204'])return;setInspection(state,'L2-204',$('access').checked?'yes':'no',state.rooms['L2-204'].damage);$('review-confirm').checked=false;apply()});
$('damage').addEventListener('change',()=>{if(!state.rooms['L3-301'])return;setInspection(state,'L3-301',state.rooms['L3-301'].access,$('damage').checked?'no':'yes');$('review-confirm').checked=false;apply()});
$('inspection-room').addEventListener('change',syncInspection);
$('record-inspection').addEventListener('click',()=>{const id=$('inspection-room').value;const changed=setInspection(state,id,$('inspection-access').value,$('inspection-damage').value,$('inspection-source').value);$('inspection-msg').textContent=changed?'Fictional inspection recorded; the readiness plan was recalculated.':'No change to the recorded inspection.';if(changed){$('review-confirm').checked=false;selectedRoom=id;selectedFloor=state.project.rooms.find(x=>x.room===id).floor;apply()}});
$('approve-run').addEventListener('click',()=>{if(reviewRun(state,result.today,$('reviewer').value,$('review-confirm').checked)){renderReview();renderHistory()}else $('review-status').textContent='Assign every planned room, select a reviewer and confirm review of the fictional plan.';});
$('save-local').addEventListener('click',()=>{try{localStorage.setItem(STORAGE_KEY,JSON.stringify(state));$('local-status').textContent='Fictional workspace saved on this browser.'}catch(e){$('local-status').textContent='Browser storage unavailable; use Download JSON.'}});
function restoreSnapshot(next,message){if(!confirmReplace()){ $('local-status').textContent='Restore cancelled. Current board preserved.';return;}state=next;selectedFloor=state.project.rooms[0].floor;selectedRoom=state.project.rooms[0].room;$('project-json').value=JSON.stringify(state.project,null,2);$('review-confirm').checked=false;$('reviewer').value=state.review?.reviewer||'';apply();$('local-status').textContent=message;}
$('restore-local').addEventListener('click',()=>{try{const raw=localStorage.getItem(STORAGE_KEY)||localStorage.getItem(LEGACY_STORAGE_KEY);if(!raw){$('local-status').textContent='No saved fictional board found.';return}restoreSnapshot(cleanSnapshot(JSON.parse(raw)),'Saved fictional workspace restored.')}catch(e){$('local-status').textContent='Could not restore: '+e.message}});
$('open-snapshot').addEventListener('click',()=>$('snapshot-file').click());
$('snapshot-file').addEventListener('change',async()=>{const field=$('snapshot-file'),file=field.files?.[0];if(!file)return;try{if(file.size>1000000)throw Error('Snapshot exceeds 1 MB.');const next=cleanSnapshot(JSON.parse(await file.text()));restoreSnapshot(next,'Portable fictional workspace restored. Browser-saved snapshot is unchanged.')}catch(e){$('local-status').textContent='Could not open snapshot: '+e.message+'. Current board preserved.'}finally{field.value=''}});
$('clear-local').addEventListener('click',()=>{try{localStorage.removeItem(STORAGE_KEY);localStorage.removeItem(LEGACY_STORAGE_KEY);$('local-status').textContent='Saved fictional snapshot cleared. Current board remains open.'}catch(e){$('local-status').textContent='Browser storage unavailable.'}});
$('download-json').addEventListener('click',()=>download(JSON.stringify(state,null,2),'application/json','fitoutfuse-fictional-workspace.json'));
$('template-default').addEventListener('click',()=>setTemplate(defaultProject(),'Harbor Point template loaded into editor. Validate & open to replace the working board.'));
$('template-second').addEventListener('click',()=>setTemplate(secondProject(),'Independent Marshline template loaded into editor. Validate & open to replace the working board.'));
$('template-current').addEventListener('click',()=>setTemplate(state.project,'Current project template copied to editor. Inspection and receiving changes remain in the board snapshot.'));
$('load-project').addEventListener('click',()=>{try{const p=fromJson($('project-json').value);if(!confirmReplace()){$('intake-status').textContent='Cancelled; current working board preserved.';return;}openProject(p,'Validated '+p.rooms.length+' fictional rooms and '+p.stock.length+' stock entries. Saved snapshots are unchanged.');$('project-intake').open=false}catch(e){$('intake-status').textContent='Project rejected: '+e.message+'. Existing working board and saved snapshot were not changed.'}});
setTemplate(state.project,'Default fictional project already open. Edit this template or select a second example.');

$('reset').addEventListener('click',reset);$('export').addEventListener('click',exportPlan);
apply();
