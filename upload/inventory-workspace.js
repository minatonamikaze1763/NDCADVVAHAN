"use strict";
(() => {
  const $ = id => document.getElementById(id);
  const API_BASE = "/api/upload-portal/inventory";
  const escapeCsv = x => '"' + String(x == null ? "" : x).replace(/"/g, '""') + '"';
  const normalizeKey = x => String(x || "").normalize("NFKC").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const input = (type, id, placeholder = "") => {
    const el = document.createElement("input"); el.type = type; el.id = id;
    el.placeholder = placeholder; el.autocomplete = "off"; return el;
  };
  const reportFiltersEnabled = () => document.body.classList.contains("ndc-apk-shell") || window.matchMedia("(min-width:1100px) and (hover: hover) and (pointer: fine)").matches;
  const node = (tag, text, className) => {
    const el = document.createElement(tag);
    if (text !== undefined && text !== null) el.textContent = String(text);
    if (className) el.className = className;
    return el;
  };
  const inventoryActionIcons = {
    edit: '<svg class="inv-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg>',
    delete: '<svg class="inv-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg>',
    reverse: '<svg class="inv-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7v5h5"/><path d="M4.6 15a8 8 0 1 0 1-8L3 12"/></svg>',
    history: '<svg class="inv-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>',
    transferPrint: '<svg class="inv-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5h-2"/><path d="M6 14h12v7H6zM17 12h1"/></svg>'
  };
  function setInventoryActionIcon(button, type) {
    const labels = {edit:"Edit vehicle", delete:"Delete vehicle", reverse:"Reverse sale", history:"View history", transferPrint:"Print latest transfer receipt"};
    const label = labels[type];
    if (!label || !inventoryActionIcons[type]) return;
    button.innerHTML = inventoryActionIcons[type] + "<span>" + label + "</span>";
    button.setAttribute("aria-label", label);
    button.title = label;
  }

  function parseCsv(source) {
    const result = []; let row = [], field = "", quoted = false;
    const text = String(source).replace(/^\uFEFF/, "");
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (quoted) {
        if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (char === '"') quoted = false;
        else field += char;
      } else if (char === '"' && field === "") quoted = true;
      else if (char === ",") { row.push(field); field = ""; }
      else if (char === "\n" || char === "\r") {
        if (char === "\r" && text[i + 1] === "\n") i++;
        row.push(field); if (row.some(v => v.trim())) result.push(row);
        row = []; field = "";
      } else field += char;
    }
    if (quoted) throw new Error("CSV contains an unclosed quoted field.");
    row.push(field); if (row.some(v => v.trim())) result.push(row);
    return result;
  }
  function create({ request, canManageGrn = () => false, canManageAccessories = () => false, withLoadingBarrier }) {
    const root = node("section", null, "ndc-inventory");
    root.id = "ndcInventoryView"; root.hidden = true;
    root.innerHTML = '<header class="inv-heading"><div><p class="eyebrow">DEALERSHIP VEHICLE STOCK</p><h1>Inventory</h1><p class="muted">Goods Receipt Notes, branches and live available stock.</p></div><button id="invReload" type="button" class="secondary">Refresh stock</button></header><div class="inv-stats"><div class="inv-stat-available"><small>Available vehicles</small><strong id="invAvailable">—</strong></div><div class="inv-stat-sold"><small>Sold vehicles</small><strong id="invSold">—</strong></div></div><section class="inv-panel inv-grn-panel"><div class="inv-section-title"><h2>Goods Receipt Note (GRN)</h2><p class="muted">Complete all required vehicle details. Invoice amount and ex-showroom price are optional.</p></div><div class="inv-branch-bar"><label>Receiving branch<select id="invBranch"></select></label><button id="invAddBranch" type="button" class="secondary">+ New branch</button></div><div class="inv-switch"><button id="invManualTab" type="button" aria-pressed="true">+ Manual GRN</button><button id="invCsvTab" type="button" aria-pressed="false">Import CSV</button></div><form id="invManualForm"><div id="invManualRequired" class="inv-fields"></div><details class="inv-optional"><summary>Pricing details (optional)</summary><div id="invManualOptional" class="inv-fields"></div></details><button id="invManualSave" type="submit" class="primary">Save GRN</button></form><section id="invCsvPanel" hidden><p class="muted">Download the CSV template and complete all eight required vehicle fields. Invoice amount and ex-showroom price are optional.</p><div class="inv-file-actions"><button id="invTemplate" type="button" class="secondary">Download CSV template</button><label class="inv-file-picker">Choose CSV file<input id="invCsvFile" type="file" accept=".csv,text/csv"></label></div><p id="invCsvInfo" class="muted">No CSV selected.</p><button id="invCsvSave" type="button" class="primary" disabled>Import GRN</button></section><p id="invGrnStatus" role="status" class="inv-status"></p></section><section class="inv-panel inv-transfer-panel"><div class="inv-section-title"><h2>Interbranch Transfer</h2><p class="muted">Move available stock between branches. Customer-form cross-branch sales are recorded automatically without a physical stock transfer.</p></div><form id="invTransferForm" class="inv-transfer-form"><div class="inv-transfer-grid"><label>Chassis number<input id="invTransferChassis" maxlength="17" placeholder="17-character chassis" required autocomplete="off"></label><label>Current stock branch<input id="invTransferFrom" readonly placeholder="Auto-detected from chassis"></label><label>Receiving branch<select id="invTransferTo" required></select></label><label>Transfer reason<input id="invTransferReason" maxlength="300" minlength="3" placeholder="Reason for transfer" required></label></div><button type="submit" class="primary" id="invTransferSave">Transfer vehicle</button></form><p class="muted" id="invTransferStatus" role="status"></p><div class="inv-section-title"><h3>Transfer &amp; interbranch sales history</h3><p class="muted">Manual movements, automatic branch sale credits and reversals, newest first.</p></div><div class="inv-transfer-filters"><label>Search chassis or receipt<input type="search" id="invTransferSearch" placeholder="Chassis or TRF receipt number" autocomplete="off"></label><label>Event type<select id="invTransferType"><option value="">All movements</option><option value="manual_transfer">Manual transfers</option><option value="automatic_interbranch_sale">Automatic interbranch sales</option><option value="sale_reversal">Sale reversals</option></select></label></div><div class="inv-stock-date-filters inv-transfer-date-filters"><label>From date<input type="date" id="invTransferDateFrom"></label><label>To date<input type="date" id="invTransferDateTo"></label><button type="button" class="secondary" id="invTransferRefresh">Refresh</button><button type="button" class="secondary" id="invTransferExcel">Export Excel</button><label>Period<select id="invTransferPeriod"><option value="today" selected>Today</option><option value="yesterday">Yesterday</option><option value="week">Last 7 days</option><option value="month">This month</option><option value="previous">Last month</option><option value="custom">Custom dates</option><option value="all">All time</option></select></label></div><div class="inv-scroll" data-ndc-date-filters="off"><table class="inv-table inv-transfer-table" data-ndc-remote-controls><thead><tr><th class="inv-serial">S.No.</th><th>Date</th><th>Receipt number</th><th>Chassis</th><th>Event</th><th>From</th><th>To</th><th>Employee</th><th>Reason</th><th>Actions</th></tr></thead><tbody id="invTransferRows"></tbody></table></div><div class="inv-pager"><button type="button" class="secondary" id="invTransferPrev">Previous</button><span id="invTransferPage">Page 1</span><button type="button" class="secondary" id="invTransferNext">Next</button></div><div class="inv-transfer-lookup"><label>Chassis full history<input id="invHistoryChassis" maxlength="17" placeholder="Enter 17-character chassis"></label><button type="button" class="secondary" id="invHistoryLookup">View chassis history</button></div></section><section class="inv-panel"><div class="inv-section-title"><h2>Vehicle stock register</h2><p class="muted">Stock automatically becomes sold when a matching customer is successfully created.</p></div><div class="inv-filters"><label>Stock status<select id="invStatus"><option value="">All vehicles</option><option value="available">Available stock</option><option value="sold">Sold vehicles</option></select></label><label>Branch<select id="invStockBranch"></select></label><label>Search<input id="invSearch" type="search" placeholder="Chassis, engine or model" autocomplete="off"></label></div><div class="inv-stock-date-filters"><label>From date<input type="date" id="invStockFrom"></label><label>To date<input type="date" id="invStockTo"></label><button type="button" class="secondary" id="invStockRefresh">Refresh</button><button type="button" class="secondary" id="invStockExcel">Export Excel</button><label hidden>Period<select id="invStockPeriod"><option value="today" selected>Today</option><option value="yesterday">Yesterday</option><option value="week">Last 7 days</option><option value="month">This month</option><option value="previous">Last month</option><option value="custom">Custom dates</option><option value="all">All time</option></select></label></div><div class="inv-scroll" data-ndc-date-filters="off"><table class="inv-table" data-export-name="Vehicle-Stock-Register"><thead><tr><th class="inv-serial">S.No.</th><th>Chassis</th><th>Engine</th><th>Vehicle model</th><th>Variant</th><th>Vehicle colour</th><th>Manufacturing month/year</th><th>Fuel type</th><th>Registration number</th><th>Branch</th><th>GRN branch</th><th>Stock branch</th><th>Sale branch</th><th>GRN date</th><th>Sale date</th><th>Status</th><th>Age (days)</th><th>Customer ID</th><th>Customer name</th><th>Sold by</th><th>Actions</th></tr></thead><tbody id="invRows"></tbody></table></div><p id="invStockInfo" class="muted" role="status"></p><div class="inv-pager"><button id="invPrev" class="secondary" type="button">Previous</button><span id="invPage">Page 1</span><button id="invNext" class="secondary" type="button">Next</button></div></section>';
    $("appView").append(root);
    const stockPager=$("invPage").closest(".inv-pager");stockPager.dataset.ndcRetiredPager="";stockPager.hidden=true;stockPager.style.display="none";
    $("invSearch").closest("label").hidden=true;$("invSearch").closest("label").style.display="none";
    const topbar=document.querySelector("header.topbar");
    const syncWidth=()=>{if(topbar){const w=topbar.getBoundingClientRect().width;if(w>0)document.documentElement.style.setProperty("--inventory-nav-width",w+"px");}};
    syncWidth();if(topbar&&window.ResizeObserver){const observer=new ResizeObserver(()=>{if(!root.isConnected){observer.disconnect();return;}syncWidth();});observer.observe(topbar);}

    const reports=node("section",null,"inv-panel inv-report-filters");
    reports.innerHTML='<h1>Reports</h1><p class="muted">Export all matching vehicles, not just the current page. Sold reports use sale dates; GRN and available reports use receipt dates; complete inventory uses sale date when available.</p><div class="inv-fields"><label class="inv-field">Report type<select id="irType"><option value="all">Complete inventory</option><option value="grn">GRN register</option><option value="available">Available stock</option><option value="sold">Sold vehicles</option></select></label><label class="inv-field">Period<select id="irPeriod"><option value="today">Today</option><option value="yesterday">Yesterday</option><option value="week">Last 7 days</option><option value="month">This month</option><option value="previous">Last month</option><option value="custom">Custom dates</option><option value="all">All time</option></select></label><label class="inv-field">From<input type="date" id="irFrom"></label><label class="inv-field">To<input type="date" id="irTo"></label><label class="inv-field">Branch<select id="irBranch"></select></label><label class="inv-field">Model<input id="irModel" placeholder="All models"></label><label class="inv-field">Variant<input id="irVariant" placeholder="All variants"></label><label class="inv-field">Colour<input id="irColour"></label><label class="inv-field">Payment mode<select id="irPayment"><option value="">All payment modes</option><option value="cash">Cash</option><option value="finance">Finance</option><option value="unspecified">Not specified</option></select></label><label class="inv-field">Finance company<select id="irFinancer"><option value="">All finance companies</option></select></label><p id="irFinanceStatus" class="muted" role="status"></p><label class="inv-field">Registration number<input id="irRegistration"></label><label class="inv-field">Customer name<input id="irCustomer"></label></div><details class="inv-optional"><summary>Choose customer fields to export</summary><div class="inv-file-actions"><button type="button" id="irSelectAll" class="secondary">Select all</button><button type="button" id="irSelectNone" class="secondary">Clear all</button></div><div id="irFields" class="inv-export-grid"></div></details><div class="inv-file-actions"><button type="button" id="irPdf" class="secondary">Export PDF</button><button type="button" id="irGenerate" class="primary">Generate Report</button><button type="button" id="irExcel" class="secondary" style="color:#9ed7b3;border-color:#365543">Export Excel</button></div><p id="irStatus" class="muted" role="status"></p>';
    if(reportFiltersEnabled()){
      for(const [id,placeholder] of [["irModel","All models"],["irVariant","All variants"],["irColour","All colours"]]){
        const old=reports.querySelector("#"+id),select=node("select");select.id=id;select.name=id;select.add(new Option(placeholder,""));old.closest("label").replaceChild(select,old);
      }
      const extraFilters=[["Chassis number","irChassis","Search chassis number"],["Customer mobile","irMobile","Search mobile number"]];
      for(const [label,id,placeholder] of extraFilters){
        const wrap=node("label",null,"inv-field");wrap.append(node("span",label),input("search",id,placeholder));reports.querySelector(".inv-fields").append(wrap);
      }
    }
    root.append(reports);
    const preview=node("section",null,"inv-panel inv-report-preview");
    preview.hidden=true;
    preview.innerHTML='<div class="inv-section-title inv-report-preview-heading"><div><h2>Report preview</h2><p class="muted">Matching vehicles for the selected report filters.</p></div><input type="search" hidden id="irPreviewSearch" placeholder="Search any value in report rows" aria-label="Search report preview rows" autocomplete="off"></div>';
    const table=root.querySelector("#invRows").closest(".inv-scroll").cloneNode(true);table.removeAttribute("data-ndc-table-exclude");table.querySelector("tbody").id="irRows";table.dataset.ndcDateFilters="off";
    if(reportFiltersEnabled()){
      const customerHeader=Array.from(table.querySelectorAll("thead th")).find(th=>th.textContent.trim()==="Sold by");
      if(customerHeader){const mobileHeader=node("th","Customer mobile");customerHeader.after(mobileHeader);}
    }
    const actionsHeader=Array.from(table.querySelectorAll("thead th")).find(th=>th.textContent.trim()==="Actions");
    if(actionsHeader)actionsHeader.before(node("th","Invoice Amount (₹)"));
    preview.append(table);
    preview.insertAdjacentHTML("beforeend",'<p id="irPreviewInfo" class="muted" role="status"></p><div class="inv-pager" hidden data-ndc-retired-pager><button id="irPrev" class="secondary" type="button">Previous</button><span id="irPage">Page 1</span><button id="irNext" class="secondary" type="button">Next</button></div>');
    root.append(preview);
    $("irPreviewInfo").textContent="Set your filters, then click Generate Report.";
    let reportPage=1,reportLast=1,previewSeq=0,previewFilterSeq=0,reportPreviewCache=null,previewFetching=false,generatedReportParams=null,generatedReportPeriod="all";
    function reportParams(){return new URLSearchParams({type:$("irType").value,from:$("irFrom").value,to:$("irTo").value,branchId:$("irBranch").value,vehicleModel:$("irModel").value,variant:$("irVariant").value,vehicleColor:$("irColour").value,registrationNumber:$("irRegistration").value,customerName:$("irCustomer").value,chassisNumber:$("irChassis")?.value||"",mobileNumber:$("irMobile")?.value||"",paymentMode:$("irPayment").value,financerName:$("irFinancer").value});}
    function showReportPreviewSkeleton(){
      const tbody=$("irRows"),table=tbody.closest("table"),columns=table.querySelectorAll("thead th").length,fragment=document.createDocumentFragment();
      table.setAttribute("aria-busy","true");
      for(let r=0;r<6;r++){
        const row=node("tr",null,"inv-report-skeleton-row");
        for(let c=0;c<columns;c++){const cell=node("td"),bar=node("span",null,"inv-report-skeleton-cell");bar.style.width=(32+((r*17+c*13)%49))+"%";cell.append(bar);row.append(cell);}
        fragment.append(row);
      }
      tbody.replaceChildren(fragment);
    }
    function renderFilteredReportRows(){
      const tbody=$("irRows"),table=tbody.closest("table"),info=$("irPreviewInfo");
      table.setAttribute("aria-busy","false");
      if(!reportPreviewCache){
        tbody.replaceChildren();$("irPrev").disabled=$("irNext").disabled=true;
        $("irPage").textContent="Page 1 of 1";reportLast=1;
        info.textContent="Set your filters, then click Generate Report.";return;
      }
      const query=$("irPreviewSearch").value.trim().toLocaleLowerCase();
      const matches=query?reportPreviewCache.filter(entry=>entry.search.includes(query)):reportPreviewCache;
      reportLast=1;reportPage=1;
      const offset=(reportPage-1)*10;
      tbody.replaceChildren();
      for(const entry of matches){syncReverseSaleAction(entry.row.querySelector(".inv-document-cell"),entry.vehicle);tbody.append(entry.row);}
      if(!matches.length){
        const row=node("tr"),cell=node("td",query?"No rows match this search.":"No vehicles found for these filters.");
        cell.colSpan=table.querySelectorAll("thead th").length;row.append(cell);tbody.append(row);
      }
      info.textContent="";
      $("irPage").textContent="Page "+reportPage+" of "+reportLast;
      $("irPrev").disabled=reportPage<=1;$("irNext").disabled=reportPage>=reportLast;
    }
    function filterReportPreviewRows(){
      if(previewFetching||!reportPreviewCache)return;
      reportPage=1;
      const seq=++previewFilterSeq;
      showReportPreviewSkeleton();
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        if(seq===previewFilterSeq&&!previewFetching&&!root.hidden&&root.dataset.mode==="reports")renderFilteredReportRows();
      }));
    }
    async function loadPreview(){
      const seq=++previewSeq,info=$("irPreviewInfo"),params=generatedReportParams?new URLSearchParams(generatedReportParams):null;
      const active=()=>seq===previewSeq&&!root.hidden&&root.dataset.mode==="reports";
      previewFilterSeq++;previewFetching=false;reportPreviewCache=null;reportPage=1;reportLast=1;
      $("irRows").replaceChildren();$("irRows").closest("table").setAttribute("aria-busy","false");$("irPrev").disabled=$("irNext").disabled=true;
      $("irPage").textContent="Page 1 of 1";
      if(!params){info.textContent="Set your filters, then click Generate Report.";return;}
      if(generatedReportPeriod!=="all"&&(!params.get("from")||!params.get("to")||params.get("from")>params.get("to"))){info.textContent="Select a valid date range.";return;}
      params.set("page","1");params.set("limit","100");
      info.textContent="Loading matching vehicles…";previewFetching=true;showReportPreviewSkeleton();
      try{
        const cache=[],scratch=node("tbody");scratch.id="irRows";
        let data=await request(API_BASE+"/vehicles?"+params,{cache:"no-store"});
        if(!active())return;
        const limit=Number(data.limit),total=Number(data.total);
        if(!Number.isInteger(limit)||limit<1||!Number.isInteger(total)||total<0)throw Error("Invalid report response.");
        const pages=Math.ceil(total/limit);
        for(let p=1;p<=Math.max(1,pages);p++){
          if(p>1){params.set("page",String(p));data=await request(API_BASE+"/vehicles?"+params,{cache:"no-store"});if(!active())return;}
          if(!Array.isArray(data.vehicles)||Number(data.limit)!==limit||Number(data.total)!==total)throw Error("Report data changed while loading. Generate the report again.");
          if(!data.vehicles.length)continue;
          renderRows(scratch,{vehicles:data.vehicles,limit},p);
          for(const [index,row] of Array.from(scratch.querySelectorAll("tr[data-vehicle-id]")).entries()){
            const search=Array.from(row.cells,cell=>cell.textContent).join(" ").toLocaleLowerCase();
            cache.push({row,search,vehicle:data.vehicles[index]});
          }
        }
        if(cache.length!==total)throw Error("Incomplete report data. Generate the report again.");
        if(!active())return;
        reportPreviewCache=cache;previewFetching=false;renderFilteredReportRows();
      }catch(e){
        if(active()){previewFetching=false;reportPreviewCache=null;$("irRows").replaceChildren();$("irRows").closest("table").setAttribute("aria-busy","false");info.textContent=e.message||"Unable to load report preview.";}
      }
    }
    $("irPreviewSearch").addEventListener("input",filterReportPreviewRows);
    $("irGenerate").onclick=()=>{generatedReportParams=reportParams();generatedReportPeriod=$("irPeriod").value;reportPage=1;void loadPreview();};
    $("irPrev").onclick=()=>{if(reportPreviewCache&&!previewFetching&&reportPage>1){++previewFilterSeq;reportPage--;renderFilteredReportRows();}};
    $("irNext").onclick=()=>{if(reportPreviewCache&&!previewFetching&&reportPage<reportLast){++previewFilterSeq;reportPage++;renderFilteredReportRows();}};
    function reportDates(){
      const p=$("irPeriod").value,d=new Date(Date.now()+19800000),today=d.toISOString().slice(0,10),shift=n=>new Date(d.getTime()+n*86400000).toISOString().slice(0,10);
      let from=today,to=today;
      if(p==="yesterday")from=to=shift(-1);
      if(p==="week")from=shift(-6);
      if(p==="month")from=today.slice(0,7)+"-01";
      if(p==="previous"){const end=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),0));to=end.toISOString().slice(0,10);from=to.slice(0,7)+"-01";}
      if(p==="all")from=to="";
      if(p!=="custom"){$("irFrom").value=from;$("irTo").value=to;}
      $("irFrom").disabled=$("irTo").disabled=p!=="custom";
    }
    $("irPeriod").onchange=reportDates;reportDates();
    const syncFinance=()=>{const payment=$("irPayment"),financer=$("irFinancer");if(!payment||!financer||!root.isConnected)return;const mode=payment.value,disabled=mode==="cash"||mode==="unspecified";financer.disabled=disabled||financer.dataset.loading==="true";if(disabled)financer.value="";};
    $("irPayment").onchange=syncFinance;
    $("irFinancer").onchange=()=>{if($("irFinancer")?.value&&$("irPayment"))$("irPayment").value="finance";syncFinance();};
    async function loadFinanceOptions(){
      const select=$("irFinancer"),status=$("irFinanceStatus"),payment=$("irPayment");
      if(!select||!status||!payment||!root.isConnected)return;
      const active=()=>root.isConnected&&$("irFinancer")===select&&$("irFinanceStatus")===status&&$("irPayment")===payment;
      const previous=select.value;select.dataset.loading="true";syncFinance();status.textContent="Loading finance companies…";
      try{const data=await request(API_BASE+"/report-options",{cache:"no-store"});if(!active())return;select.replaceChildren(new Option("All finance companies",""));for(const name of data.financers||[])select.add(new Option(name,name));if([...select.options].some(o=>o.value===previous))select.value=previous;
        for(const [id,key,placeholder] of [["irModel","models","All models"],["irVariant","variants","All variants"],["irColour","colours","All colours"]]){const filter=$(id);if(!filter||filter.tagName!=="SELECT")continue;const selected=filter.value;filter.replaceChildren(new Option(placeholder,""));for(const option of data[key]||[])filter.add(new Option(option,option));if([...filter.options].some(o=>o.value===selected))filter.value=selected;}
        status.textContent="Options from your dealership inventory and customer records.";}
      catch(e){if(!active())return;status.textContent="Unable to load finance companies. Refresh stock to retry.";select.replaceChildren(new Option("All finance companies",""));}
      finally{select.dataset.loading="false";if(active())syncFinance();}
    }
    async function exportInventory(format){
      const from=$("irFrom").value,to=$("irTo").value,status=$("irStatus");
      if($("irPeriod").value!=="all"&&(!from||!to||from>to)){status.textContent="Select a valid date range.";return;}
      $("irPdf").disabled=$("irExcel").disabled=true;status.textContent="Preparing report…";
      try{
        const params=new URLSearchParams({format,type:$("irType").value,from,to,branchId:$("irBranch").value,vehicleModel:$("irModel").value,variant:$("irVariant").value,vehicleColor:$("irColour").value,registrationNumber:$("irRegistration").value,customerName:$("irCustomer").value,chassisNumber:$("irChassis")?.value||"",mobileNumber:$("irMobile")?.value||"",paymentMode:$("irPayment").value,financerName:$("irFinancer").value,customerFields:[...$("irFields").querySelectorAll("input:checked")].map(x=>x.value).join(",")});
        const blob=await request(API_BASE+"/report?"+params,{},true);
        const filename="NDC-Inventory-"+$("irType").value+"-"+(from||"all-time")+"."+format;
        if(window.NdcDownload?.save){const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob);});window.NdcDownload.save(data,filename);}
        else{const url=URL.createObjectURL(blob),a=node("a");a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
        status.textContent="Report prepared.";
      }catch(e){status.textContent=e.message||"Export failed.";}finally{$("irPdf").disabled=$("irExcel").disabled=false;}
    }
    $("irPdf").onclick=()=>exportInventory("pdf");$("irExcel").onclick=()=>exportInventory("xlsx");

    let fields = [], branches = [], canCreateGrn = true, canCreateBranch = false, canReverseSale = false, canDeleteVehicles = false, csvRows = [], page = 1, lastPage = 1, searchTimer, editingVehicle = null;
    let dmsSummary = null, csvImportBusy = false;
    let stockCache=null,stockCachePromise=null,stockCacheVersion=0,stockRequest=0;
    const message = (copy, error = false) => {
      $("invGrnStatus").textContent = copy;
      $("invGrnStatus").classList.toggle("is-error", error);
    };
    function toast(text) {
      const old = $("invToast"); if (old) old.remove();
      const toast = node("div", text, "inv-toast"); toast.id = "invToast"; toast.setAttribute("role", "status");
      document.body.append(toast); setTimeout(() => toast.remove(), 3500);
    }
    function branchOptions(selector, includeAll) {
      const current = selector.value;
      selector.replaceChildren();
      if(includeAll)selector.add(new Option("All branches",""));
      branches.forEach(b => selector.add(new Option(b.name, b.id)));
      const ho=branches.find(b=>b.name.trim().toLowerCase()==="ho");
      if(includeAll)selector.value=[...selector.options].some(o=>o.value===current)?current:"";
      else {
        selector.required=true;
        selector.value=branches.some(b=>b.id===current)?current:(ho?.id||branches[0]?.id||"");
      }
    }
    function createField(field, required) {
      const wrap = node("label", null, "inv-field");
      wrap.append(node("span", field.label + (required ? " *" : "")));
      const el = field.key === "fuelType" ? node("select") : input("text", "invField_" + field.key, required ? "Required" : "Optional");
      if (field.key === "fuelType") {
        el.id = "invField_fuelType"; el.required = required;
        for (const [name,code] of [["Select fuel type",""],["Petrol","petrol"],["Ethanol","ethanol"],["Electric (EV)","electric"]]) el.add(new Option(name,code));
        const rate=node("small", "GST rate: select fuel type", "inv-tax-preview");
        const showRate=()=>{rate.textContent="GST rate: "+(el.value==="electric"?"5%":["petrol","ethanol"].includes(el.value)?"18%":"select fuel type")+" (configured vehicle rate)";};
        el.addEventListener("change",showRate);
        wrap.append(el,rate);
        return wrap;
      }
      el.name = field.key; el.maxLength = field.key === "chassisNumber" ? 17 : field.key === "engineNumber" ? 100 : field.key === "paymentRemarks" ? 500 : field.key === "email" ? 254 : 160;
      el.required = required;
      if (field.key === "chassisNumber" || field.key === "engineNumber") el.autocapitalize = "characters";
      if (field.key === "chassisNumber") el.pattern = "[A-Za-z0-9]{17}";
      if (field.key === "dateOfBirth" || field.key === "invoiceDate" || field.key === "saleDate" || field.key === "insuranceStartDate" || field.key === "financierDisbursementDate") el.placeholder = "YYYY-MM-DD";
      if (["invoiceAmount","exShowroomPrice"].includes(field.key)) { el.inputMode = "decimal"; el.placeholder = "Amount in ₹"; }
      if (field.key === "manufacturingMonthYear") el.placeholder = "MM/YYYY";
      if (field.key === "hsnCode") { el.maxLength=8; el.inputMode="numeric"; el.pattern="[0-9]{4,8}"; el.placeholder="4–8 digits"; }
      wrap.append(el); return wrap;
    }
    async function loadMeta(sequence = viewSequence) {
      const meta = await request(API_BASE + "/meta", { cache: "no-store" });
      if(sequence!==viewSequence || !root.isConnected)return;
      void loadFinanceOptions();
      if (!$("irFields").children.length) for(const f of meta.reportCustomerFields||[]){const label=node("label",null,"inv-export-check"),check=node("input");check.type="checkbox";check.value=f.key;check.checked=true;label.append(check,node("span",f.label));$("irFields").append(label);}
      $("irSelectAll").onclick=()=> $("irFields").querySelectorAll("input").forEach(x=>x.checked=true);
      $("irSelectNone").onclick=()=> $("irFields").querySelectorAll("input").forEach(x=>x.checked=false);
      fields = (meta.fields || []).filter(f => ['chassisNumber','engineNumber','vehicleModel','variant','vehicleColor','manufacturingMonthYear','invoiceAmount','exShowroomPrice','hsnCode','fuelType'].includes(f.key)); branches = meta.branches || [];
      canCreateGrn = canManageGrn() && meta.canCreateGrn === true; canCreateBranch = canCreateGrn && meta.canCreateBranch === true; canReverseSale=meta.canReverseSale===true; canDeleteVehicles=meta.canDeleteVehicles===true;
       root.querySelector('.inv-grn-panel').hidden = root.dataset.mode==="reports" || !canCreateGrn;
      branchOptions($("invBranch"), false); branchOptions($("invStockBranch"), true); branchOptions($("irBranch"), true); refreshTransferDestinations();
      root.querySelector(".inv-transfer-panel").hidden=root.dataset.mode==="reports"||!canCreateGrn;
      $("invAddBranch").hidden = !canCreateBranch;
      $("invManualTab").disabled = !canCreateGrn;
      $("invCsvTab").disabled = !canCreateGrn;
      $("invManualForm").hidden = !canCreateGrn;
      if (!$("invManualRequired").children.length) {
        for (const f of fields) (f.required ? $("invManualRequired") : $("invManualOptional")).append(createField(f, !!f.required));
      }
    }
    function switchMode(mode) {
      $("invManualForm").hidden = mode !== "manual" || !canCreateGrn;
      $("invCsvPanel").hidden = mode !== "csv" || !canCreateGrn;
      $("invManualTab").setAttribute("aria-pressed", mode === "manual" ? "true" : "false");
      $("invCsvTab").setAttribute("aria-pressed", mode === "csv" ? "true" : "false");
      message("");
    }
    $("invManualTab").onclick = () => switchMode("manual");
    const cancelEdit=node("button","Cancel edit","secondary");cancelEdit.type="button";cancelEdit.hidden=true;$("invManualSave").after(cancelEdit);
    function resetEditor(){editingVehicle=null;for(const f of fields){const control=$("invField_"+f.key);if(control)control.required=!!f.required;}$("invManualForm").reset();$("invManualSave").textContent="Save GRN";cancelEdit.hidden=true;}
    cancelEdit.onclick=()=>{resetEditor();message("Edit cancelled.");};
    $("invCsvTab").onclick = () => {if(editingVehicle)resetEditor();switchMode("csv");};
    function editVehicle(v){
      if(!canCreateGrn||!canManageGrn()||v.status!=="available"||!v.id)return;
      editingVehicle=v.id;switchMode("manual");$("invBranch").value=v.branchId||branches.find(b=>b.name.trim().toLowerCase()==="ho")?.id||"";
      for(const f of fields){const control=$("invField_"+f.key);control.value=v[f.key]??v.fields?.[f.key]??"";control.required=["chassisNumber","engineNumber"].includes(f.key)||!!control.value&&!!f.required;}
      $("invField_fuelType")?.dispatchEvent(new Event("change"));
      $("invManualForm").querySelector("details").open=true;
      $("invManualSave").textContent="Save changes";cancelEdit.hidden=false;message("Editing "+v.chassisNumber);
      const control=$("invField_chassisNumber");control.scrollIntoView({block:"center"});control.focus({preventScroll:true});
    }
    $("invManualForm").addEventListener("submit", async event => {
      event.preventDefault();
      if (!canCreateGrn || !canManageGrn()) { message("GRN management permission required.", true); return; }
      const button = $("invManualSave"); button.disabled = true; message("Saving vehicle...");
      try {
        const row = {};
        for (const f of fields) { const v = $("invField_" + f.key).value.trim(); if (v || editingVehicle) row[f.key] = v; }
        if(!editingVehicle){const missing=fields.filter(f=>f.required&&!row[f.key]).map(f=>f.label);if(missing.length)throw Error("Required fields missing: "+missing.join(", "));}
        if(editingVehicle){
          const result=await request(API_BASE+"/vehicles/"+encodeURIComponent(editingVehicle),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({...row,branchId:$("invBranch").value})});
          if(!result?.success)throw Error("Vehicle update not confirmed.");
          resetEditor();message("Vehicle details updated.");
        }else{
          const result = await request(API_BASE + "/grn", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ branchId: $("invBranch").value, rows: [row] }) });
          resetEditor();message("GRN completed: " + result.imported + " received, " + (result.skipped || 0) + " duplicates skipped.");
        }
        await loadStock(true);
      } catch (error) { message(error.message, true); } finally { button.disabled = false; }
    });
    $("invTemplate").onclick = () => {
      if (!canCreateGrn || !canManageGrn()) return;
      const header = fields.map(f => escapeCsv(f.label)).join(",");
      const blob = new Blob(["\uFEFF" + header + "\r\n"], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob), link = node("a");
      link.href = url; link.download = "NDC_Vehicle_GRN_Template.csv"; document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    };
    // V501 can be text/TSV with an .xls extension, or a real Excel workbook.
    // Imported rows use the existing authenticated /grn endpoint, schema and atomic duplicate checks.
    const csvPicker = $("invCsvFile");
    csvPicker.accept = ".csv,.tsv,.txt,.xls,.xlsx,text/csv,application/vnd.ms-excel";
    const csvInstructions = $("invCsvPanel").querySelector("p.muted");
    csvInstructions.textContent = "Upload a TVS DMS V501 export (.xls/.xlsx/CSV): columns, manufacturing month/year, fuel type and HSN will be mapped automatically and unique vehicles will be imported. Standard NDC GRN CSV templates still work.";
    async function importCsvGrn() {
      if (csvImportBusy || !csvRows.length) return;
      if (!canCreateGrn || !canManageGrn()) { message("GRN management permission required.", true); return; }
      const branchId = $("invBranch").value;
      if (!branchId) { message("Select a receiving branch before importing.", true); return; }
      csvImportBusy = true;
      const button = $("invCsvSave");
      button.disabled = true;
      csvPicker.disabled = true;
      let imported = 0, skipped = 0;
      const total = csvRows.length, localDuplicates = dmsSummary?.duplicateInFile || 0, invalid = dmsSummary?.invalid?.length || 0;
      try {
        for (let i = 0; i < total;) {
          // Keep requests under the existing 256 KB server JSON limit.
          let count = Math.min(100, total - i), body;
          do {
            body = JSON.stringify({ branchId, rows: csvRows.slice(i, i + count) });
            if (new Blob([body]).size <= 190000) break;
            count = Math.floor(count / 2);
          } while (count > 0);
          if (!count) throw new Error("One vehicle row exceeds the safe GRN request size.");
          message("Receiving vehicles " + (i + 1) + "–" + (i + count) + " of " + total + "...");
          const result = await request(API_BASE + "/grn", { method:"POST", headers:{ "Content-Type":"application/json" }, body });
          imported += Number(result.imported || 0);
          skipped += Number(result.skipped || 0);
          i += count;
        }
        const skippedTotal = skipped + localDuplicates;
        const suffix = invalid ? " " + invalid + " invalid DMS rows excluded; see mapping details below." : "";
        message("GRN completed: " + imported + " unique vehicles received, " + skippedTotal + " duplicates skipped." + suffix, invalid > 0);
        csvRows = [];
        csvPicker.value = "";
        if (!dmsSummary) $("invCsvInfo").textContent = "Import completed.";
        await loadStock(true);
      } catch (error) {
        message((error.message || "GRN import failed.") + (imported ? " (" + imported + " earlier vehicles saved; retry remaining file rows after checking existing stock.)" : " No rows saved from the rejected batch."), true);
      } finally {
        csvImportBusy = false;
        csvPicker.disabled = false;
        button.disabled = csvRows.length === 0;
      }
    }
    async function readDmsWorkbook(file, text) {
      const looksBinary = file.name.toLowerCase().endsWith(".xlsx") || text.includes("\u0000") || text.slice(0, 256).includes("\uFFFD");
      if (!looksBinary) return window.NDCTvsDmsGrn.parse(text);
      if (!window.XLSX?.read || !window.XLSX?.utils?.sheet_to_json) throw new Error("Excel reader unavailable. Export TVS V501 as tab-separated text (.xls) or CSV.");
      const workbook = window.XLSX.read(await file.arrayBuffer(), { type:"array", cellDates:false });
      for (const name of workbook.SheetNames) {
        const rows = window.XLSX.utils.sheet_to_json(workbook.Sheets[name], { header:1,defval:"",raw:false,blankrows:false });
        const result = window.NDCTvsDmsGrn.mapRows(rows);
        if (result.recognized) return result;
      }
      return { recognized:false };
    }
    csvPicker.onchange = async event => {
      if (csvImportBusy) return;
      csvRows = []; dmsSummary = null;
     
      $("invCsvSave").disabled = true;
      const file = event.target.files?.[0];
      if (!file) { $("invCsvInfo").textContent = "No CSV selected."; return; }
      if (file.size > 3000000) { $("invCsvInfo").textContent = "Maximum file size is 3 MB."; return; }
      try {
        const contents = await file.text();
        if (!window.NDCTvsDmsGrn) throw new Error("TVS V501 mapper not loaded. Refresh the page and try again.");
        const dms = await readDmsWorkbook(file, contents);
        if (dms.recognized) {
          dmsSummary = dms;
          csvRows = dms.rows;
          const examples = dms.invalid.slice(0, 3).map(x => "Row " + x.row + (x.chassis ? " (" + x.chassis + ")" : "") + ": " + x.reason).join("; ");
          $("invCsvInfo").textContent = "TVS V501 detected: " + csvRows.length + " valid vehicles (" + dms.electric + " EV, " + dms.petrol + " petrol), " + dms.duplicateInFile + " repeated VIN/engine rows, " + dms.invalid.length + " invalid rows. " + (examples ? "Issues: " + examples + ". " : "");
          $("invCsvSave").disabled = !csvRows.length;
          if (!csvRows.length) { message("No valid vehicles to import from TVS V501.", true); return; }
          message("TVS V501 mapped successfully. Importing unique vehicles automatically...");
          await importCsvGrn();
          return;
        }
        // Keep the original, explicit import flow for ordinary NDC CSV templates.
        if (!/\.(csv|txt)$/i.test(file.name)) throw new Error("TVS V501 columns not detected. Select a TVS V501 export or the standard NDC CSV template.");
        const parsed = parseCsv(contents);
        if (parsed.length < 2) throw new Error("CSV must contain a header and at least one vehicle.");
        const header = parsed[0].map(x => x.trim().toLowerCase());
        if (new Set(header).size !== header.length) throw new Error("CSV has duplicate column headings.");
        const aliases = {chassisNumber:["chassis no","chassis no.","chassis","vin","frame no"],engineNumber:["engine no","engine no.","engine","motor no"],vehicleModel:["model","model name","vehicle name"],variant:["variant name"],vehicleColor:["colour","color","vehicle color"],fuelType:["fuel","fuel type"],manufacturingMonthYear:["mfg month/year","manufacturing month/year"]};
        const fieldColumns = fields.map(f => header.findIndex(x => x === f.label.toLowerCase() || x === f.key.toLowerCase() || (aliases[f.key] || []).includes(x)));
        const missingColumns=fields.filter((f,i)=>f.required&&fieldColumns[i]<0).map(f=>f.label);
        if(missingColumns.length)throw new Error("CSV missing required columns: "+missingColumns.join(", "));
        csvRows = parsed.slice(1).map((cells, i) => {
          const row = {};
          fields.forEach((f, index) => { if (fieldColumns[index] >= 0) row[f.key] = String(cells[fieldColumns[index]] || "").trim(); });
          const ch = String(row.chassisNumber || "").toUpperCase(), en = normalizeKey(row.engineNumber);
          if(row.hsnCode && !/^\d{4,8}$/.test(row.hsnCode))throw new Error("CSV row "+(i+2)+": HSN must contain 4–8 digits.");
          const missing=fields.filter(f=>f.required&&!row[f.key]).map(f=>f.label);
          if(missing.length)throw new Error("CSV row "+(i+2)+": required fields missing: "+missing.join(", "));
          if(row.fuelType){const fuel=row.fuelType.toLowerCase();row.fuelType=["ev","electric (ev)","electric vehicle"].includes(fuel)?"electric":fuel;
            if(!["petrol","ethanol","electric"].includes(row.fuelType))throw new Error("CSV row "+(i+2)+": unknown fuel type.");}
          if (!/^[A-Z0-9]{17}$/.test(ch) || !en) throw new Error("CSV row " + (i + 2) + ": chassis (17 characters) and engine number required.");
          return row;
        });
        $("invCsvInfo").textContent = csvRows.length + " vehicle rows ready. Duplicate chassis or engine numbers will be skipped by the server.";
        $("invCsvSave").disabled = !canCreateGrn;
      } catch (error) { csvRows = []; dmsSummary = null; $("invCsvInfo").textContent = error.message; message(error.message, true); }
    };
    $("invCsvSave").onclick = () => void importCsvGrn();
    $("invAddBranch").onclick = () => {
      if (!canCreateBranch) return;
      const dialog = node("dialog", null, "inv-dialog");
      const form = node("form"); form.method = "dialog";
      const title = node("h2", "Create dealership branch");
      const field = input("text", "invNewBranch", "Branch name"); field.maxLength = 80; field.required = true;
      const actions = node("div", null, "inv-dialog-actions");
      const cancel = node("button", "Cancel", "secondary"); cancel.type = "button"; cancel.onclick = () => dialog.close();
      const save = node("button", "Create branch", "primary"); save.type = "submit";
      actions.append(cancel, save); form.append(title, field, actions); dialog.append(form); document.body.append(dialog);
      dialog.addEventListener("close", () => dialog.remove(), { once: true });
      form.onsubmit = async event => {
        event.preventDefault(); save.disabled = true;
        try {
          const result = await request(API_BASE + "/branches", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: field.value }) });
          await loadMeta(); $("invBranch").value = result.branch.id;
          message("Branch created and available in dealership account management."); dialog.close();
        } catch (error) { toast(error.message); save.disabled = false; }
      };
      dialog.showModal(); field.focus();
    };
    function syncReverseSaleAction(docs,v){
      if(!docs)return;
      let actions=docs.querySelector(".inv-document-actions");
      const existing=actions?.querySelector(".inv-reverse-sale");
      if(!canReverseSale||v?.status!=="sold"||!v.customer?.id){
        existing?.remove();
        return;
      }
      if(existing)return;
      if(!actions){actions=node("div",null,"inv-document-actions");docs.append(actions);}
      const reverse=node("button",null,"inv-document-button inv-reverse-sale");
      setInventoryActionIcon(reverse,"reverse");
      reverse.type="button";
      reverse.onclick=()=>reverseSale(v);
      actions.insertBefore(reverse,actions.querySelector(".inv-customer-edit"));
      docs.classList.remove("inv-empty-field");
    }
    async function printSaleDocument(customerId,receiptIndex=null){
      if(document.body.classList.contains("ndc-deny-printDocuments"))return;
      if(!window.NdcDealerSales?.printCustomerDocuments){toast("Sale printing is unavailable. Refresh and retry.");return;}
      try{await window.NdcDealerSales.printCustomerDocuments(request,customerId,receiptIndex);}
      catch(error){toast(error.message||"Unable to print sale documents.");}
    }
    function appendSalePrintActions(actions,customerId){
      if(!customerId)return;
      for(const [label,index] of [["Print sale docket",null],["Print receipts","all"],["Print DD","finance"]]){
        const action=node("button",label,"inv-document-button inv-sale-print-action"+(index==="finance"?" inv-sale-dd-print":""));
        action.type="button";action.title=label;
        if(index==="finance"){action.hidden=true;action.dataset.ddCustomerId=String(customerId);}
        action.onclick=()=>void printSaleDocument(customerId,index);
        actions.append(action);
      }
    }
    // One dealership-scoped batch lookup for each visible stock/history set; never expose unreceived DD.
    async function refreshDDPrintActions(host){
      const buttons=Array.from(host.querySelectorAll(".inv-sale-dd-print"));
      const customerIds=[...new Set(buttons.map(button=>button.dataset.ddCustomerId).filter(Boolean))];
      if(!customerIds.length)return;
      try{
        const result=await request("/api/upload-portal/sales/printable-disbursements",{
          method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({customerIds})
        });
        const printable=new Set(result.customerIds||[]);
        for(const button of buttons)if(button.isConnected)button.hidden=!printable.has(button.dataset.ddCustomerId);
      }catch(error){console.warn("DD receipt availability unavailable:",error.message);}
    }
    function renderRows(tbody,data,currentPage){
        tbody.replaceChildren();
        if (!data.vehicles.length) {
          const empty = node("tr"); const cell = node("td", "No vehicles found for these filters.");
          cell.colSpan = tbody.closest("table").querySelectorAll("thead th").length; empty.append(cell); tbody.append(empty);
        }
        for (const [index,v] of data.vehicles.entries()) {
          const tr = node("tr"); tr.dataset.vehicleId=String(v.id); const branch = branches.find(b => b.id === v.branchId)?.name || (v.branchId ? "Unknown branch" : "HO");
          const date = d => d && Number.isFinite(new Date(d).getTime()) ? new Date(d).toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"2-digit",year:"numeric"}) : "";
          const fields = v.fields || {};
          const labels = ["S.No.","Chassis","Engine","Vehicle model","Variant","Vehicle colour","Manufacturing month/year","Fuel type","Registration number","Branch","GRN branch","Stock branch","Sale branch","GRN date","Sale date","Status","Age (days)","Customer ID","Customer name","Sold by"];
          const branchName=id=>branches.find(b=>b.id===id)?.name||(id?"Unknown branch":"—");
          const values = [String((currentPage-1)*data.limit+index+1),v.chassisNumber,v.engineNumber,fields.vehicleModel,fields.variant,fields.vehicleColor,fields.manufacturingMonthYear,({petrol:"Petrol",ethanol:"Ethanol",electric:"Electric (EV)"})[String(fields.fuelType||"").toLowerCase()]||fields.fuelType||"",v.customer?.registrationNumber,branch,branchName(v.originalBranchId),branchName(v.stockBranchId),v.status==="sold"?branchName(v.saleBranchId||v.branchId):"—",date(v.createdAt),v.status==="sold"?date(v.soldAt):"",v.status==="sold"?"Sold":"Available",v.ageDays ?? "",v.status==="sold"?(v.customer?.customerCode||"Not available yet"):"",v.customer?.name,v.status==="sold"?(v.soldBy||"—"):""];
          values.forEach((text,i)=>{const cell=node("td",text??"",labels[i]==="Status"?(v.status==="sold"?"inv-sold":"inv-available"):i===0?"inv-serial":"");cell.dataset.label=labels[i];if(!String(text??"").trim())cell.classList.add("inv-empty-field");tr.append(cell);});
          if(tbody.id==="irRows"&&reportFiltersEnabled()){const mobile=node("td",v.customer?.mobileNumber||"—");mobile.dataset.label="Customer mobile";if(!v.customer?.mobileNumber)mobile.classList.add("inv-empty-field");tr.append(mobile);}
          if(tbody.id==="irRows"){const raw=fields.invoiceAmount;const amount=raw==null||String(raw).trim()===""?NaN:Number(String(raw).replace(/[₹,\s]/g,""));const invoice=node("td",v.status==="sold"&&Number.isFinite(amount)&&amount>=0?amount.toLocaleString("en-IN",{style:"currency",currency:"INR"}):"—");invoice.dataset.label="Invoice Amount (₹)";tr.append(invoice);}
          const docs=node("td",null,"inv-document-cell");docs.dataset.label="Actions";
          if(v.status==="sold"&&v.customer?.id){
            const actions=node("div",null,"inv-document-actions");
            for(const [type,label] of [["challan","Delivery challan"],["invoice","Invoice"]]){
              const button=node("button",null,"inv-document-button inv-document-"+type);button.type="button";button.title="Download "+label;button.setAttribute("aria-label","Download "+label);
              button.innerHTML='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>';button.append(node("span",label));
              button.onclick=async()=>{if(document.body.classList.contains("ndc-deny-printDocuments"))return;button.disabled=true;try{const data=await request("/api/upload-portal/customers/"+encodeURIComponent(v.customer.id));if(!data.customer?._id)throw Error("Customer record unavailable.");if(!window.NDCVehicleReports)throw Error("Document tools unavailable. Refresh and retry.");await window.NDCVehicleReports.mountCustomer({customer:data.customer,request,downloadType:type,downloadBlob:(blob,filename)=>{const url=URL.createObjectURL(blob),a=node("a");a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}});}catch(e){toast(e.message||"Unable to prepare document.");}finally{button.disabled=false;}};
              actions.append(button);
            }
            const zip=node("button",null,"inv-document-button inv-document-zip");zip.type="button";zip.title="Download uploaded documents as ZIP";zip.setAttribute("aria-label",zip.title);
            zip.innerHTML='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>';const zipLabel=node("span","ZIP");zip.append(zipLabel);
            zip.onclick=async()=>{zip.disabled=true;zipLabel.textContent="Preparing…";try{
              const id=encodeURIComponent(v.customer.id),data=await request("/api/upload-portal/customers/"+id),customer=data.customer;
              if(!customer)throw Error("Customer record unavailable.");
              const blob=await request("/api/upload-portal/customers/"+id+"/documents.zip",{},true);
              const safe=value=>String(value||"customer").normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_+|_+$/g,"").slice(0,80)||"customer";
              const filename=safe(customer.customerName)+"_"+safe(customer.chassisNumber)+".zip";
              if(typeof window.NdcDownload?.save==="function"){const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});window.NdcDownload.save(dataUrl,filename);}
              else{const url=URL.createObjectURL(blob),a=node("a");a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
            }catch(e){toast(e.message||"Unable to download ZIP.");}finally{zip.disabled=false;zipLabel.textContent="ZIP";}};
            zip.hidden=false;actions.append(zip);appendSalePrintActions(actions,v.customer.id);const editCustomer=node("button","Edit customer details","inv-document-button inv-document-edit inv-customer-edit");editCustomer.type="button";editCustomer.dataset.employeeAction="editCustomers";editCustomer.onclick=()=>{if(typeof window.NdcEditCustomer==="function")return window.NdcEditCustomer(v.customer.id);const message="Customer editor unavailable. Refresh this page or update the NDC Cloud app.";if(typeof window.ndcWorkspaceDialog==="function")void window.ndcWorkspaceDialog(message,{title:"Edit customer"});else toast(message);};actions.append(editCustomer);if(accessories&&canManageAccessories()){const accessorySale=node("button","Add Accessories","inv-document-button inv-add-accessories");accessorySale.type="button";accessorySale.onclick=()=>openAccessories(v.customer);actions.append(accessorySale);}docs.append(actions);
          }else if(v.status==="available"&&canCreateGrn&&canManageGrn()&&tbody.id==="invRows"){
            const actions=node("div",null,"inv-document-actions");const edit=node("button",null,"inv-document-button inv-document-edit");setInventoryActionIcon(edit,"edit");edit.type="button";edit.onclick=()=>editVehicle(v);actions.append(edit);docs.append(actions);
          }else docs.classList.add("inv-empty-field");
          syncReverseSaleAction(docs,v);
          if(v.status==="available"&&canDeleteVehicles&&tbody.id==="invRows"){
            let actions=docs.querySelector(".inv-document-actions");
            if(!actions){actions=node("div",null,"inv-document-actions");docs.append(actions);}
            docs.classList.remove("inv-empty-field");
            const remove=node("button",null,"inv-document-button inv-delete-vehicle");setInventoryActionIcon(remove,"delete");remove.type="button";remove.onclick=()=>deleteVehicle(v);actions.append(remove);
          }
          let historyActions=docs.querySelector(".inv-document-actions");if(!historyActions){historyActions=node("div",null,"inv-document-actions");docs.append(historyActions);}historyActions.dataset.ndcForceMenu="";docs.classList.remove("inv-empty-field");const historyButton=node("button",null,"inv-document-button inv-history-button");setInventoryActionIcon(historyButton,"history");historyButton.type="button";historyButton.onclick=()=>showHistory(v.id);historyActions.append(historyButton);
          const transferPrint=node("button",null,"inv-document-button inv-transfer-print");setInventoryActionIcon(transferPrint,"transferPrint");transferPrint.type="button";transferPrint.onclick=()=>printLatestTransferReceipt(v);historyActions.append(transferPrint);
          tr.append(docs);tbody.append(tr);
        }
        void refreshDDPrintActions(tbody);
    }

    const branchLabel=id=>branches.find(b=>b.id===String(id))?.name||(id?"Unknown branch":"Not assigned");
    const dateTime=x=>x?new Date(x).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"}):"—";
    function printLatestTransferReceipt(v){
      if(document.body.classList.contains("ndc-deny-printDocuments"))return;
      const popup=window.open("","_blank");
      if(!popup){toast("Enable pop-ups to print the transfer receipt.");return;}
      popup.document.title="Latest stock transfer receipt";
      popup.document.body.textContent="Locating latest transfer for this vehicle…";
      void request(API_BASE+"/vehicles/"+encodeURIComponent(v.id||v.chassisNumber)+"/history",{cache:"no-store"}).then(data=>{
        if(popup.closed)return;
        const events=(data.history||[]).filter(e=>e.type==="manual_transfer"&&e.receiptNumber).sort((a,b)=>new Date(b.at||0)-new Date(a.at||0)||String(b.id).localeCompare(String(a.id)));
        if(!events.length){popup.close();toast("No manual stock transfer receipt exists for this vehicle.");return;}
        return printTransferReceipt(events[0],id=>data.branchNames?.[id]||branchLabel(id),popup);
      }).catch(error=>{if(!popup.closed)popup.close();toast(error.message||"Unable to find the latest transfer receipt.");});
    }
    async function showHistory(id){
      const dialog=node("dialog",null,"inv-dialog inv-history-dialog inv-vehicle-history"),content=node("div",null,"inv-history-content"),close=node("button","Close","secondary");
      close.type="button";close.onclick=()=>dialog.close();
      content.append(node("h2","Complete chassis history"),node("p","Loading stock and sale events…","muted"));
      const footer=node("div",null,"inv-history-footer");footer.append(close);dialog.append(content,footer);document.body.append(dialog);dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();
      try{
        const data=await request(API_BASE+"/vehicles/"+encodeURIComponent(id)+"/history",{cache:"no-store"});
        if(!dialog.isConnected)return;
        const v=data.vehicle||{},names=data.branchNames||{},b=id=>names[id]||branchLabel(id);
        const header=node("header",null,"inv-history-header"),meta=node("div",null,"inv-history-meta"),status=node("span",String(v.status||"Unknown").toUpperCase(),"inv-history-status");status.dataset.status=v.status||"";meta.append(node("span","Engine: "+(v.engineNumber||"—")),status);header.append(node("h2","Chassis: "+v.chassisNumber),meta);const layout=node("div",null,"inv-history-layout"),overview=node("section",null,"inv-history-overview"),timeline=node("section",null,"inv-history-timeline");layout.append(overview,timeline);content.replaceChildren(header,layout);
        const summary=node("div",null,"inv-history-summary");
        for(const [k,val] of [["Original GRN",b(v.originalBranchId)],["Current / last stock",b(v.stockBranchId)],["Selling branch",v.saleBranchId?b(v.saleBranchId):"—"]]){const box=node("div",null,"inv-history-summary-item");box.append(node("small",k),node("strong",val));summary.append(box);}
        overview.append(summary);
        const details=node("section",null,"inv-history-details");
        details.append(node("h3","GRN, stock and sale details"));
        const detailGrid=node("div",null,"inv-history-details-grid");
        const field=v.fields||{},customer=v.customer||{};
        const entries=[
          ["Chassis number",v.chassisNumber],["Engine number",v.engineNumber],
          ["Vehicle model",field.vehicleModel],["Variant",field.variant],
          ["Vehicle colour",field.vehicleColor],["Manufacturing month/year",field.manufacturingMonthYear],
          ["Fuel type",field.fuelType],["HSN code",field.hsnCode],
          ["Invoice amount",field.invoiceAmount],["Ex-showroom price",field.exShowroomPrice],
          [v.grnInferred?"GRN date (inferred)":"GRN recorded",dateTime(v.createdAt)],["Sale recorded",v.soldAt?dateTime(v.soldAt):"—"],
          ["Customer ID",customer.customerCode],["Customer name",customer.name],["Registration number",customer.registrationNumber],
          ["Customer phone",customer.mobileNumber]
        ];
        for(const [label,value] of entries){
          if(value===undefined||value===null||String(value).trim()==="")continue;
          const pair=node("div",null,"inv-history-detail");
          pair.append(node("small",label),node("strong",String(value)));detailGrid.append(pair);
        }
        details.append(detailGrid);overview.append(details);
        const historyActionsEnabled= document.body.classList.contains("ndc-apk-shell") || window.matchMedia("(min-width:1100px) and (hover: hover) and (pointer: fine)").matches;
        if(String(v.status||"").toLowerCase()==="sold"){
          const sourceRows=[$("invRows"),$("irRows")].filter(Boolean);
          const sourceRow=sourceRows.flatMap(rows=>Array.from(rows.querySelectorAll("tr[data-vehicle-id]"))).find(row=>row.dataset.vehicleId===String(v.id)||normalizeKey(row.cells[1]?.textContent)===normalizeKey(v.chassisNumber));
          const sourceActions=historyActionsEnabled?sourceRow?.querySelector(".inv-document-actions"):null;
          const actionPanel=node("section",null,"inv-history-actions");
          actionPanel.append(node("h3","Vehicle actions"));
          actionPanel.append(node("p","Print or download the customer documents and manage this sale.","muted"));
          const shortcuts=node("div",null,"inv-document-actions inv-history-action-buttons");
          const afterClose=fn=>{dialog.addEventListener("close",fn,{once:true});dialog.close();};
          if(sourceActions?.children.length){
            for(const sourceButton of Array.from(sourceActions.children)){
              if(sourceButton.classList.contains("inv-add-accessories")||sourceButton.classList.contains("inv-sale-print-action")||sourceButton.classList.contains("inv-reverse-sale")&&!canReverseSale)continue;
              const shortcut=sourceButton.cloneNode(true);
              shortcut.disabled=sourceButton.disabled;
              shortcut.addEventListener("click",()=>afterClose(()=>{if(sourceButton.isConnected)sourceButton.click();}));
              shortcuts.append(shortcut);
            }
          }else if(v.customer?.id){
            const customerId=String(v.customer.id);
            const downloadIcon='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>';
            for(const [type,label] of [["challan","Delivery challan"],["invoice","Invoice"]]){
              const button=node("button",null,"inv-document-button inv-document-"+type);button.type="button";button.title="Download "+label;button.setAttribute("aria-label",button.title);button.innerHTML=downloadIcon;button.append(node("span",label));
              button.onclick=()=>afterClose(()=>{void(async()=>{if(document.body.classList.contains("ndc-deny-printDocuments"))return;button.disabled=true;try{const result=await request("/api/upload-portal/customers/"+encodeURIComponent(customerId));if(!result.customer?._id)throw Error("Customer record unavailable.");if(!window.NDCVehicleReports)throw Error("Document tools unavailable. Refresh and retry.");await window.NDCVehicleReports.mountCustomer({customer:result.customer,request,downloadType:type,downloadBlob:(blob,filename)=>{const url=URL.createObjectURL(blob),a=node("a");a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}});}catch(e){toast(e.message||"Unable to prepare document.");}finally{button.disabled=false;}})();});
              shortcuts.append(button);
            }
            const zip=node("button",null,"inv-document-button inv-document-zip");zip.type="button";zip.title="Download uploaded documents as ZIP";zip.setAttribute("aria-label",zip.title);zip.innerHTML=downloadIcon;zip.append(node("span","ZIP"));
            zip.onclick=()=>afterClose(()=>{void(async()=>{zip.disabled=true;try{const encoded=encodeURIComponent(customerId),result=await request("/api/upload-portal/customers/"+encoded),customer=result.customer;if(!customer)throw Error("Customer record unavailable.");const blob=await request("/api/upload-portal/customers/"+encoded+"/documents.zip",{},true);const safe=value=>String(value||"customer").normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_+|_+$/g,"").slice(0,80)||"customer";const filename=safe(customer.customerName)+"_"+safe(customer.chassisNumber)+".zip";if(typeof window.NdcDownload?.save==="function"){const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});window.NdcDownload.save(dataUrl,filename);}else{const url=URL.createObjectURL(blob),a=node("a");a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}}catch(e){toast(e.message||"Unable to download ZIP.");}finally{zip.disabled=false;}})();});
            shortcuts.append(zip);
          }
          if(v.customer?.id)appendSalePrintActions(shortcuts,v.customer.id);
          if(accessories&&canManageAccessories()&&v.customer?.id){const add=node("button","Add Accessories","inv-document-button inv-add-accessories");add.type="button";add.onclick=()=>afterClose(()=>openAccessories(v.customer));shortcuts.append(add);}
          if(canReverseSale&&v.customer?.id&&!shortcuts.querySelector(".inv-reverse-sale")){
            const reverse=node("button",null,"inv-document-button inv-reverse-sale");setInventoryActionIcon(reverse,"reverse");reverse.type="button";reverse.onclick=()=>afterClose(()=>reverseSale(v));shortcuts.append(reverse);
          }
          if(shortcuts.children.length){actionPanel.append(shortcuts);overview.append(actionPanel);void refreshDDPrintActions(shortcuts);}
        }
        if(v.status==="available"&&v.id){
          const actionPanel=node("section",null,"inv-history-actions");
          const shortcuts=node("div",null,"inv-document-actions inv-history-action-buttons");
          const afterClose=fn=>{dialog.addEventListener("close",fn,{once:true});dialog.close();};
          if(canCreateGrn&&canManageGrn()){
            const edit=node("button",null,"inv-document-button inv-document-edit");
            setInventoryActionIcon(edit,"edit");edit.type="button";edit.onclick=()=>afterClose(()=>editVehicle(v));shortcuts.append(edit);
          }
          if(canDeleteVehicles){
            const remove=node("button",null,"inv-document-button inv-delete-vehicle");
            setInventoryActionIcon(remove,"delete");remove.type="button";remove.onclick=()=>afterClose(()=>deleteVehicle(v));shortcuts.append(remove);
          }
          if(shortcuts.children.length){actionPanel.append(node("h3","Vehicle actions"),shortcuts);overview.append(actionPanel);}
        }
        timeline.append(node("h3","Chronological event history"));
        const line=node("ol",null,"inv-history-list");
        for(const e of data.history||[]){
          const item=node("li",null,"inv-history-event");
          const type=String(e.type||"").toLowerCase();item.dataset.tone=/revers|cancel|delet|remov/.test(type)?"danger":type==="grn"?"receipt":type==="sale"||type==="automatic_interbranch_sale"?"sale":type==="manual_transfer"?"transfer":/edit|updat|correct/.test(type)?"edit":"neutral";
          const name=({grn:e.inferred?"GRN inferred from customer record":"GRN received",manual_transfer:"Manual stock transfer",automatic_interbranch_sale:"Automatic interbranch sale credit",sale:"Sold to customer",sale_reversal:"Sale cancelled / stock restored",vehicle_deleted:"Vehicle deleted",deletion:"Vehicle deleted",stock_deleted:"Stock deleted"})[e.type]||e.type;
          const head=node("div",null,"inv-history-event-head");head.append(node("strong",name),node("time",dateTime(e.at)));item.append(head);
          if(e.fromBranchId||e.toBranchId)item.append(node("p",(e.fromBranchId?b(e.fromBranchId):"—")+" → "+(e.toBranchId?b(e.toBranchId):"—")));
          if(e.customerName)item.append(node("p","Customer: "+e.customerName));
          if(e.reason)item.append(node("p",e.reason,"muted"));
          item.append(node("small","Performed by: "+(e.actor||"Historical record")));
          if(type==="manual_transfer"){
            const print=node("button","Print receipt"+(e.receiptNumber?" · "+e.receiptNumber:""),"secondary inv-history-transfer-print");
            print.type="button";print.setAttribute("aria-label","Print transfer receipt "+(e.receiptNumber||e.id));
            print.onclick=()=>void printTransferReceipt(e,b);item.append(print);
          }
          line.append(item);
        }
        if(!line.children.length)line.append(node("li","No recorded events for this chassis."));
        timeline.append(line);
      }catch(error){content.replaceChildren(node("h2","Vehicle history"),node("p",error.message||"Unable to load history."));}
    }
    let transferPage=1,transferRequest=0,transferTimer,transferCache=null,transferCachePromise=null,transferCacheVersion=0;
    function setTransferPeriodDates(){
      const period=$("invTransferPeriod").value,date=new Date(Date.now()+19800000),today=date.toISOString().slice(0,10),shift=days=>new Date(date.getTime()+days*86400000).toISOString().slice(0,10);
      let from=today,to=today;
      if(period==="yesterday")from=to=shift(-1);
      if(period==="week")from=shift(-6);
      if(period==="month")from=today.slice(0,7)+"-01";
      if(period==="previous"){const end=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),0));to=end.toISOString().slice(0,10);from=to.slice(0,7)+"-01";}
      if(period==="all")from=to="";
      if(period!=="custom"){$("invTransferDateFrom").value=from;$("invTransferDateTo").value=to;}
      $("invTransferDateFrom").disabled=$("invTransferDateTo").disabled=period!=="custom";
    }
    async function getTransferCache(force=false){
      if(force){transferCache=null;transferCachePromise=null;transferCacheVersion++;}
      if(transferCache && Date.now()-transferCache.cachedAt<60000)return transferCache;
      if(transferCachePromise)return transferCachePromise;
      const version=transferCacheVersion;
      const task=(async()=>{
        const params=new URLSearchParams({page:"1",limit:"100"});
        const first=await request(API_BASE+"/transfers?"+params,{cache:"no-store"});
        const events=[...(first.transfers||[])],limit=Math.max(1,Number(first.limit)||100),pages=Math.ceil((Number(first.total)||0)/limit);
        for(let p=2;p<=pages;p++){params.set("page",String(p));const data=await request(API_BASE+"/transfers?"+params,{cache:"no-store"});events.push(...(data.transfers||[]));}
        const result={events,total:events.length};
        result.cachedAt=Date.now();if(version===transferCacheVersion)transferCache=result;
        return result;
      })();
      transferCachePromise=task;
      try{return await task;}finally{if(transferCachePromise===task)transferCachePromise=null;}
    }
    function filteredTransferEvents(cache){
      const query=normalizeKey($("invTransferSearch").value),type=$("invTransferType").value,period=$("invTransferPeriod").value;
      const from=period==="all"?"":$("invTransferDateFrom").value,to=period==="all"?"":$("invTransferDateTo").value;
      return cache.events.filter(e=>{
        if(type&&e.type!==type)return false;
        if(query&&!normalizeKey(e.chassisNumber).includes(query)&&!normalizeKey(e.receiptNumber).includes(query))return false;
        if(from||to){const day=new Date(new Date(e.at).getTime()+19800000).toISOString().slice(0,10);if((from&&day<from)||(to&&day>to))return false;}
        return true;
      });
    }
    async function exportTransferHistory(){
      const from=$("invTransferDateFrom").value,period=$("invTransferPeriod").value;
      if(period!=="all"&&(!$("invTransferDateTo").value||!from||from>$("invTransferDateTo").value)){$("invTransferStatus").textContent="Select a valid date range.";return;}
      $("invTransferExcel").disabled=true;$("invTransferStatus").textContent="Preparing Excel export from cached history…";
      try{
        const exportEvents=filteredTransferEvents(await getTransferCache());
        const rows=[["S.No.","Date","Receipt number","Chassis","Event","From branch","To branch","Employee","Reason"]];
        for(const [i,e] of exportEvents.entries()){const typeLabel=({manual_transfer:"Stock transferred",automatic_interbranch_sale:"Interbranch sale",sale_reversal:"Sale reversed"})[e.type]||e.type;rows.push([String(i+1),dateTime(e.at),e.receiptNumber||"",e.chassisNumber,typeLabel,branchLabel(e.fromBranchId),branchLabel(e.toBranchId),e.actor||"",e.reason||""]);}
        const csv="\uFEFF"+rows.map(row=>row.map(escapeCsv).join(",")).join("\r\n"),blob=new Blob([csv],{type:"text/csv;charset=utf-8"}),filename="NDC-Transfer-History-"+(from||"all-time")+".csv";
        if(window.NdcDownload?.save){const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});window.NdcDownload.save(data,filename);}
        else{const url=URL.createObjectURL(blob),a=node("a");a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
        $("invTransferStatus").textContent=exportEvents.length+" ledger events exported from cache.";
      }catch(error){$("invTransferStatus").textContent=error.message||"Unable to export transfer history.";}
      finally{$("invTransferExcel").disabled=false;}
    }
    setTransferPeriodDates();
    $("invTransferPeriod").onchange=()=>{setTransferPeriodDates();transferPage=1;void loadTransfers();};
    $("invTransferDateFrom").onchange=$("invTransferDateTo").onchange=()=>{if($("invTransferPeriod").value!=="custom")$("invTransferPeriod").value="custom";$("invTransferDateFrom").disabled=$("invTransferDateTo").disabled=false;transferPage=1;void loadTransfers();};
    $("invTransferRefresh").onclick=()=>{transferPage=1;void loadTransfers(true);};
    $("invTransferExcel").onclick=()=>void exportTransferHistory();
    async function printTransferReceipt(e,branchFormatter=branchLabel,popup=null){

              if(document.body.classList.contains("ndc-deny-printDocuments"))return;
              const win=popup||window.open("","_blank");
              if(!win){toast("Enable pop-ups to print the transfer receipt.");return;}
              const doc=win.document;doc.title="Vehicle transfer receipt";
              doc.body.textContent="Preparing transfer receipt…";
              let dealer={};
              try{dealer=(await request("/api/upload-portal/sales/prices",{cache:"no-store"})).dealer||{};}catch(error){console.warn("Dealer print header unavailable:",error.message);}
              if(win.closed)return;
              doc.body.replaceChildren();
              const style=doc.createElement("style");
              style.textContent=`
      @page { size: A4 portrait; margin: 9mm; }
      * { box-sizing: border-box; }
      body { font-family: Arial, Helvetica, sans-serif; color: #252525; background: #e9e9eb; margin: 0; padding: 16px; font-size: 11px; line-height: 1.3; }
      .docket-content { --docket-density: 1; position: relative; z-index: 1; background: #fff; width: 190mm; max-width: 100%; margin: 0 auto; padding: calc(4mm + 1mm * var(--docket-density)); font-size: calc(11px + 1px * var(--docket-density)); line-height: calc(1.3 + .08 * var(--docket-density)); box-shadow: 0 5px 24px #0002; }
      .docket-content.docket-measuring { width: 190mm; max-width: none; }
      .docket-measuring .docket-print-action { display: none !important; }
      .docket-header { display: flex; justify-content: space-between; align-items: start; gap: 20px; border-bottom: 2px solid #b58e36; padding-bottom: calc(7px + 5px * var(--docket-density)); }
      .dealer-name { font-size: calc(20px + 2px * var(--docket-density)); line-height: 1.15; font-weight: 800; margin: 0 0 4px; overflow-wrap: anywhere; }
      .dealer-meta, .docket-note { color: #505050; white-space: pre-wrap; overflow-wrap: anywhere; font-size: calc(10px + 1px * var(--docket-density)); }
      .document-kind { text-transform: uppercase; letter-spacing: .6px; font-weight: 800; color: #87651d; font-size: calc(11px + 1px * var(--docket-density)); text-align: right; }
      .document-number { font-size: calc(11px + .5px * var(--docket-density)); font-weight: 800; text-align: right; margin-top: 3px; overflow-wrap: anywhere; }
      .document-date { text-align: right; color: #555; font-size: calc(10px + 1px * var(--docket-density)); }
      .docket-header > div { min-width: 0; }
      .docket-header > div:first-child { flex: 1 1 65%; }
      .docket-header > div:last-child { flex: 0 1 32%; }
      .docket-title { font-size: calc(15px + 2px * var(--docket-density)); line-height: 1.2; font-weight: 800; margin: calc(9px + 5px * var(--docket-density)) 0 4px; }
      .docket-meta { color: #555; margin-bottom: calc(3px + 2px * var(--docket-density)); font-size: calc(10px + 1px * var(--docket-density)); }
      .docket-section { margin-top: calc(8px + 6px * var(--docket-density)); }
      .docket-section h3 { margin: 0 0 calc(4px + 3px * var(--docket-density)); font-size: calc(10px + 1px * var(--docket-density)); font-weight: 800; text-transform: uppercase; letter-spacing: .65px; color: #82621c; border-bottom: 1px solid #baa87c; padding-bottom: calc(3px + 2px * var(--docket-density)); break-after: avoid; }
      .docket-fields { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: calc(3px + 4px * var(--docket-density)) calc(10px + 5px * var(--docket-density)); }
      .docket-field { min-width: 0; }
      .docket-field-wide { grid-column: 1 / -1; }
      .docket-label { display: block; color: #595959; font-size: calc(9px + 1px * var(--docket-density)); text-transform: uppercase; letter-spacing: .2px; margin-bottom: calc(1px * var(--docket-density)); }
      .docket-value { font-size: calc(11px + 1px * var(--docket-density)); font-weight: 600; overflow-wrap: anywhere; white-space: pre-wrap; }
      .docket-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: calc(10.5px + 1px * var(--docket-density)); }
      .docket-table th, .docket-table td { text-align: left; padding: calc(3px + 2px * var(--docket-density)) calc(6px + 2px * var(--docket-density)); border: 1px solid #d8d3c7; vertical-align: top; overflow-wrap: anywhere; }
      .docket-table th { font-size: calc(9.5px + 1px * var(--docket-density)); background: #f5f1e6; font-weight: 700; color: #594319; }
      .docket-price-table th:nth-child(odd) { width: 31%; }
      .docket-price-table th:nth-child(even) { width: 19%; }
      .docket-table .docket-amount { text-align: right; white-space: nowrap; font-weight: 700; font-variant-numeric: tabular-nums; }
      .docket-receipt-table th:first-child { width: 17%; }
      .docket-receipt-table th:nth-child(2) { width: 61%; }
      .docket-receipt-table th:last-child { width: 22%; }
      .docket-total { margin-top: calc(5px + 3px * var(--docket-density)); padding: calc(5px + 4px * var(--docket-density)) 10px; background: #f5f1e6; border: 1px solid #c1ab74; border-left: 3px solid #b58e36; display: flex; justify-content: space-between; gap: 8px; align-items: center; font-size: calc(13px + 2px * var(--docket-density)); font-weight: 800; }
      .docket-amount-words { margin: 4px 0 0; padding: 3px 10px; font-weight: 600; font-size: calc(10px + 1px * var(--docket-density)); overflow-wrap: anywhere; break-inside: avoid; }
      .docket-badges { display: flex; gap: 6px; flex-wrap: wrap; margin: calc(3px + 2px * var(--docket-density)) 0; }
      .docket-badge { border: 1px solid #c1ab74; color: #77571a; padding: calc(1px + 1px * var(--docket-density)) 7px; border-radius: 4px; font-weight: 700; font-size: calc(9px + .5px * var(--docket-density)); }
      .docket-note { margin: calc(4px + 3px * var(--docket-density)) 0 0; }
      .docket-signatures { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 18px; margin-top: calc(24px + 14px * var(--docket-density)); text-align: center; }
      .docket-signatures div { border-top: 1px solid #666; padding-top: calc(3px + 2px * var(--docket-density)); font-size: calc(10px + 1px * var(--docket-density)); }
      .docket-receipt-signature { grid-template-columns: repeat(2,minmax(0,1fr)); width: 100%; margin-left: 0; gap: 24%; }
      .docket-print-action { display: block; margin: 0 auto 9px; padding: 7px 16px; font-weight: 700; border: 0; border-radius: 6px; background: #b89445; color: #151515; cursor: pointer; }
      .docket-watermark { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; transform: rotate(-35deg); font: bold 62px Arial; letter-spacing: 3px; color: rgba(120,120,120,.16); z-index: 2; pointer-events: none; white-space: nowrap; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
      @media print {
        body { background: #fff; padding: 0; }
        .docket-content { width: 190mm; max-width: none; box-shadow: none; zoom: var(--docket-print-scale,1); }
        .docket-print-action { display: none !important; }
        .docket-header, .docket-total, .docket-signatures, .docket-table tr { break-inside: avoid; }
      }
    
                .transfer-fields { grid-template-columns: repeat(2,minmax(0,1fr)); }
                .transfer-receipt .docket-section { break-inside: avoid; }
              `;
              doc.head.append(style);
              const add=(parent,tag,value,cls)=>{const el=doc.createElement(tag);if(value!=null)el.textContent=String(value);if(cls)el.className=cls;parent.append(el);return el;};
              const action=add(doc.body,"button","Print / Save as PDF","docket-print-action");action.type="button";action.onclick=()=>win.print();
              const content=add(doc.body,"main",null,"docket-content transfer-receipt");
              const header=add(content,"header",null,"docket-header"),identity=add(header,"div"),meta=add(header,"div");
              add(identity,"h1",dealer.name||"Dealership","dealer-name");
              add(identity,"div",[dealer.address,dealer.phone,dealer.gstin?"GSTIN: "+dealer.gstin:""].filter(Boolean).join("\n"),"dealer-meta");
              add(meta,"div","Stock transfer receipt","document-kind");
              add(meta,"div",e.receiptNumber||e.id||"—","document-number");
              add(meta,"div",dateTime(e.at),"document-date");
              add(content,"h2","VEHICLE TRANSFER RECEIPT","docket-title");
              add(content,"div","Interbranch stock movement","docket-meta");
              const fields=(title,pairs)=>{const section=add(content,"section",null,"docket-section");add(section,"h3",title);const grid=add(section,"div",null,"docket-fields transfer-fields");for(const [key,value,wide] of pairs){const field=add(grid,"div",null,"docket-field"+(wide?" docket-field-wide":""));add(field,"span",key,"docket-label");add(field,"div",value||"—","docket-value");}};
              const vehicle=e.vehicleDetails||{};
              const fuel=({petrol:"Petrol",ethanol:"Ethanol",electric:"Electric (EV)"})[vehicle.fuelType]||vehicle.fuelType;
              fields("Vehicle details",[["Model",vehicle.vehicleModel],["Variant",vehicle.variant],["Colour",vehicle.vehicleColor],["Fuel type",fuel],["Chassis number",e.chassisNumber],["Engine number",vehicle.engineNumber],["Manufacturing month / year",vehicle.manufacturingMonthYear,true]]);
              if(e.vehicleDetailsSource==="inventory")add(content,"p","Historical receipt: vehicle details retrieved from the available inventory record.","docket-note");
              if(!e.vehicleDetails)add(content,"p","Vehicle details unavailable for this receipt.","docket-note");
              fields("Transfer details",[["Dispatch branch",branchFormatter(e.fromBranchId)],["Receiving branch",branchFormatter(e.toBranchId)],["Transferred by",e.actor,true],["Transfer reason",e.reason,true]]);
              const signatures=add(content,"div",null,"docket-signatures docket-receipt-signature");
              add(signatures,"div","Dispatch signature");add(signatures,"div","Receiving signature");
              win.focus();

    }
    async function loadTransfers(force=false){
      if(!canCreateGrn)return;
      const rows=$("invTransferRows");rows.replaceChildren();$("invTransferStatus").textContent=transferCache?"Filtering cached transfers…":"Loading transfer history…";
      const seq=++transferRequest,period=$("invTransferPeriod").value,from=$("invTransferDateFrom").value,to=$("invTransferDateTo").value;
      if(period!=="all"&&(!from||!to||from>to)){$("invTransferStatus").textContent="Select a valid date range.";return;}
      try{
        const cache=await getTransferCache(force);
        if(seq!==transferRequest||root.hidden||root.dataset.mode!=="inventory")return;
        const events=filteredTransferEvents(cache),totalPages=Math.max(1,Math.ceil(events.length/10));
        if(transferPage>totalPages)transferPage=totalPages;
        const start=(transferPage-1)*10,visible=events.slice(start,start+10);
        for(const [index,e] of visible.entries()){
          const tr=node("tr"),label=({manual_transfer:"Stock transferred",automatic_interbranch_sale:"Interbranch sale",sale_reversal:"Sale reversed"})[e.type]||e.type;
          tr.append(node("td",String(start+index+1),"inv-serial"));
          for(const value of [dateTime(e.at),e.receiptNumber||"—",e.chassisNumber,label,branchLabel(e.fromBranchId),branchLabel(e.toBranchId),e.actor||"—",e.reason||"—"])tr.append(node("td",value));
          const cell=node("td"),button=node("button",null,"inv-document-button inv-history-button");cell.dataset.ndcForceMenu="";
          setInventoryActionIcon(button,"history");button.type="button";button.onclick=()=>showHistory(e.chassisNumber);cell.append(button);
          if(e.type==="manual_transfer"){
            const print=node("button","Print receipt","secondary");print.type="button";
            print.onclick=()=>void printTransferReceipt(e);cell.append(print);
          }
          tr.append(cell);rows.append(tr);
        }
        if(!rows.children.length){const tr=node("tr"),td=node("td",events.length?"No entries on this page.":"No transfers or cross-branch sale events match these filters.");td.colSpan=10;tr.append(td);rows.append(tr);}
        $("invTransferStatus").textContent=(events.length?(start+1)+"–"+Math.min(start+10,events.length)+" of ":"")+events.length+" matching ledger events · "+cache.total+" cached";
        $("invTransferPage").textContent="Page "+transferPage+" of "+totalPages;
        $("invTransferPrev").disabled=transferPage<=1;
        $("invTransferNext").disabled=transferPage>=totalPages;
      }catch(error){if(seq!==transferRequest||root.hidden)return;$("invTransferStatus").textContent=error.message||"Unable to load transfers.";}
    }
    $("invTransferSearch").oninput=()=>{clearTimeout(transferTimer);transferPage=1;transferTimer=setTimeout(()=>void loadTransfers(),300);};
    $("invTransferType").onchange=()=>{transferPage=1;void loadTransfers();};
    $("invTransferPrev").onclick=()=>{if(transferPage>1){transferPage--;void loadTransfers();}};
    $("invTransferNext").onclick=()=>{transferPage++;void loadTransfers();};
    $("invHistoryLookup").onclick=()=>{const key=normalizeKey($("invHistoryChassis").value);if(key.length!==17){toast("Enter the full 17-character chassis number.");return;}void showHistory(key);};
    $("invHistoryChassis").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();$("invHistoryLookup").click();}});
    let transferSource="",transferChassis="",lookupSequence=0,transferBusy=false;
    function refreshTransferDestinations(){
      const select=$("invTransferTo"),current=select.value;
      select.replaceChildren(new Option("Select destination branch",""));
      if(transferSource)for(const branch of branches)if(String(branch.id).toLowerCase()!==transferSource)select.add(new Option(branch.name,branch.id));
      select.value=[...select.options].some(o=>o.value===current)?current:"";
      select.disabled=!transferSource||select.options.length<2||transferBusy;
      $("invTransferSave").disabled=select.disabled||!select.value;
    }
    $("invTransferTo").onchange=refreshTransferDestinations;
    $("invTransferChassis").addEventListener("input",async()=>{
      const seq=++lookupSequence,key=normalizeKey($("invTransferChassis").value),from=$("invTransferFrom");
      transferSource=transferChassis="";from.value="";refreshTransferDestinations();
      if(key.length!==17)return;
      from.value="Looking up chassis…";
      try{
        const data=await request(API_BASE+"/vehicles/"+encodeURIComponent(key)+"/history",{cache:"no-store"});
        if(seq!==lookupSequence)return;
        if(data.vehicle.status!=="available"){from.value="Vehicle not available";return;}
        const ho=branches.find(b=>b.name.trim().toLowerCase()==="ho");
        const source=String(data.vehicle.stockBranchId||data.vehicle.branchId||ho?.id||"").toLowerCase();
        if(!branches.some(b=>String(b.id).toLowerCase()===source)){from.value="Stock branch unavailable";return;}
        transferSource=source;transferChassis=key;from.value=branchLabel(source);refreshTransferDestinations();
      }catch(e){if(seq===lookupSequence)from.value="Chassis not found";}
    });
    refreshTransferDestinations();
    $("invTransferForm").onsubmit=async e=>{
      e.preventDefault();if(!canCreateGrn||transferBusy)return;
      const key=normalizeKey($("invTransferChassis").value),destination=$("invTransferTo").value;
      if(!transferSource||transferChassis!==key||!destination||destination.toLowerCase()===transferSource){toast("Select a different destination after chassis lookup.");return;}
      transferBusy=true;refreshTransferDestinations();$("invTransferStatus").textContent="Transferring vehicle…";
      try{
        await request(API_BASE+"/transfers",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
          chassisNumber:key,toBranchId:destination,reason:$("invTransferReason").value.trim()
        })});
        ++lookupSequence;transferSource=transferChassis="";
        $("invTransferForm").reset();$("invTransferFrom").value="";
        toast("Stock transfer recorded.");transferPage=1;await Promise.all([loadStock(true),loadTransfers(true)]);
      }catch(error){$("invTransferStatus").textContent=error.message||"Transfer failed.";toast(error.message||"Transfer failed");}
      finally{transferBusy=false;refreshTransferDestinations();}
    };
    $("invTransferRefresh").onclick=()=>{transferPage=1;void loadTransfers(true);};
    function deleteVehicle(v){
      if(!canDeleteVehicles||v.status!=="available")return;
      const dialog=node("dialog",null,"inv-dialog inv-history-dialog"),form=node("form"),title=node("h2","Permanently delete vehicle");
      const guidance=node("p","Delete "+v.chassisNumber+" from available inventory and permanently remove its vehicle movement history. Customer records are not deleted.","muted");
      const warning=node("p","This action cannot be reversed.","inv-delete-warning");
      const label=node("label","Reason for deletion"),reason=input("text","invDeletionReason","Explain why this vehicle is being deleted");reason.required=true;reason.minLength=8;reason.maxLength=300;label.append(reason);
      const actions=node("div",null,"inv-dialog-actions"),cancel=node("button","Cancel","secondary"),save=node("button","Delete vehicle","primary inv-delete-confirm"),status=node("p","","muted");status.setAttribute("role","alert");
      cancel.type="button";cancel.onclick=()=>dialog.close();save.type="submit";actions.append(cancel,save);form.append(title,guidance,warning,label,status,actions);dialog.append(form);document.body.append(dialog);
      dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();
      form.onsubmit=async e=>{e.preventDefault();const why=reason.value.trim();if(why.length<8){status.textContent="Enter a reason of at least 8 characters.";return;}save.disabled=cancel.disabled=true;
        try{await request(API_BASE+"/vehicles/"+encodeURIComponent(v.id)+"/delete",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({reason:why})});dialog.close();toast("Vehicle and movement history deleted.");transferPage=1;await Promise.all([loadStock(true),loadTransfers(true)]);}
        catch(error){status.textContent=error.message||"Deletion failed.";save.disabled=cancel.disabled=false;}
      };
    }
    async function refreshAfterSaleReversal(){
      transferPage=1;
      const tasks=[loadStock(true),loadTransfers(true)];
      if(!root.hidden&&root.dataset.mode==="reports"&&generatedReportParams)tasks.push(loadPreview());
      else{++previewSeq;++previewFilterSeq;previewFetching=false;reportPreviewCache=null;}
      await Promise.all(tasks);
    }
    function reverseSale(v){
      if(!canReverseSale||v.status!=="sold"||!v.customer?.id)return;
      const dialog=node("dialog",null,"inv-dialog inv-history-dialog"),form=node("form"),title=node("h2","Reverse vehicle sale");
      const guidance=node("p","Restore "+v.chassisNumber+" to its last stock branch. Existing tax invoices require a formal cancellation / credit note and cannot be reversed here.","muted");
      const reason=input("text","invReversalReason","Explain why the sale is cancelled");reason.required=true;reason.minLength=8;reason.maxLength=300;
      const actions=node("div",null,"inv-dialog-actions"),cancel=node("button","Cancel","secondary"),save=node("button","Confirm reversal","primary");
      cancel.type="button";cancel.onclick=()=>dialog.close();save.type="submit";actions.append(cancel,save);form.append(title,guidance,reason,actions);dialog.append(form);document.body.append(dialog);
      dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();
      form.onsubmit=async e=>{e.preventDefault();save.disabled=true;try{
        await request(API_BASE+"/vehicles/"+encodeURIComponent(v.id)+"/reverse-sale",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({reason:reason.value.trim()})});
        dialog.close();toast("Sale reversal recorded and vehicle restored.");await refreshAfterSaleReversal();
      }catch(error){toast(error.message||"Reversal denied.");save.disabled=false;}};
    }
    function setStockPeriodDates(){
      const period=$("invStockPeriod").value,date=new Date(Date.now()+19800000),today=date.toISOString().slice(0,10),shift=days=>new Date(date.getTime()+days*86400000).toISOString().slice(0,10);
      let from=today,to=today;
      if(period==="yesterday")from=to=shift(-1);
      if(period==="week")from=shift(-6);
      if(period==="month")from=today.slice(0,7)+"-01";
      if(period==="previous"){const end=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),0));to=end.toISOString().slice(0,10);from=to.slice(0,7)+"-01";}
      if(period==="all")from=to="";
      if(period!=="custom"){$("invStockFrom").value=from;$("invStockTo").value=to;}
      $("invStockFrom").disabled=$("invStockTo").disabled=false;
    }
    async function exportStockExcel(){
      const from=$("invStockFrom").value,to=$("invStockTo").value,period=$("invStockPeriod").value;
      if((from&&to&&from>to)||(period!=="all"&&!from&&!to)){$("invStockInfo").textContent="Select a valid date range.";return;}
      const status=$("invStatus").value,type=status==="available"?"available":status==="sold"?"sold":"all";
      const params=new URLSearchParams({format:"xlsx",type,from,to,branchId:$("invStockBranch").value});
      $("invStockExcel").disabled=true;$("invStockInfo").textContent="Preparing Excel export…";
      try{
        const blob=await request(API_BASE+"/report?"+params,{},true);
        const filename="NDC-Vehicle-Stock-"+type+"-"+(from||"all-time")+".xlsx";
        if(window.NdcDownload?.save){const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});window.NdcDownload.save(data,filename);}
        else{const url=URL.createObjectURL(blob),a=node("a");a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
        $("invStockInfo").textContent="Excel export prepared.";
      }catch(error){if(seq!==stockRequest||root.hidden)return;$("invStockInfo").textContent=error.message||"Unable to export the stock register.";}
      finally{$("invStockExcel").disabled=false;}
    }
    $("invStockPeriod").value="all";
    setStockPeriodDates();
    $("invStockPeriod").onchange=()=>{setStockPeriodDates();page=1;void loadStock();};
    $("invStockFrom").onchange=$("invStockTo").onchange=()=>{const from=$("invStockFrom").value,to=$("invStockTo").value;$("invStockPeriod").value=from||to?"custom":"all";$("invStockFrom").disabled=$("invStockTo").disabled=false;page=1;void loadStock();};
    $("invStockRefresh").onclick=()=>{page=1;void loadStock(true);};
    $("invStockExcel").onclick=()=>void exportStockExcel();
    async function getStockCache(force=false){
      if(force){stockCache=null;stockCachePromise=null;stockCacheVersion++;}
      if(stockCache && Date.now()-stockCache.cachedAt<60000)return stockCache;
      if(stockCachePromise)return stockCachePromise;
      const version=stockCacheVersion;
      const task=(async()=>{
        const params=new URLSearchParams({page:"1",limit:"100"});
        const first=await request(API_BASE+"/vehicles?"+params,{cache:"no-store"});
        const vehicles=[...(first.vehicles||[])],limit=Math.max(1,Number(first.limit)||100),pages=Math.ceil((Number(first.total)||0)/limit);
        for(let p=2;p<=pages;p++){params.set("page",String(p));const data=await request(API_BASE+"/vehicles?"+params,{cache:"no-store"});vehicles.push(...(data.vehicles||[]));}
        const result={vehicles,counts:first.counts||{available:0,sold:0},total:vehicles.length};
        result.cachedAt=Date.now();if(version===stockCacheVersion)stockCache=result;
        return result;
      })();
      stockCachePromise=task;
      try{return await task;}finally{if(stockCachePromise===task)stockCachePromise=null;}
    }
    function filteredStockVehicles(cache){
      const status=$("invStatus").value,branchId=$("invStockBranch").value,search=$("invSearch").value.trim().toLocaleLowerCase();
      const period=$("invStockPeriod").value,from=period==="all"?"":$("invStockFrom").value,to=period==="all"?"":$("invStockTo").value;
      return cache.vehicles.filter(v=>{
        if(status&&v.status!==status)return false;
        const branch=v.status==="sold"?(v.saleBranchId||v.branchId):(v.stockBranchId||v.branchId);
        if(branchId&&String(branch||"")!==branchId)return false;
        if(search&&!([v.chassisNumber,v.engineNumber,v.fields?.vehicleModel,v.fields?.variant,v.customer?.name,v.customer?.customerCode,v.customer?.registrationNumber].some(value=>String(value||"").toLocaleLowerCase().includes(search))))return false;
        if(from||to){const date=v.soldAt||v.createdAt;if(!date)return false;const day=new Date(new Date(date).getTime()+19800000).toISOString().slice(0,10);if((from&&day<from)||(to&&day>to))return false;}
        return true;
      });
    }
    async function loadStock(force=false) {
      const seq=++stockRequest,period=$("invStockPeriod").value,from=$("invStockFrom").value,to=$("invStockTo").value;
      if((from&&to&&from>to)||(period!=="all"&&!from&&!to)){$("invStockInfo").textContent="Select a valid date range.";return;}
      $("invStockInfo").textContent = stockCache?"Filtering cached stock…":"Loading stock...";
      try {
        const cache=await getStockCache(force);
        if(root.hidden||root.dataset.mode!=="inventory"||seq!==stockRequest)return;
        const matches=filteredStockVehicles(cache);
        lastPage=Math.max(1,Math.ceil(matches.length/10));if(page>lastPage)page=lastPage;
        const data={vehicles:matches,total:matches.length,limit:Math.max(1,matches.length),counts:cache.counts};
        $("invAvailable").textContent=cache.counts.available;
        $("invSold").textContent=cache.counts.sold;
        renderRows($("invRows"),data,1);window.NdcTable?.refresh?.();
        $("invStockInfo").textContent=matches.length+" matching vehicles · "+cache.counts.available+" available, "+cache.counts.sold+" sold";
        $("invPage").textContent="Page "+page+" of "+lastPage;
        $("invPrev").disabled=page<=1;$("invNext").disabled=page>=lastPage;
      }catch(error){$("invStockInfo").textContent=error.message||"Unable to load stock.";}
    }
    $("invStatus").onchange = $("invStockBranch").onchange = () => { page = 1; void loadStock(); };
    $("invSearch").oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { page = 1; void loadStock(); }, 300); };
    $("invPrev").onclick = () => { if (page > 1) { page--; void loadStock(); } };
    $("invNext").onclick = () => { if (page < lastPage) { page++; void loadStock(); } };
    $("invReload").onclick = async () => { try { await loadMeta(); await Promise.all([loadStock(true),loadTransfers(true)]); } catch (error) { toast(error.message); } };
    async function chooseVehicle(matches) {
      if (matches.length === 1) return matches[0];
      return new Promise(resolve => {
        const dialog = node("dialog", null, "inv-dialog"); const wrap = node("div");
        wrap.append(node("h2", "Select matching vehicle"), node("p", "Multiple vehicles end with the same five characters. Choose the correct chassis."));
        for (const vehicle of matches) {
          const button = node("button", vehicle.chassisNumber + " · " + (vehicle.fields.vehicleModel || vehicle.engineNumber), "inv-choice");
          button.type = "button"; button.onclick = () => { resolve(vehicle); dialog.close(); };
          wrap.append(button);
        }
        const cancel = node("button", "Cancel", "secondary"); cancel.onclick = () => { resolve(null); dialog.close(); };
        wrap.append(cancel); dialog.append(wrap); document.body.append(dialog);
        dialog.addEventListener("cancel", () => resolve(null));
        dialog.addEventListener("close", () => { dialog.remove(); resolve(null); }, { once: true }); dialog.showModal();
      });
    }
    async function lookup(last5) {
      const data = await request(API_BASE + "/lookup?last5=" + encodeURIComponent(last5), { cache: "no-store" });
      if (data.truncated) { toast("Too many vehicles match these digits. Enter the full chassis number."); return null; }
      if (!data.matches.length) { toast("Vehicle not found. Enter details manually."); return null; }
      return chooseVehicle(data.matches);
    }
    const accessories=window.NdcAccessories?.create({request,parseCsv,withLoadingBarrier});
    const accessoryNav=node("div",null,"inv-switch inv-inventory-nav");
    const vehiclesTab=node("button","Vehicles"),accessoryTab=node("button","Accessories");
    vehiclesTab.type=accessoryTab.type="button";accessoryNav.append(vehiclesTab,accessoryTab);root.prepend(accessoryNav);
    if(accessories)root.append(accessories.root);else accessoryTab.hidden=true;
    let savedVisibility=null;
    function closeAccessories(){if(savedVisibility){for(const [child,hidden] of savedVisibility)child.hidden=hidden;savedVisibility=null;}accessories?.hide();vehiclesTab.setAttribute("aria-pressed","true");accessoryTab.setAttribute("aria-pressed","false");}
    function openAccessories(customer=null){if(!accessories||!canManageAccessories())return;if(!savedVisibility)savedVisibility=Array.from(root.children).filter(c=>c!==accessoryNav&&c!==accessories.root).map(c=>[c,c.hidden]);for(const [child] of savedVisibility)child.hidden=true;vehiclesTab.setAttribute("aria-pressed","false");accessoryTab.setAttribute("aria-pressed","true");void accessories.show(customer);}
    vehiclesTab.onclick=closeAccessories;accessoryTab.onclick=()=>openAccessories();
    let viewSequence=0;
    return {
      root, toast, lookup,
      async show(mode = "inventory") { closeAccessories(); accessoryNav.hidden=!accessories||!canManageAccessories(); const sequence = ++viewSequence; canReverseSale=false;root.querySelectorAll(".inv-reverse-sale").forEach(button=>button.remove()); ++stockRequest; ++transferRequest; ++previewSeq; ++previewFilterSeq; clearTimeout(searchTimer); clearTimeout(transferTimer); previewFetching=false; if(root.dataset.mode==="reports" && mode!=="reports")renderFilteredReportRows(); root.hidden = false; root.dataset.mode=mode; for(const child of root.children){if(child===accessories?.root)child.hidden=true;else if(child===reports||child===preview)child.hidden=mode!=="reports";else if(child.matches(".inv-heading,.inv-stats,.inv-panel"))child.hidden=mode==="reports";} root.setAttribute("aria-busy","true"); $("invStockInfo").textContent = "Loading inventory…"; try { root.querySelector(".inv-grn-panel").hidden = mode==="reports" || !canManageGrn(); root.querySelector(".inv-transfer-panel").hidden = mode==="reports" || !canManageGrn(); await loadMeta(sequence); if (sequence===viewSequence && !root.hidden && root.dataset.mode===mode) {if(mode!=="reports"){await Promise.all([loadStock(),loadTransfers()]);}else {renderFilteredReportRows();}} } finally { if(sequence===viewSequence)root.removeAttribute("aria-busy"); } },
      hide() { closeAccessories(); root.hidden = true; ++viewSequence; ++previewSeq; ++previewFilterSeq; ++stockRequest; ++transferRequest; clearTimeout(searchTimer); clearTimeout(transferTimer); previewFetching=false; root.removeAttribute("aria-busy"); }
    };
  }
  window.NdcInventory = { create };
})();
