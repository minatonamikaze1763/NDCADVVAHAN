document.addEventListener("vault-ready", () => {
  const table = document.getElementById("reportTable");
  const body = table.tBodies[0], footer = table.tFoot;
  const preview = VaultPreview.mount(table);
  const include = document.getElementById("includeLedgers");
  const exclude = document.getElementById("excludeLedgers");
  const dateBox = document.getElementById("dateRangeBox");
  const startDate = document.getElementById("startDate"), endDate = document.getElementById("endDate");
  const ledgers = JSON.parse(VaultCloud.storage.getItem("ledgers") || "[]");
  const cached = new Map(ledgers.map(name => [name, JSON.parse(VaultCloud.storage.getItem(name) || "[]")]));
  const selected = select => Array.from(select.selectedOptions, option => option.value);
  const mode = name => document.querySelector(`input[name="${name}"]:checked`).value;
  const number = tx => Number(tx.amount) || 0;
  const credit = tx => tx.type?.toLowerCase() === "income";
  const signed = tx => credit(tx) ? number(tx) : -number(tx);
  ledgers.forEach(name => { include.add(new Option(name, name)); exclude.add(new Option(name, name)); });
  function toggle() {
    include.style.display = mode("ledgerMode") === "custom" ? "block" : "none";
    exclude.style.display = mode("ledgerMode") === "exclude" ? "block" : "none";
    dateBox.style.display = mode("reportType") === "statement" ? "flex" : "none";
  }
  document.querySelectorAll("input[name='ledgerMode'], input[name='reportType']").forEach(radio => radio.addEventListener("change", toggle));
  toggle();
  function selectedLedgers() {
    if (mode("ledgerMode") === "custom") return selected(include);
    if (mode("ledgerMode") === "exclude") return ledgers.filter(name => !selected(exclude).includes(name));
    return ledgers;
  }
  function addRow(index, description, amount, ledger, tx) {
    const row = document.createElement("tr");
    row.innerHTML = `<td data-preview-number>${index + 1}</td><td>${VaultCloud.escape(description)}</td><td class="${tx ? (credit(tx) ? "income-label" : "expense-label") : ""}">${amount.toFixed(2)}</td>`;
    if (tx) VaultCloud.attachTransactionId(row, tx);
    else { const cell = document.createElement("td"); cell.textContent = "—"; row.insertBefore(cell, row.cells[1]); }
    VaultPreview.actionCell(row, tx ? VaultPreview.transactionActions(ledger, tx) : VaultPreview.ledgerActions(ledger));
    body.append(row);
  }
  function totals(rows) {
    footer.replaceChildren();
    rows.forEach(([label, amount], index) => {
      const row = footer.insertRow(), name = row.insertCell(), value = row.insertCell();
      name.colSpan = 3; name.textContent = label;
      value.textContent = amount.toFixed(2);
      if (label === "Closing Balance") value.id = "finalBalance";
      row.insertCell();
    });
  }
  document.getElementById("generateReport").addEventListener("click", () => {
    const names = selectedLedgers();
    const statement = mode("reportType") === "statement";
    if (statement && (!startDate.value || !endDate.value || startDate.value > endDate.value)) {
      VaultDialog.notice({title:"Invalid date range",message:"Select a valid start date and end date, with the start date before or on the end date."}); return;
    }
    body.replaceChildren();
    if (!statement) {
      let total = 0;
      names.forEach((name, index) => {
        const balance = cached.get(name).reduce((sum, tx) => sum + signed(tx), 0);
        total += balance; addRow(index, name, balance, name);
      });
      totals([["Closing Balance", total]]);
    } else {
      let opening = 0, income = 0, expense = 0;
      const transactions = [];
      names.forEach(name => cached.get(name).forEach(tx => {
        if (tx.date < startDate.value) opening += signed(tx);
        else if (tx.date <= endDate.value) transactions.push({ name, tx });
      }));
      transactions.sort((a, b) => new Date(a.tx.date) - new Date(b.tx.date));
      transactions.forEach(({ name, tx }, index) => {
        if (credit(tx)) income += number(tx); else expense += number(tx);
        addRow(index, `${tx.date} • ${name} • ${tx.account} • ${tx.desc || "No Description"} • ${credit(tx) ? "Income" : "Expense"}`, signed(tx), name, tx);
      });
      const difference = income - expense;
      totals([["Opening Balance", opening], ["Total Income", income], ["Total Expense", -expense], ["Closing Balance", opening + difference], [difference < 0 ? "Extra Expense" : "Extra Income", difference]]);
    }
    preview.capture();
  });
});
