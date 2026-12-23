(() => {
  "use strict";
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  const button=(text,fn,cls="secondary")=>{const b=el("button",text,cls);b.type="button";b.onclick=fn;return b;};
  function create({request,downloadBlob,host}){
    const root=el("section",null,"sale-workspace");root.id="ndcWingsSync";root.hidden=true;host.append(root);
    const tabs=el("nav",null,"sale-actions");tabs.setAttribute("aria-label","Sync providers");
    const wing=button("Wings",()=>{});wing.setAttribute("aria-current","page");tabs.append(wing);
    const subtabs=el("nav",null,"sale-actions");subtabs.setAttribute("aria-label","Wings modules");
    const customerTab=button("Customers",()=>{});customerTab.setAttribute("aria-current","page");subtabs.append(customerTab);
    const status=el("p");status.setAttribute("role","status");const result=el("p");result.setAttribute("role","status");
    const search=el("input");search.type="search";search.placeholder="Customer name, CX ID or chassis";search.setAttribute("aria-label","Search dealership customers");
    const filters=el("div",null,"sale-actions");const selected=new Map();const count=el("strong","0 customers selected");
    const table=el("table",null,"sale-data-table");table.dataset.exportName="Wings customer selection";const head=el("thead"),hr=el("tr"),body=el("tbody");
    const all=el("input");all.type="checkbox";all.setAttribute("aria-label","Select all loaded customers");
    for(const label of ["Select","Customer ID","Customer","Vehicle","Fuel type","Branch"]){const h=el("th",label);h.scope="col";if(label==="Select"){h.replaceChildren(all);h.setAttribute("data-no-export","");}hr.append(h);}
    head.append(hr);table.append(head,body);
    const wrap=el("div",null,"sale-table-wrap");wrap.append(table);
    const pager=el("div",null,"sale-pager");pager.dataset.ndcSourcePager="";
    let page=1,hasMore=false,rows=[],sequence=0,active=false,files=null,busy=false,revision=0;
    const previous=button("Previous",()=>load(page-1)),next=button("Next",()=>load(page+1)),pageLabel=el("span");pager.append(previous,pageLabel,next);
    const inputs={};const mapping=el("div",null,"sale-form-grid");
    for(const [key,label,initial] of [["group","Master group","Customers"],["iceNode","ICE node","ICE VEHICLE CUSTOMER"],["evNode","EV node","EV VEHICLE CUSTOMER"],["country","Country ID","India"]]){
      const l=el("label",label),input=el("input");input.value=initial;input.maxLength=100;input.oninput=clearFiles;l.append(input);mapping.append(l);inputs[key]=input;
    }
    const generate=button("Prepare both CSV files",prepare,"primary");
    const master=button("Download Customer Masters CSV",()=>download(0));
    const address=button("Download Address & Contact CSV",()=>download(1));
    const clear=button("Clear selection",()=>{selected.clear();render();});
    filters.append(search,button("Search",()=>load(1)),clear,count);
    search.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();load(1);}});
    const actions=el("div",null,"sale-actions");actions.append(generate,master,address);
    const instructions=el("p","Import Customer Masters first, close the import session, then import Address and Contact Details To Masters. Verify both in Wings. State mapping, EV node and bulk behavior still need live verification.");
    root.append(el("h2","Sync"),tabs,subtabs,el("h3","Wings customer exports"),instructions,mapping,filters,status,wrap,pager,actions,result);
    function clearFiles(){revision++;files=null;master.disabled=address.disabled=true;result.textContent="";}
    function update(){count.textContent=selected.size+" customers selected";generate.disabled=busy||!selected.size;all.checked=rows.length>0&&rows.every(row=>selected.has(row._id));all.indeterminate=rows.some(row=>selected.has(row._id))&&!all.checked;previous.disabled=busy||page<=1;next.disabled=busy||!hasMore;pageLabel.textContent="Page "+page;}
    function render(){
      clearFiles();body.replaceChildren();
      for(const row of rows){
        const tr=el("tr"),check=el("input");check.type="checkbox";check.checked=selected.has(row._id);check.disabled=!!row.storageUnavailable;check.setAttribute("aria-label","Select "+String(row.customerName||row.customerCode||"customer"));
        check.onchange=()=>{if(check.checked){if(selected.size>=100){check.checked=false;status.textContent="Select up to 100 customers per export.";return;}selected.set(row._id,row);}else selected.delete(row._id);clearFiles();update();};
        const cell=el("td");cell.append(check);tr.append(cell);
        for(const v of [row.customerCode,row.customerName,row.vehicleModel,row.fuelType,row.branchName||row.branchId])tr.append(el("td",v||"—"));
        body.append(tr);
      }
      update();window.NdcTable?.refresh();
    }
    all.onchange=()=>{for(const row of rows){if(row.storageUnavailable)continue;if(all.checked){if(selected.size<100)selected.set(row._id,row);}else selected.delete(row._id);}render();};
    async function load(target){
      if(target<1||!active)return;const seq=++sequence;busy=true;clearFiles();rows=[];render();status.textContent="Loading customers…";
      try{const data=await request("/api/upload-portal/customers?"+new URLSearchParams({q:search.value.trim(),page:String(target)}),{cache:"no-store"});if(seq!==sequence||!active)return;page=target;hasMore=!!data.hasMore;rows=data.customers||[];status.textContent=rows.length?"":"No customers found.";render();}
      catch(error){if(seq===sequence&&active)status.textContent=error.message;}
      finally{if(seq===sequence){busy=false;update();}}
    }
    async function prepare(){
      if(!active||busy||!selected.size)return;const seq=++sequence;busy=true;clearFiles();const expectedRevision=revision;update();result.textContent="Preparing files on NDC Server…";
      try{
        const data=await request("/api/upload-portal/sync/wings/customers",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({customerIds:[...selected.keys()],mapping:Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.value]))}),cache:"no-store"});
        if(!active||seq!==sequence||revision!==expectedRevision)return;files=data.files;master.disabled=address.disabled=false;
        result.textContent=data.count+" customer(s) prepared. "+(data.warnings.length?data.warnings.length+" record(s) have blank address/contact columns. Review Wings validation; missing data is not fabricated. ":"")+"Download both files. Export does not confirm import.";
      }catch(error){if(active&&seq===sequence)result.textContent=error.message;}
      finally{if(seq===sequence){busy=false;update();}}
    }
    function download(index){if(!active||!files?.[index])return;const f=files[index];downloadBlob(new Blob([f.content],{type:"text/csv;charset=utf-8"}),f.filename);}
    function hide(){active=false;sequence++;busy=false;root.hidden=true;selected.clear();rows=[];clearFiles();body.replaceChildren();}
    return {root,show:async()=>{active=true;root.hidden=false;await load(1);},hide,dispose:()=>{hide();root.remove();}};
  }
  window.NdcWingsSync={create};
})();
