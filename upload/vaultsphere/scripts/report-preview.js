/* Shared NDC-style report previews. All paging/search is in memory. */
(function () {
  "use strict";
  const previews = new WeakMap();
  const PAGE_SIZES = [10, 25, 50, 100, "all"];
  const financialColumn = label => /(?:₹|\bdebit\b|\bcredit\b|\bbalance\b|\bamount\b|\breceived\b|\bshort\b|\bexcess\b|\bsettled\b|\boutstanding\b|\bwithdrawal\b|\bdeposit\b|\bexpenses?\b|\bincome\b|\bprofit\b|\bloss\b|\bnet\b|\bcost\b|\btaxable\b|\bcontribution\b|\breturned\b)/i.test(label);
  function monetaryNumber(value) {
    const raw = String(value ?? "").trim().replace(/,/g, "").replace(/₹/g, "").replace(/\s/g, "").replace(/−/g, "-");
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) return null;
    const n = Number(raw); return Number.isFinite(n) ? n : null;
  }
  function financialTotals(headers, records) {
    const labels = headers.map(label => String(label || "").replace(/[▲▼⇅]/g, "").trim());
    const idx = pattern => labels.findIndex(label => pattern.test(label));
    const debit = idx(/^(?:total\s+)?(?:debit|debits|debit balance|money out)(?:\s*\(.*\))?$/i);
    const credit = idx(/^(?:total\s+)?(?:credit|credits|credit balance|money in)(?:\s*\(.*\))?$/i);
    const closing = idx(/^(?:final|closing|running)\s+balance(?:\s*\(.*\))?$/i);
    const type = idx(/^type$/i), amount = idx(/^amount(?:\s*\(.*\))?$/i);
    const get = (row, index) => monetaryNumber(row.values[index]);
    let totalDebit = 0, totalCredit = 0;
    if (debit >= 0 || credit >= 0) for (const row of records) {
      totalDebit += debit >= 0 ? Math.abs(get(row, debit) || 0) : 0;
      totalCredit += credit >= 0 ? Math.abs(get(row, credit) || 0) : 0;
    } else if (type >= 0 && amount >= 0) for (const row of records) {
      const n = get(row, amount); if (n === null) continue;
      const direction = String(row.values[type] || "").toLowerCase();
      if (/^(?:income|credit|received|deposit|in)$/.test(direction)) totalCredit += n;
      if (/^(?:expense|debit|paid|withdrawal|out)$/.test(direction)) totalDebit += n;
    }
    const hasMovements = debit >= 0 || credit >= 0 || (type >= 0 && amount >= 0);
    const money = value => "₹" + value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const result = [];
    if (hasMovements) {
      result.push({label:"Total credits",value:money(totalCredit),columnIndex:credit>=0?credit:null});
      result.push({label:"Total debits",value:money(totalDebit),columnIndex:debit>=0?debit:null});
    }
    if (closing >= 0) {
      // Running balances must never be summed over rows or pages.
      const dated = idx(/^date(?:\s*\(.*\))?$|^payment date$|^transaction date$/i);
      const ordered = records.filter(row => get(row, closing) !== null).slice();
      if (dated >= 0) ordered.sort((a,b) => String(a.values[dated]).localeCompare(String(b.values[dated])) || a.order - b.order);
      const last = ordered.at(-1);
      if (last) result.push({label:"Final closing balance",value:money(get(last,closing)),columnIndex:closing});
    } else if (hasMovements) {
      result.push({label:"Net movement",value:money(totalCredit-totalDebit),columnIndex:amount>=0?amount:null});
    }
    const skip = new Set([debit,credit,closing,type]);
    if (hasMovements) skip.add(amount);
    for (let i=0;i<labels.length;i++) {
      if (skip.has(i) || !financialColumn(labels[i])) continue;
      const values = records.map(row => get(row,i)).filter(n => n !== null);
      if (!values.length) continue;
      result.push({label:"Total "+labels[i].replace(/\s*\(.*\)/,""),value:money(values.reduce((n,v)=>n+v,0)),columnIndex:i});
    }
    return result;
  }
  let activeMenu = null, owner = null;
  function closeMenu(restoreFocus = false) {
    if (!activeMenu) return;
    activeMenu.remove();
    owner.setAttribute("aria-expanded", "false");
    if (restoreFocus && owner.isConnected) owner.focus();
    activeMenu = owner = null;
  }
  document.addEventListener("click", e => {
    if (activeMenu && !activeMenu.contains(e.target) && !owner.contains(e.target)) closeMenu();
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && activeMenu) { e.preventDefault(); closeMenu(true); }
  });
  window.addEventListener("resize", () => closeMenu());
  window.addEventListener("scroll", e => { if (activeMenu && !activeMenu.contains(e.target)) closeMenu(); }, true);
  function actionCell(row, actions) {
    let cell = row.querySelector(".actions");
    if (!cell) { cell = row.insertCell(); cell.className = "actions"; }
    cell.replaceChildren();
    if (!actions.length) { cell.textContent = "—"; return; }
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "preview-menu-trigger";
    trigger.setAttribute("aria-label", "Row actions");
    trigger.setAttribute("aria-expanded", "false");
    trigger.innerHTML = '<i class="fa-solid fa-ellipsis" aria-hidden="true"></i>';
    cell.append(trigger);
    trigger.addEventListener("click", () => {
      const alreadyOpen = owner === trigger;
      closeMenu();
      if (alreadyOpen) return;
      const menu = document.createElement("div");
      menu.className = "preview-action-menu";
      menu.setAttribute("role", "group");
      menu.setAttribute("aria-label", "Row actions");
      for (const action of actions) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = action.danger ? "preview-action-danger" : "";
        const icon = document.createElement("i");
        icon.className = "fa-solid " + action.icon;
        icon.setAttribute("aria-hidden", "true");
        button.append(icon, document.createTextNode(action.label));
        button.addEventListener("click", () => { closeMenu(true); action.run(); });
        menu.append(button);
      }
      document.body.append(menu);
      activeMenu = menu; owner = trigger;
      trigger.setAttribute("aria-expanded", "true");
      const r = trigger.getBoundingClientRect(), m = menu.getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(r.right - m.width, window.innerWidth - m.width - 8)) + "px";
      menu.style.top = Math.max(8, r.bottom + m.height + 8 <= window.innerHeight ? r.bottom + 4 : r.top - m.height - 4) + "px";
      menu.querySelector("button").focus();
    });
  }
  function details(fields) {
    const dialog = document.createElement("dialog");
    dialog.className = "preview-dialog";
    const title = document.createElement("h2"); title.textContent = "Transaction details";
    const list = document.createElement("dl");
    fields.forEach(([label, value]) => {
      const term = document.createElement("dt"), definition = document.createElement("dd");
      term.textContent = label; definition.textContent = String(value ?? "—");
      list.append(term, definition);
    });
    const close = document.createElement("button"); close.type = "button"; close.textContent = "Close";
    close.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.append(title, list, close); document.body.append(dialog); dialog.showModal();
  }
  async function openLedger(name, id, action = "edit") {
    if (!await VaultCloud.flush()) return;
    // Tab-scoped, one-time navigation intent: no ledger data in the URL.
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(name));
    const ledgerKey = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    sessionStorage.setItem("vault-report-target", JSON.stringify({ ledgerKey, id, action }));
    location.assign("../index.html");
  }
  function printAction(ledger, tx) {
    return { label: "Print transaction", icon: "fa-print", run: () => VaultReceipt.open(ledger, tx) };
  }
  function transactionActions(ledger, tx) {
    if (tx?.accountingSource) {
      const isHomePage = location.pathname.endsWith("index.html") || location.pathname.endsWith("/");
      const projectedId = tx.id; // e.g., "accounting:journalId:lineIndex"
      const transactionId = VaultCloud.transactionId(tx);
      return [
        {label:"View accounting posting",icon:"fa-eye",run:()=>details([
          ["Transaction ID",transactionId||"Pending sync"],
          ["Ledger",ledger],["Date",tx.date],["Branch",window.VaultMasters?.branchLabel(tx.branch)||tx.branch||"HO"],
          ["Account",tx.account],["Direction",tx.type==="income"?"Debit to bank/cash (received)":"Credit from bank/cash (paid)"],
          ["Amount",Number(tx.amount).toFixed(2)],["Description",tx.desc],
          ["Finance",tx.financeAccount||"—"],["Customer",(()=>{const c=window.VaultMasters?.linkedCustomers().find(c=>c.id===tx.customerAccount);return c?c.id+" – "+c.name:tx.customerAccount||"—";})()],
          ["Bank UTR",tx.utr||"—"],["Recorded by",tx.entryByUser||"—"],
          ["Source","Accounting journal · read-only projection; no duplicate ledger transaction"]
        ])},
        {label:"Open accounting journal",icon:"fa-book",run:()=>location.assign((location.pathname.includes("/Routes/")?"accounting.html":"Routes/accounting.html")+"?module=journal&query="+encodeURIComponent(tx.accountingJournalId))},
        ...(VaultCloud.can("editTransactions") ? [{
          label: "Edit transaction",
          icon: "fa-pen",
          run: () => {
            if (isHomePage) {
              // On Home page: accounting journal entries are read-only
              VaultDialog.notice({ title: "Edit not available", message: "Accounting journal entries cannot be edited from the home ledger. Use the Accounting workspace to modify journal vouchers." });
            } else {
              // From reports: navigate to Home with edit action
              openLedger(ledger, projectedId, "edit");
            }
          }
        }] : []),
        ...(VaultCloud.can("deleteTransactions") ? [{
          label: tx.accountingKind === "receivable" || tx.accountingKind === "payable" ? "Delete receivable/payable" : "Delete transaction",
          icon: "fa-trash",
          danger: true,
          run: async () => {
            if (isHomePage && transactionId) {
              // On Home page: invoke local delete handler directly with projected identity
              const deleteHandler = window.deleteEntry || (window.VaultPreview && window.VaultPreview.deleteEntry);
              if (deleteHandler) {
                deleteHandler(projectedId, tx.desc);
              } else {
                // Fallback: store full identity for vault-ready handler
                const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ledger));
                const ledgerKey = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
                sessionStorage.setItem("vault-report-target", JSON.stringify({
                  ledgerKey,
                  id: projectedId,
                  action: "delete",
                  accountingSource: true,
                  accountingJournalId: tx.accountingJournalId,
                  accountingLine: tx.accountingLine,
                  transactionId: transactionId
                }));
                location.assign("../index.html");
              }
            } else if (transactionId) {
              // From reports: navigate to Home with full identity
              const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ledger));
              const ledgerKey = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
              sessionStorage.setItem("vault-report-target", JSON.stringify({
                ledgerKey,
                id: projectedId,
                action: "delete",
                accountingSource: true,
                accountingJournalId: tx.accountingJournalId,
                accountingLine: tx.accountingLine,
                transactionId: transactionId
              }));
              location.assign("../index.html");
            } else if (tx.accountingJournalId && (tx.accountingKind === "receivable" || tx.accountingKind === "payable")) {
              // Receivable/payable deletion without transactionId - use journalId directly
              const confirmed = await VaultDialog.confirm({
                title: "Delete receivable/payable?",
                message: "This will permanently delete the receivable or payable journal voucher and all associated accounting postings. This action cannot be undone.",
                detail: tx.accountingRef + " · " + (tx.desc || ""),
                confirmLabel: "Delete permanently",
                variant: "danger",
                icon: "fa-trash"
              });
              if (confirmed) {
                const table = document.querySelector("#resultsTable");
                VaultCloud.setTableLoading(table, true, "Deleting receivable/payable…");
                try {
                  await VaultCloud.deleteJournal(tx.accountingJournalId);
                  // Refresh the report
                  if (typeof generateReport === "function") await generateReport();
                } catch (error) {
                  await VaultDialog.notice({ title: "Deletion failed", message: error.message });
                } finally {
                  VaultCloud.setTableLoading(table, false);
                }
              }
            } else {
              VaultDialog.notice({ title: "Invalid transaction ID", message: "This transaction does not have a valid public ID. Please sync with NDC Cloud before deleting." });
            }
          }
        }] : [])
      ];
    }
    return [
      { label: "View details", icon: "fa-eye", run: () => details([
        ["Transaction ID", VaultCloud.transactionId(tx) || "Pending"], ["Ledger", ledger],
        ["Date", tx.date],["Branch",window.VaultMasters?.branchLabel(tx.branch)||tx.branch||"HO"], ["Account", tx.account], ["Type", tx.type], ["Amount", Number(tx.amount || 0).toFixed(2)],
        ["Description", tx.desc], ["UPI transaction ID",tx.upiId||"—"], ["Bank UTR",tx.utr||"—"], ["Custom reference",tx.customReference||"—"], ["Tags",(tx.tags||[]).join(", ")||"—"], ["Entry by user", VaultCloud.entryByUser(tx) || "Pending sync"], ...(tx.transactionType === "linked-transaction" ? [["From", tx.transferredFrom], ["To", tx.transferredTo]] : [])
      ]) },
      ...(tx.attachments||[]).map(proof=>({label:"Download "+proof.kind,icon:"fa-download",run:()=>{const a=document.createElement("a");a.href=proof.data;a.download=proof.name;a.click();}})),
      printAction(ledger, tx),
      {label:"View edit history",icon:"fa-clock-rotate-left",run:()=>VaultCloud.showHistory(VaultCloud.transactionId(tx))},
      ...(VaultCloud.can("editTransactions") ? [{ label: "Edit transaction", icon: "fa-pen", run: () => openLedger(ledger, tx.id) }] : []),
      ...(VaultCloud.can("deleteTransactions") ? [{ label: "Delete transaction", icon: "fa-trash", danger: true, run: () => openLedger(ledger, tx.id, "delete") }] : [])
    ];
  }
  function ledgerActions(name) {
    return [{ label: "Open ledger", icon: "fa-arrow-up-right-from-square", run: () => openLedger(name) }];
  }
  function mount(table, { search = true } = {}) {
    if (previews.has(table)) return previews.get(table);
    const body = table.tBodies[0], wrapper = table.parentElement;
    const toolbar = document.createElement("div");
    toolbar.className = "preview-toolbar";
    const heading = document.createElement("div"); heading.className = "preview-heading";
    heading.innerHTML = '<strong>Report preview</strong><span>10 records per page</span>';
    toolbar.append(heading);
    const input = document.createElement("input");
    input.type = "search"; input.placeholder = "Search records…"; input.setAttribute("aria-label", "Search report records");
    if (search) toolbar.append(input);
    const column = document.createElement("select");
    column.setAttribute("aria-label", "Filter column");
    const filter = document.createElement("input");
    filter.type = "search"; filter.placeholder = "Filter column…"; filter.setAttribute("aria-label", "Column filter value");
    const clear = document.createElement("button"); clear.type = "button"; clear.className = "report-btn"; clear.textContent = "Clear table filters";
    toolbar.append(column, filter, clear);
    if (table.tFoot) heading.querySelector("span").textContent = "10 records per page · Totals for the generated report";
    const existingExport = ({results:"export",ledgerTransactionTable:"exportLedgerTransactions",transactionTable:"exportAccountTransactions"})[table.id];
    let exportButton = existingExport && document.getElementById(existingExport);
    if (!exportButton) {
      exportButton = document.createElement("button");
      exportButton.type = "button";
      exportButton.innerHTML = '<i class="fa-solid fa-file-csv" aria-hidden="true"></i> Export transactions (CSV)';
      exportButton.addEventListener("click", () => VaultCloud.exportTransactions(table, (location.pathname.split("/").pop() || "ledger").replace(/\.html$/,"") + "-" + table.id));
      toolbar.append(exportButton);
    }
    exportButton.classList.add("report-btn");
    wrapper.before(toolbar);
    const footer = document.createElement("div");
    footer.className = "preview-pagination";
    const status = document.createElement("span"); status.setAttribute("aria-live", "polite");
    const controls = document.createElement("div");
    const previous = document.createElement("button"); previous.type = "button"; previous.textContent = "Previous";
    const next = document.createElement("button"); next.type = "button"; next.textContent = "Next";
    const pageLabel = document.createElement("span");
    const pageSizeLabel = document.createElement("label");
    pageSizeLabel.className = "preview-page-size";
    pageSizeLabel.textContent = "Show";
    const pageSizeSelect = document.createElement("select");
    pageSizeSelect.setAttribute("aria-label","Entries per page");
    for(const size of PAGE_SIZES)pageSizeSelect.add(new Option(size==="all"?"All":String(size),String(size)));
    pageSizeLabel.append(pageSizeSelect,document.createTextNode("entries"));
    controls.append(pageSizeLabel,previous,pageLabel,next); footer.append(status, controls); wrapper.after(footer);
    table.classList.add("workspace-preview-table");
    let cache = [], matched = [], page = 1, pageSize = 10;
    const sourceOrder=new Map();
    function updateTotals(){
      const headerCells=Array.from(table.tHead?.rows[0]?.cells||[]);
      const labels=headerCells.map(h=>{const copy=h.cloneNode(true);copy.querySelectorAll(".sort-indicator").forEach(e=>e.remove());return copy.textContent.trim();});
      const records=matched.map(row=>({order:sourceOrder.get(row)||0,values:Array.from(row.cells).map(cell=>cell.textContent.trim())}));
      const totals=financialTotals(labels,records);
      let foot=table.tFoot, tr=foot?.querySelector('tr[data-vault-totals="true"]');
      // Preserve authored financial statement footers only when they are genuine totals.
      if(foot&&Array.from(foot.rows).some(row=>row.dataset.vaultTotals!=="true"&&row.cells.length&&/^(?:totals?|final balance|closing balance|grand total)/i.test(row.cells[0].textContent.trim())))return;
      if(!totals.length){tr?.remove();return;}
      if(!foot)foot=table.createTFoot();
      if(!tr){tr=foot.insertRow();tr.dataset.vaultTotals="true";tr.className="preview-totals-row";}
      tr.replaceChildren();
      const byColumn=new Map(totals.filter(v=>v.columnIndex!==null&&v.columnIndex!==undefined).map(v=>[v.columnIndex,v]));
      const extras=totals.filter(v=>v.columnIndex===null||v.columnIndex===undefined||(v.columnIndex===0&&v.label==="Net movement"));
      headerCells.forEach((header,index)=>{
        const cell=tr.insertCell();cell.className="preview-total-cell";
        if(index===headerCells.length-1&&header.hasAttribute("data-export-ignore")){cell.setAttribute("data-export-ignore","");return;}
        const value=byColumn.get(index);
        if(index===0){
          const label=document.createElement("strong");label.className="preview-total-heading";label.textContent="TOTALS · "+matched.length+" records";
          cell.append(label);
          if(extras.length){
            const wrap=document.createElement("div");wrap.className="preview-total-tags";
            extras.forEach(item=>{const chip=document.createElement("span");chip.className="preview-total-tag";chip.textContent=item.label+": "+item.value;wrap.append(chip);});
            cell.append(wrap);
          }
        }
        if(value){
          const number=document.createElement("strong");number.className="preview-total-number";number.textContent=value.value;
          number.title=value.label;cell.append(number);
        }
        if(!cell.childNodes.length)cell.textContent="—";
      });
    }
    let sortIndex = -1, sortDirection = 1;
    let signature = "", indicators = [];
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
    function compareRows(a, b) {
      const pinned = Number(b.dataset.previewPinned === "true") - Number(a.dataset.previewPinned === "true");
      if (pinned) return pinned;
      const x = a.cells[sortIndex]?.textContent.trim() || "", y = b.cells[sortIndex]?.textContent.trim() || "";
      const empty = value => !value || /^[-—–]$/.test(value);
      if (empty(x) || empty(y)) return Number(empty(x)) - Number(empty(y));
      const field = indicators.find(el => el.closest("th").cellIndex === sortIndex)?.dataset.col || "";
      const numeric = /amount|debit|credit|balance|total|income|expense|count|quantity|rate|percentage|value|cost|₹|profit|loss|difference|variance|days/i.test(field);
      const parse = v => Number(v.replace(/[₹,%\s]/g, "").replace(/^\((.*)\)$/, "-$1"));
      const nx = parse(x), ny = parse(y);
      return sortDirection * (numeric && Number.isFinite(nx) && Number.isFinite(ny) ? nx - ny : collator.compare(x, y));
    }
    function prepareHeaders() {
      const headers = Array.from(table.tHead?.rows[0]?.cells || []);
      const labels = headers.map(header => { const clone = header.cloneNode(true); clone.querySelectorAll(".sort-indicator").forEach(el => el.remove()); return clone.textContent.trim(); });
      const key = labels.join("|");
      if (key !== signature) {
        signature = key; sortIndex = -1; sortDirection = 1; filter.value = ""; column.replaceChildren(new Option("All columns", ""));
        headers.forEach((header, i) => {
          if (!/^(sl\.?\s*no\.?|s\.?\s*no\.?|#|actions?)$/i.test(labels[i]) && !header.hasAttribute("data-export-ignore")) column.add(new Option(labels[i], String(i)));
        });
      }
      indicators = [];
      headers.forEach((header, i) => {
        if (/^(sl\.?\s*no\.?|s\.?\s*no\.?|#|actions?)$/i.test(labels[i]) || header.hasAttribute("data-export-ignore")) return;
        let indicator = header.querySelector(".sort-indicator");
        if (!indicator) { indicator = document.createElement("button"); indicator.type = "button"; indicator.className = "sort-indicator"; header.append(" ", indicator); }
        indicator.dataset.col = labels[i];
        indicator.setAttribute("aria-label", "Sort by " + labels[i]);
        indicator.setAttribute("role", "button"); indicator.tabIndex = 0;
        indicator.onclick = () => {
          sortDirection = sortIndex === i ? -sortDirection : 1; sortIndex = i;
          updateIndicators(); page = 1; refilter(); render();
        };
        indicator.onkeydown = e => { if (indicator.tagName !== "BUTTON" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); indicator.click(); } };
        indicators.push(indicator);
      });
      updateIndicators();
    }
    function updateIndicators() {
      indicators.forEach(el => {
        const selected = el.closest("th").cellIndex === sortIndex;
        el.textContent = selected ? (sortDirection === 1 ? "▲" : "▼") : "⇅";
        el.closest("th").setAttribute("aria-sort", selected ? (sortDirection === 1 ? "ascending" : "descending") : "none");
      });
    }
    function refreshIds(rows) {
      rows.forEach(row => VaultCloud.refreshTransactionCells(row));
    }
    function refilter() {
      refreshIds(cache);
      const q = input.value.trim().toLowerCase();
      matched = cache.filter(row => row.dataset.previewPinned === "true" || !q || Array.from(row.cells).some(cell => !cell.classList.contains("actions") && !cell.hasAttribute("data-preview-number") && cell.textContent.toLowerCase().includes(q)));
      const term = filter.value.trim().toLowerCase();
      if (term) matched = matched.filter(row => row.dataset.previewPinned === "true" || (column.value === "" ? Array.from(row.cells).some(cell => !cell.classList.contains("actions") && !cell.hasAttribute("data-preview-number") && cell.textContent.toLowerCase().includes(term)) : (row.cells[Number(column.value)]?.textContent.toLowerCase() || "").includes(term)));
      if (sortIndex !== -1) matched.sort(compareRows);
      matched.forEach((row,index) => { const cell = row.querySelector("[data-preview-number]"); if (cell) cell.textContent = String(index + 1); });
      updateTotals();
    }
    function render() {
      closeMenu();
      const q = input.value.trim().toLowerCase();
      const limit = pageSize === "all" ? Math.max(matched.length,1) : pageSize;
      const pages = Math.max(1, Math.ceil(matched.length / limit));
      page = Math.max(1, Math.min(page, pages));
      const start = (page - 1) * limit;
      const visible = matched.slice(start, start + limit);
      refreshIds(visible);
      body.replaceChildren(...visible);
      if (!matched.length) {
        const row = body.insertRow(), cell = row.insertCell();
        cell.colSpan = table.tHead?.rows[0]?.cells.length || 1;
        cell.className = "preview-empty";
        cell.textContent = q || filter.value.trim() ? "No matching records." : "No records to display.";
      }
      status.textContent = matched.length ? `Showing ${start + 1}–${Math.min(start + limit, matched.length)} of ${matched.length} records` : "0 records";
      heading.querySelector("span").textContent = (pageSize === "all" ? "All records" : pageSize + " records per page") + " · Totals across filtered records";
      pageLabel.textContent = `Page ${page} of ${pages}`;
      previous.disabled = page === 1; next.disabled = page >= pages;
    }
    previous.addEventListener("click", () => { page--; render(); });
    next.addEventListener("click", () => { page++; render(); });
    pageSizeSelect.addEventListener("change", () => {pageSize=pageSizeSelect.value==="all"?"all":Number(pageSizeSelect.value);page=1;render();});
    input.addEventListener("input", () => { page = 1; refilter(); render(); });
    const applyFilters = () => { page = 1; refilter(); render(); };
    column.addEventListener("change", applyFilters);
    filter.addEventListener("input", applyFilters);
    clear.addEventListener("click", () => { input.value = ""; filter.value = ""; column.value = ""; applyFilters(); });
    const api = {
      capture({ preservePage = false } = {}) { prepareHeaders(); cache = Array.from(body.rows).filter(row => !row.querySelector(".preview-empty"));sourceOrder.clear();cache.forEach((row,i)=>sourceOrder.set(row,i)); if (!preservePage) page = 1; refilter(); render(); },
      exportRows() { refilter(); return matched.slice(); }
    };
    previews.set(table, api);
    prepareHeaders();
    render();
    return api;
  }
  window.VaultPreview = { mount, actionCell, transactionActions, printAction, ledgerActions, details, financialTotals,
    exportRows(table) { return previews.get(table)?.exportRows(); },
    footerRows(table){return Array.from(table?.tFoot?.rows||[]);}
  };
})();
