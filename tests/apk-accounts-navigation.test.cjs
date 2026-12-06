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
 const context={user,$,apkProfile:user,apkTab:"home",apkShell:true,apkInit(){},refreshOfflineQueue(){},updateMainIdPolicyNotice(){},navSequence:0,ensureActiveSession:async()=>session,workspaceDialog:message=>calls.push(message),window:{scrollTo(){},NdcBusinessAccounts:{create:()=>{calls.push("create");return workspace;}}},businessAccounts:null,inventoryWorkspace:{hide:()=>calls.push("hide inventory")},request(){},downloadBlob(){},showWorkspace(){calls.push("home");}};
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
  assert.equal(tab.hidden,!user);
  assert.equal(tab.dataset.restricted,String(!!user&&user.isSubUser===true&&user.permissions?.accountsManagement!==true));
 }
});
test("authorized Sub ID opens shared Accounts section and selects tab; home hides it",async()=>{
 const {context,calls,$}=setup({isSubUser:true,permissions:{accountsManagement:true}});
 await vm.runInContext("showBusinessAccounts()",context);
 assert.deepEqual(calls,["create","hide inventory","show"]);
 assert.equal($("apkAccountsTab")["aria-current"],"page");
 assert.equal($("customerView").hidden,true);
 vm.runInContext('apkSelect("home")',context);
 assert.equal(calls.at(-1),"hide");
 assert.equal($("apkAccountsTab")["aria-current"],"false");
});
test("native Accounts denies unauthorized or unverifiable sessions without creating workspace",async()=>{
 for(const [user,session] of [[{isSubUser:true,permissions:{}},true],[null,false]]){
  const {context,calls}=setup(user,session);
  await vm.runInContext("showBusinessAccounts()",context);
  assert.equal(calls.includes("create"),false);
  if(session)assert.match(calls[0],/needs Accounts Management permission/);else assert.deepEqual(calls,[]);
 }
});
test("native logout clears the accounts workspace and hides its tab",()=>{
 const logout=slice("  function showLogin() {","  function showApp()");
 assert.match(logout,/businessAccounts\?\.hide\(\); businessAccounts\?\.root\.remove\(\); businessAccounts=null/);
 assert.match(logout,/\$\("apkAccountsTab"\)\.hidden=true/);
});


test("customer profile shortcut opens the shared Accounts workspace with the exact selected TR ID",async()=>{
 const {context,calls}=setup({isSubUser:true,permissions:{accountsManagement:true}});
 const id="0123456789abcdef01234567";await vm.runInContext(`showBusinessAccounts("${id}")`,context);
 assert.equal(calls.at(-1),"show:"+id);assert.match(source,/receipt.textContent="Record payment"/);assert.match(source,/showBusinessAccounts\(String\(customer._id\)\)/);
});
