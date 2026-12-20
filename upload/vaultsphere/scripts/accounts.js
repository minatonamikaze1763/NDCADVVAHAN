document.addEventListener("vault-ready", () => {
  const accountSelect = document.getElementById("accountSelect");
  const ledgerSelect = document.getElementById("ledgerSelect");
  const reportBtn = document.getElementById("generateTransactionReport");
  const transactionTableBody = document.querySelector("#transactionTable tbody");
  
  const preview = VaultPreview.mount(document.getElementById("transactionTable"));
  // 🔹 Get ledgers list
  let ledgers = JSON.parse(VaultCloud.storage.getItem("ledgers") || "[]");
  
  const cached = VaultLedgerView.all(VaultCloud.storage);
  // 🔹 Collect all accounts across ledgers
  function getAllAccounts() {
    let accountsSet = new Set();
    ledgers.forEach(ledgerName => {
      let data = cached.get(ledgerName) || [];
      data.forEach(tx => {
        if (tx.account) accountsSet.add(tx.account);
      });
    });
    return [...accountsSet];
  }
  
  // 🔹 Populate accounts dropdown
  function populateAccounts() {
    accountSelect.innerHTML = "";
    getAllAccounts().forEach(acc => {
      let opt = new Option(acc, acc);
      accountSelect.add(opt);
    });
  }
  
  // 🔹 Populate ledgers dropdown based on selected accounts
  function populateLedgersForAccounts(selectedAccounts) {
    ledgerSelect.innerHTML = "";
    
    // If no accounts selected → show nothing
    if (selectedAccounts.length === 0) return;
    
    ledgers.forEach(ledgerName => {
      let transactions = cached.get(ledgerName) || [];
      
      // Check if ledger has at least one transaction for the selected accounts
      let hasMatch = transactions.some(tx => selectedAccounts.includes(tx.account));
      
      if (hasMatch) {
        let opt = new Option(ledgerName, ledgerName);
        ledgerSelect.add(opt);
      }
    });
  }
  
  // 🔹 Generate Transaction Report
  function generateTransactionReport() {
    let selectedAccounts = Array.from(accountSelect.selectedOptions).map(o => o.value);
    let selectedLedgers = Array.from(ledgerSelect.selectedOptions).map(o => o.value);
    
    transactionTableBody.innerHTML = "";
    
    if (selectedAccounts.length === 0 || selectedLedgers.length === 0) {
      preview.capture();
      VaultDialog.notice({title:"Select accounts and ledgers",message:"Choose at least one account and one ledger to generate a report."});
      return;
    }
    
    let count = 1;
    
    selectedLedgers.forEach(ledgerName => {
      let transactions = cached.get(ledgerName) || [];
      
      transactions.forEach(tx => {
        if (selectedAccounts.includes(tx.account)) {
          let row = document.createElement("tr");
          row.innerHTML = `
            <td data-preview-number>${count++}</td>
            <td>${VaultCloud.escape(ledgerName)}</td>
            <td>${VaultCloud.escape(tx.account || "-")}</td>
            <td>${VaultCloud.escape(tx.date || "-")}</td>
            <td>${VaultCloud.escape(window.VaultMasters?.branchLabel(tx.branch)||tx.branch||"HO")}</td>
            <td>${VaultCloud.escape(tx.type || "-")}</td>
            <td>${(parseFloat(tx.amount) || 0).toFixed(2)}</td>
            <td>${VaultCloud.escape(tx.desc || "")}</td>
          `;
          VaultCloud.attachTransactionId(row, tx);
          VaultPreview.actionCell(row, VaultPreview.transactionActions(ledgerName, tx));
          transactionTableBody.appendChild(row);
        }
      });
    });
    preview.capture();
  }
  
  // 🔹 Event Listeners
  accountSelect.addEventListener("change", () => {
    let selectedAccounts = Array.from(accountSelect.selectedOptions).map(o => o.value);
    populateLedgersForAccounts(selectedAccounts);
  });
  
  reportBtn.addEventListener("click", generateTransactionReport);
  document.getElementById("exportAccountTransactions").addEventListener("click", () => VaultCloud.exportTransactions(document.getElementById("transactionTable"), "account-transactions"));
  
  // Initial load
  populateAccounts();
});
// 🔹 Download Transactions Table as PNG

