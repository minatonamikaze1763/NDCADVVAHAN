(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const masterForm = $("masterForm"), accountForm = $("accountForm");
  const masterName = $("masterName"), accountMaster = $("accountMaster"), accountName = $("accountName");
  const search = $("masterSearch"), list = $("masterGroups"), status = $("masterStatus"), retry = $("masterRetry");
  const createLedger = $("createLedger"), ledgerSearch = $("ledgerSearch"), ledgerList = $("ledgerMasterList");
  let groups = [], counts = new Map(), busy = false, pending = false, initialized = false;
  function el(tag, cls, content) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (content !== undefined) node.textContent = content;
    return node;
  }
  function icon(name) { const node = el("i", "fa-solid " + name); node.setAttribute("aria-hidden", "true"); return node; }
  function button(label, glyph, handler, disabled = false, cls = "") {
    const node = el("button", cls); node.type = "button"; node.disabled = disabled;
    node.append(icon(glyph), document.createTextNode(" " + label));
    node.addEventListener("click", handler); return node;
  }
  function setStatus(message, state = "") { status.textContent = message; status.dataset.state = state; }
  function locked() { return !initialized || busy || pending || !VaultCloud.can("masters"); }
  function usage(account) { return counts.get(VaultMasters.key(account)) || 0; }
  function historyMessage(n) { return n ? n + " historical transaction record" + (n === 1 ? "" : "s") + " will remain unchanged." : "Existing ledger records will not be changed."; }
  function render() {
    $("masterCount").textContent = groups.length;
    $("accountCount").textContent = groups.reduce((n, group) => n + group.accounts.length, 0);
    const selection = accountMaster.value;
    accountMaster.replaceChildren(new Option("Select master", ""));
    groups.filter(group => !VaultMasters.isImportedMaster(group.name)).forEach(group => accountMaster.append(new Option(group.name, group.name)));
    if (groups.some(group => group.name === selection)) accountMaster.value = selection;
    for (const form of [masterForm, accountForm]) for (const control of form.elements) control.disabled = locked();
    masterForm.hidden = accountForm.hidden = !VaultCloud.can("masters");
    createLedger.hidden = !VaultCloud.can("masters");
    search.disabled = !initialized;
    retry.hidden = !pending;
    retry.disabled = busy;
    renderList();
    createLedger.disabled = locked();
    ledgerSearch.disabled = !initialized;
    renderLedgers();
  }
  function renderList() {
    list.replaceChildren();
    const query = VaultMasters.key(search.value);
    for (const group of groups) {
      const groupMatches = VaultMasters.key(group.name).includes(query);
      const visible = group.accounts.filter(account => groupMatches || VaultMasters.key(account).includes(query)).sort((a,b) => a.localeCompare(b,"en-IN"));
      if (!groupMatches && !visible.length) continue;
      const card = el("article", "master-group");
      const header = el("div", "master-group-header");
      const heading = el("div", "master-group-heading");
      heading.append(el("h3", "", group.name), el("p", "", group.accounts.length + " account" + (group.accounts.length === 1 ? "" : "s")));
      const controls = el("div", "master-row-actions");
      if (VaultCloud.can("masters") && !VaultMasters.isImportedMaster(group.name)) controls.append(button("Add account", "fa-plus", () => { accountMaster.value = group.name; accountName.focus(); }, locked()));
      const protectedGroup = VaultMasters.isImportedMaster(group.name) || VaultMasters.isSystemMaster(group.name) || group.accounts.some(VaultMasters.isSystemGenerated);
      const deleteGroup = button("Delete master", "fa-trash", () => deleteMaster(group), locked() || protectedGroup, "danger-button");
      if (protectedGroup) { const badge = el("span","master-protected"); badge.append(icon("fa-lock"), document.createTextNode(" System protected")); controls.append(badge); } else if (VaultCloud.can("masters")) controls.append(deleteGroup);
      if(group.name==="Branches"&&VaultCloud.can("masters"))controls.append(button("Add branch","fa-plus",async()=>{const name=await VaultDialog.input({title:"Add branch",message:"Enter the branch name.",confirmLabel:"Add branch",input:{label:"Branch name",maxLength:80}});if(!name)return;try{await VaultMasters.addBranch(name);groups=VaultMasters.read();render();}catch(e){await VaultDialog.notice({title:"Branch unavailable",message:e.message});}},locked()));
      header.append(heading, controls); card.append(header);
      const nodes = el("ul", "master-nodes");
      visible.forEach(account => {
        const row = el("li", "master-node"), name = el("span", "master-node-name");
        name.append(icon("fa-arrow-turn-up"), el("span", "", account));
        const n = usage(account);
        row.append(name, el("span", "master-node-meta", n + " transaction" + (n === 1 ? "" : "s")));
        if (VaultMasters.isImportedAccount(account) || VaultMasters.isSystemGenerated(account)) { const badge = el("span","master-protected"); badge.append(icon("fa-lock"),document.createTextNode(" System account")); row.append(badge); }
        else if (VaultCloud.can("masters")) {
          const actions = el("div","master-row-actions");
          if (!VaultMasters.isSystemGenerated(account)) {
            const edit = button("Edit", "fa-pen", () => editAccount(group,account), locked());
            edit.setAttribute("aria-label","Edit account "+account);
            actions.append(edit);
          } else name.append(el("span","master-protected","Built-in"));
          const remove = button("Delete", "fa-trash", () => deleteAccount(group, account), locked(), "danger-button");
          remove.setAttribute("aria-label", "Delete account " + account);
          actions.append(remove); row.append(actions);
        }
        nodes.append(row);
      });
      if (visible.length) card.append(nodes);
      else card.append(el("p", "master-empty", "No accounts in this master yet."));
      list.append(card);
    }
    if (!list.children.length) list.append(el("p", "master-empty", initialized ? "No masters or accounts match your search." : "Account masters are not available yet."));
  }
  function renderLedgers() {
    ledgerList.replaceChildren();
    if (!initialized) return;
    const rows = VaultLedgers.summary().sort((a,b) => a.name.localeCompare(b.name,"en-IN"));
    $("ledgerCount").textContent = rows.length;
    const query = VaultMasters.key(ledgerSearch.value);
    const currency = JSON.parse(VaultCloud.storage.getItem("vaultSettings") || "{}").currencySymbol?.value || "₹";
    for (const item of rows.filter(row => VaultMasters.key(row.name).includes(query))) {
      const card = el("article", "ledger-master-row");
      const name = el("div","ledger-master-name");
      const title = el("div","ledger-master-title");
      title.append(icon("fa-book"),el("strong","",item.name));
      if (item.selected) title.append(el("span","ledger-selected-chip","Selected"));
      name.append(title,el("p","",item.count+" transaction"+(item.count===1?"":"s")+(item.linked?" · Linked transfers":"")));
      const balance = el("div","ledger-master-balance");
      balance.append(el("small","","Balance"),el("strong",item.balance < 0 ? "danger" : "",currency+" "+new Intl.NumberFormat("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2}).format(item.balance)));
      const controls = el("div","master-row-actions");
      const edit = button("Edit", "fa-pen", () => editLedger(item.name), locked());
      edit.setAttribute("aria-label","Edit ledger "+item.name);
      const remove = button("Delete","fa-trash",() => deleteLedger(item.name),locked(),"danger-button");
      remove.setAttribute("aria-label","Delete ledger "+item.name);
      if (VaultCloud.can("masters")) controls.append(edit,remove); card.append(name,balance,controls); ledgerList.append(card);
    }
    if (!ledgerList.children.length) ledgerList.append(el("p","master-empty",rows.length?"No ledgers match your search.":"No ledgers yet. Select New ledger to create one."));
  }
  async function newLedger() {
    if (locked()) return;
    const name = await VaultDialog.input({title:"Create new ledger",message:"Name the ledger to organize its transactions and balance separately.",detail:"A zero-value Capital opening balance is created automatically.",confirmLabel:"Create ledger",icon:"fa-folder-plus",input:{label:"Ledger name",placeholder:"e.g. Business Bank",maxLength:80,validate:name=>VaultLedgers.validateName(name)}});
    if (name === null || locked()) return;
    try { const plan = VaultLedgers.planCreate(name); await persistOperation(() => VaultLedgers.save(plan)); }
    catch(error) { warn(error); }
  }
  async function editLedger(old) {
    if (locked()) return;
    const name = await VaultDialog.input({title:"Edit ledger details",message:"Rename this ledger without changing its transactions or transaction IDs.",confirmLabel:"Save changes",icon:"fa-pen",input:{label:"Ledger name",value:old,maxLength:80,validate:name=>VaultLedgers.validateName(name,old)}});
    if (name === null || locked() || name === old) return;
    try { const plan = VaultLedgers.planRename(old,name); await persistOperation(() => VaultLedgers.save(plan)); }
    catch(error) { warn(error); }
  }
  async function deleteLedger(name) {
    if (locked()) return;
    try {
      const impact = VaultLedgers.deletionImpact(name);
      if (impact.requiresDelete && !VaultCloud.can("deleteTransactions")) return VaultDialog.notice({title:"Permission denied",message:"Delete transactions permission is required to remove a ledger containing transactions."});
      if (impact.linked && !impact.allowed) return VaultDialog.notice({title:"Ledger contains linked transfers",message:"Delete linked transfers first, or enable linked-ledger deletion in Settings."});
      const detail = name + " · " + impact.count + " transaction(s) will be permanently removed." +
        (impact.counterpartCount ? "\n" + impact.counterpartCount + " linked transfer record(s) in other ledgers will also be removed to avoid broken references." : "") +
        (VaultLedgers.names().length === 1 ? "\nThis is the last ledger. You will need to create another before posting transactions." : "");
      const approved = await VaultDialog.confirm({title:"Delete ledger?",message:"Deleting this ledger removes its transaction history. This action cannot be undone.",detail,confirmLabel:"Delete ledger",variant:"danger",icon:"fa-trash"});
      if (approved && !locked()) { const plan = VaultLedgers.planDelete(name); await persistOperation(() => VaultLedgers.save(plan)); }
    } catch(error) { warn(error); }
  }
  function persist(next, after) { return persistOperation(() => VaultMasters.save(next), after); }
  async function persistOperation(operation, after) {
    if (locked()) return;
    busy = true; setStatus("Saving changes…"); render();
    try {
      await operation();
      groups = VaultMasters.read();
      counts = VaultMasters.usage();
      setStatus("All changes saved to NDC Cloud.", "saved");
      if (after) after();
    } catch (error) {
      // The adapter updates its cached snapshot before syncing. Keep that state visible.
      try { groups = VaultMasters.read(); counts = VaultMasters.usage(); } catch {}
      pending = true;
      setStatus("Changes are pending cloud sync. Retry before making further changes.", "error");
    } finally { busy = false; render(); }
  }
  function warn(error) { VaultDialog.notice({title:"Unable to update configuration",message:error.message || "Please try again."}); }
  async function deleteMaster(group) {
    if (locked() || VaultMasters.isSystemMaster(group.name) || group.accounts.some(VaultMasters.isSystemGenerated)) return;
    const approved = await VaultDialog.confirm({title:"Delete master?",message:"Remove “" + group.name + "” and its " + group.accounts.length + " account(s) from new transaction options?",detail:historyMessage(group.accounts.reduce((sum, account) => sum + usage(account), 0)),confirmLabel:"Delete master",variant:"danger",icon:"fa-trash"});
    if (approved && !locked()) { try { await persist(VaultMasters.removeMaster(groups, group.name)); } catch (error) { warn(error); } }
  }
  async function editAccount(group, account) {
    if (locked() || VaultMasters.isSystemGenerated(account)) return;
    const count = usage(account);
    const name = await VaultDialog.input({title:"Edit account node",message:"Rename this account in “"+group.name+"”.",
      detail:count ? count+" existing transaction(s) will use the new account name. Their IDs, amounts and dates will remain unchanged." : "This will update the account option in Ledger and Transfers.",
      confirmLabel:"Save changes",icon:"fa-pen",input:{label:"Account name",value:account,maxLength:100,validate(next) {
        try { VaultMasters.renameAccount(groups,group.name,account,next); return ""; }
        catch(error) { return error.message; }
      }}});
    if (name === null || name === account || locked()) return;
    try {
      VaultMasters.renameAccount(groups,group.name,account,name);
      await persistOperation(() => VaultMasters.saveRenamedAccount(groups,group.name,account,name));
    } catch(error) { warn(error); }
  }
  async function deleteAccount(group, account) {
    if (locked() || VaultMasters.isSystemGenerated(account)) return;
    const approved = await VaultDialog.confirm({title:"Delete account?",message:"Remove “" + account + "” from the active accounts in “" + group.name + "”?",detail:historyMessage(usage(account)),confirmLabel:"Delete account",variant:"danger",icon:"fa-trash"});
    if (approved && !locked()) { try { await persist(VaultMasters.removeAccount(groups, group.name, account)); } catch (error) { warn(error); } }
  }
  masterForm.addEventListener("submit", async event => {
    event.preventDefault(); if (locked()) return;
    try {
      const next = VaultMasters.addMaster(groups, masterName.value), name = next[next.length-1].name;
      await persist(next, () => { masterName.value = ""; accountMaster.append(new Option(name,name)); accountMaster.value = name; });
    } catch(error) { warn(error); }
  });
  accountForm.addEventListener("submit", async event => {
    event.preventDefault(); if (locked()) return;
    try { await persist(VaultMasters.addAccount(groups, accountMaster.value, accountName.value), () => { accountName.value = ""; }); }
    catch(error) { warn(error); }
  });
  search.addEventListener("input", renderList);
  createLedger.addEventListener("click", newLedger);
  ledgerSearch.addEventListener("input", renderLedgers);
  retry.addEventListener("click", async () => {
    if (!pending || busy) return;
    busy = true; setStatus("Retrying cloud sync…"); render();
    try { if (!await VaultCloud.flush()) throw new Error("Sync failed"); pending = false; setStatus("All changes saved to NDC Cloud.", "saved"); }
    catch { setStatus("Cloud sync is still pending. Please retry.", "error"); }
    finally { busy = false; render(); }
  });
  document.addEventListener("vault-ready", async () => {
    try {
      groups = VaultMasters.read(); counts = VaultMasters.usage(); initialized = true;
      setStatus(VaultCloud.can("masters") ? "Workspace configuration ready." : "Read-only access: you can view masters, accounts and ledgers.", "saved"); render();
    } catch(error) { setStatus(error.message, "error"); }
  });
})();
