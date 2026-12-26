import { analyze } from './engine.mjs';
import sample from './sample.mjs';
const idPattern=/^[A-Z0-9][A-Z0-9_-]{0,31}$/;
const txt=(v,max=80)=>{if(typeof v!=='string'||v.trim().length>max)throw Error('Text must be at most '+max+' characters.');return v.trim()};
const ident=(v,label)=>{const t=txt(v,32).toUpperCase();if(!idPattern.test(t))throw Error(label+' must contain 1–32 letters, numbers, hyphens or underscores, starting with a letter/number.');return t};
const optNum=(v,label,max=24)=>{if(v===''||v===null||v===undefined)return '';if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>max)throw Error(label+' must be a valid number or blank.');return v};
const whole=(v,label,max=100000)=>{if(!Number.isInteger(v)||v<0||v>max)throw Error(label+' must be a whole number between 0 and '+max+'.');return v};
const tri=(v,label)=>{if(!['yes','no',''].includes(v))throw Error(label+' must be yes, no or blank.');return v};
function arr(v,label,max,min=0){if(!Array.isArray(v)||v.length<min||v.length>max)throw Error(label+' must have '+min+'–'+max+' entries.');return v}
function rec(v,label){if(!v||typeof v!=='object'||Array.isArray(v))throw Error(label+' must be an object.');return v}
function optional(v,max=80){return v===undefined||v===null?'':txt(v,max)}
export function sanitizeProject(input){
 const p=rec(input,'Project');if(p.fictional!==true)throw Error('Set "fictional": true. This preview must only contain invented data.');
 const m=rec(p.meta,'Project meta');
 const name=txt(m.name,90);if(!name)throw Error('Project name is required.');
 const date=txt(m.date,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Use a project date in YYYY-MM-DD.');
 const cleaned={fictional:true,meta:{name,company:optional(m.company,80),job:ident(m.job,'Job ID'),date,crewHours:whole(m.crewHours,'Crew capacity',24)},rooms:[],kits:[],stock:[],deps:[]};
 if(cleaned.meta.crewHours<1)throw Error('Crew capacity must be at least 1 hour.');
 const rooms=arr(p.rooms,'Rooms',40,1);
 for(let i=0;i<rooms.length;i++){const r=rec(rooms[i],'Room');const row='Room '+(i+1);
  const room=ident(r.room,row+' ID'),floor=ident(r.floor,row+' floor'),name=txt(r.name,70);if(!name)throw Error(row+' name is required.');
  if(!['open','complete'].includes(r.status))throw Error(row+' status must be open or complete.');
  const priority=r.priority===''||r.priority==null?'':whole(r.priority,row+' priority',1000);
  const hours=optNum(r.hours,row+' hours',24);if(hours===0)throw Error(row+' hours must be positive or blank.');
  cleaned.rooms.push({room,name,floor,status:r.status,priority,hours,access:tri(r.access,row+' access'),damage:tri(r.damage,row+' damage'),note:optional(r.note,160)});
 }
 for(const k0 of arr(p.kits,'Kit requirements',250)){const k=rec(k0,'Kit requirement');const qty=whole(k.qty,'Kit quantity');if(qty<1)throw Error('Kit quantity must be at least one.');cleaned.kits.push({room:ident(k.room,'Kit room'),sku:ident(k.sku,'Kit part'),desc:optional(k.desc,80),qty})}
 for(const s0 of arr(p.stock,'Stock',120)){const s=rec(s0,'Stock row'),onHand=whole(s.onHand,'Usable stock count');if(s.usable!==undefined&&s.usable!=='yes'&&s.usable!=='no')throw Error('Stock usability must be yes or no.');if(s.usable==='no'&&onHand>0)throw Error('Unavailable stock cannot be counted as usable.');cleaned.stock.push({sku:ident(s.sku,'Stock ID'),desc:optional(s.desc,80),onHand,location:optional(s.location,80),usable:'yes'})}
 for(const d0 of arr(p.deps??[],'Dependencies',160)){const d=rec(d0,'Dependency');cleaned.deps.push({room:ident(d.room,'Dependent room'),after:ident(d.after,'Predecessor room'),reason:optional(d.reason,120)})}
 const result=analyze(cleaned);
 if(!result.ok)throw Error(result.errors.slice(0,6).map(x=>x.where+': '+x.msg).join(' | '));
 return cleaned;
}
export const defaultProject=()=>sanitizeProject({...structuredClone(sample),fictional:true});
export const secondProject=()=>sanitizeProject({
 fictional:true,meta:{name:'Marshline Studio retrofit (fictional)',company:'Sample Interiors',job:'MS-207',date:'2027-02-02',crewHours:8},
 rooms:[
 {room:'S-101',name:'Studio stations',floor:'G',status:'open',priority:1,hours:3,access:'yes',damage:'no',note:'Invented project scope'},
 {room:'S-102',name:'Meeting room',floor:'G',status:'open',priority:2,hours:4,access:'yes',damage:'no',note:''},
 {room:'UP-230',name:'Presentation suite',floor:'M',status:'open',priority:3,hours:2,access:'no',damage:'no',note:'Sample access blocker'},
 {room:'UP-231',name:'Quiet corner',floor:'M',status:'open',priority:4,hours:2,access:'yes',damage:'no',note:''}],
 kits:[{room:'S-101',sku:'BENCH-72',qty:4},{room:'S-101',sku:'BOLT-8',qty:8},{room:'S-102',sku:'BENCH-72',qty:3},{room:'S-102',sku:'BOLT-8',qty:8},{room:'UP-230',sku:'SCREEN-10',qty:2},{room:'UP-231',sku:'SCREEN-10',qty:1}],
 stock:[{sku:'BENCH-72',desc:'Bench kit',onHand:6,location:'Stage A',usable:'yes'},{sku:'BOLT-8',desc:'Connector bolts',onHand:16,location:'Parts cage',usable:'yes'},{sku:'SCREEN-10',desc:'Divider panels',onHand:3,location:'Stage B',usable:'yes'}],
 deps:[{room:'UP-231',after:'UP-230',reason:'Sample same-room sequence'}]});
export function fromJson(text){if(typeof text!=='string'||text.length>180000)throw Error('Fictional template must be JSON under 180 KB.');let p;try{p=JSON.parse(text)}catch{throw Error('Invalid JSON. Check commas, quotation marks and brackets.')}return sanitizeProject(p)}
