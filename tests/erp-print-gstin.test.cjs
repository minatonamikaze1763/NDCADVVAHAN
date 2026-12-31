"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const read=name=>fs.readFileSync(require.resolve("../upload/"+name),"utf8");
test("all browser-native ERP print headers consume the dealership's GSTIN",()=>{
 const sales=read("dealer-sales.js"),inventory=read("inventory-workspace.js");
 assert.match(sales,/\[d.address,d.phone,d.gstin\?"GSTIN: "\+d.gstin:""\]/);
 assert.match(sales,/if\(header.gstin\)add\(doc.body,"p","GSTIN: "\+header.gstin\)/);
 assert.match(sales,/if\(header.gstin\)add\("p","GSTIN: "\+header.gstin\)/);
 assert.match(sales,/printReport\(data.dockets,data.summary,data.total,[^\n]+data.dealer\)/);
 assert.match(inventory,/\[dealer.address,dealer.phone,dealer.gstin\?"GSTIN: "\+dealer.gstin:""\]/);
});
test("generic PDF GSTIN is session-scoped, normalized by backend, and reset on missing identity",()=>{
 const source=read("global-table.js"),portal=read("upload.js");
 const setter=source.match(/setDealershipGstin\(value\)\{[^\n]+?\},refresh/)[0].replace(/,refresh$/,"");
 const context={};
 vm.runInNewContext('let dealershipGstin=""; this.table={'+setter+'}; this.read=()=>dealershipGstin;',context);
 for(const [input,expected] of [["36ABCDE1234F1Z5","36ABCDE1234F1Z5"],["27FGHIJ5678K1Z2","27FGHIJ5678K1Z2"],[undefined,""],["invalid",""]]){
   context.table.setDealershipGstin(input);assert.equal(context.read(),expected);
 }
 assert.match(source,/pdf\.addPage\(\);page\+\+;y=40;pageHeader\(\)/);
 assert.match(portal,/setDealershipGstin\?\.\(user\?\.dealershipGstin\)/);
 assert.match(portal,/apkSetProfile\(null\)/);
});
