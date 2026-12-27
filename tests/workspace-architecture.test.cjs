'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
for(const file of ['upload/upload.js','Apk/app/src/main/assets/experimental-upload.js']){
 const source=fs.readFileSync(path.join(__dirname,'..',file),'utf8');
 test(file+' uses independent monthly validity and restricts ERP actions',()=>{
  const code=source.match(/function hasCloudSubscription\(user\) \{[^\n]+\}/)[0],context={};vm.createContext(context);vm.runInContext(code,context);
  assert.equal(context.hasCloudSubscription({cloudAddon:{active:true},workspace:{limited:true,active:false}}),false);
  assert.equal(context.hasCloudSubscription({cloudAddon:{active:true},workspace:{limited:true,active:true}}),true);
  assert.equal(context.hasCloudSubscription({cloudAddon:{active:true},workspace:{legacy:true,active:true}}),true);
  for(const feature of (file.startsWith('Apk/')?['showInventory']:['showDealerSales','showInventory','ensureDealerSales'])){
   const start=source.indexOf('function '+feature+'(');assert(start>=0);assert.match(source.slice(start,start+220),/workspace\?\.limited/);
  }
  assert.match(source,/ndc-limited-workspace :is\(\[data-sale-nav\]/);
 });
 test(file+' displays server document expiry without using the session expiry',()=>{
  const start=source.indexOf('function addModifiedLabel(row, saved)'),end=source.indexOf('function addFileDetails',start);let label;
  const context={formatModifiedDate:()=> 'modified',document:{createElement:()=>({setAttribute(){}})}};vm.createContext(context);vm.runInContext(source.slice(start,end),context);
  const row={querySelector:selector=>selector==='.doc-state'?{insertAdjacentElement:(_where,value)=>{label=value;}}:null};
  context.addModifiedLabel(row,{expiresAt:'2027-01-01T00:00:00Z'});assert.match(label.textContent,/Expires/);
 });
}
