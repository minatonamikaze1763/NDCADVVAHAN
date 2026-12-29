const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../customer-panel.js'),'utf8');
test('Cloud tab shows only monthly limit and usage, including zero',()=>{
 const ctx={};vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('  function limitedCloudUsageView('),source.indexOf('  function renderDashboard(')),ctx);
 for(const count of [0,37,400]){const html=ctx.limitedCloudUsageView({cloudAddon:{usage:{recordsCreated:count,recordsStored:9999}}});assert.equal((html.match(/ndc-detail-line/g)||[]).length,2);assert(html.includes('400'));assert(html.includes('>'+count+'</b>'));assert(!html.includes('9999'));assert(!html.includes('button'));}
});
test('limited sidebar and old DealerSphere links route to Cloud without changing ERP',()=>{
 const html=fs.readFileSync(require.resolve('../customer-panel.html'),'utf8');assert.match(html,/id="ndcLimitedCloudNav" data-section="cloud" hidden/);assert.match(source,/cloudNav.hidden = data.workspace\?\.limited===true/);assert.match(source,/if\(data.workspace\?\.limited&&activeSection==="cloud-storage"\)activeSection="cloud"/);
});
test('custom limited Cloud shows the actual allowance and pre-GST monthly price',()=>{
 const ctx={};vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('  function limitedCloudUsageView('),source.indexOf('  function renderDashboard(')),ctx);
 const html=ctx.limitedCloudUsageView({cloudAddon:{monthlyRecordLimit:500,customPlan:{recordLimit:500,pricePaise:150025},usage:{recordsCreated:27}}});
 assert.match(html,/>500<\/b>/);assert.match(html,/>27<\/b>/);assert.match(html,/1,500\.25/);assert.match(html,/before GST/);assert.doesNotMatch(html,/>400<\/b>/);
});
