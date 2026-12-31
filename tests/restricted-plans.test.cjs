"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const source=fs.readFileSync(require.resolve("../customer-panel.js"),"utf8");
const publicPlan={id:"basic",name:"Basic",monthlyPrice:600,status:"active"};
const privatePlan={id:"dealer-special",name:"Dealer special",monthlyPrice:1200,status:"active",visibility:"restricted"};
function context(){
 let token="account-a",response={plans:[publicPlan,privatePlan]},fail=false;
 const ctx={accountPlans:[],RENEWAL_PRICES:{},TOKEN_KEY:"token",redirecting:false,logoutInProgress:false,sessionStorage:{getItem:()=>token},
  api:async path=>{assert.equal(path,"/api/panel/payments/plans");if(fail)throw Error("Unavailable");return response;},
  NDCPlans:{ready:Promise.resolve(),visible:[publicPlan,privatePlan]}};
 vm.createContext(ctx);
 vm.runInContext(source.slice(source.indexOf("  async function loadAccountPlans()"),source.indexOf("  async function loadDashboard()"))+
  source.slice(source.indexOf("  function availablePlans("),source.indexOf("  function normalizeCloudPlan("))+
  source.slice(source.indexOf("  function currentPlanId("),source.indexOf("  function renewalCard(")),ctx);
 return {ctx,setResponse:value=>response=value,setFail:value=>fail=value,setToken:value=>token=value};
}
test("customer-specific catalog includes the assigned offer and uses its exact plan ID and price",async()=>{
 const {ctx,setResponse}=context();await ctx.loadAccountPlans();
 assert.equal(ctx.availablePlans({}).some(p=>p.id===privatePlan.id),true);
 assert.equal(ctx.currentPlanId({plan:{id:privatePlan.id,name:"Dealer special"}}),privatePlan.id);
 assert.equal(ctx.RENEWAL_PRICES[privatePlan.id],1200);
 setResponse({plans:[publicPlan]});await ctx.loadAccountPlans();
 assert.equal(ctx.availablePlans({}).some(p=>p.id===privatePlan.id),false);assert.equal(ctx.RENEWAL_PRICES[privatePlan.id],undefined);
});
test("fallback is public-only even when a stale catalog includes a private plan",async()=>{
 const {ctx,setFail}=context();await ctx.loadAccountPlans();setFail(true);await ctx.loadAccountPlans();
 assert.equal(ctx.availablePlans({}).some(p=>p.id===privatePlan.id),false);assert.equal(ctx.RENEWAL_PRICES[privatePlan.id],undefined);
});
test("session changes while loading cannot retain another account's private catalog",async()=>{
 const {ctx,setToken}=context();let resolve;ctx.api=()=>new Promise(r=>{resolve=r;});
 const pending=ctx.loadAccountPlans();setToken("account-b");resolve({plans:[privatePlan]});await assert.rejects(pending,/session has changed/);
 assert.equal(ctx.accountPlans.length,0);assert.equal(ctx.RENEWAL_PRICES[privatePlan.id],undefined);
});
