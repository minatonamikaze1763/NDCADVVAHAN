"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const source=fs.readFileSync(require.resolve("../customer-panel.js"),"utf8");
function context() {
 const ctx={esc:String,date:v=>v||"Not available",referralCard:account=>'<section class="referral">'+account.referralCode+'</section>',razorpaySecurityPanel:()=>'<aside>Razorpay</aside>',paymentTermsNotice:()=>'<aside>Terms</aside>'};
 vm.createContext(ctx);
 vm.runInContext(source.slice(source.indexOf("  function isErpBillingAccount("),source.indexOf("  function availablePlans(")),ctx);
 return ctx;
}
const checkoutPlan={pricePaise:999900,gstRate:18,durationMonths:1};
test("paid and demo ERP accounts remain ERP billing accounts after expiry, including separate VAHAN plans",()=>{
 const {isErpBillingAccount}=context();
 for(const sub of [{isDemo:true,active:true},{isDemo:true,active:false},{active:true,expiresAt:"2027-02-04"},{active:false,expiresAt:"2026-12-01"}]){
  assert.equal(isErpBillingAccount({account:{plan:{name:"Pro"}},dealerSphere:sub}),true);
 }
 assert.equal(isErpBillingAccount({workspace:{dealerSphereExpiresAt:"2026-12-01"}}),true);
 assert.equal(isErpBillingAccount({workspace:{erp:true}}),true);
 assert.equal(isErpBillingAccount({workspace:{erp:true,legacy:true},dealerSphere:{legacyWorkspaceCustomer:true},account:{plan:{name:"Pro"}}}),false);
 assert.equal(isErpBillingAccount({workspace:{limited:true},dealerSphere:{checkoutPlan},account:{plan:{name:"Pro"}}}),false);
 assert.equal(isErpBillingAccount({account:{plan:{name:"Pro"}},dealerSphere:{checkoutPlan}}),false);
});
test("ERP subscription tab has one ERP checkout, summary, referral and no VAHAN payment controls",()=>{
 const ctx=context();
 for(const dealerSphere of [{isDemo:true,active:true},{isDemo:true,active:false},{active:true,expiresAt:"2027-02-04"},{active:false,expiresAt:"2026-12-01"}]){
  const html=ctx.erpSubscriptionContent({account:{referralCode:"NDC123"},dealerSphere:{...dealerSphere,checkoutPlan}});
  assert.match(html,/ndc-erp-summary/);assert.match(html,/NDC123/);assert.match(html,/ndcDealerSphereTotal/);
  assert.equal((html.match(/id="ndcDealerSphereSubmit"/g)||[]).length,1);
  assert.match(html,/ndcErpBillingForm/);assert.match(html,/id="renewalGstin"[^>]*required/);
  assert.doesNotMatch(html,/ndcRenewalForm|ndcRenewalSubmit|name="renewalPlan"|name="renewalMonths"|ndcExtraDevice|ndcWorkspaceOnlyPurchase/);
  assert.match(html,dealerSphere.isDemo?/Convert to paid DealerSphere/:/Renew DealerSphere/);
 }
 const quote=ctx.dealerSphereQuote(checkoutPlan);assert.equal(quote.total,11798.82);
});
test("ERP billing does not inject VAHAN forms or request extra devices; all routes honor account classification",()=>{
 assert.match(source,/activeSection === "subscription" && erpBilling/);
 assert.match(source,/node.hidden = erpBilling/);
 assert.match(source,/section === "extra-devices" && isErpBillingAccount\(dashboardData\) \? "subscription"/);
 assert.match(source,/isErpBillingAccount\(dashboardData\) \? Promise.resolve\(null\) : api\("\/api\/panel\/extra-devices"\)/);
 assert.match(source,/isErpBillingAccount\(dashboardData\) && !dealerSphere/);
 assert.match(source,/ndcErpBillingForm"\)\.reportValidity\(\)/);
 assert.match(source,/else if \(activeSection === "subscription"\) \{/);
 assert.match(source,/name="renewalPlan"/);
 const html=fs.readFileSync(require.resolve("../customer-panel.html"),"utf8");
 assert.match(html,/data-section="extra-devices" hidden/);assert.match(html,/customer-panel\.js\?v=20261229-erp-retention-brand/);
});
