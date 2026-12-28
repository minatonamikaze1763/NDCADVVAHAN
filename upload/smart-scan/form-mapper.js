import {validate} from "./validators.js";
const idMap={customerName:"customerName",careOfName:"careOfName",fatherName:"careOfName",spouseName:"careOfName",relationshipType:"relationshipType",dateOfBirth:"dateOfBirth",birthYear:"birthYear",gender:"gender",chassisNumber:"chassisNumber",engineNumber:"engineNumber",mobileNumber:"mobileNumber",alternateMobileNumber:"alternateMobileNumber",email:"email",panNumber:"panNumber",aadhaarNumber:"aadhaarNumber",pincode:"pincode",stateName:"stateName",districtCode:"districtCode",houseNumber:"houseNumber",villageTown:"villageTown",landmark:"landmark",financerName:"financerName",talukaName:"talukaCode",invoiceNumber:"invoiceNumber",invoiceDate:"invoiceDate",saleDate:"saleDate",vehicleModel:"vehicleModel",variant:"variant",manufacturer:"manufacturer",vehicleColor:"vehicleColor",manufacturingMonthYear:"manufacturingMonthYear",hypothecationStatus:"hypothecationStatus",purchaseAmount:"purchaseAmount",exShowroomPrice:"exShowroomPrice",invoiceAmount:"invoiceAmount",onRoadPrice:"onRoadPrice",insuranceAmount:"insuranceAmount",roadTax:"roadTax",registrationCharges:"registrationCharges"};

const ADDRESS_KEYS=["buildingName","street","locality","colony","postOffice"];
function packAddress(fields){
  const clean=value=>String(value?.value??"").replace(/\s+/g," ").trim().replace(/[,;]+$/g,"");
  const slots={houseNumber:[],villageTown:[],landmark:[]},seen=new Set(),overflow=[];
  const norm=s=>s.toLowerCase().replace(/[^a-z0-9]/g,"");
  const append=(slot,value)=>{const n=norm(value);if(!n||seen.has(n))return true;const joined=[...slots[slot],value].join(", ");if(joined.length>35)return false;slots[slot].push(value);seen.add(n);return true;};
  const items=[["houseNumber","houseNumber"],["buildingName","houseNumber"],["street","houseNumber"],["villageTown","villageTown"],["locality","villageTown"],["colony","villageTown"],["landmark","landmark"],["postOffice","villageTown"]];
  for(const [key,preferred] of items){const value=clean(fields?.[key]);if(!value)continue;const choices=key==="postOffice"?[preferred,"houseNumber","landmark"]:key==="villageTown"?[preferred,"landmark","houseNumber"]:key==="landmark"?[preferred,"villageTown","houseNumber"]:[preferred,"villageTown","landmark"];for(const part of value.split(/\s*,\s*/).filter(Boolean)){if(!choices.some(slot=>append(slot,part)))overflow.push(key);}}
  const output={};for(const [key,values] of Object.entries(slots))if(values.length)output[key]={value:values.join(", "),source:"Validated Aadhaar address components",confidence:.82,labeled:false};
  return {output,overflow};
}

