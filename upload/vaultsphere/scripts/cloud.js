"use strict";
/* VaultSphere: authenticated, server-authoritative storage. Only the authentication session is persisted; financial data remains in memory. */
(function () {
  const API = "https://server.nextdimensioncustoms.in/api/upload-portal/native-accounting";
  if(window.top===window)location.replace("../index.html");
  // Native Cloud session is shared with the parent workspace. No VaultSphere login or session persistence.
  const AUTH_KEY = "ndc_vault_session";
  const LEGACY_KEYS = ["ledgers", "currentLedgerKey", "vaultSettings", "lastSelectedAccount"];
  const PERSIST_KEY = AUTH_KEY + "_24h";
  let activeSession = null, expiryTimer = 0;
  let access = { isOwner: false, permissions: { entries: false, masters: false, settings: false, editTransactions: false, deleteTransactions: false } };
  const can = permission => access.isOwner || access.permissions[permission] === true;
  function readSession() {
    try {
      const saved = JSON.parse(localStorage.getItem(PERSIST_KEY) || "null");
      return saved && typeof saved.token === "string" && Number.isFinite(saved.expiresAt) && saved.expiresAt > Date.now() ? saved : null;
    } catch { return null; }
  }
  const token = () => activeSession && activeSession.expiresAt > Date.now() ? activeSession.token : "";
  function clearSession() {
    clearTimeout(expiryTimer);
    try {
      const saved = JSON.parse(localStorage.getItem(PERSIST_KEY) || "null");
      /* Keep the parent Cloud Workspace session untouched. */
    } catch {}
    activeSession = null;
    sessionStorage.removeItem(AUTH_KEY);
  }
  function activateSession(saved, persist = false) {
    activeSession = saved;
    // Cloud Workspace owns session persistence; never store an independent VaultSphere login.
    clearTimeout(expiryTimer);
    expiryTimer = setTimeout(() => { clearSession(); location.reload(); }, Math.max(0, saved.expiresAt - Date.now()));
  }
  window.addEventListener("storage", event => {
    if ((event.key === PERSIST_KEY || event.key === null) && activeSession && readSession()?.token !== activeSession.token) {
      clearSession();
      location.reload();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && activeSession && !token()) { clearSession(); location.reload(); }
  });
  let ready = false, revision = 0, flushing = null, pending = false, suspended = false, lastError = "", writeTimer = 0;
  const state = Object.create(null);
  const assignedNumbers = new Map(), assignedAuthors = new Map();
  const validAuthor = value => typeof value === "string" && /^[a-z0-9_.-]{3,32}-(?:admin|sub-user)$/.test(value);
  function entryByUser(entry) { if(entry?.accountingSource) return entry.entryByUser||""; return entry && typeof entry.id === "string" ? assignedAuthors.get(transactionIdentity(entry)) || "" : ""; }
  const validTransactionId = value => typeof value === "string" && /^TRAN\d{7}$/.test(value);
  function transactionIdentity(entry) {
    if(entry?.accountingSource)return JSON.stringify(["accounting",entry.accountingJournalId,entry.accountingLine]);
    return JSON.stringify([entry.id, entry.transactionType === "linked-transaction" ? String(entry.type).toLowerCase() : "entry"]);
  }
  function transactionId(entry) {
    if(entry?.accountingSource)return assignedNumbers.get(transactionIdentity(entry))||"";
    return entry && typeof entry.id === "string" ? assignedNumbers.get(transactionIdentity(entry)) || "" : "";
  }
  function attachTransactionId(row, entry) {
    const cell = document.createElement("td");
    cell.className = "transaction-id";
    if (entry?.accountingSource) {
      cell.dataset.transactionKey=transactionIdentity(entry);
      cell.textContent=transactionId(entry)||"Pending";
    } else if (typeof entry.id === "string") {
      cell.dataset.transactionKey = transactionIdentity(entry);
      cell.textContent = transactionId(entry) || "Pending";
    } else {
      cell.textContent = "—"; // Calculated opening-balance row, not an actual transaction.
    }
    row.insertBefore(cell, row.cells[1] || null);
  }
  function normalizeEntries(entries) {
    if (!Array.isArray(entries)) return entries;
    return entries.map(entry => {
      if (!entry || typeof entry !== "object" || (typeof entry.id !== "string" && !entry.accountingSource)) return entry;
      const id = transactionId(entry);
      const author = entryByUser(entry);
      const { entryByUser: ignored, ...row } = entry;
      return { ...row, ...(id ? { transactionId: id } : {}), ...(author ? { entryByUser: author } : {}) };
    });
  }
  function applyAssignments(assignments, authors) {
    for (const pair of Array.isArray(authors) ? authors : []) {
      if (Array.isArray(pair) && typeof pair[0] === "string" && validAuthor(pair[1])) assignedAuthors.set(pair[0], pair[1]);
    }
    for (const pair of Array.isArray(assignments) ? assignments : []) {
      if (Array.isArray(pair) && typeof pair[0] === "string" && validTransactionId(pair[1])) assignedNumbers.set(pair[0], pair[1]);
    }
    for (const name of parse(state.ledgers, [])) {
      const entries = parse(state[name], []);
      state[name] = JSON.stringify(normalizeEntries(entries));
    }
    refreshTransactionCells(document);
  }
  function refreshTransactionCells(root) {
    for (const cell of root.querySelectorAll("[data-transaction-key]")) cell.textContent = assignedNumbers.get(cell.dataset.transactionKey) || "Pending";
  }
  function csvCell(value) {
    let text = String(value ?? "").trim();
    // Prevent spreadsheet formula execution for user-entered descriptions/accounts.
    if (/^[=+\-@]/.test(text) && !/^[+-]?\d+(?:\.\d+)?$/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }
  async function exportTransactions(table, filename) {
    if (!table || !ready) return;
    if (!await flush()) { await VaultDialog.notice({title:"Export unavailable",message:"Please resolve the cloud save error before exporting."}); return; }
    const rows = window.VaultPreview?.exportRows(table) ?? Array.from(table.querySelectorAll("tbody tr"));
    if (rows.some(row => Array.from(row.querySelectorAll("[data-transaction-key]")).some(cell => !validTransactionId(cell.textContent)))) {
      await VaultDialog.notice({title:"Transaction IDs pending",message:"Please try again after syncing with NDC Cloud."});
      return;
    }
    if (!rows.length) { await VaultDialog.notice({title:"No transactions to export",message:"Change the selected filters and try again."}); return; }
    const header = table.querySelector("thead tr");
    const csvRow = row => Array.from(row.cells)
      .filter(cell => !cell.classList.contains("actions") && !cell.hasAttribute("data-export-ignore"))
      .map(cell => {
        const clone = cell.cloneNode(true);
        clone.querySelectorAll(".sort-indicator").forEach(n => n.remove());
        return csvCell(clone.textContent === "—" ? "" : clone.textContent);
      }).join(",");
    const footers=window.VaultPreview?.footerRows(table)||[];
    const csv = [csvRow(header), ...rows.map(csvRow),...footers.map(csvRow)].join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = String(filename || "transactions").replace(/[\\/:*?"<>|]/g, "_") + ".csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const oldValue = key => null;
  const validName = key => typeof key === "string" && !!key.trim() && key.length <= 80 && !LEGACY_KEYS.includes(key) && !["__proto__", "constructor", "prototype", "lastSavedTxnCount"].includes(key);
  function parse(value, fallback) { try { return JSON.parse(value) ?? fallback; } catch { return fallback; } }
  const legacySnapshot = () => {
    const rawNames = parse(oldValue("ledgers"), []);
    const names = Array.isArray(rawNames) ? [...new Set(rawNames.filter(validName))] : [];
    const data = Object.create(null);
    names.filter(n => typeof n === "string").forEach(n => { data[n] = parse(oldValue(n), []); });
    return { ledgers: names, data, currentLedgerKey: names.includes(oldValue("currentLedgerKey")) ? oldValue("currentLedgerKey") : names[0] || "", settings: parse(oldValue("vaultSettings"), {}), lastSelectedAccount: oldValue("lastSelectedAccount") || "" };
  };
  async function api(path, method = "GET", body, options = {}) {
    const start = performance.now();
    // Do not impose a client deadline; only caller-driven cancellation (e.g. an obsolete report) applies.
    const signal = options.signal;
    const response = await fetch(API + path, { method, headers: { "Content-Type": "application/json", ...(token() ? { Authorization: "Bearer " + token() } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", signal });
    const fetchTime = performance.now() - start;
    const parseStart = performance.now();
    let result;
    try { result = await response.json(); }
    catch (error) {
      if (error.name === "AbortError") throw error;
      if (response.ok) throw new Error("Invalid server response. Please reload the page.");
      result = {};
    }
    const parseTime = performance.now() - parseStart;
    if (!response.ok) {
      const error = new Error(result.error || "Request failed (" + response.status + ")");
      error.status = response.status;
      throw error;
    }
    // Attach performance metadata if available from server
    if (result._perf) result._perf.clientFetch = fetchTime, result._perf.clientParse = parseTime;
    const serverTiming = response.headers.get("Server-Timing");
    if (serverTiming) result._perf = { ...result._perf, server: serverTiming };
    return result;
  }
  function banner(message, error = false) {
    let el = document.getElementById("vault-status");
    if (!el) { el = document.createElement("div"); el.id = "vault-status"; el.setAttribute("role", "status"); document.body.prepend(el); }
    el.textContent = message;
    const stateClass = error ? "error" : message.startsWith("Saved") ? "saved" : message.startsWith("Saving") ? "saving" : message.startsWith("Connected") ? "connected" : "";
    el.className = "vault-status " + stateClass;
  }
  function view(snapshot) {
    suspended = true;
    Object.keys(state).forEach(key => delete state[key]);
    state.ledgers = JSON.stringify(snapshot.ledgers || []);
    assignedNumbers.clear(); assignedAuthors.clear();
    for (const name of snapshot.ledgers || []) {
      const entries = (snapshot.data || {})[name] || [];
      for (const entry of entries) {
        if (validTransactionId(entry.transactionId)) assignedNumbers.set(transactionIdentity(entry), entry.transactionId);
        if (validAuthor(entry.entryByUser)) assignedAuthors.set(transactionIdentity(entry), entry.entryByUser);
      }
      state[name] = JSON.stringify(entries);
    }
    applyAssignments(snapshot.transactionIds, snapshot.entryByUsers);
    state.currentLedgerKey = snapshot.currentLedgerKey || (snapshot.ledgers || [])[0] || "";
    state.vaultSettings = JSON.stringify(snapshot.settings || {});
    state.lastSelectedAccount = snapshot.lastSelectedAccount || "";
    suspended = false;
    revision = snapshot.revision || 0;
    ready = true;
  }

  function updateView(snapshot) {
    if (!Array.isArray(snapshot.ledgers) || !snapshot.data || !Number.isSafeInteger(snapshot.revision)) {
      throw new Error("The server did not return a valid workspace. Retry the same operation to reconcile.");
    }
    if (snapshot.revision < revision) throw new Error("Workspace changed. Refresh before continuing.");
    const selectedLedger = state.currentLedgerKey;
    const selectedAccount = state.lastSelectedAccount;
    view(snapshot);
    if (snapshot.ledgers.includes(selectedLedger)) state.currentLedgerKey = selectedLedger;
    if (selectedAccount !== undefined) state.lastSelectedAccount = selectedAccount;
  }
  // Keep a mutation ID for retries of the same submission after transport failures.
  const retryMutations = new Map();
  let focusedMutationInProgress = false;
  async function createFocused(path, payload) {
    if (!ready) throw new Error("Workspace not loaded.");
    if (focusedMutationInProgress) throw new Error("Another transaction is being saved.");
    focusedMutationInProgress = true;
    const key = path + JSON.stringify(payload);
    const mutationId = retryMutations.get(key) || crypto.randomUUID();
    try {
      if (!await flush()) throw new Error("Resolve pending cloud saves first.");
      retryMutations.set(key, mutationId);
      const result = await api(path, "POST", { ...payload, revision, mutationId });
      updateView(result);
      retryMutations.delete(key);
      return result;
    } catch (error) {
      // Explicit input/permission rejection is definitive; network and server errors may have committed.
      if ([400, 401, 403, 404, 413, 422].includes(error.status)) retryMutations.delete(key);
      throw error;
    } finally { focusedMutationInProgress = false; }
  }
  function snapshot() {
    const names = parse(state.ledgers, []);
    const data = Object.create(null);
    names.forEach(name => { data[name] = parse(state[name], []); });
    return { ledgers: names, data, currentLedgerKey: names.includes(state.currentLedgerKey) ? state.currentLedgerKey : names[0] || "", settings: parse(state.vaultSettings, {}), lastSelectedAccount: state.lastSelectedAccount || "", revision };
  }
  function schedule() {
    if (!ready || suspended) return;
    pending = true;
    banner("Saving to NDC Cloud…");
    clearTimeout(writeTimer);
    writeTimer = setTimeout(() => { if (!flushing) void flush(); }, 180);
  }
  function flush() {
    clearTimeout(writeTimer);
    if (flushing) return flushing;
    if (!pending) return Promise.resolve(true);
    flushing = (async () => {
      while (pending) {
        pending = false;
        try {
          const result = await api("/state", "PUT", snapshot());
          revision = result.revision;
          applyAssignments(result.transactionIds, result.entryByUsers);
          lastError = "";
          banner("Saved securely to NDC Cloud");
          const retry = document.getElementById("vault-retry");
          if (retry) retry.hidden = true;
        } catch (err) {
          pending = true;
          lastError = err.message;
          banner("Save failed: " + err.message + " — your changes remain unsaved.", true);
          let retry = document.getElementById("vault-retry");
          if (!retry) {
            retry = document.createElement("button");
            retry.id = "vault-retry";
            retry.textContent = "Retry save";
            document.body.prepend(retry);
            retry.onclick = () => void flush();
          }
          retry.hidden = false;
          return false;
        }
      }
      return true;
    })().finally(() => { flushing = null; });
    return flushing;
  }
  // Explicit memory-only adapter. No financial data is written to browser storage.
  const storage = {
    getItem(key) { return ready && Object.hasOwn(state, String(key)) ? state[String(key)] : null; },
    setItem(key, value) {
      if (!ready) throw new Error("Vault data is not loaded. Sign in first.");
      key = String(key); value = String(value);
      if (!LEGACY_KEYS.includes(key)) {
        const entries = parse(value, null);
        if (Array.isArray(entries)) value = JSON.stringify(normalizeEntries(entries));
      }
      if (state[key] === value) return;
      state[key] = value; if (access.isOwner || !["currentLedgerKey","lastSelectedAccount"].includes(key)) schedule();
    },
    removeItem(key) {
      if (!ready) throw new Error("Vault data is not loaded. Sign in first.");
      if (Object.hasOwn(state, key)) { delete state[key]; schedule(); }
    }
  };
  window.addEventListener("beforeunload", event => {
    if (pending || flushing) { event.preventDefault(); event.returnValue = ""; }
  });
  document.addEventListener("click", async event => {
    const link = event.target.closest("a[href]");
    if (!link || !ready || (!pending && !flushing) || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || link.target === "_blank" || link.origin !== location.origin) return;
    event.preventDefault();
    if (await flush()) location.assign(link.href);
  });
  // Keep the historical browser data available only for an explicit authenticated import.
  // Never expose previously stored ledgers to the new account automatically.
  function authUI() {
    const overlay = document.createElement("div");
    overlay.id = "vault-auth-overlay";
    overlay.innerHTML = `<div class="vault-auth-card"><div class="vault-auth-eyebrow">NEXT DIMENSION CUSTOMS</div><h1>Vault <span>Ledger</span></h1><p>Sign in to manage your finances securely.</p><form id="vault-auth-form"><label>Username<input required id="vault-username" autocomplete="username" minlength="3" maxlength="32" placeholder="Enter username"></label><label>Password<input required type="password" id="vault-password" autocomplete="current-password" minlength="12" placeholder="Enter password"></label><div id="vault-auth-error" role="alert"></div><button class="primary-button" id="vault-login-button" type="submit"><span class="btn-text">Sign in</span><span class="btn-spinner" hidden><i class="fa-solid fa-spinner fa-spin"></i></span></button><button class="vault-switch" type="button" id="vault-register-button">Create an account</button></form></div>`;
    document.body.appendChild(overlay);
    for (const child of document.body.children) if (child !== overlay) child.inert = true;
    let registering = false;
    const loginButton = overlay.querySelector("#vault-login-button");
    const btnText = loginButton.querySelector(".btn-text");
    const btnSpinner = loginButton.querySelector(".btn-spinner");
    overlay.querySelector("#vault-register-button").onclick = () => { registering = !registering; btnText.textContent = registering ? "Create account" : "Sign in"; overlay.querySelector("#vault-register-button").textContent = registering ? "Already have an account? Sign in" : "Create an account"; };
    overlay.querySelector("#vault-auth-form").onsubmit = async event => {
      event.preventDefault();
      const username = overlay.querySelector("#vault-username").value.trim();
      const password = overlay.querySelector("#vault-password").value;
      const form = overlay.querySelector("#vault-auth-form");
      VaultCloud.setFormLoading(form, true);
      try {
        if (registering) { await api("/register", "POST", { username, password }); registering = false; btnText.textContent = "Sign in"; overlay.querySelector("#vault-register-button").textContent = "Create an account"; overlay.querySelector("#vault-auth-error").textContent = "Account created. Sign in now."; }
        else {
          // Use combined bootstrap endpoint for faster sign-in
          const result = await api("/bootstrap", "POST", { username, password });
          const expiresAt = Date.parse(result.expiresAt);
          if (!result.token || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) throw new Error("Invalid session expiry");
          if (typeof result.access?.isOwner !== "boolean" || !result.access?.permissions || !Array.isArray(result.state?.ledgers) || !result.state?.data) throw new Error("Invalid workspace response. Please retry sign-in.");
          activateSession({ token: result.token, expiresAt }, true);
          // Apply bootstrap result directly
          access = result.access;
          view({ ...result.state, revision: result.revision, transactionIds: result.transactionIds, entryByUsers: result.entryByUsers });
          // Handle legacy import for owners with empty cloud workspace
          const old = access.isOwner && result.revision === 0 ? legacySnapshot() : null;
          if (old?.ledgers.some(name => (old.data[name] || []).length)) {
            const approve = await VaultDialog.confirm({
              title: "Import existing browser ledgers?",
              message: "Existing ledger records were found on this device. Import them into your signed-in NDC Cloud account?",
              detail: "The original browser data will not be deleted. Only import records that belong to you.",
              confirmLabel: "Import ledgers", cancelLabel: "Skip", icon: "fa-cloud-arrow-up"
            });
            if (approve) {
              try { const saved = await api("/state", "PUT", { ...old, revision: 0 }); view({ ...old, revision: saved.revision, transactionIds: saved.transactionIds, entryByUsers: saved.entryByUsers }); }
              catch (err) { throw new Error("Legacy import failed: " + err.message); }
            }
          }
          banner(access.isOwner ? "Connected to NDC Cloud" : "Connected as sub ID: " + access.username);
          overlay.remove();
          for (const child of document.body.children) child.inert = false;
          document.documentElement.classList.remove("vault-loading");
          document.dispatchEvent(new Event("vault-ready"));
        }
      } catch (err) { clearSession(); overlay.querySelector("#vault-auth-error").textContent = err.message; }
      finally { VaultCloud.setFormLoading(form, false); }
    };
  }
  function isTransientBootstrapError(error) {
    return error.name === "TypeError" || error.name === "TimeoutError" ||
      [408, 429, 500, 502, 503, 504].includes(error.status);
  }
  async function fetchBootstrap() {
    let delay = 1000;
    while (token()) {
      try { return await api("/bootstrap"); }
      catch (error) {
        if (!isTransientBootstrapError(error)) throw error;
        banner("Connection interrupted. Reconnecting to NDC Cloud…", true);
        await new Promise(resolve => setTimeout(resolve, delay));
        delay = Math.min(delay * 2, 15000); // Backoff interval, not a request timeout.
      }
    }
    const error = new Error("Your session has expired. Please sign in again.");
    error.status = 401;
    throw error;
  }
  async function initialize(){
    document.documentElement.classList.remove("vault-loading");
    const blocked=[];
    try{
      const key="ndcCloudWorkspaceToken";
      const t=localStorage.getItem(key)||sessionStorage.getItem(key);
      if(!t)throw Error("Sign in through VAHAN Cloud Workspace first.");
      activeSession={token:t,expiresAt:Number.MAX_SAFE_INTEGER};
      access=await api("/me");
      const data=await api("/state");
      view(data);
      access=access||{isOwner:false,permissions:{}};
      if(window.VaultMasters?.refreshVahan)await window.VaultMasters.refreshVahan();
      blocked.forEach(el=>el.inert=false);
      banner("Connected to dealership accounting");
      document.dispatchEvent(new Event("vault-ready"));
    }catch(e){banner(e.message,true);document.dispatchEvent(new CustomEvent("vault-error",{detail:{message:e.message}}));}
  }
  let logoutInProgress = false;
  async function logout() {
    if (!ready || logoutInProgress) return;
    logoutInProgress = true;
    try {
      const confirmed = await VaultDialog.confirm({
        title: "Sign out of VaultSphere?",
        message: "You will need to sign in again to access your ledgers.",
        detail: "Any pending changes will be saved securely before you sign out.",
        confirmLabel: "Sign out",
        icon: "fa-arrow-right-from-bracket"
      });
      if (!confirmed || !await flush()) return;
      banner("Signing out…");
      // The dealership Cloud Workspace owns its session and handles logout.
      window.parent.postMessage({type:"ndc-vault-logout"} ,window.location.origin);
    } finally { logoutInProgress = false; }
  }
  const auditLabels={ledger:"Ledger",id:"Record ID",createdAt:"Created at",updatedAt:"Updated at",date:"Transaction date",account:"Account",type:"Type",transactionName:"Transaction name",transactionType:"Transaction type",transferredFrom:"Transferred from",transferredTo:"Transferred to",amount:"Amount",desc:"Description",transactionId:"Transaction ID",entryByUser:"Created by",upiId:"UPI transaction ID",utr:"Bank UTR",customReference:"Custom reference",tags:"Tags",attachments:"Attachments",lines:"Journal lines"};
  function auditFields(value){if(!value)return {};return value.row?{ledger:value.ledger,...value.row}:value;}
  function auditTime(value){const d=new Date(value);return Number.isNaN(d.getTime())?String(value||"—"):d.toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit",second:"2-digit",hour12:true})+" IST";}
  function auditValue(v,key){if(v==null||v===""||(Array.isArray(v)&&!v.length))return "—";if(key==="amount"&&Number.isFinite(Number(v)))return Number(v).toLocaleString("en-IN",{style:"currency",currency:"INR"});if(/At$/.test(key))return auditTime(v);if(Array.isArray(v))return v.map(x=>auditValue(x,key)).join("\n");if(typeof v==="object")return Object.entries(v).filter(([k])=>k!=="data").map(([k,x])=>(auditLabels[k]||k)+": "+auditValue(x,k)).join("\n");return String(v);}
  function auditChanges(e){const a=auditFields(e.before),b=auditFields(e.after);return [...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>k!=="updatedAt"&&JSON.stringify(a[k]??(Array.isArray(b[k])?[]:""))!==JSON.stringify(b[k]??(Array.isArray(a[k])?[]:""))).map(k=>({key:k,before:a[k],after:b[k]}));}
  function showAuditEvents(events,transactionId){
    const el=(tag,cls,t)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(t!=null)n.textContent=t;return n;};
    const d=el("dialog","vault-audit-dialog"),head=el("header","audit-header"),titles=el("div"),close=el("button","audit-close","Close"),body=el("div","audit-body");
    d.setAttribute("aria-label","Transaction history");close.type="button";close.onclick=()=>d.close();titles.append(el("h2","","Transaction history"),el("small","",transactionId||"Audit trail"));head.append(titles,close);d.append(head,body);
    function valueNode(v,k){const n=el("div","audit-value",auditValue(v,k));if(k==="attachments"&&Array.isArray(v))for(const file of v){if(!file||typeof file.data!=="string"||!/^data:(image\/(png|jpeg|webp)|application\/pdf);base64,[A-Za-z0-9+/]+=*$/.test(file.data))continue;const btn=el("button","audit-close","Preview "+(file.name||"attachment"));btn.type="button";btn.onclick=()=>{const parts=file.data.split(",");const blob=new Blob([Uint8Array.from(atob(parts[1]),c=>c.charCodeAt(0))],{type:parts[0].slice(5).split(";")[0]});const url=URL.createObjectURL(blob);const preview=el("dialog","vault-audit-dialog");const x=el("button","audit-close","Close preview");x.onclick=()=>preview.close();const media=el(blob.type.startsWith("image/")?"img":"iframe","audit-media");media.src=url;media.title=file.name||"Attachment";media.alt=file.name||"Attachment";preview.append(x,media);preview.onclose=()=>{URL.revokeObjectURL(url);preview.remove();};document.body.append(preview);preview.showModal();};n.append(btn);}return n;}
    function pair(k,a,b){const row=el("section","audit-change"),grid=el("div","audit-pair");row.append(el("strong","",auditLabels[k]||k));for(const [label,v,cls] of [["Previous value",a,"audit-before"],["Updated value",b,"audit-after"]]){const cell=el("div",cls);cell.append(el("small","",label),valueNode(v,k));grid.append(cell);}row.append(grid);return row;}
    for(const e of [...events].sort((a,b)=>new Date(b.at)-new Date(a.at))){const card=el("article","audit-event"),meta=el("div","audit-meta");meta.append(el("strong","audit-action",e.action||"Changed"),el("small","",auditTime(e.at)));card.append(meta,el("p","audit-actor","Modified by: "+(e.actor||"Unknown")),el("p","audit-actor","Created by: "+(auditFields(e.after).entryByUser||auditFields(e.before).entryByUser||"Unknown")));const changes=auditChanges(e);if(!changes.length)card.append(el("p","audit-actor","No material field changes."));for(const c of changes)card.append(pair(c.key,c.before,c.after));const details=el("details","audit-details");details.append(el("summary","","Complete historical record"));const a=auditFields(e.before),b=auditFields(e.after);for(const k of new Set([...Object.keys(a),...Object.keys(b)]))details.append(pair(k,a[k],b[k]));card.append(details);body.append(card);}
    if(!events.length)body.append(el("p","","No recorded edits since audit history was enabled."));
    d.onclose=()=>d.remove();document.body.append(d);d.showModal();
  }
  const formLoadingState = new WeakMap();
  window.VaultCloud = { async refreshState(){ if(!ready)throw Error("Workspace not loaded."); if(!await flush())throw Error("Resolve unsaved changes before refreshing."); const current=await api("/state"); view(current); banner("Connected to NDC Cloud · reports refreshed"); return revision; }, showAuditEvents, auditChanges, auditTime, auditValue, auditLabels, workflow:(options={})=>api("/workflow","GET",undefined,options), async workflowAction(payload){if(!await flush())throw Error("Resolve pending cloud saves first.");const result=await api("/workflow","POST",{...payload,revision});view(result.snapshot);return result.workflow;}, audit: (options={}) => api("/audit","GET",undefined,options), async showHistory(transactionId) { const loadingDialog = document.createElement("dialog"); loadingDialog.className = "vault-audit-dialog"; loadingDialog.innerHTML = `<header class="audit-header"><div><h2>Transaction history</h2><small>${transactionId}</small></div><button class="audit-close" type="button">Close</button></header><div class="audit-body"><div class="ledger-table-loading-content"><div class="ledger-table-spinner" aria-hidden="true"></div><span class="ledger-table-loading-message">Loading history…</span></div></div>`; loadingDialog.querySelector(".audit-close").onclick = () => loadingDialog.close(); document.body.append(loadingDialog); loadingDialog.showModal(); try { const result=await api("/audit"); if (!loadingDialog.open) { loadingDialog.remove(); return; } const events=(result.events||[]).filter(e=>e.transactionId===transactionId||e.after?.row?.reversalOf===transactionId); loadingDialog.close(); loadingDialog.remove(); showAuditEvents(events,transactionId); }catch(e){ const wasOpen=loadingDialog.open; loadingDialog.close(); loadingDialog.remove(); if(wasOpen) await VaultDialog.notice({title:"History unavailable",message:e.message});} }, async deleteTransaction(transactionId) { if (!await flush()) throw new Error("Resolve pending cloud saves first."); const result = await api("/delete", "POST", {transactionId,revision}); view(result); return result; }, async deleteJournal(journalId) { if (!await flush()) throw new Error("Resolve pending cloud saves first."); const result = await api("/delete", "POST", {journalId,targetType:"due",revision}); view(result); return result; }, async editTransaction(transactionId, updates) { if (!await flush()) throw new Error("Resolve pending cloud saves first."); const result = await api("/edit", "POST", {transactionId,updates,revision}); view(result); return result; }, async fetchReport(module, filters = {}, options = {}) { if (!ready) throw new Error("Workspace not loaded."); const params = new URLSearchParams({ module, ...filters }); const result = await api("/report?" + params.toString(), "GET", undefined, { signal: options.signal }); return result; }, createTransfer: payload => createFocused("/transfers", payload), createTransaction: payload => createFocused("/transactions", payload),

  // Scoped loading utilities for consistent black-and-gold spinner
  setFormLoading(form, isLoading) {
    if (!form) return;
    if (isLoading) {
      if (form.dataset.loading === "true") return;
      const controls = Array.from(form.elements);
      formLoadingState.set(form, controls.map(control => [control, control.disabled]));
      for (const control of controls) control.disabled = true;
    } else {
      const saved = formLoadingState.get(form);
      if (!saved) return;
      for (const [control, disabled] of saved) control.disabled = disabled;
      formLoadingState.delete(form);
    }
    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) {
      const btnText = submitBtn.querySelector('.btn-text');
      const btnSpinner = submitBtn.querySelector('.btn-spinner');
      if (btnText && btnSpinner) {
        btnText.hidden = isLoading;
        btnSpinner.hidden = !isLoading;
      } else if (isLoading) {
        submitBtn.dataset.originalHtml = submitBtn.innerHTML;
        submitBtn.innerHTML = '<span class="btn-spinner"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i></span> Processing…';
      } else if (submitBtn.dataset.originalHtml !== undefined) {
        submitBtn.innerHTML = submitBtn.dataset.originalHtml;
        delete submitBtn.dataset.originalHtml;
      }
    }
    form.dataset.loading = isLoading ? "true" : "false";
    form.setAttribute("aria-busy", String(isLoading));
  },

  setButtonLoading(button, isLoading, loadingText = "Processing...") {
    if (!button) return;
    if (!button.dataset.originalText) button.dataset.originalText = button.textContent;
    button.disabled = isLoading;
    button.textContent = isLoading ? loadingText : button.dataset.originalText;
  },

  setTableLoading(table, isLoading, message = "Loading…") {
    if (!table) return;
    // Use the table wrapper for overlay positioning to ensure proper display
    const wrapper = table.closest('.table-wrapper') || table.parentElement;
    if (!wrapper) return;
    let overlay = wrapper.querySelector('.ledger-table-loading-overlay');
    if (isLoading) {
      if (!overlay) {
        overlay = document.createElement('div');
        overlay.className = 'ledger-table-loading-overlay';
        overlay.setAttribute('role', 'status');
        table.setAttribute('aria-busy', 'true');
        overlay.innerHTML = `<div class="ledger-table-loading-content"><div class="ledger-table-spinner" aria-hidden="true"></div><span class="ledger-table-loading-message">${message}</span></div>`;
        wrapper.style.position = 'relative';
        wrapper.appendChild(overlay);
      }
    } else if (overlay) {
      table.removeAttribute("aria-busy");
      overlay.remove();
    }
  },

  get isOwner() { return access.isOwner; }, get username() { return access.username || ""; }, can, listSubUsers: () => api("/sub-users"), createSubUser: payload => api("/sub-users", "POST", payload), updateSubUser: (username, payload) => api("/sub-users/" + encodeURIComponent(username), "PATCH", payload), storage, validName, transactionId, entryByUser, attachTransactionId, refreshTransactionCells, exportTransactions, escape(value) { return String(value ?? "").replace(/[&<>"\x27]/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","\x27":"&#39;"})[ch]); }, get ready() { return ready; }, flush, logout };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initialize, { once: true }); else void initialize();
})();
