/* Ledger configuration operations. All mutations use the authenticated Vault snapshot. */
(function () {
  "use strict";
  const storage = () => VaultCloud.storage;
  const readJson = (name, fallback) => JSON.parse(storage().getItem(name) || JSON.stringify(fallback));
  const names = () => [...new Set(readJson("ledgers", []))];
  const records = name => readJson(name, []);
  const settings = () => readJson("vaultSettings", {});
  const current = () => storage().getItem("currentLedgerKey") || "";
  const normalize = name => String(name || "").trim().toLocaleLowerCase("en-IN");
  function validateName(name, except = "") {
    if (!VaultCloud.validName(name) || name !== name.trim() || /[\u0000-\u001f\u007f]/.test(name))
      return "Choose a valid ledger name (1–80 characters; no reserved names).";
    if (names().some(existing => existing !== except && normalize(existing) === normalize(name)))
      return "A ledger with that name already exists.";
    return "";
  }
  function requireName(name, except) {
    const issue = validateName(name, except);
    if (issue) throw new Error(issue);
  }
  function requireLedger(name) {
    if (!names().includes(name)) throw new Error("This ledger is no longer available.");
  }
  function summary() {
    return names().map(name => {
      const rows = records(name);
      return { name, count: rows.length, balance: rows.reduce((sum, row) => {
        const amount = Number(row.amount) || 0;
        return sum + (row.type === "income" ? amount : row.type === "expense" ? -amount : 0);
      }, 0), selected: name === current(), linked: rows.some(row => row.transactionType === "linked-transaction") };
    });
  }
  function planCreate(name) {
    requireName(name);
    const now = new Date();
    const random = crypto.getRandomValues(new Uint8Array(6));
    const id = "tx_" + Array.from(random, b => b.toString(16).padStart(2, "0")).join("");
    const date = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
    const part = type => date.find(item => item.type === type).value;
    const entry = { id, createdAt: now.toISOString(), date: part("year")+"-"+part("month")+"-"+part("day"), account:"Capital", desc:"Opening Balance", type:"income", amount:0 };
    return { names: [...names(), name], writes: [[name,[entry]]], remove: [], current: current() || name };
  }
  function preferenceUpdate(old, next) {
    const saved = settings(), preferred = saved.budgetPreferredLedgers;
    if (!Array.isArray(preferred?.selected) || !preferred.selected.includes(old)) return;
    preferred.selected = preferred.selected.flatMap(name => name === old ? next ? [next] : [] : [name]);
    return saved;
  }
  function planRename(old, name) {
    requireLedger(old); requireName(name, old);
    if (old === name) return null;
    const all = names();
    const writes = [];
    for (const ledger of all) {
      const rows = records(ledger);
      let changed = ledger === old;
      for (const row of rows) {
        if (row.transferredFrom === old) { row.transferredFrom = name; changed = true; }
        if (row.transferredTo === old) { row.transferredTo = name; changed = true; }
      }
      if (changed) writes.push([ledger === old ? name : ledger, rows]);
    }
    return { names: all.map(key => key === old ? name : key), writes, remove: [old],
      current: current() === old ? name : current(), settings: preferenceUpdate(old,name) };
  }
  function deletionImpact(name) {
    requireLedger(name);
    const own = records(name);
    const paired = [];
    // Find only linked records actually referencing this ledger. Do not delete ordinary entries.
    for (const other of names().filter(key => key !== name)) {
      const rows = records(other);
      const affected = rows.filter(row => row.transactionType === "linked-transaction" && (row.transferredFrom === name || row.transferredTo === name));
      if (affected.length) paired.push({ name: other, rows: affected });
    }
    const isOpening = row => row.amount === 0 && row.account === "Capital" && row.type === "income" && row.desc === "Opening Balance" &&
      Object.keys(row).every(k => ["id","createdAt","date","account","desc","type","amount","transactionId","entryByUser"].includes(k));
    return { count: own.length, requiresDelete: own.some(row => !isOpening(row)) || paired.length > 0, linked: own.some(row => row.transactionType === "linked-transaction") || paired.length > 0,
      counterpartCount: paired.reduce((sum, item) => sum + item.rows.length, 0), allowed: !!settings().allowDeleteLedger?.value };
  }
  function planDelete(name) {
    const impact = deletionImpact(name);
    if (impact.requiresDelete && !VaultCloud.can("deleteTransactions")) throw new Error("Delete transactions permission is required to remove a ledger containing transactions.");
    if (impact.linked && !impact.allowed) throw new Error("Delete the linked transfers first, or enable linked-ledger deletion in Settings.");
    const all = names().filter(key => key !== name), writes = [];
    for (const other of all) {
      const rows = records(other);
      const keep = rows.filter(row => !(row.transactionType === "linked-transaction" && (row.transferredFrom === name || row.transferredTo === name)));
      if (keep.length !== rows.length) writes.push([other,keep]);
    }
    return { names: all, writes, remove:[name], current: all.includes(current()) ? current() : all[0] || "", settings: preferenceUpdate(name, "") };
  }
  async function save(plan) {
    if (!VaultCloud.can("masters")) throw new Error("Ledgers are read-only for this sub ID.");
    if (!plan) return true;
    if (!VaultCloud.ready) throw new Error("Sign in before changing ledgers.");
    for (const [name, rows] of plan.writes) storage().setItem(name, JSON.stringify(rows));
    for (const name of plan.remove) storage().removeItem(name);
    storage().setItem("ledgers", JSON.stringify(plan.names));
    storage().setItem("currentLedgerKey", plan.names.includes(plan.current) ? plan.current : plan.names[0] || "");
    if (plan.settings) storage().setItem("vaultSettings", JSON.stringify(plan.settings));
    if (!await VaultCloud.flush()) throw new Error("Ledger changes could not be synced to NDC Cloud.");
    return true;
  }
  window.VaultLedgers = { names, summary, validateName, planCreate, planRename, deletionImpact, planDelete, save };
})();
