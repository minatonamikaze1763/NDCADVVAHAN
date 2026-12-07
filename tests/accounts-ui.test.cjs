const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const read=name=>fs.readFileSync(path.join(__dirname,"../upload",name),"utf8");
test("desktop Accounts tab uses the same themed navigation rules and a visible ledger icon",()=>{
 const source=read("upload.js"),css=read("vehicle-report-ui.css");
 const start=source.indexOf('  if (!apkShell) {\n    const desktopInventoryTab'),end=source.indexOf("  function apkInit()",start);
 assert.ok(start>=0&&end>start);
 const buttons=[];
 function button(){return {cloneNode(){return Object.assign(button(),this);},after(node){buttons.push(node);}};}
 const setting={before(...nodes){buttons.push(...nodes);}};
 const calls=[];
 vm.runInNewContext(source.slice(start,end),{apkShell:false,document:{createElement:()=>button()},$:()=>setting,showBusinessAccounts:()=>calls.push("accounts")});
 const tab=buttons.find(b=>b.id==="desktopAccountsTab");
 assert.equal(tab.className,"quiet");assert.equal(tab.type,"button");assert.equal(tab.hidden,true);
 assert.match(tab.innerHTML,/<svg[^>]*stroke="currentColor"[^>]*aria-hidden="true"/);
 assert.match(tab.innerHTML,/<rect[^>]*\/>.*<\/svg>Accounts$/);
 tab.onclick();assert.deepEqual(calls,["accounts"]);
 const navRules=css.split("\n").filter(l=>l.includes("header.topbar nav.topbar-actions button:is(")&&l.includes("#desktopReportsTab"));
 assert.equal(navRules.length,6);assert.ok(navRules.every(rule=>rule.includes("#desktopAccountsTab")));
});
test("general entry Save button uses reserved grid row, contrast and responsive width without changing submission",()=>{
 const source=read("business-accounts.js"),css=read("business-accounts.css");
 const simple=source.slice(source.indexOf(" function simpleEntry()"),source.indexOf(" function mastersPanel("));
 assert.match(simple,/el\("form",null,"ba-form ba-simple-entry"\)/);
 assert.match(simple,/el\("button","Save entry","primary ba-save-entry"\);post.type="submit";panel.append\(post\)/);
 assert.match(simple,/panel.onsubmit=e=>\{e.preventDefault\(\)/);
 assert.match(simple,/void postSimple\(\{requestId:id,[\s\S]*?\},post\)/);
 assert.match(css,/\.ba-simple-entry > \.ba-save-entry\{[^}]*grid-column:1\/-1;justify-self:end/);
 assert.match(css,/\.ba-simple-entry > \.ba-save-entry\{[^}]*min-height:44px[^}]*color:#17130a!important/);
 assert.match(css,/@media\(max-width:680px\)\{#ndcBusinessAccounts \.ba-simple-entry > \.ba-save-entry\{justify-self:stretch;width:100%;min-width:0/);
});
