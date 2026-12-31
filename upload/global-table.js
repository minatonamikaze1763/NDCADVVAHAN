"use strict";
(() => {
 const states=new WeakMap(), collator=new Intl.Collator("en-IN",{numeric:true,sensitivity:"base"});
 const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
 const button=(txt,fn)=>{const b=el("button","ndc-table-button",txt);b.type="button";b.onclick=fn;return b;};
 const value=c=>c?.dataset.sortValue??c?.textContent.trim()??"";
 const serial=/^(?:no\.?|row number|serial number|s\.?\s*no\.?|sr\.?\s*no\.?|#|row no\.?|serial(?: no\.?)?)$/i;
 const action=/^(?:actions?|options?|manage)$/i;
 const dateHeader=/date|created|updated|received on|sold on/i;
 function date(v){const m=v.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})(?:\s|$)/);if(m){const d=new Date(+m[3],+m[2]-1,+m[1]);return d.getFullYear()===+m[3]&&d.getMonth()===+m[2]-1&&d.getDate()===+m[1]?d.getTime():NaN;}return /\d{4}/.test(v)?Date.parse(v):NaN;}
 function compare(a,b,isDate){if(isDate){const x=date(a),y=date(b);if(Number.isFinite(x)&&Number.isFinite(y))return x-y;}const numeric=v=>/^-?[₹$]?\s*[\d,]+(?:\.\d+)?%?$/.test(v)?Number(v.replace(/[₹$,\s%]/g,"")):NaN;const x=numeric(a),y=numeric(b);return Number.isFinite(x)&&Number.isFinite(y)?x-y:collator.compare(a,b);}
 let popup=null;
 function close(){if(popup){popup.anchor.setAttribute("aria-expanded","false");popup.panel.remove();popup=null;}}
 document.addEventListener("pointerdown",e=>{if(popup&&!popup.panel.contains(e.target)&&!popup.anchor.contains(e.target))close();},true);
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&popup){const a=popup.anchor;close();a.focus();e.stopPropagation();}},true);
 window.addEventListener("resize",close);window.addEventListener("scroll",e=>{if(popup&&!popup.panel.contains(e.target))close();},true);
 function attach(t){
  const dateFilters=t.closest("[data-ndc-date-filters]")?.dataset.ndcDateFilters!=="off",remoteControls=t.hasAttribute("data-ndc-remote-controls");
  if(states.has(t)||t.closest("[data-ndc-table-exclude]")||!t.tHead||t.tHead.rows.length!==1||t.tBodies.length!==1)return;
  const head=t.tHead.rows[0],body=t.tBodies[0],headers=[...head.cells];if(!headers.length||headers.some(c=>c.colSpan!==1||c.rowSpan!==1))return;
  const names=headers.map(value),existingSerial=names.findIndex(n=>serial.test(n)),dateCols=names.map((n,i)=>dateHeader.test(n)?i:-1).filter(i=>i>=0);
  const wrap=t.parentElement;if(!wrap)return;
  // Existing server pagination remains authoritative; do not hide another subset by default.
  const pagerSelector=".inv-pager,.sale-pager,[data-ndc-source-pager]";
  // Match only a pager belonging to this table, never one after another table.
  function sourcePager(){for(let node=t;node&&node!==document.body;node=node.parentElement){
    for(let sibling=node.nextElementSibling;sibling;sibling=sibling.nextElementSibling){
      if(sibling.matches("[data-ndc-retired-pager]"))continue;
      if(sibling.matches(pagerSelector))return sibling;
      if(sibling.matches("table")||sibling.querySelector("table"))break;
      if(!sibling.matches(".ndc-table-footer,.ndc-table-toolbar,p,small"))break;
    }
    if(node.parentElement?.querySelectorAll("table").length>1)break;
    if(node.matches("section,dialog,main"))break;
  }return null;}
  let remote=!!sourcePager();
  const rowOffset=()=>remote?Math.max(0,Number(t.closest("[data-ndc-row-offset]")?.dataset.ndcRowOffset)||0):0;
  const toolbar=el("div","ndc-table-toolbar"),footer=el("div","ndc-table-footer"),search=el("input","ndc-table-search");search.type="search";search.placeholder="Search table…";search.setAttribute("aria-label","Search all table columns");
  const size=el("select");size.setAttribute("aria-label","Rows per page");for(const n of ["10","25","50","All"])size.add(new Option(n,n));const count=el("span","ndc-table-count");let page=1,sort=-1,dir=1;const filters=new Map();
  const from=el("input"),to=el("input"),dateCol=el("select");from.type=to.type="date";from.setAttribute("aria-label","From date");to.setAttribute("aria-label","To date");dateCol.setAttribute("aria-label","Date column");for(const i of dateCols)dateCol.add(new Option(names[i],String(i)));
  const label=(txt,node)=>{const l=el("label","ndc-table-field",txt);l.append(node);return l;};
  size.classList.add("ndc-table-page-size");const sizeField=label("Rows per page",size);sizeField.classList.add("ndc-table-size-field");if(!remoteControls)toolbar.append(search);toolbar.append(sizeField);if(dateFilters&&dateCols.length)toolbar.append(label("Date field",dateCol),label("From",from),label("To",to));
  const resetLocal=()=>{search.value=from.value=to.value="";filters.clear();sort=-1;page=1;apply();};
   const reset=button(remoteControls?"Reset column filters":"Reset filters",resetLocal);toolbar.append(reset);
  let exportRows=[];
  const csvCell=v=>{let text=String(v??"");if(/^[\s\u0000-\u001f]*[=+@-]/.test(text)&&! /^-?\d+(?:\.\d+)?$/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';};
  const exportButton=el("select","ndc-table-export");
  exportButton.setAttribute("aria-label","Download table");
  for(const [id,title] of [["","Download…"],["csv","CSV"],["xlsx","Excel"],["pdf","PDF"]])exportButton.add(new Option(title,id));
  function exportData(){
   apply();
   const cols=names.map((name,i)=>({name,i})).filter(({name,i})=>name&&!action.test(name)&&!headers[i].hasAttribute("data-no-export")&&!headers[i].hidden);
   const autoSerial=existingSerial<0&&(!t.tFoot||t.tFoot.hasAttribute("data-ndc-totals"));
   return [[...(autoSerial?["#"]:[]),...cols.map(c=>c.name)],...exportRows.map((row,index)=>[...(autoSerial?[index+1+rowOffset()]:[]),...cols.map(c=>{if(c.i===existingSerial)return index+1+rowOffset();const td=cell(row,c.i);return td?.dataset.exportValue??td?.innerText?.trim()??td?.textContent?.trim()??"";})])];
  }
  const filename=()=>{
   const title=t.dataset.exportName||t.caption?.textContent||t.closest("section")?.querySelector("h1,h2,h3")?.textContent||"ndc-table";
   return (title.trim().replace(/[^a-zA-Z0-9_-]+/g,"-").slice(0,80)||"ndc-table")+"-"+new Date().toISOString().slice(0,10);
  };
  function download(blob,ext){
   const url=URL.createObjectURL(blob),link=el("a");link.href=url;link.download=filename()+"."+ext;
   document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  exportButton.onchange=async()=>{
   const format=exportButton.value;exportButton.value="";
   if(!format)return;
   try{
    const data=exportData();
    if(format==="csv"){
     const csv="\uFEFF"+data.map(row=>row.map(csvCell).join(",")).join("\r\n");
     download(new Blob([csv],{type:"text/csv;charset=utf-8"}),"csv");
    }else if(format==="xlsx"){
     if(!window.XLSX)throw Error("Excel export library not available.");
     const book=window.XLSX.utils.book_new();
     window.XLSX.utils.book_append_sheet(book,window.XLSX.utils.aoa_to_sheet(data),"Report");
     const file=window.XLSX.write(book,{type:"array",bookType:"xlsx"});
     download(new Blob([file],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),"xlsx");
    }else if(format==="pdf"){
     const pdfCtor=window.jspdf?.jsPDF;
     if(!pdfCtor)throw Error("PDF export library not available.");
     const pdf=new pdfCtor({orientation:"landscape",unit:"pt",format:"a4"}),width=pdf.internal.pageSize.getWidth(),height=pdf.internal.pageSize.getHeight();
     const usable=width-48,colWidth=usable/data[0].length,lineHeight=17;
     const dealer=await window.NdcDealerPrintHeader?.();
     if(!t.isConnected)return;
     let y=40,page=1;
     const pageHeader=()=>{
      y=40;
      if(!dealer)return;
      pdf.setFont("helvetica","normal");pdf.setFontSize(10);
      for(const value of [dealer.name,dealer.address,dealer.phone,dealer.gstin&&"GSTIN: "+dealer.gstin].filter(Boolean)){
       const lines=pdf.splitTextToSize(String(value).replace(/[^\x20-\x7E]/g," "),usable);
       pdf.text(lines,24,y);y+=lines.length*13;
      }
      y+=8;
     };
     pageHeader();
     const line=(cells,heading=false)=>{
      if(y+lineHeight>height-35){pdf.addPage();page++;pageHeader();}
      pdf.setFont("helvetica",heading?"bold":"normal");pdf.setFontSize(8);
      cells.forEach((value,index)=>{
       const text=String(value??"").replace(/[^\x20-\x7E]/g," ");
       pdf.text(text.slice(0,Math.max(4,Math.floor(colWidth/4))),24+colWidth*index,y,{maxWidth:colWidth-5});
      });y+=lineHeight;
     };
     for(let i=0;i<data.length;i++){if(i===0)line(data[i],true);else line(data[i]);}
     download(pdf.output("blob"),"pdf");
    }
   }catch(error){window.alert("Download unavailable: "+error.message);}
  };
  toolbar.append(exportButton);
  const prev=button("Previous",()=>{page--;apply();}),next=button("Next",()=>{page++;apply();});const pageLabel=el("span","ndc-table-page-label");pageLabel.setAttribute("aria-live","polite");footer.append(count,prev,pageLabel,next);
  // Keep controls outside horizontal scrolling when the table has its own wrapper.
  const isolated=wrap.children.length===1&&wrap!==document.body&&wrap!==document.documentElement;
  if(isolated){wrap.before(toolbar);wrap.after(footer);}else{t.before(toolbar);t.after(footer);}
  if(isolated){wrap.classList.add("ndc-table-scroll");}else{const scroll=el("div","ndc-table-scroll");t.before(scroll);scroll.append(t);}
  t.classList.add("ndc-global-table");const state={toolbar,footer,body,head,apply,resetLocal};states.set(t,state);
  const originalHidden=new WeakMap();const rows=()=>[...body.rows].filter(r=>{const cells=[...r.cells].filter(c=>!c.hasAttribute("data-ndc-serial"));return cells.length===headers.length&&cells.every(c=>c.colSpan===1&&c.rowSpan===1);});
  const cell=(r,i)=>[...r.cells].filter(c=>!c.hasAttribute("data-ndc-serial"))[i];
  if(existingSerial<0&&(!t.tFoot||t.tFoot.hasAttribute("data-ndc-totals"))){const th=el("th","ndc-table-serial","#");th.dataset.ndcSerial="";head.prepend(th);}
  const filterButtons=[];
  function openFilter(i,anchor){
   close();const panel=el("div","ndc-table-filter-panel");panel.setAttribute("role","group");panel.setAttribute("aria-label","Filter "+names[i]);const options=[...new Set(rows().map(r=>value(cell(r,i))))].sort(collator.compare);const chosen=new Set(filters.get(i)||options);const list=el("div","ndc-table-filter-list"),q=el("input");q.type="search";q.placeholder="Find values";q.setAttribute("aria-label","Find filter values");panel.append(el("strong","",names[i]),q);
   function render(){list.replaceChildren();for(const v of options.filter(v=>v.toLowerCase().includes(q.value.toLowerCase()))){const l=el("label","ndc-table-option"),c=el("input");c.type="checkbox";c.checked=chosen.has(v);c.onchange=()=>c.checked?chosen.add(v):chosen.delete(v);l.append(c,document.createTextNode(v||"(Blank)"));list.append(l);}}
   q.oninput=render;panel.append(button("Select all",()=>{options.forEach(v=>chosen.add(v));render();}),button("Clear",()=>{chosen.clear();render();}),list,button("Apply",()=>{if(chosen.size===options.length)filters.delete(i);else filters.set(i,chosen);page=1;close();apply();}));render();
   (anchor.closest("dialog[open]")||document.body).append(panel);popup={panel,anchor};anchor.setAttribute("aria-expanded","true");const rect=anchor.getBoundingClientRect();panel.style.left=Math.max(8,Math.min(rect.left,innerWidth-panel.offsetWidth-8))+"px";panel.style.top=Math.max(8,Math.min(rect.bottom+5,innerHeight-panel.offsetHeight-8))+"px";q.focus();
  }
  headers.forEach((h,i)=>{if(i===existingSerial||action.test(names[i])||!names[i]||h.querySelector("input,button,select"))return;const sortButton=button(names[i],()=>{dir=sort===i?-dir:1;sort=i;page=1;apply();});sortButton.classList.add("ndc-table-sort");const filter=button("⌄",()=>openFilter(i,filter));filter.classList.add("ndc-table-filter");filter.innerHTML='<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 4h18l-7 8v6l-4 2v-8z"/></svg>';filter.title="Filter "+names[i];filter.setAttribute("aria-label",filter.title);filter.setAttribute("aria-expanded","false");sortButton.setAttribute("data-no-action-icon","");filter.setAttribute("data-no-action-icon","");const heading=el("span","ndc-table-heading");heading.append(sortButton,filter);h.replaceChildren(heading);filterButtons.push([i,filter]);});
  function totals(matched){
   if(t.tFoot&&!t.tFoot.hasAttribute("data-ndc-totals"))return;
   const supplied=t.ndcTotals||null;
   const parse=v=>{const x=String(v).trim();if(!/^-?\s*(?:₹|INR|Rs\.?)?\s*[\d,]+(?:\.\d{1,2})?$/i.test(x))return null;const n=Math.round(Number(x.replace(/₹|INR|Rs\.?|,|\s/gi,""))*100);return Number.isSafeInteger(n)?n:null;};
   const sums=names.map((name,i)=>{
    if(Number.isSafeInteger(t.ndcClosingBalance)&&/^balance$/i.test(name))return t.ndcClosingBalance;
    if(i===existingSerial||action.test(name)||/balance|price per|unit price|rate|percent|%|id\b|number|count|qty|quantity/i.test(name))return null;
    const vals=matched.map(r=>value(cell(r,i))).filter(v=>v&&v!=="—"&&v!=="-");
    if(supplied&&Object.prototype.hasOwnProperty.call(supplied,name))return supplied[name];
    if(!/amount|total|debit|credit|receipt|payment|discount|tax|gst|price|charge|cost|fee|₹|\(inr\)/i.test(name)&&!vals.some(v=>/₹|INR|Rs\./i.test(v)))return null;
    if(!vals.length||vals.some(v=>parse(v)===null))return null;
    return vals.reduce((n,v)=>n+parse(v),0);
   });
   if(!sums.some(n=>n!==null)){if(t.tFoot?.hasAttribute("data-ndc-totals"))t.tFoot.remove();return;}
   const foot=t.tFoot||t.createTFoot();foot.dataset.ndcTotals="";const row=foot.rows[0]||foot.insertRow();const auto=existingSerial<0;
   const cells=[...(auto?[null]:[]),...sums];const labelIndex=auto?0:Math.max(0,cells.findIndex(n=>n===null));
   const label=remote&&!supplied?"Loaded totals":"Total";
   cells.forEach((n,i)=>{const c=row.cells[i]||row.insertCell();const txt=n===null?(i===labelIndex?label:""):new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"}).format(n/100);if(c.textContent!==txt)c.textContent=txt;c.style.fontWeight="700";c.style.background="var(--panel2)";c.style.borderTop="2px solid var(--gold2)";if(n!==null)c.style.textAlign="right";});
  }
  function apply(){
   if(!t.isConnected)return;const source=sourcePager();remote=!!source;sizeField.hidden=remote;footer.hidden=remote;prev.hidden=next.hidden=remote;if(source)source.classList.add("ndc-table-source-pager");const all=t.getAttribute("aria-busy")==="true"?[]:rows().filter(r=>!r.classList.contains("inv-report-skeleton-row"));for(const r of all){if(!originalHidden.has(r))originalHidden.set(r,r.hidden);if(existingSerial<0&&(!t.tFoot||t.tFoot.hasAttribute("data-ndc-totals"))&&!r.querySelector("[data-ndc-serial]")){const c=el("td","ndc-table-serial");c.dataset.ndcSerial="";r.prepend(c);}}
   const query=search.value.trim().toLowerCase(),lo=from.value?new Date(from.value+"T00:00:00").getTime():-Infinity,hi=to.value?new Date(to.value+"T23:59:59.999").getTime():Infinity;
   let matched=all.filter(r=>!originalHidden.get(r)&&(!query||r.textContent.toLowerCase().includes(query))&&[...filters].every(([i,set])=>set.has(value(cell(r,i))))&&(!dateFilters||!(from.value||to.value)||(()=>{const d=date(value(cell(r,+dateCol.value)));return d>=lo&&d<=hi;})()));
   if(sort>=0)matched.sort((a,b)=>dir*compare(value(cell(a,sort)),value(cell(b,sort)),dateCols.includes(sort)));
   totals(matched);
   exportRows=matched;exportButton.disabled=!matched.length;exportButton.title=remote?"Download only currently loaded rows":"Download all matching rows";
   const n=remote||size.value==="All"?Math.max(1,matched.length):+size.value,max=Math.max(1,Math.ceil(matched.length/n));page=Math.max(1,Math.min(page,max));const start=(page-1)*n,visible=new Set(matched.slice(start,start+n));
   for(const r of all){const hidden=!visible.has(r);if(r.hidden!==hidden)r.hidden=hidden;}
   matched.forEach((r,i)=>{const c=existingSerial<0?r.querySelector("[data-ndc-serial]"):cell(r,existingSerial);if(c&&!c.querySelector("input,button")&&c.textContent!==String(rowOffset()+i+1))c.textContent=String(rowOffset()+i+1);});
   {const ordered=[...matched,...all.filter(r=>!matched.includes(r))];if(ordered.some((r,i)=>r!==all[i]))for(const r of ordered)body.append(r);}
   headers.forEach((h,i)=>{if(i===sort)h.setAttribute("aria-sort",dir===1?"ascending":"descending");else h.removeAttribute("aria-sort");});for(const [i,b] of filterButtons)b.classList.toggle("active",filters.has(i));
   count.textContent=(matched.length?start+1:0)+"–"+Math.min(start+n,matched.length)+" of "+matched.length+" records";const pageText="Showing page "+page+" / "+max;if(pageLabel.textContent!==pageText)pageLabel.textContent=pageText;prev.disabled=page===1;next.disabled=page===max;
  }
  for(const control of [search,size,from,to,dateCol])control.addEventListener(control===search?"input":"change",()=>{page=1;apply();});apply();
 }
 let queued=false;const tracked=new Set();
 function scan(){queued=false;for(const t of tracked){const s=states.get(t);if(!t.isConnected||s.body!==t.tBodies[0]||s.head!==t.tHead?.rows[0]){s.toolbar.remove();s.footer.remove();states.delete(t);tracked.delete(t);}}for(const t of document.querySelectorAll("table")){if(!states.has(t)){attach(t);if(states.has(t))tracked.add(t);}else states.get(t).apply();}}
 function schedule(){if(!queued){queued=true;requestAnimationFrame(scan);}}
 new MutationObserver(records=>{if(records.some(r=>{const n=r.target.nodeType===1?r.target:r.target.parentElement;return n?.closest("tbody")||[...r.addedNodes,...r.removedNodes].some(x=>x.nodeType===1&&(x.matches("table,tbody,thead,.inv-pager,.sale-pager,[data-ndc-source-pager]")||x.querySelector("table")));}))schedule();}).observe(document.body,{childList:true,subtree:true,characterData:true});
 window.NdcTable={refresh:schedule,enhance:attach,resetLocal:t=>states.get(t)?.resetLocal()};schedule();
})();