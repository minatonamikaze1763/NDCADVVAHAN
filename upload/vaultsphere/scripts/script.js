let lastState = null, redoState = null, transactions = [];
let ledger = [];
// Reporting-only projection. Edits and saves always use the original ledger array.
let ledgerProjectionCache = null;
let ledgerProjectionCacheKey = null;

// Deletion loading state (module-scoped)
let deletionInProgress = false;
let ledgerTableLoadingElement = null;

/**
 * Creates or shows the scoped loading overlay for the Home ledger table.
 * Reuses the VaultSphere black-and-gold spinner design tokens.
 * @param {boolean} show - True to show loading, false to hide
 * @param {string} message - Optional loading message
 */
function setLedgerTableLoading(show, message = "Deleting transaction…") {
  const tableWrapper = document.querySelector(".table-wrapper");
  if (!tableWrapper) return;

  if (show) {
    // Prevent multiple loading indicators
    if (ledgerTableLoadingElement) return;

    // Create loading overlay attached to stable table wrapper
    const overlay = document.createElement("div");
    overlay.className = "ledger-table-loading-overlay";
    overlay.setAttribute("role", "status");
    overlay.setAttribute("aria-live", "polite");
    overlay.setAttribute("aria-busy", "true");
    overlay.innerHTML = `
      <div class="ledger-table-loading-content">
        <div class="ledger-table-spinner" aria-hidden="true"></div>
        <span class="ledger-table-loading-message">${message}</span>
      </div>
    `;
    tableWrapper.style.position = "relative";
    tableWrapper.appendChild(overlay);
    ledgerTableLoadingElement = overlay;

    // Disable interactive elements in table during loading
    const table = tableWrapper.querySelector("#ledgerTransactionTable");
    if (table) {
      table.setAttribute("aria-busy", "true");
      // Disable action buttons in table rows
      table.querySelectorAll("button, a[onclick]").forEach(el => {
        el.disabled = true;
        el.setAttribute("aria-disabled", "true");
      });
    }
  } else {
    if (ledgerTableLoadingElement) {
      ledgerTableLoadingElement.remove();
      ledgerTableLoadingElement = null;
    }
    const table = tableWrapper.querySelector("#ledgerTransactionTable");
    if (table) {
      table.removeAttribute("aria-busy");
      table.querySelectorAll("button, a[onclick]").forEach(el => {
        el.disabled = false;
        el.removeAttribute("aria-disabled");
      });
    }
  }
}
function ledgerProjection(){
  const settings = VaultCloud.storage.getItem("vaultSettings");
  const cacheKey = currentLedgerKey + "|" + settings + "|" + ledger.length + "|" + (ledger[ledger.length-1]?.id || "");
  if (ledgerProjectionCache && ledgerProjectionCacheKey === cacheKey) {
    return ledgerProjectionCache;
  }
  const result = currentLedgerKey ? VaultLedgerView.merge(currentLedgerKey, ledger, settings) : [];
  ledgerProjectionCache = result;
  ledgerProjectionCacheKey = cacheKey;
  return result;
}
function invalidateLedgerProjectionCache() {
  ledgerProjectionCache = null;
  ledgerProjectionCacheKey = null;
}
let editingId = null; // replace editingIndex
let currentLedgerKey = "";
let isUsingFilter = false;
let globalFilterData = [];


let currencySymbol = "";
let hasUnsavedChanges = false;
const SETTINGS_KEY = "vaultSettings";

function loadSettingsValues() {
  const saved = VaultCloud.storage.getItem(SETTINGS_KEY);
  if (saved) {
    try {
      return JSON.parse(saved); // gives you { autoSave: {value: true}, ... }
    } catch (e) {
      console.error("Failed to parse settings", e);
    }
  }
  return {}; // fallback
}

function getSetting(key, fallback) {
  return settings[key]?.value ?? fallback;
}

// Usage:
const settings = {};

function buildAccountSelector(historical = "") {
  VaultMasters.populate(document.getElementById("account"), { historical });
  const search = document.getElementById("accountSearch");
  if (search) { search.value = ""; search.oninput = () => VaultMasters.filterOptions(document.getElementById("account"), search.value); }
}

function buildFilterAccounts() {
  const filterAccounts = document.getElementById("filter-accounts");
  const currentValue = filterAccounts.value; // save what user selected before refresh
  
  filterAccounts.innerHTML = '';
  filterAccounts.innerHTML = `<option value="">All Accounts</option>`;
  
  // ✅ Collect unique accounts from ledger
  const uniqueAccounts = [...new Set(ledgerProjection().map(entry => entry.account))].sort();
  
  uniqueAccounts.forEach(acc => {
    const option = document.createElement("option");
    option.value = acc;
    option.textContent = acc;
    
    // ✅ restore selection if it matches
    if (currentValue === acc) {
      option.selected = true;
    }
    
    filterAccounts.appendChild(option);
  });
  
  // ✅ also restore "All Accounts" if previously selected
  if (currentValue === "") {
    filterAccounts.querySelector('option[value=""]').selected = true;
  }
}
async function generateTransactionId(date, desc, amount) {
  // Normalize values
  const normalizedDate = new Date(date).toISOString().split("T")[0]; // yyyy-mm-dd
  const normalizedDesc = desc.trim().toLowerCase();
  const normalizedAmount = parseFloat(amount).toFixed(2);
  
  // Add a salt (timestamp + random)
  const salt = Date.now().toString() + Math.random().toString(36).substring(2, 6);
  
  // Build string
  const baseString = `${normalizedDate}|${normalizedDesc}|${normalizedAmount}|${salt}`;
  
  // Hash using SHA-256
  const buffer = new TextEncoder().encode(baseString);
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
  
  // Return shorter, prefixed ID
  return "tx_" + hashHex.substring(0, 12);
}

