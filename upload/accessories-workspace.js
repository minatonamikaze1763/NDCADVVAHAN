"use strict";
(() => {
  const API="/api/upload-portal/accessories";
  const el=(tag,text)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;return e;};
  const csvCell=v=>'"'+String(v??"").replace(/"/g,'""')+'"';
  const rupees=v=>(Number(v||0)/100).toFixed(2);
  function amountInWords(paise){
    const small=["Zero","One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten","Eleven","Twelve","Thirteen","Fourteen","Fifteen","Sixteen","Seventeen","Eighteen","Nineteen"];
    const tens=["","","Twenty","Thirty","Forty","Fifty","Sixty","Seventy","Eighty","Ninety"];
    function words(n){
      if(n<20)return small[n];
      if(n<100)return tens[Math.floor(n/10)]+(n%10?" "+small[n%10]:"");
      for(const [size,label] of [[10000000,"Crore"],[100000,"Lakh"],[1000,"Thousand"],[100,"Hundred"]]){
        if(n>=size)return words(Math.floor(n/size))+" "+label+(n%size?" "+words(n%size):"");
      }
    }
    const value=Number(paise||0);
    if(!Number.isSafeInteger(value)||value<0)throw new Error("Invalid invoice total in paise.");
    const rupees=Math.floor(value/100),fraction=value%100;
    return "Rupees "+words(rupees)+(fraction?" and "+words(fraction)+(fraction===1?" Paisa":" Paise"):"")+" Only";
  }
  function create({request,parseCsv,withLoadingBarrier=(_title,_description,action)=>action()}) {
    const root=el("section");root.className="inv-panel inv-accessories";root.hidden=true;
    root.innerHTML='<div class="inv-section-title"><h2>Accessories management</h2><p class="muted">Branch-wise accessory inventory, receipts, transfers, sales and reports.</p></div><div class="inv-switch inv-accessory-tabs" data-tabs></div><div data-content></div><p class="inv-status" role="status"></p>';
    const tabs=root.querySelector("[data-tabs]"),content=root.querySelector("[data-content]"),status=root.querySelector("[role=status]");
    let meta,mode="Stock",customer=null,page=1,seq=0,requestId=null,busy=false;
    const modes=["Masters","GRN","Stock","Transfers","Sales","Reports"];
    const say=t=>status.textContent=t||"";
    const button=(label,fn,cls="secondary")=>{const b=el("button",label);b.type="button";b.className=cls;b.onclick=fn;return b;};
    function field(parent,label,name,type="text",options){
      const l=el("label",label),i=el(options?"select":"input");l.className="inv-field";i.name=name;
      if(options)for(const [v,t] of options)i.add(new Option(t,v));else i.type=type;
      l.append(i);parent.append(l);return i;
    }
    const branchOptions=()=>meta.branches.map(b=>[b.id,b.name]);
    const productOptions=()=>meta.products.map(p=>[p.sku,p.sku+" — "+p.name]);
    const branchName=id=>meta.branches.find(b=>b.id===id)?.name||id||"";
    const post=(path,data)=>request(API+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
    async function refresh(){meta=await request(API+"/meta",{cache:"no-store"});}
    function download(text,filename,type="text/csv"){
      const blob=text instanceof Blob?text:new Blob([text],{type});
      if(window.NdcDownload?.save){const r=new FileReader();r.onload=()=>window.NdcDownload.save(r.result,filename);r.readAsDataURL(blob);}
      else{const url=URL.createObjectURL(blob),a=el("a");a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
    }
    async function printInvoice(s,print=false){
      let popup;
      if(print&&!window.NdcDownload?.printPdf&&!window.NdcDownload?.save){try{popup=window.open("","_blank");if(popup)popup.document.body.textContent="Preparing accessory PDF…";}catch{}}
      try{
        const blob=await request(API+"/sales/"+encodeURIComponent(s.requestId)+"/invoice",{},true);
        const filename=(s.saleCode||s.invoiceNumber)+".pdf";
        if(print&&window.NdcDownload?.printPdf){
          const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});
          window.NdcDownload.printPdf(data,filename);
        }else if(popup){const url=URL.createObjectURL(blob);popup.location.href=url;setTimeout(()=>URL.revokeObjectURL(url),300000);}
        else download(blob,filename,"application/pdf");
        say("Accessory PDF prepared.");
      }catch(e){popup?.close();say(e.message||"Unable to prepare invoice.");}
    }
    function form(title,action,path,build){
      const f=el("form"),grid=el("div");f.className="inv-accessory-form";grid.className="inv-fields";f.append(el("h3",title),grid);content.append(f);
      const read=build(grid,f),save=el("button",({"/products":"Save accessory","/grn":"Save GRN","/transfers":"Transfer stock","/sales":"Finalize sale"})[path]||"Save");save.className="primary"+(path==="/transfers"?" inv-action-transfer":path==="/grn"?" inv-action-add":"");save.type="submit";if(path==="/sales")save.style.marginTop="16px";f.append(save);
      const localStatus=el("p");localStatus.className="inv-status";localStatus.setAttribute("role","status");f.append(localStatus);
      const sync=()=>{save.disabled=busy||Boolean(read.canSubmit&&!read.canSubmit());};f.addEventListener("sale-eligibility",sync);sync();
      f.onsubmit=async e=>{e.preventDefault();if(busy||save.disabled)return;busy=true;sync();localStatus.textContent="";localStatus.classList.remove("is-error");
        const perform=async()=>{const data=await read();if(action){requestId ||= crypto.randomUUID();data.requestId=requestId;}const result=await post(path,data);requestId=null;
          try{await refresh();busy=false;render();say(path==="/sales"?"Sale finalized successfully"+(result?.record?.saleCode?" · "+result.record.saleCode:"")+".":"Saved successfully.");if(path==="/sales"){const nextStatus=content.querySelector(".inv-accessory-form>.inv-status");if(nextStatus)nextStatus.textContent=status.textContent;}}
          catch(error){localStatus.textContent="Saved successfully, but refresh failed. Refresh before creating another record.";save.hidden=true;}
        };
        try{if(path==="/sales")await withLoadingBarrier("Finalizing accessory sale…","Please wait while the sale is saved and stock is updated.",perform);else await perform();}
        catch(e){localStatus.textContent=e.message||"Unable to save.";localStatus.classList.add("is-error");}finally{busy=false;sync();}};
    }
    function pricePaise(value){const raw=String(value??"").trim();if(!raw)return undefined;if(!/^\d+(?:\.\d{1,2})?$/.test(raw))throw Error("Enter a non-negative price with up to two decimal places.");const n=Math.round(Number(raw)*100);if(!Number.isSafeInteger(n)||n>10000000)throw Error("Price exceeds the permitted range.");return n;}
    function pager(parent,current,total,onPage){
      const bar=el("div");bar.className="inv-pager";
      const last=Math.max(1,Math.ceil(total/10)),prev=button("Previous",()=>onPage(current-1)),next=button("Next",()=>onPage(current+1));
      prev.disabled=current<=1;next.disabled=current>=last;
      bar.append(prev,el("span","Page "+current+" of "+last+" · "+total+" records"),next);parent.append(bar);
    }
    function lines(parent,prices=false,sales=false){
      const box=el("div");box.className="inv-accessory-lines";parent.append(box);const entries=[];let billingPage=1;const summary=el('div');summary.className='inv-sale-summary';summary.setAttribute('aria-live','polite');
      function update(){
        if(!sales)return;
        let net=0,tax=0,quantity=0,unit=0;const rows=[];
        for(const r of entries){
          const p=meta.products.find(p=>p.sku===r.sku.value),q=Number(r.qty.value),valid=p&&Number.isSafeInteger(q)&&q>0;
          const amount=valid?p.sellingPaise*q:0,gst=valid?Math.round(amount*p.gstRate/100):0;
          net+=amount;tax+=gst;if(valid){quantity+=q;unit+=p.sellingPaise;}
          rows.push([p?p.sku+" — "+p.name:"Select an accessory",valid?q:"—",p?rupees(p.sellingPaise):"—",rupees(amount),p?p.gstRate+"%":"—",rupees(gst),rupees(amount+gst)]);
        }
        summary.replaceChildren();const wrap=el("div");wrap.className="inv-scroll";const t=el("table");t.className="inv-table inv-sale-billing";
        billingPage=Math.min(billingPage,Math.max(1,Math.ceil(rows.length/10)));const headers=["S.No.","Accessory","Qty","Unit ₹","Taxable ₹","GST %","GST ₹","Total ₹"],head=el("thead"),hr=el("tr");for(const h of headers){const th=el("th",h);if(h==="S.No.")th.className="inv-serial";hr.append(th);}head.append(hr);t.append(head);
        const body=el("tbody");for(const [i,values] of rows.slice((billingPage-1)*10,billingPage*10).entries()){const tr=el("tr");[(billingPage-1)*10+i+1,...values].forEach((v,k)=>{const td=el("td",v);td.dataset.label=headers[k];if(!k)td.className="inv-serial";tr.append(td);});body.append(tr);}t.append(body);
        const foot=el("tfoot"),totalRow=el("tr"),totalLabel=el("td","Totals");totalLabel.colSpan=2;totalLabel.className="inv-billing-total-label";totalRow.append(totalLabel);for(const [i,v] of [quantity,rupees(unit),rupees(net),"—",rupees(tax),rupees(net+tax)].entries()){const td=el("td",v);td.dataset.label=headers[i+2];totalRow.append(td);}foot.append(totalRow);for(const [label,value] of [["Taxable subtotal",net],["Total GST",tax],["Final payable",net+tax]]){const tr=el("tr"),caption=el("td",label),amount=el("td","₹"+rupees(value));caption.colSpan=7;caption.className="inv-billing-summary-label";tr.append(caption,amount);foot.append(tr);}t.append(foot);wrap.append(t);summary.append(wrap);pager(summary,billingPage,rows.length,p=>{billingPage=p;update();});const words=el("p",Number.isSafeInteger(net+tax)&&net+tax>=0?"Amount in words: "+amountInWords(net+tax):"Amount in words: —");words.className="muted";words.style.cssText="margin:12px 0;overflow-wrap:anywhere";summary.append(words);
      }
      function add(){const row=el("div");row.className="inv-accessory-line";const sku=field(row,"Accessory","sku","text",productOptions()),qty=field(row,"Quantity","quantity","number");qty.min=1;qty.value=1;qty.required=true;sku.required=true;const item={sku,qty};if(prices){row.classList.add("inv-accessory-line-priced");for(const [key,label] of [["purchase","Purchase price (₹)"],["selling","Selling price before GST (₹)"]]){const input=field(row,label,key,"number");input.min=0;input.step="0.01";input.placeholder="Use master price";item[key]=input;}}if(sales){sku.addEventListener('change',update);qty.addEventListener('input',update);}entries.push(item);row.append(button("Remove",()=>{if(entries.length>1){entries.splice(entries.indexOf(item),1);row.remove();update();}},"secondary inv-action-danger"));box.append(row);update();}
      add();parent.append(button("+ Add accessory",add,"secondary inv-action-add"));if(sales)parent.append(summary);return ()=>entries.map(r=>({sku:r.sku.value,quantity:Number(r.qty.value),...(prices?{purchasePaise:pricePaise(r.purchase.value),sellingPaise:pricePaise(r.selling.value)}:{})}));
    }
    function render(){
      const token=++seq;content.replaceChildren();tabs.replaceChildren();say("");
      for(const m of modes){const b=button(m,()=>{if(busy)return;mode=m;page=1;requestId=null;render();});b.setAttribute("aria-pressed",String(m===mode));tabs.append(b);}
      if(mode==="Masters"){
        if(meta.canGrn)form("Accessory master",false,"/products",(g)=>{
          const select=field(g,"Existing accessory (optional)","existing","text",[["","New accessory"],...productOptions()]);
          const fields={};for(const [n,l,t] of [["sku","SKU / part number","text"],["name","Accessory name","text"],["category","Category","text"],["brand","Brand","text"],["hsn","HSN","text"],["gstRate","GST %","number"],["purchasePaise","Purchase price (₹)","number"],["sellingPaise","Selling price before GST (₹)","number"],["minimum","Low stock threshold","number"]]){const i=fields[n]=field(g,l,n,t);if(t==="number"){i.min=0;i.value=0;i.step=n.endsWith("Paise")?"0.01":"1";}}
          fields.sku.required=fields.name.required=true;select.onchange=()=>{const p=meta.products.find(p=>p.sku===select.value);if(p)for(const [k,i] of Object.entries(fields))i.value=k.endsWith("Paise")?rupees(p[k]):p[k]??"";};
          return ()=>Object.fromEntries(Object.entries(fields).map(([k,i])=>[k,k.endsWith("Paise")?Math.round(Number(i.value)*100):i.value]));
        });
        table(meta.products.map(p=>[p.sku,p.name,p.category,p.brand,p.hsn,p.gstRate,rupees(p.purchasePaise),rupees(p.sellingPaise),p.minimum]),["SKU","Name","Category","Brand","HSN","GST %","Purchase ₹","Sale ₹","Minimum"]);return;
      }
      if(mode==="GRN"&&meta.canGrn){
        form("Manual GRN / bulk receipt",true,"/grn",(g,f)=>{
          const b=field(g,"Receiving branch","branchId","text",branchOptions()),s=field(g,"Supplier","supplier"),r=field(g,"Purchase invoice reference","reference");
          const readLines=lines(f,true);const file=field(g,"Import CSV (SKU, quantity, purchase / selling price ₹)","csv","file");file.accept=".csv,text/csv";
          f.append(button("Download CSV template",()=>download("sku,quantity,purchasePrice,sellingPrice\n","accessory-grn.csv"),"secondary inv-action-csv"));
          return async()=>{let rows;if(file.files.length){const parsed=parseCsv(await file.files[0].text());const header=parsed.shift()?.map(v=>v.trim().toLowerCase()).join(",");const columns=header==="sku,quantity,purchaseprice,sellingprice"?4:header==="sku,quantity,purchaseprice"?3:0;if(!columns)throw Error("Use the CSV template.");rows=parsed.map(r=>{if(r.length!==columns)throw Error("Invalid CSV row.");return {sku:r[0],quantity:Number(r[1]),purchasePaise:pricePaise(r[2]),sellingPaise:pricePaise(r[3])};});}else rows=readLines();return {branchId:b.value,supplier:s.value,reference:r.value,rows};};
        });
      }
      if(mode==="Transfers"&&meta.canGrn)form("Interbranch transfer",true,"/transfers",(g,f)=>{const b=field(g,"Source branch","branchId","text",branchOptions()),t=field(g,"Receiving branch","toBranchId","text",branchOptions()),r=field(g,"Reason","reason");r.required=true;const read=lines(f);return ()=>({branchId:b.value,toBranchId:t.value,reason:r.value,rows:read()});});
      if(mode==="Sales"&&meta.canSale)form("Accessory sale",true,"/sales",(g,f)=>{
        const b=field(g,"Stock branch","branchId","text",branchOptions());
        const search=field(g,"Search saved customer (ID, name, mobile, chassis or engine)","customerSearch","search");search.placeholder="CX0000001, name, mobile, chassis or engine";
        const find=button("Search customer",lookup,"secondary inv-action-print"),change=button("Change customer",()=>{selected=null;syncEligibility();search.disabled=false;find.disabled=false;change.hidden=true;results.replaceChildren();search.focus();});change.hidden=true;
        g.append(find,change);const results=el("div");results.className="inv-accessory-register";f.append(results);let selected=customer,searchSeq=0;
        function recordTable(records,choose,current=1){results.replaceChildren();const wrap=el("div");wrap.className="inv-scroll";const t=el("table");t.className="inv-table";const labels=["S.No.","Customer ID","Customer name","Mobile","Chassis","Engine","Vehicle model","Branch",...(choose?["Action"]:[])];const head=el("thead"),tr=el("tr");for(const label of labels){const th=el("th",label);if(label==="S.No.")th.className="inv-serial";tr.append(th);}head.append(tr);t.append(head);const tbody=el("tbody");for(const [i,c] of records.slice((current-1)*10,current*10).entries()){const tr=el("tr");const values=[(current-1)*10+i+1,c.customerCode||"ID pending",c.customerName||c.name,c.mobileNumber||c.mobile,c.chassisNumber||c.chassis,c.engineNumber||c.engine,c.vehicleModel,c.branch||branchName(c.branchId)];values.forEach((v,i)=>{const td=el("td",v||"—");td.dataset.label=labels[i];if(!i)td.className="inv-serial";tr.append(td);});if(choose){const td=el("td");td.dataset.label="Action";td.append(button("Select customer",()=>selectRecord(c),"primary"));tr.append(td);}tbody.append(tr);}t.append(tbody);wrap.append(t);results.append(wrap);if(choose)pager(results,current,records.length,p=>recordTable(records,choose,p));}
        function showSelected(){search.value=selected.customerCode||"";search.disabled=true;find.disabled=true;change.hidden=false;if(selected.branchId&&meta.branches.some(br=>br.id===String(selected.branchId)))b.value=String(selected.branchId);recordTable([selected],false);syncEligibility();}
        async function selectRecord(c){const token=++searchSeq;find.disabled=true;try{const data=await request("/api/upload-portal/customers/"+encodeURIComponent(c._id||c.id),{cache:"no-store"});if(token!==searchSeq||!f.isConnected)return;if(!data.customer?._id)throw Error("Customer unavailable.");selected=data.customer;showSelected();}catch(e){say(e.message);find.disabled=false;}}
        async function lookup(){const query=search.value.trim();if(!query){say("Enter a customer ID, name, mobile, chassis or engine.");return;}const token=++searchSeq;selected=null;syncEligibility();find.disabled=true;try{const data=await request(API+"/customer-search?"+new URLSearchParams({q:query}),{cache:"no-store"});if(token!==searchSeq||!f.isConnected)return;recordTable(data.customers||[],true);say(data.total?"Select the correct customer. "+data.total+" match(es).":"No matching customers.");}catch(e){say(e.message);}finally{if(token===searchSeq)find.disabled=false;}}
        search.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();void lookup();}});search.oninput=()=>{++searchSeq;selected=null;syncEligibility();results.replaceChildren();find.disabled=false;};
        const entry=el("fieldset");entry.style.cssText="border:0;padding:0;margin:0;min-width:0";const hint=el("p","Search and select a saved customer to add accessories and finalize the sale.");hint.className="muted";f.append(hint,entry);
        const read=lines(entry,false,true);
        const remarks=field(entry,"Remarks (optional)","remarks");remarks.maxLength=500;remarks.placeholder="Enter sale remarks";
        function syncEligibility(){const enabled=Boolean(selected?._id);entry.disabled=!enabled;hint.hidden=enabled;f.dispatchEvent(new Event("sale-eligibility"));}
        if(selected)showSelected();else syncEligibility();
        const collect=()=>{if(!selected?._id)throw Error("Search and select a saved customer first.");return {branchId:b.value,customerId:String(selected._id),remarks:remarks.value.trim(),rows:read()};};collect.canSubmit=()=>Boolean(selected?._id);return collect;
      });
      const filters=el("div");filters.className="inv-fields inv-accessory-filters";content.append(filters);
      const types=[["stock","Stock register"],["grn","GRN register"],["transfer","Transfer register"],["sale","Sales register"],["movements","Movement register"],["return","Returns register"]];
      const defaultType={Stock:"stock",GRN:"grn",Transfers:"transfer",Sales:"sale"}[mode]||"stock";
      const type=field(filters,"Register","type","text",types);type.value=defaultType;
      const branch=field(filters,"Branch","branchId","text",[["","All branches"],...branchOptions()]),from=field(filters,"From date","from","date"),to=field(filters,"To date","to","date");
      const customerId=field(filters,"Customer ID","customerId");if(customer&&mode==="Sales")customerId.value=customer.customerCode||"";
      const actions=el("div");actions.className="inv-accessory-actions";content.append(actions);const output=el("div");output.className="inv-accessory-register";content.append(output);
      function query(p,limit=10){return new URLSearchParams({type:type.value,branchId:branch.value,from:from.value,to:to.value,customerId:customerId.value,page:p,limit});}
      const eventLabels=["Date","Reference","Branch","Destination","Customer ID","Customer","SKU / items","Quantity","Status / reason","Total ₹"];
      const hasDestination=t=>t==="transfer"||t==="movements";
      const labels=t=>{const base=hasDestination(t)?eventLabels:eventLabels.filter((_,i)=>i!==3);return t==="sale"?[...base,"Remarks"]:base;};
      function values(r,t=type.value){const row=[r.createdAt?new Date(r.createdAt).toLocaleString("en-IN"):"",r.saleCode||r.invoiceNumber||r.reference||r.requestId||"",branchName(r.branchId),branchName(r.toBranchId),r.customerCode||"",r.customerName||"",r.lines?.map(l=>l.sku+" × "+l.quantity).join("; ")||r.sku,r.delta??r.quantity??r.lines?.reduce((s,l)=>s+l.quantity,0),r.status||r.reason||r.type||"",r.totalPaise==null?"":rupees(r.totalPaise)];const base=hasDestination(t)?row:row.filter((_,i)=>i!==3);return t==="sale"?[...base,r.remarks||""]:base;}
      const stockLabels=["SKU","Name","Branch","Quantity","Minimum","Status"];
      const stockValues=r=>[r.sku,r.name,branchName(r.branchId),r.quantity,r.minimum,r.lowStock?"Low stock":"Available"];
      let loading=0;
      async function load(){const current=++loading;try{const data=await request(API+"/register?"+query(page),{cache:"no-store"});if(token!==seq||current!==loading)return;output.replaceChildren();
        const stock=type.value==="stock",headers=stock?stockLabels:labels(type.value),rows=data.rows.map(stock?stockValues:r=>values(r,type.value));
        table(rows,headers,output,type.value==="sale"?data.rows:null,(page-1)*10);
        pager(output,page,data.total,p=>{page=p;load();});
      }catch(e){say(e.message);}}
      for(const f of [type,branch,from,to,customerId])f.onchange=()=>{page=1;load();};
      actions.append(button("Refresh",()=>{page=1;load();},"secondary inv-action-print"));
      if(meta.canExport)actions.append(button("Export CSV",async()=>{try{const selectedType=type.value,header=selectedType==="stock"?stockLabels:labels(selectedType),mapper=selectedType==="stock"?stockValues:r=>values(r,selectedType);const out=[header.map(csvCell).join(",")];let p=1,total;do{const data=await request(API+"/register?"+query(p,100)+"&export=1");total=data.total;for(const r of data.rows)out.push(mapper(r).map(v=>csvCell(typeof v==="string"&&/^[=+@-]/.test(v)?"'"+v:v)).join(","));p++;}while((p-1)*100<total);download(out.join("\r\n"),"accessories-"+type.value+".csv");}catch(e){say(e.message);}},"secondary inv-action-csv"));
      if(meta.canExport)for(const format of ["xlsx","pdf"]){
        const exportButton=button(format==="xlsx"?"Export Excel":"Export PDF",async()=>{
          if(from.value&&to.value&&from.value>to.value){say("Select a valid date range.");return;}
          exportButton.disabled=true;say("Preparing report…");
          try{const params=query(1);params.set("format",format);const blob=await request(API+"/register?"+params,{},true);download(blob,"accessories-"+params.get("type")+"."+format);say("Report prepared.");}
          catch(e){say(e.message||"Report export failed.");}finally{exportButton.disabled=false;}
        },"secondary "+(format==="xlsx"?"inv-action-excel":"inv-action-pdf"));actions.append(exportButton);
      }
      load();
    }
    function returnSale(s){
      if(!meta.canCancel||s.vehicleDocketId||s.status!=="finalized"||document.querySelector(".inv-accessory-return-dialog"))return;
      const dialog=el("dialog"),form=el("form"),title=el("h2","Return accessory sale"),guidance=el("p","Return "+(s.saleCode||s.invoiceNumber)+" and restore its quantities to the original stock branch.");
      dialog.className="inv-dialog inv-history-dialog inv-accessory-return-dialog";dialog.setAttribute("aria-label","Return accessory sale");guidance.className="muted";
      const reason=field(form,"Return reason","reason");reason.required=true;reason.maxLength=300;reason.placeholder="Explain why the accessories are being returned";
      const actions=el("div"),error=el("p");actions.className="inv-dialog-actions";error.setAttribute("role","alert");
      let submitting=false;const requestId=crypto.randomUUID();
      const cancel=button("Cancel",()=>dialog.close()),save=el("button","Confirm return");save.type="submit";save.className="primary inv-action-danger";actions.append(cancel,save);
      form.prepend(title,guidance);form.append(error,actions);dialog.append(form);document.body.append(dialog);
      dialog.addEventListener("cancel",e=>{if(submitting)e.preventDefault();});dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();
      form.onsubmit=async e=>{e.preventDefault();if(submitting)return;const why=reason.value.trim();if(!why){error.textContent="Enter a return reason.";return;}submitting=true;save.disabled=cancel.disabled=true;reason.disabled=true;try{await post("/returns",{requestId,saleId:s.requestId,reason:why});dialog.close();render();say("Sale returned.");}catch(e){error.textContent=e.message||"Return failed.";submitting=false;save.disabled=cancel.disabled=reason.disabled=false;}};
    }
    function table(rows,headers,parent=content,sales=null,offset=0){
      if(parent===content&&rows.length>10){const host=el("div");parent.append(host);const draw=p=>{host.replaceChildren();table(rows.slice((p-1)*10,p*10),headers,host,null,(p-1)*10);pager(host,p,rows.length,draw);};draw(1);return;}
      const wrap=el("div");wrap.className="inv-scroll";const t=el("table");t.className="inv-table";const head=el("thead"),tr=el("tr");for(const h of ["S.No.",...headers,...(sales?["Actions"]:[])]){const th=el("th",h);if(h==="S.No.")th.className="inv-serial";tr.append(th);}head.append(tr);t.append(head);const tbody=el("tbody");
      rows.forEach((row,i)=>{const tr=el("tr");[offset+i+1,...row].forEach((v,j)=>{const td=el("td",v??"");td.dataset.label=["S.No.",...headers][j];if(!j)td.className="inv-serial";if(td.dataset.label==="Status")td.classList.add(v==="Low stock"?"inv-accessory-low":"inv-accessory-available");tr.append(td);});if(sales){const s=sales[i],td=el("td");td.dataset.label="Actions";const actionGroup=el("div");actionGroup.className="inv-accessory-row-actions";td.append(actionGroup);
        if(meta.canPrint)actionGroup.append(button("Download invoice PDF",()=>printInvoice(s),"secondary inv-action-pdf"),button("Print invoice",()=>printInvoice(s,true),"secondary inv-action-print"));
        if(s.vehicleDocketId)actionGroup.append(el("span","Included in vehicle docket"));
        if(meta.canCancel&&s.status==="finalized"&&!s.vehicleDocketId)actionGroup.append(button("Return sale",async()=>{returnSale(s);},"secondary inv-action-danger"));tr.append(td);}tbody.append(tr);});t.append(tbody);wrap.append(t);parent.append(wrap);
    }
    return {root,async show(selectedCustomer=null){const token=++seq;customer=selectedCustomer;mode=customer?"Sales":"Stock";page=1;requestId=null;root.hidden=false;content.replaceChildren();say("Loading accessories…");try{await refresh();if(selectedCustomer){const id=selectedCustomer._id||selectedCustomer.id;if(!id)throw Error("Customer record unavailable.");const result=await request("/api/upload-portal/customers/"+encodeURIComponent(id),{cache:"no-store"});if(!result.customer?._id)throw Error("Customer record unavailable.");if(token!==seq||root.hidden)return;customer=result.customer;}if(token===seq&&!root.hidden)render();}catch(e){if(token===seq)say(e.message);}},hide(){++seq;root.hidden=true;customer=null;content.replaceChildren();}};
  }

  // Shared optional accessory picker for customer creation and later purchases.
  function customerPicker({request,branchSelect,host,onChange=()=>{}}){
    const root=el("details");root.className="ndc-customer-accessories";root.append(el("summary","Accessories (Optional)"));
    const note=el("p","Select accessories from the customer's branch. Prices are before GST."),list=el("div"),actions=el("div"),total=el("p"),status=el("p"),add=el("button","+ Add accessory");add.type="button";add.disabled=true;add.className="secondary";actions.append(add);root.append(note,list,actions,total,status);host.append(root);
    const remarksLabel=el("label","Remarks (optional)"),remarks=el("textarea");remarks.maxLength=500;remarks.rows=2;remarks.placeholder="Enter sale remarks";remarksLabel.append(remarks);root.append(remarksLabel);
    let products=[],stock=new Map(),entries=[],generation=0,loaded=false,pending=null,skip=false;
    const branch=()=>branchSelect.value;
    function quote(){
      if(!entries.length)return null;
      if(!loaded)throw Error("Wait for accessory branch stock to load.");
      const sums=new Map();
      for(const r of entries){const code=r.select.value,q=Number(r.qty.value);if(!code||!Number.isSafeInteger(q)||q<1)throw Error("Choose an accessory and valid quantity, or remove the row.");sums.set(code,(sums.get(code)||0)+q);}
      let subtotalPaise=0,taxPaise=0;
      const lines=[...sums].map(([sku,quantity])=>{
        const p=products.find(p=>p.sku===sku);if(!p||quantity>(stock.get(sku)||0))throw Error("Insufficient branch stock for "+sku);
        const netPaise=p.sellingPaise*quantity,tax=Math.round(netPaise*p.gstRate/100);subtotalPaise+=netPaise;taxPaise+=tax;
        return {sku,name:p.name,quantity,unitPaise:p.sellingPaise,gstRate:p.gstRate,netPaise,taxPaise:tax};
      });
      return {lines,subtotalPaise,taxPaise,totalPaise:subtotalPaise+taxPaise,remarks:remarks.value.trim(),rows:lines.map(({sku,quantity})=>({sku,quantity}))};
    }
    function update(){
      for(const r of entries){const p=products.find(p=>p.sku===r.select.value);r.available.textContent=p?"Available: "+(stock.get(p.sku)||0)+" · ₹"+rupees(p.sellingPaise)+" + "+p.gstRate+"% GST":"";}
      try{const q=quote();total.textContent=q?"Taxable ₹"+rupees(q.subtotalPaise)+" · GST ₹"+rupees(q.taxPaise)+" · Total ₹"+rupees(q.totalPaise):"";}catch(e){total.textContent=e.message;}
      onChange();
    }
    async function load(){const token=++generation;loaded=false;add.disabled=true;add.setAttribute("aria-busy","true");status.textContent="Loading branch stock…";try{const meta=await request(API+"/meta",{cache:"no-store"}),id=branch()||meta.branches.find(b=>b.name==="HO")?.id;if(!id)throw Error("Choose a branch.");const available=new Map();let page=1,data;do{data=await request(API+"/register?"+new URLSearchParams({type:"stock",branchId:id,page,limit:100}),{cache:"no-store"});for(const r of data.rows)available.set(r.sku,r.quantity);page++;}while((page-1)*100<data.total);if(token!==generation)return;stock=available;products=meta.products.filter(p=>(stock.get(p.sku)||0)>0);loaded=true;add.disabled=!meta.canSale||!products.length;status.textContent=!meta.canSale?"Accessory sale permission unavailable.":products.length?"":"No available accessories at this branch.";for(const r of entries){const old=r.select.value;r.select.replaceChildren(new Option("Choose accessory",""));for(const p of products)r.select.add(new Option(p.name+" ("+p.sku+")",p.sku));r.select.value=old;}update();}catch(e){if(token===generation)status.textContent=e.message||"Stock unavailable.";}finally{if(token===generation)add.removeAttribute("aria-busy");}}
    function addLine(){const row=el("div");row.className="ndc-customer-accessory-line";const select=el("select"),qty=el("input"),available=el("small"),remove=el("button","Remove");select.setAttribute("aria-label","Accessory");qty.setAttribute("aria-label","Accessory quantity");qty.type="number";qty.min=1;qty.step=1;qty.value=1;remove.type="button";remove.className="secondary";select.add(new Option("Choose accessory",""));for(const p of products)select.add(new Option(p.name+" ("+p.sku+")",p.sku));const entry={select,qty,available};entries.push(entry);select.onchange=qty.oninput=update;remove.onclick=()=>{entries=entries.filter(r=>r!==entry);row.remove();update();};row.append(select,qty,remove,available);list.append(row);update();}
    add.onclick=addLine;root.addEventListener("toggle",()=>{if(root.open&&!loaded&&!pending)void load();});branchSelect.addEventListener("change",()=>{if(!pending){loaded=false;if(root.open||entries.length)void load();}});
    function reset(){++generation;pending=null;skip=false;products=[];stock.clear();entries=[];list.replaceChildren();remarks.value="";total.textContent=status.textContent="";loaded=false;root.open=false;add.disabled=true;add.removeAttribute("aria-busy");for(const b of actions.querySelectorAll("[data-skip]"))b.remove();}
    function read(){if(!entries.length)return null;if(!loaded)throw Error("Wait for accessory branch stock to load.");const sums=new Map();for(const r of entries){const code=r.select.value,q=Number(r.qty.value);if(!code||!Number.isSafeInteger(q)||q<1)throw Error("Choose an accessory and valid quantity, or remove the row.");sums.set(code,(sums.get(code)||0)+q);}for(const [code,q] of sums)if(q>(stock.get(code)||0))throw Error("Insufficient branch stock for "+code);return {requestId:crypto.randomUUID(),remarks:remarks.value.trim(),rows:[...sums].map(([sku,quantity])=>({sku,quantity}))};}
    async function save(customer,selection){if(!selection)return;pending={customer,selection};await retry();}
    async function retry(){if(!pending||skip)return;const {customer,selection}=pending;await request(API+"/sales",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...selection,customerId:String(customer._id),branchId:customer.branchId})});pending=null;}
    return {root,reset,read,quote,save,retry,get pending(){return pending;},allowSkip(fn){if(actions.querySelector("[data-skip]"))return;const b=el("button","Continue without retrying accessories");b.type="button";b.className="secondary";b.dataset.skip="1";b.onclick=()=>{skip=true;fn();};actions.append(b);root.open=true;},clearPending(){pending=null;}};
  }
  function mountCustomer({customer,toolbar,request,downloadBlob}){
    const b=el("button","Add Accessories");b.className="secondary";b.type="button";b.dataset.employeeAction="accessoriesManagement";toolbar.append(b);
    b.onclick=async()=>{if(document.body.classList.contains("ndc-deny-accessoriesManagement"))return;b.disabled=true;const dialog=el("dialog");dialog.className="dialog ndc-customer-accessories-dialog";const head=el("h2","Customer accessories"),close=el("button","Close");close.type="button";close.className="secondary";close.onclick=()=>dialog.close();const body=el("div"),status=el("p");dialog.append(head,el("p","Customer: "+(customer.customerName||customer.name||"—")+" · Mobile: "+(customer.mobileNumber||"—")+" · ID: "+(customer.customerCode||"—")),body,status,close);document.body.append(dialog);dialog.addEventListener("close",()=>{dialog.remove();b.disabled=false;},{once:true});dialog.showModal();
      try{const meta=await request(API+"/meta");const selector=el("select");selector.setAttribute("aria-label","Stock branch");for(const br of meta.branches)selector.add(new Option(br.name,br.id));if(customer.branchId)selector.value=customer.branchId;const pickerHost=el("div");body.append(el("p","Stock branch"),selector,pickerHost);const picker=customerPicker({request,branchSelect:selector,host:pickerHost});picker.root.hidden=!meta.canSale;const save=el("button","Save accessory sale");save.type="button";save.className="primary";save.hidden=!meta.canSale;body.append(save);const sales=el("div");body.append(sales);let pendingSelection=null;
        async function refresh(){sales.replaceChildren();let page=1,data;do{data=await request(API+"/register?"+new URLSearchParams({type:"sale",customerId:String(customer._id),page,limit:100}),{cache:"no-store"});for(const r of data.rows){const row=el("section");row.className="ndc-customer-accessory-record";row.append(el("strong",(r.saleCode||r.invoiceNumber)+" · "+r.status),el("p",r.lines.map(l=>l.name+" × "+l.quantity).join(", ")+" · ₹"+rupees(r.totalPaise)+(r.vehicleDocketId?" · Included in vehicle docket":"")));if(r.remarks)row.append(el("p","Remarks: "+r.remarks));if(meta.canPrint){for(const printing of [false,true]){const action=el("button",printing?"Print invoice":"Download invoice PDF");action.type="button";action.className="secondary";action.onclick=async()=>{let popup;if(printing&&!window.NdcDownload?.printPdf&&!window.NdcDownload?.save)popup=window.open("","_blank");try{const blob=await request(API+"/sales/"+encodeURIComponent(r.requestId)+"/invoice",{},true),name=(r.saleCode||r.invoiceNumber)+".pdf";if(printing&&window.NdcDownload?.printPdf){const data=await new Promise((resolve,reject)=>{const rd=new FileReader();rd.onload=()=>resolve(rd.result);rd.onerror=reject;rd.readAsDataURL(blob);});window.NdcDownload.printPdf(data,name);}else if(popup){const url=URL.createObjectURL(blob);popup.location.href=url;setTimeout(()=>URL.revokeObjectURL(url),300000);}else downloadBlob(blob,name);}catch(e){popup?.close();status.textContent=e.message;}};row.append(action);}}sales.append(row);}page++;}while((page-1)*100<data.total);if(!sales.children.length)sales.append(el("p","No accessory sales yet."));}
        save.onclick=async()=>{save.disabled=true;try{if(!pendingSelection){pendingSelection=picker.read();if(!pendingSelection)throw Error("Select at least one accessory.");}if(picker.pending)await picker.retry();else await picker.save({...customer,branchId:selector.value},pendingSelection);pendingSelection=null;picker.reset();await refresh();status.textContent="Accessory sale saved.";}catch(e){status.textContent=e.message||"Accessory sale failed; retry the same selection."; }finally{save.disabled=false;}};
        await refresh();
      }catch(e){status.textContent=e.message||"Unable to load accessories.";}
    };
  }
  window.NdcAccessories={create,customerPicker,mountCustomer};
})();
