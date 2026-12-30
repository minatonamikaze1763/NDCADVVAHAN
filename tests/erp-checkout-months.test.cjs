'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const signup=fs.readFileSync(require.resolve('../signup.js'),'utf8');
const panel=fs.readFileSync(require.resolve('../customer-panel.js'),'utf8');
function element(){
 return {value:'',textContent:'',disabled:false,hidden:false,children:[],append(...nodes){this.children.push(...nodes);},replaceChildren(){this.children=[];},querySelectorAll(){return[];}};
}
test('ERP signup keeps all selected months and displays exact price including GST',()=>{
 const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);};
 $('ndcSignupForm').querySelectorAll=()=>[$('signupMonths')];
 const ctx={$,document:{querySelector:()=>null,createElement:element},selected:'dealersphere-erp',state:'idle',
  plans:{'dealersphere-erp':{name:'DealerSphere ERP',monthlyPrice:0,maxDevices:10}},
  NDCPlans:{dealerSphere:{name:'DealerSphere ERP',pricePaise:999900,durationMonths:1,gstRate:18,totalEmployeeLimit:50},dealerSpherePrice:()=>''},
  checkoutGst:{enabled:true,gstRate:18},orderQuote:null,appliedOffer:null,offerWidget:null,
  money:n=>Number(n).toFixed(2),erpFeatures:()=>'',syncCloudChoices(){},syncCheckoutUI(){}};
 vm.createContext(ctx);
 vm.runInContext(signup.slice(signup.indexOf('    function update()'),signup.indexOf('    async function post(')),ctx);
 for(let months=1;months<=12;months++){
  $('signupMonths').value=String(months);ctx.update();
  assert.equal($('signupMonths').value,String(months));
  assert.equal($('signupMonths').disabled,false);
  assert.equal($('selectedPlanAmount').textContent,(11798.82*months).toFixed(2));
  assert.match($('selectedPlanLogins').textContent,new RegExp(months+' calendar month'));
 }
 ctx.state='checkout';ctx.orderQuote={amount:14160*12,baseAmount:12000*12,listPrice:12000*12,discountAmount:0,taxAmount:2160*12,gstRate:18,dealerSphereAmount:12000*12};
 ctx.update();assert.equal($('selectedPlanAmount').textContent,'169920.00');assert.equal($('signupMonths').disabled,true);
 assert.match(signup,/for \(let i = 1; i <= 12; i\+\+\)/);
 assert.doesNotMatch(signup,/tile\.hidden=.*dealersphere-erp|if \(standaloneERP\) \$\('signupMonths'\)\.value/);
 assert.match(signup,/order\.dealerSphere\.durationMonths !== details\.months/);
});
test('ERP renewal displays twelve exclusive choices, defaults to one and submits chosen value',()=>{
 const ctx={esc:String,date:String,checkoutBillingDetails:()=>'',paymentTermsNotice:()=>'',razorpaySecurityPanel:()=>''};vm.createContext(ctx);
 vm.runInContext(panel.slice(panel.indexOf('  function dealerSphereCheckout('),panel.indexOf('  function erpSubscriptionContent(')),ctx);
 const html=ctx.dealerSphereCheckout({dealerSphere:{checkoutPlan:{pricePaise:700000,gstRate:18}}},true);
 const values=[...html.matchAll(/name="erpRenewalMonths" value="(\d+)"/g)].map(m=>Number(m[1]));
 assert.deepEqual(values,Array.from({length:12},(_,i)=>i+1));
 assert.match(html,/name="erpRenewalMonths" value="1" checked/);
 assert.match(panel,/startRenewalPayment\(null, Number\(document\.querySelector\('input\[name="erpRenewalMonths"\]:checked'\)\?\.value \|\| 1\)/);
 assert.match(panel,/e\.target\?\.name === "erpRenewalMonths"/);
});
