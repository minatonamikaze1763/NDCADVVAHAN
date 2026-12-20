"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const read=part=>fs.readFileSync(path.join(__dirname,"../upload",part),"utf8");
test("VAHAN Cloud embeds accounting modules with dedicated finance-role navigation",()=>{
 const js=read("upload.js"),html=read("index.html"),accounts=read("business-accounts.js");
 assert.match(html,/business-accounts\\.css/);
 assert.match(html,/business-accounts\\.js/);
 assert.match(js,/function showAccounting\\(section/);
 assert.match(js,/const canAccessAccounting=/);
 assert.match(js,/const accountantOnly=/);
 for(const tab of ["journal","ledgers","accountMasters","accountReports"])assert.match(js,new RegExp(tab));
 assert.match(accounts,/section==="dashboard"/);
 assert.match(accounts,/section==="journal"/);
 assert.match(accounts,/section==="ledgers"/);
 assert.match(accounts,/section==="financials"/);
 assert.match(js,/desktopReportsTab/);
 assert.match(js,/apkReportsTab/);
});
test("VAHAN customer form keeps its financing dropdown and admin-managed custom finance names",()=>{
 const js=read("upload.js");
 assert.match(js,/addFinancierName/);
 assert.match(js,/method:"POST"[\s\S]{0,130}\/api\/upload-portal\/financiers|request\("\/api\/upload-portal\/financiers",\{method:"POST"/);
 assert.match(js,/apkProfile\.isSubUser===true/);
 assert.match(js,/loadFinancierOptions/);
});