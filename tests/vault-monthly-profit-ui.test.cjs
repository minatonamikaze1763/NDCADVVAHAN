"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");const path=require("node:path");
const root=path.resolve(__dirname,"../upload/vaultsphere");
const chart=require("../upload/vaultsphere/scripts/profit-monthly.js");
const file=p=>fs.readFileSync(path.join(root,p),"utf8");
test("FY rolls over in April",()=>{
 assert.equal(chart.currentFY("2027-01-01"),2026);
 assert.equal(chart.currentFY("2027-03-31"),2026);
 assert.equal(chart.currentFY("2027-04-01"),2027);
});
test("chart validates signed monthly amounts and net profit equality",()=>{
 assert.equal(chart.isValid([{month:"2026-04",income:120000,expenses:55000,netProfit:65000}]),true);
 assert.equal(chart.isValid([{month:"2026-05",income:0,expenses:12000,netProfit:-12000}]),true);
 assert.equal(chart.isValid([{month:"2026-04",income:120000,expenses:55000,netProfit:999}]),false);
 assert.equal(chart.isValid([{month:"2026-99",income:0,expenses:0,netProfit:0}]),false);
});
test("profit chart selector, bar chart and monthly table are mounted before workspace",()=>{
 const html=file("Routes/accounting.html"),workspace=file("scripts/accounting-workspace.js");
 assert.match(html,/id="profitChartFY"/);assert.match(html,/id="profitMonthlyChart"/);
 assert.match(html,/id="profitMonthlyTable"/);assert.match(html,/scripts\/profit-monthly\.js/);
 assert.ok(html.indexOf("profit-monthly.js")<html.indexOf("accounting-workspace.js"));
 assert.match(workspace,/chartFY:String\(monthlyChart.year\(\)\)/);
 assert.match(workspace,/monthlyProfitLoss/);
});

test("monthly statement is below the FY chart and reuses existing P&L cards and accounts",()=>{
 const html=file("Routes/accounting.html"),workspace=file("scripts/accounting-workspace.js");
 assert.ok(html.indexOf('id="profitChartMonth"')>html.indexOf('id="profitMonthlyTable"'));
 assert.ok(html.indexOf('id="profitMonthDetailAccounts"')>html.indexOf('id="reportSection"'));
 assert.match(html,/id="profitMonthDetailSummary"/);
 assert.match(workspace,/profitMonthDetailSummary"\)\.innerHTML=metricCards\(report\.summaryMetrics\|\|\[\]\)/);
 assert.match(workspace,/VaultCloud\.fetchReport\("profit",\{\.\.\.dates,centre,query:""\}/);
 assert.match(workspace,/showMonthOptions\(cached\.monthlyProfitLoss\|\|\[\]\)/);
 assert.match(workspace,/cancelMonthDetail\(\)/);
});
test("selected month dates include leap years and correct month end",()=>{
 assert.deepEqual(chart.monthRange("2026-04"),{from:"2026-04-01",to:"2026-04-30"});
 assert.deepEqual(chart.monthRange("2027-01"),{from:"2027-01-01",to:"2027-01-31"});
 assert.deepEqual(chart.monthRange("2024-02"),{from:"2024-02-01",to:"2024-02-29"});
 assert.deepEqual(chart.monthRange("2027-02"),{from:"2027-02-01",to:"2027-02-28"});
 assert.throws(()=>chart.monthRange("2027-13"));
});
test("main P&L cache uses the selected chart financial year on fetch and render",()=>{
 const workspace=file("scripts/accounting-workspace.js");
 assert.equal(workspace.split('const cacheKey=reportKey(module,from,to,centre,query)+(module==="profit"&&monthlyChart?"|chartFY:"+monthlyChart.year():"");').length-1,2);
});

test("monthly visibility does not depend on chart initialization and canvas fallback exists",()=>{const w=file("scripts/accounting-workspace.js"),c=file("scripts/profit-monthly.js");assert.ok(w.includes('$("profitMonthlySection").hidden=module!=="profit"'));assert.ok(c.includes("drawCanvas(canvas,rows)"));});
