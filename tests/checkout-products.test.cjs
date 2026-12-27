'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('signup exposes exactly the two product choices with optional Cloud/ERP checkboxes',()=>{
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const select=html.match(/<select id="signupWorkspaceProduct">([\s\S]*?)<\/select>/)[1];
 assert.deepEqual([...select.matchAll(/<option value="([^"]+)"/g)].map(x=>x[1]),['vahan','dealersphere-erp']);
 const group=html.slice(html.indexOf('<div id="signupWorkspaceAddons">'),html.indexOf('<div id="signupCloudOptions"'));
 assert.equal((group.match(/type="checkbox" name="signupWorkspaceAddon"/g)||[]).length,2);assert.doesNotMatch(group,/ checked/);assert.ok(html.indexOf('id="signupWorkspaceAddons"')>html.indexOf('id="signupCloudHeading"'));assert.match(group,/₹2,000\/month/);assert.match(group,/₹20,000\/year/);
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
test('Cloud optional renewal choices allow neither or one, while ERP owners see no optional choices',()=>{
 const source=fs.readFileSync(require.resolve('../customer-panel.js'),'utf8');
 const vm=require('node:vm'),context={};vm.createContext(context);vm.runInContext(source.slice(source.indexOf('  function workspaceRenewalChoices('),source.indexOf('  function dealerSphereSubscriptionDetails(')),context);
 for(const ready of [false,true]){
  const html=context.workspaceRenewalChoices({workspace:{limited:true},dealerSphere:{canPurchase:ready}});
  const erp=html.match(/<input[^>]*value="erp"[^>]*>/)[0],cloud=html.match(/<input[^>]*value="cloud"[^>]*>/)[0];
  assert.equal(erp.includes('disabled'),!ready);assert.doesNotMatch(cloud,/disabled|checked/);assert.doesNotMatch(html,/<fieldset[^>]*hidden/);assert.match(html,/12 months/);assert.match(html,/ndcWorkspaceOnlyPurchase/);
 }
 for(const data of [{workspace:{erp:true},dealerSphere:{active:true}},{workspace:{limited:true},dealerSphere:{active:true}},{workspace:{legacy:true}}])assert.equal(context.workspaceRenewalChoices(data),'');
 assert.match(source,/input\.matches\('input\[name="renewalWorkspaceAddon"\]\[value="erp"\]'\) && dashboardData\?\.dealerSphere\?\.canPurchase === false/);
});

test('annual ERP checkout only appears in the server-approved window and leaves VAHAN form available',()=>{
 const source=fs.readFileSync(require.resolve('../customer-panel.js'),'utf8');
 const template=source.match(/<section class="ndc-panel-card ndc-dealersphere-billing"[^>]*>/)[0];
 const vm=require('node:vm');for(const [sub,visible] of [[{expiresAt:'2027-01-01',canPurchase:false},false],[{expiresAt:'2027-01-01',canPurchase:true},true],[{canPurchase:true},false]]){
  const html=vm.runInNewContext('\u0060'+template+'\u0060',{data:{dealerSphere:sub}});assert.equal(!html.includes('hidden'),visible);
 }
 assert.doesNotMatch(source,/<form[^>]*id="ndcRenewalForm"[^>]*hidden/);
 assert.match(source,/product==="erp"\?1:Number/);
});

test('website explains limited Cloud before an accessible Cloud-versus-ERP comparison',()=>{
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const intro=html.indexOf('id="workspace-subscriptions"'),comparison=html.indexOf('id="cloud-vs-erp"');
 assert(intro>0&&comparison>intro&&comparison<html.indexOf('id="pricing"'));
 const section=html.slice(intro,html.indexOf('id="pricing"'));
 for(const text of ['One main user','30 days','customer records','₹2,000/month','₹20,000/year','50 dedicated employee','scope="col"','scope="row"','separately entitled'])assert(section.includes(text),text);
});
