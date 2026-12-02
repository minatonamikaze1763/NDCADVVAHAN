import {validPin,validMobile} from "../validators.js";

const add=(out,key,value,confidence=.7,labeled=true)=>{if(value!==undefined&&value!==null&&String(value).trim())out[key]={value:String(value).trim(),source:"Aadhaar",confidence,labeled};};
const STATES=["Andhra Pradesh","Arunachal Pradesh","Assam","Bihar","Chhattisgarh","Goa","Gujarat","Haryana","Himachal Pradesh","Jharkhand","Karnataka","Kerala","Madhya Pradesh","Maharashtra","Manipur","Meghalaya","Mizoram","Nagaland","Odisha","Punjab","Rajasthan","Sikkim","Tamil Nadu","Telangana","Tripura","Uttar Pradesh","Uttarakhand","West Bengal","Delhi","Jammu and Kashmir","Ladakh","Puducherry","Chandigarh"];
const END=/^(?:mobile|mobile\s*(?:no|number)|phone|contact|signature|digitally\s+signed|signature\s+not\s+verified|aadhaar(?:\s+number|\s+no\.?|\s+card)?|your\s+aadhaar|vid\b|virtual\s+id\b|enrol(?:ment|lment)|government\s+of\s+india|unique\s+identification|uidai|qr\b|instructions?|download|date\s+of\s+birth|dob|gender|male\b|female\b|not\s+a\s+proof)\b/i;
const JUNK=/(?:www\.|help@|download|scan\s+(?:this|the)|verify\s+online|government\s+of\s+india|unique\s+identification\s+authority|uidai|aadhaar|update\s+your\s+details|helpline|toll.?free|do\s+not\s+share|not\s+(?:a\s+)?proof|instructions?|signature\s+not\s+verified|digitally\s+signed)/i;
const UNLABELED_HOUSE=/^\d{1,5}(?:\s*[-/]\s*\d{1,5}){1,2}(?:\s*[-/]\s*[A-Z0-9]{1,6})?[.,;]?$/i;
const ADDRESS_DATE=/\b(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{2,4}|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+\d{2,4})\b/i;
function isCalendarDate(value){
  const numeric=String(value||"").match(/^(\d{1,4})[./-](\d{1,2})[./-](\d{2,4})$/);
  if(numeric){
    const [,first,month,third]=numeric,a=Number(first),m=Number(month),c=Number(third);
    if(first.length===4)return m>=1&&m<=12&&c>=1&&c<=31;
    return a>=1&&a<=31&&m>=1&&m<=12&&(third.length<=2||c>=1900&&c<=2099);
  }
  return ADDRESS_DATE.test(String(value||""));
}
const ADDRESS_FIELD_LABEL=/\b(?:SUB[\s-]*DISTRICT|DISTRICT|DIST|POST\s*OFFICE|P\s*\.?\s*O\.?|PO|VTC)\s*[:#-]\s*/gi;
function cleanAddressText(value,houseNumber=""){
  const protectedHouse=String(houseNumber||"").trim().replace(/\s*([./-])\s*/g,"$1").toLowerCase();
  let text=String(value||"").replace(/\bdetails\s+as\s+on\s*[:\-]?\s*[^,;]*/gi," ");
  text=text.replace(new RegExp(ADDRESS_DATE.source,"gi"),match=>{
    const normalized=match.trim().replace(/\s*([./-])\s*/g,"$1").toLowerCase();
    return normalized===protectedHouse?" "+match+" ":" ";
  });
  text=text.replace(ADDRESS_FIELD_LABEL," ");
  return text.replace(/\s*([,;:])\s*/g,"$1 ").replace(/(?:[,;]\s*){2,}/g,", ").replace(/\s{2,}/g," ").replace(/^[,;: ]+|[,;: ]+$/g,"").trim();
}
function isNoise(line){
  if(!line||END.test(line)||JUNK.test(line)||/(?:\d[\s-]*){12,}/.test(line)||/(?:\d[\s-]*){16}/.test(line))return true;
  const letters=[...line].filter(c=>/\p{L}/u.test(c)).length,digits=[...line].filter(c=>/\d/.test(c)).length,allowed=[...line].filter(c=>/[\p{L}\p{N}\s\p{P}\p{S}]/u.test(c)).length;
  if([...line].length>100||letters+digits<3||allowed/line.length<.86||digits>0&&letters===0&&digits<6&&!UNLABELED_HOUSE.test(line))return true;
  return false;
}
function cleanAddressLines(lines){
  const seen=new Set(),clean=[];
  for(const raw of lines){const line=String(raw||"").replace(/\s+/g," ").trim().replace(/^[,;]+|[,;]+$/g,"");if(isNoise(line))continue;
    const key=line.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu,"");if(!key||seen.has(key))continue;seen.add(key);clean.push(line);
  }
  return clean;
}
function dedupeAddressParts(value){
  const seen=new Set();
  return String(value||"").split(",").map(part=>part.trim()).filter(part=>{
    const key=part.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
    if(!key||seen.has(key))return false;
    seen.add(key);return true;
  }).join(", ");
}
function startAddress(lines){
  const to=lines.findIndex(x=>/^to\s*:?$/i.test(x));if(to>=0){
    for(let i=to+1;i<lines.length;i++)if(/^(?:S\s*\/\s*O|D\s*\/\s*O|W\s*\/\s*O|C\s*\/\s*O|son\s+of|daughter\s+of|wife\s+of|care\s+of)\b/i.test(lines[i]))return i;
  }
  const labeled=lines.findIndex(x=>/address\s*[:\-]?/i.test(x)||/^\p{Script=Devanagari}{2,8}\s*[:\-]/u.test(x));if(labeled>=0)return labeled;
  return lines.findIndex(x=>/^(?:H\s*No\.?|House\s*(?:No|Number)|Door\s*(?:No|Number)|Flat\s*(?:No|Number)|VTC\s*:|District\s*:|PIN(?:\s*Code)?\s*:)/i.test(x));
}
function labeledValue(lines,pattern,preserveDateValue=false){
  for(const line of lines){const m=line.match(pattern);if(m){
    let value=String(m[1]||"").replace(/[;,]+$/g,"").trim();
    value=value.replace(/[,;]\s*\b(?:SUB[\s-]*DISTRICT|DISTRICT|DIST|POST\s*OFFICE|P\s*\.?\s*O\.?|PO|VTC)\s*[:#\-]?\s*$/i,"").trim();
    value=cleanAddressText(value,preserveDateValue?value:"");
    if(value&&(!isNoise(value)||/^[A-Z0-9][A-Z0-9/-]{0,30}$/i.test(value)))return value;
  }}
  return "";
}
export function parseAddress(text){
  const lines=String(text||"").replace(/\r/g,"\n").split("\n").map(x=>x.trim()).filter(Boolean),out={};
  const start=startAddress(lines);let section=[];
  if(start>=0){
    for(let i=start;i<lines.length;i++){
      let line=lines[i];
      if(i>start&&END.test(line))break;
      if(i===start)line=line.replace(/^.*?(?:address|address\s*details|పೂರ್ಣ\s*చిరునామా|పూర్తి\s*చిరునామా|पता)\s*[:\-]?\s*/i,"");
      if(/^To\s*:?$/i.test(line))continue;
      if(/^(?:S\s*\/\s*O|D\s*\/\s*O|W\s*\/\s*O|C\s*\/\s*O|son\s+of|daughter\s+of|wife\s+of|care\s+of)\b/i.test(line)){
        const remainder=line.match(/^(?:S\s*\/\s*O|D\s*\/\s*O|W\s*\/\s*O|C\s*\/\s*O|son\s+of|daughter\s+of|wife\s+of|care\s+of)\b\s*[:\-]?\s*[^,]+,\s*(.+)$/i);
        if(!remainder)continue;
        line=remainder[1].trim();
      }
      section.push(line);
    }
  }
  const addressLines=cleanAddressLines(section);const addressText=addressLines.join("\n");
  const labeledHouse=labeledValue(addressLines,/(?:house\s*(?:number|no\.?)|door\s*(?:number|no\.?)|flat\s*(?:number|no\.?)|h\s*\.?\s*no\.?|मकान\s*(?:संख्या|नं\.?))\s*[:#\-]?\s*([\p{L}\p{N}][\p{L}\p{N}/-]{0,30})/iu,true);
  const unlabeledHouse=addressLines.slice(0,3).map(line=>line.match(/^\s*(\d{1,5}(?:\s*[-/]\s*\d{1,5}){1,2}(?:\s*[-/]\s*[A-Z0-9]{1,6})?)(?=\s*(?:[,;. ]|$))/i)?.[1].replace(/\s*([/-])\s*/g,"$1")).find(value=>value&&!isCalendarDate(value));
  const house=labeledHouse||unlabeledHouse;if(house)add(out,"houseNumber",house,labeledHouse?.9:.78,Boolean(labeledHouse));
  const building=labeledValue(addressLines,/(?:building|apartment|complex)\s*[:#\-]?\s*([\p{L}\p{N}][\p{L}\p{N} .,'’&/-]{1,50})/iu);if(building)add(out,"buildingName",building,.82);
  const street=labeledValue(addressLines,/(?:street|road|cross|lane)\s*[:#\-]?\s*([\p{L}\p{N}][\p{L}\p{N} .,'’&/-]{1,55})/iu);if(street)add(out,"street",street,.82);
  const landmark=labeledValue(addressLines,/(?:landmark|near)\s*[:#\-]?\s*([\p{L}\p{N}][\p{L}\p{N} .,'’&/-]{1,55})/iu);if(landmark)add(out,"landmark",landmark,.84);
  const colony=labeledValue(addressLines,/colony\s*[:#\-]?\s*([\p{L}\p{N}][\p{L}\p{N} .,'’&/-]{1,55})/iu);if(colony)add(out,"colony",colony,.84);
  const locality=labeledValue(addressLines,/(?:locality|area)\s*[:#\-]?\s*([\p{L}\p{N}][\p{L}\p{N} .,'’&/-]{1,55})/iu);if(locality)add(out,"locality",locality,.82);
  const vtc=labeledValue(addressLines,/(?:VTC|village|town|city|गांव|ग्राम|शहर)\s*[:#\-]?\s*([\p{L}][\p{L} .,'’&/-]{1,45})/iu);if(vtc)add(out,"villageTown",vtc,.86);
  const po=labeledValue(addressLines,/(?:post\s*office|P\s*\.\s*O\s*\.?|PO|डाकघर|पोस्ट\s*ऑफिस)\s*[:#\-]?\s*([\p{L}][\p{L} .,'’&/-]{1,45})/iu);if(po)add(out,"postOffice",po,.84);
  const mandal=labeledValue(addressLines,/(?:mandal|taluk|taluka|tehsil|sub[\s-]?district|तहसील)\s*[:#\-]?\s*([\p{L}][\p{L} .,'’&/-]{1,45})/iu);if(mandal)add(out,"talukaName",mandal,.86);
  const district=labeledValue(addressLines,/(?:^|[,;\n])\s*(?:district|dist\.?|जिला)\s*[:#\-]?\s*([\p{L}][\p{L} .,'’&/-]{1,45})/iu);if(district)add(out,"districtCode",district,.88);
  const stateAlias={"Telangana":["తెలంగాణ","तेलंगाना"],"Andhra Pradesh":["ఆంధ్రప్రదేశ్","आंध्र प्रदेश"]};
  const state=STATES.find(name=>new RegExp("(?:^|[^\\p{L}])"+name.replaceAll(" ","\\s+")+"(?:$|[^\\p{L}])","iu").test(addressText))||Object.entries(stateAlias).find(([,aliases])=>aliases.some(alias=>addressText.includes(alias)))?.[0];if(state)add(out,"stateName",state,.9);
  const pinMatch=addressText.match(/(?:PIN(?:\s*Code)?|Postal\s*Code|Pincode|पिन\s*कोड|पिनकोड)\s*[:#\-]?\s*([1-9]\d{5})/i)||addressText.match(/(?:^|\D)([1-9]\d{5})(?:$|\D)/);if(pinMatch&&validPin(pinMatch[1]))add(out,"pincode",pinMatch[1],.9);
  for(const line of lines){if(!/\b(?:mobile|phone|contact)\b|మొబైల్|फोन/i.test(line))continue;const m=line.match(/(?:\+91[\s-]?)?([6-9](?:[\s-]*\d){9})\b/),digits=m?.[1].replace(/\D/g,"");if(digits&&validMobile(digits)){add(out,"mobileNumber",digits,.9);break;}}
  if(addressLines.length){
    // Keep human-readable OCR lines while stripping labels that duplicate parsed data.
    const useful=addressLines.filter(line=>!/^PIN(?:\s*Code)?\s*:/i.test(line)).map(line=>cleanAddressText(line,house)).filter(Boolean);
    const complete=dedupeAddressParts(useful.join(", "));if(complete)add(out,"completeAddress",complete,.78,false);
  }
  // Retain unlabeled address lines as usable locality/landmark evidence without
  // treating VTC or PO as a mandal.
  const known=[out.houseNumber?.value,out.buildingName?.value,out.street?.value,out.landmark?.value,out.colony?.value,out.villageTown?.value,out.postOffice?.value,out.talukaName?.value,out.districtCode?.value,out.stateName?.value,out.pincode?.value].filter(Boolean).map(v=>v.toLowerCase());
  const unlabeled=addressLines.filter(line=>!/^(?:h\s*\.?\s*no|house|door|flat|building|apartment|complex|street|road|cross|lane|landmark|near|colony|locality|area|vtc|village|town|city|post\s*office|po|mandal|taluk|taluka|tehsil|sub[\s-]?district|district|dist\.?|state|pin|details\s+as\s+on)(?:\b|\s*:)/i.test(line)&&!/\b(?:VTC|PO|post\s*office|mandal|taluk|taluka|tehsil|district|dist\.?|state|pin|details\s+as\s+on)\s*:/i.test(line)&&!known.includes(line.toLowerCase())&&!STATES.some(name=>name.toLowerCase()===line.toLowerCase())&&!/^[1-9]\d{5}$/.test(line.replace(/\D/g,""))).map(line=>cleanAddressText(line,house)).filter(line=>line&&!ADDRESS_DATE.test(line));
  if(unlabeled.length){
    const inferredStreet=unlabeled.filter(line=>/\b(?:road|street|cross|lane)$/i.test(line));
    if(inferredStreet.length&&!out.street)add(out,"street",inferredStreet.join(", "),.68,false);
    const inferredColony=unlabeled.filter(line=>/\bcolony\s*$/i.test(line));
    const locality=unlabeled.filter(line=>/\p{L}/u.test(line)&&line.length<=45&&!/^(?:near\b)/i.test(line)&&!inferredStreet.includes(line)&&!inferredColony.includes(line));
    const near=unlabeled.filter(line=>/^near\b/i.test(line));
    if(inferredColony.length&&!out.colony)add(out,"colony",inferredColony.join(", "),.68,false);
    if(locality.length&&!out.locality)add(out,"locality",locality.join(", "),.68,false);
    if(near.length&&!out.landmark)add(out,"landmark",near.join(", "),.68,false);
  }
  return out;
}
