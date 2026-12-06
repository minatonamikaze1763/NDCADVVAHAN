/* Shared desktop and Android WebView business accounts workspace. */
(function(){
"use strict";
const labels={sale:"Sales invoices",purchase:"Purchases",expense:"Expenses",receipt:"Customer receipts",supplierPayment:"Supplier payments",opening:"Opening balances",capitalIn:"Owner capital in",capitalOut:"Owner drawings",investorIn:"Investor / loan funds in",investorOut:"Investor / loan funds out",transfer:"Bank transfers",asset:"Assets",refund:"Cash refunds",creditNote:"Sales credit notes",taxPayment:"Government payments",subscription:"Subscriptions / renewals",compliance:"Compliance records",settings:"GST settings"};
const accounts=["Cash","Bank","UPI","Razorpay","Slice Atom","Other"];
const invoiceTypes=["sale","purchase","expense","asset","creditNote"];
const cashIn=["opening","receipt","capitalIn","investorIn"],cashOut=["supplierPayment","capitalOut","investorOut","refund","taxPayment"];
const money=n=>(n/100).toLocaleString("en-IN",{style:"currency",currency:"INR"});
const total=r=>r.amount+r.cgst+r.sgst+r.igst;
const today=()=>{const p=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const v=Object.fromEntries(p.map(x=>[x.type,x.value]));return v.year+"-"+v.month+"-"+v.day;};
const date=(y,m,d)=>new Date(Date.UTC(y,m-1,d)).toISOString().slice(0,10);
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n;};
function summarize(rows,month,registrationDate){
 const live=rows.filter(r=>!r.voidedAt),selected=live.filter(r=>r.date.slice(0,7)===month),bal=Object.fromEntries(accounts.map(a=>[a,0]));
 const inc=(r,n,a=r.account)=>{if(Object.hasOwn(bal,a))bal[a]+=n;};
 for(const r of live.filter(r=>r.date.slice(0,7)<=month)){
   if(cashIn.includes(r.type))inc(r,r.amount);
   else if(cashOut.includes(r.type))inc(r,-r.amount);
   else if(r.type==="transfer"){inc(r,-r.amount);inc(r,r.amount,r.toAccount);}
   else if(r.type==="sale")inc(r,r.paid);
   else if(["expense","purchase","asset"].includes(r.type))inc(r,-r.paid);
 }
 const sum=(types,key="amount",list=selected)=>list.filter(r=>types.includes(r.type)).reduce((a,r)=>a+r[key],0);
 const taxRows=registrationDate?selected.filter(r=>r.date>=registrationDate):[];
 const heads=["cgst","sgst","igst"].map(key=>({key,output:sum(["sale"],key,taxRows)-sum(["creditNote"],key,taxRows),itc:sum(["purchase","expense","asset"],key,taxRows.filter(r=>r.itcStatus==="matched"))}));
 const sales=sum(["sale"])-sum(["creditNote"]), costs=selected.filter(r=>["purchase","expense"].includes(r.type)).reduce((a,r)=>a+r.amount+(r.itcStatus==="matched"?0:r.cgst+r.sgst+r.igst),0);
 const outstanding=live.filter(r=>r.date.slice(0,7)<=month&&["sale","purchase","expense","asset"].includes(r.type)).map(r=>{
   const type=r.type==="sale"?"receipt":"supplierPayment";
   const linked=live.filter(x=>x.reference&&r.reference&&x.reference===r.reference&&x.party===r.party&&x.date.slice(0,7)<=month);
   const paid=r.paid+linked.filter(x=>x.type===type).reduce((a,x)=>a+x.amount,0)-(r.type==="sale"?linked.filter(x=>x.type==="refund").reduce((a,x)=>a+x.amount,0):0);
   const credits=r.type==="sale"?linked.filter(x=>x.type==="creditNote").reduce((a,x)=>a+total(x),0):0;
   return {row:r,due:total(r)-paid-credits};
 }).filter(x=>x.due!==0);
 return {bal,sales,costs,heads,outstanding,selected};
}
const checklist=["Verify GST effective registration date","Confirm filing frequency","Validate bank account on GST portal","Display GST certificate at business premises","Display GSTIN on business name board","Configure tax invoices","Update supplier GSTIN details","Separate GST collections","Reconcile pre-registration transactions","Document investor / loan arrangement","Review professional tax applicability","Maintain accounting and GST registers"];
function tasks(month,settings){
 const [y,m]=month.split("-").map(Number), next=(d)=>date(y,m+1,d), at=(d)=>date(y,m,d);
 const result=[["Close previous month",at(1)],["Reconcile statements",at(5)],["Prepare GST sales data",at(8)],["Review GSTR-2B / ITC",at(15)],["Financial review",at(25)]];
 const active=settings?.registrationDate && settings.registrationDate.slice(0,7)<=month;
 if(active&&settings.frequency==="monthly")result.push(["GSTR-1",next(11)],["GSTR-3B / GST payment",next(20)]);
 if(active&&settings.frequency==="qrmp"){
   if(m%3===0)result.push(["GSTR-1 (quarterly)",next(13)],["GSTR-3B (Telangana QRMP)",next(22)]);
   else result.push(["PMT-06 (if due)",next(25)]);
 }
 if([6,9,12,3].includes(m))result.push(["Advance income tax (if applicable)",at(15)]);
 if(m===3)result.push(["Financial year closing",at(31)]);
 if(m===7)result.push(["ITR deadline review (if applicable)",at(31)]);
 if(m===12)result.push(["GST annual return review (if applicable)",at(31)]);
 return result;
}
function create({request,downloadBlob}){
 const root=el("section",null,"ba-root");root.id="ndcBusinessAccounts";root.hidden=true;
 document.getElementById("appView").append(root);
 let rows=[],generation=0,month=today().slice(0,7),filter="all",section="overview",busy=false;
 const path="/api/upload-portal/business-accounts";
 const title=el("div",null,"ba-heading");title.append(el("div","BUSINESS FINANCE","ba-eyebrow"),el("h2","Accounts"),el("p","Private business registers · GST and compliance · INR","muted"));root.append(title);
 const bar=el("div",null,"ba-toolbar"),monthInput=el("input");monthInput.type="month";monthInput.value=month;monthInput.setAttribute("aria-label","Accounting month");
 const exportBtn=el("button","Export CSV","secondary"),refresh=el("button","Refresh","secondary"),add=el("button","+ New record","primary");
 bar.append(monthInput,add,refresh,exportBtn);root.append(bar);
 const nav=el("div",null,"ba-tabs"),body=el("div"),notice=el("p",null,"ba-message");notice.setAttribute("role","status");
 const tabs={overview:"Overview",register:"Registers",gst:"GST & ITC",compliance:"Compliance",receivables:"Receivables & payables"};
 for(const [k,v] of Object.entries(tabs)){const b=el("button",v,"quiet");b.dataset.key=k;b.onclick=()=>{section=k;render();};nav.append(b);}
 root.append(nav,notice,body);
 const form=el("form",null,"ba-form");form.hidden=true;root.insertBefore(form,nav);
 const fields={};
 function field(key,title,type="text",options){
   const label=el("label",title),input=options?el("select"):el("input");input.name=key;if(options){for(const [v,t] of options)input.add(new Option(t,v));}else input.type=type;
   label.append(input);form.append(label);fields[key]=input;return input;
 }
 const opts=x=>x.map(v=>[v,v]);
 const type=field("type","Register","select",Object.entries(labels));field("date","Transaction date","date").required=true;
 field("description","Description").required=true;field("party","Customer / supplier / investor");field("reference","Invoice / related reference");
 field("category","Category (hosting, rent, software, equipment, etc.)");field("gstin","Party GSTIN");field("sac","SAC / HSN");
 field("amount","Amount excluding GST (₹)","number");field("taxMode","GST treatment","select",[["none","No GST / pre-registration"],["intra","Intra-state"],["inter","Inter-state"]]);
 const rate=field("rate","GST rate for calculation (%)","number");rate.value="18";rate.min="0";rate.max="100";rate.step=".01";
 for(const [k,l] of [["cgst","CGST (₹)"],["sgst","SGST (₹)"],["igst","IGST (₹)"],["paid","Initial amount paid / received (₹)"]])field(k,l,"number");
 for(const k of ["amount","cgst","sgst","igst","paid"]){fields[k].min="0";fields[k].step=".01";}
 field("account","Payment account","select",[["","Not paid / not applicable"],...opts(accounts)]);
 field("toAccount","Transfer destination","select",[["","Select destination"],...opts(accounts)]);
 field("itcStatus","ITC reconciliation","select",[["pending","Pending review"],["matched","Matched and eligible (CA verified)"],["ineligible","Ineligible"],["","Not applicable"]]);
 field("evidence","Invoice / GSTR-2B / challan / proof reference");field("notes","Notes / arrangement / document location");field("renewalDate","Renewal date","date");
 field("registrationDate","Effective GST registration date","date");field("frequency","GST filing frequency","select",[["unconfirmed","Not confirmed"],["monthly","Regular monthly"],["qrmp","QRMP (Telangana)"],["other","Other / confirm with CA"]]);
 field("period","Return period (YYYY-MM or setup)");field("dueDate","Due date","date");field("status","Status","select",[["pending","Pending"],["done","Completed / filed"],["notApplicable","Not applicable"]]);
 const save=el("button","Save record","primary");save.type="submit";const cancel=el("button","Cancel","secondary");cancel.type="button";cancel.onclick=()=>{form.hidden=true;};form.append(save,cancel);
 function configure(){const t=type.value,inv=invoiceTypes.includes(t);const visible=["type","date","description","notes","evidence"];
   if(!["settings","compliance","subscription"].includes(t))visible.push("amount","party","reference","category","account");
   if(inv)visible.push("gstin","sac","taxMode","rate","cgst","sgst","igst");
   if(inv&&t!=="creditNote")visible.push("paid");
   if(["purchase","expense","asset"].includes(t))visible.push("itcStatus");
   if(t==="transfer")visible.push("toAccount");
   if(t==="settings")visible.push("registrationDate","frequency");
   if(t==="compliance")visible.push("period","dueDate","status");
   if(t==="subscription")visible.push("party","reference","renewalDate","amount","category");
   for(const [k,v] of Object.entries(fields))v.parentElement.hidden=!visible.includes(k);
   fields.amount.parentElement.firstChild.textContent=inv?"Amount excluding GST (₹)":"Amount (₹)";
 }
 function calc(){const n=Math.round(Number(fields.amount.value||0)*100),tax=Math.round(n*Number(rate.value||0)/100),mode=fields.taxMode.value;fields.cgst.value=mode==="intra"?(Math.floor(tax/2)/100).toFixed(2):"0";fields.sgst.value=mode==="intra"?((tax-Math.floor(tax/2))/100).toFixed(2):"0";fields.igst.value=mode==="inter"?(tax/100).toFixed(2):"0";}
 for(const k of ["amount","rate","taxMode"])fields[k].addEventListener("input",calc);
 type.onchange=configure;
 let requestId="";
 function open(t="sale",prefill={}){form.reset();type.value=t;fields.date.value=today();fields.taxMode.value="none";fields.itcStatus.value="pending";rate.value="18";for(const [k,v] of Object.entries(prefill))if(fields[k])fields[k].value=v;requestId=typeof crypto.randomUUID==="function"?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,"0")).join("");configure();form.hidden=false;form.scrollIntoView({block:"nearest"});}
 add.onclick=()=>open();monthInput.onchange=()=>{if(monthInput.value){month=monthInput.value;render();}};refresh.onclick=()=>void load();
 form.onsubmit=async(e)=>{e.preventDefault();if(busy)return;const payload={requestId,type:type.value,taxMode:"none",itcStatus:""};for(const [k,v] of Object.entries(fields)){if(k==="rate"||v.parentElement.hidden)continue;payload[k]=["amount","cgst","sgst","igst","paid"].includes(k)?Math.round(Number(v.value||0)*100):v.value;}
   if(payload.type==="creditNote")payload.paid=0;
   busy=true;save.disabled=true;const seq=generation;try{await request(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});if(seq!==generation)return;form.hidden=true;await load();if(!root.hidden)notice.textContent="Record saved.";}catch(err){if(seq===generation)notice.textContent=err.message;}finally{busy=false;save.disabled=false;}
 };
 function heading(text){body.append(el("h3",text));}
 function paragraph(text){body.append(el("p",text,"muted"));}
 function cards(items){const wrap=el("div",null,"ba-grid");for(const [label,value] of items){const c=el("div",null,"ba-card");c.append(el("span",label,"muted"),el("strong",value));wrap.append(c);}body.append(wrap);}
 function table(headers,values){const wrap=el("div",null,"ba-scroll"),t=el("table"),head=el("thead"),hr=el("tr");headers.forEach(x=>hr.append(el("th",x)));head.append(hr);t.append(head);const b=el("tbody");for(const line of values){const tr=el("tr");for(const v of line){const td=el("td");if(v instanceof Node)td.append(v);else td.textContent=String(v??"");tr.append(td);}b.append(tr);}t.append(b);wrap.append(t);body.append(wrap);}
 const live=()=>rows.filter(r=>!r.voidedAt);
 function settings(){return live().filter(r=>r.type==="settings").sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))[0];}
 function render(){if(root.hidden)return;body.replaceChildren();for(const b of nav.children)b.setAttribute("aria-current",b.dataset.key===section?"page":"false");const cfg=settings(),summary=summarize(rows,month,cfg?.registrationDate);
   if(section==="overview"){
     heading("Monthly financial overview");cards([["Sales excluding GST",money(summary.sales)],["Recorded expense / purchase cost",money(summary.costs)],["Indicative operating surplus",money(summary.sales-summary.costs)],["Recorded cash & account balances",money(Object.values(summary.bal).reduce((a,b)=>a+b,0))]]);
     paragraph("Management estimate only; not audited profit, depreciation, or a complete accrual statement. Capital, transfers and investor movements are excluded from operating surplus. Enter opening balances and reconcile statements.");
     heading("Money by account");cards(Object.entries(summary.bal).map(([k,v])=>[k,money(v)]));
     heading("Upcoming subscription renewals");table(["Customer","Description","Renewal date","Amount"],live().filter(r=>r.type==="subscription").sort((a,b)=>a.renewalDate.localeCompare(b.renewalDate)).map(r=>[r.party,r.description,r.renewalDate,money(r.amount)]));
   }else if(section==="register"){
     const sel=el("select");sel.add(new Option("All registers","all"));for(const [k,v] of Object.entries(labels))sel.add(new Option(v,k));sel.value=filter;sel.onchange=()=>{filter=sel.value;render();};body.append(sel);
     const list=rows.filter(r=>r.date.slice(0,7)===month&&(filter==="all"||r.type===filter));
     table(["Date","Register / status","Details & reference","Net amount","GST","Paid","Account","Proof / notes","Action"],list.map(r=>{const actions=el("div",null,"ba-actions");
     const proof=el("button",r.proofMime?"Download proof":"Attach proof","secondary");
     proof.disabled=!!r.voidedAt&&!r.proofMime;
     proof.onclick=async()=>{if(r.proofMime){try{const blob=await request(path+"/proof?id="+encodeURIComponent(r._id),{},true);const ext={"application/pdf":"pdf","image/png":"png","image/jpeg":"jpg"}[r.proofMime];downloadBlob(blob,"account-proof."+ext);}catch(e){notice.textContent=e.message;}return;}
       const picker=el("input");picker.type="file";picker.accept="application/pdf,image/png,image/jpeg";picker.onchange=async()=>{const file=picker.files[0];if(!file)return;if(file.size>1048576||!["application/pdf","image/png","image/jpeg"].includes(file.type)){notice.textContent="Choose a PDF, PNG or JPEG up to 1 MB.";return;}proof.disabled=true;try{await request(path+"/proof?id="+encodeURIComponent(r._id),{method:"POST",headers:{"Content-Type":file.type},body:file});await load();}catch(e){notice.textContent=e.message;proof.disabled=false;}};picker.click();};
     const b=el("button","Void","secondary");b.disabled=!!r.voidedAt;b.onclick=async()=>{const reason=prompt("Void this record? Enter the reason. The original will remain in the audit history.");if(!reason?.trim())return;b.disabled=true;try{await request(path+"/void",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:r._id,reason})});await load();}catch(e){notice.textContent=e.message;b.disabled=false;}};actions.append(proof,b);return [r.date,labels[r.type]+(r.voidedAt?" (voided)":""),[r.description,r.party,r.reference,r.category,r.gstin,r.sac,r.itcStatus,r.renewalDate,r.dueDate,r.status].filter(Boolean).join(" · "),money(r.amount),money(r.cgst+r.sgst+r.igst),money(r.paid),[r.account,r.toAccount].filter(Boolean).join(" → "),[r.evidence,r.notes,r.voidReason].filter(Boolean).join(" · "),actions];}));
     if(!list.length)paragraph("No records for this period. Add a record to get started.");
   }else if(section==="gst"){
     heading("GST settings & reconciliation");const edit=el("button","Configure registration / filing","secondary");edit.onclick=()=>open("settings",{description:"GST configuration",registrationDate:cfg?.registrationDate||"",frequency:cfg?.frequency||"unconfirmed"});body.append(edit);
     paragraph(cfg?.registrationDate?"Effective date: "+cfg.registrationDate+" · Filing: "+cfg.frequency:"Registration date and filing preference must be confirmed before GST estimates can be calculated.");
     if(cfg?.registrationDate){table(["Tax head","Output GST","Matched eligible ITC","Indicative same-head shortfall"],summary.heads.map(h=>[h.key.toUpperCase(),money(h.output),money(h.itc),money(Math.max(0,h.output-h.itc))]));}
     paragraph("Estimates only: actual GST cash liability depends on credit utilisation rules, opening balances, RCM, adjustments and electronic ledgers. Pre-registration transactions are excluded from this estimate. Verify GST portal and CA before filing.");
     heading("GST scenario calculator");
     const calcBox=el("div",null,"ba-form"),calcInputs={};
     for(const [k,l,v] of [["sales","Taxable sales excluding GST (₹)","10000"],["purchases","Eligible purchases excluding GST (₹)","2000"],["rate","Illustrative GST rate (%)","18"]]){const label=el("label",l),input=el("input");input.type="number";input.min="0";input.step=".01";input.value=v;label.append(input);calcBox.append(label);calcInputs[k]=input;}
     const result=el("p");calcBox.append(result);const estimate=()=>{const n=k=>Math.max(0,Number(calcInputs[k].value)||0),rate=Math.min(n("rate"),100)/100,output=Math.round(n("sales")*100*rate),itc=Math.round(n("purchases")*100*rate);result.textContent="GST on sales: "+money(output)+" · Illustrative ITC: "+money(itc)+" · Net: "+money(Math.max(0,output-itc))+" · Gross billing: "+money(Math.round(n("sales")*100)+output);};calcInputs.rate.max="100";for(const i of Object.values(calcInputs))i.oninput=estimate;estimate();body.append(calcBox);paragraph("Scenario assumes fully eligible credit at the same rate. It is not a filing or actual cash liability calculation.");
     heading("Input tax credit register");table(["Date","Supplier","Invoice","GSTIN","GST","ITC status","Evidence"],summary.selected.filter(r=>["purchase","expense","asset"].includes(r.type)).map(r=>[r.date,r.party,r.reference,r.gstin,money(r.cgst+r.sgst+r.igst),r.itcStatus,r.evidence]));
     heading("Government payments");table(["Date","Description","Amount","Challan reference"],summary.selected.filter(r=>r.type==="taxPayment").map(r=>[r.date,r.description,money(r.amount),r.evidence||r.reference]));
     paragraph("Track GST, income tax / advance tax, professional tax, TDS, PF and ESI where applicable. Reconcile government payments separately from business expenses. Keep underlying records securely for the applicable retention period.");
   }else if(section==="compliance"){
     heading("Calendar & filing tracker");paragraph("Suggested dates for the selected accounting month; verify portal deadlines, extensions and applicability. Nil returns may still be required. Daily: record sales, expenses and movements.");
     const done=(name,period)=>live().filter(r=>r.type==="compliance"&&r.description===name&&r.period===period).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))[0];
     const action=(name,period,due)=>{const record=done(name,period);const b=el("button",record?.status==="done"?"Completed":record?.status==="notApplicable"?"Not applicable":"Update status","secondary");b.onclick=()=>open("compliance",{description:name,period,dueDate:record?.dueDate||due,status:record?.status||"pending",evidence:record?.evidence||""});return b;};
     table(["Task","Suggested due date","Status"],tasks(month,cfg).map(([n,d])=>[n,done(n,month)?.dueDate||d,action(n,month,d)]));
     heading("Business setup checklist");table(["Task","Status"],checklist.map(n=>[n,action(n,"setup",today())]));
     heading("Other compliance / custom tasks");table(["Task","Due date","Period","Status","Evidence"],live().filter(r=>r.type==="compliance").map(r=>[r.description,r.dueDate,r.period,r.status,r.evidence]));
     const links=el("div",null,"ba-toolbar");for(const [name,url] of [["GST portal","https://www.gst.gov.in/"],["Income tax","https://www.incometax.gov.in/"],["Telangana taxes","https://www.tgct.gov.in/"],["Udyam","https://udyamregistration.gov.in/"]]){const a=el("a",name);a.href=url;a.target="_blank";a.rel="noopener noreferrer";links.append(a);}body.append(links);
   }else{
     heading("Open invoices & payment reconciliation");paragraph("Use the exact same invoice reference and party for later receipts, supplier payments and credit notes. Negative balances require review. Cash refunds and credit notes are separate records; do not double-count.");
     table(["Invoice date","Party","Reference","Type","Outstanding / credit"],summary.outstanding.map(x=>[x.row.date,x.row.party,x.row.reference,labels[x.row.type],money(x.due)]));
   }
 }
 function csvCell(v){let s=String(v??"");if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
 exportBtn.onclick=()=>{const keys=["date","type","description","party","reference","gstin","sac","category","amount","cgst","sgst","igst","paid","account","toAccount","taxMode","itcStatus","renewalDate","registrationDate","frequency","period","dueDate","status","evidence","notes","createdAt","createdBy","voidedAt","voidedBy","voidReason","proofMime","proofBytes","proofAddedAt","proofAddedBy"];const monetary=new Set(["amount","cgst","sgst","igst","paid"]);const csv=[keys.join(","),...rows.filter(r=>r.date.slice(0,7)===month).map(r=>keys.map(k=>csvCell(monetary.has(k)?(r[k]/100).toFixed(2):r[k])).join(","))].join("\r\n");downloadBlob(new Blob(["\ufeff",csv],{type:"text/csv;charset=utf-8"}),"NDC-Accounts-"+month+".csv");};
 async function load(){const seq=++generation;notice.textContent="Loading accounts…";refresh.disabled=add.disabled=exportBtn.disabled=true;try{const data=await request(path,{cache:"no-store"});if(seq!==generation||root.hidden)return;rows=data.records||[];render();notice.textContent="";}catch(e){if(seq===generation){rows=[];body.replaceChildren();notice.textContent=e.message;}}finally{if(seq===generation)refresh.disabled=add.disabled=exportBtn.disabled=false;}}
 return {root,show(){root.hidden=false;return load();},hide(){++generation;root.hidden=true;form.hidden=true;rows=[];body.replaceChildren();notice.textContent="";}};
}
if(typeof module!=="undefined"&&module.exports)module.exports={summarize,tasks};
else window.NdcBusinessAccounts={create};
})();