function getClosingBalance(data) {
  return data.reduce((acc, txn) => {
    if (txn.type === "income") return acc + txn.amount;
    if (txn.type === "expense") return acc - txn.amount;
    return acc;
  }, 0);
}
/*
function renderTable(data = ledger, showRecurringOnly = false) {
  const table = document.getElementById("tableBody");
  const balanceDiv = document.getElementById("balance");
  const totalIncomeSpan = document.getElementById("totalIncome");
  const totalExpenseSpan = document.getElementById("totalExpense");
  const finalBalanceSpan = document.getElementById("finalBalance");
  
  table.innerHTML = "";
  let balance = 0;
  let totalIncome = 0;
  let totalExpense = 0;
  
  // Sort the filtered data
  const displayData = [...data].sort((a, b) => new Date(a.date) - new Date(b.date));
  if (isUsingFilter && displayData.length > 0) {
    const ledgerSorted = [...ledger].sort((a, b) => new Date(a.date) - new Date(b.date));
    const firstLedgerDate = new Date(ledgerSorted[0].date);
    const firstDisplayDate = new Date(displayData[0].date);
    
    if (firstDisplayDate > firstLedgerDate) {
      // ✅ Only consider transactions BEFORE the filter's first date
      const beforeRange = ledgerSorted.filter(txn => new Date(txn.date) < firstDisplayDate);
      
      // Compute closing balance of all previous transactions
      const openingBalance = getClosingBalance(beforeRange);
      
      // Inject opening balance entry dated exactly at filter start
      displayData.unshift({
        date: firstDisplayDate.toISOString().split("T")[0], // ensures it matches filter start date
        type: "income",
        desc: "Opening Balance",
        amount: openingBalance,
        account: "Balance Diff"
      });
    }
  }
  const recurringIndices = getRecurringIndices(displayData);
  
  displayData.forEach((entry, index) => {
    const isRecurring = recurringIndices.has(index);
    if (showRecurringOnly && !isRecurring) return;
    
    if (entry.type === "income") {
      balance += entry.amount;
      totalIncome += entry.amount;
    } else {
      balance -= entry.amount;
      totalExpense += entry.amount;
    }
    
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${index + 1}</td>
      <td>${VaultCloud.escape(entry.date)}</td>
      <td>${VaultCloud.escape(entry.account)}</td><td>${VaultCloud.escape(VaultMasters.branchLabel(entry.branch))}</td>
<td>
  ${VaultCloud.escape(entry.desc)}
  ${isRecurring ? '<span class="recurring-badge">®</span>' : ''}
  ${entry.transactionType === "linked-transaction" 
      ? (entry.transferredFrom === currentLedgerKey 
          ? '<span class="highlight">to Ledger: ' + VaultCloud.escape(entry.transferredTo) + '</span>' 
          : '<span class="highlight">from Ledger: ' + VaultCloud.escape(entry.transferredFrom) + '</span>') 
      : ''}
</td>  
 <td>${entry.type === 'expense' ? 'Debit' : 'Credit'}</td>
<td class="${entry.type === 'expense' && 'expense-label'}">
  ${entry.type === 'expense' ? '-' + entry.amount.toFixed(2) : '-'}
</td> 
<td class = "${entry.type === 'income' && 'income-label'}" >
${ entry.type === 'income' ? '+' + entry.amount.toFixed(2) : '-' }
</td>    
<td>${balance.toFixed(2)}</td>
      <td class="actions">
        <button class="edit-entry">Edit</button><button class="delete-btn">Delete</button>
      </td>
    `;
    if (entry.type === "opening") row.querySelector(".actions")?.replaceChildren();
    row.querySelector(".edit-entry")?.addEventListener("click", () => editEntry(entry.id));
    row.querySelector(".delete-btn")?.addEventListener("click", () => deleteEntry(entry.id, entry.desc));
    VaultCloud.attachTransactionId(row, entry);
    table.appendChild(row);
  });
  
  balanceDiv.textContent = `Balance :  ${ currencySymbol + balance.toFixed(2)}`;
  totalIncomeSpan.textContent = totalIncome.toFixed(2);
  totalExpenseSpan.textContent = totalExpense.toFixed(2);
  finalBalanceSpan.textContent = balance.toFixed(2);
  updateWealthLight(totalIncome, totalExpense);
  showLowBalancePlan(balance);
  refreshReports();
  renderBudgetPlan();
}
*/
function renderTable(displayData = ledgerProjection(), showRecurringOnly = false, fullProjectedData = ledgerProjection(), preservePage = false) {
  const table = document.getElementById("tableBody");
  const balanceDiv = document.getElementById("balance");

  const openingBalanceSpan = document.getElementById("openingBalance");
  const totalIncomeSpan = document.getElementById("totalIncome");
  const totalExpenseSpan = document.getElementById("totalExpense");
  const finalBalanceSpan = document.getElementById("finalBalance");

  const preview = VaultPreview.mount(table.closest("table"), { search: false });
  table.innerHTML = "";

  let openingBalance = 0;
  let balance = 0;
  let totalIncome = 0;
  let totalExpense = 0;

  // ===== SORT DATA =====
  // Use passed data directly (already projected) instead of calling ledgerProjection()
  displayData = [...displayData].sort(
    (a, b) => new Date(a.date) - new Date(b.date)
  );

  // Use full projected data for opening balance calculation (defaults to displayData if not provided)
  const fullData = fullProjectedData;

  // ===== OPENING BALANCE INJECTION =====
  // Calculate opening balance from transactions strictly before the selected period's start date
  // Use the date range filter inputs to determine the period start date
  const startDateInput = document.getElementById("startDate");
  const periodStartDate = startDateInput?.value;
  const selectedAccount = document.getElementById("filter-accounts").value;

  if (periodStartDate && currentLedgerKey) {
    const beforeRange = fullData.filter(txn => txn.date < periodStartDate && (!selectedAccount || txn.account === selectedAccount));
    openingBalance = getClosingBalance(beforeRange);

      displayData.unshift({
        date: periodStartDate,
        type: "opening",
        desc: "Opening Balance",
        amount: openingBalance,
        account: "Balance Diff"
      });
  }
  
  // ===== RECURRING =====
  const recurringIndices = getRecurringIndices(displayData);
  
  // ===== RENDER ROWS =====
  displayData.forEach((entry, index) => {
    const isRecurring = recurringIndices.has(index);
    if (showRecurringOnly && !isRecurring) return;
    
    // ---- BALANCE LOGIC ----
    if (entry.type === "opening") {
      balance = entry.amount;
      openingBalance = entry.amount;
    } else if (entry.type === "income") {
      balance += entry.amount;
      totalIncome += entry.amount;
    } else if (entry.type === "expense") {
      balance -= entry.amount;
      totalExpense += entry.amount;
    }
    
    const row = document.createElement("tr");
    row.innerHTML = `
      <td data-preview-number>${index + 1}</td>
      <td>${VaultCloud.escape(entry.date)}</td>
      <td>${VaultCloud.escape(entry.account)}</td><td>${VaultCloud.escape(VaultMasters.branchLabel(entry.branch))}</td>
      <td>
        ${VaultCloud.escape(entry.desc)}
        ${isRecurring ? '<span class="recurring-badge">®</span>' : ''}
        ${
          entry.transactionType === "linked-transaction"
            ? (entry.transferredFrom === currentLedgerKey
                ? '<span class="highlight">to Ledger: ' + VaultCloud.escape(entry.transferredTo) + '</span>'
                : '<span class="highlight">from Ledger: ' + VaultCloud.escape(entry.transferredFrom) + '</span>')
            : ''
        }
      </td>
      <td>
        ${
          entry.type === "opening"
            ? "-"
            : entry.type === "expense"
            ? "Debit"
            : "Credit"
        }
      </td>
      <td class="${entry.type === "expense" ? "expense-label" : ""}">
        ${entry.type === "expense" ? "-" + entry.amount.toFixed(2) : "-"}
      </td>
      <td class="${entry.type === "income" ? "income-label" : ""}">
        ${entry.type === "income" ? "+" + entry.amount.toFixed(2) : "-"}
      </td>
      <td>${balance.toFixed(2)}</td>
      <td>${VaultCloud.escape(String(entry.upiId ?? ""))}</td>
      <td>${VaultCloud.escape(String(entry.utr ?? ""))}</td>
      <td>${VaultCloud.escape(String(entry.customReference ?? ""))}</td>
      <td class="actions">
        
      </td>
    `;
    VaultPreview.actionCell(row, entry.type === "opening" ? [] : entry.accountingSource ? VaultPreview.transactionActions(currentLedgerKey,entry) : [
      { label: "View details", icon: "fa-eye", run: VaultPreview.transactionActions(currentLedgerKey, entry)[0].run },
      VaultPreview.printAction(currentLedgerKey, entry),
      ...(entry.attachments||[]).map(proof=>({label:"Download "+proof.kind,icon:"fa-download",run:()=>{const a=document.createElement("a");a.href=proof.data;a.download=proof.name;a.click();}})),
      {label:"View edit history",icon:"fa-clock-rotate-left",run:()=>VaultCloud.showHistory(VaultCloud.transactionId(entry))},
      ...(VaultCloud.can("editTransactions") ? [{ label: "Edit", icon: "fa-pen", run: () => editEntry(entry.id) }] : []),
      ...(VaultCloud.can("deleteTransactions") ? [{ label: "Delete", icon: "fa-trash", danger: true, run: () => deleteEntry(entry.id, entry.desc) }] : [])
    ]);
    if (entry.type === "opening") row.dataset.previewPinned = "true";
    VaultCloud.attachTransactionId(row, entry);
    table.appendChild(row);
  });
  
  preview.capture({ preservePage });
  // ===== SUMMARY UI =====
  openingBalanceSpan.textContent = openingBalance.toFixed(2);
  totalIncomeSpan.textContent = totalIncome.toFixed(2);
  totalExpenseSpan.textContent = totalExpense.toFixed(2);
  finalBalanceSpan.textContent = balance.toFixed(2);
  
  balanceDiv.textContent = `Balance : ${currencySymbol}${balance.toFixed(2)}`;
  
  updateWealthLight(totalIncome, totalExpense);
  showLowBalancePlan(balance);
  renderBudgetPlan();
}

function getRecurringIndices(data) {
  const ledgerKeyMap = {};

  // Build a map of keys from the full ledger projection (desc + amount)
  ledgerProjection().forEach(entry => {
    const key = `${String(entry.desc || "").toLowerCase()}-${entry.amount}`;
    if (!ledgerKeyMap[key]) ledgerKeyMap[key] = 0;
    ledgerKeyMap[key]++;
  });

  // Now mark indices in the current display data if the key appears more than once
  const recurring = new Set();
  data.forEach((entry, index) => {
    const key = `${String(entry.desc || "").toLowerCase()}-${entry.amount}`;
    if (ledgerKeyMap[key] > 1) {
      recurring.add(index);
    }
  });

  return recurring;
}

function setDeafults() {
  const account = document.getElementById("account");
  const saved = VaultCloud.storage.getItem("lastSelectedAccount") || "";
  account.value = saved && VaultMasters.isActive(saved) ? saved : "";
}

