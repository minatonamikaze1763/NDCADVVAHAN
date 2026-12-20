"use strict";
// Shared responsive navigation. Preserve native links and cloud-save interception.
(function () {
  function initializeNavigation() {
    const toggle = document.getElementById("hamburger");
    const nav = document.getElementById("vaultNavigation");
    const shell = document.querySelector(".vault-shell");
    if (!toggle || !nav || !shell) return;
    // Canonical routes; static links remain a no-JS fallback.
    const list = document.getElementById("navLinks");
    const script = Array.from(document.scripts).find(s => /\/scripts\/navigation\.js(?:\?|$)/.test(s.src));
    if (list && script) {
      const root = new URL("../", script.src);
      const routes = [["index.html","fa-solid fa-house","Home"],["Routes/accounts.html","fa-solid fa-address-book","Accounts"],["Routes/accounting.html","fa-solid fa-calculator","Accounting"],["Routes/masters.html","fa-solid fa-sitemap","Masters"],["Routes/transfer.html","fa-solid fa-right-left","Transfers"],["Routes/reports.html","fa-solid fa-chart-column","Reports"],["Routes/settings.html","fa-solid fa-gear","Settings"],["Routes/docs.html","fa-solid fa-book-open","Help"]];
      const current = location.pathname.replace(/\/$/, "/index.html");
      list.replaceChildren(...routes.map(([path, iconClass, label]) => {
        const li = document.createElement("li");
        const link = document.createElement("a");
        link.href = new URL(path, root).href;
        if (new URL(link.href).pathname === current) {
          link.classList.add("active");
          link.setAttribute("aria-current", "page");
        }
        const icon = document.createElement("i");
        icon.className = iconClass;
        icon.setAttribute("aria-hidden", "true");
        const span = document.createElement("span");
        span.textContent = label;
        link.append(icon, span);
        li.append(link);
        return li;
      }));
    }
    const setOpen = open => {
      nav.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
      const icon = toggle.querySelector("i");
      if (icon) icon.className = open ? "fa-solid fa-xmark" : "fa-solid fa-bars";
    };
    toggle.addEventListener("click", () => setOpen(!nav.classList.contains("is-open")));
    nav.querySelectorAll("a").forEach(link => link.addEventListener("click", () => setOpen(false)));
    document.addEventListener("click", event => { if (!shell.contains(event.target)) setOpen(false); });
    document.addEventListener("keydown", event => { if (event.key === "Escape" && nav.classList.contains("is-open")) { setOpen(false); toggle.focus(); } });
    window.matchMedia("(max-width:700px)").addEventListener("change", () => setOpen(false));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initializeNavigation, { once:true });
  else initializeNavigation();
})();

/* Accessible checkbox interface for all multi-select controls; native state remains the form source. */
(function(){
  const groups = new Map();
  function scan(){
    document.querySelectorAll("select[multiple]").forEach(select=>{
      if(groups.has(select)) return;
      const box=document.createElement("div");
      box.className="vault-checkbox-group";
      box.setAttribute("role","group");
      box.setAttribute("aria-label",document.querySelector('label[for="'+select.id+'"]')?.textContent || select.id);
      select.after(box);
      const originalTab=select.getAttribute("tabindex");
      select.setAttribute("tabindex","-1");
      select.setAttribute("aria-hidden","true");
      select.classList.add("vault-checkbox-source");
      const update=()=>{
        box.hidden=!select.multiple || select.style.display==="none" || select.hidden;
        const options=Array.from(select.options);
        box.replaceChildren();
        const toolbar=document.createElement("div");toolbar.className="vault-checkbox-toolbar";
        const count=document.createElement("span");
        const sync=()=>{count.textContent=options.filter(o=>o.selected).length+" selected";};
        const notify=()=>{sync();select.dispatchEvent(new Event("change",{bubbles:true}));};
        for(const [label,value] of [["Select all",true],["Clear all",false]]){
          const button=document.createElement("button");button.type="button";button.className="report-btn";button.textContent=label;
          button.addEventListener("click",()=>{options.forEach(o=>{if(!o.disabled)o.selected=value;});update();notify();});toolbar.append(button);
        }
        toolbar.append(count);box.append(toolbar);
        const list=document.createElement("div");list.className="vault-checkbox-options";
        options.forEach(o=>{
          const label=document.createElement("label"), input=document.createElement("input");
          input.type="checkbox";input.checked=o.selected;input.disabled=o.disabled||select.disabled;
          input.addEventListener("change",()=>{o.selected=input.checked;notify();});
          label.append(input,document.createTextNode(o.text));list.append(label);
        });box.append(list);sync();
      };
      const observer=new MutationObserver(update);
      observer.observe(select,{childList:true,subtree:true,attributes:true,attributeFilter:["style","multiple","disabled","hidden","selected"]});
      groups.set(select,{box,observer,originalTab});update();
    });
    for(const [select,g] of groups){
      if(!select.multiple || !select.isConnected){
        g.observer.disconnect();g.box.remove();select.classList.remove("vault-checkbox-source");select.removeAttribute("aria-hidden");
        if(g.originalTab===null)select.removeAttribute("tabindex");else select.setAttribute("tabindex",g.originalTab);
        groups.delete(select);
      }
    }
  }
  function init(){
    const style=document.createElement("style");style.textContent=`
      select.vault-checkbox-source{position:absolute!important;width:1px!important;height:1px!important;opacity:0!important;pointer-events:none!important;overflow:hidden!important;}
      .vault-checkbox-group{width:100%;min-width:0;border:1px solid currentColor;border-radius:10px;padding:12px;margin:8px 0 16px;box-sizing:border-box;}
      .vault-checkbox-group[hidden]{display:none!important;}
      .vault-checkbox-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;}
      .vault-checkbox-options{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:8px;max-height:260px;overflow:auto;}
      .vault-checkbox-options label{display:flex!important;align-items:center;gap:10px;padding:8px;overflow-wrap:anywhere;}
      .vault-checkbox-options input{width:18px!important;height:18px!important;flex:none;accent-color:#d4af37;margin:0!important;}
      #ledgerPeriodForm button[type=submit]{margin-top:16px;}
      .ledger-bulk-actions{display:flex;flex-wrap:wrap;gap:12px;margin:16px 0;}
    `;document.head.append(style);
    scan();new MutationObserver(records=>{if(records.some(r=>r.type==="attributes"&&r.target.tagName==="SELECT"||Array.from(r.addedNodes).some(n=>n.nodeType===1&&(n.matches("select")||n.querySelector("select")))))scan();}).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["multiple"]});
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();
