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
    const q=new URL(url,"https://example.test").searchParams;
    if(url.includes("/dockets?"))return {dockets:[docket(q.get("status")==="sold"?"sold":"pending")],total:1,summary:{net:10000,paid:0,balance:10000}};
    if(url.includes("/quotations?"))return {quotations:[{_id:"q",customer:{customerName:"Enquiry",mobileNumber:"9876543210"},status:"enquiry",interest:{model:"Jupiter"},createdAt:"2026-12-20"}],total:1};
    throw Error("Unexpected request "+url);
  };
  const module=sandbox.window.NdcDealerSales,workspace=module.create({request,profile,onNewCustomer:async()=>{}});
  return {workspace,requests,module,root:workspace.root};
}
test("four dedicated navigation tabs, price settings restricted",()=>{
  const source=read("upload.js");
  assert.match(source,/\[\["sales","Sales"\],\["accounts","Accounts"\],\["quotations","Quotations"\],\["settings","Settings"\]\]/);
  assert.match(source,/mode==="settings"&&!r\.manager/);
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