document.getElementById("entryForm").addEventListener("submit", async function(e) {
  e.preventDefault();
  if (e.target.dataset.loading === "true" || deletionInProgress) return;
  if (!VaultCloud.can(editingId !== null ? "editTransactions" : "entries")) return VaultDialog.notice({title:"Permission denied",message:"This sub ID does not have permission for this transaction action."});
  if (!VaultCloud.ready || !currentLedgerKey) return VaultDialog.notice({title:"No ledger selected",message:"Create a ledger in Masters before posting transactions."});
  const account = document.getElementById("account").value;
  const date = document.getElementById("date").value;
  const description = document.getElementById("desc").value.trim();
  const amount = parseFloat(document.getElementById("amount").value);
  const type = document.getElementById("type").value;
  const existing = editingId !== null ? ledger.find(tx => tx.id === editingId) : null;
  if (editingId !== null && !existing) {
    return VaultDialog.notice({ title: "Transaction unavailable", message: "The entry you were editing is no longer available. Clear the form and try again." });
  }
  if (!account || (!VaultMasters.isActive(account) && existing?.account !== account)) {
    return VaultDialog.notice({ title: "Select an active account", message: "Choose an account from Masters before posting a new transaction." });
  }
  const meta={branch:document.getElementById("txnBranch").value||"HO",upiId:document.getElementById("txn-upi").value.trim(),utr:document.getElementById("txn-utr").value.trim(),customReference:document.getElementById("txn-ref").value.trim(),tags:document.getElementById("txn-tags").value.split(",").map(x=>x.trim()).filter(Boolean)};
  if(meta.tags.length>12||meta.tags.some(x=>x.length>40))return VaultDialog.notice({title:"Invalid tags",message:"Use up to 12 tags, each up to 40 characters."});
  const attachments=[...(existing?.attachments||[])];
  try{for(const [field,kind] of [["txn-proof","Payment proof"],["txn-bill","Bill"],["txn-invoice","Invoice"]]){const f=await VaultAttachments.selectedFile(document.getElementById(field));if(!f)continue;if(f.size>120000||!["image/png","image/jpeg","image/webp","application/pdf"].includes(f.type))throw Error("Each attachment must be an image or PDF under 120 KB.");const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(f);});const pos=attachments.findIndex(x=>x.kind===kind);const value={name:f.name.slice(0,150),kind,data};if(pos<0)attachments.push(value);else attachments[pos]=value;}}catch(e){return VaultDialog.notice({title:"Attachment unavailable",message:e.message});}
  meta.attachments=attachments;
  const names=JSON.parse(VaultCloud.storage.getItem("ledgers")||"[]");
  const norm=v=>String(v||"").trim().toLowerCase();
  const refs=[meta.upiId,meta.utr].map(norm).filter(Boolean);
  const duplicate=names.some(n=>JSON.parse(VaultCloud.storage.getItem(n)||"[]").some(x=>x.id!==existing?.id&&!x.reversalOf&&(refs.some(ref=>[x.upiId,x.utr].map(norm).includes(ref))||n===currentLedgerKey&&x.date===date&&x.type===type&&x.amount===amount&&x.account===account&&norm(x.desc)===norm(description))));
  if(duplicate&&!await VaultDialog.confirm({title:"Possible duplicate",message:"A matching reference or identical transaction was found. Continue only if this is a separate transaction.",confirmLabel:"Post anyway",variant:"danger"}))return;
  saveLastState();

  const form = e.target;
  VaultCloud.setFormLoading(form, true);

  try {
    const amountPaise = Math.round(amount * 100);
    const payload = {
      ledger: currentLedgerKey,
      account,
      type,
      amount: amountPaise,
      date,
      desc: description,
      transactionName: type === "income" ? "income" : "expense",
      transactionType: "entry",
      ...meta
    };

    if (editingId !== null) {
      // Edit existing transaction via focused API
      const transactionId = existing.transactionId;
      if (!transactionId || !/^TRAN\d{7}$/.test(transactionId)) {
        throw new Error("This transaction does not have a valid public ID. Please sync with NDC Cloud before editing.");
      }
      await VaultCloud.editTransaction(transactionId, { ...payload, amount });
      editingId = null;
    } else {
      // Create new transaction via focused API
      await VaultCloud.createTransaction(payload);
    }

    ledger = JSON.parse(VaultCloud.storage.getItem(currentLedgerKey) || "[]");
    invalidateLedgerProjectionCache();
    document.getElementById("type").disabled = false;
    form.reset();
    updateEntryFormAccess();
    buildAccountSelector();
    setDeafults();
    buildFilterAccounts();
    applyFilters(true);
  } catch (error) {
    await VaultDialog.notice({ title: editingId !== null ? "Edit failed" : "Transaction failed", message: error.message });
  } finally {
    VaultCloud.setFormLoading(form, false);
    updateEntryFormAccess();
  }
});

function clearEntry() {
  VaultAttachments.prepareHome();
  for(const id of ["txn-upi","txn-utr","txn-ref","txn-tags","txn-proof","txn-bill","txn-invoice"])document.getElementById(id).value="";
  editingId = null;
  buildAccountSelector();
  document.getElementById("type").disabled = false;
  const account = document.getElementById("account");
  const date = document.getElementById("date");
  const description = document.getElementById("desc");
  const amount = document.getElementById("amount");
  const type = document.getElementById("type");
  
  account.value = "";
  date.value = "";
  description.value = "";
  amount.value = "";
  type.value = "income";
  setToday();
  updateEntryFormAccess();
  
}

function linkedModify(id, entry, action) {
  let fromLedger = JSON.parse(VaultCloud.storage.getItem(entry.transferredFrom) || "[]");
  let toLedger = JSON.parse(VaultCloud.storage.getItem(entry.transferredTo) || "[]");
  
  if (action === 'edit') {
    // Force expense in fromLedger
    const fromIdx = fromLedger.findIndex(tx => tx.id === id);
    if (fromIdx !== -1) {
      fromLedger[fromIdx] = { ...entry, createdAt: fromLedger[fromIdx].createdAt, type: "expense", transactionName: "transfer-out" };
    } else {
      fromLedger.push({ ...entry, type: "expense" });
    }
    
    // Force income in toLedger
    const linkedIdx = toLedger.findIndex(tx => tx.id === id);
    if (linkedIdx !== -1) {
      toLedger[linkedIdx] = { ...entry, createdAt: toLedger[linkedIdx].createdAt, type: "income", transactionName: "transfer-in" };
    } else {
      toLedger.push({ ...entry, type: "income" });
    }
    
  } else if (action === 'delete') {
    fromLedger = fromLedger.filter(tx => tx.id !== id);
    toLedger = toLedger.filter(tx => tx.id !== id);
  }
  
  // Save both back
  VaultCloud.storage.setItem(entry.transferredFrom, JSON.stringify(fromLedger));
  VaultCloud.storage.setItem(entry.transferredTo, JSON.stringify(toLedger));
  transactions.push(1);
  hasUnsavedChanges = true;
  // Refresh in-memory ledger
  if (currentLedgerKey === entry.transferredFrom) {
    ledger = fromLedger;
  } else if (currentLedgerKey === entry.transferredTo) {
    ledger = toLedger;
  }
  invalidateLedgerProjectionCache();
}

function formatDateForInput(dateString) {
  // Split by "-" → [DD, MM, YYYY]
  let [day, month, year] = dateString.split("-");
  return `${day.padStart(2,"0")}-${month.padStart(2,"0")}-${year}`;
}

function editEntry(id) {
  if (!VaultCloud.can("editTransactions")) return;
  // Find entry in ledger or projected accounting entries
  const projected = ledgerProjection();
  const entry = projected.find(tx => tx.id === id) || ledger.find(tx => tx.id === id);
  if (!entry) {
    console.error("Entry not found for ID:", id);
    return;
  }
  // Accounting journal entries are read-only in home ledger
  if (entry.accountingSource) {
    VaultDialog.notice({ title: "Edit not available", message: "Accounting journal entries cannot be edited from the home ledger. Use the Accounting workspace to modify journal vouchers." });
    return;
  }
  clearFilters();

  // Fill form with entry values
  const branchSelect=document.getElementById("txnBranch");if(![...branchSelect.options].some(o=>o.value===(entry.branch||"HO")))branchSelect.add(new Option(VaultMasters.branchLabel(entry.branch),entry.branch));branchSelect.value=entry.branch||"HO";
  document.getElementById("date").value = entry.date;
  document.getElementById("desc").value = entry.desc;
  buildAccountSelector(entry.account);
  document.getElementById("amount").value = entry.amount;
  document.getElementById("type").value = entry.type.toLowerCase();

  for(const [id,value] of [["txn-upi",entry.upiId],["txn-utr",entry.utr],["txn-ref",entry.customReference],["txn-tags",(entry.tags||[]).join(", ")]])document.getElementById(id).value=value||"";
  VaultAttachments.prepareHome(entry.attachments||[]);
  document.getElementById("txn-reference-panel").open=Boolean(entry.attachments?.length||entry.upiId||entry.utr||entry.customReference||entry.tags?.length);
  // Store ID instead of index
  editingId = id;
  updateEntryFormAccess();
  document.getElementById("type").disabled = Boolean(entry.transactionType);
  focusInput();

  // Capture undo state without writing during an edit preview.
  saveLastState();
  renderCharts(ledgerProjection());
  transactions.push(1);
  hasUnsavedChanges = true;
}

