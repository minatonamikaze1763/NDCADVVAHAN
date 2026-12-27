const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const source=fs.readFileSync(path.join(__dirname,"../upload/inventory-workspace.js"),"utf8");
const slice=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)+a.length));
const vehicle={id:"vehicle-1",status:"sold",customer:{id:"customer-1",name:"Test"},fields:{},chassisNumber:"TEST0000000000001"};
class Element {
  constructor(tag,text="",classes=""){this.tag=tag;this.textContent=text;this.children=[];this.dataset={};this.classes=new Set(classes.split(" ").filter(Boolean));this.classList={add:x=>this.classes.add(x),remove:x=>this.classes.delete(x),contains:x=>this.classes.has(x)};}
  append(...nodes){for(const child of nodes){if(child.parent)child.remove();child.parent=this;this.children.push(child);}}
  insertBefore(child,ref){if(child===ref)return;if(child.parent)child.remove();child.parent=this;const index=this.children.indexOf(ref);if(index<0)this.children.push(child);else this.children.splice(index,0,child);}
  remove(){if(this.parent)this.parent.children.splice(this.parent.children.indexOf(this),1);}
  replaceChildren(...nodes){this.children=[];this.append(...nodes);}
  querySelectorAll(){return [];}
  querySelector(selector){const name=selector.slice(1);for(const child of this.children){if(child.classes.has(name))return child;const found=child.querySelector(selector);if(found)return found;}return null;}
  setAttribute(){}
}
function makeContext(allowed=true){
 const calls=[],node=(tag,text,cls)=>new Element(tag,text,cls);
 const context={accessories:null,canReverseSale:allowed,canCreateGrn:false,canDeleteVehicles:false,canManageGrn:()=>false,branches:[],reportFiltersEnabled:()=>false,node,document:{body:node("body")},setInventoryActionIcon(button,type){button.textContent=type;},reverseSale:v=>calls.push(v.id),showHistory(){},window:{},API_BASE:"/api/upload-portal/inventory"};
 vm.createContext(context);
 vm.runInContext(slice("    function syncReverseSaleAction(docs,v){","    const branchLabel="),context);
 return {context,node,calls};
}
test("Inventory and Reports render permitted linked sale actions in paired order",()=>{
 for(const name of ["invRows","irRows"]){
   const {context,node,calls}=makeContext(),tbody=node("tbody");tbody.id=name;
   context.renderRows(tbody,{vehicles:[vehicle],limit:10},1);
   const docs=tbody.children[0].querySelector(".inv-document-cell"),actions=docs.querySelector(".inv-document-actions");
   assert.deepEqual(actions.children.filter(b=>["inv-document-challan","inv-document-invoice","inv-document-zip","inv-reverse-sale","inv-document-edit"].some(c=>b.classes.has(c))).map(b=>[...b.classes].find(c=>c.startsWith("inv-document-")&&c!=="inv-document-button")||"reverse"),["inv-document-challan","inv-document-invoice","inv-document-zip","reverse","inv-document-edit"]);
   actions.querySelector(".inv-reverse-sale").onclick();assert.deepEqual(calls,[vehicle.id]);
 }
});
test("Sold by column identifies the creator on both stock and report preview tables",()=>{
  for(const name of ["invRows","irRows"]){
    const {context,node}=makeContext(),tbody=node("tbody");tbody.id=name;
    const sold={...vehicle,soldBy:"sales.operator",ageDays:12};
    const available={...vehicle,id:"vehicle-2",status:"available",soldBy:""};
    context.renderRows(tbody,{vehicles:[sold,available],limit:10},1);
    const soldCell=tbody.children[0].children.find(cell=>cell.dataset.label==="Sold by");
    const availableCell=tbody.children[1].children.find(cell=>cell.dataset.label==="Sold by");
    assert.equal(soldCell?.textContent,"sales.operator");
    assert.equal(tbody.children[0].children.find(cell=>cell.dataset.label==="Age (days)")?.textContent,12);
    assert.equal(availableCell?.textContent,"");
  }
  assert.match(source,/<th>Customer name<\/th><th>Sold by<\/th>/);
});

