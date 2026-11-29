import {validate} from "./validators.js";
const idMap={customerName:"customerName",careOfName:"careOfName",fatherName:"careOfName",spouseName:"careOfName",chassisNumber:"chassisNumber",engineNumber:"engineNumber",mobileNumber:"mobileNumber",panNumber:"panNumber",aadhaarNumber:"aadhaarNumber",pincode:"pincode",stateName:"stateName",districtCode:"districtCode",houseNumber:"houseNumber",villageTown:"villageTown",landmark:"landmark",financerName:"financerName",talukaName:"talukaCode"};
const eventFor=el=>{el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));};
function addressEntry(value,confidence=.72){return value?{value,source:"Aadhaar address components",confidence,labeled:true}:null;}
function packAddress(fields){
  const house=fields.houseNumber?.value||"",town=[],details=[];
  for(const value of [fields.villageTown?.value,fields.postOffice?.value])if(value&&!town.some(v=>v.toLowerCase()===value.toLowerCase()))town.push(value);
  for(const key of ["buildingName","street","landmark","colony","locality"]) {for(const value of String(fields[key]?.value||"").split(/,\s*/)){if(value&&!details.some(v=>v.toLowerCase()===value.toLowerCase()))details.push(value);}}
  const values={houseNumber:house,villageTown:town.join(town.length>1?"; PO ":""),landmark:""};
  const limit=id=>{const el=document.getElementById(id);return el?.maxLength>0?el.maxLength:35;};
  // Address inputs are limited to 35 characters. Keep components intact and
  // spill whole components into any remaining address field space.
  for(const id of ["landmark","villageTown"]){
    let current=values[id]||"",max=limit(id);if(current.length>=max)continue;
    while(details.length){const next=details[0],separator=current?", ":"";if(current.length+separator.length+next.length>max)break;details.shift();current+=separator+next;values[id]=current;}
  }
  const mapped={};for(const [key,value] of Object.entries(values))if(value&&value.length<=limit(idMap[key]))mapped[key]=addressEntry(value,.78);
  return mapped;
}
function optionFor(select,value){
  const norm=s=>String(s||"").trim().toLowerCase().replace(/[^a-z0-9]/g,"");
  const target=norm(value);return [...select.options].find(o=>norm(o.value)===target||norm(o.textContent)===target);
}
export async function mapFields(fields,{conflicts={},confirmOverwrite=()=>false}={}){
  const populated=[],review=[],missing=[];
  const mappedFields={...fields,...packAddress(fields)};
  const paymentMode=document.getElementById("paymentMode");
  if(mappedFields?.financerName?.value&&paymentMode&&!paymentMode.value){const finance=optionFor(paymentMode,"Finance");if(finance){paymentMode.value=finance.value;eventFor(paymentMode);}}
  const entries=Object.entries(mappedFields||{}).sort(([a],[b])=>({stateName:0,districtCode:1,talukaName:2}[a]??5)-({stateName:0,districtCode:1,talukaName:2}[b]??5));
  let stateUnavailable=false;
  for(const [key,entry] of entries){
    const id=idMap[key];if(!id)continue;
    if((key==="districtCode"||key==="talukaName")&&stateUnavailable){review.push(key);continue;}
    const el=document.getElementById(id);if(!el){missing.push(key);continue;}
    const validation=validate(key,entry.value);
    if(validation.status==="invalid"){el.dataset.smartScanStatus="invalid";review.push(key);continue;}
    if(el.value&&el.value.trim()&&el.value.trim()!==String(entry.value).trim()&&!confirmOverwrite({key,current:el.value,extracted:entry.value,source:entry.source})){review.push(key);continue;}
    if(el.tagName==="SELECT"){
      if(key==="stateName"){const option=optionFor(el,entry.value);if(!option){stateUnavailable=true;review.push(key);continue;}el.value=option.value;eventFor(el);await new Promise(r=>setTimeout(r,150));}
      else{if(key==="talukaName"){const until=Date.now()+2500;while(el.options.length<2&&Date.now()<until)await new Promise(r=>setTimeout(r,100));}const option=optionFor(el,entry.value);if(!option){review.push(key);continue;}el.value=option.value;if(key==="districtCode")await new Promise(r=>setTimeout(r,150));}
    }else if(key==="aadhaarNumber")el.value=String(entry.value).replace(/\D/g,"").slice(0,12).match(/.{1,4}/g)?.join(" ")||"";
    else if(key==="chassisNumber")el.value=String(entry.value).replace(/[^a-z0-9]/gi,"").toUpperCase();
    else if(key==="panNumber")el.value=String(entry.value).toUpperCase();
    else el.value=String(entry.value);
    eventFor(el);
    const check=validate(key,entry.value);el.dataset.smartScanStatus=entry.status==="invalid"||!check.valid?"invalid":entry.review?"review":"confident";
    populated.push(key);
  }
  for(const key of Object.keys(conflicts))review.push(key);
  return {populated,review,missing};
}
