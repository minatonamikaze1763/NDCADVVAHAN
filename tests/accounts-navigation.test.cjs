"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const read=part=>fs.readFileSync(path.join(__dirname,"../upload",part),"utf8");
test("VAHAN Cloud retains dealership navigation without embedded Finance",()=>{
 const js=read("upload.js"),html=read("index.html");
 assert.doesNotMatch(html,/<script[^>]+src="business-accounts\.js/);
 assert.doesNotMatch(html,/<link[^>]+href="business-accounts\.css/);
 assert.match(js,/function showDealerSales/);
 assert.doesNotMatch(js,/ndcNativeAccountingFrame/);
 assert.doesNotMatch(js,/accountingModes|ndcNativeAccountingFrame|apkFinanceTab/);
 assert.match(js,/const canAccessAccounting=/);
 assert.match(js,/const accountantOnly=/);
 for(const tab of ["accounts","sales","quotations","pricelist","masters"])assert.match(js,new RegExp(tab));
 for(const page of ["index.html","Routes/accounts.html","Routes/accounting.html","Routes/masters.html","Routes/transfer.html","Routes/reports.html"])assert.ok(require("node:fs").existsSync(require("node:path").join(__dirname,"../upload/vaultsphere",page)));
 assert.match(js,/desktopReportsTab/);
 assert.doesNotMatch(js,/apkFinanceTab/);
});
test("VAHAN customer form keeps its financing dropdown and admin-managed custom finance names",()=>{
 const js=read("upload.js");
 assert.match(js,/addFinancierName/);
 assert.match(js,/method:"POST"[\s\S]{0,130}\/api\/upload-portal\/financiers|request\("\/api\/upload-portal\/financiers",\{method:"POST"/);
 assert.match(js,/apkProfile\.isSubUser===true/);
 assert.match(js,/loadFinancierOptions/);
});