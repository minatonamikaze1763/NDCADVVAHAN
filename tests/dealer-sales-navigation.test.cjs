"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const read=file=>fs.readFileSync(path.join(__dirname,"../upload",file),"utf8");
class Node {
  constructor(tag){this.tagName=tag;this.childNodes=[];this.textContent="";this.value="";this.attributes={};this.dataset={};this.style={};this.hidden=false;this.classes=new Set();this.classList={add:x=>this.classes.add(x),remove:x=>this.classes.delete(x),contains:x=>this.classes.has(x),replace:(a,b)=>{this.classes.delete(a);this.classes.add(b);},toggle:(x,on)=>{if(on)this.classes.add(x);else this.classes.delete(x);}};}
  get lastElementChild(){return this.childNodes.at(-1);}
  get children(){return this.childNodes;}
  append(...children){for(const child of children)child.parentElement=this;this.childNodes.push(...children);}
  replaceChildren(...children){this.childNodes=[];this.append(...children);if(this.tagName==="select")this.value=this.options[0]?.value||"";}
  add(option){this.append(option);if(this.childNodes.length===1)this.value=option.value;}
  get options(){return this.childNodes.flatMap(n=>n.tagName==="optgroup"?n.childNodes:n.tagName==="option"?[n]:[]);}
  get previousElementSibling(){const siblings=this.parentElement?.childNodes||[];return siblings[siblings.indexOf(this)-1];}
  removeAttribute(k){delete this.attributes[k];}
  setAttribute(k,v){this.attributes[k]=v;}
  setCustomValidity(){}
  matches(selector){return this.tagName===selector;}
  querySelectorAll(){return [];}
  querySelector(){return null;}
  addEventListener(){}
  removeEventListener(){}
  scrollIntoView(){}
  showModal(){this.open=true;}
  close(){this.open=false;this.onclose?.();}
  focus(){}
  remove(){}
  prepend(node){this.childNodes.unshift(node);}
  insertRow(index=-1){const row=new Node("tr");row.cells=row.childNodes;if(index<0||index>=this.childNodes.length)this.append(row);else this.childNodes.splice(index,0,row);this.childNodes.forEach((child,i)=>child.rowIndex=i);return row;}
  insertCell(){const cell=new Node("td");this.append(cell);return cell;}
  dispatchEvent(){}
}
const flatten=node=>[node,...node.childNodes.flatMap(flatten)];
const buttons=node=>flatten(node).filter(x=>x.tagName==="button");
function ui(profession,validatePreview=()=>{},getAdditionalCharges=()=>[],override=()=>undefined,getAccessories=()=>null){
  const nodes={appView:new Node("section"),customerForm:new Node("form"),saleDraftPrepare:new Node("button"),customerDialog:new Node("dialog")},requests=[];
  nodes.customerDialog.open=true;
  for(const name of ["customerPurpose","saleNominee","saleNomineeRelation","saleNomineeAge","saleRegisterAt","saleAdvancePaid","vehicleModel","variant","paymentMode","financerName","customerName","chassisNumber","engineNumber","exShowroomPrice","onRoadPrice","roadTax","insuranceAmount","registrationCharges","invoiceAmount","downPayment","financedAmount","saleDiscount","saleFinanceCharges","saleNetPrice"])nodes[name]=new Node("input");
  Object.assign(nodes.vehicleModel,{value:"Jupiter"});nodes.variant.value="ZX";nodes.paymentMode.value="Cash";nodes.customerName.value="Test Customer";
  const master={_id:"a",model:"Jupiter",variant:"ZX",charges:[{id:"ex-showroom",label:"Ex-showroom",amount:8000000},{id:"custom-1",label:"Dealer add-on",amount:100000},{id:"hp",label:"HP",amount:50000}]};
  const docket=status=>({_id:"d1",customerCode:"CX001",customer:{customerName:"Test"},pricing:{model:"Jupiter",net:10000},paid:status==="sold"?10000:0,status,createdAt:"2026-12-20",closedAt:"2026-12-20",payments:[]});
  const document={getElementById:id=>nodes[id],createElement:tag=>new Node(tag),createTextNode:text=>Object.assign(new Node("#text"),{textContent:text}),body:new Node("body")};
  const sandbox={document,window:{},crypto:{randomUUID:()=>"test-payment-00000001"},Node,Option:class extends Node{constructor(t,v){super("option");this.value=v;this.textContent=t;}},URLSearchParams,Date,Event:class{},CustomEvent:class{},clearTimeout,setTimeout,alert:()=>{},confirm:()=>false};vm.createContext(sandbox);vm.runInContext(read("dealer-sales.js"),sandbox);
  const profile=()=>({profession,isSubUser:true,permissions:{}}),request=async(url,opts)=>{
    requests.push([url,opts]);const result=override(url,opts);if(result!==undefined)return result;if(url.endsWith("/sync-vehicle-masters"))return {synced:0};if(url.endsWith("/prices"))return {prices:[master],dealer:{name:"Dealer A"}};
    if(url.includes("/price-match?"))return {master};
    if(url.endsWith("/models"))return {models:[{model:"Jupiter",variant:"ZX"}]};
    if(url.includes("/dashboard?"))return {employees:[],totals:{sold:1,revenue:10000,pending:0,quotes:1,converted:1,activeEmployees:1,employees:1}};
    const q=new URL(url,"https://example.test").searchParams;
    if(url.includes("/dockets?"))return {dockets:[docket(q.get("status")==="sold"?"sold":"pending")],total:1,summary:{net:10000,paid:0,balance:10000}};
    if(url.includes("/quotations?"))return {quotations:[{_id:"q",customer:{customerName:"Enquiry",mobileNumber:"9876543210"},status:"enquiry",interest:{model:"Jupiter"},createdAt:"2026-12-20"}],total:1};
    throw Error("Unexpected request "+url);
  };
  const module=sandbox.window.NdcDealerSales,workspace=module.create({request,profile,validatePreview,getAdditionalCharges,getAccessories,onNewCustomer:async()=>{}});
  return {workspace,requests,module,root:workspace.root,nodes,body:document.body};
}
test("six dedicated navigation tabs, price settings restricted",()=>{
  const source=read("upload.js");
  assert.match(source,/\[\["sales","Sales"\],\["accounts","Accounts"\],\["quotations","Quotations"\],\["pricelist","Price List"\],\["masters","Masters"\],\["settings","Settings"\],\["dashboard","Dashboard"\]\]/);
  assert.match(source,/\["settings","dashboard","masters"\]\.includes\(mode\)&&!r\.manager/);
  const {module}=ui("TR Operator");assert(module.roles({profession:"TR Operator"}).read);assert(!module.roles({profession:"Accountant",isSubUser:true}).manager);assert(module.roles({profession:"MD"}).manager);
});
test("accounts completed rows offer printing only, not payment or closing",async()=>{
  const {workspace,root,requests}=ui("Accountant");await workspace.show("accounts");
  assert(buttons(root).some(b=>b.textContent==="Receive payment"));
  await buttons(root).find(b=>b.textContent==="Completed Reports").onclick();
  const names=buttons(root).map(b=>b.textContent);
  assert(names.includes("Print docket"));assert(names.includes("Print report page"));
  assert(!names.includes("Receive payment"));assert(!names.includes("Close sale"));
  assert(requests.at(-1)[0].includes("status=sold"));
});
test("sales is tracking only; quotes expose enquiries and generation for sales executives",async()=>{
  const {workspace,root}=ui("Sales Executive");
  await workspace.show("sales");assert(!buttons(root).some(b=>b.textContent==="Receive payment"));assert(buttons(root).some(b=>b.textContent==="New sale draft"));
  await workspace.show("quotations");const names=buttons(root).map(b=>b.textContent);assert(names.includes("New enquiry"));assert(names.includes("New quotation"));assert(names.includes("Generate quotation"));
});
test("non-manager cannot render Settings; read-only user cannot mutate quotations",async()=>{
  const {workspace,root,requests}=ui("TR Operator");await workspace.show("settings");assert.equal(requests.length,0);
  await workspace.show("quotations");assert(!buttons(root).some(b=>["New enquiry","New quotation","Generate quotation"].includes(b.textContent)));
});

