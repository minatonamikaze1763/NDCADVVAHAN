"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const read=name=>fs.readFileSync(path.join(__dirname,"../upload",name),"utf8");
test("DMS workspace is temporarily disabled for every dealership role",()=>{
  const context={window:{}};vm.runInNewContext(read("dms-workspace.js"),context);
  const {visible}=context.window.NdcDmsWorkspace;
  for(const profession of ["GM","MD","Admin","Sales Executive","Accountant","TR Operator"])assert.equal(visible({isSubUser:true,profession}),false);
  assert.equal(visible({isSubUser:false,profession:"Admin"}),false);
  assert.equal(visible(null),false);
  assert.equal(visible({isSubUser:true,profession:"TR Operator"}),false);
  assert.equal(visible({isSubUser:true,profession:"GM",workspace:{limited:true}}),false);
  assert.equal(visible({isSubUser:true,profession:"Sales Executive",permissions:{createCustomers:false}}),false);
});
test("DMS is registered in existing navigation, guarded, loaded and uses shared sales table renderer",()=>{
  const navigation=read("upload.js"),sales=read("dealer-sales.js"),html=read("index.html"),workspace=read("dms-workspace.js");
  assert.match(navigation,/\["dms","DMS"\]/);
  assert.match(navigation,/mode==="dms"&&!window\.NdcDmsWorkspace\?\.visible/);
  assert.match(sales,/NdcDmsWorkspace\.render\(\{root,request,el,button,field,input,select,table,isActive/);
  assert.match(html,/dms-workspace\.js/);
  assert.match(workspace,/const DMS_WORKSPACE_ENABLED=false/);
  assert.match(workspace,/if\(!DMS_WORKSPACE_ENABLED\)throw Error/);
  assert.match(workspace,/Live invoice generation is disabled/);
  assert.doesNotMatch(workspace,/keyologic|fetch\(/i);
});
