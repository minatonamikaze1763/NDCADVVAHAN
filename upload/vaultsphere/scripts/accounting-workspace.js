(function(){
"use strict";
const E=VaultAccounting,$=id=>document.getElementById(id),esc=VaultCloud.escape, fmt=n=>(n/100).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
let balanceExportSummary=[];
let workflow={requests:[],schedules:[]},audit=[],book,legacy,data,masters,rows=[],headers=[],page=0,kind,selected=null,busy=false;
const reportCache=new Map();let workflowLoaded=false,auditLoaded=false;
let monthlyChart=null;
let monthDetailCounter=0,monthDetailController=null;
function cancelMonthDetail(){
 monthDetailCounter++;monthDetailController?.abort();monthDetailController=null;
}
function drawMonthAccounts(report){
 // Reuse the exact existing Profit & Loss metrics and account column layout.
 $("profitMonthDetailSummary").innerHTML=metricCards(report.summaryMetrics||[]);
 const table=$("profitMonthDetailAccounts");
 table.tHead.replaceChildren();table.tBodies[0].replaceChildren();
 const head=table.tHead.insertRow();
 for(const label of report.headers||[]){const cell=document.createElement("th");cell.textContent=label;head.append(cell);}
 for(const row of report.rows||[]){
  const tr=table.tBodies[0].insertRow();
  for(const value of row.cells||[])tr.insertCell().textContent=String(value??"");
 }
 if(!(report.rows||[]).length){
  const tr=table.tBodies[0].insertRow(),cell=tr.insertCell();
  cell.colSpan=Math.max(1,(report.headers||[]).length);
  cell.textContent="No income or expense accounts for this month.";
 }
}
async function loadMonthDetail(){
 cancelMonthDetail();
 const request=monthDetailCounter,month=$("profitChartMonth").value,status=$("profitMonthDetailStatus");
 $("profitMonthDetailSummary").replaceChildren();
 $("profitMonthDetailAccounts").tHead.replaceChildren();$("profitMonthDetailAccounts").tBodies[0].replaceChildren();
 if($("module").value!=="profit"||!month)return;
 let dates;
 try{dates=VaultProfitMonthly.monthRange(month);}catch(error){status.textContent=error.message;return;}
 const centre=$("centre").value,controller=new AbortController();
 monthDetailController=controller;
 $("profitMonthDetail").setAttribute("aria-busy","true");
 status.textContent="Loading Profit & Loss for "+VaultProfitMonthly.label(month)+"…";
 try{
  const report=await VaultCloud.fetchReport("profit",{...dates,centre,query:""},{signal:controller.signal});
  if(request!==monthDetailCounter||$("module").value!=="profit"||
     $("profitChartMonth").value!==month||$("centre").value!==centre)return;
  drawMonthAccounts(report);
  status.textContent="Profit & Loss · "+VaultProfitMonthly.label(month)+" · "+dates.from+" to "+dates.to;
 }catch(error){
  if(error.name==="AbortError"||request!==monthDetailCounter)return;
  status.textContent="Monthly Profit & Loss unavailable: "+error.message;
 }finally{
  if(request===monthDetailCounter){monthDetailController=null;$("profitMonthDetail").setAttribute("aria-busy","false");}
 }
}
function showMonthOptions(months){
 const selector=$("profitChartMonth"),previous=selector.value;
 selector.replaceChildren();
 if(!Array.isArray(months)){selector.disabled=true;return;}
 for(const item of months){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(item.month)))continue;
  selector.add(new Option(VaultProfitMonthly.label(item.month),item.month));
 }
 selector.disabled=!selector.options.length;
 selector.value=Array.from(selector.options).some(o=>o.value===previous)?previous:(selector.options[selector.options.length-1]?.value||"");
 void loadMonthDetail();
}

const invalidateReports=()=>reportCache.clear();
// Request lifecycle management for FIX 7
let currentRequestId = 0;
let currentAbortController = null;
const cancelReportRequest = () => {
  currentRequestId++;
  currentAbortController?.abort();
  currentAbortController = null;
};
const startRequest = () => {
  cancelReportRequest();
  currentAbortController = new AbortController();
  return { requestId: currentRequestId, signal: currentAbortController.signal };
};
const checkRequest = (requestId) => requestId === currentRequestId;
const metric=(label,amount,tone,icon,status,signed=false)=>({label,amount,tone,icon,status,signed});
const difference=(label,n,trial=false)=>metric(label,n,n===0?"success":"warning",n===0?"circle-check":"triangle-exclamation",n===0?"Balanced · Equal":trial?(n>0?"Debit exceeds credit":"Credit exceeds debit"):"Out of balance",true);
const profitMetric=n=>metric("Net profit / loss",n,n>0?"success":n<0?"danger":"neutral",n>0?"arrow-trend-up":n<0?"arrow-trend-down":"equals",n>0?"Profit · Positive":n<0?"Loss · Negative":"Break-even",true);
const metricCards=metrics=>metrics.length?'<div class="accounting-metrics">'+metrics.map(m=>'<div class="accounting-metric tone-'+m.tone+(m.outstanding?' is-outstanding':'')+'"><div class="accounting-metric-top"><span class="accounting-metric-icon"><i class="fa-solid fa-'+m.icon+'" aria-hidden="true"></i></span><span>'+esc(m.label)+'</span></div><strong class="accounting-metric-value">'+(m.amount<0?"−":m.signed&&m.amount>0?"+":"")+'₹'+esc(fmt(Math.abs(m.amount)))+'</strong><span class="accounting-metric-badge">'+esc(m.status)+'</span>'+(m.description?'<span class="accounting-metric-description">'+esc(m.description)+'</span>':'')+'</div>').join("")+'</div>':'';
function renderSummary(note,metrics,count){
 const root=$("summary");
 root.innerHTML=metricCards(metrics);
 if(note)root.insertAdjacentHTML("beforeend",'<div class="accounting-summary-note"><i class="fa-solid fa-circle-info" aria-hidden="true"></i><span>'+esc(note)+'</span></div>');
 if(!metrics.length&&!note)root.innerHTML='<span class="accounting-result-count"><i class="fa-solid fa-list" aria-hidden="true"></i> '+count+' '+(count===1?"result":"results")+'</span>';
}
const today=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
function dateRange(preset,day=today()){
 const d=new Date(day+"T00:00:00Z"),y=d.getUTCFullYear(),m=d.getUTCMonth(),n=d.getUTCDate();
 const iso=(y,m,n)=>new Date(Date.UTC(y,m,n)).toISOString().slice(0,10);
 const offset=k=>iso(y,m,n+k), monday=n-(d.getUTCDay()+6)%7, q=Math.floor(m/3)*3, fy=y-(m<3?1:0);
 switch(preset){
 case "today":return [day,day];case "yesterday":return [offset(-1),offset(-1)];
 case "week":return [iso(y,m,monday),iso(y,m,monday+6)];case "last-week":return [iso(y,m,monday-7),iso(y,m,monday-1)];
 case "month":return [iso(y,m,1),iso(y,m+1,0)];case "last-month":return [iso(y,m-1,1),iso(y,m,0)];
 case "7":return [offset(-6),day];case "30":return [offset(-29),day];
 case "quarter":return [iso(y,q,1),iso(y,q+3,0)];case "last-quarter":return [iso(y,q-3,1),iso(y,q,0)];
 case "fy":return [iso(fy,3,1),iso(fy+1,3,0)];case "last-fy":return [iso(fy-1,3,1),iso(fy,3,0)];
 case "year":return [iso(y,0,1),iso(y,12,0)];case "last-year":return [iso(y-1,0,1),iso(y,0,0)];
 default:return ["",""];
 }}
