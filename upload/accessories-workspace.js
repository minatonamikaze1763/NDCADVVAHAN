"use strict";
(() => {
  const API="/api/upload-portal/accessories";
  const el=(tag,text)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;return e;};
  const csvCell=v=>'"'+String(v??"").replace(/"/g,'""')+'"';
  const rupees=v=>(Number(v||0)/100).toFixed(2);
  function create({request,parseCsv}) {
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
        const filename=s.invoiceNumber+".pdf";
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
      const read=build(grid,f),save=el("button",({"/products":"Save accessory","/grn":"Save GRN","/transfers":"Transfer stock","/sales":"Finalize sale"})[path]||"Save");save.className="primary";save.type="submit";f.append(save);
      f.onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;save.disabled=true;try{
        const data=await read();if(action){requestId ||= crypto.randomUUID();data.requestId=requestId;}
        await post(path,data);requestId=null;await refresh();render();say("Saved successfully.");
      }catch(e){say(e.message||"Unable to save.");}finally{busy=false;save.disabled=false;}};
    }
    function pricePaise(value){const raw=String(value??"").trim();if(!raw)return undefined;if(!/^\d+(?:\.\d{1,2})?$/.test(raw))throw Error("Enter a non-negative price with up to two decimal places.");const n=Math.round(Number(raw)*100);if(!Number.isSafeInteger(n)||n>10000000)throw Error("Price exceeds the permitted range.");return n;}
    function lines(parent,prices=false){
      const box=el("div");box.className="inv-accessory-lines";parent.append(box);const entries=[];
      function add(){const row=el("div");row.className="inv-accessory-line";const sku=field(row,"Accessory","sku","text",productOptions()),qty=field(row,"Quantity","quantity","number");qty.min=1;qty.value=1;qty.required=true;sku.required=true;const item={sku,qty};if(prices){row.classList.add("inv-accessory-line-priced");for(const [key,label] of [["purchase","Purchase price (₹)"],["selling","Selling price before GST (₹)"]]){const input=field(row,label,key,"number");input.min=0;input.step="0.01";input.placeholder="Use master price";item[key]=input;}}entries.push(item);row.append(button("Remove",()=>{if(entries.length>1){entries.splice(entries.indexOf(item),1);row.remove();}},"secondary inv-action-danger"));box.append(row);}
      add();parent.append(button("+ Add accessory",add,"secondary inv-action-add"));return ()=>entries.map(r=>({sku:r.sku.value,quantity:Number(r.qty.value),...(prices?{purchasePaise:pricePaise(r.purchase.value),sellingPaise:pricePaise(r.selling.value)}:{})}));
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
      if(mode==="Sales"&&meta.canSale)form("Accessory sale",true,"/sales",(g,f)=>{const b=field(g,"Stock branch","branchId","text",branchOptions()),id=field(g,"Linked customer ID (optional)","customerId"),n=field(g,"Customer name","customerName"),m=field(g,"Mobile","customerMobile");if(customer){id.value=customer.id||customer._id||"";n.value=customer.customerName||"";}const read=lines(f);return ()=>({branchId:b.value,customerId:id.value,customerName:n.value,customerMobile:m.value,rows:read()});});
      const filters=el("div");filters.className="inv-fields inv-accessory-filters";content.append(filters);
      const types=[["stock","Stock register"],["grn","GRN register"],["transfer","Transfer register"],["sale","Sales register"],["movements","Movement register"],["return","Returns register"]];
      const defaultType={Stock:"stock",GRN:"grn",Transfers:"transfer",Sales:"sale"}[mode]||"stock";
      const type=field(filters,"Register","type","text",types);type.value=defaultType;
      const branch=field(filters,"Branch","branchId","text",[["","All branches"],...branchOptions()]),from=field(filters,"From date","from","date"),to=field(filters,"To date","to","date");
      const customerId=field(filters,"Customer ID","customerId");if(customer&&mode==="Sales")customerId.value=customer.id||customer._id||"";
      const actions=el("div");actions.className="inv-accessory-actions";content.append(actions);const output=el("div");output.className="inv-accessory-register";content.append(output);
      function query(p,limit=10){return new URLSearchParams({type:type.value,branchId:branch.value,from:from.value,to:to.value,customerId:customerId.value,page:p,limit});}
      const labels=["Date","Reference","Branch","Destination","Customer","SKU / items","Quantity","Status / reason","Total ₹"];
      function values(r){return [r.createdAt?new Date(r.createdAt).toLocaleString("en-IN"):"",r.invoiceNumber||r.reference||r.requestId||"",branchName(r.branchId),branchName(r.toBranchId),r.customerName||r.customerId||"",r.lines?.map(l=>l.sku+" × "+l.quantity).join("; ")||r.sku,r.delta??r.quantity??r.lines?.reduce((s,l)=>s+l.quantity,0),r.status||r.reason||r.type||"",r.totalPaise==null?"":rupees(r.totalPaise)];}
      const stockLabels=["SKU","Name","Branch","Quantity","Minimum","Status"];
      const stockValues=r=>[r.sku,r.name,branchName(r.branchId),r.quantity,r.minimum,r.lowStock?"Low stock":"Available"];
      let loading=0;
      async function load(){const current=++loading;try{const data=await request(API+"/register?"+query(page),{cache:"no-store"});if(token!==seq||current!==loading)return;output.replaceChildren();
        const stock=type.value==="stock",headers=stock?stockLabels:labels,rows=data.rows.map(stock?stockValues:values);
        table(rows,headers,output,type.value==="sale"?data.rows:null);
        const bar=el("div");bar.className="inv-pager";const prev=button("Previous",()=>{page--;load();}),next=button("Next",()=>{page++;load();});prev.disabled=page===1;next.disabled=page*10>=data.total;bar.append(prev,el("span","Page "+page+" · "+data.total+" records"),next);output.append(bar);
      }catch(e){say(e.message);}}
      for(const f of [type,branch,from,to,customerId])f.onchange=()=>{page=1;load();};
      actions.append(button("Refresh",()=>{page=1;load();}));
      if(meta.canExport)actions.append(button("Export CSV",async()=>{try{const header=type.value==="stock"?stockLabels:labels,mapper=type.value==="stock"?stockValues:values;const out=[header.map(csvCell).join(",")];let p=1,total;do{const data=await request(API+"/register?"+query(p,100)+"&export=1");total=data.total;for(const r of data.rows)out.push(mapper(r).map(v=>csvCell(typeof v==="string"&&/^[=+@-]/.test(v)?"'"+v:v)).join(","));p++;}while((p-1)*100<total);download(out.join("\r\n"),"accessories-"+type.value+".csv");}catch(e){say(e.message);}},"secondary inv-action-csv"));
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
    function table(rows,headers,parent=content,sales=null){
      const wrap=el("div");wrap.className="inv-scroll";const t=el("table");t.className="inv-table";const head=el("thead"),tr=el("tr");for(const h of ["S.No.",...headers,...(sales?["Actions"]:[])])tr.append(el("th",h));head.append(tr);t.append(head);const tbody=el("tbody");
      rows.forEach((row,i)=>{const tr=el("tr");[i+1,...row].forEach((v,j)=>{const td=el("td",v??"");td.dataset.label=["S.No.",...headers][j];if(td.dataset.label==="Status")td.classList.add(v==="Low stock"?"inv-accessory-low":"inv-accessory-available");tr.append(td);});if(sales){const s=sales[i],td=el("td");td.dataset.label="Actions";const actionGroup=el("div");actionGroup.className="inv-accessory-row-actions";td.append(actionGroup);
        if(meta.canPrint)actionGroup.append(button("Download invoice PDF",()=>printInvoice(s),"secondary inv-action-pdf"),button("Print invoice",()=>printInvoice(s,true),"secondary inv-action-print"));
        if(meta.canCancel&&s.status==="finalized")actionGroup.append(button("Return sale",async()=>{const reason=prompt("Return reason");if(!reason)return;try{await post("/returns",{requestId:crypto.randomUUID(),saleId:s.requestId,reason});render();say("Sale returned.");}catch(e){say(e.message);}},"secondary inv-action-danger"));tr.append(td);}tbody.append(tr);});t.append(tbody);wrap.append(t);parent.append(wrap);
    }
    return {root,async show(selectedCustomer=null){const token=++seq;customer=selectedCustomer;mode=customer?"Sales":"Stock";page=1;requestId=null;root.hidden=false;content.replaceChildren();say("Loading accessories…");try{await refresh();if(token===seq&&!root.hidden)render();}catch(e){if(token===seq)say(e.message);}},hide(){++seq;root.hidden=true;customer=null;content.replaceChildren();}};
  }
  window.NdcAccessories={create};
})();
