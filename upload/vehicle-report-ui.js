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
      const dialog = makeDialog();
      const q = suffix => dialog.querySelector("[data-vp-" + suffix + "]");
      const isInvoice = type === "invoice";
      q("title").textContent = isInvoice ? "Vehicle Tax Invoice" : "Vehicle Delivery Challan";
      q("customer").textContent = customer.customerName || "Unknown customer";
      q("vehicle").textContent = [customer.vehicleModel, customer.vehicleColor, customer.chassisNumber].filter(Boolean).join(" · ");
      const address=[customer.houseNumber,customer.villageTown,customer.landmark,customer.districtName,customer.stateName,customer.pincode].filter(Boolean).join(", ");
      if(address)addText(q("vehicle").parentElement,address);
      if (isInvoice) q("amount").value = Number(customer.exShowroomPrice)>0 ? customer.exShowroomPrice : (Number(customer.invoiceAmount)>0?customer.invoiceAmount:"");
      else {
        q("amount").parentElement.remove();
        q("gst-field").remove();
        q("cess-field").remove();
        q("confirm").nextElementSibling.textContent = "I have verified the vehicle, customer and delivery details.";
        dialog.querySelector(".ndc-vehicle-print-foot").textContent = "Vehicle handover acknowledgement only. Refer to the separate tax invoice.";
      }
      q("hsn").textContent=text(customer.hsnCode)||"Not provided";
      if (isInvoice) q("rate").textContent=configuredGst(customer.fuelType)===undefined?"Fuel classification missing":configuredGst(customer.fuelType)+"%";
      q("reason-field").hidden = isInvoice;
      q("state").value = savedStateCode(customer);
      q("buyer-gstin").value=text(customer.buyerGstin || customer.gstin);
      if(isInvoice)q("cess").value = text(customer.cessRate) || "0";
      for(const key of ["state","buyer-gstin","reason","cess"]){const input=q(key);if(input)input.closest("label").hidden=true;}
      // Delivery acknowledgements intentionally have no tax, price or additional input fields.
      if(!isInvoice)dialog.querySelector(".ndc-vehicle-print-fields").style.display="none";
      const dismiss = () => { if (dialog.open) dialog.close(); };
      q("close").onclick = dismiss; q("cancel").onclick = dismiss;
      q("edit").hidden = !onEdit;
      q("edit").onclick = () => { dismiss(); onEdit?.(); };
      const warning = q("warning"), print = q("print");
      if (downloadOnly) print.textContent = "Download PDF";
      let sellerMissing = ["Seller profile could not be loaded"], seller = null, issued = null, ready = false;
      const customerMissing = missingCustomer(customer, isInvoice);
      const renderIssues = () => {
        const issues = issued ? [] : [...sellerMissing, ...customerMissing];
        if(isInvoice){
          const total=Number(q("amount").value),rate=issued?.rate??configuredGst(customer.fuelType),cessRate=Number(q("cess").value)||0;
          const round=n=>Math.round((n+Number.EPSILON)*100)/100,fmt=n=>n.toLocaleString("en-IN",{style:"currency",currency:"INR"});
          if(total>0&&rate!==undefined){const taxable=issued?.taxable??round(total/(1+(rate+cessRate)/100)),cess=issued?.cess??round(taxable*cessRate/100),gst=round(total-taxable-cess);q("tax-breakdown").textContent="Taxable "+fmt(taxable)+" · GST "+fmt(gst)+(cess?" · Cess "+fmt(cess):"");}
          else q("tax-breakdown").textContent="";
        }
        if (!issued && isInvoice && !/^\d{4,8}$/.test(text(customer.hsnCode))) issues.push("Save a valid HSN code in customer vehicle details");
        if (!issued && isInvoice && !/^\d{2}$/.test(q("state").value.trim())) issues.push("Save buyer state in customer details");
        if (!issued && isInvoice && !(Number(q("amount").value)>0 && Number(q("amount").value)<=1000000000)) issues.push("Save a valid ex-showroom price in customer details");
        if (!issued && isInvoice && q("buyer-gstin").value.trim() && !validGstin(q("buyer-gstin").value)) issues.push("Valid buyer GSTIN");
        if (!issued && isInvoice && configuredGst(customer.fuelType)===undefined) issues.push("Save a valid fuel type in customer vehicle details");
        if (!issued && isInvoice && (!Number.isFinite(Number(q("cess").value)) || Number(q("cess").value) < 0 || Number(q("cess").value) > 100)) issues.push("Valid cess rate");

        if (!issued && !q("confirm").checked) issues.push("Verification confirmation");
        if (!issued && isInvoice && text(customer.invoiceNumber) && !/^[A-Za-z0-9/-]{1,16}$/.test(text(customer.invoiceNumber))) issues.push("Invoice number must be at most 16 letters, numbers, / or -");
        print.disabled = !ready || issues.length > 0;
        warning.replaceChildren();
        if (issues.length) {
          addText(warning, "Required before printing:", "ndc-vehicle-print-warning-title");
          const ul = document.createElement("ul");
          issues.forEach(item => { const li = document.createElement("li"); li.textContent = item; ul.append(li); });
          warning.append(ul);
        } else {
          addText(warning, issued ? "Ready to reprint the saved document." : "All checks complete. You can issue and print this document.");
        }
      };
      dialog.querySelectorAll("input").forEach(input => { input.addEventListener("input", renderIssues);input.addEventListener("change", renderIssues); });
      dialog.showModal();
      renderIssues();
      try {
        const [profile, saved] = await Promise.all([
          request("/api/upload-portal/print-profile"),
          request("/api/upload-portal/customers/" + encodeURIComponent(customer._id) + "/vehicle-document/status")
        ]);
        if (!dialog.isConnected) return;
        seller = profile.seller;
        sellerMissing = Array.isArray(profile.missing) ? profile.missing : [];
        q("seller").textContent = seller?.name || "Business details unavailable";
        q("seller-info").textContent = [seller?.gstin, seller?.address].filter(Boolean).join(" · ");
        issued = (saved.issued || []).find(item => item.type === type) || null;
        if (issued) {
          q("number").textContent = "Issued: " + issued.number;
          q("hsn").textContent = issued.hsn || text(customer.hsnCode) || "Not provided";
          q("state").value = issued.buyerStateCode || q("state").value;
          if (isInvoice) {
            q("amount").value = issued.total ?? customer.exShowroomPrice ?? customer.invoiceAmount ?? "";
            q("amount").readOnly = true;
            q("rate").textContent = (issued.rate ?? configuredGst(customer.fuelType) ?? "—") + "%";
            q("cess").value = issued.cessRate ?? 0;
          }
        } else if (isInvoice && customer.invoiceNumber) q("number").textContent = "Saved invoice no: " + customer.invoiceNumber;
        ready = true;
        renderIssues();
      } catch (error) {
        sellerMissing = [error.message || "Unable to load seller details"];
        renderIssues();
      }
      print.onclick = async () => {
        if (print.disabled) return;
        print.disabled = true;
        warning.replaceChildren();
        addText(warning, "Preparing PDF for printing…");
        let popup = null;
        if (!downloadOnly && !window.NdcDownload?.printPdf && window.matchMedia("(min-width:681px)").matches) {
          try { popup = window.open("", "_blank");if (popup) popup.document.body.textContent = "Preparing vehicle PDF…"; } catch {}
        }
        try {
          const payload = {
            type, buyerStateCode: q("state").value.trim(),
            buyerGstin: q("buyer-gstin").value.trim().toUpperCase(),
            cessRate: isInvoice ? Number(q("cess").value) : 0, reason: q("reason").value.trim(),
            confirmed: q("confirm").checked
          };
          const pdf = await request("/api/upload-portal/customers/" + encodeURIComponent(customer._id) + "/vehicle-document",
            { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }, true);
          const filename = (isInvoice ? "Vehicle-Invoice-" : "Delivery-Challan-") +
            text(customer.chassisNumber).replace(/[^A-Za-z0-9-]/g,"-") + ".pdf";
          if (downloadOnly) {
            await saveReport(pdf, filename, downloadBlob);
          } else if (typeof window.NdcDownload?.printPdf === "function") {
            const data = await new Promise((resolve,reject) => {
              const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(pdf);
            });
            window.NdcDownload.printPdf(data, filename);
            warning.textContent = "Android print dialog requested.";
          } else if (popup && !popup.closed) {
            const url=URL.createObjectURL(pdf);
            popup.location.href=url;
            window.setTimeout(()=>URL.revokeObjectURL(url),120000);
            warning.textContent = "PDF opened. Use the viewer Print button.";
          } else {
            await saveReport(pdf, filename, downloadBlob);
            warning.textContent = "PDF downloaded. Open it to print.";
          }
        } catch (error) {
          if (popup && !popup.closed) popup.close();
          warning.textContent = error.message || "Could not print this document.";
        } finally {
          renderIssues();
        }
      };
    }
  }
  window.NDCVehicleReports = { mountSearch, mountCustomer };
})();
