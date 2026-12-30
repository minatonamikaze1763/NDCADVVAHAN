(() => {
  "use strict";
  const base="/api/upload-portal/sales", $=id=>document.getElementById(id);
  const labels=[["ex-showroom","Ex-showroom"],["life-tax","Life tax / TR"],["insurance","Insurance"],["std","STD accessories"],["pdi","PDI / FC"],["optional","Optional accessories"],["rta","RTA agent"],["hp","HP"],["helmet","Helmet"],["rsa","RSA"],["ew","Extended warranty"]];
  const money=n=>(Number(n||0)/100).toLocaleString("en-IN",{style:"currency",currency:"INR"});
  function amountInWords(value){
    const n=Number(value??0);
    if(!Number.isSafeInteger(n)||n<0)return "Amount unavailable";
    const ones=["Zero","One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten","Eleven","Twelve","Thirteen","Fourteen","Fifteen","Sixteen","Seventeen","Eighteen","Nineteen"];
    const tens=["","","Twenty","Thirty","Forty","Fifty","Sixty","Seventy","Eighty","Ninety"];
    function words(v){
      if(v<20)return ones[v];
      if(v<100)return tens[Math.floor(v/10)]+(v%10?"-"+ones[v%10]:"");
      for(const [unit,label] of [[10000000,"Crore"],[100000,"Lakh"],[1000,"Thousand"],[100,"Hundred"]]){
        if(v>=unit)return words(Math.floor(v/unit))+" "+label+(v%unit?" "+words(v%unit):"");
      }
    }
    const rupees=Math.floor(n/100),paise=n%100;
    return (rupees===1?"Rupee ":"Rupees ")+words(rupees)+(paise?" and "+words(paise)+(paise===1?" Paisa":" Paise"):"")+" Only";
  }
  const mandatoryCharge=c=>c.mandatory===true||["ex-showroom","life-tax","rta","hp"].includes(c.id)||/\b(?:tax|gst|cgst|sgst|igst|utgst|cess|registration|hypothecation|rto|tr fee)\b/i.test(String(c.label||"").replace(/[-_/]/g," "));
  const financeOnlyCharge=c=>c.financeOnly===true||c.id==="hp"||/\b(?:hp|hypothecation|hypothication)\b/i.test(String(c.label||"").replace(/[-_/]/g," "));
  const includedCharge=(c,ids,mode)=>{
    if(c.type==="selector")return false;
    if(financeOnlyCharge(c))return mode==="Finance"&&(c.amount>0||ids?.includes(c.id)===true);
    return (mandatoryCharge(c)&&c.amount>0)||(ids===null?c.amount>0:ids.includes(c.id));
  };
  const resolveCharges=(charges,ids,mode,options={})=>charges.flatMap(c=>{
    if(c.type==="selector"){const o=c.options?.find(x=>x.id===options[c.id]);return o?[{id:c.id,label:c.label+" — "+o.label,amount:o.amount,optionId:o.id,optionLabel:o.label}]:[];}
    return includedCharge(c,ids,mode)?[c]:[];
  });
  const savedOptions=p=>Object.fromEntries((p?.charges||[]).filter(c=>c.optionId).map(c=>[c.id,c.optionId]));
  // Explicit selections survive price changes; otherwise follow the current amount.
  const chargeSelection=(charges,overrides,mode)=>charges.filter(c=>includedCharge(c,charges.filter(x=>overrides.has(x.id)?overrides.get(x.id):x.amount>0).map(x=>x.id),mode)).map(c=>c.id);
  function saleAmounts(orp,mode,{discount="",dd="",financeCharges="",advance=""}={}){
    const amounts=[discount,mode==="Finance"?dd:"0",mode==="Finance"?financeCharges:"0",advance].map(v=>{if(v!==""&&!/^\d{1,9}(?:\.\d{1,2})?$/.test(String(v)))throw Error("Enter valid non-negative amounts (up to two decimals).");return Math.round(Number(v||0)*100);});
    const [discountPaise,ddPaise,chargesPaise,advancePaise]=amounts,net=orp-discountPaise,down=net-ddPaise;
    if(discountPaise>orp)throw Error("Discount cannot exceed the on-road price.");
    if(net<=0||down<0||advancePaise>down)throw Error("Discount, finance DD and advance exceed the applicable total.");
    return {net,down,discount:discountPaise,dd:ddPaise,financeCharges:chargesPaise,advance:advancePaise};
  }
  function parseAdditionalCharges(rows){
    if(!Array.isArray(rows)||rows.length>20)throw Error("Add up to 20 additional sale charges.");
    return rows.map(row=>{
      const description=String(row.description??"").trim(),amount=String(row.amount??"");
      if(!description||description.length>120||/[\x00-\x1f\x7f]/.test(description))throw Error("Enter a description for each additional charge (up to 120 characters).");
      if(!/^\d{1,9}(?:\.\d{1,2})?$/.test(amount)||Number(amount)<=0)throw Error("Enter a positive additional charge with up to two decimals.");
      const [whole,decimal=""]=amount.split(".");
      return {description,amount:Number(whole)*100+Number(decimal.padEnd(2,"0"))};
    });
  }
  const requiresDiscountApproval=(dealer,discount,master)=>dealer?.enableMaxDiscountApproval===true&&discount>(master?.maxDiscountBeforeApproval||0);
  const isDocketDiscountBlocked=d=>d.discountApprovalBlocked??["pending","rejected"].includes(d.discountApproval?.status);
  const role=p=>String(p?.profession||"").trim().toLowerCase().replace(/\s+/g," ");
  const leadership=p=>["gm","general manager","md","managing director"].includes(role(p));
  const roles=p=>p?.workspace?.limited?{read:false,manager:false,sales:false,accounts:false}:({read:!!p,manager:!p?.isSubUser||["md","managing director","general manager","gm"].includes(role(p)),sales:!!p&&(role(p)==="sales executive"||!p.isSubUser||["md","managing director","general manager","gm"].includes(role(p)))&&(leadership(p)||p.permissions?.createCustomers!==false),accounts:!!p&&(!p.isSubUser||["accountant","accounts manager","cashier","general manager","gm","managing director","md"].includes(role(p)))});
  function syncDraftFields(profile){
    const form=$("customerForm");
    const visible=roles(profile).sales&&$("customerPurpose")?.value!=="document-upload"&&!form?.dataset?.editing;
    for(const field of form?.querySelectorAll("[data-sale-docket-field]")||[]){
      field.hidden=!visible;
      field.querySelector("input").disabled=!visible;
    }
  }
  const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n;};
  const input=(type="text",value="")=>{const n=el("input");n.type=type;n.value=value;if(type==="number"){n.min="0";n.step="0.01";}return n;};
  const field=(label,control)=>{const n=el("label",label);n.append(control);return n;};
  const select=items=>{const n=el("select");for(const [v,t] of items)n.add(new Option(t,v));return n;};
  const button=(name,fn)=>{const n=el("button",name,["Save quotation","Save enquiry","Receive payment","Close sale"].includes(name)?"primary":"secondary");n.type="button";const icon=/print|receipt|preview/i.test(name)?"print":/search|filter|apply/i.test(name)?"search":/edit/i.test(name)?"edit":/new |add |create/i.test(name)?"add":/save|record|close sale/i.test(name)?"check":"";if(icon)n.setAttribute("data-sale-icon",icon);n.onclick=async()=>{n.disabled=true;try{await fn();}catch(e){alert(e.message);}finally{n.disabled=false;}};return n;};
  const additionalTotal=p=>(p.additionalCharges||[]).reduce((sum,c)=>sum+c.amount,0);
  const numericColumns=new Set(["ORP","Subsidy","Discount","Final price","Finance DD","Down payment","Finance charges (info)","Additional charges","Paid","Balance","Value","Ex-showroom","Cash ORP","Finance ORP"]);
  const table=(headers,rows)=>{
    const t=el("table",null,"sale-data-table"),head=el("thead"),tr=el("tr");
    const decorate=(cell,label)=>{cell.dataset.label=label;if(numericColumns.has(label))cell.classList.add("sale-number");if(["Action","Actions"].includes(label))cell.classList.add("sale-action-cell");return cell;};
    headers.forEach(h=>{const th=decorate(el("th",h),h);th.scope="col";tr.append(th);});head.append(tr);t.append(head);
    const body=el("tbody");
    for(const row of rows){
      const r=el("tr");row.forEach((v,i)=>{
        const cell=decorate(el("td"),headers[i]);
        if(v instanceof Node)cell.append(v);
        else if(["Sold","Pending settlement","Pending for Sale","Pending for Sale + Advance Booked","Enquiry","Sale draft created","Disabled","Enabled"].includes(v))cell.append(el("span",v,"sale-status "+(v==="Sold"||v==="Enabled"?"is-good":v==="Disabled"?"is-bad":"is-pending")));
        else cell.textContent=v??"";
        r.append(cell);
      });body.append(r);
    }
    t.append(body);const wrap=el("div",null,"sale-table");wrap.append(t);return wrap;
  };
  function openSalePrintPreview(){
    if(!window.NdcDownload)return window.open("","_blank","width=900,height=920");
    const dialog=document.createElement("dialog"),close=document.createElement("button"),frame=document.createElement("iframe");
    dialog.style.cssText="width:96vw;max-width:900px;height:92dvh;padding:8px;background:#fff;color:#222;border:0;border-radius:8px";
    close.textContent="Close preview";close.type="button";close.style.cssText="display:block;margin:0 0 8px auto";
    frame.title="Sale document preview";frame.style.cssText="width:100%;height:calc(100% - 44px);border:0";
    dialog.append(close,frame);document.body.append(dialog);dialog.showModal();
    close.onclick=()=>dialog.close();dialog.addEventListener("close",()=>dialog.remove(),{once:true});
    return {document:frame.contentDocument,focus(){},close(){dialog.close();},get closed(){return !dialog.open;},print(){
      if(typeof window.NdcDownload.printSaleHtml!=="function"){alert("Update NDC Cloud to the latest APK to print sale documents.");return;}
      window.NdcDownload.printSaleHtml("<!doctype html>"+frame.contentDocument.documentElement.outerHTML,frame.contentDocument.title);
    }};
  }
  function print(record,payment,{popup=null,preview=false,focus=true,canPrint=true}={}){
    if(payment&&!/^REC\d{7,}$/.test(payment.receiptNumber||""))throw Error("Receipt number is not assigned yet. Refresh the sales list and retry.");
    const p=record.pricing||{},c=record.customer||{},d=record.dealer||{},w=popup||openSalePrintPreview();
    if(!w)throw Error("Allow popups for print preview.");
    const doc=w.document;doc.title=preview?"PREVIEW ONLY — Sale docket":payment?.mode==="Finance DD"?"Finance DD disbursement receipt":payment?"Payment receipt":record.customerId?"Customer sale docket":"Quotation";
    doc.body.replaceChildren();doc.getElementById("ndcDocketPrintStyle")?.remove();
    const style=doc.createElement("style");style.id="ndcDocketPrintStyle";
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
      .docket-booking-table th:nth-child(1) { width: 25%; }
      .docket-booking-table th:nth-child(2) { width: 21%; }
      .docket-booking-table th:nth-child(3) { width: 32%; }
      .docket-booking-table th:nth-child(4) { width: 22%; }
      .docket-booking-table th, .docket-booking-table td { word-break: normal; overflow-wrap: break-word; }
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
    `;
    doc.head.append(style);
    if(preview){const mark=doc.createElement("div");mark.className="docket-watermark";mark.textContent="PREVIEW ONLY";doc.body.append(mark);}
    const content=doc.createElement("main");content.className="docket-content";doc.body.append(content);
    const add=(parent,tag,value,cls)=>{const node=doc.createElement(tag);if(value!=null)node.textContent=String(value);if(cls)node.className=cls;parent.append(node);return node;};
    const section=(title)=>{const block=add(content,"section",null,"docket-section");add(block,"h3",title);return block;};
    const fields=(block,pairs)=>{const grid=add(block,"div",null,"docket-fields");for(const [label,value] of pairs){if(value===null||value===undefined||String(value).trim()==="")continue;const cell=add(grid,"div",null,label==="Address"?"docket-field docket-field-wide":"docket-field");add(cell,"span",label,"docket-label");add(cell,"div",value,"docket-value");}return grid;};
    function printTable(block,headers,rows,kind,amountColumns){
      const table=add(block,"table",null,"docket-table "+kind),head=add(table,"thead"),heading=add(head,"tr"),body=add(table,"tbody");
      headers.forEach((label,index)=>add(heading,"th",label,amountColumns.includes(index)?"docket-amount":null));
      for(const values of rows){const row=add(body,"tr");values.forEach((value,index)=>add(row,"td",value,amountColumns.includes(index)?"docket-amount":null));}
    }
    const header=add(content,"header",null,"docket-header"),identity=add(header,"div"),meta=add(header,"div");
    add(identity,"h1",d.name||"Dealership","dealer-name");add(identity,"div",[d.address,d.phone].filter(Boolean).join("\n"),"dealer-meta");
    add(meta,"div",payment?.booking?"Advance booking receipt":payment?.mode==="Finance DD"?"Finance DD receipt":payment?"Payment receipt":!record.customerId?"Quotation":preview?"Preview only":record.status==="sold"?"Final sale docket":"Sale draft","document-kind");
    add(meta,"div",payment?.receiptNumber||(record.customerId?record.customerCode:record.quotationNumber)||"Not assigned","document-number");
    add(meta,"div",new Date(payment?.receivedAt||record.createdAt||Date.now()).toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata"}),"document-date");
    add(content,"h2",payment?.booking?"ADVANCE BOOKING RECEIPT":payment?.mode==="Finance DD"?"FINANCE DISBURSEMENT RECEIPT":payment?"PAYMENT RECEIPT":record.customerId?(record.status==="sold"?"CUSTOMER SALE DOCKET":"SALE DOCKET — DRAFT"):"CUSTOMER QUOTATION","docket-title");
    add(content,"div",payment?"Payment confirmation":preview?"Draft values · Customer ID assigned after saving":record.status==="sold"?"Finalized customer sale record":!record.customerId?"Pending for Sale":"Pending settlement","docket-meta");
    const badges=add(content,"div",null,"docket-badges");
    add(badges,"span",payment?.booking?"Advance booking":p.mode==="Finance"?"Finance sale":"Cash sale","docket-badge");
    if(record.status==="sold"&&!preview)add(badges,"span",p.mode==="Finance"&&(p.dd||0)>(record.payments||[]).filter(x=>x.mode==="Finance DD").reduce((n,x)=>n+x.amount,0)?"Sold · DD pending":"Sold / settled","docket-badge");
    fields(section("Customer information"),[["Customer",c.customerName],["Mobile",c.mobileNumber],["Customer ID",record.customerCode],["Sales executive",record.createdBy],["Care of",c.careOfName],["Address",c.address||[c.houseNumber,c.villageTown,c.landmark,c.talukaName,c.districtName||c.districtCode,c.stateName,c.pincode].filter(Boolean).join(", ")],["Email",c.email],["Date of birth / gender",[c.dateOfBirth,c.gender].filter(Boolean).join(" / ")]]);
    fields(section(payment?"Vehicle details":"Vehicle & registration details"),[["Model / variant",[p.model,p.variant].filter(Boolean).join(" / ")],["Colour",c.vehicleColor],["Chassis number",c.chassisNumber],["Engine number",c.engineNumber],["Invoice number",c.invoiceNumber],["Registration office",record.registerAt],...(!payment?[["Nominee",[record.nominee,record.nomineeRelation,record.nomineeAge].filter(Boolean).join(" / ")],["Aadhaar",c.aadhaarLast4?"XXXX XXXX "+c.aadhaarLast4:""]]:[])]);
    if(payment){
      const block=section("Receipt details");fields(block,[["Receipt number",payment.receiptNumber],["Received on",new Date(payment.receivedAt||Date.now()).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})],["Mode",payment.mode],["Reference",payment.reference],["Received by",payment.receivedBy],["Quotation ID",payment.booking?record.quotationNumber:null],["Branch",payment.branch],["Payment ledger",payment.ledger]]);
      add(block,"div",null,"docket-total");const total=block.lastElementChild;add(total,"span","Amount received");add(total,"strong",money(payment.amount));
      add(block,"p","Amount in words: "+amountInWords(payment.amount),"docket-amount-words");
      const sign=add(content,"div",null,"docket-signatures docket-receipt-signature");add(sign,"div","Cashier signature");add(sign,"div","Customer signature");
    }else{
      const charges=section("Price breakdown"),items=[...(p.charges||[]).filter(item=>!record.customerId||Number(item.amount)!==0).map(item=>[item.label,money(item.amount)]),...(p.additionalCharges||[]).map(item=>["Additional: "+item.description,money(item.amount)]),...(p.accessories?.lines||[]).map(item=>[item.name+" ("+item.sku+") × "+item.quantity+" (GST "+money(item.taxPaise)+")",money(item.netPaise+item.taxPaise)])];
      if(p.subsidy>0)items.push(["Vehicle subsidy","− "+money(p.subsidy)]);
      if(p.discount>0)items.push(["Discount","− "+money(p.discount)]);
      const priceRows=[];
      for(let i=0;i<items.length;i+=2)priceRows.push([...items[i],...(items[i+1]||["",""])]);
      printTable(charges,["Charge","Amount","Charge","Amount"],priceRows,"docket-price-table",[1,3]);
      const total=add(charges,"div",null,"docket-total");add(total,"span","Final sale price");add(total,"strong",money(p.net));
      add(charges,"p","Amount in words: "+amountInWords(p.net),"docket-amount-words");
      const linkedAdvanceReceived=!record.customerId?(record.advanceReceipts||[]).reduce((sum,x)=>sum+Math.max(0,(x.amount||0)-(x.refundedAmount||0)),0):0;
      const actualCustomerReceived=(record.customerId?(record.paid||0)-(record.payments||[]).filter(x=>x.mode==="Finance DD").reduce((n,x)=>n+x.amount,0):linkedAdvanceReceived);
      if(p.mode==="Finance"){
        const finance=section("Finance settlement");
        fields(finance,[["Financier",p.financier],["Finance DD / loan",money(p.dd)],["Down payment",money(p.downPayment)],["Finance charges (information only)",p.financeCharges?money(p.financeCharges):null],["Actual customer payments received",money(actualCustomerReceived)],["Remaining down payment",money(Math.max(0,p.net-(p.dd||0)-actualCustomerReceived))]]);
      }
      if(!record.customerId&&record.advanceReceipts?.length){
        const advanceSection=section("Linked advance booking receipts");
        const advanceRows=record.advanceReceipts.map(x=>({
          ...x,
          netReceived:Math.max(0,(x.amount||0)-(x.refundedAmount||0))
        }));
        const totalAdvanceReceived=advanceRows.reduce((sum,x)=>sum+x.netReceived,0);
        const customerPayable=Math.max(0,p.net-(p.mode==="Finance"?p.dd||0:0));
        printTable(advanceSection,["Receipt number","Booking date","Receiving ledger","Amount received"],advanceRows.map(x=>[
          x.receiptNumber||x.transactionId||"—",
          x.date?new Date(x.date).toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata"}):"—",
          x.receivingAccountName||"—",
          money(x.netReceived)
        ]),"docket-booking-table",[3]);
        fields(advanceSection,[
          ["Total advance received",money(totalAdvanceReceived)],
          ["Remaining customer payable (after received advance)",money(Math.max(0,customerPayable-totalAdvanceReceived))]
        ]);
        add(advanceSection,"p","Booking receipts are recorded payments. Allocation occurs when creating the sale docket.","docket-note");
      }
      const settlement=section("Payment status"),received=record.customerId?(record.paid||0):linkedAdvanceReceived,financeReceived=(record.payments||[]).filter(x=>x.mode==="Finance DD").reduce((n,x)=>n+x.amount,0),customerDue=Math.max(0,p.net-(p.mode==="Finance"?p.dd||0:0)-(received-financeReceived)),financeDue=Math.max(0,(p.mode==="Finance"?p.dd||0:0)-financeReceived),outstanding=customerDue,settlementFields=[];
      if(p.mode==="Finance")settlementFields.push(["Financier disbursement pending",money(financeDue)]);
      settlementFields.push(["Actually received",money(received)],[record.customerId?"Accounts outstanding (receipts only)":"Outstanding",money(outstanding)]);
      fields(settlement,settlementFields);
      if(record.payments?.length)printTable(section("Recorded receipts"),["Mode","Payment reference / remarks","Amount"],record.payments.map(entry=>[entry.mode||"Payment",String(entry.reference||"").trim()||"—",money(entry.amount)]),"docket-receipt-table",[2]);
      if(d.bankDetails)add(section("Dealer bank details"),"p",d.bankDetails,"docket-note");
      if(d.terms)add(section("Terms and conditions"),"p",d.terms,"docket-note");
      add(content,"p","I confirm that the above customer and vehicle particulars are correct.","docket-note");
      const sign=add(content,"div",null,"docket-signatures");for(const item of ["Customer signature","Prepared by (DSE)","Authorized dealership signatory"])add(sign,"div",item);
    }
    if(canPrint){const b=add(content,"button",preview?"Print watermarked preview":"Print / Save as PDF","docket-print-action");b.type="button";b.onclick=()=>w.print();content.prepend(b);}
    // Fit at the actual A4 content width, excluding the screen-only print button.
    // Use the roomiest layout that fits before reducing scale; exceptional long records
    // can continue to another page rather than clipping or becoming unreadably small.
    function fitDocket(){
      const maxHeight=273*96/25.4,maxDensity=payment?1.8:1.5;
      content.style.setProperty("--docket-print-scale","1");
      content.classList.add("docket-measuring");
      const measure=density=>{
        content.style.setProperty("--docket-density",String(density));
        return content.getBoundingClientRect().height;
      };
      try{
        if(measure(maxDensity)<=maxHeight)return;
        const compactHeight=measure(0);
        if(compactHeight>maxHeight){
          content.style.setProperty("--docket-print-scale",String(Math.max(.8,Math.floor(maxHeight/compactHeight*100)/100)));
          return;
        }
        let low=0,high=maxDensity;
        for(let i=0;i<8;i++){
          const mid=(low+high)/2;
          if(measure(mid)<=maxHeight)low=mid;else high=mid;
        }
        measure(low);
      }finally{content.classList.remove("docket-measuring");}
    }
    fitDocket();
    w.onbeforeprint=fitDocket;
    if(focus)w.focus();
  }
  function create({request,profile,onNewCustomer,onEditCustomer,validatePreview=()=>{},getAdditionalCharges=()=>[],getAccessories=()=>null}){
    const api=(path,method="GET",body)=>request(base+path,{method,cache:"no-store",...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
    const root=el("section",null,"sale-workspace");root.hidden=true;$("appView").append(root);
    let prices=[],dealer={},active="",quoteForDraft=null,sequence=0,vehicleSyncPromise=null,pendingPricingSelection=null;
    const syncVehicleMasters=()=>vehicleSyncPromise||(vehicleSyncPromise=api("/sync-vehicle-masters","POST",{}).catch(error=>{vehicleSyncPromise=null;throw error;}));
    const load=async()=>{const data=await api("/prices");prices=data.prices;dealer=data.dealer;};
    function listPicker(host,{master=null,initialMode="Cash",financier="",quotation=null,lockModel=false,initialSelected=null,initialOptions={},initialSubsidy=false,onChange=()=>{}}={}){
      const model=select([["","Choose model / variant"],...prices.map(m=>[m._id,m.model+(m.variant?" / "+m.variant:"")])]);
      const checks=el("div",null,"sale-checks"),mode=select([["Cash","Cash"],["Finance","Finance"]]),dd=input("number"),discount=input("number"),charges=input("number"),fin=input("text",financier),summary=el("p",null,"sale-summary");
      mode.value=initialMode||"Cash";if(master)model.value=master._id;if(lockModel)model.disabled=true;if(quotation){mode.value=quotation.pricing.mode;dd.value=quotation.pricing.dd/100;discount.value=quotation.pricing.discount/100;charges.value=(quotation.pricing.financeCharges||0)/100;fin.value=quotation.pricing.financier;}
      const bookingReceived=(quotation?.advanceReceipts||[]).reduce((sum,e)=>sum+Math.max(0,e.amount-(e.refundedAmount||0)),0);
      const financeFields=[field("Finance DD amount (₹)",dd),field("Financier",fin),field("Finance charges (display only, ₹)",charges)];
      let selected=[],optionControls=[],subsidyControl=null;
      const current=()=>prices.find(x=>x._id===model.value);
      const pricingInputs=()=>lockModel?{discount:$("saleDiscount")?.value||"",dd:$("financedAmount")?.value||"",financeCharges:$("saleFinanceCharges")?.value||""}:{discount:discount.value,dd:dd.value,financeCharges:charges.value};
      function read(){
        const m=current();if(!m)throw Error("Select model pricing.");
        if(lockModel)mode.value=$("paymentMode").value;
        const values=pricingInputs();if(!lockModel&&mode.value==="Finance"&&(!String(values.dd).trim()||Number(values.dd)<=0||!fin.value.trim()||!String(values.financeCharges).trim()||Number(values.financeCharges)<0))throw Error("Enter Finance DD amount, financier and finance charges.");const payload={masterId:m._id,optionSelections:Object.fromEntries(optionControls.filter(x=>x.control.value).map(x=>[x.id,x.control.value])),applySubsidy:subsidyControl?.value==="yes",selected:m.charges.filter(c=>includedCharge(c,selected.filter(x=>x.control.checked).map(x=>x.id),mode.value)).map(c=>c.id),mode:mode.value,...(m.updatedAt?{masterRevision:m.updatedAt}:{}),dd:mode.value==="Finance"?values.dd:"0",discount:values.discount,financeCharges:mode.value==="Finance"?values.financeCharges:"0",advance:"0",financier:fin.value};
        const additionalCharges=lockModel?parseAdditionalCharges(getAdditionalCharges()):[];
        if(additionalCharges.length)payload.additionalCharges=additionalCharges.map(c=>({description:c.description,amount:(c.amount/100).toFixed(2)}));
        const accessories=lockModel?getAccessories():null;
        if(accessories)payload.accessories={rows:accessories.rows,remarks:accessories.remarks,expectedTotalPaise:accessories.totalPaise};
        const chosen=resolveCharges(m.charges,payload.selected,mode.value,payload.optionSelections),subsidy=payload.applySubsidy?m.subsidyAmount||0:0;
        const orp=chosen.reduce((s,c)=>s+c.amount,0)+additionalCharges.reduce((s,c)=>s+c.amount,0)+(accessories?.totalPaise||0)-subsidy;
        return {payload,master:m,orp,chosen,subsidy,accessories,...saleAmounts(orp,mode.value,payload)};
      }
      function update(){const finance=mode.value==="Finance";if(!lockModel){for(const wrapper of financeFields){wrapper.hidden=!finance;wrapper.style.display=finance?"":"none";}if(!finance){dd.value="";charges.value="";fin.value="";}}dd.disabled=lockModel||!finance;charges.disabled=dd.disabled;fin.disabled=lockModel||dd.disabled;try{const r=read();summary.textContent=r.payload.mode==="Finance"?"ORP "+money(r.orp)+" · Final "+money(r.net)+" · Down payment "+money(r.down)+" · Booking received "+money(bookingReceived)+" · Remaining DP "+money(Math.max(0,r.down-bookingReceived)):"Cash ORP "+money(r.orp)+" · Final sale price "+money(r.net)+" · Booking received "+money(bookingReceived)+" · Remaining payable "+money(Math.max(0,r.net-bookingReceived));if(requiresDiscountApproval(dealer,r.discount,r.master))summary.textContent+=" · GM/MD approval required (limit "+money(r.master.maxDiscountBeforeApproval||0)+")";onChange(r);}catch(e){summary.textContent=e.message;}}
      function render(){checks.replaceChildren();selected=[];optionControls=[];subsidyControl=null;for(const c of current()?.charges||[]){
        if(c.type==="selector"){const control=select([["","Not selected"],...(c.options||[]).map(o=>[o.id,o.label+" — "+money(o.amount)])]);control.value=(quotation?savedOptions(quotation.pricing):initialOptions)[c.id]||"";optionControls.push({id:c.id,control});checks.append(field(c.label,control));control.onchange=update;continue;}
        const required=(mandatoryCharge(c)||financeOnlyCharge(c))&&c.amount>0,control=input("checkbox");control.checked=required||(initialSelected!==null?initialSelected.includes(c.id):quotation?quotation.pricing.charges.some(x=>x.id===c.id):c.amount>0);control.disabled=required;selected.push({id:c.id,control,required});const label=required?el("div",c.label+" — "+money(c.amount)+(financeOnlyCharge(c)?" (finance only)":" (required)"),"sale-check"):field(c.label+" — "+money(c.amount),control);label.className="sale-check";checks.append(label);control.onchange=update;}
        if(current()?.subsidyAmount>0){subsidyControl=select([["no","No subsidy"],["yes","Apply subsidy — "+money(current().subsidyAmount)]]);subsidyControl.value=(quotation?!!quotation.pricing.subsidy:initialSubsidy)?"yes":"no";subsidyControl.onchange=update;checks.append(field("Vehicle subsidy",subsidyControl));}update();}
      function setSelection(ids,paymentMode,options={},applySubsidy=false){if(paymentMode)mode.value=paymentMode;for(const x of selected)x.control.checked=x.required||ids.includes(x.id);for(const x of optionControls)x.control.value=options[x.id]||"";if(subsidyControl)subsidyControl.value=applySubsidy?"yes":"no";update();}
      for(const n of [mode,dd,discount,charges,fin])n.oninput=update;mode.onchange=update;
      if(lockModel){checks.hidden=true;mode.disabled=true;fin.disabled=true;}model.onchange=render;host.append(field("Model / variant",model),checks,...(!lockModel?[field("Payment type",mode),financeFields[0],financeFields[1],field("Discount (₹)",discount),financeFields[2]]:[]),summary);render();return {read,update,setSelection};
    }
    const draftHost=el("div",null,"sale-editor");draftHost.hidden=true;$("customerForm").append(draftHost);
    const nominee=$("saleNominee"),relation=$("saleNomineeRelation"),age=$("saleNomineeAge"),registerAt=$("saleRegisterAt");
    function syncDraftDetails(){syncDraftFields(profile());}
    $("customerPurpose").addEventListener("change",syncDraftDetails);syncDraftDetails();
    let draftPicker=null,previewPopup=null,previewTimer=null,draftMaster=null;
    const advanceSelections=new Map();
    let bookingRows=[],fillingDraft=false;
    function syncBookingAmount(down){
      advanceSelections.clear();let remaining=Math.max(0,down);
      for(const entry of bookingRows){const applied=Math.min(remaining,Math.max(0,Number(entry.availableAmount)||0));if(applied>0){advanceSelections.set(entry._id,{value:(applied/100).toFixed(2)});remaining-=applied;}}
      const field=$("saleAdvancePaid");if(field){field.readOnly=true;field.value=((down-remaining)/100).toFixed(2);$("customerForm").dispatchEvent(new CustomEvent("ndc-booking-amount"));}
    }
    const normalized=v=>String(v??"").trim().toLowerCase().replace(/\s+/g," ");
    function matchesDraftVehicle(){return !!draftMaster&&normalized($("vehicleModel").value)===normalized(draftMaster.model)&&normalized($("variant").value)===normalized(draftMaster.variant);}
    function clearDraft(){clearTimeout(previewTimer);if(previewPopup&&!previewPopup.closed)previewPopup.close();previewPopup=null;draftHost.hidden=true;draftHost.replaceChildren();draftPicker=null;draftMaster=null;quoteForDraft=null;bookingRows=[];advanceSelections.clear();if($("saleAdvancePaid"))$("saleAdvancePaid").value="0.00";}
    $("customerForm").addEventListener("reset",clearDraft);
    async function prepareDraft({selected=null,chargeOverrides=null,optionSelections={},applySubsidy=false}={}){
      if(!roles(profile()).sales)throw Error("Only authorized sales staff or managers can create drafts.");
      const model=$("vehicleModel").value.trim(),variant=$("variant").value.trim();
      if(!model||!variant)throw Error("Fill the vehicle model and variant before preparing a draft.");
      const [match]=await Promise.all([api("/price-match?"+new URLSearchParams({model,variant})),load()]);
      if(!$("customerDialog").open||normalized($("vehicleModel").value)!==normalized(model)||normalized($("variant").value)!==normalized(variant))throw Error("Vehicle details changed. Retry.");
      const matched=match.master;if(!matched)throw Error("No matching saved price master. Contact GM/MD.");
      prices=[...prices.filter(m=>m._id!==matched._id),matched];draftMaster=matched;
      const quote=quoteForDraft;
      if(quote&&(quote.pricing.charges.some(c=>c.optionId&&!matched.charges.find(m=>m.id===c.id)?.options?.some(o=>o.id===c.optionId&&o.amount===c.amount))||(quote.pricing.subsidy>0&&quote.pricing.subsidy!==matched.subsidyAmount)))throw Error("Quotation selector or subsidy pricing changed. Generate an updated quotation before conversion.");
      if(quote&&chargeOverrides){for(const c of matched.charges){if(!chargeOverrides.has(c.id))chargeOverrides.set(c.id,quote.pricing.charges.some(x=>x.id===c.id));}}if(quote){$("paymentMode").value=quote.pricing.mode;$("paymentMode").dispatchEvent(new Event("change",{bubbles:true}));if(quote.pricing.mode==="Finance")$("financerName").value=quote.pricing.financier;for(const [id,value] of Object.entries({saleDiscount:quote.pricing.discount,financedAmount:quote.pricing.dd,saleFinanceCharges:quote.pricing.financeCharges||0}))if($(id))$(id).value=(value/100).toFixed(2);}draftHost.hidden=true;draftHost.replaceChildren(el("h3","Sale docket pricing"));
      bookingRows=[];advanceSelections.clear();if($("saleAdvancePaid")){$("saleAdvancePaid").readOnly=true;$("saleAdvancePaid").value="0.00";}
      function fill(r){
        if(fillingDraft)return;fillingDraft=true;
        try{syncBookingAmount(r.down);
        const amount=k=>((r.chosen.find(c=>c.id===k)?.amount||0)/100).toFixed(2);
        for(const [id,v] of Object.entries({exShowroomPrice:amount("ex-showroom"),invoiceAmount:((Number(amount("ex-showroom"))*100-r.subsidy)/100).toFixed(2),onRoadPrice:(r.orp/100).toFixed(2),roadTax:amount("life-tax"),insuranceAmount:amount("insurance"),registrationCharges:amount("rta")})){const n=$(id);if(n){n.value=v;}}
        $("customerForm").dispatchEvent(new CustomEvent("ndc-sale-pricing",{detail:{master:r.master,selected:r.payload.selected,optionSelections:r.payload.optionSelections,applySubsidy:r.payload.applySubsidy,chargeOverrides}}));
        schedulePreview();
        }finally{fillingDraft=false;}
      }
      draftPicker=listPicker(draftHost,{master:matched,initialMode:$("paymentMode").value,financier:$("financerName").value,quotation:quote,lockModel:true,initialOptions:optionSelections,initialSubsidy:applySubsidy,initialSelected:chargeOverrides?chargeSelection(matched.charges,chargeOverrides,$("paymentMode").value):selected,onChange:fill});
      // The advance itself was already received by Accounts: selecting it does not collect money.
      advanceSelections.clear();
      const existingAdvances=el("section",null,"sale-filter-panel"),matches=el("div",null,"sale-results");
      if(quoteForDraft?._id){
        const response=await api("/entries/advances?"+new URLSearchParams({q:quoteForDraft.quotationNumber,quotationId:quoteForDraft._id}));
        if(quoteForDraft!==quote||!draftPicker)return;
        bookingRows=(response.rows||[]).filter(e=>e.quotationId===quoteForDraft._id);
        syncBookingAmount(draftPicker.read().down);
        for(const entry of bookingRows){if(entry.availableAmount>0)matches.append(el("p",entry.receiptNumber+" · "+money(entry.availableAmount)+" available"));}
        schedulePreview();
        if(!matches.childNodes.length)matches.append(el("p","No available advance linked to this quotation."));
        existingAdvances.append(el("h3","Existing Advance Booking Receipts"),matches);draftHost.append(existingAdvances);
      }
      // All registration inputs are visible in the original customer form, never added after saving.
    }
    function getDraft(){if(!draftPicker||!matchesDraftVehicle())throw Error("Load and confirm matching sale docket pricing first.");const r=draftPicker.read();return {...r.payload,financier:r.payload.mode==="Finance"?$("financerName").value:"",nominee:nominee.value,nomineeRelation:relation.value,nomineeAge:age.value,registerAt:registerAt.value,quotationId:quoteForDraft?._id||"",advanceAllocations:[...advanceSelections].map(([entryId,amount])=>({entryId,amount:amount.value}))};}
    function previewDraft(popup){
      if(!draftPicker||!matchesDraftVehicle())throw Error("Load matching sale pricing first.");
      if(previewPopup&&previewPopup!==popup&&!previewPopup.closed)previewPopup.close();
      previewPopup=popup;renderPreview(true);
    }
    function renderPreview(focus=false){
      if(!previewPopup||previewPopup.closed||!draftPicker)return;
      try{
        validatePreview();
        const r=draftPicker.read(),draft=getDraft(),master=r.master,chosen=r.chosen;
        const customer=Object.fromEntries(["customerName","mobileNumber","careOfName","email","dateOfBirth","gender","houseNumber","villageTown","landmark","districtCode","stateName","pincode","chassisNumber","engineNumber","vehicleColor","invoiceNumber"].map(k=>[k,$(k)?.value||""]));
        customer.districtName=$("districtCode")?.selectedOptions?.[0]?.textContent||"";customer.talukaName=$("talukaCode")?.selectedOptions?.[0]?.textContent||"";
        const aadhaar=String($("aadhaarNumber")?.value||"").replace(/\D/g,"");customer.aadhaarLast4=aadhaar.length===12?aadhaar.slice(-4):"";
        const pricing={model:master.model,variant:master.variant,charges:chosen,additionalCharges:parseAdditionalCharges(draft.additionalCharges||[]),accessories:r.accessories,masterCharges:master.charges,subsidy:r.subsidy,orp:r.orp,net:r.net,discount:r.orp-r.net,mode:draft.mode,financier:draft.financier,dd:r.net-r.down,downPayment:r.down,financeCharges:r.financeCharges,advance:r.advance,balanceDownPayment:r.down-r.advance};
        print({customerId:"preview",customerCode:"Not assigned",status:"sold",createdAt:new Date(),createdBy:profile()?.username||profile()?.name||"",customer,pricing,dealer,nominee:draft.nominee,nomineeRelation:draft.nomineeRelation,nomineeAge:draft.nomineeAge,registerAt:draft.registerAt,paid:[...advanceSelections.values()].reduce((n,a)=>n+Math.round(Number(a.value)*100),0),payments:[]},null,{popup:previewPopup,preview:true,focus,canPrint:profile()?.permissions?.printDocuments!==false});
      }catch(e){if(previewPopup&&!previewPopup.closed)previewPopup.document.body.textContent="PREVIEW ONLY — "+e.message;}
    }
    function schedulePreview(){if(!previewPopup||previewPopup.closed)return;clearTimeout(previewTimer);previewTimer=setTimeout(()=>renderPreview(),150);}
    $("customerForm").addEventListener("input",schedulePreview);
    $("customerForm").addEventListener("change",schedulePreview);
    $("customerDialog")?.addEventListener("close",clearDraft);
    const panelApi=(path,method="GET",body)=>request("/api/cloud/management/"+path,{method,cache:"no-store",...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
    const totalPrice=(m,mode="Finance")=>m.charges.filter(c=>includedCharge(c,null,mode)).reduce((n,c)=>n+c.amount,0);
    async function priceView(host){
      await syncVehicleMasters();
      const {models}=await api("/models");
      const listing=el("div"),edit=el("div",null,"sale-editor sale-master-editor"),model=input(),variant=input(),discountLimit=input("number","0"),subsidyAmount=input("number","0"),rows=el("div",null,"sale-master-sections"),fields=[],total=el("div",null,"sale-master-totals");
      let editingMasterId=null;
      const pair=m=>JSON.stringify([m.model,m.variant]);
      const picker=select([["","Choose stock or saved model / variant"],...models.map(m=>[pair(m),m.model+(m.variant?" / "+m.variant:"")]),["__new","＋ Add new model / variant"]]);
      const names=el("div",null,"sale-master-identity");const identity=el("div",null,"sale-form-grid");identity.append(field("Model name",model),field("Variant",variant));names.append(el("h3","Vehicle details"),identity);names.hidden=true;
      const groups=[["Vehicle & registration","Base vehicle price and statutory charges",["ex-showroom","life-tax","rta"]],["Insurance & protection","Insurance, roadside assistance and warranty",["insurance","rsa","ew"]],["Accessories & preparation","Accessories, helmet and delivery preparation",["std","optional","helmet","pdi"]],["Finance charges","Applicable only to finance sales",["hp"]],["Custom charges","Additional dealership-specific charges",[]]];
      const groupBodies=new Map();
      function update(){const charges=fields.map(f=>({id:f.id,label:f.name.value,amount:f.type?.value==="selector"?0:Math.round((Number(f.value.value)||0)*100)}));total.replaceChildren(...["Cash","Finance"].map(mode=>{const card=el("div",null,"sale-master-total");card.append(el("span",mode+" base on-road price"),el("strong",money(charges.filter(c=>includedCharge(c,null,mode)).reduce((n,c)=>n+c.amount,0))));return card;}));}
      function buildGroups(){rows.replaceChildren();groupBodies.clear();for(const [title,description,ids] of groups){const section=el("section",null,"sale-master-section"),body=el("div",null,"sale-master-fields");section.append(el("h3",title),el("p",description),body);rows.append(section);for(const id of ids)groupBodies.set(id,body);if(!ids.length)groupBodies.set("custom",body);}}
      const createRow=(id,label,amount=0,builtIn=false,saved=null)=>{
        const name=input("text",label),value=input("number",amount/100),row=el("div",null,"sale-master-charge");
        const amountField=el("label",null,"sale-master-amount"),currency=el("span",null,"sale-master-currency");currency.append(el("span","₹"),value);amountField.append(el("span",builtIn?label:"Amount"),currency);
        if(!builtIn){row.append(field("Charge name",name));name.oninput=update;}
        const entry={id,name,value,options:[]};
        if(!mandatoryCharge({id,label})&&!financeOnlyCharge({id,label})){
          const type=select([["fixed","Fixed — text + value"],["selector","Selector — multiple options"]]),optionsHost=el("div",null,"sale-form-grid");
          row.classList.add("has-charge-type");optionsHost.style.gridColumn="1 / -1";entry.type=type;type.value=saved?.type==="selector"?"selector":"fixed";
          function addOption(option){const optionId=option?.id||"option-"+crypto.randomUUID().slice(0,12),labelInput=input("text",option?.label||""),amountInput=input("number",(option?.amount||0)/100),line=el("div",null,"sale-actions"),o={id:optionId,label:labelInput,amount:amountInput};entry.options.push(o);line.append(field("Option label",labelInput),field("Amount (₹)",amountInput),button("Remove",()=>{line.remove();entry.options.splice(entry.options.indexOf(o),1);}));optionsHost.insertBefore(line,add);}
          const add=button("Add option",()=>addOption());optionsHost.append(add);
          for(const option of saved?.options||[])addOption(option);
          const sync=()=>{const selector=type.value==="selector";amountField.hidden=selector;optionsHost.hidden=!selector;if(selector&&!entry.options.length)addOption();update();};
          type.onchange=sync;row.append(field("Charge type",type),optionsHost);amountField.hidden=type.value==="selector";optionsHost.hidden=type.value!=="selector";
        }
        row.append(amountField);if(!builtIn)row.append(button("Remove",()=>{row.remove();fields.splice(fields.indexOf(entry),1);update();}));
        fields.push(entry);value.oninput=update;(groupBodies.get(id)||groupBodies.get("custom")).append(row);
      };
      function reset(m){editingMasterId=m?._id||null;model.value=m?.model||"";variant.value=m?.variant||"";discountLimit.value=((m?.maxDiscountBeforeApproval||0)/100).toFixed(2);subsidyAmount.value=((m?.subsidyAmount||0)/100).toFixed(2);buildGroups();fields.length=0;for(const [id,label] of labels){const c=m?.charges?.find(x=>x.id===id);createRow(id,label,c?.amount||0,true,c);}for(const c of m?.charges||[])if(!labels.some(x=>x[0]===c.id))createRow(c.id,c.label,c.amount,false,c);update();}
      const form=el("div",null,"sale-settings-price-form");form.hidden=true;
      function choose(m){picker.value=pair(m);names.hidden=false;form.hidden=false;reset(prices.find(x=>pair(x)===pair(m))||m);}
      picker.onchange=()=>{if(!picker.value){form.hidden=true;return;}form.hidden=false;if(picker.value==="__new"){names.hidden=false;reset();}else{const [m,v]=JSON.parse(picker.value);choose({model:m,variant:v});}};
      const actions=el("div",null,"sale-actions");actions.append(button("Add custom charge",()=>{createRow("custom-"+crypto.randomUUID().slice(0,12),"",0);update();}),button("Save price master",async()=>{if(!model.value.trim())throw Error("Enter the model name.");await api("/prices","POST",{masterId:editingMasterId,model:model.value,variant:variant.value,maxDiscountBeforeApproval:discountLimit.value,subsidyAmount:subsidyAmount.value,charges:fields.map(x=>({id:x.id,label:x.name.value,amount:x.type?.value==="selector"?"0":x.value.value,...(x.type?.value==="selector"?{type:"selector",options:x.options.map(o=>({id:o.id,label:o.label.value,amount:o.amount.value}))}:{})}))});await load();await show("settings");}));
      const approvalHint=el("p",null,"sale-muted");
      const updateApprovalHint=()=>{approvalHint.textContent=dealer.enableMaxDiscountApproval===true?"Sales above this discount remain pending until a GM or MD approves.":"Approval is disabled. Saved vehicle limits will be used when approval is enabled.";};
      updateApprovalHint();
      form.append(names,field("Max discount before GM/MD approval required (₹)",discountLimit),approvalHint,field("Optional dealership vehicle subsidy (₹; 0 disables)",subsidyAmount),rows,total,actions);actions.lastElementChild.classList.replace("secondary","primary");
      edit.append(el("h3","Configure pricing"),field("Select model / variant",picker),form);
      listing.append(el("h3","Current price masters"),table(["Model","Variant","Ex-showroom","Cash ORP","Finance ORP","Approval limit","Updated","Action"],prices.map(m=>[m.model,m.variant,money(m.charges.find(c=>c.id==="ex-showroom")?.amount),money(totalPrice(m,"Cash")),money(totalPrice(m)),money(m.maxDiscountBeforeApproval||0),dateText(m.updatedAt),button("Edit",()=>{choose(m);edit.scrollIntoView({block:"nearest"});})])));
      if(!prices.length)listing.append(el("p","No prices configured yet."));
      const modelKey=v=>String(v||"").trim().toLowerCase().replace(/\s+/g," ");
      const priced=new Set(prices.map(m=>JSON.stringify([modelKey(m.model),modelKey(m.variant)])));
      const unpriced=models.filter(m=>m.variant&&!priced.has(JSON.stringify([modelKey(m.model),modelKey(m.variant)])));
      if(unpriced.length){
        const pending=el("section",null,"sale-master-pending");
        pending.append(el("h3","Awaiting pricing · "+unpriced.length),
          el("p","These models and variants are already in dealership stock or sales. Assign their prices before using them for new sale dockets."),
          table(["Model","Variant","Status","Action"],unpriced.map(m=>[m.model,m.variant,"Awaiting pricing",button("Assign pricing",()=>{choose(m);edit.scrollIntoView({block:"nearest"});})])));
        listing.prepend(pending);
      }
      if(["md","managing director","general manager","gm"].includes(role(profile()))){
        const policy=el("section",null,"sale-filter-panel"),toggle=input("checkbox"),note=el("p",null,"sale-muted");
        toggle.setAttribute("role","switch");toggle.checked=dealer.enableMaxDiscountApproval===true;
        const caption=field("Enable Max Discount Approval",toggle);caption.className="sale-check";
        const renderPolicy=()=>{toggle.checked=dealer.enableMaxDiscountApproval===true;note.textContent=toggle.checked?"Enabled — discounts above vehicle limits require GM/MD approval.":"Disabled — discounts do not require approval; saved vehicle limits are retained.";updateApprovalHint();};
        toggle.onchange=async()=>{
          const enabled=toggle.checked;
          if(!enabled&&!confirm("Disable discount approval? Existing pending or rejected requests will be released, and saved booking advances reconciled.")){renderPolicy();return;}
          toggle.disabled=true;
          try{
            const result=await api("/discount-approval-settings","PUT",{enabled});
            dealer.enableMaxDiscountApproval=result.enabled;renderPolicy();
            if(result.advanceAllocationDeferred)alert("Setting saved. "+result.advanceAllocationDeferred+" sale(s) need booking advance reconciliation. Refresh pending settlements and review their receipts.");
          }catch(error){try{dealer.enableMaxDiscountApproval=(await api("/discount-approval-settings")).enabled;}catch{}renderPolicy();alert(error.message);}
          finally{toggle.disabled=false;}
        };
        renderPolicy();policy.append(caption,note);host.append(policy);
      }
      host.append(edit,listing);
      if(pendingPricingSelection){choose(pendingPricingSelection);pendingPricingSelection=null;}
    }
    function printPrices(rows,header,period,{current=false}={}){
      const w=window.open("","_blank","width=1000,height=850");if(!w)throw Error("Allow popups for print preview.");
      const doc=w.document;doc.title=current?"Current dealer price list":"Dealer price list history";
      const style=doc.createElement("style");style.textContent="@page{size:A4;margin:12mm}body{font:12px Arial;color:#202020;margin:20px}h1{font-size:22px;margin-bottom:5px}h2{font-size:16px;color:#725419;border-bottom:2px solid #b18c40;padding-bottom:8px}p{margin:5px 0}table{width:100%;border-collapse:collapse;margin:10px 0}th,td{text-align:left;padding:7px;border-bottom:1px solid #ddd}th{background:#f1e8d3}article{border:1px solid #d4c6a8;padding:10px;margin:14px 0;break-inside:avoid}button{padding:8px;margin-bottom:12px}@media print{button{display:none}body{margin:0}}";doc.head.append(style);
      const add=(parent,tag,value)=>{const n=doc.createElement(tag);n.textContent=value??"";parent.append(n);return n;};
      add(doc.body,"button","Print / Save as PDF").onclick=()=>w.print();add(doc.body,"h1",header.name||"Dealership");add(doc.body,"p",header.address);add(doc.body,"p",header.phone);add(doc.body,"h2",current?"CURRENT PRICE LIST":"PRICE LIST RECONCILIATION");add(doc.body,"p",period+" · "+rows.length+(current?" models / variants":" revisions"));
      for(const row of rows){const card=add(doc.body,"article","");add(card,"h3",row.model+" / "+(row.variant||"Standard"));add(card,"p",current?"Current price · Updated "+dateTime(row.updatedAt||row.createdAt):"Effective "+dateTime(row.effectiveFrom)+" — "+(row.effectiveTo?dateTime(row.effectiveTo):"Current")+" · "+(row.updatedBy||""));const t=doc.createElement("table");for(const [name,value] of [...row.charges.flatMap(c=>c.type==="selector"?c.options.map(o=>[c.label+" — "+o.label,money(o.amount)]):[[c.label,money(c.amount)]]),...(row.subsidyAmount?[["Optional vehicle subsidy","− "+money(row.subsidyAmount)]]:[]),["Cash on-road price",money(totalPrice(row,"Cash"))],["Finance on-road price",money(totalPrice(row))]]){const tr=t.insertRow();tr.insertCell().textContent=name;tr.insertCell().textContent=value;}card.append(t);}
      w.focus();
    }
    function priceChargeDetails(master){
      const details=el("details",null,"sale-price-details"),list=el("div",null,"sale-price-charge-list");
      details.append(el("summary",master.charges.length+" price components"));
      for(const c of master.charges){
        const row=el("div"),name=el("span",c.label),amount=el("strong",c.type==="selector"?c.options.map(o=>o.label+" — "+money(o.amount)).join(" / "):money(c.amount));
        if(financeOnlyCharge(c)||mandatoryCharge(c))name.append(el("small",financeOnlyCharge(c)?"Finance only":"Required"));
        row.append(name,amount);list.append(row);
      }
      if(master.subsidyAmount)list.append(el("p","Optional vehicle subsidy — "+money(master.subsidyAmount)));
      details.append(list);return details;
    }
    async function currentPriceView(seq){
      let awaiting=[];
      if(roles(profile()).manager){
        await syncVehicleMasters();
        const {models}=await api("/models");
        if(seq!==sequence)return;
        const normalize=v=>String(v||"").trim().toLowerCase().replace(/\s+/g," ");
        const configured=new Set(prices.map(m=>JSON.stringify([normalize(m.model),normalize(m.variant)])));
        awaiting=models.filter(m=>m.variant&&!configured.has(JSON.stringify([normalize(m.model),normalize(m.variant)])));
      }
      const search=input("search"),bar=el("div",null,"sale-actions sale-toolbar"),host=el("div",null,"sale-results");
      search.placeholder="Search model or variant";search.setAttribute("aria-label","Search current price list");
      const results=()=>prices.filter(m=>[m.model,m.variant].some(v=>String(v||"").toLowerCase().includes(search.value.trim().toLowerCase())));
      function render(){
        const rows=results();
        const resultBar=el("div",null,"sale-result-count");resultBar.append(el("span",rows.length+" current price lists"));host.replaceChildren(resultBar);
        if(!rows.length)host.append(el("p","No matching current price masters."));
        else{
          const printList=button("Print latest price list",()=>printPrices(results(),dealer,"Current as displayed",{current:true}));resultBar.append(printList);
          host.append(table(["Model","Variant","Ex-showroom","Charge breakdown","Cash ORP","Finance ORP","Action"],rows.map(m=>[m.model,m.variant,money(m.charges.find(c=>c.id==="ex-showroom")?.amount),priceChargeDetails(m),money(totalPrice(m,"Cash")),money(totalPrice(m)),button("Print",()=>printPrices([m],dealer,"Current as displayed",{current:true}))])));
        }
        const waiting=awaiting.filter(m=>[m.model,m.variant].some(v=>String(v||"").toLowerCase().includes(search.value.trim().toLowerCase())));
        if(waiting.length){
          host.append(el("h3","Awaiting pricing · "+waiting.length),el("p","These stock and sales models have no saved price. Assign prices before using them on new dockets."),
            table(["Model","Variant","Status","Action"],waiting.map(m=>[m.model,m.variant,"Awaiting pricing",button("Assign pricing",async()=>{pendingPricingSelection=m;await show("settings");})])));
        }
      }
      bar.append(search,button("Search",render),button("Refresh",async()=>{await load();render();}));search.oninput=render;const filters=el("div",null,"sale-filter-panel");filters.append(bar);root.append(filters,host);render();
    }
    async function priceReport(host){
      const {models}=await api("/models");
      const from=input("date"),to=input("date"),model=select([["","All models"],...[...new Set(models.map(m=>m.model))].map(m=>[m,m])]),variant=select([["","All variants"]]),result=el("div",null,"sale-results sale-history-results"),bar=el("div",null,"sale-filter-panel sale-history-filters");
      model.onchange=()=>{variant.replaceChildren(new Option("All variants",""));for(const v of [...new Set(models.filter(m=>!model.value||m.model===model.value).map(m=>m.variant).filter(Boolean))])variant.add(new Option(v,v));};
      model.onchange();
      let ticket=0;
      async function search(){
        if(from.value&&to.value&&from.value>to.value)throw Error("From date must be on or before To date.");
        const n=++ticket,params=new URLSearchParams({from:from.value,to:to.value,model:model.value,variant:variant.value}),period=(from.value||"All dates")+" — "+(to.value||"Present");
        result.replaceChildren(el("p","Loading price revisions…"));
        try{
          const data=await api("/price-report?"+params);if(n!==ticket)return;
          const summary=el("div",null,"sale-history-summary"),heading=el("div"),actions=el("div",null,"sale-actions");
          heading.append(el("h3","Price revision history"),el("p",data.rows.length+" price revisions · "+period));
          if(data.rows.length&&profile()?.permissions?.printDocuments!==false)actions.append(button("Preview / print price list",()=>printPrices(data.rows,data.dealer,period)));
          summary.append(heading,actions);result.replaceChildren(summary);
          if(!data.rows.length){result.append(el("p","No price revisions match the selected filters.","sale-history-empty"));return;}
          result.dataset.ndcDateFilters="off";result.append(table(["Model","Variant","Effective from","Effective until","Cash ORP","Finance ORP","Charge breakdown","Revised by"],data.rows.map(r=>[r.model,r.variant,dateTime(r.effectiveFrom),r.effectiveTo?dateTime(r.effectiveTo):el("span","Current","sale-status is-good"),money(totalPrice(r,"Cash")),money(totalPrice(r)),priceChargeDetails(r),r.updatedBy||"—"])));
        }catch(e){if(n===ticket)result.replaceChildren(el("p",e.message),button("Retry",search));}
      }
      const apply=button("Apply filters",search);apply.classList.replace("secondary","primary");
      const reset=button("Reset",async()=>{from.value=to.value=model.value="";model.onchange();await search();});
      const controls=el("div",null,"sale-history-filter-actions");controls.append(apply,reset);
      bar.append(field("From date",from),field("To date",to),field("Model",model),field("Variant",variant),controls);
      host.append(bar,result);await search();
    }
    function preferences(host){
      const grid=el("div",null,"sale-editor sale-preferences-editor"),bank=el("textarea"),terms=el("textarea"),phone=input("text",dealer.phone||"");bank.value=dealer.bankDetails||"";terms.value=dealer.terms||"";
      grid.append(el("h3","Dealer preferences"),field("Bank details",bank),field("Quotation terms and conditions",terms),field("Dealer phone",phone),button("Save settings",async()=>{await api("/settings","PUT",{bankDetails:bank.value,terms:terms.value,phone:phone.value});await load();alert("Settings saved.");}));host.append(grid);
    }
    const permissionLabels={createCustomers:"Create customers",editCustomers:"Edit customers",uploadDocuments:"Upload documents",deleteDocuments:"Delete documents",exportExcel:"Export Excel",printDocuments:"Print documents",grnManagement:"Manage GRN",cancelSale:"Cancel sales",deleteVehicles:"Delete vehicles",accountsManagement:"Manage accounts",accessoriesManagement:"Manage accessories"};
    async function employees(host){
      const [data,{branches}]=await Promise.all([panelApi("employees"),panelApi("branches")]);
      const editor=el("div"),listing=el("div"),caller=role(profile()),isMD=["md","managing director"].includes(caller),allowed=p=>!["md","managing director"].includes(role(p))&&(isMD||!["gm","general manager"].includes(role(p)));
      const options=["TR Operator","Sales Executive","Manager","General Manager","Branch Manager","PDI Manager","PDI Executive","Sales Manager","Accounts Manager","Accountant","Inventory Manager","Stock Executive","Service Manager","Service Advisor","Service Executive","Customer Relations Executive","Cashier","Data Entry Operator","Receptionist","Admin Executive","HR Manager","IT Executive"].filter(profession=>allowed({profession}));
      async function reload(){host.replaceChildren();await employees(host);}
      function form(e){
        editor.replaceChildren();const box=el("div",null,"sale-editor"),grid=el("div",null,"sale-form-grid"),user=input("text",e?.username||""),name=input("text",e?.name||""),mobile=input("tel",e?.mobileNumber||""),emp=input("text",e?.employeeId||""),email=input("email",e?.email||""),reporting=input("text",e?.reportingManager||""),join=input("date",e?.joiningDate||""),expiry=input("date",e?.accountExpiresAt||""),password=input("password"),prof=select([["","Select profession"],...[...new Set([...options,...(e?[e.profession]:[])])].map(p=>[p,p])]),branch=select([["","Unassigned"],...branches.map(b=>[b.name,b.name])]),photo=input("file"),disabled=input("checkbox"),checks=el("div",null,"sale-checks"),permissions={};
        password.setAttribute("autocomplete","new-password");user.readOnly=!!e;prof.value=e?.profession||"";branch.value=e?.branch||"";photo.accept="image/jpeg";disabled.checked=!!e?.disabled;
        for(const [k,label] of Object.entries(permissionLabels)){const c=input("checkbox");c.checked=leadership({profession:prof.value})||(e?!!e.permissions?.[k]:["createCustomers","editCustomers","uploadDocuments","printDocuments"].includes(k));permissions[k]=c;const check=field(label,c);check.classList.add("sale-check");checks.append(check);}
        const syncLeadershipPermissions=()=>{const full=leadership({profession:prof.value});for(const checkbox of Object.values(permissions)){if(full)checkbox.checked=true;checkbox.disabled=full;}};
        prof.addEventListener("change",syncLeadershipPermissions);syncLeadershipPermissions();
        grid.append(field("User ID",user),field("Employee name",name),field("Mobile number",mobile),field("Profession",prof),field("Branch",branch),field("Employee code",emp),field("Email",email),field("Reporting manager",reporting),field("Joining date",join),field("Account expiry",expiry),field(e?"New password (optional)":"Password (12+ characters)",password),field(e?"Replace photo (optional JPEG)":"Profile photo (JPEG, max 110 KB)",photo));
        if(e)grid.append(field("Disable account",disabled));
        box.append(el("h3",e?"Edit employee — "+e.username:"Create employee ID"),grid,el("h3","Workspace permissions"),checks,button(e?"Save employee":"Create employee",async()=>{
          const payload={name:name.value,mobileNumber:mobile.value,profession:prof.value,branch:branch.value,employeeId:emp.value,email:email.value,reportingManager:reporting.value,joiningDate:join.value,accountExpiresAt:expiry.value,permissions:Object.fromEntries(Object.entries(permissions).map(([k,v])=>[k,v.checked]))};if(!e)payload.username=user.value;if(e)payload.disabled=disabled.checked;if(!e||password.value)payload.password=password.value;
          if(photo.files?.[0]){const file=photo.files[0];if(file.type!=="image/jpeg"||file.size>110000)throw Error("Choose a JPEG under 110 KB.");payload.profilePhoto=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error("Unable to read photo."));reader.readAsDataURL(file);});}
          if(!e&&!payload.profilePhoto)throw Error("Employee profile photo is required.");if(!confirm(e?"Save changes to "+e.username+"?":"Create this employee ID?"))return;await panelApi(e?"employees/"+e.id:"employees",e?"PATCH":"POST",payload);password.value="";await reload();
        }),button("Cancel",()=>editor.replaceChildren()));editor.append(box);editor.scrollIntoView({block:"nearest"});
      }
      host.append(el("p","Employee IDs share your existing dealership subscription and role allowances."),button("Create employee ID",()=>form()),editor,listing);
      listing.append(table(["ID / Name","Profession","Branch","Status","Last login","Action"],data.employees.map(e=>[e.username+" / "+e.name,e.profession,e.branch||"—",e.disabled?"Disabled":"Enabled",dateTime(e.lastLoginAt),allowed(e)&&e.username!==profile()?.username?button("Edit",()=>form(e)):"Owner / leadership only"])));
    }
    async function mastersView(seq){
      const groups=[["all","All Masters"],["vehicle","Vehicle Masters"]];
      const nav=el("div",null,"sale-settings-nav"),host=el("div",null,"sale-settings-content");nav.style.cssText="display:flex;flex-wrap:wrap;gap:8px";root.append(nav,host);
      let ticket=0;
      const canonical=m=>({UPI:"Bank","Bank Transfer":"Bank",Cheque:"Bank",Card:"Credit Card","Finance DD":"Bank",Other:"Custom"}[m]||m);
      function editDialog(title,inputs,saveHandler){
        const dialog=el("dialog",null,"sale-payment"),heading=el("h3",title),form=el("div",null,"sale-form-grid"),message=el("p",null,"status"),footer=el("div",null,"sale-dialog-actions");
        const values=inputs.map(([label,initial])=>{const control=input("text",initial||"");control.maxLength=label==="Variant name"?50:label==="Model name"?60:80;form.append(field(label,control));return control;});
        const close=button("Cancel",()=>dialog.close());
        const save=button("Save changes",async()=>{
          const payload=values.map(v=>v.value.trim());
          if(payload.some((v,i)=>!v&&inputs[i][0]!=="Variant name")){message.textContent="Complete all required fields.";return;}
          try{await saveHandler(payload);dialog.close();}
          catch(error){message.textContent=error.message||"Unable to update master.";}
        });
        footer.append(close,save);dialog.append(heading,form,message,footer);document.body.append(dialog);
        dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();values[0]?.focus();values[0]?.select();
      }
      function deleteDialog(label,deleteHandler){
        const dialog=el("dialog",null,"sale-payment"),message=el("p","This master can only be deleted if no stock, sale, transfer, payment or other linked record exists. The server will check before deletion."),status=el("p",null,"status"),footer=el("div",null,"sale-dialog-actions");
        const cancel=button("Cancel",()=>dialog.close()),remove=button("Delete",async()=>{
          try{await deleteHandler();dialog.close();}
          catch(error){status.textContent=error.message||"Deletion blocked by a linked record.";}
        });
        remove.classList.add("sale-danger-action");footer.append(cancel,remove);dialog.append(el("h3","Delete "+label+"?"),message,status,footer);document.body.append(dialog);
        dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();cancel.focus();
      }
      const actions=()=>el("div",null,"sale-dialog-actions");
      const deadline=async task=>{let timer;try{return await Promise.race([Promise.resolve().then(task),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Request timed out. Please retry.")),20000);})]);}finally{clearTimeout(timer);}};
      async function open(kind,page=0){
        const n=++ticket;for(const b of nav.children)b.setAttribute("aria-pressed",String(b.dataset.kind===kind));
        host.replaceChildren(el("p","Loading masters…"));
        try{

          if(kind==="all"){
            const path="/api/upload-portal/business-accounts",json=(suffix,payload)=>request(path+suffix,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
            const data=await deadline(()=>api("/masters?page=0"));if(n!==ticket||seq!==sequence)return;const books=await deadline(()=>request(path+"/masters-context",{cache:"no-store"}));if(n!==ticket||seq!==sequence)return;
            if(!Array.isArray(data?.rows)||!Array.isArray(books?.records)||!books.balances||typeof books.balances!=="object")throw Error("Invalid Masters data. Update the server and retry.");
            const groups={"Cash & bank":"asset","Receivables":"asset","Current assets":"asset","Fixed assets":"asset","Payables":"liability","Current liabilities":"liability","Loans":"liability","Capital & equity":"equity","Operating income":"income","Other income":"income","Direct costs":"expense","Operating expenses":"expense","Other expenses":"expense"},standard={"Cash":"Cash & bank","Bank":"Cash & bank","Accounts receivable":"Receivables","Inventory":"Current assets","GST input CGST":"Current assets","GST input SGST":"Current assets","GST input IGST":"Current assets","Government payment clearing":"Current assets","Fixed assets":"Fixed assets","Accounts payable":"Payables","GST output CGST":"Current liabilities","GST output SGST":"Current liabilities","GST output IGST":"Current liabilities","Loans payable":"Loans","Owner capital":"Capital & equity","Owner drawings":"Capital & equity","Opening balance equity":"Capital & equity","Sales":"Operating income","Other income":"Other income","Purchases / direct costs":"Direct costs","Operating expenses":"Operating expenses","Discounts Allowed":"Operating expenses","Other expenses":"Other expenses"};
            const records=(books.records||[]).filter(r=>!r.voidedAt),folders=records.filter(r=>r.type==="master"),accounts=records.filter(r=>r.type==="ledger"),parents=[...Object.keys(groups).map(x=>[x,x]),...folders.map(r=>[r.description,r.displayName||r.description])];
            const panel=el("div",null,"ndc-vault-masters"),styles=el("style");styles.textContent=".ndc-vault-masters{display:grid;gap:14px;min-width:0;font:inherit;color:inherit}.ndc-vault-masters .master-overview,.ndc-vault-masters .master-forms{display:grid;gap:12px;grid-template-columns:repeat(2,minmax(0,1fr))}.ndc-vault-masters .master-overview{grid-template-columns:repeat(3,minmax(0,1fr))}.ndc-vault-masters .master-metric{display:grid;gap:6px}.ndc-vault-masters .master-metric strong{font-size:1.25em}.ndc-vault-masters .section-header,.ndc-vault-masters .master-group-header,.ndc-vault-masters .master-node{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.ndc-vault-masters .master-groups{display:grid;gap:8px}.ndc-vault-masters .ledger-master-row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:12px}.ndc-vault-masters .master-row-actions{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}.ndc-vault-masters .master-row-actions button{width:auto;flex:none}.ndc-vault-masters .ledger-master-balance{text-align:right;display:grid;gap:3px}.ndc-vault-masters .master-node,.ndc-vault-masters .ledger-master-row,.ndc-vault-masters .master-group-header{padding:10px 12px;border:1px solid var(--line,rgba(128,128,128,.3));border-radius:8px}.ndc-vault-masters .master-node-name{overflow-wrap:anywhere;min-width:0}.ndc-vault-masters .master-forms label{display:block;margin:8px 0}.ndc-vault-masters .master-forms input,.ndc-vault-masters .master-forms select{width:100%}.ndc-vault-masters .page-eyebrow{color:var(--gold2);font-size:.8em}.ndc-vault-masters .master-protected,.ndc-vault-masters .master-note{color:var(--muted);font-size:.85em}.ndc-vault-masters .card{min-width:0;margin:0}.ndc-vault-masters .section-header h2{margin:0}.ndc-vault-masters .master-list-panel .master-groups{gap:18px;align-content:start}.ndc-vault-masters .master-group{display:grid;gap:6px;min-width:0;align-content:start;padding:10px;border:1px solid var(--line,rgba(128,128,128,.3));border-radius:10px}.ndc-vault-masters .master-group-header{box-sizing:border-box;min-height:64px;padding:12px 16px;background:rgba(180,145,65,.08);margin:0 0 4px;line-height:1.4}.ndc-vault-masters .master-group-heading{display:grid;gap:4px;min-width:0}.ndc-vault-masters .master-group-heading h3,.ndc-vault-masters .master-group-heading p{margin:0;line-height:1.4}.ndc-vault-masters .master-group-heading p{font-size:.85em;color:var(--muted)}.ndc-vault-masters .master-node{box-sizing:border-box;min-height:46px;padding:10px 16px;margin:0 0 0 12px;line-height:1.5;align-items:center}.ndc-vault-masters .master-node-name{flex:1 1 160px;line-height:1.5}.ndc-vault-masters .master-protected{white-space:nowrap;line-height:1.4;padding:3px 8px;border:1px solid var(--line,rgba(128,128,128,.3));border-radius:5px}.ndc-vault-masters .master-node .master-row-actions,.ndc-vault-masters .master-group-header .master-row-actions{flex:0 0 auto;align-items:center}.ndc-vault-masters .master-row-actions button{min-height:32px}.ndc-vault-masters .ledger-master-row{min-height:64px;box-sizing:border-box}.ndc-vault-masters .ledger-master-name p{margin:4px 0 0}@media(max-width:700px){.ndc-vault-masters .master-group{padding:8px}.ndc-vault-masters .master-node{margin-left:4px;padding:10px 12px}.ndc-vault-masters .master-group-header{padding:12px}.ndc-vault-masters .master-node-name{flex-basis:120px}}@media(max-width:700px){.ndc-vault-masters .master-overview,.ndc-vault-masters .master-forms,.ndc-vault-masters .ledger-master-row{grid-template-columns:1fr}.ndc-vault-masters .ledger-master-balance{text-align:left}.ndc-vault-masters .master-row-actions{justify-content:flex-start}}";panel.append(styles,el("p","WORKSPACE CONFIGURATION","page-eyebrow"),el("h2","Masters"),el("p","Manage account categories, their nodes and dealership payment ledgers."));
            const overview=el("section",null,"master-overview");for(const [label,value] of [["Account masters",Object.keys(groups).length+folders.length],["Active accounts",Object.keys(standard).length+accounts.length],["NDC CLOUD SYNC","Workspace configuration ready."]]){const card=el("div",null,"card master-metric");card.append(el("span",label),el("strong",String(value)));overview.append(card);}panel.append(overview);
            const forms=el("div",null,"master-forms");
            for(const [type,title,description] of [["master","Add master","Create a new account category."],["ledger","Add account","Add an account node to any master."]]){
              const form=el("form"),parent=select(parents),name=input();name.required=true;name.maxLength=80;name.placeholder=type==="master"?"e.g. Projects":"e.g. Project expenses";
              const save=button(title,async()=>{if(!name.value.trim())throw Error("Enter a name.");const group=groups[parent.value]?parent.value:folders.find(r=>r.description===parent.value)?.ledgerGroup;await json("",{requestId:crypto.randomUUID(),type,date:new Date(Date.now()+330*60000).toISOString().slice(0,10),description:name.value.trim(),ledgerGroup:group,parentMaster:parent.value});await open(kind);});save.className="primary";form.onsubmit=e=>{e.preventDefault();save.click();};form.append(el("h2",title),el("p",description),field("Parent master",parent),field(type==="master"?"Master name":"Account name",name),save);forms.append(form);
            }panel.append(forms);
            const ledgers=el("section",null,"card ledger-master-panel"),lh=el("div",null,"section-header"),lt=el("div"),search=input("search"),list=el("div",null,"master-groups"),payments=data.rows.filter(r=>r.kind==="payment");
            lt.append(el("span","LEDGER CREATION & MANAGEMENT","page-eyebrow"),el("h2","Ledgers ("+payments.length+")"),el("p","Create, rename or remove payment ledgers."));const add=button("New ledger",()=>{const name=input(),mode=select(["Cash","Bank","Credit Card","Custom"].map(v=>[v,v])),custom=input(),dialog=el("dialog",null,"sale-payment");dialog.append(el("h3","New payment ledger"),field("Ledger name",name),field("Payment mode",mode),field("Custom mode label (if applicable)",custom),button("Add ledger",async()=>{await api("/masters","POST",{kind:"payment",name:name.value,mode:mode.value,modeLabel:custom.value});dialog.close();await open(kind);}),button("Cancel",()=>dialog.close()));document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();});add.className="primary";lh.append(lt,add);ledgers.append(lh,field("Search ledgers",search),list);
            function renderLedgers(){list.replaceChildren();for(const r of payments.filter(r=>r.name.toLowerCase().includes(search.value.toLowerCase()))){const row=el("div",null,"ledger-master-row"),name=el("div",null,"ledger-master-name"),meta=el("div",null,"ledger-master-balance"),menu=el("div",null,"master-row-actions");name.append(el("strong",r.name),el("p",r.modeLabel||canonical(r.mode)));const balance=books.balances["PAY:"+r._id]??0;meta.append(el("small","Recorded voucher balance"),el("strong",money(balance)));menu.append(button("Edit",()=>editDialog("Edit ledger",[["Ledger name",r.name]],async([name])=>{await api("/masters/"+r._id,"PATCH",{name});await open(kind);})),button("Delete",()=>deleteDialog(r.name,async()=>{await api("/masters/"+r._id,"DELETE");await open(kind);})));row.append(name,meta,menu);list.append(row);}}search.oninput=renderLedgers;renderLedgers();ledgers.append(el("p","Linked records are protected from deletion.","master-note"));panel.append(ledgers);
            const tree=el("section",null,"card master-list-panel"),th=el("div",null,"section-header"),q=input("search"),nodes=el("div",null,"master-groups");th.append(el("h2","Accounts master"),field("Search masters or accounts",q));tree.append(th,el("p","System accounts are protected. Linked transactions and historical records are preserved.","master-note"),nodes);
            function controls(r){const menu=el("div",null,"master-row-actions");if(!r||r.sourceKind){menu.append(el("span","System protected","master-protected"));return menu;}menu.append(button("Edit",()=>editDialog("Edit account master",[["Name",r.displayName||r.description]],async([name])=>{await json("/edit",{id:r._id,revision:r.revision||0,record:{displayName:name,parentMaster:r.parentMaster||r.ledgerGroup}});await open(kind);})),button("Delete",()=>deleteDialog(r.displayName||r.description,async()=>{await json("/master/delete",{id:r._id,revision:r.revision||0,reason:"Removed unused master"});await open(kind);})));return menu;}
            function renderTree(){nodes.replaceChildren();const query=q.value.toLowerCase();for(const [key,label] of parents){if(/^tr customers$/i.test(label.trim()))continue;const folder=folders.find(r=>r.description===key),items=[...Object.entries(standard).filter(([name,g])=>g===key).map(([name])=>({name})),...accounts.filter(r=>(r.parentMaster||r.ledgerGroup)===key).map(r=>({name:r.displayName||r.description,r}))];const shown=items.filter(x=>label.toLowerCase().includes(query)||x.name.toLowerCase().includes(query));if(!shown.length&&query&&!label.toLowerCase().includes(query))continue;const group=el("div",null,"master-group"),header=el("div",null,"master-group-header"),heading=el("div",null,"master-group-heading");heading.append(el("h3",label),el("p",items.length+" accounts"));header.append(heading,controls(folder));group.append(header);for(const x of shown){const row=el("div",null,"master-node");row.append(el("span",x.name,"master-node-name"),controls(x.r));group.append(row);}nodes.append(group);}}q.oninput=renderTree;renderTree();panel.append(tree); const customerSection=el("section",null,"sale-filter-panel"),customerHost=el("div");
            customerSection.append(el("h2","TR Customers · Read only"),customerHost);panel.append(customerSection);
            let customerTicket=0;
            async function customerPage(p,initial){
              const current=++customerTicket;customerHost.replaceChildren(el("p","Loading customers…"));
              try{const result=initial||await deadline(()=>api("/masters?page="+p));if(n!==ticket||seq!==sequence||current!==customerTicket)return;
                customerHost.replaceChildren(table(["Customer ID","Customer name","Mobile"],result.customers.map(c=>[c.customerCode,c.customer?.customerName||"—",c.customer?.mobileNumber||"—"])));
                const previous=button("Previous",()=>customerPage(p-1)),next=button("Next",()=>customerPage(p+1));previous.disabled=p===0;next.disabled=(p+1)*50>=result.total;
                const pager=el("div",null,"sale-actions sale-pager");pager.append(previous,el("span","Page "+(p+1)+" · "+result.total+" customers"),next);customerHost.append(pager);
              }catch(error){if(n===ticket&&seq===sequence&&current===customerTicket)customerHost.replaceChildren(el("p",error.message),button("Retry customers",()=>customerPage(p)));}
            }
            void customerPage(0,data);
            function extraSection(label,load,render){
              const section=el("div");panel.append(section);
              async function refresh(){
                section.replaceChildren(el("p","Loading "+label+"…"));
                try{const result=await deadline(load);if(n!==ticket||seq!==sequence)return;section.replaceChildren();render(result,section);}
                catch(error){if(n===ticket&&seq===sequence)section.replaceChildren(el("p","Unable to load "+label+": "+error.message),button("Retry "+label,refresh));}
              }
              return refresh;
            }
            const loadVehicles=extraSection("vehicle masters",()=>api("/models"),(catalog,section)=>{
              const vehicles=el("section",null,"card sale-filter-panel");vehicles.append(el("h2","Vehicle masters · Read only"),el("p","Manage models and variants in the dedicated Vehicle Masters tab."),table(["Model","Variant"],catalog.models.map(r=>[r.model,r.variant||"—"])));section.append(vehicles);
            });
const loadVault=extraSection("linked VaultSphere masters",()=>api("/linked-vault-masters"),(vault,section)=>{
if(vault.connected){
  const linked=el("section",null,"card sale-filter-panel"),heading=el("div",null,"section-header"),head=el("div");
  head.append(el("span","VAULTSPHERE · LIVE SYNC","page-eyebrow"),el("h2","Shared VaultSphere ledgers & account masters"),
    el("p","Master changes are written to the linked VaultSphere workspace with revision validation."));
  const apply=async payload=>{await api("/linked-vault-masters","POST",{...payload,revision:vault.revision});await open(kind);};
  const addGroup=button("New master",()=>editDialog("Create shared master",[["Master name",""]],async([name])=>apply({action:"add_group",name})));
  heading.append(head,addGroup);linked.append(heading);
  const addAccount=button("Add account",()=>{
    const groupSelect=select((vault.groups||[]).map(g=>[g.name,g.name])),name=input(),dialog=el("dialog",null,"sale-payment"),status=el("p",null,"status");
    dialog.append(el("h3","New shared account"),field("Master group",groupSelect),field("Account name",name),status,
      button("Create",async()=>{try{await apply({action:"add_account",group:groupSelect.value,name:name.value.trim()});dialog.close();}catch(error){status.textContent=error.message;}}),
      button("Cancel",()=>dialog.close()));
    document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();
  });
  linked.append(addAccount);
  const sharedRows=[];
  for(const group of vault.groups||[]){
    if(!group.accounts?.length)sharedRows.push([group.name,"—","Empty master"]);
    for(const account of group.accounts||[]){
      const menu=actions();
      if(!["Assets","Liabilities","Equity","Income","Expenses"].includes(group.name))
        menu.append(button("Rename",()=>editDialog("Rename shared account",[["Account name",account]],async([name])=>apply({action:"rename_account",group:group.name,previous:account,name}))));
      else menu.append(el("small","System protected","master-protected"));
      sharedRows.push([group.name,account,menu]);
    }
  }
  linked.append(table(["Vault master","Account","Actions"],sharedRows));
  linked.append(el("h3","VaultSphere ledgers ("+(vault.ledgers||[]).length+")"));
  linked.append(table(["Ledger","Source"],(vault.ledgers||[]).map(name=>[name,"VaultSphere · managed in VaultSphere"])));
  section.append(linked);
}
});
const financeSection=el("section",null,"sale-filter-panel"),fn=input();financeSection.append(el("h2","Finance masters"),field("Financier name",fn),button("Add financier",async()=>{await api("/masters","POST",{kind:"finance",name:fn.value});await open(kind);}),table(["Name","Status","Actions"],data.rows.filter(r=>r.kind==="finance").map(r=>[r.name,r.active?"Active":"Inactive",r.default?"Default financier":button("Edit",()=>editDialog("Edit financier",[["Financier name",r.name]],async([name])=>{await api("/masters/"+r._id,"PATCH",{name});await open(kind);}))])));panel.append(financeSection);
const loadBranches=extraSection("branches",()=>request("/api/upload-portal/inventory/meta",{cache:"no-store"}),(meta,section)=>{const branchSection=el("section",null,"sale-filter-panel"),bn=input();branchSection.append(el("h2","Branches master"),field("Branch name",bn),button("Add branch",async()=>{await request("/api/upload-portal/inventory/branches",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:bn.value})});await open(kind);}),table(["Branch","Actions"],meta.branches.map(b=>{if(b.name.trim().toLowerCase()==="ho")return [b.name,"System protected"];const menu=actions();menu.append(button("Edit",()=>editDialog("Edit branch",[["Branch name",b.name]],async([name])=>{await request("/api/upload-portal/inventory/branches/"+encodeURIComponent(b.id),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({name})});await open(kind);})),button("Delete",()=>deleteDialog(b.name,async()=>{await request("/api/upload-portal/inventory/branches/"+encodeURIComponent(b.id),{method:"DELETE"});await open(kind);})));return [b.name,menu];})));section.append(branchSection);});
for(const card of panel.querySelectorAll(".card,.master-forms form"))card.classList.add("sale-filter-panel");host.replaceChildren(panel);
void loadVehicles();void loadVault();void loadBranches();return;
          }
          if(kind==="branches"){
            const meta=await request("/api/upload-portal/inventory/meta",{cache:"no-store"});if(n!==ticket||seq!==sequence)return;
            const name=input(),form=el("div",null,"sale-editor");name.maxLength=80;
            form.append(field("Branch name",name),button("Add branch",async()=>{
              await request("/api/upload-portal/inventory/branches",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:name.value})});
              await open(kind);
            }));
            const rows=meta.branches.map(b=>{
              if(b.name.trim().toLowerCase()==="ho")return [b.name,"Active","System protected"];
              const menu=actions();
              menu.append(button("Edit",()=>editDialog("Edit branch",[["Branch name",b.name]],async([renamed])=>{
                await request("/api/upload-portal/inventory/branches/"+encodeURIComponent(b.id),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:renamed})});await open(kind);
              })));
              menu.append(button("Delete",()=>deleteDialog(b.name,async()=>{
                await request("/api/upload-portal/inventory/branches/"+encodeURIComponent(b.id),{method:"DELETE"});await open(kind);
              })));
              return [b.name,"Active",menu];
            });
            host.replaceChildren(el("h3","Branches master"),form,table(["Branch","Status","Actions"],rows));return;
          }
          if(kind==="vehicle")await syncVehicleMasters();
          const data=await api("/masters?page="+page);if(n!==ticket||seq!==sequence)return;
          host.replaceChildren();
          if(kind==="customers"){
            host.dataset.ndcRowOffset=String(page*50);
            host.append(el("h3","Customers master · Read only"),table(["Customer ID","Customer name","Mobile"],data.customers.map(c=>[c.customerCode,c.customer?.customerName||"—",c.customer?.mobileNumber||"—"])));
            const pager=el("div",null,"sale-actions sale-pager"),prev=button("Previous",()=>open(kind,page-1)),next=button("Next",()=>open(kind,page+1));
            prev.disabled=page===0;next.disabled=(page+1)*50>=data.total;pager.append(prev,el("span",data.total+" customers"),next);host.append(pager);return;
          }
          if(kind==="vehicle"){
            const {models}=await api("/models");if(n!==ticket||seq!==sequence)return;
            const section=el("section",null,"sale-editor"),model=input(),variant=input(),grid=el("div",null,"sale-form-grid");
            grid.append(field("Model name",model),field("Variant name",variant));
            const custom=data.rows.filter(r=>r.kind==="vehicle");
            const nameKey=v=>String(v||"").toLowerCase().trim().replace(/\s+/g," ");
            const items=models.map(entry=>{
              const master=custom.find(r=>nameKey(r.model)===nameKey(entry.model)&&nameKey(r.variant)===nameKey(entry.variant));
              if(!master)return [entry.model,entry.variant||"—","Linked catalog value · read only"];
              const menu=actions();
              menu.append(button("Edit",()=>editDialog("Edit vehicle model / variant",[["Model name",master.model],["Variant name",master.variant||""]],async([newModel,newVariant])=>{
                await api("/masters/"+master._id,"PATCH",{model:newModel,variant:newVariant});await open(kind);
              })));
              menu.append(button("Delete",()=>deleteDialog(master.model+" / "+(master.variant||"—"),async()=>{
                await api("/masters/"+master._id,"DELETE");await open(kind);
              })));
              return [entry.model,entry.variant||"—",menu];
            });
            section.append(el("h3","Vehicle models & variants"),grid,button("Add model / variant",async()=>{
              await api("/masters","POST",{kind:"vehicle",model:model.value,variant:variant.value});await open(kind);
            }),table(["Model","Variant","Actions"],items));host.append(section);return;
          }
          const section=el("section",null,"sale-editor"),name=input(),mode=select(["Cash","Bank","Credit Card","Custom"].map(v=>[v,v])),custom=input(),grid=el("div",null,"sale-form-grid");
          grid.append(field(kind==="payment"?"Ledger name":"Financier name",name));
          const customField=field("Custom mode label",custom);customField.hidden=true;
          if(kind==="payment"){grid.append(field("Payment mode",mode),customField);mode.onchange=()=>{customField.hidden=mode.value!=="Custom";};}
          const rows=data.rows.filter(r=>r.kind===kind).sort((a,b)=>a.name.localeCompare(b.name)).map(r=>{
            if(r.default)return [r.name,...(kind==="payment"?[r.modeLabel||canonical(r.mode)]:[]),r.active?"Active":"Inactive","Default financier"];
            const menu=actions();
            menu.append(button("Edit",()=>editDialog(kind==="payment"?"Edit payment ledger":"Edit financier",[[kind==="payment"?"Ledger name":"Financier name",r.name]],async([renamed])=>{
              await api("/masters/"+r._id,"PATCH",{name:renamed});await open(kind);
            })));
            menu.append(button(r.active?"Deactivate":"Activate",async()=>{await api("/masters/"+r._id,"PATCH",{active:!r.active});await open(kind);}));
            if(kind==="payment")menu.append(button("Delete",()=>deleteDialog(r.name,async()=>{await api("/masters/"+r._id,"DELETE");await open(kind);})));
            return [r.name,...(kind==="payment"?[r.modeLabel||canonical(r.mode)]:[]),r.active?"Active":"Inactive",menu];
          });
          section.append(el("h3",kind==="payment"?"Payment Receivables Ledgers":"Finance masters"),grid,button(kind==="payment"?"Add ledger":"Add financier",async()=>{
            await api("/masters","POST",{kind,name:name.value,mode:mode.value,modeLabel:custom.value});await open(kind);
          }),table(["Name",...(kind==="payment"?["Mode"]:[]),"Status","Actions"],rows));host.append(section);
        }catch(error){if(n===ticket&&seq===sequence)host.replaceChildren(el("p",error.message),button("Retry",()=>open(kind,page)));}
      }
      for(const [kind,label] of groups){const b=button(label,()=>open(kind));b.className="sale-settings-card";b.dataset.kind=kind;nav.append(b);}
      await open("all");
    }
    async function wingsSettings(host){
      if(!roles(profile()).manager)throw Error("Management access is required.");
      const path="/api/upload-portal/sync/wings/settings";
      const {mapping}=await request(path,{cache:"no-store"});
      const box=el("div",null,"sale-editor"),grid=el("div",null,"sale-form-grid"),inputs={},status=el("p");
      status.setAttribute("role","status");
      for(const [key,label] of [["group","Master group"],["iceNode","ICE node"],["evNode","EV node"],["country","Country ID"]]){
        const control=input("text",mapping[key]);control.maxLength=100;control.required=true;inputs[key]=control;grid.append(field(label,control));
      }
      const save=button("Save Wings settings",async()=>{
        const values=Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.value.trim()]));
        if(Object.values(values).some(v=>!v))throw Error("Complete all four Wings mapping fields.");
        status.textContent="Saving…";
        try{
          const saved=await request(path,{method:"PUT",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({mapping:values})});
          for(const [key,control] of Object.entries(inputs))control.value=saved.mapping[key];
          status.textContent="Wings settings saved for this dealership.";
        }catch(error){status.textContent=error.message;}
      });
      save.classList.replace("secondary","primary");
      box.append(el("h3","Wings Sync"),el("p","These mappings apply to all Wings customer CSV exports for this dealership."),grid,save,status);host.append(box);
    }
    async function settingsView(seq){
      const nav=el("div",null,"sale-settings-nav"),host=el("div",null,"sale-settings-content");
      const sections=[["Price masters","Models, variants and charges",priceView],["User management","Create and manage employee IDs",employees],["Price list reports","History, reconciliation and PDF",priceReport],["Dealer preferences","Bank details and quotation terms",preferences],["Wings Sync","Customer master and node mappings",wingsSettings]];
      let current=0,selection=0;
      async function open(i){current=i;const ticket=++selection;render();host.replaceChildren(el("p","Loading…"));const content=el("div");try{await sections[i][2](content);if(ticket===selection&&seq===sequence)host.replaceChildren(content);}catch(e){if(ticket===selection&&seq===sequence)host.replaceChildren(el("p",e.message),button("Retry",()=>open(i)));}}
      function render(){nav.replaceChildren(...sections.map(([title,description],i)=>{const b=button(title,()=>open(i));b.className="sale-settings-card";b.setAttribute("data-sale-icon",["box","users","report","settings","settings"][i]);b.setAttribute("data-no-action-icon","");b.setAttribute("aria-pressed",String(i===current));b.append(el("small",description));return b;}));}
      root.append(nav,host);await open(0);
    }
    const dateTime=value=>value?new Date(value).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"}):"—";
    async function dashboardView(seq){
      const from=input("date"),to=input("date"),bar=el("div",null,"sale-actions"),host=el("div"),discountSection=el("section",null,"sale-filter-panel");
      const today=new Date(),first=new Date(today.getTime()-29*86400000),day=d=>new Date(d.getTime()+330*60000).toISOString().slice(0,10);
      from.value=day(first);to.value=day(today);let ticket=0;
      async function refreshDiscounts(){
        discountSection.replaceChildren(el("h3","Discounts"),el("p","Loading approval requests…"));
        try{
          const data=await api("/discount-approvals?status=pending"),rows=data.rows||[];
          if(seq!==sequence)return;
          if(data.enabled===false){discountSection.replaceChildren(el("h3","Discount approval"),el("p","Disabled for this dealership. GM/MD can enable it in Price masters settings."));return;}
          const details=rows.map(d=>{
            const p=d.pricing||{},c=d.customer||{},approval=d.discountApproval||{},a=el("div",null,"sale-actions");
            async function decide(decision){
              let approvedDiscount,reason="";
              if(decision==="reduce"){
                const value=prompt("Approved discount (₹), lower than "+money(approval.requestedDiscount||0),String(((approval.requestedDiscount||0)/100).toFixed(2)));
                if(value===null)return;
                if(!/^\d{1,9}(?:\.\d{1,2})?$/.test(value)||Number(value)*100>=approval.requestedDiscount)throw Error("Enter a smaller, valid discount.");
                approvedDiscount=value;
              }
              if(decision==="reject"){const answer=prompt("Reason for rejection (optional)","");if(answer===null)return;reason=answer;if(!confirm("Reject this discount request?"))return;}
              if(decision==="approve"&&!confirm("Approve discount "+money(approval.requestedDiscount)+"?"))return;
              await api("/discount-approvals/"+encodeURIComponent(d._id),"POST",{decision,approvedDiscount,reason});
              await refreshDiscounts();
            }
            a.append(button("Approve",()=>decide("approve")),button("Reject",()=>decide("reject")),button("Approve less",()=>decide("reduce")));
            return [d.customerCode||"—",c.customerName||"—",c.mobileNumber||"—",c.branch||"—",c.chassisNumber||"—",c.engineNumber||"—",(p.model||"")+" / "+(p.variant||""),money(p.orp),(p.additionalCharges||[]).map(c=>c.description+" — "+money(c.amount)).join("; ")||"—",money(approval.limit||0),money(approval.requestedDiscount||0),money(p.net),d.createdBy||"—",dateTime(d.createdAt),a];
          });
          discountSection.replaceChildren(el("h3","Discounts · Pending approvals ("+data.total+")"),el("p","Review customer, vehicle, on-road price, discount and proposed selling price. Works on mobile or desktop."),table(["CX ID","Customer","Mobile","Branch","Chassis","Engine","Model / variant","Full ORP","Additional charges","Auto limit","Requested discount","Final price","Sales executive","Created","Decision"],details));
          if(!rows.length)discountSection.append(el("p","No discount approvals pending."));
        }catch(e){discountSection.replaceChildren(el("h3","Discounts"),el("p",e.message),button("Retry",refreshDiscounts));}
      }
      async function refresh(){const n=++ticket;host.replaceChildren(el("p","Loading management metrics…"));try{const {employees,totals:t}=await api("/dashboard?"+new URLSearchParams({from:from.value,to:to.value}));if(n!==ticket||seq!==sequence)return;const cards=el("div",null,"sale-totals sale-management-metrics");for(const [label,value] of [["Completed dockets",t.sold],["Completed sale value",money(t.revenue)],["Active employees",t.activeEmployees+" / "+t.employees],["Pending dockets",t.pending],["Outstanding",money(t.outstanding)],["Quotations",t.quotes],["Draft conversion",t.quotes?(100*t.converted/t.quotes).toFixed(1)+"%":"—"]]){const c=el("div");c.append(el("span",label),el("strong",value));cards.append(c);}host.replaceChildren(cards,el("h3","Employee performance"),el("p","Active duration estimates count distinct minutes with visible workspace interaction (up to 366 days of activity history)."),table(["Employee ID","Name","Role / branch","Status","Sales","Sale value","Pending","Quotes","Converted","Settled","Active duration","Last interaction"],employees.map(e=>[e.username,e.name,e.profession+" / "+(e.branch||"—"),e.disabled?"Disabled":"Enabled",e.sold,money(e.revenue),e.pending,e.quotes,e.converted,e.settled,Math.floor(e.minutes/60)+"h "+e.minutes%60+"m",dateTime(e.lastActivity)])));}catch(e){if(n===ticket&&seq===sequence)host.replaceChildren(el("p",e.message),button("Retry",refresh));}}
      bar.append(field("From date",from),field("To date",to),button("Apply dates",refresh),button("Refresh discounts",refreshDiscounts));root.append(discountSection,bar,host);await Promise.all([refresh(),refreshDiscounts()]);
    }
    const dateText=value=>value?new Date(value).toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata"}):"—";
    const statusLabel=value=>({pending:"Pending settlement",sold:"Sold",enquiry:"Enquiry",converted:"Sale Draft Created"}[value]||value);
    function selectedButton(name,selected,fn){
      const b=button(name,fn);b.classList.add("sale-filter-tab");b.setAttribute("aria-pressed",String(selected));b.setAttribute("data-no-action-icon","");b.removeAttribute("data-sale-icon");if(selected)b.classList.add("sale-selected");return b;
    }
    function totalsBlock(summary,total){
      const row=el("div",null,"sale-totals sale-docket-totals");
      for(const [label,value] of [["Dockets",total],["Total value",money(summary?.net)],["Received",money(summary?.paid)],["Outstanding",money(summary?.balance)]]){
        const cell=el("div");cell.dataset.metric=label.toLowerCase().replace(/ /g,"-");cell.append(el("span",label),el("strong",value));row.append(cell);
      }
      return row;
    }
    function printReport(rows,summary,total,period){
      const w=window.open("","_blank","width=1000,height=750");if(!w)throw Error("Allow popups for print preview.");
      const doc=w.document;doc.title="Completed sale dockets";
      const style=doc.createElement("style");style.textContent="body{font:12px Arial;margin:20px}table{width:100%;border-collapse:collapse}th,td{padding:6px;border:1px solid #888;text-align:left}h1{font-size:20px}@media print{button{display:none}}";doc.head.append(style);
      const add=(tag,text)=>{const n=doc.createElement(tag);n.textContent=text;doc.body.append(n);return n;};
      add("h1","Completed sale dockets — report page");add("p",period);add("p","Filtered totals: "+total+" dockets · "+money(summary.net)+" total · "+money(summary.paid)+" received");
      const t=doc.createElement("table"),h=t.insertRow();for(const title of ["CX ID","Customer","Model","Closed date","ORP","Additional charges","Subsidy","Discount","Final price","Finance DD","Down payment","Finance charges (info)","Received","Closed by"])h.append(Object.assign(doc.createElement("th"),{textContent:title}));
      for(const d of rows){const r=t.insertRow();for(const value of [d.customerCode,d.customer.customerName,d.pricing.model,dateText(d.closedAt),money(d.pricing.orp??d.pricing.net),money(additionalTotal(d.pricing)),money(d.pricing.subsidy||0),money(d.pricing.discount),money(d.pricing.net),d.pricing.mode==="Finance"?money(d.pricing.dd):"—",d.pricing.mode==="Finance"?money(d.pricing.downPayment):"—",d.pricing.mode==="Finance"?money(d.pricing.financeCharges):"—",money(d.paid),d.closedBy])r.insertCell().textContent=value||"";}
      doc.body.append(t);add("button","Print / Save as PDF").onclick=()=>w.print();w.focus();
    }
    // Read-only NDC ledger reports follow VaultSphere's filter/generate/export workflow,
    // but use only NDC sales receipt records through the authenticated sales API.
    function paymentLedgerReports(host,seq){
      host.replaceChildren();
      const pane=el("section",null,"sale-ledger-report"),filterBox=el("div",null,"sale-filter-panel");
      const heading=el("div",null,"sale-ledger-heading");
      heading.append(el("h2","Payment ledger reports"),el("p","Review receipts recorded against payment ledgers in NDC Masters. Approved finance DD is not counted until actually received."));
      const ledger=select([["all","All ledgers"],["custom","Custom selection"]]),preset=select([["all","All dates"],["today","Today"],["month","This month"],["year","This financial year"],["custom","Custom range"]]);
      const reportType=select([["transactions","Ledger-wise Report"],["balances","Ledger Balance Report"]]);
      const from=input("date"),to=input("date"),search=input("search");
      search.placeholder="Search REC, CX, transaction ID or description";search.setAttribute("aria-label","Search payment ledger receipts");
      const controls=el("div",null,"sale-ledger-controls"),metrics=el("div",null,"sale-totals sale-docket-totals"),results=el("div",null,"sale-results"),pager=el("div",null,"sale-actions sale-pager"),message=el("p",null,"sale-ledger-note");
      const generate=button("Generate report",()=>load(0,true)),refresh=button("Refresh",()=>load(0,true)),exportBtn=button("Export full report CSV",()=>exportCsv());
      generate.classList.replace("secondary","primary");exportBtn.disabled=true;
      controls.append(field("Report type",reportType),field("Payment ledger",ledger),field("Date range",preset),field("From",from),field("To",to));
      const actions=el("div",null,"sale-actions sale-ledger-actions");const excel=button("Export all (Excel)",()=>bulk("xlsx")),zip=button("Export all CSVs (ZIP)",()=>bulk("zip"));
      excel.disabled=zip.disabled=true;actions.append(generate,refresh,exportBtn,excel,zip);
      const picker=el("div",null,"sale-filter-panel"),choices=el("div",null,"sale-ledger-controls"),count=el("span");
      let available=[],chosen=new Set();
      function renderChoices(){choices.replaceChildren();for(const l of available){const c=input("checkbox");c.checked=chosen.has(l.id);c.onchange=()=>{if(c.checked)chosen.add(l.id);else chosen.delete(l.id);count.textContent=chosen.size+" selected";};const label=el("label");label.append(c,document.createTextNode(l.name+(l.active?"":" (inactive)")));choices.append(label);}count.textContent=chosen.size+" selected";picker.hidden=ledger.value!=="custom";}
      picker.append(el("h3","Select ledgers"),button("Select all",()=>{chosen=new Set(available.map(l=>l.id));renderChoices();}),button("Clear all",()=>{chosen.clear();renderChoices();}),count,choices);
      ledger.onchange=renderChoices;picker.hidden=true;
      const searchPanel=el("div",null,"sale-filter-panel");searchPanel.append(el("h3","Transaction search"),field("Receipt, customer, transaction ID or description",search),button("Search transactions",()=>load(0,true)));filterBox.append(controls,picker,actions);results.dataset.ndcDateFilters="off";pane.append(heading,searchPanel,filterBox,metrics,message,results);host.append(pane);
      let latest=0,last=null,currentPage=0,loading=false;
      function localDate(date){const d=new Date(date.getTime()+330*60000);return d.toISOString().slice(0,10);}
      function applyPreset(){
        const now=new Date(),today=localDate(now);
        if(preset.value==="all"){from.value=to.value="";return;}
        to.value=today;
        if(preset.value==="today")from.value=today;
        else if(preset.value==="month")from.value=today.slice(0,7)+"-01";
        else if(preset.value==="year"){const fyYear=Number(today.slice(5,7))>=4?Number(today.slice(0,4)):Number(today.slice(0,4))-1;from.value=fyYear+"-04-01";}
      }
      preset.onchange=()=>{if(preset.value!=="custom")applyPreset();};
      for(const date of [from,to])date.onchange=()=>{preset.value="custom";};
      function csvQuote(value){const v=String(value??"");return '"'+(/^[=+@\-\t\r]/.test(v)?"'":"")+v.replaceAll('"','""')+'"';}
      function downloadCsv(rows){
        const cols=["Sl.No","Date","Ledger","Receipt No.","Customer","Customer ID","Mode","External reference","Branch","Received by","Debit (INR)","Credit (INR)","Running balance (INR)"];
        const records=rows.map((r,i)=>[i+1,r.date,r.ledger,r.receiptNumber,r.customer,r.customerId,r.mode,r.reference,r.branch,r.receivedBy,(r.debit/100).toFixed(2),(r.credit/100).toFixed(2),(r.balance/100).toFixed(2)]);
        const total=last?.summary||{};
        const csv=[cols,...records,[],["Opening balance (INR)",(total.opening/100).toFixed(2)],["Total receipts / credits (INR)",(total.credit/100).toFixed(2)],["Total payments / debits (INR)",(total.debit/100).toFixed(2)],["Closing balance (INR)",(total.closing/100).toFixed(2)]].map(r=>r.map(csvQuote).join(",")).join("\r\n");
        const url=URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"}));
        const a=document.createElement("a");a.href=url;a.download="NDC-Payment-Ledger-"+(from.value||"all")+"-"+(to.value||"dates")+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      }
      async function exportCsv(){
        if(!last||loading)return;
        exportBtn.disabled=true;
        try{
          // Export every matching row, not just the visible page.
          const all=last.rows,count=last.total;
          if(count>50000)throw Error("Report exceeds the safe export limit of 50,000 rows. Narrow the date range.");
          if(filterState()!==last.key)throw Error("Generate again after changing filters.");downloadCsv(all);
        }catch(e){message.textContent="Export unavailable: "+e.message;}
        finally{exportBtn.disabled=!last||!last.total;}
      }
      async function bulk(format){
        if(!last||loading||last.key!==filterState()){message.textContent="Generate the report again before exporting.";return;}
        const snapshot=last;excel.disabled=zip.disabled=true;
        try{
          const reports=snapshot.ledgers.map((l,i)=>({name:(i+1)+"-"+l.name.replace(/[\\/:*?\[\]<>|"]/g,"_"),rows:[["Ledger",l.name],["Opening balance",l.opening/100],["Debit",l.debit/100],["Credit",l.credit/100],["Closing balance",l.closing/100],[],["Date","Receipt No.","Customer","Customer ID","Mode","External reference","Branch","Received by","Debit","Credit","Balance"],...snapshot.rows.filter(r=>r.ledgerId===l.id).map(r=>[r.date,r.receiptNumber,r.customer,r.customerId,r.mode,r.reference,r.branch,r.receivedBy,r.debit/100,r.credit/100,r.balance/100]),["TOTAL","","","","","","","",l.debit/100,l.credit/100,l.closing/100]]}));
          if(format==="xlsx"){
            if(!window.XLSX)throw Error("Excel export library unavailable.");
            const book=window.XLSX.utils.book_new();for(const r of reports)window.XLSX.utils.book_append_sheet(book,window.XLSX.utils.aoa_to_sheet(r.rows),r.name.slice(0,31));window.XLSX.writeFile(book,"NDC-ledger-reports.xlsx");
          }else{
            if(!window.JSZip)throw Error("ZIP export library unavailable.");
            const archive=new window.JSZip();for(const r of reports)archive.file(r.name+".csv","\uFEFF"+r.rows.map(row=>row.map(v=>typeof v==="number"?String(v):csvQuote(v)).join(",")).join("\r\n"));
            const url=URL.createObjectURL(await archive.generateAsync({type:"blob"}));const link=document.createElement("a");link.href=url;link.download="NDC-ledger-reports.zip";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
          }
        }catch(e){message.textContent="Export unavailable: "+e.message;}finally{excel.disabled=zip.disabled=!last||loading;}
      }
      const params=()=>({ledgerId:"all",...(ledger.value==="custom"?{ledgerIds:[...chosen].sort().join(",")}:{}),from:from.value,to:to.value,q:search.value.trim()});
      const filterState=()=>JSON.stringify(params());
      reportType.onchange=()=>{if(last&&last.key===filterState())draw(last);};
      function assignLedger(row){
        const modeGroup=m=>({UPI:"Bank","Bank Transfer":"Bank",Cheque:"Bank",Card:"Credit Card","Finance DD":"Bank",Other:"Custom"}[m]||m);
        const matching=available.filter(l=>l.id!=="unassigned"&&l.active&&modeGroup(l.mode)===modeGroup(row.mode));
        const dialog=el("dialog",null,"sale-payment"),pick=select([["","Select receiving ledger"],...matching.map(l=>[l.id,l.name])]),reason=input(),status=el("p",null,"status"),footer=el("div",null,"sale-dialog-actions");
        reason.maxLength=500;
        const submit=button("Confirm assignment",async()=>{
          if(!pick.value||reason.value.trim().length<3){status.textContent="Select the correct ledger and enter a reason.";return;}
          try{await api("/payment-ledger-report/assign","POST",{voucherId:row.id,ledgerId:pick.value,reason:reason.value.trim()});dialog.close();await load(0,true);}
          catch(e){status.textContent=e.message;}
        });
        submit.disabled=!matching.length;
        footer.append(button("Cancel",()=>dialog.close()),submit);
        dialog.append(el("h3","Assign Ledger"),el("p",row.receiptNumber+" · "+row.customer+" · "+row.mode+" · "+money(row.credit)),el("p","Confirm the actual receiving account using the original payment evidence. The receipt amount and customer balance will not change."),field("Receiving ledger",pick),field("Reason for assignment",reason),status,footer);
        if(!matching.length)status.textContent="Create an active "+modeGroup(row.mode)+" ledger in Masters first.";
        document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();pick.focus();
      }
      function draw(data){
        last={...data,key:filterState()};currentPage=data.page;
        metrics.replaceChildren();
        for(const [label,n] of [["Opening balance",data.summary.opening],["Total receipts / credit",data.summary.credit],["Total payouts / debit",data.summary.debit],["Closing balance",data.summary.closing]]){
          const cell=el("div");cell.dataset.metric=label.toLowerCase().replace(/ /g,"-");cell.append(el("span",label),el("strong",money(n)));metrics.append(cell);
        }
        message.textContent=data.total+" matching receipts · "+data.summary.count+" recorded transactions. Search filters transaction rows only; balances and insights cover the full selected period.";
        results.replaceChildren();
        if(reportType.value==="transactions"){
          for(const l of data.ledgers){
            const section=el("section",null,"sale-filter-panel"),summary=el("div",null,"sale-totals sale-docket-totals");
            section.append(el("h3",l.name),el("p","Report period: "+(from.value||"All dates")+" — "+(to.value||"Present")));
            for(const [label,n] of [["Opening balance",l.opening],["Debit",l.debit],["Credit",l.credit],["Closing balance",l.closing]]){const c=el("div");c.append(el("span",label),el("strong",money(n)));summary.append(c);}
            section.append(summary);
            const rows=data.rows.filter(r=>r.ledgerId===l.id);
            const assignable=l.id==="unassigned";
            const wrapper=table(["Date","Receipt No.","Customer","Customer ID","Mode","External reference","Branch","Received by","Debit","Credit","Balance",...(assignable?["Actions"]:[])],rows.map(r=>[r.date,r.receiptNumber||"—",r.customer,r.customerId,r.mode,r.reference||"—",r.branch,r.receivedBy,money(r.debit),money(r.credit),money(r.balance),...(assignable?[r.canAssignLedger?button("Assign Ledger",()=>assignLedger(r)):"—"]:[])]));
            const t=wrapper.matches("table")?wrapper:wrapper.querySelector("table");
            if(t){t.dataset.exportName="NDC-"+l.name;t.ndcClosingBalance=l.closing;}
            section.append(wrapper);if(!rows.length)section.append(el("p","No matching transactions."));results.append(section);
          }
        }
        {
          const addTable=(title,headers,rows)=>{results.append(el("h3",title),table(headers,rows));};
          const stats=data.analytics||{},ledgers=data.ledgers||[];
          const balances=()=>addTable("Ledger balance report",["Ledger","Opening","Receipts / Credit","Payouts / Debit","Closing","Transactions"],ledgers.map(l=>[l.name,money(l.opening),money(l.credit),money(l.debit),money(l.closing),String(l.count)]));
          if(reportType.value==="balances")balances();
          {
            const chart=(title,items,keys)=>{const section=el("section",null,"sale-filter-panel");section.append(el("h3",title));const max=Math.max(1,...items.flatMap(x=>keys.map(k=>Math.abs(x[k]||0))));for(const item of items){const line=el("div",null,"sale-ledger-chart-row");line.append(el("strong",item.name));for(const k of keys){const label=el("span",(k==="credit"?"Receipts / Credit":k==="debit"?"Payouts / Debit":k)+": "+money(item[k]||0));const bar=el("div",null,"sale-ledger-chart-track"),fill=el("div");fill.style.width=(Math.abs(item[k]||0)/max*100)+"%";fill.style.background=k==="credit"?"var(--gold2)":k==="debit"?"var(--muted)":"var(--gold2)";bar.append(fill);line.append(label,bar);}section.append(line);}results.append(section);};
            const groups=(title,items)=>addTable(title,["Group","Receipts / Credit","Payouts / Debit","Transactions"],items.map(x=>[x.name,money(x.credit),money(x.debit),String(x.count)]));
            const daily=stats.daily||[],monthly=stats.monthly||[];
            addTable("Basic reports",["Metric","Value"],[["Average receipt",money(Math.round(data.summary.credit/Math.max(1,data.summary.count)))],["Average daily receipts",money(Math.round(data.summary.credit/Math.max(1,daily.length)))],["Average monthly receipts",money(Math.round(data.summary.credit/Math.max(1,monthly.length)))],["Recorded days",String(daily.length)]]);
            chart("Receipts vs payments",[{name:"Selected period",debit:data.summary.debit,credit:data.summary.credit}],["debit","credit"]);
            chart("Monthly totals",monthly,["debit","credit"]);chart("Balance over time",stats.trend||[],["balance"]);
            groups("Payment mode summary",stats.modes||[]);groups("Branch summary",stats.branches||[]);groups("Monthly summary",monthly);
            addTable("Top receipts",["Receipt No.","Customer ID","Customer","Ledger","Amount"],(stats.top||[]).map(r=>[r.receiptNumber,r.customerId,r.customer,r.ledger,money(r.credit)]));
          }
        }
        for(const reportTable of results.querySelectorAll("table")){reportTable.dataset.exportName="NDC-Payment-Ledger";}window.NdcTable?.refresh();
        exportBtn.disabled=!data.total;excel.disabled=zip.disabled=!data.ledgers.length;
      }
      async function load(page=0,renew=false){
        if(ledger.value==="custom"&&(!chosen.size||chosen.size>100)){message.textContent="Select between 1 and 100 ledgers.";return;}const request=params(),requestKey=filterState();const ticket=++latest;loading=true;excel.disabled=zip.disabled=true;generate.disabled=refresh.disabled=exportBtn.disabled=true;
        results.replaceChildren(el("p","Generating payment ledger report…"));pager.replaceChildren();message.textContent="";
        try{
          const data=await api("/payment-ledger-report?"+new URLSearchParams({...request,page}));
          if(seq!==sequence||ticket!==latest)return;
          const first=!available.length;available=data.availableLedgers||data.ledgers;if(first)chosen=new Set(available.map(l=>l.id));renderChoices();
          if(data.total>50000)throw Error("Select a shorter reporting period (maximum 50,000 transactions).");
          for(let p=1;p*data.pageSize<data.total;p++){const next=await api("/payment-ledger-report?"+new URLSearchParams({...request,page:p}));if(seq!==sequence||ticket!==latest)return;data.rows.push(...next.rows);}
          if(requestKey!==filterState())throw Error("Filters changed. Generate the report again.");draw(data);
        }catch(e){
          if(seq!==sequence||ticket!==latest)return;
          last=null;metrics.replaceChildren();pager.replaceChildren();results.replaceChildren();message.textContent="Report unavailable: "+e.message;
          results.append(button("Retry",()=>load(page,true)));
        }finally{if(ticket===latest){loading=false;generate.disabled=refresh.disabled=false;exportBtn.disabled=!last||!last.total;}}
      }
      applyPreset();void load(0,true);
    }

    // Cloud-only accounting dashboard; no VaultSphere iframe or shared database.
    async function entriesView(host,seq){
      const context=await api("/entries/context");
      if(typeof context?.vaultLinked!=="boolean"||!Array.isArray(context.ledgers)||!Array.isArray(context.records)||!Array.isArray(context.branches))throw Error("Invalid Entries context. Update the server and retry.");
      const vaultLinked=context.vaultLinked;
      const customerAccounts=vaultLinked?{rows:[]}:await api("/entries/customer-accounts");
      if(seq!==sequence||host.isConnected===false)return;
      const business=context.dealer||{};
      const ledgers=context.ledgers.filter(r=>r.kind==="payment"&&r.active!==false);
      const panel=el("div",null,"ndc-vault-entries"),heading=el("div",null,"filter-section"),
        ledger=select(ledgers.map(r=>[r._id,r.name])),
        from=input("date"),to=input("date"),category=select([["","All categories"],...["Advance Booking","Customer Payment","Booking Refund","Miscellaneous Income","Dealership Expenses","Other"].map(x=>[x,x])]),
        typeFilter=select([["","All types"],["Credit","Credit / Money in"],["Debit","Debit / Money out"]]),
        branchFilter=input("search"),minAmount=input("number"),maxAmount=input("number"),
        bookingStatus=select([["","All booking statuses"],["Unallocated","Unallocated"],["Partially allocated","Partially allocated"],["Fully allocated","Fully allocated"],["Partially refunded","Partially refunded"],["Refunded","Refunded"]]),
        metrics=el("div",null,"summary-grid"),health=el("div",null,"wealth-light-section card"),insights=el("div",null,"ledger-insights"),
        form=el("div",null,"entry-form"),results=el("div",null,"table-panel");
      const displayEntryId=e=>/^REC\d+$/.test(e.receiptNumber||"")?e.receiptNumber:/^TRAN\d+$/.test(e.transactionId||"")?e.transactionId:"—";
      const receipt=(e)=>print({dealer:business,customer:e.customer,pricing:{model:e.customer?.model,variant:e.customer?.variant},quotationNumber:e.quotationNumber||e.customer?.quotationNumber},{booking:true,receiptNumber:e.receiptNumber,amount:e.amount,receivedAt:e.date+"T00:00:00+05:30",mode:e.paymentMode,reference:e.reference,receivedBy:e.createdBy,branch:e.branchName,ledger:e.receivingAccountName});
      const dlg=(title,fields,onSave)=>{
        const dialog=el("dialog",null,"sale-payment"),footer=el("div",null,"sale-dialog-actions"),message=el("p");
        const close=button("Cancel",()=>dialog.close()),save=button("Confirm",async()=>{try{await onSave();dialog.close();await refresh(0);}catch(e){message.textContent=e.message;}});
        save.classList.replace("secondary","primary");footer.append(close,save);dialog.append(el("h3",title),...fields,message,footer);
        document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();
      };
      async function linkAction(entry){
        const data=await api("/quotations?"+new URLSearchParams({q:entry.customer.mobileNumber}));
        const options=(data.quotations||[]).filter(q=>q.customer.mobileNumber===entry.customer.mobileNumber&&q.status==="pending");
        if(!options.length)throw Error("No matching pending quotation.");
        const picker=select(options.map(q=>[q._id,(q.quotationNumber||"Quotation")+" · "+q.customer.customerName]));
        dlg("Link existing booking "+entry.receiptNumber,[field("Quotation",picker)],async()=>{await api("/entries/"+entry._id+"/quotation","POST",{quotationId:picker.value});});
      }
      async function allocateAction(entry){
        const data=await api("/dockets?"+new URLSearchParams({status:"pending",q:entry.customer.mobileNumber}));
        const options=(data.dockets||[]).filter(d=>d.customer.mobileNumber===entry.customer.mobileNumber&&(d.settlement?.customer||0)>0);
        if(!options.length)throw Error("No matching unsettled sale dockets.");
        const picker=select(options.map(d=>[d._id,d.customerCode+" · "+d.customer.customerName+" · due "+money(d.settlement.customer)])),
          amount=input("number",String(entry.availableAmount/100));amount.min="0.01";amount.step="0.01";
        dlg("Apply booking "+entry.receiptNumber,[field("Sale docket",picker),field("Allocate amount (₹)",amount)],async()=>{
          await api("/entries/"+entry._id+"/allocate","POST",{docketId:picker.value,amount:amount.value,requestId:crypto.randomUUID()});
        });
      }
      function editAction(entry){
        const description=input("text",entry.description||""),remarks=input("text",entry.remarks||""),reason=input("text");
        dlg("Edit transaction notes · "+entry.transactionId,[field("Description",description),field("Remarks",remarks),
          field("Reason for correction",reason)],async()=>{
          await api("/entries/"+entry._id,"PATCH",{description:description.value,remarks:remarks.value,reason:reason.value});
        });
      }
      function reverseAction(entry){
        const reason=input("text"),date=input("date");date.value=new Date().toISOString().slice(0,10);
        const requestId=crypto.randomUUID();
        dlg("Reverse transaction · "+entry.transactionId,[el("p","An equal-and-opposite journal will be recorded. The original receipt remains unchanged."),
          field("Reversal date",date),field("Reason (required)",reason)],async()=>{
          if(!confirm("Reverse "+entry.transactionId+" for "+money(entry.amount)+"?"))return;
          await api("/entries/"+entry._id+"/reverse","POST",{requestId,date:date.value,reason:reason.value});
        });
      }
      async function historyAction(entry){
        const data=await api("/entries/"+entry._id+"/history"),dialog=el("dialog",null,"sale-payment");
        const content=el("div",null,"sale-results");
        for(const event of data.events||[])content.append(el("p",
          new Date(event.at).toLocaleString("en-IN")+" · "+event.action+" · "+event.actor+
          " · "+JSON.stringify(event.changes||{})));
        if(!data.events?.length)content.append(el("p","No activity recorded."));
        dialog.append(el("h3","Audit history · "+entry.transactionId),content,button("Close",()=>dialog.close()));
        document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();
      }
      function refundAction(entry){
        const amount=input("number",String(entry.availableAmount/100)),reference=input(),remarks=input();
        dlg("Refund booking "+entry.receiptNumber,[field("Refund amount (₹)",amount),field("Reference / UTR",reference),field("Remarks",remarks)],async()=>{
          await api("/entries/"+entry._id+"/refund","POST",{amount:amount.value,reference:reference.value,remarks:remarks.value,requestId:crypto.randomUUID()});
        });
      }
      const account=select([]),
        branch=select([...new Set(["HO",...context.branches.map(b=>b.name)])].map(n=>[n,n])),payment=ledger,
        amount=input("number"),date=input("date"),description=input(),reference=input(),remarks=input(),
        type=select([["Credit","Credit / Money in"],["Debit","Debit / Money out"]]),customerName=input(),mobile=input("tel"),
        model=input(),variant=input(),customerId=input(),enquiry=input(),quotation=input();
      date.value=new Date().toISOString().slice(0,10);amount.required=true;amount.step="0.01";amount.min="0.01";
      const chartGroups={"Cash & bank":"asset","Receivables":"asset","Current assets":"asset","Fixed assets":"asset","Payables":"liability","Current liabilities":"liability","Loans":"liability","Capital & equity":"equity","Operating income":"income","Other income":"income","Direct costs":"expense","Operating expenses":"expense","Other expenses":"expense"},standardAccounts={"Cash":"Cash & bank","Bank":"Cash & bank","Accounts receivable":"Receivables","Inventory":"Current assets","GST input CGST":"Current assets","GST input SGST":"Current assets","GST input IGST":"Current assets","Government payment clearing":"Current assets","Fixed assets":"Fixed assets","Accounts payable":"Payables","GST output CGST":"Current liabilities","GST output SGST":"Current liabilities","GST output IGST":"Current liabilities","Loans payable":"Loans","Owner capital":"Capital & equity","Owner drawings":"Capital & equity","Opening balance equity":"Capital & equity","Sales":"Operating income","Other income":"Other income","Purchases / direct costs":"Direct costs","Operating expenses":"Operating expenses","Discounts Allowed":"Operating expenses","Other expenses":"Other expenses"};
      const activeRecords=[...context.records,...(customerAccounts.rows||[])].filter(r=>!r.voidedAt);
      const folderIndex=new Map(activeRecords.filter(r=>r.type==="master").map(r=>[r.description,r]));
      const masterPath=(name)=>{
        const parts=[],seen=new Set();let parent=name;
        while(parent&&!seen.has(parent)){
          seen.add(parent);const folder=folderIndex.get(parent);
          if(!folder){parts.unshift(parent);break;}
          parts.unshift(folder.displayName||folder.description);
          parent=folder.parentMaster||folder.ledgerGroup;
        }
        return parts.join(" / ");
      };
      // Identical system account definitions and persisted custom ledgers to Cloud Accounting Masters.
      const chart=new Map(Object.entries(standardAccounts).map(([name,group])=>[name,{name,label:name,group,parent:group}]));
      for(const row of activeRecords){
        if(row.type!=="ledger"||!Object.hasOwn(chartGroups,row.ledgerGroup))continue;
        chart.set(row.description,{name:row.description,label:row.displayName||row.description,
          group:row.ledgerGroup,parent:row.parentMaster||row.ledgerGroup});
      }
      const choices=(vaultLinked?[]:[...chart.values()]).filter(r=>r.group!=="Cash & bank"&&r.name!=="Advance Booking")
        .map(r=>({...r,path:masterPath(r.parent||r.group)}))
        .sort((a,b)=>a.path.localeCompare(b.path)||a.label.localeCompare(b.label,undefined,{sensitivity:"base"})||a.name.localeCompare(b.name));
      const accountSearch=input("search"),accountStatus=el("small",null,"ledger-selection-hint");
      accountSearch.placeholder="Search dealership accounts...";
      accountSearch.setAttribute("aria-label","Search dealership accounts");
      const bookingFields=el("div",null,"booking-grid");
      bookingFields.append(el("h3","Link advance to quotation"),field("Quotation ID (required)",quotation));quotation.placeholder="QUOT0000001";
      const quotePreview=el("p",null,"status");bookingFields.append(quotePreview);
      let quoteTicket=0,verifiedQuote="";
      async function verifyQuote(){
        const ticket=++quoteTicket,number=quotation.value.trim().toUpperCase();verifiedQuote="";
        if(!/^QUOT\d+$/.test(number)){quotePreview.textContent="Enter a valid quotation ID.";return;}
        quotePreview.textContent="Checking quotation…";
        try{const data=await api("/entries/quotation-preview?"+new URLSearchParams({number}));if(ticket!==quoteTicket)return;
          const q=data.quotation;verifiedQuote=number;quotePreview.textContent=q.customerName+" · "+q.model+" / "+q.variant;
        }catch(error){if(ticket===quoteTicket)quotePreview.textContent=error.message;}
      }
      quotation.oninput=verifyQuote;

      const renderAccounts=()=>{
        const terms=accountSearch.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const matched=choices.filter(c=>terms.every(term=>(c.path+" "+c.label+" "+c.name).toLowerCase().includes(term)));
        const previous=account.value;account.replaceChildren(new Option("Advance Booking","Advance Booking"));
        const byGroup=new Map();
        for(const item of matched){
          if(!byGroup.has(item.path)){const group=el("optgroup");group.label=item.path;byGroup.set(item.path,group);account.append(group);}
          byGroup.get(item.path).append(new Option(item.label,"account:"+item.name));
        }
        if([...account.options].some(o=>o.value===previous))account.value=previous;
        else if(terms.length)account.value="";
        else account.value="Advance Booking";
        accountStatus.textContent=vaultLinked?"VaultSphere linked · Only advance booking is available here. Post other transactions in VaultSphere.":matched.length+" of "+choices.length+" dealership accounts"+(terms.length?" matched":"");
        syncBooking();
      };
      const syncBooking=()=>{
        const booking=account.value==="Advance Booking";
        bookingFields.hidden=!booking;
        if(booking)type.value="Credit";
        type.disabled=booking;
      };account.onchange=syncBooking;accountSearch.oninput=renderAccounts;accountSearch.disabled=vaultLinked;renderAccounts();
      const entryStatus=el("p");
      const clear=()=>{pendingEntryRequestId=null;for(const inputNode of [amount,description,reference,remarks,customerName,mobile,model,variant,customerId,enquiry,quotation])inputNode.value="";entryStatus.textContent="";};
      let pendingEntryRequestId=null;
      const save=button("Add entry",async()=>{
        if(!payment.value)throw Error("Create a Payment Receivables Ledger in Masters first.");if(account.value==="Advance Booking"&&verifiedQuote!==quotation.value.trim().toUpperCase())throw Error("Verify the pending quotation first.");if(account.value!=="Advance Booking"&&!account.value.startsWith("account:"))throw Error("Choose an account from Masters.");
        const data=await api("/entries","POST",{requestId:pendingEntryRequestId||(pendingEntryRequestId=crypto.randomUUID()),category:account.value==="Advance Booking"?"Advance Booking":"Other",type:type.value,
          date:date.value,description:description.value,amount:amount.value,reference:reference.value,remarks:remarks.value,
          branchName:branch.value,receivingAccountId:payment.value,postingAccount:account.value==="Advance Booking"?"":account.value.slice(8),customerName:customerName.value,mobileNumber:mobile.value,
          model:model.value,variant:variant.value,customerId:customerId.value,enquiryNumber:enquiry.value,quotationNumber:quotation.value});
        pendingEntryRequestId=null;
        entryStatus.textContent="Saved "+data.entry.transactionId+(data.entry.receiptNumber?" · "+data.entry.receiptNumber:"");
        if(data.entry.receiptNumber&&profile()?.permissions?.printDocuments!==false)receipt(data.entry);
        await refresh(0);
      });save.classList.replace("secondary","primary");
      const inputs=el("div",null,"inputs-container");inputs.append(field("Branch",branch),field("Account",account),field("Search accounts",accountSearch),accountStatus,
        field("Transaction date",date),field("Description",description),
        field("Amount (₹)",amount),field("Transaction type",type),field("Reference / UTR",reference),
        field("Remarks",remarks));form.append(el("h2","Add transaction"),inputs,bookingFields,el("div",null,"form-actions"),entryStatus);
      form.lastElementChild.previousElementSibling.append(save,button("Clear entry",clear));
      const presets=select([["all","All Time"],["today","Today"],["yesterday","Yesterday"],["week","This Week"],["month","This Month"],["lastMonth","Last Month"],["financialYear","This Financial Year"],["custom","Custom Range"]]);
      const localDay=d=>d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
      presets.onchange=()=>{
        const now=new Date(),start=new Date(now.getFullYear(),now.getMonth(),now.getDate()),end=new Date(start);
        if(presets.value==="all"){from.value=to.value="";}
        else if(presets.value!=="custom"){
          if(presets.value==="yesterday")start.setDate(start.getDate()-1);
          if(presets.value==="week")start.setDate(start.getDate()-(start.getDay()+6)%7);
          if(presets.value==="month")start.setDate(1);
          if(presets.value==="lastMonth"){start.setMonth(start.getMonth()-1,1);end.setDate(0);}
          if(presets.value==="financialYear"){start.setMonth(now.getMonth()<3?3:3,1);start.setFullYear(now.getMonth()<3?now.getFullYear()-1:now.getFullYear());}
          if(presets.value==="today"||presets.value==="yesterday"||presets.value==="week"||presets.value==="month"||presets.value==="lastMonth"||presets.value==="financialYear"){
            from.value=localDay(start);to.value=localDay(presets.value==="yesterday"?start:end);
          }
        }
        void refresh(0);
      };
      from.onchange=to.onchange=()=>presets.value="custom";
      const filterGrid=el("div",null,"filter-grid");heading.append(el("h2","Filter transactions"),filterGrid);filterGrid.append(
        field("Date period",presets),field("From",from),field("To",to),field("Category",category),field("Type",typeFilter),
        field("Branch",branchFilter),field("Min ₹",minAmount),field("Max ₹",maxAmount),field("Booking status",bookingStatus),
        button("Apply filters",()=>refresh(0)),button("Clear filters",()=>{from.value=to.value=category.value=typeFilter.value=branchFilter.value=minAmount.value=maxAmount.value=bookingStatus.value="";presets.value="all";refresh(0);}));
      const summaryTitle=el("div",null,"section-header");
      const pngButton=button("Download balance PNG",()=>{
        const canvas=document.createElement("canvas");canvas.width=1120;canvas.height=375;
        const ctx=canvas.getContext("2d");if(!ctx)throw Error("PNG export unavailable.");
        ctx.fillStyle="#16191b";ctx.fillRect(0,0,1120,375);ctx.fillStyle="#d9af53";ctx.font="bold 30px Arial";ctx.fillText("NDC CLOUD · BALANCE SUMMARY",36,55);
        ctx.fillStyle="#fff";ctx.font="20px Arial";
        for(const [i,item] of [[0,["Opening balance",lastSummary?.opening]],[1,["Credits / Money in",lastSummary?.credit]],[2,["Debits / Money out",lastSummary?.debit]],[3,["Closing balance",lastSummary?.closing]]]){
          const x=38+(i%2)*550,y=114+Math.floor(i/2)*105;
          ctx.fillText(item[0],x,y);ctx.font="bold 27px Arial";ctx.fillText(money(item[1]),x,y+39);ctx.font="20px Arial";
        }
        ctx.fillStyle="#d9af53";ctx.fillText("Financial health: "+(lastSummary?.closing>=0?"Positive / balanced":"Negative balance"),38,350);
        const a=document.createElement("a");a.download="ndc-balance-summary.png";a.href=canvas.toDataURL("image/png");document.body.append(a);a.click();a.remove();
      });summaryTitle.append(el("h3","Balance Summary & Financial Health"),pngButton);
      let lastSummary=null,latest=0;
      async function refresh(p=0){
        const request=++latest;lastSummary=null;pngButton.disabled=true;metrics.replaceChildren();health.replaceChildren();insights.replaceChildren();
        if(!ledger.value){results.replaceChildren(el("p","Create an active payment ledger in Masters to view entries."));return;}
        results.replaceChildren(el("p","Loading accounting entries…"));
        try{
        const data=await api("/entries?"+new URLSearchParams({ledgerId:ledger.value,from:from.value,to:to.value,category:category.value,type:typeFilter.value,branch:branchFilter.value,minAmount:minAmount.value,maxAmount:maxAmount.value,bookingStatus:bookingStatus.value,page:p}));
        if(request!==latest||seq!==sequence||host.isConnected===false)return;lastSummary=data.summary;
        metrics.replaceChildren(...[["Opening balance",data.summary.opening],["Total credits / money in",data.summary.credit],["Total debits / money out",data.summary.debit],["Closing balance",data.summary.closing]].map(([k,v])=>{
          const card=el("div",null,"summary-box "+(k.includes("credits")?"income-summary":k.includes("debits")?"expense-summary":"balance-summary"));card.append(el("span",k),el("strong",money(v),"metric-value"));return card;
        }));
        const status=el("div",null,"wealth-status");status.append(el("div",null,"wealth-light "+(data.summary.closing<0?"red":data.summary.closing===0?"yellow":"green")),el("p",data.summary.closing<0?"Negative balance — review cash flow.":"Balance is non-negative."));health.replaceChildren(el("h2","Financial health"),status,el("div",money(data.summary.closing),"summary"),
          el("p","Unallocated booking advances: "+money(data.summary.unallocated)+" · "+data.summary.pendingBookings+" pending bookings"));
        insights.replaceChildren(el("h3","Selected ledger insights"));
        const detail=el("div",null,"ledger-insight-grid");
        for(const [label,value] of [["Transactions",data.summary.count],["Net movement",money(data.summary.netMovement)],
          ["Average credit",money(data.summary.averageCredit)],["Largest debit",money(data.summary.largestDebit)],
          ["Credits",data.summary.creditCount],["Debits",data.summary.debitCount],
          ["Latest entry",data.summary.latestTransaction?(data.summary.latestTransaction.date+" · "+data.summary.latestTransaction.description):"No transactions"]]){
          const card=el("div");card.append(el("span",label),el("strong",String(value)));detail.append(card);
        }
        insights.append(detail);
        const count=Math.max(1,data.summary.creditCount+data.summary.debitCount),distribution=el("div");
        distribution.style.cssText="height:10px;border-radius:8px;overflow:hidden;display:flex;background:#444;margin:12px 0";
        const credits=el("span"),debits=el("span");credits.style.cssText="display:block;background:#298a6b;width:"+(100*data.summary.creditCount/count)+"%";
        debits.style.cssText="display:block;background:#c47759;width:"+(100*data.summary.debitCount/count)+"%";
        distribution.append(credits,debits);insights.append(el("p","Credit / debit transaction distribution"),distribution);
        const columns=["Transaction / Receipt ID","Date","Account","Branch","Description","Type","Debit (INR)","Credit (INR)","Closing balance","Booking status","Linked customer / quotation","Created by","Actions"];
        const rows=data.rows.map(e=>{
          const actions=el("div",null,"sale-actions");
          actions.append(button("Audit history",()=>historyAction(e)));
          actions.append(button("View details",()=>{
            const dialog=el("dialog",null,"sale-payment"),body=el("div",null,"sale-results");
            for(const [key,val] of [["Transaction ID",e.transactionId],["Receipt number",e.receiptNumber],
              ["Date",e.date],["Description",e.description],["Category",e.category],["Amount",money(e.amount)],
              ["Credit / Debit",e.type],["Reference / UTR",e.reference],["Customer",e.customer?.customerName],
              ["Booking status",e.bookingStatus],["Created by",e.createdBy]]){
              body.append(el("p",key+": "+(val||"—")));
            }
            dialog.append(el("h3","Transaction details"),body,button("Close",()=>dialog.close()));
            document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();
          }));
          if(e.allocations?.length)actions.append(button("Allocation history",()=>{
            const dialog=el("dialog",null,"sale-payment"),body=el("div",null,"sale-results");
            for(const allocation of e.allocations)body.append(el("p",money(allocation.amount)+" · Docket "+allocation.docketId+
              " · "+new Date(allocation.allocatedAt).toLocaleString("en-IN")+
              " · Allocated by "+allocation.allocatedBy));
            dialog.append(el("h3","Allocation history · "+e.receiptNumber),body,button("Close",()=>dialog.close()));
            document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();
          }));
          if(e.receiptNumber&&profile()?.permissions?.printDocuments!==false)actions.append(button("Print receipt",async()=>{
            if(e.category==="Advance Booking"){receipt(e);return;}
            if(!e.customerId)throw Error("This payment is not linked to a printable sale docket.");
            const response=await api("/dockets/by-customer/"+encodeURIComponent(e.customerId));
            const payment=(response.docket?.payments||[]).find(p=>p.receiptNumber===e.receiptNumber);
            if(!payment)throw Error("Original sale receipt not found.");
            print(response.docket,payment);
          }));
          if(e.category!=="Customer Payment"&&!e.docketId&&!e.originalEntryId&&!e.reversedAt&&!e.reconciledAt&&!e.allocations?.length&&!e.refundedAmount&&!e.quotationId){
            actions.append(button("Edit notes",()=>editAction(e)),button("Reverse transaction",()=>reverseAction(e)));
          }
          if(e.category==="Advance Booking"&&e.availableAmount>0){
            actions.append(button("Allocate",()=>allocateAction(e)),button("Link quotation",()=>linkAction(e)),button("Refund",()=>refundAction(e)));
          }
          return [displayEntryId(e),e.date,e.postingAccount||e.category,e.branchName,e.description,e.type,
            e.type==="Debit"?money(e.amount):"—",e.type==="Credit"?money(e.amount):"—",money(e.balance),
            e.bookingStatus||"—",[e.customer?.customerId||e.customer?.customerName,e.quotationNumber||e.customer?.quotationNumber].filter(Boolean).join(" / ")||"—",e.createdBy,actions];
        });
        results.dataset.ndcDateFilters="off";
        results.replaceChildren(el("h3","Transactions · "+data.total+" records"),table(columns,rows));
        const activeTable=results.querySelector("table");if(activeTable)activeTable.dataset.exportName="NDC-Entries";
        window.NdcTable?.refresh();
        const pager=el("div",null,"sale-actions sale-pager"),prev=button("Previous",()=>refresh(p-1)),next=button("Next",()=>refresh(p+1));
        prev.disabled=p===0;next.disabled=(p+1)*data.pageSize>=data.total;pager.append(prev,el("span","Page "+(p+1)+" / "+Math.max(1,Math.ceil(data.total/data.pageSize))),next);results.append(pager);pngButton.disabled=false;
        }catch(error){
          if(request!==latest||seq!==sequence||host.isConnected===false)return;
          lastSummary=null;metrics.replaceChildren();health.replaceChildren();insights.replaceChildren();
          const message=el("p","Unable to load transactions: "+error.message,"status");message.setAttribute("role","alert");results.replaceChildren(message,button("Retry transactions",()=>refresh(p)));
        }
      }
      const overview=el("div",null,"overview-grid"),summary=el("div",null,"summary-container"),entryGrid=el("div",null,"entry-grid"),ledgerCard=el("div",null,"entry-section white-card");summary.append(summaryTitle,el("p","Cash/bank movements, including accounting receipts and payments.","ledger-selection-hint"),metrics);overview.append(summary,health);ledgerCard.append(el("h2","Ledger selection"),field("Selected ledger",ledger),el("p","Manage payment ledgers in Masters.","ledger-selection-hint"),insights);ledger.onchange=()=>{payment.value=ledger.value;return refresh(0);};entryGrid.append(ledgerCard,form);const styles=el("style");styles.textContent="\n.ndc-vault-entries{display:grid;gap:16px;min-width:0;font:inherit;color:inherit}\n.ndc-vault-entries :is(.overview-grid,.entry-grid,.summary-grid,.filter-grid,.inputs-container,.booking-grid,.ledger-insight-grid){display:grid;gap:12px;min-width:0}\n.ndc-vault-entries .overview-grid{grid-template-columns:minmax(0,3fr) minmax(0,1fr);align-items:stretch}\n.ndc-vault-entries .entry-grid{grid-template-columns:minmax(0,1fr) minmax(0,2fr);align-items:start}\n.ndc-vault-entries .summary-grid{grid-template-columns:repeat(4,minmax(0,1fr))}\n.ndc-vault-entries .filter-grid{grid-template-columns:repeat(3,minmax(0,1fr));align-items:end}\n.ndc-vault-entries :is(.inputs-container,.booking-grid,.ledger-insight-grid){grid-template-columns:repeat(2,minmax(0,1fr))}\n.ndc-vault-entries :is(.summary-container,.wealth-light-section,.entry-section,.entry-form,.filter-section,.table-panel){min-width:0;margin:0}\n.ndc-vault-entries :is(.summary-box,.ledger-insight-grid>div){min-width:0;padding:12px;border:1px solid var(--line,rgba(128,128,128,.3));border-radius:8px}\n.ndc-vault-entries :is(.summary-box,.ledger-insight-grid>div)>span{display:block;font-size:.85em;color:var(--muted,inherit);margin-bottom:6px}\n.ndc-vault-entries :is(.summary-box,.ledger-insight-grid>div)>strong{display:block;font-size:1.1em;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}\n.ndc-vault-entries .income-summary strong{color:var(--success,#36b37e)}\n.ndc-vault-entries .expense-summary strong{color:var(--danger,#e36b6b)}\n.ndc-vault-entries .section-header,.ndc-vault-entries .form-actions{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}\n.ndc-vault-entries .form-actions{justify-content:flex-start;margin-top:14px}\n.ndc-vault-entries .section-header h3{margin:0}\n.ndc-vault-entries :is(.filter-grid,.inputs-container,.booking-grid)>label{display:flex;flex-direction:column;gap:6px;min-width:0;margin:0}\n.ndc-vault-entries label :is(input,select){width:100%;min-width:0;box-sizing:border-box;margin:0}\n.ndc-vault-entries .booking-grid{margin-top:16px;padding-top:14px;border-top:1px solid var(--line,rgba(128,128,128,.3))}\n.ndc-vault-entries .booking-grid h3{grid-column:1/-1;margin:0}\n.ndc-vault-entries .ledger-insights{margin-top:16px}\n.ndc-vault-entries .ledger-selection-hint{font-size:.85em;color:var(--muted,inherit)}\n.ndc-vault-entries .wealth-status{display:flex;align-items:center;gap:8px}\n.ndc-vault-entries .wealth-light{width:9px;height:9px;border-radius:50%;flex:none;background:var(--muted)}\n.ndc-vault-entries .wealth-light.green{background:var(--success,#36b37e)}\n.ndc-vault-entries .wealth-light.red{background:var(--danger,#e36b6b)}\n.ndc-vault-entries .wealth-light.yellow{background:var(--gold2,#d9a91d)}\n.ndc-vault-entries .table-panel{max-width:100%;overflow-x:auto}\n.ndc-vault-entries [hidden]{display:none!important}\n@media(max-width:1050px){.ndc-vault-entries .summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}\n@media(max-width:850px){.ndc-vault-entries .overview-grid,.ndc-vault-entries .entry-grid{grid-template-columns:1fr}.ndc-vault-entries .filter-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}\n@media(max-width:540px){.ndc-vault-entries :is(.filter-grid,.inputs-container,.booking-grid){grid-template-columns:1fr}}\n";for(const card of [summary,health,ledgerCard,form,heading,results])card.classList.add("sale-filter-panel");panel.append(styles,overview,entryGrid,heading,results);host.replaceChildren(panel);
      await refresh();
    }

    async function docketList(mode,seq){
      const rs=roles(profile()),accountsView=mode==="accounts";
      const filter=select(accountsView?[["pending","Pending settlement"],["entries","Entries"],["disbursements","Finance Disbursement Pendings"],["sold","Completed Reports"],["report","Ledger Reports"]]:[["","All dockets"],["pending","Pending settlement"],["sold","Sold"]]);
      filter.value=accountsView?"pending":"";
      const search=input("search"),from=input("date"),to=input("date"),host=el("div",null,"sale-results"),bar=el("div",null,"sale-actions sale-toolbar"),sections=el("div",null,"sale-actions sale-section-tabs"),dateFields=el("div",null,"sale-actions sale-date-fields");
      search.placeholder="CX ID, customer, phone or model";search.setAttribute("aria-label","Search dockets");
      let latest=0;
      function renderSections(){
        sections.replaceChildren(...(accountsView?[["pending","Pending Settlements"],["entries","Entries"],["disbursements","Finance Disbursement Pendings"],["sold","Completed Reports"],["report","Ledger Reports"]]:[["","All dockets"],["pending","Pending dockets"],["sold","Sold dockets"]]).map(([value,label])=>selectedButton(label,filter.value===value,async()=>{filter.value=value;renderSections();await loadRows(0);})));
        dateFields.hidden=accountsView&&filter.value!=="sold";bar.hidden=accountsView&&["report","entries"].includes(filter.value);
      }
      async function loadRows(p=0,recover=false){
        const requestId=++latest;
        if(accountsView&&filter.value==="report"){host.replaceChildren();paymentLedgerReports(host,seq);return;}
        if(accountsView&&filter.value==="entries"){
          const entryHost=el("div");host.replaceChildren(entryHost);entryHost.append(el("p","Loading Entries…"));
          try{await entriesView(entryHost,seq);}
          catch(error){if(seq===sequence&&requestId===latest){const message=el("p","Unable to load Entries: "+error.message,"status");message.setAttribute("role","alert");entryHost.replaceChildren(message,button("Retry Entries",()=>loadRows(0)));}}
          return;
        }
        host.replaceChildren(el("p","Loading dockets…"));
        try{
          const completed=accountsView&&filter.value==="sold",financeQueue=accountsView&&filter.value==="disbursements";
          const data=await api(financeQueue?"/disbursements?"+new URLSearchParams({page:p,q:search.value}):"/dockets?"+new URLSearchParams({page:p,status:filter.value,q:search.value,from:dateFields.hidden?"":from.value,to:dateFields.hidden?"":to.value,recover:recover?"1":"0"}));
          if(seq!==sequence||requestId!==latest)return;
          const canPrint=profile()?.permissions?.printDocuments!==false;
          const actions=d=>{
            const a=el("div",null,"sale-actions");
            const approval=d.discountApproval||{},blocked=isDocketDiscountBlocked(d);
            if(d.discountAdvanceReconciliationPending)a.append(el("span","Booking advance reconciliation pending — refresh or review booking receipts","sale-status is-pending"));
            if(d.status==="pending"&&blocked){
              a.append(el("span",approval.status==="rejected"?"Discount rejected — revise to continue":"Awaiting GM/MD discount approval","sale-status "+(approval.status==="rejected"?"is-bad":"is-pending")));
            }
            if(d.status==="pending"&&blocked&&approval.status==="rejected"&&rs.sales&&(rs.manager||d.createdBy===profile()?.username)){
              a.append(button("Edit & resubmit discount",()=>{
                const dialog=el("dialog",null,"sale-payment"),amount=input("number",((approval.requestedDiscount??d.pricing.discount??0)/100).toFixed(2)),message=el("p",null,"status");
                const note=el("p","Rejected by "+(approval.decidedBy||"GM/MD")+(approval.reason?" · Reason: "+approval.reason:"")+" · Requested: "+money(approval.requestedDiscount??d.pricing.discount)+" · Previous limit: "+money(approval.limit||0));
                amount.min="0";amount.step="0.01";amount.required=true;
                const cancel=button("Cancel",()=>dialog.close()),submit=button("Resubmit",async()=>{
                  const discount=amount.value.trim();
                  if(!/^\d{1,9}(?:\.\d{1,2})?$/.test(discount)){message.textContent="Enter a valid non-negative discount.";return;}
                  try{
                    const result=await api("/discount-approvals/"+encodeURIComponent(d._id)+"/resubmit","POST",{discount});
                    dialog.close();await loadRows(p);
                    alert(result.docket.discountApproval?.status==="pending"?"Revised discount sent for GM/MD approval.":"Revised discount is within the current limit. Settlement can continue.");
                  }catch(error){message.textContent=error.message;}
                });
                submit.classList.replace("secondary","primary");
                const footer=el("div",null,"sale-dialog-actions");footer.append(cancel,submit);
                dialog.append(el("h3","Revise rejected discount — "+d.customerCode),note,field("Revised discount (₹)",amount),
                  el("p","The server checks the latest price-master approval limit. Amounts above the limit return to GM/MD for approval."),message,footer);
                document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();amount.focus();
              }));
            }
            if(canPrint){a.append(button(d.status==="sold"?"Print docket":"Preview / print draft",()=>print(d)));for(const receipt of d.payments||[])a.append(button(receipt.mode==="Finance DD"?"Print DD":"Receipt "+money(receipt.amount),()=>print(d,receipt)));}
            if(financeQueue&&rs.accounts){
              a.append(button("Close Disbursement",async()=>{
                const due=d.settlement?.finance||0;
                if(due<=0)throw Error("The finance disbursement is already received.");
                const masterData=await api("/master-options"),bankLedgers=(masterData.rows||[]).filter(r=>r.kind==="payment"&&(["Bank","UPI","Bank Transfer","Cheque","Finance DD"].includes(r.mode)));
                if(!bankLedgers.length)throw Error("Create an active bank receiving ledger in Masters before closing a DD.");
                const dialog=el("dialog",null,"sale-payment"),receiving=select([["","Select receiving bank ledger"],...bankLedgers.map(r=>[r._id,r.name])]),reference=input(),msg=el("p"),requestId=crypto.randomUUID();
                const cancel=button("Cancel",()=>dialog.close());let busy=false;
                const submit=button("Confirm & Close Disbursement",async()=>{
                  if(busy)return;
                  if(!receiving.value||!reference.value.trim()){msg.textContent="Select the receiving bank ledger and enter the UTR / DD reference.";return;}
                  if(!confirm("Confirm actual financier disbursement received: "+money(due)+"?"))return;
                  busy=true;submit.disabled=true;cancel.disabled=true;
                  const preview=canPrint?openSalePrintPreview():null;
                  try{const result=await api("/dockets/"+d._id+"/disbursement","POST",{requestId,amount:(due/100).toFixed(2),receivingAccountId:receiving.value,reference:reference.value.trim()});dialog.close();await loadRows(p);if(canPrint)print(result.docket,result.payment,{popup:preview});}
                  catch(error){preview?.close();msg.textContent=error.message;}finally{busy=false;submit.disabled=false;cancel.disabled=false;}
                });
                submit.classList.replace("secondary","primary");
                dialog.append(el("h3","Close finance disbursement — "+d.customerCode),el("p","Approved DD outstanding: "+money(due)),field("Receiving bank ledger",receiving),field("UTR / DD reference / remarks",reference),msg,el("div",null,"sale-dialog-actions"));
                dialog.lastChild.append(cancel,submit);document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();
              }));
            }
            if(accountsView&&rs.accounts&&d.status==="pending"&&!completed&&!financeQueue&&!blocked){
              if((d.settlement?.customer??(d.pricing.net-d.paid))>0)a.append(button("Receive payment",async()=>{
                const financeReceived=(d.payments||[]).filter(x=>x.mode==="Finance DD").reduce((n,x)=>n+x.amount,0),customerDue=d.settlement?.customer??Math.max(0,d.pricing.net-(d.pricing.mode==="Finance"?d.pricing.dd||0:0)-d.paid+financeReceived);
                let outstanding=customerDue;
                const options=(await api("/master-options")).rows.filter(r=>r.kind==="payment"&&r.active!==false);
                const modeGroup=m=>({UPI:"Bank","Bank Transfer":"Bank",Cheque:"Bank",Card:"Credit Card","Finance DD":"Bank",Other:"Custom"}[m]||m);
                const availableModes=["Cash","UPI","Bank Transfer","Cheque","Card","Other"].filter(m=>options.some(r=>modeGroup(r.mode)===modeGroup(m)));
                if(!availableModes.length)throw Error("Create an active payment ledger in Masters first.");
                const dialog=el("dialog",null,"sale-payment"),amount=input("number",""),method=select(availableModes.map(x=>[x,x])),reference=input(),paymentRequestId=crypto.randomUUID(),msg=el("p"),receiving=select([["","Select receiving account"]]);
                const refreshReceiving=()=>{const matching=options.filter(r=>modeGroup(r.mode)===modeGroup(method.value));receiving.replaceChildren(new Option("Select receiving account",""));for(const r of matching)receiving.add(new Option(r.name,r._id));receiving.required=true;if(matching.length===1)receiving.value=String(matching[0]._id);receiving.parentElement.hidden=false;};
                amount.required=true;amount.min="0.01";amount.max=(outstanding/100).toFixed(2);amount.step="0.01";amount.placeholder="Enter actual amount received";
                reference.placeholder="Payment reference or remarks (optional)";
                const close=button("Cancel",()=>dialog.close());
                let busy=false;
                const submit=button("Record payment",async()=>{
                  if(busy)return;
                  const raw=amount.value.trim(),paise=Math.round(Number(raw)*100);
                  if(!/^\d+(?:\.\d{1,2})?$/.test(raw)||!Number.isSafeInteger(paise)||paise<=0||paise>outstanding){msg.textContent="Enter the actual received amount, between ₹0.01 and "+money(outstanding);return;}
                  if(!receiving.value){msg.textContent="Select a receiving account.";return;}
                  if(!confirm("Record actual receipt of "+money(paise)+"? Remaining balance: "+money(outstanding-paise)))return;
                  busy=true;submit.disabled=true;close.disabled=true;
                  const preview=canPrint?openSalePrintPreview():null;
                  try{const result=await api("/dockets/"+d._id+"/payments","POST",{amount:raw,mode:method.value,receivingAccountId:receiving.value,reference:reference.value,requestId:paymentRequestId});dialog.close();await loadRows(p);if(canPrint)print(result.docket,result.payment,{popup:preview});}catch(e){preview?.close();msg.textContent=e.message;}finally{busy=false;submit.disabled=false;close.disabled=false;}
                });
                submit.classList.replace("secondary","primary");submit.disabled=true;
                amount.addEventListener("input",()=>{const raw=amount.value.trim(),n=Math.round(Number(raw)*100);const valid=/^\d+(?:\.\d{1,2})?$/.test(raw)&&Number.isSafeInteger(n)&&n>0&&n<=outstanding;submit.disabled=!valid||busy;msg.textContent=valid?"Balance after this payment: "+money(outstanding-n):"Enter the actual amount received.";});
                const balanceLabel=el("p","","sale-summary");
                const footer=el("div",null,"sale-dialog-actions");footer.append(close,submit);msg.className="status";dialog.append(el("h3","Receive payment — "+d.customerCode),balanceLabel,field("Actual amount received (₹)",amount),field("Mode",method),field("Receiving account",receiving),field("Reference / remarks (optional)",reference),msg,footer);method.onchange=()=>{outstanding=customerDue;balanceLabel.textContent="Customer down payment outstanding: "+money(outstanding);amount.max=(outstanding/100).toFixed(2);amount.value="";amount.dispatchEvent(new Event("input"));refreshReceiving();};method.onchange();document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();amount.focus();
              }));else if((d.settlement?.customer??(d.pricing.net-d.paid))===0&&Array.isArray(d.payments)&&d.payments.reduce((sum,p)=>sum+p.amount,0)===d.paid)a.append(button("Close sale",async()=>{if(confirm("Confirm fully settled sale?")){try{await api("/dockets/"+d._id+"/close","POST",{});await loadRows(p);}catch(e){alert(e.message);}}}));else a.append(el("span","Payment ledger mismatch — contact support."));
            }
            if(!accountsView&&rs.sales&&d.status==="pending"){
              if(!blocked)a.append(button("Apply existing advance",async()=>{
                const response=await api("/entries/advances?"+new URLSearchParams({q:d.customer.mobileNumber}));
                const matches=(response.rows||[]).filter(e=>e.customer?.mobileNumber===d.customer.mobileNumber&&(!e.quotationId||e.quotationId===d.quotationId));
                if(!matches.length)throw Error("No eligible booking advances found for this customer.");
                const dialog=el("dialog",null,"sale-payment"),pick=select(matches.map(e=>[e._id,e.receiptNumber+" · "+money(e.availableAmount)])),
                  amount=input("number"),msg=el("p"),actions=el("div",null,"sale-dialog-actions");
                const updateAmount=()=>{const e=matches.find(x=>x._id===pick.value);amount.value=e?(e.availableAmount/100).toFixed(2):"";};
                pick.onchange=updateAmount;updateAmount();amount.step="0.01";amount.min="0.01";
                const cancel=button("Cancel",()=>dialog.close()),apply=button("Apply advance",async()=>{
                  try{
                    await api("/entries/"+pick.value+"/allocate","POST",{docketId:d._id,amount:amount.value,requestId:crypto.randomUUID()});
                    dialog.close();await loadRows(p);
                  }catch(error){msg.textContent=error.message;}
                });
                apply.classList.replace("secondary","primary");actions.append(cancel,apply);
                dialog.append(el("h3","Apply advance to "+d.customerCode),field("Original booking receipt",pick),
                  field("Amount (₹)",amount),msg,actions);document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();
              }));
              if(profile()?.permissions?.editCustomers!==false&&onEditCustomer)a.append(button("Edit customer details",async()=>{await onEditCustomer(d.customerId);}));
              if(d.paid===0&&Array.isArray(d.payments)&&!d.payments.length)a.append(button("Delete sale docket",async()=>{if(!confirm("Cancel this unsettled docket? The customer record is retained."))return;try{await api("/dockets/"+d._id,"DELETE");await loadRows(p);}catch(e){alert(e.message);}}));
            }
            if(!a.childNodes.length)a.append(el("span","View only"));return a;
          };
          const headers=["Customer ID","Customer","Model","Status","Discount approval",completed||financeQueue?"Sold on":"Created on","ORP","Additional charges","Subsidy","Discount","Final price","Finance DD",...(financeQueue?["DD outstanding"]:[]),"Down payment","Finance charges (info)","Paid","Customer balance",completed?"Closed by":"Sales executive","Actions"];
          host.replaceChildren(financeQueue?el("div","Pending finance disbursements: "+data.total+" · DD outstanding: "+money(data.summary?.pending||0),"sale-totals"):totalsBlock(data.summary,data.total));
          if(completed&&canPrint)host.append(button("Print report page",()=>printReport(data.dockets,data.summary,data.total,(from.value||"All dates")+" — "+(to.value||"Present"))));
          host.dataset.ndcDateFilters=dateFields.hidden?"on":"off";host.dataset.ndcRowOffset=String(p*50);host.append(table(headers,data.dockets.map(d=>[d.customerCode,d.customer.customerName,d.pricing.model,statusLabel(d.status),(d.discountApprovalBlocked===false&&["pending","rejected"].includes(d.discountApproval?.status)?"Approval bypassed":({pending:"Awaiting GM/MD",rejected:"Rejected — revision required",approved:"Approved",not_required:"Within limit",disabled:"Disabled",bypassed:"Approval bypassed"})[d.discountApproval?.status]||"—"),dateText(completed||financeQueue?d.closedAt:d.createdAt),money(d.pricing.orp??d.pricing.net),money(additionalTotal(d.pricing)),money(d.pricing.subsidy||0),money(d.pricing.discount),money(d.pricing.net),d.pricing.mode==="Finance"?money(d.pricing.dd):"—",...(financeQueue?[money(d.settlement?.finance||0)]:[]),d.pricing.mode==="Finance"?money(d.pricing.downPayment):"—",d.pricing.mode==="Finance"?money(d.pricing.financeCharges):"—",money(d.paid),money(d.settlement?.customer??(d.pricing.net-d.paid)),completed?d.closedBy:d.createdBy,actions(d)])));
          if(!data.dockets.length)host.append(el("p","No matching dockets."));
          const pager=el("div",null,"sale-actions sale-pager"),prev=button("Previous",()=>loadRows(p-1)),next=button("Next",()=>loadRows(p+1));prev.disabled=p===0;next.disabled=(p+1)*50>=data.total;pager.append(prev,el("span","Page "+(p+1)+" · "+data.total+" records"),next);host.append(pager);
        }catch(e){if(seq===sequence&&requestId===latest)host.replaceChildren(el("p",e.message),button("Retry",()=>loadRows(p,recover)));}
      }
      bar.append(search,button("Search",()=>loadRows(0)));
      if(!accountsView&&rs.sales){const create=button("New sale draft",onNewCustomer);create.classList.replace("secondary","primary");bar.append(create);}
      if(!accountsView&&(rs.sales||rs.manager))bar.append(button("Recover saved drafts",()=>loadRows(0,true)));
      dateFields.append(field("From date",from),field("To date",to),button("Apply dates",()=>loadRows(0)),button("Clear dates",()=>{from.value=to.value="";return loadRows(0);}));
      const filters=el("div",null,"sale-filter-panel");filters.append(bar,dateFields);root.append(sections,filters,host);renderSections();
      if(accountsView){try{await api("/reconcile-finance-sales","POST",{});}catch(error){console.warn("Legacy finance sale reconciliation deferred:",error.message);}}
      await loadRows();
    }
    async function quotesView(seq){
      const rs=roles(profile()),editor=el("div",null,"sale-inline-editor"),toolbar=el("div",null,"sale-actions sale-toolbar"),search=input("search"),sections=el("div",null,"sale-actions sale-section-tabs"),host=el("div",null,"sale-results");let filter="",latest=0;
      search.placeholder="Enquiry no., quotation no., customer, phone or model";search.setAttribute("aria-label","Search enquiries and quotations");
      const closeEditor=()=>editor.replaceChildren();
      function quoteEditor(enquiry=null){
        editor.replaceChildren();const form=el("div",null,"sale-editor"),name=input("text",enquiry?.customer.customerName||""),phone=input("tel",enquiry?.customer.mobileNumber||""),address=input("text",enquiry?.customer.address||"");
        form.append(el("h3",enquiry?"Generate quotation from enquiry":"New quotation"),field("Customer name",name),field("Mobile number",phone),field("Address",address));if(enquiry)name.readOnly=phone.readOnly=address.readOnly=true;
        const interest=enquiry?.interest,master=prices.find(m=>m.model.toLowerCase()===String(interest?.model||"").toLowerCase()&&m.variant.toLowerCase()===String(interest?.variant||"").toLowerCase());
        const picker=listPicker(form,{master});
        form.append(button("Save quotation",async()=>{
          const payload={...picker.read().payload,customerName:name.value,mobileNumber:phone.value,address:address.value};
          const r=await api(enquiry?"/quotations/"+enquiry._id+"/generate":"/quotations","POST",payload);
          closeEditor();filter="pending";renderSections();await list();
          if(profile()?.permissions?.printDocuments!==false){
            const newest=await api("/quotations?"+new URLSearchParams({q:r.quotation.quotationNumber||phone.value}));
            print((newest.quotations||[]).find(q=>q._id===r.quotation._id)||r.quotation);
          }
        }),button("Cancel",closeEditor));editor.append(form);editor.scrollIntoView({block:"nearest"});
      }
      function enquiryEditor(){
        editor.replaceChildren();const form=el("div",null,"sale-editor"),name=input(),phone=input("tel"),address=input(),model=input(),variant=input(),notes=el("textarea");
        form.append(el("h3","New customer enquiry"),field("Customer name",name),field("Mobile number",phone),field("Address (optional)",address),field("Interested model (optional)",model),field("Variant (optional)",variant),field("Enquiry notes (optional)",notes),button("Save enquiry",async()=>{await api("/enquiries","POST",{customerName:name.value,mobileNumber:phone.value,address:address.value,model:model.value,variant:variant.value,notes:notes.value});closeEditor();filter="enquiry";renderSections();await list();}),button("Cancel",closeEditor));editor.append(form);editor.scrollIntoView({block:"nearest"});
      }
      function renderSections(){sections.replaceChildren(...[["","All"],["enquiry","Enquiries"],["pending","Quotations"],["converted","Sale draft created"],["sold","Sold"]].map(([value,label])=>selectedButton(label,filter===value,async()=>{filter=value;renderSections();await list();})));}
      async function list(page=0){
        const ticket=++latest;host.replaceChildren(el("p","Loading enquiries and quotations…"));
        try{const data=await api("/quotations?"+new URLSearchParams({status:filter,page,q:search.value}));if(seq!==sequence||ticket!==latest)return;
          host.replaceChildren(table(["Enquiry No.","Quotation No.","Date","Customer","Phone","Model","Enquiry notes","Status","CX ID","Value","Booking status","Transaction ID","Receipt ID","Booking amount","Booking date","Actions"],data.quotations.map(q=>{
            const a=el("div",null,"sale-actions");
            if(q.pricing&&profile()?.permissions?.printDocuments!==false)a.append(button("Preview / print quotation",()=>print(q)));
            if(rs.sales&&q.status==="enquiry")a.append(button("Generate quotation",()=>quoteEditor(q)));
            if(rs.sales&&q.status==="pending"&&q.pricing)a.append(button("Convert to sale draft",async()=>{await onNewCustomer();quoteForDraft=q;$("customerName").value=q.customer.customerName;$("mobileNumber").value=q.customer.mobileNumber;$("vehicleModel").value=q.pricing.model;$("variant").value=q.pricing.variant;await prepareDraft();}));
            if(!a.childNodes.length)a.append(el("span","View only"));
            const label=q.status==="pending"?((q.advanceReceipts||[]).some(e=>e.amount>(e.refundedAmount||0))?"Pending for Sale + Advance Booked":"Pending for Sale"):statusLabel(q.status);
            return [q.enquiryNumber||(q.status==="enquiry"||q.interest?"Pending assignment":"—"),q.pricing?(q.quotationNumber||"Pending assignment"):"—",dateText(q.createdAt),q.customer.customerName,q.customer.mobileNumber,[q.pricing?.model||q.interest?.model,q.pricing?.variant||q.interest?.variant].filter(Boolean).join(" / ")||"—",q.interest?.notes||"—",label,q.customerCode||"—",q.pricing?money(q.pricing.net):"—",
              (q.advanceReceipts||[]).length?((q.advanceReceipts||[]).every(e=>(e.refundedAmount||0)>=e.amount)?"Refunded":"Advance booked"):q.pricing?"Not booked":"—",
              (q.advanceReceipts||[]).map(e=>e.transactionId||"—").join(", ")||"—",
              (q.advanceReceipts||[]).map(e=>e.receiptNumber||"—").join(", ")||"—",
              q.pricing?money((q.advanceReceipts||[]).reduce((n,e)=>n+e.amount-(e.refundedAmount||0),0)):"—",
              (q.advanceReceipts||[]).map(e=>e.date?dateText(e.date):"—").join(", ")||"—",a];
          })));
          if(!data.quotations.length)host.append(el("p","No matching enquiries or quotations."));
          const pager=el("div",null,"sale-actions sale-pager"),prev=button("Previous",()=>list(page-1)),next=button("Next",()=>list(page+1));prev.disabled=page===0;next.disabled=(page+1)*50>=data.total;pager.append(prev,el("span","Page "+(page+1)+" · "+data.total+" records"),next);host.append(pager);
        }catch(e){if(seq===sequence&&ticket===latest)host.replaceChildren(el("p",e.message),button("Retry",()=>list(page)));}
      }
      toolbar.append(search,button("Search",()=>list()));if(rs.sales){const quote=button("New quotation",()=>quoteEditor());quote.classList.replace("secondary","primary");toolbar.append(button("New enquiry",enquiryEditor),quote);}const filters=el("div",null,"sale-filter-panel");filters.append(toolbar);root.append(sections,filters,editor,host);renderSections();await list();
    }
    async function show(mode){
      const seq=++sequence,rs=roles(profile());active=mode;root.classList.toggle("sale-themed",["sales","accounts","quotations","pricelist","settings","masters"].includes(mode));root.dataset.saleView=mode;root.hidden=false;root.replaceChildren(el("p","Loading…"));
      try{
        if(!rs.read||(["settings","dashboard","masters"].includes(mode)&&!rs.manager)||(mode==="accounts"&&!rs.accounts))throw Error("Your dealership role does not permit this workspace.");
        if(mode==="settings"||mode==="pricelist"||(mode==="quotations"&&rs.sales))await load();
        if(seq!==sequence)return;
        const title=({masters:"Masters",settings:"Dealership settings",pricelist:"Current price list",dashboard:"Management dashboard",accounts:"Accounts",quotations:"Quotations & enquiries",sales:"Sales"})[mode]||"Sales";if(root.classList.contains("sale-themed")){const heading=el("header",null,"sale-view-heading");heading.append(el("h1",title));root.replaceChildren(heading);}else root.replaceChildren(el("h2",title));
        if(mode==="masters")await mastersView(seq);else if(mode==="settings")await settingsView(seq);else if(mode==="pricelist")await currentPriceView(seq);else if(mode==="dashboard")await dashboardView(seq);else if(mode==="quotations")await quotesView(seq);else await docketList(mode,seq);
      }catch(e){if(seq===sequence)root.replaceChildren(el("p",e.message),button("Retry",()=>show(mode)));}
    }
    return {root,show,hide(){++sequence;root.hidden=true;},dispose(){++sequence;clearDraft();$("customerForm").removeEventListener("reset",clearDraft);$("customerForm").removeEventListener("input",schedulePreview);$("customerForm").removeEventListener("change",schedulePreview);$("customerDialog")?.removeEventListener("close",clearDraft);$("customerPurpose").removeEventListener("change",syncDraftDetails);syncDraftFields(null);draftHost.remove();root.remove();},prepareDraft,getDraft,clearDraft,previewDraft,matchesDraftVehicle,setDraftSelection:(ids,mode,options,subsidy)=>draftPicker?.setSelection(ids,mode,options,subsidy),refreshDraftAmounts:()=>{if(!fillingDraft)draftPicker?.update();},hasDraft:()=>!!draftPicker,syncDraftDetails,roles:()=>roles(profile())};
  }
  async function printCustomerDocuments(request,customerId,receiptIndex=null){
    if(document.body.classList.contains("ndc-deny-printDocuments"))throw Error("Printing documents is not permitted.");
    const id=String(customerId||"");
    if(!/^[a-f\d]{24}$/i.test(id))throw Error("Customer record is unavailable.");
    const popup=openSalePrintPreview();
    if(!popup)throw Error("Allow popups for print preview.");
    try{
      popup.document.body.textContent="Preparing saved sale documents…";
      const response=await request(base+"/dockets/by-customer/"+encodeURIComponent(id),{cache:"no-store"});
      const docket=response.docket;
      if(!docket)throw Error("Saved sale docket not found.");
      if(receiptIndex===null){print(docket,null,{popup});return;}
      if(receiptIndex==="finance"){
        const payment=(docket.payments||[]).find(entry=>entry.mode==="Finance DD"&&entry.receiptNumber);
        if(!payment)throw Error("Finance disbursement receipt is not available until the DD is received.");
        print(docket,payment,{popup});return;
      }
      if(receiptIndex==="all"){
        const payments=(docket.payments||[]).filter(entry=>entry.mode!=="Finance DD");
        if(!payments.length)throw Error("No recorded payment receipts for this sale.");
        print(docket,payments[0],{popup});
        for(let i=1;i<payments.length;i++)print(docket,payments[i]);
        return;
      }
      const payment=docket.payments?.[receiptIndex];
      if(!payment)throw Error("Selected receipt is unavailable.");
      print(docket,payment,{popup});
    }catch(error){popup.close();throw error;}
  }
  window.NdcDealerSales={create,roles,requiresDiscountApproval,isDocketDiscountBlocked,syncDraftFields,mandatoryCharge,financeOnlyCharge,includedCharge,chargeSelection,resolveCharges,savedOptions,saleAmounts,parseAdditionalCharges,printCustomerDocuments};
})();

