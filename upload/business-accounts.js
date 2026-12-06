/* Shared desktop and Android WebView business accounts workspace. */
(function(){
"use strict";
const labels={sale:"Sales invoices",purchase:"Purchases",expense:"Expenses",receipt:"Customer receipts",supplierPayment:"Supplier payments",opening:"Opening balances",capitalIn:"Owner capital in",capitalOut:"Owner drawings",investorIn:"Investor / loan funds in",investorOut:"Investor / loan funds out",transfer:"Bank transfers",asset:"Assets",refund:"Cash refunds",creditNote:"Sales credit notes",taxPayment:"Government payments",subscription:"Subscriptions / renewals",compliance:"Compliance records",settings:"GST settings",ledger:"Ledger master",voucher:"Accounting voucher"};
const GROUPS = {"Cash & bank":"asset","Receivables":"asset","Current assets":"asset","Fixed assets":"asset","Payables":"liability","Current liabilities":"liability","Loans":"liability","Capital & equity":"equity","Operating income":"income","Other income":"income","Direct costs":"expense","Operating expenses":"expense","Other expenses":"expense"};
const STANDARD = {"Cash":"Cash & bank","Bank":"Cash & bank","Accounts receivable":"Receivables","Inventory":"Current assets","GST input CGST":"Current assets","GST input SGST":"Current assets","GST input IGST":"Current assets","Government payment clearing":"Current assets","Fixed assets":"Fixed assets","Accounts payable":"Payables","GST output CGST":"Current liabilities","GST output SGST":"Current liabilities","GST output IGST":"Current liabilities","Loans payable":"Loans","Owner capital":"Capital & equity","Owner drawings":"Capital & equity","Opening balance equity":"Capital & equity","Sales":"Operating income","Other income":"Other income","Purchases / direct costs":"Direct costs","Operating expenses":"Operating expenses","Other expenses":"Other expenses"};
const invoiceTypes=["sale","purchase","expense","asset","creditNote"];
const cashIn=["opening","receipt","capitalIn","investorIn"],cashOut=["supplierPayment","capitalOut","investorOut","refund","taxPayment"];
const money=(n=0)=>(n/100).toLocaleString("en-IN",{style:"currency",currency:"INR"});
const total=r=>(r.amount||0)+(r.cgst||0)+(r.sgst||0)+(r.igst||0);
const drcr=n=>money(Math.abs(n))+(n<0?" Cr":n>0?" Dr":"");
const today=()=>{const p=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const v=Object.fromEntries(p.map(x=>[x.type,x.value]));return v.year+"-"+v.month+"-"+v.day;};
const date=(y,m,d)=>new Date(Date.UTC(y,m-1,d)).toISOString().slice(0,10);
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n;};
function chartOf(rows){
 const chart=new Map(Object.entries(STANDARD).map(([name,group])=>[name,{name,group,system:true}]));
 for(const r of rows){if(r.type==="ledger"&&!r.voidedAt&&Object.hasOwn(GROUPS,r.ledgerGroup))chart.set(r.description,{name:r.description,group:r.ledgerGroup,system:false});}
 // Historic payment accounts are preserved but are never preconfigured for new businesses.
 for(const r of rows)for(const name of [r.account,r.toAccount])if(name&&!chart.has(name))chart.set(name,{name,group:"Cash & bank",system:false,legacy:true});
 return chart;
}
function journalOf(rows){
 const entries=[];
 for(const r of rows){
   if(r.voidedAt)continue;
   const lines=[],line=(account,debit=0,credit=0)=>{if(debit||credit)lines.push({account,debit,credit});},d=(a,n)=>line(a,n,0),c=(a,n)=>line(a,0,n);
   const customer=r.partyLedger||"Accounts receivable",supplier=r.partyLedger||"Accounts payable",sales=r.postingAccount||"Sales";
   const amount=r.amount||0,tax=(r.cgst||0)+(r.sgst||0)+(r.igst||0),gross=amount+tax,paid=r.paid||0,account=r.account;
   const gst=(prefix,post)=>{for(const key of ["cgst","sgst","igst"])post("GST "+prefix+" "+key.toUpperCase(),r[key]||0);};
   switch(r.type){
     case "voucher":for(const l of r.lines||[])line(l.account,l.debit,l.credit);break;
     case "sale":d(customer,gross);c(sales,amount);gst("output",c);d(account,paid);c(customer,paid);break;
     case "creditNote":d(sales,amount);gst("output",d);c(customer,gross);break;
     case "purchase":case "expense":case "asset":
       d(r.postingAccount||(r.type==="asset"?"Fixed assets":r.type==="purchase"?"Purchases / direct costs":"Operating expenses"),amount+(r.itcStatus==="matched"?0:tax));
       if(r.itcStatus==="matched")gst("input",d);
       c(supplier,gross);d(supplier,paid);c(account,paid);break;
     case "receipt":d(account,amount);c(customer,amount);break;
     case "supplierPayment":d(supplier,amount);c(account,amount);break;
     case "refund":d(customer,amount);c(account,amount);break;
     case "opening":d(account,amount);c("Opening balance equity",amount);break;
     case "capitalIn":d(account,amount);c("Owner capital",amount);break;
     case "capitalOut":d("Owner drawings",amount);c(account,amount);break;
     case "investorIn":d(account,amount);c("Loans payable",amount);break;
     case "investorOut":d("Loans payable",amount);c(account,amount);break;
     case "transfer":d(r.toAccount,amount);c(account,amount);break;
     case "taxPayment":d("Government payment clearing",amount);c(account,amount);break;
   }
   if(lines.length)entries.push({id:r._id,date:r.date,type:r.type==="voucher"?r.voucherType:r.type,description:r.description,party:r.party,reference:r.reference,lines});
 }
 return entries.sort((a,b)=>a.date.localeCompare(b.date)||String(a.id).localeCompare(String(b.id)));
}
function financials(rows,month){
 const chart=chartOf(rows),journal=journalOf(rows),[y,m]=month.split("-").map(Number),fy=(m<4?y-1:y)+"-04",prior=fy+"-01";
 const books=new Map([...chart].map(([name,l])=>[name,{...l,opening:0,debit:0,credit:0,monthDebit:0,monthCredit:0}]));
 for(const v of journal.filter(v=>v.date.slice(0,7)<=month))for(const l of v.lines){
   if(!books.has(l.account))throw Error("Unknown ledger in journal: "+l.account);
   const b=books.get(l.account);
   if(v.date<prior)b.opening+=l.debit-l.credit;else{b.debit+=l.debit;b.credit+=l.credit;}
   if(v.date.slice(0,7)===month){b.monthDebit+=l.debit;b.monthCredit+=l.credit;}
 }
 const accounts=[...books.values()].map(b=>({...b,kind:GROUPS[b.group],balance:b.opening+b.debit-b.credit,activity:b.debit-b.credit}));
 const sum=(kind,key="balance")=>accounts.filter(b=>b.kind===kind).reduce((n,b)=>n+b[key],0);
 const income=-sum("income","activity"),expenses=sum("expense","activity"),profit=income-expenses;
 const retained=-(accounts.filter(b=>["income","expense"].includes(b.kind)).reduce((n,b)=>n+b.opening,0));
 const assets=sum("asset"),liabilities=-sum("liability"),equity=-sum("equity")+retained+profit;
 return {chart,journal,accounts,fy,income,expenses,profit,retained,assets,liabilities,equity,variance:assets-liabilities-equity,trialDifference:accounts.reduce((n,b)=>n+b.balance,0)};
}

function summarize(rows,month,registrationDate){
 const live=rows.filter(r=>!r.voidedAt),selected=live.filter(r=>r.date.slice(0,7)===month),bal=Object.fromEntries([...chartOf(rows)].filter(([,a])=>a.group==="Cash & bank").map(([a])=>[a,0]));
 const inc=(r,n,a=r.account)=>{if(Object.hasOwn(bal,a))bal[a]+=n;};
 for(const r of live.filter(r=>r.date.slice(0,7)<=month)){
   if(r.type==="voucher")for(const l of r.lines||[])inc(r,l.debit-l.credit,l.account);
   else if(cashIn.includes(r.type))inc(r,r.amount);
   else if(cashOut.includes(r.type))inc(r,-r.amount);
   else if(r.type==="transfer"){inc(r,-r.amount);inc(r,r.amount,r.toAccount);}
   else if(r.type==="sale")inc(r,r.paid);
   else if(["expense","purchase","asset"].includes(r.type))inc(r,-r.paid);
 }
 const sum=(types,key="amount",list=selected)=>list.filter(r=>types.includes(r.type)).reduce((a,r)=>a+r[key],0);
 const taxRows=registrationDate?selected.filter(r=>r.date>=registrationDate):[];
 const heads=["cgst","sgst","igst"].map(key=>({key,output:sum(["sale"],key,taxRows)-sum(["creditNote"],key,taxRows),itc:sum(["purchase","expense","asset"],key,taxRows.filter(r=>r.itcStatus==="matched"))}));
 const sales=sum(["sale"])-sum(["creditNote"]), costs=selected.filter(r=>["purchase","expense"].includes(r.type)).reduce((a,r)=>a+r.amount+(r.itcStatus==="matched"?0:r.cgst+r.sgst+r.igst),0);
 const through=live.filter(r=>r.date.slice(0,7)<=month),bills=new Map(),adjustments=new Map();
 const invoiceKey=(r,side)=>r.reference&&r.party?JSON.stringify([side,r.party,r.reference]):null;
 for(const r of through){
   if(["sale","purchase","expense","asset"].includes(r.type)){
     const side=r.type==="sale"?"customer":"supplier",key=invoiceKey(r,side)||r;
     const record=bills.get(key)||{row:r,due:0,documents:0};
     record.due+=total(r)-(r.paid||0);record.documents++;bills.set(key,record);
   }else if(["receipt","supplierPayment","creditNote","refund"].includes(r.type)){
     const key=invoiceKey(r,r.type==="supplierPayment"?"supplier":"customer");
     if(!key)continue;
     const n=r.type==="refund"?r.amount:r.type==="creditNote"?-total(r):-r.amount;
     const adjustment=adjustments.get(key)||{row:r,due:0,documents:0};adjustment.due+=n;adjustments.set(key,adjustment);
   }
 }
 for(const [key,a] of adjustments){const bill=bills.get(key);if(bill)bill.due+=a.due;else bills.set(key,a);}
 const outstanding=[...bills.values()].filter(x=>x.due!==0);
 return {bal,sales,costs,heads,outstanding,selected};
}
const checklist=["Verify GST effective registration date","Confirm filing frequency","Validate bank account on GST portal","Display GST certificate at business premises","Display GSTIN on business name board","Configure tax invoices","Update supplier GSTIN details","Separate GST collections","Reconcile pre-registration transactions","Document capital / loan arrangements","Review professional tax applicability","Maintain accounting and GST registers"];
function tasks(month,settings){
 const [y,m]=month.split("-").map(Number), next=(d)=>date(y,m+1,d), at=(d)=>date(y,m,d);
 const result=[["Close previous month",at(1)],["Reconcile statements",at(5)],["Prepare GST sales data",at(8)],["Review GSTR-2B / ITC",at(15)],["Financial review",at(25)]];
 const active=settings?.registrationDate && settings.registrationDate.slice(0,7)<=month;
 if(active&&settings.frequency==="monthly")result.push(["GSTR-1",next(11)],["GSTR-3B / GST payment",next(20)]);
 if(active&&settings.frequency==="qrmp"){
   if(m%3===0)result.push(["GSTR-1 (quarterly)",next(13)],["GSTR-3B (QRMP)",["22","24"].includes(settings.qrmpDueDay)?next(Number(settings.qrmpDueDay)):""]);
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
 let rows=[],generation=0,month=today().slice(0,7),filter="all",section="overview",busy=false,erpReady=false,report="trial",ledgerName="Cash",ledgerSearch="";
 const path="/api/upload-portal/business-accounts";
 const title=el("div",null,"ba-heading");title.append(el("div","BUSINESS FINANCE","ba-eyebrow"),el("h2","Accounts"),el("p","ERP accounting · General ledger · GST & compliance · INR","muted"));root.append(title);
 const bar=el("div",null,"ba-toolbar"),monthInput=el("input");monthInput.type="month";monthInput.value=month;monthInput.setAttribute("aria-label","Accounting month");
 const exportBtn=el("button","Export CSV","secondary"),refresh=el("button","Refresh","secondary"),add=el("button","+ New voucher / record","primary");
 bar.append(monthInput,add,refresh,exportBtn);root.append(bar);
 const nav=el("div",null,"ba-tabs"),body=el("div"),notice=el("p",null,"ba-message");notice.setAttribute("role","status");
 const tabs={overview:"Dashboard",ledgers:"Ledgers",vouchers:"Vouchers",financials:"Financial statements",register:"Registers",receivables:"Receivables & payables",gst:"GST & ITC",compliance:"Compliance"};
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
 field("account","Payment account","select",[["","Not paid / not applicable"],...opts(["Cash","Bank"])]);
 field("toAccount","Transfer destination","select",[["","Select destination"],...opts(["Cash","Bank"])]);
 field("postingAccount","Income / expense / asset ledger","select",[["","Standard ledger"]]);field("partyLedger","Customer / supplier ledger","select",[["","Standard control ledger"]]);
 field("itcStatus","ITC reconciliation","select",[["pending","Pending review"],["matched","Matched and eligible (CA verified)"],["ineligible","Ineligible"],["","Not applicable"]]);
 field("evidence","Invoice / GSTR-2B / challan / proof reference");field("notes","Notes / arrangement / document location");field("renewalDate","Renewal date","date");
 field("registrationDate","Effective GST registration date","date");field("frequency","GST filing frequency","select",[["unconfirmed","Not confirmed"],["monthly","Regular monthly"],["qrmp","QRMP (quarterly)"],["other","Other / confirm with CA"]]);
 field("ledgerGroup","Account group","select",opts(Object.keys(GROUPS)));field("voucherType","Voucher type","select",[["journal","Journal"],["receipt","Receipt"],["payment","Payment"],["contra","Contra"]]);
 field("qrmpDueDay","Quarterly GSTR-3B due day (confirm on GST portal)","select",[["","Not confirmed"],["22","22nd"],["24","24th"]]);
 field("period","Return period (YYYY-MM or setup)");field("dueDate","Due date","date");field("status","Status","select",[["pending","Pending"],["done","Completed / filed"],["notApplicable","Not applicable"]]);
 const voucherBox=el("div",null,"ba-voucher");const lineHost=el("div");const balanceNote=el("p",null,"ba-message");balanceNote.setAttribute("role","status");
 const addLine=el("button","+ Add journal line","secondary");addLine.type="button";
 voucherBox.append(el("h3","Journal lines"),lineHost,addLine,balanceNote);form.append(voucherBox);
 function refreshAccounts(){
   const names=[...chartOf(rows).values()].filter(b=>b.group==="Cash & bank").map(b=>b.name);
   for(const key of ["account","toAccount"]){const f=fields[key],previous=f.value;f.replaceChildren(new Option(key==="account"?"Select payment ledger (if paid)":"Select destination",""),...names.map(n=>new Option(n,n)));if(names.includes(previous))f.value=previous;}
 }
 function journalLine(){
   if(lineHost.children.length>=20)return;
   const line=el("div",null,"ba-journal-line"),ledger=el("select"),debit=el("input"),credit=el("input");
   ledger.add(new Option("Select ledger",""));for(const [name,a] of chartOf(rows))ledger.add(new Option(name+" · "+a.group,name));
   for(const [input,label] of [[debit,"Debit ₹"],[credit,"Credit ₹"]]){input.type="number";input.step=".01";input.min="0";input.max="1000000000";input.placeholder="0.00";input.setAttribute("aria-label",label);input.oninput=updateVoucherTotal;}
   for(const [label,input] of [["Ledger",ledger],["Debit ₹",debit],["Credit ₹",credit]]){const wrapper=el("label",label);wrapper.append(input);line.append(wrapper);}
   const remove=el("button","Remove","quiet");remove.type="button";remove.onclick=()=>{line.remove();updateVoucherTotal();};line.append(remove);
   lineHost.append(line);updateVoucherTotal();
 }
 const getLines=()=>[...lineHost.children].map(l=>{const [a,d,c]=l.querySelectorAll("select,input");return{account:a.value,debit:Math.round(Number(d.value||0)*100),credit:Math.round(Number(c.value||0)*100)};});
 function updateVoucherTotal(){const lines=getLines(),d=lines.reduce((n,l)=>n+l.debit,0),c=lines.reduce((n,l)=>n+l.credit,0);balanceNote.textContent="Debit "+money(d)+" · Credit "+money(c)+" · "+(d===c&&d>0?"Balanced":"Difference "+money(d-c));}
 addLine.onclick=journalLine;
 const save=el("button","Post record","primary");save.type="submit";const cancel=el("button","Cancel","secondary");cancel.type="button";cancel.onclick=()=>{form.hidden=true;};form.append(save,cancel);
 function configure(){const t=type.value,inv=invoiceTypes.includes(t);const visible=["type","date","description","notes","evidence"];
   if(!["settings","compliance","subscription","ledger","voucher"].includes(t))visible.push("amount","party","reference","category","account");
   if(inv)visible.push("gstin","sac","taxMode","rate","cgst","sgst","igst","postingAccount");
   if(inv||["receipt","supplierPayment","refund"].includes(t))visible.push("partyLedger");
   const allowed={sale:["Operating income","Other income"],creditNote:["Operating income","Other income"],purchase:["Direct costs","Current assets"],expense:["Operating expenses","Other expenses","Direct costs"],asset:["Fixed assets"]};
   const partyGroup=["sale","creditNote","receipt","refund"].includes(t)?"Receivables":"Payables";
   for(const [key,groups] of [["postingAccount",allowed[t]||[]],["partyLedger",[partyGroup]]]){
     const f=fields[key],previous=f.value,names=[...chartOf(rows).values()].filter(b=>groups.includes(b.group)).map(b=>b.name);
     f.replaceChildren(new Option("Standard ledger",""),...names.map(n=>new Option(n,n)));if(names.includes(previous))f.value=previous;
   }
   if(inv&&t!=="creditNote")visible.push("paid");
   if(["purchase","expense","asset"].includes(t))visible.push("itcStatus");
   if(t==="transfer")visible.push("toAccount");
   if(t==="settings")visible.push("registrationDate","frequency","qrmpDueDay");
   if(t==="compliance")visible.push("period","dueDate","status");
   if(t==="subscription")visible.push("party","reference","renewalDate","amount","category");
   if(t==="ledger")visible.push("ledgerGroup");
   if(t==="voucher"){visible.push("voucherType","party","reference");if(!lineHost.children.length){journalLine();journalLine();}}
   if(["sale","purchase","expense","asset"].includes(t))visible.push("dueDate");
   voucherBox.hidden=t!=="voucher";for(const input of voucherBox.querySelectorAll("input,select,button"))input.disabled=t!=="voucher";
   for(const [k,v] of Object.entries(fields))v.parentElement.hidden=!visible.includes(k);
   fields.description.parentElement.firstChild.textContent=t==="ledger"?"Ledger name":"Description / narration";
   fields.amount.parentElement.firstChild.textContent=inv?"Amount excluding GST (₹)":"Amount (₹)";
 }
 function calc(){const n=Math.round(Number(fields.amount.value||0)*100),tax=Math.round(n*Number(rate.value||0)/100),mode=fields.taxMode.value;fields.cgst.value=mode==="intra"?(Math.floor(tax/2)/100).toFixed(2):"0";fields.sgst.value=mode==="intra"?((tax-Math.floor(tax/2))/100).toFixed(2):"0";fields.igst.value=mode==="inter"?(tax/100).toFixed(2):"0";}
 for(const k of ["amount","rate","taxMode"])fields[k].addEventListener("input",calc);
 type.onchange=configure;
 let requestId="";
 function open(t="sale",prefill={}){if(!erpReady){notice.textContent="The server ERP update is required before posting records. Refresh after deployment.";return;}form.reset();lineHost.replaceChildren();refreshAccounts();type.value=t;fields.date.value=today();fields.taxMode.value="none";fields.itcStatus.value="pending";rate.value="18";for(const [k,v] of Object.entries(prefill))if(fields[k])fields[k].value=v;requestId=typeof crypto.randomUUID==="function"?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,"0")).join("");configure();form.hidden=false;form.scrollIntoView({block:"nearest"});}
 add.onclick=()=>open(section==="ledgers"?"ledger":section==="vouchers"?"voucher":"sale");monthInput.onchange=()=>{if(monthInput.value){month=monthInput.value;render();}};refresh.onclick=()=>void load();
 form.onsubmit=async(e)=>{e.preventDefault();if(busy||!erpReady)return;const payload={requestId,type:type.value,taxMode:"none",itcStatus:""};for(const [k,v] of Object.entries(fields)){if(k==="rate"||v.parentElement.hidden)continue;payload[k]=["amount","cgst","sgst","igst","paid"].includes(k)?Math.round(Number(v.value||0)*100):v.value;}
   if(payload.type==="creditNote")payload.paid=0;
   if(payload.type==="voucher"){payload.lines=getLines();const d=payload.lines.reduce((n,l)=>n+l.debit,0),c=payload.lines.reduce((n,l)=>n+l.credit,0);if(!d||d!==c||payload.lines.some(l=>!l.account||Boolean(l.debit)===Boolean(l.credit))||payload.lines.length<2){notice.textContent="Enter at least two valid ledger lines with equal total debits and credits.";return;}}

   busy=true;save.disabled=true;const seq=generation;try{await request(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});if(seq!==generation)return;form.hidden=true;await load();if(!root.hidden)notice.textContent="Record saved.";}catch(err){if(seq===generation)notice.textContent=err.message;}finally{busy=false;save.disabled=false;}
 };
 function heading(text){body.append(el("h3",text));}
 function paragraph(text){body.append(el("p",text,"muted"));}
 function cards(items){const wrap=el("div",null,"ba-grid");for(const [label,value] of items){const c=el("div",null,"ba-card");c.append(el("span",label,"muted"),el("strong",value));wrap.append(c);}body.append(wrap);}
 function table(headers,values,host=body){const wrap=el("div",null,"ba-scroll"),t=el("table"),head=el("thead"),hr=el("tr");headers.forEach(x=>hr.append(el("th",x)));head.append(hr);t.append(head);const b=el("tbody");for(const line of values){const tr=el("tr");for(const v of line){const td=el("td");if(v instanceof Node)td.append(v);else td.textContent=String(v??"");tr.append(td);}b.append(tr);}t.append(b);wrap.append(t);host.append(wrap);if(!values.length)host.append(el("p","No entries in this period.","muted"));}
 const live=()=>rows.filter(r=>!r.voidedAt);
 function settings(){return live().filter(r=>r.type==="settings").sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))[0];}
 function render(){if(root.hidden)return;body.replaceChildren();for(const b of nav.children)b.setAttribute("aria-current",b.dataset.key===section?"page":"false");const cfg=settings(),summary=summarize(rows,month,cfg?.registrationDate),books=financials(rows,month);
   if(section==="overview"){
     heading("Finance dashboard");cards([["Monthly income",money(-books.accounts.filter(b=>b.kind==="income").reduce((n,b)=>n+b.monthDebit-b.monthCredit,0))],["Monthly expenses",money(books.accounts.filter(b=>b.kind==="expense").reduce((n,b)=>n+b.monthDebit-b.monthCredit,0))],["FY net profit / loss",money(books.profit)],["Cash & bank",money(Object.values(summary.bal).reduce((a,b)=>a+b,0))],["Receivables",money(books.accounts.filter(b=>b.group==="Receivables").reduce((n,b)=>n+b.balance,0))],["Payables",money(-books.accounts.filter(b=>b.group==="Payables").reduce((n,b)=>n+b.balance,0))]]);
     paragraph("Record financial transactions using vouchers and use journals for closing adjustments. No payment provider is preconfigured.");
     heading("Cash and bank ledgers");cards(Object.entries(summary.bal).map(([k,v])=>[k,money(v)]));
     const ledgerButton=el("button","Manage chart of accounts","secondary");ledgerButton.onclick=()=>{section="ledgers";render();};body.append(ledgerButton);
     heading("Upcoming subscription renewals");table(["Customer","Description","Renewal date","Amount"],live().filter(r=>r.type==="subscription").sort((a,b)=>a.renewalDate.localeCompare(b.renewalDate)).map(r=>[r.party,r.description,r.renewalDate,money(r.amount)]));
   }else if(section==="ledgers"){
     heading("Chart of accounts");paragraph("Create your own bank, cash, customer, supplier, income, expense, asset, liability and capital ledgers. Standard control ledgers are provided; existing ledgers cannot be deleted.");
     const create=el("button","+ Create ledger","primary");create.onclick=()=>open("ledger");body.append(create);
     const search=el("input");search.placeholder="Search ledgers or groups";search.setAttribute("aria-label","Search ledgers");search.value=ledgerSearch;search.oninput=()=>{ledgerSearch=search.value;results.replaceChildren();renderLedgers();};body.append(search);
     const results=el("div");body.append(results);
     function renderLedgers(){const list=books.accounts.filter(b=>(b.name+" "+b.group).toLowerCase().includes(ledgerSearch.toLowerCase())).sort((a,b)=>a.group.localeCompare(b.group)||a.name.localeCompare(b.name));table(["Ledger","Group","Closing balance","Source"],list.map(b=>{const link=el("button",b.name,"quiet");link.onclick=()=>{ledgerName=b.name;report="ledger";section="financials";render();};return [link,b.group,drcr(b.balance),b.system?"Standard":b.legacy?"Historical":"Custom"];}),results);}
     renderLedgers();
   }else if(section==="vouchers"){
     heading("Accounting vouchers");paragraph("Use sales and purchase invoices for GST and invoice tracking. Use a manual journal only for other adjustments or entries not already recorded. Do not enter the same transaction twice.");
     const actions=el("div",null,"ba-toolbar");
     for(const [label,t,v] of [["Sales","sale"],["Purchase","purchase"],["Expense","expense"],["Receipt","receipt"],["Payment","supplierPayment"],["Contra / transfer","transfer"],["Journal","voucher","journal"],["Manual receipt","voucher","receipt"],["Manual payment","voucher","payment"],["Manual contra","voucher","contra"],["Opening balance","opening"],["Credit note","creditNote"],["Refund","refund"],["Asset purchase","asset"]]){
       const b=el("button",label,"secondary");b.onclick=()=>open(t,v?{voucherType:v}:{});actions.append(b);
     }body.append(actions);
     heading("Day book · "+month);
     table(["Date","Voucher","Reference / narration","Debit","Credit"],books.journal.filter(v=>v.date.slice(0,7)===month).map(v=>[v.date,labels[v.type]||v.type,[v.reference,v.party,v.description].filter(Boolean).join(" · "),money(v.lines.reduce((n,l)=>n+l.debit,0)),money(v.lines.reduce((n,l)=>n+l.credit,0))]));
     paragraph("Review source records and void or attach proofs in Registers. Non-financial records such as renewal reminders are not posted to the ledger.");
   }else if(section==="financials"){
     heading("Financial statements");paragraph("Financial year starts "+books.fy+". Balances through "+month+". Prior-year earnings are carried as retained earnings; figures reflect recorded entries, not audited statements.");
     const select=el("select");for(const [k,label] of [["trial","Trial balance"],["ledger","General ledger"],["profit","Profit & loss"],["balance","Balance sheet"],["cash","Cash & bank book"]])select.add(new Option(label,k));select.value=report;select.onchange=()=>{report=select.value;render();};body.append(select);
     let headers,values;
     if(report==="trial"){
       headers=["Ledger","Group","Opening","FY debit","FY credit","Closing debit","Closing credit"];
       values=books.accounts.filter(b=>b.opening||b.debit||b.credit).map(b=>[b.name,b.group,drcr(b.opening),money(b.debit),money(b.credit),money(Math.max(0,b.balance)),money(Math.max(0,-b.balance))]);
       const sum=f=>books.accounts.reduce((n,b)=>n+f(b),0);
       values.push(["TOTAL","","",money(sum(b=>b.debit)),money(sum(b=>b.credit)),money(sum(b=>Math.max(0,b.balance))),money(sum(b=>Math.max(0,-b.balance)))]);
       cards([["Trial balance difference",money(books.trialDifference)]]);
     }else if(report==="profit"){
       headers=["Ledger","Group","Financial year to date"];
       values=books.accounts.filter(b=>["income","expense"].includes(b.kind)&&b.activity).map(b=>[b.name,b.group,money(b.kind==="income"?-b.activity:b.activity)]);
       values.push(["Total income","",money(books.income)],["Total expenses","",money(books.expenses)],["Net profit / (loss)","",money(books.profit)]);
       paragraph("Purchases in the original register are treated as direct costs. Post stock valuation, depreciation and accrual adjustments through journals before closing.");
     }else if(report==="balance"){
       headers=["Ledger","Group","Closing balance"];
       values=books.accounts.filter(b=>["asset","liability","equity"].includes(b.kind)&&b.balance).map(b=>[b.name,b.group,money(b.kind==="asset"?b.balance:-b.balance)]);
       values.push(["Prior-year earnings","Equity",money(books.retained)],["Current-year profit / (loss)","Equity",money(books.profit)],["Total assets","",money(books.assets)],["Total liabilities","",money(books.liabilities)],["Total equity","",money(books.equity)],["Difference","",money(books.variance)]);
     }else{
       const available=books.accounts.filter(b=>report!=="cash"||b.group==="Cash & bank");
       if(!available.some(b=>b.name===ledgerName))ledgerName=available[0]?.name||"Cash";
       const ledgerSelect=el("select");for(const b of available)ledgerSelect.add(new Option(b.name,b.name));ledgerSelect.value=ledgerName;ledgerSelect.onchange=()=>{ledgerName=ledgerSelect.value;render();};body.append(ledgerSelect);
       let running=0;const movements=[];
       for(const v of books.journal.filter(v=>v.date.slice(0,7)<=month)){
         const lines=v.lines.filter(l=>l.account===ledgerName);if(!lines.length)continue;
         const debit=lines.reduce((n,l)=>n+l.debit,0),credit=lines.reduce((n,l)=>n+l.credit,0);
         if(v.date.slice(0,7)<month){running+=debit-credit;continue;}
         if(!movements.length)movements.push(["","Opening balance","","","",drcr(running)]);
         running+=debit-credit;movements.push([v.date,v.description,[v.party,v.reference].filter(Boolean).join(" · "),money(debit),money(credit),drcr(running)]);
       }if(!movements.length)movements.push(["","Opening balance","","","",drcr(running)]);
       headers=["Date","Narration","Reference","Debit","Credit","Balance"];values=[...movements,["","Closing balance","","","",drcr(running)]];
     }
     const exportReport=el("button","Export statement CSV","secondary");exportReport.onclick=()=>downloadCsv([headers,...values],"NDC-"+report+"-"+month+".csv");body.append(exportReport);table(headers,values);
   }else if(section==="register"){
     const sel=el("select");sel.add(new Option("All registers","all"));for(const [k,v] of Object.entries(labels))if(k!=="ledger")sel.add(new Option(v,k));sel.value=filter;sel.onchange=()=>{filter=sel.value;render();};body.append(sel);
     const list=rows.filter(r=>r.type!=="ledger"&&r.date.slice(0,7)===month&&(filter==="all"||r.type===filter));
     table(["Date","Register / status","Details & reference","Net amount","GST","Paid","Account","Proof / notes","Action"],list.map(r=>{const actions=el("div",null,"ba-actions");
     const proof=el("button",r.proofMime?"Download proof":"Attach proof","secondary");
     proof.disabled=!!r.voidedAt&&!r.proofMime;
     proof.onclick=async()=>{if(r.proofMime){try{const blob=await request(path+"/proof?id="+encodeURIComponent(r._id),{},true);const ext={"application/pdf":"pdf","image/png":"png","image/jpeg":"jpg"}[r.proofMime];downloadBlob(blob,"account-proof."+ext);}catch(e){notice.textContent=e.message;}return;}
       const picker=el("input");picker.type="file";picker.accept="application/pdf,image/png,image/jpeg";picker.onchange=async()=>{const file=picker.files[0];if(!file)return;if(file.size>1048576||!["application/pdf","image/png","image/jpeg"].includes(file.type)){notice.textContent="Choose a PDF, PNG or JPEG up to 1 MB.";return;}proof.disabled=true;try{await request(path+"/proof?id="+encodeURIComponent(r._id),{method:"POST",headers:{"Content-Type":file.type},body:file});await load();}catch(e){notice.textContent=e.message;proof.disabled=false;}};picker.click();};
     const b=el("button","Void","secondary");b.disabled=!!r.voidedAt;b.onclick=async()=>{const reason=prompt("Void this record? Enter the reason. The original will remain in the audit history.");if(!reason?.trim())return;b.disabled=true;try{await request(path+"/void",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:r._id,reason})});await load();}catch(e){notice.textContent=e.message;b.disabled=false;}};actions.append(proof,b);return [r.date,labels[r.type]+(r.voidedAt?" (voided)":""),[r.description,r.party,r.reference,r.category,r.gstin,r.sac,r.itcStatus,r.renewalDate,r.dueDate,r.status,r.postingAccount,r.partyLedger,r.voucherType,r.lines?.map(l=>l.account+" "+drcr(l.debit-l.credit)).join("; ")].filter(Boolean).join(" · "),money(r.amount),money((r.cgst||0)+(r.sgst||0)+(r.igst||0)),money(r.paid),[r.account,r.toAccount].filter(Boolean).join(" → "),[r.evidence,r.notes,r.voidReason].filter(Boolean).join(" · "),actions];}));
     if(!list.length)paragraph("No records for this period. Add a record to get started.");
   }else if(section==="gst"){
     heading("GST settings & reconciliation");const edit=el("button","Configure registration / filing","secondary");edit.onclick=()=>open("settings",{description:"GST configuration",registrationDate:cfg?.registrationDate||"",frequency:cfg?.frequency||"unconfirmed",qrmpDueDay:cfg?.qrmpDueDay||""});body.append(edit);
     paragraph(cfg?.registrationDate?"Effective date: "+cfg.registrationDate+" · Filing: "+cfg.frequency:"Registration date and filing preference must be confirmed before GST estimates can be calculated.");
     if(cfg?.registrationDate){table(["Tax head","Output GST","Matched eligible ITC","Indicative same-head shortfall"],summary.heads.map(h=>[h.key.toUpperCase(),money(h.output),money(h.itc),money(Math.max(0,h.output-h.itc))]));}
     paragraph("GST register uses source invoices, not manual journals; reconcile manual GST adjustments separately. Estimates only: actual GST cash liability depends on credit utilisation rules, opening balances, RCM, adjustments and electronic ledgers. Pre-registration transactions are excluded from this estimate. Verify GST portal and CA before filing.");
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
     table(["Task","Suggested due date","Status"],tasks(month,cfg).map(([n,d])=>[n,done(n,month)?.dueDate||d||"Confirm on portal",action(n,month,d)]));
     heading("Business setup checklist");table(["Task","Status"],checklist.map(n=>[n,action(n,"setup",today())]));
     heading("Other compliance / custom tasks");table(["Task","Due date","Period","Status","Evidence"],live().filter(r=>r.type==="compliance").map(r=>[r.description,r.dueDate,r.period,r.status,r.evidence]));
     const links=el("div",null,"ba-toolbar");for(const [name,url] of [["GST portal","https://www.gst.gov.in/"],["Income tax","https://www.incometax.gov.in/"],["Telangana taxes","https://www.tgct.gov.in/"],["Udyam","https://udyamregistration.gov.in/"]]){const a=el("a",name);a.href=url;a.target="_blank";a.rel="noopener noreferrer";links.append(a);}body.append(links);
   }else{
     heading("Open invoices & payment reconciliation");paragraph("This invoice allocation report includes source invoices and linked receipts/payments only. Manual journals affect the general ledger; they are not invoice allocations.");paragraph("Use the exact same invoice reference and party for later receipts, supplier payments and credit notes. Negative balances require review. Cash refunds and credit notes are separate records; do not double-count.");
     const [y,m]=month.split("-").map(Number),asOf=date(y,m+1,0);
     const age=x=>{if(!x.documents)return "Unallocated";if(x.due<0)return "Credit";if(!x.row.dueDate||x.documents>1)return "Review due date";const days=Math.floor((Date.parse(asOf)-Date.parse(x.row.dueDate))/86400000);return days<=0?"Current":days<=30?"1–30 days":days<=60?"31–60 days":days<=90?"61–90 days":"90+ days";};
     const headers=["Invoice date","Due date","Party","Reference","Type","Outstanding / credit","Aging"];
     const values=summary.outstanding.map(x=>[x.row.date,x.documents===1?x.row.dueDate||"Not set":"Review",x.row.party,x.row.reference,x.documents>1?labels[x.row.type]+" ("+x.documents+" documents)":labels[x.row.type],money(x.due),age(x)]);
     const exportAging=el("button","Export aging CSV","secondary");exportAging.onclick=()=>downloadCsv([headers,...values],"NDC-invoice-aging-"+month+".csv");body.append(exportAging);table(headers,values);
   }
 }
 function csvCell(v){let s=String(v??"");if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
 function downloadCsv(values,name){downloadBlob(new Blob(["\ufeff",values.map(row=>row.map(csvCell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}),name);}
 exportBtn.onclick=()=>{const keys=["date","type","ledgerGroup","voucherType","lines","postingAccount","partyLedger","qrmpDueDay","description","party","reference","gstin","sac","category","amount","cgst","sgst","igst","paid","account","toAccount","taxMode","itcStatus","renewalDate","registrationDate","frequency","period","dueDate","status","evidence","notes","createdAt","createdBy","voidedAt","voidedBy","voidReason","proofMime","proofBytes","proofAddedAt","proofAddedBy"];const monetary=new Set(["amount","cgst","sgst","igst","paid"]);const csv=[keys.join(","),...rows.filter(r=>r.type==="ledger"||r.date.slice(0,7)===month).map(r=>keys.map(k=>csvCell(k==="lines"?JSON.stringify(r.lines||[]):monetary.has(k)?((r[k]||0)/100).toFixed(2):r[k])).join(","))].join("\r\n");downloadBlob(new Blob(["\ufeff",csv],{type:"text/csv;charset=utf-8"}),"NDC-Accounts-"+month+".csv");};
 async function load(){const seq=++generation;notice.textContent="Loading accounts…";refresh.disabled=add.disabled=exportBtn.disabled=true;try{const data=await request(path,{cache:"no-store"});if(seq!==generation||root.hidden)return;rows=data.records||[];erpReady=data.erpVersion===1;render();notice.textContent=erpReady?"":"Read-only: server ERP update required before posting. Refresh after deployment.";}catch(e){if(seq===generation){erpReady=false;rows=[];body.replaceChildren();notice.textContent=e.message;}}finally{if(seq===generation)refresh.disabled=add.disabled=exportBtn.disabled=false;}}
 return {root,show(){root.hidden=false;return load();},hide(){++generation;root.hidden=true;form.hidden=true;erpReady=false;rows=[];body.replaceChildren();notice.textContent="";}};
}
if(typeof module!=="undefined"&&module.exports)module.exports={summarize,tasks,chartOf,journalOf,financials,GROUPS,STANDARD};
else window.NdcBusinessAccounts={create};
})();
