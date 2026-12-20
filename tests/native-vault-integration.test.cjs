"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const root=path.resolve(__dirname,"../upload/vaultsphere");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
const pages=["index.html","Routes/accounts.html","Routes/accounting.html","Routes/masters.html","Routes/reports.html","Routes/transfer.html"];
function walk(p){return fs.readdirSync(p,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(p,x.name)):[path.join(p,x.name)]);}
test("native VaultSphere JavaScript modules parse",()=>{
  for(const filename of walk(path.join(root,"scripts")).filter(p=>p.endsWith(".js"))){
    assert.doesNotThrow(()=>new vm.Script(fs.readFileSync(filename,"utf8"),{filename}),filename);
  }
});
test("all local styles and scripts required by six native pages are present",()=>{
  for(const page of pages){
    const html=read(page);
    for(const match of html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+)"/gi)){
      const relative=match[1].split(/[?#]/)[0];
      if(!/\.(?:css|js)$/.test(relative)||/^(?:https?:|\/\/|data:)/.test(relative))continue;
      const resolved=path.resolve(path.dirname(path.join(root,page)),relative);
      assert.ok(resolved.startsWith(root+path.sep),"Unexpected asset outside native UI: "+relative);
      assert.ok(fs.existsSync(resolved),page+" missing "+relative);
    }
    assert.match(html,/ndc-native\.css/);
  }
});
test("Cloud does not mount retired Finance iframe",()=>{
  const app=fs.readFileSync(path.resolve(root,"../upload.js"),"utf8");
  const shell=fs.readFileSync(path.resolve(root,"../index.html"),"utf8");
  assert.doesNotMatch(app,/ndcNativeAccountingFrame/);
  assert.doesNotMatch(app,/accountingModes|ndcNativeAccountingFrame|apkFinanceTab/);
  assert.ok(!shell.includes('src="business-accounts.js'));
  assert.ok(!shell.includes('href="business-accounts.css'));
  assert.match(app,/canAccessAccounting/);
});
test("client uses only Cloud-native accounting API and existing Cloud login",()=>{
  const cloud=read("scripts/cloud.js");
  assert.match(cloud,/api\/upload-portal\/native-accounting/);
  assert.match(cloud,/ndcCloudWorkspaceToken/);
  assert.doesNotMatch(cloud,/const API = "https:\/\/server\.nextdimensioncustoms\.in\/api\/vault-ledger"/);
});
test("all native pages have original functional module structure",()=>{
  for(const page of pages){
    const html=read(page);
    assert.match(html,/scripts\/cloud\.js/);
    assert.match(html,/<main\b/);
    assert.match(html,/<\/html>/);
  }
});
