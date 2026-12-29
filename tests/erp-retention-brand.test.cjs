const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const read=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");
test("ERP portal marks product identity and explains retention",()=>{
 const portal=read("customer-panel.js");
 assert.match(read("customer-panel.html"),/id="ndcPortalProductName"/);
 assert.match(portal,/portalProductName.textContent = erpBilling \? "DEALERSPHERE ERP" : "VAHAN NDC TOOL"/);
 assert.match(portal,/account.erpDocumentRetention === true/);
 assert.match(read("index.html"),/No automatic 30-day deletion, including when ERP access expires/);
 assert.match(read("privacy-policy.html"),/ERP documents \(paid or demo\) are not automatically deleted after 30 days/);
 assert.match(read("upload/upload.js"),/saved.retentionPolicy !== "erp-no-auto-expiry"/);
});
