import {parsePan} from "./pan-parser.js";
import {parseAddress} from "./address-parser.js";

// Read only explicit identity labels or address blocks; never interpret an
// account, voter or passport number as Aadhaar/PAN.
export function parseSecondary(text){
  const source="Secondary address proof", raw=String(text||"");
  const identity=parsePan(raw), out={};
  for(const key of ["customerName","careOfName","dateOfBirth"]){
    if(identity[key])out[key]={...identity[key],source};
  }
  if(/(?:^|\n)\s*(?:residential\s+|permanent\s+|customer\s+|service\s+)?address\s*[:\-]/i.test(raw)){
    for(const [key,entry] of Object.entries(parseAddress(raw))){
      out[key]={...entry,source};
    }
  }
  return out;
}