async function reconcileHomeFromCloudState() {
  if (!VaultCloud.ready) return;

  // Preserve UI state before reconciliation
  const savedScrollY = window.scrollY;
  const savedFilterState = {
    isUsingFilter,
    globalFilterData: [...globalFilterData],
    dateRange: document.getElementById("dateRange")?.value,
    startDate: document.getElementById("startDate")?.value,
    endDate: document.getElementById("endDate")?.value,
    searchInput: document.getElementById("tableSearch")?.value,
    filterColumn: document.getElementById("filterColumn")?.value,
    filterValue: document.getElementById("filterValue")?.value,
    pageSize: document.getElementById("pageSize")?.value,
    currentPage: parseInt(document.getElementById("pageNumber")?.textContent || "1", 10)
  };

  // Reload ledger data from VaultCloud memory storage
  const savedLedgers = JSON.parse(VaultCloud.storage.getItem("ledgers") || "[]");
  const currentLedger = VaultCloud.storage.getItem(currentLedgerKey);
  if (currentLedger) {
    ledger = JSON.parse(currentLedger);
  }

  // Invalidate projection cache to force recomputation with updated accounting book
  invalidateLedgerProjectionCache();

  // Re-render transaction table with preserved filter state
  isUsingFilter = savedFilterState.isUsingFilter;
  globalFilterData = savedFilterState.globalFilterData;
  if (savedFilterState.dateRange) document.getElementById("dateRange").value = savedFilterState.dateRange;
  if (savedFilterState.startDate) document.getElementById("startDate").value = savedFilterState.startDate;
  if (savedFilterState.endDate) document.getElementById("endDate").value = savedFilterState.endDate;
  if (savedFilterState.searchInput) document.getElementById("tableSearch").value = savedFilterState.searchInput;
  if (savedFilterState.filterColumn) document.getElementById("filterColumn").value = savedFilterState.filterColumn;
  if (savedFilterState.filterValue) document.getElementById("filterValue").value = savedFilterState.filterValue;
  if (savedFilterState.pageSize) document.getElementById("pageSize").value = savedFilterState.pageSize;

  buildFilterAccounts();
  updateLedgerSelect(false);
  applyFilters(true);

  // Restore scroll position
  window.scrollTo(0, savedScrollY);


}

async function deleteEntry(id, desc) {
  if (!VaultCloud.can("deleteTransactions")) return;

  // Mutation guard: prevent concurrent deletions
  if (deletionInProgress || document.getElementById("entryForm").dataset.loading === "true") return;
  deletionInProgress = true;

  // Search in both ledger and projected accounting entries
  const projected = ledgerProjection();
  const entry = projected.find(tx => tx.id === id) || ledger.find(tx => tx.id === id);
  if (!entry) {
    deletionInProgress = false;
    await VaultDialog.notice({ title: "Transaction not found", message: "The selected transaction could not be located in the current ledger." });
    return;
  }

  // Handle receivable/payable deletion via journalId
  const isReceivableOrPayable = entry.accountingSource && (entry.accountingKind === "receivable" || entry.accountingKind === "payable");
  const transactionId = VaultCloud.transactionId(entry);

  if (isReceivableOrPayable) {
    // For receivable/payable, use journalId directly
    const journalId = entry.accountingJournalId;
    if (!journalId) {
      deletionInProgress = false;
      await VaultDialog.notice({ title: "Invalid journal", message: "This receivable/payable does not have a valid journal ID. Please sync with NDC Cloud before deleting." });
      return;
    }

    const approved = await VaultDialog.confirm({
      title: "Delete receivable/payable?",
      message: "This will permanently delete the entire receivable or payable journal voucher and all associated accounting postings. This action cannot be undone.",
      detail: entry.accountingRef + " · " + (entry.desc || ""),
      confirmLabel: "Delete permanently",
      variant: "danger",
      icon: "fa-trash"
    });

    if (!approved) {
      deletionInProgress = false;
      return;
    }

    const table = document.querySelector("#ledgerTransactionTable");
    VaultCloud.setTableLoading(table, true, "Deleting receivable/payable…");
    let committed = false, failure;
    try {
      await VaultCloud.deleteJournal(journalId);
      committed = true;
      lastState = redoState = null;
      await reconcileHomeFromCloudState();
    } catch (error) {
      failure = error;
    } finally {
      VaultCloud.setTableLoading(table, false);
      deletionInProgress = false;
    }
    if (failure) await VaultDialog.notice({ title: committed ? "Deletion completed; refresh needed" : "Deletion failed", message: failure.message });
    return;
  }

  // Regular transaction deletion
  if (!transactionId || !/^TRAN\d{7}$/.test(transactionId)) {
    deletionInProgress = false;
    await VaultDialog.notice({ title: "Invalid transaction ID", message: "This transaction does not have a valid public ID. Please sync with NDC Cloud before deleting." });
    return;
  }

  // For accounting-source transactions, show journal-specific confirmation
  let approved = false;
  if (entry.accountingSource) {
    approved = await VaultDialog.confirm({
      title: "Delete journal entry?",
      message: "This will permanently delete the entire journal voucher and all associated accounting postings. This action cannot be undone.",
      detail: transactionId + " · " + (entry.desc || ""),
      confirmLabel: "Delete permanently",
      variant: "danger",
      icon: "fa-trash"
    });
  } else {
    approved = await VaultDialog.confirm({
      title: "Delete transaction?",
      message: "This will permanently remove the transaction from the ledger. This action cannot be undone.",
      detail: transactionId + " · " + (entry.desc || desc || ""),
      confirmLabel: "Delete permanently",
      variant: "danger",
      icon: "fa-trash"
    });
  }

  // User cancelled - release guard, no loading shown
  if (!approved) {
    deletionInProgress = false;
    return;
  }

  // Deletion confirmed - activate scoped loading using VaultCloud utility
  let deletionError = null;
  let reconciliationError = null;
  let serverDeletionSucceeded = false;

  const table = document.querySelector("#ledgerTransactionTable");
  VaultCloud.setTableLoading(table, true, "Deleting transaction…");

  try {
    await VaultCloud.deleteTransaction(transactionId);
    serverDeletionSucceeded = true;

    // Deletion is irreversible; do not allow stale undo snapshots to restore it.
    lastState = redoState = null;

    await reconcileHomeFromCloudState();

  } catch (error) {
    // Distinguish API failure from reconciliation failure
    if (!serverDeletionSucceeded) {
      deletionError = error;
    } else {
      reconciliationError = error;
    }
  } finally {
    // Always clear loading state before showing errors
    VaultCloud.setTableLoading(table, false);
    // Release mutation guard on all exit paths
    deletionInProgress = false;
  }

  // Handle errors after loading is cleared
  if (deletionError) {
    await VaultDialog.notice({ title: "Deletion failed", message: deletionError.message });
  } else if (reconciliationError) {
    // Server deletion succeeded but reconciliation failed - report accurately
    await VaultDialog.notice({
      title: "Deletion complete",
      message: "The transaction was deleted on the server, but the local view could not be refreshed automatically. Please reload the page to see the updated ledger.",
      detail: reconciliationError.message
    });
  }
}

// Import and download routines retired. Existing ledger and report calculations are unchanged.

function setToday() {
  const dateInput = document.getElementById('date');
  const today = new Date().toISOString().split('T')[0];
  dateInput.value = today;
  return today;
  
}

