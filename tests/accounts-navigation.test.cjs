"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const read=part=>fs.readFileSync(path.join(__dirname,"../upload",part),"utf8");
test("desktop and mobile VAHAN Cloud navigation no longer contains embedded Accounts",()=>{
 const js=read("upload.js"),html=read("index.html");
 assert.doesNotMatch(js,/desktopAccountsTab|apkAccountsTab|showBusinessAccounts|businessAccounts|canManageAccounts/);
 assert.doesNotMatch(html,/business-accounts\.(?:js|css)/);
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