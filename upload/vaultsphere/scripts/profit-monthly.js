(function(root,factory){
 const api=factory();
 if(typeof module==="object"&&module.exports)module.exports=api;
 else root.VaultProfitMonthly=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 const currentFY=today=>{const d=String(today||"");return Number(d.slice(0,4))-(Number(d.slice(5,7))<4?1:0);};
 const label=month=>{const [y,m]=String(month).split("-").map(Number);return new Date(Date.UTC(y,m-1,1)).toLocaleString("en-IN",{month:"short",year:"2-digit",timeZone:"UTC"});};
 const isValid=rows=>Array.isArray(rows)&&rows.every(row=>row&&/^\d{4}-(0[1-9]|1[0-2])$/.test(row.month)&&["income","expenses","netProfit"].every(field=>Number.isSafeInteger(row[field]))&&row.netProfit===row.income-row.expenses);
 const monthRange=month=>{
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month)))throw Error("Invalid month");
  const [year,number]=month.split("-").map(Number),last=new Date(Date.UTC(year,number,0)).getUTCDate();
  return {from:month+"-01",to:month+"-"+String(last).padStart(2,"0")};
 };
 function mount({section,yearSelect,caption,status,canvas,table,now,formatMoney,years}){
  let chart=null;
  const current=currentFY(now),available=new Set([current,...(years||[])]);
  for(let n=1;n<=5;n++)available.add(current-n);
  yearSelect.replaceChildren();
  [...available].filter(y=>Number.isInteger(y)&&y>=1900&&y<=current).sort((a,b)=>b-a).forEach(y=>yearSelect.add(new Option(y+"–"+String(y+1).slice(-2),String(y))));
  yearSelect.value=String(current);
  const setVisible=visible=>{section.hidden=!visible;if(!visible){if(chart)chart.destroy();chart=null;status.textContent="";}};
  const draw=(rows,fy)=>{
   if(chart)chart.destroy();chart=null;
   table.tBodies[0].replaceChildren();table.tFoot.replaceChildren();
   if(!isValid(rows)){status.textContent="Monthly P&L data unavailable. Refresh the report.";return;}
   let income=0,expenses=0,net=0;
   for(const r of rows){
    const tr=document.createElement("tr");
    for(const value of [label(r.month),formatMoney(r.income),formatMoney(r.expenses),formatMoney(r.netProfit)]){
     const cell=document.createElement("td");cell.textContent=value;tr.append(cell);
    }
    if(r.netProfit<0)tr.lastChild.classList.add("accounting-negative");
    table.tBodies[0].append(tr);income+=r.income;expenses+=r.expenses;net+=r.netProfit;
   }
   const foot=table.tFoot.insertRow();
   for(const value of ["Total",formatMoney(income),formatMoney(expenses),formatMoney(net)])foot.insertCell().textContent=value;
   caption.textContent="FY "+fy+"–"+String(fy+1).slice(-2)+" · "+rows.length+" month(s) · Classified Profit & Loss postings, including reversals.";
   if(!rows.length){status.textContent="No months in this period.";return;}
   if(typeof globalThis.Chart!=="function"){status.textContent="Chart library unavailable. Monthly figures are shown below.";return;}
   status.textContent="";
   chart=new globalThis.Chart(canvas,{type:"bar",data:{labels:rows.map(r=>label(r.month)),datasets:[
    {label:"Income",data:rows.map(r=>r.income/100),backgroundColor:"#51b98b",borderRadius:4},
    {label:"Expenses",data:rows.map(r=>r.expenses/100),backgroundColor:"#e58a76",borderRadius:4},
    {label:"Net profit / loss",data:rows.map(r=>r.netProfit/100),backgroundColor:"#d7b268",borderRadius:4}
   ]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{labels:{color:"#ddd5c6"}}},scales:{
    x:{ticks:{color:"#b6b0a5"},grid:{display:false}},
    y:{beginAtZero:true,ticks:{color:"#b6b0a5",callback:value=>"₹"+Number(value).toLocaleString("en-IN")},grid:{color:"rgba(160,150,130,.14)"}}
   }}});
  };
  return {setVisible,draw,year:()=>Number(yearSelect.value)};
 }
 return {currentFY,label,isValid,monthRange,mount};
});