function reportLoading(active){$("reportSection").setAttribute("aria-busy",String(active));$("reportLoading").hidden=!active;}
const settings=()=>JSON.parse(VaultCloud.storage.getItem("vaultSettings")||"{}");
const read=()=>{const saved=settings().accountingBook?.value||E.empty();const branches=VaultMasters.linkedBranchCentres();book={...saved,centres:[...new Set([...saved.centres,...branches.map(b=>b.value)])]};masters=VaultMasters.read();data=Object.fromEntries(JSON.parse(VaultCloud.storage.getItem("ledgers")||"[]").map(n=>[n,null]));legacy=null;invalidateReports();};
const ledgerData=()=>Object.fromEntries(Object.keys(data).map(n=>[n,JSON.parse(VaultCloud.storage.getItem(n)||"[]")]));
const ensureLegacy=()=>{if(!legacy)legacy=E.legacyPostings(ledgerData(),masters);return legacy;};
const centreLabel=value=>VaultMasters.linkedBranchCentres().find(b=>b.value===value)?.label||value;
const centreOptions=()=>book.centres.map(c=>option(c,centreLabel(c))).join("");
const defaultCentre=()=>book.centres.includes("HO")?"HO":book.centres[0]||"";
const all=()=>[...ensureLegacy().journals,...book.journals];
const option=(value,label=value)=>'<option value="'+esc(value)+'">'+esc(label)+'</option>';
const accounts=(query="")=>{const map=new Map();for(const g of masters)if(E.groups.includes(g.name)||(["Customers","Finance"].includes(g.name)&&VaultMasters.isImportedMaster(g.name)))for(const n of g.accounts){
 const acct=VaultMasters.isImportedMaster(g.name)?E.acct("Assets",g.name+": "+n):E.acct(g.name,n);
 map.set(JSON.stringify(acct),g.name+" · "+n);
}for(const [n,g] of Object.entries(E.fixed))map.set(JSON.stringify(E.acct(g,n)),g+" · "+n);for(const n of Object.keys(data))map.set(JSON.stringify(E.acct("Assets","Ledger: "+n)),"Ledger · "+n);return [...map].filter(([v,l])=>!query||l.toLowerCase().includes(query.toLowerCase())).map(([v,l])=>option(v,l)).join("");};
const banks=()=>Object.keys(data).map(n=>option(n)).join("");
const ledger=n=>E.acct("Assets","Ledger: "+n), fixed=n=>E.acct(E.fixed[n],n);
const id=()=>crypto.randomUUID();
const movement=x=>x.kind==="settlement"?x.amount:x.kind==="finance-closing"?x.settledAmount:0;
const dueMovements=(j,asOf="")=>book.journals.filter(x=>x.link===j.id&&["settlement","finance-closing"].includes(x.kind)&&(!asOf||x.date<=asOf));
const outstandingAt=(j,asOf="")=>Math.max(0,j.amount-dueMovements(j,asOf).reduce((s,x)=>s+movement(x),0));
const outstanding=j=>outstandingAt(j);
const financialDues=(asOf="")=>book.journals.filter(j=>["receivable","payable"].includes(j.kind)&&(!asOf||j.date<=asOf)).map(j=>{
 const payments=dueMovements(j,asOf);
 const received=payments.reduce((n,x)=>n+(x.kind==="finance-closing"?x.receivedAmount:x.amount),0);
 const settled=payments.reduce((n,x)=>n+movement(x),0);
 const short=payments.reduce((n,x)=>n+(x.kind==="finance-closing"?Math.max(-x.difference,0):0),0);
 const excess=payments.reduce((n,x)=>n+(x.kind==="finance-closing"?Math.max(x.difference,0):0),0);
 const lastPayment=payments.length?payments.map(x=>x.date).sort().at(-1):"";
 return {j,payments,received,settled,short,excess,lastPayment,outstanding:Math.max(0,j.amount-settled),customer:j.customerAccount?j.customerAccount+" - "+j.party:j.party,finance:j.financeAccount||"Unassigned",splits:payments.filter(x=>x.kind==="finance-closing").flatMap(x=>x.allocations.map(a=>a.ledger+" ₹"+fmt(a.amount))).join("; ")};
});
const depreciation=j=>book.journals.filter(x=>x.kind==="depreciation"&&x.link===j.id).reduce((s,x)=>s+x.amount,0);
function filters(){const y=$("fy").value;return {from:$("from").value||(y?y+"-04-01":""),to:$("to").value||(y?(Number(y)+1)+"-03-31":""),centre:$("centre").value};}
function updateReportControls(module){
 $("results").classList.toggle("audit-table",module==="audit"); $("outstandingCards").hidden=module!=="outstanding"; const label=$("module").selectedOptions[0].textContent;$("heading").textContent=label;
 $("closeFinance").hidden=!VaultCloud.can("accounting"); $("add").hidden=module==="approvals"?!(VaultCloud.can("entries")||VaultCloud.can("accounting")):!VaultCloud.can("accounting")||["trial","balance","profit","audit","outstanding","finance-pending","finance-closed","customer-differences"].includes(module); $("runRecurring").hidden=module!=="recurring"||!VaultCloud.can("accounting");
 $("add").textContent=module==="journal"?"New journal voucher":module==="reconciliation"?"New reconciliation":module==="centre"?"New cost centre":module==="year"?"Add financial year":"New entry";
}
function render(requestId){
 if(requestId===undefined){cancelReportRequest();reportLoading(false);}
 else if(!checkRequest(requestId))return;
 const {from,to,centre}=filters(), inRange=j=>(!from||j.date>=from)&&(!to||j.date<=to)&&(!centre||j.centre===centre);
 const module=$("module").value;updateReportControls(module);
  $("profitMonthlySection").hidden=module!=="profit";
  monthlyChart?.setVisible(module==="profit");
  if(module!=="profit")cancelMonthDetail();
 const query=$("query").value.trim().toLowerCase();
 const cacheKey=reportKey(module,from,to,centre,query)+(module==="profit"&&monthlyChart?"|chartFY:"+monthlyChart.year():"");
 const filterRows=entries=>query?entries.filter(r=>r.cells.some(c=>String(c).toLowerCase().includes(query))):entries.slice();
 const legacyMessage=()=>legacy?
  "Historical entries are projected from existing classifications; "+legacy.unclassified+" unclassified entries use a historical equity clearing account. Review opening balances and transfer clearing before relying on financial statements. Bank and cash postings from accounting vouchers also appear in ledger reporting as read-only projections.":
  "Only the selected report is prepared. Historical journal classifications are evaluated on demand. Accounting bank/cash postings remain available in ledger reporting.";
 $("legacyNote").textContent=legacyMessage();

 const cached=reportCache.get(cacheKey);
 if(cached){
   headers=cached.headers;rows=filterRows(cached.rows);
   balanceExportSummary=cached.balanceExportSummary;
   $("outstandingCards").innerHTML=cached.outstandingHTML;
   renderSummary(cached.summary,cached.summaryMetrics,rows.length);
   if(module==="profit"){showMonthOptions(cached.monthlyProfitLoss||[]);try{monthlyChart?.draw(cached.monthlyProfitLoss||[],monthlyChart.year());}catch(error){$("profitMonthlyStatus").textContent="Chart unavailable: "+error.message;}}
   draw();return;
 }
 const set=(h,r)=>{headers=h;rows=r;};
 const journals=["journal","trial","balance","profit","outstanding","centre"].includes(module)?all():null;
 let summary="",summaryMetrics=[];
 if(module==="approvals"){set(["Date","Request ID","Description","Amount (₹)","UPI ID","UTR","Tags","Submitted by","Status","Reviewer"],workflow.requests.filter(r=>inRange(r.journal)).map(r=>({cells:[r.journal.date,r.id,r.journal.description,fmt(r.journal.lines.reduce((s,l)=>s+l.debit,0)),r.journal.upiId,r.journal.utr,r.journal.tags.join(", "),r.submittedBy,r.status,r.reviewedBy||"—"],request:r,attachments:r.journal.attachments})));summary="Pending vouchers do not affect balances until approved by the workspace owner.";}
 else if(module==="recurring"){set(["Next date","Schedule ID","Description","Frequency","Amount (₹)","Status"],workflow.schedules.filter(r=>inRange({date:r.nextDate,centre:r.journal.centre})).map(r=>({cells:[r.nextDate,r.id,r.journal.description,r.frequency,fmt(r.journal.lines.reduce((s,l)=>s+l.debit,0)),r.active?"Active":"Paused"],schedule:r})));summary="Run due schedules to generate approval requests; each occurrence is generated once.";}
 else if(module==="audit"){set(["Timestamp","Actor","Action","Transaction / voucher","Previous values","Updated values"],audit.filter(a=>inRange({date:a.at.slice(0,10),centre:""})).slice().reverse().map(a=>({cells:[VaultCloud.auditTime(a.at),a.actor,a.action,a.transactionId,VaultCloud.auditChanges(a).map(c=>(VaultCloud.auditLabels[c.key]||c.key)+": "+VaultCloud.auditValue(c.before,c.key)).join("; "),VaultCloud.auditChanges(a).map(c=>(VaultCloud.auditLabels[c.key]||c.key)+": "+VaultCloud.auditValue(c.after,c.key)).join("; ")],auditEvent:a})));summary="Server-recorded history from the date this feature was enabled.";}
 else if(module==="outstanding"){const t=E.totals(journals,"",to,centre);const amount=(g,n)=>{const r=t.find(x=>x.group===g&&x.name===n);return r?(g==="Assets"?r.debit-r.credit:r.credit-r.debit):0;};const totals=[["Accounts receivable","Money to receive",amount("Assets","Accounts Receivable"),"receivable"],["Accounts payable","Money to pay",amount("Liabilities","Accounts Payable"),"payable"],["Funds held on behalf of others","Third-party money awaiting settlement",amount("Liabilities","Funds Held on Behalf of Others"),"funds"]];$("outstandingCards").innerHTML=metricCards(totals.map(([n,d,v,m])=>({...metric(n,v,v===0?"neutral":v<0?"warning":m==="receivable"?"success":m==="payable"?"danger":"funds",m==="receivable"?"arrow-down-long":m==="payable"?"arrow-up-long":"wallet",v===0?"No outstanding balance":v<0?"Reverse balance":"Outstanding"),description:d,outstanding:true})));set(["Account","Description","Outstanding (₹)"],totals.map(([n,d,v,m])=>({cells:[n,d,fmt(v)],navigate:m})));summary="Balances through "+(to||"latest entry")+" · Open a register to manage settlements.";}
 else if(module==="funds"){const items=book.journals.filter(j=>j.kind==="funds-receipt"||j.kind==="funds-return"), parties=new Map();for(const j of items){if(to&&j.date>to)continue;const k=j.party.trim().toLowerCase(),r=parties.get(k)||{name:j.party,received:0,returned:0};const a=j.lines.reduce((s,l)=>s+l.debit,0);r[j.kind==="funds-receipt"?"received":"returned"]+=a;parties.set(k,r);}set(["Party","Received (₹)","Returned (₹)","Outstanding (₹)"],[...parties.values()].map(r=>({cells:[r.name,fmt(r.received),fmt(r.returned),fmt(r.received-r.returned)],action:r.received>r.returned?"Return funds":null,record:r})));summary="Party balances reflect dedicated receipts and returns. Historical unallocated funds are included in the outstanding overview.";}
 else if(module==="journal"){set(["Date","Voucher / Transaction","Description","Master","Account","Debit (₹)","Credit (₹)","Cost centre","Reference","UPI ID","UTR","Custom reference","Tags","Entered by"],journals.filter(inRange).flatMap(j=>j.lines.map(l=>({cells:[j.date,j.id,j.description,l.group,l.name,fmt(l.debit),fmt(l.credit),j.centre?centreLabel(j.centre):"—",j.reference||"—",j.upiId||"—",j.utr||"—",j.customReference||"—",(j.tags||[]).join(", "),j.author||"Historical"],proof:j.proof,attachments:j.attachments,action:["journal","investor","gst-sale","gst-purchase"].includes(j.kind)&&!book.journals.some(x=>x.kind==="reversal"&&x.link===j.id)&&l===j.lines[0]?"Reverse voucher":null,record:j}))));}
 else if(["trial","balance","profit"].includes(module)){
 const t=E.totals(journals,module==="profit"?from:"",to,centre);let r=t;
 if(module==="profit")r=t.filter(x=>["Income","Expenses"].includes(x.group));
 if(module==="balance"){r=t.filter(x=>["Assets","Liabilities","Equity"].includes(x.group));const earnings=t.filter(x=>["Income","Expenses"].includes(x.group)).reduce((s,x)=>s+x.credit-x.debit,0);r.push({group:"Equity",name:"Cumulative earnings",debit:Math.max(-earnings,0),credit:Math.max(earnings,0)});}
 if(module==="trial"){set(["Master","Account","Debit balance (₹)","Credit balance (₹)"],r.map(x=>({cells:[x.group,x.name,fmt(Math.max(x.debit-x.credit,0)),fmt(Math.max(x.credit-x.debit,0))]})));const d=r.reduce((s,x)=>s+Math.max(x.debit-x.credit,0),0),c=r.reduce((s,x)=>s+Math.max(x.credit-x.debit,0),0);summaryMetrics=[metric("Total debit",d,"debit","arrow-down-long","Debit"),metric("Total credit",c,"credit","arrow-up-long","Credit"),difference("Difference",d-c,true)];}
 else{set(["Master","Account","Balance (₹)"],r.map(x=>({cells:[x.group,x.name,fmt(["Assets","Expenses"].includes(x.group)?x.debit-x.credit:x.credit-x.debit)]})));const net=r.reduce((s,x)=>s+x.credit-x.debit,0);if(module==="profit"){const income=r.filter(x=>x.group==="Income").reduce((s,x)=>s+x.credit-x.debit,0),expenses=r.filter(x=>x.group==="Expenses").reduce((s,x)=>s+x.debit-x.credit,0);summaryMetrics=[metric("Total income",income,"credit","coins","Income"),metric("Total expenses",expenses,"debit","wallet","Expenses"),profitMetric(net)];}else {const total=(group)=>r.filter(x=>x.group===group).reduce((sum,x)=>sum+(group==="Assets"?x.debit-x.credit:x.credit-x.debit),0);const assets=total("Assets"),liabilities=total("Liabilities"),equity=total("Equity");summaryMetrics=[metric("Total assets",assets,assets<0?"warning":"success","wallet","Assets"),metric("Total liabilities",liabilities,liabilities<0?"warning":"debit","landmark","Liabilities"),metric("Total equity",equity,equity<0?"danger":"credit","coins",equity<0?"Negative equity":"Equity"),metric("Liabilities + equity",liabilities+equity,"neutral","scale-balanced","Total funding"),metric("Net worth",assets-liabilities,assets-liabilities<0?"danger":"success","chart-line","Assets less liabilities",true),difference("Accounting equation difference",assets-liabilities-equity)];summary="Closing balances through "+(to||"latest entry")+" · Includes cumulative earnings. Summary is unaffected by table search."+(centre?" · Cost centre: "+centre:"");}}
 }else if(["finance-pending","finance-closed","customer-differences"].includes(module)){
 const financed=financialDues(to);
 if(module==="finance-pending"){
  const pending=financed.filter(r=>r.outstanding>0&&(r.j.customerAccount||r.j.financeAccount)&&inRange(r.j));
  set(["Date","Customer ID / name","Finance company","Type","Due date","Original (₹)","Received (₹)","Outstanding (₹)","Status","Reference"],pending.map(r=>({cells:[r.j.date,r.customer,r.finance,r.j.kind,r.j.due,fmt(r.j.amount),fmt(r.received),fmt(r.outstanding),r.j.due<today()?"Overdue":"Pending",r.j.reference||"—"],action:VaultCloud.can("accounting")?"Close / receive":null,record:r.j})));
  summaryMetrics=[metric("Finance amount pending",pending.reduce((n,r)=>n+r.outstanding,0),"warning","clock","Pending"),metric("Received against pending",pending.reduce((n,r)=>n+r.received,0),"success","wallet","Received")];
  summary="Pending VAHAN-linked customer finance and payable balances as of "+(to||"latest entry")+".";
 }else if(module==="finance-closed"){
  const closed=financed.filter(r=>r.outstanding===0&&r.payments.length&&(r.j.customerAccount||r.j.financeAccount||r.payments.some(p=>p.kind==="finance-closing"))&&(!from||r.lastPayment>=from)&&(!to||r.lastPayment<=to)&&(!centre||r.j.centre===centre));
  set(["Closed date","Customer ID / name","Finance company","Type","Expected (₹)","Received (₹)","Short (₹)","Excess (₹)","Payment ledgers","Reference"],closed.map(r=>({cells:[r.lastPayment,r.customer,r.finance,r.j.kind,fmt(r.j.amount),fmt(r.received),fmt(r.short),fmt(r.excess),r.splits||"Standard settlement",r.payments.map(p=>p.reference||p.utr).filter(Boolean).join("; ")||r.j.reference||"—"]})));
  summaryMetrics=[metric("Finance closed",closed.reduce((n,r)=>n+r.j.amount,0),"success","circle-check","Closed"),metric("Cash / bank received",closed.reduce((n,r)=>n+r.received,0),"credit","wallet","Received")];
  summary="Fully settled finance receivables and payables, including split payments and balanced adjustments.";
 }else{
  const grouped=new Map();
  for(const r of financed){
   for(const x of r.payments.filter(x=>x.kind==="finance-closing"&&x.difference&&(!from||x.date>=from)&&(!to||x.date<=to)&&(!centre||r.j.centre===centre))){
    const key=JSON.stringify([r.customer,r.finance]),row=grouped.get(key)||{customer:r.customer,finance:r.finance,short:0,excess:0,count:0,date:"",reference:[],dd:0,received:0,ledgers:new Set(),dues:new Set()};
    if(!row.dues.has(r.j.id)){row.dues.add(r.j.id);row.dd+=r.j.amount;row.received+=r.received;for(const p of r.payments){for(const allocation of (p.allocations||[]))if(allocation.ledger)row.ledgers.add(allocation.ledger);if(p.kind!=="finance-closing"&&p.ledger)row.ledgers.add(p.ledger);}}
    row.short+=Math.max(-x.difference,0);row.excess+=Math.max(x.difference,0);row.count++;row.date=x.date>row.date?x.date:row.date;
    if(x.reference)row.reference.push(x.reference);grouped.set(key,row);
   }
  }
  const differences=[...grouped.values()];
  set(["Last date","Customer ID / name","Finance company","Closings","DD amount (₹)","Received total (₹)","Received in","Short (₹)","Excess (₹)","Net difference (₹)","References"],differences.map(r=>({cells:[r.date,r.customer,r.finance,r.count,fmt(r.dd),fmt(r.received),[...r.ledgers].join(", ")||"—",fmt(r.short),fmt(r.excess),fmt(r.excess-r.short),r.reference.join("; ")||"—"]})));
  const shortTotal=differences.reduce((n,r)=>n+r.short,0),excessTotal=differences.reduce((n,r)=>n+r.excess,0),net=excessTotal-shortTotal;
  summaryMetrics=[metric("Short amounts",shortTotal,"danger","arrow-trend-down","Short"),metric("Excess amounts",excessTotal,"success","arrow-trend-up","Excess"),metric("Final balance",net,net>0?"success":net<0?"danger":"neutral",net>0?"arrow-trend-up":net<0?"arrow-trend-down":"equals",net>0?"Positive":net<0?"Negative":"Balanced",true)];
  summary="Short and excess adjustments follow the selected date range. DD and received totals cover the associated receivables/payables through the report end date, including earlier partial payments.";
 }
 }else if(module==="receivable"||module==="payable"){set(["Date","Party","Due date","Original (₹)","Settled (₹)","Outstanding (₹)","Status","Reference"],book.journals.filter(j=>j.kind===module&&inRange(j)).map(j=>{const o=outstanding(j);return {cells:[j.date,j.party,j.due,fmt(j.amount),fmt(j.amount-o),fmt(o),!o?"Settled":j.due<today()?"Overdue":"Open",j.reference],action:o?"Close / receive":null,record:j,proof:j.proof};}));}
 else if(module==="asset"){set(["Date","Asset","Cost (₹)","Residual (₹)","Life (months)","Depreciation (₹)","Book value (₹)"],book.journals.filter(j=>j.kind==="asset"&&inRange(j)).map(j=>({cells:[j.date,j.party,fmt(j.amount),fmt(j.salvage),j.life,fmt(depreciation(j)),fmt(j.amount-depreciation(j))],action:j.amount-j.salvage-depreciation(j)>0?"Depreciate":null,record:j,proof:j.proof})));}
 else if(module==="reconciliation"){set(["Date","Bank ledger","Statement (₹)","Book balance (₹)","Difference (₹)","Reference","Status"],book.reconciliations.filter(inRange).map(r=>({cells:[r.date,r.ledger,fmt(r.statement),fmt(r.book),fmt(r.statement-r.book),r.reference,r.statement===r.book?"Matched":"Unreconciled"]})));}
 else if(module==="centre"){set(["Cost centre","Income (₹)","Expenses (₹)","Net (₹)"],book.centres.filter(c=>!centre||c===centre).map(c=>{const t=E.totals(journals,from,to,c),i=t.filter(x=>x.group==="Income").reduce((s,x)=>s+x.credit-x.debit,0),e=t.filter(x=>x.group==="Expenses").reduce((s,x)=>s+x.debit-x.credit,0);return {cells:[centreLabel(c),fmt(i),fmt(e),fmt(i-e)]};}));}
 else if(module==="year"){set(["Financial year","Start date","End date"],book.years.map(y=>({cells:[y+"-"+(y+1),y+"-04-01",(y+1)+"-03-31"]})));}
 else if(module==="gst"){set(["Date","Type","Party","Invoice reference","Taxable (₹)","GST (₹)","Total (₹)"],book.journals.filter(j=>j.kind.startsWith("gst-")&&inRange(j)&&!book.journals.some(x=>x.kind==="reversal"&&x.link===j.id&&(!to||x.date<=to))).map(j=>{const tax=j.lines.filter(l=>l.name==="GST Input Credit"||l.name==="GST Output Payable").reduce((s,l)=>s+l.debit+l.credit,0);const gross=j.lines.reduce((s,l)=>s+l.debit,0);return {cells:[j.date,j.kind==="gst-sale"?"Sale":"Purchase",j.party,j.reference,fmt(gross-tax),fmt(tax),fmt(gross)],proof:j.proof};}));summary="Bookkeeping register only; not a GST return or eligibility assessment.";}
 else if(module==="investor"){set(["Date","Investor","Description","Contribution (₹)","Withdrawal (₹)","Reference"],book.journals.filter(j=>j.kind==="investor"&&inRange(j)&&!book.journals.some(x=>x.kind==="reversal"&&x.link===j.id&&(!to||x.date<=to))).map(j=>({cells:[j.date,j.party,j.description,fmt(j.lines.filter(l=>l.name==="Investor Capital").reduce((s,l)=>s+l.credit,0)),fmt(j.lines.filter(l=>l.name==="Investor Capital").reduce((s,l)=>s+l.debit,0)),j.reference],proof:j.proof})));}
 page=0;balanceExportSummary=module==="balance"?summaryMetrics.map(m=>[m.label,fmt(m.amount),m.status]):[];
 reportCache.set(cacheKey,{headers:headers.slice(),rows:rows.slice(),summary,summaryMetrics,balanceExportSummary,outstandingHTML:$("outstandingCards").innerHTML});
 rows=filterRows(rows);renderSummary(summary,summaryMetrics,rows.length);draw();
 $("legacyNote").textContent=legacyMessage();
}
// The server remains authoritative; this mirrors its due-deletion restrictions
// for reports rendered immediately from the authenticated workspace snapshot.
function canDeleteDue(row){
 const j=row.record;
 if(!VaultCloud.can("accounting")||!VaultCloud.can("deleteTransactions"))return false;
 if(row.action!=="Close / receive"||!j||!["receivable","payable"].includes(j.kind)||typeof j.id!=="string"||!j.id||row.canDelete===false)return false;
 if(j.vahanOrigin===true)return false;
 if((book.closedPeriods||[]).some(p=>p.closedAt&&j.date>=p.from&&j.date<=p.to))return false;
 if(book.journals.some(x=>x.link===j.id||(x.kind==="reversal"&&x.reversalOf===j.id)))return false;
 return true;
}
async function deleteDue(row){
 if(busy||!canDeleteDue(row))return;
 busy=true;
 const moduleControl=$("module"), wasDisabled=moduleControl.disabled;
 let loading=false, committed=false, failure=null;
 try{
  const j=row.record;
  const approved=await VaultDialog.confirm({
   title:"Delete "+j.kind+"?",
   message:"Permanently delete this open "+j.kind+" and its accounting voucher? This cannot be undone.",
   detail:(j.party||"")+" · ₹"+fmt(j.amount)+(j.reference?" · "+j.reference:""),
   confirmLabel:"Delete permanently",variant:"danger",icon:"fa-trash"
  });
  if(!approved)return;
  cancelReportRequest();moduleControl.disabled=true;reportLoading(true);loading=true;
  await VaultCloud.deleteJournal(j.id);
  committed=true;
  // The deletion endpoint supplies the committed workspace; read it without another network request.
  auditLoaded=false;read();refreshSelectors();render();
 }catch(error){failure=error;}
 finally{
  if(loading){moduleControl.disabled=wasDisabled;reportLoading(false);}
  busy=false;
 }
 if(failure)await VaultDialog.notice({title:committed?"Deletion completed; refresh needed":"Deletion failed",message:failure.message});
}
function draw(){$("results").tHead.innerHTML="<tr><th>Sl.No</th>"+headers.map(h=>"<th>"+esc(h)+"</th>").join("")+"<th data-export-ignore>Actions</th></tr>";const preview=VaultPreview.mount($("results"),{search:false});const body=$("results").tBodies[0];body.innerHTML="";rows.forEach((r,i)=>{const tr=document.createElement("tr");tr.innerHTML="<td data-preview-number>"+(i+1)+"</td>"+r.cells.map(c=>"<td>"+esc(c)+"</td>").join("")+"<td class=\"actions\"></td>";headers.forEach((heading,index)=>{
 const value=Number(String(r.cells[index]??"").replaceAll(",",""));
 const td=tr.cells[index+1];
 if(heading.startsWith("Short (")&&value>0)td.classList.add("accounting-negative");
 if(heading.startsWith("Excess (")&&value>0)td.classList.add("accounting-positive");
 if(heading==="Status"&&["Overdue","Pending"].includes(String(r.cells[index])))td.classList.add("accounting-negative");
 if(heading==="Status"&&["Settled","Closed"].includes(String(r.cells[index])))td.classList.add("accounting-positive");
});const cell=tr.lastElementChild;if(r.auditEvent){const b=document.createElement("button");b.className="report-btn";b.textContent="View history";b.onclick=()=>VaultCloud.showAuditEvents([r.auditEvent],r.auditEvent.transactionId);cell.append(b);}if(r.action&&VaultCloud.can("accounting")){const b=document.createElement("button");b.className="report-btn";b.textContent=r.action;b.onclick=()=>r.action==="Reverse voucher"?reverseVoucher(r.record):r.action==="Close / receive"?openClosing(r.record):open(r.action==="Return funds"?"funds-return":"depreciation",r.record);cell.append(b);}if(r.navigate){const b=document.createElement("button");b.className="report-btn";b.textContent="Open register";b.onclick=()=>{$("module").value=r.navigate;render();};cell.append(b);}if(r.request){const b=document.createElement("button");b.className="report-btn";b.textContent="View voucher";b.onclick=()=>VaultDialog.notice({title:"Submitted voucher",message:r.request.journal.lines.map(l=>l.group+" · "+l.name+" — Dr "+fmt(l.debit)+" / Cr "+fmt(l.credit)).join("\n")});cell.append(b);if(r.request.status==="Pending"&&VaultCloud.can("accounting"))for(const action of ["approve","reject"]){const btn=document.createElement("button");btn.className="report-btn";btn.textContent=action==="approve"?"Approve":"Reject";btn.onclick=()=>review(action,r.request.id);cell.append(btn);}}
 if(canDeleteDue(r)){const b=document.createElement("button");b.type="button";b.className="report-btn delete-btn";b.textContent="Delete";b.onclick=()=>deleteDue(r);cell.append(b);}
 if(r.schedule&&VaultCloud.can("accounting")){const b=document.createElement("button");b.className="report-btn";b.textContent=r.schedule.active?"Pause":"Resume";b.onclick=()=>review(r.schedule.active?"pause":"resume",r.schedule.id);cell.append(b);}
 for(const proof of r.attachments||[]){const b=document.createElement("button");b.className="report-btn";b.textContent=proof.kind;b.onclick=()=>{const a=document.createElement("a");a.href=proof.data;a.download=proof.name;a.click();};cell.append(b);}
 if(r.proof){const b=document.createElement("button");b.className="report-btn";b.textContent="Download proof";b.onclick=()=>{const a=document.createElement("a");a.href=r.proof.data;a.download=r.proof.name;a.click();};cell.append(b);}body.append(tr);});preview.capture();}
