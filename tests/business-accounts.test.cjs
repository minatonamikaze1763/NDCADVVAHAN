const {test}=require("node:test"),assert=require("node:assert/strict");
const {summarize,tasks}=require("../upload/business-accounts");
const row=(type,amount,extra={})=>({type,amount,date:"2026-12-06",cgst:0,sgst:0,igst:0,paid:0,account:"Slice Atom",...extra});
test("cash, GST heads, capital and withdrawals are separate",()=>{
 const rows=[row("opening",1400000),row("investorOut",500000),row("sale",100000,{cgst:9000,sgst:9000,paid:118000}),row("expense",20000,{cgst:1800,sgst:1800,itcStatus:"matched",paid:23600}),row("capitalIn",50000),row("transfer",10000,{toAccount:"Bank"}),row("sale",1000,{voidedAt:"x"}),row("sale",1000,{date:"2026-12-05",cgst:90,sgst:90})];
 const s=summarize(rows,"2026-12","2026-12-06");
 assert.equal(s.sales,101000);assert.equal(s.costs,20000);assert.equal(s.bal["Slice Atom"],1034400);assert.equal(s.bal.Bank,10000);assert.equal(s.heads[0].output,9000);assert.equal(s.heads[0].itc,1800);
 assert.equal(summarize(rows,"2026-12",null).heads[0].output,0);
});
test("invoice receipts, credit note and cash refund reconcile separately",()=>{
 const ref={party:"A",reference:"INV1"};
 const rows=[row("sale",10000,{...ref,paid:6000}),row("receipt",4000,ref),row("creditNote",1000,ref),row("refund",1000,ref)];
 assert.equal(summarize(rows,"2026-12","2026-12-06").outstanding.length,0);
});
test("calendar handles year rollover, QRMP and unconfirmed settings",()=>{
 assert.deepEqual(tasks("2026-12",{registrationDate:"2026-12-06",frequency:"monthly"}).find(x=>x[0]==="GSTR-1"),["GSTR-1","2027-01-11"]);
 assert.ok(tasks("2026-12",{registrationDate:"2026-12-06",frequency:"qrmp",qrmpDueDay:"22"}).some(x=>x[1]==="2027-01-22"));
 assert.ok(tasks("2027-01",{registrationDate:"2026-12-06",frequency:"qrmp"}).some(x=>x[0].startsWith("PMT-06")));
 assert.ok(!tasks("2026-12",null).some(x=>x[0]==="GSTR-1"));
});