test("manager dashboard is role gated and loads tenant metrics",async()=>{
  const staff=ui("Accountant");await staff.workspace.show("dashboard");assert.equal(staff.requests.length,0);
  const md=ui("MD");await md.workspace.show("dashboard");assert(md.requests.some(r=>r[0].includes("/dashboard?")));assert(flatten(md.root).some(n=>n.textContent==="Completed dockets"));
});
test("GM settings shows dedicated sections and discovered model choices",async()=>{
  const gm=ui("General Manager");await gm.workspace.show("settings");assert(gm.requests.some(r=>r[0].endsWith("/models")));
  for(const name of ["Price masters","User management","Price list reports","Dealer preferences"])assert(buttons(gm.root).some(b=>b.textContent===name));
  assert(flatten(gm.root).some(n=>n.textContent==="Jupiter / ZX"));
});

test("customer form auto-fills from exact master, removes separate amount entry and preserves invoice price",async()=>{
  const source=read("upload.js"),html=read("index.html"),invoice=read("vehicle-report-ui.js");
  assert.match(html,/<input id="purchaseAmount" type="hidden">/);
  assert.match(html,/<input id="invoiceAmount" type="hidden">/);
  assert.match(invoice,/Saved invoice value/);
  assert.match(invoice,/data-vp-amount type="number" readonly/);
  const start=source.indexOf("  const masterPriceKeys="),end=source.indexOf("  function schedulePriceAutofill()",start);
  const nodes={};const node=id=>nodes[id]??=new Node("input");node("customerDialog").open=true;
  node("vehicleModel").value="Jupiter";node("variant").value="ZX";node("customerPurpose").value="tr-and-documents-upload";node("paymentMode").value="Cash";
  const fields={exShowroomPrice:"80000.00",invoiceAmount:"80000.00",onRoadPrice:"99000.00",insuranceAmount:"6000.00",roadTax:"12000.00",registrationCharges:"0.00"};
  let url,found=true;const master={model:"Jupiter",variant:"ZX",charges:[{id:"ex-showroom",label:"Ex-showroom",amount:8000000},{id:"insurance",label:"Insurance",amount:600000},{id:"life-tax",label:"Life tax",amount:1200000},{id:"custom",label:"Custom charge",amount:100000},{id:"hp",label:"HP",amount:50000}]};
  const ctx={ window:{NdcDealerSales:ui("TR Operator").module},$:node,document:{createElement:t=>new Node(t)},pendingDocketEdit:false,apkProfile:{},token:"session",canManageAccessories:()=>true,customerAccessories:{quote:()=>null},editingCustomerId:null,editingCustomerPurpose:null,dealerSales:null,URLSearchParams,Event:class{},clearTimeout(){},validateOrp(){},updateVehicleTaxPreview(){},request:async u=>{url=u;return found?{fields,master}:{fields:null,master:null};}};
  vm.createContext(ctx);vm.runInContext(source.slice(start,end),ctx);await vm.runInContext("autofillCustomerPrice()",ctx);
  assert.match(url,/price-match\?model=Jupiter&variant=ZX/);
  for(const key of ["exShowroomPrice","onRoadPrice","insuranceAmount","roadTax","registrationCharges"]){assert.equal(node(key).value,fields[key]);assert.equal(node(key).readOnly,true);}
  assert.equal(node("invoiceAmount").value,fields.exShowroomPrice);
  assert(flatten(node("customerMasterCharges")).some(n=>n.textContent==="Custom charge"));
  const labels=flatten(node("customerMasterCharges")).filter(n=>n.tagName==="label");
  assert.deepEqual(labels.map(n=>n.childNodes[1].textContent),["Insurance","Custom charge"]);
  const insurance=labels[0].childNodes[0];insurance.checked=false;insurance.onchange();
  assert.equal(node("insuranceAmount").value,"0.00");assert.equal(node("onRoadPrice").value,"93000.00");
  await vm.runInContext("autofillCustomerPrice()",ctx);assert.equal(node("onRoadPrice").value,"93000.00");
  assert(flatten(node("customerMasterCharges")).some(n=>n.textContent==="Final on-road price (ORP)"));
  assert(flatten(node("customerMasterCharges")).some(n=>n.textContent==="Excluded — finance only"));
  node("paymentMode").value="Finance";vm.runInContext("refreshModePricing()",ctx);
  assert.equal(node("onRoadPrice").value,"93500.00");
  node("saleDiscount").value="1500";node("financedAmount").value="70000";node("saleFinanceCharges").value="2500";
  vm.runInContext("refreshCustomerAmounts()",ctx);
  assert.equal(node("saleNetPrice").value,"92000.00");assert.equal(node("downPayment").value,"22000.00");
  node("paymentMode").value="Cash";vm.runInContext("refreshModePricing()",ctx);
  assert.equal(node("onRoadPrice").value,"93000.00");
  assert.equal(node("saleNetPrice").value,"91500.00");assert.equal(node("downPayment").value,"");
  node("variant").value="Unmatched";found=false;await vm.runInContext("autofillCustomerPrice()",ctx);
  assert.equal(node("exShowroomPrice").value,"");assert.equal(node("exShowroomPrice").readOnly,true);
  assert.match(node("customerPriceMasterStatus").textContent,/creation is blocked/);
  assert.match(source,/stockLookupFeedback.textContent = "Vehicle found. Stock details filled.*?"[^;]*;[\s\S]*?clearTimeout\(masterPriceTimer\);\s*await autofillCustomerPrice\(\)/);
});

