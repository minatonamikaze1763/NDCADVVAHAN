const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const source=fs.readFileSync(require("node:path").join(__dirname,"../upload/upload.js"),"utf8");
const permission=source.match(/const canManageAccounts = [^;]+;/)[0];
const visibility=source.slice(source.indexOf('for (const id of ["apkAccountsTab","desktopAccountsTab"])'),source.indexOf('    if (!canManageAccounts(user)) { businessAccounts?.reset();'));
const open=source.slice(source.indexOf("  async function showBusinessAccounts(customerId){"),source.indexOf("  function apkShowAccount(){"));
function setup(user){
 const tabs=Object.fromEntries(["apkAccountsTab","desktopAccountsTab"].map(id=>[id,{hidden:true,dataset:{},setAttribute(k,v){this[k]=v;}}]));
 const notices=[],calls=[];
 const context={user,$:id=>tabs[id],apkProfile:user,navSequence:0,ensureActiveSession:async()=>{calls.push("session");return true;},workspaceDialog:(message,options)=>notices.push({message,options}),window:{NdcBusinessAccounts:{create:()=>{calls.push("create");return{show:async()=>calls.push("show")};}}},businessAccounts:null,request(){calls.push("request");},downloadBlob(){},apkSelect(){calls.push("navigate");},desktopNav(){calls.push("navigate");}};
 vm.createContext(context);
 vm.runInContext(permission+"\n"+visibility+"\n"+open,context);
 return {tabs,notices,calls,context};
}
const users=[{isSubUser:false},{isSubUser:true,permissions:{accountsManagement:true}},{isSubUser:true,permissions:{}}];
test("both nav tabs are visible for authenticated users and advertise the development notice",()=>{
 for(const user of [...users,null]){
 const {tabs}=setup(user);
 for(const tab of Object.values(tabs)){assert.equal(tab.hidden,!user);assert.equal(tab.dataset.restricted,String(!!user&&user.isSubUser===true&&user.permissions?.accountsManagement!==true));assert.match(tab.title,/Under Development/);}
 }
});
test("all authenticated users get the same custom informational dialog with no rendering, request or navigation",async()=>{
 for(const user of users){
 const {context,notices,calls}=setup(user);
 await vm.runInContext("showBusinessAccounts()",context);
 assert.equal(notices.length,1); assert.match(notices[0].options.title,/Under Development/);assert.match(notices[0].message,/temporarily unavailable/);assert.deepEqual(calls,[]);assert.equal(context.businessAccounts,null);
 }
});
test("unauthenticated session cannot open accounting workspace",async()=>{
 const {context,notices,calls}=setup(null);
 await vm.runInContext("showBusinessAccounts()",context);
 assert.deepEqual(notices,[]);assert.deepEqual(calls,[]);
});
test("customer receipt shortcut reaches the same development gate",async()=>{
 assert.match(source,/canManageAccounts\(apkProfile\)&&customer.customerPurpose!=="document-upload"/);assert.match(source,/showBusinessAccounts\(String\(customer._id\)\)/);
 const {context,notices,calls}=setup(users[0]);
 await vm.runInContext('showBusinessAccounts("0123456789abcdef01234567")',context);
 assert.match(notices[0].options.title,/Under Development/);assert.deepEqual(calls,[]);
});