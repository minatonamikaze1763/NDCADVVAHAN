  // ✅ Your transaction accounts
  const SETTINGS_KEY = "vaultSettings";
const settings = {};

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
  
  const fromLedger = document.getElementById("fromLedger");
  const toLedger = document.getElementById("toLedger");
  const txnAccount = document.getElementById("txnAccount");
  const transferForm = document.getElementById("transferForm");
  const ledgerTableBody = document.querySelector("#ledgerTable tbody");
  const finalBalanceCell = document.getElementById("finalBalance");
  // ✅ Load ledgers
  let ledgers = [];
  
  function setToday() {
    const dateInput = document.getElementById('date');
    const today = new Date().toISOString().split('T')[0];
    dateInput.value = today;
    return today;
  }
  async function generateTransactionId(date, desc, amount) {
    // Normalize values
    const normalizedDate = new Date(date).toISOString().split("T")[0]; // yyyy-mm-dd
    const normalizedDesc = desc;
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
  // ✅ Refresh balances table
  function refreshLedgerTable() {
    const preview = VaultPreview.mount(document.getElementById("ledgerTable"));
    ledgerTableBody.innerHTML = "";
    let total = 0;
    ledgers.forEach((l, index) => {
      let bal = getLedgerBalance(l);
      total += bal;
      let row = document.createElement("tr");
      row.innerHTML = `<td data-preview-number>${index + 1}</td><td>${VaultCloud.escape(l)}</td><td>${bal.toFixed(2)}</td>`;
      VaultPreview.actionCell(row, VaultPreview.ledgerActions(l));
      ledgerTableBody.appendChild(row);
    });
    preview.capture();
    finalBalanceCell.textContent = total.toFixed(2);
  }
  // ✅ Balance calculation
  function getLedgerBalance(ledgerName) {
    try {
      let data = JSON.parse(VaultCloud.storage.getItem(ledgerName) || "[]");
      if (!Array.isArray(data)) return 0;
      
      let income = 0,
        expense = 0;
      data.forEach(tx => {
        let amt = parseFloat(tx.amount) || 0;
        if (tx.type === "income") income += amt;
        if (tx.type === "expense") expense += amt;
      });
      return income - expense;
    } catch {
      return 0;
    }
  }
  // ✅ Populate transaction accounts dropdown
  function populateAccounts() {
    VaultMasters.populate(txnAccount, { placeholder: "Select Transaction Account" });
  }
  
  
  // Populate ledger dropdowns
  function populateDropdowns() {
    fromLedger.innerHTML = "<option value=''>Select From Ledger</option>";
    toLedger.innerHTML = "<option value=''>Select To Ledger</option>";
    ledgers.forEach(l => {
      fromLedger.add(new Option(l, l));
      toLedger.add(new Option(l, l));
    });
  }
  
  // ✅ Handle transfer
  let transferInProgress = false;

  transferForm.addEventListener("submit", async e => {
    e.preventDefault();

    if (transferInProgress) return;
    if (!VaultCloud.can("entries")) return VaultDialog.notice({title:"Permission denied",message:"Transfers are read-only for this sub ID."});

    const from = fromLedger.value;
    const to = toLedger.value;
    const amount = parseFloat(document.getElementById("amount").value);
    const date = document.getElementById("date").value;
    const desc = document.getElementById("desc").value;
    const acc = txnAccount.value;

    if (!from || !to || from === to || !acc || !VaultMasters.isActive(acc) || isNaN(amount) || amount <= 0) {
      return VaultDialog.notice({title:"Check transfer details",message:"Choose different source and destination ledgers, an active account, and a positive amount."});
    }
    if (amount > getLedgerBalance(from)) return VaultDialog.notice({title:"Insufficient funds",message:"The transfer amount exceeds the available source ledger balance."})

    transferInProgress = true;
    VaultCloud.setFormLoading(transferForm, true);

    // Performance tracking
    const perf = { start: performance.now(), marks: {} };
    function mark(name) { perf.marks[name] = performance.now(); }

    try {
      mark("validation");
      // Amount in paise for backend
      const amountPaise = Math.round(amount * 100);
      const result = await VaultCloud.createTransfer({
        fromLedger: from,
        toLedger: to,
        account: acc,
        amount: amountPaise,
        date,
        desc: desc.trim()
      });

      mark("api-response");
      // Log performance metrics
      if (result._perf) {
        console.log("[Transfer Performance]", {
          client: {
            validation: perf.marks.validation - perf.start,
            apiCall: perf.marks["api-response"] - perf.marks.validation,
            total: perf.marks["api-response"] - perf.start
          },
          server: result._perf,
          serverTiming: result._perf.server
        });
        // Optionally show performance to user
        if (result._perf.total) {
          console.log(`Transfer completed in ${result._perf.total.toFixed(2)}ms server, ${(perf.marks["api-response"] - perf.start).toFixed(2)}ms total`);
        }
      }

      mark("ui-update");
      // Reconcile the authoritative balances before waiting for the user to dismiss a dialog.
      transferForm.reset();
      populateAccounts();
      populateDropdowns();
      refreshLedgerTable();
      setToday();
      VaultCloud.setFormLoading(transferForm, false);

      mark("complete");
      console.log("[Transfer UI Performance]", {
        uiUpdate: perf.marks["ui-update"] - perf.marks["api-response"],
        total: perf.marks.complete - perf.start
      });
      const transferResult = result.transferResult;
      await VaultDialog.notice({
        title: "Transfer completed",
        message: `Transferred ${amount} (${acc}) from ${from} to ${to}.`,
        ...(transferResult ? { detail: `Debit ID: ${transferResult.transactionOut.id || "Pending"}\nCredit ID: ${transferResult.transactionIn.id || "Pending"}` } : {}),
        variant: "success"
      });
    } catch (error) {
      VaultCloud.setFormLoading(transferForm, false);
      console.error("Transfer failed:", error);
      await VaultDialog.notice({title:"Transfer failed",message: error.message || "Failed to complete transfer. Please try again.",variant:"error"});
    } finally {
      VaultCloud.setFormLoading(transferForm, false);
      transferInProgress = false;
    }
  });
  
  document.addEventListener("vault-ready", async () => {
    Object.assign(settings, loadSettingsValues());
    ledgers = JSON.parse(VaultCloud.storage.getItem("ledgers") || "[]");
    setToday();
    populateAccounts();
    populateDropdowns();
    refreshLedgerTable();
    if (!VaultCloud.can("entries")) {
      transferForm.hidden = true;
      for (const control of transferForm.elements) control.disabled = true;
      const note = document.createElement("p"); note.textContent = "Read-only access: transfer permission is not enabled."; transferForm.before(note);
    }
  });
  
  document.getElementById("clearBtn").addEventListener("click", () => {
    transferForm.reset();
    setToday();
  });
  
  