test("unsaved sale preview uses the same final docket format, custom charges and watermark without a write",async()=>{
  const h=ui("Sales Executive");await h.workspace.prepareDraft();
  const document={title:"",body:new Node("body"),head:new Node("head"),createElement:t=>new Node(t),getElementById:()=>null};
  const popup={document,closed:false,focus(){},close(){this.closed=true;}};
  h.workspace.previewDraft(popup);
  const texts=flatten(document.body).map(n=>n.textContent);
  assert(texts.includes("PREVIEW ONLY"));assert(texts.includes("CUSTOMER SALE DOCKET"));assert(texts.includes("Dealer add-on"));assert(texts.includes("Not assigned"));
  assert(h.requests.every(([,opts])=>opts.method==="GET"));
  assert.match(document.head.childNodes[0].textContent,/docket-watermark.*z-index: *2/);
  h.workspace.clearDraft();assert(popup.closed);
});

test("staff price list is current-only, with no edit or history actions",async()=>{
  const h=ui("TR Operator");await h.workspace.show("pricelist");
  assert.deepEqual(h.requests.map(([url])=>url),["/api/upload-portal/sales/prices"]);
  const names=buttons(h.root).map(b=>b.textContent);
  assert(names.includes("Print latest price list"));assert(names.includes("Print"));assert(!names.includes("Edit"));assert(!names.includes("Price list reports"));
});
test("draft receives optional selections and preserves mandatory amounts",async()=>{
  const h=ui("Sales Executive");await h.workspace.prepareDraft({selected:[]});
  assert.equal(h.nodes.onRoadPrice.value,"80000.00");assert.deepEqual(Array.from(h.workspace.getDraft().selected),["ex-showroom"]);
  h.workspace.setDraftSelection(["custom-1"]);assert.equal(h.nodes.onRoadPrice.value,"81000.00");assert.deepEqual(Array.from(h.workspace.getDraft().selected),["ex-showroom","custom-1"]);
});

