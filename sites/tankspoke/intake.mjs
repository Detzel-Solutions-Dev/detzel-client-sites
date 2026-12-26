import {analyze,isDate,daysBetween} from "./engine.mjs";
export const SECTIONS={
 meta:{label:"Project details",fields:[["name","Review name","text"],["company","Fictional organization","text"],["asOf","Review date","date"],["tolerance","Amount tolerance ($)","number"],["idleDays","Idle threshold (days)","number"],["startAtZero","Assume zero opening only if known","select","no|yes"]]},
 vendors:{label:"Suppliers & billing terms",fields:[["vendor","Supplier name","text"],["method","Rental method","select","daily|end|peak"],["allowance","Free cylinders (end or peak only)","number"],["peakBasis","Peak counting point","select","|closing|intraday"]]},
 rates:{label:"Gas rental rates",fields:[["vendor","Supplier name","text"],["gas","Gas / size code","text"],["rate","Charge per billable unit ($)","number"]]},
 accounts:{label:"Accounts & sites",fields:[["vendor","Supplier name","text"],["account","Account number","text"],["site","Site names (semicolon separates)","text"],["aliases","Account aliases (semicolon separates)","text"]]},
 opening:{label:"Opening balances",fields:[["vendor","Supplier name","text"],["account","Account number","text"],["gas","Gas / size code","text"],["date","Opening count date","date"],["qty","Cylinder count","number"],["site","Site name","text"]]},
 events:{label:"Delivery / return records",fields:[["id","Movement reference","text"],["date","Confirmed movement date (blank means unknown)","date"],["vendor","Supplier name","text"],["account","Account number","text"],["gas","Gas / size code","text"],["type","Movement type","select","delivery|return|transfer|transfer in|transfer out"],["qty","Quantity","number"],["site","Site name","text"],["toSite","Destination (transfer only)","text"],["serial","Serial (optional)","text"],["doc","Source document reference","text"],["sequence","Order within same day (optional)","number"]]},
 invoices:{label:"Invoice rental lines",fields:[["invoice","Invoice number","text"],["vendor","Supplier name","text"],["account","Account number","text"],["gas","Gas / size code","text"],["from","Rental period start","date"],["to","Rental period end","date"],["billedQty","Billable units (optional)","number"],["billed","Billed rental amount ($)","number"]]}
};
export const TEMPLATE={
 meta:{name:"February rental review",company:"Fictional River Works",asOf:"2027-02-28",tolerance:0,idleDays:30,startAtZero:"no"},
 vendors:[{vendor:"Example Supplier",method:"end",allowance:0,peakBasis:""}],
 rates:[{vendor:"Example Supplier",gas:"HELIUM 250",rate:15}],
 accounts:[{vendor:"Example Supplier",account:"EX-204",site:"West",aliases:""}],
 opening:[{vendor:"Example Supplier",account:"EX-204",gas:"HELIUM 250",date:"2027-02-01",qty:5,site:"West"}],
 events:[{id:"RET-09",date:"2027-02-20",vendor:"Example Supplier",account:"EX-204",gas:"HELIUM 250",type:"return",qty:1,site:"West",doc:"Fictional return record",sequence:1}],
 invoices:[{invoice:"EX-900",vendor:"Example Supplier",account:"EX-204",gas:"HELIUM 250",from:"2027-02-01",to:"2027-02-28",billedQty:5,billed:75}]
};
const plain=x=>x&&typeof x==="object"&&!Array.isArray(x);
const limited=(v,field,optional=false)=>{if(v==null&&optional)return "";if(typeof v!=="string"&&typeof v!=="number"&&typeof v!=="boolean")throw Error(field+": enter a simple value.");const s=String(v).trim();if(s.length>120||/[|\u0000-\u001f]/.test(s)||(!optional&&!s))throw Error(field+": missing or invalid value.");return s};
export function validateWorkspace(raw){
 if(!plain(raw)||!plain(raw.meta))throw Error("A workspace needs project details and the six data sections.");
 const w={};for(const [k,{fields}] of Object.entries(SECTIONS)){
  let rows=k==="meta"?[raw.meta]:raw[k];if(!Array.isArray(rows)||rows.length>300||rows.some(x=>!plain(x)))throw Error(SECTIONS[k].label+": invalid row list (maximum 300).");
  const clean=rows.map((row,i)=>Object.fromEntries(fields.map(([name,title])=>[name,limited(row[name],SECTIONS[k].label+" row "+(i+1)+" / "+title,true)])));
  w[k]=k==="meta"?clean[0]:clean;
 }
 if(!w.invoices.length||!w.vendors.length||!w.rates.length||!w.accounts.length)throw Error("Enter at least one supplier, gas rate, account and invoice line.");
 if(!w.meta.name||!w.meta.company||!isDate(w.meta.asOf))throw Error("Project details need a name, fictional organization and review date.");
 if(!["yes","no","true","false","1","0",""].includes(w.meta.startAtZero.toLowerCase()))throw Error("Choose whether zero opening is known.");
 const names=new Map(w.vendors.map(v=>[v.vendor.toLowerCase(),v.vendor]));
 const findVendor=v=>names.get(v.toLowerCase())||v;
 for(const k of ["rates","accounts","opening","events","invoices"])for(const r of w[k]){r.vendor=findVendor(r.vendor);if("gas" in r)r.gas=r.gas.toUpperCase();if("account" in r)r.account=r.account.toUpperCase()}
 const alias=new Map();for(const a of w.accounts){for(const s of [a.account,...a.aliases.split(";").map(v=>v.trim().toUpperCase())].filter(Boolean)){const k=a.vendor+"|"+s;if(alias.has(k)&&alias.get(k)!==a.account)throw Error("Account alias is ambiguous: "+s);alias.set(k,a.account)}}
 for(const k of ["opening","events","invoices"])for(const r of w[k])r.account=alias.get(r.vendor+"|"+r.account)||r.account;
 for(const v of w.vendors)if(v.method.toLowerCase()==="daily"&&v.allowance&&Number(v.allowance)!==0)throw Error("Daily supplier "+v.vendor+": free allowances are not supported for daily billing. Use zero or review manually.");
 for(const inv of w.invoices)if(!isDate(inv.from)||!isDate(inv.to)||inv.to>w.meta.asOf||inv.from>inv.to||daysBetween(inv.from,inv.to)>730)throw Error("Invoice "+inv.invoice+": choose a valid period within the review date and 730 days.");
 const r=analyze(w);if(!r.ok)throw Error(r.errors.map(x=>x.where+": "+x.msg).slice(0,8).join(" • "));
 return w;
}