function handleDateRangeChange(applyFiltersImmediately = true) {
  const range = document.getElementById("dateRange").value;
  const startInput = document.getElementById("startDate");
  const endInput = document.getElementById("endDate");
  const customFields = document.getElementById("customDateFields");
  
  const today = new Date();
  let from = "",
    to = "";
  
  // Helpers
  const fmt = d => d.toISOString().split("T")[0]; // YYYY-MM-DD for input[type=date]
  const startOfMonth = d => new Date(d.getFullYear(), d.getMonth(), 1);
  const endOfMonth = d => new Date(d.getFullYear(), d.getMonth() + 1, 0);
  const startOfQuarter = d => new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1);
  const endOfQuarter = d => new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3 + 3, 0);
  const startOfHalfYear = d => d.getMonth() < 6 ? new Date(d.getFullYear(), 0, 1) : new Date(d.getFullYear(), 6, 1);
  const endOfHalfYear = d => d.getMonth() < 6 ? new Date(d.getFullYear(), 5, 30) : new Date(d.getFullYear(), 11, 31);
  const startOfFY = d => (d.getMonth() < 3 ? new Date(d.getFullYear() - 1, 3, 1) : new Date(d.getFullYear(), 3, 1)); // FY Apr–Mar
  const endOfFY = d => (d.getMonth() < 3 ? new Date(d.getFullYear(), 2, 31) : new Date(d.getFullYear() + 1, 2, 31));
  
  switch (range) {
    case "today":
      from = to = today;
      break;
    case "yesterday":
      from = new Date(today); // clone today
      from.setDate(today.getDate() - 1);
      to = new Date(from); // copy "from" so both match
      break;
    case "thisWeek":
      from = new Date(today);
      from.setDate(today.getDate() - today.getDay());
      to = new Date();
      break;
    case "prevWeek":
      from = new Date(today);
      from.setDate(today.getDate() - today.getDay() - 7);
      to = new Date(from);
      to.setDate(from.getDate() + 6);
      break;
    case "thisMonth":
      from = startOfMonth(today);
      to = endOfMonth(today);
      break;
    case "prevMonth":
      from = startOfMonth(new Date(today.getFullYear(), today.getMonth() - 1, 1));
      to = endOfMonth(new Date(today.getFullYear(), today.getMonth() - 1, 1));
      break;
    case "thisQuarter":
      from = startOfQuarter(today);
      to = endOfQuarter(today);
      break;
    case "prevQuarter":
      let prevQ = new Date(today.getFullYear(), today.getMonth() - 3, 1);
      from = startOfQuarter(prevQ);
      to = endOfQuarter(prevQ);
      break;
    case "thisHalfYear":
      from = startOfHalfYear(today);
      to = endOfHalfYear(today);
      break;
    case "prevHalfYear":
      let prevHY = today.getMonth() < 6 ? new Date(today.getFullYear() - 1, 6, 1) : new Date(today.getFullYear(), 0, 1);
      from = startOfHalfYear(prevHY);
      to = endOfHalfYear(prevHY);
      break;
    case "thisFY":
      from = startOfFY(today);
      to = endOfFY(today);
      break;
    case "prevFY":
      let prevFY = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate());
      from = startOfFY(prevFY);
      to = endOfFY(prevFY);
      break;
    case "thisCY":
      from = new Date(today.getFullYear(), 0, 1);
      to = new Date(today.getFullYear(), 11, 31);
      break;
    case "prevCY":
      from = new Date(today.getFullYear() - 1, 0, 1);
      to = new Date(today.getFullYear() - 1, 11, 31);
      break;
    case "tillDate":
      const projectedLedger = ledgerProjection();
      if (projectedLedger.length > 0) {
        // Sort by date to find min and max
        const sorted = [...projectedLedger].sort((a, b) => new Date(a.date) - new Date(b.date));
        from = new Date(sorted[0].date); // first entry date
        to = new Date(sorted[sorted.length - 1].date); // last entry date
      } else {
        from = to = today; // fallback if ledger is empty
      }
      break;
    case "custom":
    default:
      customFields.style.display = "block";
      return; // Don't overwrite manual input
  }
  
  // Hide custom date fields when not needed
  customFields.style.display = "none";

  // Set values to inputs
  startInput.value = fmt(from);
  endInput.value = fmt(to);

  // Apply filter immediately (skip during initial render to avoid double render)
  if (applyFiltersImmediately !== false) applyFilters();
}

function applyFilters(preservePage = false) {
  isUsingFilter = true;
  
  const desc = document.getElementById('searchDesc').value.toLowerCase();
  const type = document.getElementById('filterType').value;
  const startDate = document.getElementById('startDate').value;
  const endDate = document.getElementById('endDate').value;
  const minAmount = parseFloat(document.getElementById('minAmount').value);
  const maxAmount = parseFloat(document.getElementById('maxAmount').value);
  const selectedAccount = document.getElementById('filter-accounts').value;
  
  const fullProjected = ledgerProjection();
  const filtered = fullProjected.filter(entry => {
    const matchesDesc = desc ? String(entry.desc || '').toLowerCase().includes(desc) || VaultCloud.transactionId(entry).toLowerCase().includes(desc) : true;
    const matchesType = type ? entry.type === type : true;
    const matchesStart = startDate ? entry.date >= startDate : true;
    const matchesEnd = endDate ? entry.date <= endDate : true;
    const matchesMinAmount = !isNaN(minAmount) ? entry.amount >= minAmount : true;
    const matchesMaxAmount = !isNaN(maxAmount) ? entry.amount <= maxAmount : true;
    const matchesAccount = selectedAccount ? entry.account === selectedAccount : true;
    
    return (
      matchesDesc &&
      matchesType &&
      matchesStart &&
      matchesEnd &&
      matchesMinAmount &&
      matchesMaxAmount &&
      matchesAccount
    );
  });
  
  globalFilterData = filtered;
  renderTable(filtered, false, fullProjected, preservePage === true);
  renderCharts(filtered);
  renderReports(filtered);
  renderAdvancedReports(filtered);
  updateSpecialInsights(filtered);
}

function clearFilters() {
  isUsingFilter = false;
  document.getElementById('searchDesc').value = '';
  document.getElementById('filterType').value = '';
  document.getElementById('startDate').value = '';
  document.getElementById('endDate').value = '';
  document.getElementById('minAmount').value = '';
  document.getElementById('maxAmount').value = '';
  document.getElementById('filter-accounts').value = '';
  
  const dateRange = document.getElementById("dateRange");
  dateRange.value = getSetting("defaultFilter", "thisMonth");
  handleDateRangeChange(false);
  applyFilters();
}

function saveToLocalStorage() {
  if (!VaultCloud.ready || !currentLedgerKey) return;
  VaultCloud.storage.setItem(currentLedgerKey, JSON.stringify(ledger));

  
  const account = document.getElementById("account").value;
  VaultCloud.storage.setItem("lastSelectedAccount", account);
}

function historySnapshot() {
  const names = JSON.parse(VaultCloud.storage.getItem("ledgers") || "[]");
  return names.map(name => [name, name === currentLedgerKey ? JSON.stringify(ledger) : VaultCloud.storage.getItem(name)]);
}
function restoreHistory(snapshot) {
  for (const [name, data] of snapshot) VaultCloud.storage.setItem(name, data);
  ledger = JSON.parse(VaultCloud.storage.getItem(currentLedgerKey) || "[]");
  invalidateLedgerProjectionCache();
  applyFilters();
}
function saveLastState() {
  lastState = historySnapshot();
  redoState = null;
}
function canRestoreHistory(target) {
  const toMap = snapshot => new Map(snapshot.flatMap(([name,data]) => JSON.parse(data || "[]").map(row => {
    const {transactionId, entryByUser, ...comparable} = row;
    const identity = JSON.stringify([row.id, row.transactionType === "linked-transaction" ? String(row.type).toLowerCase() : "entry"]);
    return [identity, JSON.stringify([name, Object.keys(comparable).sort().map(k => [k, comparable[k]])])];
  })));
  const before = toMap(historySnapshot()), after = toMap(target);
  for (const [id,row] of after) {
    if (!before.has(id) ? !VaultCloud.can("entries") : before.get(id) !== row && !VaultCloud.can("editTransactions")) return false;
  }
  for (const id of before.keys()) if (!after.has(id)) return false;
  return true;
}
function undoChange() {
  if (!lastState) return VaultDialog.notice({title:"Nothing to undo",message:"Make a transaction change before using Undo."});
  if (!canRestoreHistory(lastState)) return VaultDialog.notice({title:"Permission denied",message:"Undo requires permission for the resulting transaction additions, edits or deletions."});
  redoState = historySnapshot();
  const previous = lastState;
  lastState = null;
  restoreHistory(previous);
}
function redoChange() {
  if (!redoState) return VaultDialog.notice({title:"Nothing to redo",message:"There is no undone change to restore."});
  if (!canRestoreHistory(redoState)) return VaultDialog.notice({title:"Permission denied",message:"Redo requires permission for the resulting transaction additions, edits or deletions."});
  lastState = historySnapshot();
  const next = redoState;
  redoState = null;
  restoreHistory(next);
}

let pieChart, barChart, lineChart;

