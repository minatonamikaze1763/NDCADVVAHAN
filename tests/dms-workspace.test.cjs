"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const read=name=>fs.readFileSync(path.join(__dirname,"../upload",name),"utf8");
test("DMS frontend role visibility and limited subscription exclusion",()=>{
  const context={window:{}};vm.runInNewContext(read("dms-workspace.js"),context);
  const {visible}=context.window.NdcDmsWorkspace;
  for(const profession of ["GM","MD","Sales Executive","Accountant"])assert.equal(visible({isSubUser:true,profession}),true);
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
  assert.match(workspace,/Live invoice generation is disabled/);
  assert.doesNotMatch(workspace,/keyologic|fetch\(/i);
});
