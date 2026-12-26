export const initial = () => ({
  meta:{name:"Rivers of Glass (fictional)",org:"Fictional studio",exhibition:"Rivers of Glass",asOf:"2027-03-01"},
  items:[
   {id:"OBJ-112",kind:"source",title:"Object record",revision:1,hash:"object-v1",print:"no"},
   {id:"LBL-112-EN",kind:"label",title:"English wall label",lang:"en",revision:3,hash:"en-v3",print:"yes"},
   {id:"LBL-112-FR",kind:"translation",title:"French wall label",lang:"fr",revision:2,hash:"fr-v2",print:"yes"},
   {id:"GUIDE-112",kind:"guide",title:"Digital gallery guide",lang:"en",revision:2,hash:"guide-v2",print:"no"},
   {id:"QR-112",kind:"qr",title:"Printed QR marker",revision:1,hash:"qr-v1",target:"GUIDE-112",print:"yes"},
   {id:"PANEL-INTRO",kind:"panel",title:"Introduction panel",lang:"en",revision:1,hash:"panel-v1",print:"yes"}
  ],
  links:[
   {from:"OBJ-112",to:"LBL-112-EN",basedOn:1,basedOnHash:"object-v1"},
   {from:"LBL-112-EN",to:"LBL-112-FR",basedOn:3,basedOnHash:"en-v3"},
   {from:"LBL-112-EN",to:"GUIDE-112",basedOn:3,basedOnHash:"en-v3"}
  ],
  roles:[
   {kind:"source",role:"none"},{kind:"label",role:"curator"},{kind:"label",role:"editor"},
   {kind:"translation",role:"translator"},{kind:"guide",role:"digital"},
   {kind:"qr",role:"digital"},{kind:"panel",role:"editor"}
  ],
  approvals:[
   {id:"LBL-112-EN",revision:3,hash:"en-v3",role:"curator",name:"Fictional curator",date:"2027-02-20",revoked:""},
   {id:"LBL-112-EN",revision:3,hash:"en-v3",role:"editor",name:"Fictional editor",date:"2027-02-20",revoked:""},
   {id:"LBL-112-FR",revision:2,hash:"fr-v2",role:"translator",name:"Fictional translator",date:"2027-02-20",revoked:""},
   {id:"GUIDE-112",revision:2,hash:"guide-v2",role:"digital",name:"Fictional digital reviewer",date:"2027-02-20",revoked:""},
   {id:"QR-112",revision:1,hash:"qr-v1",target:"GUIDE-112",role:"digital",name:"Fictional digital reviewer",date:"2027-02-20",revoked:""},
   {id:"PANEL-INTRO",revision:1,hash:"panel-v1",role:"editor",name:"Fictional editor",date:"2027-02-20",revoked:""}
  ],
  changes:[]
});
export function correct(workspace) {
 if(workspace.changes.length) return false;
 let source=workspace.items.find(x=>x.id==="OBJ-112");
 source.revision=2;source.hash="object-v2";
 workspace.changes.push({id:source.id,revision:2,date:"2027-03-01",summary:"Attribution changed from named maker to workshop."});return true;
}
export function recordFictionalReview(workspace, result, id) {
 const row=result.results.find(x=>x.id===id);
 if(!row||!["update","approval"].includes(row.status)||row.kind==="source"||row.upstream.some(id=>result.results.find(x=>x.id===id)?.status!=="ready"))return false;
 const asset=workspace.items.find(x=>x.id===id);
 if(row.status==="update"){
  asset.revision++;asset.hash=asset.id.toLowerCase()+"-v"+asset.revision;
  for(const link of workspace.links.filter(x=>x.to===id)){const src=workspace.items.find(x=>x.id===link.from);link.basedOn=src.revision;link.basedOnHash=src.hash;}
 }
 for(const role of workspace.roles.filter(x=>x.kind===asset.kind&&x.role!=="none")){
  workspace.approvals.push({id,revision:asset.revision,hash:asset.hash,target:asset.target||"",role:role.role,name:"Simulated "+role.role,date:"2027-03-01",revoked:""});
 }
 return true;
}
const safeCell=x=>{const s=String(x??"");return '"'+(/^[\s\x00-\x1f]*[=+\-@]/.test(s)?"'":"")+s.replaceAll('"','""')+'"'};
export function reportCsv(result) {
 if(!result.ok) return "";
 const affected=new Set(result.impact.flatMap(i=>i.affected.map(a=>a.id)));
 const output=[["Fictional example","Asset ID","Title","Revision","Physical print","Status","Affected by source change","Human action"]];
 for(const r of result.results){output.push(["SIMULATION ONLY",r.id,r.title,r.revision,r.print&&r.kind!=="source"?"YES":"NO",r.status==="ready"?(r.print&&r.kind!=="source"?"Ready for human print release":"Upstream settled"):r.status,affected.has(r.id)?"YES":"NO",r.actions.join("; ")]);}
 return output.map(row=>row.map(safeCell).join(",")).join("\r\n")+"\r\n";
}
