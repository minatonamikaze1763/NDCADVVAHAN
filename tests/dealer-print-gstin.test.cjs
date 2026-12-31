"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const read=f=>fs.readFileSync(path.join(__dirname,"../upload",f),"utf8");
test("shared print headers include dealership GSTIN and omit empty values",()=>{
 const sales=read("dealer-sales.js"),inventory=read("inventory-workspace.js");
 assert.match(sales,/d\.gstin&&"GSTIN: "\+d\.gstin/);
 assert.match(sales,/if\(header\.gstin\)add\(doc\.body,"p","GSTIN: "\+header\.gstin\)/);
 assert.match(sales,/if\(header\.gstin\)add\("p","GSTIN: "\+header\.gstin\)/);
 assert.match(inventory,/dealer\.gstin&&"GSTIN: "\+dealer\.gstin/);
});
test("table PDF header is fetched within current session and repeated per page",()=>{
 const table=read("global-table.js"),upload=read("upload.js");
 assert.match(upload,/window\.NdcDealerPrintHeader=async/);
 assert.match(upload,/session!==token\)throw Error\("Session changed/);
 assert.match(table,/await window\.NdcDealerPrintHeader\?\.\(\)/);
 assert.match(table,/dealer\.gstin&&"GSTIN: "\+dealer\.gstin/);
 assert.match(table,/pdf\.addPage\(\);page\+\+;pageHeader\(\)/);
});
