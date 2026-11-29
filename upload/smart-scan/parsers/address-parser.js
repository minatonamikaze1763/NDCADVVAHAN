const add=(out,key,value,confidence=.65)=>{if(value)out[key]={value:String(value).trim(),source:"Aadhaar",confidence,labeled:true};};
function cleanAddressLines(lines){
  const seen=new Set(),clean=[];
  for(const raw of lines){
    const line=String(raw||"").replace(/\s+/g," ").trim();
    if(!line||/^(?:uidai|unique identification authority|government of india|aadhaar(?: card)?|my aadhaar|download|instructions?|visit|help@|www\.)\b/i.test(line))continue;
    if(/(?:www\.|help@|download|scan (?:this|the)|verify online|government of india|unique identification authority|uidai|aadhaar|update your details|helpline|toll.?free|do not share|not a proof|instructions?)/i.test(line))continue;
    if(/(?:\d[\s-]*){12}/.test(line)||/(?:\d[\s-]*){16}/.test(line))continue;
    const useful=[...line].filter(char=>/[\p{L}\p{N}]/u.test(char)).length;
    const allowed=[...line].filter(char=>/[\p{L}\p{N}\s.,/#()'’&:-]/u.test(char)).length;
    if(useful<3||allowed/line.length<.82)continue;
    const key=line.toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
    if(!key||seen.has(key))continue;
    seen.add(key);clean.push(line);
  }
  return clean;
}
const STATES=["Andhra Pradesh","Arunachal Pradesh","Assam","Bihar","Chhattisgarh","Goa","Gujarat","Haryana","Himachal Pradesh","Jharkhand","Karnataka","Kerala","Madhya Pradesh","Maharashtra","Manipur","Meghalaya","Mizoram","Nagaland","Odisha","Punjab","Rajasthan","Sikkim","Tamil Nadu","Telangana","Tripura","Uttar Pradesh","Uttarakhand","West Bengal","Delhi","Jammu and Kashmir","Ladakh","Puducherry","Chandigarh"];
export function parseAddress(text){
  const all=String(text||"").replace(/\r/g,"\n"),lines=all.split("\n").map(x=>x.trim()).filter(Boolean),out={};
  const start=lines.findIndex(x=>/\b(address|पता|పూర్తి చిరునామా|ಪೂರ್ಣ ವಿಳಾಸ)\b/i.test(x));
  const stop=/^\s*(?:name|date of birth|dob|gender|aadhaar number|aadhaar no|uidai|instructions?)\b/i;
  const inline=start>=0?(lines[start].match(/(?:address|पता|పూర్తి చిరునామా|ಪೂರ್ಣ ವಿಳಾಸ)\b\s*[:#\-]?\s*(.*)$/i)?.[1]?.trim()||""):"";
  const section=start>=0?[...(inline?[inline]:[]),...lines.slice(start+1,start+13)].filter(line=>!stop.test(line)):[];
  const addressLines=cleanAddressLines(section);
  const addressText=addressLines.length?addressLines.join("\n"):all;
  let pin=addressText.match(/(?:PIN(?:\s*Code)?|Postal\s*Code|Pincode)\s*[:#\-]?\s*([1-9]\d{5})/i);
  if(!pin){
    const hasAddressContext=/\b(?:address|village|town|city|mandal|taluk|district|state|postal|pin)\b/i.test(addressText);
    if(hasAddressContext)pin=(addressLines.length?addressLines:lines).map(line=>line.match(/(?:^|\D)([1-9]\d{5})(?:$|\D)/)).find(Boolean);
  }
  if(pin)add(out,"pincode",pin[1],.78);
  const rules=[
    ["houseNumber",/(?:house\s*(?:number|no\.?)?|door\s*(?:number|no\.?)?|flat\s*(?:number|no\.?)?|h\.?\s*no\.?)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9/-]{0,23})/i],
    ["districtCode",/(?:district|dist\.?)\s*[:#\-]?\s*([A-Z][A-Z .'-]{2,40})/i],
    ["talukaName",/(?:mandal|taluk|taluka|tehsil)\s*[:#\-]?\s*([A-Z][A-Z .'-]{2,40})/i],
    ["villageTown",/(?:village|town|city|post office|post)\s*[:#\-]?\s*([A-Z][A-Z .'-]{2,40})/i],
    ["landmark",/(?:street|locality|colony|area|landmark)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9 .,'/-]{2,60})/i]
  ];
  for(const [field,re] of rules){const match=addressText.match(re)||(field==="houseNumber"?all.match(re):null);if(match)add(out,field,match[1],.68);}
  const state=STATES.find(name=>new RegExp("\\b"+name.replaceAll(" ","\\s+")+"\\b","i").test(addressText));
  if(state)add(out,"stateName",state,.78);
  if(addressLines.length){
    const address=addressLines.join(", ").replace(/\b\d{4}\s?\d{4}\s?\d{4}\b/g,"").trim();
    if(address)out.completeAddress={value:address,source:"Aadhaar",confidence:.68,labeled:true};
  }
  if(!out.completeAddress){
    const fallback=cleanAddressLines(lines.filter(line=>/\b(?:S\/?O|D\/?O|W\/?O|C\/?O|HOUSE|DOOR|VILLAGE|MANDAL|DISTRICT|PIN|TELANGANA|ANDHRA PRADESH)\b/i.test(line)));
    if(fallback.length)out.completeAddress={value:fallback.join(", "),source:"Aadhaar",confidence:.55,labeled:false};
  }
  return out;
}
