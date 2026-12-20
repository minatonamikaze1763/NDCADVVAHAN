const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const source=fs.readFileSync(require.resolve("../upload/vehicle-report-ui.js"),"utf8");
const part=source.slice(source.indexOf("    async function openPrint("),source.indexOf("      const dialog = makeDialog();",source.indexOf("    async function openPrint(")))+"return customer;\n}";
test("print dialog refreshes the exact customer record before reading address",async()=>{
  const requests=[],context={customer:{_id:"cx",houseNumber:"old"},downloadType:null,request:async(path,options)=>{requests.push({path,options});return {customer:{_id:"cx",houseNumber:"updated"}}},window:{}};
  vm.createContext(context);vm.runInContext(part,context);
  const result=await context.openPrint("invoice");
  assert.equal(result.houseNumber,"updated");assert.equal(requests[0].path,"/api/upload-portal/customers/cx");assert.equal(requests[0].options.cache,"no-store");
});
test("mismatched record or refresh error stops printing",async()=>{
  const alerts=[],context={customer:{_id:"cx"},downloadType:null,request:async()=>({customer:{_id:"wrong"}}),window:{alert:msg=>alerts.push(msg)}};
  vm.createContext(context);vm.runInContext(part,context);
  assert.equal(await context.openPrint("challan"),undefined);assert.equal(alerts.length,1);assert.equal(context.customer._id,"cx");
});
