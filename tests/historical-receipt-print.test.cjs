"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
class Node{
 constructor(tag){this.tag=tag;this.children=[];this.value="";this.style={setProperty(){}};this.classList={add(){},remove(){}};}
 append(...nodes){this.children.push(...nodes);}
 prepend(...nodes){this.children.unshift(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 get lastElementChild(){return this.children.at(-1);}
 set textContent(value){this.value=String(value);this.children=[];}
 get textContent(){return this.value+this.children.map(n=>n.textContent).join(" ");}
 getBoundingClientRect(){return {height:500};}
}
function render(record,payment){
 const doc={body:new Node("body"),head:new Node("head"),createElement:tag=>new Node(tag),getElementById:()=>null};
 const code=fs.readFileSync(path.join(__dirname,"../upload/dealer-sales.js"),"utf8").replace("  window.NdcDealerSales={","  window.__testPrint=print;\n  window.NdcDealerSales={");
 const sandbox={window:{},document:doc,Node};vm.runInNewContext(code,sandbox);
 sandbox.window.__testPrint(record,payment,{popup:{document:doc,focus(){}},focus:false,canPrint:false});
 return doc.body;
}
const flatten=node=>[node,...node.children.flatMap(flatten)];
const docket={customerId:"demo",customerCode:"DEMO",status:"sold",createdAt:"2026-12-30T06:00:00Z",dealer:{name:"Example",gstin:"36ABCDE1234F1Z5"},customer:{customerName:"Test"},pricing:{mode:"Cash",net:9200000,charges:[]},paid:9200000,payments:[
 {mode:"Advance Booking",amount:500000,receiptNumber:"REC0000021",originalTransactionId:"TRAN0000001",receivedDate:"2026-12-29"},
 {mode:"Cash",amount:4350000,receiptNumber:"REC0000022",receivedAt:"2026-12-30T06:30:00Z"},
 {mode:"UPI",amount:4350000,receiptNumber:"REC0000023",receivedDate:"2026-12-30"}
]};
test("historical sale print renders GSTIN, date, REC, original TRAN, and payment total",()=>{
 const body=render(docket,null),table=flatten(body).find(n=>String(n.className).includes("docket-receipt-table"));
 assert.match(body.textContent,/GSTIN: 36ABCDE1234F1Z5/);
 assert.ok(table);const rows=flatten(table).filter(n=>n.tag==="tr");
 assert.equal(rows.length,5);assert.ok(rows.every(r=>r.children.length===6));
 assert.match(rows[1].textContent,/29\/12\/2026.*REC0000021.*TRAN0000001/);
 assert.match(rows[2].textContent,/30\/12\/2026.*REC0000022/);
 assert.match(rows[4].textContent,/TOTAL.*92,000\.00/);
});
test("historical booking and regular receipts show GSTIN and recorded dates without invented TRAN",()=>{
 const booking=render(docket,docket.payments[0]);
 assert.match(booking.textContent,/GSTIN: 36ABCDE1234F1Z5/);
 assert.match(booking.textContent,/REC0000021/);assert.match(booking.textContent,/TRAN0000001/);
 assert.match(booking.textContent,/29\/12\/2026/);
 const cash=render(docket,docket.payments[1]);
 assert.match(cash.textContent,/REC0000022/);assert.doesNotMatch(cash.textContent,/TRAN0000022/);
 assert.match(cash.textContent,/30\/12\/2026/);
});
