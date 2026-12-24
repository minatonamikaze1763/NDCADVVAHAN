"use strict";
// TVS DMS V501 exports may be tab-separated text even when named .xls.
// TVS VIN year = position 10, month = position 12.
// https://www.team-bhp.com/forum/attachments/buying-car/1624523d1490871442-article-find-your-cars-date-manufacture-vin-vin.pdf#page=97
(function (scope, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (scope) scope.NDCTvsDmsGrn = api;
})(typeof window !== "undefined" ? window : null, function () {
  const codes = "ABCDEFGHJKLMNPRSTVWXY123456789";
  const YEAR_MAP = Object.fromEntries([...codes].map((code, i) => [code, 2010 + i]));
  const MONTH_MAP = Object.freeze({ A:"01",B:"02",C:"03",D:"04",E:"05",F:"06",G:"07",H:"08",K:"09",L:"10",N:"11",P:"12" });
  const norm = value => String(value == null ? "" : value).normalize("NFKC").trim();
  const key = value => norm(value).toLowerCase().replace(/[^a-z0-9]/g,"");
  const engineKey = value => norm(value).toUpperCase().replace(/[^A-Z0-9]/g,"");
  const aliases = {
    chassisNumber:["Frame No","Frame Number","Chassis No","Chassis Number","VIN"],
    engineNumber:["Engine No","Engine Number","Motor No"],
    vehicleModel:["Veh Model","Vehicle Model"],
    variant:["Veh Category","Vehicle Category"],
    vehicleColor:["Veh Color","Veh Colour","Vehicle Colour","Vehicle Color"],
    series:["Series","Vehicle Series"],
    hsnCode:["HSN","HSN Code","HSN/SAC","HSN Number"],
    manufacturingMonthYear:["Manufacturing Month / Year","Manufacturing Month/Year","Mfg Month/Year","Manufacture Month Year"]
  };
  function parseDelimited(source, separator) {
    const rows=[];let row=[],cell="",quote=false;
    const text=String(source).replace(/^\uFEFF/,"");
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(quote){
        if(c==='"'&&text[i+1]==='"'){cell+='"';i++;}
        else if(c==='"')quote=false;else cell+=c;
      }else if(c==='"'&&cell==="")quote=true;
      else if(c===separator){row.push(cell);cell="";}
      else if(c==="\r"||c==="\n"){
        if(c==="\r"&&text[i+1]==="\n")i++;
        row.push(cell);if(row.some(x=>norm(x)))rows.push(row);
        row=[];cell="";
      }else cell+=c;
    }
    if(quote)throw Error("Unclosed quoted field in TVS DMS export.");
    row.push(cell);if(row.some(x=>norm(x)))rows.push(row);
    return rows;
  }
  function inspectHeader(rows){
    for(let i=0;i<Math.min(30,rows.length);i++){
      const header=rows[i],columns={};
      for(const [field,names] of Object.entries(aliases)){
        const options=new Set(names.map(key));
        columns[field]=header.findIndex(x=>options.has(key(x)));
      }
      if(["chassisNumber","engineNumber","vehicleModel","variant","vehicleColor","series"].every(k=>columns[k]>=0))return {line:i,columns};
    }
    return null;
  }
  function decodeVin(vin){
    const v=norm(vin).toUpperCase();
    if(!/^MD6[A-Z0-9]{14}$/.test(v))throw Error("TVS chassis must be a 17-character MD6 VIN.");
    const year=YEAR_MAP[v[9]],month=MONTH_MAP[v[11]];
    if(!year||!month)throw Error("Unknown TVS manufacturing year/month VIN code.");
    return month+"/"+year;
  }
  function normalizeManufacturingMonth(value){
    const s=norm(value);if(!s)return "";
    let m=s.match(/^(\d{1,2})[\/-](\d{4})$/);
    if(!m){const ymd=s.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/);if(ymd)m=[s,ymd[2],ymd[1]];}
    if(!m||+m[1]<1||+m[1]>12)throw Error("Invalid provided manufacturing month/year.");
    return m[1].padStart(2,"0")+"/"+m[2];
  }
  function mapRows(rows){
    const header=inspectHeader(rows);
    if(!header)return {recognized:false,rows:[],invalid:[],duplicateInFile:0};
    const {line,columns}=header,valid=[],invalid=[],seenChassis=new Set(),seenEngines=new Set();
    let duplicateInFile=0,electric=0,inferredManufacturing=0,providedHsn=0;
    const get=(cells,k)=>columns[k]>=0?norm(cells[columns[k]]):"";
    for(let i=line+1;i<rows.length;i++){
      const cells=rows[i],record={};if(cells.every(x=>!norm(x)))continue;
      try{
        record.chassisNumber=get(cells,"chassisNumber").toUpperCase();
        record.engineNumber=get(cells,"engineNumber").toUpperCase();
        record.vehicleModel=get(cells,"vehicleModel");
        record.variant=get(cells,"variant");
        record.vehicleColor=get(cells,"vehicleColor");
        const series=get(cells,"series").toUpperCase().replace(/[^A-Z0-9]/g,"");
        if(!record.chassisNumber||!record.engineNumber||!record.vehicleModel||!record.variant||!record.vehicleColor||!series)throw Error("Missing chassis, engine, model, category, colour or series.");
        const engine=engineKey(record.engineNumber);
        if(!engine||record.engineNumber.length>100)throw Error("Invalid engine number.");
        const vinMonthYear=decodeVin(record.chassisNumber);
        if(seenChassis.has(record.chassisNumber)||seenEngines.has(engine)){duplicateInFile++;continue;}
        const ev=series.includes("IQUBE")||/ORBIT[OE]R/.test(series);
        record.fuelType=ev?"electric":"petrol";
        const hsn=get(cells,"hsnCode");
        record.hsnCode=hsn||(ev?"87112060":"87112019");
        if(!/^\d{4,8}$/.test(record.hsnCode))throw Error("HSN must be 4–8 digits.");
        const supplied=get(cells,"manufacturingMonthYear");
        record.manufacturingMonthYear=supplied?normalizeManufacturingMonth(supplied):vinMonthYear;
        if(!supplied)inferredManufacturing++;
        if(hsn)providedHsn++;
        if(ev)electric++;
        seenChassis.add(record.chassisNumber);seenEngines.add(engine);
        valid.push(record);
      }catch(e){invalid.push({row:i+1,chassis:record.chassisNumber||"",reason:e.message});}
    }
    return {recognized:true,rows:valid,invalid,duplicateInFile,electric,petrol:valid.length-electric,inferredManufacturing,providedHsn,headerRow:line+1};
  }
  function parse(source){
    const text=String(source);
    if(text.includes("\u0000")||text.slice(0,128).includes("\uFFFD"))throw Error("Binary Excel detected. Use the Excel reader or a text V501 export.");
    return mapRows(parseDelimited(text,text.slice(0,4000).includes("\t")?"\t":","));
  }
  function toCanonicalCsv(rows,fields){
    const escape=v=>'"'+String(v==null?"":v).replace(/"/g,'""')+'"';
    return "\uFEFF"+[fields.map(f=>escape(f.label)).join(","),...rows.map(row=>fields.map(f=>escape(row[f.key]||"")).join(","))].join("\r\n")+"\r\n";
  }
  return {parse,mapRows,parseDelimited,decodeVin,toCanonicalCsv,YEAR_MAP,MONTH_MAP};
});
