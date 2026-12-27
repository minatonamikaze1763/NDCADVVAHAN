'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../customer-panel.js'),'utf8');
test('workspace visibility follows server entitlement and cannot fall back to an expired legacy flag',()=>{
 const expression=source.match(/const dealerSphereOwned = ([^;]+);/)[1];
 for(const [state,expected] of [[{active:true,accessAllowed:true},true],[{legacyWorkspaceCustomer:true,accessAllowed:true},true],[{active:false,legacyWorkspaceCustomer:true,accessAllowed:false},false],[{active:true},false]])assert.equal(vm.runInNewContext(expression,{dealerSphere:state,data:{workspace:{limited:false}}}),expected);
});
test('renewal control honors server window, offers expired renewal and preserves annual GST total',()=>{
 const template=source.match(/<button type="button" class="ndc-home-button" id="ndcDealerSphereSubmit"[\s\S]*?<\/button>/)[0];
 const render=dealerSphere=>vm.runInNewContext('`'+template+'`',{dashboardData:{dealerSphere}});
 assert.match(render({active:true,canPurchase:false}),/disabled.*Renewal not available yet/);
 assert.match(render({active:true,canPurchase:true}),/Pay annual AMC · ₹23,600/);
 const expired=render({active:false,expiresAt:'2026-01-01',canPurchase:true});assert.match(expired,/Pay annual AMC · ₹23,600/);assert.doesNotMatch(expired,/disabled/);
 assert.match(source,/dealerSphereAmount: 20000[\s\S]*?gst: 3600[\s\S]*?total: 23600/);
});
