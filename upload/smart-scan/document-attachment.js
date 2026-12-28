import {getPdf} from "./ocr-engine.js";

export async function attachDocuments(customerId,documents,{request,prepareUploadFile}={}){
  const failed=[];
  const queue=[];
  if(documents.combinedAadhaar)queue.push({name:"Combined Aadhaar",category:"address-proof",file:documents.combinedAadhaar,subcategory:"Aadhaar"});
  if(documents.aadhaarFront&&documents.aadhaarBack)queue.push({name:"Aadhaar front/back",category:"address-proof",prepare:()=>mergeSides(documents.aadhaarFront,documents.aadhaarBack),subcategory:"Aadhaar"});
  else if(documents.aadhaarFront||documents.aadhaarBack){const accepted=window.confirm("Only one Aadhaar side is available. The attachment may be incomplete and is not verified. Attach the available side anyway?");if(accepted)queue.push({name:"Incomplete Aadhaar",category:"address-proof",file:documents.aadhaarFront||documents.aadhaarBack,subcategory:"Aadhaar"});}
  if(documents.secondary&&!documents.combinedAadhaar&&!documents.aadhaarFront&&!documents.aadhaarBack&&documents.secondaryType)queue.push({name:documents.secondaryType,category:"address-proof",file:documents.secondary,subcategory:documents.secondaryType});
  if(documents.pan)queue.push({name:"PAN Card",category:"pan-card",file:documents.pan});
  if(documents.salecard)queue.push({name:"Sale Card",category:"sale-card",file:documents.salecard});
  for(const item of queue){
    try{
      if(item.prepare)item.file=await item.prepare();
      const prepared=prepareUploadFile?await prepareUploadFile(item.file,item.category):item.file;
      if(prepared.size>400000)throw new Error("Prepared file exceeds the 400 KB document limit.");
      await request("/api/upload-portal/customers/"+encodeURIComponent(customerId)+"/documents/"+item.category,{method:"PUT",headers:{"Content-Type":"application/octet-stream","X-NDC-Original-Type":item.file.type||"application/pdf","X-NDC-Upload-Type":prepared.type||item.file.type,"X-NDC-Original-Filename":item.file.name,"X-NDC-Original-Size":String(item.file.size),"X-NDC-Original-Last-Modified":String(item.file.lastModified||Date.now()),...(item.subcategory?{"X-NDC-Subcategory":item.subcategory}:{})},body:prepared});
    }catch(error){failed.push({name:item.name,error:error.message||"Attachment failed."});}
  }
  return {success:failed.length===0,failed};
}
async function mergeSides(front,back){
  const jsPDF=window.jspdf?.jsPDF;
  if(!jsPDF)throw new Error("PDF preparation library is unavailable.");
  const output=new jsPDF({compress:true});
  let pages=0;
  function addPage(image,width,height){
    if(pages++)output.addPage();
    const scale=Math.min(190/width,277/height);
    output.addImage(image,"JPEG",10,10,width*scale,height*scale,undefined,"FAST");
  }
  for(const file of [front,back]){
    const canvas=document.createElement("canvas");
    const context=canvas.getContext("2d",{alpha:false});
    try{
      if(file.type==="application/pdf"||/\.pdf$/i.test(file.name)){
        const pdfjs=await getPdf();
        const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),verbosity:0});
        try{
          const pdf=await task.promise;
          if(pdf.numPages>8)throw new Error("Choose an Aadhaar PDF with eight pages or fewer.");
          for(let number=1;number<=pdf.numPages;number++){
            const page=await pdf.getPage(number);
            const base=page.getViewport({scale:1});
            const viewport=page.getViewport({scale:Math.min(2,1800/Math.max(base.width,base.height))});
            canvas.width=Math.ceil(viewport.width);
            canvas.height=Math.ceil(viewport.height);
            await page.render({canvas,canvasContext:context,viewport,background:"#fff"}).promise;
            addPage(canvas.toDataURL("image/jpeg",.85),canvas.width,canvas.height);
          }
        }finally{await task.destroy();}
      }else{
        const image=await createImageBitmap(file);
        try{
          const scale=Math.min(1,1800/Math.max(image.width,image.height));
          canvas.width=Math.max(1,Math.round(image.width*scale));
          canvas.height=Math.max(1,Math.round(image.height*scale));
          context.fillStyle="#fff";
          context.fillRect(0,0,canvas.width,canvas.height);
          context.drawImage(image,0,0,canvas.width,canvas.height);
          addPage(canvas.toDataURL("image/jpeg",.85),canvas.width,canvas.height);
        }finally{image.close();}
      }
    }finally{canvas.width=canvas.height=0;}
  }
  return new File([output.output("blob")],"aadhaar-front-back.pdf",{type:"application/pdf"});
}
