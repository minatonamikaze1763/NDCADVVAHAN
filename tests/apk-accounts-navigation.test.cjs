"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const src=fs.readFileSync(path.join(__dirname,"../Apk/app/src/main/assets/experimental-upload.js"),"utf8");
test("Android VAHAN cloud has only Home, Inventory, Reports and Account navigation",()=>{
 assert.doesNotMatch(src,/apkAccountsTab|showBusinessAccounts|businessAccounts|canManageAccounts/);
 for(const tab of ["apkHomeTab","apkInventoryTab","apkReportsTab","apkAccountTab"])assert.match(src,new RegExp(tab));
});
test("Android admin can maintain finance companies without Accounts",()=>{
 assert.match(src,/addFinancierName/);
 assert.match(src,/request\("\/api\/upload-portal\/financiers",\{method:"POST"/);
 assert.match(src,/addFinancierButton\.hidden=!apkProfile\|\|apkProfile\.isSubUser===true/);
});