function renderCharts(data = ledgerProjection()) {
  if (typeof Chart === "undefined") return;
  Chart.defaults.color = "#aaa69c";
  Chart.defaults.borderColor = "#302d28";
  Chart.defaults.font.family = "DM Sans, system-ui, sans-serif";
  const ctxPie = document.getElementById("pieChart").getContext("2d");
  const ctxBar = document.getElementById("barChart").getContext("2d");
  const ctxLine = document.getElementById("lineChart").getContext("2d");
  
  let totalIncome = 0;
  let totalExpense = 0;
  let balance = 0;
  let monthlyTotals = {};
  let balanceOverTime = [];
  
  const sortedData = [...data].sort((a, b) => new Date(a.date) - new Date(b.date));
  
  sortedData.forEach(entry => {
    const month = new Date(entry.date).toISOString().slice(0, 7); // YYYY-MM
    if (!monthlyTotals[month]) monthlyTotals[month] = { income: 0, expense: 0 };
    
    if (entry.type === "income") {
      totalIncome += entry.amount;
      monthlyTotals[month].income += entry.amount;
      balance += entry.amount;
    } else {
      totalExpense += entry.amount;
      monthlyTotals[month].expense += entry.amount;
      balance -= entry.amount;
    }
    
    balanceOverTime.push({ date: entry.date, balance });
  });
  
  // Destroy old charts if exist
  pieChart?.destroy();
  barChart?.destroy();
  lineChart?.destroy();
  
  pieChart = new Chart(ctxPie, {
    type: "pie",
    data: {
      labels: ["Income", "Expense"],
      datasets: [{
        data: [totalIncome, totalExpense],
        backgroundColor: ["#62c58a", "#ff8177"]
      }]
    },
    options: {
      responsive: true,
      plugins: { title: { display: true, text: "Income vs Expense" } }
    }
  });
  
  barChart = new Chart(ctxBar, {
    type: "bar",
    data: {
      labels: Object.keys(monthlyTotals),
      datasets: [
      {
        label: "Income",
        data: Object.values(monthlyTotals).map(m => m.income),
        backgroundColor: "#62c58a"
      },
      {
        label: "Expense",
        data: Object.values(monthlyTotals).map(m => m.expense),
        backgroundColor: "#ff8177"
      }]
    },
    options: {
      responsive: true,
      plugins: { title: { display: true, text: "Monthly Totals" } },
      scales: {
        y: { beginAtZero: true }
      }
    }
  });
  
  lineChart = new Chart(ctxLine, {
    type: "line",
    data: {
      labels: balanceOverTime.map(item => item.date),
      datasets: [{
        label: "Balance Over Time",
        data: balanceOverTime.map(item => item.balance),
        borderColor: "#83b7e9",
        fill: false
      }]
    },
    options: {
      responsive: true,
      plugins: { title: { display: true, text: "Balance Trend" } },
      scales: {
        y: { beginAtZero: true }
      }
    }
  });
  const pie = document.getElementById("pieChart-container");
  const bar = document.getElementById("barChart-container");
  const line = document.getElementById("lineChart-container");
  
  if (pie) {
    pie.style.display = getSetting("chartShowPie", true) ? "block" : "none";
  }
  
  if (bar) {
    bar.style.display = getSetting("chartShowBar", true) ? "block" : "none";
  }
  
  if (line) {
    line.style.display = getSetting("chartShowLine", true) ? "block" : "none";
  }
}

function renderBudgetPlan() {
  const planCard = document.getElementById("budgetPlan");
  // Get settings
  const monthlyBudget = parseFloat(getSetting("monthlyBudget", 0)) || 0;
  const preferredLedgers = settings?.budgetPreferredLedgers?.selected || [];
  // Hide if invalid
  if (monthlyBudget <= 0) {
    planCard.classList.add("hidden");
    return;
  }
  
  // Check if current ledger is in preferred list
  if (!preferredLedgers.includes(currentLedgerKey)) {
    planCard.classList.add("hidden");
    return;
  }
  
  // Calculate this month’s expenses
  const now = new Date();
  const thisMonth = now.getMonth();
  const thisYear = now.getFullYear();
  
  let totalExpenses = 0;
  if (Array.isArray(ledger)) {
    ledgerProjection().forEach(tx => {
      const txDate = new Date(tx.date);
      if (
        tx.type === "expense" &&
        txDate.getMonth() === thisMonth &&
        txDate.getFullYear() === thisYear
      ) {
        totalExpenses += parseFloat(tx.amount) || 0;
      }
    });
  }
  // Update HTML
  document.getElementById("budgetExpenses").textContent = currencySymbol + totalExpenses.toFixed(2);
  document.getElementById("budgetLimit").textContent = currencySymbol + monthlyBudget.toFixed(2);
  document.getElementById("budgetRemaining").textContent = currencySymbol + (monthlyBudget - totalExpenses).toFixed(2);
  const remaining = (monthlyBudget - totalExpenses).toFixed(2);
  const remainingEl = document.getElementById("budgetRemaining");
  
  // Budget status responses
  const goodResponses = [
    "✅ Great! You're on track with your budget.",
    "💰 Spending is under control this month.",
    "🎯 Perfect! You’re within your planned budget.",
    "👏 Excellent, your finances are balanced."
  ];
  const badResponses = [
    "⚠️ Uh-oh! You’ve exceeded your budget.",
    "❌ Careful! Spending has crossed the limit.",
    "🚨 Budget breached — time to cut expenses.",
    "😬 Too much spent, watch your finances closely!"
  ];
  
  const statusEl = document.getElementById("budgetStatus");
  if (remaining >= 0) {
    remainingEl.classList.remove("danger");
    statusEl.textContent = goodResponses[Math.floor(Math.random() * goodResponses.length)];
    statusEl.className = "";
  } else {
    remainingEl.classList.add("danger");
    statusEl.textContent = badResponses[Math.floor(Math.random() * badResponses.length)];
    statusEl.className = "danger";
  }
  
  planCard.classList.remove("hidden");
  
}

function updateEntryFormAccess() {
  const form = document.getElementById("entryForm");
  const allowed = !!currentLedgerKey && VaultCloud.can(editingId !== null ? "editTransactions" : "entries");
  form.hidden = !VaultCloud.can(editingId !== null ? "editTransactions" : "entries");
  for (const control of form.elements) control.disabled = !allowed;
  const submit = form.querySelector('button[type="submit"]');
  submit.innerHTML = `<span class="btn-text">${editingId !== null ? '<i class="fa-solid fa-pen" aria-hidden="true"></i> Save changes' : '<i class="fa-solid fa-plus" aria-hidden="true"></i> Add entry'}</span><span class="btn-spinner" hidden><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i></span>`;
}
function updateLedgerSelect(resetFilters = true) {
  const select = document.getElementById("ledgerSelect");
  const ledgers = [...new Set(JSON.parse(VaultCloud.storage.getItem("ledgers") || "[]"))].sort((a,b) => a.localeCompare(b));
  select.replaceChildren();
  if (!ledgers.length) select.append(new Option("No ledgers available", ""));
  ledgers.forEach(name => select.append(new Option(name, name)));
  select.value = currentLedgerKey;
  select.disabled = !ledgers.length;
  document.getElementById("noLedgerMessage").hidden = !!ledgers.length;
  updateEntryFormAccess();
  if (resetFilters) clearFilters();
}
// 📥 Change selected ledger
document.getElementById("ledgerSelect").addEventListener("change", function(e) {
  const selected = e.target.value;
  if (!selected) return;
  if (editingId !== null) clearEntry();

  const data = JSON.parse(VaultCloud.storage.getItem(selected) || "[]");
  currentLedgerKey = selected;
  VaultCloud.storage.setItem("currentLedgerKey", currentLedgerKey);
  ledger = data;
  lastState = redoState = null;
  invalidateLedgerProjectionCache();

  buildFilterAccounts();
  applyFilters();
});

function applySettings() {
  // Export settings were retired; report calculations remain unchanged.
  
  const range = document.getElementById("dateRange");
  range.value = getSetting('defaultFilter', "thisMonth");
  
  currencySymbol = getSetting('currencySymbol', "₹");
  
}

// 🕒 Helper: get today's date in yyyy-mm-dd
function getCurrentDate() {
  return new Date().toISOString().split("T")[0];
}