const field=(name,label,html)=>'<label>'+esc(label)+html.replace("NAME","id=\""+name+"\" name=\""+name+"\"")+'</label>';
const input=(name,label,type="text",extra="")=>field(name,label,'<input NAME type="'+type+'" '+extra+'>');
const select=(name,label,opts)=>field(name,label,'<select NAME required>'+opts+'</select>');
const optionalSelect=(name,label,opts)=>field(name,label,'<select NAME>'+opts+'</select>');
const counterAccounts=kind=>{
 const group=kind==="receivable"?"Income":"Expenses";
 const items=masters.find(g=>g.name===group)?.accounts||[];
 return [...new Set([...items,...Object.keys(E.fixed).filter(n=>E.fixed[n]===group)])].map(n=>option(JSON.stringify(E.acct(group,n)),group+" · "+n)).join("");
};
const searchable=(name,label,opts)=>'<label>'+esc(label)+'<input type="search" class="accounting-account-search" data-target="'+esc(name)+'" placeholder="Search master, node or customer ID"></label>'+select(name,"Select account",opts);
const amount=(name="amount",label="Amount (₹)")=>input(name,label,"number",'min="0.01" step="0.01" required');
function wireAccountSearch(input){
 if(!input)return;
 const sel=input.dataset.target?$(input.dataset.target):input.parentElement.querySelector("select");
 if(!sel)return;
 const originals=[...sel.options].map(o=>({value:o.value,label:o.textContent}));
 input.addEventListener("input",()=>{
  const query=input.value.trim().toLowerCase(),previous=sel.value;
  const options=originals.filter(o=>o.label.toLowerCase().includes(query)).map(o=>new Option(o.label,o.value));
  sel.replaceChildren(...options);
  if(options.some(o=>o.value===previous))sel.value=previous;
  else sel.selectedIndex=-1;
 });
}
function addLine(){const div=document.createElement("div");div.className="accounting-line";div.innerHTML='<label>Account<input type="search" class="accounting-account-search" placeholder="Search accounts"><select required>'+accounts()+'</select></label><label>Debit (₹)<input type="number" min="0" step="0.01" value="0"></label><label>Credit (₹)<input type="number" min="0" step="0.01" value="0"></label><button type="button" class="report-btn">Remove</button>';div.lastElementChild.onclick=()=>div.remove();$("lines").insertBefore(div,$("addLine"));wireAccountSearch(div.querySelector(".accounting-account-search"));}
function open(k,record=null){if(!VaultCloud.can("accounting")&&!(["approval","approvals"].includes(k)&&VaultCloud.can("entries")))return;if(k==="approvals")k="approval";if(k==="recurring")k="schedule";if(k==="funds")k="funds-receipt";kind=k;selected=record;const simple=["centre","year","reconciliation"].includes(k);$("dialogTitle").textContent="New "+k.replaceAll("-"," ");$("formError").textContent="";$("lines").innerHTML="";
 let h=k==="centre"?input("name","Cost centre","text","required maxlength=80"):k==="year"?input("year","Year starting April","number","required min=1900 max=2200"):input("date","Date","date","required value="+today());
 if(k==="reconciliation")h+=select("ledger","Bank ledger",banks())+input("statement","Statement closing balance (₹)","number","required step=0.01")+input("reference","Statement reference","text","required maxlength=120");
 if(!simple){h+=input("description","Description","text","required maxlength=300")+input("reference","Reference / UTR","text","maxlength=120")+select("entryCentre","Cost centre",centreOptions())+input("proof","Payment proof (images auto-compressed; PDFs max 120 KB)","file",'accept="image/png,image/jpeg,image/webp,application/pdf"');
 if(!["journal","approval","schedule"].includes(k)){if(!record)h+=input("party",k==="asset"?"Asset name":"Party / investor","text","required maxlength=120");h+=amount();}
 if(["receivable","payable"].includes(k)){
 const customers=VaultMasters.linkedCustomers();
 const finance=VaultMasters.imported().find(g=>g.name==="Finance")?.accounts||[];
 h+=optionalSelect("customerAccount","Customer account (VAHAN)",option("","Manual party")+
  customers.map(c=>option(c.id,c.id+" - "+c.name)).join(""));
 h+=optionalSelect("financeAccount","Finance company / DD (optional)",option("","No linked finance company")+
  finance.map(n=>option(n)).join(""));
 h+=input("due","Due date","date","required")+searchable("counter","Income / expense account",counterAccounts(k));
}
 if(["settlement","investor","asset","gst","funds-receipt","funds-return"].includes(k))h+=select("ledger","Bank / cash ledger",banks());
 if(k==="investor")h+=select("direction","Movement",option("in","Contribution")+option("out","Withdrawal"));
 if(k==="gst")h+=select("direction","Entry type",option("sale","Sale")+option("purchase","Purchase"))+input("tax","GST amount (₹)","number","required min=0 step=0.01")+select("counter","Income / expense account",accounts());
 if(k==="asset")h+=input("life","Useful life (months)","number","required min=1 max=1200")+input("salvage","Residual value (₹)","number","required min=0 step=0.01");
 }
 if(!simple){h+=input("upiId","UPI transaction ID","text","maxlength=120")+input("utr","Bank UTR","text","maxlength=120")+input("customReference","Custom reference","text","maxlength=120")+input("tags","Tags (comma separated)","text","maxlength=500")+input("bill","Bill (image/PDF)","file",'accept="image/png,image/jpeg,image/webp,application/pdf"')+input("invoice","Invoice (image/PDF)","file",'accept="image/png,image/jpeg,image/webp,application/pdf"');}
 if(k==="schedule")h+=select("frequency","Repeat",option("daily","Daily")+option("weekly","Weekly")+option("monthly","Monthly"));
 VaultAttachments.cleanup($("fields"));
 $("fields").innerHTML=h;
 if(!simple){
 const documents=document.createElement("section");documents.className="accounting-documents";
 const heading=document.createElement("h3");heading.textContent="Supporting documents";
 const grid=document.createElement("div");grid.className="txn-attachments-grid";
 documents.append(heading,grid);
 for(const [field,title] of [["proof","Payment proof"],["bill","Bill"],["invoice","Invoice"]]){
  const input=$(field);if(!input)continue;
  const wrapper=input.parentElement;const div=document.createElement("div");
  div.append(input);wrapper.remove();grid.append(div);VaultAttachments.mount(input,title);
 }
 $("fields").append(documents);
}
 if(k==="receivable"&&$("counter")){const vehicleSales=JSON.stringify(E.acct("Income","Vehicle Sales"));if([...$("counter").options].some(o=>o.value===vehicleSales))$("counter").value=vehicleSales;}
 if($("entryCentre"))$("entryCentre").value=record?.centre||defaultCentre();
 if(["receivable","payable"].includes(k)&&$("customerAccount")){
  $("customerAccount").addEventListener("change",()=>{
   const client=VaultMasters.linkedCustomers().find(c=>c.id===$("customerAccount").value);
   if(client){
    $("party").value=client.name;
    if(client.finance&&[...$("financeAccount").options].some(o=>o.value===client.finance))$("financeAccount").value=client.finance;
    const branch=VaultMasters.customerCentre(client);if([...$("entryCentre").options].some(o=>o.value===branch))$("entryCentre").value=branch;
   }else $("entryCentre").value=defaultCentre();
  });
 }
 if(["journal","approval","schedule"].includes(k)){$("lines").innerHTML='<button type="button" id="addLine" class="report-btn">Add posting line</button>';$("addLine").onclick=addLine;addLine();addLine();}
 if(k==="depreciation")$("amount").value=fmt(Math.min(selected.amount-selected.salvage-depreciation(selected),Math.round((selected.amount-selected.salvage)/selected.life))).replaceAll(",","");
 $("entryDialog").querySelectorAll(".accounting-account-search[data-target]").forEach(wireAccountSearch);
 $("entryDialog").showModal();
}
// VAHAN customer finance and standard payable/receivable closings share one balanced workflow.
const openDues=()=>book.journals.filter(j=>["receivable","payable"].includes(j.kind)&&outstanding(j)>0);
const dueCustomer=j=>j.customerAccount||j.party;
const customerLabel=j=>j.customerAccount?j.customerAccount+" - "+j.party:j.party;
const dueFinance=j=>j.financeAccount||"__none__";
const financeLabel=value=>value==="__none__"?"Not assigned / manual":value;
function chosenDue(){return openDues().find(j=>j.id===$("closingDue").value)||null;}
function closingCustomerChanged(value=""){
 const entries=openDues().filter(j=>dueCustomer(j)===$("closingCustomer").value);
 const companies=[...new Set(entries.map(dueFinance))].sort((a,b)=>a.localeCompare(b,"en-IN"));
 $("closingFinance").innerHTML=companies.map(n=>option(n,financeLabel(n))).join("");
 if(companies.includes(value))$("closingFinance").value=value;
 closingFinanceChanged();
}
function closingFinanceChanged(dueId=""){
 const customer=$("closingCustomer").value, finance=$("closingFinance").value;
 const dues=openDues().filter(j=>dueCustomer(j)===customer&&dueFinance(j)===finance);
 $("closingDue").innerHTML=dues.map(j=>option(j.id,(j.kind==="receivable"?"Receivable":"Payable")+" · "+(j.reference||j.id)+" · ₹"+fmt(outstanding(j))+" remaining")).join("");
 if(dues.some(j=>j.id===dueId))$("closingDue").value=dueId;
 closingPreview();
}
function allocations(){
 return [...$("closingAllocations").querySelectorAll(".finance-allocation")].map(row=>({
  ledger:row.querySelector("select")?.value||"",amount:E.money(row.querySelector('input[type="number"]')?.value||"")
 }));
}
function closingPreview(){
 const target=chosenDue(), summary=$("closingSummary");
 if(!target){summary.textContent="Select a pending receivable or payable.";return;}
 const due=outstanding(target),received=allocations().reduce((n,a)=>n+Math.max(0,Number.isSafeInteger(a.amount)?a.amount:0),0);
 const finalize=$("closingFinalize").checked;
 const gap=received-due, remaining=Math.max(due-received,0);
 const description=finalize?(gap<0?"Short ₹"+fmt(-gap):gap>0?"Excess ₹"+fmt(gap):"Exact payment · no difference")
   :(gap>0?"Amount exceeds outstanding; select Finalize or reduce the payment.":"Remaining after this payment ₹"+fmt(remaining));
 summary.innerHTML='<span>Outstanding before closing: <strong>₹'+esc(fmt(due))+'</strong></span><span>Total payments: <strong>₹'+esc(fmt(received))+'</strong></span><span class="'+(finalize&&gap<0?"accounting-negative":finalize&&gap>0?"accounting-positive":"")+'">'+esc(description)+'</span>';
}
function addClosingAllocation(){
 if($("closingAllocations").children.length>=20)return VaultDialog.notice({title:"Allocation limit",message:"A closing entry supports up to 20 bank/cash payment allocations."});
 const row=document.createElement("div");row.className="finance-allocation";
 const ledgerLabel=document.createElement("label");ledgerLabel.textContent="Bank / cash ledger";
 const selectEl=document.createElement("select");selectEl.required=true;
 for(const name of Object.keys(data))selectEl.add(new Option(name,name));
 ledgerLabel.append(selectEl);
 const amtLabel=document.createElement("label");amtLabel.textContent="Amount (₹)";
 const amountInput=document.createElement("input");amountInput.type="number";amountInput.required=true;amountInput.min="0.01";amountInput.step="0.01";amountInput.placeholder="0.00";amtLabel.append(amountInput);
 const remove=document.createElement("button");remove.type="button";remove.className="report-btn finance-remove";remove.textContent="Remove";remove.setAttribute("aria-label","Remove payment allocation");remove.onclick=()=>{row.remove();closingPreview();};
 selectEl.addEventListener("change",closingPreview);amountInput.addEventListener("input",closingPreview);
 row.append(ledgerLabel,amtLabel,remove);$("closingAllocations").append(row);closingPreview();
}
function openClosing(preselected=null){
 if(!VaultCloud.can("accounting"))return;
 $("closingError").textContent="";
 $("closingForm").reset();$("closingDate").value=today();
 $("closingAllocations").replaceChildren();
 const dues=openDues(), customers=[...new Map(dues.map(j=>[dueCustomer(j),customerLabel(j)])).entries()].sort((a,b)=>a[1].localeCompare(b[1],"en-IN"));
 if(!dues.length)return VaultDialog.notice({title:"No pending entries",message:"Create a receivable or payable before adding a closing entry."});
 if(!Object.keys(data).length)return VaultDialog.notice({title:"No bank / cash ledger",message:"Create a bank or cash ledger in Masters before recording a payment."});
 $("closingCustomer").innerHTML=customers.map(([v,label])=>option(v,label)).join("");
 if(preselected&&dues.some(j=>j.id===preselected.id))$("closingCustomer").value=dueCustomer(preselected);
 closingCustomerChanged(preselected?dueFinance(preselected):"");
 if(preselected)closingFinanceChanged(preselected.id);
 $("closingFinalize").checked=false;
 addClosingAllocation();
 $("closingDialog").showModal();
}
function entryLoading(form, button, message) {
  VaultCloud.setFormLoading(form, true);
  return () => VaultCloud.setFormLoading(form, false);
}
async function saveClosing(event){
 event.preventDefault();
 if(busy||!VaultCloud.can("accounting"))return;
 const button=event.target.querySelector('[type="submit"]');const stopLoading=entryLoading(event.target,button,"Saving closing entry to NDC Cloud…");busy=true;
 try{
  const source=chosenDue();if(!source)throw Error("Select an open payable or receivable.");
  const date=$("closingDate").value;
  if(!E.date(date)||date<source.date)throw Error("Payment date must be on or after the original receivable/payable.");
  if(dueMovements(source).some(x=>x.date>date))throw Error("Payment date cannot precede a previously posted settlement.");
  const items=allocations();const ledgers=new Set(Object.keys(data));
  if(!items.length||items.some(x=>!ledgers.has(x.ledger)||!Number.isSafeInteger(x.amount)||x.amount<=0))throw Error("Add at least one valid positive bank/cash payment.");
  const received=items.reduce((n,x)=>n+x.amount,0);
  if(!Number.isSafeInteger(received)||received>1e12)throw Error("Total payment exceeds the accounting limit.");
  const close=$("closingFinalize").checked,remaining=outstanding(source);
  if(!close&&received>remaining)throw Error("Payment exceeds outstanding amount. Enable Finalize to account for an excess.");
  const payload=E.closingEntry(source,items,remaining,close);
  if(close&&payload.difference){
   const direction=payload.difference<0?"short":"excess";
   const amount=fmt(Math.abs(payload.difference));
   if(!await VaultDialog.confirm({
    title:"Confirm finance "+direction+" adjustment?",
    message:"This closes the entire outstanding "+source.kind+" and posts a separate "+direction+" adjustment of ₹"+amount+".",
    detail:"Customer: "+customerLabel(source)+"\nFinance company: "+(source.financeAccount||"Unassigned")+
     "\n\nOutstanding: ₹"+fmt(remaining)+"\nPayment: ₹"+fmt(received)+"\n"+(direction==="excess"?"Excess":"Shortfall")+": ₹"+amount+
     "\n\nThis difference changes profit/loss accounts and cannot be silently deleted.",
    confirmLabel:"Post and close",variant:"danger",icon:"fa-triangle-exclamation"
   }))return;
  }
  const next=structuredClone(book),j={id:id(),kind:"finance-closing",date,
   description:$("closingDescription").value.trim(),reference:$("closingReference").value.trim(),
   party:source.party,centre:source.centre||"HO",author:VaultCloud.username+(VaultCloud.isOwner?"-admin":"-sub-user"),createdAt:new Date().toISOString(),
   upiId:"",utr:$("closingUTR").value.trim(),customReference:"",tags:[],attachments:[],...payload};
  if(!j.description)throw Error("Description is required.");
  if(j.utr&&book.journals.some(x=>x.utr===j.utr))throw Error("This bank UTR already exists. Avoid duplicate posting.");
  next.journals.push(j);
  if(!E.validateBook(next))throw Error("Unbalanced or invalid closing transaction. No payment was saved.");
  const saved=settings();saved.accountingBook={value:next};
  if(JSON.stringify(saved).length>850000)throw Error("Workspace proof storage limit reached.");
  VaultCloud.storage.setItem("vaultSettings",JSON.stringify(saved));
  const synced=await VaultCloud.flush();
  book=next;invalidateReports();$("closingDialog").close();render();
  await VaultDialog.notice(synced?{title:"Closing entry saved",message:close?
   "Balance closed. Cash/bank allocations and any short/excess adjustment were posted.":"Partial payment posted. The remaining balance is still pending.",variant:"success"}:
   {title:"Cloud save pending",message:"Cloud confirmation failed. Do not submit the same payment again; resolve the pending save first."});
 }catch(e){$("closingError").textContent=e.message;}
 finally{busy=false;stopLoading();}
}
const val=n=>$(n)?.value||"", num=n=>E.money(val(n)), chosen=n=>JSON.parse(val(n));
async function proof(field="proof"){const f=await VaultAttachments.selectedFile($(field));if(!f)return undefined;if(f.size>120000||!["image/png","image/jpeg","image/webp","application/pdf"].includes(f.type))throw Error("Select an image or PDF under 120 KB.");return {name:f.name.slice(0,150),data:await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(f);})};}
async function save(event){event.preventDefault();if(busy||(!VaultCloud.can("accounting")&&!(kind==="approval"&&(VaultCloud.can("entries")||VaultCloud.can("accounting")))))return;busy=true;const submit=event.target.querySelector('[type=submit]');const stopLoading=entryLoading(event.target,submit,"Saving entry to NDC Cloud…");try{
 const next=structuredClone(book);
 if(kind==="centre")next.centres.push(val("name").trim());
 else if(kind==="year")next.years.push(Number(val("year")));
 else if(kind==="reconciliation"){const t=E.totals(all(),"",val("date")).find(x=>x.group==="Assets"&&x.name==="Ledger: "+val("ledger"));next.reconciliations.push({id:id(),ledger:val("ledger"),date:val("date"),statement:num("statement"),book:t?t.debit-t.credit:0,reference:val("reference")});}
 else{
 let j={id:id(),kind,date:val("date"),description:val("description"),reference:val("reference"),party:selected?.party||selected?.name||val("party"),centre:val("entryCentre")||"HO",author:VaultCloud.username+(VaultCloud.isOwner?"-admin":"-sub-user"),createdAt:new Date().toISOString(),lines:[]};const a=num("amount"),b=()=>ledger(val("ledger"));j.upiId=val("upiId").trim();j.utr=val("utr").trim();j.customReference=val("customReference").trim();j.tags=val("tags").split(",").map(t=>t.trim()).filter(Boolean);j.attachments=[];for(const [field,label] of [["proof","Payment proof"],["bill","Bill"],["invoice","Invoice"]]){const f=await proof(field);if(f)j.attachments.push({...f,kind:label});}
 if(["journal","approval","schedule"].includes(kind)){for(const row of $("lines").querySelectorAll(".accounting-line")){const [d,c]=row.querySelectorAll('input[type="number"]');j.lines.push({...JSON.parse(row.querySelector("select").value),debit:E.money(d.value),credit:E.money(c.value)});}}
 if(kind==="receivable"||kind==="payable"){j.customerAccount=val("customerAccount");j.financeAccount=val("financeAccount");const counter=chosen("counter");if(counter.group!==(kind==="receivable"?"Income":"Expenses"))throw Error("Select an appropriate income or expense account.");j.amount=a;j.due=val("due");j.lines=kind==="receivable"?E.pair(fixed("Accounts Receivable"),counter,a):E.pair(counter,fixed("Accounts Payable"),a);}
 if(kind==="settlement"){j.amount=a;j.link=selected.id;j.lines=selected.kind==="receivable"?E.pair(b(),fixed("Accounts Receivable"),a):E.pair(fixed("Accounts Payable"),b(),a);}
 if(kind==="funds-receipt"||kind==="funds-return"){j.lines=kind==="funds-receipt"?E.pair(b(),fixed("Funds Held on Behalf of Others"),a):E.pair(fixed("Funds Held on Behalf of Others"),b(),a);}
 if(kind==="investor"){j.lines=val("direction")==="in"?E.pair(b(),fixed("Investor Capital"),a):E.pair(fixed("Investor Capital"),b(),a);}
 if(kind==="asset"){j.amount=a;j.life=Number(val("life"));j.salvage=num("salvage");j.lines=E.pair(fixed("Fixed Assets"),b(),a);}
 if(kind==="depreciation"){j.amount=a;j.link=selected.id;j.lines=E.pair(fixed("Depreciation"),fixed("Accumulated Depreciation"),a);}
 if(kind==="gst"){const sale=val("direction")==="sale",tax=num("tax"),counter=chosen("counter");if(counter.group!==(sale?"Income":"Expenses")||!j.reference.trim())throw Error("Select the correct income/expense account and enter the invoice reference.");j.kind=sale?"gst-sale":"gst-purchase";j.lines=sale?[E.line(b(),a+tax,"D"),E.line(counter,a,"C")]:[E.line(counter,a,"D"),E.line(b(),a+tax,"C")];if(tax)j.lines.push(E.line(fixed(sale?"GST Output Payable":"GST Input Credit"),tax,sale?"C":"D"));}
 if(kind==="approval"||kind==="schedule"){j.kind="journal";workflow=await VaultCloud.workflowAction({action:kind==="approval"?"submit":"schedule",journal:j,frequency:val("frequency")});read();workflowLoaded=true;$("entryDialog").close();render();await VaultDialog.notice({title:"Saved",message:kind==="approval"?"Submitted for approval.":"Recurring schedule created.",variant:"success"});return;}
 const norm=v=>String(v||"").trim().toLowerCase(),refs=[j.upiId,j.utr].map(norm).filter(Boolean),fingerprint=x=>JSON.stringify([x.date,norm(x.description),x.lines.map(l=>[l.group,l.name,l.debit,l.credit]).sort()]);
 if(book.journals.some(x=>x.kind!=="reversal"&&(refs.some(r=>[x.upiId,x.utr].map(norm).includes(r))||fingerprint(x)===fingerprint(j)))&&!await VaultDialog.confirm({title:"Possible duplicate",message:"A matching reference or identical voucher was found.",confirmLabel:"Post anyway",variant:"danger"}))return;
 next.journals.push(j);
 }
 if(!E.validateBook(next))throw Error("Invalid or unbalanced entry, duplicate master, or settlement exceeds outstanding amount.");
 const s=settings();s.accountingBook={value:next};if(JSON.stringify(s).length>850000)throw Error("Workspace proof storage limit reached.");
 VaultCloud.storage.setItem("vaultSettings",JSON.stringify(s));if(!await VaultCloud.flush()){book=next;invalidateReports();$("entryDialog").close();refreshSelectors();render();await VaultDialog.notice({title:"Cloud save pending",message:"Resolve the cloud save error before entering more records."});return;}
 book=next;invalidateReports();$("entryDialog").close();refreshSelectors();render();await VaultDialog.notice({title:"Entry saved",message:"Accounting record successfully saved.",variant:"success"});
 }catch(e){$("formError").textContent=e.message;}finally{busy=false;stopLoading();}}
