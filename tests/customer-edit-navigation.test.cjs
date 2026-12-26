const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const read=p=>fs.readFileSync(path.resolve(__dirname,"..",p),"utf8");
const id="0123456789abcdef01234567";
const customer={_id:id,customerName:"Test Customer",chassisNumber:"TEST12345",branchId:"branch-2",customerPurpose:"tr-and-documents-upload",financerName:"Test Finance",paymentMode:"Finance",onRoadPrice:95000};
for(const file of ["upload/upload.js","Apk/app/src/main/assets/experimental-upload.js"]){
  const source=read(file);
  function setup(options={}){
    const fields=new Map(),calls=[],messages=[],barrierEvents=[],listeners=new Map(),classes=new Set(),branchSelect={options:[{value:"HO"}],value:"HO"};
    const $=key=>{if(key==="saleAdvancePaid")return null;if(!fields.has(key))fields.set(key,{dataset:{},value:"",textContent:"",open:false,hidden:key==="saveBarrier",reset(){calls.push("reset");branchSelect.value="HO";},
      showModal(){this.open=true;if(key==="saveBarrier")barrierEvents.push("open");else{assert.equal($("saveBarrier").open,false);assert.equal($("saveBarrier").hidden,true);assert.equal(classes.has("save-active"),false);calls.push("modal");}},
      close(){this.open=false;if(key==="saveBarrier")barrierEvents.push("close");},focus(){},querySelector:()=>null,
      addEventListener(type,fn){listeners.set(key+type,fn);},removeEventListener(type,fn){if(listeners.get(key+type)===fn)listeners.delete(key+type);}
    });return fields.get(key);};
    const context={window:{},document:{body:{classList:{contains:key=>key==="ndc-deny-editCustomers"?!!options.denied:classes.has(key),toggle(key,on){if(on)classes.add(key);else classes.delete(key);}}}},$,offlineNoticePending:false,customerAccessories:null,dealerSales:null,apkProfile:{},
      token:"tenant",navSequence:5,branchSelect,configuredManufacturer:"TVS",editingCustomerId:null,editingCustomerPurpose:null,financeFields:[],
      ensureActiveSession:async()=>{calls.push("auth");if(options.revoke)options.denied=true;return options.session!==false;},
      request:async url=>{calls.push(url);if(options.wait)await options.wait;if(options.failure)throw Error("Server unavailable");if(options.navigate)context.navSequence++;if(options.logout)context.token="";return {customer:options.record===undefined?customer:options.record};},
      loadSettings:async()=>{calls.push("branches");if(!options.missingBranch)branchSelect.options.push({value:"branch-2"});},
      loadFinancierOptions:async name=>calls.push("financier:"+name),
      restorePurposeFieldStates(){},syncDistrictOptions(){},syncMandalOptions(){},formatAadhaar:value=>value,
      syncFinancerField(){},syncAddressFields(){},syncCustomerPurpose(){},updateVehicleTaxPreview(){},
      status(){},workspaceDialog(message){assert.equal($("saveBarrier").open,false);assert.equal(classes.has("save-active"),false);messages.push(message);}
    };
    vm.createContext(context);
    vm.runInContext(source.slice(source.indexOf("  let loadingBarrierDepth = 0;"),source.indexOf("  function hasCloudSubscription")),context);
    vm.runInContext(source.slice(source.indexOf("  let customerEditLoading = false;"),source.indexOf("  function renderCustomer(customer)")),context);
    return {context,$,calls,messages,branchSelect,barrierEvents,listeners,classes,open:()=>context.window.NdcEditCustomer(id)};
  }
  test(file+" exposes customer editor and prefills exact customer, including branch and ORP",async()=>{
    const s=setup();await s.open();assert.deepEqual(s.calls,["auth","/api/upload-portal/customers/"+id,"branches","reset","financier:Test Finance","modal"]);
    assert.equal(s.context.editingCustomerId,id);assert.equal(s.$("customerName").value,customer.customerName);assert.equal(s.$("chassisNumber").value,customer.chassisNumber);assert.equal(s.$("onRoadPrice").value,customer.onRoadPrice);assert.equal(s.branchSelect.value,"branch-2");assert.equal(s.$("dialogTitle").textContent,"Edit customer");assert.equal(s.$("customerFormSubmit").textContent,"Save changes");assert.equal(s.$("customerDialog").open,true);
  });
  test(file+" shows loading barrier immediately, prevents dismissal, and closes before showing edit form",async()=>{
    let release;const wait=new Promise(resolve=>{release=resolve;});const s=setup({wait});const pending=s.open();
    assert.equal(s.$("saveBarrier").open,true);assert.equal(s.$("saveBarrierTitle").textContent,"Loading customer details…");
    assert.equal(s.classes.has("save-active"),true);assert.equal(s.$("customerDialog").open,false);
    let prevented=false;s.listeners.get("saveBarriercancel")({preventDefault(){prevented=true;}});assert.equal(prevented,true);
    await new Promise(resolve=>setImmediate(resolve));assert.equal(s.$("saveBarrier").open,true);assert.equal(s.calls.includes("/api/upload-portal/customers/"+id),true);
    release();await pending;assert.deepEqual(s.barrierEvents,["open","close"]);assert.equal(s.$("customerDialog").open,true);assert.equal(s.listeners.has("saveBarriercancel"),false);
  });
  test(file+" clears loading barrier on errors, permission changes, logout and navigation",async()=>{
    for(const options of [{failure:true},{missingBranch:true},{revoke:true},{session:false},{navigate:true},{logout:true}]){
      const s=setup(options);await s.open();assert.deepEqual(s.barrierEvents,["open","close"]);assert.equal(s.$("saveBarrier").hidden,true);assert.equal(s.classes.has("save-active"),false);assert.equal(s.$("customerDialog").open,false);assert.equal(s.listeners.has("saveBarriercancel"),false);
    }
  });
  test(file+" denies edit without permission, including permission revoked by session refresh",async()=>{
    for(const options of [{denied:true},{revoke:true}]){const s=setup(options);await s.open();assert.equal(s.$("customerDialog").open,false);assert.match(s.messages[0],/permission required/);assert.ok(!s.calls.some(x=>x.includes("/customers/")));}
  });
  test(file+" reports missing record, mismatched ID, missing branch, API failure and session failure",async()=>{
    for(const [options,pattern] of [[{record:null},/record unavailable/],[{record:{...customer,_id:"wrong"}},/record unavailable/],[{missingBranch:true},/branch is unavailable/],[{failure:true},/Server unavailable/],[{session:false},/verify your session/]]){const s=setup(options);await s.open();assert.equal(s.$("customerDialog").open,false);assert.match(s.messages[0],pattern);}
  });
  test(file+" ignores stale request after navigation or logout and prevents duplicate edit opens",async()=>{
    for(const options of [{navigate:true},{logout:true}]){const s=setup(options);await s.open();assert.equal(s.$("customerDialog").open,false);}
    const s=setup();await Promise.all([s.open(),s.open()]);assert.equal(s.calls.filter(x=>x.includes("/customers/")).length,1);assert.equal(s.calls.filter(x=>x==="modal").length,1);
  });
  test(file+" existing customer details button uses the same form opener",async()=>{
    assert.match(source,/edit\.addEventListener\("click",\(\)=>openCustomerEdit\(customer\._id, customer\)\)/);
    const s=setup();await vm.runInContext("openCustomerEdit("+JSON.stringify(id)+","+JSON.stringify(customer)+")",s.context);assert.equal(s.$("customerDialog").open,true);assert.ok(!s.calls.some(x=>x.includes("/customers/")));
  });
}
test("Inventory and Reports share the exact-ID click handler and Accounts uses the same bridge",async()=>{
  const inv=read("upload/inventory-workspace.js"),acc=read("upload/business-accounts.js"),calls=[],messages=[];
  const context={window:{NdcEditCustomer:id=>calls.push(id),ndcWorkspaceDialog:m=>messages.push(m)},editCustomer:{},v:{customer:{id}},document:{body:{classList:{contains:()=>false}}},notice:{}};
  vm.createContext(context);
  const start=inv.indexOf("editCustomer.onclick=()=>"),end=inv.indexOf(";actions.append(editCustomer)",start);
  vm.runInContext(inv.slice(start,end),context);
  const from=acc.indexOf("function customerEditItems(r)"),to=acc.indexOf("function transactionMenu",from);
  vm.runInContext(acc.slice(from,to),context);
  context.editCustomer.onclick();context.editCustomer.onclick();vm.runInContext("customerEditItems({customerId:"+JSON.stringify(id)+"})[0][1]()",context);
  assert.deepEqual(calls,[id,id,id]);
  delete context.window.NdcEditCustomer;
  context.editCustomer.onclick();vm.runInContext("customerEditItems({customerId:"+JSON.stringify(id)+"})[0][1]()",context);
  assert.equal(messages.length,2);assert.ok(messages.every(m=>/update the NDC Cloud app/.test(m)));
});
