'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../upload/upload.js'),'utf8');
function salesModule(){const window={};vm.runInNewContext(fs.readFileSync(require.resolve('../upload/dealer-sales.js'),'utf8'),{window,document:{getElementById:()=>null}});return window.NdcDealerSales;}
const limited={workspace:{limited:true,active:true},isSubUser:false};
test('limited Cloud main accounts never inherit ERP roles, while ERP owner and employee rights stay intact',()=>{
 const module=salesModule();const r=module.roles(limited);for(const right of ['read','manager','sales','accounts'])assert.equal(r[right],false);
 assert(module.roles({workspace:{erp:true},isSubUser:false}).sales);assert(module.roles({workspace:{legacy:true},isSubUser:false}).manager);assert.equal(module.roles({workspace:{erp:true},isSubUser:true,profession:'TR Operator'}).sales,false);
});
test('profile refresh has no Cloud notice, correct branding and no main-account employee warning',()=>{
 const fields=new Map(),children=[],title={},apkTitle={},brand={querySelector:()=>title,setAttribute(k,v){this[k]=v;}};
 const $=id=>fields.get(id)||null;fields.set('appView',{prepend(node){fields.set(node.id,node);children.push(node);}});fields.set('ndcMainIdNotice',{});fields.set('ndcStockLookup',{});fields.set('desktopHomeTab',{});
 const context={$ ,apkTab:'home',document:{createElement:()=>({}),querySelector:selector=>selector==='#apkBrand strong'?apkTitle:brand}};vm.createContext(context);
 vm.runInContext(source.slice(source.indexOf('  function updateWorkspaceProductUi('),source.indexOf('  function apkSetProfile(')),context);
 for(let i=0;i<12;i++)context.updateMainIdPolicyNotice(limited);
 assert.equal(children.length,0);assert.equal($('desktopHomeTab').hidden,true);assert.equal($('ndcMainIdNotice').hidden,true);assert.equal(title.textContent,'CLOUD WORKSPACE');assert.equal(apkTitle.textContent,'Cloud Workspace');assert.equal($('ndcStockLookup').hidden,true);
 context.apkTab='account';context.updateMainIdPolicyNotice(limited);assert.equal(children.length,0);
 context.apkTab='home';context.updateMainIdPolicyNotice({workspace:{erp:true}});assert.equal(title.textContent,'DEALERSPHERE');assert.equal(children.length,0);assert.equal($('ndcMainIdNotice').hidden,false);
});
test('chassis entry does not request inventory for limited Cloud',async()=>{
 const context={apkProfile:limited,stockLookupFeedback:{textContent:'old error'},stockLookupChoices:{replaceChildren(){}},request:()=>{throw Error('ERP request must not happen');}};vm.createContext(context);
 vm.runInContext(source.slice(source.indexOf('  async function lookupStockSuffix('),source.indexOf('  const desktopChassisLookupEnabled')),context);
 await context.lookupStockSuffix();assert.equal(context.stockLookupFeedback.textContent,'');
});
for(const purpose of ['document-upload','tr-and-documents-upload'])test('limited Cloud submits '+purpose+' customer without sale docket, inventory or accessory work',async()=>{
 const fields=new Map(),listeners=new Map(),requests=[],messages=[];
 const $=id=>{if(!fields.has(id))fields.set(id,{value:'',dataset:{},selectedOptions:[],validity:{badInput:false},disabled:false,textContent:'',hidden:false,setCustomValidity(){},reportValidity:()=>true,checkValidity:()=>true,close(){},addEventListener(type,fn){listeners.set(id+':'+type,fn);}});return fields.get(id);};
 $('customerPurpose').value=purpose;$('customerName').value='Test Customer';$('chassisNumber').value='ABCDEFGHI12345678';$('onRoadPrice').value='95000';
 const context={$ ,limitedCustomerFieldIds:()=>["customerName","chassisNumber","engineNumber","careOfName","aadhaarNumber","panNumber","mobileNumber","specialNumberSelection","addressFillType","stateName","houseNumber","villageTown","landmark","districtCode","talukaCode","pincode"],window:{NdcDealerSales:salesModule()},apkProfile:limited,editingCustomerId:null,editingCustomerPurpose:null,pendingDocketEdit:null,dealerSales:null,customerAccessories:null,customerSmartScan:null,pendingSaleCreation:null,customerCreationRequestId:'11111111-1111-4111-8111-111111111111',customerSubmitInProgress:false,financeOnlyFields:[],branchSelect:{value:'ho'},validateCustomerAction:async()=>{},strictSaleContext:()=>false,
  canManageAccessories:()=>false,ensureDealerSales:()=>{throw Error('ERP must not initialize');},withLoadingBarrier:async(_a,_b,fn)=>fn(),openCustomer:async()=>{},searchCustomers:async()=>{},status:(_node,message)=>messages.push(message),request:async(url,opts)=>{requests.push([url,JSON.parse(opts.body)]);return {customer:{_id:'created'}};}};
 vm.createContext(context);vm.runInContext(source.slice(source.indexOf('  function saleCreationRequired()'),source.indexOf('  async function uploadSaleAttachments(')),context);
 vm.runInContext(source.slice(source.indexOf('  $("customerForm").addEventListener("submit",'),source.indexOf('  const defaultRecordDate')),context);
 await listeners.get('customerForm:submit')({preventDefault(){}});assert.equal(requests.length,1,JSON.stringify(messages));assert.equal(requests[0][0],'/api/upload-portal/customers');assert.equal(requests[0][1].customerPurpose,purpose);assert.equal(requests[0][1].saleDraft,undefined);assert.equal(context.customerSubmitInProgress,false);
});
test('limited home hides metrics and device guide while ERP restores both',()=>{
 const fields=new Map([['appView',{prepend(node){fields.set(node.id,node);}}],['apkStats',{}],['ndcMainIdNotice',{}]]),guide={};
 const context={$:id=>fields.get(id)||null,apkTab:'home',document:{createElement:()=>({}),querySelector:selector=>selector==='.workspace-use-section'?guide:null}};vm.createContext(context);vm.runInContext(source.slice(source.indexOf('  function updateWorkspaceProductUi('),source.indexOf('  function apkSetProfile(')),context);
 context.updateWorkspaceProductUi(limited);assert.equal(fields.get('apkStats').hidden,true);assert.equal(guide.hidden,true);
 context.updateWorkspaceProductUi({workspace:{erp:true},isSubUser:false});assert.equal(fields.get('apkStats').hidden,false);assert.equal(guide.hidden,false);
});
test('limited users do not request home statistics and disclosures agree on APK and metrics exclusions',async()=>{
 const context={apkProfile:limited,request:()=>{throw Error('Statistics must not be requested');}};vm.createContext(context);vm.runInContext(source.slice(source.indexOf('  async function apkRefreshStatistics()'),source.indexOf('  function apkSelect(')),context);await context.apkRefreshStatistics();
 const website=fs.readFileSync(require.resolve('../index.html'),'utf8'),privacy=fs.readFileSync(require.resolve('../privacy-policy.html'),'utf8');
 for(const copy of [website,privacy]){assert.match(copy,/Android APK access/);assert.match(copy,/home summary metrics/i);assert.match(copy,/browser-only/i);}
 assert.match(website,/<th scope="row">Android APK access<\/th><td>Not included/);assert.match(website,/<th scope="row">Home summary metrics<\/th><td>Not included<\/td><td>Included/);
});
