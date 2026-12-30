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

test("ERP trial and paid summary share scoped responsive card markup",()=>{
 const start=source.indexOf("  function dealerSphereSubscriptionDetails("),end=source.indexOf("\n  function availablePlans",start);
 const ctx={esc:String,date:v=>v||"Not available"};
 vm.createContext(ctx);vm.runInContext(source.slice(start,end),ctx);
 const trial={isDemo:true,active:true,allocations:{trOperator:10,otherEmployee:40,totalEmployee:50},includedExtensionLogins:10};
 const css=fs.readFileSync(require.resolve("../customer-dashboard.css"),"utf8");
 const html=ctx.dealerSphereSubscriptionDetails({dealerSphere:trial});
 assert.match(html,/ndc-panel-card ndc-erp-summary/);
 assert.match(html,/ndc-erp-summary-status is-active/);
 assert.match(html,/<dl class="ndc-erp-summary-dates">/);
 assert.match(html,/<dl class="ndc-erp-summary-allocations"/);
 assert.equal((html.match(/class="ndc-erp-summary-item"/g)||[]).length,6);
 assert.match(ctx.dealerSphereSubscriptionDetails({dealerSphere:{...trial,active:false}}),/ndc-erp-summary-status is-expired/);
 const paid=ctx.dealerSphereSubscriptionDetails({dealerSphere:{active:true,expiresAt:"2027-02-04",durationMonths:1}});
 assert.match(paid,/ndc-erp-summary-dates/);assert.doesNotMatch(paid,/ndc-erp-summary-allocations/);
 assert.match(css,/\.ndc-portal-overlay \.ndc-erp-summary-allocations\s*\{\s*grid-template-columns:repeat\(auto-fit/);
 assert.match(css,/\.ndc-portal-overlay \.ndc-erp-summary-item dd\s*\{\s*margin:0/);
 const page=fs.readFileSync(require.resolve("../customer-panel.html"),"utf8");
 assert.match(page,/customer-panel\.js\?v=20261229-erp-retention-brand/);
 assert.match(page,/customer-dashboard\.css\?v=20261229-erp-feature-catalog/);
});

test("ERP summary displays the server APK entitlement for active trials and paid ERP only",()=>{
 const start=source.indexOf("  function dealerSphereSubscriptionDetails("),end=source.indexOf("\n  function availablePlans",start);
 const ctx={esc:String,date:v=>v||"Not available"};vm.createContext(ctx);vm.runInContext(source.slice(start,end),ctx);
 const sub={active:true,expiresAt:"2027-02-04"},workspace={erp:true,apkEnabled:true};
 for(const isDemo of [true,false])assert.match(ctx.dealerSphereSubscriptionDetails({dealerSphere:{...sub,isDemo},workspace}),/Android APK access included/);
 assert.doesNotMatch(ctx.dealerSphereSubscriptionDetails({dealerSphere:{...sub,active:false},workspace:{erp:false,apkEnabled:false}}),/Android APK access included/);
 assert.doesNotMatch(ctx.dealerSphereSubscriptionDetails({dealerSphere:sub,workspace:{limited:true,apkEnabled:true}}),/Android APK access included/);
});