function generateReports(data) {
  let dailyTotals = {};
  let monthlyTotals = {};
  let yearlyTotals = {};
  let incomes = [];
  let expenses = [];
  
  data.forEach(txn => {
    let dateObj = new Date(txn.date);
    let dayKey = txn.date;
    let monthKey = `${dateObj.getFullYear()}-${String(dateObj.getMonth()+1).padStart(2,'0')}`;
    let yearKey = dateObj.getFullYear();
    
    // Group totals
    if (txn.type === "income") {
      incomes.push(txn.amount);
      dailyTotals[dayKey] = (dailyTotals[dayKey] || { income: 0, expense: 0 });
      dailyTotals[dayKey].income += txn.amount;
      
      monthlyTotals[monthKey] = (monthlyTotals[monthKey] || { income: 0, expense: 0 });
      monthlyTotals[monthKey].income += txn.amount;
      
      yearlyTotals[yearKey] = (yearlyTotals[yearKey] || { income: 0, expense: 0 });
      yearlyTotals[yearKey].income += txn.amount;
    } else {
      expenses.push(txn.amount);
      dailyTotals[dayKey] = (dailyTotals[dayKey] || { income: 0, expense: 0 });
      dailyTotals[dayKey].expense += txn.amount;
      
      monthlyTotals[monthKey] = (monthlyTotals[monthKey] || { income: 0, expense: 0 });
      monthlyTotals[monthKey].expense += txn.amount;
      
      yearlyTotals[yearKey] = (yearlyTotals[yearKey] || { income: 0, expense: 0 });
      yearlyTotals[yearKey].expense += txn.amount;
    }
  });
  
  // Averages
  const avgDailyIncome = (Object.values(dailyTotals).reduce((sum, day) => sum + day.income, 0) / Object.keys(dailyTotals).length) || 0;
  const avgDailyExpense = (Object.values(dailyTotals).reduce((sum, day) => sum + day.expense, 0) / Object.keys(dailyTotals).length) || 0;
  
  const avgMonthlyIncome = (Object.values(monthlyTotals).reduce((sum, m) => sum + m.income, 0) / Object.keys(monthlyTotals).length) || 0;
  const avgMonthlyExpense = (Object.values(monthlyTotals).reduce((sum, m) => sum + m.expense, 0) / Object.keys(monthlyTotals).length) || 0;
  
  const avgYearlyIncome = (Object.values(yearlyTotals).reduce((sum, y) => sum + y.income, 0) / Object.keys(yearlyTotals).length) || 0;
  const avgYearlyExpense = (Object.values(yearlyTotals).reduce((sum, y) => sum + y.expense, 0) / Object.keys(yearlyTotals).length) || 0;
  
  // Min/Max
  const highestIncome = incomes.length ? Math.max(...incomes) : 0;
  const lowestIncome = incomes.length ? Math.min(...incomes) : 0;
  const highestExpense = expenses.length ? Math.max(...expenses) : 0;
  const lowestExpense = expenses.length ? Math.min(...expenses) : 0;
  
  return {
    avgDailyIncome,
    avgDailyExpense,
    avgMonthlyIncome,
    avgMonthlyExpense,
    avgYearlyIncome,
    avgYearlyExpense,
    highestIncome,
    lowestIncome,
    highestExpense,
    lowestExpense
  };
}

const insightEscape=value=>VaultCloud.escape(String(value??""));
const insightMoney=value=>currencySymbol+" "+Number(value).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
const insightMetric=(label,value)=>'<div class="analytics-row"><span class="analytics-label">'+insightEscape(label)+'</span><strong class="analytics-value">'+insightEscape(value)+'</strong></div>';
const insightDetail=value=>'<p class="analytics-detail">'+insightEscape(value)+'</p>';
const insightTile=(title,body)=>'<div class="analytics-tile"><h3>'+insightEscape(title)+'</h3>'+body+'</div>';
const insightValue=value=>'<div class="analytics-value">'+insightEscape(value)+'</div>';
function renderReports(data = ledgerProjection()) {
 const v=generateReports(data);
 const credits=data.some(t=>t.type==="income"),debits=data.some(t=>t.type==="expense");
 document.getElementById("reportsOutput").innerHTML=[
 ...["Daily","Monthly","Yearly"].map(p=>insightTile(p+" average",insightMetric("Income / credits",insightMoney(v["avg"+p+"Income"]))+insightMetric("Expense / debits",insightMoney(v["avg"+p+"Expense"])))),
 insightTile("Highest and lowest",insightMetric("Highest income",credits?insightMoney(v.highestIncome):"—")+insightMetric("Lowest income",credits?insightMoney(v.lowestIncome):"—")+insightMetric("Highest expense",debits?insightMoney(v.highestExpense):"—")+insightMetric("Lowest expense",debits?insightMoney(v.lowestExpense):"—"))
 ].join("");
}

function generateAdvancedReports(data = ledgerProjection()) {
  // Separate income & expense transactions
  const incomes = data.filter(txn => txn.type === "income");
  const expenses = data.filter(txn => txn.type === "expense");
  
  // Top 5 incomes & expenses (with all details)
  const topIncomes = [...incomes].sort((a, b) => b.amount - a.amount).slice(0, 5);
  const topExpenses = [...expenses].sort((a, b) => b.amount - a.amount).slice(0, 5);
  
  // Frequent transactions (by account only)
  const accountCount = {};
  data.forEach(txn => {
    let account = txn.account?.trim() || "No Account";
    accountCount[account] = (accountCount[account] || 0) + 1;
  });
  const frequentTransactions = Object.entries(accountCount)
    .filter(([account, count]) => count > 1)
    .sort((a, b) => b[1] - a[1]);
  
  // Recurring transactions (same account + amount + type)
  const recurringMap = {};
  data.forEach(txn => {
    let account = txn.account?.trim() || "No Account";
    const key = JSON.stringify({ account, amount: txn.amount, type: txn.type });
    if (!recurringMap[key]) {
      recurringMap[key] = { ...txn, count: 0 };
    }
    recurringMap[key].count++;
  });
  
  const recurringTransactions = Object.values(recurringMap).filter(r => r.count > 1);
  
  return { topIncomes, topExpenses, frequentTransactions, recurringTransactions };
}

function renderAdvancedReports(data = ledgerProjection()) {
 const {topIncomes,topExpenses,frequentTransactions,recurringTransactions}=generateAdvancedReports(data);
 const details=t=>[t.account,t.desc,t.date].filter(Boolean).join(" · ");
 const top=rows=>rows.map(t=>insightMetric(t.account||"Uncategorized",insightMoney(t.amount))+insightDetail(details(t))).join("")||insightDetail("No transactions found");
 document.getElementById("topIncomesList").innerHTML=top(topIncomes);
 document.getElementById("topExpensesList").innerHTML=top(topExpenses);
 document.getElementById("frequentList").innerHTML=frequentTransactions.map(([account,count])=>insightMetric(account,count+" transactions")).join("")||insightDetail("No repeated accounts found");
 document.getElementById("recurringList").innerHTML=recurringTransactions.map(t=>insightMetric((t.account||"Uncategorized")+" · "+(t.type==="income"?"Credit":"Debit")+" · "+insightMoney(t.amount),t.count+" times")+insightDetail(details(t))).join("")||insightDetail("No repeated transaction patterns found");
}

function generateUpcomingExpectations(data) {
  const now = new Date();
  const currentMonth = now.getMonth();
  const lastMonth = (currentMonth - 1 + 12) % 12;
  const currentYear = now.getFullYear();
  const lastMonthYear = lastMonth === 11 ? currentYear - 1 : currentYear;
  
  // Filter last month's transactions
  const lastMonthData = data.filter(txn => {
    const txnDate = new Date(txn.date);
    return txnDate.getMonth() === lastMonth && txnDate.getFullYear() === lastMonthYear;
  });
  
  // Group last month's transactions by desc + amount + type
  const recurringMap = {};
  lastMonthData.forEach(txn => {
    let desc = txn.desc?.trim() || "No Description";
    const key = JSON.stringify({ desc, amount: txn.amount, type: txn.type });
    recurringMap[key] = (recurringMap[key] || 0) + 1;
  });
  
  // Get current month's transactions
  const currentMonthData = data.filter(txn => {
    const txnDate = new Date(txn.date);
    return txnDate.getMonth() === currentMonth && txnDate.getFullYear() === currentYear;
  });
  const currentMonthKeys = new Set(
    currentMonthData.map(txn => JSON.stringify({ desc: txn.desc?.trim() || "No Description", amount: txn.amount, type: txn.type }))
  );
  
  // Expected transactions for this month (not yet recorded)
  const expectedTransactions = Object.entries(recurringMap)
    .filter(([key, count]) => count >= 1 && !currentMonthKeys.has(key))
    .map(([key]) => JSON.parse(key));
  
  return expectedTransactions;
}

function renderUpcomingExpectations(data = ledgerProjection()) {
  const upcoming = generateUpcomingExpectations(data);
  
  document.getElementById("upcomingList").innerHTML = upcoming.length ?
    upcoming.map(txn => `<li>${VaultCloud.escape(txn.desc)} – ${VaultCloud.escape(currencySymbol)} ${txn.amount} (${VaultCloud.escape(txn.type)})</li>`).join("") :
    "<li>No upcoming expected transactions found</li>";
}