function refreshSelectors(){for(const [id,values] of [["fy",book.years.map(y=>[y,y+"-"+(y+1)])],["centre",book.centres.map(c=>[c,centreLabel(c)])]]){const el=$(id),old=el.value;el.innerHTML=option("",id==="fy"?"All years":"All centres")+values.map(([v,l])=>option(v,l)).join("");el.value=old;}}
function exportCSV(){const safe=v=>'"'+String(v??"").replace(/^[=+\-@\t\r]/,"'$&").replaceAll('"','""')+'"';const csv=[...(balanceExportSummary.length?[["Balance sheet summary","Amount (₹)","Status"],...balanceExportSummary,[]]:[]),["Sl.No",...headers],...(VaultPreview.exportRows($("results"))||[]).map((r,i)=>[i+1,...Array.from(r.cells).slice(1,-1).map(c=>c.textContent)]),...(VaultPreview.footerRows($("results"))||[]).map(r=>Array.from(r.cells).filter(c=>!c.hasAttribute("data-export-ignore")).map(c=>c.textContent.trim()))].map(r=>r.map(safe).join(",")).join("\r\n");const url=URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="VaultSphere-"+$("module").value+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function reverseVoucher(j){if(!VaultCloud.can("accounting"))return;if(!await VaultDialog.confirm({title:"Reverse voucher?",message:"Post an equal and opposite journal without deleting the original?",confirmLabel:"Reverse",variant:"danger"}))return;const next=structuredClone(book);next.journals.push({id:id(),kind:"reversal",link:j.id,date:today(),description:"Reversal: "+j.description.slice(0,280),party:j.party,centre:j.centre,reference:j.id,author:VaultCloud.username+(VaultCloud.isOwner?"-admin":"-sub-user"),createdAt:new Date().toISOString(),lines:j.lines.map(l=>({...l,debit:l.credit,credit:l.debit}))});if(!E.validateBook(next))return VaultDialog.notice({title:"Invalid reversal",message:"This voucher cannot be reversed."});const s=settings();s.accountingBook={value:next};VaultCloud.storage.setItem("vaultSettings",JSON.stringify(s));if(await VaultCloud.flush()){book=next;invalidateReports();render();}else await VaultDialog.notice({title:"Cloud save pending",message:"Resolve the cloud save error before continuing."});}
async function review(action,id){if(!VaultCloud.can("accounting"))return;if(!await VaultDialog.confirm({title:action==="run"?"Generate due requests?":action+" entry?",message:"This updates the server-managed workflow.",confirmLabel:"Continue"}))return;try{workflow=await VaultCloud.workflowAction({action,id});read();workflowLoaded=true;render();}catch(e){await VaultDialog.notice({title:"Workflow unavailable",message:e.message});}}
const specialReport = module => ["approvals","recurring","audit"].includes(module);
function reportKey(module, from, to, centre, query){
 return JSON.stringify([module,from,to,centre,query.trim().toLowerCase()]);
}
async function selectReport(force=false){
 if(busy)return;
 const module=$("module").value,{from,to,centre}=filters(),query=$("query").value;
 const cacheKey=reportKey(module,from,to,centre,query)+(module==="profit"&&monthlyChart?"|chartFY:"+monthlyChart.year():"");
 // Start a new generation even when the next report is already cached.
 const {requestId,signal}=startRequest();
 cancelMonthDetail();
 $("profitMonthlySection").hidden=module!=="profit";
 updateReportControls(module);
 reportLoading(true);
 $("summary").textContent="";
 $("outstandingCards").innerHTML="";
 try{
   if(!force&&reportCache.has(cacheKey)){render(requestId);return;}
   if(specialReport(module)){
     if(module==="audit"){
       if(!auditLoaded||force){const result=await VaultCloud.audit({signal});if(!checkRequest(requestId))return;audit=result.events||[];auditLoaded=true;}
     }else if(!workflowLoaded||force){
       const result=await VaultCloud.workflow({signal});if(!checkRequest(requestId))return;workflow=result;workflowLoaded=true;
     }
     if(!checkRequest(requestId))return;
     if(force)invalidateReports();
     render(requestId);
     return;
   }
   const result=await VaultCloud.fetchReport(module,{from,to,centre,query:query.trim(),...(module==="profit"&&monthlyChart?{chartFY:String(monthlyChart.year())}:{})},{signal});
   if(!checkRequest(requestId))return;
   const {headers,rows,summary,summaryMetrics,balanceExportSummary,outstandingHTML,monthlyProfitLoss}=result;
   reportCache.set(cacheKey,{headers,rows,summary,summaryMetrics,balanceExportSummary,outstandingHTML:outstandingHTML||"",monthlyProfitLoss:monthlyProfitLoss||[]});
   render(requestId);
 }catch(e){
   if(e.name==="AbortError"||!checkRequest(requestId))return;
   // Do not display the previous module's balances or allow exporting them as the new report.
   headers=[];rows=[];balanceExportSummary=[];draw();
   if(module==="profit"){cancelMonthDetail();monthlyChart?.draw(null,monthlyChart.year());showMonthOptions(null);$("profitMonthDetailStatus").textContent="Monthly report unavailable until the annual chart loads.";}
   $("summary").textContent="Report unavailable: "+e.message;
   reportLoading(false);
   await VaultDialog.notice({title:"Report unavailable",message:e.message});
 }finally{
   if(checkRequest(requestId)){currentAbortController=null;reportLoading(false);}
 }
}
async function refreshSelectedModule(){
 if(busy)return;
 const button=$("refresh");button.disabled=true;
 try{await selectReport(true);}
 finally{button.disabled=false;}
}
async function init(){
 reportLoading(true);
 try{
  read(); // Load local state first, no VAHAN sync
  const requested=new URLSearchParams(location.search).get("module");
  if(requested&&[...$("module").options].some(o=>o.value===requested))$("module").value=requested;
  const lookup=new URLSearchParams(location.search).get("query");if(lookup)$("query").value=lookup.slice(0,100);
  $("closeFinance").onclick=()=>openClosing();
  $("closingCustomer").addEventListener("change",()=>closingCustomerChanged());
  $("closingFinance").addEventListener("change",()=>closingFinanceChanged());
  $("closingDue").addEventListener("change",closingPreview);
  $("closingFinalize").addEventListener("change",closingPreview);
  $("addClosingAllocation").onclick=addClosingAllocation;
  $("cancelClosing").onclick=()=>$("closingDialog").close();
  $("closingForm").onsubmit=saveClosing;$("runRecurring").onclick=()=>review("run");
  refreshSelectors();
  monthlyChart=VaultProfitMonthly.mount({section:$("profitMonthlySection"),yearSelect:$("profitChartFY"),caption:$("profitMonthlyCaption"),status:$("profitMonthlyStatus"),canvas:$("profitMonthlyChart"),table:$("profitMonthlyTable"),now:today(),formatMoney:fmt,years:book.years});
  $("profitChartFY").addEventListener("change",()=>{if($("module").value==="profit")void selectReport();});
  $("profitChartMonth").addEventListener("change",()=>void loadMonthDetail());
  if(specialReport($("module").value)||$("module").value==="profit"){void selectReport();}else render();
  // Defer VAHAN sync until after initial render (FIX 3)
  VaultMasters.refreshVahan(false).catch(()=>{});
 }finally{if(!currentAbortController)reportLoading(false);}
 let queryDebounceTimer=null;
 const changeReport=()=>{clearTimeout(queryDebounceTimer);void selectReport();};
 $("datePreset").onchange=()=>{if($("datePreset").value==="custom")return;const [from,to]=dateRange($("datePreset").value);$("from").value=from;$("to").value=to;$("fy").value="";changeReport();};
 for(const field of ["from","to","fy","centre"])$(field).onchange=()=>{if(field!=="centre")$("datePreset").value="custom";if(field==="fy"){$("from").value="";$("to").value="";}changeReport();};
 $("generate").onclick=changeReport;
 $("refresh").onclick=()=>{clearTimeout(queryDebounceTimer);void refreshSelectedModule();};
 $("module").onchange=changeReport;
 $("query").oninput=()=>{
   if(busy)return;
   clearTimeout(queryDebounceTimer);
   cancelReportRequest();
   reportLoading(true);
   queryDebounceTimer=setTimeout(()=>void selectReport(),250);
 };
 $("add").onclick=()=>open($("module").value);$("cancel").onclick=()=>$("entryDialog").close();$("entryForm").onsubmit=save;$("export").onclick=async()=>{if(await VaultCloud.flush())exportCSV();}};
const start=()=>init().catch(error=>{reportLoading(false);$("summary").textContent="Unable to load reports: "+error.message;});
if(VaultCloud.ready)start();else document.addEventListener("vault-ready",start,{once:true});
})();