function findAddressMandalOption(fields,options,districtName){
  const normalize=value=>String(value||"").toLocaleLowerCase().normalize("NFD").replace(/\p{M}/gu,"").replace(/[^a-z0-9]+/g," ").trim();
  const addressKeys=["talukaName","completeAddress","villageTown","locality","postOffice","colony","street","buildingName","landmark"];
  const addressText=" "+normalize(addressKeys.map(key=>fields?.[key]?.value||"").filter(Boolean).join(" "))+" ";
  const matches=options.filter(option=>{
    const name=normalize(option.textContent);
    return name&&addressText.includes(" "+name+" ");
  });
  const district=normalize(districtName);
  const other=[...new Map(matches.filter(option=>normalize(option.textContent)!==district).map(option=>[normalize(option.textContent),option])).values()];
  const explicit=normalize(fields?.talukaName?.value);
  if(explicit&&explicit!==district){const match=other.find(option=>normalize(option.textContent)===explicit);if(match)return match;}
  if(other.length===1)return other[0];
  if(other.length>1)return null;
  return matches.find(option=>normalize(option.textContent)===district)||null;
}
const eventFor=el=>{el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));};
function optionFor(select,value){
  const norm=s=>String(s||"").trim().toLowerCase().replace(/[^a-z0-9]/g,"");
  const target=norm(value);return [...select.options].find(o=>norm(o.value)===target||norm(o.textContent)===target);
}
export async function mapFields(fields,{conflicts={},confirmOverwrite=()=>false,isCurrent=()=>true}={}){
  const populated=[],review=[],missing=[];
  const packed=packAddress(fields);
  const mappedFields={...fields,...packed.output};
  for(const key of ADDRESS_KEYS)delete mappedFields[key];
  const paymentMode=document.getElementById("paymentMode");
  if(mappedFields?.financerName?.value&&paymentMode&&!paymentMode.disabled&&!paymentMode.value){const finance=optionFor(paymentMode,"Finance");if(finance){paymentMode.value=finance.value;eventFor(paymentMode);}}
  const entries=Object.entries(mappedFields||{});
  if(!entries.some(([key])=>key==="talukaName"))entries.push(["talukaName",undefined]);
  entries.sort(([a],[b])=>({stateName:0,districtCode:1,talukaName:2}[a]??5)-({stateName:0,districtCode:1,talukaName:2}[b]??5));
  let districtUnavailable=false,stateUnavailable=false;
  for(const [key,sourceEntry] of entries){
    if(!isCurrent())break;
    let entry=sourceEntry;
    const id=idMap[key];if(!id)continue;
    if((key==="districtCode"&&stateUnavailable)||(key==="talukaName"&&(stateUnavailable||districtUnavailable))){if(sourceEntry)review.push(key);continue;}
    const el=document.getElementById(id);if(!el){missing.push(key);continue;}
    if(el.disabled||el.readOnly)continue;
    if(key==="talukaName"){
      const until=Date.now()+3000;while(el.options.length<2&&Date.now()<until)await new Promise(r=>setTimeout(r,100));
      const districtSelect=document.getElementById("districtCode");
      const inferred=findAddressMandalOption(fields,[...el.options],districtSelect?.selectedOptions?.[0]?.textContent);
      if(inferred)entry={...(entry||{}),value:inferred.textContent.trim(),source:entry?.source||"Address-to-mandal match",confidence:entry?.confidence||.82,labeled:entry?.labeled??false};
      else if(!entry?.value)continue;
    }
    if(!isCurrent())break;
    if(!String(entry?.value??"").trim())continue;
    const validation=validate(key,entry.value);
    if(validation.status==="invalid"){el.dataset.smartScanStatus="invalid";review.push(key);continue;}
    const isSelect=el.tagName==="SELECT";
    const option=isSelect?optionFor(el,entry.value):null;
    if(isSelect&&!option){
      if(key==="stateName")stateUnavailable=true;
      if(key==="districtCode")districtUnavailable=true;
      review.push(key);
      continue;
    }
    const current=el.value.trim();
    const next=option?.value??String(entry.value).trim();
    const same=key==="aadhaarNumber"?current.replace(/\D/g,"")===next.replace(/\D/g,""):current===next;
    if(same){populated.push(key);continue;}
    const dependentIds=key==="stateName"?["districtCode","talukaCode"]:key==="districtCode"?["talukaCode"]:[];
    const resetsAddress=dependentIds.some(id=>document.getElementById(id)?.value);
    if((current||resetsAddress)&&!(await confirmOverwrite({key,current:el.value,extracted:entry.value,source:entry.source,resetsAddress}))){
      if(key==="stateName")stateUnavailable=true;
      if(key==="districtCode")districtUnavailable=true;
      review.push(key);
      continue;
    }
    if(!isCurrent())break;
    if(isSelect){
      el.value=option.value;
    }else if(key==="aadhaarNumber")el.value=String(entry.value).replace(/\D/g,"").slice(0,12).match(/.{1,4}/g)?.join(" ")||"";
    else if(key==="chassisNumber")el.value=String(entry.value).replace(/[^a-z0-9]/gi,"").toUpperCase();
    else if(key==="panNumber")el.value=String(entry.value).toUpperCase();
    else el.value=String(entry.value);
    eventFor(el);
    const check=validate(key,entry.value);el.dataset.smartScanStatus=entry.status==="invalid"||!check.valid?"invalid":entry.review?"review":"confident";
    populated.push(key);
  }
  for(const key of Object.keys(conflicts))review.push(key);
  if(packed.overflow.length)review.push(...packed.overflow);
  return {populated,review,missing};
}
