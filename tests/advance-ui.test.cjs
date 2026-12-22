"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const source=fs.readFileSync(path.join(__dirname,"../upload/dealer-sales.js"),"utf8");
test("Accounts navigation keeps five dedicated Cloud tabs in the approved order",()=>{
 const start=source.indexOf('accountsView?[["pending","Pending Settlements"]');
 assert(start>=0);
 const section=source.slice(start,start+360);
 const names=["Pending Settlements","Entries","Finance Disbursement Pendings","Completed Reports","Ledger Reports"];
 let previous=-1;
 for(const name of names){const at=section.indexOf(name);assert(at>previous,"Missing or out-of-order: "+name);previous=at;}
});
test("Entries are native Cloud components with receipt and advance actions",()=>{
 for(const token of ['async function entriesView(host,seq)','"/entries/advances?"','"Add entry"','"Print receipt"','"Apply advance"','"Refund"','"Existing Advance Booking Receipts"']){
  assert(source.includes(token),"Missing "+token);
 }
 assert.match(source,/advanceSelections/);
 assert.match(source,/advanceAllocations/);
 assert.match(source,/booking receipt/i);
 assert.doesNotMatch(source,/window\.location\s*=\s*["']https:\/\/vaultsphere/i);
});
test("Cloud Entries never renders a second navbar or embedded VaultSphere iframe",()=>{
 const functionText=source.slice(source.indexOf('async function entriesView(host,seq)'),source.indexOf('async function docketList(mode,seq)'));
 assert(functionText);
 assert.doesNotMatch(functionText,/createElement\(["']iframe|document\.createElement\(["']iframe|vaultsphere\.nextdimensioncustoms\.in/i);
 assert.match(functionText,/const canvas=document\.createElement\("canvas"\)/);
 assert.match(functionText,/Cashier signature/);
 assert.match(functionText,/Customer signature/);
});

test("Entries users can audit, safely edit metadata, and reverse without a second receipt",()=>{
 for(const token of ['"Audit history"','"Edit notes"','"Reverse transaction"','"/entries/"+entry._id+"/reverse"','pendingEntryRequestId']){
  assert(source.includes(token),"Missing Entries action "+token);
 }
});
test("Global Table download selector offers CSV Excel and PDF",()=>{
 const table=fs.readFileSync(path.join(__dirname,"../upload/global-table.js"),"utf8");
 for(const token of ['["csv","CSV"]','["xlsx","Excel"]','["pdf","PDF"]','window.XLSX','window.jspdf?.jsPDF']){
  assert(table.includes(token),"Missing download function "+token);
 }
 assert(!table.includes('const exportButton=button("Export CSV"'));
});

test("Entries account selector matches the complete accounting master, including nested dealer accounts",()=>{
 const entries=source.slice(source.indexOf('async function entriesView(host,seq)'),source.indexOf('async function docketList(mode,seq)'));
 const shared=fs.readFileSync(path.join(__dirname,"../upload/business-accounts.js"),"utf8");
 const standard=JSON.parse(shared.match(/const STANDARD = (\\{[^\\n]+\\});/)[1]);
 const listed=JSON.parse(entries.match(/standardAccounts=(\\{[^\\n]+\\})/)[1]);
 assert.deepEqual(listed,standard,"Entries and Masters must use the same built-in accounts");
 assert.match(entries,/folderIndex=new Map/);
 assert.match(entries,/masterPath=/);
 assert.match(entries,/r\.type!=="ledger"/);
 assert.match(entries,/!r\.voidedAt/);
 assert.match(entries,/el\("optgroup"\)/);
 assert.match(entries,/accountSearch\.oninput=renderAccounts/);
 assert.match(entries,/accountSearch\.value\.trim\(\)\.toLowerCase\(\)\.split\(\/\\s\+\//);
 assert.match(entries,/account\.replaceChildren\(new Option\("Advance Booking","Advance Booking"\)\)/);
});
