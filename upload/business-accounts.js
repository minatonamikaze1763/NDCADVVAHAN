/* Shared desktop and Android WebView business accounts workspace. */
(function(){
"use strict";
const labels={sale:"Sales invoices",purchase:"Purchases",expense:"Expenses",receipt:"Customer receipts",supplierPayment:"Supplier payments",opening:"Opening balances",capitalIn:"Owner capital in",capitalOut:"Owner drawings",investorIn:"Investor / loan funds in",investorOut:"Investor / loan funds out",transfer:"Bank transfers",asset:"Assets",refund:"Cash refunds",creditNote:"Sales credit notes",taxPayment:"Government payments",subscription:"Subscriptions / renewals",compliance:"Compliance records",settings:"GST settings",ledger:"Ledger master",voucher:"Accounting voucher",master:"Master folder"};
const GROUPS = {"Cash & bank":"asset","Receivables":"asset","Current assets":"asset","Fixed assets":"asset","Payables":"liability","Current liabilities":"liability","Loans":"liability","Capital & equity":"equity","Operating income":"income","Other income":"income","Direct costs":"expense","Operating expenses":"expense","Other expenses":"expense"};
const STANDARD = {"Cash":"Cash & bank","Bank":"Cash & bank","Accounts receivable":"Receivables","Inventory":"Current assets","GST input CGST":"Current assets","GST input SGST":"Current assets","GST input IGST":"Current assets","Government payment clearing":"Current assets","Fixed assets":"Fixed assets","Accounts payable":"Payables","GST output CGST":"Current liabilities","GST output SGST":"Current liabilities","GST output IGST":"Current liabilities","Loans payable":"Loans","Owner capital":"Capital & equity","Owner drawings":"Capital & equity","Opening balance equity":"Capital & equity","Sales":"Operating income","Other income":"Other income","Purchases / direct costs":"Direct costs","Operating expenses":"Operating expenses","Discounts Allowed":"Operating expenses","Other expenses":"Other expenses"};
const invoiceTypes=["sale","purchase","expense","asset","creditNote"];
const cashIn=["opening","receipt","capitalIn","investorIn"],cashOut=["supplierPayment","capitalOut","investorOut","refund","taxPayment"];
const money=(n=0)=>(n/100).toLocaleString("en-IN",{style:"currency",currency:"INR"});
const total=r=>(r.amount||0)+(r.cgst||0)+(r.sgst||0)+(r.igst||0);
const drcr=n=>money(Math.abs(n))+(n<0?" Cr":n>0?" Dr":"");
const today=()=>{const p=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const v=Object.fromEntries(p.map(x=>[x.type,x.value]));return v.year+"-"+v.month+"-"+v.day;};
const date=(y,m,d)=>new Date(Date.UTC(y,m-1,d)).toISOString().slice(0,10);
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n;};
function masterOf(rows){
 const folders=new Map(Object.keys(GROUPS).map(name=>[name,{name,group:name,parent:""}]));
 for(const r of rows)if(r.type==="master"&&!r.voidedAt&&Object.hasOwn(GROUPS,r.ledgerGroup))folders.set(r.description,{name:r.description,label:r.displayName||r.description,id:r._id,group:r.ledgerGroup,parent:r.parentMaster});
 return folders;
}
function masterPath(folders,name){const path=[],seen=new Set();while(name&&folders.has(name)&&!seen.has(name)){seen.add(name);path.unshift(folders.get(name).label||name);name=folders.get(name).parent;}return path.join(" / ");}
function chartOf(rows){
 const chart=new Map(Object.entries(STANDARD).map(([name,group])=>[name,{name,group,system:true}]));
 for(const r of rows){if(r.type==="ledger"&&!r.voidedAt&&Object.hasOwn(GROUPS,r.ledgerGroup))chart.set(r.description,{name:r.description,label:r.displayName||r.description,id:r._id,group:r.ledgerGroup,parent:r.parentMaster||r.ledgerGroup,system:false});}
 // Historic payment accounts are preserved but are never preconfigured for new businesses.
 for(const r of rows)for(const name of [r.account,r.toAccount])if(name&&!chart.has(name))chart.set(name,{name,group:"Cash & bank",system:false,legacy:true});
 return chart;
}
function ledgerReportChoices(accounts,folders){
 return accounts.map(a=>({value:a.name,label:a.label||a.name,group:masterPath(folders,a.parent||a.group)||a.group})).sort((a,b)=>a.group.localeCompare(b.group)||a.label.localeCompare(b.label,undefined,{sensitivity:"base"})||a.value.localeCompare(b.value));
}
function matchReportChoices(choices,query){
 const terms=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
 return choices.filter(c=>terms.every(term=>[c.label,c.value,c.group].filter(Boolean).join(" ").toLowerCase().includes(term)));
}
function searchableReportSelect(host,label,placeholder,choices,current,onChange,searchFirst=false){
 const field=el("div",null,"ba-report-field"),selection=el("label",label),select=el("select"),search=el("input"),status=el("span",null,"muted ba-report-search-status");
 search.type="search";search.placeholder=placeholder;search.setAttribute("aria-label",placeholder);status.setAttribute("role","status");selection.append(select);
 field.append(...(searchFirst?[search,selection]:[selection,search]),status);host.append(field);
 function update(){
   const matching=matchReportChoices(choices,search.value),selected=choices.find(c=>c.value===current),groups=new Map();
   select.replaceChildren();
   if(selected&&!matching.includes(selected)){const group=el("optgroup");group.label="Current selection";group.append(new Option(selected.label,selected.value));select.append(group);}
   for(const c of matching){
     if(!c.group){select.add(new Option(c.label,c.value));continue;}
     if(!groups.has(c.group)){const group=el("optgroup");group.label=c.group;groups.set(c.group,group);select.append(group);}
     groups.get(c.group).append(new Option(c.label,c.value));
   }
   select.value=current;status.textContent=search.value.trim()?(matching.length?matching.length+" matching "+(matching.length===1?"option":"options"):"No matching options. Clear or change the search."):"";
 }
 search.oninput=update;select.onchange=()=>{if(choices.some(c=>c.value===select.value)&&select.value!==current)onChange(select.value);};update();
 return select;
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
   if(lines.length)entries.push({id:r._id,date:r.date,type:r.type==="voucher"?(r.entryKind||r.voucherType):r.type,description:r.description,party:r.party,reference:r.reference,sourceRef:r.requestId||String(r._id||"").split(":").pop(),sourceType:r.type,lines});
 }
 return entries.sort((a,b)=>a.date.localeCompare(b.date)||String(a.id).localeCompare(String(b.id)));
}
// Expand the customer-facing statement only; the original journal remains the accounting source.
function ledgerMovements(journal,records,ledgerName,from,to){
 const allocations=new Set(journal.filter(v=>v.date<=to&&records.get(v.id)?.sourceKind==="trFinanceAllocation"&&v.lines.some(l=>l.account===ledgerName&&l.credit>0)).map(v=>v.id));
 let opening=0,running=0;const movements=[];
 for(const v of journal){
   if(v.date>to)continue;
   const source=records.get(v.id),kind=source?.sourceKind,lines=v.lines.filter(l=>l.account===ledgerName),others=v.lines.filter(l=>l.account!==ledgerName);
   const debit=lines.reduce((n,l)=>n+l.debit,0),credit=lines.reduce((n,l)=>n+l.credit,0);
   if(v.date<from){opening+=debit-credit;running+=debit-credit;continue;}
   const add=(type,accounts,d,c,description=v.description)=>{running+=d-c;movements.push({id:v.id,date:v.date,description,type,accounts:[...new Set(accounts)],debit:d,credit:c,balance:running});};
   if(!lines.length){
     // A disbursement settles the financier's receivable, already credited on allocation.
     if(kind==="trFinanceReceipt"&&allocations.has(source.financeAllocationId)){
       const amount=v.lines.reduce((n,l)=>n+l.debit,0);
       add("Finance disbursement (info)",v.lines.filter(l=>l.debit>0).map(l=>l.account),0,0,[v.description,money(amount)+" received into bank; posted against financier receivable (no customer balance change)",v.reference].filter(Boolean).join(" · "));
     }
     continue;
   }
   // Split only unambiguous customer receipts: every opposing line is a positive debit
   // and their total exactly equals the customer credit. Never synthesize journal entries.
   if(kind==="trReceipt"&&debit===0&&credit>0&&others.length&&others.every(l=>l.debit>0&&l.credit===0)&&others.reduce((n,l)=>n+l.debit,0)===credit){
     for(const l of others)add(l.account==="Discounts Allowed"?"Discount allowed":l.account==="Cash"?"Cash payment":"Cash / bank payment",[l.account],0,l.debit);
   }else{
     add(kind==="trFinanceAllocation"&&credit>0&&debit===0?"Finance allocation":v.type,others.map(l=>l.account),debit,credit);
   }
 }
 return {opening,closing:running,movements};
}
function financials(rows,month,asOf=null){
 const chart=chartOf(rows),journal=journalOf(rows),[y,m]=month.split("-").map(Number),fy=(m<4?y-1:y)+"-04",prior=fy+"-01";
 const books=new Map([...chart].map(([name,l])=>[name,{...l,opening:0,debit:0,credit:0,monthDebit:0,monthCredit:0}]));
 for(const v of journal.filter(v=>asOf?v.date<=asOf:v.date.slice(0,7)<=month))for(const l of v.lines){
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

// Finance pending is derived from the same cached vouchers used by every ledger report.
const financeAmount=r=>(r.lines||[]).reduce((n,l)=>n+(l.debit||0),0);
function financePending(rows,asOf=null){
 const live=rows.filter(r=>!r.voidedAt&&(!asOf||r.date<=asOf)),receipts=new Map();
 for(const r of live)if(r.sourceKind==="trFinanceReceipt"){if(!receipts.has(r.financeAllocationId))receipts.set(r.financeAllocationId,[]);receipts.get(r.financeAllocationId).push(r);}
 return live.filter(r=>r.sourceKind==="trFinanceAllocation").map(allocation=>{const payments=receipts.get(allocation._id)||[],allocated=financeAmount(allocation),received=payments.reduce((n,r)=>n+financeAmount(r),0),pending=allocated-received;return {allocation,payments,allocated,received,pending,status:pending===0?"Closed":pending<0?"Review":received>0?"Partial":"Pending"};}).sort((a,b)=>b.allocation.date.localeCompare(a.allocation.date)||String(a.allocation._id).localeCompare(String(b.allocation._id)));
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
 const invoiceKey=(r,side)=>r.customerId?JSON.stringify([side,"TR",r.customerId]):r.reference&&r.party?JSON.stringify([side,r.party,r.reference]):null;
 for(const r of through){
   if(["sale","purchase","expense","asset"].includes(r.type)){
     const side=r.type==="sale"?"customer":"supplier",key=invoiceKey(r,side)||r;
     const record=bills.get(key)||{row:r,due:0,documents:0};
     record.due+=total(r)-(r.paid||0);record.documents++;bills.set(key,record);
   }else if(["receipt","supplierPayment","creditNote","refund"].includes(r.type)||["trReceipt","trFinanceAllocation"].includes(r.sourceKind)){
     const key=invoiceKey(r,r.type==="supplierPayment"?"supplier":"customer");
     if(!key)continue;
     const n=["trReceipt","trFinanceAllocation"].includes(r.sourceKind)?-(r.lines||[]).reduce((sum,l)=>sum+(l.credit||0),0):r.type==="refund"?r.amount:r.type==="creditNote"?-total(r):-r.amount;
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
// A small, dependency-free XLSX writer (OOXML with stored ZIP entries).
// All text is written as inline strings, never Excel formulas.
function xlsxBytes(headers,rows,title){
 const enc=new TextEncoder(),xml=s=>String(s??"").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[c]);
 const numCol=h=>/amount|debit|credit|balance|income|expense|gst|paid|financial year/i.test(h);
 const rowXml=(row,i)=>'<row r="'+i+'">'+row.map((v,j)=>{
   const currency=typeof v==="string"&&numCol(headers[j]||"")&&/^-?₹[\d,.]+$/.test(v)?Number(v.replace(/[₹,]/g,"")):v;
   return typeof currency==="number"&&Number.isFinite(currency)?'<c><v>'+currency+'</v></c>':'<c t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';
 }).join("")+'</row>';
 const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
 const files={
 "[Content_Types].xml":'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
 "_rels/.rels":'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
 "xl/workbook.xml":'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Accounts" sheetId="1" r:id="rId1"/></sheets></workbook>',
 "xl/_rels/workbook.xml.rels":'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
 "xl/worksheets/sheet1.xml":'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="'+headers.length+'" width="24" customWidth="1"/></cols><sheetData>'+rowXml([title],1)+rowXml(headers,2)+rows.map((r,i)=>rowXml(r,i+3)).join("")+'</sheetData></worksheet>'
 };
 const crcTable=Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?(n>>>1)^0xedb88320:n>>>1;return n>>>0;});
 const crc=data=>{let n=0xffffffff;for(const b of data)n=(n>>>8)^crcTable[(n^b)&255];return (n^0xffffffff)>>>0;};
 const parts=[],central=[];let offset=0,centralSize=0;
 const buffer=n=>{const bytes=new Uint8Array(n),v=new DataView(bytes.buffer);return{bytes,u16:(i,x)=>v.setUint16(i,x,true),u32:(i,x)=>v.setUint32(i,x,true)};};
 for(const [name,value] of Object.entries(files)){
   const n=enc.encode(name),data=enc.encode(declaration+value),checksum=crc(data),local=buffer(30),entry=buffer(46);
   local.u32(0,0x04034b50);local.u16(4,20);local.u16(12,33);local.u32(14,checksum);local.u32(18,data.length);local.u32(22,data.length);local.u16(26,n.length);
   entry.u32(0,0x02014b50);entry.u16(4,20);entry.u16(6,20);entry.u16(14,33);entry.u32(16,checksum);entry.u32(20,data.length);entry.u32(24,data.length);entry.u16(28,n.length);entry.u32(42,offset);
   parts.push(local.bytes,n,data);central.push(entry.bytes,n);offset+=30+n.length+data.length;centralSize+=46+n.length;
 }
 const end=buffer(22),count=Object.keys(files).length;end.u32(0,0x06054b50);end.u16(8,count);end.u16(10,count);end.u32(12,centralSize);end.u32(16,offset);
 return new Blob([...parts,...central,end.bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}
const PROOF_EXT={"application/pdf":"pdf","image/png":"png","image/jpeg":"jpg"};
function proofAction(record){return record.proofMime?{label:"Preview proof",disabled:false}:{label:"Attach proof",disabled:!!record.voidedAt};}
function validProofFile(file){return !!file&&file.size>0&&file.size<=1048576&&Object.hasOwn(PROOF_EXT,file.type);}
function create({request,downloadBlob}){
 const root=el("section",null,"ba-root");root.id="ndcBusinessAccounts";root.hidden=true;
 document.getElementById("appView").append(root);
 let loaded=false,loading=null,needsRender=false,rows=[],generation=0,month=today().slice(0,7),filter="all",section="vouchers",busy=false,erpReady=false,actionsReady=false,report="trial",ledgerName="Cash",reportFrom="",reportTo="";
 const path="/api/upload-portal/business-accounts";
 let accountBranchOptions=[["HO","HO"]],historyReady=false;
 let reconciliationPage=0;
 let customerReady=false,customerMode=false,recordMode=false,financeMode=false,selectedCustomerId="",financeReady=false,financeEditReady=false,financeStatus="all",financeParty="",financePeriod="all",financeFrom=today().slice(0,7)+"-01",financeTo=today();
 const title=el("div",null,"ba-heading");title.append(el("div","NEXT DIMENSION CUSTOMS · FINANCE","ba-eyebrow"),el("h2","Accounting workspace"),el("p","VaultSphere accounting logic · Integrated with DealerSphere · INR","muted"));root.append(title);
 const bar=el("div",null,"ba-toolbar"),monthInput=el("input");monthInput.type="month";monthInput.value=month;monthInput.setAttribute("aria-label","Accounting month");
 const exportBtn=el("button","Export Excel","secondary"),refresh=el("button","Refresh","secondary"),add=el("button","+ New entry","primary");
 bar.append(monthInput,add,refresh,exportBtn);root.append(bar);
 const nav=el("div",null,"ba-tabs"),body=el("div"),notice=el("p",null,"ba-message");notice.setAttribute("role","status");
 const tabs={dashboard:"Home",vouchers:"Accounts",journal:"Journal",ledgers:"Masters",financials:"Reports",register:"Controls",exports:"Exports"};
 for(const [k,v] of Object.entries(tabs)){const b=el("button",v,"quiet");b.dataset.key=k;b.onclick=()=>{section=k;render();};nav.append(b);}
 const loadError=el("section",null,"ba-card ba-load-error"),loadErrorTitle=el("strong","Unable to load accounts"),loadErrorMessage=el("p","","muted"),reloadData=el("button","Reload data","primary");
 loadError.hidden=true;loadError.setAttribute("role","alert");reloadData.type="button";loadError.append(loadErrorTitle,loadErrorMessage,reloadData);
 root.append(nav,notice,loadError,body);
 const form=el("form",null,"ba-form");form.hidden=true;root.insertBefore(form,nav);
 const fields={};let editing=null;
 function field(key,title,type="text",options){
   const label=el("label",title),input=options?el("select"):el("input");input.name=key;if(options){for(const [v,t] of options)input.add(new Option(t,v));}else input.type=type;
   label.append(input);form.append(label);fields[key]=input;return input;
 }
 const opts=x=>x.map(v=>[v,v]);
 const type=field("type","Register","select",Object.entries(labels));field("date","Transaction date","date").required=true;field("branchId","Branch","select",accountBranchOptions);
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
   for(const key of ["account","toAccount"]){const f=fields[key],previous=f.value;f.replaceChildren(new Option(key==="account"?"Select payment ledger (if paid)":"Select destination",""),...names.map(n=>new Option(accountLabel(n),n)));if(names.includes(previous))f.value=previous;}
 }
 function journalLine(prefill={}){
   if(lineHost.children.length>=20)return;
   const line=el("div",null,"ba-journal-line"),ledger=el("select"),debit=el("input"),credit=el("input");
   ledger.add(new Option("Select ledger",""));for(const [name,a] of chartOf(rows))ledger.add(new Option((a.label||name)+" · "+a.group,name));
   for(const [input,label] of [[debit,"Debit ₹"],[credit,"Credit ₹"]]){input.type="number";input.step=".01";input.min="0";input.max="1000000000";input.placeholder="0.00";input.setAttribute("aria-label",label);input.oninput=updateVoucherTotal;}
   for(const [label,input] of [["Ledger",ledger],["Debit ₹",debit],["Credit ₹",credit]]){const wrapper=el("label",label);wrapper.append(input);line.append(wrapper);}
   const remove=el("button","Remove","quiet");remove.type="button";remove.onclick=()=>{line.remove();updateVoucherTotal();};line.append(remove);
   lineHost.append(line);ledger.value=prefill.account||"";debit.value=prefill.debit?(prefill.debit/100).toFixed(2):"";credit.value=prefill.credit?(prefill.credit/100).toFixed(2):"";updateVoucherTotal();
 }
 const getLines=()=>[...lineHost.children].map(l=>{const [a,d,c]=l.querySelectorAll("select,input");return{account:a.value,debit:Math.round(Number(d.value||0)*100),credit:Math.round(Number(c.value||0)*100)};});
 function updateVoucherTotal(){const lines=getLines(),d=lines.reduce((n,l)=>n+l.debit,0),c=lines.reduce((n,l)=>n+l.credit,0);balanceNote.textContent="Debit "+money(d)+" · Credit "+money(c)+" · "+(d===c&&d>0?"Balanced":"Difference "+money(d-c));}
 addLine.onclick=()=>journalLine();
 const save=el("button","Post record","primary");save.type="submit";const cancel=el("button","Cancel","secondary");cancel.type="button";cancel.onclick=()=>{form.hidden=true;editing=null;};form.append(save,cancel);
 function configure(){const t=type.value,inv=invoiceTypes.includes(t);const visible=["type","date","branchId","description","notes","evidence"];
   if(!["settings","compliance","subscription","ledger","voucher"].includes(t))visible.push("amount","party","reference","category","account");
   if(inv)visible.push("gstin","sac","taxMode","rate","cgst","sgst","igst","postingAccount");
   if(inv||["receipt","supplierPayment","refund"].includes(t))visible.push("partyLedger");
   const allowed={sale:["Operating income","Other income"],creditNote:["Operating income","Other income"],purchase:["Direct costs","Current assets"],expense:["Operating expenses","Other expenses","Direct costs"],asset:["Fixed assets"]};
   const partyGroup=["sale","creditNote","receipt","refund"].includes(t)?"Receivables":"Payables";
   for(const [key,groups] of [["postingAccount",allowed[t]||[]],["partyLedger",[partyGroup]]]){
     const f=fields[key],previous=f.value,names=[...chartOf(rows).values()].filter(b=>groups.includes(b.group)).map(b=>b.name);
     f.replaceChildren(new Option("Standard ledger",""),...names.map(n=>new Option(accountLabel(n),n)));if(names.includes(previous))f.value=previous;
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
   for(const [k,v] of Object.entries(fields)){v.parentElement.hidden=!visible.includes(k);v.disabled=!visible.includes(k);}
   fields.description.parentElement.firstChild.textContent=t==="ledger"?"Ledger name":"Description / narration";
   fields.amount.parentElement.firstChild.textContent=inv?"Amount excluding GST (₹)":"Amount (₹)";
 }
 function calc(){const n=Math.round(Number(fields.amount.value||0)*100),tax=Math.round(n*Number(rate.value||0)/100),mode=fields.taxMode.value;fields.cgst.value=mode==="intra"?(Math.floor(tax/2)/100).toFixed(2):"0";fields.sgst.value=mode==="intra"?((tax-Math.floor(tax/2))/100).toFixed(2):"0";fields.igst.value=mode==="inter"?(tax/100).toFixed(2):"0";}
 for(const k of ["amount","rate","taxMode"])fields[k].addEventListener("input",calc);
 type.onchange=configure;
 let requestId="";
 const newId=()=>typeof crypto.randomUUID==="function"?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,"0")).join("");
 function open(t="sale",prefill={},record=null){
   if(!erpReady||record&&!actionsReady){notice.textContent="The server accounting update is required. Refresh after deployment.";return;}
   body.querySelector(".ba-edit-form")?.remove();editing=record;form.reset();lineHost.replaceChildren();refreshAccounts();fields.branchId.replaceChildren(...accountBranchOptions.map(([id,name])=>new Option(name,id)));fields.branchId.value=accountBranchOptions[0][0];type.value=t;fields.date.value=today();fields.taxMode.value="none";fields.itcStatus.value="pending";rate.value="18";
   configure();for(const [k,v] of Object.entries(prefill))if(fields[k])fields[k].value=v??"";
   configure();for(const k of ["postingAccount","partyLedger"])if(prefill[k])fields[k].value=prefill[k];
   if(record?.type==="voucher"){lineHost.replaceChildren();for(const l of record.lines||[])journalLine(l);}
   if(record&&invoiceTypes.includes(t)&&record.amount)rate.value=String(Math.round(((record.cgst||0)+(record.sgst||0)+(record.igst||0))*10000/record.amount)/100);
   type.disabled=!!record;if(record?.type==="voucher")fields.voucherType.disabled=true;
   save.textContent=record?"Save changes":"Post record";requestId=newId();form.hidden=false;form.scrollIntoView({block:"nearest"});
 }
 add.onclick=()=>{section="vouchers";render();};monthInput.onchange=()=>{if(monthInput.value){month=monthInput.value;reportFrom=reportTo="";render();}};refresh.onclick=()=>void load();
 form.onsubmit=async(e)=>{e.preventDefault();if(busy||!erpReady)return;const payload={requestId,type:type.value,taxMode:"none",itcStatus:""};for(const [k,v] of Object.entries(fields)){if(k==="rate"||v.parentElement.hidden)continue;payload[k]=["amount","cgst","sgst","igst","paid"].includes(k)?Math.round(Number(v.value||0)*100):v.value;}
   if(payload.type==="creditNote")payload.paid=0;
   if(payload.type==="voucher"){if(editing)payload.entryKind=editing.entryKind||"";payload.lines=getLines();const d=payload.lines.reduce((n,l)=>n+l.debit,0),c=payload.lines.reduce((n,l)=>n+l.credit,0);if(!d||d!==c||payload.lines.some(l=>!l.account||Boolean(l.debit)===Boolean(l.credit))||payload.lines.length<2){notice.textContent="Enter at least two valid ledger lines with equal total debits and credits.";return;}}

   busy=true;save.disabled=true;const seq=generation;try{await request(path+(editing?"/edit":""),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(editing?{id:editing._id,revision:editing.revision||0,record:payload}:payload)});if(seq!==generation)return;form.hidden=true;editing=null;await load();if(erpReady&&!root.hidden)notice.textContent="Record saved.";}catch(err){if(seq===generation)notice.textContent=err.message;}finally{busy=false;save.disabled=false;}
 };
 function heading(text){body.append(el("h3",text));}
 function paragraph(text){body.append(el("p",text,"muted"));}
 function cards(items){const wrap=el("div",null,"ba-grid");for(const [label,value] of items){const c=el("div",null,"ba-card");c.append(el("span",label,"muted"),el("strong",value));wrap.append(c);}body.append(wrap);}
 let lastPreview=null;
 const actionCell=make=>({baAction:true,make});
 const plain=v=>v?.baAction?"":v instanceof Node?v.textContent:String(v??"");
 function filteredRows(values,q){return values.filter(row=>row.some(v=>!v?.baAction&&!(v instanceof Node&&v.dataset?.baAction)&&plain(v).toLowerCase().includes(q.toLowerCase())));}
 async function excel(headers,values,title){
   try{
     const data=xlsxBytes(["S.No.",...headers],values.map((row,i)=>[i+1,...row.map(plain)]),title),filename="NDC-Accounts-"+month+".xlsx";
     if(typeof window.NdcDownload?.save==="function"){
       if(data.size>70000000)throw Error("Report too large. Narrow the date range.");
       const url=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error("Cannot prepare Excel file."));reader.readAsDataURL(data);});
       if(window.NdcDownload.save(url,filename)===false)throw Error("Native Excel download failed.");
     }else downloadBlob(data,filename);
     notice.textContent="Excel exported.";
   }catch(e){notice.textContent=e.message||"Excel export failed.";}
 }
 let displayChart=new Map(),rowIndex=new Map();
 const accountLabel=name=>displayChart.get(name)?.label||name||"";
 const recordById=id=>rowIndex.get(id);
 function menu(items,label="Row actions"){
   const details=el("details",null,"ba-row-menu");details.dataset.baAction="true";
   const summary=el("summary","⋮");summary.setAttribute("aria-label",label);details.append(summary);
   const positionMenu=()=>{if(!details.open)return;const rect=summary.getBoundingClientRect(),list=details.querySelector(".ba-menu-items"),vw=document.documentElement.clientWidth,vh=window.innerHeight||document.documentElement.clientHeight;
     const width=Math.min(280,Math.max(180,list.scrollWidth+14)),left=Math.max(12,Math.min(rect.right-width,vw-width-12)),spaceBelow=vh-rect.bottom-12,spaceAbove=rect.top-12,above=spaceBelow<Math.min(260,items.length*46+16)&&spaceAbove>spaceBelow;
     const available=Math.max(80,above?spaceAbove:spaceBelow),height=Math.min(items.length*46+16,available);
     details.style.setProperty("--ba-menu-left",left+"px");details.style.setProperty("--ba-menu-top",(above?Math.max(8,rect.top-height-6):rect.bottom+6)+"px");details.style.setProperty("--ba-menu-height",available+"px");};
   const closeMenu=()=>{details.open=false;window.removeEventListener("scroll",positionMenu,true);window.removeEventListener("resize",positionMenu);document.removeEventListener("pointerdown",outsideMenu,true);};
   const outsideMenu=e=>{if(!details.contains(e.target))closeMenu();};
   details.addEventListener("toggle",()=>{if(details.open){document.querySelectorAll("#ndcBusinessAccounts .ba-row-menu[open]").forEach(other=>{if(other!==details)other.open=false;});positionMenu();window.addEventListener("scroll",positionMenu,true);window.addEventListener("resize",positionMenu);document.addEventListener("pointerdown",outsideMenu,true);}else{window.removeEventListener("scroll",positionMenu,true);window.removeEventListener("resize",positionMenu);document.removeEventListener("pointerdown",outsideMenu,true);}});

   const list=el("div",null,"ba-menu-items");for(const [name,fn,disabled] of items){const b=el("button",name,name==="Delete"?"ba-delete quiet":"quiet");b.type="button";b.disabled=!!disabled;b.onclick=e=>{e.stopPropagation();closeMenu();fn?.();};list.append(b);}details.append(list);return details;
 }
 // The same custom dialog classes used by the inventory deletion/reversal flow.
 const accountDialogs=new Set();
 function showAccountDialog(dialog){
   accountDialogs.add(dialog);document.body.append(dialog);
   dialog.addEventListener("close",()=>{accountDialogs.delete(dialog);dialog.remove();},{once:true});dialog.showModal();
 }
 async function mutate(suffix,payload,message,onError=error=>{notice.textContent=error;}){
   if(!actionsReady||busy){onError(busy?"Another accounting change is in progress.":"Accounting actions require the latest server update.");return false;}
   busy=true;const seq=generation;
   try{await request(path+suffix,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});if(seq===generation){await load();if(erpReady&&!root.hidden)notice.textContent=message;}return true;}
   catch(e){if(seq===generation)onError(e.message||"Accounting action failed.");return false;}finally{busy=false;}
 }
 function deleteDialog(r,isMaster){
   const dialog=el("dialog",null,"inv-dialog inv-history-dialog ba-action-dialog"),form=el("form"),title=el("h2",isMaster?"Delete account master":"Delete transaction");
   dialog.setAttribute("aria-label",title.textContent);
   const guidance=el("p",isMaster?"Delete "+(r.displayName||r.description)+". Linked transactions and folders containing children cannot be deleted.":"Remove this entire transaction from both debit and credit accounts and all reports.","muted");
   const warning=el("p","The original record and reason will remain in audit history.","inv-delete-warning");
   const label=el("label","Reason for deletion"),reason=el("input");reason.type="text";reason.placeholder="Explain why this record is being deleted";reason.required=true;reason.maxLength=500;label.append(reason);
   const actions=el("div",null,"inv-dialog-actions"),cancel=el("button","Cancel","secondary"),save=el("button","Delete","primary inv-delete-confirm"),status=el("p","","muted");status.setAttribute("role","alert");
   cancel.type="button";cancel.onclick=()=>dialog.close();save.type="submit";actions.append(cancel,save);form.append(title,guidance,warning,label,status,actions);dialog.append(form);
   dialog.addEventListener("cancel",e=>{if(save.disabled)e.preventDefault();});showAccountDialog(dialog);reason.focus();
   form.onsubmit=async e=>{e.preventDefault();const why=reason.value.trim();if(!why){status.textContent="Enter a deletion reason.";return;}save.disabled=cancel.disabled=true;status.textContent="Deleting…";
     const ok=await mutate(isMaster?"/master/delete":"/void",{id:r._id,revision:r.revision||0,reason:why},isMaster?"Master deleted.":"Transaction deleted from all linked ledgers.",error=>{status.textContent=error;});
     if(ok){if(dialog.open)dialog.close();}else{save.disabled=cancel.disabled=false;}
   };
 }
 function attachProof(r){
   const dialog=el("dialog",null,"inv-dialog inv-history-dialog ba-action-dialog"),form=el("form"),title=el("h2","Attach supporting proof");
   dialog.setAttribute("aria-label","Attach supporting proof");
   const guidance=el("p","Select a PDF, PNG or JPEG file up to 1 MB. Saved proof is kept with the accounting record and cannot be overwritten.","muted"),label=el("label","Proof file"),picker=el("input");picker.type="file";picker.accept=Object.keys(PROOF_EXT).join(",");picker.required=true;label.append(picker);
   const status=el("p","","muted"),actions=el("div",null,"inv-dialog-actions"),cancel=el("button","Cancel","secondary"),save=el("button","Attach proof","primary");status.setAttribute("role","alert");cancel.type="button";cancel.onclick=()=>dialog.close();save.type="submit";actions.append(cancel,save);form.append(title,guidance,label,status,actions);dialog.append(form);
   dialog.addEventListener("cancel",e=>{if(save.disabled)e.preventDefault();});showAccountDialog(dialog);
   form.onsubmit=async e=>{e.preventDefault();const file=picker.files[0];if(!validProofFile(file)){status.textContent="Choose a PDF, PNG or JPEG up to 1 MB.";return;}
     if(busy){status.textContent="Another accounting change is in progress.";return;}busy=true;save.disabled=cancel.disabled=picker.disabled=true;status.textContent="Attaching proof…";const seq=generation;
     try{await request(path+"/proof?id="+encodeURIComponent(r._id),{method:"POST",headers:{"Content-Type":file.type},body:file});if(dialog.open)dialog.close();if(seq===generation){await load();if(erpReady&&!root.hidden)notice.textContent="Proof attached. Select Preview proof to view it.";}}
     catch(error){status.textContent=error.message||"Unable to attach proof.";save.disabled=cancel.disabled=picker.disabled=false;}finally{busy=false;}
   };
 }
 async function previewProof(r){
   const mime=r.proofMime,ext=PROOF_EXT[mime];if(!ext){notice.textContent="Unsupported proof format.";return;}
   // Match the existing fullscreen document viewer; use the bundled PDF.js renderer
   // on Android, where embedding a PDF in an iframe is not reliably supported.
   const dialog=el("dialog",null,"native-preview-dialog ba-proof-preview"),header=el("header",null,"native-preview-header"),title=el("strong","Account proof · "+(r.description||"Document"),"native-preview-title"),close=el("button","Close","quiet native-preview-close"),download=el("button","Download","quiet native-preview-close"),content=el("div",null,"native-preview-content"),status=el("p","Loading proof…","ba-proof-status");
   dialog.setAttribute("aria-label","Accounting proof preview");close.type=download.type="button";close.onclick=()=>dialog.close();download.disabled=true;header.append(title,download,close);content.append(status);dialog.append(header,content);
   let closed=false,source="",task=null,renderTask=null,blob=null;
   dialog.addEventListener("close",()=>{closed=true;renderTask?.cancel();if(task)void task.destroy().catch(()=>{});if(source)URL.revokeObjectURL(source);},{once:true});
   showAccountDialog(dialog);close.focus();
   download.onclick=async()=>{if(!blob)return;try{const filename="account-proof."+ext;if(typeof window.NdcDownload?.save==="function"){const url=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error("Unable to prepare proof download."));reader.readAsDataURL(blob);});if(window.NdcDownload.save(url,filename)===false)throw Error("Download unavailable.");}else downloadBlob(blob,filename);}catch(e){status.textContent=e.message;content.prepend(status);}};
   try{
     const data=await request(path+"/proof?id="+encodeURIComponent(r._id),{cache:"no-store"},true);
     if(closed)return;if(!data?.size)throw Error("Saved proof is empty.");
     blob=data.slice(0,data.size,mime);download.disabled=false;status.remove();
     if(mime==="application/pdf"&&typeof window.NdcDownload!=="undefined"){
       content.classList.add("ba-proof-pdf-content");const pdfjs=window.pdfjsLib;if(!pdfjs?.getDocument)throw Error("PDF renderer unavailable. Use Download to open the proof.");
       pdfjs.GlobalWorkerOptions.workerSrc="/upload/vendor/pdf.worker.min.js?v=3.11.174-20261202a";
       const bytes=new Uint8Array(await blob.arrayBuffer());if(closed)return;task=pdfjs.getDocument({data:bytes,isEvalSupported:false,useWorkerFetch:false});const pdf=await task.promise;if(closed)return;
       const pager=el("div",null,"ba-proof-pager"),prev=el("button","Previous","secondary"),next=el("button","Next","secondary"),pageLabel=el("span"),canvas=el("canvas");prev.type=next.type="button";pager.append(prev,pageLabel,next);content.append(pager,canvas);let page=1;
       const draw=async()=>{prev.disabled=next.disabled=true;pageLabel.textContent="Page "+page+" of "+pdf.numPages;try{const p=await pdf.getPage(page);if(closed)return;const base=p.getViewport({scale:1}),width=Math.max(240,content.clientWidth||window.innerWidth),viewport=p.getViewport({scale:Math.min(2,width*Math.min(window.devicePixelRatio||1,2)/base.width,2400/Math.max(base.width,base.height))});canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);canvas.setAttribute("aria-label","PDF page "+page+" of "+pdf.numPages);renderTask=p.render({canvasContext:canvas.getContext("2d",{alpha:false}),viewport,background:"#fff"});await renderTask.promise;p.cleanup();}catch(e){if(!closed){status.textContent="Unable to preview PDF: "+e.message;content.prepend(status);}}finally{renderTask=null;if(!closed){prev.disabled=page<=1;next.disabled=page>=pdf.numPages;}}};
       prev.onclick=()=>{if(page>1){page--;void draw();}};next.onclick=()=>{if(page<pdf.numPages){page++;void draw();}};await draw();
     }else{
       source=URL.createObjectURL(blob);const viewer=el(mime==="application/pdf"?"iframe":"img",null,mime==="application/pdf"?"native-preview-pdf":"native-preview-image");viewer.src=source;if(mime==="application/pdf")viewer.title="Accounting proof PDF";else viewer.alt="Accounting proof image";content.append(viewer);
     }
   }catch(error){if(!closed){status.textContent=error.message||"Unable to preview saved proof.";content.prepend(status);}}
 }
 function openProof(r){if(r.proofMime)void previewProof(r);else if(!r.voidedAt)attachProof(r);}
 function masterMenu(item){
   const r=recordById(item.id);
   if(!r)return menu([["System account — protected",null,true]],"Protected account actions");
   if(r.voidedAt||["trLedger","trFolder","trFinanceLedger","trFinanceFolder"].includes(r.sourceKind))return menu([["View history",()=>recordHistory(r),!historyReady],["System account — protected or voided",null,true]],"Protected account actions");
   return menu([["View history",()=>recordHistory(r),!historyReady],["Edit",()=>editMaster(r),!actionsReady],["Delete",()=>deleteDialog(r,true),!actionsReady]],"Actions for "+(item.label||item.name));
 }
 function editMaster(r){
   form.hidden=true;const editor=el("form",null,"ba-form ba-edit-form"),folders=masterOf(rows);
   const validParent=f=>{if(f.group!==r.ledgerGroup)return false;if(r.type!=="master")return true;const seen=new Set();let n=f.name;while(n&&!seen.has(n)){if(n===r.description)return false;seen.add(n);n=folders.get(n)?.parent;}return true;};
   const name=inputField(editor,"Name","text",r.displayName||r.description),parent=selectField(editor,"Parent master",[...folders.values()].filter(validParent).map(f=>[f.name,masterPath(folders,f.name)]),r.parentMaster||r.ledgerGroup);name.required=true;name.maxLength=80;parent.required=true;const branch=branchField(editor,r.branchId);
   const save=el("button","Save changes","primary"),cancel=el("button","Cancel","secondary");save.type="submit";cancel.type="button";cancel.onclick=()=>editor.remove();editor.append(save,cancel);
   body.querySelector(".ba-edit-form")?.remove();body.prepend(editor);editor.scrollIntoView({block:"nearest"});editor.onsubmit=e=>{e.preventDefault();void mutate("/edit",{id:r._id,revision:r.revision||0,record:{displayName:name.value,parentMaster:parent.value,branchId:branch.value}},"Master updated.");};

 }
 function recordHistory(r){
   const dialog=el("dialog",null,"inv-dialog inv-history-dialog ba-action-dialog"),host=el("div",null,"ba-card"),events=el("div"),actions=el("div",null,"ba-toolbar"),close=el("button","Close","secondary");
   dialog.setAttribute("aria-label","Record history");host.append(el("h2","Record history"),el("strong",r.recordId||"Record"),el("p",[r.description,r.branchName||"HO",r.date].filter(Boolean).join(" · "),"muted"),events,actions);
   const master=["master","ledger"].includes(r.type),protectedRecord=["trInvoice","trLedger","trFolder","trFinanceLedger","trFinanceFolder","trFinanceReceipt"].includes(r.sourceKind),item=financePending(rows).find(x=>x.allocation._id===r._id);
   const action=(label,fn,disabled=false)=>{const b=el("button",label,"secondary");b.type="button";b.disabled=disabled;b.onclick=()=>{dialog.close();fn();};actions.append(b);};
   if(!r.voidedAt){if(item)action("Edit",()=>editFinanceAllocation(item),!actionsReady||!financeEditReady);else if(!protectedRecord)action("Edit",()=>master?editMaster(r):editRecord(r),!actionsReady);
   if(!protectedRecord||r.sourceKind==="trFinanceReceipt")action("Delete",()=>deleteDialog(r,master),!actionsReady||!!item?.payments.length);
   if(item&&item.pending>0)action("Receipt entry",()=>financeReceiveDialog(item),!financeReady);}
   close.type="button";close.onclick=()=>dialog.close();actions.append(close);dialog.append(host);showAccountDialog(dialog);
   events.append(el("p","Loading chronological history…","muted"));
   void request(path+"/history?id="+encodeURIComponent(r._id),{cache:"no-store"}).then(data=>{events.replaceChildren();for(const e of data.events||data.history||[]){const b=el("section",null,"ba-card");let when=e.at||"";if(when&&String(when).length>10){const d=new Date(when);if(!isNaN(d))when=d.toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"medium"});}else if(when)when+=" · Time unavailable";b.append(el("strong",e.type||e.action||e.event||"Event"),el("p",when||"Date/time unavailable","muted"),el("p","User: "+(e.actor||"Unknown")+(e.actorId&&e.actorId!==e.actor?" · ID: "+e.actorId:"")));if(e.details)b.append(el("p",typeof e.details==="string"?e.details:JSON.stringify(e.details)));if(e.recordId)b.append(el("p",e.recordId,"muted"));events.append(b);}if(!events.children.length)events.append(el("p","No recorded history."));}).catch(e=>{events.replaceChildren(el("p",e.message||"Unable to load history."));});
 }
 function customerEditItems(r){return r.customerId&&!document.body.classList.contains("ndc-deny-editCustomers")?[["Edit customer details",()=>{if(typeof window.NdcEditCustomer==="function")return window.NdcEditCustomer(r.customerId);const message="Customer editor unavailable. Refresh this page or update the NDC Cloud app.";if(typeof window.ndcWorkspaceDialog==="function")void window.ndcWorkspaceDialog(message,{title:"Edit customer"});else notice.textContent=message;},false]]:[];}
 function transactionMenu(id){
   const r=recordById(id);if(!r)return "";
   const proof=proofAction(r),items=[["View history",()=>recordHistory(r),!historyReady],...customerEditItems(r)];
   if(!r.voidedAt&&!["trInvoice","trFinanceAllocation","trFinanceReceipt"].includes(r.sourceKind))items.push(["Edit",()=>editRecord(r),!actionsReady]);
   if(!proof.disabled)items.push([proof.label,()=>openProof(r),!erpReady]);
   if(!r.voidedAt&&r.sourceKind!=="trInvoice")items.push(["Delete",()=>deleteDialog(r,false),!actionsReady]);
   return items.length?menu(items,"Transaction actions"):"";
 }
 function editRecord(r){
   // Existing source record is edited as a whole; preserve type, evidence and references.
   const prefill={...r};for(const k of ["amount","cgst","sgst","igst","paid"])prefill[k]=((r[k]||0)/100).toFixed(2);
   if(r.type==="voucher"&&r.lines?.length===2&&r.lines.some(l=>l.debit)&&r.lines.some(l=>l.credit)){
     form.hidden=true;const editor=el("form",null,"ba-form ba-edit-form"),chart=chartOf(rows),choices=[["","Select account"],...[...chart].map(([n,a])=>[n,a.label||n])];
     const debit=selectField(editor,"Debit account",choices,r.lines.find(l=>l.debit).account),credit=selectField(editor,"Credit account",choices,r.lines.find(l=>l.credit).account),amount=inputField(editor,"Amount (₹)","number",(r.lines.find(l=>l.debit).debit/100).toFixed(2)),d=inputField(editor,"Date","date",r.date),desc=inputField(editor,"Particulars","text",r.description),ref=inputField(editor,"Reference (optional)","text",r.reference||"");
     const branch=branchField(editor,r.branchId);amount.min=".01";amount.step=".01";amount.required=d.required=debit.required=credit.required=true;desc.maxLength=180;ref.maxLength=180;
     const submit=el("button","Save changes","primary"),cancelEdit=el("button","Cancel","secondary");submit.type="submit";cancelEdit.type="button";cancelEdit.onclick=()=>editor.remove();editor.append(submit,cancelEdit);
     body.querySelector(".ba-edit-form")?.remove();body.prepend(editor);editor.scrollIntoView({block:"nearest"});
     editor.onsubmit=e=>{e.preventDefault();const n=Math.round(Number(amount.value)*100);if(!Number.isSafeInteger(n)||n<=0||debit.value===credit.value){notice.textContent="Choose two different accounts and a positive amount.";return;}void mutate("/edit",{id:r._id,revision:r.revision||0,record:{type:"voucher",date:d.value,branchId:branch.value,description:desc.value,reference:ref.value,lines:[{account:debit.value,debit:n,credit:0},{account:credit.value,debit:0,credit:n}]}},"Transaction updated in all linked ledgers.");};
   }else open(r.type,prefill,r);
 }
 function ledgerMenu(name){return menu([["View transactions",()=>{ledgerName=name;report="ledger";section="financials";render();}]],"View ledger actions");}
 function invoiceMenu(row){return menu([["View source entries",()=>{const host=el("div");body.querySelector(".ba-invoice-sources")?.remove();host.className="ba-invoice-sources";body.append(host);host.append(el("h3","Source records · "+(row.reference||row.party||row.description)));const matching=rows.filter(r=>!r.voidedAt&&(r._id===row._id||row.reference&&row.party&&r.reference===row.reference&&r.party===row.party));table(["Date","Type","Particulars","Record ID","Actions"],matching.map(r=>[r.date,labels[r.type]||r.type,r.description,r.recordId,transactionMenu(r._id)]),host);host.scrollIntoView({block:"nearest"});}]],"Invoice source actions");}
 function sourceReference(v){return [v.reference,v.sourceRef].filter(Boolean).join(" · ")||"—";}
 function recordCode(id){return recordById(id)?.recordId||"—";}
 function transactionValues(v){return [v.date,v.type,v.description,v.lines.filter(l=>l.debit).map(l=>accountLabel(l.account)).join(", "),v.lines.filter(l=>l.credit).map(l=>accountLabel(l.account)).join(", "),money(v.lines.reduce((n,l)=>n+l.debit,0)),recordCode(v.id),actionCell(()=>transactionMenu(v.id))];}
 function table(headers,values,host=body){
   const ri=headers.findIndex(h=>/^record ?id$/i.test(h));if(ri>=0&&!headers.some(h=>/^branch$/i.test(h))){const di=headers.findIndex(h=>/^(date|invoice date|allocation date|due date)$/i.test(h)),at=di>=0?di+1:ri+1,byCode=new Map(rows.filter(r=>r.recordId).map(r=>[r.recordId,r]));headers=[...headers];headers.splice(at,0,"Branch");values=values.map(line=>{const copy=[...line],r=byCode.get(line[ri]);copy.splice(at,0,r?(r.branchName||"HO"):"");return copy;});}

   const panel=el("section",null,"inv-panel inv-report-preview ba-preview"),heading=el("div",null,"inv-section-title inv-report-preview-heading ba-toolbar"),search=el("input"),out=el("div"),pager=el("div",null,"ba-toolbar");
   heading.append(el("h3","Report preview"));search.type="search";search.placeholder="Search any value in report rows";search.setAttribute("aria-label","Search report preview rows");heading.append(search);
   const exp=el("button","Export Excel","secondary");heading.append(exp);panel.append(heading,out,pager);host.append(panel);
   let page=0,matching=values;
   const draw=()=>{out.replaceChildren();pager.replaceChildren();const count=Math.max(1,Math.ceil(matching.length/10));page=Math.min(page,count-1);
     const wrap=el("div",null,"ba-scroll"),t=el("table"),head=el("thead"),hr=el("tr");["S.No.",...headers].forEach(x=>hr.append(el("th",x)));head.append(hr);t.append(head);const b=el("tbody");
     matching.slice(page*10,page*10+10).forEach((line,i)=>{const tr=el("tr");tr.append(el("td",String(page*10+i+1)));for(const [index] of headers.entries()){const v=line[index];const td=el("td");if(v?.baAction){const action=v.make();if(action instanceof Node)td.append(action);}else if(v instanceof Node)td.append(v);else td.textContent=plain(v);tr.append(td);}b.append(tr);});t.append(b);wrap.append(t);out.append(wrap);
     if(!matching.length)out.append(el("p","No matching records.","muted"));
     const prev=el("button","Previous","secondary"),next=el("button","Next","secondary");prev.disabled=page===0;next.disabled=page===count-1;prev.onclick=()=>{page--;draw();};next.onclick=()=>{page++;draw();};pager.append(prev,el("span",matching.length+" records · Page "+(page+1)+" of "+count,"muted"),next);
   };
   search.oninput=()=>{matching=filteredRows(values,search.value.trim());page=0;draw();};
   const exportIndices=headers.map((h,i)=>h==="Actions"?-1:i).filter(i=>i>=0);lastPreview=()=>excel(exportIndices.map(i=>headers[i]),matching.map(row=>exportIndices.map(i=>row[i])),section==="financials"?"Accounts · "+report+" · "+(reportFrom||month)+" to "+(reportTo||month):"Accounts · "+month);exp.onclick=lastPreview;draw();
 }
 function branchField(host,id){return selectField(host,"Branch",accountBranchOptions,accountBranchOptions.some(([key])=>key===id)?id:accountBranchOptions[0][0]);}
 function selectField(host,label,choices,value=""){
   const wrap=el("label",label),control=el("select");for(const [v,t] of choices)control.add(new Option(t,v));control.value=value;wrap.append(control);host.append(wrap);return control;
 }
 function inputField(host,label,type="text",value=""){
   const wrap=el("label",label),control=el("input");control.type=type;control.value=value;wrap.append(control);host.append(wrap);return control;
 }
 async function postSimple(payload,button){
   if(busy)return;if(!erpReady){notice.textContent="Accounting server update required. Refresh after deployment.";return;}busy=true;button.disabled=true;const seq=generation;
   try{await request(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});if(seq===generation){await load();if(erpReady&&!root.hidden)notice.textContent="Entry saved.";}}
   catch(e){if(seq===generation)notice.textContent=e.message;}finally{busy=false;button.disabled=false;}
 }
 function financeAllocationDialog(c){
   const available=c.pending??0;
   const dialog=el("dialog",null,"inv-dialog inv-history-dialog ba-action-dialog"),editor=el("form",null,"ba-form"),status=el("p","","muted"),actions=el("div",null,"inv-dialog-actions");
   dialog.setAttribute("aria-label","Allocate finance pending");editor.append(el("h2","Allocate finance pending"),el("p",c.name+" · "+c.chassis),el("strong","Financier: "+c.financier),el("p","Customer outstanding: "+money(available),"muted"));
   const amount=inputField(editor,"Finance pending amount (₹)","number",(available/100).toFixed(2)),d=inputField(editor,"Allocation date","date",today());amount.required=d.required=true;amount.min=".01";amount.max=(available/100).toFixed(2);amount.step=".01";d.max=today();
   const branch=branchField(editor);const label=el("label"),confirm=el("input");confirm.type="checkbox";confirm.required=true;label.append(confirm,document.createTextNode(" I confirm the financier owes this amount to the dealership."));editor.append(label,el("p","This transfers the outstanding amount from the customer to the financier's receivable ledger. No cash or income is posted. Before invoice posting, this credits the customer account as an advance/commitment.","muted"),status);
   const cancel=el("button","Cancel","secondary"),save=el("button","Save allocation","primary");cancel.type="button";save.type="submit";cancel.onclick=()=>dialog.close();actions.append(cancel,save);editor.append(actions);dialog.append(editor);showAccountDialog(dialog);const requestId=newId();
   dialog.addEventListener("cancel",e=>{if(save.disabled)e.preventDefault();});editor.onsubmit=async e=>{e.preventDefault();const n=Math.round(Number(amount.value)*100);if(!confirm.checked||!Number.isSafeInteger(n)||n<=0||n>available){status.textContent="Confirm the obligation and enter a valid pending amount.";return;}save.disabled=cancel.disabled=true;const ok=await mutate("/customer/"+encodeURIComponent(c.id)+"/finance",{requestId,date:d.value,branchId:branch.value,amount:n,confirmed:true},"Finance pending allocated to "+c.financier+".",error=>{status.textContent=error;});if(ok){if(dialog.open)dialog.close();}else save.disabled=cancel.disabled=false;};
 }
 function financeReceiveDialog(item){
   const a=item.allocation,dialog=el("dialog",null,"inv-dialog inv-history-dialog ba-action-dialog"),editor=el("form",null,"ba-form"),status=el("p","","muted"),actions=el("div",null,"inv-dialog-actions");
   dialog.setAttribute("aria-label","Receive finance payment");editor.append(el("h2","Receive finance payment"),el("p",a.party+" · "+a.financeChassis),el("strong",a.financeName),el("p","Remaining pending: "+money(item.pending),"muted"));
   const bank=selectField(editor,"Bank / payment account",[["","Select bank account"],...[...chartOf(rows).values()].filter(x=>x.group==="Cash & bank"&&x.name!=="Cash").map(x=>[x.name,x.label||x.name])],"Bank"),amount=inputField(editor,"Received amount (₹)","number",(item.pending/100).toFixed(2)),d=inputField(editor,"Payment date","date",today()),utr=inputField(editor,"UTR / transaction reference");bank.required=amount.required=d.required=utr.required=true;amount.min=".01";amount.max=(item.pending/100).toFixed(2);amount.step=".01";d.min=a.date;d.max=today();utr.maxLength=100;
   const branch=branchField(editor);const label=el("label","Payment proof (optional)"),file=el("input");file.type="file";file.accept=Object.keys(PROOF_EXT).join(",");label.append(file);editor.append(label,el("p","PDF, PNG or JPEG up to 1 MB. You can also attach a proof after saving.","muted"),status);
   const cancel=el("button","Cancel","secondary"),save=el("button","Save receipt","primary");cancel.type="button";save.type="submit";cancel.onclick=()=>dialog.close();actions.append(cancel,save);editor.append(actions);dialog.append(editor);showAccountDialog(dialog);const requestId=newId();
   dialog.addEventListener("cancel",e=>{if(save.disabled)e.preventDefault();});editor.onsubmit=async e=>{e.preventDefault();if(busy||!financeReady)return;const n=Math.round(Number(amount.value)*100),proof=file.files[0];if(!bank.value||!utr.value.trim()||!Number.isSafeInteger(n)||n<=0||n>item.pending){status.textContent="Enter a bank account, UTR and amount up to the pending balance.";return;}if(proof&&!validProofFile(proof)){status.textContent="Select a PDF, PNG or JPEG up to 1 MB.";return;}
     busy=true;save.disabled=cancel.disabled=true;const seq=generation;let proofError=false,saved=false;try{const result=await request(path+"/finance/receive",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({requestId,allocationId:a._id,account:bank.value,date:d.value,branchId:branch.value,utr:utr.value.trim(),amount:n})});saved=true;
       if(proof){try{if(!result.id)throw Error("Missing receipt ID");await request(path+"/proof?id="+encodeURIComponent(result.id),{method:"POST",headers:{"Content-Type":proof.type},body:proof});}catch{proofError=true;}}
       if(dialog.open)dialog.close();if(seq===generation){await load();if(erpReady&&!root.hidden)notice.textContent=proofError?"Receipt saved. Proof upload failed; attach it from payment history.":"Finance receipt saved and reconciled.";}
     }catch(error){if(saved){if(dialog.open)dialog.close();if(seq===generation)notice.textContent="Receipt saved. Refresh Accounts to review the payment.";}else{status.textContent=error.message||"Unable to save payment. Retry the same receipt.";save.disabled=cancel.disabled=false;}}finally{busy=false;}
   };
 }
 function financeHistory(item){
   const a=item.allocation,dialog=el("dialog",null,"inv-dialog inv-history-dialog ba-action-dialog"),host=el("div",null,"ba-card"),close=el("button","Close","secondary");dialog.setAttribute("aria-label","Finance payment history");host.append(el("h2","Finance payment history"),el("p",a.party+" · "+a.financeName),el("strong","Pending: "+money(item.pending)),el("p","Allocation · "+a.date+" · "+money(item.allocated),"muted"));
   const showRecord=r=>{const block=el("section",null,"ba-card"),actions=el("div",null,"ba-toolbar"),proof=proofAction(r),p=el("button",proof.label,"secondary"),remove=el("button","Void transaction","secondary");p.type=remove.type="button";p.disabled=proof.disabled||!erpReady;p.onclick=()=>{if(!r.proofMime)dialog.close();openProof(r);};remove.disabled=!actionsReady;remove.onclick=()=>{dialog.close();deleteDialog(r,false);};actions.append(p,remove,menu([["View history",()=>{dialog.close();recordHistory(r);},!historyReady]],"Receipt actions"));block.append(el("strong",money(financeAmount(r))),el("p",[r.date,r.reference,r.lines?.find(l=>l.debit)?.account&&accountLabel(r.lines.find(l=>l.debit).account)].filter(Boolean).join(" · "),"muted"),actions);return block;};
   if(!item.payments.length)host.append(el("p","No finance disbursement received yet.","muted"));else for(const r of [...item.payments].sort((x,y)=>x.date.localeCompare(y.date)))host.append(showRecord(r));
   const voidAllocation=el("button","Void allocation","secondary");voidAllocation.type="button";voidAllocation.disabled=!actionsReady||item.payments.length>0;voidAllocation.onclick=()=>{dialog.close();deleteDialog(a,false);};close.type="button";close.onclick=()=>dialog.close();host.append(voidAllocation,close);dialog.append(host);showAccountDialog(dialog);
 }
 function editFinanceAllocation(item){
   const a=item.allocation,dialog=el("dialog",null,"inv-dialog inv-history-dialog ba-action-dialog"),editor=el("form",null,"ba-form"),status=el("p","","muted"),actions=el("div",null,"inv-dialog-actions");
   dialog.setAttribute("aria-label","Edit finance allocation");editor.append(el("h2","Edit finance allocation"),el("p",a.party+" · "+a.financeChassis),el("strong","Financier: "+a.financeName),el("p","Already received: "+money(item.received),"muted"));
   const amount=inputField(editor,"Allocated amount (₹)","number",(item.allocated/100).toFixed(2)),d=inputField(editor,"Allocation date","date",a.date);amount.required=d.required=true;const branch=branchField(editor,a.branchId);amount.min=String(Math.max(1,item.received)/100);amount.step=".01";d.max=today();
   const cancel=el("button","Cancel","secondary"),save=el("button","Save changes","primary");cancel.type="button";save.type="submit";cancel.onclick=()=>dialog.close();actions.append(cancel,save);editor.append(status,actions);dialog.append(editor);showAccountDialog(dialog);
   editor.onsubmit=async e=>{e.preventDefault();const n=Math.round(Number(amount.value)*100);if(!Number.isSafeInteger(n)||n<=0||n<item.received){status.textContent="Enter an amount not less than payments already received.";return;}save.disabled=cancel.disabled=true;const ok=await mutate("/finance/edit",{allocationId:a._id,revision:a.revision||0,date:d.value,branchId:branch.value,amount:n},"Finance allocation updated.",error=>{status.textContent=error;});if(ok){if(dialog.open)dialog.close();}else save.disabled=cancel.disabled=false;};
 }
 function financeReport(to,entryMode=false){
   paragraph("Customer-wise finance allocations. Payments reconcile against each linked allocation.");
   if(!financeReady){paragraph("Finance pendings require the latest server update. Refresh Accounts after deployment.");return;}
   const current=new Map(financePending(rows).map(x=>[x.allocation._id,x])),bar=el("div",null,"ba-form");
   const folders=masterOf(rows),root=rows.find(r=>!r.voidedAt&&r.sourceKind==="trFinanceFolder")?.description||[...folders.values()].find(f=>f.group==="Receivables"&&/^finance companies(?: \(receivables\))?$/i.test(f.name))?.name;
   const inside=name=>{const seen=new Set();while(name&&!seen.has(name)){if(name===root)return true;seen.add(name);name=folders.get(name)?.parent;}return false;};
   const names=[...new Set([...rows.filter(r=>r.type==="ledger"&&!r.voidedAt&&(r.sourceKind==="trFinanceLedger"||inside(r.parentMaster))).map(r=>r.displayName||r.description),...Array.from(current.values(),x=>x.allocation.financeName)].filter(Boolean))].sort((a,b)=>a.localeCompare(b));
   const company=selectField(bar,"Financier",[["","All financiers"],...names.map(n=>[n,n])],names.includes(financeParty)?financeParty:"");
   const q=inputField(bar,"Search financiers","search"),suggestions=el("div",null,"ba-toolbar");q.placeholder="Type financier name";bar.append(suggestions);
   const status=selectField(bar,"Finance cases",[["all","All lists"],["Pending","Pending customer finance payments"],["Closed","Paid customers"],["Partial","Partially received"],["Review","Review"]],financeStatus);
   const period=entryMode?selectField(bar,"Time period",[["all","All time"],["month","This month"],["today","Today"],["custom","Custom date range"]],financePeriod):null;
   const from=entryMode?inputField(bar,"From","date",financeFrom):null,end=entryMode?inputField(bar,"To","date",financeTo):null;
   const out=el("div"),summary=el("div",null,"ba-toolbar"),error=el("p","","muted");body.append(bar,error,summary,out);
   function draw(){out.replaceChildren();summary.replaceChildren();error.textContent="";let start="",asOf=to;
     if(entryMode){const mode=period.value;from.disabled=end.disabled=mode!=="custom";if(mode==="today")start=asOf=today();else if(mode==="month"){start=today().slice(0,7)+"-01";asOf=today();}else if(mode==="custom"){start=from.value;asOf=end.value;if(!start||!asOf||start>asOf){error.textContent="Choose a valid date range.";return;}}else asOf=today();}
     const filtered=financePending(rows,asOf).filter(x=>(!start||x.allocation.date>=start)&&(status.value==="all"||status.value==="Pending"&&x.pending>0||status.value!=="Pending"&&x.status===status.value)&&(!company.value||x.allocation.financeName===company.value));
     for(const [label,value] of [["Allocated",filtered.reduce((n,x)=>n+x.allocated,0)],["Received",filtered.reduce((n,x)=>n+x.received,0)],["Pending",filtered.reduce((n,x)=>n+x.pending,0)]])summary.append(el("strong",label+": "+money(value)));
     table(["Record ID","Customer","Chassis","Invoice","Financier","Allocated","Received","Pending","Status","Allocation date","Actions"],filtered.map(x=>{const a=x.allocation,latest=current.get(a._id);return [a.recordId,a.party,a.financeChassis,a.financeInvoiceReference,a.financeName,money(x.allocated),money(x.received),money(x.pending),x.status,a.date,actionCell(()=>menu([["Edit",()=>editFinanceAllocation(latest),!actionsReady||!financeEditReady||!latest],["Delete",()=>deleteDialog(a,false),!actionsReady||!latest||latest.payments.length>0],["Payment update",()=>latest.pending>0?financeReceiveDialog(latest):financeHistory(latest),!actionsReady||!latest||latest.pending<0],["Payment history",()=>financeHistory(latest||x),false],["View history",()=>recordHistory(a),!historyReady],...customerEditItems(a)],"Finance actions"))];}),out);
     if(!filtered.length)out.append(el("p","No matching finance cases.","muted"));
   }
   const choose=name=>{company.value=name;financeParty=name;q.value=name;suggestions.replaceChildren();draw();};
   q.oninput=()=>{suggestions.replaceChildren();const term=q.value.trim().toLowerCase();if(!term)return;for(const n of names.filter(n=>n.toLowerCase().includes(term))){const b=el("button",n,"secondary");b.type="button";b.onclick=()=>choose(n);suggestions.append(b);}};
   company.onchange=()=>{financeParty=company.value;q.value="";suggestions.replaceChildren();draw();};status.onchange=()=>{financeStatus=status.value;draw();};
   if(period){period.onchange=()=>{financePeriod=period.value;draw();};from.onchange=end.onchange=()=>{financeFrom=from.value;financeTo=end.value;draw();};}draw();
 }
 function customerReceiptPanel(){
   const panel=el("section",null,"ba-card"),searchForm=el("form",null,"ba-form"),q=inputField(searchForm,"Find TR customer (name, phone, ID, chassis or engine)","search"),find=el("button","Search customers","secondary"),results=selectField(searchForm,"Select customer",[["","Search or select a customer"]]),details=el("div"),message=el("p","","muted");
   panel.append(el("h3","Customer receipt"),el("p","Select from the customer name – Customer ID list, or search by name, phone, ID, chassis, engine or invoice number.","muted"),searchForm,message,details);body.append(panel);
   find.type="submit";searchForm.append(find);results.required=false;let searchSeq=0,detailSeq=0;
   const active=()=>panel.isConnected;
   const customerPath=id=>path+"/customer/"+encodeURIComponent(id);
   async function search(){const seq=++searchSeq;find.disabled=true;message.textContent="Searching customers…";try{const data=await request(path+"/customers?q="+encodeURIComponent(q.value.trim()),{cache:"no-store"});if(!active()||seq!==searchSeq)return;const previousLabel=results.selectedOptions[0]?.textContent;results.replaceChildren(new Option("Select customer",""));for(const c of data.customers||[])results.add(new Option([c.name,c.customerCode||"ID pending"].filter(Boolean).join(" – "),c.id));if(selectedCustomerId&&![...results.options].some(o=>o.value===selectedCustomerId))results.add(new Option(previousLabel||"Selected customer",selectedCustomerId));results.value=selectedCustomerId;message.textContent=data.customers?.length?"":"No matching TR customers.";}catch(e){if(active()&&seq===searchSeq)message.textContent=e.message||"Unable to search customers. Try again.";}finally{if(active()&&seq===searchSeq)find.disabled=false;}}
   searchForm.onsubmit=e=>{e.preventDefault();void search();};
   async function select(id){const seq=++detailSeq;selectedCustomerId=id;details.replaceChildren();if(!id)return;details.append(el("p","Loading customer account…","muted"));
     try{const c=await request(customerPath(id),{cache:"no-store"});if(!active()||seq!==detailSeq)return;details.replaceChildren();details.append(el("h3",c.name+" · "+c.chassis),el("p","Invoice / reference: "+c.reference,"muted"),el("p","On-road price (ORP): "+(c.orp!=null?money(c.orp):"Not entered — edit customer to add ORP")),el("p","Customer payments received: "+money(c.received??0)),el("p","Discounts allowed: "+money(c.discount??0)),el("p","Allocated to financier: "+money(c.allocated??0)),el("p","Finance payments received: "+money(c.financeReceived??0)),el("p","Total ORP pending (including finance): "+(c.totalPending==null?"Unavailable":c.totalPending>=0?money(c.totalPending):"Excess "+money(-c.totalPending))),el("strong",c.pending!=null?(c.pending>=0?"Customer pending balance: "+money(c.pending):"Customer excess payment: "+money(-c.pending)):"ORP pending balance unavailable"),el("p","Accounting ledger balance: "+drcr(c.balance),"muted"));
       const statement=el("button","View customer statement","secondary");statement.type="button";statement.disabled=!chartOf(rows).has(c.ledger);statement.onclick=()=>{ledgerName=c.ledger;report="ledger";section="financials";render();};details.append(statement);
       if(c.subsidy>0)details.append(el("p","Vehicle subsidy (already deducted from ORP and invoice): "+money(c.subsidy)));
       if(c.additionalCharges?.length){const list=el("ul");for(const charge of c.additionalCharges)list.append(el("li",charge.description+" — "+money(charge.amount)));details.append(el("strong","Sale-specific additional charges (included in ORP)"),list);}
       if(financeReady&&c.financier&&!c.saleDocketManaged){details.append(el("p","Finance company: "+c.financier,"muted"));const finance=el("button","Allocate finance pending","primary"),pending=el("button","Finance pending report","secondary");finance.type=pending.type="button";finance.disabled=c.pending==null||c.pending<=0||!actionsReady;finance.onclick=()=>financeAllocationDialog(c);pending.onclick=()=>{report="finance";section="financials";render();};details.append(finance,pending);for(const item of financePending(rows).filter(x=>String(x.allocation.customerId)===String(id)&&x.pending>0)){const receive=el("button","Finance receipt entry · "+money(item.pending),"secondary");receive.type="button";receive.onclick=()=>financeReceiveDialog(item);details.append(receive);}}
       if(c.issued&&!c.posted){const warning=el("p","This issued invoice is not linked to Accounts. Confirm it has not already been recorded manually before importing.","muted"),label=el("label"),confirm=el("input"),imp=el("button","Post issued invoice","primary");confirm.type="checkbox";label.append(confirm,document.createTextNode(" I confirm this invoice has not been posted manually."));imp.type="button";imp.disabled=true;confirm.onchange=()=>{imp.disabled=!confirm.checked;};imp.onclick=async()=>{imp.disabled=true;const ok=await mutate("/customer/"+encodeURIComponent(id)+"/import",{confirmed:true},"Issued invoice posted.",e=>{message.textContent=e;});if(!ok)imp.disabled=!confirm.checked;};details.append(warning,label,imp);}
       if(c.saleDocketManaged){details.append(el("p","Record customer payments and finance disbursements in Sales settlements. Linked receipts automatically post to Accounts. Classify and post additional-charge revenue or reimbursement manually without duplicating receipts. The vehicle tax invoice ledger is shown separately.","muted"));return;}
       if(!c.posted)details.append(el("p","Customer receipts can be saved now as advances until the invoice is posted.","muted"));
       const receipt=el("form",null,"ba-form"),paymentHost=el("div",null,"ba-voucher"),dateInput=inputField(receipt,"Receipt date","date",today()),desc=inputField(receipt,"Particulars (optional)"),totalNote=el("p","Total received: ₹0","ba-message");dateInput.required=true;const branch=branchField(receipt);desc.maxLength=180;receipt.append(paymentHost);
       const accounts=[...chartOf(rows).values()].filter(a=>a.group==="Cash & bank").map(a=>[a.name,a.label||a.name]);
       const sum=()=>[...paymentHost.children].reduce((n,row)=>n+Math.round(Number(row.querySelector("input").value||0)*100),0);
       const discountLedger=selectField(receipt,"Discount ledger",[["","No discount"],["Discounts Allowed","Discounts Allowed · Operating expenses"]],""),discountInput=inputField(receipt,"Discount amount (₹)","number");discountInput.min=".01";discountInput.step=".01";discountInput.disabled=true;const discountCents=()=>discountLedger.value?Math.round(Number(discountInput.value||0)*100):0;
       const update=()=>{const n=sum(),d=discountCents(),remaining=c.pending==null?null:c.pending-n-d,totalRemaining=c.totalPending==null?null:c.totalPending-n-d;totalNote.textContent="Cash / bank received: "+money(n)+" · Discount: "+money(d)+" · Total customer payments: "+money((c.received??0)+n)+" · Total discounts: "+money((c.discount??0)+d)+(remaining===null?" · Enter ORP to calculate pending balance":remaining>=0?" · Pending after receipt: "+money(remaining):" · Excess after receipt: "+money(-remaining))+(totalRemaining==null?"":" · Total ORP balance: "+(totalRemaining>=0?money(totalRemaining):"Excess "+money(-totalRemaining)));};
       function addPayment(account=""){if(paymentHost.children.length>=19)return;const row=el("div",null,"ba-journal-line"),a=selectField(row,"Payment account",[["","Select cash / bank"],...accounts],account),amount=inputField(row,"Amount (₹)","number"),remove=el("button","Remove","quiet");a.required=amount.required=true;amount.min=".01";amount.max="1000000000";amount.step=".01";amount.oninput=update;remove.type="button";remove.onclick=()=>{row.remove();update();};row.append(remove);paymentHost.append(row);}
       discountLedger.onchange=()=>{discountInput.disabled=!discountLedger.value;discountInput.required=!!discountLedger.value;if(!discountLedger.value)discountInput.value="";update();};discountInput.oninput=update;addPayment("Cash");update();const more=el("button","+ Add payment account","secondary"),save=el("button","Save receipt","primary");more.type="button";more.onclick=()=>addPayment(paymentHost.children.length===1?"Bank":"");save.type="submit";receipt.append(more,totalNote,save);details.append(receipt);const requestId=newId();
       receipt.onsubmit=async e=>{e.preventDefault();if(busy)return;const payments=[...paymentHost.children].map(row=>({account:row.querySelector("select").value,amount:Math.round(Number(row.querySelector("input").value)*100)}));const discount=discountCents();if((!payments.length&&!discount)||(discountLedger.value&&(!Number.isSafeInteger(discount)||discount<=0))||(discount>0&&(c.pending==null||sum()+discount>c.pending||payments.length>18))){message.textContent="Enter valid payment or discount within customer pending balance (maximum 18 payment accounts with discount).";return;}if(!payments.every(p=>p.account&&Number.isSafeInteger(p.amount)&&p.amount>0)){message.textContent="Choose a payment account and amount for each line.";return;}save.disabled=true;const ok=await mutate("/customer/"+encodeURIComponent(id)+"/receipt",{requestId,date:dateInput.value,branchId:branch.value,description:desc.value,payments,discount},"Customer receipt saved in all linked accounts.",e=>{message.textContent=e;});if(!ok)save.disabled=false;};
     }catch(e){if(active()&&seq===detailSeq){details.replaceChildren(el("p",e.message||"Unable to load customer account.","muted"));const retry=el("button","Reload customer","secondary");retry.onclick=()=>void select(id);details.append(retry);}}
   }
   results.onchange=()=>void select(results.value);
   if(selectedCustomerId){results.add(new Option("Selected customer",selectedCustomerId));results.value=selectedCustomerId;void select(selectedCustomerId);}void search();
 }
 function simpleEntry(){
   const panel=el("form",null,"ba-form ba-simple-entry"),folders=masterOf(rows),chart=chartOf(rows);
   const kinds={payment:"Payment",receipt:"Receipt",expense:"Expense",income:"Income",journal:"Journal entry",contra:"Contra / transfer",opening:"Opening balance",sale:"Sales (ledger)",purchase:"Purchase (ledger)",creditNote:"Credit note (ledger)",debitNote:"Debit note (ledger)"};
   const kind=selectField(panel,"Entry type",Object.entries(kinds),"payment");
   const master=selectField(panel,"Master / account folder",[["","All masters"],...[...folders].map(([n])=>[n,masterPath(folders,n)])]);
   const debit=selectField(panel,"Debit account",[]),credit=selectField(panel,"Credit account",[]);
   const amount=inputField(panel,"Amount (₹)","number");amount.min=".01";amount.max="1000000000";amount.step=".01";amount.required=true;
   const dateInput=inputField(panel,"Date","date",today());dateInput.required=true;const branch=branchField(panel);
   const desc=inputField(panel,"Particulars / description (optional)");desc.maxLength=180;
   const post=el("button","Save entry","primary ba-save-entry");post.type="submit";panel.append(post);
   let id=newId();
   const within=(a,name)=>{let current=a.parent||a.group;const seen=new Set();while(current&&!seen.has(current)){if(!name||current===name)return true;seen.add(current);current=folders.get(current)?.parent;}return !name;};
   function populate(){
     const k=kind.value,selected=master.value,accounts=[...chart.values()],cash=a=>a.group==="Cash & bank",cls=a=>GROUPS[a.group];
     const rules={payment:[a=>!cash(a),cash],receipt:[cash,a=>!cash(a)],expense:[a=>cls(a)==="expense",cash],income:[cash,a=>cls(a)==="income"],contra:[cash,cash],journal:[()=>true,()=>true],opening:[()=>true,()=>true],sale:[a=>cash(a)||a.group==="Receivables",a=>cls(a)==="income"],purchase:[a=>["asset","expense"].includes(cls(a))&&!cash(a),a=>cash(a)||a.group==="Payables"],creditNote:[a=>cls(a)==="income",a=>cash(a)||a.group==="Receivables"],debitNote:[a=>cash(a)||a.group==="Payables",a=>["asset","expense"].includes(cls(a))&&!cash(a)]};
     const predicates=rules[k];[debit,credit].forEach((control,i)=>{const previous=control.value;const eligible=accounts.filter(predicates[i]);const scoped=eligible.filter(a=>within(a,selected));const other=eligible.filter(a=>!within(a,selected));control.replaceChildren(new Option("Select account",""));for(const [label,list] of [["Selected master",scoped],["Other eligible accounts",other]])if(list.length){const group=el("optgroup");group.label=label;list.forEach(a=>group.append(new Option((a.label||a.name)+" · "+masterPath(folders,a.parent||a.group),a.name)));control.append(group);}if(eligible.some(a=>a.name===previous))control.value=previous;control.required=true;});
     if(k==="opening"){credit.value="Opening balance equity";}
   }
   kind.onchange=master.onchange=populate;populate();
   panel.onsubmit=e=>{e.preventDefault();const n=Math.round(Number(amount.value)*100),k=kind.value;if(!debit.value||!credit.value||debit.value===credit.value||!Number.isSafeInteger(n)||n<=0){notice.textContent="Choose different debit and credit accounts and a positive amount.";return;}
     const voucherType=({payment:"payment",expense:"payment",receipt:"receipt",income:"receipt",contra:"contra"})[k]||"journal";
     void postSimple({requestId:id,type:"voucher",voucherType,entryKind:k,date:dateInput.value,branchId:branch.value,description:desc.value.trim()||kinds[k],lines:[{account:debit.value,debit:n,credit:0},{account:credit.value,debit:0,credit:n}]},post);
   };
   body.append(panel);
 }
 function mastersPanel(books){
   const folders=masterOf(rows),chart=chartOf(rows),panel=el("form",null,"ba-form");
   const type=selectField(panel,"Create",[["master","Master folder / subfolder"],["ledger","Posting account (ledger)"]],"master");
   const parent=selectField(panel,"Parent master",[...folders].map(([n])=>[n,masterPath(folders,n)]),Object.keys(GROUPS)[0]);
   const name=inputField(panel,"Name");name.required=true;name.maxLength=80;const branch=branchField(panel);
   const button=el("button","Create","primary");button.type="submit";panel.append(button);let id=newId();
   panel.onsubmit=e=>{e.preventDefault();void postSimple({requestId:id,type:type.value,date:today(),branchId:branch.value,description:name.value.trim(),ledgerGroup:folders.get(parent.value).group,parentMaster:parent.value},button);};
   body.append(panel);
   const tree=el("div",null,"ba-tree");body.append(tree);
   const byParent=new Map();for(const f of folders.values()){if(f.parent){if(!byParent.has(f.parent))byParent.set(f.parent,[]);byParent.get(f.parent).push(f);}}
   const draw=(folder,host,seen=new Set())=>{if(seen.has(folder.name))return;const next=new Set(seen).add(folder.name),details=el("details"),summary=el("summary","▸ "+(folder.label||folder.name));details.append(summary);const shell=el("div",null,"ba-folder-row");shell.append(details,masterMenu(folder));host.append(shell);
     for(const child of byParent.get(folder.name)||[])draw(child,details,next);
     for(const a of chart.values())if((a.parent||a.group)===folder.name){const b=el("button",a.label||a.name,"quiet ba-ledger"),row=el("div",null,"ba-master-row");b.onclick=()=>{ledgerName=a.name;report="ledger";section="financials";render();};row.append(b,masterMenu(a));details.append(row);}
   };for(const f of folders.values())if(!f.parent)draw(f,tree);
   table(["Record ID","Account","Master","Closing balance","Actions"],books.accounts.map(b=>[recordCode(b.id),b.label||b.name,masterPath(folders,b.parent||b.group),drcr(b.balance),actionCell(()=>masterMenu(b))]));
 }
 const live=()=>rows.filter(r=>!r.voidedAt);
 function settings(){return live().filter(r=>r.type==="settings").sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))[0];}
 function recordSearchPanel(){
   const panel=el("section",null,"ba-card"),filters=el("form",null,"ba-form"),out=el("div"),detail=el("section",null,"ba-card");
   const period=selectField(filters,"Period",[["all","All time"],["date","Date range"]],"all"),from=inputField(filters,"From","date",today()),to=inputField(filters,"To","date",today()),query=inputField(filters,"Record ID","search");
   query.placeholder="REC0000001";const submit=el("button","Search records","primary");submit.type="submit";filters.append(submit);
   const sync=()=>{from.disabled=to.disabled=period.value==="all";};period.onchange=sync;sync();detail.hidden=true;
   panel.append(el("h3","Search records"),el("p","Find any accounting record by its permanent ID or date, including voided records.","muted"),filters,out,detail);body.append(panel);
   function view(r){
     detail.hidden=false;detail.replaceChildren(el("h3",r.recordId||"Record details"));
     const fields=[["Register",labels[r.type]||r.type],["Date",r.date],["Branch",r.branchName||"HO"],["Description",r.displayName||r.description],["Party",r.party],["Reference / voucher ID",r.reference],["Status",r.voidedAt?"Voided":"Active"],["Amount",money(r.type==="voucher"?(r.lines||[]).reduce((n,l)=>n+l.debit,0):r.amount||0)],["Account",r.account],["Notes",r.notes],["Evidence",r.evidence],["Created by",r.createdBy],["Edited by",r.updatedBy],["Void reason",r.voidReason]];
     for(const [label,value] of fields)if(value)detail.append(el("p",label+": "+value));
     for(const l of r.lines||[])detail.append(el("p",accountLabel(l.account)+" · "+drcr(l.debit-l.credit)));
     const master=["master","ledger"].includes(r.type),protectedRecord=["trInvoice","trLedger","trFolder","trFinanceLedger","trFinanceFolder","trFinanceAllocation","trFinanceReceipt"].includes(r.sourceKind);
     const edit=el("button","Edit record","primary");edit.type="button";edit.disabled=!actionsReady||!!r.voidedAt||protectedRecord;edit.onclick=()=>master?editMaster(r):editRecord(r);detail.append(edit);
     if(protectedRecord||r.voidedAt)detail.append(el("p","This record is protected or voided; direct editing is unavailable.","muted"));
     detail.scrollIntoView({block:"nearest"});
   }
   function run(){out.replaceChildren();detail.hidden=true;if(period.value==="date"&&(!from.value||!to.value||from.value>to.value)){out.append(el("p","Choose a valid date range."));return;}
     const q=query.value.trim().toUpperCase(),matches=rows.filter(r=>(!q||String(r.recordId||"").toUpperCase().includes(q))&&(period.value==="all"||r.date>=from.value&&r.date<=to.value)).sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(b.recordId).localeCompare(String(a.recordId)));
     table(["Record ID","Date","Register","Description","Status","Actions"],matches.map(r=>[r.recordId,r.date,labels[r.type]||r.type,r.displayName||r.description,r.voidedAt?"Voided":"Active",actionCell(()=>menu([["View / edit",()=>view(r),false],["View history",()=>recordHistory(r),!historyReady],...customerEditItems(r)],"Record actions"))]),out);
   }
   filters.onsubmit=e=>{e.preventDefault();run();};run();
 }
 function render(){if(root.hidden)return;editing=null;form.hidden=true;lastPreview=null;body.replaceChildren();displayChart=chartOf(rows);rowIndex=new Map(rows.map(r=>[r._id,r]));for(const b of nav.children)b.setAttribute("aria-current",b.dataset.key===section||b.dataset.key==="register"&&["gst","compliance","receivables"].includes(section)?"page":"false");const cfg=settings(),summary=summarize(rows,month,cfg?.registrationDate),books=financials(rows,section==="financials"&&reportTo?reportTo.slice(0,7):month,section==="financials"&&reportTo?reportTo:null);
   if(section==="dashboard"){
     heading("Financial overview");
     paragraph("Live dealership accounting balances based on recorded ledger entries. Values are unaudited; reconcile outstanding receipts and opening balances.");
     const grouped=group=>books.accounts.filter(a=>a.group===group).reduce((sum,a)=>sum+a.balance,0);
     const cash=grouped("Cash & bank"),receivables=grouped("Receivables"),payables=grouped("Payables");
     const finance=financePending(rows).reduce((sum,x)=>sum+Math.max(0,x.pending),0);
     cards([["Cash & bank",drcr(cash)],["Customer receivables",drcr(receivables)],["Payables",drcr(payables)],["Finance pending",money(finance)],["Net profit / loss",money(books.profit)],["Trial balance difference",money(books.trialDifference)]]);
     const quick=el("div",null,"ba-toolbar ba-quick-actions");
     for(const [label,destination] of [["Record entry","vouchers"],["New journal voucher","journal"],["View ledgers","financials"],["Manage masters","ledgers"],["View reports","financials"]]){
       const b=el("button",label,"secondary");b.type="button";b.onclick=()=>{section=destination;report=destination==="financials"?"trial":report;render();if(label==="New journal voucher")open("voucher",{voucherType:"journal"});};quick.append(b);
     }
     const reconcile=el("button","Reconcile existing VAHAN sale receipts","secondary");
     reconcile.type="button";reconcile.onclick=async()=>{
       if(busy)return;busy=true;reconcile.disabled=true;
       let page=reconciliationPage,synced=0,already=0,failed=0,remaining=false;
       const failures=[];
       try{
         for(let batch=0;batch<25;batch++){
           const response=await request("/api/upload-portal/sales/accounting-reconcile",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({page})});
           synced+=response.synced||0;already+=response.already||0;failed+=response.failed||0;
           failures.push(...(response.errors||[]).slice(0,Math.max(0,3-failures.length)));
           notice.textContent="Reconciling historical receipts… "+(synced+already)+" checked, "+failed+" requiring review.";
           if(response.nextPage==null){remaining=false;reconciliationPage=0;break;}
           remaining=true;page=response.nextPage;reconciliationPage=page;
         }
         const summary="Historical receipts: "+synced+" newly linked, "+already+" already linked, "+failed+" requiring review."+(remaining?" More pages remain; repeat to continue.":"")+(failures.length?" Details: "+failures.join(" · "):"");
         loaded=false;await load();
         if(loaded)notice.textContent=summary;
       }catch(error){notice.textContent="Reconciliation stopped: "+error.message+" · Previously saved transactions remain unchanged.";}
       finally{busy=false;reconcile.disabled=false;}
     };
     quick.append(reconcile);
     body.append(quick);
     heading("Recent accounting transactions");
     const recent=[...books.journal].sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,15);
     if(recent.length)table(["Date","Entry","Particulars","Debit account","Credit account","Amount","Record ID","Actions"],recent.map(transactionValues));
     else paragraph("No accounting entries recorded yet. Create an opening balance or journal entry to begin.");
   }else if(section==="journal"){
     heading("Journal vouchers");
     paragraph("Post balanced debit and credit entries, including contra and adjustments. Every posting remains attributed to its employee.");
     const actions=el("div",null,"ba-toolbar"),create=el("button","+ New journal voucher","primary"),contra=el("button","+ Contra transfer","secondary");
     create.type=contra.type="button";create.onclick=()=>open("voucher",{voucherType:"journal"});contra.onclick=()=>open("voucher",{voucherType:"contra"});actions.append(create,contra);body.append(actions);
     const journal=books.journal.filter(v=>v.type==="journal"||rowIndex.get(v.id)?.type==="voucher").filter(v=>v.date.slice(0,7)===month);
     table(["Date","Entry","Particulars","Debit account","Credit account","Amount","Record ID","Actions"],journal.map(transactionValues));
   }else if(section==="ledgers"){
     heading("Master of accounts");paragraph("Create folders inside accounting groups, then add subfolders or posting accounts. Only posting accounts can be used in entries.");mastersPanel(books);
   }else if(section==="vouchers"){
     heading("Accounting entries");
     const modes=el("div",null,"ba-toolbar"),normal=el("button","General entries",customerMode||recordMode||financeMode?"secondary":"primary"),customer=el("button","Customer receipt",customerMode?"primary":"secondary"),finance=el("button","Finance",financeMode?"primary":"secondary"),record=el("button","Search record",recordMode?"primary":"secondary");normal.type=customer.type=finance.type=record.type="button";normal.onclick=()=>{customerMode=false;recordMode=false;financeMode=false;render();};customer.onclick=()=>{customerMode=true;recordMode=false;financeMode=false;render();};finance.onclick=()=>{financeMode=true;customerMode=false;recordMode=false;render();};record.onclick=()=>{recordMode=true;customerMode=false;financeMode=false;render();};modes.append(normal,customer,finance,record);body.append(modes);
     if(recordMode){recordSearchPanel();return;}
     if(financeMode){financeReport(today(),true);return;}
     if(customerMode){if(customerReady)customerReceiptPanel();else paragraph("Customer receipts require the latest server update. Refresh after deployment.");}
     else{paragraph("Select an entry type, master, debit and credit accounts, and amount. The master helps find accounts; entries can cross masters. Date defaults to today.");simpleEntry();}
     const advanced=el("details");advanced.append(el("summary","Advanced entries · tax invoices, linked payments & multi-line journals"));const actions=el("div",null,"ba-toolbar");
     for(const [label,t,v] of [["GST sales invoice","sale"],["GST purchase invoice","purchase"],["GST expense","expense"],["Invoice receipt","receipt"],["Supplier payment","supplierPayment"],["Compound journal","voucher","journal"],["Credit note","creditNote"],["Refund","refund"],["Asset purchase","asset"],["Capital contribution","capitalIn"],["Drawings","capitalOut"],["Loan received","investorIn"],["Loan repayment","investorOut"],["Tax payment","taxPayment"],["Subscription / renewal","subscription"]]){const b=el("button",label,"secondary");b.onclick=()=>open(t,v?{voucherType:v}:{});actions.append(b);}advanced.append(actions);body.append(advanced);
     heading("Day book · "+month);
     table(["Date","Entry","Particulars","Debit account","Credit account","Amount","Record ID","Actions"],books.journal.filter(v=>v.date.slice(0,7)===month).map(transactionValues));
   }else if(section==="financials"){
     heading("Accounting reports");
     const [year,mo]=month.split("-").map(Number),from=reportFrom||month+"-01",to=reportTo||date(year,mo+1,0);
     const dateBar=el("div",null,"ba-toolbar"),fromInput=inputField(dateBar,"From","date",from),toInput=inputField(dateBar,"To / as of","date",to),apply=el("button","Generate report","primary");dateBar.append(apply);body.append(dateBar);
     apply.onclick=()=>{if(!fromInput.value||!toInput.value||fromInput.value>toInput.value){notice.textContent="Choose a valid date range.";return;}reportFrom=fromInput.value;reportTo=toInput.value;render();};
     paragraph("Balance sheet and trial balance are as of "+to+" (financial year starts "+books.fy+"). Profit & loss and transaction reports use "+from+" to "+to+". Figures reflect recorded entries, not audited statements.");
     const reportFilters=el("div",null,"ba-report-filters");body.append(reportFilters);
     const reportChoices=[["trial","Trial balance"],["ledger","General ledger"],["profit","Profit & loss"],["balance","Balance sheet"],["cash","Cash & bank book"],["day","Day book"],["payments","Payments"],["receipts","Receipts"],["expenses","Expenses"],["income","Income"],["journal","Journal entries"],["receivables","Receivables & payables"],["finance","Finance pending"]].map(([value,label])=>({value,label}));
     searchableReportSelect(reportFilters,"Report type","Search report types",reportChoices,report,value=>{report=value;render();});
     let headers,values;
     if(report==="finance"){financeReport(to);return;}
     if(report==="trial"){
       headers=["Ledger","Group","Opening","FY debit","FY credit","Closing debit","Closing credit","Actions"];
       values=books.accounts.filter(b=>b.opening||b.debit||b.credit).map(b=>[b.label||b.name,b.group,drcr(b.opening),money(b.debit),money(b.credit),money(Math.max(0,b.balance)),money(Math.max(0,-b.balance)),actionCell(()=>ledgerMenu(b.name))]);
       const sum=f=>books.accounts.reduce((n,b)=>n+f(b),0);
       values.push(["TOTAL","","",money(sum(b=>b.debit)),money(sum(b=>b.credit)),money(sum(b=>Math.max(0,b.balance))),money(sum(b=>Math.max(0,-b.balance)))]);
       cards([["Trial balance difference",money(books.trialDifference)]]);
     }else if(report==="profit"){
       const period=new Map();for(const v of books.journal)if(v.date>=from&&v.date<=to)for(const l of v.lines)period.set(l.account,(period.get(l.account)||0)+l.debit-l.credit);
       const income=books.accounts.filter(b=>b.kind==="income").reduce((n,b)=>n-(period.get(b.name)||0),0),expenses=books.accounts.filter(b=>b.kind==="expense").reduce((n,b)=>n+(period.get(b.name)||0),0);
       headers=["Ledger","Group","Period amount","Actions"];
       values=books.accounts.filter(b=>["income","expense"].includes(b.kind)&&period.get(b.name)).map(b=>[b.label||b.name,b.group,money(b.kind==="income"?-period.get(b.name):period.get(b.name)),actionCell(()=>ledgerMenu(b.name))]);
       values.push(["Total income","",money(income)],["Total expenses","",money(expenses)],["Net profit / (loss)","",money(income-expenses)]);
       paragraph("Purchases in the original register are treated as direct costs. Post stock valuation, depreciation and accrual adjustments through journals before closing.");
     }else if(report==="balance"){
       headers=["Ledger","Group","Closing balance","Actions"];
       values=books.accounts.filter(b=>["asset","liability","equity"].includes(b.kind)&&b.balance).map(b=>[b.label||b.name,b.group,money(b.kind==="asset"?b.balance:-b.balance),actionCell(()=>ledgerMenu(b.name))]);
       values.push(["Prior-year earnings","Equity",money(books.retained)],["Current-year profit / (loss)","Equity",money(books.profit)],["Total assets","",money(books.assets)],["Total liabilities","",money(books.liabilities)],["Total equity","",money(books.equity)],["Difference","",money(books.variance)]);
     }else if(["day","payments","receipts","expenses","income","journal","receivables"].includes(report)){
       if(report==="receivables"){headers=["Account","Group","Closing balance","Actions"];values=books.accounts.filter(b=>["Receivables","Payables"].includes(b.group)).map(b=>[b.label||b.name,b.group,drcr(b.balance),actionCell(()=>ledgerMenu(b.name))]);}
       else{const kind=a=>GROUPS[books.chart.get(a)?.group],cash=a=>books.chart.get(a)?.group==="Cash & bank";
         const entries=books.journal.filter(v=>v.date>=from&&v.date<=to).filter(v=>report==="day"||report==="journal"&&v.type==="journal"||report==="payments"&&v.lines.some(l=>l.credit&&cash(l.account))&&v.lines.some(l=>l.debit&&!cash(l.account))||report==="receipts"&&v.lines.some(l=>l.debit&&cash(l.account))&&v.lines.some(l=>l.credit&&!cash(l.account))||report==="expenses"&&v.lines.some(l=>l.debit&&kind(l.account)==="expense")||report==="income"&&v.lines.some(l=>l.credit&&kind(l.account)==="income"));
         headers=["Date","Entry","Particulars","Debit account","Credit account","Amount","Record ID","Actions"];values=entries.map(transactionValues);}
     }else{
       const available=books.accounts.filter(b=>report!=="cash"||b.group==="Cash & bank");
       if(!available.some(b=>b.name===ledgerName))ledgerName=available[0]?.name||"Cash";
       searchableReportSelect(reportFilters,"Ledger account","Search ledger accounts",ledgerReportChoices(available,masterOf(rows)),ledgerName,value=>{ledgerName=value;render();},true);
       const statement=ledgerMovements(books.journal,rowIndex,ledgerName,from,to);
       if(statement.movements.some(v=>v.type==="Finance disbursement (info)")||new Set(statement.movements.map(v=>v.id)).size<statement.movements.length)paragraph("Receipt lines share the original record ID; actions apply to the whole voucher. Finance disbursements shown for information do not change the customer balance again.");
       headers=["Date","Particulars","Source type","Counterparty account(s)","Record ID","Debit","Credit","Balance","Actions"];
       values=[["","Opening balance","","","","","",drcr(statement.opening),""],...statement.movements.map(v=>[v.date,v.description,v.type,v.accounts.map(accountLabel).join(", "),recordCode(v.id),money(v.debit),money(v.credit),drcr(v.balance),actionCell(()=>transactionMenu(v.id))]),["","Closing balance","","","","","",drcr(statement.closing),""]];
     }
     table(headers,values);
   }else if(section==="exports"){
     heading("Exports");paragraph("Export all source records, including audit information, for the selected accounting month. Report exports are also available on every preview.");
     const keys=["recordId","date","type","entryKind","description","parentMaster","ledgerGroup","voucherType","sourceKind","customerId","financeName","financeLedger","financeAllocationId","financeInvoiceReference","lines","amount","cgst","sgst","igst","paid","account","party","reference","notes","createdAt","createdBy","displayName","updatedAt","updatedBy","voidedAt","voidedBy","voidReason"];
     table([...keys.map(k=>k==="recordId"?"Record ID":k),"Actions"],rows.filter(r=>["master","ledger"].includes(r.type)||r.date.slice(0,7)===month).map(r=>[...keys.map(k=>k==="lines"?JSON.stringify(r.lines||[]):["amount","cgst","sgst","igst","paid"].includes(k)?((r[k]||0)/100).toFixed(2):r[k]||""),["master","ledger"].includes(r.type)?masterMenu({id:r._id,name:r.description,label:r.displayName}):transactionMenu(r._id)]));
   }else if(section==="register"){
     heading("Accounting controls");paragraph("Audit records, attach supporting documents or void incorrect entries with a reason. Linked masters cannot be deleted. Deleted transactions remain in the audit history.");
     const actions=el("div",null,"ba-toolbar");for(const [label,key] of [["GST & ITC","gst"],["Compliance","compliance"],["Invoice reconciliation","receivables"]]){const b=el("button",label,"secondary");b.onclick=()=>{section=key;render();};actions.append(b);}body.append(actions);
     const sel=el("select");sel.add(new Option("All registers","all"));for(const [k,v] of Object.entries(labels))if(k!=="ledger")sel.add(new Option(v,k));sel.value=filter;sel.onchange=()=>{filter=sel.value;render();};body.append(sel);
     const list=rows.filter(r=>!["ledger","master"].includes(r.type)&&r.date.slice(0,7)===month&&(filter==="all"||r.type===filter));
     table(["Record ID","Date","Register / status","Details","Net amount","GST","Paid","Account","Proof / notes","Created by","Edited by","Voided by","Actions"],list.map(r=>{const actions=el("div",null,"ba-actions");
     const proofState=proofAction(r),proof=el("button",proofState.label,"secondary");proof.type="button";proof.disabled=proofState.disabled;proof.onclick=()=>openProof(r);
     actions.append(proof,transactionMenu(r._id));return [r.recordId,r.date,labels[r.type]+(r.voidedAt?" (voided)":""),[r.description,r.party,r.category,r.gstin,r.sac,r.itcStatus,r.renewalDate,r.dueDate,r.status,accountLabel(r.postingAccount),accountLabel(r.partyLedger),r.voucherType,r.lines?.map(l=>accountLabel(l.account)+" "+drcr(l.debit-l.credit)).join("; ")].filter(Boolean).join(" · "),money(r.type==="voucher"?(r.lines||[]).reduce((n,l)=>n+l.debit,0):r.amount),money((r.cgst||0)+(r.sgst||0)+(r.igst||0)),money(r.paid),[r.account,r.toAccount].filter(Boolean).map(accountLabel).join(" → "),[r.evidence,r.notes,r.voidReason].filter(Boolean).join(" · "),r.createdBy||"",r.updatedBy||"",r.voidedBy||"",actions];}));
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
     heading("Input tax credit register");table(["Record ID","Date","Supplier","Invoice","GSTIN","GST","ITC status","Evidence","Actions"],summary.selected.filter(r=>["purchase","expense","asset"].includes(r.type)).map(r=>[r.recordId,r.date,r.party,r.reference,r.gstin,money(r.cgst+r.sgst+r.igst),r.itcStatus,r.evidence,actionCell(()=>transactionMenu(r._id))]));
     heading("Government payments");table(["Record ID","Date","Description","Amount","Challan reference","Actions"],summary.selected.filter(r=>r.type==="taxPayment").map(r=>[r.recordId,r.date,r.description,money(r.amount),r.evidence||r.reference,actionCell(()=>transactionMenu(r._id))]));
     paragraph("Track GST, income tax / advance tax, professional tax, TDS, PF and ESI where applicable. Reconcile government payments separately from business expenses. Keep underlying records securely for the applicable retention period.");
   }else if(section==="compliance"){
     heading("Calendar & filing tracker");paragraph("Suggested dates for the selected accounting month; verify portal deadlines, extensions and applicability. Nil returns may still be required. Daily: record sales, expenses and movements.");
     const done=(name,period)=>live().filter(r=>r.type==="compliance"&&r.description===name&&r.period===period).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))[0];
     const action=(name,period,due)=>{const record=done(name,period);const b=el("button",record?.status==="done"?"Completed":record?.status==="notApplicable"?"Not applicable":"Update status","secondary");b.onclick=()=>open("compliance",{description:name,period,dueDate:record?.dueDate||due,status:record?.status||"pending",evidence:record?.evidence||""});return b;};
     table(["Task","Suggested due date","Status"],tasks(month,cfg).map(([n,d])=>[n,done(n,month)?.dueDate||d||"Confirm on portal",action(n,month,d)]));
     heading("Business setup checklist");table(["Task","Status"],checklist.map(n=>[n,action(n,"setup",today())]));
     heading("Other compliance / custom tasks");table(["Record ID","Task","Due date","Period","Status","Evidence","Actions"],live().filter(r=>r.type==="compliance").map(r=>[r.recordId,r.description,r.dueDate,r.period,r.status,r.evidence,actionCell(()=>transactionMenu(r._id))]));
     const links=el("div",null,"ba-toolbar");for(const [name,url] of [["GST portal","https://www.gst.gov.in/"],["Income tax","https://www.incometax.gov.in/"],["Telangana taxes","https://www.tgct.gov.in/"],["Udyam","https://udyamregistration.gov.in/"]]){const a=el("a",name);a.href=url;a.target="_blank";a.rel="noopener noreferrer";links.append(a);}body.append(links);
   }else{
     heading("Open invoices & payment reconciliation");paragraph("This invoice allocation report includes source invoices and linked receipts/payments only. Manual journals affect the general ledger; they are not invoice allocations.");paragraph("Use the exact same invoice reference and party for later receipts, supplier payments and credit notes. Negative balances require review. Cash refunds and credit notes are separate records; do not double-count.");
     const [y,m]=month.split("-").map(Number),asOf=date(y,m+1,0);
     const age=x=>{if(!x.documents)return "Unallocated";if(x.due<0)return "Credit";if(!x.row.dueDate||x.documents>1)return "Review due date";const days=Math.floor((Date.parse(asOf)-Date.parse(x.row.dueDate))/86400000);return days<=0?"Current":days<=30?"1–30 days":days<=60?"31–60 days":days<=90?"61–90 days":"90+ days";};
     const headers=["Invoice date","Due date","Party","Record ID","Type","Outstanding / credit","Aging","Actions"];
     const values=summary.outstanding.map(x=>[x.row.date,x.documents===1?x.row.dueDate||"Not set":"Review",x.row.party,x.row.recordId,x.documents>1?labels[x.row.type]+" ("+x.documents+" documents)":labels[x.row.type],money(x.due),age(x),actionCell(()=>invoiceMenu(x.row))]);
     const exportAging=el("button","Export aging CSV","secondary");exportAging.onclick=()=>downloadCsv([headers.slice(0,-1),...values.map(v=>v.slice(0,-1))],"NDC-invoice-aging-"+month+".csv");body.append(exportAging);table(headers,values);
   }
 }
 function csvCell(v){let s=String(v??"");if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
 function downloadCsv(values,name){downloadBlob(new Blob(["\ufeff",values.map(row=>row.map(csvCell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}),name);}
 exportBtn.onclick=()=>{if(lastPreview)lastPreview();else{section="exports";render();}};
 async function load(){
   if(loading)return loading;
   const task=loadData();loading=task;try{return await task;}finally{if(loading===task)loading=null;}
 }
 async function loadData(){
   const seq=++generation;erpReady=false;actionsReady=false;form.hidden=true;body.hidden=true;notice.textContent="Loading accounts…";
   refresh.disabled=add.disabled=exportBtn.disabled=reloadData.disabled=true;reloadData.textContent="Reloading…";
   try{
     const data=await request(path,{cache:"no-store"});if(seq!==generation)return;
     if(!Array.isArray(data?.records))throw Error("The server did not return valid account data.");
     loaded=true;rows=data.records;accountBranchOptions=data.branches?.length?data.branches.map(b=>[b.id,b.name]):[["HO","HO"]];historyReady=data.historyVersion===1;customerReady=data.customerVersion===1;financeReady=data.financeVersion===1;financeEditReady=data.financeEditVersion===1;erpReady=data.masterVersion===2;actionsReady=data.actionsVersion===1;if(root.hidden)needsRender=true;else{render();needsRender=false;}loadError.hidden=true;body.hidden=false;
     notice.textContent=erpReady?(actionsReady?"":"Edit/delete requires the latest server update."):"Read-only: server ERP update required before posting. Refresh after deployment.";
   }catch(e){
     if(seq!==generation)return;
     loaded=false;erpReady=false;actionsReady=false;rows=[];displayChart.clear();rowIndex.clear();body.replaceChildren();lastPreview=null;notice.textContent="";
     const message=String(e?.message||"");
     loadErrorMessage.textContent=/failed to fetch|networkerror|network error|load failed|failed to load resource|fetch failed|connection|timed? ?out/i.test(message)||!message
       ?"Check your internet connection and reload your accounts data. Your saved records are not affected."
       :message+" Select Reload data to try again.";
     loadError.hidden=false;
   }finally{
     if(seq===generation){refresh.disabled=reloadData.disabled=false;reloadData.textContent="Reload data";add.disabled=exportBtn.disabled=body.hidden;}
   }
 }
 reloadData.onclick=()=>{if(!reloadData.disabled)void load();};
 return {root,show(target){
  root.hidden=false;root.classList.toggle("ba-integrated",!!target&&typeof target==="object");
  const targeted=typeof target==="string"&&target;
  if(targeted){selectedCustomerId=target;customerMode=true;recordMode=false;financeMode=false;section="vouchers";}
  else if(target&&typeof target==="object"){
    const sections={home:"dashboard",accounts:"vouchers",journal:"journal",ledgers:"financials",masters:"ledgers",reports:"financials",controls:"register",exports:"exports"};
    if(!Object.hasOwn(sections,target.section))return Promise.reject(Error("Unknown accounting workspace section."));
    section=sections[target.section];selectedCustomerId="";customerMode=false;recordMode=false;financeMode=false;
    if(target.section==="ledgers")report="ledger";else if(target.section==="reports")report="trial";
    needsRender=true;
  }
  if(loading){if(targeted)needsRender=true;return loading.then(()=>{if(!root.hidden&&needsRender&&loaded){render();needsRender=false;}});}
  if(loaded){if(targeted||needsRender){render();needsRender=false;}return Promise.resolve();}return load();
},hide(){for(const dialog of [...accountDialogs])if(dialog.open)dialog.close();root.hidden=true;},reset(){++generation;loaded=false;loading=null;needsRender=false;selectedCustomerId="";customerMode=false;recordMode=false;financeMode=false;customerReady=false;financeReady=false;financeEditReady=false;financeStatus="all";financeParty="";financePeriod="all";financeFrom=today().slice(0,7)+"-01";financeTo=today();for(const dialog of [...accountDialogs])if(dialog.open)dialog.close();root.hidden=true;form.hidden=true;loadError.hidden=true;body.hidden=true;erpReady=false;actionsReady=false;rows=[];displayChart.clear();rowIndex.clear();body.replaceChildren();notice.textContent="";}};
}
if(typeof module!=="undefined"&&module.exports)module.exports={ledgerMovements,ledgerReportChoices,matchReportChoices,searchableReportSelect,financePending,summarize,tasks,chartOf,journalOf,financials,masterOf,masterPath,xlsxBytes,proofAction,validProofFile,GROUPS,STANDARD};
else window.NdcBusinessAccounts={create};
})();