test("draft follows finance selection and excludes HP on cash even when selected",async()=>{
  const h=ui("Sales Executive");await h.workspace.prepareDraft({selected:["hp"]});
  assert.equal(h.nodes.onRoadPrice.value,"80000.00");
  h.nodes.paymentMode.value="Finance";h.nodes.financerName.value="Bank";h.workspace.setDraftSelection([],"Finance");
  assert.equal(h.nodes.onRoadPrice.value,"80500.00");assert(h.workspace.getDraft().selected.includes("hp"));
  h.nodes.paymentMode.value="Cash";h.workspace.setDraftSelection(["hp"],"Cash");
  assert.equal(h.nodes.onRoadPrice.value,"80000.00");assert(!h.workspace.getDraft().selected.includes("hp"));
});
test("customer action validation blocks missing details and finance without a lender",async()=>{
  const source=read("upload.js");const a=source.indexOf("  function assertCustomerFields("),b=source.indexOf("  async function configureSaleDraft(",a);
  const nodes={};const node=id=>nodes[id]??={value:"valid",focus(){}};
  node("customerPurpose").value="tr-and-documents-upload";node("chassisNumber").value="MD123456789012345";node("paymentMode").value="Cash";
  node("customerForm").reportValidity=()=>true;node("customerForm").checkValidity=()=>true;node("customerForm").querySelectorAll=()=>[];
  const ctx={window:{NdcDealerSales:ui("Sales Executive").module},apkProfile:{profession:"Sales Executive",isSubUser:true},additionalSaleCharges:[],pendingDocketEdit:false,$:node,strictSaleContext:()=>true,matchedPriceMaster:{},masterPriceSignature:"m",modelSignature:()=>"m",requiredSaleFields:["vehicleModel","exShowroomPrice","onRoadPrice"],validateExShowroomPrice:()=>true,validateOrp:()=>true,calculateCustomerAmounts:()=>({}),editingCustomerId:null,customerSmartScan:null,dealerSales:{hasDraft:()=>true,getDraft(){}},status(){}};
  vm.createContext(ctx);vm.runInContext(source.slice(a,b),ctx);
  await vm.runInContext("validateCustomerAction()",ctx);
  node("vehicleModel").value="";await assert.rejects(vm.runInContext("validateCustomerAction()",ctx),/Complete all required/);
  node("vehicleModel").value="Jupiter";node("paymentMode").value="Finance";node("financerName").value="";
  await assert.rejects(vm.runInContext("validateCustomerAction()",ctx),/Choose a financer/);
  node("financerName").value="Bank";node("customerForm").checkValidity=()=>false;
  assert.throws(()=>vm.runInContext("assertCustomerFields(false)",ctx),/correct invalid values/);
  assert.match(source,/await validateCustomerAction\(\);\s*if\(!sales.hasDraft\(\)\)/);
});

