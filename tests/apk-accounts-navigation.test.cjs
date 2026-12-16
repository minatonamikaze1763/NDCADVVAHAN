const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const source=fs.readFileSync(require("node:path").join(__dirname,"../Apk/app/src/main/assets/experimental-upload.js"),"utf8");
const slice=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)+a.length));
const permission=source.match(/const canManageAccounts = [^;]+;/)[0];
const visibility=slice('    const accountsTab = $("apkAccountsTab");','    updateMainIdPolicyNotice(user);');
const select=slice("  function apkSelect(tab) {","  let navSequence = 0;");
const open=slice("  async function showBusinessAccounts(customerId){","  function apkShowAccount(){");
function setup(user,session=true){
 const nodes=new Map(),calls=[];
 const $=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,dataset:{},setAttribute(k,v){this[k]=v;},removeAttribute(k){delete this[k];},closest:sel=>$("closest:"+sel),querySelector:sel=>$("query:"+sel)});return nodes.get(id);};
 $("apkAccountsTab").hidden=true;
 const workspace={show:async(id)=>calls.push(id?"show:"+id:"show"),hide:()=>calls.push("hide")};
 const context={user,$,apkProfile:user,apkTab:"home",apkShell:true,apkInit(){},refreshOfflineQueue(){},updateMainIdPolicyNotice(){},navSequence:0,ensureActiveSession:async()=>session,workspaceDialog:(message,options)=>calls.push({message,options}),window:{scrollTo(){},location:{assign:url=>calls.push("redirect:"+url)},NdcBusinessAccounts:{create:()=>{calls.push("create");return workspace;}}},businessAccounts:null,inventoryWorkspace:{hide:()=>calls.push("hide inventory")},request(){},downloadBlob(){},showWorkspace(){calls.push("home");}};
 vm.createContext(context);
 vm.runInContext(permission+"\n"+visibility+"\n"+select+"\n"+open,context);
 return {$,calls,context};
}
test("actual native APK bundle contains a wired Accounts navigation button and permission label",()=>{
 assert.match(source,/<button id="apkAccountsTab" type="button" hidden>.*?Accounts<\/button>/);
 assert.match(source,/\$\("apkAccountsTab"\)\.onclick=.*showBusinessAccounts/);
 assert.match(source,/accountsManagement:"Accounts Management"/);
 assert.match(source,/\["grnManagement","cancelSale","deleteVehicles","accountsManagement"\]\.includes\(key\)/);
});
test("native Accounts navigation respects authentication and explicit Sub ID permissions",()=>{
 for(const user of [{isSubUser:false},{isSubUser:true,permissions:{accountsManagement:true}},{isSubUser:true,permissions:{}},null]){
  const {$}=setup(user),tab=$("apkAccountsTab");
  assert.equal(tab.hidden,!user||!(!user.isSubUser||user.permissions?.accountsManagement===true));
  assert.equal(tab.dataset.restricted,String(!!user&&user.isSubUser===true&&user.permissions?.accountsManagement!==true));
 }
});
test("Accounts button redirects authorized users to VaultSphere",async()=>{
 for(const user of [{isSubUser:false},{isSubUser:true,permissions:{accountsManagement:true}}]){
  const {context,calls,$}=setup(user);
  await vm.runInContext("showBusinessAccounts()",context);
  assert.deepEqual(calls,["redirect:https://vaultsphere.nextdimensioncustoms.in/"]);
  assert.equal(context.apkTab,"home");assert.equal($("customerView").hidden,false);
 }
});
test("unauthorized and unauthenticated users cannot open VaultSphere",async()=>{
 for(const user of [{isSubUser:true,permissions:{}},null]){
  const {context,calls}=setup(user,false);
  await vm.runInContext("showBusinessAccounts()",context);assert.deepEqual(calls,[]);
 }
});
test("native logout clears the accounts workspace and hides its tab",()=>{
 const logout=slice("  function showLogin() {","  function showApp()");
 assert.match(logout,/businessAccounts\?\.hide\(\); businessAccounts\?\.root\.remove\(\); businessAccounts=null/);
 assert.match(logout,/\$\("apkAccountsTab"\)\.hidden=true/);
});


test("customer profile shortcut reaches the same development notice",async()=>{
 const {context,calls}=setup({isSubUser:true,permissions:{accountsManagement:true}});
 const id="0123456789abcdef01234567";await vm.runInContext(`showBusinessAccounts("${id}")`,context);
 assert.equal(calls.length,1);assert.match(calls[0].options.title,/VaultSphere/);assert.equal(context.businessAccounts,null);assert.match(source,/receipt.textContent="Record payment"/);assert.match(source,/showBusinessAccounts\(String\(customer._id\)\)/);
});
