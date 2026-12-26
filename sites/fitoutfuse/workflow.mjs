import {defaultProject,sanitizeProject} from './project-intake.mjs';
export const STORAGE_KEY='fitoutfuse-fictional-preview-v3';
export const LEGACY_STORAGE_KEY='fitoutfuse-fictional-preview-v2';
export const CREWS=['Crew A (sample)','Crew B (sample)','Crew C (sample)'];
export const REVIEWERS=['Project manager (sample)','Field supervisor (sample)'];
export const SOURCES=['Site lead (sample)','Receiving lead (sample)','Project manager (sample)','Dispatch planner (sample)'];
const text=v=>typeof v==='string';
const whole=v=>Number.isInteger(v)&&v>=0&&v<=100000;
export function makeState(project=defaultProject()){
 const p=sanitizeProject(project);
 return {version:3,fixture:p.meta.job+'-FICTIONAL',project:p,hours:p.meta.crewHours,stock:Object.fromEntries(p.stock.map(x=>[x.sku,x.onHand])),rooms:Object.fromEntries(p.rooms.map(x=>[x.room,{access:x.access,damage:x.damage}])),crew:{},history:[],review:null};
}
export function signature(s,planned){
 return JSON.stringify({project:s.project,hours:s.hours,stock:s.stock,rooms:s.rooms,planned,crew:planned.map(id=>s.crew[id]||'')});
}
export function workspace(s){
 const cloned=structuredClone(s.project);cloned.meta.crewHours=s.hours;
 cloned.stock.forEach(x=>{x.onHand=s.stock[x.sku];x.usable='yes'});
 cloned.rooms.forEach(x=>Object.assign(x,s.rooms[x.room]));
 return cloned;
}
function log(s,kind,subject,before,after,by){
 if(before===after)return false;
 s.review=null;
 const seq=(s.history.at(-1)?.entry||0)+1;
 s.history.push({entry:seq,kind,subject,before,after,by});if(s.history.length>100)s.history.shift();
 return true;
}
export function setHours(s,h){
 if(!Number.isInteger(h)||h<1||h>24)return false;
 const changed=log(s,'Capacity','Crew hours',String(s.hours),String(h),'Dispatch planner (sample)');s.hours=h;return changed
}
export function setStock(s,sku,count){
 if(!(sku in s.stock)||!whole(count))return false;
 const changed=log(s,'Receiving',sku,String(s.stock[sku]),String(count),'Receiving lead (sample)');s.stock[sku]=count;return changed
}
export function setInspection(s,room,access,damage,by='Site lead (sample)'){
 if(!(room in s.rooms)||!['yes','no',''].includes(access)||!['yes','no',''].includes(damage)||!SOURCES.includes(by))return false;
 const r=s.rooms[room];let changed=false;
 changed=log(s,'Inspection',room+' access',r.access||'unknown',access||'unknown',by)||changed;
 changed=log(s,'Inspection',room+' damage',r.damage||'unknown',damage||'unknown',by)||changed;
 r.access=access;r.damage=damage;return changed
}
export function setCrew(s,room,crew,planned){
 if(!planned.includes(room)||!['',...CREWS].includes(crew))return false;
 const changed=log(s,'Assignment',room,s.crew[room]||'Unassigned',crew||'Unassigned','Dispatch planner (sample)');
 if(crew)s.crew[room]=crew;else delete s.crew[room];return changed
}
export function reviewRun(s,planned,reviewer,confirmed){
 if(!planned.length||!confirmed||!REVIEWERS.includes(reviewer)||planned.some(r=>!CREWS.includes(s.crew[r])))return false;
 s.review={reviewer,signature:signature(s,planned),entry:(s.history.at(-1)?.entry||0)+1};
 s.history.push({entry:s.review.entry,kind:'Review',subject:'Fictional run sheet',before:'Draft',after:'Reviewed',by:reviewer});
 if(s.history.length>100)s.history.shift();return true
}
export const validReview=(s,planned)=>!!s.review&&REVIEWERS.includes(s.review.reviewer)&&s.review.signature===signature(s,planned);
export function cleanSnapshot(raw){
 if(!raw||![2,3].includes(raw.version)||!Number.isInteger(raw.hours)||raw.hours<1||raw.hours>24)throw Error('Saved preview has an unknown format or invalid crew capacity.');
 const legacy=raw.version===2;
 const s=makeState(legacy?defaultProject():sanitizeProject(raw.project));
 if(raw.fixture!==s.fixture)throw Error('Saved job identity does not match project.');
 s.hours=raw.hours;
 for(const sku of Object.keys(s.stock)){if(!whole(raw.stock?.[sku]))throw Error('Saved stock count is invalid.');s.stock[sku]=raw.stock[sku]}
 for(const room of Object.keys(s.rooms)){const r=raw.rooms?.[room];if(!r||!['yes','no',''].includes(r.access)||!['yes','no',''].includes(r.damage))throw Error('Saved inspection state is invalid.');s.rooms[room]={access:r.access,damage:r.damage};const c=raw.crew?.[room];if(c&&!CREWS.includes(c))throw Error('Saved sample crew assignment is invalid.');if(c)s.crew[room]=c}
 const history=raw.history;if(!Array.isArray(history)||history.length>100)throw Error('Saved history is invalid.');
 let previous=0;const knownSubjects=new Set(['Crew hours','Fictional run sheet',...Object.keys(s.stock),...Object.keys(s.rooms).flatMap(id=>[id,id+' access',id+' damage'])]);
 for(const h of history){if(!h||!Number.isInteger(h.entry)||h.entry<=previous||!['Capacity','Receiving','Inspection','Assignment','Review'].includes(h.kind)||!knownSubjects.has(h.subject)||![...SOURCES,...REVIEWERS].includes(h.by)||![h.before,h.after].every(v=>text(v)&&v.length<=45))throw Error('Saved change log is invalid.');previous=h.entry;s.history.push({entry:h.entry,kind:h.kind,subject:h.subject,before:h.before,after:h.after,by:h.by})}
 if(raw.review&&!legacy){if(!REVIEWERS.includes(raw.review.reviewer)||!text(raw.review.signature)||raw.review.signature.length>250000||!Number.isInteger(raw.review.entry)||!s.history.some(h=>h.entry===raw.review.entry&&h.kind==='Review'&&h.by===raw.review.reviewer&&h.after==='Reviewed'))throw Error('Saved review is invalid.');s.review={reviewer:raw.review.reviewer,signature:raw.review.signature,entry:raw.review.entry}}
 return s
}
