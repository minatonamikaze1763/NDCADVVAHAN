document.addEventListener("vault-ready", async () => {
  void VaultMasters.refreshVahan();
  const includeSelect = document.getElementById("includeLedgers");
  const excludeSelect = document.getElementById("excludeLedgers");
  const modeRadios = document.querySelectorAll("input[name='ledgerMode']");
  const reportBtn = document.getElementById("generateReport");
  const reportTableBody = document.querySelector("#reportTable tbody");
  const finalBalanceCell = document.getElementById("finalBalance");
  
  const preview = VaultPreview.mount(document.getElementById("reportTable"));
  // 🔹 Get saved ledger names
  let ledgers = JSON.parse(VaultCloud.storage.getItem("ledgers") || "[]");
  
  const cached = VaultLedgerView.all(VaultCloud.storage);
  const searchForm = document.getElementById("transactionLookup");
  if (searchForm) {
    const input = document.getElementById("transactionQuery");
    const table = document.getElementById("transactionSearchTable");
    const results = document.getElementById("transactionSearchResults");
    const status = document.getElementById("transactionSearchStatus");
    const txPreview = VaultPreview.mount(table);
    searchForm.addEventListener("submit", event => {
      event.preventDefault();
      const query = input.value.trim().toLowerCase();
      if (!query) { results.hidden = true; status.textContent = "Enter a transaction number or description."; return; }
      const matches = [];
      for (const [ledger, entries] of cached) {
        if (!Array.isArray(entries)) continue;
        for (const tx of entries) {
          const id = VaultCloud.transactionId(tx) || "";
          if (id.toLowerCase().includes(query) || String(tx.desc || "").toLowerCase().includes(query)) matches.push({ledger,tx,id});
        }
      }
      matches.sort((a,b) => String(b.tx.date || "").localeCompare(String(a.tx.date || "")));
      table.tBodies[0].replaceChildren();
      for (const {ledger,tx,id} of matches) {
        const row = document.createElement("tr");
        const values = [id || "Pending",ledger,tx.date,tx.account,VaultMasters.branchLabel(tx.branch),tx.type,Number(tx.amount || 0).toFixed(2),tx.desc];
        row.insertCell().setAttribute("data-preview-number","");
        for (const v of values) row.insertCell().textContent = String(v ?? "");
        VaultPreview.actionCell(row,VaultPreview.transactionActions(ledger,tx));
        table.tBodies[0].append(row);
      }
      results.hidden = false;
      txPreview.capture();
      status.textContent = matches.length + (matches.length === 1 ? " matching transaction" : " matching transactions") + " across all ledgers.";
    });
  }
  // Populate both dropdowns
  function populateDropdowns() {
    includeSelect.innerHTML = "";
    excludeSelect.innerHTML = "";
    ledgers.forEach(l => {
      let opt1 = new Option(l, l);
      let opt2 = new Option(l, l);
      includeSelect.add(opt1);
      excludeSelect.add(opt2);
    });
  }
  populateDropdowns();
  
  // 🔹 Switch dropdowns based on selected mode
  modeRadios.forEach(radio => {
    radio.addEventListener("change", () => {
      if (radio.value === "all") {
        includeSelect.style.display = "none";
        excludeSelect.style.display = "none";
      } else if (radio.value === "custom") {
        includeSelect.style.display = "block";
        excludeSelect.style.display = "none";
      } else if (radio.value === "exclude") {
        includeSelect.style.display = "none";
        excludeSelect.style.display = "block";
      }
    });
  });
  
  // 🔹 Calculate closing balance from transactions (income - expense)
  function getLedgerBalance(ledgerName) {
    try {
      let data = cached.get(ledgerName) || [];
      if (!Array.isArray(data) || data.length === 0) return 0;
      
      let income = 0;
      let expense = 0;
      
      data.forEach(tx => {
        // assuming transaction structure like { type: "income"/"expense", amount: number }
        let amt = parseFloat(tx.amount) || 0;
        if (tx.type && tx.type.toLowerCase() === "income") {
          income += amt;
        } else if (tx.type && tx.type.toLowerCase() === "expense") {
          expense += amt;
        }
      });
      
      return income - expense;
    } catch (err) {
      console.error("Error reading ledger:", ledgerName, err);
      return 0;
    }
  }
  
  // 🔹 Generate Report
  function generateReport() {
    const mode = document.querySelector("input[name='ledgerMode']:checked").value;
    let selectedLedgers = [...ledgers];
    
    if (mode === "custom") {
      selectedLedgers = Array.from(includeSelect.selectedOptions).map(o => o.value);
    } else if (mode === "exclude") {
      let excluded = Array.from(excludeSelect.selectedOptions).map(o => o.value);
      selectedLedgers = ledgers.filter(l => !excluded.includes(l));
    }
    
    // Clear table
    reportTableBody.innerHTML = "";
    
    let finalBalance = 0;
    
    selectedLedgers.forEach((l, index) => {
      let balance = getLedgerBalance(l);
      finalBalance += balance;
      
      let row = document.createElement("tr");
      row.innerHTML = `
        <td data-preview-number>${index + 1}</td>
        <td>${VaultCloud.escape(l)}</td>
        <td>${balance.toFixed(2)}</td>
      `;
      VaultPreview.actionCell(row, VaultPreview.ledgerActions(l));
      reportTableBody.appendChild(row);
    });
    
    preview.capture();
    // Update final balance
    finalBalanceCell.textContent = finalBalance.toFixed(2);
  }
  
  // Bind button
  reportBtn.addEventListener("click", generateReport);
});



