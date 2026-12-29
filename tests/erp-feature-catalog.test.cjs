"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const source=fs.readFileSync(require.resolve("../customer-panel.js"),"utf8");
const ctx={esc:String};vm.createContext(ctx);
vm.runInContext(source.slice(source.indexOf("  function isErpBillingAccount("),source.indexOf("  function workspaceRenewalChoices(")),ctx);
const flags=Object.fromEntries(Object.keys(vm.runInContext("VAHAN_FEATURE_LABELS",ctx)).map(k=>[k,true]));
const account={approved:true,customerOCREnabled:true,plan:{name:null}};
const plan={active:true,expiresAt:"2027-01-28",allocations:{trOperator:10,otherEmployee:40,totalEmployee:50},includedExtensionLogins:10,unlimitedUsage:true,includedVahanFeatures:flags};
test("paid and demo ERP show the same complete catalog with every current included VAHAN flag",()=>{
 for(const sub of [plan,{...plan,isDemo:true}]){
  const catalog=ctx.buildErpFeatureCatalog({account,dealerSphere:sub});
  assert.ok(catalog.includedCount>=50);
  assert.equal(catalog.includedCount,catalog.groups.flatMap(g=>g.rows).length);
  const vahan=catalog.groups.find(g=>g.title==="VAHAN NDC TOOL extension");
  assert.equal(vahan.rows.length,Object.keys(flags).length+3);
  const html=ctx.renderErpFeatureCatalog(catalog);
  for(const label of ["Aadhaar and PAN Smart Scan","Customer sale dockets","TVS DMS V501","Balance sheet","10 TR Operator IDs","40 other employee IDs","50 total employee IDs","10 included VAHAN extension logins","Automatic image-to-PDF conversion","Unlimited document processing","TR entry autofill"])assert.ok(html.includes(label),label);
  assert.doesNotMatch(html,/Wings Sync/);
 }
});
test("expired or restricted accounts do not describe unavailable features as included",()=>{
 for(const data of [{account,dealerSphere:{...plan,active:false}},{account:{...account,disabled:true},dealerSphere:plan}]){
  const catalog=ctx.buildErpFeatureCatalog(data);assert.equal(catalog.includedCount,0);assert.ok(catalog.groups.flatMap(g=>g.rows).every(r=>r.status!=="Included"));
 }
});
test("custom metered plan without extension, non-ERP and conditional features are correctly represented",()=>{
 const catalog=ctx.buildErpFeatureCatalog({account:{...account,customerOCREnabled:false},dealerSphere:{...plan,includedExtensionLogins:0,includedVahanFeatures:{},unlimitedUsage:false,recordLimit:100}});
 const html=ctx.renderErpFeatureCatalog(catalog);
 assert.match(html,/100 customer records per calendar month/);assert.doesNotMatch(html,/Unlimited|VAHAN NDC TOOL extension|Smart Scan|Google Drive/);
 assert.equal(ctx.buildErpFeatureCatalog({account:{plan:{name:"Pro"}},workspace:{limited:true}}),null);
 assert.equal(ctx.buildErpFeatureCatalog({account:{plan:{name:"Pro"}}}),null);
});
test("both Overview and Features use the same catalog; cache keys updated",()=>{
 assert.equal((source.match(/\$\{erpFeatures \|\|/g)||[]).length,2);
 const html=fs.readFileSync(require.resolve("../customer-panel.html"),"utf8");
 assert.match(html,/customer-panel\.js\?v=20261229-erp-retention-brand/);
 assert.match(html,/customer-dashboard\.css\?v=20261229-erp-feature-catalog/);
});
