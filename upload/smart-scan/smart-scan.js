import {extractDocuments,cancel as cancelOCR,releaseWorker} from "./ocr-engine.js";
import {mergeDocuments} from "./confidence-engine.js";
import {mapFields} from "./form-mapper.js";
import {attachDocuments} from "./document-attachment.js";

const TYPES={aadhaar:"Aadhaar",pan:"PAN Card",salecard:"Sale Card"};
const ACCEPT=".jpg,.jpeg,.png,.webp,.pdf,application/pdf,image/jpeg,image/png,image/webp";
const state={host:null,mode:"combined",conflictChoices:{},files:{combinedAadhaar:null,aadhaarFront:null,aadhaarBack:null,pan:null,salecard:null,secondary:null},urls:new Set(),running:false,sequence:0,results:[],conflicts:{},pendingCustomerId:null,attachmentsComplete:false,bridge:null,visible:false,populated:0,reviewAccepted:false};
const escape=s=>String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const iconPaths={
  file:"<path d='M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z'/><path d='M14 2v6h6M12 12v6m-3-3h6'/>",
  camera:"<path d='M14 4h-4l-2 3H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z'/><circle cx='12' cy='13' r='3'/>",
  preview:"<path d='M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z'/><circle cx='12' cy='12' r='2.5'/>",
  scan:"<path d='M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M7 12h10'/><path d='m14 9 3 3-3 3'/>",
  remove:"<path d='M3 6h18M8 6V4h8v2m3 0-.8 14H5.8L5 6m4 4v6m6-6v6'/>",
  review:"<path d='m5 12 4 4L19 6'/>",
  cancel:"<path d='m6 6 12 12M18 6 6 18'/>",
  retry:"<path d='M20 7v5h-5M4 17v-5h5'/><path d='M5.5 9A7 7 0 0 1 18 6l2 1M4 17l2 1a7 7 0 0 0 12.5-3'/>"
};
function icon(name){return "<svg class=\"ndc-ss-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\">"+(iconPaths[name]||"")+"</svg>";}
function revoke(url){if(url){URL.revokeObjectURL(url);state.urls.delete(url);}}
function clearFiles(){for(const file of Object.values(state.files))if(file?.previewUrl)revoke(file.previewUrl);state.files={combinedAadhaar:null,aadhaarFront:null,aadhaarBack:null,pan:null,salecard:null,secondary:null};state.results=[];state.fields={};state.conflicts={};state.conflictChoices={};state.populatedFields=[];state.mode="combined";state.pendingCustomerId=null;state.attachmentsComplete=false;state.populated=0;state.reviewAccepted=false;}
function fileItem(slot,label,kind){
  return `<article class="ndc-ss-file ndc-ss-file--${kind}" data-slot="${slot}"><div class="ndc-ss-file-heading"><strong>${escape(label)}</strong><span class="ndc-ss-optional">Optional</span></div><div class="ndc-ss-file-meta"><small class="ndc-ss-file-name" data-name title="No file selected">No file selected</small><span class="ndc-ss-status" data-status role="status"></span></div><input data-file type="file" accept="${ACCEPT}" hidden><div class="ndc-ss-actions ndc-ss-file-actions"><button type="button" class="secondary" data-select>${icon("file")}<span>Choose file</span></button><button type="button" class="secondary" data-camera>${icon("camera")}<span>Camera</span></button>${slot==="combinedAadhaar"?`<button type="button" class="secondary" data-two-photos>${icon("camera")}<span>Take 2 Photos</span></button>`:""}<button type="button" class="secondary" data-preview hidden>${icon("preview")}<span>Preview</span></button><button type="button" class="secondary" data-extract hidden>${icon("scan")}<span>Extract</span></button><button type="button" class="danger" data-remove hidden aria-label="Remove document" title="Remove document">${icon("remove")}<span>Remove</span></button></div></article>`;
}
function render(host){
  const combined=state.mode==="combined";
  const aadhaarMode=`<fieldset class="ndc-ss-mode"><legend>Aadhaar files</legend>
    <label><input type="radio" name="ndcSmartScanMode" value="combined" ${combined?"checked":""}><span>Combined Front &amp; Back</span></label>
    <label><input type="radio" name="ndcSmartScanMode" value="separate" ${combined?"":"checked"}><span>Separate Front &amp; Back</span></label>
  </fieldset>`;
  const aadhaarFiles=combined?fileItem("combinedAadhaar","Aadhaar Card · front and back","aadhaar")
    :fileItem("aadhaarFront","Aadhaar Card Front","aadhaar")+fileItem("aadhaarBack","Aadhaar Card Back","aadhaar");
  host.innerHTML=`<details class="ndc-smart-scan" id="ndcSmartScanSection"><summary><span>NDC Smart Scan — Scan, Extract &amp; Autofill</span></summary><div class="ndc-ss-body"><p class="ndc-ss-notice">Best results: use the original Aadhaar PDF downloaded directly from the official UIDAI portal. Our OCR can reach up to 99% accuracy on clear, supported PDFs when the file is unlocked and unmasked. With the customer’s consent, review every extracted value before saving; OCR is not official identity verification.</p>${aadhaarMode}<div class="ndc-ss-files ndc-ss-aadhaar" data-aadhaar>${aadhaarFiles}</div><div class="ndc-ss-files ndc-ss-other-docs">${fileItem("pan","PAN Card","pan")}${fileItem("salecard","Sale Card","salecard")}<div><label>Secondary address proof type<select data-secondary-type><option>Voter ID</option><option>Passport</option><option>Bank Passbook</option><option>Electricity Bill</option><option>Gas Bill</option><option>Water Bill</option><option>Ration Card</option><option>Telephone Bill</option><option>GST Certificate</option></select></label>${fileItem("secondary","Secondary address proof","secondary")}<small>OCR only when Aadhaar is also selected; otherwise this file is saved as address proof.</small></div></div><div class="ndc-ss-progress-wrap"><div class="ndc-ss-progress" data-progress role="status" aria-live="polite"></div><progress class="ndc-ss-progress-bar" data-bar max="100" value="0" aria-label="OCR processing progress" hidden></progress></div><div class="ndc-ss-actions ndc-ss-main-actions"><button type="button" class="primary" data-extract-all>${icon("scan")}<span>Extract Customer Details</span></button><button type="button" class="secondary" data-cancel hidden>${icon("cancel")}<span>Cancel processing</span></button><button type="button" class="secondary" data-retry hidden>${icon("retry")}<span>Retry document attachments</span></button></div><div data-summary class="ndc-ss-summary" aria-live="polite"></div><div data-results class="ndc-ss-results"></div></div></details>`;
  for(const row of host.querySelectorAll("[data-slot]")){
    const selected=state.files[row.dataset.slot];
    if(selected)showSelected(row,selected);
    const input=row.querySelector("[data-file]");
    input.addEventListener("change",()=>setSelected(row,input.files?.[0]));
  }
  host.querySelectorAll("[data-select]").forEach(btn=>btn.addEventListener("click",()=>btn.closest("[data-slot]").querySelector("[data-file]").click()));
  host.querySelectorAll("[data-camera]").forEach(btn=>btn.addEventListener("click",async()=>{const row=btn.closest("[data-slot]");const input=row.querySelector("[data-file]");if(typeof state.bridge?.captureDocument==="function"){btn.disabled=true;const sequence=state.sequence;try{const file=await state.bridge.captureDocument();if(file&&row.isConnected&&sequence===state.sequence)setSelected(row,file);}catch(error){if(row.isConnected)row.querySelector("[data-status]").textContent=error.message||"Camera unavailable";}finally{btn.disabled=false;}return;}input.setAttribute("capture","environment");input.click();}));
  host.querySelectorAll("[data-two-photos]").forEach(btn=>btn.addEventListener("click",async()=>{const row=btn.closest("[data-slot]");const sequence=state.sequence;btn.disabled=true;try{const file=await state.bridge?.captureAadhaarPair?.();if(file&&row.isConnected&&sequence===state.sequence)setSelected(row,file);}catch(error){if(row.isConnected)row.querySelector("[data-status]").textContent=error.message||"Unable to capture Aadhaar";}finally{btn.disabled=false;}}));
  host.querySelectorAll("[data-preview]").forEach(btn=>btn.addEventListener("click",()=>preview(btn.closest("[data-slot]").dataset.slot)));
  host.querySelectorAll("[data-remove]").forEach(btn=>btn.addEventListener("click",()=>removeFile(btn.closest("[data-slot]").dataset.slot)));
  host.querySelectorAll("[data-extract]").forEach(btn=>btn.addEventListener("click",()=>runExtraction([btn.closest("[data-slot]").dataset.slot])));
  host.querySelector("[data-extract-all]").addEventListener("click",()=>runExtraction(Object.keys(state.files)));
  host.querySelector("[data-cancel]").addEventListener("click",()=>cancelCurrent("OCR cancelled. You can continue with manual entry."));
  host.querySelector("[data-retry]").addEventListener("click",retryAttachments);
  host.querySelectorAll('[name="ndcSmartScanMode"]').forEach(input=>input.addEventListener("change",()=>{
    state.mode=input.value;
    const secondaryType=host.querySelector("[data-secondary-type]").value;
    const inactive=state.mode==="combined"?["aadhaarFront","aadhaarBack"]:["combinedAadhaar"];
    for(const slot of inactive)removeFile(slot,false);
    render(host);
    host.querySelector("[data-secondary-type]").value=secondaryType;
    host.querySelector("details").open=true;
    queueMicrotask(()=>{if(state.visible&&selectedDocs(Object.keys(state.files)).length)void runExtraction(Object.keys(state.files));});
  }));
  host.onchange=event=>{if(event.target.matches("[data-conflict]")){const key=event.target.dataset.conflict;state.conflictChoices[key]=Number(event.target.value);void applyResults({conflictKey:key});}};
}
function cancelCurrent(message="OCR cancelled."){state.sequence++;if(state.running)cancelOCR();state.running=false;state.results=[];state.fields={};state.conflicts={};state.conflictChoices={};const button=state.host?.querySelector("[data-extract-all]");if(button)button.disabled=false;const cancel=state.host?.querySelector("[data-cancel]");if(cancel)cancel.hidden=true;renderResults();if(message)setProgress(message);}
function setSelected(row,file){
  if(!file)return;
  cancelCurrent("Document changed. Previous OCR result discarded.");
  const slot=row.dataset.slot;
  removeFile(slot,false);
  const url=URL.createObjectURL(file);state.urls.add(url);
  state.files[slot]={file,previewUrl:url};
  showSelected(row,state.files[slot]);
  setProgress("");
  state.host?.dispatchEvent(new CustomEvent("ndc-smart-scan-files-changed",{bubbles:true}));
  const selected=state.files[slot];
  queueMicrotask(()=>{if(state.visible&&row.isConnected&&state.files[slot]===selected&&!state.running)void runExtraction(Object.keys(state.files));});
}
function showSelected(row,{file}){
  const name=row.querySelector("[data-name]");name.textContent=file.name;name.title=file.name;
  row.querySelector("[data-preview]").hidden=false;row.querySelector("[data-remove]").hidden=false;row.querySelector("[data-extract]").hidden=false;
  row.querySelector("[data-status]").textContent="Selected locally; not uploaded.";
}
function removeFile(slot,renderAgain=true){
  cancelCurrent("Document removed. Previous OCR result discarded.");
  const old=state.files[slot];if(old?.previewUrl)revoke(old.previewUrl);state.files[slot]=null;
  const row=state.host?.querySelector(`[data-slot="${slot}"]`);
  if(row){const input=row.querySelector("[data-file]");if(input)input.value="";const name=row.querySelector("[data-name]");name.textContent="No file selected";name.title="No file selected";row.querySelector("[data-preview]").hidden=true;row.querySelector("[data-remove]").hidden=true;row.querySelector("[data-extract]").hidden=true;row.querySelector("[data-status]").textContent="";}
  state.results=[];state.host?.dispatchEvent(new CustomEvent("ndc-smart-scan-files-changed",{bubbles:true}));if(renderAgain)renderResults();
}
function preview(slot){
  const item=state.files[slot];if(!item)return;
  const isPdf=item.file.type==="application/pdf"||/\.pdf$/i.test(item.file.name);
  if(isPdf&&typeof state.bridge?.previewDocument==="function"){void state.bridge.previewDocument(item.file);return;}
  const dlg=document.createElement("dialog");dlg.className="ndc-ss-preview";
  const content=`<img alt="Selected document preview" src="${item.previewUrl}">`;
  dlg.innerHTML=`<div><strong>${escape(item.file.name)}</strong><button type="button">Close</button></div>${content}`;
  dlg.querySelector("button").onclick=()=>dlg.close();dlg.addEventListener("close",()=>dlg.remove(),{once:true});document.body.append(dlg);dlg.showModal();
}
function setProgress(message,percent=null){
  const el=state.host?.querySelector("[data-progress]"),bar=state.host?.querySelector("[data-bar]");if(el)el.textContent=message||"";
  if(bar){bar.hidden=percent===null;if(percent!==null)bar.value=percent;}
}
function selectedDocs(slots){
  return slots.filter(k=>state.files[k]).map(k=>({file:state.files[k].file,kind:k.toLowerCase().includes("aadhaar")?"aadhaar":k==="pan"?"pan":k==="secondary"?"secondary":"salecard"}));
}
async function runExtraction(slots){
  if(state.running)return;const docs=selectedDocs(slots);if(!docs.length){setProgress("Choose at least one document first.");return;}
  state.running=true;state.reviewAccepted=false;state.populated=0;const seq=++state.sequence,button=state.host.querySelector("[data-extract-all]");button.disabled=true;state.host.querySelector("[data-cancel]").hidden=false;setProgress("Starting browser OCR…",2);
  const extract=async()=>{
    try{
      const results=await extractDocuments(docs,{onProgress:p=>{if(seq!==state.sequence)return;setProgress(`${p.phase}: ${p.name} (${p.index} of ${p.total})`,Math.round(p.index/p.total*100));}});
      if(seq!==state.sequence)return;
      state.results=results.map(({name,fields,success,error})=>({name,fields,success,error}));
      const merged=mergeDocuments(state.results.filter(x=>x.success));state.fields=merged.fields;state.conflicts=merged.conflicts;state.conflictChoices={};state.populatedFields=[];renderResults();await applyResults();
    }catch(error){if(error.name!=="AbortError"&&seq===state.sequence)setProgress("OCR failed. You can continue with manual entry.");}
    finally{if(seq===state.sequence){state.running=false;button.disabled=false;state.host.querySelector("[data-cancel]").hidden=true;await releaseWorker();}}
  };
  const cancel=()=>cancelCurrent("OCR cancelled. You can continue with manual entry.");
  if(state.bridge?.withLoadingBarrier)await state.bridge.withLoadingBarrier("Extracting customer details","Please wait while NDC Smart Scan reads the selected documents and fills the form.",extract,cancel);
  else await extract();
}
function fieldLabel(key){
  const labels={dateOfBirth:"Date of Birth",birthYear:"Year of Birth",aadhaarNumber:"Aadhaar Number",aadhaarLast4:"Aadhaar Last 4",districtCode:"District",stateName:"State",houseNumber:"House Number",buildingName:"Building Name",street:"Street",landmark:"Landmark",colony:"Colony",locality:"Locality",completeAddress:"Address",talukaName:"Mandal / Taluka",villageTown:"Village / Town",postOffice:"Post Office",careOfName:"Care Of",fatherName:"Father's Name",spouseName:"Relationship Name",relationshipType:"Relationship",panNumber:"PAN Number",chassisNumber:"Chassis Number",engineNumber:"Engine Number",mobileNumber:"Mobile Number",pincode:"Pincode",financerName:"Financier",gender:"Gender"};
  return labels[key]||key.replace(/([a-z0-9])([A-Z])/g,"$1 $2").replace(/^./,letter=>letter.toUpperCase());
}
function renderResults(){
  const root=state.host?.querySelector("[data-results]");if(!root)return;root.replaceChildren();
  const failed=state.results.filter(result=>!result.success),fields=state.fields||{};
  state.host.querySelector("[data-summary]").textContent="";
  for(const fail of failed){const p=document.createElement("p");p.className="ndc-ss-error";p.textContent=`${fail.name}: ${fail.error}`;root.append(p);}
  for(const [key,entries] of Object.entries(state.conflicts||{})){
    const wrap=document.createElement("fieldset");wrap.className="ndc-ss-conflict";const legend=document.createElement("legend");legend.textContent=`Conflicting ${fieldLabel(key)} — choose a value`;wrap.append(legend);
    entries.forEach((entry,index)=>{const label=document.createElement("label");label.innerHTML=`<input type="radio" name="conflict-${escape(key)}" data-conflict="${escape(key)}" value="${index}" ${state.conflictChoices[key]===index?"checked":""}><span>${escape(entry.value)}</span><small>${escape(entry.source||"Document")}</small>`;wrap.append(label);});
    root.append(wrap);
  }
  for(const [key,entry] of Object.entries(fields)){
    if(Object.prototype.hasOwnProperty.call(state.conflicts||{},key))continue;
    const row=document.createElement("div");row.className="ndc-ss-field";
    const heading=document.createElement("strong");heading.textContent=fieldLabel(key);
    const value=document.createElement("p");value.textContent=entry.value;
    row.append(heading,value);root.append(row);
  }
  if(!Object.keys(fields).length&&!Object.keys(state.conflicts||{}).length&&!failed.length&&state.results.length){
    const message=document.createElement("p");message.className="ndc-ss-error";message.textContent="No usable values were extracted. Please enter the details manually.";root.append(message);
  }
}
async function applyResults({conflictKey=null}={}){
  const conflicts=state.conflicts||{},fields={...(state.fields||{})};
  if(conflictKey){
    const index=state.conflictChoices[conflictKey],chosen=conflicts[conflictKey]?.[index];
    if(!chosen)return;
    for(const key of Object.keys(fields))if(key!==conflictKey)delete fields[key];
    fields[conflictKey]=chosen;
  }else{
    for(const key of Object.keys(conflicts)){
      const chosen=conflicts[key]?.[state.conflictChoices[key]];
      if(chosen)fields[key]=chosen;else delete fields[key];
    }
  }
  const sequence=state.sequence;
  const isCurrent=()=>sequence===state.sequence&&state.visible;
  const res=await mapFields(fields,{conflicts:conflictKey?{}:conflicts,isCurrent,confirmOverwrite:ctx=>{
    const addressNote=ctx.resetsAddress?" This also clears dependent address selections.":"";
    return window.ndcWorkspaceDialog?.(`Use the scanned ${fieldLabel(ctx.key)} value (${ctx.extracted})?${addressNote}`,{title:"Confirm field replacement",confirmLabel:"Replace",cancelLabel:"Keep existing"})??false;
  }});
  if(!isCurrent())return;
  state.populatedFields=[...new Set([...(state.populatedFields||[]),...res.populated])];
  state.populated=state.populatedFields.length;state.reviewAccepted=true;renderResults();
  if(state.populated)setProgress("Form filled. Please review details before saving.",100);
  else if(Object.keys(conflicts).length)setProgress("Choose any conflicting values you want to use, then review the form.",100);
  else setProgress("Review the extracted results and enter any remaining details manually.",100);
}
async function afterCreate(customerId,bridge){
  state.pendingCustomerId=customerId;state.attachmentsComplete=false;state.bridge={...state.bridge,...bridge};return retryAttachments();
}
async function retryAttachments(){
  if(!state.pendingCustomerId||!state.bridge)return {success:true,failed:[]};
  const documents=Object.fromEntries(Object.entries(state.files).map(([key,value])=>[key,value?.file||null]));
  documents.secondaryType=state.host?.querySelector("[data-secondary-type]")?.value;
  const result=await attachDocuments(state.pendingCustomerId,documents,{request:state.bridge.request,prepareUploadFile:state.bridge.prepareUploadFile});
  state.attachmentsComplete=result.success;
  const btn=state.host?.querySelector("[data-retry]");if(btn)btn.hidden=result.success;
  if(!result.success)setProgress("Customer was created. Attachments failed: "+result.failed.map(x=>x.name+": "+x.error).join("; ")+" Retry is available.");
  else setProgress("Customer created and selected address proof/PAN documents attached.");
  return result;
}
function setVisibility({enabled,isNew,purpose}={}){
  state.visibility={enabled,isNew,purpose};
  state.visible=enabled===true&&isNew===true&&purpose==="tr-and-documents-upload";
  const host=state.host;if(host){host.hidden=!state.visible;if(!state.visible&&state.running)cancelCurrent("");}
}
function reset(){state.sequence++;cancelOCR();clearFiles();state.running=false;if(state.host){render(state.host);setVisibility(state.visibility||{});}}
export function mount(host,options={}){
  state.host=host;state.bridge=options.bridge||null;state.visibility=options.visibility||{};render(host);setVisibility(state.visibility);return {setVisibility,reset,afterCreate,retryAttachments,hasFiles:()=>Object.values(state.files).some(Boolean),hasAddressProof:()=>!!(state.files.combinedAadhaar||(state.files.aadhaarFront&&state.files.aadhaarBack)||state.files.secondary),hasPan:()=>!!state.files.pan,isReviewComplete:()=>!state.running&&(!state.results.some(r=>r.success)||state.reviewAccepted),get pendingCustomerId(){return state.pendingCustomerId;},get attachmentsComplete(){return state.attachmentsComplete;},clear:()=>{state.sequence++;cancelOCR();state.running=false;clearFiles();render(host);}};
}