// ===== Special Insights =====
function updateSpecialInsights(data = ledgerProjection()) {
 const credits=data.filter(t=>t.type==="income"),debits=data.filter(t=>t.type==="expense");
 const highest=rows=>{const t=rows.reduce((best,x)=>!best||Number(x.amount)>Number(best.amount)?x:best,null);return insightValue(t?insightMoney(t.amount):"—")+(t?insightDetail([t.account,t.desc,t.date].filter(Boolean).join(" · ")):"");};
 document.getElementById("highestIncome").innerHTML=highest(credits);
 document.getElementById("highestExpense").innerHTML=highest(debits);
 const expenseDates=new Set(debits.map(t=>t.date)),zeroDates=[...new Set(data.map(t=>t.date))].filter(d=>!expenseDates.has(d));
 document.getElementById("zeroDays").innerHTML=insightValue(zeroDates.length)+'<p class="analytics-detail analytics-dates">'+insightEscape(zeroDates.length?zeroDates.join(" · "):"No recorded transaction days without debits.")+'</p>';
 const income=credits.reduce((s,t)=>s+Number(t.amount),0),expense=debits.reduce((s,t)=>s+Number(t.amount),0);
 document.getElementById("incomeRatio").innerHTML=insightValue(income?(expense/income*100).toFixed(1)+"%":"—")+insightDetail("Debits ÷ credits × 100");
}

// Auto-update on changes
function refreshReports() {
  renderCharts();
  renderReports();
  renderAdvancedReports();
  updateSpecialInsights();
  buildFilterAccounts();
}

// Auto-download retired; snapshots are saved to NDC MongoDB.


function updateTxnCount() {

}


function scrollToTop(top = 0) {
  window.scrollTo({ top: top, behavior: 'smooth' });
}

function focusInput() {
  document.getElementById("desc").focus()
}
// Show button only when scrolled down
window.addEventListener('scroll', () => {
  const btn = document.getElementById('scrollTopBtn');
  if (window.scrollY > 200) {
    btn.classList.remove("hide");
    btn.classList.add("show");
  } else {
    btn.classList.remove("show");
    btn.classList.add("hide");
  }
});

// === Wealth Light Update ===
function updateWealthLight(income, expenses) {
  const light = document.getElementById("wealthLight");
  const title = document.getElementById("wealthTitle");
  if (!light) return;
  
  if (income >= expenses) {
    light.className = "wealth-light green";
    title.textContent = "Good financial health";
  } else if (income >= expenses * 0.7) {
    light.className = "wealth-light yellow";
    title.textContent = "Warning: More expenses than income";
  } else {
    light.className = "wealth-light red";
    title.textContent = "Danger: Too many expenses!";
  }
}

// === Smart Plan for Low Balance ===
function showLowBalancePlan(balance) {
  const alertDiv = document.getElementById("planSection");
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth();
  const lowAmount = getSetting("planLimit", 500);
  const planLimit = document.getElementById("planLimit");
  if (planLimit) planLimit.textContent = lowAmount;
  // Get remaining days in this month
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const remainingDays = daysInMonth - today.getDate() + 1; // include today
  if (balance < 0) {
    alertDiv.style.display = "block";
    alertDiv.innerHTML = `
      <h2><i class="fa-solid fa-warning"></i> Low Balance Alert</h2>
      <p>Your balance is low</p>
      <p>Suggested expense plan for this Month:</p>
      <ul>
        <li>Total Remaining Days: ${remainingDays}</li>
        <li>Daily Allowance: 00</li>
      </ul>
      <p><b>Total Planned = No expenses per day until some income is received.</b></p>
    `;
    return;
  }
  if (balance < lowAmount && remainingDays > 0) {
    const perDay = Math.floor(balance / remainingDays);
    
    alertDiv.innerHTML = `
      <h2><i class="fa-solid fa-warning"></i> Low Balance Alert</h2>
      <p>Your balance is below ${VaultCloud.escape(currencySymbol + lowAmount)}.</p>
      <p>Suggested expense plan for this Month (equal split):</p>
      <ul>
        <li>Total Remaining Days: ${remainingDays}</li>
        <li>Daily Allowance: ~${VaultCloud.escape(currencySymbol + perDay)} per day</li>
      </ul>
      <p><b>Total Planned ${perDay + " x " + remainingDays}  = ${VaultCloud.escape(currencySymbol)} ${perDay * remainingDays}</b></p>
    `;
    alertDiv.style.display = "block";
  } else {
    alertDiv.style.display = "none";
  }
  alertDiv.style.display = getSetting('alertSection', true) ? 'block' : 'none';
}



document.addEventListener("vault-ready", async function() {
  const startTime = performance.now();
  Object.assign(settings, loadSettingsValues());
  applySettings();

  // Initialize branch selector with cached data first (synchronous)
  const cachedBranches = VaultMasters.linkedBranchCentres();
  document.getElementById("txnBranch").replaceChildren(...cachedBranches.map(b=>new Option(b.label,b.value)));
  buildAccountSelector();

  let savedLedgers = JSON.parse(VaultCloud.storage.getItem("ledgers") || "[]");
  savedLedgers = [...new Set(savedLedgers)];

  // Ledger lifecycle is managed exclusively in Masters. An empty workspace remains empty.
  const selected = VaultCloud.storage.getItem("currentLedgerKey");
  currentLedgerKey = savedLedgers.includes(selected) ? selected : savedLedgers[0] || "";
  if (currentLedgerKey && currentLedgerKey !== selected) VaultCloud.storage.setItem("currentLedgerKey", currentLedgerKey);
  let reportTarget = null;
  try {
    reportTarget = JSON.parse(sessionStorage.getItem("vault-report-target") || "null");
    sessionStorage.removeItem("vault-report-target");
    if (reportTarget?.ledgerKey) {
      let found = false;
      for (const name of savedLedgers) {
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(name));
        const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
        if (key === reportTarget.ledgerKey) { currentLedgerKey = name; found = true; break; }
      }
      if (found) VaultCloud.storage.setItem("currentLedgerKey", currentLedgerKey);
      else { reportTarget = null; void VaultDialog.notice({ title: "Ledger unavailable", message: "This ledger no longer exists." }); }
    }
  } catch { reportTarget = null; }
  ledger = JSON.parse(VaultCloud.storage.getItem(currentLedgerKey) || "[]");
  invalidateLedgerProjectionCache();

  document.getElementById("exportLedgerTransactions").addEventListener("click", () => VaultCloud.exportTransactions(document.getElementById("ledgerTransactionTable"), currentLedgerKey + "-transactions"));

  setToday();
  setDeafults()
  updateLedgerSelect(false);
  if (!VaultCloud.can("settings")) document.querySelectorAll(".dashboard-profile-edit").forEach(el => { el.hidden = true; });
  if (!VaultCloud.can("entries")) {
    document.getElementById("scrollTopBtn").hidden = true;
    const note = document.createElement("p"); note.className = "ledger-selection-hint"; note.textContent = VaultCloud.can("editTransactions") ? "New entries are disabled. Use Edit in the transaction row menu to modify an existing entry." : "New transaction entries are disabled for this sub ID."; document.getElementById("entryForm").before(note);
  }
  if (!["entries","editTransactions","deleteTransactions"].some(permission => VaultCloud.can(permission))) {
    document.querySelectorAll('[onclick="undoChange()"],[onclick="redoChange()"]').forEach(el => { el.hidden = true; });
  }

  // Compute projection once and reuse
  const projected = ledgerProjection();

  // Consolidate initial rendering - batch DOM operations
  requestAnimationFrame(() => {
    buildFilterAccounts();
    handleDateRangeChange(false);
    applyFilters();

    // Handle report target navigation after initial render
    if (reportTarget?.id) {
      let targetEntry = null;
      if (reportTarget.accountingSource) {
        targetEntry = projected.find(tx =>
          tx.id === reportTarget.id &&
          tx.accountingSource === true &&
          tx.accountingJournalId === reportTarget.accountingJournalId &&
          tx.accountingLine === reportTarget.accountingLine
        );
        if (targetEntry && reportTarget.transactionId) {
          const actualTxnId = VaultCloud.transactionId(targetEntry);
          if (actualTxnId !== reportTarget.transactionId) targetEntry = null;
        }
      } else {
        targetEntry = projected.find(tx => tx.id === reportTarget.id) || ledger.find(tx => tx.id === reportTarget.id);
      }
      if (!targetEntry) void VaultDialog.notice({ title: "Transaction unavailable", message: "This transaction no longer exists in the selected ledger." });
      else if (reportTarget.action === "delete") deleteEntry(targetEntry.id, targetEntry.desc);
      else editEntry(targetEntry.id);
    }

    console.log(`[Home Render] Initial render completed in ${(performance.now() - startTime).toFixed(2)}ms`);
  });

});
