import {parseAadhaar} from "./parsers/aadhaar-parser.js";
import {parsePan} from "./parsers/pan-parser.js";
import {parseSaleCard} from "./parsers/salecard-parser.js";
import {parseSecondary} from "./parsers/secondary-parser.js";
import {parseAddress} from "./parsers/address-parser.js";
import {assess} from "./confidence-engine.js";

const BASE="/upload/smart-scan/assets";
const MAX_BYTES=20*1024*1024, MAX_PAGES=8, MAX_SIDE=3000, LEGACY_MAX_SIDE=2400;
let workerPromise=null, pdfPromise=null, activeWorker=null, cancelled=false;
const supported=new Set(["image/jpeg","image/png","image/webp","application/pdf"]);
function loadScript(src){return new Promise((resolve,reject)=>{if(window.Tesseract)return resolve();const s=document.createElement("script");s.src=src;s.onload=resolve;s.onerror=()=>reject(new Error("Could not load the local OCR engine asset: "+src));document.head.append(s);});}
async function getWorker(){
  if(workerPromise)return workerPromise;
  workerPromise=(async()=>{await loadScript(BASE+"/tesseract/tesseract.min.js");if(!window.Tesseract)throw new Error("Tesseract.js did not initialize.");
    activeWorker=await window.Tesseract.createWorker("eng",window.Tesseract.OEM.LSTM_ONLY,{workerPath:BASE+"/tesseract/worker.min.js",corePath:BASE+"/tesseract/",langPath:BASE+"/models",gzip:true,logger:()=>{}});
    return activeWorker;})();
  try{return await workerPromise;}catch(e){workerPromise=null;throw e;}
}
export async function getPdf(){
  if(!pdfPromise)pdfPromise=import(BASE+"/pdfjs/pdf.mjs").then(pdf=>{pdf.GlobalWorkerOptions.workerSrc=BASE+"/pdfjs/pdf.worker.mjs";return pdf;});
  return pdfPromise;
}
function checkFile(file){
  if(!file||!supported.has(file.type)&&!(/\.(jpe?g|png|webp|pdf)$/i.test(file.name||"")))throw new Error("Choose a JPG, PNG, WEBP or PDF document.");
  if(file.size>MAX_BYTES)throw new Error("File exceeds the 20 MB Smart Scan processing limit.");
}
function preprocess(source,{enhance=true,minSide=1500,legacy=false}={}){
  const longest=Math.max(source.width,source.height),scale=legacy?Math.min(1,LEGACY_MAX_SIDE/longest):Math.min(MAX_SIDE/longest,Math.max(1,Math.min(2,minSide/longest))),canvas=document.createElement("canvas");
  canvas.width=Math.max(1,Math.round(source.width*scale));canvas.height=Math.max(1,Math.round(source.height*scale));
  const ctx=canvas.getContext("2d",{willReadFrequently:true});ctx.drawImage(source,0,0,canvas.width,canvas.height);
  const image=ctx.getImageData(0,0,canvas.width,canvas.height),data=image.data;
  for(let i=0;i<data.length;i+=4){const gray=.299*data[i]+.587*data[i+1]+.114*data[i+2];const contrast=legacy?1.28:1.14;const v=enhance||legacy?Math.max(0,Math.min(255,(gray-128)*contrast+128)):gray;data[i]=data[i+1]=data[i+2]=v;}
  ctx.putImageData(image,0,0);return canvas;
}
async function recognizeSource(source,worker,{enhance=true,psm="3",legacy=false}={}){
  const canvas=preprocess(source,{enhance,minSide:2200,legacy});
  try{
    if(worker.setParameters)await worker.setParameters({tessedit_pageseg_mode:psm});
    const {data}=await worker.recognize(canvas),lines=(data.lines||[]).map(line=>({text:String(line.text||"").trim(),bbox:line.bbox||null})).filter(line=>line.text);
    return {text:data.text||"",confidence:Number(data.confidence||0)/100,lines,width:canvas.width,height:canvas.height,enhanced:enhance};
  }
  finally{canvas.width=canvas.height=0;}
}
function rotateSource(source,degrees){
  const radians=degrees*Math.PI/180,swap=degrees%180!==0,canvas=document.createElement("canvas");
  canvas.width=swap?source.height:source.width;canvas.height=swap?source.width:source.height;
  const ctx=canvas.getContext("2d");ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(radians);ctx.drawImage(source,-source.width/2,-source.height/2);
  return canvas;
}
function cropSource(source,x,y,width,height){
  const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.floor(width));canvas.height=Math.max(1,Math.floor(height));
  canvas.getContext("2d").drawImage(source,x,y,width,height,0,0,canvas.width,canvas.height);return canvas;
}
function positionedCrop(source,result,pattern,{topPad=.035,bottomPad=.035,minHeight=.12}={}){
  if(!result.lines?.length||!result.width||!result.height)return null;
  const hits=result.lines.filter(line=>pattern.test(line.text)&&line.bbox);if(!hits.length)return null;
  const scaleX=source.width/result.width,scaleY=source.height/result.height;
  const y0=Math.max(0,Math.min(...hits.map(line=>line.bbox.y0))*scaleY-topPad*source.height);
  let y1=Math.min(source.height,Math.max(...hits.map(line=>line.bbox.y1))*scaleY+bottomPad*source.height);
  if(y1-y0<minHeight*source.height){const center=(y0+y1)/2;y1=Math.min(source.height,center+minHeight*source.height/2);}
  const x0=Math.max(0,Math.min(...hits.map(line=>line.bbox.x0))*scaleX-source.width*.04);
  const x1=Math.min(source.width,Math.max(...hits.map(line=>line.bbox.x1))*scaleX+source.width*.04);
  return cropSource(source,x0,y0,Math.min(source.width-x0,Math.max(source.width*.7,x1-x0)),y1-y0);
}
function hasImportantAadhaarFields(text){
  const fields=parse(text,"aadhaar");return Boolean(fields.customerName&&fields.aadhaarNumber&&fields.mobileNumber&&fields.gender&&fields.houseNumber&&fields.districtCode&&fields.pincode);
}
function mergePasses(candidates,kind){
  const ranked=candidates.map(candidate=>({candidate,fields:assess(parse(candidate.text,kind),kind)}));
  const fields={};
  for(const {fields:found,candidate} of ranked){for(const [key,value] of Object.entries(found)){
    const previous=fields[key];
    if(!previous){fields[key]={...value,_seen:1,_region:candidate.region||""};continue;}
    if(String(previous.value).trim().toLowerCase()===String(value.value).trim().toLowerCase()){
      previous._seen++;if(value.confidence>previous.confidence){fields[key]={...value,_seen:previous._seen};}
      fields[key].confidence=Math.min(.99,fields[key].confidence+(fields[key]._seen>1?.06:0));continue;
    }
    const score=(item,region)=>(item.status==="confident"?2:item.valid?1:0)+item.confidence+(key==="aadhaarNumber"&&region==="aadhaar-number"?.75:0)+(key==="customerName"&&region==="recipient"?.12:0);
    if(score(value,candidate.region)>score(previous,previous._region))fields[key]={...value,_seen:1,_region:candidate.region||""};
  }}
  for(const item of Object.values(fields)){delete item._seen;delete item._region;}
  return {fields,selected:ranked.sort((a,b)=>fieldScore(b.fields,b.candidate)-fieldScore(a.fields,a.candidate))[0]?.candidate};
}
function fieldScore(fields,candidate){
  const important=["customerName","fatherName","careOfName","gender","dateOfBirth","aadhaarNumber","mobileNumber","houseNumber","landmark","villageTown","postOffice","districtCode","stateName","pincode"];
  return important.reduce((score,key)=>score+(fields[key]?.valid?2:fields[key]?.value?1:0),0)+candidate.confidence*.25;
}
async function imageText(file,worker,kind){
  let bitmap;
  try{
    bitmap=await createImageBitmap(file,{imageOrientation:"from-image"});
    const candidates=[await recognizeSource(bitmap,worker,kind==="aadhaar"?{enhance:false}:{legacy:true})],base=candidates[0];
    if(kind==="aadhaar"){
      let best=base;
      if(!hasImportantAadhaarFields(best.text)){const enhanced=await recognizeSource(bitmap,worker,{enhance:true});candidates.push(enhanced);if(fieldScore(assess(parse(enhanced.text,kind),kind),enhanced)>fieldScore(assess(parse(best.text,kind),kind),best))best=enhanced;}
      const regionSpecs=[
        {name:"recipient",pattern:/^\s*To\s*:?\s*$/i,options:{topPad:.015,bottomPad:.42,minHeight:.24}},
        {name:"address",pattern:/(?:Mobile|Phone|మొబైల్)/i,options:{topPad:.34,bottomPad:.025,minHeight:.22}},
        {name:"detachable-card",pattern:/(?:DOB|Date\s+of\s+Birth|పుట్టిన\s*తేది|Gender|MALE|FEMALE)/i,options:{topPad:.12,bottomPad:.07,minHeight:.22}},
        {name:"aadhaar-number",pattern:/(?:Your\s+)?Aadhaar\s*(?:Number|No\.?)/i,options:{topPad:.015,bottomPad:.12,minHeight:.12}}
      ];
      for(const spec of regionSpecs){const region=positionedCrop(bitmap,best,spec.pattern,spec.options);if(!region)continue;try{const recognized=await recognizeSource(region,worker,{enhance:true,psm:"6"});recognized.region=spec.name;if(recognized.text.trim())candidates.push(recognized);}finally{region.width=region.height=0;}}
      if(base.confidence<.48&&!hasImportantAadhaarFields(candidates.map(item=>item.text).join("\n"))){
        for(const angle of [90,270]){const rotated=rotateSource(bitmap,angle);try{candidates.push(await recognizeSource(rotated,worker,{enhance:false}));}finally{rotated.width=rotated.height=0;}}
      }
      const merged=mergePasses(candidates,"aadhaar");return {candidates,text:merged.selected?.text||base.text,confidence:merged.selected?.confidence||base.confidence,fields:merged.fields};
    }
    if(base.confidence<.65){for(const angle of [90,180,270]){const rotated=rotateSource(bitmap,angle);try{candidates.push(await recognizeSource(rotated,worker,{legacy:true}));}finally{rotated.width=rotated.height=0;}}}
    const best=[...candidates].sort((a,b)=>b.confidence-a.confidence)[0];return {candidates:[best],text:best.text,confidence:best.confidence};
  }finally{bitmap?.close?.();}
}
function arrangePdfTextLines(items){
  const rows=[];
  for(const item of items||[]){
    const value=String(item?.str||"").trim();
    if(!value)continue;
    const x=Number(item.transform?.[4])||0,y=Number(item.transform?.[5])||0;
    const tolerance=Math.max(2,Math.min(5,Number(item.height)||8)*.35);
    let row=rows.find(candidate=>Math.abs(candidate.y-y)<=tolerance);
    if(!row){row={y,items:[]};rows.push(row);}
    row.items.push({x,value});
  }
  rows.sort((a,b)=>b.y-a.y);
  return rows.map(row=>row.items.sort((a,b)=>a.x-b.x).map(item=>item.value).join(" ").trim()).filter(Boolean).join("\n");
}
async function pdfText(file,worker,onProgress,kind){
  const pdfjs=await getPdf(),bytes=new Uint8Array(await file.arrayBuffer());
  const task=pdfjs.getDocument({data:bytes,verbosity:0,cMapUrl:BASE+"/pdfjs/cmaps/",cMapPacked:true,standardFontDataUrl:BASE+"/pdfjs/standard_fonts/"});let doc;
  try{
    doc=await task.promise;
  }catch(e){
    try{await task.destroy();}catch{}
    if(/password/i.test(e?.message||""))throw new Error("This PDF is password-protected. Save an unlocked copy and try again.");
    throw new Error("PDF could not be opened. It may be corrupted or unsupported.");
  }
  try{
    if(doc.numPages>MAX_PAGES)throw new Error("PDF has more than 8 pages. Split it into smaller files.");
    const parts=[];let confidenceTotal=0;
    for(let n=1;n<=doc.numPages;n++){
      if(cancelled)throw new DOMException("Cancelled","AbortError");
      const page=await doc.getPage(n),content=await page.getTextContent(),embedded=arrangePdfTextLines(content.items);
      let text=embedded,confidence=embedded?0.9:0.0;
      if(!embedded){
        const baseViewport=page.getViewport({scale:1});
        const sideLimit=kind==="aadhaar"?MAX_SIDE:LEGACY_MAX_SIDE,viewport=page.getViewport({scale:Math.min(2.2,sideLimit/Math.max(baseViewport.width,baseViewport.height))});
        const canvas=document.createElement("canvas");canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
        try{
          await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;
          const prepared=preprocess(canvas,{enhance:kind==="aadhaar"?false:true,legacy:kind!=="aadhaar"});
          try{if(worker.setParameters)await worker.setParameters({tessedit_pageseg_mode:"3"});const {data}=await worker.recognize(prepared);text=data.text;confidence=data.confidence/100;}
          finally{prepared.width=prepared.height=0;}
        }finally{canvas.width=canvas.height=0;}
      }
      parts.push(text);confidenceTotal+=confidence;onProgress?.(n,doc.numPages);page.cleanup();
    }
    return {text:parts.join("\n"),confidence:parts.length?confidenceTotal/parts.length:0};
  }finally{
    try{await task.destroy();}catch{}
  }
}
function parse(text,kind){
  const parsers=kind==="aadhaar"?[parseAadhaar,parseAddress]:kind==="pan"?[parsePan]:kind==="secondary"?[parseSecondary]:[parseSaleCard];
  return parsers.reduce((all,fn)=>Object.assign(all,fn(text)),{});
}
const nativePending=new Map();
function nativeImageAvailable(){return typeof window.NdcDownload?.recognizeSmartScanImage==="function";}
async function nativeImageText(file){
  const bitmap=await createImageBitmap(file,{imageOrientation:"from-image"});
  const canvas=document.createElement("canvas");
  let data;
  try{
    const scale=Math.min(1,3000/Math.max(bitmap.width,bitmap.height));
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    data=canvas.toDataURL("image/jpeg",.96);
  }finally{bitmap.close();canvas.width=canvas.height=0;}
  if(cancelled)throw new DOMException("Cancelled","AbortError");
  window.ndcSmartScanNativeResult=(id,value)=>nativePending.get(id)?.(value);
  return new Promise((resolve,reject)=>{
    const id=crypto.randomUUID();
    const finish=value=>{clearTimeout(timer);nativePending.delete(id);if(typeof value==="string"&&value.trim())resolve(value);else reject(new Error("ML Kit could not read the image. Retake a clearer photo."));};
    const timer=setTimeout(()=>finish(null),45000);
    nativePending.set(id,finish);
    try{window.NdcDownload.recognizeSmartScanImage(id,data);}catch{finish(null);}
  });
}
async function nativeRead(files){
  const parts=[];
  for(const file of files){if(cancelled)throw new DOMException("Cancelled","AbortError");parts.push(await nativeImageText(file));}
  return {text:parts.join("\n"),confidence:0};
}
export async function extractDocuments(documents,{onProgress=()=>{},signal}={}){
  cancelled=false;const results=[];
  try{
    for(let i=0;i<documents.length;i++){
      if(cancelled||signal?.aborted)throw new DOMException("Cancelled","AbortError");
      const item=documents[i];onProgress({index:i+1,total:documents.length,name:item.file.name,phase:"Reading"});
      try{
        checkFile(item.file);
        const isPdf=item.file.type==="application/pdf"||/\.pdf$/i.test(item.file.name||"");
        const nativeImages=nativeImageAvailable()?(item.file.ndcOcrImages||(!isPdf?[item.file]:null)):null;
        const read=nativeImages?await nativeRead(nativeImages):isPdf?await pdfText(item.file,await getWorker(),()=>{},item.kind):await imageText(item.file,await getWorker(),item.kind);
        if(cancelled||signal?.aborted)throw new DOMException("Cancelled","AbortError");
        const fields=read.fields||assess(parse(read.text,item.kind),item.kind);
        results.push({name:item.file.name,kind:item.kind,fields,text:read.text,confidence:read.confidence,success:true});
      }catch(error){results.push({name:item.file.name,kind:item.kind,error:error.message||"Could not read document.",success:false});}
      onProgress({index:i+1,total:documents.length,name:item.file.name,phase:"Complete"});
    }
    return results;
  }finally{await releaseWorker();}
}
export function cancel(){cancelled=true;for(const finish of nativePending.values())finish(null);const worker=activeWorker;activeWorker=null;workerPromise=null;if(worker)void worker.terminate();}
export async function releaseWorker(){const worker=activeWorker;activeWorker=null;workerPromise=null;if(worker)try{await worker.terminate();}catch{}}
