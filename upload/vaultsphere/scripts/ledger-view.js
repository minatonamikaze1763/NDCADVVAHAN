/* Read-only, single-source ledger projection for posted accounting journal cash/bank lines.
 * Never writes derived rows to legacy ledger arrays or NDC Cloud. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  else root.VaultLedgerView=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
"use strict";
const pref="Ledger: ";
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
let lastSettings=null, lastProjection=null;
function postings(settings){
  if(settings===lastSettings&&lastProjection)return lastProjection;
  const byLedger=new Map();
  let book;
  try{book=JSON.parse(settings||"{}").accountingBook?.value;}catch{book=null;}
  if(book&&Array.isArray(book.journals)){
    const journals=new Map(book.journals.filter(j=>j&&typeof j.id==="string").map(j=>[j.id,j]));
    const seen=new Set();
    for(const journal of book.journals){
      if(!journal||typeof journal.id!=="string"||!Array.isArray(journal.lines)||typeof journal.date!=="string")continue;
      journal.lines.forEach((line,index)=>{
        if(!line||line.group!=="Assets"||typeof line.name!=="string"||!line.name.startsWith(pref))return;
        const name=line.name.slice(pref.length),debit=line.debit,credit=line.credit;
        if(!name||!Number.isSafeInteger(debit)||!Number.isSafeInteger(credit)||debit<0||credit<0||((debit>0)===(credit>0)))return;
        const key=JSON.stringify([journal.id,index,name]);
        if(seen.has(key))return;
        seen.add(key);
        const type=debit>0?"income":"expense",amount=(debit||credit)/100;
        const source=journals.get(journal.link);
        const counter=journal.financeAccount||source?.financeAccount||
          journal.customerAccount||source?.customerAccount||
          journal.lines.find(l=>l!==line&&l.group&&l.name&&!(l.group==="Assets"&&l.name.startsWith(pref))&&
            (type==="income"?l.credit>0:l.debit>0))?.name||
          (journal.kind==="reversal"?"Accounting reversal":"Accounting "+journal.kind);
        const row={
          id:"accounting:"+journal.id+":"+index,accountingSource:true,
          accountingJournalId:journal.id,accountingLine:index,
          accountingKind:journal.kind||"journal",
          accountingRef:"ACC:"+journal.id+":"+(index+1),
          date:journal.date,desc:journal.description||"Accounting voucher",
          account:counter,amount,type,branch:journal.centre||source?.centre||"HO",
          utr:journal.utr||"",upiId:journal.upiId||"",customReference:journal.customReference||journal.reference||"",
          entryByUser:journal.author||"",tags:Array.isArray(journal.tags)?journal.tags:[],
          financeAccount:journal.financeAccount||source?.financeAccount||"",
          customerAccount:journal.customerAccount||source?.customerAccount||""
        };
        if(!byLedger.has(name))byLedger.set(name,[]);
        byLedger.get(name).push(row);
      });
    }
  }
  lastSettings=settings;lastProjection=byLedger;
  return byLedger;
}
function legacyMatch(a,b){
  // Explicit cross-source reference or exact bank UTR, amount and direction;
  // posting dates may differ across cashbook and bank statement. Never match descriptions.
  if(a.accountingJournalId===b.accountingJournalId&&a.accountingLine===b.accountingLine&&a.accountingJournalId)return true;
  const utr=String(a.utr||"").trim().toLowerCase();
  return !!utr&&utr===String(b.utr||"").trim().toLowerCase()&&
    a.type===b.type&&Math.round(Number(a.amount)*100)===Math.round(b.amount*100);
}
function merge(name,legacy,settings){
  const stored=Array.isArray(legacy)?legacy:[];
  const projected=postings(settings).get(name)||[];
  if(!projected.length)return stored.slice();
  const claimed=new Set();
  // Dedupe one-for-one, so multiple genuine allocations of the same amount are retained.
  const result=stored.slice();
  for(const p of projected){
    let match=-1;
    for(let i=0;i<stored.length;i++){
      if(!claimed.has(i)&&legacyMatch(stored[i],p)){match=i;break;}
    }
    if(match!==-1){claimed.add(match);continue;}
    result.push({...p});
  }
  return result;
}
function forLedger(name,storage){
  const names=JSON.parse(storage.getItem("ledgers")||"[]");
  if(!Array.isArray(names)||!names.includes(name))return [];
  return merge(name,JSON.parse(storage.getItem(name)||"[]"),storage.getItem("vaultSettings"));
}
function all(storage){
  const names=JSON.parse(storage.getItem("ledgers")||"[]");
  return new Map((Array.isArray(names)?names:[]).map(name=>[name,forLedger(name,storage)]));
}
return {merge,forLedger,all,postings};
});