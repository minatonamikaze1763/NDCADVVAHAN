"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const read=name=>fs.readFileSync(path.join(__dirname,"../upload",name),"utf8");
test("legacy standalone Accounts navigation retired without affecting Inventory or Reports",()=>{
 const src=read("upload.js");
 assert.doesNotMatch(src,/desktopAccountsTab|showBusinessAccounts/);
 assert.match(src,/desktopInventoryTab/);
 assert.match(src,/desktopReportsTab/);
 assert.doesNotMatch(src,/accountingModes|ndcNativeAccountingFrame|apkFinanceTab/);
});
test("native VaultSphere accounting uses its original double-entry and financial report UI",()=>{
 const home=read("vaultsphere/index.html"),accounting=read("vaultsphere/Routes/accounting.html"),reports=read("vaultsphere/Routes/reports.html");
 const engine=read("vaultsphere/scripts/accounting-engine.js"),workspace=read("vaultsphere/scripts/accounting-workspace.js");
 assert.match(home,/totalIncome|totalExpense/);
 assert.match(accounting,/Accounting|accounting/i);
 assert.match(reports,/report/i);
 assert.match(workspace,/VaultCloud|accounting/i);
 assert.doesNotThrow(()=>new vm.Script(engine));
 assert.doesNotThrow(()=>new vm.Script(workspace));
 assert.match(read("vaultsphere/styles/ndc-native.css"),/--gold/);
});