test("form discount, finance DD and informational charges flow into saved draft and print preview",async()=>{
  const h=ui("Sales Executive");h.nodes.paymentMode.value="Finance";h.nodes.financerName.value="Bank";
  h.nodes.saleDiscount.value="1500";h.nodes.financedAmount.value="60000";h.nodes.saleFinanceCharges.value="2800";
  await h.workspace.prepareDraft({selected:[]});
  const draft=h.workspace.getDraft();assert.equal(draft.discount,"1500");assert.equal(draft.dd,"60000");assert.equal(draft.financeCharges,"2800");
  const p=h.module.saleAmounts(8050000,"Finance",draft);assert.equal(p.net,7900000);assert.equal(p.down,1900000);assert.equal(p.financeCharges,280000);
  const document={title:"",body:new Node("body"),head:new Node("head"),createElement:t=>new Node(t),getElementById:()=>null};
  const popup={document,closed:false,focus(){},close(){this.closed=true;}};h.workspace.previewDraft(popup);
  const texts=flatten(document.body).map(n=>n.textContent);assert(texts.includes("Final sale price"));assert(texts.includes("Finance charges (information only)"));assert(texts.includes("Down payment"));
  h.nodes.saleDiscount.value="100000";assert.throws(()=>h.workspace.getDraft(),/exceed/);h.workspace.clearDraft();
  const cash=h.module.saleAmounts(8000000,"Cash",{discount:"1500",dd:"60000",financeCharges:"2800"});
  assert.equal(cash.net,7850000);assert.equal(cash.dd,0);assert.equal(cash.financeCharges,0);
});

test("quotation table and printed document use the permanent QUOT number, never the Mongo ID",async()=>{
  const {workspace,root}=ui("Sales Executive");
  await workspace.show("quotations");
  assert(flatten(root).some(node=>node.textContent==="Quotation No."));
  const source=read("dealer-sales.js");
  assert.match(source,/record\.quotationNumber/);
  assert.doesNotMatch(source,/record\.customerCode\|\|record\._id/);
});

test("sale-only additional charges flow into cash and finance draft payload without touching master selection",async()=>{
  const extra=[{description:"Delivery handling",amount:"1500.25"},{description:"Optional service",amount:"499.75"}];
  const h=ui("Sales Executive",()=>{},()=>extra);
  await h.workspace.prepareDraft();
  assert.equal(h.nodes.onRoadPrice.value,"83000.00");
  const cash=h.workspace.getDraft();
  assert.deepEqual(JSON.parse(JSON.stringify(cash.additionalCharges)),[{description:"Delivery handling",amount:"1500.25"},{description:"Optional service",amount:"499.75"}]);
  assert(!cash.selected.includes("Delivery handling"));
  h.nodes.paymentMode.value="Finance";h.nodes.financedAmount.value="60000";h.nodes.saleFinanceCharges.value="0";h.workspace.refreshDraftAmounts();
  assert.equal(h.nodes.onRoadPrice.value,"83500.00");
  extra[0].amount="0";assert.throws(()=>h.workspace.getDraft(),/positive additional charge/);
});


