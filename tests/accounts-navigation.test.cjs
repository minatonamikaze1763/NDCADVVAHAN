const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const source=fs.readFileSync(require("node:path").join(__dirname,"../upload/upload.js"),"utf8");
const permission=source.match(/const canManageAccounts = [^;]+;/)[0];
const visibility=source.slice(source.indexOf('for (const id of ["apkAccountsTab","desktopAccountsTab"])'),source.indexOf('    if (!canManageAccounts(user) && apkTab==="accounts")'));
const open=source.slice(source.indexOf("  async function showBusinessAccounts(customerId){"),source.indexOf("  function apkShowAccount(){"));
function setup(user,session=true){
 const tabs=Object.fromEntries(["apkAccountsTab","desktopAccountsTab"].map(id=>[id,{hidden:true,dataset:{},setAttribute(k,v){this[k]=v;}}]));
 const calls=[];
 const context={user,$:id=>tabs[id],apkProfile:user,navSequence:0,ensureActiveSession:async()=>session,workspaceDialog:(message)=>calls.push(message),window:{NdcBusinessAccounts:{create:()=>{calls.push("workspace");return{show:async()=>{}};}}},businessAccounts:null,request(){},downloadBlob(){}};
 vm.createContext(context);
 vm.runInContext(permission+"\n"+visibility+"\n"+open,context);
 return {tabs,calls,context};
}
test("both nav tabs are visible for authenticated users, with restricted label for unprivileged sub IDs",()=>{
 for(const user of [{isSubUser:false},{isSubUser:true,permissions:{accountsManagement:true}},{isSubUser:true,permissions:{}},null]){
 const {tabs}=setup(user);
 for(const tab of Object.values(tabs)){assert.equal(tab.hidden,!user);assert.equal(tab.dataset.restricted,String(!!user&&user.isSubUser===true&&user.permissions?.accountsManagement!==true));}
 }
});
test("restricted Sub ID gets an explanation without creating or requesting accounting workspace",async()=>{
 const {context,calls}=setup({isSubUser:true,permissions:{}});
 await vm.runInContext("showBusinessAccounts()",context);
 assert.equal(calls.length,1);assert.match(calls[0],/needs Accounts Management permission/);
});
test("unauthenticated session cannot open accounting workspace",async()=>{
 const {context,calls}=setup(null,false);
 await vm.runInContext("showBusinessAccounts()",context);
 assert.deepEqual(calls,[]);
});


test("desktop customer profile has a permission-gated exact-customer receipt shortcut",()=>{
 assert.match(source,/canManageAccounts\(apkProfile\)&&customer.customerPurpose!=="document-upload"/);assert.match(source,/showBusinessAccounts\(String\(customer._id\)\)/);assert.match(source,/businessAccounts.show\(customerId\)/);
});
