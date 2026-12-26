import {analyze,isDate} from "./engine.mjs";
export const VERSION="ExhibitThread-project-v1";
const str=(x,n=180)=>typeof x==="string"&&x.trim()===x&&x.length>0&&x.length<=n;
const id=x=>str(x,40)&&/^[A-Z0-9][A-Z0-9._:-]*$/.test(x);
const kind=x=>str(x,32)&&/^[a-z][a-z0-9_-]*$/.test(x);
const revision=x=>Number.isInteger(x)&&x>=1&&x<=999999;
const clone=x=>JSON.parse(JSON.stringify(x));
const object=x=>x&&typeof x==="object"&&!Array.isArray(x);
const exact=(x,keys)=>object(x)&&Object.keys(x).length===keys.length&&Object.keys(x).every(k=>keys.includes(k));
const arrays={items:300,links:1200,roles:100,approvals:1800,changes:1000,packages:500,history:3000};
const checkList=x=>x.print==="yes"?["Content and artwork proof reviewed","Dimensions, substrate and bleed manually checked","Final filename and release instructions verified"]:["Content and layout manually reviewed","Digital destination / accessibility reviewed","Current revision and filename verified"];
export {checkList};
export function blank(){return {format:VERSION,meta:{name:"Untitled local project",org:"Fictional studio",exhibition:"Sample exhibit",asOf:"2027-03-01"},items:[{id:"SOURCE-01",kind:"source",title:"Primary copy record",lang:"en",revision:1,hash:"copy-r1",file:"source-r1.txt",print:"no",target:""},{id:"PROOF-01",kind:"panel",title:"Sample panel",lang:"en",revision:1,hash:"panel-r1",file:"panel-r1.pdf",print:"yes",target:""}],links:[{from:"SOURCE-01",to:"PROOF-01",label:"Panel uses primary copy",basedOn:0,basedOnHash:"",targetRevision:0,targetHash:"",reviewer:""}],roles:[{kind:"source",role:"none"},{kind:"panel",role:"editor"}],approvals:[],changes:[],packages:[],history:[]}}
export function secondExample(){let p=blank();p.meta={name:"North Station wayfinding (fictional)",org:"Fictional transit graphics studio",exhibition:"North Station",asOf:"2027-03-01"};p.items=[{id:"ROUTE-A",kind:"source",title:"Route instructions",revision:1,hash:"route-one",file:"route-v1.txt",print:"no",lang:"en",target:""},{id:"SIGN-B",kind:"sign",title:"Concourse direction sign",revision:2,hash:"sign-two",file:"concourse-r2.pdf",print:"yes",lang:"en",target:""},{id:"SCREEN-C",kind:"screen",title:"Platform display",revision:5,hash:"screen-five",file:"screen-v5.html",print:"no",lang:"en",target:""},{id:"MAP-D",kind:"map",title:"Station map",revision:3,hash:"map-three",file:"map-r3.pdf",print:"yes",lang:"en",target:""}];p.links=[{from:"ROUTE-A",to:"SIGN-B",label:"Sign derives route instructions",basedOn:1,basedOnHash:"route-one",targetRevision:2,targetHash:"sign-two",reviewer:"Fictional QA"},{from:"ROUTE-A",to:"SCREEN-C",label:"Screen derives route instructions",basedOn:1,basedOnHash:"route-one",targetRevision:5,targetHash:"screen-five",reviewer:"Fictional QA"},{from:"SIGN-B",to:"MAP-D",label:"Map reflects sign directions",basedOn:2,basedOnHash:"sign-two",targetRevision:3,targetHash:"map-three",reviewer:"Fictional QA"}];p.roles=[{kind:"source",role:"none"},{kind:"sign",role:"editor"},{kind:"screen",role:"digital"},{kind:"map",role:"designer"}];return p}
export function readProject(raw){
 if(typeof raw!=="string"||raw.length>1000000)return {ok:false,errors:["Invalid or oversized JSON (maximum 1 MB)."]};
 let p;try{p=JSON.parse(raw)}catch{return {ok:false,errors:["JSON could not be parsed."]}}
 const errors=[],add=s=>errors.push(s);
 if(!exact(p,["format","meta",...Object.keys(arrays)])||p.format!==VERSION)return {ok:false,errors:["Use the ExhibitThread project v1 template and exact top-level fields."]};
 if(!exact(p.meta,["name","org","exhibition","asOf"])||!str(p.meta.name)||!str(p.meta.org)||!str(p.meta.exhibition)||!isDate(p.meta.asOf))add("Invalid project metadata or review date.");
 for(const [k,max] of Object.entries(arrays))if(!Array.isArray(p[k])||p[k].length>max)add(k+": array required; maximum "+max+" rows.");
 if(errors.length)return {ok:false,errors};
 const ids=new Map();for(const [i,x] of p.items.entries()){if(!exact(x,["id","kind","title","lang","revision","hash","file","print","target"])||!id(x.id)||!kind(x.kind)||!str(x.title)||!str(x.lang,15)||!revision(x.revision)||!str(x.hash,120)||!str(x.file,200)||!["yes","no"].includes(x.print)||!(x.target===""||id(x.target))||(x.kind==="source"&&x.print!=="no")){add("Invalid item row "+(i+1)+".");continue}if(ids.has(x.id))add("Duplicate asset "+x.id);ids.set(x.id,x)}
 if(!p.items.length)add("At least one asset required.");
 for(const x of ids.values())if(x.kind==="qr"&&(!ids.has(x.target)||x.target===x.id))add("Invalid QR target "+x.id);
 for(const [i,l] of p.links.entries()){if(!exact(l,["from","to","label","basedOn","basedOnHash","targetRevision","targetHash","reviewer"])||!ids.has(l.from)||!ids.has(l.to)||l.from===l.to||!str(l.label)||!((l.basedOn===0&&l.basedOnHash===""&&l.targetRevision===0&&l.targetHash===""&&l.reviewer==="")||(revision(l.basedOn)&&l.basedOn<=ids.get(l.from).revision&&str(l.basedOnHash,120)&&revision(l.targetRevision)&&l.targetRevision<=ids.get(l.to).revision&&str(l.targetHash,120)&&str(l.reviewer))))add("Invalid link row "+(i+1))}
 for(const [i,x] of p.roles.entries())if(!exact(x,["kind","role"])||!kind(x.kind)||!kind(x.role))add("Invalid role row "+(i+1));
 for(const x of ids.values())if(!p.roles.some(y=>object(y)&&y.kind===x.kind))add("No roles for kind "+x.kind);
 for(const [i,x] of p.approvals.entries())if(!exact(x,["id","revision","hash","target","role","name","date","revoked"])||!ids.has(x.id)||!revision(x.revision)||x.revision>ids.get(x.id).revision||!str(x.hash,120)||!(x.target===""||id(x.target))||!kind(x.role)||!str(x.name)||!isDate(x.date)||x.date>p.meta.asOf||!(x.revoked===""||x.revoked==="yes"||x.revoked==="no"||isDate(x.revoked)))add("Invalid approval row "+(i+1));
 for(const [i,x] of p.changes.entries())if(!exact(x,["id","revision","date","summary"])||!ids.has(x.id)||!revision(x.revision)||x.revision>ids.get(x.id).revision||!isDate(x.date)||x.date>p.meta.asOf||!str(x.summary,300))add("Invalid change row "+(i+1));
 const packs=new Set();for(const [i,x] of p.packages.entries()){if(!exact(x,["id","revision","hash","reviewer","checks","dependencies"])||!ids.has(x.id)||!revision(x.revision)||x.revision>ids.get(x.id).revision||!str(x.hash,120)||!str(x.reviewer)||!Array.isArray(x.checks)||JSON.stringify(x.checks)!==JSON.stringify(checkList(ids.get(x.id)))||!str(x.dependencies,60000))add("Invalid package row "+(i+1));if(object(x)&&packs.has(x.id))add("Duplicate package "+x.id);if(object(x))packs.add(x.id)}
 for(const [i,x] of p.history.entries())if(!exact(x,["type","asset","date","reviewer","note"])||!str(x.type,40)||!ids.has(x.asset)||!isDate(x.date)||x.date>p.meta.asOf||!str(x.reviewer)||!str(x.note,500))add("Invalid history row "+(i+1));
 if(errors.length)return {ok:false,errors};
 const r=rawAnalysis(p);if(!r.ok)return {ok:false,errors:r.errors.map(x=>x.where+": "+x.msg)};
 return {ok:true,project:p};
}
// The prior deterministic engine needs a positive reviewed rev. Represent unreviewed links only in a temporary analysis copy as an unmistakably stale fingerprint; metadata is never changed.
function rawAnalysis(p){const adapted={...p,links:p.links.map(l=>l.basedOn===0?{...l,basedOn:1,basedOnHash:"[UNREVIEWED]"}:l)};return analyze(adapted)}
const depSnapshot=(p,r)=>JSON.stringify(r.upstream.map(x=>p.items.find(a=>a.id===x)).filter(Boolean).map(x=>[x.id,x.revision,x.hash]).sort((a,b)=>a[0].localeCompare(b[0])));
export function evaluateProject(p){
 const a=rawAnalysis(p);if(!a.ok)return a;
 const rows=a.results.map(r=>{const x=p.items.find(i=>i.id===r.id);const staleTarget=p.links.filter(l=>l.to===r.id&&(l.basedOn===0||l.targetRevision!==x.revision||l.targetHash!==x.hash));const recorded=p.packages.find(y=>y.id===r.id);
 const packageReady=x.kind==="source"||(recorded?.revision===x.revision&&recorded.hash===x.hash&&recorded.dependencies===depSnapshot(p,r)&&JSON.stringify(recorded.checks)===JSON.stringify(checkList(x)));
 const effective=r.status!=="ready"?r.status:staleTarget.length?"update":packageReady?"ready":"package";
 return {...r,file:x.file,hash:x.hash,packageReady,staleTarget:staleTarget.map(l=>l.from),effective,holdReason:staleTarget.length?"Link review is missing or does not name this exact target proof revision.":""}});
 // Propagate any hold, including proof-package hold, across the full declared graph.
 for(let i=0;i<rows.length;i++){let changed=false;for(const row of rows)if(["ready","package"].includes(row.effective)&&row.upstream.some(id=>rows.find(x=>x.id===id)?.effective!=="ready")){row.effective="waiting";row.holdReason="An upstream recorded approval or package remains unsettled.";changed=true;}if(!changed)break}
 const physical=rows.filter(x=>x.print&&x.kind!=="source");
 return {...a,rows,release:physical.filter(x=>x.effective==="ready"),hold:physical.filter(x=>x.effective!=="ready")};
}
const hist=(p,type,asset,reviewer,note)=>p.history.push({type,asset,date:p.meta.asOf,reviewer,note});
export function recordRevision(p,asset,hash,file,reviewer,summary){
 const x=p.items.find(i=>i.id===asset);if(p.history.length>=arrays.history||p.changes.length>=arrays.changes||!x||x.revision===999999||!str(hash,120)||hash===x.hash||!str(file,200)||!str(reviewer)||!str(summary,300))return false;
 x.revision++;x.hash=hash;x.file=file;p.changes.push({id:asset,revision:x.revision,date:p.meta.asOf,summary});
 hist(p,"revision",asset,reviewer,"Recorded metadata for r"+x.revision+": "+summary);return true
}
export function recordLink(p,from,to,reviewer){
 const l=p.links.find(x=>x.from===from&&x.to===to),source=p.items.find(x=>x.id===from),target=p.items.find(x=>x.id===to),a=evaluateProject(p);
 if(p.history.length>=arrays.history||!l||!source||!target||!str(reviewer)||a.rows?.find(x=>x.id===from)?.effective!=="ready")return false;
 // A changed source cannot silently bless an unchanged target proof. A new target revision must already be recorded.
 if(l.basedOn!==0&&(l.basedOn!==source.revision||l.basedOnHash!==source.hash)&&l.targetRevision===target.revision&&l.targetHash===target.hash)return false;
 if(l.basedOn===source.revision&&l.basedOnHash===source.hash&&l.targetRevision===target.revision&&l.targetHash===target.hash)return false;
 Object.assign(l,{basedOn:source.revision,basedOnHash:source.hash,targetRevision:target.revision,targetHash:target.hash,reviewer});hist(p,"link-check",to,reviewer,"Compared "+from+" r"+source.revision+" to "+to+" r"+target.revision+".");return true
}
export function recordApproval(p,asset,role,reviewer){
 const row=evaluateProject(p).rows?.find(x=>x.id===asset),x=p.items.find(i=>i.id===asset);
 if(p.history.length>=arrays.history||p.approvals.length>=arrays.approvals||!row||!x||!str(reviewer)||!p.roles.some(a=>a.kind===x.kind&&a.role===role&&role!=="none")||row.upstream.some(id=>evaluateProject(p).rows.find(y=>y.id===id)?.effective!=="ready")||row.staleTarget.length||row.checks.some(c=>["update","blocked","waiting"].includes(c.status)))return false;
 const newest=p.approvals.filter(a=>a.id===asset&&a.role===role&&a.revision===x.revision).at(-1);
 if(newest&&newest.hash===x.hash&&!newest.revoked)return false;
 p.approvals.push({id:asset,revision:x.revision,hash:x.hash,target:x.target,role,name:reviewer,date:p.meta.asOf,revoked:""});hist(p,"approval",asset,reviewer,"Recorded "+role+" approval r"+x.revision+".");return true
}
export function recordPackage(p,asset,reviewer,checks){
 const result=evaluateProject(p),row=result.rows?.find(x=>x.id===asset),x=p.items.find(i=>i.id===asset);
 if(p.history.length>=arrays.history||(!p.packages.some(y=>y.id===asset)&&p.packages.length>=arrays.packages)||!row||!x||x.kind==="source"||!str(reviewer)||row.effective!=="package"||!Array.isArray(checks)||JSON.stringify(checks)!==JSON.stringify(checkList(x)))return false;
 p.packages=p.packages.filter(y=>y.id!==asset);p.packages.push({id:asset,revision:x.revision,hash:x.hash,reviewer,checks,dependencies:depSnapshot(p,row)});
 hist(p,"package-check",asset,reviewer,"Recorded release checklist for exact proof r"+x.revision+".");return true
}
const cell=x=>{const s=String(x??"");return '"'+(/^[\s\x00-\x1f]*[=+\-@]/.test(s)?"'":"")+s.replaceAll('"','""')+'"'};
export function projectCsv(p){
 const a=evaluateProject(p);let rows=[["Project","Asset","File metadata","Revision","Print","Recorded disposition","Approval names","Package reviewer","Hold explanation"]];
 for(const r of a.rows){const pack=p.packages.find(x=>x.id===r.id&&r.packageReady);rows.push([p.meta.name,r.id,r.file,r.revision,r.print?"YES":"NO",r.effective,p.approvals.filter(x=>x.id===r.id&&x.revision===r.revision&&!x.revoked).map(x=>x.role+": "+x.name).join("; "),pack?.reviewer||"",[r.holdReason,...r.actions].filter(Boolean).join("; ")])}
 return rows.map(row=>row.map(cell).join(",")).join("\r\n")+"\r\n"
}
export const serialize=p=>JSON.stringify(p,null,2);
