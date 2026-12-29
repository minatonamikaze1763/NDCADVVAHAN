"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const source=fs.readFileSync(require.resolve("../upload/upload.js"),"utf8");
const flag=source.match(/const WINGS_SYNC_TAB_ENABLED = (?:true|false);/)[0];
const registration=source.slice(source.indexOf("  if (WINGS_SYNC_TAB_ENABLED) {"),source.indexOf("\n  async function showWingsSync()"));
const entry=source.slice(source.indexOf("  async function showWingsSync()"),source.indexOf("\n  const settingsPriceButton"));
test("temporarily disabled Sync tab is not registered in shared desktop or APK navigation",()=>{
 const salesTabs=[];
 const ctx={salesTabs, document:{createElement(){throw Error("disabled tab must not create any element");}}};
 vm.createContext(ctx);vm.runInContext(flag+"\n"+registration,ctx);
 assert.equal(salesTabs.length,0);
 assert.match(source,/for\(const \[source,mode\] of salesTabs\)/);
});
test("disabled Sync workspace cannot be opened through its navigation handler",async()=>{
 let attempted=false;
 const ctx={ensureActiveSession:()=>{attempted=true;throw Error("disabled route must return first");}};
 vm.createContext(ctx);vm.runInContext(flag+"\n"+entry,ctx);
 await ctx.showWingsSync();assert.equal(attempted,false);
});
test("reenabling the flag restores the existing tab registration and permission check",()=>{
 const salesTabs=[],button={dataset:{}},ctx={salesTabs,document:{createElement:()=>button},$:()=>({before(){}})};
 vm.createContext(ctx);vm.runInContext(flag.replace("false","true")+"\n"+registration,ctx);
 assert.equal(salesTabs.length,1);assert.equal(salesTabs[0][1],"sync");
 assert.equal(button.hidden,true);
 assert.match(source,/mode==="sync"&&!canWingsExport\(apkProfile\)/);
 const page=fs.readFileSync(require.resolve("../upload/index.html"),"utf8");
 assert.match(page,/upload\.js\?v=20261229-hide-sync-tab/);
});
