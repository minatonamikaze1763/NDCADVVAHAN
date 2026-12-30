'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../customer-panel.js'),'utf8');
test('workspace visibility follows server entitlement and cannot fall back to an expired legacy flag',()=>{
 const expression=source.match(/const dealerSphereOwned = ([^;]+);/)[1];
 for(const [state,expected] of [[{active:true,accessAllowed:true},true],[{legacyWorkspaceCustomer:true,accessAllowed:true},true],[{active:false,legacyWorkspaceCustomer:true,accessAllowed:false},false],[{active:true},false]])assert.equal(vm.runInNewContext(expression,{dealerSphere:state,data:{workspace:{limited:false}}}),expected);
});
test('independent renewal accepts active or expired accounts with a current plan',()=>{
 const template=source.match(/<button type="button" class="ndc-home-button" id="ndcDealerSphereSubmit"[\s\S]*?<\/button>/)[0];
 const render=dealerSphere=>vm.runInNewContext('`'+template+'`',{data:{dealerSphere}});
 const checkoutPlan={id:'dealersphere-monthly'};
 assert.match(render({active:true}),/disabled.*Checkout unavailable/);
 for(const active of [true,false]){
  const rendered=render({active,expiresAt:'2026-01-01',checkoutPlan});
  assert.match(rendered,/Renew DealerSphere/);
  assert.doesNotMatch(rendered,/disabled/);
 }
 assert.match(render({checkoutPlan}),/Get DealerSphere/);
});

test('preview uses live plan pricing and exact tax in paise',()=>{
 const code=source.slice(source.indexOf('  function dealerSphereQuote('),source.indexOf('  function dealerSphereSubscriptionDetails('));
 const quote=vm.runInNewContext(code+'; dealerSphereQuote');
 const result=quote({pricePaise:999900,gstRate:18});
 assert.equal(result.taxable,9999);
 assert.equal(result.gst,1799.82);
 assert.equal(result.total,11798.82);
 assert.equal(quote({pricePaise:1200000,gstRate:10}).total,13200);
});

test('custom monthly rate is multiplied by selected calendar months before GST',()=>{
 const code=source.slice(source.indexOf('  function dealerSphereQuote('),source.indexOf('  function dealerSphereSubscriptionDetails('));
 const quote=vm.runInNewContext(code+'; dealerSphereQuote');
 assert.equal(quote({pricePaise:700000,gstRate:18},3).total,24780);
 assert.equal(quote({pricePaise:700000,gstRate:18},12).total,99120);
 assert.match(source,/id="ndcErpMonths"/);
});
