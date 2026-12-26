'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('signup exposes exactly the two product choices with mutually exclusive Cloud/ERP add-ons',()=>{
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const select=html.match(/<select id="signupWorkspaceProduct">([\s\S]*?)<\/select>/)[1];
 assert.deepEqual([...select.matchAll(/<option value="([^"]+)"/g)].map(x=>x[1]),['vahan','dealersphere-erp']);
 const group=html.match(/<fieldset id="signupWorkspaceAddons">([\s\S]*?)<\/fieldset>/)[1];
 assert.equal((group.match(/type="radio" name="signupWorkspaceAddon"/g)||[]).length,2);assert.match(group,/₹2,000\/month/);assert.match(group,/₹20,000\/year/);
});
