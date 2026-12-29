'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('signup exposes exactly the two product choices with an optional Limited Cloud checkbox',()=>{
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const select=html.match(/<select id="signupWorkspaceProduct">([\s\S]*?)<\/select>/)[1];
 assert.deepEqual([...select.matchAll(/<option value="([^"]+)"/g)].map(x=>x[1]),['vahan','dealersphere-erp']);
 const group=html.slice(html.indexOf('<div id="signupWorkspaceAddons">'),html.indexOf('<div id="signupCloudOptions"'));
 assert.equal((group.match(/type="checkbox" name="signupWorkspaceAddon"/g)||[]).length,1);assert.doesNotMatch(group,/ checked/);assert.ok(html.indexOf('id="signupWorkspaceAddons"')>html.indexOf('id="signupCloudHeading"'));assert.match(group,/₹2,000\/month/);assert.doesNotMatch(group,/DealerSphere|value="erp"/);
});
test('product changes survive an offer-clear refresh in both directions',()=>{
 const source=fs.readFileSync(require.resolve('../signup.js'),'utf8');
 const handler=source.match(/\$\('signupWorkspaceProduct'\)\?\.addEventListener\('change',event=>\{([\s\S]*?)\n        \}\);/)[1];
 for(const product of ['vahan','dealersphere-erp']){
  const run=new Function('product','handler',`let selected='dealersphere-erp',state='idle',appliedOffer={},orderQuote={}; const event={target:{value:product}}; const inputs=[{checked:true},{checked:true}]; const document={querySelectorAll:()=>inputs}; const $=()=>({checked:true}); const update=()=>{event.target.value='dealersphere-erp';}; const offerWidget={clear:update}; eval("(()=>{"+handler+"})()"); return {selected,inputs};`);
  const result=run(product,handler);assert.equal(result.selected,product==='vahan'?null:product);assert.ok(result.inputs.every(input=>!input.checked));
 }
});
test('no selection does not implicitly add monthly Cloud in signup or renewal',()=>{
 const signup=fs.readFileSync(require.resolve('../signup.js'),'utf8');
 const renew=fs.readFileSync(require.resolve('../customer-panel.js'),'utf8');
 assert.doesNotMatch(signup,/value\|\|'cloud'/);
 assert.match(renew,/value==="cloud" \? 2000\*months/);
 assert.doesNotMatch(renew,/type="(?:radio|checkbox)" name="renewalWorkspaceAddon" value="cloud" checked/);
 assert.match(renew,/value==="cloud"\?\{limitedCloud:true\}:\{\}/);
});
test('renewal keeps the existing Cloud option and renders ERP as an independent checkout',()=>{
 const source=fs.readFileSync(require.resolve('../customer-panel.js'),'utf8');
 const vm=require('node:vm'),context={};vm.createContext(context);
 vm.runInContext(source.slice(source.indexOf('  function workspaceRenewalChoices('),source.indexOf('  function dealerSphereSubscriptionDetails(')),context);
 const html=context.workspaceRenewalChoices({workspace:{limited:true}});
 assert.match(html,/value="cloud"/);assert.doesNotMatch(html,/value="erp"|checked/);
 assert.match(html,/ndcWorkspaceOnlyPurchase/);
 for(const data of [{workspace:{erp:true}},{workspace:{limited:true},dealerSphere:{active:true}},{workspace:{legacy:true}}])assert.equal(context.workspaceRenewalChoices(data),'');
 assert.match(source,/id="ndcDealerSphereSubmit"/);
 assert.doesNotMatch(source,/<form[^>]*id="ndcRenewalForm"[^>]*hidden/);
});

test('website explains limited Cloud before an accessible Cloud-versus-ERP comparison',()=>{
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const intro=html.indexOf('id="workspace-subscriptions"'),comparison=html.indexOf('id="cloud-vs-erp"');
 assert(intro>0&&comparison>intro&&comparison<html.indexOf('id="pricing"'));
 const section=html.slice(intro,html.indexOf('id="pricing"'));
 for(const text of ['One main user','30 days','customer records','₹2,000/month','data-dealersphere-price','10 TR Operators','scope="col"','scope="row"'])assert(section.includes(text),text);
});