test("sales form adds, updates and removes repeated transaction charges before the ORP",async()=>{
 const source=read("upload.js"),start=source.indexOf("  const masterPriceKeys="),end=source.indexOf("  function schedulePriceAutofill()",start);
 const nodes={},node=id=>nodes[id]??=new Node("input");
 node("customerDialog").open=true;node("vehicleModel").value="Jupiter";node("variant").value="ZX";node("customerPurpose").value="tr-and-documents-upload";node("paymentMode").value="Cash";
 const master={_id:"master",model:"Jupiter",variant:"ZX",charges:[{id:"ex-showroom",label:"Ex-showroom",amount:10000000},{id:"extra",label:"Master extras",amount:550000}]};
 const ctx={window:{NdcDealerSales:ui("Sales Executive").module},$:node,document:{createElement:t=>new Node(t)},apkProfile:{profession:"Sales Executive",isSubUser:true},token:"session",canManageAccessories:()=>true,customerAccessories:{quote:()=>null},editingCustomerId:null,editingCustomerPurpose:null,dealerSales:null,URLSearchParams,Event:class{},clearTimeout(){},validateOrp(){},updateVehicleTaxPreview(){},request:async()=>({master,fields:{}})};
 vm.createContext(ctx);vm.runInContext(source.slice(start,end),ctx);await vm.runInContext("autofillCustomerPrice()",ctx);
 const host=node("customerMasterCharges"),findButton=label=>buttons(host).find(b=>b.textContent===label),findInputs=label=>flatten(host).filter(n=>n.attributes["aria-label"]===label);
 assert.equal(node("onRoadPrice").value,"105500.00");
 findButton("Add additional charge").onclick();
 findInputs("Additional charge description")[0].value="Delivery";findInputs("Additional charge description")[0].oninput();
 findInputs("Additional charge amount in rupees")[0].value="125.50";findInputs("Additional charge amount in rupees")[0].oninput();
 assert.equal(node("onRoadPrice").value,"105625.50");
 findButton("Add additional charge").onclick();findInputs("Additional charge description")[1].value="Service";findInputs("Additional charge description")[1].oninput();findInputs("Additional charge amount in rupees")[1].value="49.50";findInputs("Additional charge amount in rupees")[1].oninput();
 assert.equal(node("onRoadPrice").value,"105675.00");assert.equal(node("invoiceAmount").value,"100000.00");
 findButton("Remove").onclick();assert.equal(node("onRoadPrice").value,"105549.50");
 assert.equal(master.charges.length,2);
});

test("Entries loads for Accounts, GM and MD; failed bootstrap can be retried without blanking navigation",async()=>{
 for(const role of ["Accountant","Accounts Manager","GM","MD"]){
  let attempts=0;
  const {workspace,root,requests}=ui(role,undefined,undefined,url=>{
   if(url.endsWith("/entries/context")){
    if(++attempts===1)throw new TypeError("Failed to fetch");
    return {vaultLinked:true,ledgers:[],records:[],branches:[],dealer:{}};
   }
  });
  await workspace.show("accounts");
  await buttons(root).find(b=>b.textContent==="Entries").onclick();
  assert(flatten(root).some(n=>n.textContent.includes("Unable to load Entries: Failed to fetch")));
  await buttons(root).find(b=>b.textContent==="Retry Entries").onclick();
  assert(flatten(root).some(n=>n.textContent==="Add transaction"));
  assert(flatten(root).some(n=>n.textContent.includes("Create an active payment ledger")));
  assert(!requests.some(([url])=>url.includes("business-accounts")||url.includes("entries?page=0")||url.includes("customer-accounts")));
 }
});

test("Entries renders a selected ledger and recovers a failed report without enabling stale balance exports",async()=>{
 let attempts=0;
 const {workspace,root,requests}=ui("GM",undefined,undefined,url=>{
  if(url.endsWith("/entries/context"))return {vaultLinked:false,ledgers:[{_id:"ledger-a",kind:"payment",name:"Counter Cash",mode:"Cash"}],records:[],branches:[{name:"Branch A"}],dealer:{}};
  if(url.endsWith("/entries/customer-accounts"))return {rows:[]};
  if(url.includes("/entries?")){
   if(++attempts===1)throw new TypeError("Failed to fetch");
   return {rows:[],total:0,pageSize:50,summary:{opening:100,credit:200,debit:50,closing:250,count:0,creditCount:0,debitCount:0,unallocated:0,pendingBookings:0,netMovement:150,averageCredit:0,largestDebit:0}};
  }
 });
 await workspace.show("accounts");
 await buttons(root).find(b=>b.textContent==="Entries").onclick();
 assert(flatten(root).some(n=>n.textContent==="Add transaction"));
 assert(flatten(root).some(n=>n.textContent.includes("Unable to load transactions: Failed to fetch")));
 assert.equal(buttons(root).find(b=>b.textContent==="Download balance PNG").disabled,true);
 await buttons(root).find(b=>b.textContent==="Retry transactions").onclick();
 assert(flatten(root).some(n=>n.textContent==="Transactions · 0 records"));
 assert.equal(buttons(root).find(b=>b.textContent==="Download balance PNG").disabled,false);
 assert(requests.some(([url])=>url.includes("/entries?ledgerId=ledger-a")));
});

