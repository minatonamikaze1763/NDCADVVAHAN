import {validAadhaar,validMobile,validPin} from "../validators.js";

const add=(out,key,value,confidence=.72,label=true)=>{if(value!==undefined&&value!==null&&String(value).trim())out[key]={value:String(value).trim(),source:"Aadhaar",confidence,labeled:label};};
const normalize=value=>String(value||"").replace(/\s+/g," ").trim();
const NOISE=/^(?:uidai|unique identification authority|government of india|aadhaar(?: card)?|my aadhaar|download|instructions?|visit|help@|www\.|signature|digitally signed|your aadhaar|enrol(?:ment|lment)|vid\b|virtual id\b|scan\b)/i;
const RELATION=/^\s*(S\s*\/\s*O|D\s*\/\s*O|W\s*\/\s*O|C\s*\/\s*O|son\s+of|daughter\s+of|wife\s+of|care\s+of)\s*[:\-]?\s*(.*)$/i;
function cleanPerson(value){
  const text=normalize(value).replace(/^(?:english\s*[:\-]?\s*)/i,"").replace(/\s+(?:date of birth|dob|gender|address|aadhaar|uidai|house|door|street|locality|village|town|city|mandal|taluk|district|state|pin|mobile|vid)\b.*$/i,"").trim();
  if(text.length<2||text.length>70||NOISE.test(text)||RELATION.test(text)||/[\d@#$%_<>|{}\[\]\\]/.test(text))return "";
  const words=text.split(/\s+/);if(words.length>6||words.some(w=>w.length>25)||!/[A-Za-z]/.test(text))return "";
  return text.replace(/^[,;:.\-]+|[,;:.\-]+$/g,"").trim();
}
function extractRelation(lines){
  for(let i=0;i<lines.length;i++){
    const line=lines[i];let m=line.match(RELATION);
    if(!m)m=line.match(/^\s*((?:father(?:'s)?\s+name|guardian(?:'s)?\s+name|relationship(?:\s+name)?))\s*[:\-]?\s*(.*)$/i);
    if(!m)continue;
    const prefix=m[1]||"",explicitLabel=/father|guardian|relationship/i.test(prefix);
    const raw=cleanPerson(m[2]||m[1])||(lines[i+1]&&!NOISE.test(lines[i+1])?cleanPerson(lines[i+1]):"");
    if(!raw)continue;
    const type=explicitLabel?(/guardian/i.test(prefix)?"Guardian's Name":"Father's Name"):(/^S\s*\/|^son/i.test(prefix)?"S/O":/^D\s*\/|^daughter/i.test(prefix)?"D/O":/^W\s*\/|^wife/i.test(prefix)?"W/O":"C/O");
    return {type,name:raw,explicitLabel};
  }
  return null;
}
function namedCandidates(lines){
  const candidates=[];
  for(let i=0;i<lines.length;i++){
    const line=lines[i],label=line.match(/^\s*(?:name(?:\s+of\s+(?:resident|holder|cardholder))?|resident\s+name)\s*[:\-]?\s*(.*)$/i);
    if(label){const value=cleanPerson(label[1])||(lines[i+1]?cleanPerson(lines[i+1]):"");if(value)candidates.push({value,confidence:.93,source:"explicit-name"});}
  }
  const to=lines.findIndex(x=>/^to\s*:?$/i.test(x));
  if(to>=0){
    for(let i=to+1;i<Math.min(lines.length,to+8);i++){
      const line=lines[i];if(/^(?:address|aadhaar|uidai|enrol(?:ment|lment)|government of india|unique identification)/i.test(line))break;
      if(RELATION.test(line))break;
      const value=cleanPerson(line);if(value){candidates.push({value,confidence:.88,source:"recipient"});break;}
    }
  }
  const dobIndex=lines.findIndex(x=>/(?:DOB|Date\s+of\s+Birth|जन्म\s*तिथि|పుట్టిన\s*తేది)/i.test(x));
  if(dobIndex>=0){
    for(let i=dobIndex-1;i>=Math.max(0,dobIndex-4);i--){
      const value=cleanPerson(lines[i]);if(value){candidates.push({value,confidence:.85,source:"card"});break;}
    }
  }
  return candidates;
}
function bestName(lines){
  const candidates=namedCandidates(lines);if(!candidates.length)return null;
  const groups=new Map();for(const item of candidates){const key=item.value.toLowerCase();const found=groups.get(key)||{...item,count:0};found.count++;found.confidence=Math.max(found.confidence,item.confidence);groups.set(key,found);}
  return [...groups.values()].sort((a,b)=>(b.confidence+(b.count>1?.06:0))-(a.confidence+(a.count>1?.06:0)))[0];
}
function validDateValue(all){
  const found=all.match(/(?:DOB|Date\s+of\s+Birth|जन्म\s*तिथि|పుట్టిన\s*తేది)\s*[:\-]?\s*(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4})/i);if(!found)return "";
  const parts=found[1].match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);const value=`${parts[3]}-${parts[2].padStart(2,"0")}-${parts[1].padStart(2,"0")}`;
  const date=new Date(value+"T00:00:00Z");return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value?value:"";
}
export function parseAadhaar(text){
  const out={},lines=String(text||"").split(/\r?\n/).map(normalize).filter(Boolean),all=lines.join("\n");
  const name=bestName(lines);if(name)add(out,"customerName",name.value,name.confidence);
  const dob=validDateValue(all);if(dob)add(out,"dateOfBirth",dob,.88);else{const year=all.match(/(?:Year\s+of\s+Birth|जन्म वर्ष)\s*[:\-]?\s*((?:19|20)\d{2})/i);if(year)add(out,"birthYear",year[1],.72);}
  const dobLine=lines.findIndex(x=>/(?:DOB|Date\s+of\s+Birth|जन्म\s*तिथि|పుట్టిన\s*తేది)/i.test(x));
  const cardGender=dobLine>=0?lines.slice(dobLine,dobLine+5).map(x=>x.match(/\b(FEMALE|MALE|TRANSGENDER|OTHER)\b/i)).find(Boolean):null;
  const gender=all.match(/(?:Gender|लिंग|లింగము|లింగం)\s*[:\-]?\s*(FEMALE|MALE|TRANSGENDER|OTHER|F|M|महिला|पुरुष|ట్రాన్స్?జెండర్|స్త్రీ|పురుషుడు)/i)||lines.map(x=>x.match(/^\s*(?:పురుషుడు|స్త్రీ)\s*\/\s*(FEMALE|MALE|TRANSGENDER|OTHER)\s*$/i)||x.match(/^\s*(FEMALE|MALE|TRANSGENDER|OTHER|महिला|पुरुष|స్త్రీ|పురుషుడు)\s*$/i)).find(Boolean)||cardGender;
  if(gender){const raw=gender[1],normalized=/^(?:F|female|महिला|స్త్రీ)$/i.test(raw)?"Female":/transgender|ట్రాన్స్/i.test(raw)?"Other":/other/i.test(raw)?"Other":"Male";add(out,"gender",normalized,.88);}

  const relation=extractRelation(lines);if(relation){add(out,"relationshipType",relation.type,.88);if(["S/O","D/O","Father's Name"].includes(relation.type))add(out,"fatherName",relation.name,.88);else if(relation.type==="W/O")add(out,"spouseName",relation.name,.85);else add(out,"careOfName",relation.name,.85);}
  for(const line of lines){
    if(!/\b(?:mobile|mobile\s*(?:no|number)|phone|phone\s*(?:no|number)|contact)\b|మొబైల్|फोन/i.test(line))continue;
    const match=line.match(/(?:\+91[\s-]?)?([6-9](?:[\s-]*\d){9})\b/);const digits=match?.[1].replace(/\D/g,"");if(digits&&validMobile(digits)){add(out,"mobileNumber",digits,.9);break;}
  }
  const masked=all.match(/(?:aadhaar(?:\s*(?:number|no\.?))?|your\s+aadhaar\s+no\.?)\s*[:#\-]?\s*(?:X{4}|\*{4})[\s-]*(?:(?:X{4}|\*{4})[\s-]*){1,2}(\d{4})/i)||(/\b(?:aadhaar|uidai)\b/i.test(all)?all.match(/(?:X{4}|\*{4})[\s-]*(?:(?:X{4}|\*{4})[\s-]*){1,2}(\d{4})/i):null);
  if(masked)add(out,"aadhaarLast4",masked[1],.9);
  else{
    for(let i=0;i<lines.length;i++){
      const line=lines[i];if(/\b(?:mobile|phone|contact|vid|virtual\s+id|enrol(?:ment|lment)|pin(?:code)?|dob|birth|year|invoice)\b/i.test(line))continue;
      let match=line.match(/(?:aadhaar(?:\s*(?:number|no\.?))?|your\s+aadhaar\s+no\.?)\s*[:#\-]?\s*((?:\d[\s-]*){12})/i);
      if(!match&&/\b(?:aadhaar|uidai)\b/i.test(line)&&lines[i+1]&&!/\b(?:vid|enrol|mobile|pin)\b/i.test(lines[i+1]))match=lines[i+1].match(/((?:\d[\s-]*){12})/);
      const digits=match?.[1].replace(/\D/g,"");if(digits&&validAadhaar(digits)){add(out,"aadhaarNumber",digits,.9);break;}
    }
  }
  let pin=all.match(/(?:PIN(?:\s*Code)?|Postal\s*Code|Pincode)\s*[:#\-]?\s*([1-9]\d{5})/i);
  if(!pin&&/\b(?:address|village|town|city|mandal|taluk|district|state|postal|pin)\b/i.test(all))pin=lines.map(line=>!/^\s*(?:mobile|phone|vid|virtual|enrol)/i.test(line)?line.match(/(?:^|\D)([1-9]\d{5})(?:$|\D)/):null).find(Boolean);
  if(pin&&validPin(pin[1]))add(out,"pincode",pin[1],.84);
  return out;
}
