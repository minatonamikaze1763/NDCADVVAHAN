/* NDC Cloud | Customer Excel and vehicle document printing, shared by web and Android. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const money = value => "₹" + Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const text = value => String(value == null ? "" : value).trim();
  const configuredGst = fuel => ({petrol:18,ethanol:18,electric:5,ev:5,"electric (ev)":5})[text(fuel).toLowerCase()];
  function validGstin(value) {
    return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(text(value).toUpperCase());
  }
  function addText(host, value, className = "") {
    const node = document.createElement("span");
    if (className) node.className = className;
    node.textContent = value;
    host.append(node);
    return node;
  }
  async function saveReport(blob, filename, downloadBlob) {
    if (typeof window.NdcDownload?.save === "function") {
      if (blob.size > 70000000) throw new Error("Report too large. Select a shorter date range.");
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("Unable to prepare download."));
        reader.readAsDataURL(blob);
      });
      window.NdcDownload.save(data, filename);
      return;
    }
    downloadBlob(blob, filename);
  }
  function mountSearch({ request, downloadBlob }) {
    const button = $("exportCustomerExcel");
    if (!button || button.dataset.ready) return;
    button.dataset.ready = "true";
    button.addEventListener("click", async () => {
      const from = $("customerFromDate").value, to = $("customerToDate").value;
      const status = $("searchStatus");
      if (!from || !to || from > to) {
        status.textContent = "Select a valid From and To date range before exporting.";
        return;
      }
      button.disabled = true;
      const label = button.querySelector("span");
      if (label) label.textContent = "Exporting…";
      status.textContent = "Preparing all matching customer records in Excel…";
      try {
        const params = new URLSearchParams({ from, to, q: $("search").value.trim() });
        const xlsx = await request("/api/upload-portal/export.xlsx?" + params.toString(), {}, true);
        if (!xlsx?.size) throw new Error("The Excel report was empty.");
        await saveReport(xlsx, "NDC-Customers_" + from + "_to_" + to + ".xlsx", downloadBlob);
        status.textContent = "Excel report prepared for " + from + " to " + to + ".";
      } catch (error) {
        status.textContent = error.message || "Unable to export Excel report.";
      } finally {
        button.disabled = false;
        if (label) label.textContent = "Export Excel";
      }
    });
  }
  function missingCustomer(customer, isInvoice) {
    const required = [["customerName","Customer name"],["chassisNumber","Chassis number"]];
    if (isInvoice) required.push(["invoiceNumber","Saved invoice number"]);
    const missing=required.filter(([key])=>!text(customer[key])).map(([,label])=>label);
    if(isInvoice && ![customer.houseNumber,customer.buildingName,customer.villageTown,customer.districtName,customer.districtCode,customer.stateName,customer.pincode,customer.address].some(text))missing.push("Saved buyer address");
    return missing;
  }
  const savedStateCode = customer => text(customer.buyerStateCode || customer.stateCode) ||
    ({"telangana":"36","andhra pradesh":"37","karnataka":"29","tamil nadu":"33","maharashtra":"27","kerala":"32","delhi":"07","gujarat":"24","rajasthan":"08","uttar pradesh":"09","madhya pradesh":"23","odisha":"21","west bengal":"19","bihar":"10","punjab":"03","haryana":"06","jharkhand":"20","chhattisgarh":"22","goa":"30"})[text(customer.stateName).toLowerCase()] || "";
  function makeDialog() {
    const dialog = document.createElement("dialog");
    dialog.className = "ndc-vehicle-print-dialog";
    dialog.innerHTML = '<div class="ndc-vehicle-print-shell">' +
      '<header><div><span class="eyebrow">NDC CLOUD · VEHICLE DOCUMENTS</span><h2 data-vp-title>Print document</h2><p>Review the saved customer and dealership details before issuing a document.</p></div><button type="button" class="quiet" data-vp-close aria-label="Close print preview">✕</button></header>' +
      '<div class="ndc-vehicle-print-summary"><div><small>DEALERSHIP / SELLER</small><strong data-vp-seller>Loading seller details…</strong><span data-vp-seller-info></span></div><div><small>CUSTOMER / VEHICLE</small><strong data-vp-customer></strong><span data-vp-vehicle></span></div></div>' +
      '<div class="ndc-vehicle-print-details"><div><small>Saved invoice value (GST-inclusive)</small><input data-vp-amount type="number" readonly aria-label="Saved invoice value"><small data-vp-tax-breakdown></small></div><div><small>Document number</small><strong data-vp-number>Assigned when issued</strong></div></div>' +
      '<div class="ndc-vehicle-print-fields">' +
      '<div class="ndc-vp-saved-field"><small>Vehicle HSN (saved)</small><strong data-vp-hsn>Not provided</strong></div>' +
      '<label>Buyer state code<input data-vp-state type="text" maxlength="2" inputmode="numeric" placeholder="e.g. 36" required></label>' +
      '<label>Buyer GSTIN (if registered)<input data-vp-buyer-gstin type="text" maxlength="15" autocapitalize="characters" placeholder="Optional"></label>' +
      '<div data-vp-gst-field class="ndc-vp-saved-field"><small>Configured vehicle GST rate</small><strong data-vp-rate>—</strong></div>' +
      '<label data-vp-cess-field>Cess rate (%)<input data-vp-cess type="number" min="0" max="100" step=".01" value="0"></label>' +
      '<label data-vp-reason-field>Delivery purpose<input data-vp-reason type="text" maxlength="120" value="Vehicle delivered to buyer"></label>' +
      '</div><label class="ndc-vehicle-confirm"><input data-vp-confirm type="checkbox"><span>I have verified the vehicle, customer, GST/HSN and document details. I understand this creates an issued document.</span></label>' +
      '<div class="ndc-vehicle-print-warning" data-vp-warning role="status" aria-live="polite"></div>' +
      '<div class="ndc-vehicle-print-actions"><button type="button" class="quiet" data-vp-edit>Edit customer details</button><button type="button" class="secondary" data-vp-cancel>Cancel</button><button type="button" class="primary" data-vp-print disabled>Print PDF</button></div>' +
      '<p class="ndc-vehicle-print-foot">Vehicle HSN and GST rate come from saved vehicle details. Verify the legal tax classification before issuing. Delivery challans are not tax invoices.</p>' +
      '</div>';
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    return dialog;
  }
  function mountCustomer({ customer, toolbar, request, downloadBlob, onEdit, downloadType }) {
    if (downloadType) return openPrint(downloadType, true);
    if (!toolbar || toolbar.querySelector(".ndc-vehicle-print-actions-short")) return;
    const group = document.createElement("div");
    group.className = "ndc-vehicle-print-actions-short";
    const invoice = document.createElement("button");
    invoice.type = "button"; invoice.className = "secondary";
    invoice.textContent = "Print Invoice";
    const challan = document.createElement("button");
    challan.type = "button"; challan.className = "secondary";
    challan.textContent = "Print Delivery Challan";
    const downloadAction = (type, label) => {
      const button = document.createElement("button");
      button.type = "button"; button.className = "secondary ndc-vehicle-download";
      button.title = label; button.setAttribute("aria-label", label);
      button.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>';
      button.addEventListener("click", () => openPrint(type, true));
      return button;
    };
    group.append(invoice, downloadAction("invoice", "Download invoice"), challan, downloadAction("challan", "Download delivery challan"));
    toolbar.append(group);
    invoice.addEventListener("click", () => openPrint("invoice"));
    challan.addEventListener("click", () => openPrint("challan"));

    async function openPrint(type, downloadOnly = false) {
      // A TR operator may have synchronized the address while this customer panel was open.
      // Refresh before validating or displaying the invoice/challan; never issue from stale UI data.
      try {
        const id=String(customer._id);
        const latest=await request("/api/upload-portal/customers/"+encodeURIComponent(id),{cache:"no-store"});
        if(!latest?.customer || String(latest.customer._id)!==id)throw new Error("Customer record unavailable.");
        customer=latest.customer;
      } catch(error) {
        if(downloadType)throw error;
        if(typeof window.ndcWorkspaceDialog==="function")await window.ndcWorkspaceDialog(error.message||"Unable to refresh customer details.",{title:"Document unavailable"});
        else window.alert(error.message||"Unable to refresh customer details.");
        return;
      }
      const isInvoice=type==="invoice", title=isInvoice?"Vehicle Tax Invoice":"Vehicle Delivery Challan";
      const dialog=document.createElement("dialog");
      dialog.className="ndc-vehicle-print-dialog";
      dialog.style.cssText="width:min(1100px,96vw);max-height:94vh;padding:0";
      dialog.innerHTML='<div style="display:flex;flex-direction:column;height:85vh;padding:16px;gap:12px"><header style="display:flex;align-items:center;justify-content:space-between;gap:12px"><h2 data-title></h2><button type="button" class="secondary" data-close>Close</button></header><p role="status" data-status>Preparing PDF preview…</p><iframe title="Vehicle PDF preview" style="flex:1;min-height:0;width:100%;border:0;background:white" hidden></iframe><div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap"><button type="button" class="secondary" data-download disabled>Download PDF</button><button type="button" class="primary" data-print disabled>Print PDF</button></div></div>';
      const q=k=>dialog.querySelector("[data-"+k+"]"),frame=dialog.querySelector("iframe"),status=q("status"),print=q("print"),download=q("download");
      q("title").textContent=title;
      let url="",pdf=null,issued=false,busy=false;
      const filename=(isInvoice?"Vehicle-Invoice-":"Delivery-Challan-")+text(customer.chassisNumber).replace(/[^A-Za-z0-9-]/g,"-")+".pdf";
      const endpoint="/api/upload-portal/customers/"+encodeURIComponent(customer._id)+"/vehicle-document";
      const payload={type,buyerStateCode:savedStateCode(customer),buyerGstin:text(customer.buyerGstin||customer.gstin).toUpperCase(),cessRate:isInvoice?Number(customer.cessRate||0):0,reason:"Vehicle delivered to buyer"};
      const getPdf=async preview=>request(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,preview,confirmed:!preview})},true);
      const showPdf=blob=>{if(!blob?.size||blob.type!=="application/pdf")throw Error("PDF unavailable.");if(url)URL.revokeObjectURL(url);pdf=blob;url=URL.createObjectURL(blob);frame.src=url;frame.hidden=false;};
      q("close").onclick=()=>dialog.close();
      dialog.addEventListener("close",()=>{if(url)URL.revokeObjectURL(url);dialog.remove();},{once:true});
      document.body.append(dialog);dialog.showModal();
      const action=async mode=>{
        if(busy||!pdf)return;
        busy=true;print.disabled=download.disabled=true;
        let popup=null;
        if(mode==="print"&&!window.NdcDownload?.printPdf){try{popup=window.open("","_blank");if(popup)popup.document.body.textContent="Preparing PDF…";}catch{}}
        try{
          if(!issued){status.textContent="Issuing verified document…";const blob=await getPdf(false);if(!dialog.isConnected){popup?.close();return;}showPdf(blob);issued=true;}
          if(mode==="download")await saveReport(pdf,filename,downloadBlob);
          else if(typeof window.NdcDownload?.printPdf==="function"){const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(pdf);});window.NdcDownload.printPdf(data,filename);}
          else if(popup&&!popup.closed){const printUrl=URL.createObjectURL(pdf);popup.location.href=printUrl;setTimeout(()=>URL.revokeObjectURL(printUrl),120000);}
          else await saveReport(pdf,filename,downloadBlob);
          status.textContent="Issued document ready to print or download.";
        }catch(error){popup?.close();status.textContent=error.message||"Unable to prepare PDF.";}
        finally{busy=false;print.disabled=download.disabled=false;print.textContent=issued?"Print PDF":"Issue & Print PDF";download.textContent=issued?"Download PDF":"Issue & Download PDF";}
      };
      print.onclick=()=>action("print");download.onclick=()=>action("download");
      try{
        const saved=await request(endpoint+"/status",{cache:"no-store"});
        issued=(saved.issued||[]).some(item=>item.type===type);
        const blob=await getPdf(true);
        if(!dialog.isConnected)return;
        showPdf(blob);
        status.textContent=issued?"Saved document · ready to print or download.":"Draft preview · verify the PDF before issuing.";
        print.textContent=issued?"Print PDF":"Issue & Print PDF";download.textContent=issued?"Download PDF":"Issue & Download PDF";
        print.disabled=download.disabled=false;
      }catch(error){if(dialog.isConnected)status.textContent=error.message||"Unable to load PDF preview.";}

    }
  }
  window.NDCVehicleReports = { mountSearch, mountCustomer };
})();
