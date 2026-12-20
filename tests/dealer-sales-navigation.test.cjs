"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const read=file=>fs.readFileSync(path.join(__dirname,"../upload",file),"utf8");
class Node {
  constructor(tag){this.tagName=tag;this.childNodes=[];this.textContent="";this.value="";this.attributes={};this.hidden=false;this.classList={add:()=>{}};}
  append(...children){this.childNodes.push(...children);}
  replaceChildren(...children){this.childNodes=children;}
  add(option){this.childNodes.push(option);}
  setAttribute(k,v){this.attributes[k]=v;}
  addEventListener(){}
  removeEventListener(){}
  scrollIntoView(){}
  remove(){}
}
const flatten=node=>[node,...node.childNodes.flatMap(flatten)];
const buttons=node=>flatten(node).filter(x=>x.tagName==="button");
function ui(profession){
  const nodes={appView:new Node("section"),customerForm:new Node("form"),saleDraftPrepare:new Node("button")},requests=[];
  const docket=status=>({_id:"d1",customerCode:"CX001",customer:{customerName:"Test"},pricing:{model:"Jupiter",net:10000},paid:status==="sold"?10000:0,status,createdAt:"2026-12-20",closedAt:"2026-12-20",payments:[]});
  const document={getElementById:id=>nodes[id],createElement:tag=>new Node(tag)};
  const sandbox={document,window:{},Node,Option:class extends Node{constructor(t,v){super("option");this.value=v;this.textContent=t;}},URLSearchParams,Date,alert:()=>{},confirm:()=>false};vm.createContext(sandbox);vm.runInContext(read("dealer-sales.js"),sandbox);
  const profile=()=>({profession,permissions:{}}),request=async(url,opts)=>{
    requests.push([url,opts]);if(url.endsWith("/prices"))return {prices:[],dealer:{}};
    if(url.endsWith("/models"))return {models:[{model:"Jupiter",variant:"ZX"}]};
    if(url.includes("/dashboard?"))return {employees:[],totals:{sold:1,revenue:10000,pending:0,quotes:1,converted:1,activeEmployees:1,employees:1}};
    const q=new URL(url,"https://example.test").searchParams;
    if(url.includes("/dockets?"))return {dockets:[docket(q.get("status")==="sold"?"sold":"pending")],total:1,summary:{net:10000,paid:0,balance:10000}};
    if(url.includes("/quotations?"))return {quotations:[{_id:"q",customer:{customerName:"Enquiry",mobileNumber:"9876543210"},status:"enquiry",interest:{model:"Jupiter"},createdAt:"2026-12-20"}],total:1};
    throw Error("Unexpected request "+url);
  };
  const module=sandbox.window.NdcDealerSales,workspace=module.create({request,profile,onNewCustomer:async()=>{}});
  return {workspace,requests,module,root:workspace.root};
}
test("five dedicated navigation tabs, price settings restricted",()=>{
  const source=read("upload.js");
  assert.match(source,/\[\["sales","Sales"\],\["accounts","Accounts"\],\["quotations","Quotations"\],\["settings","Settings"\],\["dashboard","Dashboard"\]\]/);
  assert.match(source,/\["settings","dashboard"\]\.includes\(mode\)&&!r\.manager/);
  const {module}=ui("TR Operator");assert(module.roles({profession:"TR Operator"}).read);assert(!module.roles({profession:"Accountant"}).manager);assert(module.roles({profession:"MD"}).manager);
});
test("accounts completed rows offer printing only, not payment or closing",async()=>{
  const {workspace,root,requests}=ui("Accountant");await workspace.show("accounts");
  assert(buttons(root).some(b=>b.textContent==="Receive payment"));
  await buttons(root).find(b=>b.textContent==="Completed reports").onclick();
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
  assert.match(invoice,/Number\(customer.exShowroomPrice\)>0/);
  assert.match(invoice,/data-vp-amount type="number" readonly/);
  const start=source.indexOf("  const masterPriceKeys="),end=source.indexOf("  function schedulePriceAutofill()",start);
  const nodes={};const node=id=>nodes[id]??=( {value:"",open:true,dispatchEvent(){},textContent:""} );
  node("vehicleModel").value="Jupiter";node("variant").value="ZX";node("customerPurpose").value="tr-and-documents-upload";
  const fields={exShowroomPrice:"80000.00",invoiceAmount:"80000.00",onRoadPrice:"99000.00",insuranceAmount:"6000.00",roadTax:"12000.00",registrationCharges:"0.00"};
  let url;const ctx={ $:node, token:"session",editingCustomerId:null,dealerSales:null,URLSearchParams,Event:class{},clearTimeout(){},validateOrp(){},updateVehicleTaxPreview(){},request:async u=>{url=u;return {fields};}};
  vm.createContext(ctx);vm.runInContext(source.slice(start,end),ctx);await vm.runInContext("autofillCustomerPrice()",ctx);
  assert.match(url,/price-match\?model=Jupiter&variant=ZX/);
  for(const key of ["exShowroomPrice","onRoadPrice","insuranceAmount","roadTax","registrationCharges"]){assert.equal(node(key).value,fields[key]);assert.equal(node(key).readOnly,true);}
  assert.equal(node("invoiceAmount").value,fields.exShowroomPrice);
  assert.match(source,/stockLookupFeedback.textContent = "Vehicle found. Stock details filled.";\s*clearTimeout\(masterPriceTimer\);\s*await autofillCustomerPrice\(\)/);
});
