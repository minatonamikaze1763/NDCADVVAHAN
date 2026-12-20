/* Account masters are account-scoped settings in the authenticated Vault snapshot. */
(function () {
  "use strict";
  const KEY = "accountMasters";
  const MAX_GROUPS = 50, MAX_ACCOUNTS = 500, MAX_NAME = 100;
  let vahan = { connected: false, customers: [], finance: [], branches: [] };
  const importedGroups = () => [...(vahan.connected ? [
    { name: "Customers", accounts: vahan.customers.map(c => c.id + " - " + c.name) },
    { name: "Finance", accounts: vahan.finance.slice() },
     ] : []), {name:"Branches",accounts:linkedBranchCentres().map(b=>b.label)}];
  function isImportedMaster(name) { return ["customers", "finance", "branches"].includes(key(name)); }
  function isImportedAccount(name) { return importedGroups().some(g => g.accounts.some(a => key(a) === key(name))); }
  function imported() { return importedGroups(); }
  async function addBranch(raw){if(!VaultCloud.can("masters"))throw Error("Masters permission required.");const name=nameOf(raw);if(linkedBranchCentres().some(b=>key(b.label)===key(name)||key(b.value)===key(name)))throw Error("Branch already exists.");const saved=getSettings();saved.localBranches={value:[...(saved.localBranches?.value||[]),name]};VaultCloud.storage.setItem("vaultSettings",JSON.stringify(saved));if(!await VaultCloud.flush())throw Error("Branch save pending.");}
  function branchLabel(value){
    if(!value||value==="HO")return "HO";
    const options=linkedBranchCentres();
    return options.find(b=>b.value===value||b.value==="VAHAN:"+String(value).replace(/^VAHAN:/,""))?.label||
      linkedBranches().find(b=>b.id===String(value).replace(/^VAHAN:/,""))?.name||
      (typeof value==="string"&&value.startsWith("VAHAN:")?"Unknown VAHAN branch":value);
  }
  function customerCentre(customer){
    if(!customer)return "HO";
    if(String(customer.branchName||"").trim().toLowerCase()==="ho")return "HO";
    const choices=linkedBranchCentres();
    const raw=String(customer.branchId||"");
    const value=raw.startsWith("VAHAN:")?raw:(raw?"VAHAN:"+raw:"");
    if(value&&choices.some(b=>b.value===value))return value;
    const name=String(customer.branchName||"").trim().toLocaleLowerCase("en-IN");
    return choices.find(b=>b.label.toLocaleLowerCase("en-IN")===name)?.value||"HO";
  }
  function linkedCustomers() { return vahan.connected ? vahan.customers.slice() : []; }
  function linkedBranches() { return vahan.connected ? vahan.branches.slice() : []; }
  function linkedBranchCentres() {
    const branches = linkedBranches(), counts = new Map();
    branches.forEach(b => counts.set(key(b.name), (counts.get(key(b.name)) || 0) + 1));
    return [{value:"HO",label:"HO"},...((getSettings().localBranches?.value||[]).map(b=>({value:b,label:b}))),...branches.filter(b=>key(b.name)!=="ho").map(b => ({ value: "VAHAN:" + b.id, label: b.name + (counts.get(key(b.name)) > 1 ? " · " + b.id.slice(-6).toUpperCase() : "") }))];
  }
  async function refreshVahan() {
    try {
      const session=localStorage.getItem("ndcCloudWorkspaceToken")||sessionStorage.getItem("ndcCloudWorkspaceToken");
      if(!session)return importedGroups();
      const response=await fetch("https://server.nextdimensioncustoms.in/api/upload-portal/native-accounting/cloud-masters",{headers:{Authorization:"Bearer "+session},cache:"no-store"});
      if(!response.ok)throw Error("Dealership masters unavailable ("+response.status+")");
      const data=await response.json();
      vahan={connected:true,customers:data.customers||[],finance:data.finance||[],branches:data.branches||[]};
      document.dispatchEvent(new CustomEvent("vault-vahan-refreshed"));
    }catch(error){console.warn("Dealership finance masters could not load:",error.message);}
    return importedGroups();
  }
  const accountOptions=new WeakMap();
  function filterOptions(select, query = "") {
    if (!select) return;
    const previous=select.value,term=key(query);
    const originals=accountOptions.get(select)||[...select.children].map(n=>n.cloneNode(true));
    const filtered=[];
    for(const original of originals){
      if(original.tagName==="OPTGROUP"){
        const matches=key(original.label).includes(term),group=original.cloneNode(false);
        for(const option of original.children){
          if(matches||key(option.textContent).includes(term)||key(option.value).includes(term))group.append(option.cloneNode(true));
        }
        if(group.children.length)filtered.push(group);
      }else filtered.push(original.cloneNode(true));
    }
    select.replaceChildren(...filtered);
    if([...select.options].some(o=>o.value===previous))select.value=previous;
    else select.selectedIndex=0;
  }
  const defaultGroups = [
    { name: "Assets", accounts: ["Bank", "Cash", "Mutual Funds", "Accounts Receivable", "Fixed Assets", "Investments", "Prepaid Expenses", "Inventory", "Savings", "Office"] },
    { name: "Liabilities", accounts: ["Accounts Payable", "Credit Card", "Loans", "Taxes Payable", "Funds Held on Behalf of Others"] },
    { name: "Equity", accounts: ["Capital", "Owner’s Equity", "Retained Earnings"] },
    { name: "Income", accounts: ["Bonus", "Business Income", "Vehicle Sales", "Commission", "Interest", "Other Income", "Salary", "Incentive"] },
    { name: "Expenses", accounts: ["Bills", "Education", "Entertainment", "Food", "Healthcare", "Insurance", "Miscellaneous", "Rent", "Shopping", "Subscriptions", "Taxes", "Travel", "Utilities", "Business Partners", "Refunds", "Repairs & Maintenance", "Fuel", "Telecom", "Service Charges", "Family Support", "Vehicle", "Cash Reimbursement", "Household", "Bank Charges", "Attendence", "Exchange", "Leave", "Sunday or Extra duty", "Half-day", "Balance Diff", "Rapido", "Orders"] }
  ];
  const key = value => String(value ?? "").trim().toLocaleLowerCase("en-IN");
  const isSystem = name => key(name) === "capital";
  // Older snapshots did not record origins. Conservatively treat all seeded names as built-in.
  const seededNames = new Set(defaultGroups.flatMap(group => group.accounts.map(key)));
  const isSystemGenerated = name => seededNames.has(key(name));
  const isSystemMaster = name => defaultGroups.some(group => key(group.name) === key(name));
  function protectExisting(next) {
    for (const group of read().filter(g => !isImportedMaster(g.name))) {
      const target = next.find(item => item.name === group.name);
      if ((isSystemMaster(group.name) || group.accounts.some(isSystemGenerated)) && !target) throw new Error("System masters cannot be renamed or deleted.");
      for (const account of group.accounts) if (isSystemGenerated(account) && !target?.accounts.includes(account)) throw new Error("System accounts cannot be edited, moved or deleted.");
    }
  }
  const nameOf = value => {
    if (typeof value !== "string" || !value.trim() || value.trim().length > MAX_NAME || /[\u0000-\u001f\u007f]/.test(value)) throw new Error("Enter a valid name (1–100 characters).");
    return value.trim();
  };
  function defaults() { return defaultGroups.map(group => ({ name: group.name, accounts: [...group.accounts] })); }
  function withVehicleSales(groups) {
    if (groups.some(g => g.accounts.some(account => key(account) === "vehicle sales"))) return groups;
    const income = groups.find(g => key(g.name) === "income");
    if (!income || groups.reduce((n, g) => n + g.accounts.length, 0) >= MAX_ACCOUNTS) return groups;
    return groups.map(g => g === income ? { ...g, accounts: [...g.accounts, "Vehicle Sales"] } : g);
  }
  function validate(groups) {
    if (!Array.isArray(groups) || groups.length < 1 || groups.length > MAX_GROUPS) throw new Error("Account masters must contain between 1 and 50 groups.");
    const seenGroups = new Set(), seenAccounts = new Set();
    let count = 0;
    const result = groups.map(group => {
      if (!group || typeof group !== "object" || !Array.isArray(group.accounts)) throw new Error("Invalid account master configuration.");
      const name = nameOf(group.name), groupKey = key(name);
      if (seenGroups.has(groupKey)) throw new Error("A master with that name already exists.");
      seenGroups.add(groupKey);
      const accounts = group.accounts.map(raw => {
        const account = nameOf(raw), accountKey = key(account);
        if (seenAccounts.has(accountKey)) throw new Error("An account with that name already exists. Account names must be unique across all masters.");
        seenAccounts.add(accountKey);
        if (++count > MAX_ACCOUNTS) throw new Error("The account master limit is 500 accounts.");
        return account;
      });
      return { name, accounts };
    });
    if (!result.some(group => group.accounts.includes("Capital"))) throw new Error("Capital is required for automatic opening-balance entries and cannot be removed.");
    return result;
  }
  function getSettings() {
    const saved = JSON.parse(VaultCloud.storage.getItem("vaultSettings") || "{}");
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new Error("Settings could not be read.");
    return saved;
  }
  function read() {
    if (!VaultCloud.ready) throw new Error("Sign in before accessing account masters.");
    const saved = getSettings();
    const stored = Object.hasOwn(saved, KEY) ? validate(saved[KEY]?.value) : defaults();
    return [...withVehicleSales(stored.filter(g => !isImportedMaster(g.name))), ...importedGroups()];
  }
  async function save(groups) {
    if (!VaultCloud.can("masters")) throw new Error("Masters are read-only for this sub ID.");
    if (!VaultCloud.ready) throw new Error("Sign in before saving account masters.");
    const normalized = validate(groups.filter(g => !isImportedMaster(g.name)));
    if (groups.some(g => isImportedMaster(g.name) && JSON.stringify(g.accounts) !== JSON.stringify((importedGroups().find(x => x.name === g.name) || {}).accounts))) throw new Error("Linked VAHAN accounts are read-only.");
    protectExisting(normalized);
    const saved = getSettings();
    saved[KEY] = { value: normalized };
    VaultCloud.storage.setItem("vaultSettings", JSON.stringify(saved));
    if (!await VaultCloud.flush()) throw new Error("Account masters could not be synced to NDC Cloud.");
  }
  function addMaster(groups, raw) {
    if (isImportedMaster(raw)) throw new Error("VAHAN master names are reserved.");
    return [...validate([...groups.filter(g => !isImportedMaster(g.name)), { name: nameOf(raw), accounts: [] }]), ...importedGroups()];
  }
  function addAccount(groups, master, raw) {
    if (isImportedMaster(master)) throw new Error("Linked VAHAN accounts are read-only.");
    const account = nameOf(raw);
    if (!groups.some(group => group.name === master)) throw new Error("Select a valid master.");
    return [...validate(groups.filter(g => !isImportedMaster(g.name)).map(group => group.name === master ? { ...group, accounts: [...group.accounts, account] } : group)), ...importedGroups()];
  }
  function renameAccount(groups, master, account, raw) {
    if (isSystemGenerated(account) || isImportedAccount(account) || isImportedMaster(master)) throw new Error("Linked VAHAN accounts cannot be edited.");
    if (!groups.some(group => group.name === master && group.accounts.includes(account))) throw new Error("This account is no longer available.");
    const next = nameOf(raw);
    if (isSystemGenerated(next)) throw new Error("That name is reserved for a built-in account.");
    if (key(next) !== key(account) && VaultCloud.ready && usage().has(key(next))) throw new Error("That name is already used by historical transactions. Choose a different account name.");
    return [...validate(groups.filter(g => !isImportedMaster(g.name)).map(group => group.name === master ? {...group, accounts: group.accounts.map(name => name === account ? next : name)} : group)), ...importedGroups()];
  }
  async function saveRenamedAccount(groups, master, account, raw) {
    if (!VaultCloud.can("masters")) throw new Error("Masters are read-only for this sub ID.");
    if (!VaultCloud.ready) throw new Error("Sign in before saving account masters.");
    const next = nameOf(raw), normalized = renameAccount(groups, master, account, next);
    if (next === account) return;
    const saved = getSettings(), ledgers = JSON.parse(VaultCloud.storage.getItem("ledgers") || "[]");
    const changes = [];
    for (const ledger of ledgers) {
      const entries = JSON.parse(VaultCloud.storage.getItem(ledger) || "[]");
      let changed = false;
      for (const entry of entries) {
        // Account names are globally case-insensitive. Preserve IDs, amounts, dates and linked references.
        if (typeof entry.account === "string" && key(entry.account) === key(account)) { entry.account = next; changed = true; }
      }
      if (changed) changes.push([ledger, entries]);
    }
    saved[KEY] = {value: normalized.filter(g => !isImportedMaster(g.name))};
    for (const [ledger, entries] of changes) VaultCloud.storage.setItem(ledger, JSON.stringify(entries));
    if (key(VaultCloud.storage.getItem("lastSelectedAccount")) === key(account)) VaultCloud.storage.setItem("lastSelectedAccount", next);
    VaultCloud.storage.setItem("vaultSettings", JSON.stringify(saved));
    if (!await VaultCloud.flush()) throw new Error("Account changes could not be synced to NDC Cloud.");
  }
  function removeAccount(groups, master, account) {
    if (isSystemGenerated(account) || isImportedAccount(account) || isImportedMaster(master)) throw new Error("Dealership-linked accounts cannot be deleted.");
    if (!groups.some(group => group.name === master && group.accounts.includes(account))) throw new Error("This account is no longer available.");
    return [...validate(groups.filter(g => !isImportedMaster(g.name)).map(group => group.name === master ? { ...group, accounts: group.accounts.filter(name => name !== account) } : group)), ...importedGroups()];
  }
  function removeMaster(groups, master) {
    const group = groups.find(item => item.name === master);
    if (!group) throw new Error("This master is no longer available.");
    if (isImportedMaster(master) || isSystemMaster(group.name) || group.accounts.some(isSystemGenerated)) throw new Error("System masters and masters containing system accounts cannot be deleted.");
    return [...validate(groups.filter(item => !isImportedMaster(item.name) && item.name !== master)), ...importedGroups()];
  }
  function isActive(account) { return read().some(group => group.accounts.includes(account)); }
  function populate(select, { placeholder = "Select Account", historical = "" } = {}) {
    const groups = read();
    select.replaceChildren();
    const prompt = new Option(placeholder, "", true, true);
    prompt.disabled = true;
    select.append(prompt);
    let hasHistorical = false;
    groups.forEach(group => {
      if (key(group.name) === "branches" || !group.accounts.length) return;
      const optgroup = document.createElement("optgroup");
      optgroup.label = group.name;
      group.accounts.slice().sort((a, b) => a.localeCompare(b, "en-IN")).forEach(account => {
        optgroup.append(new Option(account, account));
        if (account === historical) hasHistorical = true;
      });
      select.append(optgroup);
    });
    // Only expose an inactive name while editing the existing transaction with that name.
    if (historical && !hasHistorical) {
      const optgroup = document.createElement("optgroup");
      optgroup.label = "Historical account (existing entry only)";
      optgroup.append(new Option(historical, historical));
      select.append(optgroup);
    }
    select.value = historical || "";
    accountOptions.set(select,[...select.children].map(n=>n.cloneNode(true)));
  }
  function usage() {
    const counts = new Map();
    const ledgers = JSON.parse(VaultCloud.storage.getItem("ledgers") || "[]");
    ledgers.forEach(name => {
      const entries = JSON.parse(VaultCloud.storage.getItem(name) || "[]");
      if (!Array.isArray(entries)) return;
      entries.forEach(entry => {
        if (typeof entry?.account === "string" && entry.account.trim()) {
          const account = key(entry.account);
          counts.set(account, (counts.get(account) || 0) + 1);
        }
      });
    });
    return counts;
  }
  window.VaultMasters = { addBranch, branchLabel, customerCentre, refreshVahan, imported, linkedCustomers, linkedBranches, linkedBranchCentres, isImportedMaster, isImportedAccount, filterOptions, read, save, defaults, validate, addMaster, addAccount, removeMaster, removeAccount, renameAccount, saveRenamedAccount, isActive, isSystem, isSystemGenerated, isSystemMaster, populate, usage, key };
})();
