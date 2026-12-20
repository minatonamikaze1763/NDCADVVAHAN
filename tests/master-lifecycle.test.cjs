"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const source=fs.readFileSync(path.join(__dirname,"../upload/dealer-sales.js"),"utf8");
test("dealership Masters supports edit and safe delete actions",()=>{
  assert.match(source,/async function mastersView\(seq\)/);
  assert.match(source,/function editDialog\(/);
  assert.match(source,/function deleteDialog\(/);
  assert.match(source,/\/api\/upload-portal\/inventory\/branches\/"/);
  assert.match(source,/api\("\/masters\/"\+master\._id,"PATCH"/);
  assert.match(source,/api\("\/masters\/"\+master\._id,"DELETE"/);
  assert.match(source,/api\("\/masters\/"\+r\._id,"DELETE"/);
  assert.match(source,/data\.rows\.filter\(r=>r\.kind==="vehicle"\)/);
  assert.match(source,/Linked catalog value/);
});
test("native confirmation UI preserves server errors and valid JavaScript",()=>{
  assert.match(source,/dialog\.showModal\(\)/);
  assert.match(source,/Deletion blocked by a linked record/);
  assert.doesNotThrow(()=>new vm.Script(source,{filename:"dealer-sales.js"}));
});
