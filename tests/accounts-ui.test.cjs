const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const read=name=>fs.readFileSync(path.join(__dirname,"../upload",name),"utf8");
test("desktop Accounts tab is fully retired while Inventory and Reports remain",()=>{
 const src=read("upload.js");
 assert.doesNotMatch(src,/desktopAccountsTab|showBusinessAccounts/);
 assert.match(src,/desktopInventoryTab/);
 assert.match(src,/desktopReportsTab/);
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