test("permission denied, available stock or missing linked sale never exposes Reverse sale; cached rows respond to permission changes",()=>{
 const {context,node}=makeContext(false);const tbody=node("tbody");tbody.id="irRows";context.renderRows(tbody,{vehicles:[vehicle,{...vehicle,id:"stock",status:"available"},{...vehicle,id:"unlinked",customer:null}],limit:10},1);
 for(const row of tbody.children)assert.equal(row.querySelector(".inv-reverse-sale"),null);
 const docs=tbody.children[0].querySelector(".inv-document-cell");context.canReverseSale=true;context.syncReverseSaleAction(docs,vehicle);context.syncReverseSaleAction(docs,vehicle);assert.equal(docs.querySelector(".inv-document-actions").children.filter(b=>b.classes.has("inv-reverse-sale")).length,1);
 context.canReverseSale=false;context.syncReverseSaleAction(docs,vehicle);assert.equal(docs.querySelector(".inv-reverse-sale"),null);
 assert.match(source,/syncReverseSaleAction\(entry\.row\.querySelector\("\.inv-document-cell"\),entry\.vehicle\)/);
});
test("successful reversal reloads a generated active report, invalidates inactive cache and preserves stock refresh",async()=>{
 for(const mode of ["reports","inventory"]){
  const calls=[],context={root:{hidden:false,dataset:{mode}},generatedReportParams:new URLSearchParams(),reportPreviewCache:[{}],previewFetching:true,previewSeq:3,previewFilterSeq:5,transferPage:4,loadStock:async force=>calls.push(["stock",force]),loadTransfers:async force=>calls.push(["transfers",force]),loadPreview:async()=>calls.push(["report"])};
  vm.createContext(context);vm.runInContext(slice("    async function refreshAfterSaleReversal(){","    function reverseSale(v){"),context);
  await context.refreshAfterSaleReversal();assert.equal(context.transferPage,1);assert.deepEqual(calls.slice(0,2),[["stock",true],["transfers",true]]);
  if(mode==="reports")assert.deepEqual(calls[2],["report"]);else{assert.equal(context.reportPreviewCache,null);assert.equal(context.previewFetching,false);assert.equal(context.previewSeq,4);assert.equal(context.previewFilterSeq,6);}
 }
});
test("reversal retains existing permission, reason, POST endpoint and failure handling",()=>{
 const action=slice("    function reverseSale(v){","    function setStockPeriodDates(){");
 assert.match(action,/if\(!canReverseSale\|\|v\.status!=="sold"\|\|!v\.customer\?\.id\)return/);
 assert.match(action,/reason\.required=true;reason\.minLength=8/);
 assert.match(action,/encodeURIComponent\(v\.id\)\+"\/reverse-sale",\{method:"POST"/);
 assert.match(action,/await refreshAfterSaleReversal\(\)/);
 assert.match(action,/catch\(error\)\{toast\(error\.message\|\|"Reversal denied\."\)/);
});
test("empty report result is supported after reversing the last matching vehicle",()=>assert.match(source,/if\(!data\.vehicles\.length\)continue;\s*renderRows\(scratch/));
test("mobile action styles pair ZIP with Reverse sale independently of print permission",()=>{
 const css=fs.readFileSync(path.join(__dirname,"../upload/inventory-workspace.css"),"utf8");
 assert.match(css,/\.inv-document-actions:has\(>\.inv-reverse-sale\)>\.inv-document-zip\{grid-column:auto\}/);
 assert.doesNotMatch(css,/body:not\(\.ndc-deny-printDocuments\).*\.inv-document-actions:has\(>\.inv-reverse-sale\)/);
 assert.match(css,/body\.ndc-deny-printDocuments \.ndc-inventory \.inv-document-button:is\(\.inv-document-challan,\.inv-document-invoice\)\{display:none!important\}/);
 assert.match(css,/\.inv-document-actions>\.inv-customer-edit\{grid-column:1\/-1\}/);
 assert.match(css,/td\.inv-history-cell\{grid-column:1\/-1\}/);
});
test("history popup uses paired ZIP and Reverse sale, full-width Edit and an accessible small-width fallback",()=>{
 const css=fs.readFileSync(path.join(__dirname,"../upload/inventory-workspace.css"),"utf8");
 const history=css.slice(css.indexOf("/* Sold vehicle history actions in the Android WebView. */"),css.indexOf("/* The history dialog lives outside"));
 assert.match(history,/\.inv-history-action-buttons \{\s*display:grid;\s*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(history,/\.inv-history-action-buttons \.inv-document-zip \{\s*grid-column:1\/-1;/);
 assert.match(history,/\.inv-history-action-buttons:has\(>\.inv-reverse-sale\)>\.inv-document-zip \{\s*grid-column:auto;/);
 assert.match(history,/\.inv-history-action-buttons \.inv-reverse-sale \{\s*grid-column:auto;/);
 assert.match(history,/\.inv-history-action-buttons>\.inv-document-edit \{\s*grid-column:1\/-1;/);
 assert.match(history,/@media\(max-width:300px\)/);
 assert.match(history,/min-height:44px/);
 assert.match(history,/body\.ndc-deny-printDocuments \.inv-vehicle-history \.inv-history-action-buttons :is\(\.inv-document-challan,\.inv-document-invoice,\.inv-sale-print-action\)/);
});

test("stock register uses global table for complete-dataset column filters and pagination",()=>{
 assert.match(source,/data-ndc-date-filters="off"><table class="inv-table" data-export-name="Vehicle-Stock-Register"/);
 assert.match(source,/stockPager\.dataset\.ndcRetiredPager/);
 assert.match(source,/const data=\{vehicles:matches,total:matches\.length,limit:Math\.max\(1,matches\.length\)/);
 assert.match(source,/renderRows\(\$\("invRows"\),data,1\);window\.NdcTable\?\.refresh\?\.\(\)/);
});
test("individual transfer receipts and latest event actions are both exposed",()=>{
 assert.match(source,/printLatestTransferReceipt\(v\)/);
 assert.match(source,/filter\(e=>e\.type==="manual_transfer"&&e\.receiptNumber\)/);
 assert.match(source,/if\(type==="manual_transfer"\)\{\s*const print=node\("button","Print receipt"/);
 assert.match(source,/printTransferReceipt\(e,b\)/);
 assert.match(source,/printTransferReceipt\(events\[0\],id=>data\.branchNames/);
 assert.match(source,/print\.onclick=\(\)=>void printTransferReceipt\(e\);cell\.append\(print\)/);
});

test("transfer receipt prints all vehicle details and preserves receipt metadata and signatures",async()=>{
  const elements=[];
  const createElement=tag=>({tag,children:[],textContent:"",append(...children){this.children.push(...children);},replaceChildren(){this.children=[];}});
  const doc={body:createElement("body"),head:createElement("head"),createElement:tag=>{const el=createElement(tag);elements.push(el);return el;}};
  doc.body.classList={contains:()=>false};
  const popup={document:doc,focus(){},closed:false};
  const context={document:doc,window:{open:()=>popup},branchLabel:id=>id,request:async()=>({dealer:{name:"Test dealership"}}),dateTime:()=> "26 Dec 2026, 12:00",console};
  vm.createContext(context);
  vm.runInContext(slice("    async function printTransferReceipt(","    async function loadTransfers("),context);
  const e={receiptNumber:"TRF0000001",chassisNumber:"ABC12345678901234",actor:"operator",fromBranchId:"HO",toBranchId:"Branch",reason:"Stock movement",vehicleDetails:{engineNumber:"ENGINE-1",vehicleModel:"Jupiter",variant:"ZX",vehicleColor:"Blue",fuelType:"electric",manufacturingMonthYear:"12/2026"},vehicleDetailsSource:"snapshot"};
  await context.printTransferReceipt(e);
  for(const text of ["TRF0000001","26 Dec 2026, 12:00","ABC12345678901234","ENGINE-1","Jupiter","ZX","Blue","Electric (EV)","12/2026","operator","HO","Branch","Stock movement","Dispatch signature","Receiving signature"])assert.ok(elements.some(el=>el.textContent===text),text);
  elements.length=0;
  await context.printTransferReceipt({...e,vehicleDetails:null,vehicleDetailsSource:"unavailable"});
  assert.ok(elements.some(el=>el.textContent==="Vehicle details unavailable for this receipt."));
  assert.ok(elements.some(el=>el.textContent==="ABC12345678901234"));
  assert.ok(elements.some(el=>el.textContent==="—"));
});
