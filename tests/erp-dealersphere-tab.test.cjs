"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const source=fs.readFileSync(require.resolve("../customer-panel.js"),"utf8");
const helper=source.slice(source.indexOf("  function isErpBillingAccount("),source.indexOf("  // Plan-level capability catalog."));
const branch=source.slice(source.indexOf('    else if (activeSection === "cloud-storage") {'),source.indexOf("    // GST INVOICES",source.indexOf('    else if (activeSection === "cloud-storage") {')));
const render=new Function("data", `const esc=v=>String(v??""), date=esc, money=esc, account=data.account||{}, payments=[], dashboardData={cloudAddonPlans:[]}, standaloneErpTrial=false, erpTrial=null, googleDriveSectionShell=()=>"", paymentTermsNotice=()=>"", razorpaySecurityPanel=()=>""; let sectionHTML=""; ${helper}; const erpBilling=isErpBillingAccount(data), activeSection="cloud-storage"; if(false){} ${branch} return sectionHTML;`);
const allocations={trOperator:10,otherEmployee:40,totalEmployee:50};
test("paid, demo, expired and grandfathered ERP render only ERP login policy and no Cloud allowances or purchase UI",()=>{
 for(const data of [
  {dealerSphere:{active:true,expiresAt:"2027-02-01",accessAllowed:true,allocations,includedExtensionLogins:10}},
  {dealerSphere:{isDemo:true,active:true,accessAllowed:true,allocations,includedExtensionLogins:10}},
  {dealerSphere:{active:false,expiresAt:"2026-12-01",allocations,includedExtensionLogins:10}},
  {workspace:{erp:true,legacy:true},account:{plan:{name:"Pro"}},dealerSphere:{legacyWorkspaceCustomer:true,accessAllowed:true,allocations,includedExtensionLogins:10}}
 ]) {
  const html=render(data);
  for(const label of ["ERP Device Login Policy","TR Operator IDs","Other employee IDs","Total employee IDs","Included VAHAN extension logins"])assert(html.includes(label),label);
  for(const label of ["Cloud plan","Cloud allowance","Cloud usage","Cloud limit history","Cloud add-on payments","Buy or add Cloud Storage","Cloud device login policy","ndcCloudPurchaseSubmit","ndcCloudStorageTools"])assert(!html.includes(label),label);
  assert.match(html,/Active DealerSphere ERP access required/);
 }
});
test("non-ERP retains Cloud allowance UI without ERP policy",()=>{
 const html=render({account:{cloudAddon:{active:true,recordLimit:400}},workspace:{limited:true}});
 for(const label of ["Cloud plan","Cloud allowance","Cloud usage","Cloud limit history","Cloud add-on payments","Cloud device login policy"])assert(html.includes(label),label);
 assert(!html.includes("ERP Device Login Policy"));
});