const {chartOf,journalOf,financials}=require("../upload/business-accounts");
test("new tenant has only generic cash and bank accounts; historical accounts are preserved",()=>{
 assert.deepEqual([...chartOf([]).values()].filter(l=>l.group==="Cash & bank").map(l=>l.name),["Cash","Bank"]);
 const records=[row("ledger",0,{description:"Current account A",ledgerGroup:"Cash & bank",account:""}),row("opening",10000)];
 assert.equal(chartOf(records).get("Current account A").group,"Cash & bank");
 assert.equal(chartOf(records).get("Slice Atom").legacy,true);
});
test("legacy records and custom-ledger vouchers generate balanced double entry",()=>{
 const records=[
  row("ledger",0,{description:"Customer A",ledgerGroup:"Receivables",account:""}),
  row("ledger",0,{description:"Service income",ledgerGroup:"Operating income",account:""}),
  row("ledger",0,{description:"Rent",ledgerGroup:"Operating expenses",account:""}),
  row("ledger",0,{description:"Current account A",ledgerGroup:"Cash & bank",account:""}),
  row("opening",100000,{date:"2026-03-01",account:"Bank"}),
  row("sale",20000,{date:"2026-03-15",paid:20000,account:"Bank"}),
  row("sale",100000,{partyLedger:"Customer A",postingAccount:"Service income",cgst:9000,sgst:9000,paid:0,account:""}),
  row("receipt",118000,{partyLedger:"Customer A",account:"Current account A"}),
  row("expense",20000,{postingAccount:"Rent",account:"Bank",paid:20000}),
  row("asset",10000,{paid:10000,account:"Bank"}),
  row("transfer",5000,{account:"Bank",toAccount:"Cash"}),
  row("capitalOut",1000,{account:"Cash"}),
  row("investorIn",10000,{account:"Bank"}),
  row("voucher",0,{voucherType:"journal",account:"",lines:[{account:"Operating expenses",debit:1000,credit:0},{account:"Fixed assets",debit:0,credit:1000}]}),
  row("sale",50000,{voidedAt:"void"}),
  row("sale",50000,{date:"2027-01-01"})
 ];
 const financial=financials(records,"2026-12");
 for(const v of journalOf(records))assert.equal(v.lines.reduce((n,l)=>n+l.debit-l.credit,0),0);
 assert.equal(financial.profit,79000);assert.equal(financial.retained,20000);
 assert.equal(financial.variance,0);assert.equal(financial.trialDifference,0);
 assert.equal(financial.accounts.find(a=>a.name==="Customer A").balance,0);
 assert.equal(financial.accounts.find(a=>a.name==="Current account A").balance,118000);
 assert.equal(financial.accounts.find(a=>a.name==="Fixed assets").balance,9000);
 assert.equal(financial.liabilities,28000);
 assert.equal(financials(records,"2027-04").retained,149000);
});
test("GST credits and refunds are balanced; tax payment clearing not deducted from output automatically",()=>{
 const records=[row("sale",10000,{cgst:900,sgst:900,paid:11800}),row("creditNote",1000,{cgst:90,sgst:90}),row("refund",1180),row("purchase",2000,{cgst:180,sgst:180,paid:2360,itcStatus:"matched"}),row("taxPayment",500)];
 const b=financials(records,"2026-12");
 assert.equal(b.profit,7000);assert.equal(b.variance,0);
 assert.equal(b.accounts.find(x=>x.name==="GST output CGST").balance,-810);
 assert.equal(b.accounts.find(x=>x.name==="GST input CGST").balance,180);
 assert.equal(b.accounts.find(x=>x.name==="Government payment clearing").balance,500);
});
test("QRMP due day must be confirmed before displaying a state-specific date",()=>{
 const cfg={registrationDate:"2026-12-06",frequency:"qrmp"};
 assert.equal(tasks("2026-12",cfg).find(x=>x[0]==="GSTR-3B (QRMP)")[1],"");
 assert.equal(tasks("2026-12",{...cfg,qrmpDueDay:"24"}).find(x=>x[0]==="GSTR-3B (QRMP)")[1],"2027-01-24");
});
test("invoice allocations are not double-counted for repeated references; unmatched payments are visible",()=>{
 const ref={party:"Customer",reference:"INV"};
 const s=summarize([row("sale",10000,ref),row("sale",5000,ref),row("receipt",4000,ref),row("receipt",1000,{party:"Other",reference:"Advance"})],"2026-12");
 assert.equal(s.outstanding.find(x=>x.row.party==="Customer").due,11000);
 assert.equal(s.outstanding.find(x=>x.row.party==="Customer").documents,2);
 assert.equal(s.outstanding.find(x=>x.row.party==="Other").due,-1000);
});


