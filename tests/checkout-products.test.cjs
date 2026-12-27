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
