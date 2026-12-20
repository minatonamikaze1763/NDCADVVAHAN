(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.VaultAccounting=api;})(typeof globalThis!=="undefined"?globalThis:this,function(){
"use strict";
const groups=["Assets","Liabilities","Equity","Income","Expenses"];
const fixed={
"Accounts Receivable":"Assets","Accounts Payable":"Liabilities","Funds Held on Behalf of Others":"Liabilities","GST Input Credit":"Assets","GST Output Payable":"Liabilities","Investor Capital":"Equity","Fixed Assets":"Assets","Accumulated Depreciation":"Assets","Depreciation":"Expenses","Retained Earnings":"Equity","Transfer Clearing":"Assets","Unclassified Historical":"Equity"};
const money=n=>Math.round(Number(n)*100), date=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const key=(group,name)=>JSON.stringify([group,name]);
const acct=(group,name)=>({group,name});
const line=(a,amount,side)=>({...a,debit:side==="D"?amount:0,credit:side==="C"?amount:0});
const pair=(debit,credit,amount)=>[line(debit,amount,"D"),line(credit,amount,"C")];
const validText=(v,n=200)=>typeof v==="string"&&v.trim().length>0&&v.length<=n;
// Amounts throughout the accounting book and closing allocations are integer paise.
function closingLines(kind,allocations,settledAmount){
 const received=allocations.reduce((n,a)=>n+a.amount,0), difference=received-settledAmount;
 const banks=allocations.map(a=>line(acct("Assets","Ledger: "+a.ledger),a.amount,kind==="receivable"?"D":"C"));
 if(kind==="receivable")return [...banks,...(difference<0?[line(acct("Expenses","Finance Shortfall"),-difference,"D")]:[]),line(acct("Assets","Accounts Receivable"),settledAmount,"C"),...(difference>0?[line(acct("Income","Finance Excess"),difference,"C")]:[])];
 return [line(acct("Liabilities","Accounts Payable"),settledAmount,"D"),...(difference>0?[line(acct("Expenses","Finance Excess"),difference,"D")]:[]),...banks,...(difference<0?[line(acct("Income","Finance Shortfall"),-difference,"C")]:[])];
}
function closingEntry(source,allocations,outstanding,close){
 const receivedAmount=allocations.reduce((n,a)=>n+a.amount,0);
 const settledAmount=close?outstanding:receivedAmount;
 const difference=receivedAmount-settledAmount;
 const lines=closingLines(source.kind,allocations,settledAmount);
 return {link:source.id,close,allocations,receivedAmount,settledAmount,difference,
  amount:lines.reduce((n,l)=>n+l.debit,0),lines,
  customerAccount:source.customerAccount||"",financeAccount:source.financeAccount||""};
}
const empty=()=>({version:1,journals:[],centres:[],years:[],reconciliations:[]});
function validateBook(book){
 if(!book||book.version!==1||!["journals","centres","years","reconciliations"].every(k=>Array.isArray(book[k])&&book[k].length<=5000))return false;
 const priorJournals=new Map(), reversed=new Set();
 const ids=new Set(), dues=new Map(), assets=new Map(), funds=new Map(), centres=new Set(), matches=new Set();
 for(const c of book.centres){if(!validText(c,80)||centres.has(c))return false;centres.add(c);}
 const years=new Set();for(const y of book.years){if(!Number.isInteger(y)||y<1900||y>2200||years.has(y))return false;years.add(y);}
 for(const j of book.journals){
 if(!j||!validText(j.id,100)||ids.has(j.id)||!date(j.date)||!validText(j.description,300)||!["journal","receivable","payable","settlement","finance-closing","gst-sale","gst-purchase","investor","asset","depreciation","funds-receipt","funds-return","reversal"].includes(j.kind)||!validText(j.author,100)||!Array.isArray(j.lines)||j.lines.length<2||j.lines.length>40||!validText(j.createdAt,40)||typeof j.party!=="string"||j.party.length>120||typeof j.reference!=="string"||j.reference.length>120||typeof j.centre!=="string"||(j.centre&&!centres.has(j.centre)))return false;
 if(!["customerAccount","financeAccount"].every(k=>j[k]===undefined||typeof j[k]==="string"&&j[k].length<=120)||!["upiId","utr","customReference"].every(k=>j[k]===undefined||typeof j[k]==="string"&&j[k].length<=120)||j.tags!==undefined&&(!Array.isArray(j.tags)||j.tags.length>12||j.tags.some(t=>typeof t!=="string"||!t.length||t.length>40))||j.attachments!==undefined&&(!Array.isArray(j.attachments)||j.attachments.length>3||j.attachments.some(p=>!p||!["Payment proof","Bill","Invoice"].includes(p.kind)||!validText(p.name,150)||typeof p.data!=="string"||p.data.length>180000||!/^data:(image\/(png|jpeg|webp)|application\/pdf);base64,[A-Za-z0-9+/]+={0,2}$/.test(p.data))))return false;
 if(j.proof!==undefined&&(!j.proof||!validText(j.proof.name,150)||typeof j.proof.data!=="string"||j.proof.data.length>180000||!/^data:(image\/(png|jpeg|webp)|application\/pdf);base64,[A-Za-z0-9+/]+={0,2}$/.test(j.proof.data)))return false;
 let d=0,c=0;for(const l of j.lines){if(!l||!groups.includes(l.group)||!validText(l.name,200)||!Number.isSafeInteger(l.debit)||!Number.isSafeInteger(l.credit)||l.debit<0||l.credit<0||Boolean(l.debit)===Boolean(l.credit)||Math.max(l.debit,l.credit)>1e12)return false;d+=l.debit;c+=l.credit;}
 if(d!==c||d<=0)return false;
 if(["receivable","payable","asset","settlement","depreciation"].includes(j.kind)&&(!Number.isSafeInteger(j.amount)||j.amount<=0||j.amount!==d))return false;
 if(j.kind==="receivable"||j.kind==="payable"){if(!validText(j.party,120)||!date(j.due)||j.due<j.date)return false;dues.set(j.id,{amount:j.amount,kind:j.kind,date:j.date,party:j.party,customerAccount:j.customerAccount||"",financeAccount:j.financeAccount||"",closed:false});}
 if(j.kind==="settlement"){const x=dues.get(j.link);if(!x||x.closed||j.date<x.date||j.amount>x.amount)return false;x.amount-=j.amount;}
 if(j.kind==="finance-closing"){
   const x=dues.get(j.link);
   if(!x||x.closed||j.date<x.date||j.party!==x.party||j.customerAccount!==x.customerAccount||j.financeAccount!==x.financeAccount)return false;
   if(typeof j.close!=="boolean"||!Array.isArray(j.allocations)||j.allocations.length<1||j.allocations.length>20)return false;
   if(j.allocations.some(a=>!a||!validText(a.ledger,80)||!Number.isSafeInteger(a.amount)||a.amount<=0||a.amount>1e12))return false;
   const received=j.allocations.reduce((n,a)=>n+a.amount,0);
   if(!Number.isSafeInteger(received)||received<=0||received>1e12||!Number.isSafeInteger(j.receivedAmount)||j.receivedAmount!==received)return false;
   if(!Number.isSafeInteger(j.settledAmount)||j.settledAmount<=0||j.settledAmount>x.amount)return false;
   if(j.close?j.settledAmount!==x.amount:j.settledAmount!==received)return false;
   if(!Number.isSafeInteger(j.difference)||j.difference!==received-j.settledAmount||!j.close&&j.difference!==0)return false;
   if(!Number.isSafeInteger(j.amount)||j.amount!==d)return false;
   const expected=closingLines(x.kind,j.allocations,j.settledAmount);
   if(expected.length!==j.lines.length||!expected.every((l,i)=>l.group===j.lines[i].group&&l.name===j.lines[i].name&&l.debit===j.lines[i].debit&&l.credit===j.lines[i].credit))return false;
   x.amount-=j.settledAmount;
   if(j.close)x.closed=true;
 }
 if(j.kind==="asset"){if(!validText(j.party,120)||!Number.isSafeInteger(j.life)||j.life<1||j.life>1200||!Number.isSafeInteger(j.salvage)||j.salvage<0||j.salvage>=j.amount)return false;assets.set(j.id,{left:j.amount-j.salvage,date:j.date});}
 if(j.kind==="depreciation"){const x=assets.get(j.link);if(!x||j.amount>x.left||j.date<x.date)return false;x.left-=j.amount;}
 if(j.kind==="funds-receipt"||j.kind==="funds-return"){
  if(!validText(j.party,120)||j.lines.length!==2)return false;
  const receipt=j.kind==="funds-receipt", liability=j.lines.find(l=>l.group==="Liabilities"&&l.name==="Funds Held on Behalf of Others"),bank=j.lines.find(l=>l.group==="Assets"&&l.name.startsWith("Ledger: "));
  if(!liability||!bank||(receipt?liability.credit!==d||bank.debit!==d:liability.debit!==d||bank.credit!==d))return false;
  const party=j.party.trim().toLowerCase(), balance=(funds.get(party)||0)+(receipt?d:-d);if(balance<0)return false;funds.set(party,balance);
 }
 if(j.kind==="reversal"){
  const original=priorJournals.get(j.link);
  if(!original||!["journal","investor","gst-sale","gst-purchase"].includes(original.kind)||reversed.has(j.link)||j.date<original.date||j.lines.length!==original.lines.length||!j.lines.every((l,i)=>l.group===original.lines[i].group&&l.name===original.lines[i].name&&l.debit===original.lines[i].credit&&l.credit===original.lines[i].debit))return false;
  reversed.add(j.link);
 }
 priorJournals.set(j.id,j);
 ids.add(j.id);
 }
 for(const r of book.reconciliations){if(!r||!validText(r.id,100)||matches.has(r.id)||!validText(r.ledger,100)||!date(r.date)||!Number.isSafeInteger(r.statement)||!Number.isSafeInteger(r.book)||!validText(r.reference,120))return false;matches.add(r.id);}
 return true;
}
function legacyPostings(data,masters){
 const categories=new Map(masters.flatMap(g=>g.accounts.map(n=>[n.toLowerCase(),g.name])));
 const result=[];let unclassified=0;
 for(const [ledger,entries] of Object.entries(data))for(const e of entries){
 const amount=money(e.amount);if(!Number.isSafeInteger(amount)||amount===0||!date(e.date)||!["income","expense"].includes(e.type))continue;
 const bank=acct("Assets","Ledger: "+ledger);
 let group=categories.get(String(e.account||"").toLowerCase()),name=e.account;
 if(e.transactionType==="linked-transaction"){group="Assets";name="Transfer Clearing";}
 else if(!groups.includes(group)){group="Equity";name="Unclassified Historical";unclassified++;}
 const other=acct(group,name), inflow=(e.type==="income")===(amount>0);
 result.push({id:e.transactionId||e.id,date:e.date,description:e.desc||"",kind:"legacy",centre:"",party:"",reference:"",lines:inflow?pair(bank,other,Math.abs(amount)):pair(other,bank,Math.abs(amount))});
 }
 return {journals:result,unclassified};
}
function totals(journals,from="",to="",centre=""){
 const map=new Map();for(const j of journals){if((from&&j.date<from)||(to&&j.date>to)||(centre&&j.centre!==centre))continue;for(const l of j.lines){const k=key(l.group,l.name);const row=map.get(k)||{group:l.group,name:l.name,debit:0,credit:0};row.debit+=l.debit;row.credit+=l.credit;map.set(k,row);}}
 return [...map.values()].sort((a,b)=>groups.indexOf(a.group)-groups.indexOf(b.group)||a.name.localeCompare(b.name));
}
return {groups,fixed,acct,line,pair,money,date,empty,validateBook,legacyPostings,totals,closingLines,closingEntry};
});
