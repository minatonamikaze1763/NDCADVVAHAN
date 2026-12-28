'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const upload=fs.readFileSync(require.resolve('../upload/upload.js'),'utf8'),panel=fs.readFileSync(require.resolve('../customer-panel.js'),'utf8');

test('Cloud creation displays only the requested TR fields and disables hidden required ERP inputs',()=>{
 const ids=['customerName','chassisNumber','engineNumber','careOfName','aadhaarNumber','panNumber','mobileNumber','specialNumberSelection','addressFillType','stateName','houseNumber','villageTown','landmark','districtCode','talukaCode','pincode'];
 const hidden=['customerPurpose','registrationNumber','dateOfBirth','birthYear','gender','ownershipType','ownerCategory','paymentMode','financerName','insuranceType','onRoadPrice','exShowroomPrice','customerBranchId','vehicleModel','alternateMobileNumber','email','invoiceNumber','applicationNumber'];
 const controls=new Map([...ids,...hidden].map(id=>[id,{id,required:true,disabled:false,value:id==='customerPurpose'?'document-upload':'',setCustomValidity(value){this.error=value;}}]));
 const labels=[...controls.values()].map(control=>({control,hidden:false,querySelectorAll:()=>[control]}));
 const form={querySelectorAll:()=>labels},scanPurposes=[],context={apkProfile:{workspace:{limited:true}},editingCustomerId:null,customerAccessories:{root:{}},purposeFieldStates:null,$:id=>id==='customerForm'?form:controls.get(id),syncNdcSmartScanCustomer(){scanPurposes.push(controls.get('customerPurpose').value);},syncAddressFields(){},syncDistrictOptions(){}};
 vm.createContext(context);vm.runInContext(upload.slice(upload.indexOf('  function restorePurposeFieldStates()'),upload.indexOf('  $("stateName").addEventListener')),context);
 context.syncCustomerPurpose();context.syncCustomerPurpose();
 for(const label of labels){assert.equal(label.hidden,hidden.includes(label.control.id),label.control.id);assert.equal(label.control.disabled,hidden.includes(label.control.id),label.control.id);assert.equal(label.control.required,ids.includes(label.control.id),label.control.id);assert.equal(label.control.error,'');}
 assert.equal(controls.get('customerPurpose').value,'tr-and-documents-upload');assert.deepEqual(scanPurposes,['tr-and-documents-upload','tr-and-documents-upload']);
 context.restorePurposeFieldStates();assert.equal(controls.get('onRoadPrice').required,true);assert.equal(controls.get('onRoadPrice').disabled,false);
});

test('workspace-only checkout keeps Cloud month selection and sends one annual term for ERP',()=>{
 const start=panel.indexOf('      if(e.target?.closest("#ndcWorkspaceOnlyPurchase"))'),end=panel.indexOf('      if(e.target?.closest("#ndcCloudWorkspaceRenew"))',start);
 for(const [product,expected,months]of [['cloud','cloud-workspace',5],['erp','dealersphere-erp',1],[null,null,null]]){
  const calls=[],status={};const context={e:{target:{closest:()=>true}},document:{querySelector:selector=>({value:selector.includes('renewalWorkspaceAddon')?product:5})},$:id=>id==='ndcRenewalForm'?{reportValidity:()=>true}:status,startRenewalPayment:(...args)=>calls.push(args)};
  vm.runInNewContext('(function(){'+panel.slice(start,end)+'})()',context);
  if(product){assert.equal(calls.length,1);assert.deepEqual(calls[0],[expected,months,'ndcRenewalStatus']);}else{assert.equal(calls.length,0);assert.match(status.textContent,/Select optional/);}
 }
});

test('ERP details render term, dates, preserved custom employees and separate VAHAN renewal',()=>{
 const context={esc:String,date:value=>value||'Not applicable'};vm.createContext(context);
 vm.runInContext(panel.slice(panel.indexOf('  function dealerSphereSubscriptionDetails('),panel.indexOf('  function availablePlans(')),context);
 assert.equal(context.dealerSphereSubscriptionDetails({workspace:{limited:true}}),'');
 const html=context.dealerSphereSubscriptionDetails({account:{cloudLoginLimit:95},dealerSphere:{active:true,periodStart:'2026-12-01',expiresAt:'2027-12-01',renewalOpensAt:'2027-11-01'}});
 for(const value of ['Active','12 months','2026-12-01','2027-12-01','2027-11-01','95','₹23,600','VAHAN renewal remains independent','retains unused validity'])assert(html.includes(value),value);
});

test('checkout creates the correct order for VAHAN-only, combined and independent workspace purchases',async()=>{
 const code=panel.slice(panel.indexOf('    async function startRenewalPayment('),panel.indexOf('  let passwordChangeBusy'));
 for(const [planId,choice,expected]of [['starter',null,{planId:'starter'}],['starter','cloud',{planId:'starter',limitedCloud:true}],['starter','erp',{planId:'starter',dealerSphere:true}],['cloud-workspace','cloud',{planId:'cloud-workspace'}],['dealersphere-erp','erp',{planId:'dealersphere-erp'}]]){
  const requests=[],status={removeAttribute(){},setAttribute(){}};let opens=0;const context={paymentBusy:false,dashboardData:{dealerSphere:{canPurchase:true},account:{}},document:{querySelector:()=>({value:choice})},$:()=>status,offerWidget:null,cloudOfferWidget:null,appliedOffer:null,cloudAppliedOffer:null,RENEWAL_PRICES:{starter:1000},renewalBillingPayload:()=>({}),setPaymentBusy(){},renderRenewalSummary(){},Razorpay:function(){this.on=()=>{};this.open=()=>opens++;},api:async(url,options)=>{requests.push([url,JSON.parse(options.body)]);return {keyId:'mock',orderId:'mock-order',amount:236000,currency:'INR',gst:{}};}};
  vm.createContext(context);vm.runInContext(code,context);await context.startRenewalPayment(planId,1,'ndcRenewalStatus');
  assert.equal(requests.length,1,JSON.stringify(status));const body=requests[0][1];assert.deepEqual(body,{...expected,months:1});assert.equal(opens,1);
 }
});
