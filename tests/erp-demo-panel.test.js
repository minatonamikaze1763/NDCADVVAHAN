"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const source=fs.readFileSync(require.resolve("../customer-panel.js"),"utf8");
test("ERP trial panel labels a free trial and independently shows its included allocations",()=>{
 const start=source.indexOf("  function dealerSphereSubscriptionDetails("),end=source.indexOf("\n  function availablePlans",start);
 assert(start>=0&&end>start);
 const ctx={esc:String,date:v=>v||"Not available"};
 vm.createContext(ctx);vm.runInContext(source.slice(start,end),ctx);
 const trial={isDemo:true,active:true,periodStart:"2026-12-29",expiresAt:"2027-02-04",allocations:{trOperator:10,otherEmployee:40,totalEmployee:50},includedExtensionLogins:10,unlimitedUsage:true};
 const html=ctx.dealerSphereSubscriptionDetails({dealerSphere:trial});
 assert.match(html,/Active trial/);assert.match(html,/2027-02-04/);assert.match(html,/TR Operator IDs<\/dt><dd>10/);assert.match(html,/Other employee IDs<\/dt><dd>40/);assert.match(html,/Total employee IDs<\/dt><dd>50/);assert.match(html,/Unlimited ERP usage/);
 assert.match(ctx.dealerSphereSubscriptionDetails({dealerSphere:{...trial,active:false}}),/Expired trial/);
 assert.match(ctx.dealerSphereSubscriptionDetails({dealerSphere:{active:true,expiresAt:"2027-02-04",durationMonths:1}}),/Paid term/);
 assert.match(source,/standaloneErpTrial \? "Free trial"/);
 assert.match(source,/standaloneErpTrial \? esc\(date\(erpTrial.expiresAt\)\)/);
 assert.match(source,/parsed.getTime\(\) === 0/);
 assert.match(source,/Convert to paid DealerSphere/);
});
