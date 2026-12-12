"use strict";
(() => {
  const attr="data-ndc-action-icon";
  // Match more specific actions first. The icon is decorative and never changes the label.
  const rules=[
    [/export.*excel|xlsx|spreadsheet/,"excel"],[/\bpdf\b/,"pdf"],[/\bcsv\b/,"csv"],
    [/\bprint/,"print"],[/\bdownload|\bzip\b/,"download"],[/\bupload|\bimport|choose file|browse file|attach/,"upload"],
    [/add.*customer|new customer|create customer/,"customer"],[/add.*branch|new branch/,"branch"],
    [/\b(add|new|create)\b/,"add"],[/\bsave|finali[sz]e|submit|apply changes/,"save"],
    [/\bsearch|\bfind|lookup/,"search"],[/\brefresh|\breload|\bretry/,"refresh"],
    [/\bdelete|\bdiscard/,"delete"],[/\bremove|clear all|deselect/,"remove"],
    [/\bcancel sale|reverse|\breturn/,"return"],[/\bcancel|\bclose|dismiss/,"close"],
    [/\bedit|\bmodify|\bchange|rename/,"edit"],[/\btransfer|\bmove/,"transfer"],
    [/\bprevious|\bback/,"left"],[/\bnext|\bcontinue/,"right"],[/\bconfirm|\bapprove|\bselect|\bapply|\bverify|\bdone|keep editing/,"check"],
    [/\bhistory|\bactivity/,"history"],[/\bsettings|preferences/,"settings"],[/log out|logout|sign out/,"logout"],[/sign in|login/,"login"],
    [/\bvehicle/,"vehicle"],[/\baccessories|\baccessory|\bmasters|\bstock|\binventory/,"box"],
    [/\bgrn\b|\breceipt|\binvoice|\bchallan|\bsales?\b/,"receipt"],[/\breport|analytics|dashboard/,"chart"],
    [/\bcamera|capture|photo/,"camera"],[/\bpreview|\bview|\bshow|\bopen/,"eye"],[/\bshare/,"share"],[/\bcopy/,"copy"],
    [/\bfilter|\bsort/,"filter"],[/\bdate|\bperiod/,"calendar"],[/\bpayment|\baccount|\bledger|\bwallet|\bfinance/,"money"],
    [/\bhelp|\bsupport|\babout/,"help"],[/\bhome|workspace/,"home"],[/password|\block/,"lock"],[/\bscan|\bextract/,"scan"],
    [/\bzoom/,"zoom"],[/\brotate/,"rotate"],[/\bbranch/,"branch"],[/\blist|\bdetails|\bregister/,"list"],[/\bdocument|\bfile/,"file"]
  ];
  const existing='svg,img,canvas,[data-icon],[role="img"],i[class*="icon"],span[class*="icon"],.material-icons,.material-symbols-outlined';
  const queue=new Set();let scheduled=false;
  function update(button){
    if(!button.isConnected)return;
    const label=(button.textContent||"").trim().replace(/\s+/g," ");
    // Preserve native icon-only controls, glyph arrows and existing artwork.
    if(!label||button.matches(".result-row,[data-no-action-icon]")||button.querySelector(existing)||
      /^[+＋×✕✖✓✔‹›«»←→↑↓↗↻⟳−–…⋮]/u.test(label)||
      /^[^\p{L}\p{N}]+$/u.test(label)){
      button.removeAttribute(attr);return;
    }
    if(!button.hasAttribute(attr)){
      const before=getComputedStyle(button,"::before"),after=getComputedStyle(button,"::after");
      const hasIcon=style=>style&&((style.content&&style.content!=="none"&&style.content!=="normal"&&style.content!=='""')||style.backgroundImage&&style.backgroundImage!=="none");
      if(hasIcon(before)||hasIcon(after))return;
    }
    const key=rules.find(([pattern])=>pattern.test(label.toLowerCase()))?.[1]||"more";
    if(button.getAttribute(attr)!==key)button.setAttribute(attr,key);
  }
  function flush(){scheduled=false;for(const button of queue)update(button);queue.clear();}
  function enqueue(button){if(!button)return;queue.add(button);if(!scheduled){scheduled=true;requestAnimationFrame(flush);}}
  function collect(node){if(node.nodeType!==1)return;enqueue(node.closest("button"));for(const b of node.querySelectorAll("button"))enqueue(b);}
  function start(){
    collect(document.body);
    new MutationObserver(records=>{for(const record of records){const target=record.target.nodeType===1?record.target:record.target.parentElement;enqueue(target?.closest("button"));for(const node of record.addedNodes)collect(node);}}).observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["class","aria-label","title"]});
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();