test("All Masters renders before optional requests finish and only fetches later customer pages on demand",async()=>{
 for(const role of ["GM","MD"]){
  let branchAttempts=0;let resolveVault;
  const {workspace,root,requests}=ui(role,undefined,undefined,url=>{
   if(url.endsWith("/masters?page=0"))return {rows:[{_id:"p1",kind:"payment",name:"Counter Cash",mode:"Cash"}],customers:[{customerCode:"CX001",customer:{customerName:"First customer"}}],total:700};
   if(url.endsWith("/masters?page=1"))return {rows:[],customers:[{customerCode:"CX051",customer:{customerName:"Second page customer"}}],total:700};
   if(url.endsWith("/business-accounts/masters-context"))return {records:[],balances:{"PAY:p1":12000}};
   if(url.endsWith("/linked-vault-masters"))return new Promise(resolve=>{resolveVault=resolve;});
   if(url.endsWith("/inventory/meta")){if(++branchAttempts===1)throw Error("Failed to fetch");return {branches:[{id:"ho",name:"HO"}]};}
  });
  await workspace.show("masters");
  assert(flatten(root).some(n=>n.textContent==="Accounts master"),flatten(root).map(n=>n.textContent).filter(Boolean).slice(-20).join(" | ").slice(0,2000));
  assert(flatten(root).some(n=>n.textContent==="Counter Cash"));
  assert(flatten(root).some(n=>n.textContent==="₹120.00"));
  assert(!requests.some(([url])=>url.endsWith("/business-accounts")||url.endsWith("/masters?page=1")));
  await buttons(root).find(b=>b.textContent==="Next").onclick();
  assert(flatten(root).some(n=>n.textContent==="Second page customer"));
  await new Promise(resolve=>setImmediate(resolve));
  assert(flatten(root).some(n=>n.textContent.includes("Unable to load branches: Failed to fetch")));
  await buttons(root).find(b=>b.textContent==="Retry branches").onclick();
  assert(flatten(root).some(n=>n.textContent==="Branches master"));
  resolveVault({connected:false});await new Promise(resolve=>setImmediate(resolve));
 }
});

test("Receive payment only offers configured active modes and selects a single cash ledger automatically",async()=>{
 for(const configured of [[{_id:"cash",kind:"payment",mode:"Cash",name:"Counter cash",active:true}],[{_id:"cash",kind:"payment",mode:"Cash",name:"Counter cash",active:true},{_id:"bank",kind:"payment",mode:"Bank",name:"Settlement bank",active:true},{_id:"card",kind:"payment",mode:"Credit Card",name:"Disabled card",active:false}]]){
  const {workspace,root,body}=ui("Accountant",undefined,undefined,url=>url.endsWith("/master-options")?{rows:configured}:undefined);
  await workspace.show("accounts");await buttons(root).find(b=>b.textContent==="Receive payment").onclick();
  const dialog=body.childNodes.find(n=>n.tagName==="dialog");assert(dialog);
  const [mode,account]=flatten(dialog).filter(n=>n.tagName==="select");
  assert.deepEqual(mode.options.map(o=>o.value),configured.length===1?["Cash"]:["Cash","UPI","Bank Transfer","Cheque"]);
  assert.equal(account.value,"cash");assert.equal(account.required,true);
  if(configured.length>1){mode.value="UPI";mode.onchange();assert.equal(account.value,"bank");}
 }
});

test("historical receipt assignment requires explicit compatible bank and reason, then refreshes report",async()=>{
  let assigned=false;
  const row={id:"owner:sale-receipt:upi",receiptNumber:"REC0000022",customer:"Customer",customerId:"CX1",mode:"UPI",ledgerId:"unassigned",credit:1672500,debit:0,balance:1672500,canAssignLedger:true};
  const available=[{id:"unassigned",name:"Unassigned / default accounts",active:true,mode:"Other"},{id:"bank1",name:"Bank A",active:true,mode:"Bank"},{id:"bank2",name:"Bank B",active:true,mode:"Bank"},{id:"cash",name:"Cash",active:true,mode:"Cash"},{id:"inactive",name:"Inactive bank",mode:"Bank",active:false}];
  const {workspace,root,body,requests}=ui("Accountant",undefined,undefined,(url,opts)=>{
    if(url.endsWith("/payment-ledger-report/assign")){assert.deepEqual(JSON.parse(opts.body),{voucherId:row.id,ledgerId:"bank2",reason:"Verified bank statement"});assigned=true;return {assigned:true};}
    if(url.includes("/payment-ledger-report?")){const id=assigned?"bank2":"unassigned",summary={opening:0,debit:0,credit:1672500,closing:1672500,count:1};return {availableLedgers:available,ledgers:[{...available.find(l=>l.id===id),...summary}],summary,rows:[{...row,ledgerId:id,canAssignLedger:!assigned}],total:1,page:0,pageSize:50,analytics:{}};}
  });
  await workspace.show("accounts");await buttons(root).find(b=>b.textContent==="Ledger Reports").onclick();
  await new Promise(resolve=>setImmediate(resolve));
  const action=buttons(root).find(b=>b.textContent==="Assign Ledger");assert(action);await action.onclick();
  const dialog=body.children.at(-1),pick=flatten(dialog).find(n=>n.tagName==="select"),reason=flatten(dialog).find(n=>n.tagName==="input"),submit=buttons(dialog).find(b=>b.textContent==="Confirm assignment");
  assert.deepEqual(pick.options.map(o=>o.value),["","bank1","bank2"]);assert.equal(pick.value,"");
  await submit.onclick();assert(!assigned);pick.value="bank2";reason.value="Verified bank statement";await submit.onclick();
  assert(assigned);assert(!buttons(root).some(b=>b.textContent==="Assign Ledger"));assert.equal(requests.filter(([url])=>url.includes("/payment-ledger-report?")).length,2);
});