test("master folders and nested posting accounts preserve classification",()=>{
 const {masterOf,masterPath}=require("../upload/business-accounts");
 const rows=[{type:"master",description:"Banks",ledgerGroup:"Cash & bank",parentMaster:"Cash & bank"},{type:"master",description:"Current",ledgerGroup:"Cash & bank",parentMaster:"Banks"},{type:"ledger",description:"Account A",ledgerGroup:"Cash & bank",parentMaster:"Current"}];
 assert.equal(masterPath(masterOf(rows),"Current"),"Cash & bank / Banks / Current");
 assert.equal(chartOf(rows).get("Account A").parent,"Current");
 assert.equal(chartOf(rows).has("Banks"),false);
});
test("simple entries feed financial reports and respect as-of cutoff",()=>{
 const voucher=(entryKind,date,dr,cr,n)=>({type:"voucher",entryKind,date,lines:[{account:dr,debit:n,credit:0},{account:cr,debit:0,credit:n}]});
 const rows=[voucher("opening","2026-12-01","Bank","Opening balance equity",100000),voucher("income","2026-12-02","Bank","Sales",40000),voucher("expense","2026-12-04","Operating expenses","Bank",10000),voucher("income","2026-12-10","Bank","Sales",20000)];
 const report=financials(rows,"2026-12","2026-12-05");
 assert.equal(report.profit,30000);assert.equal(report.assets,130000);assert.equal(report.equity,130000);assert.equal(report.variance,0);
 assert.equal(report.trialDifference,0);assert.equal(journalOf(rows)[1].type,"income");
});
test("Excel export creates ZIP/OOXML rather than renaming CSV",async()=>{
 const {xlsxBytes}=require("../upload/business-accounts");
 const blob=xlsxBytes(["Amount","Description"],[["₹100.00","=1+1"]],"Report");
 const b=Buffer.from(await blob.arrayBuffer());
 assert.equal(blob.type,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
 assert.equal(b.readUInt32LE(0),0x04034b50);assert.ok(b.includes(Buffer.from("<v>100</v>")));assert.ok(b.includes(Buffer.from("> =1+1<".trim().replace("> ",">"))));
});


test("renamed ledger and folder retain posting identity; source reference follows all linked ledgers",()=>{
 const {masterOf,masterPath}=require("../upload/business-accounts");
 const master={type:"master",_id:"A:folder",description:"Old folder",displayName:"New folder",ledgerGroup:"Cash & bank",parentMaster:"Cash & bank"};
 const ledger={type:"ledger",_id:"A:ledger",description:"Old bank",displayName:"New bank",ledgerGroup:"Cash & bank",parentMaster:"Old folder"};
 const voucher={_id:"A:ref",requestId:"voucher-ref",type:"voucher",entryKind:"payment",voucherType:"payment",reference:"INV-1",date:"2026-12-06",description:"Rent",lines:[{account:"Operating expenses",debit:500,credit:0},{account:"Old bank",debit:0,credit:500}]};
 const rows=[master,ledger,voucher];
 assert.equal(masterPath(masterOf(rows),"Old folder"),"Cash & bank / New folder");
 assert.equal(chartOf(rows).get("Old bank").label,"New bank");
 assert.equal(journalOf(rows)[0].sourceRef,"voucher-ref");
 assert.equal(journalOf(rows)[0].reference,"INV-1");
 assert.equal(journalOf(rows)[0].id,"A:ref");
 const before=financials(rows,"2026-12");assert.equal(before.accounts.find(b=>b.name==="Old bank").balance,-500);assert.equal(before.expenses,500);
 const updated=financials([master,ledger,{...voucher,lines:[{account:"Operating expenses",debit:800,credit:0},{account:"Old bank",debit:0,credit:800}]}],"2026-12");
 assert.equal(updated.accounts.find(b=>b.name==="Old bank").balance,-800);assert.equal(updated.expenses,800);
 const deleted=financials([master,ledger,{...voucher,voidedAt:"2026-12-07"}],"2026-12");
 assert.equal(deleted.accounts.find(b=>b.name==="Old bank").balance,0);assert.equal(deleted.expenses,0);assert.equal(deleted.journal.length,0);assert.equal(deleted.variance,0);
});


test("proof action changes to preview after attachment and stays available for voided records",()=>{
 const {proofAction,validProofFile}=require("../upload/business-accounts");
 assert.deepEqual(proofAction({}),{label:"Attach proof",disabled:false});
 for(const proofMime of ["application/pdf","image/png","image/jpeg"]){
   assert.deepEqual(proofAction({proofMime}),{label:"Preview proof",disabled:false});
   assert.deepEqual(proofAction({proofMime,voidedAt:"2026-12-06"}),{label:"Preview proof",disabled:false});
   assert.equal(validProofFile({type:proofMime,size:1048576}),true);
 }
 assert.equal(proofAction({voidedAt:"2026-12-06"}).disabled,true);
 for(const f of [null,{type:"text/plain",size:7},{type:"application/pdf",size:0},{type:"image/png",size:1048577}])assert.equal(validProofFile(f),false);
});

test("account deletion and transaction proof menu use custom dialog and existing viewer styles",()=>{
 const source=require("node:fs").readFileSync(require("node:path").join(__dirname,"../upload/business-accounts.js"),"utf8");
 assert.doesNotMatch(source,/\bprompt\s*\(/);
 assert.match(source,/function deleteDialog[\s\S]*?inv-dialog inv-history-dialog ba-action-dialog/);
 assert.match(source,/\["Delete",\(\)=>deleteDialog\(r,false\)/);
 assert.match(source,/\["Delete",\(\)=>deleteDialog\(r,true\)/);
 assert.match(source,/items\.push\(\[proof\.label,\(\)=>openProof\(r\)/);
 assert.match(source,/proof=el\("button",proofState\.label,"secondary"\)/);
 assert.match(source,/function previewProof[\s\S]*?native-preview-dialog ba-proof-preview/);
 assert.match(source,/window\.pdfjsLib/);
 assert.match(source,/async function previewProof[\s\S]*?cache:"no-store"\},true\)/);
});


test("Accounts load failure shows a retry, blocks stale actions and restores the selected section",async()=>{
 const fs=require("node:fs"),vm=require("node:vm"),source=fs.readFileSync(require("node:path").join(__dirname,"../upload/business-accounts.js"),"utf8");
 const code=source.slice(source.indexOf(" async function load(){"),source.indexOf("\n return {root,show("));
 let calls=0,renders=0,clears=0;const button=()=>({disabled:false,textContent:""});
 const state={loading:null,loaded:false,needsRender:false,rowsVersion:0,root:{hidden:false},form:{hidden:false},body:{hidden:false,replaceChildren(){clears++;}},notice:{},loadError:{hidden:true},loadErrorMessage:{},refresh:button(),add:button(),exportBtn:button(),reloadData:button(),generation:0,erpReady:true,actionsReady:true,customerReady:false,financeReady:false,rows:[{old:true}],displayChart:new Map(),rowIndex:new Map(),lastPreview:()=>{},path:"/api/upload-portal/business-accounts",section:"financials",request:async(path,options)=>{assert.equal(options.cache,"no-store");calls++;if(calls===1)throw Error("Failed to fetch");return{records:[{id:"saved"}],masterVersion:2,actionsVersion:1};},render(){renders++;}};
 vm.createContext(state);vm.runInContext(code,state);
 await vm.runInContext("load()",state);
 assert.equal(state.loadError.hidden,false);assert.match(state.loadErrorMessage.textContent,/Check your internet connection/);assert.equal(state.body.hidden,true);assert.equal(state.reloadData.textContent,"Reload data");assert.equal(state.reloadData.disabled,false);assert.equal(state.add.disabled,true);assert.equal(state.exportBtn.disabled,true);assert.equal(state.notice.textContent,"");assert.equal(clears,1);
 state.reloadData.onclick();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls,2);assert.equal(renders,1);assert.equal(state.section,"financials");assert.equal(state.loadError.hidden,true);assert.equal(state.body.hidden,false);assert.equal(state.add.disabled,false);assert.equal(state.exportBtn.disabled,false);assert.equal(state.rows[0].id,"saved");
});


test("TR receipt appears in customer ledger, cash book, and invoice allocation without double counting revenue",()=>{
 const {financials,summarize}=require("../upload/business-accounts.js"),customerId="0123456789abcdef01234567",ledger="TR:"+customerId,date="2026-12-06";
 const rows=[{type:"ledger",description:ledger,displayName:"Customer · CH12345",ledgerGroup:"Receivables",date},{type:"sale",sourceKind:"trInvoice",customerId,date,party:"Customer",reference:"INV/1",partyLedger:ledger,amount:8474576,cgst:762712,sgst:762712,igst:0,paid:0},{type:"voucher",sourceKind:"trReceipt",customerId,date,party:"Renamed customer",reference:"TR/1",voucherType:"receipt",entryKind:"receipt",lines:[{account:"Cash",debit:5000000,credit:0},{account:"Bank",debit:5000000,credit:0},{account:ledger,debit:0,credit:10000000}]}];
 const books=financials(rows,"2026-12"),balance=name=>books.accounts.find(a=>a.name===name).balance;
 assert.equal(balance(ledger),0);assert.equal(balance("Cash"),5000000);assert.equal(balance("Bank"),5000000);assert.equal(books.income,8474576);assert.equal(books.trialDifference,0);assert.equal(summarize(rows,"2026-12",date).outstanding.length,0);
 rows[2].voidedAt=date;assert.equal(financials(rows,"2026-12").accounts.find(a=>a.name===ledger).balance,10000000);
});


test("finance pending report, customer ledger and bank reconcile across partial payments, closure and voids",()=>{
 const {financePending,financials,summarize}=require("../upload/business-accounts.js"),date="2026-12-06",id="0123456789abcdef01234567",customer="TR:"+id,bank="Bank",fin="TVS Credit";
 const allocation={_id:"allocation",type:"voucher",sourceKind:"trFinanceAllocation",customerId:id,date,party:"Ramesh",financeName:fin,financeLedger:fin,financeInvoiceReference:"INV/1",lines:[{account:fin,debit:8000000,credit:0},{account:customer,debit:0,credit:8000000}]};
 const part={_id:"settlement1",type:"voucher",sourceKind:"trFinanceReceipt",financeAllocationId:allocation._id,customerId:id,date,reference:"UTR1",lines:[{account:bank,debit:3000000,credit:0},{account:fin,debit:0,credit:3000000}]};
 const rest={...part,_id:"settlement2",date:"2026-12-07",reference:"UTR2",lines:[{account:bank,debit:5000000,credit:0},{account:fin,debit:0,credit:5000000}]};
 const entries=[{type:"ledger",date,description:customer,ledgerGroup:"Receivables"},{type:"ledger",date,description:fin,ledgerGroup:"Receivables"},{type:"sale",date,partyLedger:customer,customerId:id,party:"Ramesh",reference:"INV/1",amount:10000000,cgst:0,sgst:0,igst:0,paid:0},{type:"voucher",sourceKind:"trReceipt",customerId:id,date,lines:[{account:"Cash",debit:2000000,credit:0},{account:customer,debit:0,credit:2000000}]},allocation];
 assert.equal(financePending(entries)[0].status,"Pending");entries.push(part,rest);
 assert.equal(financePending(entries,date)[0].pending,5000000);assert.equal(financePending(entries,date)[0].status,"Partial");assert.equal(financePending(entries)[0].status,"Closed");
 const b=financials(entries,"2026-12"),balance=n=>b.accounts.find(a=>a.name===n).balance;
 assert.equal(balance(customer),0);assert.equal(balance(fin),0);assert.equal(balance(bank),8000000);assert.equal(balance("Cash"),2000000);assert.equal(b.income,10000000);assert.equal(b.trialDifference,0);assert.equal(summarize(entries,"2026-12",date).outstanding.length,0);
 rest.voidedAt="2026-12-07";assert.equal(financePending(entries)[0].pending,5000000);assert.equal(financials(entries,"2026-12").accounts.find(a=>a.name===fin).balance,5000000);
});


test("both desktop and APK read current financier names and preserve saved values on retry",async()=>{
 const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
 for(const relative of ["../upload/upload.js","../Apk/app/src/main/assets/experimental-upload.js"]){
  const source=fs.readFileSync(path.join(__dirname,relative),"utf8"),start=source.indexOf("  // The names-only catalogue"),end=source.indexOf("  function syncFinancerField()",start);assert.ok(start>=0&&end>start);
  class Option{constructor(text,value){this.text=text;this.value=value;}} let options=[],value="",failed=false,names=["New Local Finance","TVS Credit Services"],calls=0;
  const select={get options(){return options;},get value(){return value;},set value(v){value=options.some(o=>o.value===v)?v:"";},replaceChildren(...x){options=x;value="";},add(o){options.push(o);}};const status={};
  const context={apkProfile:{},token:"tenant-token",Option,$:id=>id==="financerName"?select:{append(){}},document:{createElement:()=>({style:{},setAttribute(){}})},request:async(url,opt)=>{assert.equal(url,"/api/upload-portal/financiers");assert.equal(opt.cache,"no-store");calls++;if(failed)throw Error("Failed to fetch");return{financiers:names};}};vm.createContext(context);vm.runInContext(source.slice(start,end),context);
  await vm.runInContext('loadFinancierOptions()',context);assert.deepEqual(options.map(o=>o.value),["",...names]);
  names=["Renamed Finance"];await vm.runInContext('loadFinancierOptions("TVS Credit Services")',context);assert.equal(select.value,"TVS Credit Services");assert.ok(options.some(o=>o.value==="Renamed Finance"));
  failed=true;await vm.runInContext('loadFinancierOptions("TVS Credit Services")',context);assert.equal(select.value,"TVS Credit Services");assert.equal(vm.runInContext('financierRetry.hidden',context),false);assert.equal(calls,3);
  assert.match(source,/await loadFinancierOptions\(\);/);assert.match(source,/await loadFinancierOptions\(customer\.financerName\|\|""\)/);
 }
});

test("report and ledger searches match text, master paths and exact ledger keys without changing eligibility",()=>{
 const {ledgerReportChoices,matchReportChoices,chartOf,masterOf}=require("../upload/business-accounts");
 const records=[
  {type:"master",description:"banks",displayName:"Branch banks",ledgerGroup:"Cash & bank",parentMaster:"Cash & bank"},
  {type:"ledger",description:"bank-z",displayName:"Union Bank of India",ledgerGroup:"Cash & bank",parentMaster:"banks"},
  {type:"ledger",description:"bank-a",displayName:"Axis Bank",ledgerGroup:"Cash & bank",parentMaster:"banks"},
  {type:"ledger",description:"TR:123",displayName:"Ramesh · CH123",ledgerGroup:"Receivables"},
  {type:"ledger",description:"voided",displayName:"Old account",ledgerGroup:"Receivables",voidedAt:"x"}
 ];
 const accounts=[...chartOf(records).values()],folders=masterOf(records),choices=ledgerReportChoices(accounts,folders);
 assert.deepEqual(matchReportChoices(choices,"  BRANCH  banks ").map(c=>c.value),["bank-a","bank-z"]);
 assert.deepEqual(matchReportChoices(choices,"union INDIA").map(c=>c.value),["bank-z"]);
 assert.deepEqual(matchReportChoices(choices,"ch123").map(c=>c.value),["TR:123"]);
 assert.deepEqual(matchReportChoices(choices,"tr:123").map(c=>c.value),["TR:123"]);
 assert.deepEqual(matchReportChoices(choices,"old account"),[]);
 assert.deepEqual(matchReportChoices(ledgerReportChoices(accounts.filter(a=>a.group==="Cash & bank"),folders),"ramesh"),[]);
 const reports=[{value:"ledger",label:"General ledger"},{value:"cash",label:"Cash & bank book"},{value:"trial",label:"Trial balance"}];
 assert.deepEqual(matchReportChoices(reports,"BANK").map(c=>c.value),["cash"]);
 assert.deepEqual(matchReportChoices(reports,""),reports);
});

test("searchable report selectors retain the active selection and only change the report on explicit selection",()=>{
 const {searchableReportSelect}=require("../upload/business-accounts");
 class Element{
  constructor(tag){this.tag=tag;this.children=[];this.value="";this.textContent="";}
  append(...nodes){this.children.push(...nodes);}
  add(node){this.append(node);}
  replaceChildren(){this.children=[];}
  setAttribute(){}
 }
 const savedDocument=global.document,savedOption=global.Option;
 global.document={createElement:tag=>new Element(tag)};
 global.Option=class{constructor(text,value){this.text=text;this.value=value;}};
 try{
  const host=new Element("div"),changes=[],choices=[{value:"cash",label:"Cash",group:"Cash & bank"},{value:"union",label:"Union Bank",group:"Cash & bank"},{value:"customer",label:"Ramesh",group:"Receivables"}];
  const select=searchableReportSelect(host,"Ledger account","Search ledger accounts",choices,"cash",v=>changes.push(v),true);
  const [search,label,status]=host.children[0].children;
  assert.equal(label.children[0],select);
  assert.deepEqual(select.children.map(g=>g.label),["Cash & bank","Receivables"]);
  search.value="union";search.oninput();
  assert.equal(select.value,"cash");assert.deepEqual(changes,[]);assert.equal(status.textContent,"1 matching option");
  assert.deepEqual(select.children.map(g=>g.children.map(o=>o.value)),[["cash"],["union"]]);
  search.value="not found";search.oninput();assert.match(status.textContent,/No matching options/);assert.equal(select.value,"cash");
  search.value="";search.oninput();assert.equal(status.textContent,"");assert.equal(select.value,"cash");
  select.value="union";select.onchange();assert.deepEqual(changes,["union"]);
  select.value="unknown";select.onchange();assert.deepEqual(changes,["union"]);
 }finally{if(savedDocument===undefined)delete global.document;else global.document=savedDocument;if(savedOption===undefined)delete global.Option;else global.Option=savedOption;}
});

test("customer ledger separates receipt methods and discounts, with finance disbursements informational only",()=>{
 const {ledgerMovements,journalOf,financials,financePending}=require("../upload/business-accounts");
 const customer="TR:customer1",financier="TVS Credit",bank="Union Bank of India";
 const line=(account,debit,credit)=>({account,debit,credit});
 const voucher=(_id,date,sourceKind,lines,extra={})=>({_id,date,type:"voucher",entryKind:"receipt",sourceKind,description:_id,lines,...extra});
 const records=[
  {type:"ledger",description:customer,ledgerGroup:"Receivables"},{type:"ledger",description:financier,ledgerGroup:"Receivables"},{type:"ledger",description:bank,ledgerGroup:"Cash & bank"},
  voucher("invoice","2026-11-30","trInvoice",[line(customer,10000000,0),line("Sales",0,10000000)]),
  voucher("receipt","2026-12-01","trReceipt",[line("Cash",2000000,0),line(bank,3000000,0),line("Discounts Allowed",500000,0),line(customer,0,5500000)]),
  voucher("allocation","2026-12-02","trFinanceAllocation",[line(financier,4500000,0),line(customer,0,4500000)]),
  voucher("disbursement1","2026-12-03","trFinanceReceipt",[line(bank,2000000,0),line(financier,0,2000000)],{financeAllocationId:"allocation",reference:"UTR1"}),
  voucher("disbursement2","2026-12-04","trFinanceReceipt",[line(bank,2500000,0),line(financier,0,2500000)],{financeAllocationId:"allocation"}),
  voucher("voided","2026-12-05","trReceipt",[line("Cash",100,0),line(customer,0,100)],{voidedAt:"2026-12-05"}),
  voucher("unrelated","2026-12-05","trFinanceReceipt",[line(bank,100,0),line(financier,0,100)],{financeAllocationId:"other-allocation"})
 ];
 const journal=journalOf(records),index=new Map(records.map(r=>[r._id,r])),statement=ledgerMovements(journal,index,customer,"2026-12-01","2026-12-31");
 assert.equal(statement.opening,10000000);assert.equal(statement.closing,0);
 assert.deepEqual(statement.movements.map(v=>[v.id,v.type,v.accounts,v.credit,v.balance]),[
  ["receipt","Cash payment",["Cash"],2000000,8000000],
  ["receipt","Cash / bank payment",[bank],3000000,5000000],
  ["receipt","Discount allowed",["Discounts Allowed"],500000,4500000],
  ["allocation","Finance allocation",[financier],4500000,0],
  ["disbursement1","Finance disbursement (info)",[bank],0,0],
  ["disbursement2","Finance disbursement (info)",[bank],0,0]
 ]);
 assert.match(statement.movements[4].description,/UTR1/);
 assert.match(statement.movements[4].description,/no customer balance change/);
 assert.equal(statement.movements[4].debit,0);
 assert.equal(financePending(records)[0].pending,0);
 const books=financials(records,"2026-12");assert.equal(statement.closing,books.accounts.find(a=>a.name===customer).balance);assert.equal(books.trialDifference,0);
 const prior=ledgerMovements(journal,index,customer,"2026-12-03","2026-12-03");assert.equal(prior.opening,0);assert.equal(prior.movements.length,1);assert.equal(prior.movements[0].id,"disbursement1");
 const bankReport=ledgerMovements(journal,index,bank,"2026-12-01","2026-12-31");assert.equal(bankReport.movements.length,4);assert.equal(bankReport.closing,books.accounts.find(a=>a.name===bank).balance);
 assert.ok(bankReport.movements.every(v=>v.type!=="Finance disbursement (info)"));
});

test("ledger breakdown preserves compound vouchers and handles discount-only receipts",()=>{
 const {ledgerMovements,journalOf}=require("../upload/business-accounts");
 const customer="TR:1",date="2026-12-01",records=[
 {_id:"1",date,type:"voucher",sourceKind:"trReceipt",lines:[{account:"Discounts Allowed",debit:100,credit:0},{account:customer,debit:0,credit:100}]},
 {_id:"2",date,type:"voucher",entryKind:"journal",lines:[{account:"Cash",debit:150,credit:0},{account:"Bank",debit:50,credit:0},{account:customer,debit:0,credit:200}]},
 {_id:"3",date,type:"voucher",sourceKind:"trReceipt",lines:[{account:"Cash",debit:100,credit:0},{account:"Other",debit:0,credit:50},{account:customer,debit:0,credit:50}]}
 ];
 const result=ledgerMovements(journalOf(records),new Map(records.map(r=>[r._id,r])),customer,date,date);
 assert.equal(result.movements.length,3);assert.equal(result.movements[0].type,"Discount allowed");
 assert.equal(result.movements[1].credit,200);assert.equal(result.movements[2].credit,50);assert.equal(result.closing,-350);
});
