"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");

// Exercise the public print entry point against a saved docket (no write or live data).
const source=fs.readFileSync(path.join(__dirname,"../upload/dealer-sales.js"),"utf8");
class Element {
  constructor(tag){this.tag=tag;this.children=[];this.textContent="";this.style={setProperty(){}};this.classList={add(){},remove(){},contains(){return false;}};}
  append(...nodes){this.children.push(...nodes);}
  prepend(node){this.children.unshift(node);}
  replaceChildren(){this.children=[];}
  get lastElementChild(){return this.children.at(-1);}
  getBoundingClientRect(){return {height:500};}
}
const flatten=node=>[node,...node.children.flatMap(flatten)];
async function render(docket){
  const doc={body:new Element("body"),head:new Element("head"),createElement:tag=>new Element(tag),getElementById:()=>null};
  const popup={document:doc,focus(){},close(){throw Error("Unexpected print failure");}};
  const window={open:()=>popup},document={body:new Element("body")};
  vm.runInNewContext(source,{window,document,Date});
  const requests=[];
  await window.NdcDealerSales.printCustomerDocuments(async(url,options)=>{requests.push({url,options});return {docket};},"123456789abcdef012345678");
  assert.equal(requests.length,1);
  assert.equal(requests[0].options.cache,"no-store");
  assert.equal(requests[0].options.method,undefined);
  return flatten(doc.body);
}
const base={customerId:"123456789abcdef012345678",customerCode:"CX0001",customer:{customerName:"Demo Customer"},dealer:{name:"Demo Motors"},pricing:{mode:"Finance",net:9000000,dd:5000000,charges:[]},createdAt:"2026-12-20T00:00:00Z",status:"sold",paid:9000000};
test("docket prints each saved payment's IST date, receipt series, booking transaction ID, mode, reference and amount",async()=>{
  const payments=[
    {mode:"Advance Booking",receiptNumber:"REC0000123",originalTransactionId:"TRAN0000042",receivedAt:"2026-12-26T06:30:00.000Z",reference:"BOOK-1",amount:500000},
    {mode:"Cash",receiptNumber:"REC0000124",receivedAt:"2026-12-27T12:00:00.000Z",reference:"CASH-1",amount:1500000},
    {mode:"UPI",receiptNumber:"REC0000125",receivedAt:"2026-12-28T20:00:00.000Z",reference:" UPI-1 ",amount:2000000},
    {mode:"Finance DD",receiptNumber:"REC0000126",receivedAt:"2026-12-30T18:30:00.000Z",reference:"DD-1",amount:5000000},
    {mode:"Bank",reference:"LEGACY",amount:0},
    {mode:"Cash",receivedAt:"invalid",amount:0},
    {mode:"Advance Booking",receivedAt:null,originalTransactionId:"TRAN0000043",amount:0},
    {mode:"Advance Booking",receivedAt:null,receiptNumber:"REC0000127",amount:0}
  ];
  const nodes=await render({...base,payments}),table=nodes.find(n=>n.className==="docket-table docket-receipt-table");
  assert.deepEqual(table.children[0].children[0].children.map(n=>n.textContent),["Payment date","Receipt / transaction no.","Mode","Payment reference / remarks","Amount"]);
  const rows=table.children[1].children.map(row=>row.children.map(n=>n.textContent));
  const money=n=>(n/100).toLocaleString("en-IN",{style:"currency",currency:"INR"});
  assert.deepEqual(rows,[
    ["26/12/2026","REC0000123\nTRAN0000042","Advance Booking","BOOK-1",money(500000)],
    ["27/12/2026","REC0000124","Cash","CASH-1",money(1500000)],
    ["29/12/2026","REC0000125","UPI","UPI-1",money(2000000)],
    ["31/12/2026","REC0000126","Finance DD","DD-1",money(5000000)],
    ["—","—","Bank","LEGACY",money(0)],
    ["—","—","Cash","—",money(0)],
    ["—","TRAN0000043","Advance Booking","—",money(0)],
    ["—","REC0000127","Advance Booking","—",money(0)]
  ]);
  assert(table.children[1].children.every(row=>row.children[4].className==="docket-amount"));
  const footer=table.children[2];
  assert.equal(footer.tag,"tfoot");
  const cells=footer.children[0].children;
  assert.equal(cells[0].textContent,"Total received");
  assert.equal(cells[0].colSpan,4);
  assert.equal(cells[1].className,"docket-amount");
  assert.equal(cells[1].textContent,money(9000000));
  const outstanding=nodes.find(n=>n.textContent==="Accounts outstanding (receipts only)");
  assert(outstanding);
  assert(nodes.some(n=>n.textContent===money(9000000)));
});
test("draft with no payments does not render an empty receipts table",async()=>{
  const nodes=await render({...base,status:"pending",pricing:{...base.pricing,mode:"Cash",dd:0},paid:0,payments:[]});
  assert(!nodes.some(n=>n.className==="docket-table docket-receipt-table"));
});

test("partial finance sale total sums only actual recorded amounts, including allocated advance paise",async()=>{
  const payments=[
    {mode:"Advance Booking",receiptNumber:"REC0000010",originalTransactionId:"TRAN0000010",amount:250001},
    {mode:"Cash",receiptNumber:"REC0000011",amount:100099}
  ];
  const nodes=await render({...base,status:"pending",paid:350100,payments});
  const table=nodes.find(n=>n.className==="docket-table docket-receipt-table");
  assert.equal(table.children[1].children.length,2);
  const total=table.children[2].children[0].children[1].textContent;
  assert.equal(total,(350100/100).toLocaleString("en-IN",{style:"currency",currency:"INR"}));
});