test("zero-value defaults track fresh prices while preserving explicit choices",()=>{
  const {module:m}=ui("Sales Executive");
  const charges=[{id:"ex-showroom",label:"Ex",amount:100},{id:"insurance",label:"Insurance",amount:0},{id:"rta",label:"RTA",amount:0}];
  const overrides=new Map();
  const chosen=()=>Array.from(m.chargeSelection(charges,overrides,"Cash"));
  assert.deepEqual(chosen(),["ex-showroom"]);
  charges[1].amount=50;assert.deepEqual(chosen(),["ex-showroom","insurance"]);
  charges[1].amount=0;assert.deepEqual(chosen(),["ex-showroom"]);
  overrides.set("insurance",true);assert.deepEqual(chosen(),["ex-showroom","insurance"]);
  overrides.set("insurance",false);charges[1].amount=50;assert.deepEqual(chosen(),["ex-showroom"]);
  charges[2].amount=50;overrides.set("rta",false);assert.deepEqual(chosen(),["ex-showroom","rta"]);
});
test("accessories contribute gross amount to draft ORP and only SKU quantities go to API",async()=>{
  const bundle={rows:[{sku:"MAT",quantity:2}],lines:[{sku:"MAT",name:"Mat",quantity:2,unitPaise:10000,netPaise:20000,taxPaise:3600}],totalPaise:23600,remarks:""};
  const h=ui("Sales Executive",()=>{},()=>[],()=>undefined,()=>bundle);
  await h.workspace.prepareDraft();
  assert.equal(h.nodes.onRoadPrice.value,"81236.00");
  assert.deepEqual(JSON.parse(JSON.stringify(h.workspace.getDraft().accessories)),{rows:bundle.rows,remarks:"",expectedTotalPaise:23600});
  h.nodes.saleDiscount.value="100";h.nodes.paymentMode.value="Finance";h.nodes.financedAmount.value="60000";h.nodes.saleFinanceCharges.value="0";h.workspace.refreshDraftAmounts();
  assert.equal(h.nodes.onRoadPrice.value,"81736.00");
});

test("selector warranty and configured subsidy flow through draft and invoice calculation",async()=>{
  const master={_id:"a",model:"Jupiter",variant:"ZX",subsidyAmount:500000,charges:[
    {id:"ex-showroom",label:"Ex-showroom",amount:8000000},
    {id:"life-tax",label:"Life tax",amount:1200000},
    {id:"ew",label:"Extended warranty",amount:0,type:"selector",options:[{id:"5y",label:"5 years",amount:500000},{id:"7y",label:"7 years",amount:1000000}]}
  ]};
  const h=ui("Sales Executive",()=>{},()=>[],url=>url.endsWith("/prices")?{prices:[master],dealer:{}}:url.includes("/price-match?")?{master}:undefined);
  await h.workspace.prepareDraft({optionSelections:{ew:"7y"},applySubsidy:true});
  assert.equal(h.nodes.onRoadPrice.value,"97000.00");
  assert.equal(h.nodes.invoiceAmount.value,"75000.00");
  assert.equal(h.workspace.getDraft().optionSelections.ew,"7y");
  assert.equal(h.workspace.getDraft().applySubsidy,true);
  h.workspace.setDraftSelection(["ex-showroom","life-tax"],"Cash",{ew:"5y"},false);
  assert.equal(h.nodes.onRoadPrice.value,"97000.00");
  assert.equal(h.nodes.invoiceAmount.value,"80000.00");
  h.workspace.setDraftSelection(["ex-showroom","life-tax"],"Cash",{},true);
  assert.equal(h.nodes.onRoadPrice.value,"87000.00");
});
