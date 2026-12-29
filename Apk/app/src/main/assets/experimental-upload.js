"use strict";
(() => {
  const API = "https://server.nextdimensioncustoms.in";
  const $ = id => document.getElementById(id);
  function localDateInputValue(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }
  const tokenKey = "ndcCloudWorkspaceToken";
  const expiryKey = "ndcCloudWorkspaceExpiresAt";
  // Legacy workspace clients stored an extension-scope token. Clear only this page's old keys; never migrate or revoke that token.
  for (const key of ["ndcUploadPortalToken", "ndcUploadPortalExpiresAt"]) {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  }
  const storedLocalToken = localStorage.getItem(tokenKey) || "";
  const storedSessionToken = sessionStorage.getItem(tokenKey) || "";
  let token = storedLocalToken || storedSessionToken;
  let sessionExpiry = Number(storedLocalToken ? localStorage.getItem(expiryKey) : sessionStorage.getItem(expiryKey)) || 0;
  if (token && !storedLocalToken) {
    localStorage.setItem(tokenKey, token);
    if (sessionExpiry) localStorage.setItem(expiryKey, String(sessionExpiry));
  }
  sessionStorage.removeItem(tokenKey);
  sessionStorage.removeItem(expiryKey);
  let expiryTimer = null;
  let currentCustomer = null;
  let savedDocumentsExpiry = "30 days";
  let pendingCloseHost = null;
  let searchTimer;
  let autoForm20AsInspection = false;
  let defaultCustomerPurpose = "tr-and-documents-upload";
  let smartScanEnabled = false;
  let smartScanModulePromise = null;
  let customerOCREnabled = false;
  let customerSmartScanModulePromise = null;
  let customerSmartScan = null;
  let sessionValidationPromise = null;
  let cloudUnreachable = !navigator.onLine;
  let logoutInProgress = false;

  const customerSmartScanVisibility = () => ({ enabled: customerOCREnabled, isNew: !editingCustomerId, purpose: $("customerPurpose").value });
  async function ensureCustomerSmartScan() {
    if (!customerSmartScanModulePromise) customerSmartScanModulePromise = import("./smart-scan/smart-scan.js").then(module => { customerSmartScan = module.mount($("ndcSmartScanCustomerHost"), { visibility: customerSmartScanVisibility(), bridge: { request, prepareUploadFile, withLoadingBarrier, previewDocument: showFullscreenPreview, captureAadhaarPair: captureSmartScanAadhaarPair, captureDocument: capturePhotoFromDefaultCamera } }); return customerSmartScan; });
    return customerSmartScanModulePromise;
  }
  async function syncNdcSmartScanCustomer() {
    const visibility = customerSmartScanVisibility();
    if (!customerOCREnabled || !visibility.isNew || visibility.purpose !== "tr-and-documents-upload") { customerSmartScan?.setVisibility(visibility); return; }
    const scan = await ensureCustomerSmartScan(); scan.setVisibility(customerSmartScanVisibility());
  }

  let editingCustomerId = null;
  let editingCustomerPurpose = null;
  const categories = [
    ["frontphoto", "Owners Photo with Vehicle"], ["chassis-photo", "Photo of chassis"],
    ["address-proof", "Address Proof"], ["insurance", "Certificate of Insurance"],
    ["dealer-invoice", "Dealers Invoice"], ["form20", "Form 20 (Finance)"],
    ["inspection", "Inspection"], ["form22", "Form 22"],
    ["form21", "Form 21"], ["owner-signature", "Owners Signature"],
    ["pan-card", "PAN Card"], ["owner-photo", "Owners Photo"]
  ];
  const addressTypes = ["Aadhaar", "Bank Passbook", "Electricity Bill", "Gas Bill", "Water Bill", "Passport", "Voter ID", "Ration Card", "Telephone Bill", "GST Certificate"];
  const documentDisplayOrder = ["address-proof", "insurance", "dealer-invoice", "inspection", "form22", "form21", "frontphoto", "owner-photo", "owner-signature", "pan-card", "chassis-photo", "form20"];
  const sessionDevice = localStorage.getItem("ndcCloudWorkspaceDeviceId") || crypto.randomUUID();
  localStorage.setItem("ndcCloudWorkspaceDeviceId", sessionDevice);
  function getDocumentRetentionInfo(user) {
    const permanent = user?.permissions?.savedDocumentsExpiry === "Never";
    return {
      permanent,
      value: permanent ? "Never" : "30 days",
      title: permanent ? "Permanent Document Storage" : "",
      description: permanent
        ? "Your saved documents are not subject to automatic 30-day deletion. Authorized deletion and applicable account-deletion requirements still apply."
        : "Customer records are retained for cloud usage history. Limited Cloud uploads expire 30 days after each upload; existing legacy terms may differ."
    };
  }
  function applyDocumentRetentionPermission(user) {
    const retention = getDocumentRetentionInfo(user);
    savedDocumentsExpiry = retention.value;
    const mobileIntro = document.querySelector(".mobile-intro-copy");
    if (mobileIntro) {
      const instructions = "Create a customer with the required chassis number and customer name, then add any available documents.";
      const retentionCopy = retention.permanent
        ? " Saved documents have no automatic 30-day deletion. Customer records stay for usage history and cannot be deleted."
        : " Limited Cloud uploads expire 30 days after each upload; any protected legacy retention terms remain in force. Customer records stay for usage history and cannot be deleted.";
      mobileIntro.textContent = instructions + retentionCopy;
    }
  }
  function playFeedbackTone(type) {
    try {
      if (!document.hidden && localStorage.getItem("ndcApkSounds") !== "off") window.NdcDownload?.playFeedbackTone?.(type);
    } catch (_) { /* Audio must not interrupt the workflow. */ }
  }
  function status(el, message, type = "") {
    if (!el) return;
    const changed = el.textContent !== message || !el.classList.contains(type || "status");
    el.textContent = message; el.className = `status ${type}`;
    if (changed && message) {
      if (type === "success") playFeedbackTone("success");
      else if (type === "error") playFeedbackTone("failure");
      else if (type === "warning" || type === "warn") playFeedbackTone("alert");
    }
  }
  function hasPendingDocumentChanges(host) {
    if (host?.querySelector(".bulk-queue .bulk-file")) return false;
    return [...host.querySelectorAll(".doc-row[data-doc]")].some(row =>
      Boolean(row._file) || (Array.isArray(row._pages) && row._pages.length > 0)
    );
  }
  function hasUnsavedEditorChanges(host) {
    return Boolean(host?.querySelector(".bulk-queue .bulk-file")) || [...host.querySelectorAll(".doc-row[data-doc]")].some(row =>
      Boolean(row._file)
      || (Array.isArray(row._pages) && row._pages.length > 0)
      || (Array.isArray(row._nativeCameraPhotos) && row._nativeCameraPhotos.some(Boolean))
    );
  }
  function closeCustomerEditor(host, discardPending = false) {
    if (discardPending) {
      host.querySelectorAll(".file-preview").forEach(preview => {
        if (preview._url) {
          URL.revokeObjectURL(preview._url);
          preview._url = null;
        }
      });
      host.querySelectorAll(".doc-row[data-doc]").forEach(row => {
        row._file = null;
        row._pages = [];
        row._nativeCameraPhotos = [];
      });
      host.replaceChildren();
    }
    host.hidden = true;
    currentCustomer = null;
  }
  function updateDocumentSaveButton(host) {
    const button = host?.querySelector(".save-bar .primary");
    if (button) {
      const pending = hasPendingDocumentChanges(host);
      button.disabled = !pending;
      button.textContent = pending ? (canWorkOffline() && (cloudUnreachable || !navigator.onLine) ? "Save on Device" : "Save selected") : (host.querySelector(".doc-state.ndc-queued") ? "Saved on Device" : "Save selected");
    }
  }
  let loadingBarrierDepth = 0;
  function setSaveBarrier(active, title = "Preparing your documents", description = "Please wait. Documents are being renamed, compressed, and saved to the cloud.", onCancel = null) {
    const barrier = $("saveBarrier");
    if (!barrier) return;
    const cancelButton = $("saveBarrierCancel");
    if (cancelButton) {
      cancelButton.hidden = !active || typeof onCancel !== "function";
      cancelButton.disabled = false;
      cancelButton.onclick = active && typeof onCancel === "function" ? () => { cancelButton.disabled = true; onCancel(); } : null;
    }
    if (active) {
      $("saveBarrierTitle").textContent = title;
      $("saveBarrierDescription").textContent = description;
      const eyebrow = barrier.querySelector(".eyebrow");
      if (eyebrow) eyebrow.textContent = title === "Preparing your documents" ? "DealerSphere · SAVE IN PROGRESS" : "DealerSphere · PLEASE WAIT";
      barrier.hidden = false;
      if (!barrier.open) barrier.showModal();
    } else {
      if (barrier.open) barrier.close();
      barrier.hidden = true;
      if (offlineNoticePending) {
        offlineNoticePending = false;
        setTimeout(() => { void workspaceDialog(offlineNoticeText, {title:"Saved on Device",confirmLabel:"Okay"}); }, 0);
      }
    }
    document.body.classList.toggle("save-active", active);
    if (active) barrier.focus({preventScroll:true});
  }
  async function withLoadingBarrier(title, description, action, onCancel = null) {
    loadingBarrierDepth += 1;
    if (loadingBarrierDepth === 1) setSaveBarrier(true, title, description, onCancel);
    try { return await action(); }
    finally {
      loadingBarrierDepth = Math.max(0, loadingBarrierDepth - 1);
      if (loadingBarrierDepth === 0) setSaveBarrier(false);
    }
  }
  function hasCloudSubscription(user) { return user?.cloudAddon?.active === true && (!user?.workspace?.limited || user.workspace.active); }
  async function rejectCloudSubscription() {
    const message = "Cloud subscription not taken. Choose a Cloud Storage add-on in your customer panel to use /upload.";
    const oldToken = token;
    if (oldToken) {
      try { await fetch(API + "/api/cloud/auth/logout", { method: "POST", headers: { Authorization: "Bearer " + oldToken } }); } catch {}
    }
    clearClientSession();
    showLogin();
    status($("loginStatus"), message, "error");
  }
  function clearClientSession() {
    confirmedUploadHashes.clear();
    clearTimeout(expiryTimer);
    expiryTimer = null;
    sessionExpiry = 0;
    token = "";
    autoForm20AsInspection = false;
    defaultCustomerPurpose = "tr-and-documents-upload";
    localStorage.removeItem(tokenKey);
    localStorage.removeItem(expiryKey);
    sessionStorage.removeItem(tokenKey);
    sessionStorage.removeItem(expiryKey);
  }
  function expireSession(message = "Your 24-hour session has expired. Sign in again to continue.") {
    clearClientSession();
    currentCustomer = null;
    if ($("customerDialog").open) $("customerDialog").close();
    $("password").value = "";
    showLogin();
    status($("loginStatus"), message, "error");
  }
  function saveSessionExpiry(value) {
    const expiresAt = typeof value === "number" ? value : Date.parse(value || "");
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      clearClientSession();
      return false;
    }
    sessionExpiry = expiresAt;
    localStorage.setItem(expiryKey, String(expiresAt));
    sessionStorage.removeItem(expiryKey);
    clearTimeout(expiryTimer);
    const checkExpiry = () => {
      const remaining = sessionExpiry - Date.now();
      if (remaining <= 0) expireSession();
      else expiryTimer = setTimeout(checkExpiry, Math.min(remaining, 2147483647));
    };
    expiryTimer = setTimeout(checkExpiry, Math.min(expiresAt - Date.now(), 2147483647));
    return true;
  }
  async function ensureActiveSession() {
    if (!token) { showLogin(); return false; }
    if (sessionExpiry && Date.now() >= sessionExpiry) {
      expireSession();
      return false;
    }
    if (!sessionValidationPromise) {
      sessionValidationPromise = (async () => {
        try {
          const data = await request("/api/cloud/auth/me");
          cloudUnreachable = false;
          updateDocumentSaveButton($("customerView"));
          if (!hasCloudSubscription(data.user)) {
            await rejectCloudSubscription();
            return false;
          }
          applyDocumentRetentionPermission(data.user); void syncDealerLogo(data.user); apkSetProfile(data.user);
          if (!saveSessionExpiry(data.sessionExpiresAt)) {
            expireSession();
            return false;
          }
          resumeNativeOfflineSync();
          setWelcomeBack(data.user?.username || "");
          showApp();
          return true;
        } catch (error) {
          if (!token || (sessionExpiry && Date.now() >= sessionExpiry)) return false;
          cloudUnreachable = error instanceof TypeError || !navigator.onLine;
          updateDocumentSaveButton($("customerView"));
          if (!canWorkOffline() || !cloudUnreachable) status($("searchStatus"), "Could not verify your session. Reconnect and retry.", "error");
          return false;
        } finally {
          sessionValidationPromise = null;
        }
      })();
    }
    return sessionValidationPromise;
  }

  // Document pickers and on-device capture stay usable when an already verified APK session loses connectivity.
  function canWorkOffline() {
    return Boolean(apkShell && apkProfile && token && sessionExpiry > Date.now()
      && (!apkProfile.isSubUser || apkProfile.permissions?.uploadDocuments !== false));
  }
  async function ensureDocumentEditSession() {
    if (canWorkOffline() && (cloudUnreachable || !navigator.onLine)) return true;
    return Boolean(await ensureActiveSession()) || (canWorkOffline() && cloudUnreachable);
  }
  // APK-only secure native queue: never claim a cloud save for a local-only copy.
  let offlineNoticePending = false;
  const offlineNoticeText = "No internet connection is currently available. Your documents have been securely saved on this device and will automatically upload to DealerSphere once your internet connection is restored.";
  async function queueNativeUpload(path, options) {
    if (!apkShell || typeof window.NdcDownload?.saveOfflineUpload !== "function") throw new Error("Offline storage is unavailable in this APK version.");
    if (!canWorkOffline()) throw new Error("Sign in again with an authorized account before saving documents offline.");
    const profile = apkProfile;
    const accountId = String(profile?.id || profile?.username || ""), username = String(profile?.username || "");
    if (!accountId || !username || (profile?.isSubUser && profile.permissions?.uploadDocuments === false))
      throw new Error("Offline save requires a verified account with document upload permission.");
    const headers = new Headers(options.headers || {}), recordHeaders = {};
    headers.forEach((value, name) => { recordHeaders[name] = value; });
    const body = options.body;
    if (!(body instanceof Blob) || !body.size || body.size > 1024 * 1024) throw new Error("Invalid offline document size.");
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
      reader.onerror = () => reject(new Error("Unable to read the selected document."));
      reader.readAsDataURL(body);
    });
    let stored;
    try {
      stored = JSON.parse(window.NdcDownload.saveOfflineUpload(JSON.stringify({
        path, accountId, username, token, expires: sessionExpiry,
        name: headers.get("X-NDC-Original-Filename") || "Customer document", headers: recordHeaders
      }), base64));
    } catch (_) { throw new Error("Android encrypted offline storage is not responding."); }
    if (!stored?.id || stored?.error) throw new Error(stored?.error || "The document could not be saved securely on your device.");
    offlineNoticePending = true;
    refreshOfflineQueue();
    return { ndcQueued: true, offlineId: stored.id };
  }
  function markQueuedDocumentRow(row) {
    if (!row) return;
    row._file = null; row._pages = []; row._nativeCameraPhotos = [];
    const state = row.querySelector(".doc-state");
    if (state) { state.textContent = "Saved on device · Queued"; state.classList.remove("saved"); state.classList.add("ndc-queued"); state.style.color = "#e6c66b"; }
  }
  function resumeNativeOfflineSync() {
    if (!apkShell || !token || sessionExpiry <= Date.now() || !apkProfile) return;
    try { window.NdcDownload?.resumeOfflineSync?.(String(apkProfile.id || apkProfile.username || ""),
      String(apkProfile.username || ""), token, sessionExpiry); } catch (_) {}
    refreshOfflineQueue();
  }
  function refreshOfflineQueue() {
    if (!apkShell) return;
    const card = $("apkOfflineQueue");
    if (!card) return;
    if(apkTab !== "home"){card.hidden=true;return;}
    const profile = apkProfile;
    if (!profile) { card.hidden = true; return; }
    let items = [];
    try { items = JSON.parse(window.NdcDownload?.offlineQueue?.() || "[]"); } catch (_) {}
    const accountId = String(profile.id || profile.username || ""), username = String(profile.username || "");
    items = Array.isArray(items) ? items.filter(item => item.accountId === accountId && item.username === username) : [];
    card.hidden = apkTab !== "home" || items.length === 0;
    $("apkOfflineCount").textContent = String(items.length) + " pending";
    const list = $("apkOfflineItems"); list.replaceChildren();
    const statuses = { queued:"Saved on device · Waiting for internet", uploading:"Syncing to cloud",
      authentication:"Sign in again to resume", attention:"Sync requires attention" };
    for (const item of items) {
      const line = document.createElement("div"); line.className = "apk-offline-item";
      const name = document.createElement("strong"); name.textContent = item.name || "Customer document";
      const state = document.createElement("small");
      const size = Number(item.bytes) > 0 ? Math.ceil(Number(item.bytes) / 1024) + " KB · " : "";
      state.textContent = size + (statuses[item.status] || statuses.queued);
      if (item.status === "attention" || item.status === "authentication") state.className = "apk-offline-alert";
      line.append(name, state); list.append(line);
    }
    const hint = $("apkOfflineHint");
    if (hint) hint.textContent = items.some(item => ["attention","authentication"].includes(item.status))
      ? "Some files need renewed access or administrator assistance. They remain encrypted on this device."
      : navigator.onLine ? "Automatic background cloud sync enabled." : "Waiting for internet connection.";
  }
  window.ndcOfflineQueueRefresh = refreshOfflineQueue;

  async function request(path, options = {}, binary = false) {
    const isAuthCheck = path === "/api/cloud/auth/login" || path === "/api/cloud/auth/me";
    const nativeDocumentPut = apkShell && options.method === "PUT" && options.body instanceof Blob
      && /^\/api\/upload-portal\/customers\/[A-Za-z0-9_-]+\/documents\/[a-z0-9-]+$/.test(path);
    if (nativeDocumentPut && canWorkOffline() && (options.ndcLocalOnly || cloudUnreachable || !navigator.onLine))
      return queueNativeUpload(path, options);
    if (!isAuthCheck && !(await ensureActiveSession())) {
      if (nativeDocumentPut && canWorkOffline() && cloudUnreachable) return queueNativeUpload(path, options);
      throw new Error(token
        ? "Session could not be verified. Check your connection and retry."
        : "Your session is no longer valid. Sign in again to continue.");
    }
    if (token && sessionExpiry && Date.now() >= sessionExpiry) {
      expireSession();
      throw new Error("Your 24-hour session has expired. Sign in again to continue.");
    }
    const headers = new Headers(options.headers || {});
    if (token) headers.set("Authorization", `Bearer ${token}`);
    const match = /^\/api\/upload-portal\/customers\/([^/]+)\/documents\/([^/]+)$/.exec(path);
    let hashKey="", digest="";
    if (match && options.method==="PUT" && options.body instanceof Blob) {
      try { digest=await documentDigest(options.body); } catch (_) {}
      hashKey=match[1]+"/"+match[2];
      const previous=confirmedUploadHashes.get(hashKey);
      if(digest && previous?.digest===digest && previous.subcategory===(headers.get("X-NDC-Subcategory")||"") && currentCustomer?._id===match[1] && currentCustomer.documents?.[match[2]]) {
        return previous.result;
      }
    }
    let response;
    try { response = await fetch(API + path, { ...options, headers }); }
    catch (error) {
      if (nativeDocumentPut && canWorkOffline()) { cloudUnreachable = true; return queueNativeUpload(path, options); }
      throw error;
    }
    const type = response.headers.get("content-type") || "";
    if (!response.ok) {
      if (nativeDocumentPut && token && sessionExpiry > Date.now() && (response.status === 408 || response.status === 429 || response.status >= 500)) return queueNativeUpload(path, options);
      const data = type.includes("application/json") ? await response.json().catch(() => ({})) : null;
      if (data?.code === "CLOUD_ENTITLEMENT_REQUIRED" || data?.code === "CLOUD_SUBSCRIPTION_REQUIRED") {
        expireSession("Cloud subscription not taken. Choose a Cloud Storage add-on in your customer panel to use /upload.");
      } else if (data?.code === "SESSION_REVOKED") expireSession("This DealerSphere session was signed out or revoked. Sign in again to continue.");
      else if (data?.code === "SESSION_EXPIRED" || response.status === 401 || (response.status === 403 && (isAuthCheck || ["ACCOUNT_ACCESS_DENIED", "SESSION_SCOPE_MISMATCH", "SUB_USER_EXPIRED", "SUB_USER_DISABLED"].includes(data?.code)))) expireSession("Your DealerSphere session is no longer valid. Sign in again to continue.");
      else if (response.status === 403) {
        if (!document.querySelector(".ndc-workspace-message[data-access-denied]")) {
          void workspaceDialog("Your account is not authorized to perform this action. Please contact your dealership administrator if you require additional access permissions.", {title:"Access Denied",confirmLabel:"OK"});
          const dialogs = document.querySelectorAll(".ndc-workspace-message");
          dialogs[dialogs.length - 1]?.setAttribute("data-access-denied", "");
        }
      }
      const error = new Error(data?.error || `Request failed (${response.status}).`);
      error.code = data?.code || null;
      throw error;
    }
    const result= binary ? await response.blob() : type.includes("application/json") ? await response.json() : null;
    if(hashKey && digest && result) confirmedUploadHashes.set(hashKey,{digest,subcategory:headers.get("X-NDC-Subcategory")||"",result});
    if(match && options.method==="DELETE") confirmedUploadHashes.delete(match[1]+"/"+match[2]);
    return result;
  }
  const MAX_UPLOAD_BYTES = 400000;
  const MAX_FORM20_UPLOAD_BYTES = 390 * 1024;
  function uploadLimit(category) { return category === "form20" ? MAX_FORM20_UPLOAD_BYTES : MAX_UPLOAD_BYTES; }
  const confirmedUploadHashes = new Map();
  async function documentDigest(file) {
    if (!crypto.subtle) return "";
    const bytes = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
  }
  async function prepareUploadFile(file, category) {
    const targetBytes = uploadLimit(category);
    const name = String(file.name || "").toLowerCase();
    const isPdf = file.type === "application/pdf" || name.endsWith(".pdf");
    const isImage = file.type.startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(name);
    if (isPdf) return file.size > targetBytes ? compressUploadPdf(file, targetBytes) : file;
    if (isImage) return file.size > targetBytes ? compressUploadImage(file, targetBytes) : file;
    throw new Error("Only PDF, JPEG, PNG, or WebP documents are supported.");
  }
  async function compressUploadImage(file, targetBytes) {
    let bitmap;
    try { bitmap = await createImageBitmap(file); }
    catch { throw new Error("Image could not be decoded for compression."); }
    try {
      let width = bitmap.width, height = bitmap.height;
      const maxDimension = 2200;
      if (Math.max(width, height) > maxDimension) {
        const scale = maxDimension / Math.max(width, height);
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));
      }
      let bestBlob = null;
      for (let resizeAttempt = 0; resizeAttempt < 8; resizeAttempt++) {
        const canvas = document.createElement("canvas");
        canvas.width = width; canvas.height = height;
        const context = canvas.getContext("2d", {alpha:false});
        if (!context) throw new Error("Could not create the image compression canvas.");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, width, height);
        context.drawImage(bitmap, 0, 0, width, height);
        for (let quality = 0.88; quality >= 0.28; quality -= 0.1) {
          const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", Math.max(0.2, quality)));
          if (!blob) continue;
          if (!bestBlob || blob.size < bestBlob.size) bestBlob = blob;
          if (blob.size <= targetBytes) return new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), {type:"image/jpeg",lastModified:file.lastModified});
        }
        width = Math.max(1, Math.round(width * 0.78));
        height = Math.max(1, Math.round(height * 0.78));
      }
      if (bestBlob && bestBlob.size < file.size && bestBlob.size <= targetBytes) {
        return new File([bestBlob], file.name.replace(/\.[^.]+$/, ".jpg"), {type:"image/jpeg",lastModified:file.lastModified});
      }
      throw new Error("Could not compress this image below the VAHAN file-size limit.");
    } finally { bitmap.close?.(); }
  }
  async function compressUploadPdf(file, targetBytes) {
    const pdfjs = window.pdfjsLib;
    const jsPDF = window.jspdf?.jsPDF;
    if (!pdfjs?.getDocument || !jsPDF) throw new Error("PDF preparation libraries could not be loaded. Refresh the page and try again.");
    const sourcePdf = await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),useWorkerFetch:false,isEvalSupported:false,disableWorker:true}).promise;
    const attempts = [
      {scale:1.5,quality:0.7},{scale:1.3,quality:0.6},{scale:1.1,quality:0.5},
      {scale:0.9,quality:0.42},{scale:0.75,quality:0.35}
    ];
    try {
      for (const attempt of attempts) {
        const output = new jsPDF({orientation:"portrait",unit:"pt",format:"a4",compress:true,putOnlyUsedFonts:true});
        for (let pageNumber=1;pageNumber<=sourcePdf.numPages;pageNumber++) {
          const page = await sourcePdf.getPage(pageNumber);
          const originalViewport = page.getViewport({scale:1});
          const dimensionScale = Math.min(1,2200/Math.max(originalViewport.width,originalViewport.height));
          const viewport = page.getViewport({scale:attempt.scale*dimensionScale});
          const canvas = document.createElement("canvas");
          canvas.width=Math.max(1,Math.ceil(viewport.width)); canvas.height=Math.max(1,Math.ceil(viewport.height));
          const context=canvas.getContext("2d",{alpha:false});
          if (!context) throw new Error("Could not create a PDF rendering canvas.");
          context.fillStyle="#ffffff"; context.fillRect(0,0,canvas.width,canvas.height);
          try {
            await page.render({canvasContext:context,viewport,background:"#ffffff"}).promise;
            const jpegBlob=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Could not encode a PDF page.")),"image/jpeg",attempt.quality));
            const imageData=await blobToDataUrl(jpegBlob);
            if (pageNumber>1) output.addPage("a4","portrait");
            const pageWidth=output.internal.pageSize.getWidth(), pageHeight=output.internal.pageSize.getHeight();
            const ratio=Math.min(pageWidth/canvas.width,pageHeight/canvas.height);
            const width=canvas.width*ratio, height=canvas.height*ratio;
            output.addImage(imageData,"JPEG",(pageWidth-width)/2,(pageHeight-height)/2,width,height,undefined,"FAST");
          } finally { canvas.width=0; canvas.height=0; page.cleanup(); }
        }
        const blob=output.output("blob");
        if (blob.size<=targetBytes) return new File([blob],file.name,{type:"application/pdf",lastModified:Date.now()});
      }
    } finally { await sourcePdf.destroy(); }
    throw new Error("This PDF could not be prepared below " + Math.ceil(targetBytes / 1024) + " KB. Try a clearer scan with fewer pages.");
  }
  function blobToDataUrl(blob) {
    return new Promise((resolve,reject) => {
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(new Error("Could not read a prepared document page."));
      reader.readAsDataURL(blob);
    });
  }
  let dealerLogoGeneration=0, currentDealerLogo=null, currentDealerShortcutName="Dealer Cloud";
  const validDealerLogo=v=>typeof v==="string"&&v.length<=200000&&/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(v);
  function displayDealerLogo(logo) {
    const img=document.querySelector(".topbar .brand img");
    if(img){img.src=logo||"/logo.png";img.alt=logo?"Dealer logo":"Next Dimension Customs";img.style.objectFit="contain";img.onerror=()=>{img.onerror=null;img.src="/logo.png";};}
    const apkBrand=document.querySelector("#apkBrand img");
    if(apkBrand){apkBrand.src=logo||"/logo.png";apkBrand.style.objectFit="contain";apkBrand.onerror=()=>{apkBrand.onerror=null;apkBrand.src="/logo.png";};}
  }
  function clearDealerLogo(){
    dealerLogoGeneration++;currentDealerLogo=null;currentDealerShortcutName="Dealer Cloud";displayDealerLogo(null);
  }
  function dealerShortcutName(user){
    return String(user?.dealershipName||user?.dealerName||user?.dealership||"Dealer Cloud").trim().slice(0,40)||"Dealer Cloud";
  }
  async function syncDealerLogo(user){
    if(!user?.id)return;
    const generation=++dealerLogoGeneration,key="ndcDealerLogo:"+user.id;
    currentDealerShortcutName=dealerShortcutName(user);
    try{const cached=localStorage.getItem(key);currentDealerLogo=validDealerLogo(cached)?cached:null;displayDealerLogo(currentDealerLogo);}catch{currentDealerLogo=null;displayDealerLogo(null);}
    try{
      const result=await request("/api/cloud/dealer-logo");
      if(generation!==dealerLogoGeneration)return;
      const logo=validDealerLogo(result.logo)?result.logo:null;
      currentDealerLogo=logo;displayDealerLogo(logo);
      try{if(logo)localStorage.setItem(key,logo);else localStorage.removeItem(key);}catch{}
      if(window.NdcDownload?.syncDealerShortcut)window.NdcDownload.syncDealerShortcut(logo||"",currentDealerShortcutName);
    }catch{}
  }
  function pinDealerLogoShortcut(){
    if(!window.NdcDownload?.pinDealerShortcut)return;
    window.NdcDownload.pinDealerShortcut(currentDealerLogo||"",currentDealerShortcutName);
  }
  // Android WebView only: keep browser workspace and existing dialogs unchanged.
  const apkShell = !!window.NdcDownload;
  let apkProfile = null, apkTab = "home";
  let inventoryWorkspace = null;
  if (!apkShell) {
    const desktopInventoryTab = document.createElement("button");
    desktopInventoryTab.id = "desktopInventoryTab";
    desktopInventoryTab.className = "quiet";
    desktopInventoryTab.type = "button";
    desktopInventoryTab.hidden = true;
    desktopInventoryTab.innerHTML = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/></svg>Inventory';
    $("settingsToggle").before(desktopInventoryTab);
    desktopInventoryTab.onclick = () => void showInventory();
    const reportsTab=desktopInventoryTab.cloneNode(false);reportsTab.id="desktopReportsTab";reportsTab.innerHTML='<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 3v18h17M8 16v-5m5 5V7m5 9V4"/></svg>Reports';desktopInventoryTab.after(reportsTab);reportsTab.onclick=()=>void showInventory("reports");
  }
  function apkInit() {
    if (!apkShell || $("apkBottomNav")) return;
    const style = document.createElement("style");
    style.textContent = `
      body.ndc-apk-shell .topbar{display:none!important}
      body.ndc-apk-shell #customerView .customer-heading{top:0!important;scroll-margin-top:0!important}
      body.ndc-apk-shell main{margin-top:0!important;padding-top:0!important;padding-bottom:100px!important}
      body.ndc-apk-shell #appView{align-content:start;gap:12px}
      #apkBrand{margin-top:0!important}
      .apk-action{gap:12px}.apk-action>span{flex:1}.apk-action-icon{display:grid;place-items:center;width:42px;height:42px;flex:none;border-radius:12px;background:#392e13;color:#efd17a}.apk-action-icon svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.apk-action-icon.logout{background:#382020;color:#ff7777}
      .apk-activity-error{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px;margin-top:10px;color:#f5ce88;font-size:13px;border:1px solid #86682f;border-radius:12px;background:#292318}
      .apk-activity-error[hidden]{display:none!important}
      .apk-activity-error button{background:#d4af37;color:#141414;border:0;border-radius:8px;padding:7px 12px;font-weight:700}
      #apkBottomNav{position:fixed;bottom:0;left:0;right:0;z-index:90;background:#10100f;border-top:1px solid #51452b;display:flex;padding:8px 0 calc(8px + env(safe-area-inset-bottom));}
      #apkGeneralContent[hidden],#apkBottomNav[hidden],#apkAccount[hidden],#apkBrand[hidden],#apkStats[hidden],#apkEmployeeStats[hidden]{display:none!important}
      #apkBottomNav button{flex:1 1 0;min-width:0;background:none;border:0;color:#eee;display:grid;justify-items:center;gap:4px;font-size:12px;padding:6px 2px}
      #apkBottomNav button[aria-current="page"]{color:#f2d477}
      #apkBottomNav svg{width:26px;height:26px;fill:none;stroke:currentColor;stroke-width:1.8}
      #apkBrand{display:flex;align-items:center;gap:12px;padding:16px 4px;color:#f5df9a;background:linear-gradient(155deg,#10100f 65%,#3b2c12)}
      #apkBrand img{width:44px;height:44px;border-radius:10px}
      #apkBrand small{display:block;font-size:10px;letter-spacing:1px}
      #apkAccount{color:#f7f4ea;padding:8px 0}
      #apkAccount h1{font-size:28px;margin:12px 0}
      .apk-account-hero{display:flex;align-items:center;justify-content:space-between;gap:16px;margin:10px 0 16px}
      .apk-account-hero>div{min-width:0;flex:1}
      #apkPhotoOpen{flex:0 0 98px;width:98px;height:98px;aspect-ratio:1 / 1;min-width:98px;min-height:98px;box-sizing:border-box;border-radius:50%;border:2px solid #d4af37;background:#1b1d23;padding:0;overflow:hidden;display:block;cursor:zoom-in;box-shadow:0 0 0 5px #d4af3715}
      #apkPhotoOpen:disabled{cursor:default;opacity:1}
      #apkPhoto{width:100%;height:100%;aspect-ratio:1 / 1;box-sizing:border-box;border-radius:50%;object-fit:cover;object-position:center;display:block}
      #apkPhotoFallback{display:grid;place-items:center;color:#d4af37}
      #apkPhotoFallback svg{width:48px;height:48px;fill:none;stroke:currentColor;stroke-width:1.6}
      #apkPhoto[hidden],#apkPhotoFallback[hidden]{display:none!important}
      .apk-profile,.apk-action,.apk-stat{border:1px solid #51452b;border-radius:16px;background:linear-gradient(135deg,#171614,#211c12);padding:16px}
      .apk-profile dl{margin:12px 0 0}.apk-profile dl div{display:flex;justify-content:space-between;gap:12px;border-top:1px solid #39342a;padding:12px 0}.apk-profile dd{margin:0;text-align:right;overflow-wrap:anywhere}
      .apk-profile dt,.apk-muted{color:#bcb6a9;font-size:13px}
      #apkGeneralContent > .apk-actions:first-child{margin-top:0}
      #apkGeneralContent #apkDealerShortcut{margin-top:12px}
      .apk-actions{display:grid;gap:12px;margin-top:18px}.apk-action{display:flex;align-items:center;justify-content:space-between;text-align:left;color:#f4f0e5;width:100%}.apk-action small{display:block;color:#bcb6a9;margin-top:4px}.apk-action b{color:#e9ca70}
      #apkStats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:12px 0}
      #apkEmployeeStats{margin:12px 0;padding:14px;border:1px solid #d4af37;border-radius:18px;background:linear-gradient(135deg,#131416,#1d1c19)}
      #apkEmployeeStats h2{margin:0 0 12px;font-size:19px;color:#f7f4ea}
      #apkEmployeeStats .apk-employee-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
      #apkEmployeeStats .apk-employee-stats .apk-stat{display:grid;grid-template-columns:minmax(0,1fr) 34px;grid-template-rows:minmax(38px,auto) auto;gap:8px;align-items:center;padding:12px 10px}
      #apkEmployeeStats .apk-employee-stats .apk-stat small{grid-column:1;grid-row:1;min-width:0}
      #apkEmployeeStats .apk-employee-stats .apk-stat strong{grid-column:1;grid-row:2}
      #apkEmployeeStats .apk-activity-icon{grid-column:2;grid-row:1 / span 2;display:grid;place-items:center;width:34px;height:34px;border-radius:9px;border:1px solid #d4af3735;background:#d4af3712;color:#f0cd6f;box-sizing:border-box}
      #apkEmployeeStats .apk-activity-icon svg{width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}

      #apkEmployeeStats .apk-stat{grid-template-rows:minmax(32px,auto) auto;border-top:2px solid #d4af37;border-radius:16px}.apk-stat{box-sizing:border-box;min-width:0;padding:12px 8px;display:grid;grid-template-rows:32px auto;align-content:center;gap:4px}.apk-stat strong{display:block;font-size:22px;line-height:1.2;color:#f3d77e;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.apk-stat small{display:block;font-size:11px;line-height:16px;color:#d0c8b7}
      body.ndc-apk-shell:has(dialog[open]) #apkBottomNav,body.ndc-apk-shell:has(#customerView:not([hidden])) #apkBottomNav{display:none!important}
      body.ndc-apk-shell .workspace-use-section{display:none!important}
      body.ndc-apk-shell .workspace-intro .mobile-intro-copy{font-size:14px;line-height:1.5}
      body.ndc-apk-shell .workspace-start-card{border:1px solid #66532b;border-radius:18px;background:linear-gradient(135deg,#171511,#30240e);padding:12px;display:flex;flex-direction:column;gap:0;min-height:0!important;justify-content:center}
      body.ndc-apk-shell .workspace-start-card[hidden]{display:none!important}
      body.ndc-apk-shell .workspace-start-card .workspace-start-heading,body.ndc-apk-shell .workspace-start-card .workspace-guide{display:none!important}
      body.ndc-apk-shell #newCustomer{width:100%;margin:0!important}
      body.ndc-apk-shell #apkDatePreset{min-width:0!important;width:100%!important;max-width:none!important;flex:1 1 0!important;grid-column:auto;justify-self:stretch;align-self:stretch;box-sizing:border-box;background:#171614;color:#f4f0e5;border:1px solid #66532b;border-radius:10px;padding:8px 6px;font-size:13px}
      body.ndc-apk-shell .apk-date-controls{display:grid!important;grid-template-columns:repeat(6,minmax(0,1fr))!important}
      body.ndc-apk-shell .apk-date-controls > *{grid-column:1/-1}
      body.ndc-apk-shell #apkEmployeeSection{margin:14px 0;display:grid;gap:12px}
      body.ndc-apk-shell #apkEmployeeSection[hidden]{display:none!important}
      body.ndc-apk-shell .apk-session-card,body.ndc-apk-shell .apk-permissions-card{background:#141518;border:1px solid #50452b;border-radius:16px;padding:14px}
      body.ndc-apk-shell .apk-session-card h3,body.ndc-apk-shell .apk-permissions-card summary{color:#efd078;font-size:16px;font-weight:650;margin:0}
      body.ndc-apk-shell .apk-session-grid{display:grid;grid-template-columns:1fr 1.4fr;gap:8px;margin-top:12px}
      body.ndc-apk-shell .apk-session-grid>div{min-width:0;background:#101114;border:1px solid #303136;border-radius:12px;padding:10px}
      body.ndc-apk-shell .apk-session-grid small{display:block;color:#a9abb3;font-size:12px;margin-bottom:6px}
      body.ndc-apk-shell .apk-session-grid strong{display:block;color:#f5f5f5;font-size:14px;overflow-wrap:anywhere}
      body.ndc-apk-shell #apkRights{display:grid;gap:0;margin-top:10px}
      body.ndc-apk-shell .apk-right-row{display:flex;align-items:center;gap:9px;padding:10px 0;border-bottom:1px solid #303136;font-size:13px;color:#eee}
      body.ndc-apk-shell .apk-right-row:last-child{border-bottom:0}
      body.ndc-apk-shell .apk-right-icon{display:grid;place-items:center;width:26px;height:26px;flex:0 0 26px;border-radius:8px;background:#193027;color:#8cdeb1}
      body.ndc-apk-shell .apk-right-row[data-denied] .apk-right-icon{background:#382326;color:#f2a0a0}
      body.ndc-apk-shell .apk-right-state{margin-left:auto;color:#8cdeb1;font-size:11px;white-space:nowrap}
      body.ndc-apk-shell .apk-right-row[data-denied] .apk-right-state{color:#f2a0a0}

      body.ndc-apk-shell #exportCustomerExcel{background:#1c1d21!important;color:#efd078!important;border:1px solid #a88b40!important;box-shadow:none!important;display:inline-flex;align-items:center;justify-content:center;gap:6px}
      body.ndc-apk-shell #exportCustomerExcel span{color:inherit!important}
      body.ndc-apk-shell #exportCustomerExcel svg{color:inherit!important;stroke:currentColor!important;fill:none!important;flex-shrink:0}
      body.ndc-apk-shell #exportCustomerExcel:active:not(:disabled){background:#30291a!important}
      body.ndc-apk-shell #exportCustomerExcel:disabled{color:#a6a19a!important;border-color:#444!important;opacity:.65!important;cursor:not-allowed}
      body.ndc-apk-shell .apk-date-controls > label:has(#customerFromDate),body.ndc-apk-shell .apk-date-controls > label:has(#customerToDate){grid-column:span 3}
      body.ndc-apk-shell .apk-date-controls > #refreshSearchRecords,body.ndc-apk-shell .apk-date-controls > #exportCustomerExcel,body.ndc-apk-shell .apk-date-controls > #apkDatePreset{grid-column:span 2!important;width:100%!important;min-width:0!important;max-width:none!important;box-sizing:border-box;justify-self:stretch;align-self:stretch;margin:0!important}
    `;
    style.textContent += `
      /* APK palette: neutral surfaces, restrained metallic accents. */
      html.ndc-apk-theme{background:#090b10!important;scroll-padding-top:0}
      body.ndc-apk-shell{--bg:#090b10;--panel:#111214;--panel2:#1b1d23;--gold:#d4af37;--gold2:#f3d77e;--text:#f5f5f5;--muted:#a3a7af;--line:#303238;--ok:#62c58a;--bad:#ff8177;background:#090b10!important;color:var(--text)}
      body.ndc-apk-shell main,body.ndc-apk-shell #appView{background:transparent!important}
      body.ndc-apk-shell :is(.card,.apk-profile,.apk-action,.apk-stat,.workspace-start-card,.doc-row,.dialog,.camera-dialog,.save-barrier-card){background:#111214!important;border-color:#303238!important;color:var(--text)}
      body.ndc-apk-shell :is(.file-preview,.result-row,.bulk-file,.bulk-upload,.pdf-preview-thumb){background:#17191e!important;border-color:#34363d!important}
      body.ndc-apk-shell :is(input:not([type=checkbox]):not([type=radio]),textarea,select){background:#0c0e13!important;border-color:#363942!important;color:var(--text)}
      body.ndc-apk-shell :is(input,textarea,select):focus{border-color:var(--gold)!important}
      body.ndc-apk-shell :is(.quiet,.secondary,.preview-open,.preview-fullscreen){background:#1b1d23!important;border-color:#393b42!important}
      body.ndc-apk-shell :is(.quiet,.secondary,.result-row):hover{border-color:#d4af37!important}
      body.ndc-apk-shell .primary{background:linear-gradient(120deg,#f3d77e,#d4af37)!important;color:#101014!important}
      body.ndc-apk-shell .danger{background:#351e24!important;border-color:#70404a!important;color:#ffd7d1!important}
      body.ndc-apk-shell #apkBrand{padding:16px 12px;border-radius:0 0 14px 14px;background:radial-gradient(ellipse at 100% 0%,#d4af3720,transparent 58%),#10131a!important;border-bottom:1px solid #d4af3750;color:#f5f5f5}
      body.ndc-apk-shell #apkBrand small{color:#d4af37}
      body.ndc-apk-shell .apk-stat{border-top:2px solid #d4af3780!important}
      body.ndc-apk-shell .apk-stat strong{color:#f5f5f5}
      body.ndc-apk-shell :is(.apk-stat small,.apk-muted,.apk-profile dt,.apk-action small){color:var(--muted)}
      body.ndc-apk-shell .apk-action-icon{background:#d4af3718;color:#f3d77e}
      body.ndc-apk-shell .apk-action-icon.logout{background:#ff777718;color:#ff7777}
      body.ndc-apk-shell .apk-profile dl div{border-color:#303238}
      body.ndc-apk-shell #apkBottomNav{background:#10131a;border-color:#303238}
      body.ndc-apk-shell #apkBottomNav button{color:#a3a7af}
      body.ndc-apk-shell #apkBottomNav button[aria-current="page"]{color:#f3d77e}
      body.ndc-apk-shell #apkBottomNav button[aria-current="page"] svg{background:#d4af371c;border-radius:9px;box-shadow:0 0 0 5px #d4af371c}
      body.ndc-apk-shell #customerView .customer-heading{background:#11141a!important;border-color:#d4af3760!important}
      body.ndc-apk-shell .save-bar{background:#10131af5!important;border-color:#303238!important}
      body.ndc-apk-shell .file-preview-title{background:#090b10!important;border-color:#34363d!important}
      body.ndc-apk-shell .doc-state.saved{color:var(--ok)}
      body.ndc-apk-shell .workspace-intro .mobile-intro-copy{color:var(--muted)}
    `;
    style.textContent += `
      /* Shared visual system for every Android workspace surface. */
      body.ndc-apk-shell :is(#customerView,#settingsView,#apkAccount,.customer-form-grid){color:var(--text)}
      body.ndc-apk-shell :is(#customerView,#settingsView){background:#111214!important;border-color:#303238!important}
      body.ndc-apk-shell :is(.form20-section,.setting-toggle,.retention-control,.customer-field,.file-details>div){background:#17191e!important;border-color:#34363d!important}
      body.ndc-apk-shell :is(.customer-form-heading,.settings-heading,.form20-section-heading,.doc-toolbar,.customer-fields){border-color:#303238!important}
      body.ndc-apk-shell :is(.customer-form-heading h2,.settings-heading h2,.doc-row-header h3,.apk-profile h2,.apk-action span,.form20-section-heading h2){color:#f5f5f5}
      body.ndc-apk-shell :is(.customer-form-note,.customer-created-date,.doc-state,.file-preview-hint,.file-preview-size,.customer-expiry,.settings-heading .muted){color:#a3a7af}
      body.ndc-apk-shell :is(.doc-modified,.file-preview-title,.preview-open-icon){background:#d4af3710!important;border-color:#d4af3740!important;color:#f3d77e!important}
      body.ndc-apk-shell #customerView :is(.doc-actions,.form20-action-strip,.customer-controls) button:not(.danger):not(.primary):not(.doc-delete-action):not(:last-child.customer-dialog-close){background:#1b1d23!important;border-color:#393b42!important;color:#f3d77e}
      body.ndc-apk-shell #customerView :is(.doc-delete-action,.danger),body.ndc-apk-shell #customerView .customer-controls>button:last-child{background:#351e24!important;border-color:#70404a!important;color:#ffd7d1!important}
      body.ndc-apk-shell :is(.cloud-saved-indicator,.customer-expiry-shield){background:#62c58a18!important;border-color:#62c58a55!important;color:#62c58a!important}
      body.ndc-apk-shell .doc-state.saved{color:#62c58a!important}
      body.ndc-apk-shell :is(.native-preview-dialog,.native-preview-header,.native-preview-content){background:#090b10!important;border-color:#303238!important}
      body.ndc-apk-shell :is(.customer-dialog-close,.native-preview-close,.camera-flash-toggle){background:#1b1d23!important;border-color:#393b42!important}
      body.ndc-apk-shell .camera-flash-toggle[aria-pressed="true"]{color:#f3d77e;background:#d4af3720!important;border-color:#d4af37!important}
      body.ndc-apk-shell input:is([type=checkbox],[type=radio]){accent-color:#d4af37}
      body.ndc-apk-shell .apk-profile{background:radial-gradient(ellipse at 100% 0%,#d4af3712,transparent 65%),#111214!important;border-top-color:#d4af3770!important}
      body.ndc-apk-shell .apk-action{box-shadow:none}
      body.ndc-apk-shell #apkLogout span{color:#ff8177!important}
      body.ndc-apk-shell :is(#settingsView,#apkAccount) :is(section,fieldset){border-color:#34363d}
      body.ndc-apk-shell :is(button,input,select,textarea):focus-visible{outline:2px solid #d4af37;outline-offset:2px}
      body.ndc-apk-shell button:disabled{opacity:.48;box-shadow:none!important}
      body.ndc-apk-shell.apk-no-create #newCustomer,body.ndc-apk-shell.apk-no-export #exportCustomerExcel,body.ndc-apk-shell.apk-no-delete #customerView .doc-delete-action{display:none!important}
    `;
    style.textContent += "\n      #ndcMainIdNotice{display:flex;align-items:flex-start;gap:12px;margin:0 0 16px;padding:16px 18px;border:1px solid #a77c29;border-radius:14px;background:linear-gradient(115deg,#282015,#191715);color:#f4e7ce;box-shadow:0 3px 16px #00000020;max-width:100%;box-sizing:border-box}\n      #ndcMainIdNotice[hidden]{display:none!important}\n      #ndcMainIdNotice .ndc-policy-icon{flex:0 0 24px;width:24px;height:24px;color:#efbb50}\n      #ndcMainIdNotice .ndc-policy-icon svg{width:100%;height:100%;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}\n      #ndcMainIdNotice .ndc-policy-content{min-width:0;flex:1}\n      #ndcMainIdNotice h2{margin:0 0 8px;font-size:17px;line-height:1.35;font-weight:750;color:#ffcf6a}\n      #ndcMainIdNotice p{margin:0 0 9px;font-size:13px;line-height:1.6;color:#f0e4d3}\n      #ndcMainIdNotice strong{color:#ffdc86}\n      #ndcMainIdNotice .ndc-policy-deadline{display:inline-block;margin-top:2px;padding:5px 9px;border:1px solid #796028;border-radius:7px;background:#3a2e16;color:#fbd786;font-size:12px;font-weight:700}\n      @media(max-width:480px){#ndcMainIdNotice{padding:13px 12px;gap:9px}#ndcMainIdNotice h2{font-size:15px}#ndcMainIdNotice p{font-size:12px}}\n";
    document.head.append(style);
    document.documentElement.classList.add("ndc-apk-theme");
    document.body.classList.add("ndc-apk-shell");
    const app=$("appView");
    const brand=document.createElement("div");brand.id="apkBrand";brand.innerHTML='<img src="/logo.png" alt=""><div><strong>DealerSphere</strong><small>NEXT DIMENSION CUSTOMS</small></div>';app.prepend(brand);
    const stats=document.createElement("div");stats.id="apkStats";stats.innerHTML='<div class="apk-stat"><small>Total customers</small><strong id="apkCustomerCount">—</strong></div><div class="apk-stat"><small>Saved documents</small><strong id="apkDocumentCount">—</strong></div><div class="apk-stat"><small>Cloud record limit</small><strong id="apkCloudLimit">—</strong></div>';app.querySelector(".workspace-dashboard").before(stats);
    stats.insertAdjacentHTML("beforebegin", "<aside id=\"ndcMainIdNotice\" role=\"note\" aria-label=\"Important account login policy update\" hidden><span class=\"ndc-policy-icon\" aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\"><path d=\"M10.3 3.8 1.9 18.1A2 2 0 0 0 3.6 21h16.8a2 2 0 0 0 1.7-2.9L13.7 3.8a2 2 0 0 0-3.4 0Z\"/><path d=\"M12 9v5m0 3h.01\"/></svg></span><div class=\"ndc-policy-content\"><h2>Important: Account Login Policy Update</h2><p>You are currently using the dealership's main account credentials.</p><p>Starting <strong>8 December 2026</strong>, main account logins to the DealerSphere will be disabled.</p><p>Please contact your dealership administrator to create your unique <strong>Sales Executive or TR Operator ID</strong> at the earliest to ensure uninterrupted access to your workspace.</p><span class=\"ndc-policy-deadline\">Effective from 8 December 2026</span></div></aside>");
    stats.insertAdjacentHTML("afterend", "<section id=\"apkEmployeeStats\" hidden><h2>My activity</h2><div class=\"apk-employee-stats\"><div class=\"apk-stat\"><small>Customers created</small><strong id=\"apkMyCustomers\">—</strong></div><div class=\"apk-stat\"><small>Customers today</small><strong id=\"apkMyToday\">—</strong></div><div class=\"apk-stat\"><small>Saved documents attributed</small><strong id=\"apkMyDocuments\">—</strong></div><div class=\"apk-stat\"><small>Completed cases</small><strong id=\"apkMyCompleted\">—</strong></div></div><div id=\"apkActivityError\" class=\"apk-activity-error\" role=\"alert\" hidden></div></section>");
    const offlineCard=document.createElement("section");
    offlineCard.id="apkOfflineQueue";offlineCard.hidden=true;
    offlineCard.setAttribute("aria-label","Pending Cloud Sync");
    offlineCard.innerHTML='<div class="apk-offline-head"><h2>☁ Pending Cloud Sync</h2><span id="apkOfflineCount">0 pending</span></div><div id="apkOfflineItems"></div><p id="apkOfflineHint">Waiting for internet connection.</p><button class="secondary" type="button" id="apkOfflineRetry">Retry sync</button>';
    stats.after(offlineCard);
    $("apkOfflineRetry").onclick=()=>{resumeNativeOfflineSync();try{window.NdcDownload?.scheduleOfflineSync?.();}catch(_){}refreshOfflineQueue();};
    style.textContent += '#apkOfflineQueue{padding:15px;border:1px solid #766031;border-radius:14px;background:#151515;color:#f5eee0;margin:12px 0}#apkOfflineQueue[hidden]{display:none!important}.apk-offline-head{display:flex;justify-content:space-between;gap:9px;align-items:center}.apk-offline-head h2{font-size:16px;margin:0;color:#e6c66b}.apk-offline-head span{font-size:12px;color:#e6c66b;white-space:nowrap}.apk-offline-item{display:grid;gap:4px;padding:11px 0;border-bottom:1px solid #38322a;overflow-wrap:anywhere}.apk-offline-item strong{font-size:13px}.apk-offline-item small,#apkOfflineHint{font-size:12px;color:#b8b4aa}.apk-offline-item small.apk-offline-alert{color:#ffb587}#apkOfflineRetry{margin-top:8px;font-size:13px}';
    const activityIcons=[
      '<circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M19 8v6m-3-3h6"/>',
      '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-12 5h6"/>',
      '<path d="M14 3H5v18h14V8zM14 3v5h5M8 13h8m-8 4h8"/>',
      '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'
    ];
    $("apkEmployeeStats").querySelectorAll(".apk-employee-stats .apk-stat").forEach((card,i)=>{
      const icon=document.createElement("span");icon.className="apk-activity-icon";icon.setAttribute("aria-hidden","true");
      icon.innerHTML='<svg viewBox="0 0 24 24">'+activityIcons[i]+'</svg>';card.append(icon);
    });
    const account=document.createElement("section");account.id="apkAccount";account.hidden=true;
    account.innerHTML='<div class="apk-account-hero"><div><h1>My Account</h1><p class="apk-muted">Sales executive workspace</p></div><button id="apkPhotoOpen" type="button" disabled aria-label="View sales executive profile photo"><span id="apkPhotoFallback"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 22v-2a8 8 0 0 1 16 0v2z"/></svg></span><img id="apkPhoto" alt="Sales executive profile photo" hidden></button></div><div class="apk-profile"><h2 id="apkName">—</h2><p class="apk-muted" id="apkRole">Sales Executive</p><dl><div><dt>Dealership</dt><dd id="apkDealer">—</dd></div><div><dt>User ID</dt><dd id="apkUserId">—</dd></div><div><dt>Mobile number</dt><dd id="apkMobile">—</dd></div><div><dt>Profession</dt><dd id="apkProfession">—</dd></div><div><dt>Employee ID</dt><dd id="apkEmployeeId">—</dd></div><div><dt>Branch / Outlet</dt><dd id="apkBranch">—</dd></div><div><dt>Email</dt><dd id="apkEmail">—</dd></div><div><dt>Joining date</dt><dd id="apkJoining">—</dd></div><div><dt>Reporting manager</dt><dd id="apkManager">—</dd></div><div><dt>Account expiry</dt><dd id="apkExpiry">—</dd></div><div><dt>Sub ID created on</dt><dd id="apkCreated">—</dd></div></dl></div><div class="apk-actions"><button class="apk-action" id="apkGeneral" type="button" aria-controls="apkGeneralContent"><i aria-hidden="true" class="apk-action-icon"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 15h8"/></svg></i><span>General<small>Session, permissions and app updates</small></span><b>›</b></button><button class="apk-action" id="apkSettings"><i aria-hidden="true" class="apk-action-icon"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/><circle cx="12" cy="12" r="7"/></svg></i><span>Settings<small>Existing workspace and app preferences</small></span><b>›</b></button><button class="apk-action" id="apkAbout"><i aria-hidden="true" class="apk-action-icon"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/></svg></i><span>About Account<small>Account access details</small></span><b>›</b></button><button class="apk-action" id="apkSupport"><i aria-hidden="true" class="apk-action-icon"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 5 2.2c-1.5 1-2 1.3-2 3M12 17v.1"/></svg></i><span>Help &amp; Support<small>Visit NDC support</small></span><b>›</b></button><button class="apk-action" id="apkLogout"><i aria-hidden="true" class="apk-action-icon logout"><svg viewBox="0 0 24 24"><path d="M10 4H4v16h6m4-13 5 5-5 5m-6-5h11"/></svg></i><span style="color:#ff7777">Log Out<small>Sign out from this device</small></span><b>›</b></button></div>';
    app.append(account);
    const general=document.createElement("section");general.id="apkGeneralContent";general.hidden=true;
    general.innerHTML='<div class="apk-actions"><button class="apk-action" id="apkGeneralBack" type="button"><span>‹ Back to account</span></button></div><div class="apk-account-hero"><div><h1>General</h1><p class="apk-muted">Session, permissions and app updates</p></div></div><section id="apkEmployeeSection"><div class="apk-session-card"><h3>Session details</h3><div class="apk-session-grid"><div><small>Active devices</small><strong id="apkMyDevices">—</strong></div><div><small>Last login</small><strong id="apkLastLogin">—</strong></div></div></div><details class="apk-permissions-card"><summary>My access permissions</summary><div id="apkRights"></div></details></section><div id="apkUpdateHost"></div><button class="apk-action" id="apkDealerShortcut" type="button"><span>Add dealership icon to Home screen<small>Use your saved dealer logo as an Android shortcut</small></span><b>›</b></button>';
    const soundSetting = document.createElement("button");
    soundSetting.type = "button"; soundSetting.className = "apk-action";
    soundSetting.innerHTML = '<span>Sound effects<small>Success, failure and alert tones</small></span><b></b>';
    soundSetting.setAttribute("role", "switch");
    const refreshSoundSetting = () => {
      const enabled = localStorage.getItem("ndcApkSounds") !== "off";
      soundSetting.setAttribute("aria-checked", String(enabled));
      soundSetting.querySelector("b").textContent = enabled ? "On" : "Off";
    };
    soundSetting.onclick = () => {
      const enabled = soundSetting.getAttribute("aria-checked") !== "true";
      localStorage.setItem("ndcApkSounds", enabled ? "on" : "off");
      refreshSoundSetting();
      if (enabled) playFeedbackTone("success");
    };
    refreshSoundSetting();
    general.insertBefore(soundSetting, general.querySelector("#apkUpdateHost"));
    app.append(general);
    const nav=document.createElement("nav");nav.id="apkBottomNav";nav.setAttribute("aria-label","App navigation");nav.hidden=true;nav.innerHTML='<button id="apkHomeTab" type="button" aria-current="page"><svg viewBox="0 0 24 24"><path d="M3 10 12 3l9 7v11h-6v-7H9v7H3z"/></svg>Home</button><button id="apkInventoryTab" type="button"><svg viewBox="0 0 24 24"><path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/></svg>Inventory</button><button id="apkReportsTab" type="button"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 3v18h17M8 16v-5m5 5V7m5 9V4"/></svg>Reports</button><button id="apkAccountTab" type="button"><svg viewBox="0 0 24 24"><circle cx="12" cy="7" r="4"/><path d="M4 21v-3a8 8 0 0 1 16 0v3z"/></svg>Account</button>';document.body.append(nav);
    $("apkHomeTab").onclick=()=>{if(apkTab!=="home"){showWorkspace();window.scrollTo(0,0);animateApkView();}};
    $("apkInventoryTab").onclick=()=>{if(apkTab!=="inventory" || $("apkReportsTab").getAttribute("aria-busy")==="true")void showInventory();};
    $("apkReportsTab").onclick=()=>{if(apkTab!=="reports" || $("apkInventoryTab").getAttribute("aria-busy")==="true")void showInventory("reports");};
    $("apkAccountTab").onclick=()=>{if(apkTab!=="account"){apkShowAccount();animateApkView();}};
    $("apkGeneral").onclick=async()=>{if(await ensureActiveSession()){apkSelect("general");window.scrollTo(0,0);animateApkView();void loadAppUpdates();}};
    $("apkGeneralBack").onclick=()=>{apkShowAccount();animateApkView();};
    $("apkDealerShortcut").onclick=pinDealerLogoShortcut;
    $("apkSettings").onclick=async()=>{if(await ensureActiveSession())await showSettings();};
    $("apkLogout").onclick=()=>$("logout").click();
    $("apkAbout").onclick=()=>workspaceDialog("Your sales executive ID shares the dealership cloud allowance. Each sub-ID supports one active device.",{title:"About Account"});
    $("apkSupport").onclick=()=>workspaceDialog("Contact your dealership administrator or NDC support through nextdimensioncustoms.in.",{title:"Help & Support"});
    $("apkPhotoOpen").onclick=()=>{
      const photo=apkProfile?.profilePhoto;
      if(!photo || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo))return;
      try{
        const binary=atob(photo.slice("data:image/jpeg;base64,".length));
        const bytes=new Uint8Array(binary.length);
        for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
        void showFullscreenPreview(new File([bytes],"Sales Executive Profile.jpg",{type:"image/jpeg"}));
      }catch(error){void workspaceDialog("Unable to open profile photo.",{title:"Photo preview"});}
    };
  }
  function applyEmployeeUiPermissions(user) {
    document.body.classList.toggle("ndc-limited-workspace",user?.workspace?.limited===true);
    if(!document.getElementById("ndcLimitedWorkspaceStyles")){
      const style=document.createElement("style");style.id="ndcLimitedWorkspaceStyles";
      style.textContent='body.ndc-limited-workspace :is([data-sale-nav],#desktopInventoryTab,#desktopReportsTab,#apkInventoryTab,#apkReportsTab,#settingsToggle,.ndc-customer-accessories,.inv-accessories,[data-sale-docket-field]){display:none!important}';document.head.append(style);
    }
    const rights=user?.isSubUser?user.permissions:null;
    const keys=["createCustomers","editCustomers","uploadDocuments","deleteDocuments","exportExcel","printDocuments","grnManagement"];
    const deniedGrn=user?.isSubUser===true && user.permissions?.grnManagement!==true;
    for(const key of keys)document.body.classList.toggle("ndc-deny-"+key,key==="grnManagement"?deniedGrn:rights?.[key]===false);
    if(!document.getElementById("ndcEmployeePermissionStyles")){
      const style=document.createElement("style");style.id="ndcEmployeePermissionStyles";
      style.textContent=`
        body.ndc-deny-createCustomers #newCustomer,
        body.ndc-deny-editCustomers [data-employee-action="editCustomers"],
        body.ndc-deny-uploadDocuments [data-employee-action="uploadDocuments"],
        body.ndc-deny-uploadDocuments .bulk-upload,
        body.ndc-deny-uploadDocuments #customerView .save-bar,
        body.ndc-deny-uploadDocuments #customerView .native-capture-group,
        body.ndc-deny-uploadDocuments #customerView .subcat,
        body.ndc-deny-uploadDocuments #ndcSmartScanCustomerHost,
        body.ndc-deny-deleteDocuments #customerView .doc-delete-action,
        body.ndc-deny-exportExcel #exportCustomerExcel,
        body.ndc-deny-grnManagement #ndcInventoryView .inv-grn-panel,
        body.ndc-deny-printDocuments .ndc-vehicle-print-actions-short,
        body.ndc-deny-printDocuments .ndc-vehicle-print-dialog [data-vp-print],
        body.ndc-deny-editCustomers .ndc-vehicle-print-dialog [data-vp-edit]{display:none!important}
      `;document.head.append(style);
    }
  }
  function updateMainIdPolicyNotice(user) {
    const notice = $("ndcMainIdNotice");
    if (!notice) return;
    // The account type comes from the authenticated server profile, never the typed login name.
    // Main accounts may omit isSubUser; only authenticated Sub IDs should be excluded.
    notice.hidden = !user || user.workspace?.limited===true || user.isSubUser === true || apkTab !== "home";
  }
  function apkSetProfile(user) {
    applyEmployeeUiPermissions(user);
    if(!apkShell)return;
    apkInit();apkProfile=user||null;
    updateMainIdPolicyNotice(user);
    const addFinancier=document.getElementById("addFinancierName");if(addFinancier)addFinancier.hidden=!user||user.isSubUser===true;
    const u=apkProfile||{};
    $("apkName").textContent=u.name||u.username||"—";
    const photo=typeof u.profilePhoto==="string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(u.profilePhoto)?u.profilePhoto:null;
    $("apkPhotoOpen").disabled=!photo;
    $("apkPhoto").hidden=!photo;
    $("apkPhotoFallback").hidden=!!photo;
    if(photo) $("apkPhoto").src=photo; else $("apkPhoto").removeAttribute("src");
    $("apkRole").textContent=u.isSubUser?(u.profession||"Sub-user")+" (Sub ID)":"Cloud account";
    $("apkMobile").textContent=u.isSubUser?(u.mobileNumber||"Unavailable"):"Not applicable";
    $("apkProfession").textContent=u.isSubUser?(u.profession||"Unavailable"):"Not applicable";
    for(const [id,key] of [["apkEmployeeId","employeeId"],["apkBranch","branch"],["apkEmail","email"],["apkManager","reportingManager"]])
      $(id).textContent=u.isSubUser?(u[key]||"Not provided"):"Not applicable";
    const formatDate=value=>value?new Date(value+"T12:00:00+05:30").toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"numeric"}):"Not provided";
    $("apkJoining").textContent=formatDate(u.joiningDate);
    $("apkExpiry").textContent=formatDate(u.accountExpiresAt);
    $("apkLastLogin").textContent=u.lastLoginAt?new Date(u.lastLoginAt).toLocaleString("en-IN"):"—";
    $("apkEmployeeSection").hidden=!u.isSubUser;
    $("apkEmployeeStats").hidden=!u.isSubUser || apkTab!=="home";
    $("apkStats").hidden=u.isSubUser || apkTab!=="home";
    const labels={createCustomers:"Create customers",editCustomers:"Edit customer details",uploadDocuments:"Upload documents",deleteDocuments:"Delete documents",exportExcel:"Export Excel",printDocuments:"Print invoice / delivery challan",grnManagement:"GRN MANAGEMENT",cancelSale:"Cancel Sale",deleteVehicles:"Delete vehicles"};
    $("apkRights").replaceChildren(...Object.entries(labels).map(([key,label])=>{
      const denied=["grnManagement","cancelSale","deleteVehicles","accountsManagement"].includes(key) ? (u.isSubUser===true && u.permissions?.[key]!==true) : u.permissions?.[key]===false;
      const row=document.createElement("div");row.className="apk-right-row";if(denied)row.dataset.denied="";
      const icon=document.createElement("span");icon.className="apk-right-icon";icon.setAttribute("aria-hidden","true");icon.textContent=denied?"🔒":"✓";
      const name=document.createElement("span");name.textContent=label;
      const state=document.createElement("span");state.className="apk-right-state";state.textContent=denied?"Restricted":"Allowed";
      row.append(icon,name,state);return row;
    }));
    document.body.classList.toggle("apk-no-create",u.isSubUser&&u.permissions?.createCustomers===false);
    document.body.classList.toggle("apk-no-export",u.isSubUser&&u.permissions?.exportExcel===false);
    document.body.classList.toggle("apk-no-delete",u.isSubUser&&u.permissions?.deleteDocuments===false);
    $("apkDealer").textContent=u.dealershipName||(!u.isSubUser?u.name:null)||"Unavailable";
    $("apkUserId").textContent=u.username||"—";
    $("apkCreated").textContent=u.subUserCreatedAt?new Date(u.subUserCreatedAt).toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"numeric"}):"Unavailable";
    $("apkCloudLimit").textContent=u.cloudRecordLimit??"—";
  }
  let apkActivitySequence = 0;
  async function apkRefreshEmployeeActivity() {
    if(!apkShell||!apkProfile?.isSubUser||!token)return;
    const sequence=++apkActivitySequence;
    const accountId=String(apkProfile.id||apkProfile.username||"");
    const sessionToken=token;
    const fields=[["apkMyCustomers","customersCreated"],["apkMyToday","customersToday"],["apkMyDocuments","savedDocumentsLastModified"],["apkMyCompleted","completedCases"],["apkMyDevices","activeDevices"]];
    const current=()=>sequence===apkActivitySequence && token===sessionToken && apkProfile?.isSubUser && String(apkProfile.id||apkProfile.username||"")===accountId;
    try{
      const data=await request("/api/upload-portal/my-activity",{cache:"no-store"});
      if(!current())return;
      if(!data||typeof data!=="object"||fields.some(([,key])=>!Number.isFinite(Number(data[key]))))throw new Error("The activity response is incomplete.");
      for(const [id,key] of fields)$(id).textContent=Number(data[key]).toLocaleString("en-IN");
      const errorHost=$("apkActivityError");
      if(errorHost){errorHost.hidden=true;errorHost.replaceChildren();}
    }catch(error){
      if(!current())return;
      const errorHost=$("apkActivityError");
      if(errorHost){
        errorHost.replaceChildren();
        const message=document.createElement("span");
        message.textContent="Unable to load activity: "+(error?.message||"Connection error.");
        const retry=document.createElement("button");retry.type="button";retry.textContent="Retry";retry.onclick=()=>void apkRefreshEmployeeActivity();
        errorHost.append(message,retry);errorHost.hidden=false;
      }
    }
  }
  let apkStatsSequence = 0;
  async function apkRefreshStatistics() {
    if (!apkShell || apkProfile?.isSubUser) return;
    const sequence = ++apkStatsSequence;
    try {
      const data = await request("/api/upload-portal/statistics");
      if (sequence !== apkStatsSequence || $("appView").hidden) return;
      $("apkCustomerCount").textContent = Number(data.totalCustomers).toLocaleString("en-IN");
      $("apkDocumentCount").textContent = Number(data.savedDocuments).toLocaleString("en-IN");
    } catch (_) {
      if (sequence !== apkStatsSequence) return;
      $("apkCustomerCount").textContent = "—";
      $("apkDocumentCount").textContent = "—";
    }
  }
  function apkSelect(tab) {
    if(!apkShell)return;
    apkInit();apkTab=tab;
    $("apkAccount").hidden=tab!=="account";
    $("apkGeneralContent").hidden=tab!=="general";
    $("apkStats").hidden=tab!=="home" || !!apkProfile?.isSubUser;
    $("apkEmployeeStats").hidden=tab!=="home" || !apkProfile?.isSubUser;
    refreshOfflineQueue();
    updateMainIdPolicyNotice(apkProfile);
    $("apkHomeTab").setAttribute("aria-current",tab==="home"?"page":"false");
    $("apkAccountTab").setAttribute("aria-current",tab==="account"||tab==="settings"||tab==="general"?"page":"false");
    $("apkInventoryTab").setAttribute("aria-current",tab==="inventory"?"page":"false");
    $("apkReportsTab").setAttribute("aria-current",tab==="reports"?"page":"false");
  }
  let navSequence = 0;
  function animateApkView() {
    if (!apkShell || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const view = $("appView");
    if (!view?.animate) return;
    view.getAnimations().filter(a => a.id === "ndc-nav").forEach(a => a.cancel());
    const animation = view.animate([{opacity:.65,transform:"translateY(5px)"},{opacity:1,transform:"translateY(0)"}],{duration:200,easing:"cubic-bezier(.2,.7,.2,1)"});
    animation.id = "ndc-nav";
  }
  const brandHome = document.querySelector("header.topbar .brand");
  if (brandHome) {
    brandHome.setAttribute("role","button"); brandHome.tabIndex = 0;
    brandHome.setAttribute("aria-label","DealerSphere Home");
    const goHome = () => { if (!$("appView").hidden) { showWorkspace(); window.scrollTo(0,0); } };
    brandHome.addEventListener("click",goHome);
    brandHome.addEventListener("keydown",event=>{if(["Enter"," "].includes(event.key)){event.preventDefault();goHome();}});
  }
  async function showInventory(mode="inventory") {
    if(apkProfile?.workspace?.limited)return workspaceDialog("Inventory and reports require DealerSphere ERP.");
    const sequence = ++navSequence;
    $("apkInventoryTab")?.removeAttribute("aria-busy"); $("apkReportsTab")?.removeAttribute("aria-busy");
    const tab = $(mode==="reports"?"apkReportsTab":"apkInventoryTab");
    if (apkShell) tab?.setAttribute("aria-busy","true");
    try { if (!(await ensureActiveSession()) || sequence !== navSequence) return; }
    finally { if (sequence === navSequence) tab?.removeAttribute("aria-busy"); }
    try {
      if (!window.NdcInventory?.create) throw new Error("Inventory workspace unavailable. Refresh the application.");
      if (!inventoryWorkspace) inventoryWorkspace = window.NdcInventory.create({ request, canManageGrn: () => !apkProfile?.isSubUser || apkProfile.permissions?.grnManagement === true });
      apkInit();
      $("settingsView").hidden = true;
      $("customerResults").closest(".search-card").hidden = true;
      $("appView").querySelector(".intro").hidden = true;
      $("appView").querySelector(".workspace-start-card").hidden = true;
      $("customerView").hidden = true;
      if (apkShell) apkSelect(mode);
      else { apkTab = mode; if ($("apkAccount")) $("apkAccount").hidden = true; $("desktopInventoryTab")?.setAttribute("aria-current","page"); }
      $("settingsToggle").textContent = "Workspace";
      inventoryWorkspace.root.hidden = false;
      window.scrollTo(0,0);
      $("appView")?.getAnimations?.().filter(a=>a.id==="ndc-nav").forEach(a=>a.cancel());
      await inventoryWorkspace.show(mode);
    } catch (error) {
      if(sequence!==navSequence)return;
      if (inventoryWorkspace) inventoryWorkspace.toast(error.message);
      else void workspaceDialog(error.message, {title:"Inventory"});
    }
  }
  function apkShowAccount(){
    ++navSequence; $("apkInventoryTab")?.removeAttribute("aria-busy"); $("apkReportsTab")?.removeAttribute("aria-busy");
    inventoryWorkspace?.hide(); $("desktopInventoryTab")?.removeAttribute("aria-current");
    if(!apkShell)return;
    $("settingsView").hidden=true;
    $("customerResults").closest(".search-card").hidden=true;
    $("appView").querySelector(".intro").hidden=true;
    $("appView").querySelector(".workspace-start-card").hidden=true;
    $("customerView").hidden=true;
    apkSelect("account");window.scrollTo(0,0);void loadAppUpdates();void apkRefreshEmployeeActivity();
  }

  function setWelcomeBack(username) {
    const welcome = $("welcomeBack");
    if (!welcome) return;
    const accountName = typeof username === "string" ? username.trim() : "";
    welcome.textContent = accountName ? "Welcome back, " + accountName : "Welcome back";
    welcome.hidden = false;
  }
  function showLogin() { ++navSequence; $("apkInventoryTab")?.removeAttribute("aria-busy"); $("apkReportsTab")?.removeAttribute("aria-busy"); inventoryWorkspace?.root.remove(); inventoryWorkspace = null; if ($("desktopReportsTab")) $("desktopReportsTab").hidden=true; if ($("desktopInventoryTab")) $("desktopInventoryTab").hidden = true; $("desktopInventoryTab")?.removeAttribute("aria-current"); applyEmployeeUiPermissions(null); if(apkShell){apkInit();++apkStatsSequence;$("apkCustomerCount").textContent="—";$("apkDocumentCount").textContent="—";$("apkBottomNav").hidden=true;apkProfile=null;++apkActivitySequence;updateMainIdPolicyNotice(null);apkSelect("home");} clearDealerLogo(); dismissUpdateToast(); updateHomeChecked=false; updateToastVersion=""; $("loginView").hidden = false; $("appView").hidden = true; $("logout").hidden = true; $("settingsToggle").hidden = true; $("welcomeBack").hidden = true; }
  function showApp() { if ($("desktopReportsTab")) $("desktopReportsTab").hidden=false; if ($("desktopInventoryTab")) $("desktopInventoryTab").hidden = false; const enteringWorkspace = $("appView").hidden; if(apkShell){apkInit();$("apkBottomNav").hidden=false;refreshOfflineQueue();} $("loginView").hidden = true; $("appView").hidden = false; $("logout").hidden = false; $("settingsToggle").hidden = false; if ($("welcomeBack").hidden) setWelcomeBack(""); if(apkShell && enteringWorkspace) showWorkspace(); checkHomeUpdate(); }
  let configuredManufacturer = "";
  const branchSelect=document.createElement("select");branchSelect.id="customerBranchId";const branchLabel=document.createElement("label");branchLabel.textContent="Branch";branchLabel.append(branchSelect);branchSelect.add(new Option("HO",""));branchLabel.className="customer-field full";branchLabel.htmlFor="customerBranchId";$("ndcSmartScanCustomerHost").after(branchLabel);
  const customerAccessories=window.NdcAccessories?.customerPicker({request,branchSelect,host:$("customerForm")});
  if(customerAccessories)customerAccessories.root.hidden=true;
  async function loadSettings() {
    const settingsToken = token;
    const data = await request("/api/upload-portal/settings", { cache: "no-store" });
    if (token !== settingsToken) return;
    const priorBranch=branchSelect.value;branchSelect.replaceChildren();for(const b of (data.branches||[]).sort((a,b)=>Number(b.name.toUpperCase()==="HO")-Number(a.name.toUpperCase()==="HO"))){const opt=new Option(b.name,b.id);opt.defaultSelected=b.name.toUpperCase()==="HO";branchSelect.add(opt);}if(!branchSelect.options.length)branchSelect.add(new Option("HO",""));if([...branchSelect.options].some(o=>o.value===priorBranch))branchSelect.value=priorBranch;
    configuredManufacturer = data.manufacturer || ""; if ($("manufacturer")) { $("manufacturer").readOnly = !apkProfile?.workspace?.limited; $("manufacturer").value = configuredManufacturer; }
    autoForm20AsInspection = data.autoForm20AsInspection === true;
    defaultCustomerPurpose = data.defaultCustomerPurpose === "document-upload" ? "document-upload" : "tr-and-documents-upload";
    smartScanEnabled = data.smartScanEnabled === true;
    customerOCREnabled = data.customerOCREnabled === true;
    void syncNdcSmartScanCustomer();
    restoreSettingsControls();
    status($("settingsStatus"), "");
  }
  function showWorkspace() {
    ++navSequence; $("apkInventoryTab")?.removeAttribute("aria-busy"); $("apkReportsTab")?.removeAttribute("aria-busy");
    inventoryWorkspace?.hide(); $("desktopInventoryTab")?.removeAttribute("aria-current");
    if(apkShell){apkSelect("home");$("appView").querySelector(".workspace-start-card").hidden=false;if(apkProfile?.isSubUser)void apkRefreshEmployeeActivity();else void apkRefreshStatistics();}
    $("settingsView").hidden = true;
    $("customerResults").closest(".search-card").hidden = false;
    $("appView").querySelector(".intro").hidden = false;
    if (currentCustomer) $("customerView").hidden = false;
    $("settingsToggle").textContent = "Settings";
  }
  let updateToastTimer=null, updateHomeChecked=false, updateToastVersion="";
  function dismissUpdateToast(){clearTimeout(updateToastTimer);$("ndcUpdateToast")?.remove();}
  function showUpdateToast(version,download){
    if($("appView").hidden||!$("settingsView").hidden||updateToastVersion===version)return;
    updateToastVersion=version;dismissUpdateToast();
    const toast=document.createElement("div");toast.id="ndcUpdateToast";toast.setAttribute("role","status");
    toast.style.cssText="position:fixed;top:calc(env(safe-area-inset-top, 0px) + 12px);left:12px;right:12px;max-width:480px;margin:auto;z-index:10000;background:#191811;color:#f5e6b3;border:1px solid #d4af37;border-radius:12px;padding:12px;box-shadow:0 6px 24px #0009;display:flex;align-items:center;gap:12px";
    const copy=document.createElement("div");copy.style.flex="1";const title=document.createElement("strong");title.textContent="Update available";const detail=document.createElement("div");detail.textContent="DealerSphere v"+version;copy.append(title,detail);
    const button=document.createElement("button");button.type="button";button.className="primary";button.textContent="Update";button.onclick=()=>{dismissUpdateToast();download();};
    toast.append(copy,button);document.body.append(toast);playFeedbackTone("alert");updateToastTimer=setTimeout(dismissUpdateToast,5000);
  }
  function checkHomeUpdate(){if(updateHomeChecked||typeof window.NdcDownload?.installedVersion!=="function")return;updateHomeChecked=true;void loadAppUpdates(true);}
  async function loadAppUpdates(homeCheck=false) {
    const host=apkShell?$("apkUpdateHost"):$("settingsView");
    let panel=$("ndcAppUpdates");
    if(!panel){panel=document.createElement("section");panel.id="ndcAppUpdates";panel.style.cssText="margin-top:20px;padding:16px;border:1px solid "+(apkShell?"#343539":"#a78b42")+";border-radius:12px;display:grid;gap:10px";host.append(panel);}
    if(apkShell && panel.parentElement!==host)host.append(panel);
    panel.replaceChildren();
    const heading=document.createElement("h3");heading.textContent="App Updates";
    const installed=document.createElement("div"),latest=document.createElement("div"),message=document.createElement("p");
    const action=document.createElement("button");action.type="button";action.className="primary";action.disabled=true;action.textContent="Checking for updates…";
    let version="";try{version=window.NdcDownload?.installedVersion?.()||"";}catch(_){}
    installed.textContent="Installed version: "+(version?"v"+version:window.NdcDownload?"Unavailable (older APK)":"Not detectable in browser");
    latest.textContent="Latest version: Checking…";panel.append(heading,installed,latest,action,message);
    try{
      const response=await fetch("https://api.github.com/repos/minatonamikaze1763/NDCADVVAHAN/releases/latest",{cache:"no-store",headers:{Accept:"application/vnd.github+json"}});
      if(!response.ok)throw Error("Release check unavailable");
      const release=await response.json();
      const match=/^ndc-cloud-v(\d+\.\d+\.\d+)-\d+$/.exec(release.tag_name||"");
      const asset=release.assets?.find(a=>a.name==="NDC-Cloud.apk");
      if(!match||release.prerelease||release.draft||!asset||!asset.browser_download_url.startsWith("https://github.com/minatonamikaze1763/NDCADVVAHAN/releases/download/"))throw Error("Stable APK unavailable");
      const newest=match[1];latest.textContent="Latest version: v"+newest;
      const compare=(a,b)=>{const x=a.split(".").map(Number),y=b.split(".").map(Number);for(let i=0;i<3;i++){if(x[i]!==y[i])return x[i]-y[i];}return 0;};
      if(version&&compare(version,newest)>=0){action.textContent="Up to date";message.textContent="You already have the latest available version.";return;}
      action.disabled=false;action.textContent=(window.NdcDownload?"Update to v":"Download v")+newest;
      panel.querySelectorAll("[data-ndc-update-progress]").forEach(el=>el.remove());
      const progress=document.createElement("progress");progress.dataset.ndcUpdateProgress="1";progress.max=100;progress.hidden=true;progress.style.cssText="width:100%;height:12px;accent-color:#d7b64f";action.before(progress);
      const native=window.NdcDownload;
      let waitingUntil=0,timer;
      const fail=msg=>{clearTimeout(timer);waitingUntil=0;progress.hidden=true;action.disabled=false;action.textContent="Retry download";message.textContent=msg;action.onclick=start;};
      function render(){
        clearTimeout(timer);
        if(!progress.isConnected)return;
        let state;
        try{state=JSON.parse(native.updateState());}catch(e){if(waitingUntil)fail("Cannot read native updater status. Please retry.");return;}
        if(state.version!==newest){
          if(waitingUntil&&Date.now()<waitingUntil){timer=setTimeout(render,350);return;}
          if(waitingUntil)fail("Native downloader did not accept the update. Please retry.");
          return;
        }
        if(state.status==="downloading"){waitingUntil=0;progress.hidden=false;action.disabled=true;action.textContent="Downloading update…";if(state.total>0){progress.value=Math.min(100,100*state.done/state.total);message.textContent=Math.floor(progress.value)+"% · "+(state.done/1048576).toFixed(1)+" MB downloaded";}else{progress.removeAttribute("value");message.textContent=(state.done/1048576).toFixed(1)+" MB downloaded";}timer=setTimeout(render,350);}
        else if(state.status==="ready"){waitingUntil=0;progress.hidden=false;progress.value=100;action.disabled=false;action.textContent="↻ Sync / Install update";message.textContent="Download verified. Tap Sync to open Android installer. If prompted, allow installs from DealerSphere, then return and tap Sync again.";action.onclick=()=>{try{native.installUpdate();}catch(e){message.textContent="Could not open Android installer: "+e.message;}};}
        else if(state.status==="error"){fail(state.error||"Download failed. Please retry.");}
        else if(waitingUntil&&Date.now()<waitingUntil)timer=setTimeout(render,350);
        else if(waitingUntil)fail("Native downloader did not start. Please retry.");
      }
      function start(){
        if(typeof native?.updateState!=="function"||typeof native?.downloadUpdate!=="function"){message.textContent="Native updater unavailable in this installed APK. Install the latest signed APK manually once.";return;}
        waitingUntil=Date.now()+12000;progress.hidden=false;progress.removeAttribute("value");action.disabled=true;action.textContent="Starting download…";message.textContent="Connecting to update server…";
        try{native.downloadUpdate(asset.browser_download_url,newest);render();}catch(e){fail("Unable to start download: "+e.message);}
      }
      action.onclick=start;
      if(typeof native?.updateState==="function")render();
      if(homeCheck&&version&&compare(version,newest)<0)showUpdateToast(newest,()=>apkShowAccount());

    }catch(error){latest.textContent="Latest version: Unavailable";action.textContent="Retry update check";action.disabled=false;action.onclick=()=>void loadAppUpdates();message.textContent="Could not check the latest release. Please retry.";}
  }
  async function showSettings() {
    ++navSequence; $("apkInventoryTab")?.removeAttribute("aria-busy"); $("apkReportsTab")?.removeAttribute("aria-busy");
    inventoryWorkspace?.hide(); $("desktopInventoryTab")?.removeAttribute("aria-current");
    if(apkShell){apkSelect("settings");$("appView").querySelector(".workspace-start-card").hidden=true;$("backToWorkspace").textContent="Back to account";}
    if(!apkShell) void loadAppUpdates();
    $("settingsView").hidden = false;
    $("customerResults").closest(".search-card").hidden = true;
    $("customerView").hidden = true;
    $("appView").querySelector(".intro").hidden = true;
    $("settingsToggle").textContent = "Workspace";
    try { await loadSettings(); status($("settingsStatus"), ""); }
    catch (error) { status($("settingsStatus"), error.message, "error"); }
  }
  $("settingsToggle").addEventListener("click", async () => {
    if (!(await ensureActiveSession())) return;
    if ($("settingsView").hidden) await showSettings(); else showWorkspace();
  });
  $("backToWorkspace").addEventListener("click", async () => {
    if (await ensureActiveSession()) { if(apkShell)apkShowAccount();else showWorkspace(); }
  });
  const settingsChanges = () => {
    const changes = {};
    const autoCopy = $("autoForm20AsInspection").checked;
    const purpose = $("defaultCustomerPurpose").value;
    if (autoCopy !== autoForm20AsInspection) changes.autoForm20AsInspection = autoCopy;
    if (purpose !== defaultCustomerPurpose) changes.defaultCustomerPurpose = purpose;
    return changes;
  };
  const updateSettingsSaveState = () => {
    $("saveRetention").disabled = Object.keys(settingsChanges()).length === 0;
  };
  const restoreSettingsControls = () => {
    $("autoForm20AsInspection").checked = autoForm20AsInspection;
    $("defaultCustomerPurpose").value = defaultCustomerPurpose;
    updateSettingsSaveState();
  };
  const settingsControls = [$("autoForm20AsInspection"), $("defaultCustomerPurpose")];
  for (const control of settingsControls) {
    control.addEventListener("change", () => {
      status($("settingsStatus"), "");
      updateSettingsSaveState();
    });
  }
  $("saveRetention").addEventListener("click", async () => {
    const button = $("saveRetention");
    if (button.disabled) return;
    button.disabled = true;
    settingsControls.forEach(control => { control.disabled = true; });
    try {
      if (!(await ensureActiveSession())) { restoreSettingsControls(); return; }
      const settingsToken = token;
      const changes = settingsChanges();
      const data = await request("/api/upload-portal/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes)
      });
      if (token !== settingsToken) return;
      if (data.defaultCustomerPurpose !== "document-upload" && data.defaultCustomerPurpose !== "tr-and-documents-upload") {
        throw new Error("Account settings are temporarily unavailable. Try again shortly.");
      }
      autoForm20AsInspection = data.autoForm20AsInspection === true;
      defaultCustomerPurpose = data.defaultCustomerPurpose;
      restoreSettingsControls();
      status($("settingsStatus"), "Settings saved", "success");
    } catch (error) {
      status($("settingsStatus"), error.message, "error");
    } finally {
      settingsControls.forEach(control => { control.disabled = false; });
      updateSettingsSaveState();
    }
  });
  function setSessionBarrier(active) {
    $("sessionBarrier").hidden = !active;
  }
  async function validate() {
    if (!token) return showLogin();
    if (sessionExpiry && Date.now() >= sessionExpiry) return expireSession();
    setSessionBarrier(true);
    try {
      const data = await request("/api/cloud/auth/me");
      if (!hasCloudSubscription(data.user)) return rejectCloudSubscription();
      applyDocumentRetentionPermission(data.user); void syncDealerLogo(data.user); apkSetProfile(data.user);
      if (!saveSessionExpiry(data.sessionExpiresAt)) return expireSession();
      resumeNativeOfflineSync();
      showApp();
      setSessionBarrier(false);
      await Promise.all([
        searchCustomers(""),
        loadSettings().catch(error => status($("settingsStatus"), error.message, "error"))
      ]);
    } catch (error) {
      if (error.code === "CLOUD_SUBSCRIPTION_REQUIRED") return rejectCloudSubscription();
      if (!token || (sessionExpiry && Date.now() >= sessionExpiry)) return showLogin();
      showApp();
      setSessionBarrier(false);
      status($("searchStatus"), "Could not verify your saved session because the server is unreachable. Check your connection and reload.", "error");
    } finally {
      setSessionBarrier(false);
    }
  }
  const rememberedAccountsKey = "ndcUploadPortalRememberedAccounts";
  function getRememberedAccounts() {
    try {
      const stored = JSON.parse(localStorage.getItem(rememberedAccountsKey) || "[]");
      if (!Array.isArray(stored)) return [];
      return [...new Set(stored.filter(name => typeof name === "string").map(name => name.trim()).filter(Boolean))].slice(0, 10);
    } catch { return []; }
  }
  function refreshRememberedAccounts(selectedName = "") {
    const select = $("savedAccounts");
    const accounts = getRememberedAccounts();
    select.replaceChildren(new Option("Choose a saved account", ""));
    accounts.forEach(name => select.add(new Option(name, name)));
    $("savedAccountsField").hidden = accounts.length === 0;
    select.value = accounts.find(name => name.toLowerCase() === selectedName.toLowerCase()) || "";
  }
  function syncRememberAccountChoice() {
    const username = $("username").value.trim().toLowerCase();
    $("rememberAccount").checked = Boolean(username) && getRememberedAccounts().some(name => name.toLowerCase() === username);
  }
  function saveRememberedAccount(username) {
    const normalized = username.trim();
    let accounts = getRememberedAccounts().filter(name => name.toLowerCase() !== normalized.toLowerCase());
    if ($("rememberAccount").checked) accounts.unshift(normalized);
    localStorage.setItem(rememberedAccountsKey, JSON.stringify(accounts.slice(0, 10)));
    refreshRememberedAccounts($("rememberAccount").checked ? normalized : "");
  }
  refreshRememberedAccounts();
  $("savedAccounts").addEventListener("change", () => {
    const account = $("savedAccounts").value;
    if (account) {
      $("username").value = account;
      $("rememberAccount").checked = true;
    }
  });
  $("username").addEventListener("input", syncRememberAccountChoice);
  $("togglePassword").addEventListener("click", () => {
    const password = $("password");
    const showing = password.type === "password";
    password.type = showing ? "text" : "password";
    const label = showing ? "Hide password" : "Show password";
    const button = $("togglePassword");
    button.setAttribute("aria-label", label);
    button.title = label;
    button.setAttribute("aria-pressed", String(showing));
    button.innerHTML = showing
      ? '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m3 3 18 18"/><path d="M10.6 5.1A10.9 10.9 0 0 1 12 5c6.4 0 10 7 10 7a15.7 15.7 0 0 1-3 3.8"/><path d="M6.2 6.2C3.5 8 2 12 2 12s3.6 7 10 7a10.8 10.8 0 0 0 4-.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  });
  $("loginForm").addEventListener("submit", async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button[type=submit]"); button.disabled = true;
    status($("loginStatus"), "Signing in…");
    const username = $("username").value.trim();
    try {
      await withLoadingBarrier("Signing in", "Please wait while we sign in to your DealerSphere.", async () => {
        const data = await request("/api/cloud/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password: $("password").value, deviceId: sessionDevice, platform: window.NdcDownload ? "apk" : "website" }) });
        token = data.token;
        if (!hasCloudSubscription(data.user)) {
          await rejectCloudSubscription();
          button.disabled = false;
          return;
        }
        applyDocumentRetentionPermission(data.user); void syncDealerLogo(data.user); apkSetProfile(data.user);
        localStorage.setItem(tokenKey, token);
        sessionStorage.removeItem(tokenKey);
        if (!saveSessionExpiry(data.expiresAt)) throw new Error("The server did not return a valid 24-hour session expiry.");
         resumeNativeOfflineSync();
        saveRememberedAccount(username);
        setWelcomeBack(data.user?.username || username); $("password").value = ""; showApp();
        await Promise.all([
          searchCustomers(""),
          loadSettings().catch(error => status($("settingsStatus"), error.message, "error"))
        ]);
        status($("loginStatus"), "Signed in. Your session is valid for up to 24 hours.", "success");
      });
    } catch (error) { status($("loginStatus"), error.message, "error"); }
    finally { button.disabled = false; }
  });
  $("settingsView").hidden = true;
  function workspaceDialog(message,{title="Notice",confirmLabel="OK",cancelLabel="",danger=false}={}){
    return new Promise(resolve=>{
      const dialog=document.createElement("dialog");dialog.className="dialog logout-dialog ndc-workspace-message";dialog.setAttribute("aria-label",title);
      const content=document.createElement("div");content.className="logout-content";
      const eyebrow=document.createElement("p");eyebrow.className="eyebrow";eyebrow.textContent="DealerSphere";
      const heading=document.createElement("h2");heading.textContent=title;
      const copy=document.createElement("p");copy.textContent=String(message);
      const actions=document.createElement("div");actions.className="logout-actions";
      let accepted=false;
      const button=(label,cls,yes)=>{const b=document.createElement("button");b.type="button";b.className=cls;b.textContent=label;b.onclick=()=>{accepted=yes;dialog.close();};actions.append(b);return b;};
      const cancel=cancelLabel?button(cancelLabel,"secondary",false):null;
      const ok=button(confirmLabel,danger?"danger":"primary",true);
      dialog.addEventListener("cancel",e=>{e.preventDefault();dialog.close();});
      dialog.addEventListener("click",e=>{if(e.target===dialog)dialog.close();});
      dialog.addEventListener("close",()=>{dialog.remove();resolve(accepted);},{once:true});
      content.append(eyebrow,heading,copy,actions);dialog.append(content);document.body.append(dialog);dialog.showModal();playFeedbackTone("alert");(cancel||ok).focus();
    });
  }
  window.ndcWorkspaceDialog=workspaceDialog;
  async function closeLogoutDialog() {
    const dialog = $("logoutDialog");
    if (!dialog.open) return;
    dialog.classList.add("is-closing");
    await new Promise(resolve => setTimeout(resolve, 180));
    dialog.close();
    dialog.classList.remove("is-closing");
  }
  $("logout").addEventListener("click", () => {
    if (logoutInProgress || $("logoutDialog").open) return;
    $("logoutLoading").hidden = true;
    $("logoutMessage").hidden = false;
    $("cancelLogout").disabled = false;
    $("confirmLogout").disabled = false;
    $("logoutDialog").classList.remove("is-closing");
    $("logoutDialog").showModal();
  });
  $("cancelLogout").addEventListener("click", () => { void closeLogoutDialog(); });
  $("logoutDialog").addEventListener("cancel", event => {
    event.preventDefault();
    if (!logoutInProgress) void closeLogoutDialog();
  });
  $("logoutDialog").addEventListener("click", event => {
    if (event.target === $("logoutDialog") && !logoutInProgress) void closeLogoutDialog();
  });
  $("confirmLogout").addEventListener("click", async () => {
    if (logoutInProgress) return;
    logoutInProgress = true;
    $("cancelLogout").disabled = true;
    $("confirmLogout").disabled = true;
    $("logoutLoading").hidden = false;
    $("logoutMessage").hidden = true;

    const headers = new Headers();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    let logoutWarning = "";
    let logoutRequest;
    try {
      // Start server-side revocation immediately; do not wait for a UI animation or auth preflight.
      logoutRequest = fetch(API + "/api/cloud/auth/logout", { method: "POST", headers });
    } catch (error) {
      logoutWarning = "This device was signed out, but the server could not confirm session revocation. Reconnect and sign out again.";
    }
    if (apkShell && apkProfile) {
      try { window.NdcDownload?.suspendOfflineSync?.(String(apkProfile.id || apkProfile.username || ""), String(apkProfile.username || "")); } catch (_) {}
    }
    clearClientSession();
    try {
      const response = await logoutRequest;
      if (response && !response.ok && response.status !== 401 && response.status !== 403) {
        logoutWarning = "This device was signed out, but the server could not confirm session revocation. Reconnect and sign out again.";
      }
    } catch (error) {
      logoutWarning = "This device was signed out, but the server could not confirm session revocation. Reconnect and sign out again.";
    }

    currentCustomer = null;
    $("customerView").hidden = true;
    await closeLogoutDialog();
    const appView = $("appView");
    appView.classList.add("logout-fade-out");
    await new Promise(resolve => setTimeout(resolve, 200));
    showLogin();
    appView.classList.remove("logout-fade-out");
    if (logoutWarning) status($("loginStatus"), logoutWarning, "error");
    logoutInProgress = false;
  });
  // The names-only catalogue is refreshed on every customer form open. Do not expose account balances.
  let financierLoadSeq=0, savedFinancierName="";
  const financierStatus=document.createElement("span"),financierRetry=document.createElement("button");
  financierStatus.className="muted";financierStatus.setAttribute("role","status");financierRetry.type="button";financierRetry.className="secondary";financierRetry.textContent="Reload financiers";financierRetry.hidden=true;
  const addFinancierButton=document.createElement("button");
  addFinancierButton.type="button";addFinancierButton.id="addFinancierName";
  addFinancierButton.className="secondary";addFinancierButton.textContent="+ Add finance company";
  addFinancierButton.hidden=!apkProfile||apkProfile.isSubUser===true;
  addFinancierButton.style.cssText="margin-top:7px;min-height:36px;width:auto;max-width:100%;font-weight:650";
  $("financerField").append(financierStatus,financierRetry,addFinancierButton);
  addFinancierButton.onclick=async()=>{
    if(!apkProfile||apkProfile.isSubUser===true)return;
    const value=window.prompt("New finance company name (2–100 characters):");
    if(value===null)return;
    const name=value.trim().replace(/\s+/g," ");
    if(name.length<2||name.length>100){financierStatus.textContent="Enter a name between 2 and 100 characters.";return;}
    addFinancierButton.disabled=true;
    try{
      const saved=await request("/api/upload-portal/financiers",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name})});
      await loadFinancierOptions(saved.name,saved.name);
      financierStatus.textContent="Finance company added and available to linked VaultSphere workspaces after refresh.";
    }catch(error){financierStatus.textContent=error.message||"Unable to add finance company.";}
    finally{addFinancierButton.disabled=false;}
  };
  async function loadFinancierOptions(saved="",previous="") {
    const seq=++financierLoadSeq,session=token,select=$("financerName");savedFinancierName=saved;
    select.replaceChildren(new Option("Loading financiers…",""));financierStatus.textContent="Loading finance-company ledgers…";financierRetry.hidden=true;
    const retainSaved=()=>{if(saved&&!Array.from(select.options).some(o=>o.value===saved))select.add(new Option(saved+" (saved value)",saved));};
    try {
      const data=await request("/api/upload-portal/financiers",{cache:"no-store"});if(seq!==financierLoadSeq||!session||token!==session)return;
      if(!Array.isArray(data.financiers))throw Error("Invalid financier catalogue");
      addFinancierButton.hidden=!data.canManage||!apkProfile||apkProfile.isSubUser===true;
      select.replaceChildren(new Option("Select financer",""));for(const name of data.financiers)if(typeof name==="string"&&name)select.add(new Option(name,name));retainSaved();select.value=previous||saved;if(!select.value&&saved)select.value=saved;
      financierStatus.textContent=data.financiers.length?"":"No finance companies found. Ask your dealership administrator to add one here.";financierRetry.hidden=!!data.financiers.length;
    } catch {
      if(seq!==financierLoadSeq||token!==session)return;
      select.replaceChildren(new Option("Financiers unavailable — reload",""));retainSaved();select.value=saved;financierStatus.textContent="Unable to load finance-company ledgers. Reload to try again.";financierRetry.hidden=false;
    }
  }
  financierRetry.onclick=()=>void loadFinancierOptions(savedFinancierName,$("financerName").value);
  function syncFinancerField() {
    const financing = $("customerPurpose").value !== "document-upload" && $("paymentMode").value === "Finance";
    $("financerField").hidden = !financing;
    $("financerName").disabled = !financing;
    $("financerName").required = financing;
    if (!financing) $("financerName").value = "";
    for (const field of financeOnlyFields) {
      field.closest(".customer-field").hidden = !financing;
      field.disabled = !financing;
    }
  }
  function syncDistrictOptions(selectedCode = "", selectedMandal = "") {
    const selector = $("districtCode");
    const stateName = $("stateName").value;
    const districts = (window.NDC_TELANGANA_DISTRICT_MANDALS || [])
      .filter(item => item.stateName === stateName);
    selector.replaceChildren(new Option("Select district", ""));
    for (const item of districts) selector.add(new Option(item.district, item.districtCode));
    selector.disabled = districts.length === 0;
    selector.value = districts.some(item => item.districtCode === String(selectedCode)) ? String(selectedCode) : "";
    syncMandalOptions(selectedMandal);
  }
  function syncMandalOptions(selectedValue = "", legacyName = "") {
    const selector = $("talukaCode");
    const district = (window.NDC_TELANGANA_DISTRICT_MANDALS || []).find(item =>
      item.stateName === $("stateName").value && item.districtCode === $("districtCode").value);
    selector.replaceChildren(new Option(district ? "Select Mandal / taluka" : "Select district first", ""));
    const options = district?.mandals || [];
    for (const mandal of options) selector.add(new Option(mandal.name, mandal.value));
    selector.disabled = !district || options.length === 0;
    let wanted = String(selectedValue || "");
    if (!wanted && legacyName) {
      const matches = options.filter(item => item.name.trim().toLocaleLowerCase() === String(legacyName).trim().toLocaleLowerCase());
      if (matches.length === 1) wanted = matches[0].value;
    }
    selector.value = options.some(item => item.value === wanted) ? wanted : "";
  }
  function syncAddressFields() {
    const usePermanentAddress = $("addressFillType").value === "1";
    document.querySelectorAll("[data-address-manual-field]").forEach(label => {
      const input = label.querySelector("input");
      label.hidden = usePermanentAddress;
      if (input) { input.required = !usePermanentAddress; input.disabled = usePermanentAddress; }
    });
  }
  const financeFields = [...$("customerForm").querySelectorAll("[data-finance-field]")];
  const financeOnlyFields = [$("hypothecationStatus"), ...financeFields];
  let purposeFieldStates = null;
  function restorePurposeFieldStates() {
    if (!purposeFieldStates) return;
    purposeFieldStates.forEach((state, control) => {
      control.disabled = state.disabled;
      control.required = state.required;
    });
    purposeFieldStates = null;
  }
  function syncCustomerPurpose() {
    void syncNdcSmartScanCustomer();
    const documentOnly = $("customerPurpose").value === "document-upload";
    if(customerAccessories){const show=!editingCustomerId&&!documentOnly;if(!show&&!customerAccessories.pending)customerAccessories.reset();customerAccessories.root.hidden=!show&&!customerAccessories.pending;}
    const exShowroomPrice = $("exShowroomPrice");
    const invoiceAmount = $("invoiceAmount");
    exShowroomPrice.setCustomValidity("");
    invoiceAmount.setCustomValidity("");
    const keepVisible = new Set(["customerName", "chassisNumber", "customerPurpose", "registrationNumber"]);
    const fields = [...$("customerForm").querySelectorAll(".customer-field")];
    const canUpgradePurpose = Boolean(editingCustomerId) && editingCustomerPurpose === "document-upload";
    $("customerPurpose").closest(".customer-field").hidden = Boolean(editingCustomerId) && !canUpgradePurpose;
    if (documentOnly) {
      if (!purposeFieldStates) purposeFieldStates = new Map();
      fields.forEach(label => {
        const controls = [...label.querySelectorAll("input, select, textarea")];
        if (controls.some(control => keepVisible.has(control.id))) return;
        label.hidden = true;
        controls.forEach(control => {
          if (!purposeFieldStates.has(control)) purposeFieldStates.set(control, { disabled: control.disabled, required: control.required });
          control.disabled = true;
          control.required = false;
        });
      });
      return;
    }
    fields.forEach(label => { label.hidden = false; });
    $("customerPurpose").closest(".customer-field").hidden = Boolean(editingCustomerId) && !canUpgradePurpose;
    restorePurposeFieldStates();
    exShowroomPrice.required = false;
    validateInvoiceAmount();
    syncFinancerField();
    syncAddressFields();
    syncDistrictOptions($("districtCode").value, $("talukaCode").value);
  }
  $("stateName").addEventListener("change", () => syncDistrictOptions());
  $("districtCode").addEventListener("change", () => syncMandalOptions());
  $("paymentMode").addEventListener("change", syncFinancerField);
  $("addressFillType").addEventListener("change", syncAddressFields);
  if (!$("registrationNumber")) {
    const field = document.createElement("label");
    field.className = "customer-field";
    field.innerHTML = '<span class="customer-field-heading"><span>Registration Number</span><span class="optional">Optional</span></span><input id="registrationNumber" maxlength="24" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Enter vehicle registration number">';
    $("customerForm").append(field);
  }
  $("customerPurpose").addEventListener("change", syncCustomerPurpose);
  // A five-digit VIN suffix retrieves only stock owned by the active dealership.
  const fuelTypeInput=$("fuelType");
  function updateVehicleTaxPreview(){
    const rate={petrol:18,ethanol:18,electric:5}[fuelTypeInput?.value];
    const preview=$("vehicleGstPreview");
    if(preview)preview.textContent=rate===undefined?"GST rate: select fuel type":"Configured vehicle GST rate: "+rate+"%";
  }
  fuelTypeInput?.addEventListener("change",updateVehicleTaxPreview);
  updateVehicleTaxPreview();
  const stockChassis = $("chassisNumber");
  let stockLookupPending = false;
  async function lookupStockSuffix(selectedVehicle = null) {
    const last5 = stockChassis.value.trim().toUpperCase();
    if (editingCustomerId || stockLookupPending || !/^[A-Z0-9]{5}$/.test(last5)) return;
    stockLookupPending = true;
    try {
      stockLookupFeedback.textContent = "Searching available stock…";
      const data = await request("/api/upload-portal/inventory/lookup?last5="+encodeURIComponent(last5),{cache:"no-store"});
      if(stockChassis.value.trim().toUpperCase()!==last5 || !$("customerDialog").open)return;
      if(data.truncated)throw Error("Too many matches. Enter the full chassis number.");
      if(!data.matches?.length)throw Error("No available vehicle matches "+last5+".");
      let vehicle=data.matches[0];
      if(data.matches.length>1){
        stockLookupFeedback.textContent="Select matching vehicle:";
        stockLookupChoices.replaceChildren();
        for(const match of data.matches){
          const button=document.createElement("button");button.type="button";button.className="secondary";button.textContent=match.chassisNumber+" · "+match.engineNumber;
          button.onclick=()=>{stockLookupChoices.replaceChildren();void lookupStockSuffix(match);};stockLookupChoices.append(button);
        }
        if(!selectedVehicle)return;
        vehicle=selectedVehicle;
      }
      if (!vehicle || stockChassis.value.trim().toUpperCase() !== last5 || !$("customerDialog").open) return;
      if (vehicle.engineNumber) $("engineNumber").value = vehicle.engineNumber;
      const values = vehicle.fields || {};
      // Resolve either stored option codes or human-readable CSV labels.
      const choose = (control, raw) => {
        if (!control || raw == null || String(raw).trim() === "") return false;
        if (control.tagName !== "SELECT") { control.value = String(raw); return true; }
        const wanted = String(raw).trim().toLowerCase();
        const option = [...control.options].find(o =>
          o.value.toLowerCase() === wanted || o.textContent.trim().toLowerCase() === wanted);
        if (!option) return false;
        control.value = option.value; return true;
      };
      // Changing the state/district first preserves the existing dependent mandal options.
      if (values.stateName) choose($("stateName"), values.stateName);
      if (values.stateName || values.districtCode || values.talukaCode || values.talukaName) {
        const districts = (window.NDC_TELANGANA_DISTRICT_MANDALS || []).filter(x => x.stateName === $("stateName").value);
        const district = districts.find(x => String(x.districtCode) === String(values.districtCode) || x.district.toLowerCase() === String(values.districtCode || "").toLowerCase());
        const code = district?.districtCode || values.districtCode || $("districtCode").value;
        const mandals = (district || districts.find(x => String(x.districtCode) === String(code)))?.mandals || [];
        const mandal = mandals.find(x => String(x.value) === String(values.talukaCode) ||
          x.name.toLowerCase() === String(values.talukaName || values.talukaCode || "").toLowerCase());
        syncDistrictOptions(code, mandal?.value || values.talukaCode || $("talukaCode").value);
      }
      if (choose($("addressFillType"), values.addressFillType)) syncAddressFields();
      if (choose($("paymentMode"), values.paymentMode)) syncFinancerField();
      for (const [key, raw] of Object.entries(values)) {
        if (["stateName","districtCode","talukaCode","talukaName","addressFillType","customerPurpose","paymentMode","invoiceNumber","invoiceDate"].includes(key)) continue;
        const control = $(key);
        if (!control || !control.closest("#customerForm") || raw === null || raw === undefined || String(raw).trim() === "") continue;
        const val = key === "aadhaarNumber" ? String(raw).replace(/\D/g,"").replace(/(.{4})(?=.)/g,"$1 ") : String(raw);
        if (key === "manufacturer" || !choose(control, val)) continue;
        control.dispatchEvent(new Event("input",{bubbles:true}));
      }
      updateVehicleTaxPreview();
      $("chassisNumber").value = vehicle.chassisNumber;
      stockLookupChoices.replaceChildren(); stockLookupFeedback.textContent = "Vehicle found. Stock details filled.";
    } catch (error) {
      stockLookupFeedback.textContent = error.message || "Inventory lookup unavailable.";
    } finally { stockLookupPending = false; }
  }
  stockChassis.addEventListener("keydown", event => {
    if (event.key === "Enter" && /^[A-Z0-9]{5}$/.test(stockChassis.value.trim().toUpperCase())) event.preventDefault();
  });
  const stockLookupButton = document.createElement("button");
  stockLookupButton.type = "button";
  stockLookupButton.className = "secondary";
  stockLookupButton.setAttribute("aria-label","Search available stock");
  stockLookupButton.title="Search available stock";
  stockLookupButton.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>';
  stockLookupButton.style.cssText="position:absolute;right:6px;top:50%;transform:translateY(-50%);width:44px;height:calc(100% - 12px);min-height:0;padding:0;margin:0;display:grid;place-items:center;color:#f2d477;background:#302817;border:1px solid #8b712f;border-radius:8px;cursor:pointer;touch-action:manipulation";
  stockLookupButton.onclick = () => {
    if (!/^[A-Z0-9]{5}$/.test(stockChassis.value.trim().toUpperCase())) {stockLookupFeedback.textContent="Enter the last 5 chassis characters to search.";return;}
    void lookupStockSuffix();
  };
  const stockLookupFeedback=document.createElement("div");stockLookupFeedback.setAttribute("role","status");stockLookupFeedback.style.cssText="font-size:12px;color:var(--gold2,#e5c65c);margin-top:4px";
  const stockLookupChoices=document.createElement("div");stockLookupChoices.style.cssText="display:grid;gap:6px";
  const stockLookupGroup=document.createElement("div");
  stockLookupGroup.style.cssText="position:relative;width:100%;min-width:0;box-sizing:border-box";
  stockChassis.before(stockLookupGroup);
  stockLookupGroup.append(stockChassis,stockLookupButton);
  stockChassis.style.boxSizing="border-box";stockChassis.style.width="100%";stockChassis.style.paddingRight="58px";
  stockLookupGroup.after(stockLookupFeedback,stockLookupChoices);
  stockChassis.addEventListener("input",()=>{stockLookupFeedback.textContent="";stockLookupChoices.replaceChildren();});
  $("customerDialog").addEventListener("close",()=>{stockLookupFeedback.textContent="";stockLookupChoices.replaceChildren();});

  function validateExShowroomPrice() {
    const field = $("exShowroomPrice");
    const value = field.value.trim();
    const valid = $("customerPurpose").value === "document-upload" || (value === "" && !field.validity.badInput) || (Number.isFinite(Number(value)) && Number(value) > 0);
    field.setCustomValidity(valid ? "" : "Enter a valid Ex-showroom price greater than zero.");
    return valid;
  }
  function validateInvoiceAmount() {
    const field = $("invoiceAmount");
    const value = field.value.trim();
    const valid = $("customerPurpose").value === "document-upload" || (value === "" && !field.validity.badInput) || (Number.isFinite(Number(value)) && Number(value) > 0);
    field.setCustomValidity(valid ? "" : "Enter a valid Invoice amount greater than zero.");
    return valid;
  }
  $("exShowroomPrice").addEventListener("input", validateExShowroomPrice);
  $("exShowroomPrice").addEventListener("invalid", () => {
    if ($("customerPurpose").value !== "document-upload") status($("createStatus"), "Enter a valid Ex-showroom price greater than zero.", "error");
  });
  $("invoiceAmount").addEventListener("input", validateInvoiceAmount);
  $("invoiceAmount").addEventListener("invalid", () => {
    if ($("customerPurpose").value !== "document-upload") status($("createStatus"), "Enter a valid Invoice amount greater than zero.", "error");
  });
  $("newCustomer").addEventListener("click", async () => {
    const button = $("newCustomer");
    button.disabled = true;
    try {
      await withLoadingBarrier("Loading customer creation form", "Please wait while the customer creation form loads.", async () => {
        if (!(await ensureActiveSession())) return;
        if (customerSmartScan?.pendingCustomerId) {
          status($("createStatus"), "Retry the pending customer document attachments before starting another customer.", "error");
          return;
        }
        const settingsToken = token;
        try { await loadSettings(); } catch (error) {
          status($("settingsStatus"), error.message, "error");
        }
        if (!token || token !== settingsToken) return;
        customerSmartScan?.reset();
        restorePurposeFieldStates();
        editingCustomerId = null;
        editingCustomerPurpose = null;
        customerAccessories?.reset();if(customerAccessories)customerAccessories.root.hidden=true;
        $("customerForm").reset(); if ($("manufacturer")) $("manufacturer").value = configuredManufacturer;
        $("customerPurpose").value = defaultCustomerPurpose;
        await loadFinancierOptions();
        if (!token || token !== settingsToken) return;
        syncFinancerField();
        syncAddressFields();
        syncDistrictOptions();
        syncCustomerPurpose();
        $("dialogEyebrow").textContent = "NEW CUSTOMER";
        $("dialogTitle").textContent = "Create customer";
        $("customerFormSubmit").textContent = "Create customer";
        status($("createStatus"), "");
        await syncNdcSmartScanCustomer();
        $("customerDialog").showModal();
      });
    } finally {
      button.disabled = false;
    }
  });
  $("closeDialog").addEventListener("click", () => { if(customerAccessories?.pending){status($("createStatus"),"Customer saved. Retry accessories or choose Continue without retrying accessories.","error");return;} if (customerSmartScan?.pendingCustomerId && !customerSmartScan.attachmentsComplete) { status($("createStatus"), "Finish retrying the saved customer's document attachments before closing.", "error"); return; } if (!customerSmartScan?.pendingCustomerId) customerSmartScan?.clear(); $("customerDialog").close(); });
  $("customerDialog").addEventListener("cancel", event => { if(customerAccessories?.pending){event.preventDefault();status($("createStatus"),"Customer saved. Retry accessories or choose Continue without retrying accessories.","error");return;} if (customerSmartScan?.pendingCustomerId && !customerSmartScan.attachmentsComplete) { event.preventDefault(); status($("createStatus"), "Finish retrying the saved customer's document attachments before closing.", "error"); } });
  $("customerDialog").addEventListener("close", () => { if (!customerSmartScan?.pendingCustomerId) customerSmartScan?.clear(); });
  $("keepEditing").addEventListener("click", () => {
    pendingCloseHost = null;
    $("discardChangesDialog").close();
  });
  $("discardChangesDialog").addEventListener("cancel", () => { pendingCloseHost = null; });
  $("discardAndClose").addEventListener("click", () => {
    const host = pendingCloseHost;
    pendingCloseHost = null;
    $("discardChangesDialog").close();
    if (host) closeCustomerEditor(host, true);
  });
  const formatAadhaar = value => (value.replace(/[^0-9]/g, "").slice(0, 12).match(/.{1,4}/g) || []).join(" ");
  $("aadhaarNumber").addEventListener("input", event => {
    const field = event.target;
    const digitsBefore = field.value.slice(0, field.selectionStart).replace(/[^0-9]/g, "").length;
    field.value = formatAadhaar(field.value);
    const cursor = Math.min(field.value.length, digitsBefore + Math.floor(Math.max(0, digitsBefore - 1) / 4));
    field.setSelectionRange(cursor, cursor);
  });
  $("customerForm").addEventListener("submit", async event => {
    event.preventDefault();
    const id = editingCustomerId;
    if (!validateExShowroomPrice()) {
      status($("createStatus"), "Enter a valid Ex-showroom price greater than zero.", "error");
      $("exShowroomPrice").focus();
      return;
    }
    if (!validateInvoiceAmount()) {
      status($("createStatus"), "Enter a valid Invoice amount greater than zero.", "error");
      $("invoiceAmount").focus();
      return;
    }
    if (!id && customerSmartScan?.hasFiles() && !customerSmartScan.isReviewComplete()) {
      status($("createStatus"), "Review the extracted details and select Review & Autofill before saving.", "error");
      $("ndcSmartScanCustomerHost").scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const chassisNumber = $("chassisNumber").value.trim();
    if (!id && !/^[A-Za-z0-9]{17}$/.test(chassisNumber)) {
      status($("createStatus"), "Enter a 17-character chassis number using letters and numbers only.", "error");
      $("chassisNumber").focus();
      return;
    }
    const button = $("customerFormSubmit");
    button.disabled = true;
    status($("createStatus"), id ? "Saving customer…" : "Creating customer…");
    const createCustomer = async () => {
    try {
      if (!id && customerSmartScan?.pendingCustomerId) { const pendingId = customerSmartScan.pendingCustomerId; if (!customerSmartScan.attachmentsComplete) { const retry = await customerSmartScan.retryAttachments(); if (!retry.success) { status($("createStatus"), "Customer exists. Retry the pending document attachments above; do not submit again.", "error"); return; } } customerSmartScan.clear(); $("customerDialog").close(); await openCustomer(pendingId); await searchCustomers($("search").value); if(apkShell&&apkProfile?.isSubUser)void apkRefreshEmployeeActivity(); return; }
      const customerPurpose = $("customerPurpose").value || "tr-and-documents-upload";
      const customerData = { branchId:branchSelect.value, chassisNumber: id ? $("chassisNumber").value : chassisNumber, customerName: $("customerName").value, registrationNumber: $("registrationNumber")?.value.trim().toUpperCase() || "" };
      if (!id) customerData.customerPurpose = customerPurpose;
      else if (editingCustomerPurpose === "document-upload" && customerPurpose === "tr-and-documents-upload") customerData.customerPurpose = customerPurpose;
      if (customerPurpose !== "document-upload") Object.assign(customerData, { careOfName: $("careOfName").value.trim().toUpperCase(), dateOfBirth: $("dateOfBirth").value, birthYear: $("birthYear").value, gender: $("gender").value, relationshipType: $("relationshipType").value, stateName: $("stateName").value, ownershipType: $("ownershipType").value, specialNumberSelection: $("specialNumberSelection").value, engineNumber: $("engineNumber").value, ownerCategory: $("ownerCategory").value, mobileNumber: $("mobileNumber").value, alternateMobileNumber: $("alternateMobileNumber").value, email: $("email").value.trim(), panNumber: $("panNumber").value.trim().toUpperCase(), aadhaarNumber: $("aadhaarNumber").value.replace(/[^0-9]/g, ""), addressFillType: $("addressFillType").value, houseNumber: $("houseNumber").value, villageTown: $("villageTown").value, landmark: $("landmark").value, districtCode: $("districtCode").value, talukaCode: $("talukaCode").value, talukaName: $("talukaCode").selectedOptions[0]?.textContent.trim() || "", pincode: $("pincode").value, paymentMode: $("paymentMode").value, financerName: $("financerName").value, insuranceType: $("insuranceType").value, insuranceCompany: $("insuranceCompany").value, insurancePolicyNumber: $("insurancePolicyNumber").value, insuranceStartDate: $("insuranceStartDate").value, applicationNumber: $("applicationNumber").value, invoiceNumber: $("invoiceNumber").value, invoiceDate: $("invoiceDate").value, saleDate: $("saleDate").value, vehicleModel: $("vehicleModel").value, variant: $("variant").value, manufacturer: $("manufacturer").value, vehicleColor: $("vehicleColor").value, manufacturingMonthYear: $("manufacturingMonthYear").value, hsnCode: $("hsnCode").value.trim(), fuelType: $("fuelType").value, purchaseAmount: $("purchaseAmount").value, exShowroomPrice: $("exShowroomPrice").value, invoiceAmount: $("invoiceAmount").value, onRoadPrice: $("onRoadPrice").value, insuranceAmount: $("insuranceAmount").value, roadTax: $("roadTax").value, registrationCharges: $("registrationCharges").value });
      if (customerPurpose !== "document-upload") {
        for (const field of financeOnlyFields) {
          if (!field.disabled) customerData[field.id] = field.id === "hypothecationStatus" ? field.value : field.value.trim();
        }
      }
      const pendingAccessoryCustomer=!id?customerAccessories?.pending:null;
      const accessorySelection=!id&&!pendingAccessoryCustomer&&customerPurpose==="tr-and-documents-upload"?customerAccessories?.read():null;
      const body = JSON.stringify(customerData);
      const data = pendingAccessoryCustomer?{customer:pendingAccessoryCustomer.customer}:await request(id ? `/api/upload-portal/customers/${id}` : "/api/upload-portal/customers", { method: id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body });
      if(!id&&customerAccessories){try{if(pendingAccessoryCustomer)await customerAccessories.retry();else if(accessorySelection)await customerAccessories.save(data.customer,accessorySelection);customerAccessories.clearPending();}catch(error){status($("createStatus"),"Customer saved, accessories not confirmed: "+error.message+". Retry the same sale, or continue and check View / Add Accessories before adding again.","error");customerAccessories.allowSkip(()=>$("customerForm").requestSubmit());return;}}
      if (!id && customerSmartScan?.hasFiles()) { const attached = await customerSmartScan.afterCreate(data.customer._id, { request, prepareUploadFile }); if (!attached.success) { status($("createStatus"), "Customer was created, but attachments failed. Retry them above; do not submit again.", "error"); return; } customerSmartScan.clear(); }
      playFeedbackTone("success"); $("customerDialog").close(); if(id)await openCustomer(id);else await openCustomer(data.customer._id);await searchCustomers($("search").value);if(apkShell&&apkProfile?.isSubUser)void apkRefreshEmployeeActivity();
    } catch (error) { status($("createStatus"), error.message, "error"); }
    finally { button.disabled = false; }
    };
    if (id) await createCustomer();
    else await withLoadingBarrier("Creating customer...", "Please wait while your customer record is being created.", createCustomer);
  });
  const defaultRecordDate = localDateInputValue();
  $("customerFromDate").value = defaultRecordDate;
  $("customerToDate").value = defaultRecordDate;
  $("customerDateFilter").addEventListener("submit", event => {
    event.preventDefault();
    const from = $("customerFromDate").value;
    const to = $("customerToDate").value;
    if (!from || !to) { status($("searchStatus"), "Choose both From and To dates.", "error"); return; }
    if (from > to) { status($("searchStatus"), "From date must be on or before To date.", "error"); return; }
    searchCustomers($("search").value);
  });
  const datePreset = $("customerDatePreset");
  function applyCustomerDatePreset(preset) {
    const todayDate = new Date();
    const today = localDateInputValue(todayDate);
    const offsetDate = offset => {
      const date = new Date(todayDate);
      date.setDate(date.getDate() + offset);
      return localDateInputValue(date);
    };
    let from = today, to = today;
    switch (preset) {
      case "yesterday":
        from = to = offsetDate(-1);
        break;
      case "last7":
        from = offsetDate(-6);
        break;
      case "last30":
        from = offsetDate(-29);
        break;
      case "thisMonth":
        from = localDateInputValue(new Date(todayDate.getFullYear(), todayDate.getMonth(), 1));
        break;
      case "lastMonth":
        from = localDateInputValue(new Date(todayDate.getFullYear(), todayDate.getMonth() - 1, 1));
        to = localDateInputValue(new Date(todayDate.getFullYear(), todayDate.getMonth(), 0));
        break;
      case "custom":
        $("customerFromDate").focus();
        return;
      case "today":
      default:
        break;
    }
    $("customerFromDate").value = from;
    $("customerToDate").value = to;
    searchCustomers($("search").value);
  }
  datePreset?.addEventListener("change", () => applyCustomerDatePreset(datePreset.value));
  $("customerFromDate").addEventListener("change", () => { if (datePreset) datePreset.value = "custom"; });
  $("customerToDate").addEventListener("change", () => { if (datePreset) datePreset.value = "custom"; });
  $("search").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => searchCustomers($("search").value), 250); });
    window.NDCVehicleReports?.mountSearch({ request, downloadBlob });
  let customerSearchSequence = 0;
  function renderCustomerSkeletons(host) {
    host.replaceChildren();
    host.setAttribute("aria-busy", "true");
    for (let index = 0; index < 3; index++) {
      const row = document.createElement("div");
      row.className = "customer-skeleton";
      row.setAttribute("aria-hidden", "true");
      const copy = document.createElement("span");
      copy.className = "customer-skeleton-copy";
      const titleLine = document.createElement("span");
      titleLine.className = "customer-skeleton-line customer-skeleton-title";
      const metaLine = document.createElement("span");
      metaLine.className = "customer-skeleton-line customer-skeleton-meta";
      copy.append(titleLine, metaLine);
      const arrow = document.createElement("span");
      arrow.className = "customer-skeleton-line customer-skeleton-arrow";
      row.append(copy, arrow);
      host.append(row);
    }
  }
  function readinessLabel(customer) {
    if(customer.storageUnavailable) return "Status unavailable";
    const complete=categories.every(([id])=>!!customer.documents?.[id]);
    if(!complete)return "Documents incomplete";
    if(customer.customerPurpose==="document-upload")return "Documents ready for VAHAN";
    const fields=["customerName","chassisNumber","engineNumber","ownerCategory","mobileNumber","panNumber","specialNumberSelection","addressFillType","paymentMode","exShowroomPrice","invoiceAmount"];
    const present=key=>String(customer[key]??"").trim()!=="";
    const address=String(customer.addressFillType)==="1"||["houseNumber","villageTown","districtCode","talukaCode","pincode"].every(present);
    return fields.every(present)&&address&&(customer.paymentMode!=="Finance"||present("financerName"))?"VAHAN checklist complete":"TR details need review";
  }
  function refreshCustomerSummary(customer) {
    const row = Array.from($("customerResults").querySelectorAll("[data-customer-id]")).find(el=>el.dataset.customerId===String(customer._id));
    if (row && !customer.storageUnavailable) row.querySelector("small").textContent = `${customer.customerCode||"ID pending"} · ${customer.chassisNumber} · Created ${formatRecordCreatedAt(customer.createdAt)} · ${Object.keys(customer.documents || {}).length} documents saved · ${readinessLabel(customer)}`;
  }
  function applyMissingFilter(host) {
    if (!host) return;
    const active=host.querySelector(".ndc-missing-filter")?.checked;
    for(const row of host.querySelectorAll("[data-doc]")) {
      const hide=!!(active && row._savedDocument && !row._file && !row._pages?.length && !row._nativeCameraPhotos?.some(Boolean));
      const section=row.dataset.doc==="form20"?row.closest(".form20-section"):null;
      const target=section||row;
      if(section)row.style.removeProperty("display");
      if(hide)target.style.setProperty("display","none","important");else target.style.removeProperty("display");
    }
  }
  async function searchCustomers(query) {
    const host = $("customerResults");
    const requestSequence = ++customerSearchSequence;
    renderCustomerSkeletons(host);
    status($("searchStatus"), "Loading customer records…");
    try {
      const params = new URLSearchParams({
        q: query,
        from: $("customerFromDate").value || localDateInputValue(),
        to: $("customerToDate").value || localDateInputValue()
      });
      const data = await request(`/api/upload-portal/customers?${params.toString()}`);
      if (requestSequence !== customerSearchSequence) return;
      host.replaceChildren();
      host.removeAttribute("aria-busy");

      data.customers.forEach(customer => {
        const button = document.createElement("button"); button.type = "button"; button.className = "result-row"; button.dataset.customerId=String(customer._id);
        const title = document.createElement("span"); title.textContent = customer.customerName; const meta = document.createElement("small"); meta.textContent = customer.storageUnavailable
          ? `${customer.customerCode||"ID pending"} · ${customer.chassisNumber} · Created ${formatRecordCreatedAt(customer.createdAt)} · Google Drive unavailable; document status not checked`
          : `${customer.customerCode||"ID pending"} · ${customer.chassisNumber} · Created ${formatRecordCreatedAt(customer.createdAt)} · ${Object.keys(customer.documents || {}).length} documents saved · ${readinessLabel(customer)}`;
        const right = document.createElement("span"); right.append(title, meta); const arrow = document.createElement("b"); arrow.textContent = "›"; button.append(right, arrow); button.addEventListener("click", () => openCustomer(customer._id, { scrollToAddressProof: true })); host.append(button);
      });
      status($("searchStatus"), data.customers.length ? `${data.customers.length} customer${data.customers.length === 1 ? "" : "s"} found.` : query ? "No matching customer found." : "Create a customer to start uploading.");
    } catch (error) {
      if (requestSequence !== customerSearchSequence) return;
      host.replaceChildren();
      host.removeAttribute("aria-busy");
      status($("searchStatus"), error.message, "error");
    }
  }
  async function safeFileInput(category, isCamera) {
    if (!(await ensureDocumentEditSession())) return;
    const input = document.createElement("input"); input.type = "file"; input.accept = isCamera ? "image/*" : "image/*,.pdf"; if (isCamera) input.capture = "environment";
    let nativeSelected = null;
    input.addEventListener("change", async () => {
      if (!(await ensureDocumentEditSession())) return;
      const row = document.querySelector(`[data-doc="${category}"]`);
      if (!row || !input.files?.[0]) return;
      let selected = nativeSelected || input.files[0];
      if (isCamera && selected.ndcNativeScan) {
        try { selected = await withLoadingBarrier('Preparing scanned document','Please wait while the scanned image is prepared.',()=>prepareNativeScan(selected, category === 'form20' ? 390 * 1024 : 400000)); } catch(error) { status($("saveStatus"),error.message,"error");return; }
      } else if (isCamera && (smartScanEnabled || category === "inspection")) {
        try {
          await ensureSmartScanModule();
          while (selected) {
            const scanned = await window.NDCSmartScan.openEditor({file:selected,category,maxBytes:category === "form20" ? 390 * 1024 : 400000});
            if (!scanned) return;
            if (scanned.retake) {
              selected = await capturePhotoFromDefaultCamera();
              continue;
            }
            selected = scanned;
            break;
          }
          if (!selected) return;
        } catch (error) {
          status($("saveStatus"), error.message, "error");
          return;
        }
      }
      row._file = selected; row._pages = [];
      row.querySelector(".doc-state").textContent = row._savedDocument ? (isCamera && smartScanEnabled ? "Scanned replacement ready" : "Replacement selected") : (isCamera && smartScanEnabled ? "Scanned image ready" : "File selected");
      updateDocumentSaveButton($("customerView"));
      await loadSelectedFilePreview(row, row._file);
    });
    if(isCamera && typeof window.NdcDownload?.capture === "function"){
      const file=await withLoadingBarrier('Scanning document','Please wait while the scanned image is prepared.',()=>capturePhotoFromDefaultCamera());
      if(file){nativeSelected=file;const transfer=new DataTransfer();transfer.items.add(file);input.files=transfer.files;input.dispatchEvent(new Event("change"));}
    }else input.click();
  }
  async function selectSmartScan(category, multiple = false) {
    if (!smartScanEnabled || !(await ensureDocumentEditSession())) return null;
    if(typeof window.NdcDownload?.scan === 'function') {
      const outputs=[]; const count=category==='form20' && multiple ? 3 : 1;
      for(let i=0;i<count;i++){const file=await withLoadingBarrier('Scanning document','Please wait while the scanned image is prepared.',()=>capturePhotoFromDefaultCamera());if(!file)return [];const max=count>1?Math.floor((390*1024-20*1024)/count):category==='form20'?390*1024:400000;if(file.ndcNativeScan)outputs.push(await withLoadingBarrier('Preparing scanned document','Please wait while the scanned image is prepared.',()=>prepareNativeScan(file,max)));else{await ensureSmartScanModule();const result=await window.NDCSmartScan.openEditor({file,category,maxBytes:max});if(!result||result.retake)return [];outputs.push(result);}}
      return outputs;
    }
    await ensureSmartScanModule();
    const input = document.createElement("input"); input.type = "file"; input.accept = "image/*"; input.multiple = multiple;
    const files = await new Promise(resolve => {
      input.addEventListener("change", () => resolve([...(input.files || [])]), {once:true});
      input.addEventListener("cancel", () => resolve([]), {once:true}); input.click();
    });
    if (category === "form20" && multiple && files.length && files.length !== 3) { status($("saveStatus"), "Select exactly three Form 20 pages.", "error"); return []; }
    const outputs = [];
    for (const selected of files) {
      let source = selected;
      while (source) {
        const maxBytes = category === "form20" && files.length > 1 ? Math.floor((390 * 1024 - 20 * 1024) / files.length) : category === "form20" ? 390 * 1024 : 400000;
        const result = await window.NDCSmartScan.openEditor({file:source, category, maxBytes});
        if (result?.retake) {
          const retry = document.createElement("input"); retry.type = "file"; retry.accept = "image/*";
          source = await new Promise(resolve => { retry.addEventListener("change", () => resolve(retry.files?.[0] || null), {once:true}); retry.addEventListener("cancel", () => resolve(null), {once:true}); retry.click(); });
          continue;
        }
        source = null;
        if (result) outputs.push(result);
      }
    }
    return outputs;
  }
  function ensureSmartScanModule() {
    if (window.NDCSmartScan) return Promise.resolve(window.NDCSmartScan);
    if (!smartScanModulePromise) smartScanModulePromise = new Promise((resolve, reject) => {
      const script = document.createElement("script"); script.src = "/upload/smartscan-engine.js?v=frozen-css-rotation-20261202";
      script.onload = () => window.NDCSmartScan ? resolve(window.NDCSmartScan) : reject(new Error("SmartScan did not initialize. Refresh the page and retry."));
      script.onerror = () => { smartScanModulePromise = null; reject(new Error("SmartScan could not be loaded. Check your connection and retry.")); };
      document.head.append(script);
    });
    return smartScanModulePromise;
  }
  async function captureSmartScanAadhaarPair() {
    let photos=[];
    if(typeof window.NdcDownload?.scanPages==="function") photos=await captureNativePages(2); else {for(let n=0;n<2;n++){const photo=await capturePhotoFromDefaultCamera();if(!photo)return null;photos.push(photo);}}
    if(photos.length!==2)return null;
    const pdf=await withLoadingBarrier("Preparing Aadhaar","Combining front and back photos…",()=>createCapturedPhotoPdf(photos,"aadhaar_front_back.pdf",380000,"Aadhaar front and back"));
    if(pdf&&typeof window.NdcDownload?.recognizeSmartScanImage==="function")pdf.ndcOcrImages=photos;
    return pdf;
  }
  function capturePhotoFromDefaultCamera() {
    if(typeof window.NdcDownload?.capture === "function") return new Promise(resolve=>{
      if(window.ndcNativeCameraResult){resolve(null);return;}
      window.ndcNativeCameraResult=async (data,nativeScan)=>{
        delete window.ndcNativeCameraResult;
        try{const file=data?new File([await (await fetch(data)).blob()],"capture.jpg",{type:"image/jpeg"}):null;if(file&&nativeScan)file.ndcNativeScan=true;resolve(file);}catch(e){resolve(null);}
      };
      try{if(typeof window.NdcDownload.scan==='function')window.NdcDownload.scan();else window.NdcDownload.capture();}catch(e){delete window.ndcNativeCameraResult;resolve(null);}
    });
    return new Promise(resolve => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*";
      input.capture = "environment";
      let settled = false;
      const finish = file => {
        if (settled) return;
        settled = true;
        input.remove();
        resolve(file || null);
      };
      input.addEventListener("change", () => finish(input.files?.[0]), {once:true});
      input.addEventListener("cancel", () => finish(null), {once:true});
      input.click();
    });
  }
  function captureNativePages(count){return new Promise(resolve=>{
    if(window.ndcNativeCameraResult){resolve([]);return;}
    window.ndcNativeCameraResult=async (data,nativeScan)=>{
      delete window.ndcNativeCameraResult;
      try{if(!nativeScan||!Array.isArray(data)||data.length!==count){resolve([]);return;}const files=[];for(const uri of data){const file=new File([await (await fetch(uri)).blob()],'capture.jpg',{type:'image/jpeg'});file.ndcNativeScan=true;files.push(file);}resolve(files);}catch(e){resolve([]);}
    };try{window.NdcDownload.scanPages(count);}catch(e){delete window.ndcNativeCameraResult;resolve([]);}
  });}
  function addNativeMultiPhotoCapture(actions, row, {labels, documentName, saveLabel, onSave}) {
    const photos = Array(labels.length).fill(null);
    const captureButtons = [];
    let capturing = false;
    const multiNative = typeof window.NdcDownload?.scanPages === 'function';
    const capturePages = document.createElement("div");
    capturePages.className = "native-capture-pages";
    const progress = document.createElement("p");
    progress.className = "status native-capture-status";
    progress.setAttribute("role", "status");
    progress.textContent = `Capture ${labels.length} photos to create the ${documentName} PDF.`;
    const save = document.createElement("button");
    save.type = "button";
    save.className = "primary full native-capture-save";
    save.textContent = saveLabel;
    save.disabled = true;
    const update = () => {
      const captured = photos.filter(Boolean).length;
      captureButtons.forEach((button, index) => {
        if(multiNative){button.disabled=saving||capturing;button.dataset.captured=String(captured===photos.length);const label=`Take ${labels.length} Photos`;button.title=label;button.setAttribute('aria-label',label);button.innerHTML=`<span class="numbered-camera-icon">${actionIconSvg.camera}</span><span>${label}</span>`;return;}
        const action = photos[index] ? "Retake" : "Capture";
        button.disabled = saving;
        button.dataset.captured = String(Boolean(photos[index]));
        button.setAttribute("aria-label", `${action} ${labels[index]}`);
        button.title = `${action} ${labels[index]}`;
        button.innerHTML = `<span class="numbered-camera-icon">${actionIconSvg.camera}<span class="camera-number-badge">${index + 1}</span></span><span class="button-label">${action} ${labels[index]}</span>`;
      });
      save.disabled = saving || capturing || saved || captured !== photos.length;
      if (saved) {
        save.textContent = savedOnDevice ? "Saved on device" : "PDF saved";
        progress.textContent = savedOnDevice ? `${documentName} PDF saved on device · Pending cloud sync.` : `${documentName} PDF saved successfully.`;
      } else {
        save.textContent = saveLabel;
        progress.textContent = captured === photos.length
          ? (multiNative ? `All ${captured} photos captured. ${capturing?'Saving PDF…':'Tap the camera to retry.'}` : `All ${captured} photos captured. Combine and save the PDF.`)
          : `${captured} of ${photos.length} photos captured.`;
      }
    };
    let saving = false;
    let saved = false;
    let savedOnDevice = false;
    if(multiNative){
      const button=document.createElement('button');button.type='button';button.className='secondary native-multi-scan-action';button.style.cssText='width:100%;min-width:0;max-width:none;min-height:48px;display:flex;align-items:center;justify-content:center;gap:10px;padding:12px 16px;white-space:nowrap;box-sizing:border-box;';capturePages.style.cssText='display:flex;width:100%;min-width:0;max-width:none;flex:1 0 100%;grid-column:1 / -1;';progress.style.cssText='width:100%;flex:1 0 100%;grid-column:1 / -1;';
      button.addEventListener('click',async()=>{
        if(capturing||saving||!(await ensureDocumentEditSession()))return;
        capturing=true;update();let message='';
        try{
          await withLoadingBarrier('Scanning and saving '+documentName,'Please wait while scanned photos are prepared, combined and saved.',async()=>{
          const files=await captureNativePages(labels.length);
          if(files.length!==labels.length){message=`Capture exactly ${labels.length} photos in order: ${labels.join(', ')}. Previous photos kept.`;return;}
          const max=row.dataset.doc==='form20'?Math.floor((390*1024-20*1024)/labels.length):180000;
          const prepared=await withLoadingBarrier('Preparing '+documentName,'Preparing scanned pages for the PDF.',()=>Promise.all(files.map(file=>prepareNativeScan(file,max))));
          if(!row.isConnected)return;
          photos.splice(0,photos.length,...prepared);saved=false;
          const outcome=await onSave(photos.slice(),progress);savedOnDevice=!!outcome?.ndcQueued;saved=true;
          });
        }catch(error){message=error.message||'Unable to scan. Please retry.';}finally{capturing=false;update();if(message)progress.textContent=message;}
      });captureButtons.push(button);capturePages.append(button);
    }else labels.forEach((label, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "secondary native-capture-page icon-only";
      button.setAttribute("aria-label", `Capture ${label}`);
      button.title = `Capture ${label}`;
      button.addEventListener("click", async () => {
        if (!(await ensureActiveSession())) return;
        button.disabled = true;
        button.textContent = `Opening camera for ${label}…`;
        try {
          const photo = await capturePhotoFromDefaultCamera();
          if (!photo) {
            progress.textContent = `No photo selected for ${label}. You can try again.`;
            return;
          }
          if(photo.ndcNativeScan){photos[index]=await prepareNativeScan(photo,row.dataset.doc === 'form20'?Math.floor((390*1024-20*1024)/labels.length):180000);}
          else if (smartScanEnabled) {
            await ensureSmartScanModule();
            const scanned = await window.NDCSmartScan.openEditor({file:photo,category:row.dataset.doc,maxBytes:row.dataset.doc === "form20" ? Math.floor((390 * 1024 - 20 * 1024) / labels.length) : 180000});
            if (!scanned) { progress.textContent = `Scan canceled for ${label}. You can try again.`; return; }
            if (scanned.retake) { progress.textContent = `Retake ${label} and scan it again.`; return; }
            photos[index] = scanned;
          } else photos[index] = photo;
          saved = false;
          update();
        } catch (error) {
          progress.textContent = error.message || `Could not capture ${label}. Try again.`;
        } finally {
          if (!saving) update();
        }
      });
      captureButtons.push(button);
      capturePages.append(button);
    });
    actions.append(capturePages);
    save.addEventListener("click", async () => {
      if (saving || capturing || saved || photos.some(photo => !photo)) return;
      if (!(await ensureDocumentEditSession())) return;
      saving = true;
      update();
      try {
        const outcome=await withLoadingBarrier('Combining '+documentName+' PDF','Please wait while the scanned pages are combined and saved.',()=>onSave(photos.slice(),progress));
        savedOnDevice=!!outcome?.ndcQueued;saved = true;
      } catch (error) {
        progress.textContent = error.message || `Could not save the ${documentName} PDF. Try again.`;
      } finally {
        saving = false;
        update();
      }
    });
    if(!multiNative)actions.append(save);actions.append(progress);
    row._nativeCameraPhotos = photos;
    update();
  }
  async function prepareNativeScan(file,maxBytes){
    let result=file;
    if(file.size>maxBytes){const jpeg=await photoAsJpeg(file,maxBytes);result=new File([jpeg.bytes],file.name,{type:'image/jpeg'});}
    if(result.size>maxBytes)throw new Error('Scanned image exceeds the document size limit. Please rescan.');
    result.ndcNativeScan=true;result.ndcSmartScan=true;return result;
  }
  async function photoAsJpeg(file, targetBytes) {
    if (file.ndcSmartScan && file.type === "image/jpeg" && file.size <= targetBytes) {
      const scannedBitmap = await createImageBitmap(file);
      try { return {bytes:new Uint8Array(await file.arrayBuffer()),width:scannedBitmap.width,height:scannedBitmap.height}; }
      finally { scannedBitmap.close?.(); }
    }
    const bitmap = await createImageBitmap(file);
    try {
      let width = bitmap.width, height = bitmap.height;
      const maxDimension = 2200, longest = Math.max(width, height);
      if (longest > maxDimension) { const scale = maxDimension / longest; width = Math.max(1, Math.round(width * scale)); height = Math.max(1, Math.round(height * scale)); }
      let best = null;
      for (let resizeAttempt = 0; resizeAttempt < 8; resizeAttempt++) {
        const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
        const context = canvas.getContext("2d", {alpha:false});
        if (!context) throw new Error("Could not prepare the camera photo.");
        context.fillStyle = "#fff"; context.fillRect(0, 0, width, height); context.drawImage(bitmap, 0, 0, width, height);
        for (let quality = .88; quality >= .28; quality -= .1) {
          const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", Math.max(.2, quality)));
          if (!blob) continue;
          if (!best || blob.size < best.size) best = blob;
          if (blob.size <= targetBytes) return {bytes:new Uint8Array(await blob.arrayBuffer()), width, height};
        }
        width = Math.max(1, Math.round(width * .78)); height = Math.max(1, Math.round(height * .78));
      }
      if (best && best.size <= targetBytes) { const last = await createImageBitmap(best); try { return {bytes:new Uint8Array(await best.arrayBuffer()),width:last.width,height:last.height}; } finally { last.close?.(); } }
      throw new Error("Could not compress the captured photo within the VAHAN file-size limit.");
    } finally { bitmap.close?.(); }
  }
  async function imagePagesPdf(pages) {
    if (typeof window.NdcDownload?.makePdf === "function") {
      try {
        const encoded = pages.map(p=>{let str="";for(let i=0;i<p.bytes.length;i+=8192)str+=String.fromCharCode(...p.bytes.subarray(i,i+8192));return btoa(str);});
        const result=window.NdcDownload.makePdf(JSON.stringify(encoded));
        if(result){const bytes=Uint8Array.from(atob(result),c=>c.charCodeAt(0));if(bytes.length<=390000)return new Blob([bytes],{type:"application/pdf"});}
      } catch (_) {}
    }
    const jsPDF = window.jspdf?.jsPDF;
    if (typeof jsPDF !== "function") throw new Error("The browser PDF library did not load. Refresh the page and try again.");
    const output = new jsPDF({orientation:"portrait",unit:"pt",format:"a4",compress:true,putOnlyUsedFonts:true});
    for (let index = 0; index < pages.length; index++) {
      const image = pages[index];
      if (index > 0) output.addPage("a4", "portrait");
      const pageWidth = output.internal.pageSize.getWidth();
      const pageHeight = output.internal.pageSize.getHeight();
      const scale = Math.min(pageWidth / image.width, pageHeight / image.height);
      const width = image.width * scale, height = image.height * scale;
      output.addImage(image.bytes, "JPEG", (pageWidth - width) / 2, (pageHeight - height) / 2, width, height, undefined, "FAST");
    }
    return output.output("blob");
  }
  async function createCapturedPhotoPdf(photos, filename, targetBytes, documentName) {
    if(photos.length>=2&&photos.length<=3&&photos.every(photo=>photo.ndcNativeScan)&&typeof window.NdcDownload?.makePdfAsync==="function"){
      try{
        const encoded=await Promise.all(photos.map(photo=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.onerror=reject;reader.readAsDataURL(photo);})));
        const pdf=await new Promise((resolve,reject)=>{
          if(window.ndcNativePdfResult){reject(Error("PDF generation busy"));return;}
          const timer=setTimeout(()=>{delete window.ndcNativePdfResult;reject(Error("PDF generation timed out"));},20000);
          window.ndcNativePdfResult=result=>{clearTimeout(timer);delete window.ndcNativePdfResult;try{resolve(result?new Blob([Uint8Array.from(atob(result),c=>c.charCodeAt(0))],{type:"application/pdf"}):null);}catch(e){reject(e);}};
          try{window.NdcDownload.makePdfAsync(JSON.stringify(encoded));}catch(e){clearTimeout(timer);delete window.ndcNativePdfResult;reject(e);}
        });
        if(pdf&&pdf.size<=targetBytes)return new File([pdf],filename,{type:"application/pdf",lastModified:Date.now()});
      }catch(_){}
    }
    let imageBudget = Math.floor((targetBytes - 16 * 1024) / photos.length);
    for (let attempt = 0; attempt < 6 && imageBudget > 0; attempt++) {
      const pages = [];
      for (const photo of photos) pages.push(await photoAsJpeg(photo, imageBudget));
      const pdf = await imagePagesPdf(pages);
      if (pdf.size <= targetBytes) return new File([pdf], filename, {type:"application/pdf", lastModified:Date.now()});
      imageBudget = Math.floor(imageBudget * .8);
    }
    throw new Error("The " + documentName + " photos could not be combined below the VAHAN size limit. Retake the photos in good light and try again.");
  }
  function markSavedDocumentUnavailable(customer, host, row, category) {
    const unavailableCodes = new Set(["GOOGLE_DRIVE_FILE_MISSING", "GOOGLE_DRIVE_EMPTY_FILE", "GOOGLE_DRIVE_SIZE_MISMATCH", "GOOGLE_DRIVE_INCOMPLETE_DOWNLOAD", "GOOGLE_DRIVE_CHECKSUM_MISMATCH"]);
    if (!row?._savedDocument || !unavailableCodes.has(row._lastDocumentErrorCode)) return;
    const documents = {...(customer.documents || {})};
    delete documents[category];
    customer.documents = documents;
    currentCustomer = customer;
    row._savedDocument = null;
    const state = row.querySelector(".doc-state");
    if (state) { state.textContent = "Saved file unavailable. Select a replacement to upload."; state.classList.remove("saved"); }
    row.querySelector(".cloud-saved-indicator")?.remove();
    row.querySelector(".preview-pair")?.remove();
    row.querySelector(".file-details")?.remove();
    addPreviewPair(row, customer, category, null);
    updateDocumentRowDeleteButton(row);
    const savedCount = Object.keys(customer.documents).length;
    const count = host?.querySelector(".doc-toolbar .muted");
    if (count) count.textContent = savedCount + " of 12 saved";
    refreshCustomerSummary(customer); applyMissingFilter(host);
    host?.querySelectorAll(".zip-download,.zip-share").forEach(button => { button.disabled = savedCount === 0; });
  }
  function updateSavedDocumentRow(customer, host, row, category, saved) {
    try { window.NdcDownload?.feedback?.(); } catch (_) {}
    playFeedbackTone("success");
    customer.documents = {...(customer.documents || {}), [category]:saved};
    currentCustomer = customer;
    row._file = null;
    row._pages = [];
    row._nativeCameraPhotos = [];
    row._savedDocument = saved || null;
    row._lastDocumentErrorCode = null;
    const state = row.querySelector(".doc-state");
    state.textContent = "";
    state.classList.add("saved");
    const titleRow = row.querySelector(".doc-row-header");
    if (titleRow && !titleRow.querySelector(".cloud-saved-indicator")) titleRow.append(createCloudSavedIndicator());
    const selector = row.querySelector("[data-subcategory]");
    const actions = row.querySelector(".doc-actions");
    row.querySelector(".preview-pair")?.remove();
    row.querySelector(".file-details")?.remove();
    selector?.remove();
    actions?.remove();
    addPreviewPair(row, customer, category, saved);
    if (selector) row.append(selector);
    if (actions) row.append(actions);
    updateDocumentRowDeleteButton(row);
    const savedCount = Object.keys(customer.documents).length;
    const count = host.querySelector(".doc-toolbar .muted");
    if (count) count.textContent = savedCount + " of 12 saved";
    refreshCustomerSummary(customer); applyMissingFilter(host);
    host.querySelectorAll(".zip-download,.zip-share").forEach(button => { button.disabled = savedCount === 0; });
  }
  async function copyForm20ToInspection(customer, file, sourceFile) {
    if (!autoForm20AsInspection) return false;
    const prepared = await prepareUploadFile(file, "inspection");
    const saved = await request("/api/upload-portal/customers/" + customer._id + "/documents/inspection", {
      method:"PUT",
      headers:{"Content-Type":"application/octet-stream","X-NDC-Original-Type":sourceFile.type || "application/pdf","X-NDC-Upload-Type":prepared.type || file.type,"X-NDC-Original-Filename":sourceFile.name,"X-NDC-Original-Size":String(sourceFile.size),"X-NDC-Original-Last-Modified":String(sourceFile.lastModified || Date.now())},
      body:prepared
    });
    return {...saved, uploadedAt:new Date().toISOString()};
  }
  async function saveCapturedForm20(customer, host, row, photos, progress) {
    status(progress, "Combining the Form 20 photos into one PDF…");
    const file = await createCapturedPhotoPdf(photos, safeFilenamePart(customer.customerName) + "_form20.pdf", MAX_FORM20_UPLOAD_BYTES, "Form 20");
    const preparedFile = await prepareUploadFile(file, "form20");
    const result = await request("/api/upload-portal/customers/" + customer._id + "/documents/form20", {
      method:"PUT",
      headers:{"Content-Type":"application/octet-stream","X-NDC-Original-Type":"application/pdf","X-NDC-Upload-Type":preparedFile.type || file.type,"X-NDC-Original-Filename":file.name,"X-NDC-Original-Size":String(file.size),"X-NDC-Original-Last-Modified":String(file.lastModified || Date.now())},
      body:preparedFile
    });
    if (result?.ndcQueued) {
      markQueuedDocumentRow(row);
      if (autoForm20AsInspection) {
        try {
          const copy = await copyForm20ToInspection(customer, preparedFile, file);
          if (copy?.ndcQueued) markQueuedDocumentRow(host.querySelector('[data-doc="inspection"]'));
        } catch (error) { status($("saveStatus"), "Form 20 saved on device; Inspection copy needs retry: " + error.message, "error"); }
      }
      status($("saveStatus"), "Form 20 saved securely on device · Pending cloud sync.", "success");
      return result;
    }
    const saved = {...result,contentType:"application/pdf",subcategory:null,uploadedAt:new Date().toISOString(),modifiedAt:result.modifiedAt || result.uploadedAt};
    let inspectionCopyError = "";
    let inspectionSaved = null;
    if (autoForm20AsInspection) {
      try { inspectionSaved = await copyForm20ToInspection(customer, preparedFile, file); }
      catch (error) { inspectionCopyError = error.message; }
    }
    updateSavedDocumentRow(customer, host, row, "form20", saved);
    if (inspectionSaved) {
      const inspectionRow = host.querySelector('[data-doc="inspection"]');
      if (inspectionSaved.ndcQueued) markQueuedDocumentRow(inspectionRow);
      else if (inspectionRow) updateSavedDocumentRow(customer, host, inspectionRow, "inspection", inspectionSaved);
      else customer.documents = {...(customer.documents || {}), inspection:inspectionSaved};
    }
    refreshCustomerSummary(customer);
    if(apkShell&&apkProfile?.isSubUser)void apkRefreshEmployeeActivity();
    status($("saveStatus"), inspectionCopyError ? `Form 20 PDF saved, but Inspection copy failed: ${inspectionCopyError}` : inspectionSaved?.ndcQueued ? "Form 20 saved to cloud; Inspection copy saved on device pending sync." : autoForm20AsInspection ? "Form 20 PDF saved and copied to Inspection." : "Form 20 saved as one PDF. Continue with the next document.", inspectionCopyError ? "error" : "success");
    return result;
  }
  async function saveCapturedAadhaar(customer, host, row, photos, progress) {
    status(progress, "Combining Aadhaar front and back into one PDF…");
    const file = await createCapturedPhotoPdf(photos, safeFilenamePart(customer.customerName) + "_aadhaar_front_back.pdf", 380000, "Aadhaar front and back");
    const preparedFile = await prepareUploadFile(file, "address-proof");
    const result = await request("/api/upload-portal/customers/" + customer._id + "/documents/address-proof", {
      method:"PUT",
      headers:{"Content-Type":"application/octet-stream","X-NDC-Original-Type":"application/pdf","X-NDC-Upload-Type":preparedFile.type || file.type,"X-NDC-Original-Filename":file.name,"X-NDC-Original-Size":String(file.size),"X-NDC-Original-Last-Modified":String(file.lastModified || Date.now()),"X-NDC-Subcategory":"Aadhaar"},
      body:preparedFile
    });
    if (result?.ndcQueued) {
      markQueuedDocumentRow(row);
      status($("saveStatus"), "Aadhaar front and back securely saved on device · Pending cloud sync.", "success");
      return result;
    }
    result.subcategory = "Aadhaar";
    result.uploadedAt = new Date().toISOString();
    updateSavedDocumentRow(customer, host, row, "address-proof", result);
    refreshCustomerSummary(customer);
    status($("saveStatus"), "Aadhaar front and back saved together as one PDF. Continue with the next document.", "success");
    return result;
  }
  function safeFilenamePart(value) { return String(value || "customer").normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "customer"; }
  function classifyFile(name) {
    return globalThis.NDCDocumentMatcher?.match(name)?.id || "";
  }
  async function showFullscreenPreview(file, savedDetails = null) {
    if (!file || !(await ensureActiveSession())) return;
    const isImage = file.type?.startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(file.name || "");
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
    if (!isImage && !isPdf) return;

    const dialog = document.createElement("dialog");
    dialog.className = "native-preview-dialog";
    dialog.setAttribute("aria-label", `Preview ${file.name || "document"}`);
    const header = document.createElement("header");
    header.className = "native-preview-header";
    const title = document.createElement("strong");
    title.className = "native-preview-title";
    title.textContent = file.name || "Document preview";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "quiet native-preview-close";
    close.textContent = "Close";
    close.addEventListener("click", () => dialog.close());
    header.append(title, close);

    const content = document.createElement("div");
    content.className = "native-preview-content";
    let mimeType = file.type;
    if (isPdf) mimeType = "application/pdf";
    else if (!mimeType) {
      const extension = String(file.name || "").split(".").pop().toLowerCase();
      mimeType = ({jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp"})[extension] || "application/octet-stream";
    }
    const previewSource = URL.createObjectURL(file.slice(0, file.size, mimeType));
    let pdfTask = null;
    let previewClosed = false;
    const nativePdf = isPdf && typeof window.NdcDownload !== "undefined";
    if (nativePdf) {
      content.style.cssText = "display:block;overflow:auto;background:#ddd;min-height:0;";
      const message = document.createElement("p");
      message.style.cssText = "padding:16px;color:#222;text-align:center";
      message.textContent = "Loading PDF preview…";
      content.append(message);
      void (async () => {
        try {
          const pdfjs = window.pdfjsLib;
          if (!pdfjs?.getDocument) throw new Error("PDF renderer unavailable");
          pdfjs.GlobalWorkerOptions.workerSrc = "/upload/vendor/pdf.worker.min.js?v=3.11.174-20261202a";
          const data = new Uint8Array(await file.arrayBuffer());
          if (previewClosed) return;
          pdfTask = pdfjs.getDocument({data,isEvalSupported:false,useWorkerFetch:false});
          const pdf = await pdfTask.promise;
          if (previewClosed) return;
          message.remove();
          for (let n=1;n<=pdf.numPages && !previewClosed;n++) {
            const page = await pdf.getPage(n);
            if (previewClosed) break;
            const base = page.getViewport({scale:1});
            const width = Math.max(240,content.clientWidth || window.innerWidth);
            const viewport = page.getViewport({scale:Math.min(2, width*Math.min(window.devicePixelRatio || 1,2)/base.width,2400/Math.max(base.width,base.height))});
            const canvas = document.createElement("canvas");
            canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
            canvas.style.cssText = "display:block;width:100%;height:auto;margin:0 auto 8px;background:white;";
            canvas.setAttribute("aria-label",`PDF page ${n} of ${pdf.numPages}`);
            await page.render({canvasContext:canvas.getContext("2d",{alpha:false}),viewport,background:"#fff"}).promise;
            if (!previewClosed) content.append(canvas);
            page.cleanup();
          }
        } catch (error) {
          if (!previewClosed) { message.textContent = "Unable to preview PDF: " + error.message; content.append(message); }
        }
      })();
    } else if (isPdf) {
      const frame = document.createElement("iframe");
      frame.className = "native-preview-pdf";
      frame.title = `Browser PDF preview: ${file.name || "document"}`;
      frame.src = previewSource;
      content.append(frame);
    } else {
      const image = document.createElement("img");
      image.className = "native-preview-image";
      image.alt = file.name || "Image preview";
      image.src = previewSource;
      content.append(image);
    }
    dialog.append(header, content);
    dialog.addEventListener("close", () => {
      previewClosed = true;
      if (pdfTask) void pdfTask.destroy().catch(() => {});
      URL.revokeObjectURL(previewSource);
      dialog.remove();
    }, {once:true});
    dialog.addEventListener("click", event => {
      if (event.target === dialog) dialog.close();
    });
    document.body.append(dialog);
    dialog.showModal();
    close.focus();
  }

  function updateDocumentRowDeleteButton(row) {
    const button = row?.querySelector(".doc-delete-action");
    if (!button) return;
    const hasSelected = Boolean(row._file)
      || (Array.isArray(row._pages) && row._pages.length > 0)
      || (Array.isArray(row._nativeCameraPhotos) && row._nativeCameraPhotos.some(Boolean));
    const hasSaved = Boolean(row._savedDocument);
    button.disabled = !hasSelected && !hasSaved;
    const name = row._documentName || "document";
    button.title = hasSelected ? "Clear selected " + name
      : hasSaved ? "Delete saved " + name
      : "No document to delete";
  }
  function setPreview(box, file, label, savedDetails = null) {
    if (box._url) URL.revokeObjectURL(box._url);
    box._previewReady = Promise.resolve();
    box.replaceChildren();
    const tag = document.createElement("span"); tag.className = "file-preview-title"; tag.textContent = label; box.append(tag);
    if (!file) {
      const empty = document.createElement("span"); empty.className = "file-preview-label"; empty.textContent = label === "Selected" ? "No file selected" : "No saved file"; box.append(empty);
    } else {
      const isImage = file.type?.startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(file.name || "");
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
      if (isImage) {
        const url = URL.createObjectURL(file); box._url = url;
        const image = document.createElement("img"); image.alt = file.name || "Document preview"; image.className = "file-preview-thumb"; image.addEventListener("click", () => showFullscreenPreview(file, savedDetails));
        box._previewReady = new Promise(resolve => { image.addEventListener("load", resolve, {once:true}); image.addEventListener("error", resolve, {once:true}); });
        box.append(image); image.src = url;
      } else if (isPdf) {
        const pdfButton = document.createElement("button"); pdfButton.type = "button"; pdfButton.className = "pdf-preview-thumb"; pdfButton.setAttribute("aria-label", `Preview PDF ${file.name || ""} · ${readableSize(file.size)}`);
        const mark = document.createElement("span"); mark.className = "pdf-preview-mark"; mark.textContent = "PDF";
        const hint = document.createElement("span"); hint.className = "pdf-preview-hint"; hint.textContent = "Loading first page…";
        hint.textContent = "Open in browser PDF viewer";
        pdfButton.append(mark, hint);
        pdfButton.addEventListener("click", () => showFullscreenPreview(file, savedDetails));
        box.append(pdfButton);
      } else {
        const unsupported = document.createElement("span"); unsupported.className = "file-preview-label"; unsupported.textContent = "Preview unavailable"; box.append(unsupported);
      }
      const full = document.createElement("button"); full.type = "button"; full.className = "preview-fullscreen"; full.textContent = "Open browser preview"; full.addEventListener("click", () => showFullscreenPreview(file, savedDetails)); box.append(full);
    }
    const row = box.closest(".doc-row");
    const pair = box.closest(".preview-pair");
    if (row && pair && box === pair.firstElementChild) {
      const filename = row.querySelector(".doc-file-summary-name");
      const preview = row.querySelector(".doc-summary-preview");
      const summary = row.querySelector(".doc-file-summary");
      const hasDocument = Boolean(file || row._savedDocument || row._pages?.length);
      if (summary) summary.hidden = !hasDocument;
      if (filename) filename.textContent = file?.name || row._savedDocument?.filename || (hasDocument ? "Document selected" : "No document saved");
      if (preview) {
        preview.disabled = !(file || row._savedDocument || row._pages?.length);
        preview.setAttribute("aria-label", file || row._pages?.length ? "Preview selected document" : row._savedDocument ? "Preview saved document" : "No document to preview");
        preview.title = preview.getAttribute("aria-label");
      }
      updateDocumentRowDeleteButton(row);
    }
    return box._previewReady;
  }
  function setDocumentRowLoading(row, loading) {
    row.classList.toggle("file-loading", loading);
    row.setAttribute("aria-busy", loading ? "true" : "false");
    let barrier = row.querySelector(".file-loading-barrier");
    if (loading && !barrier) {
      barrier = document.createElement("div"); barrier.className = "file-loading-barrier"; barrier.setAttribute("role", "status");
      const spinner = document.createElement("span"); spinner.className = "file-loading-spinner"; spinner.setAttribute("aria-hidden", "true");
      const label = document.createElement("span"); label.textContent = "Loading file preview…";
      barrier.append(spinner, label); row.append(barrier);
    } else if (!loading) barrier?.remove();
  }
  async function loadSelectedFilePreview(row, file) {
    if (!row || !file) return;
    setDocumentRowLoading(row, true);
    try {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await setPreview(row._selectedPreview, file, "Selected");
    } finally { setDocumentRowLoading(row, false); }
  }
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; anchor.rel = "noopener";
    anchor.style.position = "fixed"; anchor.style.left = "-9999px"; document.body.append(anchor); anchor.click(); anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function readableSize(value) { const n = Number(value); if (!Number.isFinite(n) || n < 0) return "—"; if (n < 1024) return `${n} B`; if (n < 1024*1024) return `${(n/1024).toFixed(1)} KB`; return `${(n/1024/1024).toFixed(2)} MB`; }
  function formatModifiedDate(saved) {
    const value = saved?.modifiedAt ?? saved?.uploadedAt ?? saved?.originalLastModified;
    if (value === undefined || value === null || value === "") return "Date unavailable";
    const date = value instanceof Date ? value : typeof value === "number" || /^\d+$/.test(String(value)) ? new Date(Number(value)) : new Date(value);
    return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
  }
  function formatRecordCreatedAt(value) {
    if (!value) return "Date unavailable";
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? "Date unavailable"
      : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(date);
  }
  function createCloudSavedIndicator() {
    const indicator = document.createElement("span");
    indicator.className = "cloud-saved-indicator";
    indicator.setAttribute("role", "img");
    indicator.setAttribute("aria-label", "Saved to cloud");
    indicator.title = "Saved to cloud";
    indicator.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7.2 18h9.6a4.2 4.2 0 0 0 .4-8.4A5.5 5.5 0 0 0 7 8.4 4.8 4.8 0 0 0 7.2 18Z"/><path d="m9.4 13.2 1.8 1.8 3.8-3.8"/></svg>';
    return indicator;
  }
  function createDocTitleRow(titleText, saved) {
    const header = document.createElement("div");
    header.className = "doc-row-header";
    const title = document.createElement("h3");
    title.textContent = titleText;
    header.append(title);
    if (saved) header.append(createCloudSavedIndicator());
    return header;
  }
  function addModifiedLabel(row, saved) {
    if (!saved) { row.querySelector(".doc-modified")?.remove(); return; }
    let label = row.querySelector(".doc-modified");
    if (!label) { label = document.createElement("p"); label.className = "doc-modified"; label.setAttribute("aria-label", "Document modified time"); }
    label.textContent = `Modified · ${formatModifiedDate(saved)}` + (saved.retentionPolicy !== "erp-no-auto-expiry" && saved.expiresAt ? " · Expires "+new Date(saved.expiresAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"}) : "") + (saved.modifiedBy ? ` · By ${saved.modifiedBy}` : "");
    row.querySelector(".doc-state")?.insertAdjacentElement("afterend", label);
  }
  function addFileDetails(row, saved) {
    row._savedDocument = saved || null;
    row._fileDetails = null;
  }
  function addPreviewPair(row, customer, category, saved) {
    const pair = document.createElement("div"); pair.className = "preview-pair";
    const selected = document.createElement("div"); selected.className = "file-preview"; setPreview(selected, null, "Selected");
    const stored = document.createElement("div"); stored.className = "file-preview";
    if (saved) {
      const tag = document.createElement("span"); tag.className = "file-preview-title"; tag.textContent = "Saved";
      const open = document.createElement("button"); open.type = "button"; open.className = "preview-open";
      const openIcon = document.createElement("span"); openIcon.className = "preview-open-icon"; openIcon.textContent = "↗"; openIcon.setAttribute("aria-hidden", "true");
      const openLabel = document.createElement("span"); openLabel.className = "preview-open-label"; openLabel.textContent = "Preview saved file";
      open.append(openIcon, openLabel);
      open.addEventListener("click", async () => {
        open.disabled = true;
        try {
          await withLoadingBarrier("Loading preview", "Please wait while we load this document preview.", async () => {
            const blob = await request(`/api/upload-portal/customers/${customer._id}/documents/${category}`, {}, true);
            const savedFile = new File([blob], saved.filename, {type:saved.contentType || blob.type});
            setPreview(stored, savedFile, "Saved", saved);
            await showFullscreenPreview(savedFile, saved);
          });
        } catch(error) {
          const reuploadCodes = new Set(["GOOGLE_DRIVE_EMPTY_FILE", "GOOGLE_DRIVE_SIZE_MISMATCH", "GOOGLE_DRIVE_INCOMPLETE_DOWNLOAD", "GOOGLE_DRIVE_CHECKSUM_MISMATCH", "GOOGLE_DRIVE_FILE_MISSING"]);
          openLabel.textContent = reuploadCodes.has(error.code) ? "Re-upload to preview" : "Preview unavailable";
          open.title = error.message;
          if (reuploadCodes.has(error.code)) { row._lastDocumentErrorCode = error.code; markSavedDocumentUnavailable(customer, document.querySelector("#customerView"), row, category); }
        }
        finally { open.disabled = false; }
      });
      stored.append(tag, open);
    } else setPreview(stored, null, "Saved");
    pair.append(selected, stored);
    row.append(pair);
    const summary = document.createElement("div"); summary.className = "doc-file-summary"; summary.hidden = !saved;
    const filename = document.createElement("span"); filename.className = "doc-file-summary-name"; filename.textContent = saved?.filename || "No document saved";
    const preview = document.createElement("button"); preview.type = "button"; preview.className = "secondary icon-only doc-summary-preview"; preview.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
    const previewLabel = document.createElement("span"); previewLabel.className = "button-label"; previewLabel.textContent = "Preview"; preview.append(previewLabel);
    preview.disabled = !saved; preview.setAttribute("aria-label", saved ? "Preview saved document" : "No document to preview"); preview.title = preview.getAttribute("aria-label");
    preview.addEventListener("click", async () => {
      if (row._file) { showFullscreenPreview(row._file); return; }
      if (row._pages?.length) { showFullscreenPreview(row._pages[0]); return; }
      if (!row._savedDocument) return;
      preview.disabled = true;
      try {
        await withLoadingBarrier("Loading preview", "Please wait while we load this document preview.", async () => {
          const blob = await request(`/api/upload-portal/customers/${customer._id}/documents/${category}`, {}, true);
          const savedFile = new File([blob], row._savedDocument.filename, {type:row._savedDocument.contentType || blob.type});
          await showFullscreenPreview(savedFile, row._savedDocument);
        });
      } catch(error) {
        preview.title = error.message || "Preview unavailable";
        row._lastDocumentErrorCode = error.code;
        markSavedDocumentUnavailable(customer, document.querySelector("#customerView"), row, category);
      }
      finally { preview.disabled = false; }
    });
    summary.append(filename, preview); row.append(summary); row._summaryPreviewButton = preview;
    addModifiedLabel(row, saved); row._selectedPreview = selected; row._savedDocument = saved || null; addFileDetails(row, saved);
  }
  function bulkFileAssignmentLabel(category, file) {
    if (!category) return "Unmatched";
    if (category === "form20" && (file.type?.startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(file.name || ""))) return "Form 20 photos";
    const categoryIndex = categories.findIndex(([id]) => id === category);
    if (categoryIndex < 0) return "Unmatched";
    const displayIndex = documentDisplayOrder.indexOf(category);
    return `${displayIndex >= 0 ? displayIndex + 1 : categoryIndex + 1}. ${categories[categoryIndex][1]}`;
  }
  function resetBulkAssignedRow(row, category, assignedFile) {
    if (!row) return;
    if (row._bulkAssignedFile === assignedFile) {
      row._file = null;
      row._bulkAssignedFile = null;
    }
    if (category === "form20" && Array.isArray(row._bulkAssignedPhotos) && row._bulkAssignedPhotos.includes(assignedFile)) {
      row._pages = (row._pages || []).filter(file => file !== assignedFile);
      row._bulkAssignedPhotos = row._bulkAssignedPhotos.filter(file => file !== assignedFile);
    }
    const state = row.querySelector(".doc-state");
    if (state) {
      state.textContent = category === "form20"
        ? (row._savedDocument ? "" : "Upload a PDF (3+ pages) or capture three photos")
        : (row._savedDocument ? "" : "Not selected");
    }
    if (category === "form20" && row._pages?.length) {
      state.textContent = `${row._pages.length} Form 20 photos selected`;
      void loadSelectedFilePreview(row, row._pages[0]);
    } else if (row._selectedPreview) setPreview(row._selectedPreview, null, "Selected");
  }
  function releaseBulkFilePreview(item) {
    const preview = item?.querySelector(".bulk-file-preview");
    if (preview?._url) {
      URL.revokeObjectURL(preview._url);
      preview._url = null;
    }
  }
  function setDocumentRowStatus(row, message) {
    if (!row) return;
    let state = row.querySelector(".doc-state");
    if (!state) {
      state = document.createElement("div");
      state.className = "doc-state";
      const title = row.querySelector(".doc-row-header");
      if (title) title.insertAdjacentElement("afterend", state);
      else row.prepend(state);
    }
    state.textContent = message;
  }
  function updateBulkQueueStatus(host) {
    const count = host?.querySelectorAll(".bulk-queue .bulk-file").length || 0;
    const message = count
      ? count + " loaded file" + (count === 1 ? " still needs" : "s still need") + " a document assignment or removal before saving."
      : "All loaded files are assigned or removed.";
    status(host?.querySelector(".bulk-status"), message);
  }
  async function setBulkFileAssignment(file, item, category, host, automatic = false) {
    const previousCategory = item.dataset.category || "";
    const select = item.querySelector(".bulk-file-category");
    const result = item.querySelector(".bulk-file-message");
    const restoreUnmatched = message => {
      if (select) select.value = previousCategory;
      if (result) result.textContent = message;
      return false;
    };
    if (category === previousCategory) {
      if (result) result.textContent = bulkFileAssignmentLabel(category, file);
      return Boolean(category);
    }
    const targetRow = category ? host.querySelector('[data-doc="' + category + '"]') : null;
    if (category && !targetRow) return restoreUnmatched("Document row is unavailable.");
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
    const isImage = file.type?.startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(file.name || "");
    if (category && automatic && targetRow._savedDocument) {
      return restoreUnmatched("Already has an uploaded document. Select this type to overwrite it, or choose another document row.");
    }
    if (category === "form20") {
      const alreadyHasDifferentFile = targetRow._file && targetRow._file !== file;
      const alreadyHasDifferentPages = isPdf && (targetRow._pages || []).length > 0;
      if (alreadyHasDifferentFile || alreadyHasDifferentPages) {
        return restoreUnmatched("Already has another file selected. Choose another document row.");
      }
      if (!isPdf && !isImage) return restoreUnmatched("Form 20 supports PDF or image files.");
    } else if (category && targetRow._file && targetRow._file !== file) {
      return restoreUnmatched("Already has another file selected. Choose another document row.");
    }
    if (previousCategory) {
      const previousRow = host.querySelector('[data-doc="' + previousCategory + '"]');
      if (previousRow?._bulkAssignedFile === file) resetBulkAssignedRow(previousRow, previousCategory, file);
      if (previousCategory === "form20" && previousRow?._bulkAssignedPhotos?.includes(file)) resetBulkAssignedRow(previousRow, previousCategory, file);
    }
    if (category === "form20") {
      if (isPdf) {
        targetRow._file = file;
        targetRow._bulkAssignedFile = file;
        targetRow._pages = [];
        targetRow._bulkAssignedPhotos = [];
        setDocumentRowStatus(targetRow, targetRow._savedDocument ? "Replacement selected" : "Form 20 file selected");
        await loadSelectedFilePreview(targetRow, file);
      } else {
        targetRow._pages = [...(targetRow._pages || []), file];
        targetRow._bulkAssignedPhotos = [...(targetRow._bulkAssignedPhotos || []), file];
        targetRow._file = null;
        setDocumentRowStatus(targetRow, targetRow._savedDocument ? "Replacement selected" : targetRow._pages.length + " Form 20 photos selected");
        if (targetRow._pages.length === 1) await loadSelectedFilePreview(targetRow, file);
      }
    } else if (category) {
      targetRow._file = file;
      targetRow._bulkAssignedFile = file;
      setDocumentRowStatus(targetRow, targetRow._savedDocument ? "Replacement selected" : "File selected");
      await loadSelectedFilePreview(targetRow, file);
    }
    item.dataset.category = category;
    if (category) {
      releaseBulkFilePreview(item);
      item.remove();
    } else {
      if (result) result.textContent = "Unmatched";
    }
    updateDocumentSaveButton(host);
    updateBulkQueueStatus(host);
    return Boolean(category);
  }
  async function queueFiles(files, host) {
    if (!(await ensureDocumentEditSession())) return;
    const queue = host.querySelector(".bulk-queue");
    for (const file of files) {
      const item = document.createElement("div");
      item.className = "bulk-file";
      const name = document.createElement("span");
      name.className = "bulk-file-name";
      name.textContent = file.name;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "quiet bulk-file-remove";
      setIconButton(remove, "close", "Remove file");
      const preview = document.createElement("div");
      preview.className = "file-preview bulk-file-preview";
      setPreview(preview, file, "Loaded");
      const select = document.createElement("select");
      select.className = "bulk-file-category";
      select.setAttribute("aria-label", "Document type for " + file.name);
      select.add(new Option("Unmatched", ""));
      categories.forEach(([id, label]) => {
        const displayIndex = documentDisplayOrder.indexOf(id);
        select.add(new Option((displayIndex >= 0 ? displayIndex + 1 : categories.findIndex(([category]) => category === id) + 1) + ". " + label, id));
      });
      const result = document.createElement("small");
      result.className = "bulk-file-message";
      const suggestedCategory = classifyFile(file.name);
      const initialCategory = categories.some(([id]) => id === suggestedCategory) ? suggestedCategory : "";
      item.dataset.category = "";
      item.append(name, preview, select, result, remove);
      queue.append(item);
      remove.addEventListener("click", () => {
        releaseBulkFilePreview(item);
        item.remove();
        updateDocumentSaveButton(host);
        updateBulkQueueStatus(host);
      });
      select.addEventListener("change", () => {
        void setBulkFileAssignment(file, item, select.value, host).catch(error => {
          select.value = item.dataset.category || "";
          result.textContent = error.message;
        });
      });
      select.value = initialCategory;
      if (initialCategory) {
        await setBulkFileAssignment(file, item, initialCategory, host, true);
      } else {
        result.textContent = "Unmatched. Choose a document type or remove this file.";
      }
    }
    updateDocumentSaveButton(host);
    updateBulkQueueStatus(host);
  }
  const actionIconSvg = {
    edit: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m18 6-12 12M6 6l12 12"/></svg>',
    camera: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M14 4h-4L8 6H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-4Z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    upload: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M12 18v-7m-3 3 3-3 3 3"/></svg>'
  };
  function setIconButton(button, icon, label) {
    if(icon==="edit")button.dataset.employeeAction="editCustomers";
    if(icon==="camera"||icon==="upload")button.dataset.employeeAction="uploadDocuments";
    button.classList.add("icon-only");
    button.setAttribute("aria-label", label);
    button.title = label;
    button.innerHTML = actionIconSvg[icon];
    const visibleLabel = document.createElement("span");
    visibleLabel.className = "button-label";
    visibleLabel.textContent = label;
    button.append(visibleLabel);
  }
  let customerEditLoading = false;
  async function openCustomerEdit(id, existingCustomer = null) {
    if (customerEditLoading || $("customerDialog").open) return;
    customerEditLoading = true;
    const sequence = navSequence;
    const loadingDialog = $("saveBarrier");
    const preventDismiss = event => event.preventDefault();
    loadingDialog?.addEventListener("cancel", preventDismiss);
    try {
      if (document.body.classList.contains("ndc-deny-editCustomers")) throw Error("Edit customer permission required.");
      const readySession = await withLoadingBarrier("Loading customer details…", "Please wait while we retrieve the customer details and prepare the edit form.", async () => {
        if (!(await ensureActiveSession())) {
          if (token) throw Error("Could not verify your session. Reconnect and retry.");
          return;
        }
        if (sequence !== navSequence) return;
        if (document.body.classList.contains("ndc-deny-editCustomers")) throw Error("Edit customer permission required.");
        if (!id) throw Error("Customer record unavailable.");
        const session = token;
        const active = () => token && token === session && sequence === navSequence;
        const customer = existingCustomer || (await request("/api/upload-portal/customers/" + encodeURIComponent(id))).customer;
        if (!active()) return;
        if (!customer?._id || String(customer._id) !== String(id)) throw Error("Customer record unavailable.");
        if (customer.branchId && ![...branchSelect.options].some(o => o.value === String(customer.branchId))) {
          await loadSettings();
          if (!active()) return;
          if (![...branchSelect.options].some(o => o.value === String(customer.branchId))) throw Error("Customer branch is unavailable. Refresh branches before editing.");
        }
        restorePurposeFieldStates();
        editingCustomerId = customer._id;
        editingCustomerPurpose = customer.customerPurpose || "tr-and-documents-upload";
        customerAccessories?.reset();if(customerAccessories)customerAccessories.root.hidden=true;
        $("customerForm").reset();
        if ($("manufacturer")) $("manufacturer").value = configuredManufacturer;
        $("customerPurpose").value = editingCustomerPurpose;
        if (customer.branchId) branchSelect.value = String(customer.branchId);
        await loadFinancierOptions(customer.financerName||"");
        if (!active()) return;
        if (document.body.classList.contains("ndc-deny-editCustomers")) throw Error("Edit customer permission required.");
        for (const key of ["specialNumberSelection", "customerName", "registrationNumber", "careOfName", "dateOfBirth", "birthYear", "gender", "relationshipType", "stateName", "ownershipType", "chassisNumber", "engineNumber", "mobileNumber", "alternateMobileNumber", "email", "panNumber", "aadhaarNumber", "addressFillType", "houseNumber", "villageTown", "landmark", "pincode", "paymentMode", "financerName", "insuranceType", "insuranceCompany", "insurancePolicyNumber", "insuranceStartDate", "ownerCategory", "applicationNumber", "invoiceNumber", "invoiceDate", "saleDate", "vehicleModel", "variant", "manufacturer", "vehicleColor", "manufacturingMonthYear", "hsnCode", "fuelType", "hypothecationStatus", "purchaseAmount", "exShowroomPrice", "invoiceAmount", "onRoadPrice", "insuranceAmount", "roadTax", "registrationCharges"]) $(key).value = customer[key] ?? (key === "ownershipType" ? "Individual" : key === "addressFillType" ? "2" : key === "insuranceType" ? "2" : key === "ownerCategory" ? "7" : "");
        for (const field of financeFields) field.value = customer[field.id] ?? "";
        $("stateName").value = customer.stateName || "Telangana";
        syncDistrictOptions(customer.districtCode || "");
        syncMandalOptions(customer.talukaCode, customer.talukaName);
        $("aadhaarNumber").value = formatAadhaar($("aadhaarNumber").value);
        syncFinancerField();
        syncAddressFields();
        syncCustomerPurpose();
        updateVehicleTaxPreview();
        $("dialogEyebrow").textContent = "EDIT CUSTOMER";
        $("dialogTitle").textContent = "Edit customer";
        $("customerFormSubmit").textContent = "Save changes";
        status($("createStatus"), "");
        return session;
      });
      if (readySession && token === readySession && sequence === navSequence) $("customerDialog").showModal();
    } catch (error) {
      if (sequence === navSequence) void workspaceDialog(error.message || "Unable to open customer editor. Retry.", { title: "Edit customer" });
    } finally {
      loadingDialog?.removeEventListener("cancel", preventDismiss);
      customerEditLoading = false;
    }
  }
  window.NdcEditCustomer = id => openCustomerEdit(id);
  function renderCustomer(customer) {
    const host = $("customerView"); host.replaceChildren(); host.hidden = false;
    const head = document.createElement("div"); head.className = "customer-heading";
    const titleBlock = document.createElement("div"); titleBlock.className = "customer-title-block"; const title = document.createElement("h2"); title.textContent = customer.customerName + " - " + customer.chassisNumber;
    const created = document.createElement("p"); created.className = "customer-created-date"; created.textContent = `Customer ID: ${customer.customerCode||"ID pending"} · Created ${formatRecordCreatedAt(customer.createdAt)}` + (customer.createdBy ? ` · By ${customer.createdBy}` : "") + (customer.modifiedBy ? ` · Last modified by ${customer.modifiedBy}` : ""); titleBlock.append(title, created);
    const controls = document.createElement("div"); controls.className = "customer-controls";
    const edit = document.createElement("button"); edit.type = "button"; edit.className = "quiet"; setIconButton(edit, "edit", "Edit details"); edit.addEventListener("click",()=>openCustomerEdit(customer._id, customer));
    const close = document.createElement("button"); close.type = "button"; close.className = "quiet"; setIconButton(close, "close", "Close customer"); close.addEventListener("click", () => {
      if (!hasUnsavedEditorChanges(host)) {
        closeCustomerEditor(host);
        return;
      }
      pendingCloseHost = host;
      $("discardChangesDialog").showModal();
    }); controls.append(edit, close); head.append(titleBlock, controls); host.append(head);
    const fields = document.createElement("div"); fields.className = "customer-fields"; const savedAddress = [["House number", customer.houseNumber], ["Building", customer.buildingName], ["Street", customer.street], ["Village / town", customer.villageTown], ["Landmark", customer.landmark], ["Locality", customer.locality], ["Colony", customer.colony], ["Post office", customer.postOffice], ["State", customer.stateName || "Telangana"], ["District", customer.districtName], ["Pincode", customer.pincode], ["Mandal / taluka", customer.talukaName]].filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).join(", "); [["Address", savedAddress || customer.address], ["Date of birth", customer.dateOfBirth], ["Gender", customer.gender], ["Invoice", customer.invoiceNumber], ["Special number", customer.specialNumberSelection], ["Engine number", customer.engineNumber], ["Father / C/O / S/O", customer.careOfName], ["Mobile", customer.mobileNumber], ["PAN", customer.panNumber], ["Owner category", customer.ownerCategoryName], ["Cash or finance", customer.paymentMode], ["Financer", customer.financerName], ["Insurance type", customer.insuranceTypeName], ["Insurance company", customer.insuranceCompanyName], ["Insurance policy no.", customer.insurancePolicyNumber], ["Insurance start date", customer.insuranceStartDate], ["HP", customer.hp], ["Application no.", customer.applicationNumber],
      ...financeFields.map(field => [field.labels[0].querySelector(".customer-field-heading > span").textContent, customer[field.id]])
    ].forEach(([label, value]) => { if (value) { const span = document.createElement("span"); span.textContent = `${label}: ${value}`; fields.append(span); } }); host.append(fields);
    const retention = getDocumentRetentionInfo({permissions:{savedDocumentsExpiry}});
    if (retention.permanent) {
      const expires = document.createElement("section");
      expires.className = "customer-expiry customer-expiry-permanent";
      expires.setAttribute("aria-label", retention.title);
      const shield = document.createElement("span");
      shield.className = "customer-expiry-shield";
      shield.setAttribute("aria-hidden", "true");
      shield.innerHTML = '<svg viewBox="0 0 24 24" focusable="false"><path d="M12 3 20 6v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="m8.5 12 2.2 2.2 4.8-5"/></svg>';
      const copy = document.createElement("span");
      copy.className = "customer-expiry-copy";
      const title = document.createElement("strong");
      title.textContent = retention.title;
      const description = document.createElement("span");
      description.textContent = retention.description;
      copy.append(title, description);
      expires.append(shield, copy);
      host.append(expires);
    } else {
      const expires = document.createElement("p");
      expires.className = "customer-expiry muted";
      expires.textContent = retention.description;
      host.append(expires);
    }
    const bulk = document.createElement("details"); bulk.className = "bulk-upload"; bulk.tabIndex = 0; bulk.open = window.matchMedia("(max-width:680px)").matches; bulk.setAttribute("aria-label", "Add multiple documents");
    const bulkHeading = document.createElement("summary"); bulkHeading.className = "bulk-upload-heading";
    const bulkIcon = document.createElement("span"); bulkIcon.className = "bulk-upload-icon"; bulkIcon.setAttribute("aria-hidden", "true"); bulkIcon.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 16V4m-5 5 5-5 5 5"/><path d="M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></svg>';
    const bulkCopy = document.createElement("div"); bulkCopy.className = "bulk-upload-copy";
    const bulkTitle = document.createElement("strong"); bulkTitle.textContent = "Add multiple documents";
    const bulkHint = document.createElement("span"); bulkHint.textContent = "Drop files here or choose them from your device. Filenames help suggest document rows.";
    bulkCopy.append(bulkTitle, bulkHint); bulkHeading.append(bulkIcon, bulkCopy);
    const picker = document.createElement("input"); picker.type = "file"; picker.multiple = true; picker.accept = "image/*,.pdf"; picker.className = "bulk-picker"; picker.setAttribute("aria-label", "Choose multiple documents");
    const chooseFiles = document.createElement("button"); chooseFiles.type = "button"; chooseFiles.className = "secondary bulk-choose";
    chooseFiles.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M12 18v-7m-3 3 3-3 3 3"/></svg><span>Choose files</span>';
    chooseFiles.addEventListener("click", async event => { event.stopPropagation(); if (await ensureActiveSession()) picker.click(); });
    const dropzone = document.createElement("div"); dropzone.className = "bulk-upload-dropzone";
    const dropPrompt = document.createElement("span"); dropPrompt.className = "bulk-upload-prompt"; dropPrompt.textContent = "Tap anywhere here to browse, or drag files into this box";
    dropzone.append(dropPrompt, chooseFiles);
    const queue = document.createElement("div"); queue.className = "bulk-queue"; const bulkStatus = document.createElement("p"); bulkStatus.className = "status bulk-status";
    bulk.append(bulkHeading, dropzone, picker, queue, bulkStatus);
    dropzone.addEventListener("click", async event => { if (event.target !== chooseFiles && !event.target.closest("button") && await ensureActiveSession()) picker.click(); });
    bulk.addEventListener("dragover", event => { event.preventDefault(); bulk.classList.add("dragging"); });
    bulk.addEventListener("dragleave", () => bulk.classList.remove("dragging"));
    bulk.addEventListener("drop", event => { event.preventDefault(); bulk.classList.remove("dragging"); void queueFiles([...event.dataTransfer.files], host).catch(error => status(bulkStatus, error.message, "error")); });
    picker.addEventListener("change", () => { const files = [...picker.files]; picker.value = ""; void queueFiles(files, host).catch(error => status(bulkStatus, error.message, "error")); }); host.append(bulk);
    const toolbar = document.createElement("div"); toolbar.className = "doc-toolbar";
    const label = document.createElement("strong"); label.textContent = "VAHAN documents";
    const count = document.createElement("span"); count.className = "muted"; count.textContent = Object.keys(customer.documents || {}).length + " of 12 saved";
    const zipEnabled = Object.keys(customer.documents || {}).length > 0;
    const zipStatus = document.createElement("span"); zipStatus.className = "status zip-share-status"; zipStatus.setAttribute("role", "status"); zipStatus.hidden = true;
    const zip = document.createElement("button"); zip.type = "button"; zip.className = "secondary zip-download"; zip.textContent = "Download ZIP"; zip.disabled = !zipEnabled;
    const shareZip = document.createElement("button"); shareZip.type = "button"; shareZip.className = "secondary zip-share"; shareZip.textContent = "Share ZIP"; shareZip.disabled = !zipEnabled;
    const setZipBusy = busy => { zip.disabled = busy || !zipEnabled; shareZip.disabled = busy || !zipEnabled; };
    zip.addEventListener("click", async () => {
      setZipBusy(true); zip.textContent = "Preparing ZIP…"; zipStatus.hidden = false; status(zipStatus, "Preparing customer ZIP…");
      try {
        const blob = await request("/api/upload-portal/customers/" + customer._id + "/documents.zip", {}, true);
        downloadBlob(blob, safeFilenamePart(customer.customerName) + "_" + safeFilenamePart(customer.chassisNumber) + ".zip");
        status(zipStatus, "Customer ZIP downloaded.", "success");
      } catch (error) { zipStatus.hidden = false; status(zipStatus, error.message, "error"); }
      finally { zip.textContent = "Download ZIP"; setZipBusy(false); }
    });
        shareZip.addEventListener("click", async () => {
      setZipBusy(true); shareZip.textContent = "Preparing ZIP…"; zipStatus.hidden = false; status(zipStatus, "Preparing customer ZIP…");
      let blob = null;
      const filename = safeFilenamePart(customer.customerName) + "_" + safeFilenamePart(customer.chassisNumber) + ".zip";
      try {
        blob = await request("/api/upload-portal/customers/" + customer._id + "/documents.zip", {}, true);
        const file = new File([blob], filename, {type:"application/zip"});
        const supportsFileShare = typeof navigator.share === "function" && (!navigator.canShare || navigator.canShare({files:[file]}));
        if(typeof window.NdcDownload?.shareZip === "function"){
          const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});
          await new Promise((resolve,reject)=>{
            const timer=setTimeout(()=>{delete window.ndcNativeShareResult;reject(new Error("Native sharing timed out"));},45000);
            window.ndcNativeShareResult=ok=>{clearTimeout(timer);delete window.ndcNativeShareResult;ok?resolve():reject(new Error("Unable to open Android sharing sheet"));};
            try{window.NdcDownload.shareZip(data,filename,customer.customerName+" documents");}catch(e){clearTimeout(timer);delete window.ndcNativeShareResult;reject(e);}
          });
          status(zipStatus,"Android sharing sheet opened.","success");
        } else if (supportsFileShare) {
          await navigator.share({files:[file], title:customer.customerName + " documents", text:"VAHAN customer documents"});
          status(zipStatus, "ZIP shared successfully.", "success");
        } else {
          downloadBlob(blob, filename);
          status(zipStatus, "Direct ZIP sharing is unavailable here. The ZIP was downloaded; share it from your Downloads app.", "success");
        }
      } catch (error) {
        if (error.name === "AbortError") status(zipStatus, "Sharing canceled.");
        else if (blob && ["NotAllowedError","SecurityError"].includes(error.name)) {
          downloadBlob(blob, filename);
          status(zipStatus, "The browser blocked direct sharing. The ZIP was downloaded; share it from your Downloads app.", "success");
        } else status(zipStatus, error.message, "error");
      } finally { shareZip.textContent = "Share ZIP"; setZipBusy(false); }
    });
    const missingLabel=document.createElement("label");missingLabel.style.cssText="display:flex;align-items:center;gap:6px";
    const missing=document.createElement("input");missing.type="checkbox";missing.className="ndc-missing-filter";missing.addEventListener("change",()=>applyMissingFilter(host));missingLabel.append(missing,document.createTextNode("Missing documents only"));
    toolbar.append(label, count, missingLabel, shareZip, zip, zipStatus); host.append(toolbar);
    window.NDCVehicleReports?.mountCustomer({ customer, toolbar, request, downloadBlob, onEdit: () => edit.click() });
    window.NdcAccessories?.mountCustomer({customer,toolbar,request,downloadBlob});
    const list = document.createElement("div"); list.className = "doc-list";
    documentDisplayOrder.filter(id => id !== "form20").forEach(id => {
      const name = categories.find(([category]) => category === id)?.[1] || id;
      const row = document.createElement("section"); row.className = "doc-row"; row.dataset.doc = id; row._documentName = name; const titleText = (documentDisplayOrder.indexOf(id) + 1) + ". " + name; const state = document.createElement("div"); state.className = "doc-state"; const saved = customer.documents?.[id]; state.textContent = saved ? "" : "Not selected"; if (saved) state.classList.add("saved"); row.append(createDocTitleRow(titleText, saved), state); addPreviewPair(row, customer, id, saved);
      let addressTypeSelect = null, aadhaarCaptureHint = null, aadhaarCaptureControls = null;
      if (id === "address-proof") {
        const select = document.createElement("select"); select.className = "subcat"; select.dataset.subcategory = "true"; select.innerHTML = '<option value="">Choose address proof type</option>'; addressTypes.forEach(type => { const option = document.createElement("option"); option.value = type; option.textContent = type; select.append(option); }); if (saved?.subcategory) select.value = saved.subcategory; addressTypeSelect = select;
        aadhaarCaptureHint = document.createElement("p"); aadhaarCaptureHint.className = "aadhar-capture-hint muted"; aadhaarCaptureHint.textContent = "Optional: capture Aadhaar front and back to save them together as one PDF."; aadhaarCaptureHint.hidden = true;
        aadhaarCaptureControls = document.createElement("div"); aadhaarCaptureControls.className = "doc-actions native-capture-group aadhaar-native-capture"; aadhaarCaptureControls.hidden = true;
        addNativeMultiPhotoCapture(aadhaarCaptureControls, row, {
          labels:["Front side", "Back side"], documentName:"Aadhaar", saveLabel:"Combine and save Aadhaar PDF",
          onSave:(photos, progress) => saveCapturedAadhaar(customer, host, row, photos, progress)
        });
        row.append(select, aadhaarCaptureHint, aadhaarCaptureControls);
      }
      const actions = document.createElement("div"); actions.className = "doc-actions"; const camera = document.createElement("button"); camera.type = "button"; camera.className = "secondary"; setIconButton(camera, "camera", "Camera"); camera.addEventListener("click", () => safeFileInput(id, true)); const browse = document.createElement("button"); browse.type = "button"; browse.className = "secondary"; setIconButton(browse, "upload", "Upload"); browse.addEventListener("click", () => safeFileInput(id, false)); actions.append(camera, browse);
      // Preview remains available through the selected/saved browser preview panels.
      if (id === "address-proof") {
        const updateAadhaarOption = () => { const visible = addressTypeSelect.value === "Aadhaar"; aadhaarCaptureControls.hidden = !visible; aadhaarCaptureHint.hidden = !visible; };
        addressTypeSelect.addEventListener("change", async () => {
          if (!(await ensureDocumentEditSession())) {
            addressTypeSelect.value = addressTypeSelect.dataset.savedValue || "";
            return;
          }
          addressTypeSelect.dataset.savedValue = addressTypeSelect.value;
          updateAadhaarOption();
        });
        addressTypeSelect.dataset.savedValue = addressTypeSelect.value;
        updateAadhaarOption();
      }
      const remove = document.createElement("button"); remove.type = "button"; remove.className = "danger doc-delete-action"; setIconButton(remove, "trash", "Delete"); remove.addEventListener("click", async () => { if (row._file || row._pages?.length || row._nativeCameraPhotos?.some(Boolean)) { row._file = null; row._pages = []; row._nativeCameraPhotos = []; setPreview(row._selectedPreview, null, "Selected"); state.textContent = row._savedDocument ? "" : "Not selected"; state.classList.toggle("saved", Boolean(row._savedDocument)); updateDocumentRowDeleteButton(row); updateDocumentSaveButton(host); return; } const currentSaved = row._savedDocument; if (!currentSaved || !(await workspaceDialog(`Delete ${name} from this customer record?`,{title:"Confirm deletion",confirmLabel:"Delete",cancelLabel:"Cancel",danger:true}))) return; remove.disabled = true; try { await withLoadingBarrier(`Deleting ${name}`, `Please wait. Deleting ${name} from this customer record.`, async () => { await request(`/api/upload-portal/customers/${customer._id}/documents/${id}`, { method: "DELETE" }); }); await openCustomer(customer._id); } catch (error) { await workspaceDialog(error.message,{title:"Unable to delete document"}); updateDocumentRowDeleteButton(row); } }); actions.append(remove);
      row.append(actions); updateDocumentRowDeleteButton(row); list.append(row);
    });
    const form20 = document.createElement("section"); form20.className = "doc-row full"; form20.dataset.doc = "form20"; form20._documentName = "Form 20 (Finance)"; const saved20 = customer.documents?.form20; form20._savedDocument = saved20 || null; const ftitle = createDocTitleRow("Form 20 (Finance)", saved20); const fstate = document.createElement("div"); fstate.className = `doc-state${saved20 ? " saved" : ""}`; fstate.textContent = saved20 ? "" : "Upload a PDF (3+ pages) or capture three photos"; form20.append(ftitle, fstate); addPreviewPair(form20, customer, "form20", saved20);
    const form20Actions = document.createElement("div"); form20Actions.className = "doc-actions form20-actions form20-action-strip";
    const form20CaptureControls = document.createElement("div"); form20CaptureControls.className = "doc-actions native-capture-group"; form20CaptureControls.hidden = !window.matchMedia("(max-width:680px)").matches;
    addNativeMultiPhotoCapture(form20CaptureControls, form20, {
      labels:["Page 1", "Page 2", "Page 3"], documentName:"Form 20", saveLabel:"Combine and save Form 20 PDF",
      onSave:(photos, progress) => saveCapturedForm20(customer, host, form20, photos, progress)
    });
    form20Actions.append(form20CaptureControls);
    const choose20 = document.createElement("button"); choose20.type = "button"; choose20.className = "secondary"; setIconButton(choose20, "upload", "Upload");
    choose20.addEventListener("click", async () => { if (!(await ensureDocumentEditSession())) return; const input = document.createElement("input"); input.type = "file"; input.accept = "application/pdf,image/*"; input.multiple = true; input.addEventListener("change", async () => {
      if (!(await ensureDocumentEditSession())) return;
      const files = [...(input.files || [])]; const pdfs = files.filter(file => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"));
      if (pdfs.length) { if (pdfs.length !== 1 || files.length !== 1) { status($("saveStatus"), "Choose one Form 20 PDF by itself.", "error"); return; } form20._file = pdfs[0]; form20._pages = []; form20.querySelector(".doc-state").textContent = form20._savedDocument ? "Replacement selected" : "Form 20 file selected"; updateDocumentSaveButton(host); await loadSelectedFilePreview(form20, pdfs[0]); }
      else { form20._file = null; form20._pages = files.slice(0, 30); form20.querySelector(".doc-state").textContent = files.length ? `${files.length} Form 20 photos selected` : "Upload a PDF (3+ pages) or capture three photos"; updateDocumentSaveButton(host); if (files[0]) await loadSelectedFilePreview(form20, files[0]); else setPreview(form20._selectedPreview, null, "Selected"); }
    }); input.click(); });
    form20Actions.append(choose20);
    const delete20 = document.createElement("button"); delete20.type = "button"; delete20.className = "danger doc-delete-action"; setIconButton(delete20, "trash", "Delete"); delete20.addEventListener("click", async () => { if (form20._file || form20._pages?.length) { form20._file = null; form20._pages = []; setPreview(form20._selectedPreview, null, "Selected"); fstate.textContent = form20._savedDocument ? "" : "Upload a PDF (3+ pages) or capture three photos"; fstate.classList.toggle("saved", Boolean(form20._savedDocument)); updateDocumentRowDeleteButton(form20); updateDocumentSaveButton(host); return; } const currentSaved = form20._savedDocument; if (!currentSaved || !(await workspaceDialog("Delete Form 20 from this customer record?",{title:"Confirm deletion",confirmLabel:"Delete",cancelLabel:"Cancel",danger:true}))) return; delete20.disabled = true; try { await withLoadingBarrier("Deleting Form 20 (Finance)", "Please wait. Deleting Form 20 (Finance) from this customer record.", async () => { await request(`/api/upload-portal/customers/${customer._id}/documents/form20`, { method:"DELETE" }); }); await openCustomer(customer._id); } catch(error) { await workspaceDialog(error.message,{title:"Unable to delete document"}); updateDocumentRowDeleteButton(form20); } }); form20Actions.append(delete20); form20.append(form20Actions); updateDocumentRowDeleteButton(form20);
    const form20Section = document.createElement("section"); form20Section.className = "form20-section"; form20Section.setAttribute("aria-labelledby", "form20SectionTitle");
    const form20SectionTitle = document.createElement("h2"); form20SectionTitle.id = "form20SectionTitle"; form20SectionTitle.className = "form20-section-title"; form20SectionTitle.textContent = "Form 20 document";
    form20Section.append(form20SectionTitle, form20);
    host.append(list, form20Section);
    const bar = document.createElement("div"); bar.className = "save-bar"; const result = document.createElement("p"); result.id = "saveStatus"; result.className = "status save-description"; result.textContent = "Select files to save (up to 12)."; const save = document.createElement("button"); save.type = "button"; save.className = "primary"; save.textContent = "Save selected"; save.disabled = true; save.addEventListener("click", () => saveDocuments(customer, host, save)); bar.append(result, save); host.append(bar); updateDocumentSaveButton(host);
  }
  function scrollToMobileAddressProof(host) {
    if (!window.matchMedia("(max-width:680px)").matches) return;
    const addressProof = host.querySelector('[data-doc="address-proof"]');
    const heading = host.querySelector(".customer-heading");
    if (!addressProof || !heading) return;

    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (host.hidden || !addressProof.isConnected) return;
      const headingOffset = parseFloat(getComputedStyle(heading).top) || 0;
      const top = window.scrollY + addressProof.getBoundingClientRect().top
        - headingOffset - heading.getBoundingClientRect().height - 12;
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: Math.max(0, top), behavior: reduceMotion ? "instant" : "smooth" });
    }));
  }
  async function openCustomer(id, { scrollToAddressProof = false } = {}) {
    let loaded = false;
    await withLoadingBarrier("Loading upload panel", "Please wait while we load the customer upload panel.", async () => {
      try {
        const data = await request(`/api/upload-portal/customers/${id}`);
        currentCustomer = data.customer;
        renderCustomer(currentCustomer);
        loaded = true;
      } catch (error) { status($("searchStatus"), error.message, "error"); }
    });
    if (loaded && scrollToAddressProof) scrollToMobileAddressProof($("customerView"));
  }
  async function saveDocuments(customer, host, button) {
    if (!hasPendingDocumentChanges(host)) return;
    const localOnly = canWorkOffline() && (button.textContent.trim() === "Save on Device" || cloudUnreachable || !navigator.onLine);
    button.disabled = true;
    if (!localOnly && !(await ensureActiveSession()) && !(canWorkOffline() && cloudUnreachable)) {
      updateDocumentSaveButton(host); return;
    }
    setSaveBarrier(true);
    const result = $("saveStatus");
    const saveDocument = (path, options) => localOnly ? queueNativeUpload(path, options) : request(path, options);
    let saved = 0, queued = 0;
    const failures = [];
    const recordOutcome = (outcome, row, category) => {
      if (outcome?.ndcQueued) { queued++; markQueuedDocumentRow(row); }
      else {
        saved++;
        if (row && category && outcome) updateSavedDocumentRow(customer, host, row, category, outcome);
      }
    };
    for (const [category] of categories.filter(([id]) => id !== "form20")) {
      const row = host.querySelector('[data-doc="' + category + '"]');
      const file = row?._file;
      if (!file) continue;
      const subcategory = row.querySelector("[data-subcategory]")?.value || "";
      if (category === "address-proof" && !subcategory) { failures.push("Address Proof: select a type."); continue; }
      try {
        status(result, "Preparing " + row.querySelector("h3").textContent + "…");
        const prepared = await prepareUploadFile(file, category);
        const outcome = await saveDocument("/api/upload-portal/customers/" + customer._id + "/documents/" + category, {
          method: "PUT",
          headers: {
            "Content-Type": "application/octet-stream",
            "X-NDC-Original-Type": file.type || "application/octet-stream",
            "X-NDC-Upload-Type": prepared.type || file.type,
            "X-NDC-Original-Filename": file.name,
            "X-NDC-Original-Size": String(file.size),
            "X-NDC-Original-Last-Modified": String(file.lastModified || Date.now()),
            ...(file.ndcSmartScan ? {"X-NDC-Processed":"smartscan-v1"} : {}),
            ...(subcategory ? {"X-NDC-Subcategory":subcategory} : {})
          },
          body: prepared
        });
        recordOutcome(outcome, row, category);
      } catch (error) { failures.push(row.querySelector("h3").textContent + ": " + error.message); }
    }
    const form20Row = host.querySelector('[data-doc="form20"]');
    const form20File = form20Row?._file;
    const pages = form20Row?._pages || [];
    const saveForm20 = async (prepared, original) => {
      const outcome = await saveDocument("/api/upload-portal/customers/" + customer._id + "/documents/form20", {
        method:"PUT",
        headers: {
          "Content-Type":"application/octet-stream",
          "X-NDC-Original-Type":original.type || "application/pdf",
          "X-NDC-Upload-Type":prepared.type || original.type,
          "X-NDC-Original-Filename":original.name,
          "X-NDC-Original-Size":String(original.size),
          "X-NDC-Original-Last-Modified":String(original.lastModified || Date.now())
        },
        body:prepared
      });
      recordOutcome(outcome, form20Row, "form20");
      if (autoForm20AsInspection) {
        try {
          const copy = await copyForm20ToInspection(customer, prepared, original);
          recordOutcome(copy, host.querySelector('[data-doc="inspection"]'), "inspection");
        } catch (error) { failures.push("Form 20 Inspection copy: " + error.message); }
      }
    };
    if (form20File) {
      try {
        status(result, "Preparing Form 20 PDF…");
        await saveForm20(await prepareUploadFile(form20File, "form20"), form20File);
      } catch (error) { failures.push("Form 20: " + error.message); }
    }
    if (pages.length) {
      if (pages.length < 3) failures.push("Form 20: choose or capture at least three photos.");
      else {
        try {
          status(result, "Combining Form 20 photos into one PDF…");
          const form20Pdf = await createCapturedPhotoPdf(pages, safeFilenamePart(customer.customerName) + "_form20.pdf", MAX_FORM20_UPLOAD_BYTES, "Form 20");
          await saveForm20(await prepareUploadFile(form20Pdf, "form20"), form20Pdf);
        } catch (error) { failures.push("Form 20: " + error.message); }
      }
    }
    try {
      if (queued) {
        const summary = queued + " saved securely on device, pending cloud sync."
          + (saved ? " " + saved + " already saved to cloud." : "")
          + (failures.length ? " " + failures.join(" ") : "");
        status(result, summary, failures.length ? "error" : "success");
      } else if (failures.length || localOnly || cloudUnreachable) {
        status(result, failures.join(" ") || "No documents were saved. Please retry.", "error");
      } else {
        const updated = await request("/api/upload-portal/customers/" + customer._id);
        currentCustomer = updated.customer;
        renderCustomer(currentCustomer);
        refreshCustomerSummary(currentCustomer);
        status($("saveStatus"), failures.length ? saved + " saved. " + failures.join(" ")
          : saved ? saved + " document" + (saved === 1 ? "" : "s") + " saved and prepared for VAHAN."
          : "No new documents selected.", failures.length ? "error" : "success");
      }
    } catch (error) {
      status(host.querySelector("#saveStatus") || result, error.message, "error");
    } finally {
      if (saved && apkShell && apkProfile?.isSubUser) void apkRefreshEmployeeActivity();
      setSaveBarrier(false);
      updateDocumentSaveButton(host);
      refreshOfflineQueue();
    }
  }
  window.ndcRestoreWorkspaceInput = () => {
    if(document.hidden)return;
    const barrier=$("saveBarrier");
    if(loadingBarrierDepth===0 && barrier && (barrier.open || !barrier.hidden || document.body.classList.contains("save-active")))setSaveBarrier(false);
    const view=$("appView");
    view?.getAnimations?.().filter(a=>a.id==="ndc-nav").forEach(a=>a.cancel());
    window.dispatchEvent(new Event("resize"));
  };
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) window.ndcRestoreWorkspaceInput();
    if (!document.hidden) refreshOfflineQueue();
    if (!document.hidden && token && sessionExpiry && Date.now() >= sessionExpiry) expireSession();
    else if(!document.hidden&&apkShell&&apkProfile?.isSubUser&&!$("appView").hidden)void apkRefreshEmployeeActivity();
  });
  function closeDialogFromAndroidBack(dialog) {
    const cancel = new Event("cancel", { cancelable: true });
    if (dialog.dispatchEvent(cancel)) dialog.close();
  }
  window.ndcHandleAndroidBack = () => {
    const scanEditor = document.querySelector(".ndc-scan-dialog[open]");
    if (scanEditor) { scanEditor.querySelector('[data-action="cancel"]')?.click(); return true; }

    const nativePreview = document.querySelector(".native-preview-dialog[open]");
    if (nativePreview) { nativePreview.querySelector(".native-preview-close")?.click(); return true; }

    const discardDialog = $("discardChangesDialog");
    if (discardDialog?.open) { $("keepEditing").click(); return true; }

    const messageDialog=document.querySelector(".ndc-workspace-message[open]");
    if(messageDialog){closeDialogFromAndroidBack(messageDialog);return true;}
    const customerDialog = $("customerDialog");
    if (customerDialog?.open) { closeDialogFromAndroidBack(customerDialog); return true; }

    const otherDialogs = [...document.querySelectorAll("dialog[open]")];
    if (otherDialogs.length) { closeDialogFromAndroidBack(otherDialogs[otherDialogs.length - 1]); return true; }

    const customerView = $("customerView");
    if (customerView && !customerView.hidden) {
      const closeCustomer = customerView.querySelector('.customer-controls button[aria-label="Close customer"]');
      if (closeCustomer) { closeCustomer.click(); return true; }
    }
    if(apkShell && !$("appView").hidden && apkTab!=="home"){if(apkTab==="settings"||apkTab==="general")apkShowAccount();else showWorkspace();return true;}
    return false;
  };
  if(apkShell) {
    apkInit();
    window.addEventListener("online", () => { cloudUnreachable = false; updateDocumentSaveButton($("customerView")); try { window.NdcDownload?.scheduleOfflineSync?.(); } catch (_) {} refreshOfflineQueue(); });
    window.addEventListener("offline", () => { cloudUnreachable = true; updateDocumentSaveButton($("customerView")); refreshOfflineQueue(); });
    setInterval(() => { if (!document.hidden && apkProfile) refreshOfflineQueue(); }, 15000);
  }
  void validate();
})();


