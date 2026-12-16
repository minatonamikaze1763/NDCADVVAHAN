const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const source=fs.readFileSync(require("node:path").join(__dirname,"../upload/upload.js"),"utf8");
const permission=source.match(/const canManageAccounts = [^;]+;/)[0];
const visibility=source.slice(source.indexOf('for (const id of ["apkAccountsTab","desktopAccountsTab"])'),source.indexOf('    if (!canManageAccounts(user)) { businessAccounts?.reset();'));
const open=source.slice(source.indexOf("  async function showBusinessAccounts(customerId){"),source.indexOf("  function apkShowAccount(){"));
function setup(user){
 const tabs=Object.fromEntries(["apkAccountsTab","desktopAccountsTab"].map(id=>[id,{hidden:true,dataset:{},style:{removeProperty(){}},setAttribute(k,v){this[k]=v;}}]));
 const notices=[],calls=[];
 const context={user,$:id=>tabs[id],apkProfile:user,navSequence:0,ensureActiveSession:async()=>{calls.push("session");return true;},workspaceDialog:(message,options)=>notices.push({message,options}),window:{location:{assign:url=>calls.push("redirect:"+url)},NdcBusinessAccounts:{create:()=>{calls.push("create");return{show:async()=>calls.push("show")};}}},businessAccounts:null,request(){calls.push("request");},downloadBlob(){},apkSelect(){calls.push("navigate");},desktopNav(){calls.push("navigate");}};
 vm.createContext(context);
 vm.runInContext(permission+"\n"+visibility+"\n"+open,context);
 return {tabs,notices,calls,context};
}
const users=[{isSubUser:false},{isSubUser:true,permissions:{accountsManagement:true}},{isSubUser:true,permissions:{}}];
test("Accounts tabs show only for users with Accounts Management and point to VaultSphere",()=>{
 for(const user of [...users,null]){
 const {tabs}=setup(user);
 for(const tab of Object.values(tabs)){assert.equal(tab.hidden,!user||!(!user.isSubUser||user.permissions?.accountsManagement===true));assert.equal(tab.dataset.restricted,String(!!user&&user.isSubUser===true&&user.permissions?.accountsManagement!==true));assert.match(tab.title,/VaultSphere/);}
 }
});
test("authorized users navigate to VaultSphere after session validation",async()=>{
 for(const user of users.slice(0,2)){
  const {context,notices,calls}=setup(user);
  await vm.runInContext("showBusinessAccounts()",context);
  assert.deepEqual(calls,["session","redirect:https://vaultsphere.nextdimensioncustoms.in/"]);
  assert.deepEqual(notices,[]);assert.equal(context.businessAccounts,null);
 }
});
test("unauthorized and unauthenticated users cannot open VaultSphere through Accounts",async()=>{
 for(const user of [users[2],null]){
  const {context,calls,notices}=setup(user);
  await vm.runInContext("showBusinessAccounts()",context);
  assert.deepEqual(calls,[]);assert.deepEqual(notices,[]);
 }
});
test("customer receipt shortcut reaches the same development gate",async()=>{
 assert.match(source,/canManageAccounts\(apkProfile\)&&customer.customerPurpose!=="document-upload"/);assert.match(source,/showBusinessAccounts\(String\(customer._id\)\)/);
 const {context,notices,calls}=setup(users[0]);
 await vm.runInContext('showBusinessAccounts("0123456789abcdef01234567")',context);
 assert.match(notices[0].options.title,/VaultSphere/);assert.deepEqual(calls,[]);
});