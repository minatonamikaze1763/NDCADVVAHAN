(() => {
  "use strict";
  const base="/api/upload-portal/sales", $=id=>document.getElementById(id);
  const labels=[["ex-showroom","Ex-showroom"],["life-tax","Life tax / TR"],["insurance","Insurance"],["std","STD accessories"],["pdi","PDI / FC"],["optional","Optional accessories"],["rta","RTA agent"],["hp","HP"],["helmet","Helmet"],["rsa","RSA"],["ew","Extended warranty"]];
  const money=n=>(Number(n||0)/100).toLocaleString("en-IN",{style:"currency",currency:"INR"});
  const role=p=>String(p?.profession||"").trim().toLowerCase();
  const roles=p=>({manager:["md","managing director","general manager","gm"].includes(role(p)),sales:role(p)==="sales executive"&&p.permissions?.createCustomers!==false,accounts:["accountant","accounts manager"].includes(role(p))});
  const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n;};
  const input=(type="text",value="")=>{const n=el("input");n.type=type;n.value=value;if(type==="number"){n.min="0";n.step="0.01";}return n;};
  const field=(label,control)=>{const n=el("label",label);n.append(control);return n;};
  const select=items=>{const n=el("select");for(const [v,t] of items)n.add(new Option(t,v));return n;};
  const button=(name,fn)=>{const n=el("button",name,"secondary");n.type="button";n.onclick=async()=>{n.disabled=true;try{await fn();}catch(e){alert(e.message);}finally{n.disabled=false;}};return n;};
  const table=(headers,rows)=>{const t=el("table"),head=el("thead"),tr=el("tr");headers.forEach(h=>tr.append(el("th",h)));head.append(tr);t.append(head);const body=el("tbody");for(const row of rows){const r=el("tr");for(const v of row){const cell=el("td");if(v instanceof Node)cell.append(v);else cell.textContent=v??"";r.append(cell);}body.append(r);}t.append(body);const wrap=el("div",null,"sale-table");wrap.append(t);return wrap;};
  function print(record,payment){
    const p=record.pricing,c=record.customer,d=record.dealer||{},w=window.open("","_blank","width=820,height=900");
    if(!w)throw Error("Allow popups for print preview.");
    const doc=w.document;doc.title=payment?"Payment receipt":record.customerId?"Customer sale docket":"Quotation";
    const style=doc.createElement("style");style.textContent="@page{size:A4;margin:12mm}body{font:11px Arial;color:#111;margin:20px}h1,h2,p{text-align:center;margin:4px}table{border-collapse:collapse;width:100%;margin:5px 0;font-size:10px}th,td{border:1px solid #222;padding:4px;text-align:left;vertical-align:top}td:nth-child(odd){font-weight:600;width:19%}td:nth-child(even){width:31%}h3{margin:12px 0 4px;border-bottom:1px solid}button{padding:8px}@media print{button{display:none}body{margin:0}tr{break-inside:avoid}}";doc.head.append(style);
    const append=(tag,text)=>{const n=doc.createElement(tag);n.textContent=text;doc.body.append(n);};
    const grid=(pairs,compact=false)=>{const t=doc.createElement("table");for(let i=0;i<pairs.length;i+=compact?2:1){const r=t.insertRow();for(let j=i;j<Math.min(pairs.length,i+(compact?2:1));j++){const [label,value]=pairs[j];r.insertCell().textContent=label;r.insertCell().textContent=value??"";}if(compact&&r.cells.length===2)r.cells[1].colSpan=3;}doc.body.append(t);};
    append("h1",d.name||"Dealership");append("p",d.address||"");append("p",d.phone||"");
    append("h2",payment?"PAYMENT RECEIPT":record.customerId?(record.status==="sold"?"CUSTOMER SALE DOCKET":"DRAFT COPY — ORDER EXECUTIVE REPORT"):"QUOTATION");
    append("p",new Date(payment?.receivedAt||record.createdAt).toLocaleDateString("en-IN")+" | "+(record.customerCode||record._id));
    grid([["Customer name",c.customerName],["Phone",c.mobileNumber],["Customer ID",record.customerCode||""],["Sales consultant",record.createdBy],["Model / variant",p.model+" / "+(p.variant||"")],["Colour",c.vehicleColor],["Chassis no.",c.chassisNumber],["Engine no.",c.engineNumber]],true);
    if(payment){grid([["Receipt no.",payment.id],["Amount received",money(payment.amount)],["Mode",payment.mode],["Reference",payment.reference],["Received by",payment.receivedBy]]);append("p","Accountant / customer signature ____________________");}
    else{
      grid([["Father / Husband / Representative",c.careOfName],["Permanent address",c.address||[c.houseNumber,c.villageTown,c.landmark,c.talukaName,c.districtName||c.districtCode,c.stateName,c.pincode].filter(Boolean).join(", ")],["Date of birth / Sex",[c.dateOfBirth,c.gender].filter(Boolean).join(" / ")],["Nominee / relation / age",[record.nominee,record.nomineeRelation,record.nomineeAge].filter(Boolean).join(" / ")],["To be registered at",record.registerAt],["Aadhaar",c.aadhaarLast4?"XXXXXXXX"+c.aadhaarLast4:""],["Email",c.email],["Invoice no.",c.invoiceNumber],["Cash / Finance",p.mode+(p.financier?" / "+p.financier:"")]],true);
      append("h3","PAYMENT DETAILS");grid([...p.charges.map(x=>[x.label,money(x.amount)]),["ORP",money(p.orp)],["Discount",money(p.discount)],["Net total",money(p.net)],["Finance DD / loan",money(p.dd)],["Down payment",money(p.downPayment)],["Advance declared (subject to receipt)",money(p.advance)],["DP after declared advance",money(p.balanceDownPayment)],["Actually received",money(record.paid)],["Outstanding",money(p.net-(record.paid||0))]],true);
      if(record.payments?.length){append("h3","Cash / bank receipts");grid(record.payments.map(x=>[x.mode+" · "+x.id,money(x.amount)]));}
      if(d.bankDetails){append("h3","Dealer bank details");append("p",d.bankDetails);}if(d.terms){append("h3","Terms and conditions");append("p",d.terms);}
      append("p","I confirm the above particulars are correct to the best of my knowledge. Customer signature: __________________");
      grid([["Prepared by (DSE)","__________________"],["Verified by (Manager)","__________________"],["Approved by (GM)","__________________"]]);
    }
    const b=doc.createElement("button");b.textContent="Print / Save as PDF";b.onclick=()=>w.print();doc.body.prepend(b);w.focus();
  }
  function create({request,profile,onNewCustomer}){
    const api=(path,method="GET",body)=>request(base+path,{method,cache:"no-store",...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
    const root=el("section",null,"sale-workspace");root.hidden=true;$("appView").append(root);
    let prices=[],dealer={},active="",quoteForDraft=null,sequence=0;
    const load=async()=>{const data=await api("/prices");prices=data.prices;dealer=data.dealer;};
    function listPicker(host,{master=null,initialMode="Cash",financier="",quotation=null,onChange=()=>{}}={}){
      const model=select([["","Choose model / variant"],...prices.map(m=>[m._id,m.model+(m.variant?" / "+m.variant:"")])]);
      const checks=el("div",null,"sale-checks"),mode=select([["Cash","Cash"],["Finance","Finance"]]),dd=input("number"),discount=input("number"),advance=input("number"),fin=input("text",financier),summary=el("p",null,"sale-summary");
      mode.value=initialMode||"Cash";if(master)model.value=master._id;if(quotation){mode.value=quotation.pricing.mode;dd.value=quotation.pricing.dd/100;discount.value=quotation.pricing.discount/100;advance.value=quotation.pricing.advance/100;fin.value=quotation.pricing.financier;}
      let selected=[];
      const current=()=>prices.find(x=>x._id===model.value);
      function read(){
        const m=current();if(!m)throw Error("Select model pricing.");
        const payload={masterId:m._id,selected:selected.filter(x=>x.control.checked).map(x=>x.id),mode:mode.value,dd:mode.value==="Finance"?dd.value:"0",discount:discount.value,advance:advance.value,financier:fin.value};
        const orp=m.charges.filter(c=>c.id==="ex-showroom"||payload.selected.includes(c.id)).reduce((s,c)=>s+c.amount,0),net=orp-Math.round(Number(discount.value||0)*100),down=net-Math.round(Number(payload.dd||0)*100);
        return {payload,master:m,orp,net,down,advance:Math.round(Number(advance.value||0)*100)};
      }
      function update(){dd.disabled=mode.value==="Cash";fin.disabled=dd.disabled;try{const r=read();summary.textContent="ORP "+money(r.orp)+" · Net "+money(r.net)+" · Down payment "+money(r.down)+" · DP after advance "+money(r.down-r.advance);onChange(r);}catch(e){summary.textContent=e.message;}}
      function render(){checks.replaceChildren();selected=[];for(const c of current()?.charges||[]){const control=input("checkbox");control.checked=!quotation||quotation.pricing.charges.some(x=>x.id===c.id)||c.id==="ex-showroom";control.disabled=c.id==="ex-showroom";selected.push({id:c.id,control});const label=field(c.label+" — "+money(c.amount),control);label.className="sale-check";checks.append(label);control.onchange=update;}update();}
      for(const n of [mode,dd,discount,advance,fin])n.oninput=update;
      model.onchange=render;host.append(field("Model / variant",model),checks,field("Payment type",mode),field("Finance DD amount (₹)",dd),field("Financier",fin),field("Discount (₹)",discount),field("Advance paid (optional, ₹)",advance),summary);render();return {read,update};
    }
    const draftHost=el("div",null,"sale-editor");draftHost.hidden=true;$("customerForm").append(draftHost);
    let draftPicker=null,nominee,relation,age,registerAt;
    function clearDraft(){draftHost.hidden=true;draftHost.replaceChildren();draftPicker=null;quoteForDraft=null;}
    $("customerForm").addEventListener("reset",clearDraft);
    async function prepareDraft(){
      if(!roles(profile()).sales)throw Error("Only sales executives can create drafts.");
      await load();const model=$("vehicleModel").value.trim().toLowerCase(),variant=$("variant").value.trim().toLowerCase();
      const matched=prices.find(m=>m.model.toLowerCase()===model&&m.variant.toLowerCase()===variant);
      const quote=quoteForDraft;draftHost.hidden=false;draftHost.replaceChildren(el("h3","Sale docket pricing"));
      function fill(r){
        const amount=k=>((r.master.charges.find(c=>c.id===k&&(k==="ex-showroom"||r.payload.selected.includes(k)))?.amount||0)/100).toFixed(2);
        for(const [id,v] of Object.entries({vehicleModel:r.master.model,variant:r.master.variant,exShowroomPrice:amount("ex-showroom"),invoiceAmount:amount("ex-showroom"),onRoadPrice:(r.orp/100).toFixed(2),roadTax:amount("life-tax"),insuranceAmount:amount("insurance"),registrationCharges:amount("rta"),downPayment:(r.down/100).toFixed(2),financedAmount:r.payload.dd,paymentMode:r.payload.mode})){const n=$(id);if(n){n.value=v;n.dispatchEvent(new Event("change",{bubbles:true}));n.dispatchEvent(new Event("input",{bubbles:true}));}}
      }
      draftPicker=listPicker(draftHost,{master:matched||prices.find(x=>x._id===quote?.pricing.masterId),initialMode:$("paymentMode").value,quotation:quote,onChange:fill});
      nominee=input();relation=input();age=input("number");age.step="1";registerAt=input();
      draftHost.append(field("Nominee name",nominee),field("Relationship",relation),field("Nominee age",age),field("To be registered at",registerAt),button("Remove draft pricing",()=>{clearDraft();$("saleDraftPrepare").textContent="Generate sale docket draft";}));
      draftHost.scrollIntoView({block:"center"});
    }
    function getDraft(){if(!draftPicker)throw Error("Load and confirm sale docket pricing first.");const r=draftPicker.read();return {...r.payload,financier:$("financerName").value||r.payload.financier,nominee:nominee.value,nomineeRelation:relation.value,nomineeAge:age.value,registerAt:registerAt.value,quotationId:quoteForDraft?._id||""};}
    async function priceView(){
      const edit=el("div",null,"sale-editor"),model=input(),variant=input(),rows=el("div"),fields=[];
      const createRow=(id,label,amount=0,builtIn=false)=>{const name=input("text",label),value=input("number",amount/100);name.readOnly=builtIn;const row=el("div",null,"sale-charge");row.append(field("Charge",name),field("Amount (₹)",value));if(!builtIn)row.append(button("Remove",()=>{row.remove();fields.splice(fields.indexOf(entry),1);}));const entry={id,name,value};fields.push(entry);rows.append(row);};
      function reset(m){model.value=m?.model||"";variant.value=m?.variant||"";rows.replaceChildren();fields.length=0;for(const [id,label] of labels)createRow(id,label,m?.charges.find(x=>x.id===id)?.amount||0,true);for(const c of m?.charges||[])if(!labels.some(x=>x[0]===c.id))createRow(c.id,c.label,c.amount);}
      reset();edit.append(field("Model",model),field("Variant",variant),rows,button("Add custom charge",()=>createRow("custom-"+crypto.randomUUID().slice(0,12),"",0)),button("Save price master",async()=>{await api("/prices","POST",{model:model.value,variant:variant.value,charges:fields.map(x=>({id:x.id,label:x.name.value,amount:x.value.value}))});await show("settings");}));
      root.append(table(["Model","Variant","Ex-showroom","Action"],prices.map(m=>[m.model,m.variant,money(m.charges.find(c=>c.id==="ex-showroom")?.amount),button("Edit",()=>{reset(m);edit.scrollIntoView();})])),edit);
      const bank=el("textarea",dealer.bankDetails||""),terms=el("textarea",dealer.terms||""),phone=input("text",dealer.phone||"");root.append(el("h3","Quotation and printing settings"),field("Bank details",bank),field("Terms and conditions",terms),field("Dealer phone",phone),button("Save settings",async()=>{await api("/settings","PUT",{bankDetails:bank.value,terms:terms.value,phone:phone.value});alert("Settings saved.");}));
    }
    async function docketList(mode,page=0,status="",query=""){
      const host=el("div"),filter=select([["","All"],["pending","Pending settlement"],["sold","Sold"]]),search=input("search",query);filter.value=status;search.placeholder="CX ID or customer name";
      root.append(host);const loadRows=async(p=0,recover=false)=>{host.replaceChildren(el("p","Loading dockets…"));const data=await api("/dockets?"+new URLSearchParams({page:p,status:filter.value,q:search.value,recover:recover?"1":"0"}));const rs=roles(profile());
        const actions=d=>{const a=el("div",null,"sale-actions");if(profile()?.permissions?.printDocuments!==false){a.append(button("Preview / print",()=>print(d)));for(const receipt of d.payments)a.append(button("Receipt "+money(receipt.amount),()=>print(d,receipt)));}
          if(mode==="accounts"&&rs.accounts&&d.status==="pending"){if(d.paid<d.pricing.net)a.append(button("Receive payment",async()=>{
            const dialog=el("dialog",null,"sale-payment"),amount=input("number",((d.pricing.net-d.paid)/100).toFixed(2)),method=select(["Cash","UPI","Bank Transfer","Cheque","Card","Finance DD","Other"].map(x=>[x,x])),reference=input(),requestId=crypto.randomUUID(),msg=el("p");
            const close=button("Cancel",()=>dialog.close());const submit=button("Record payment",async()=>{try{const result=await api("/dockets/"+d._id+"/payments","POST",{amount:amount.value,mode:method.value,reference:reference.value,requestId});dialog.close();await loadRows(p);if(profile()?.permissions?.printDocuments!==false)print(result.docket,result.payment);}catch(e){msg.textContent=e.message;}});
            dialog.append(el("h3","Receive payment — "+d.customerCode),field("Amount (₹)",amount),field("Mode",method),field("Reference",reference),msg,submit,close);document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();
          }));else a.append(button("Close sale",async()=>{if(confirm("Confirm fully settled sale?")){await api("/dockets/"+d._id+"/close","POST",{});await loadRows(p);}}));}return a;};
        host.replaceChildren(table(["Customer ID","Customer","Model","Status","Total","Paid","Balance","Actions"],data.dockets.map(d=>[d.customerCode,d.customer.customerName,d.pricing.model,d.status,money(d.pricing.net),money(d.paid),money(d.pricing.net-d.paid),actions(d)])),el("p",data.total+" dockets"),button("Previous",()=>p>0&&loadRows(p-1)),button("Next",()=> (p+1)*50<data.total&&loadRows(p+1)));};
      const bar=el("div",null,"sale-actions");bar.append(filter,search,button("Search",()=>loadRows(0)),button("Recover saved drafts",()=>loadRows(0,true)));root.insertBefore(bar,host);filter.onchange=()=>loadRows(0).catch(e=>alert(e.message));await loadRows(page);
    }
    async function quotesView(){
      const rs=roles(profile());if(rs.sales){const form=el("div",null,"sale-editor"),name=input(),phone=input("tel"),address=input();form.append(el("h3","New quotation"),field("Customer name",name),field("Mobile number",phone),field("Address",address));const picker=listPicker(form);form.append(button("Save quotation",async()=>{const r=await api("/quotations","POST",{...picker.read().payload,customerName:name.value,mobileNumber:phone.value,address:address.value});await show("quotations");if(profile()?.permissions?.printDocuments!==false)print(r.quotation);}));root.append(form);}
      const filter=select([["","All"],["pending","Pending"],["sold","Sold"]]),host=el("div");root.append(filter,host);
      const list=async(page=0)=>{const data=await api("/quotations?"+new URLSearchParams({status:filter.value,page}));host.replaceChildren(table(["Date","Customer","Model","Status","Total","Actions"],data.quotations.map(q=>{const a=el("div",null,"sale-actions");if(profile()?.permissions?.printDocuments!==false)a.append(button("Preview / print",()=>print(q)));if(rs.sales&&q.status==="pending")a.append(button("Create sale draft",async()=>{await onNewCustomer();quoteForDraft=q;$("customerName").value=q.customer.customerName;$("mobileNumber").value=q.customer.mobileNumber;$("vehicleModel").value=q.pricing.model;$("variant").value=q.pricing.variant;await prepareDraft();}));return [new Date(q.createdAt).toLocaleDateString("en-IN"),q.customer.customerName,q.pricing.model,q.status,money(q.pricing.net),a];})),el("p",data.total+" quotations"),button("Previous",()=>page>0&&list(page-1)),button("Next",()=> (page+1)*50<data.total&&list(page+1)));};filter.onchange=()=>list().catch(e=>alert(e.message));await list();
    }
    async function show(mode){
      const seq=++sequence,rs=roles(profile());active=mode;root.hidden=false;root.replaceChildren(el("p","Loading…"));try{await load();if(seq!==sequence)return;root.replaceChildren(el("h2",mode==="settings"?"Price list master":mode==="accounts"?"Accounts — sale settlement":"Sales"));const nav=el("div",null,"sale-actions");
      if(rs.sales||rs.manager){nav.append(button("Sale dockets",()=>show("sales")),button("Quotations",()=>show("quotations")));}if(rs.accounts||rs.manager)nav.append(button("Accounts",()=>show("accounts")));if(rs.manager)nav.append(button("Price list master",()=>show("settings")));root.append(nav);
      if(mode==="settings"&&rs.manager)await priceView();else if(mode==="quotations")await quotesView();else await docketList(mode);
      }catch(e){if(seq===sequence)root.replaceChildren(el("p",e.message),button("Retry",()=>show(mode)));}}
    return {root,show,hide(){++sequence;root.hidden=true;},dispose(){++sequence;clearDraft();$("customerForm").removeEventListener("reset",clearDraft);draftHost.remove();root.remove();},prepareDraft,getDraft,clearDraft,hasDraft:()=>!!draftPicker,roles:()=>roles(profile())};
  }
  window.NdcDealerSales={create,roles};
})();
