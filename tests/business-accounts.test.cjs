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
 assert.ok(tasks("2026-12",{registrationDate:"2026-12-06",frequency:"qrmp"}).some(x=>x[1]==="2027-01-22"));
 assert.ok(tasks("2027-01",{registrationDate:"2026-12-06",frequency:"qrmp"}).some(x=>x[0].startsWith("PMT-06")));
 assert.ok(!tasks("2026-12",null).some(x=>x[0]==="GSTR-1"));
});
