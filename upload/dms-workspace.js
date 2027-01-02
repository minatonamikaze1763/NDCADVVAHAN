(() => {
  "use strict";
  // Temporary global ERP UI kill switch. Keep DMS implementation and API data intact.
  // Set true only when the DMS workspace is ready to be re-enabled.
  const DMS_WORKSPACE_ENABLED=false;
  const BASE="/api/upload-portal/dms";
  const leadership=p=>["gm","general manager","md","managing director"].includes(String(p?.profession||"").trim().toLowerCase().replace(/\s+/g," "));
  const visible=p=>DMS_WORKSPACE_ENABLED&&!!p?.isSubUser&&!p.workspace?.limited&&(leadership(p)||["sales executive","accountant","accounts manager","cashier"].includes(String(p.profession||"").trim().toLowerCase().replace(/\s+/g," ")))&&(String(p.profession||"").trim().toLowerCase()!=="sales executive"||p.permissions?.createCustomers!==false);
  const date=value=>value?new Date(value).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"}):"—";
  async function render({root,request,el,button,field,input,select,table,isActive}){
    if(!DMS_WORKSPACE_ENABLED)throw Error("DMS workspace is temporarily unavailable.");
    const api=(path,method="GET",body)=>request(BASE+path,{method,cache:"no-store",...(body===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
    const data=await api("/overview");
    if(!isActive())return;
    const tabs=el("div",null,"sale-actions sale-section-tabs"),content=el("section",null,"sale-filter-panel");
    const status=el("p","TVS Advantage DMS · Not connected. Live invoice generation is disabled pending portal verification.");
    root.append(status,tabs,content);
    let current="Overview",version=0;
    const active=ticket=>isActive()&&ticket===version;
    function tabButtons(){
      tabs.replaceChildren(...["Overview","Connections","Invoice queue","Vehicle mappings","Customer mappings","Documents","Reconciliation","Logs"].map(name=>{
        const b=button(name,()=>show(name));b.classList.add("sale-filter-tab");b.classList.toggle("sale-selected",name===current);b.setAttribute("aria-pressed",String(name===current));return b;
      }));
    }
    function pager(result,load){
      const box=el("div",null,"sale-actions sale-pager"),prev=button("Previous",()=>load(result.page-1)),next=button("Next",()=>load(result.page+1));
      prev.disabled=result.page===0;next.disabled=(result.page+1)*50>=result.total;
      box.append(prev,el("span","Page "+(result.page+1)+" · "+result.total+" records"),next);return box;
    }
    function paged(host,result,headers,rows,load){
      host.dataset.ndcRowOffset=String(result.page*50);
      host.replaceChildren(table(headers,rows),pager(result,load));
      if(!rows.length)host.append(el("p","No matching records."));
      window.NdcTable?.refresh();
    }
    async function show(name){
      if(!isActive())return;
      current=name;const ticket=++version;tabButtons();content.replaceChildren(el("p","Loading…"));
      try{
        if(name==="Overview"){
          const overview=await api("/overview");if(!active(ticket))return;
          const cards=el("div",null,"sale-totals");
          for(const [label,value] of [["Pending invoices",overview.counts.queued],["Manually reconciled",overview.counts.reconciled],["Total requests",overview.counts.total]]){
            const card=el("div");card.append(el("span",label),el("strong",String(value)));cards.append(card);
          }
          content.replaceChildren(el("h2","TVS Advantage DMS"),el("p",overview.enabled?"Local invoice preparation enabled.":"Local invoice preparation disabled."),cards,button("View invoice queue",()=>show("Invoice queue")));
        }else if(name==="Connections"){
          const overview=await api("/overview");if(!active(ticket))return;
          content.replaceChildren(el("h2","TVS connection"),el("p","External connection: not connected. No DMS credentials or OTPs are collected."),el("p","Configure local preparation only; this does not authenticate with TVS."));
          const code=input("text",overview.dealerCode),enabled=input("checkbox");enabled.checked=overview.enabled;code.maxLength=50;
          code.disabled=enabled.disabled=!overview.canManage;
          content.append(field("TVS dealer code",code),field("Enable local invoice preparation",enabled));
          if(overview.canManage)content.append(button("Save settings",async()=>{await api("/connection","PUT",{dealerCode:code.value,enabled:enabled.checked});await show(name);}));
          const portal=el("a","Open official TVS Advantage portal");portal.href=overview.portal;portal.target="_blank";portal.rel="noopener noreferrer";content.append(portal);
        }else if(name==="Vehicle mappings"||name==="Customer mappings"){
          const kind=name==="Vehicle mappings"?"vehicle":"customer";
          const result=await api("/mappings");if(!active(ticket))return;
          content.replaceChildren(el("h2",name),el("p","Local mapping references only; portal field bindings are not verified."));
          if(data.canManage){
            const form=el("div",null,"sale-editor"),target=input(),source=kind==="customer"?select(["customerName","mobileNumber","email","houseNumber","villageTown","districtName","stateName","pincode"].map(x=>[x,x])):input(),type=select([["model","Model"],["variant","Variant"],["colour","Colour"]]);
            if(kind==="vehicle")form.append(field("Vehicle field",type));
            form.append(field(kind==="vehicle"?"ERP value":"ERP field",source),field(kind==="vehicle"?"TVS value":"TVS field label",target),button("Save mapping",async()=>{
              await api("/mappings","PUT",{kind,source:source.value,target:target.value,...(kind==="vehicle"?{field:type.value}:{})});await show(name);
            }));content.append(form);
          }
          const rows=result.rows.filter(r=>r.kind===kind);
          content.append(table(["ERP field / value","DMS field / value","Updated","Updated by"],rows.map(r=>[(r.field?r.field+": ":"")+r.source,r.target,date(r.updatedAt),r.updatedBy])));
        }else if(name==="Invoice queue"){
          const recent=await api("/overview");if(!active(ticket))return;
          const eligible=el("div"),queued=el("div");
          content.replaceChildren(el("h2","Invoice queue"),el("p","Only completed TVS sales with valid vehicle identity can be queued. Requests do not generate invoices in TVS."),el("h3","Eligible sales"),eligible,el("h3","Prepared requests"),queued);
          async function loadEligible(page=0){
            const result=await api("/eligible?"+new URLSearchParams({page:String(page)}));if(!active(ticket))return;
            paged(eligible,result,["Customer ID","Customer","Branch","Chassis","Engine","Model","Sold on","Action"],result.rows.map(r=>[r.customerCode,r.customer.customerName,r.customer.branch,r.customer.chassisNumber,r.customer.engineNumber,r.customer.vehicleModel,date(r.closedAt),r.queued?"Already queued":recent.enabled&&recent.canQueue?button("Queue invoice",async()=>{await api("/queue","POST",{docketId:r._id});await show(name);}):"Unavailable"]),loadEligible);
          }
          async function loadQueue(page=0){
            const result=await api("/queue?"+new URLSearchParams({page:String(page)}));if(!active(ticket))return;
            paged(queued,result,["Customer ID","Branch","Chassis","Engine","Model / variant","Status","Created","Created by"],result.rows.map(r=>[r.customerCode,r.branch,r.chassis,r.engine,[r.model,r.variant].filter(Boolean).join(" / "),r.status==="queued"?"Pending external invoice":"Manually reconciled",date(r.createdAt),r.createdBy]),loadQueue);
          }
          await Promise.all([loadEligible(),loadQueue()]);
        }else if(name==="Documents"||name==="Reconciliation"){
          const reconciliation=name==="Reconciliation";
          const host=el("div");
          content.replaceChildren(el("h2",name),el("p",reconciliation?"Generate the invoice independently in the authorized TVS portal, upload its PDF under the customer's Dealer Invoice document, then record the external invoice number here.":"View reconciled invoice PDFs already stored in the ERP customer documents."),host);
          async function load(page=0){
            const result=await api("/queue?"+new URLSearchParams({page:String(page),status:reconciliation?"queued":"reconciled"}));if(!active(ticket))return;
            const rows=result.rows.map(r=>{
              let action="View only";
              if(reconciliation&&data.canReconcile){
                const controls=el("div",null,"sale-actions"),number=input();number.placeholder="External invoice number";number.setAttribute("aria-label","External invoice number");number.maxLength=80;
                controls.append(number,button("Reconcile",async()=>{if(!number.value.trim())throw Error("Enter the external invoice number.");if(!window.confirm("Confirm that the uploaded PDF and external invoice number belong to this vehicle?"))return;await api("/queue/"+r._id+"/reconcile","POST",{invoiceNumber:number.value});await show(name);}));action=controls;
              }else if(!reconciliation){
                action=button("Download PDF",async()=>{
                  const doc=await api("/queue/"+r._id+"/document");
                  const blob=await request("/api/upload-portal/customers/"+encodeURIComponent(doc.customerId)+"/documents/dealer-invoice",{cache:"no-store"},true);
                  if(!isActive())return;
                  const url=URL.createObjectURL(blob),a=el("a");a.href=url;a.download="TVS-"+doc.invoiceNumber.replace(/[^A-Za-z0-9_-]/g,"_")+".pdf";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
                });
              }
              return [r.customerCode,r.branch,r.chassis,r.engine,r.invoiceNumber||"—",date(r.reconciledAt||r.createdAt),action];
            });
            paged(host,result,["Customer ID","Branch","Chassis","Engine","External invoice","Updated","Action"],rows,load);
          }
          await load();
        }else if(name==="Logs"){
          const host=el("div");content.replaceChildren(el("h2","Integration logs"),host);
          async function load(page=0){
            const result=await api("/logs?page="+page);if(!active(ticket))return;
            paged(host,result,["Date (IST)","Action","Reference","Branch","Employee"],result.rows.map(r=>[date(r.at),r.action.replaceAll("_"," "),r.reference,r.branch||"Dealership",r.by]),load);
          }
          await load();
        }
      }catch(error){if(active(ticket))content.replaceChildren(el("p",error.message),button("Retry",()=>show(name)));}
    }
    await show(current);
  }
  window.NdcDmsWorkspace={visible,render};
})();
