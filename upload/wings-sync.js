(() => {
  "use strict";
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  const paths={
    sync:'<path d="M20 7h-7V0M20 7a9 9 0 0 0-15-2M4 17h7v7M4 17a9 9 0 0 0 15 2"/>',
    wings:'<path d="M2 5l10 4 10-4-4 8-6 6-6-6zM12 9v10M6 13l6-4 6 4"/>',
    users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-4M16 4a4 4 0 0 1 0 8"/><circle cx="9" cy="8" r="4"/>',
    settings:'<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2" fill="currentColor"/><circle cx="16" cy="12" r="2" fill="currentColor"/><circle cx="10" cy="18" r="2" fill="currentColor"/>',
    search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
    clear:'<path d="m6 6 12 12M18 6 6 18"/>',
    file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8"/>',
    download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
    left:'<path d="m15 18-6-6 6-6"/>',right:'<path d="m9 18 6-6-6-6"/>',
    info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7h.01"/>'
  };
  const icon=(name)=>{const i=el("span",null,"wings-icon");i.setAttribute("aria-hidden","true");i.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+paths[name]+'</svg>';return i;};
  const button=(text,fn,cls="secondary",glyph)=>{const b=el("button",null,cls);b.type="button";b.onclick=fn;if(glyph)b.append(icon(glyph));b.append(el("span",text));return b;};
  const heading=(tag,text,glyph)=>{const h=el(tag,null,"wings-heading");h.append(icon(glyph),el("span",text));return h;};
  function create({request,downloadBlob,host}){
    const root=el("section",null,"sale-workspace");root.id="ndcWingsSync";root.hidden=true;host.append(root);
    const tabs=el("nav",null,"wings-navigation");tabs.setAttribute("aria-label","Sync navigation");
    const wing=el("span",null,"wings-provider");wing.append(icon("wings"),el("span","Wings"));const customerTab=el("span",null,"wings-current");customerTab.setAttribute("aria-current","page");customerTab.append(icon("users"),el("span","Customers"));tabs.append(wing,icon("right"),customerTab);
    const status=el("p",null,"wings-status");status.setAttribute("role","status");const result=el("p",null,"wings-result");result.setAttribute("role","status");
    const search=el("input");search.type="search";search.placeholder="Customer name, CX ID or chassis";search.setAttribute("aria-label","Search dealership customers");
    const filters=el("div",null,"wings-filters");const selected=new Map();const count=el("strong","0 customers selected","wings-count");
    const table=el("table",null,"sale-data-table");table.dataset.exportName="Wings customer selection";table.setAttribute("data-ndc-remote-controls","");table.setAttribute("data-ndc-date-filters","off");const head=el("thead"),hr=el("tr"),body=el("tbody");
    const all=el("input");all.type="checkbox";all.setAttribute("aria-label","Select all loaded customers");
    const columns=[["Customer ID","customerCode"],["Customer","customerName"],["Branch","branchName"],["Mobile","mobileNumber"],["Alternate mobile","alternateMobileNumber"],["Email","email"],["Customer purpose","customerPurpose"],["Care of","careOfName"],["Relationship","relationshipType"],["Ownership type","ownershipType"],["Owner category","ownerCategory"],["House number","houseNumber"],["Building","buildingName"],["Street","street"],["Locality","locality"],["Colony","colony"],["Landmark","landmark"],["Village / town","villageTown"],["Taluka","talukaName"],["District","districtName"],["District code","districtCode"],["Post office","postOffice"],["State","stateName"],["PIN code","pincode"],["Manufacturer","manufacturer"],["Vehicle model","vehicleModel"],["Variant","variant"],["Colour","vehicleColor"],["Fuel type","fuelType"],["Chassis number","chassisNumber"],["Engine number","engineNumber"],["Registration number","registrationNumber"],["Application number","applicationNumber"],["Manufactured","manufacturingMonthYear"],["HSN code","hsnCode"],["Invoice number","invoiceNumber"],["Invoice date","invoiceDate"],["Sale date","saleDate"],["Payment mode","paymentMode"],["Financier","financerName"],["Created date","createdAt"],["Updated date","updatedAt"]];
    for(const label of ["Select",...columns.map(([label])=>label)]){const h=el("th",label);h.scope="col";if(label==="Select"){h.replaceChildren(all);h.setAttribute("data-no-export","");}hr.append(h);}
    head.append(hr);table.append(head,body);
    const wrap=el("div",null,"sale-table-wrap");wrap.append(table);
    const pager=el("div",null,"sale-pager");pager.dataset.ndcSourcePager="";
    let page=1,total=0,totalPages=1,hasMore=false,rows=[],sequence=0,active=false,files=null,busy=false,revision=0,mappingReady=false,offset=0,criteria={q:"",from:"",to:"",rows:"10"};
    const previous=button("Previous",()=>load(page-1),"secondary","left"),next=button("Next",()=>load(page+1),"secondary","right"),pageLabel=el("span");pager.append(previous,pageLabel,next);
    const inputs={};const mapping=el("div",null,"wings-mapping-grid");
    for(const [key,label] of [["group","Master group"],["iceNode","ICE node"],["evNode","EV node"],["country","Country ID"]]){
      const l=el("label",label),input=el("input");input.readOnly=true;input.setAttribute("aria-readonly","true");input.placeholder="Loading…";l.append(input);mapping.append(l);inputs[key]=input;
    }
    function applyMapping(values){
      for(const key of Object.keys(inputs))if(typeof values?.[key]!=="string"||!values[key].trim())throw Error("Wings settings are unavailable. Reload and try again.");
      for(const [key,input] of Object.entries(inputs))input.value=values[key];
      mappingReady=true;
    }
    const generate=button("Prepare both CSV files",prepare,"primary","file");
    const master=button("Customer Masters CSV",()=>download(0),"secondary","download");
    const address=button("Address & Contact CSV",()=>download(1),"secondary","download");
    const clear=button("Clear selection",()=>{selected.clear();render();},"secondary","clear");
    const from=el("input"),to=el("input"),size=el("select");from.type=to.type="date";size.setAttribute("aria-label","Rows per page");
    for(const value of ["10","25","50","100","All"]){const option=el("option",value);option.value=value;size.append(option);}size.value="10";
    const field=(label,control)=>{const l=el("label",label,"wings-filter-field");l.append(control);return l;};
    const apply=()=>{if((from.value&&!to.value)||(!from.value&&to.value)||from.value>to.value){status.textContent="Choose a valid From and To date range.";return;}criteria={q:search.value.trim(),from:from.value,to:to.value,rows:size.value};load(1);};
    const reset=button("Reset search",()=>{search.value=from.value=to.value="";size.value="10";apply();},"secondary","clear");
    const searchGroup=el("div",null,"wings-search-group");searchGroup.append(search,button("Search",apply,"secondary","search"));filters.append(searchGroup,field("From date",from),field("To date",to),field("Rows per page",size),reset,clear);
    size.onchange=apply;
    search.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();apply();}});
    const hero=el("header",null,"wings-hero");const intro=el("div");intro.append(heading("h2","Wings customer sync","sync"),el("p","Select dealership customers and prepare Wings-compatible import files."));hero.append(intro,tabs);
    const config=el("section",null,"wings-panel wings-config");config.append(heading("h3","Import configuration","settings"),el("p","Read-only dealership settings. GM/MD or the dealership administrator can edit these in Settings → Wings Sync."),mapping);
    const exportPanel=el("section",null,"wings-panel wings-export");const exportHeading=el("div",null,"wings-section-title");exportHeading.append(heading("h3","Export customers","file"),count);
    const actions=el("div",null,"wings-export-actions");actions.append(generate,master,address);exportPanel.append(exportHeading,actions,result);
    const instructions=el("div",null,"wings-instructions");instructions.append(icon("info"),el("p","Import Customer Masters first. Close the import session, then import Address & Contact Details. Verify both in Wings; State mapping, EV node and bulk imports still need live verification."));
    const listing=el("section",null,"wings-panel wings-list");listing.append(heading("h3","Dealership customers","users"),filters,status,wrap,pager);
    root.append(hero,config,exportPanel,instructions,listing);
    function clearFiles(){revision++;files=null;master.disabled=address.disabled=true;result.textContent="";}
    function update(){count.textContent=selected.size+" customers selected";generate.disabled=busy||!mappingReady||!selected.size;all.checked=rows.length>0&&rows.every(row=>selected.has(row._id));all.indeterminate=rows.some(row=>selected.has(row._id))&&!all.checked;previous.disabled=busy||page<=1;next.disabled=busy||!hasMore;pageLabel.textContent=(rows.length?offset+1:0)+"–"+(offset+rows.length)+" of "+total+" · Page "+page+" / "+totalPages;}
    function render(){
      clearFiles();body.replaceChildren();
      for(const row of rows){
        const tr=el("tr"),check=el("input");check.type="checkbox";check.checked=selected.has(row._id);check.disabled=!!row.storageUnavailable;check.setAttribute("aria-label","Select "+String(row.customerName||row.customerCode||"customer"));
        check.onchange=()=>{if(check.checked){if(selected.size>=100){check.checked=false;status.textContent="Select up to 100 customers per export.";return;}selected.set(row._id,row);}else selected.delete(row._id);clearFiles();update();};
        const cell=el("td");cell.append(check);tr.append(cell);
        for(const [,key] of columns){
          let v=row[key];
          if(key==="branchName"){v=typeof v==="string"&&v.trim()&&!/^[a-f0-9]{24}$/i.test(v.trim())?v:"Unresolved branch";}
          if(["createdAt","updatedAt"].includes(key)&&v){const date=new Date(v);v=Number.isFinite(date.getTime())?date.toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata"}):"";}
          const td=el("td",v==null||v===""?"—":String(v));
          if(key==="customerCode")td.className="wings-customer-id";
          if(key==="branchName")td.className="wings-branch";
          if(v!=null&&v!=="")td.title=String(v);
          tr.append(td);
        }
        body.append(tr);
      }
      update();window.NdcTable?.refresh();
    }
    all.onchange=()=>{for(const row of rows){if(row.storageUnavailable)continue;if(all.checked){if(selected.size<100)selected.set(row._id,row);}else selected.delete(row._id);}render();};
    async function load(target){
      if(target<1||!active)return;const seq=++sequence;busy=true;mappingReady=false;clearFiles();update();status.textContent="Loading customers and Wings settings…";
      try{const [data,settings]=await Promise.all([request("/api/upload-portal/customers?"+new URLSearchParams({...criteria,view:"wings",page:String(target)}),{cache:"no-store"}),request("/api/upload-portal/sync/wings/settings",{cache:"no-store"})]);if(seq!==sequence||!active)return;if(!Number.isInteger(data.totalPages)||!Number.isInteger(data.total))throw Error("Customer pagination is unavailable. Update NDC Server and retry.");applyMapping(settings.mapping);page=data.page;total=data.total;totalPages=data.totalPages;offset=data.offset;table.dataset.ndcRowOffset=String(offset);hasMore=!!data.hasMore;rows=data.customers||[];window.NdcTable?.resetLocal?.(table);status.textContent=rows.length?"":"No customers found.";render();}
      catch(error){if(seq===sequence&&active){status.textContent=error.message;rows=[];page=1;total=offset=0;totalPages=1;hasMore=false;table.dataset.ndcRowOffset="0";render();}}
      finally{if(seq===sequence){busy=false;update();}}
    }
    async function prepare(){
      if(!active||busy||!mappingReady||!selected.size)return;const seq=++sequence;busy=true;clearFiles();const expectedRevision=revision;update();result.textContent="Preparing files on NDC Server…";
      try{
        const data=await request("/api/upload-portal/sync/wings/customers",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({customerIds:[...selected.keys()]}),cache:"no-store"});
        if(!active||seq!==sequence||revision!==expectedRevision)return;applyMapping(data.mapping);files=data.files;master.disabled=address.disabled=false;
        result.textContent=data.count+" customer(s) prepared. "+(data.warnings.length?data.warnings.length+" record(s) have blank address/contact columns. Review Wings validation; missing data is not fabricated. ":"")+"Download both files. Export does not confirm import.";
      }catch(error){if(active&&seq===sequence)result.textContent=error.message;}
      finally{if(seq===sequence){busy=false;update();}}
    }
    function download(index){if(!active||!files?.[index])return;const f=files[index];downloadBlob(new Blob([f.content],{type:"text/csv;charset=utf-8"}),f.filename);}
    function hide(){active=false;sequence++;busy=false;mappingReady=false;root.hidden=true;selected.clear();rows=[];page=1;total=offset=0;totalPages=1;hasMore=false;clearFiles();body.replaceChildren();}
    return {root,show:async()=>{active=true;root.hidden=false;await load(1);},hide,dispose:()=>{hide();root.remove();}};
  }
  window.NdcWingsSync={create};
})();
