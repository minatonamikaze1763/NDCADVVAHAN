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
