"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const window={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../upload/dealer-sales.js"),"utf8"),{window});
const {requiresDiscountApproval,isDocketDiscountBlocked}=window.NdcDealerSales;
test("sale warning follows dealership setting and retained limit",()=>{
 const master={maxDiscountBeforeApproval:500};
 assert.equal(requiresDiscountApproval({},1000,master),false);
 assert.equal(requiresDiscountApproval({enableMaxDiscountApproval:false},1000,master),false);
 assert.equal(requiresDiscountApproval({enableMaxDiscountApproval:true},1000,master),true);
 assert.equal(requiresDiscountApproval({enableMaxDiscountApproval:true},500,master),false);
 assert.equal(master.maxDiscountBeforeApproval,500);
});
test("settlement actions follow server blocking state and preserve rollout compatibility",()=>{
 assert.equal(isDocketDiscountBlocked({discountApproval:{status:"pending"},discountApprovalBlocked:false}),false);
 assert.equal(isDocketDiscountBlocked({discountApproval:{status:"rejected"},discountApprovalBlocked:true}),true);
 assert.equal(isDocketDiscountBlocked({discountApproval:{status:"bypassed"}}),false);
 assert.equal(isDocketDiscountBlocked({discountApproval:{status:"disabled"}}),false);
 assert.equal(isDocketDiscountBlocked({discountApproval:{status:"pending"}}),true);
});
