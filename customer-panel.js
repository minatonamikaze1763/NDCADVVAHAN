/* NDC Customer Portal — Standalone Dashboard */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const API_BASE = "https://server.nextdimensioncustoms.in";

  const TOKEN_KEY = "ndc_customer_panel_token";
  let dashboardData = null;
  let accountPlans = [];
  let extraDevicesData = null;
  let activeSection = "overview";
  let redirecting = false;
  let logoutInProgress = false;
  let paymentBusy = false;
  let appliedOffer = null, offerWidget = null, cloudAppliedOffer = null, cloudOfferWidget = null;
  const planDevices = (account, plan) => Math.min(20, plan.maxDevices + Math.max(0, ...(account?.offerBenefits || []).filter(b => b.planId === plan.id && (b.retainDevicesOnRenewal || Date.parse(b.expiresAt) > Date.now() + serverClockOffset)).map(b => Number(b.extraDevices) || 0)));
  let serverClockOffset = 0;

  function isErpBillingAccount(data) {
    const sub = data?.dealerSphere || {}, workspace = data?.workspace || data?.account?.workspace || {};
    // Explicit ERP trials and subscriptions remain ERP accounts after expiry, even with a separate VAHAN plan.
    return Boolean(sub.isDemo || sub.active || sub.expiresAt || workspace.dealerSphereExpiresAt ||
      data?.account?.dealerSphereExpiresAt || (workspace.erp && !workspace.legacy) ||
      ((workspace.legacy || sub.legacyWorkspaceCustomer) && !data?.account?.plan?.name));
  }
  function renderErpDeviceLoginPolicy(data) {
    const sub = data.dealerSphere || {}, account = data.account || {};
    const allocations = sub.planAllocations || sub.allocations || {};
    const sessions = data.cloudWorkspaceDevices || {};
    const metric = (label, value) => `<article class="ndc-stat"><span>${esc(label)}</span><strong>${esc(value ?? "—")}</strong></article>`;
    return `<section class="ndc-panel-card"><h2>ERP Device Login Policy</h2>
      <p>Each employee has one active login at a time. Eligible TR Operator IDs include VAHAN extension access without a separate plan. Separately purchased VAHAN device entitlements remain independent.</p>
      <div class="ndc-stat-grid">
        ${metric("TR Operator IDs", allocations.trOperator)}
        ${metric("Other employee IDs", allocations.otherEmployee)}
        ${metric("Total employee IDs", allocations.totalEmployee ?? data.workspace?.employeeLimit ?? account.cloudLoginLimit)}
        ${metric("Included VAHAN extension logins", sub.includedExtensionLogins)}
        ${metric("Active ERP workspace sessions", sessions.activeCount)}
        ${metric("ERP workspace session capacity", sessions.maxDevices)}
        ${metric("Available workspace session slots", sessions.availableSlots)}
      </div><p>Session counts reflect the latest dashboard data. <a href="https://nextdimensioncustoms.in/dealersphere/policy/#permissions">Read the device login policy</a>.</p></section>`;
  }

  // Plan-level capability catalog. Actions still require their existing employee permissions,
  // dealership configuration and server-side entitlement checks.
  // The common ERP catalog is supplied by the public ndcserver endpoint.
  let publicErpCatalog = null;
  async function refreshErpCatalog() {
    try {
      const response = await fetch(API_BASE + "/api/public/dealersphere/features", { cache: "no-cache" });
      if (!response.ok) throw Error("Feature catalog unavailable");
      const catalog = await response.json();
      if (!Array.isArray(catalog.modules) || catalog.modules.length === 0) throw Error("Invalid ERP feature catalog");
      publicErpCatalog = catalog;
      try { sessionStorage.setItem("ndc-erp-feature-catalog-v1", JSON.stringify(catalog)); } catch (_) {}
      if (dashboardData && activeSection === "features") {
        const target = document.querySelector(".ndc-erp-feature-catalog");
        if (target) {
          const fresh = renderErpFeatureCatalog(buildErpFeatureCatalog(dashboardData));
          const replacement = document.createElement("div");
          replacement.innerHTML = fresh;
          const oldSummary = target.parentElement?.querySelector(".ndc-feature-summary");
          if (oldSummary) oldSummary.outerHTML = replacement.querySelector(".ndc-feature-summary")?.outerHTML || oldSummary.outerHTML;
          target.outerHTML = replacement.querySelector(".ndc-erp-feature-catalog")?.outerHTML || target.outerHTML;
        }
      }
    } catch (error) { console.warn("DealerSphere ERP catalog fetch failed:", error.message); }
  }
  try { const cached = sessionStorage.getItem("ndc-erp-feature-catalog-v1"); if (cached) { const parsed = JSON.parse(cached); if (Array.isArray(parsed.modules)) publicErpCatalog = parsed; } } catch (_) {}
  refreshErpCatalog();
  // These labels match the extension's server-side DEFAULT_SUBSCRIPTION_FEATURES.
  const VAHAN_FEATURE_LABELS = {
    smartDocumentRecognition: "Smart document recognition", automaticImageCompression: "Automatic image compression",
    automaticImageToPdfConvertion: "Automatic image-to-PDF conversion", automaticPdfCompression: "Automatic PDF compression",
    clarityPreservingCompression: "Clarity-preserving compression", automaticFileSizeOptimization: "Automatic file size optimization",
    automaticDocumentMatching: "Automatic document matching", automaticUpload: "Automatic document upload",
    automaticFileMovement: "Automatic file movement", automaticSubmission: "Automatic submission",
    skipSelectedUploads: "Skip selected uploads", manualDocumentAssignment: "Manual document assignment",
    zipDownload: "ZIP download", batchDocumentProcessing: "Batch document processing",
    uploadProgressTracking: "Upload progress tracking", uploadStatusMonitoring: "Upload status monitoring",
    customerPanelAccess: "Customer panel access", automaticUploadRecovery: "Upload recovery assistance",
    liveUploadActivityLogs: "Live upload activity logs", submissionSummary: "Readable submission summary",
    localApplicationDetails: "Locally saved application details", rtaOfficeSummary: "RTA office summary",
    autoCopySubmissionDetails: "Optional clipboard copy of application details"
  };

  function buildErpFeatureCatalog(data) {
    const account = data.account || {}, sub = data.dealerSphere || {}, workspace = data.workspace || account.workspace || {};
    if (!isErpBillingAccount(data) && !workspace.erp) return null;
    const explicit = sub.isDemo || Boolean(sub.expiresAt || workspace.dealerSphereExpiresAt || account.dealerSphereExpiresAt);
    const active = explicit ? sub.active === true : workspace.erp === true || sub.active === true || sub.legacyWorkspaceCustomer === true;
    const blocked = account.approved === false || account.disabled === true || account.banned === true;
    const status = blocked ? "Restricted" : active ? "Included" : "Expired";
    const modules = publicErpCatalog?.modules || [];
    const groups = modules.map(module => ({title: module.title, iconSvg: module.iconSvg, color: module.color, rows: module.features.map(label => ({label,status}))}));
    if (!groups.length) return {groups:[],includedCount:0,awaitingPlanDetails:false,loading:true};
    const entitlements = [];
    const group = name => { let g = entitlements.find(g => g.title === name); if (!g) { g = {title:name,iconSvg:modules.find(m=>m.title===name)?.iconSvg,rows:[]}; entitlements.push(g); } return g; };
    const add = (name,label,availability=status) => group(name).rows.push({label,status:availability});
    if (account.erpDocumentRetention === true) add("Customer Management","No automatic 30-day document deletion","Included");
    if (account.customerOCREnabled === true) add("Customer Management","Aadhaar and PAN Smart Scan (OCR)");
    if (account.isGoogleDriveAllowed === true) add("Customer Management","Google Drive integration (when connected)");
    const allocations = sub.planAllocations || sub.allocations;
    if (allocations) {
      add("Employee & Administration Management",allocations.trOperator + " TR Operator IDs");
      add("Employee & Administration Management",allocations.otherEmployee + " other employee IDs");
      add("Employee & Administration Management",allocations.totalEmployee + " total employee IDs");
      add("Employee & Administration Management","One active login per employee");
    }
    if (sub.unlimitedUsage === true || (!explicit && account.cloudAddon?.unlimitedRecords === true)) {
      add("Customer Management","Unlimited customer and vehicle records");
      add("Customer Management","Unlimited document processing and uploads");
      add("Integrated Accounting Management","Unlimited transactions and reports");
    } else if (Number.isSafeInteger(sub.recordLimit) && sub.recordLimit > 0) {
      add("Customer Management",sub.recordLimit.toLocaleString("en-IN") + " customer records per calendar month");
    }
    // An older server already reports included logins for ERP demos. Its included
    // extension uses the same defaults; paid snapshots are never inferred from today's checkout plan.
    const includedLogins = Number(sub.includedExtensionLogins) || 0;
    const extensionFlags = sub.includedVahanFeatures ?? (includedLogins > 0
      ? Object.fromEntries(Object.keys(VAHAN_FEATURE_LABELS).map(key => [key,true])) : {});
    if (includedLogins > 0) {
      const rows = [{label:includedLogins + " included VAHAN extension logins for TR Operators",status},
        ...Object.entries(extensionFlags).filter(([,enabled])=>enabled===true).map(([key])=>({label:VAHAN_FEATURE_LABELS[key] || key.replace(/([A-Z])/g," $1").replace(/^./,c=>c.toUpperCase()),status}))];
      rows.push({label:"TR entry autofill from DealerSphere",status},{label:"Fetch DealerSphere cloud documents into VAHAN",status});
      entitlements.push({title:"VAHAN NDC TOOL extension",iconSvg:modules.find(m=>m.id==="erp-module-19")?.iconSvg,rows});
    } else if (account.plan?.name && Object.values(account.features || {}).some(value=>value===true)) {
      const separatelyActive = account.renewal?.extensionAccessAllowed === true && !blocked;
      entitlements.push({title:"Separately purchased VAHAN access",iconSvg:modules.find(m=>m.id==="erp-module-19")?.iconSvg,rows:Object.entries(account.features || {}).filter(([,enabled])=>enabled===true).map(([key])=>({
        label:VAHAN_FEATURE_LABELS[key] || key.replace(/([A-Z])/g," $1").replace(/^./,c=>c.toUpperCase()),
        status:blocked ? "Restricted" : separatelyActive ? "Included" : "Expired"
      }))});
    }
    return {groups, entitlements, includedCount:publicErpCatalog.featureCount ?? modules.reduce((n,m)=>n+m.features.length,0),
      awaitingPlanDetails:explicit && !sub.isDemo && !sub.amcIncluded && sub.includedVahanFeatures == null};
  }

  function erpModuleIcon(value) {
    const match=typeof value==="string"&&value.match(/<path d="([MLHVCAZmlhvcaz0-9 .,-]+)"\/>/);
    return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="'+(match?match[1]:"M3 3h18v18H3z")+'"/></svg>';
  }
  function renderErpFeatureCatalog(catalog) {
    if (!catalog) return "";
    return `${catalog.loading ? '<p class="ndc-erp-feature-note">Loading the centralized DealerSphere ERP feature catalog…</p>' : ""}<div class="ndc-feature-summary"><strong>${catalog.includedCount}</strong><span>ERP catalog feature${catalog.includedCount === 1 ? "" : "s"}</span></div>
      <p class="ndc-erp-feature-note">Features are included at dealership level. Employee roles, permissions and dealership settings still control individual access.</p>
      ${catalog.awaitingPlanDetails ? '<p class="ndc-erp-feature-note">Included VAHAN plan details will appear after the server is updated.</p>' : ""}
      <div class="ndc-erp-feature-catalog">${[...catalog.groups, ...(catalog.entitlements?.length ? [{title:"Account-specific entitlements (not counted above)",iconSvg:publicErpCatalog?.modules.find(m=>m.id==="erp-module-18")?.iconSvg,rows:[]}, ...catalog.entitlements] : [])].map(group=>`<section class="ndc-erp-feature-group">
        <h3>${erpModuleIcon(group.iconSvg)}<span>${esc(group.title)} <small>${group.rows.length ? group.rows.length+" capabilities" : ""}</small></span></h3>
        <div class="ndc-feature-grid">${group.rows.map(row=>`<div class="ndc-feature">
          <span class="ndc-feature-name">${esc(row.label)}</span>
          <b class="${row.status === "Included" ? "is-on" : "is-off"}">${esc(row.status)}</b>
        </div>`).join("")}</div>
      </section>`).join("")}</div>`;
  }

  function workspaceRenewalChoices(data) {
    if (!data.workspace?.limited || data.dealerSphere?.active) return "";
    const custom=data.account?.cloudAddon?.customPlan;
    if(custom)return `<fieldset class="ndc-choice-group"><legend>Cloud Workspace</legend><p><strong>${Number(custom.recordLimit).toLocaleString("en-IN")} records/month</strong> · ${esc(money(Number(custom.pricePaise)/100))}/month + applicable GST. Included automatically with your VAHAN renewal.</p></fieldset>`;
    return '<fieldset class="ndc-choice-group"><legend>Limited Cloud Workspace</legend><label class="ndc-choice"><input type="checkbox" name="renewalWorkspaceAddon" value="cloud"><span><strong>Limited Cloud Workspace</strong><b>₹2,000/month + applicable GST</b><em>One user with customer, TR and document management.</em></span></label><button type="button" class="ndc-home-button" id="ndcWorkspaceOnlyPurchase">Purchase Cloud Workspace only</button></fieldset>';
  }
  function dealerSphereQuote(plan, months = 1) {
    if (!plan) return null;
    const pricePaise = plan.pricePaise * months;
    const taxable = pricePaise / 100;
    const gstPaise = Math.round(pricePaise * plan.gstRate / 100);
    return { planAmount: 0, dealerSphereAmount: taxable, list: taxable, taxable, discount: 0,
      gst: gstPaise / 100, gstRate: plan.gstRate, gstEnabled: true, total: (pricePaise + gstPaise) / 100 };
  }
  function dealerSphereSubscriptionDetails(data) {
    const sub = data.dealerSphere || {};
    if (!sub.isDemo && !sub.expiresAt && !sub.legacyWorkspaceCustomer) return "";
    const allocations = sub.allocations || {};
    const workspace = data.workspace || data.account?.workspace || {};
    const status = sub.isDemo ? (sub.active ? "Active trial" : "Expired trial")
      : sub.active ? "Active" : sub.legacyWorkspaceCustomer ? "Legacy entitlement preserved" : "Expired";
    const statusClass = sub.active ? "is-active" : !sub.isDemo && sub.legacyWorkspaceCustomer ? "is-legacy" : "is-expired";
    const item = (label, value) => `<div class="ndc-erp-summary-item"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
    return `<section class="ndc-panel-card ndc-erp-summary">
      <header class="ndc-erp-summary-header">
        <h2>${sub.isDemo ? "DealerSphere ERP demo" : "DealerSphere ERP subscription"}</h2>
        <span class="ndc-erp-summary-status ${statusClass}">${esc(status)}</span>
      </header>
      <dl class="ndc-erp-summary-dates">
        ${sub.isDemo ? "" : item("Paid term", sub.durationMonths ? sub.durationMonths + " calendar month(s)" : "—")}
        ${item(sub.isDemo ? "Trial started" : "Subscription started", date(sub.periodStart))}
        ${item(sub.isDemo ? "Trial expires" : "Expires", date(sub.expiresAt))}
      </dl>
      ${workspace.erp && workspace.apkEnabled === true ? `<div class="ndc-erp-summary-notes"><p><strong>Android APK access included.</strong> Sign in using an individual employee ID.</p></div>` : ""}
      ${sub.isDemo || sub.allocations ? `<dl class="ndc-erp-summary-allocations" aria-label="Employee and VAHAN allocations">
        ${item("TR Operator IDs", allocations.trOperator ?? 0)}
        ${item("Other employee IDs", allocations.otherEmployee ?? 0)}
        ${item("Total employee IDs", allocations.totalEmployee ?? 0)}
        ${sub.isDemo || sub.includedExtensionLogins != null ? item("Included VAHAN extension logins", sub.includedExtensionLogins ?? 0) : ""}
      </dl>` : ""}
      ${sub.isDemo ? `<div class="ndc-erp-summary-notes">
        <p><strong>${sub.unlimitedUsage ? "Unlimited ERP usage. " : ""}One active login per employee.</strong> Use an individual TR Operator ID or email in the VAHAN extension; no separate VAHAN plan is needed for included logins.</p>
        <p>This is a free trial. Paid validity begins upon conversion.</p>
      </div>` : `<div class="ndc-erp-summary-notes"><p>Renewal extends from the current expiry while active or from the payment date after expiry. Separately purchased VAHAN access has its own expiry.</p></div>`}
    </section>`;
  }
  function checkoutBillingDetails(data, gstRequired) {
    return data.gstProfile?.gstin && data.gstProfile?.businessName && data.gstProfile?.businessAddress && data.gstProfile?.stateCode ? "" : `
              <section class="ndc-checkout-billing"><span class="ndc-eyebrow">BILLING DETAILS</span><h3>Save your GST details</h3><p>Enter them now for future invoices. ${gstRequired ? "Required for GST invoices." : "Optional while GST is off."}</p>
                <div class="ndc-checkout-billing-grid">
                  <label>GSTIN<input id="renewalGstin" maxlength="15" autocomplete="off" value="${esc(data.gstProfile?.gstin || "")}" ${gstRequired && !data.gstProfile?.gstin ? "required" : ""} ${data.gstInvoicelocked ? "readonly" : ""} ${data.gstProfileLocked ? "disabled" : ""}></label>
                  <label>Trade name<input id="renewalTradeName" maxlength="120" value="${esc(data.gstProfile?.tradeName || "")}" ${data.gstProfileLocked ? "disabled" : ""}></label>
                  <label>Legal business name<input id="renewalBusinessName" maxlength="160" value="${esc(data.gstProfile?.businessName || "")}" ${gstRequired && !data.gstProfile?.businessName ? "required" : ""} ${data.gstProfileLocked ? "disabled" : ""}></label>
                  <label class="wide">Billing address<textarea id="renewalBusinessAddress" maxlength="500" rows="3" ${gstRequired && !data.gstProfile?.businessAddress ? "required" : ""} ${data.gstProfileLocked ? "disabled" : ""}>${esc(data.gstProfile?.businessAddress || "")}</textarea></label>
                  <label>State code<input id="renewalStateCode" inputmode="numeric" maxlength="2" placeholder="36" value="${esc(data.gstProfile?.stateCode || "")}" ${gstRequired && !data.gstProfile?.stateCode ? "required" : ""} ${data.gstProfileLocked ? "disabled" : ""}></label>
                  <label>Business phone<input id="renewalBusinessPhone" maxlength="20" inputmode="tel" value="${esc(data.gstProfile?.phone || "")}" ${data.gstProfileLocked ? "disabled" : ""}></label>
                </div>
                ${data.gstProfileLocked ? '<small>These details were submitted during signup and are locked. Contact support to request a correction.</small>' : ''}
              </section>
              `;
  }

  function dealerSphereCheckout(data, erpOnly = false) {
    return `<section class="ndc-panel-card ndc-dealersphere-billing"><h2>DealerSphere ERP</h2>
          <p>${data.dealerSphere?.active ? (data.dealerSphere.isDemo ? "Free trial until " : "Active until ") + esc(date(data.dealerSphere.expiresAt)) : data.dealerSphere?.legacyWorkspaceCustomer ? "Legacy workspace access" : data.dealerSphere?.expiresAt ? "Subscription expired" : "Get full ERP for your dealership."}</p>
          <p>Software updates and technical support are included. Separately purchased VAHAN access has its own expiry.</p>
          ${data.dealerSphere?.checkoutPlan ? `<p>Monthly price: ₹${(Number(data.dealerSphere.checkoutPlan.pricePaise)/100).toLocaleString("en-IN", {maximumFractionDigits:2})} + GST</p><fieldset id="ndcErpMonths" class="ndc-choice-group"><legend>Renewal duration</legend><p>Choose 1–12 calendar months.</p><div class="ndc-month-options">${Array.from({length:12}, (_,i)=>`<label class="ndc-choice ndc-month-choice"><input type="radio" name="erpRenewalMonths" value="${i+1}" ${i===0?"checked":""}><span><strong>${i+1}</strong><small>${i===0?"month":"months"}</small></span></label>`).join("")}</div></fieldset>` : ""}
          ${erpOnly && data.dealerSphere?.checkoutPlan ? `<form id="ndcErpBillingForm">${checkoutBillingDetails(data, Number(data.dealerSphere.checkoutPlan.gstRate) > 0)}</form>` : ""}
          <div id="ndcDealerSphereTotal" class="ndc-checkout-payment-summary" aria-live="polite"></div>
          ${erpOnly && data.dealerSphere?.checkoutPlan ? paymentTermsNotice() : ""}
          <button type="button" class="ndc-home-button" id="ndcDealerSphereSubmit" ${data.dealerSphere?.checkoutPlan ? "" : "disabled"}>${!data.dealerSphere?.checkoutPlan ? "Checkout unavailable" : data.dealerSphere?.isDemo ? "Convert to paid DealerSphere" : data.dealerSphere?.expiresAt ? "Renew DealerSphere" : "Get DealerSphere"}</button>
          ${razorpaySecurityPanel()}
          <p id="ndcDealerSphereStatus" role="status" aria-live="polite"></p>
        </section>`;
  }

  function erpSubscriptionContent(data) {
    return dealerSphereSubscriptionDetails(data) + referralCard(data.account) + dealerSphereCheckout(data, true);
  }

  function availablePlans(account) {
    return accountPlans.filter(p => p.id !== "basic" || !(Number(account.minimumRenewalTier) >= 1));
  }
  function normalizeCloudPlan(plan) {
    if (!plan || typeof plan.id !== "string" || typeof plan.name !== "string") return null;
    const recordLimit = Number(plan.recordLimit ?? plan.maxCustomerRecords ?? plan.maxCustomersPerMonth);
    const price = Number(plan.price ?? plan.monthlyPrice);
    const perCustomerPrice = Number(plan.perCustomerPrice);
    if (!Number.isInteger(recordLimit) || recordLimit < 1 || !["fixed", "flex"].includes(plan.structure)) return null;
    if (plan.structure === "fixed" && (!Number.isFinite(price) || price < 0)) return null;
    if (plan.structure === "flex" && (!Number.isFinite(perCustomerPrice) || perCustomerPrice < 0)) return null;
    return { ...plan, recordLimit, ...(Number.isFinite(price) ? { price } : {}), perCustomerPrice };
  }
  function normalizeCloudPlans(plans) {
    return (Array.isArray(plans) ? plans : []).map(normalizeCloudPlan).filter(Boolean);
  }
  function razorpaySecurityPanel() {
    return '<aside class="ndc-payment-trust" aria-label="Payment security"><div class="ndc-payment-trust-heading"><svg class="ndc-payment-trust-shield" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="m8 12 3 3 5-6"/></svg><strong>Payments secured by Razorpay</strong></div><a class="ndc-payment-trust-logo" href="https://razorpay.com/" target="_blank" rel="noopener noreferrer" aria-label="Visit Razorpay (opens in a new tab)"><img src="https://razorpay.com/assets/razorpay-logo.svg" width="112" height="26" alt="Razorpay" loading="lazy" decoding="async" referrerpolicy="no-referrer"></a><p>Your payment is processed through Razorpay Checkout. Choose from the payment methods available at checkout and complete authentication with your bank or payment app.</p><span class="ndc-payment-trust-note">Never share your OTP, UPI PIN or banking password with NDC support.</span></aside>';
  }
  function paymentTermsNotice() {
    return '<div class="ndc-payment-terms">BY PAYING, YOU AGREE TO OUR <a href="/privacy-policy.html">TERMS AND CONDITIONS</a></div>';
  }
  // The server exposes paid expiry separately from effective access during a manual extension.
  function vahanBillingDates(account) {
    const now = Date.now() + serverClockOffset;
    const renewal = account.renewal || {};
    const accessExpiry = Date.parse(renewal.accessExpiresAt || account.expiresAt);
    const temporaryUntil = Date.parse(renewal.temporaryAccessUntil);
    const originalExpiry = Date.parse(renewal.nextPaymentAt || account.plan?.nextPaymentAt);
    const hasGrant = Number.isFinite(temporaryUntil) && Number.isFinite(originalExpiry);
    const paidExpiry = hasGrant ? originalExpiry : accessExpiry;
    const blocked = account.disabled || account.banned || account.approved !== true;
    const overdue = hasGrant && paidExpiry <= now;
    const temporaryActive = overdue && !blocked && temporaryUntil > now &&
      accessExpiry > now && renewal.extensionAccessAllowed !== false;
    const renewalStart = hasGrant ? paidExpiry : Number.isFinite(paidExpiry) ? Math.max(now, paidExpiry) : now;
    return { now, accessExpiry, temporaryUntil, paidExpiry, hasGrant, blocked, overdue, temporaryActive, renewalStart };
  }
  function graceDate(value, long = false) {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata", day: long ? "numeric" : "2-digit",
      month: long ? "long" : "short", year: "numeric"
    }).format(new Date(value));
  }
  function graceNotice(billing) {
    const until = graceDate(billing.temporaryUntil, true);
    return billing.temporaryActive
      ? `Your paid subscription has expired. Temporary access has been provided until ${until}. Renewal will continue from your original expiry date.`
      : billing.blocked
        ? "Your paid subscription has expired. Account restrictions still apply. Contact support. Renewal will continue from your original expiry date."
        : `Your paid subscription has expired. Temporary access is no longer available (deadline: ${until}). Renewal will continue from your original expiry date.`;
  }
  function subscriptionVisual(account) {
    const billing = vahanBillingDates(account);
    if (isErpBillingAccount(dashboardData) && !billing.overdue) return "";
    if (billing.overdue) {
      return `<section class="ndc-subscription-visual ndc-payment-grace"><div class="ndc-subscription-top"><span class="ndc-eyebrow">YOUR MEMBERSHIP</span><span class="ndc-membership-state">${billing.temporaryActive ? "Temporary access active" : billing.blocked ? "Access restricted" : "Renewal due"}</span></div>
        <div class="ndc-membership-head"><div><h2>VAHAN NDC TOOL</h2><p>${esc(account.plan?.name || "Paid subscription")}</p></div><div class="ndc-device-orbit"><strong>${Number(account.maxDevices) || 1}</strong><span>device logins</span></div></div>
        <div class="ndc-membership-dates"><div><small>SUBSCRIPTION EXPIRED ON</small><strong>${esc(graceDate(billing.paidExpiry))}</strong></div><div><small>${billing.temporaryActive ? "TEMPORARY ACCESS UNTIL" : "TEMPORARY ACCESS DEADLINE"}</small><strong>${esc(graceDate(billing.temporaryUntil))}</strong></div></div>
        <div class="ndc-grace-notice"><div class="ndc-grace-status"><strong>Payment status</strong><span>Payment overdue</span></div><p>${esc(graceNotice(billing))}</p><small>Dates shown in IST. Temporary access does not change your paid plan or device allowance.</small></div></section>`;
    }
    const expiry = billing.paidExpiry, now = billing.now;
    const remaining = Number.isFinite(expiry) ? Math.max(0, expiry - now) : null;
    const start = Date.parse(account.plan?.startedAt || account.createdAt);
    const span = Number.isFinite(start) && start < expiry ? expiry - start : Math.max(30 * 86400000, remaining || 0);
    const percent = remaining == null ? 100 : Math.max(0, Math.min(100, remaining / span * 100));
    const text = remaining == null ? "No expiry date" : remaining > 0 ? `${Math.floor(remaining / 86400000)} days · ${Math.floor(remaining / 3600000) % 24} hours left` : "Paid access has ended";
    const blocked = account.disabled || account.banned || account.approved !== true;
    return `<section class="ndc-subscription-visual"><div class="ndc-subscription-top"><span class="ndc-eyebrow">YOUR MEMBERSHIP</span><span class="ndc-membership-state">${esc(blocked ? account.status || "Access restricted" : remaining === 0 ? "Renewal due" : "Active membership")}</span></div>
      ${account.scheduledPlan ? `<p class="ndc-renewal-preview">Scheduled change: ${esc(accountPlans.find(p => p.id === account.scheduledPlan.planId)?.name || account.scheduledPlan.planId)} from ${esc(date(account.scheduledPlan.startsAt))}. Your current login limit remains until then.</p>` : ""}<div class="ndc-membership-head"><div><h2>${esc(account.plan?.name || "Your subscription")}</h2><p>${esc(money(account.plan?.price))}<span> / 30-day month</span></p></div><div class="ndc-device-orbit"><strong>${Number(account.maxDevices) || 1}</strong><span>device logins</span></div></div>
      <p class="ndc-time-left" data-ndc-time-left>${esc(text)}</p><div class="ndc-access-track" role="progressbar" aria-label="Paid access time remaining" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(percent)}" aria-valuetext="${esc(text)}"><span style="width:${percent.toFixed(2)}%"></span></div>
      <div class="ndc-membership-dates"><div><small>PAID ACCESS ENDS</small><strong>${Number.isFinite(expiry) ? esc(date(expiry)) : "No expiry assigned"}</strong></div><div><small>PANEL RENEWAL WINDOW ENDS</small><strong>${Number.isFinite(expiry) ? esc(date(account.panelExpiresAt || new Date(expiry + 5 * 86400000))) : "No expiry assigned"}</strong></div></div>
      <p class="ndc-membership-foot">${blocked ? "Your account restrictions still apply. Contact support for access assistance." : "Your extension uses paid access. The extra 5 days are for panel renewal only."}</p></section>`;
  }
  function cloudSummary(account) {
    const cloud = account.cloudAddon || {}, usage = cloud.usage || {};
    if(cloud.unlimitedRecords)return `<section class="ndc-panel-card ndc-cloud-summary"><h2>DealerSphere ERP</h2><p>Unlimited customer records. No subscription-level creation cap; scale as you go.</p></section>`;
    if(cloud.monthlyRecordLimit)return `<section class="ndc-panel-card ndc-cloud-summary"><h2>Cloud Workspace</h2><p>${Number(cloud.monthlyRecordLimit).toLocaleString("en-IN")} new customer records per calendar month (India time). Created this month: ${Number(usage.recordsCreated)||0}. No carry-forward; wait until next month after reaching the limit. Existing records remain saved.</p></section>`;
    const limit = Number(cloud.recordLimit || usage.limit) || 0;
    const used = Number(usage.recordsCreated) || 0, left = Math.max(0, limit - used);
    return `<section class="ndc-panel-card ndc-cloud-summary"><div class="ndc-card-heading"><div><span class="ndc-eyebrow">CLOUD DASHBOARD</span><h2>${cloud.active ? esc(cloud.planName || "Cloud Storage") : "Add Cloud Storage"}</h2></div><button type="button" class="ndc-text-button" data-go-section="cloud-storage">${cloud.active ? "Manage cloud" : "View plans"}</button></div><div class="ndc-detail-line"><span>Total customer record allowance</span><b>${limit.toLocaleString("en-IN")}</b></div><div class="ndc-detail-line"><span>Total customer records used</span><b>${used.toLocaleString("en-IN")}</b></div><div class="ndc-detail-line"><span>Records remaining</span><b>${left.toLocaleString("en-IN")}</b></div>${cloud.active ? `<div class="ndc-detail-line"><span>Allowance status</span><b>Persists through paid-plan renewals</b></div>` : '<p>Cloud record allowance: 0. Buy a one-time plan from Cloud Dashboard or add it to a paid-plan checkout.</p>'}</section>`;
  }
  let googleDriveConnected = null;
  function googleDriveDashboardSectionsHidden(account, status) {
    return account?.isGoogleDriveAllowed === true && status?.connected === true;
  }
  function googleDriveConnectionPresentation(status) {
    const connected = status?.connected === true;
    return {
      connected,
      label: connected ? "Connected" : status?.needsReauth ? "Reconnect required" : status?.error ? "Connection issue" : "Not connected",
      badgeClass: connected ? "is-connected" : status?.needsReauth ? "is-warning" : status?.error ? "is-error" : "is-disconnected",
      syncHasError: Boolean(status?.error) || /error|fail|unavailable/i.test(String(status?.syncStatus || "" ))
    };
  }
  function applyGoogleDriveDashboardVisibility(status) {
    const account = dashboardData?.account;
    const storageTools = $("ndcCloudStorageTools");
    if (!storageTools || account?.isGoogleDriveAllowed !== true) return;
    if (status && typeof status.connected === "boolean") googleDriveConnected = status.connected;
    storageTools.hidden = googleDriveDashboardSectionsHidden(account, { connected: googleDriveConnected });
  }
  function googleDriveLogoMarkup() {
    return '<img class="ndc-drive-logo" src="https://ssl.gstatic.com/images/branding/productlogos/drive_2026/v2/ico/drive_2026_256dp.ico" alt="Google Drive" style="display:block;object-fit:contain">';
  }
  function googleDriveSectionShell(account) {
    if (account?.isGoogleDriveAllowed !== true) return "";
    return '<div id="ndcGoogleDriveIntegration" class="ndc-google-drive-stack"><section class="ndc-panel-card ndc-google-drive-card"><div class="ndc-drive-heading"><div class="ndc-drive-title">' + googleDriveLogoMarkup() + '<h2>Google Drive Integration</h2></div><span class="ndc-drive-status is-neutral">Loading status…</span></div></section></div>';
  }
  async function mountGoogleDriveIntegration() {
    const root = $("ndcGoogleDriveIntegration"), account = dashboardData?.account;
    if (!root || account?.isGoogleDriveAllowed !== true) return;
    const icon = name => {
      const paths = {
        account: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
        folder: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H10l2 2h7.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/><path d="M3 9h18"/>',
        calendar: '<rect x="3.5" y="5" width="17" height="16" rx="2"/><path d="M7 3v4M17 3v4M3.5 10h17"/>',
        sync: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.5 9A7 7 0 0 1 18 6l2 2M4 16l2 2a7 7 0 0 0 12.5-3"/>',
        check: '<path d="m5 12 4 4L19 6"/>',
        connect: '<path d="M12 16V4m-5 5 5-5 5 5"/><path d="M5 14v5h14v-5"/>',
        reconnect: '<path d="M20.49 9A9 9 0 0 0 5.64 5.64L3 8"/><path d="M3 3v5h5"/><path d="M3.51 15a9 9 0 0 0 14.85 3.36L21 16"/><path d="M21 21v-5h-5"/>',
        disconnect: '<path d="M10 17l5-5-5-5"/><path d="M15 12H3"/><path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7"/>'
      };
      return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + (paths[name] || "") + '</svg>';
    };
    const driveLogo = googleDriveLogoMarkup();
    const render = status => {
      const connected = status.connected === true;
      googleDriveConnected = connected;
      applyGoogleDriveDashboardVisibility(status);
      const hasSavedConnection = connected || status.needsReauth === true;
      const presentation = googleDriveConnectionPresentation(status);
      const state = presentation.label;
      const badgeClass = presentation.badgeClass;
      const sync = String(status.syncStatus || (connected ? "status unavailable" : "not connected")).replace(/[_-]/g, " ");
      const syncHasError = presentation.syncHasError;
      const syncClass = syncHasError ? "is-warning" : connected && !/not connected|pending/i.test(sync) ? "is-connected" : "is-neutral";
      const driveReturn = new URLSearchParams(window.location.search).get("googleDrive");
      const callbackMessage = driveReturn === "connected" ? "Google Drive connected successfully." : driveReturn === "authorization_failed" ? "Google Drive authorization failed. Reconnect and try again." : "";
      const dateValue = value => value ? esc(date(value)) : "Not available";
      const row = (name, label, value) => '<div class="ndc-drive-detail-row">' + icon(name) + '<span>' + label + '</span><strong>' + value + '</strong></div>';
      root.innerHTML = '<section class="ndc-panel-card ndc-google-drive-card">' +
        '<div class="ndc-drive-heading"><div class="ndc-drive-title">' + driveLogo + '<h2>Google Drive Integration</h2></div><span class="ndc-drive-status ' + badgeClass + '">' + (connected ? icon("check") : "") + esc(state) + '</span></div>' +
        '<p class="ndc-drive-description">Customer records and documents are stored in your dealership Google Drive.</p>' +
        '<div class="ndc-drive-details">' +
          row("account", "Connected account", esc(status.accountEmail || "Not connected")) +
          row("folder", "Storage folder", esc(status.folderName || "DealerSphere")) +
          row("calendar", "Connection date", dateValue(status.connectedAt)) +
          '<div class="ndc-drive-detail-row"><span class="ndc-drive-row-icon">' + icon("sync") + '</span><span>Synchronization</span><strong class="ndc-drive-sync ' + syncClass + '">' + esc(sync) + (status.lastSyncAt ? ' · ' + esc(date(status.lastSyncAt)) : '') + '</strong></div>' +
        '</div>' +
        (status.error ? '<div class="ndc-drive-alert ' + (connected ? 'is-warning' : 'is-error') + '" role="status">' + esc(status.error) + '</div>' : "") +
        (callbackMessage ? '<p class="ndc-drive-feedback" role="status">' + esc(callbackMessage) + '</p>' : "") +
        (!status.configured ? '<p class="ndc-drive-alert is-warning" role="status">Google Drive authorization is not configured yet. Contact NDC support.</p>' : "") +
        '<div class="ndc-drive-actions"><button type="button" class="ndc-drive-button ndc-drive-button-primary" data-drive-connect ' + (!status.configured ? "disabled" : "") + '>' + icon(hasSavedConnection ? "reconnect" : "connect") + '<span>' + (hasSavedConnection ? "Reconnect" : "Connect Google Drive") + '</span></button>' +
        (hasSavedConnection ? '<button type="button" class="ndc-drive-button ndc-drive-button-danger" data-drive-disconnect>' + icon("disconnect") + '<span>Disconnect</span></button>' : "") + '</div>' +
        '<p class="ndc-drive-action-status" data-drive-action-status role="status" aria-live="polite"></p></section>' +
        (connected ? '<aside class="ndc-drive-active-notice"><span class="ndc-drive-notice-icon" aria-hidden="true">' + icon("check") + '</span><div><strong>Google Drive Storage Active</strong><p>Your customer records and documents are managed through your dealership\'s connected Google Drive account. DealerSphere storage metrics, cloud subscriptions and related payment options are unavailable while Google Drive integration is active.</p></div></aside>' : "");
      if (driveReturn) {
        const returnUrl = new URL(window.location.href);
        returnUrl.searchParams.delete("googleDrive");
        window.history.replaceState({}, "", returnUrl.toString());
      }
      root.querySelector("[data-drive-connect]")?.addEventListener("click", async event => {
        const button = event.currentTarget, message = root.querySelector("[data-drive-action-status]");
        button.disabled = true;
        try {
          const result = await api("/api/upload-portal/google-drive/oauth/start", { method: "POST" });
          if (!result.authorizationUrl) throw new Error("The authorization link could not be created.");
          window.location.assign(result.authorizationUrl);
        } catch (error) { message.textContent = error.message; button.disabled = false; }
      });
      root.querySelector("[data-drive-disconnect]")?.addEventListener("click", async event => {
        if (!window.confirm("Disconnect the Google account? Files in your Drive will not be deleted.")) return;
        const button = event.currentTarget, message = root.querySelector("[data-drive-action-status]");
        button.disabled = true;
        try { await api("/api/upload-portal/google-drive/connection", { method: "DELETE" }); await mountGoogleDriveIntegration(); }
        catch (error) { message.textContent = error.message; button.disabled = false; }
      });
    };
    try { render(await api("/api/upload-portal/google-drive/status")); }
    catch (error) {
      applyGoogleDriveDashboardVisibility();
      root.innerHTML = '<section class="ndc-panel-card ndc-google-drive-card"><div class="ndc-drive-heading"><div class="ndc-drive-title">' + driveLogo + '<h2>Google Drive Integration</h2></div><span class="ndc-drive-status is-error">Connection issue</span></div><div class="ndc-drive-alert is-error" role="status">' + esc(error.message) + '</div><button type="button" class="ndc-drive-button ndc-drive-button-secondary" data-drive-retry>Retry status</button></section>';
      root.querySelector("[data-drive-retry]")?.addEventListener("click", mountGoogleDriveIntegration);
    }
  }

  function referralCard(account) {
    const code = account.referralCode || '';
    return `<section class="ndc-referral-card" aria-label="Referral rewards">
      <div class="ndc-referral-top"><span class="ndc-eyebrow">YOUR REFERRAL REWARDS</span><span class="ndc-referral-perk">+10 DAYS EACH</span></div>
      <h2>Give 10 days. <span>Get 10 days.</span></h2>
      <p>A little extra time, for both of you. Invite a new customer to NDC.</p>
      <div class="ndc-referral-ticket"><div><span class="ndc-referral-label">YOUR EXCLUSIVE CODE</span>${code ? `<code data-referral-code tabindex="0">${esc(code)}</code>` : '<span class="ndc-referral-pending">Refresh your account to get your code.</span>'}</div>
      <button type="button" class="ndc-referral-copy" data-copy-referral ${code ? '' : 'disabled'}>Copy code <span aria-hidden="true">⧉</span></button></div>
      <p class="ndc-referral-status" data-referral-status role="status" aria-live="polite"></p>
      <div class="ndc-referral-stats"><span><strong>${Number(account.successfulReferrals) || 0}</strong> successful referrals</span><span><strong>${Number(account.referralBonusDays) || 0}</strong> bonus days earned</span></div>
      <details class="ndc-referral-details"><summary>How rewards work</summary><p>Each new customer can use one referral code at their first payment. You both receive 10 extra days after payment is confirmed. Share your code with as many new customers as you like.</p></details>
    </section>`;
  }

  function renewalPreview() {
    const root = $("ndcRenewalPreview"), account = dashboardData?.account;
    if (!root || !account) return;
    const planId = document.querySelector('input[name="renewalPlan"]:checked')?.value;
    const plan = accountPlans.find(p => p.id === planId);
    const months = Number(document.querySelector('input[name="renewalMonths"]:checked')?.value || 1);
    if (!plan) { root.textContent = "Choose an available plan to preview your renewal."; return; }

    const billing = vahanBillingDates(account);
    const now = billing.now;
    const current = billing.paidExpiry;
    const base = billing.renewalStart;
    const end = new Date(base + plan.durationDays * months * 86400000);
    const renewedExtraCount = Number($("ndcExtraDeviceRenewalQuantity")?.value) || 0;
    const deviceLimit = (appliedOffer?.maxDevices || planDevices(account, plan)) + renewedExtraCount;
    const upgrade = Number(deviceLimit) > Number(account.maxDevices);
    const downgrade = Number(deviceLimit) < Number(account.maxDevices) && current > now;
    const switchAt = account.scheduledPlan?.startsAt || current;

    const extraDeviceAmount = renewedExtraCount * Number(extraDevicesData?.settings?.monthlyPrice || 0) * months;
    const workspaceChoice = document.querySelector('input[name="renewalWorkspaceAddon"]:checked')?.value;
    const customCloud=dashboardData?.account?.cloudAddon?.customPlan;
    const cloudAmount = customCloud ? Number(customCloud.pricePaise)/100*months : workspaceChoice === "cloud" ? 2000 * months : 0;
    const listAmount = Number(plan.monthlyPrice) * months + extraDeviceAmount + cloudAmount;
    const finalAmount = (appliedOffer ? Number(appliedOffer.amountPaise) / 100 : Number(plan.monthlyPrice) * months) + extraDeviceAmount + cloudAmount;
    const priceBeforeOffer = appliedOffer && Number.isFinite(listAmount) &&
      Number.isFinite(finalAmount) && finalAmount < listAmount
      ? '<s class="ndc-preview-price-original">' + esc(money(listAmount)) + '</s>'
      : "";
    const timingNote = billing.hasGrant
      ? "Renewal continues from your original paid expiry, not the temporary access deadline or payment date." +
        (end.getTime() <= now ? " The selected duration does not cover all overdue days; select more months to restore paid access." : "")
      : Number.isFinite(current) && current > now
      ? "Your remaining paid time is preserved; new days start from your current expiry."
      : Number.isFinite(current)
        ? "Your new paid period starts when payment is confirmed."
        : "Your current account has no expiry. This purchase sets a paid expiry starting from payment confirmation.";
    const deviceNote = downgrade
      ? "You keep all features and " + (Number(account.maxDevices) || 1) +
        " logins until " + esc(date(switchAt)) + ". Then your added duration uses " +
        Number(deviceLimit) + " logins. "
      : "";
    const upgradeNote = upgrade
      ? "Your device limit increases to " + Number(deviceLimit) + " after payment confirmation. "
      : "";
    const afterPaymentLogins = downgrade
      ? Number(account.maxDevices) + " logins until " + esc(date(switchAt)) +
        "; then " + Number(deviceLimit) + " logins"
      : Number(deviceLimit) + " device logins";

    root.innerHTML =
      '<div class="ndc-preview-heading"><span class="ndc-eyebrow">LIVE RENEWAL PREVIEW</span><span>Updates as you choose</span></div>' +
      '<h3>' + esc(plan.name) + ' · ' + months + ' month' + (months === 1 ? '' : 's') + '</h3>' +
      '<div class="ndc-preview-comparison">' +
        '<div><small>CURRENT PAID EXPIRY</small><strong>' +
          (Number.isFinite(current) ? esc(billing.hasGrant ? graceDate(current) : date(current)) : 'No expiry assigned') +
          '</strong><span>' + (Number(account.maxDevices) || 1) + ' device logins</span></div>' +
        '<b aria-hidden="true">→</b>' +
        '<div><small>AFTER SUCCESSFUL PAYMENT</small><strong>' + esc(billing.hasGrant ? graceDate(end) : date(end)) +
          '</strong><span>' + afterPaymentLogins + ' · +' +
          (months * plan.durationDays) + ' days</span></div>' +
      '</div>' +
      '<div class="ndc-preview-total"><span>Total payment</span>' +
        '<div class="ndc-preview-prices">' + priceBeforeOffer +
          '<strong>' + esc(money(finalAmount)) + '</strong></div></div>' +
      '<p>' + deviceNote + upgradeNote + (renewedExtraCount ? `${renewedExtraCount} extra device${renewedExtraCount === 1 ? "" : "s"} renew for ${esc(money(extraDeviceAmount))} and begin at your new subscription period. ` : "No extra devices selected for renewal. Existing paid device access stays active until its current expiry. ") + timingNote +
        ' Preview dates are estimates until the server confirms payment.</p>';
  }

  function emailSettings(account) {
    return `<section class="ndc-panel-card ndc-email-settings">
      <span class="ndc-eyebrow">ACCOUNT EMAILS</span><h2>Your email & notifications</h2>
      <div class="ndc-detail-line"><span>Registered email</span><b>${esc(account.email || "No email registered — contact NDC support")}</b></div>
      <p>Payment receipts include your plan, added months, payment reference and paid expiry. Check your inbox and spam folder before requesting another copy.</p>
      <form data-ndc-email-resend>
        <label for="ndcEmailType">Email to resend</label><select id="ndcEmailType" name="type"><option value="receipt">Latest successful payment receipt</option>${account.passwordSetupPending ? '<option value="setup">Account password setup link</option>' : ''}</select>
        <label class="ndc-email-check"><input type="checkbox" name="confirmed" required> I checked my inbox and spam folder and did not receive this email.</label>
        <button type="submit" class="ndc-home-button" disabled>Resend email</button><p role="status" data-email-status></p>
      </form>
      <div class="ndc-email-secondary"><h3>Need a password reset?</h3><p>Send a secure, one-time reset link to your registered email. Your account remains signed in until the password is reset.</p>
      <button type="button" class="ndc-home-button" data-ndc-send-reset data-username="${esc(account.username)}" data-email="${esc(account.email || '')}" ${!account.email ? 'disabled' : ''}>Email me a reset link</button><p role="status" data-reset-status></p></div>
      <details><summary>Recent email activity</summary><div data-ndc-email-activity><button type="button" class="ndc-home-button" data-ndc-load-emails>Load email activity</button><div data-email-records></div></div></details>
    </section>`;
  }

  // ---------------------------------------------------------
  // HELPERS
  // ---------------------------------------------------------

  const esc = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[character]);

  const date = (value) => {
    if (!value) return "Not available";

    const parsed = new Date(value);

    if (Number.isNaN(parsed.getTime()) || parsed.getTime() === 0) {
      return "Not available";
    }

    return parsed.toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short"
    });
  };

  const money = (amount, currency = "INR") => {
    if (
      amount === null ||
      amount === undefined ||
      amount === "" ||
      !Number.isFinite(Number(amount))
    ) {
      return "Not set";
    }

    try {
      return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency
      }).format(Number(amount));
    } catch {
      return `${currency} ${amount}`;
    }
  };

  const statusLabel = (status) => ({
    active: "Active",
    disabled: "Disabled",
    banned: "Banned",
    pending_approval: "Pending approval",
    expired: "Expired",
    renewal_required: "Renewal required"
  }[status] || "Unknown");

  function showLoading() {
    const content = $("ndcDashboardContent");

    if (!content) return;

    content.innerHTML = `
      <div class="ndc-loading">
        <span class="ndc-spinner"></span>
        Loading your account…
      </div>
    `;
  }

  async function redirectToLogin() {
    if (redirecting) return;

    redirecting = true;
    accountPlans = [];

    try {
      await window.NDCAuth?.logout();
    } catch (error) {
      console.warn("[NDC] Could not clear server session:", error);
    }

    window.location.replace("index.html");
  }

  // ---------------------------------------------------------
  // API REQUEST
  // ---------------------------------------------------------


  async function optimizeExecutivePhoto(file) {
    if (!file || !["image/png","image/jpeg","image/webp"].includes(file.type) || file.size > 10000000)
      throw Error("Choose a JPG, PNG or WebP photo smaller than 10 MB.");
    const bitmap = await createImageBitmap(file);
    try {
      let width = bitmap.width, height = bitmap.height;
      const scale = Math.min(1, 640 / Math.max(width,height));
      width = Math.max(1,Math.round(width*scale)); height = Math.max(1,Math.round(height*scale));
      const canvas = document.createElement("canvas");
      const bytes = value => Math.floor(value.split(",")[1].length*3/4) - (value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0);
      for(let attempt=0;attempt<16;attempt++){
        canvas.width = width; canvas.height = height;
        const context = canvas.getContext("2d");
        context.fillStyle = "#ffffff";context.fillRect(0,0,width,height);
        context.drawImage(bitmap,0,0,width,height);
        for(const quality of [0.8,0.65,0.5,0.38]){
          const jpeg = canvas.toDataURL("image/jpeg",quality);
          if(jpeg.startsWith("data:image/jpeg;base64,") && bytes(jpeg)<=110000 && jpeg.length<=155000) return jpeg;
        }
        width=Math.max(1,Math.round(width*.78));height=Math.max(1,Math.round(height*.78));
      }
      throw Error("Unable to optimize photo below 110 KB. Choose another image.");
    } finally { bitmap.close(); }
  }

  async function mountCloudSubUsers() {
    const root = $("ndcCloudSubUserSettings");
    if (!root) return;
    if(!root.querySelector("[data-manufacturer-config]")){
      const section=document.createElement("section");section.dataset.manufacturerConfig="true";section.className="ndc-manufacturer-config";
      section.innerHTML='<header><span class="ndc-manufacturer-kicker">DEALERSHIP SETTINGS</span><h3>Configure Manufacturer</h3><p>Applies to existing and future customer records and vehicle GRNs.</p></header><div class="ndc-manufacturer-row"><label>Manufacturer name<input maxlength="40" data-manufacturer-name placeholder="Enter manufacturer name"></label><button type="button" data-manufacturer-save>Save Manufacturer</button></div><p class="ndc-manufacturer-hint">Only dealership administrators can change this setting.</p><p role="status" data-manufacturer-status></p>';
      root.prepend(section);
      const input=section.querySelector("input"),save=section.querySelector("button"),notice=section.querySelector("[role=status]");
      save.disabled=true;
      api("/api/panel/manufacturer").then(data=>{input.value=data.manufacturer||"";save.disabled=false;}).catch(e=>notice.textContent=e.message);
      save.onclick=async()=>{if(!input.value.trim())return;save.disabled=true;try{const data=await api("/api/panel/manufacturer",{method:"PUT",body:JSON.stringify({manufacturer:input.value.trim()})});input.value=data.manufacturer;notice.textContent="Manufacturer saved.";}catch(e){notice.textContent=e.message;}finally{save.disabled=false;}};
    }
    const status = root.querySelector("[data-sub-status]");
    const list = root.querySelector("[data-sub-list]");
    const quota = root.querySelector("[data-sub-quota]");
    const totalQuota = root.querySelector("[data-total-quota]");
    let totalAllocation = null;
    const trQuota = root.querySelector("[data-tr-quota]");
    const form = root.querySelector("form");
    const photoInput = form.elements.profilePhoto;
    const photoPreview = root.querySelector("[data-sub-new-photo-preview]");
    photoInput.onchange=()=>{const file=photoInput.files?.[0];if(!photoPreview)return;photoPreview.hidden=!file;if(file){const url=URL.createObjectURL(file);photoPreview.onload=()=>URL.revokeObjectURL(url);photoPreview.onerror=()=>URL.revokeObjectURL(url);photoPreview.src=url;}};
    const createButton = form.querySelector("button");
    const defaultProfessions=["TR Operator","Sales Executive","MD","Manager","General Manager","Branch Manager","PDI Manager","PDI Executive","Sales Manager","Accounts Manager","Accountant","Inventory Manager","Stock Executive","Service Manager","Service Advisor","Service Executive","Customer Relations Executive","Cashier","Data Entry Operator","Receptionist","Admin Executive","HR Manager","IT Executive"];
    const professions=new Set(defaultProfessions);
    function professionOptions(select,value=""){select.replaceChildren(new Option("Select profession",""));for(const p of professions)select.add(new Option(p,p));select.add(new Option("+ Add custom profession","__custom__"));select.value=value;}
    function configureProfession(select,value=""){if(value)professions.add(value);professionOptions(select,value);select.addEventListener("change",()=>{if(select.value!=="__custom__")return;const raw=prompt("Enter custom profession (up to 80 characters)");const name=(raw||"").normalize("NFKC").trim().replace(/\s+/g," ");if(name&&name.length<=80&&/[\p{L}\p{N}]/u.test(name)&&!/[^\p{L}\p{N} .,&()\/+-]/u.test(name)){const existing=[...professions].find(p=>p.toLowerCase()===name.toLowerCase());professions.add(existing||name);professionOptions(select,existing||name);}else{professionOptions(select);if(raw)status.textContent="Enter a valid profession name (1–80 characters).";}syncCreate();});}
    configureProfession(form.elements.profession);
    let limitsLoaded = false;
    let roleCounts = {}, roleLimits = {}, creating = false;
    const canCreate = () => { const profession = form.elements.profession.value;const role=profession==="TR Operator"?"TR Operator":"Sales Executive"; return limitsLoaded && !creating && professions.has(profession) && roleCounts[role] < roleLimits[role] && (!totalAllocation || totalAllocation.used < totalAllocation.limit); };
    const createHint=document.createElement("p");
    createHint.setAttribute("role","status");
    createHint.setAttribute("aria-live","polite");
    createHint.style.cssText="margin:8px 0;color:#d4af37;font-size:13px;line-height:1.5";
    createButton.after(createHint);
    const syncCreate = () => {
      const profession=form.elements.profession.value;
      const role=profession==="TR Operator"?"TR Operator":"Sales Executive";
      const reason=creating?"Creating employee…":!limitsLoaded?"Employee limits are loading or unavailable. Refresh the dashboard to retry.":!professions.has(profession)?"Select an employee profession above to enable Create employee.":roleCounts[role]>=roleLimits[role]?(role==="TR Operator"?"TR Operator":"Other profession")+" ID limit reached ("+roleCounts[role]+" / "+roleLimits[role]+"). Disable an unused ID or increase your allowance.":totalAllocation && totalAllocation.used >= totalAllocation.limit?"Total employee allocation reached.":"";
      createButton.disabled=!canCreate();
      createButton.title=reason;
      createHint.textContent=reason;
      createHint.hidden=!reason;
    };
    form.elements.profession.addEventListener("change", syncCreate);
    let branchOptions = [];
    const branchList=root.querySelector("[data-branch-list]");
    const branchCreate=root.querySelector("[data-branch-create]");
    const branchName=root.querySelector("[data-branch-name]");
    const newBranchSelect=form.elements.branch;
    const PERMISSIONS=["createCustomers","editCustomers","uploadDocuments","deleteDocuments","exportExcel","printDocuments","grnManagement","cancelSale","deleteVehicles","accountsManagement","accessoriesManagement"];
    const DEFAULTS={createCustomers:true,editCustomers:true,uploadDocuments:true,deleteDocuments:false,exportExcel:false,printDocuments:true,grnManagement:false,cancelSale:false,deleteVehicles:false,accountsManagement:false,accessoriesManagement:false};
    const filledForm=(form,keys)=>Object.fromEntries(keys.map(key=>[key,form.elements[key]?.value.trim()||""]));
    const renderBranches=()=>{
      newBranchSelect.replaceChildren(new Option("No branch selected",""));
      for(const branch of branchOptions)newBranchSelect.add(new Option(branch.name,branch.name));
      branchList.replaceChildren();
      for(const branch of branchOptions){
        const line=document.createElement("div");line.className="ndc-branch-row";
        const name=document.createElement("strong");name.className="ndc-branch-name";name.textContent=branch.name;
        const edit=document.createElement("button");edit.type="button";edit.className="ndc-text-button ndc-branch-edit";edit.textContent="Rename";
        edit.onclick=async()=>{const next=prompt("Rename branch",branch.name);if(next===null||!next.trim()||next.trim()===branch.name)return;try{await api("/api/panel/cloud-sub-user-branches/"+encodeURIComponent(branch.id),{method:"PATCH",body:JSON.stringify({name:next.trim()})});status.textContent="Branch renamed and employee assignments updated.";await refresh();}catch(e){status.textContent=e.message;}};
        const remove=document.createElement("button");remove.type="button";remove.className="ndc-text-button ndc-branch-delete";remove.textContent="Delete";
        remove.onclick=async()=>{if(!confirm("Delete branch "+branch.name+"? Employees must be reassigned first."))return;try{await api("/api/panel/cloud-sub-user-branches/"+encodeURIComponent(branch.id),{method:"DELETE"});status.textContent="Branch removed.";await refresh();}catch(e){status.textContent=e.message;}};
        line.append(name,edit,remove);branchList.append(line);
      }
      if(!branchOptions.length){const empty=document.createElement("div");empty.className="ndc-branch-empty";empty.textContent="No branches added yet.";branchList.append(empty);}
    };
    branchCreate.onclick=async()=>{const name=branchName.value.trim();if(!name)return;branchCreate.disabled=true;try{await api("/api/panel/cloud-sub-user-branches",{method:"POST",body:JSON.stringify({name})});branchName.value="";status.textContent="Branch added.";await refresh();}catch(e){status.textContent=e.message;}finally{branchCreate.disabled=false;}};
    syncCreate();
    const refresh = async () => {
      limitsLoaded = false;
      syncCreate();
      try {
        const [data,branchResponse,activityResponse]=await Promise.all([
          api("/api/panel/cloud-sub-users"),
          api("/api/panel/cloud-sub-user-branches"),
          api("/api/panel/cloud-sub-users/activity").catch(()=>({employees:[]}))
        ]);
        branchOptions=branchResponse.branches||[];
        renderBranches();
        const activityById=new Map((activityResponse.employees||[]).map(item=>[item.id,item]));
        for(const person of data.employees)if(person.profession)professions.add(person.profession);professionOptions(form.elements.profession,form.elements.profession.value);
        const active = data.employees.filter(x => !x.disabled);
        roleCounts = {"TR Operator": active.filter(x => x.profession === "TR Operator").length, "Sales Executive": active.filter(x => x.profession !== "TR Operator").length};
        roleLimits = {"TR Operator": data.limits?.trOperator, "Sales Executive": data.limits?.salesExecutive};
        if (!Object.values(roleLimits).every(n => Number.isSafeInteger(n) && n >= 0)) throw Error("Role-specific account limits unavailable. Please update the server.");
        totalAllocation = data.allocations?.totalEmployee || null;
        quota.textContent = "Other employees: " + roleCounts["Sales Executive"] + "/" + roleLimits["Sales Executive"];
        trQuota.textContent = "TR Operators: " + roleCounts["TR Operator"] + "/" + roleLimits["TR Operator"];
        totalQuota.hidden = !totalAllocation;
        if (totalAllocation) totalQuota.textContent = "Total employees: " + totalAllocation.used + "/" + totalAllocation.limit;
        limitsLoaded = true;
        syncCreate();
        list.replaceChildren();
        for (const person of data.employees) {
          const row = document.createElement("div");
          row.style.cssText = "display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 0;border-bottom:1px solid #373329";
          const avatar = document.createElement("img");
           avatar.alt = person.name + " profile photo";
           avatar.src = person.profilePhoto || "/logo.png";
           avatar.style.cssText = "width:52px;height:52px;border-radius:50%;object-fit:cover;border:2px solid #d4af37;background:#181818;flex:none";
           const details = document.createElement("span");
          details.style.cssText = "flex:1;min-width:130px;overflow-wrap:anywhere";
          details.textContent = person.name + " (" + person.username + ") · " + (person.disabled ? "Disabled" : "Active");
          const toggle = document.createElement("button");
          toggle.type = "button";toggle.className = "ndc-text-button";toggle.textContent = person.disabled ? "Enable" : "Disable";
          const reset = document.createElement("button");
          reset.type = "button";reset.className = "ndc-text-button";reset.textContent = "Reset password";
          toggle.onclick = async () => {
            toggle.disabled = true;
            try { await api("/api/panel/cloud-sub-users/" + encodeURIComponent(person.id), {method:"PATCH",body:JSON.stringify({disabled:!person.disabled})});status.textContent = "Access updated. Existing sessions revoked.";await refresh(); }
            catch(error){status.textContent=error.message;toggle.disabled=false;}
          };
          reset.onclick = async () => {
            const password = window.prompt("Enter a new password (minimum 12 characters) for " + person.username);
            if(password === null)return;
            if(password.length < 12){status.textContent="Password must be at least 12 characters.";return;}
            reset.disabled=true;
            try{await api("/api/panel/cloud-sub-users/" + encodeURIComponent(person.id),{method:"PATCH",body:JSON.stringify({password})});status.textContent="Password changed and active login revoked.";}
            catch(error){status.textContent=error.message;}finally{reset.disabled=false;}
          };
          const replacePhoto = document.createElement("button");
           replacePhoto.type="button";replacePhoto.className="ndc-text-button";replacePhoto.textContent=person.profilePhoto?"Replace photo":"Add photo";
           const chooser=document.createElement("input");chooser.type="file";chooser.accept="image/jpeg,image/png,image/webp";chooser.hidden=true;
           replacePhoto.onclick=()=>chooser.click();
           chooser.onchange=async()=>{
             const file=chooser.files?.[0];if(!file)return;
             replacePhoto.disabled=true;status.textContent="Optimizing and saving executive photo…";
             try{
               const profilePhoto=await optimizeExecutivePhoto(file);
               await api("/api/panel/cloud-sub-users/"+encodeURIComponent(person.id),{method:"PATCH",body:JSON.stringify({profilePhoto})});
               status.textContent="Employee photo updated. The new photo appears on account refresh.";
               await refresh();
             }catch(error){status.textContent=error.message;}finally{replacePhoto.disabled=false;chooser.value="";}
           };
           row.append(avatar,details,toggle,reset,replacePhoto,chooser);
           const logout=document.createElement("button");logout.type="button";logout.className="ndc-text-button";logout.textContent="Force logout";
           logout.onclick=async()=>{logout.disabled=true;try{const result=await api("/api/panel/cloud-sub-users/"+encodeURIComponent(person.id)+"/force-logout",{method:"POST",body:"{}"});status.textContent="Logged out "+(result.revokedSessions||0)+" active sessions.";await refresh();}catch(error){status.textContent=error.message;logout.disabled=false;}};
           row.append(logout);
           const metrics=activityById.get(person.id);
           const metricsLine=document.createElement("p");metricsLine.style.cssText="width:100%;color:#bcb6a9;font-size:12px;margin:4px 0";
           metricsLine.textContent=metrics ? "Customers: "+metrics.customersCreated+" · Today: "+metrics.customersToday+" · Saved documents attributed: "+metrics.savedDocumentsLastModified+" · Completed (12 slots): "+metrics.completedCases+" · Active devices: "+metrics.activeDevices+" · Last login: "+(metrics.lastLoginAt?new Date(metrics.lastLoginAt).toLocaleString("en-IN"):"Never")+" · "+metrics.status : "Activity metrics unavailable";
           row.append(metricsLine);
           const detail=document.createElement("details");detail.style.cssText="width:100%;padding:10px;border:1px solid #38342a;border-radius:10px";
           const summary=document.createElement("summary");summary.textContent="Edit employee profile & permissions";detail.append(summary);
           const editor=document.createElement("form");editor.style.cssText="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;padding:12px 0";
           const field=(name,label,type="text")=>{const wrap=document.createElement("label");wrap.textContent=label;const input=document.createElement("input");input.name=name;input.type=type;input.value=person[name]||"";wrap.append(input);editor.append(wrap);return input;};
           field("name","Full name");field("employeeId","Employee ID");field("email","Email address","email");field("joiningDate","Joining date","date");field("reportingManager","Reporting manager");field("accountExpiresAt","Account expiry date","date");
           const mobileEdit=field("mobileNumber","Mobile number","tel");mobileEdit.maxLength=10;
           const prof=document.createElement("label");prof.textContent="Profession";const profSelect=document.createElement("select");profSelect.name="profession";configureProfession(profSelect,person.profession||"");prof.append(profSelect);editor.append(prof);
           const branchWrap=document.createElement("label");branchWrap.textContent="Branch / Outlet";const branchSelect=document.createElement("select");branchSelect.name="branch";branchSelect.add(new Option("No branch selected",""));for(const branch of branchOptions)branchSelect.add(new Option(branch.name,branch.name));branchSelect.value=person.branch||"";branchWrap.append(branchSelect);editor.append(branchWrap);
           const rights=document.createElement("fieldset");rights.style.cssText="grid-column:1/-1;padding:12px;border:1px solid #49412c;border-radius:10px";
           const legend=document.createElement("legend");legend.textContent="Access permissions";rights.append(legend);
           const rightsInput={};
           for(const key of PERMISSIONS){const label=document.createElement("label");label.style.cssText="display:inline-flex;align-items:center;gap:6px;margin:6px 14px 6px 0";const check=document.createElement("input");check.type="checkbox";check.checked=["grnManagement","cancelSale","deleteVehicles","accountsManagement","accessoriesManagement"].includes(key)?person.permissions?.[key]===true:person.permissions?.[key]!==false;rightsInput[key]=check;label.append(check,document.createTextNode(key==="grnManagement"?"GRN MANAGEMENT":key==="cancelSale"?"Cancel Sale":key==="deleteVehicles"?"Delete vehicles":key==="accountsManagement"?"Accounts Management":key==="accessoriesManagement"?"Accessories Management":key.replace(/([A-Z])/g," $1")));if(key==="accountsManagement")label.hidden=true; if(key==="accountsManagement")label.style.display="none";rights.append(label);}
           editor.append(rights);
           const save=document.createElement("button");save.type="submit";save.className="ndc-home-button";save.textContent="Save employee details";editor.append(save);
           editor.onsubmit=async event=>{event.preventDefault();if(!/^[6-9][0-9]{9}$/.test(mobileEdit.value.trim())||!profSelect.value){status.textContent="Valid mobile number and profession required.";return;}save.disabled=true;try{const body={...filledForm(editor,["name","employeeId","branch","email","joiningDate","reportingManager","accountExpiresAt","mobileNumber","profession"]),permissions:Object.fromEntries(PERMISSIONS.map(key=>[key,rightsInput[key].checked]))};await api("/api/panel/cloud-sub-users/"+encodeURIComponent(person.id),{method:"PATCH",body:JSON.stringify(body)});status.textContent="Employee profile and access permissions updated.";await refresh();}catch(error){status.textContent=error.message;save.disabled=false;}};
           detail.append(editor);row.append(detail);
          list.append(row);
        }
        if(!data.employees.length)list.textContent="No employee IDs yet.";
      }catch(error){
        limitsLoaded = false;
        syncCreate();
        quota.textContent = "Other profession user limit unavailable.";
        trQuota.textContent = "TR Operator limit unavailable.";
        status.textContent = /\b404\b/.test(error.message) ? "Sales executive API unavailable (404). Please contact support or try again after the server update." : error.message;
      }
    };
    form.onsubmit=async event=>{
      event.preventDefault();
      if (!canCreate()) return;
      creating=true;syncCreate();status.textContent="Creating secure employee login…";
      try{
        const username=form.elements.username.value.trim();
        if(!photoInput.files?.[0])throw Error("Select a profile photo for this employee.");
         const profilePhoto=await optimizeExecutivePhoto(photoInput.files[0]);
         await api("/api/panel/cloud-sub-users",{method:"POST",body:JSON.stringify({
           username,name:form.elements.name.value.trim(),password:form.elements.password.value,profilePhoto,
           mobileNumber:form.elements.mobileNumber.value.trim(),profession:form.elements.profession.value,
           ...filledForm(form,["employeeId","branch","email","joiningDate","reportingManager","accountExpiresAt"]),
           permissions:Object.fromEntries(PERMISSIONS.map(key=>[key,form.elements["permission_"+key].checked]))
         })});
        form.reset();if(photoPreview)photoPreview.hidden=true;status.textContent="Employee created. They can sign in with their unique ID.";
        await refresh();
      }catch(error){
        status.textContent=error.message;
        // A database timeout can happen after the insert commits. Verify the ID before anyone retries.
        if(/temporary database issue|creation was interrupted/i.test(error.message||"")){
          const username=form.elements.username.value.trim().toLowerCase();
          try{
            const existing=await api("/api/panel/cloud-sub-users");
            if(existing.employees?.some(employee=>employee.username===username)){
              status.textContent="Employee ID "+username+" is already created. The employee list has been refreshed; do not submit it again.";
            }else status.textContent="The database was temporarily unavailable and this ID is not in the latest list. Review details and retry once.";
            await refresh();
          }catch(refreshError){status.textContent=error.message+" Unable to confirm creation; refresh the employee list before retrying.";}
        }
      }finally{creating=false;syncCreate();}
    };
    await refresh();
  }

  async function mountDealerLogo() {
    const root = $("ndcDealerLogoSettings");
    if (!root) return;
    const q = name => root.querySelector("[data-dealer-logo-"+name+"]");
    const status=q("status"), preview=q("preview"), file=q("file"), save=q("save"), reset=q("reset"), meta=q("meta"), name=q("name");
    let pending=null, current=null, generation=0;
    const size=n=> (n/1024).toFixed(1)+" KB";
    const bytes=data=>Math.floor(data.split(",")[1].length*3/4)-(data.endsWith("==")?2:data.endsWith("=")?1:0);
    function show(data,label,details){preview.src=data||"/logo.png";name.textContent=label;meta.textContent=details;}
    function saved(){show(current,current?"Saved dealership logo":"Default NDC logo",current?size(bytes(current))+" · Custom branding":"Original branding");}
    function busy(value){file.disabled=value;save.disabled=value||!pending;reset.disabled=value||!current;}
    async function loadSavedLogo(){
      const token=sessionStorage.getItem(TOKEN_KEY);
      if(!token)throw new Error("Your session has expired. Please sign in again.");
      const response=await fetch(API_BASE+"/api/panel/dealer-logo/image",{
        headers:{Accept:"image/*",Authorization:"Bearer "+token},
        credentials:"omit",cache:"no-store"
      });
      if(response.status===401){await redirectToLogin();throw new Error("Your session has expired. Please sign in again.");}
      if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Saved dealer logo could not be loaded.");}
      const blob=await response.blob();
      return await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>typeof reader.result==="string"?resolve(reader.result):reject(new Error("Saved dealer logo could not be read."));
        reader.onerror=()=>reject(reader.error||new Error("Saved dealer logo could not be read."));
        reader.readAsDataURL(blob);
      });
    }
    busy(true);
    try {const info=await api("/api/panel/dealer-logo");current=info.hasLogo?await loadSavedLogo():null;saved();}
    catch(e){status.textContent=e.message;return;}
    busy(false);
    file.onchange=async()=>{
      const id=++generation, selected=file.files?.[0];pending=null;save.disabled=true;
      if(!selected){saved();return;}
      status.textContent="Preparing preview…";
      try{
        if(!["image/png","image/jpeg","image/webp"].includes(selected.type)||selected.size>10000000)throw Error("Choose a PNG, JPEG or WebP image under 10 MB.");
        const bitmap=await createImageBitmap(selected);
        let data,w,h;
        try{
          const canvas=document.createElement("canvas"), scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height));
          w=Math.max(1,Math.round(bitmap.width*scale));h=Math.max(1,Math.round(bitmap.height*scale));
          do{canvas.width=w;canvas.height=h;canvas.getContext("2d").drawImage(bitmap,0,0,w,h);data=canvas.toDataURL("image/png");if(data.length<=200000&&bytes(data)<=150000)break;w=Math.max(1,Math.floor(w*.75));h=Math.max(1,Math.floor(h*.75));}while(Math.max(w,h)>1);
        }finally{bitmap.close();}
        if(id!==generation)return;
        if(data.length>200000||bytes(data)>150000)throw Error("Unable to optimize this image.");
        pending=data;show(data,selected.name,size(selected.size)+" original → "+size(bytes(data))+" optimized · "+w+" × "+h+" px");
        status.textContent="Preview ready. Save to apply your new logo.";save.disabled=false;
      }catch(e){if(id!==generation)return;saved();status.textContent=e.message;file.value="";}
    };
    async function store(logo){
      ++generation;busy(true);status.textContent="Saving branding…";
      try{
        const result=logo
          ? await api("/api/panel/dealer-logo",{method:"PUT",body:JSON.stringify({imageData:logo})})
          : await api("/api/panel/dealer-logo",{method:"DELETE"});
        current=result.hasLogo?logo:null;pending=null;file.value="";saved();
        status.textContent=logo?"Logo saved. It will sync on Cloud sign-in.":"Default NDC logo restored.";
      }catch(e){status.textContent=e.message;}
      finally{busy(false);}
    }
    save.onclick=()=>{if(pending)void store(pending);};
    reset.onclick=()=>void store(null);
  }

  async function api(path, options = {}) {
    const token = sessionStorage.getItem(TOKEN_KEY);

    if (!token) {
      await redirectToLogin();
      throw new Error("Your session has expired.");
    }

    const response = await fetch(`${API_BASE}${path}`, {
      ...options,

      headers: {
        Accept: "application/json",

        ...(options.body
          ? { "Content-Type": "application/json" }
          : {}),

        Authorization: `Bearer ${token}`,

        ...(options.headers || {})
      },

      credentials: "omit",
      cache: "no-store"
    });

    const data = await response.json().catch(() => ({}));

    if (response.status === 401) {
      await redirectToLogin();
      throw new Error("Your session has expired. Please sign in again.");
    }

    if (!response.ok) {
      throw new Error(
        data.error || `Request failed (${response.status})`
      );
    }

    return data;
  }

  // ---------------------------------------------------------
  // DASHBOARD DATA
  // ---------------------------------------------------------

  async function loadAccountPlans() {
    // Keep account-specific plans in memory only. Never merge into the public catalog.
    accountPlans = [];
    for (const id of Object.keys(RENEWAL_PRICES)) delete RENEWAL_PRICES[id];
    const token = sessionStorage.getItem(TOKEN_KEY);
    let plans;
    try {
      const eligible = await api("/api/panel/payments/plans");
      if (!Array.isArray(eligible.plans)) throw Error("Unable to load account plans.");
      plans = eligible.plans;
    } catch (error) {
      if (redirecting) throw error;
      // Compatibility during staggered deployments: only use public plans as fallback.
      await NDCPlans.ready;
      plans = NDCPlans.visible.filter(p => p.visibility === undefined || p.visibility === "public");
    }
    if (redirecting || logoutInProgress || token !== sessionStorage.getItem(TOKEN_KEY)) throw Error("Your session has changed.");
    accountPlans = plans.filter(p => p.status === "active");
    for (const p of accountPlans) RENEWAL_PRICES[p.id] = p.monthlyPrice;
  }

  async function loadDashboard() {
    const requestedSection = new URLSearchParams(window.location.search).get("section");
    if (["cloud-storage","cloud"].includes(requestedSection)) activeSection = requestedSection;
    const content = $("ndcDashboardContent");

    if (content) {
      content.innerHTML = `
        <div class="ndc-loading">
          <span class="ndc-spinner"></span>
          Loading your account…
        </div>
      `;
    }

    try {
      await loadAccountPlans();
      const response = await api("/api/panel/dashboard");

      dashboardData = response.dashboard || response;
      const extras = await Promise.allSettled([api("/api/panel/gst-profile"), api("/api/panel/gst-invoices"), fetch(API_BASE + "/api/public/cloud-addon-plans", { cache: "no-store" }).then(response => { if (!response.ok) throw Error("Cloud plans unavailable"); return response.json(); }), isErpBillingAccount(dashboardData) ? Promise.resolve(null) : api("/api/panel/extra-devices")]);
      dashboardData.cloudAddonPlans = extras[2].status === "fulfilled" ? normalizeCloudPlans(extras[2].value.plans) : [];
      dashboardData.gstProfile = extras[0].status === "fulfilled" ? extras[0].value.profile : {};
      dashboardData.gstInvoicelocked = extras[0].status === "fulfilled" && extras[0].value.gstinLocked;
      dashboardData.gstProfileLocked = extras[0].status === "fulfilled" && extras[0].value.profileLocked;
      dashboardData.gstCheckout = { enabled: false, gstRate: 18 };
      try { const gst = await fetch(API_BASE + "/api/public/gst-checkout-settings", { cache: "no-store" }); if (gst.ok) { const settings = await gst.json(); dashboardData.gstCheckout = { enabled: settings.enabled === true, gstRate: Number(settings.gstRate) || 18 }; } } catch {}
      dashboardData.gstInvoices = extras[1].status === "fulfilled" ? (extras[1].value.invoices || []) : [];
      dashboardData.gstInvoiceError = extras[1].status === "rejected" ? (extras[1].reason?.message || "Unable to load invoice records.") : "";
      extraDevicesData = extras[3].status === "fulfilled" ? extras[3].value : null;

      if (!dashboardData?.account) {
        throw new Error("Customer account information is unavailable.");
      }

      const serverTime = Date.parse(dashboardData.serverTime);
      serverClockOffset = Number.isFinite(serverTime) ? serverTime - Date.now() : 0;
      renderDashboard();
      renewalTotal();
      extraDevicePurchaseTotal();

    } catch (error) {
      if (redirecting) return;

      if (content) {
        content.innerHTML = `
          <div class="ndc-empty">
            <p>${esc(error.message)}</p>
            <button
              type="button"
              class="ndc-text-button"
              id="ndcRetryDashboard"
            >
              Try again
            </button>
          </div>
        `;

        $("ndcRetryDashboard")?.addEventListener(
          "click",
          loadDashboard
        );
      }
    }
  }

  // ---------------------------------------------------------
  // DASHBOARD RENDERER
  // ---------------------------------------------------------

  // Email guide section numbers include account sections omitted from the portal.
  function formatSetupGuide(content) {
    const guide = content.querySelector(".ndc-setup-guide");
    if (!guide) return;
    let step = 0;
    guide.querySelectorAll("h1, h2, h3, h4, h5, h6").forEach(heading => {
      const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (!node.textContent.trim()) continue;
        const prefix = /^(\s*)(?:step\s+)?\d+\s*[.)\-:·]\s*/i;
        if (prefix.test(node.textContent)) {
          node.textContent = node.textContent.replace(prefix, (_, space) => `${space}${++step}. `);
        }
        break;
      }
    });
    guide.querySelectorAll("a[href]").forEach(link => {
      const label = link.textContent.trim();
      if (!/install|open.*(?:ext|chrome)|click here.*(?:ext|chrome)/i.test(label) &&
        !/chromewebstore\.google\.com|chrome\.google\.com\/webstore/i.test(link.getAttribute("href"))) return;
      link.classList.add("ndc-extension-button");
      link.textContent = /install/i.test(label) ? "Install extension ↗" : "Click here to open extension ↗";
    });
  }

  function currentPlanId(account) {
    // Never silently switch a customer with an unrecognised plan.
    const name = String(account.plan?.id || account.plan?.name || "").trim().toLowerCase();
    return Object.hasOwn(RENEWAL_PRICES, name) ? name : null;
  }

  function renewalCard(account) {
    if (isErpBillingAccount(dashboardData)) return "";
    const planId = currentPlanId(account);
    const billing = vahanBillingDates(account);
    const expiry = billing.paidExpiry;
    const now = billing.now;
    const remaining = expiry - now;
    const hasExpiry = Number.isFinite(expiry);
    const expired = hasExpiry && remaining <= 0;
    const days = hasExpiry ? Math.max(0, Math.ceil(remaining / 86400000)) : null;
    const urgent = hasExpiry && remaining <= 7 * 86400000;
    const panelEnd = Date.parse(account.renewal?.panelExpiresAt || account.panelExpiresAt) || (billing.accessExpiry + 5 * 86400000);
    const canRenew = account.approved === true && !account.disabled && !account.banned &&
      account.renewal?.canRenew !== false && (!hasExpiry || now < panelEnd);
    const start = billing.renewalStart;
    const newExpiry = new Date(start + 30 * 86400000);
    const heading = billing.temporaryActive ? "Payment overdue — temporary access active" : expired ? "Your subscription has expired" : urgent
      ? `Your plan expires in ${days} day${days === 1 ? "" : "s"}` : "Want more time on your current plan?";
    const description = billing.hasGrant
      ? "Renewal continues from your original paid expiry. Temporary access does not add paid days." +
        (newExpiry.getTime() <= now ? " Choose more months to cover the overdue period and restore paid access." : "")
      : expired
      ? "Renew to restore extension access. Your new 30 days begin when payment is verified."
      : hasExpiry ? "Pay now to add 30 days after your current paid expiry. Your remaining paid days are preserved."
        : "Choose a paid plan below. Contact support before replacing access with no expiry.";
    return `
          <section class="ndc-renewal-card${urgent ? " is-urgent" : ""}" aria-labelledby="ndcRenewalHeading">
            <div>
              <span class="ndc-eyebrow">${expired ? "RENEWAL REQUIRED" : urgent ? "RENEWAL REMINDER" : "EXTEND YOUR SUBSCRIPTION"}</span>
              <h2 id="ndcRenewalHeading">${esc(heading)}</h2>
              <p>${esc(description)}</p>
              ${planId && hasExpiry ? `<p class="ndc-renewal-preview">${esc(account.plan.name)} · ${esc(money(RENEWAL_PRICES[planId]))} for 30 days<br>New paid expiry: ${esc(billing.hasGrant ? graceDate(newExpiry) : date(newExpiry))}${expired ? " (estimated)" : ""}</p>` : ""}
              ${expired && Number.isFinite(panelEnd) ? `<p>Panel access for renewal ends ${esc(date(panelEnd))}.</p>` : ""}
              ${!planId ? `<p>Choose your plan using the month selector below.</p>` : ""}
            </div>
            <div class="ndc-renewal-buttons">
              ${paymentTermsNotice()}
              <button type="button" class="ndc-home-button" id="ndcQuickRenew" ${!canRenew || !planId || !hasExpiry || paymentBusy ? "disabled" : ""}>${urgent ? "Renew now" : "Pay now"} — add 30 days</button>
              <button type="button" class="ndc-renewal-more" id="ndcMoreMonths">Want more months?</button>
            </div>
            <p id="ndcQuickRenewStatus" class="ndc-renewal-message" role="status" aria-live="polite"></p>
          </section>`;
  }


  // Dealer settings: a single combined transparent PNG.
  const autoSignTargets = {form21:"Form 21",form20:"Form 20 – Second page","dealer-invoice":"Invoice",inspection:"Inspection"};
  function autoSignStampSection() {
    return `<section class="ndc-page-heading"><span class="ndc-eyebrow">DEALERSHIP SETTINGS</span><h1>Settings</h1><p>Manage your authorized dealership documents.</p></section>
      <section class="ndc-panel-card ndc-sign-settings" id="ndcAutoSignSettings">
        <h2>Auto Sign &amp; Stamp</h2><p>Upload a combined PNG or JPEG. Light paper backgrounds are automatically removed.</p>
        <div class="ndc-sign-upload-card"><div class="ndc-sign-upload-symbol" aria-hidden="true">⇧</div><h3>Upload signature &amp; stamp</h3><p>PNG, JPG or JPEG · automatic background removal</p>
          <label class="ndc-sign-file-button" for="ndcCombinedSignFile">Browse image</label>
          <input class="ndc-sign-file-input" type="file" id="ndcCombinedSignFile" accept=".png,.jpg,.jpeg,image/png,image/jpeg" aria-label="Upload combined signature and stamp image">
          <small>Maximum 2 MB · 2048 × 2048 pixels</small></div>
        <div class="ndc-sign-preview-area" id="ndcCombinedPreview" hidden><h3>Uploaded image preview</h3>
          <div class="ndc-sign-preview-checker"><img id="ndcCombinedImage" alt="Your uploaded signature and stamp combined"></div>
          <p class="ndc-sign-upload-success">✓ Image uploaded successfully</p>
          <div class="ndc-sign-actions"><button type="button" class="ndc-sign-replace" id="ndcSignReplace">↻ Replace</button>
          <button type="button" class="ndc-sign-remove" id="ndcSignRemove">Remove</button></div></div>
        <p class="ndc-sign-legacy-note" id="ndcSignLegacyNote" hidden>Previous separate signature and stamp images remain securely stored, but will not be used by this new combined-image setting.</p>
        <form id="ndcSignPolicyForm"><label class="ndc-sign-toggle"><input name="requestedEnabled" type="checkbox"> Enable automatic sign and stamp for selected supported documents</label>
          <div class="ndc-sign-target-heading"><h3>Apply to documents</h3><label class="ndc-sign-all"><input type="checkbox" id="ndcSignSelectAll"> <span id="ndcSignSelectAllLabel">Select all</span></label></div><div class="ndc-sign-targets">${Object.entries(autoSignTargets).map(([key,label]) => `<label><input type="checkbox" data-sign-target="${key}"> ${label}</label>`).join("")}</div>
          <p class="ndc-sign-notice">Documents are stamped only when a verified dealer signature anchor is found. If text detection fails, scanned pages and images use private OCR on the NDC server; the extension sends only rendered pages for OCR, without saving them as customer documents. Unrecognized layouts remain unchanged. Insurance is excluded.</p>
          <button type="submit" class="ndc-sign-save">Save settings</button><p id="ndcSignStatus" role="status" aria-live="polite"></p></form>
        <section class="ndc-sign-try" id="ndcStampTryHere" hidden>
          <div><span class="ndc-eyebrow">SAFE TESTING</span><h3>Try here — preview the stamped PDF</h3><p>Upload a PDF, scanned PDF or JPG/PNG/WebP image to inspect signature placement. OCR runs when no searchable signature text is found. Nothing is saved as a customer document.</p></div>
          <form id="ndcStampTryForm">
            <label>Document type<select id="ndcStampTryCategory" required>
              <option value="form21">Form 21</option><option value="form20">Form 20 (page 2)</option>
              <option value="dealer-invoice">Dealer invoice</option><option value="inspection">Inspection</option>
            </select></label>
            <label>Sample document<input type="file" id="ndcStampTryFile" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" required></label>
            <button type="submit" class="ndc-sign-save">Generate preview</button>
          </form>
          <p id="ndcStampTryStatus" role="status" aria-live="polite"></p>
          <iframe title="Stamped PDF test preview" id="ndcStampTryFrame" hidden></iframe>
          <a id="ndcStampTryDownload" download="NDC-stamp-preview.pdf" hidden>Download preview PDF</a>
        </section>
      </section>`;
  }
  async function mountAutoSignStamp() {
    const root=$("ndcAutoSignSettings"),form=$("ndcSignPolicyForm");
    if(!root||!form)return;
    const upload=$("ndcCombinedSignFile"),preview=$("ndcCombinedPreview"),img=$("ndcCombinedImage"),status=$("ndcSignStatus");
    const all = root.querySelector("#ndcSignSelectAll");
    const allLabel = root.querySelector("#ndcSignSelectAllLabel");
    const fields = [...root.querySelectorAll("[data-sign-target]")];
    function syncAll() {
      const count = fields.filter(field => field.checked).length;
      all.checked = count === fields.length;
      all.indeterminate = count > 0 && count < fields.length;
      allLabel.textContent = all.checked ? "Deselect all" : "Select all";
    }
    all.addEventListener("change", () => { fields.forEach(field => { field.checked = all.checked; }); syncAll(); });
    fields.forEach(field => field.addEventListener("change", syncAll));
    syncAll();
    let savedInsurancePreference=false;
    let hasAsset=false, pendingRemoval=false, pendingImage=null, busy=false;
    function syncAvailability(){if(busy)return;const active=Boolean(pendingImage)||(hasAsset&&!pendingRemoval);form.elements.requestedEnabled.disabled=!active;all.disabled=!active;fields.forEach(field=>{field.disabled=!active;if(!active)field.checked=false;});if(!active)form.elements.requestedEnabled.checked=false;syncAll();}
    let testPreviewUrl=null;
    let previewUrl=null;
    const setStatus=message=>{status.textContent=message;};
    const loading=document.createElement("div");
    loading.className="ndc-loading";loading.setAttribute("role","status");loading.setAttribute("aria-live","polite");
    root.style.position="relative";
    root.prepend(loading);
    Object.assign(loading.style,{display:"none",position:"absolute",inset:"0",zIndex:"20",margin:"0",minHeight:"0",height:"auto",width:"auto",borderRadius:"inherit",background:"rgba(15,18,22,.78)",backdropFilter:"none",webkitBackdropFilter:"none",filter:"none",alignItems:"center",justifyContent:"center",pointerEvents:"auto"});
    function setBusy(message){
      busy=Boolean(message);root.setAttribute("aria-busy",String(busy));
      loading.style.display=busy?"flex":"none";loading.replaceChildren();
      if(busy){const spinner=document.createElement("span");spinner.className="ndc-spinner";spinner.setAttribute("aria-hidden","true");loading.append(spinner,document.createTextNode(message));}
      root.querySelectorAll("button,input,select").forEach(el=>el.disabled=busy);
      if(!busy)syncAvailability();
    }
    function clearTest(){if(testPreviewUrl)URL.revokeObjectURL(testPreviewUrl);testPreviewUrl=null;const frame=$("ndcStampTryFrame");frame.hidden=true;frame.removeAttribute("src");const link=$("ndcStampTryDownload");link.hidden=true;link.removeAttribute("href");$("ndcStampTryStatus").textContent="";}

    function releasePreview(){if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null;}}
    async function refresh(){
      const {settings}=await api("/api/panel/auto-sign-stamp");
      hasAsset=Boolean(settings.assets?.combined);pendingRemoval=false;pendingImage=null;
      form.elements.requestedEnabled.checked=hasAsset&&settings.requestedEnabled===true;
      for(const [key,value] of Object.entries(settings.targets||{})){const field=root.querySelector(`[data-sign-target="${key}"]`);if(field)field.checked=value===true;}
      syncAll();
      syncAvailability();
      savedInsurancePreference=settings.targets?.insurance===true;
      $("ndcStampTryHere").hidden=!settings.assets?.combined;
      $("ndcSignLegacyNote").hidden=!settings.legacyAssetsPresent;
      preview.hidden=true;releasePreview();img.removeAttribute("src");
      if(settings.assets?.combined){
        const token=sessionStorage.getItem(TOKEN_KEY);
        const response=await fetch(`${API_BASE}/api/panel/auto-sign-stamp/assets/combined`,{headers:{Authorization:`Bearer ${token}`},cache:"no-store",credentials:"omit"});
        if(!response.ok)throw Error("Saved image preview could not be loaded.");
        previewUrl=URL.createObjectURL(await response.blob());img.src=previewUrl;preview.hidden=false;
      }
      setStatus(settings.enabled ? "Automatic signing enabled for selected supported documents. Test placement below before production use." : (settings.assets?.combined ? "Automatic signing is disabled. You can still test placement below." : "Upload the combined PNG to use document previews."));
    }
    form.addEventListener("submit",async event=>{
      event.preventDefault();if(busy)return;setBusy(pendingImage?"Removing background and saving settings…":pendingRemoval?"Removing saved image and saving settings…":"Saving settings…");
      try{const targets=Object.fromEntries(Object.keys(autoSignTargets).map(key=>[key,Boolean(root.querySelector(`[data-sign-target="${key}"]`)?.checked)]));
        await api("/api/panel/auto-sign-stamp",{method:"PUT",body:JSON.stringify({requestedEnabled:form.elements.requestedEnabled.checked,targets:{...targets,insurance:savedInsurancePreference},removeCombined:pendingRemoval,imageData:pendingImage})});
        clearTest();await refresh();setStatus("Settings saved. Supported documents can now use text-anchored stamping when enabled.");
      }catch(error){setStatus(error.message);}finally{setBusy(null); }
    });
    upload.addEventListener("change",async()=>{
      const file=upload.files?.[0];if(!file||busy)return;setBusy("Loading selected image…");
      try{
        if(!["image/png","image/jpeg"].includes(file.type)||file.size===0||file.size>2*1024*1024)throw Error("Choose a PNG, JPG or JPEG no larger than 2 MB.");
        const imageData=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error("Unable to read selected PNG."));reader.readAsDataURL(file);});
        clearTest();pendingImage=imageData;pendingRemoval=false;releasePreview();previewUrl=URL.createObjectURL(file);img.src=previewUrl;preview.hidden=false;$("ndcStampTryHere").hidden=true;syncAvailability();setStatus("Image selected. You can replace it or change settings before saving.");
      }catch(error){setStatus(error.message);}finally{upload.value="";setBusy(null);}
    });
    $("ndcSignReplace").addEventListener("click",()=>{if(!busy)upload.click();});
    $("ndcSignRemove").addEventListener("click",async ()=>{
      if(busy)return;
      const dialog=document.createElement("dialog");
      dialog.className="ndc-logout-dialog";
      dialog.setAttribute("aria-labelledby","ndcStampRemoveTitle");
      dialog.setAttribute("aria-describedby","ndcStampRemoveMessage");
      dialog.innerHTML='<div class="ndc-logout-content"><p class="ndc-logout-eyebrow">AUTO SIGN &amp; STAMP</p><h2 id="ndcStampRemoveTitle">Remove signature and stamp?</h2><p id="ndcStampRemoveMessage">The saved image will only be deleted when you click Save settings.</p><form method="dialog" class="ndc-logout-actions"><button type="submit" value="cancel" class="ndc-logout-cancel" autofocus>Cancel</button><button type="submit" value="remove" class="ndc-logout-confirm">Confirm removal</button></form></div>';
      document.body.append(dialog);
      dialog.addEventListener("close",()=>{const accepted=dialog.returnValue==="remove";dialog.remove();if(!accepted)return;clearTest();pendingImage=null;pendingRemoval=hasAsset;upload.disabled=false;upload.value="";releasePreview();img.removeAttribute("src");preview.hidden=true;$("ndcStampTryHere").hidden=true;syncAvailability();setStatus("Image removed from draft. Choose another image or save settings to apply removal.");},{once:true});
      dialog.showModal();
    });
    const testForm=$("ndcStampTryForm");
    testForm.addEventListener("submit",async event=>{
      event.preventDefault();if(busy)return;
      const file=$("ndcStampTryFile").files?.[0];
      const cat=$("ndcStampTryCategory").value;
      const feedback=$("ndcStampTryStatus"),button=testForm.querySelector('[type="submit"]');
      const type = file?.type || (file?.name?.toLowerCase().endsWith(".pdf") ? "application/pdf" : "");
      if(!file||file.size===0||file.size>5*1024*1024||
        !["application/pdf","image/png","image/jpeg","image/webp"].includes(type)){
        feedback.textContent="Choose a PDF, JPG, PNG or WebP no larger than 5 MB.";return;
      }
      clearTest();setBusy("Generating stamped PDF preview…");feedback.textContent="Generating a private test preview…";
      try{
        const token=sessionStorage.getItem(TOKEN_KEY);
        const response=await fetch(API_BASE+"/api/panel/auto-sign-stamp/preview/"+encodeURIComponent(cat),{
          method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":type},
          body:file,cache:"no-store",credentials:"omit"
        });
        if(!response.ok){const msg=await response.json().catch(()=>({}));throw Error(msg.error||"Preview failed.");}
        if(testPreviewUrl) URL.revokeObjectURL(testPreviewUrl);
        testPreviewUrl=URL.createObjectURL(await response.blob());
        $("ndcStampTryFrame").src=testPreviewUrl;
        $("ndcStampTryFrame").hidden=false;
        const link=$("ndcStampTryDownload");link.href=testPreviewUrl;link.hidden=false;
        feedback.textContent="Preview created. Check placement before saving documents.";
      }catch(error){feedback.textContent=error.message;}
      finally{setBusy(null);}
    });
    setBusy("Loading signature and stamp settings…");try{await refresh();}catch(error){setStatus(error.message);}finally{setBusy(null);}
  }

  function limitedCloudUsageView(account) {
    const cloud=account.cloudAddon||{},used=Math.max(0,Number(cloud.usage?.recordsCreated)||0);
    return '<section class="ndc-panel-card"><h1>Cloud</h1><div class="ndc-detail-line"><span>This month’s limit</span><b>'+Number(cloud.monthlyRecordLimit??400).toLocaleString("en-IN")+'</b></div><div class="ndc-detail-line"><span>Used this month</span><b>'+used.toLocaleString('en-IN')+'</b></div>'+(cloud.customPlan?'<div class="ndc-detail-line"><span>Monthly Cloud price (before GST)</span><b>'+(Number(cloud.customPlan.pricePaise)/100).toLocaleString("en-IN",{style:"currency",currency:"INR"})+'</b></div>':"")+'</section>';
  }
  function renderDashboard() {
    const data = dashboardData;

    if (!data?.account) return;

    const account = data.account;
    const erpBilling = isErpBillingAccount(data);
    const portalProductName = document.getElementById("ndcPortalProductName");
    if (portalProductName) portalProductName.textContent = erpBilling ? "DEALERSPHERE ERP" : "VAHAN NDC TOOL";
    document.title = erpBilling ? "DealerSphere ERP | Customer Portal" : "Customer Portal | Next Dimension Customs";
    if (erpBilling && activeSection === "extra-devices") activeSection = "subscription";
    for (const node of document.querySelectorAll('[data-section="extra-devices"]')) node.hidden = erpBilling;
    if(data.workspace?.limited&&activeSection==="cloud-storage")activeSection="cloud";
    if(!data.workspace?.limited&&activeSection==="cloud")activeSection="cloud-storage";
    const greeting = $("ndcCustomerWelcome");
    if (greeting) greeting.textContent = `Welcome back, ${account.name || account.username}`;

    const sessions = Array.isArray(data.sessions)
      ? data.sessions
      : [];

    const payments = Array.isArray(data.payments)
      ? data.payments
      : [];

    const activeSessions = sessions.filter(
      (session) => session.status === "active"
    );

    const status = account.status || "unknown";

    const safeStatus = String(status).replace(
      /[^a-z0-9_-]/gi,
      ""
    );

    const badge = `
      <span class="ndc-status ndc-status-${esc(safeStatus)}">
        ${esc(statusLabel(status))}
      </span>
    `;

    // -------------------------------------------------------
    // FEATURES
    // -------------------------------------------------------

    // -------------------------------------------------------
    // FEATURES FROM ACCOUNT API
    // -------------------------------------------------------

    const erpTrial = data.dealerSphere?.isDemo ? data.dealerSphere : null;
    const standaloneErpTrial = erpTrial && !account.plan?.name;
    const featureEntries = [
      ...Object.entries(account.features || {}).filter(([key]) => key !== "maxDevices"),
      ...(erpTrial ? [["fullDealerSphereERP", erpTrial.active], ["unlimitedERPUsage", erpTrial.active && erpTrial.unlimitedUsage], ["includedVAHANExtension", erpTrial.active && erpTrial.includedExtensionLogins > 0]] : []),
      ["maxDevices", standaloneErpTrial ? 0 : Number(account.maxDevices) || 1]
    ];

    const erpFeatures = renderErpFeatureCatalog(buildErpFeatureCatalog(data));
    const enabledFeatureCount = featureEntries.filter(([, value]) => Boolean(value)).length;
    const featureSummary = `<div class="ndc-feature-summary"><strong>${enabledFeatureCount}</strong><span>Feature${enabledFeatureCount === 1 ? "" : "s"} enabled</span></div>`;

    const features = featureEntries.map(([key, value], index) => {
      const isMaxDevices = key === "maxDevices";

      const label = isMaxDevices
        ? (standaloneErpTrial ? "Separate VAHAN devices" : "Maximum Allowed Devices")
        : key.replace(/([A-Z])/g, " $1").replace(/^./, c => c.toUpperCase());

      return `
    <div class="ndc-feature">
      <span class="ndc-feature-name"><span class="ndc-feature-number">${index + 1}</span><span>${esc(label)}</span></span>
      <b class="${value ? "is-on" : "is-off"}">
        ${isMaxDevices ? `${value} Device${value === 1 ? "" : "s"}` : value ? "Enabled" : "Disabled"}
      </b>
    </div>
  `;
    }).join("");



    // -------------------------------------------------------
    // PAYMENT HISTORY
    // -------------------------------------------------------

    const paymentRows = payments.length
      ? payments.map((payment) => `
          <tr>
            <td>${esc(date(payment.paidAt || payment.createdAt))}</td>

            <td>
              ${esc(money(payment.amount, payment.currency))}
            </td>

            <td>${esc(payment.method || "—")}</td>

            <td>
              <span class="ndc-payment-status ndc-payment-${esc(
        String(payment.status || "unknown").replace(
          /[^a-z0-9_-]/gi,
          ""
        )
      )}">
                ${esc(payment.status || "Unknown")}
              </span>
            </td>

            <td>${esc(payment.reference || "—")}</td>
          </tr>
        `).join("")
      : `
          <tr>
            <td colspan="5" class="ndc-empty">
              No payment records available yet.
            </td>
          </tr>
        `;

    // -------------------------------------------------------
    // SESSION LIST
    // -------------------------------------------------------

    const sessionRows = sessions.length
      ? sessions.map((session) => {
        const isCurrent = session.current === true;
        const isActive = session.status === "active";

        const sessionTitle = isCurrent
          ? "This device · Current session"
          : session.type === "extension"
            ? "VAHAN extension session"
            : session.type === "cloud_workspace"
              ? "DealerSphere session"
              : "Customer portal session";

        return `
            <div class="ndc-session">

              <div class="ndc-session-icon">
                ${isCurrent ? "◉" : "⌁"}
              </div>

              <div class="ndc-session-main">

                <b>${esc(session.alias || sessionTitle)}</b>
                <form class="ndc-device-alias-form" data-device-session="${esc(session.id)}" data-device-type="${esc(session.type)}">
                  <label>Device name<input name="alias" maxlength="80" placeholder="e.g. Nandhu’s laptop" value="${esc(session.alias || '')}" aria-label="Name this device" /></label>
                  <button type="submit" class="ndc-text-button">Save name</button><small role="status"></small>
                </form>

                <span>
                  ${esc(
          session.userAgent ||
          "Device details unavailable"
        )}
                </span>

                <small>
                  Signed in ${esc(date(session.createdAt))}
                  · Expires ${esc(date(session.expiresAt))}
                </small>

              </div>

              <div class="ndc-session-actions">

                <span class="ndc-status ndc-status-${isActive ? "active" : "expired"
          }">
                  ${esc(session.status || "Unknown")}
                </span>

                ${isActive && !isCurrent
            ? `
                      <button
                        type="button"
                        class="ndc-small-danger ndc-danger-button"
                        data-revoke-session="${esc(session.id)}"
                        data-session-type="${esc(session.type || "customer_portal")}"
                      >
                        Revoke
                      </button>
                    `
            : ""
          }

              </div>

            </div>
          `;
      }).join("")
      : `
          <div class="ndc-empty">
            No panel sessions found.
          </div>
        `;

    // -------------------------------------------------------
    // ACCOUNT DETAILS
    // -------------------------------------------------------

    const lastPayment =
      account.lastPaymentAt ||
      payments.find((payment) => payment.status === "paid")?.paidAt;

    const planName =
      account.plan?.name || (erpTrial ? "DealerSphere ERP Demo" : data.dealerSphere?.expiresAt ? "DealerSphere ERP" : "No plan assigned");

    const billing = vahanBillingDates(account);
    const overviewExpiry = standaloneErpTrial ? erpTrial.expiresAt : account.expiresAt;
    const showVahanGrace = billing.overdue && !standaloneErpTrial;
    const overviewDevices = standaloneErpTrial ? 0 : Number(account.maxDevices) || 1;
    const planPrice =
      standaloneErpTrial ? "Free trial" : account.plan?.price == null
        ? "Not set"
        : money(
          account.plan.price,
          account.plan.currency || "INR"
        );

    let sectionHTML = "";

    // =======================================================
    // OVERVIEW
    // =======================================================

    if (activeSection === "overview") {
      sectionHTML = `
        ${subscriptionVisual(account)}
        ${dealerSphereSubscriptionDetails(data)}

        ${renewalCard(account)}
        ${referralCard(account)}


        <div class="ndc-welcome">

          <div>
            <span class="ndc-eyebrow">
              CUSTOMER CONTROL CENTER
            </span>

            <h1>
              Welcome back, ${esc(account.name || account.username)}
            </h1>

            <p>
              Your NDC account overview and subscription details.
            </p>
          </div>

          ${badge}

        </div>

        <div class="ndc-stat-grid">

          <article class="ndc-stat">
            <span>Current plan</span>
            <strong>${esc(planName)}</strong>
            <small>${esc(planPrice)}</small>
          </article>



          <article class="ndc-stat">
            <span>Account status</span>
            <strong>${esc(statusLabel(status))}</strong>
            <small>
              ${account.approved ? "Approved" : "Approval required"}
            </small>
          </article>

          <article class="ndc-stat">
            <span>${showVahanGrace ? (billing.temporaryActive ? "Temporary access until" : "Temporary access deadline") : account.plan?.name ? "VAHAN expiry" : data.dealerSphere?.expiresAt ? "DealerSphere expiry" : "Account expiry"}</span>
            <strong>
              ${showVahanGrace ? esc(graceDate(billing.temporaryUntil)) : standaloneErpTrial ? esc(date(erpTrial.expiresAt)) : account.plan?.name || !data.dealerSphere?.expiresAt ? (account.expiresAt
          ? esc(date(account.expiresAt))
          : "No expiry") : esc(date(data.dealerSphere.expiresAt))
        }
            </strong>
            <small>${showVahanGrace ? "Paid expiry: " + esc(graceDate(billing.paidExpiry)) : "Access validity"}</small>
          </article>

          <article class="ndc-stat">
            <span>Active panel sessions</span>
            <strong>
              ${standaloneErpTrial ? activeSessions.length : activeSessions.length + " / " + overviewDevices}
            </strong>
            <small>${standaloneErpTrial ? "Customer panel sessions" : "Device allowance"}</small>
          </article>

        </div>

        <div class="ndc-two-col">

          <section class="ndc-panel-card">

            <div class="ndc-card-heading">

              <div>
                <span class="ndc-eyebrow">SUBSCRIPTION</span>
                <h2>Plan overview</h2>
              </div>

              <span class="ndc-mini-icon">◇</span>

            </div>

            <div class="ndc-plan-name">
              ${esc(planName)}
            </div>

            <div class="ndc-plan-price">
              ${esc(planPrice)}
              <small>
                ${standaloneErpTrial || account.plan?.price == null ? "" : "/ plan"}
              </small>
            </div>

            <div class="ndc-detail-line">
              <span>Started</span>
              <b>${esc(date(standaloneErpTrial ? erpTrial.periodStart : account.plan?.startedAt))}</b>
            </div>

            <div class="ndc-detail-line">
              <span>${showVahanGrace ? "Payment overdue since" : standaloneErpTrial ? "Trial expires" : "Next payment"}</span>
              <b>${esc(showVahanGrace ? graceDate(billing.paidExpiry) : date(standaloneErpTrial ? erpTrial.expiresAt : account.plan?.nextPaymentAt))}</b>
            </div>

            <div class="ndc-detail-line">
              <span>Last payment</span>
              <b>${esc(date(lastPayment))}</b>
            </div>

          </section>

          <section class="ndc-panel-card">

            <div class="ndc-card-heading">

              <div>
                <span class="ndc-eyebrow">ACCOUNT HEALTH</span>
                <h2>Access & security</h2>
              </div>

              <span class="ndc-mini-icon">⌑</span>

            </div>

            <div class="ndc-detail-line">
              <span>Approval</span>
              <b>${account.approved ? "Approved" : "Pending"}</b>
            </div>

            <div class="ndc-detail-line">
              <span>Disabled</span>
              <b>${account.disabled ? "Yes" : "No"}</b>
            </div>

            <div class="ndc-detail-line">
              <span>Banned</span>
              <b>${account.banned ? "Yes" : "No"}</b>
            </div>

            <div class="ndc-detail-line">
              <span>${standaloneErpTrial ? "Included TR Operator extension logins" : "Maximum devices"}</span>
              <b>${standaloneErpTrial ? erpTrial.includedExtensionLogins : overviewDevices}</b>
            </div>

            <div class="ndc-detail-line">
              <span>Registered email</span>
            <b>${esc(account.email || "Not provided")}</b>
          </div>
          <div class="ndc-detail-line">
            <span>Panel identity</span>
              <b>${esc(account.useradminUsername || "—")}</b>
            </div>

          </section>

        </div>

        <section class="ndc-panel-card">

          <div class="ndc-card-heading">

            <div>
              <span class="ndc-eyebrow">YOUR ACCESS</span>
              <h2>Enabled features</h2>
            </div>

            <button
              class="ndc-text-button"
              data-go-section="features"
            >
              View all
            </button>

          </div>

          ${erpFeatures || `${featureSummary}<div class="ndc-feature-grid">${features}</div>`}

        </section>

        <section class="ndc-panel-card">

          <div class="ndc-card-heading">

            <div>
              <span class="ndc-eyebrow">RECENT ACTIVITY</span>
              <h2>Latest payments</h2>
            </div>

            <button
              class="ndc-text-button"
              data-go-section="payments"
            >
              Payment history
            </button>

          </div>

          <div class="ndc-table-wrap">

            <table class="ndc-table">

              <thead>
                <tr>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Method</th>
                  <th>Status</th>
                  <th>Reference</th>
                </tr>
              </thead>

              <tbody>
                ${paymentRows}
              </tbody>

            </table>

          </div>

        </section>
      `;
    }

    // =======================================================
    // PROFILE
    // =======================================================

    else if (activeSection === "profile") {
      sectionHTML = `

        <div class="ndc-page-heading">
          <span class="ndc-eyebrow">PERSONAL INFORMATION</span>
          <h1>My profile</h1>
          <p>Your registered customer identity.</p>
        </div>

        <section class="ndc-panel-card">

          <div class="ndc-detail-line">
            <span>Display name</span>
            <b>${esc(account.name || "Not provided")}</b>
          </div>

          <div class="ndc-detail-line">
            <span>Username</span>
            <b>${esc(account.username)}</b>
          </div>

          <div class="ndc-detail-line">
            <span>Registered email</span>
            <b>${esc(account.email || "Not provided")}</b>
          </div>
          <div class="ndc-detail-line">
            <span>Panel identity</span>
            <b>${esc(account.useradminUsername || "—")}</b>
          </div>

          <div class="ndc-detail-line">
            <span>Account created</span>
            <b>${esc(date(account.createdAt))}</b>
          </div>

          <div class="ndc-detail-line">
            <span>Account ID</span>
            <b class="ndc-mono">${esc(account.id)}</b>
          </div>

        </section>

        <section class="ndc-panel-card ndc-gst-profile-card">
          <div class="ndc-card-heading"><div><span class="ndc-eyebrow">BILLING DETAILS</span><h2>GST and business profile</h2></div></div>
          <p class="ndc-note">${dashboardData.gstProfileLocked ? "These GST billing details were submitted during signup and are locked. Contact NDC support if they need correction." : "Add your billing details to complete pending invoices and use GST enabled checkout. GSTIN locks after the first save; other business details can be edited."}</p>
          <form id="ndcGstProfileForm" class="ndc-gst-profile-form">
            <label>GSTIN<input name="gstin" maxlength="15" autocomplete="off" value="${esc(dashboardData.gstProfile?.gstin || "")}" ${dashboardData.gstInvoicelocked ? "readonly" : ""} ${dashboardData.gstProfileLocked ? "disabled" : ""} required></label>
            <label>Trade name<input name="tradeName" maxlength="120" value="${esc(dashboardData.gstProfile?.tradeName || "")}" ${dashboardData.gstProfileLocked ? "disabled" : ""}></label>
            <label>Business name<input name="businessName" maxlength="160" value="${esc(dashboardData.gstProfile?.businessName || "")}" required ${dashboardData.gstProfileLocked ? "disabled" : ""}></label>
            <label>Business billing address<textarea name="businessAddress" maxlength="500" rows="3" required ${dashboardData.gstProfileLocked ? "disabled" : ""}>${esc(dashboardData.gstProfile?.businessAddress || "")}</textarea></label>
            <label>State code<input name="stateCode" inputmode="numeric" maxlength="2" value="${esc(dashboardData.gstProfile?.stateCode || "")}" placeholder="For example, 36" required ${dashboardData.gstProfileLocked ? "disabled" : ""}></label>
            <label>Business phone<input name="phone" maxlength="20" inputmode="tel" value="${esc(dashboardData.gstProfile?.phone || "")}" ${dashboardData.gstProfileLocked ? "disabled" : ""}></label>
            <div class="ndc-gst-form-actions"><button type="submit" class="ndc-home-button" ${dashboardData.gstProfileLocked ? "disabled" : ""}>Save business details</button><span role="status" data-gst-profile-status></span></div>
          </form>
        </section>
      `;
    }

    // =======================================================
    // SUBSCRIPTION
    // =======================================================

    else if (activeSection === "setup") {
      sectionHTML = `<div class="ndc-page-heading"><span class="ndc-eyebrow">GET STARTED</span><h1>Setup & usage guide</h1><p>The same installation and usage instructions included in your setup email, with your account usernames.</p></div><section class="ndc-panel-card ndc-setup-guide">${account.setupGuideHtml ? `<table role="presentation" width="100%">${account.setupGuideHtml}</table>` : '<p>Your server needs the matching update to load the shared setup guide. Please deploy the included backend files.</p>'}</section>`;
    }

    else if (activeSection === "subscription" && erpBilling) {
      sectionHTML = erpSubscriptionContent(data);
    }
    else if (activeSection === "subscription") {
      sectionHTML = `
        ${renewalCard(account)}
        ${referralCard(account)}


        <div class="ndc-page-heading">
          <span class="ndc-eyebrow">PLAN & BILLING</span>
          <h1>Subscription</h1>
          <p>Your current plan and renewal schedule.</p>
          ${account.isDemo ? '<aside class="ndc-security-note"><strong>Demo access</strong><p>Purchase a subscription below to convert this demo account into a paid account. Your current demo access remains valid through its expiry, and any payment is verified by the server before paid access is granted.</p></aside>' : ''}
        </div>

        ${subscriptionVisual(account)}

        <section class="ndc-panel-card">
          <div class="ndc-billing-actions">
            <h3>Manage your subscription</h3>
            <p>Upgrades increase logins immediately after verified payment. A lower plan starts after your current paid entitlement ends. Existing paid time is preserved. Payments are processed securely through Razorpay.</p>
            <form id="ndcRenewalForm" tabindex="-1">
              <aside class="ndc-shared-features"><h3>Included in every plan</h3><ul>${Object.entries(accountPlans[0]?.features || {}).filter(([k, v]) => v === true && accountPlans.every(p => p.features?.[k] === true)).map(([k]) => `<li>${esc(NDCPlans.label(k))}</li>`).join('')}</ul></aside><fieldset class="ndc-choice-group"><legend>01 · Choose your plan</legend>
              <div class="ndc-plan-options">${availablePlans(account).map((p, i) => `<label class="ndc-choice ndc-plan-choice"><input type="radio" name="renewalPlan" value="${esc(p.id)}" ${i === 0 ? "checked" : ""} required><span><small>${p.visibility === 'restricted' ? 'YOUR PRIVATE PLAN' : p.id === 'test' ? 'AUTHORIZED TESTING' : 'MONTHLY MEMBERSHIP'}</small><strong>${esc(p.name)}</strong><b>${esc(money(p.monthlyPrice))}<small> / month</small></b><em>${esc(planDevices(account, p))} devices · ${esc(p.durationDays)} days/month</em><ul>${Object.entries(p.features || {}).filter(([, v]) => v === true).map(([key]) => `<li>${esc(NDCPlans.featureLabel(p, key))}</li>`).join('')}</ul></span></label>`).join('')}</div></fieldset>
              <div class="ndc-renewal-purchase-details">
              <fieldset class="ndc-choice-group"><legend>02 · Add more time</legend><p>Each month adds 30 days. Choose 1–12 months.</p>
              <div class="ndc-month-options">${Array.from({ length: 12 }, (_, i) => `<label class="ndc-choice ndc-month-choice"><input type="radio" name="renewalMonths" value="${i + 1}" ${i === 0 ? 'checked' : ''}><span><strong>${i + 1}</strong><small>${i === 0 ? 'month' : 'months'}</small></span></label>`).join('')}</div></fieldset>
              <fieldset class="ndc-choice-group ndc-extra-device-renewal"><legend>03 · Optional Extra Device Renewal</legend><p>Choose how many currently paid extra devices to carry into this subscription period. Existing access remains active through its current expiry.</p><label for="ndcExtraDeviceRenewalQuantity">Extra devices to renew</label><select id="ndcExtraDeviceRenewalQuantity">${Array.from({ length: Number(extraDevicesData?.activeExtraDeviceCount || 0) + 1 }, (_, i) => `<option value="${i}" ${i === 0 ? "selected" : ""}>${i === 0 ? "None" : i + " device" + (i === 1 ? "" : "s")}</option>`).join("")}</select><small>${extraDevicesData?.activeExtraDeviceCount ? `${money(extraDevicesData.settings?.monthlyPrice)} per device per month` : "You have no currently active paid extra devices to renew."}</small></fieldset><fieldset class="ndc-choice-group ndc-cloud-addon-options" hidden><legend>04 · Optional Cloud Storage</legend><p>Cloud plans are one-time record allowances. The added records remain available through paid-plan renewals. Limited Cloud documents expire 30 days after upload; ERP documents have no automatic 30-day deletion.</p><label class="ndc-cloud-addon-toggle"><input type="checkbox" id="ndcRenewalCloudEnabled"><span><strong>Add Cloud Storage</strong><em>Choose this only if you want cloud storage with this subscription.</em></span></label><div id="ndcRenewalCloudOptions" hidden><div class="ndc-plan-options">${(dashboardData.cloudAddonPlans || []).map(plan => '<div class="ndc-cloud-plan-card"><label class="ndc-choice ndc-cloud-addon-choice"><input type="radio" name="renewalCloudAddon" value="' + esc(plan.id) + '"><span><small>CLOUD STORAGE · ' + (plan.structure === "flex" ? "FLEX · ONE TIME" : "FIXED · ONE TIME") + '</small><strong>' + esc(plan.name) + '</strong><b>' + esc(money(plan.structure === "flex" ? plan.perCustomerPrice : plan.price)) + (plan.structure === "flex" ? '<small> / record · one time</small>' : '<small> one time</small>') + '</b><em>' + (plan.structure === "flex" ? "Choose additional records, up to " + Number(plan.recordLimit).toLocaleString("en-IN") : Number(plan.recordLimit).toLocaleString("en-IN") + " customer records") + ' · 12 document slots each; limited Cloud documents expire after 30 days</em></span></label>' + (plan.structure === "flex" ? '<label class="ndc-cloud-flex-quantity" data-cloud-quantity-wrap="' + esc(plan.id) + '" hidden><span>Additional customer records</span><input type="number" min="1" max="' + Number(plan.recordLimit) + '" value="' + Math.min(100, Number(plan.recordLimit) || 100) + '" inputmode="numeric" data-cloud-quantity="' + esc(plan.id) + '" aria-label="Additional customer records"></label>' : "") + '</div>').join("")}</div></div></fieldset>
              <div id="ndcRenewalOffer"></div>
              <div id="ndcRenewalPreview" class="ndc-renewal-preview" aria-live="polite"></div>
              ${checkoutBillingDetails(data, data.gstCheckout?.enabled)}
              <div id="ndcRenewalTotal" class="ndc-checkout-payment-summary ndc-renewal-payment-summary" aria-live="polite"></div>
              ${paymentTermsNotice()}
              <button class="ndc-home-button" id="ndcRenewalSubmit" type="submit">Pay securely</button>
              ${razorpaySecurityPanel()}
              <div id="ndcRenewalVerification" class="ndc-renewal-verification" role="status" aria-live="assertive" aria-atomic="true" hidden>
                <div class="ndc-renewal-verification-card">
                  <span class="ndc-renewal-verification-spinner" aria-hidden="true"></span>
                  <p class="ndc-renewal-verification-label">PAYMENT VERIFICATION</p>
                  <h2>Verifying your renewal</h2>
                  <p>We received the payment response and are confirming it securely. Please keep this page open while we update your subscription.</p>
                </div>
              </div>
              <p id="ndcRenewalStatus" role="status" aria-live="polite"></p>
            </div>
            </form>
          </div>
        </section>
        ${dealerSphereCheckout(data)}
      `;
    }

    else if (activeSection === "extra-devices") {
      const extra = extraDevicesData || {}, entitlements = extra.extraDeviceEntitlements || [];
      const maxQuantity = Math.max(0, Math.min(Number(extra.settings?.maxPerPurchase) || 0,
        (Number(extra.settings?.maxPerCustomer) || 0) - (Number(extra.activeExtraDeviceCount) || 0),
        100 - (Number(extra.currentDeviceLimit) || Number(account.maxDevices) || 1)));
      const purchases = [...(extra.purchases || [])].sort((a,b) => new Date(b.paidAt || 0) - new Date(a.paidAt || 0));
      const entitlementRows = entitlements.map(item => `<tr><td>${Number(item.quantity) || 0}</td><td>${esc(money(item.monthlyPrice))}</td><td>${esc(date(item.startsAt))}</td><td>${esc(date(item.expiresAt))}</td><td>${item.active ? "Active" : esc(item.status || "Expired")}</td><td>${item.active ? `<button type="button" class="ndc-text-button" data-unlink-extra-device="${esc(item.id)}">Unlink</button>` : "—"}</td></tr>`).join("") || '<tr><td colspan="6" class="ndc-empty">No extra device entitlements yet.</td></tr>';
      const purchaseRows = purchases.map(item => `<tr><td>${esc(date(item.paidAt))}</td><td>${Number(item.quantity) || 0}</td><td>${esc(money(item.monthlyPrice))}</td><td>${esc(money(item.taxableAmount))}</td><td>${esc(money(item.gstAmount))}</td><td>${esc(money(item.amount))}</td><td>${esc(item.reference || "—")}</td></tr>`).join("") || '<tr><td colspan="7" class="ndc-empty">No verified purchases yet.</td></tr>';
      sectionHTML = `
        <div class="ndc-page-heading"><span class="ndc-eyebrow">DEVICE ACCESS</span><h1>Extra Devices</h1><p>Purchase additional VAHAN NDC TOOL logins for your current paid subscription.</p></div>
        <section class="ndc-panel-card ndc-extra-device-allocation"><div class="ndc-card-heading"><div><span class="ndc-eyebrow">CURRENT ALLOCATION</span><h2>${Number(extra.currentDeviceLimit) || Number(account.maxDevices) || 1} device logins</h2></div><span class="ndc-membership-state">${Number(extra.activeExtraDeviceCount) || 0} paid extra</span></div><div class="ndc-detail-line"><span>Included plan allocation</span><b>${Number(extra.baseDeviceLimit) || Number(account.baseMaxDevices) || 1}</b></div><div class="ndc-detail-line"><span>Current subscription expiry</span><b>${esc(date(extra.expiresAt || account.expiresAt))}</b></div><p>Standalone extra device purchases end with your current subscription and never add subscription days.</p></section>
        <section class="ndc-panel-card ndc-extra-device-purchase"><span class="ndc-eyebrow">SECURE CHECKOUT</span><h2>Purchase extra device logins</h2><p>${extra.eligible ? `${esc(money(extra.settings?.monthlyPrice))} per device for each 30-day billing cycle. Your first charge is prorated through ${esc(date(extra.expiresAt || account.expiresAt))}.` : esc(extra.eligibilityMessage || "Extra device purchases are unavailable for this account right now.")}</p>
          ${extra.eligible && maxQuantity > 0 ? `<label for="ndcExtraDevicePurchaseQuantity">Quantity</label><select id="ndcExtraDevicePurchaseQuantity">${Array.from({length:maxQuantity},(_,i)=>`<option value="${i+1}">${i+1} device${i===0?"":"s"}</option>`).join("")}</select><div id="ndcExtraDevicePurchaseSummary" class="ndc-checkout-payment-summary" aria-live="polite"></div>${paymentTermsNotice()}<button class="ndc-home-button" id="ndcExtraDevicePurchaseSubmit" type="button">Pay securely</button>${razorpaySecurityPanel()}<div class="ndc-renewal-verification" id="ndcExtraDeviceVerification" role="status" aria-live="assertive" hidden><div class="ndc-renewal-verification-card"><span class="ndc-renewal-verification-spinner" aria-hidden="true"></span><p class="ndc-renewal-verification-label">PAYMENT VERIFICATION</p><h2>Verifying your payment</h2><p>Please keep this page open while we confirm your device access.</p></div></div><p id="ndcExtraDevicePurchaseStatus" role="status" aria-live="polite"></p>` : `<p class="ndc-extra-device-unavailable">${esc(extra.eligibilityMessage || "Your current device limit or purchase allowance has been reached.")}</p>`}
        </section>
        <section class="ndc-panel-card"><h2>Device entitlement history</h2><div class="ndc-table-wrap"><table class="ndc-table"><thead><tr><th>Quantity</th><th>Monthly rate</th><th>Starts</th><th>Expires</th><th>Status</th><th>Action</th></tr></thead><tbody>${entitlementRows}</tbody></table></div></section>
        <section class="ndc-panel-card"><h2>Extra device purchase history</h2><div class="ndc-table-wrap"><table class="ndc-table"><thead><tr><th>Paid on</th><th>Quantity</th><th>Monthly rate</th><th>Taxable</th><th>GST</th><th>Total paid</th><th>Payment reference</th></tr></thead><tbody>${purchaseRows}</tbody></table></div></section>`;
    }

    // =======================================================
    // CLOUD STORAGE
    // =======================================================
    else if (activeSection === "cloud-storage") {
      const cloud = account.cloudAddon || {}, usage = cloud.usage || {};
      const erpView = erpBilling || data.workspace?.erp === true || account.workspace?.erp === true;
      const dealerSphere = data.dealerSphere || {};
      const dealerSphereOwned = data.workspace?.limited ? false : dealerSphere.accessAllowed === true;
      const workspaceDevices = data.cloudWorkspaceDevices || {};
      const workspaceActive = Number(workspaceDevices.activeCount) || 0;
      const workspaceMax = Number(workspaceDevices.maxDevices) || 0;
      const workspaceAvailable = Number(workspaceDevices.availableSlots) || 0;
      const workspaceDedicated = dealerSphere.allocations?.totalEmployee ?? Math.max(50, Number(account.cloudLoginLimit) || 0);
      const workspaceBorrowable = 0;
      const workspaceProgress = workspaceMax > 0 ? Math.min(100, Math.round(workspaceActive / workspaceMax * 100)) : 0;
      const history = Array.isArray(cloud.limitHistory) ? [...cloud.limitHistory].reverse() : [];
      const cloudPayments = payments.filter(payment => payment.cloudAddonSnapshot || payment.purpose === "cloud_addon");
      const recordLimit = Number(cloud.recordLimit || usage.limit) || 0;
      const recordsUsed = Number(usage.recordsCreated) || 0;
      const recordsLeft = Math.max(0, recordLimit - recordsUsed);
      const historyRows = history.length ? history.map(item => `<tr><td>${esc(item.planName || item.planId || "Cloud Storage")}</td><td>${Number(item.addedRecords || 0).toLocaleString("en-IN")}</td><td>${Number(item.totalRecords || 0).toLocaleString("en-IN")}</td><td>${esc(money(item.amountPaid || 0))}</td><td>${esc(date(item.purchasedAt))}</td></tr>`).join("") : '<tr><td colspan="5" class="ndc-empty">No cloud add-on purchases yet.</td></tr>';
      const cloudPaymentRows = cloudPayments.length ? cloudPayments.map(payment => `<tr><td>${esc(date(payment.paidAt || payment.createdAt))}</td><td>${esc(payment.cloudAddonSnapshot?.name || payment.planName || "Cloud Storage")}${payment.planId ? " · paid plan + cloud" : " · cloud only"}</td><td>${esc(money(payment.cloudAddonSnapshot?.amountPaid ?? payment.amount, payment.currency || "INR"))}</td><td>${esc(payment.status || "Unknown")}</td><td class="ndc-mono">${esc(payment.reference || "—")}</td></tr>`).join("") : '<tr><td colspan="5" class="ndc-empty">No cloud add-on payments recorded yet.</td></tr>';
      sectionHTML = `
        <div id="ndcCloudDashboardSections">
        <div class="ndc-page-heading"><span class="ndc-eyebrow">DEALERSHIP MANAGEMENT</span><h1>DealerSphere</h1><p>${dealerSphereOwned ? "Manage your dealership employees, branding, permissions and allowed Google Drive integrations." : "DealerSphere is an independent dealership management subscription."}</p></div>
        ${dealerSphereOwned ? "" : `<section class="ndc-panel-card"><h2>Get DealerSphere</h2><p>Full ERP with employee accounts, software updates and technical support.</p><button type="button" class="ndc-home-button" data-go-section="subscription">Get DealerSphere</button></section>`}
        <div ${dealerSphereOwned ? "" : "hidden"}>
        <section class="ndc-panel-card" id="ndcCloudSubUserSettings" style="padding:clamp(16px,4vw,28px)">
          <span class="ndc-eyebrow">DEALERSHIP EMPLOYEES</span><h2 style="margin:8px 0">DealerSphere Employee IDs</h2>
          <p>Create individual IDs for dealership staff. Monthly DealerSphere accounts allow one active login per employee. Eligible TR Operator IDs include extension access. Only your administrator can manage employee passwords.</p>
          <div style="display:flex;flex-direction:row;flex-wrap:wrap;align-items:center;gap:8px"><strong data-sub-quota style="display:inline-block;padding:8px 14px;border:1px solid #a88b45;border-radius:999px;color:#e1bf62;background:#302719;max-width:100%;box-sizing:border-box">Loading other profession user limit…</strong><strong data-tr-quota style="display:inline-block;padding:8px 14px;border:1px solid #a88b45;border-radius:999px;color:#e1bf62;background:#302719;max-width:100%;box-sizing:border-box">Loading TR Operator limit…</strong><strong data-total-quota hidden></strong></div>
          <details style="margin:12px 0;padding:12px;border:1px solid #49412c;border-radius:12px"><summary>Manage dealership branches / outlets</summary>
            <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px"><input data-branch-name maxlength="80" placeholder="Branch / Outlet name" style="flex:1;min-width:150px"><button type="button" data-branch-create class="ndc-text-button">Add branch</button></div>
            <div data-branch-list style="margin-top:10px"></div>
          </details>
          <form autocomplete="off" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin:16px 0">
            <label>Employee name<input name="name" maxlength="80" placeholder="Employee full name" required></label>
            <label>Unique user ID<input name="username" minlength="3" maxlength="32" pattern="[A-Za-z0-9][A-Za-z0-9_.\\-]{2,31}" autocapitalize="off" spellcheck="false" placeholder="sales_exec01" required></label>
            <label>Password<input name="password" type="password" minlength="12" maxlength="72" autocomplete="new-password" placeholder="Minimum 12 characters" required></label>
            <label>Mobile number<input name="mobileNumber" type="tel" inputmode="numeric" pattern="[6-9][0-9]{9}" maxlength="10" placeholder="10-digit mobile number" required></label>
            <label>Profession<select name="profession" required><option value="">Select profession</option><option>TR Operator</option><option>Sales Executive</option></select></label>
            <label>Employee ID (optional)<input name="employeeId" maxlength="40" placeholder="EMP001"></label>
            <label>Branch / Outlet<select name="branch"><option value="">No branch selected</option></select></label>
            <label>Email address<input name="email" type="email" maxlength="150" placeholder="employee@example.com"></label>
            <label>Joining date<input name="joiningDate" type="date"></label>
            <label>Reporting manager<input name="reportingManager" maxlength="80" placeholder="Manager name"></label>
            <label>Account expiry date<input name="accountExpiresAt" type="date"></label>
            <fieldset style="grid-column:1/-1;border:1px solid #49412c;border-radius:12px;padding:12px"><legend>Access permissions</legend>
              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px">
              <label><input type="checkbox" name="permission_createCustomers" checked> Create customers</label>
              <label><input type="checkbox" name="permission_editCustomers" checked> Edit customer details</label>
              <label><input type="checkbox" name="permission_uploadDocuments" checked> Upload documents</label>
              <label><input type="checkbox" name="permission_deleteDocuments"> Delete documents</label>
              <label><input type="checkbox" name="permission_exportExcel"> Export Excel</label>
              <label><input type="checkbox" name="permission_printDocuments" checked> Print invoice / delivery challan</label>
               <label hidden style="display:none"><input type="checkbox" name="permission_accountsManagement"> Accounts Management <small>Access confidential business financial registers and compliance records.</small></label>
               <label><input type="checkbox" name="permission_accessoriesManagement"> Accessories Management <small>Access accessory inventory, customer accessories and sales, subject to other permissions.</small></label>
               <label><input type="checkbox" name="permission_grnManagement"> GRN MANAGEMENT <small>Manage vehicle stock and Goods Receipt Notes.</small></label>
               <label><input type="checkbox" name="permission_cancelSale"> Cancel Sale <small>Reverse a linked sale and restore vehicle stock.</small></label>
               <label><input type="checkbox" name="permission_deleteVehicles"> Delete vehicles <small>Permanently delete available stock and vehicle movement history.</small></label>
              </div>
            </fieldset>
            <label>Executive photo (mandatory)<input name="profilePhoto" type="file" accept="image/jpeg,image/png,image/webp" required><small>Admin-managed, optimized JPEG · max 110 KB stored</small><img data-sub-new-photo-preview hidden alt="Executive photo preview" style="width:84px;height:84px;border-radius:50%;object-fit:cover;border:2px solid #d4af37;margin-top:10px"></label>
            <button type="submit" class="ndc-home-button" style="align-self:end">Create employee</button>
          </form>
          <p data-sub-status role="status" aria-live="polite"></p>
          <div data-sub-list aria-live="polite"></div>
        </section>
        <section class="ndc-panel-card ndc-dealer-logo-card" id="ndcDealerLogoSettings">
          <span class="ndc-eyebrow">DEALERSHIP BRANDING</span><h2 style="margin:8px 0">Custom Dealer Logo</h2><p>Personalize your DealerSphere across your devices.</p>
          <div style="display:flex;align-items:center;gap:16px;padding:16px;border:1px solid #39352a;border-radius:14px;background:#101010;margin:16px 0">
            <img data-dealer-logo-preview src="/logo.png" alt="Dealership logo preview" style="width:88px;height:88px;flex:none;object-fit:contain;border-radius:12px;background:#202020">
            <div style="min-width:0;overflow-wrap:anywhere"><small style="color:#d4b95f">LOGO PREVIEW</small><strong data-dealer-logo-name style="display:block;margin:6px 0">Default NDC logo</strong><small data-dealer-logo-meta style="color:#aaa">Original branding</small></div>
          </div>
          <label for="ndcDealerLogoFile" style="display:block;text-align:center;padding:18px;border:1px dashed #a68b45;border-radius:12px;cursor:pointer;color:#e4ca7b"><strong>↑ Choose or replace logo</strong><small style="display:block;color:#aaa;margin-top:6px">PNG, JPEG, WebP · Up to 10 MB<br>Automatically optimized for Cloud</small></label>
          <input id="ndcDealerLogoFile" data-dealer-logo-file type="file" accept="image/png,image/jpeg,image/webp" style="position:absolute;width:1px;height:1px;opacity:0">
          <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:16px"><button type="button" class="ndc-home-button" data-dealer-logo-save disabled style="flex:1;min-width:120px">Save Logo</button><button type="button" class="ndc-text-button" data-dealer-logo-reset disabled style="flex:1;min-width:120px">Restore NDC Logo</button></div>
          <p data-dealer-logo-status role="status" aria-live="polite" style="font-size:.85rem;margin:12px 0 0"></p>
        </section>
        <section class="ndc-panel-card ndc-tr-dashboard-card" aria-labelledby="ndcTrDashboardTitle">
          <div class="ndc-tr-dashboard-heading"><span class="ndc-tr-exclusive"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.3 5.1 5.6.6-4.2 3.8 1.2 5.5-4.9-2.8-4.9 2.8 1.2-5.5-4.2-3.8 5.6-.6L12 3Z"/></svg>${erpView ? "ERP Exclusive" : "Cloud Exclusive"}</span><span class="ndc-tr-eyebrow">TR ENTRY AUTOFILLER</span></div>
          <h2 id="ndcTrDashboardTitle">A simpler way to complete TR entry</h2>
          <p class="ndc-tr-dashboard-copy">Use saved customer details from DealerSphere to reduce repeated typing. Guided field selection, checks, and dependent dropdown handling help your dealership process TR entries with less effort, while live status keeps your team informed.</p>
          <div class="ndc-tr-dashboard-points"><span><b aria-hidden="true">✓</b> Fewer manual entries and typing errors</span><span><b aria-hidden="true">✓</b> Faster processing and improved productivity</span><span><b aria-hidden="true">✓</b> OTP entry and final confirmation stay under your control</span></div>
          <p class="ndc-tr-dashboard-requirement"><strong>${erpView ? "Active DealerSphere ERP access required" : "Active Cloud subscription required"}</strong> to use the TR Entry Autofiller.</p>
        </section>
        </div>
        ${erpView ? renderErpDeviceLoginPolicy(data) : `<div ${dealerSphereOwned ? "" : "hidden"}><div id="ndcCloudStorageTools">
        <div class="ndc-stat-grid">
          <article class="ndc-stat"><span>Cloud plan</span><strong>${esc(cloud.active ? cloud.planName || "Cloud Storage" : "No cloud records yet")}</strong><small>${cloud.active ? "Purchased once · allowance persists across paid-plan renewals" : "Cloud record allowance: 0"}</small></article>
          <article class="ndc-stat"><span>Customer records used</span><strong>${recordsUsed.toLocaleString("en-IN")} / ${cloud.unlimitedRecords?"Unlimited":recordLimit.toLocaleString("en-IN")}</strong><small>Total records used from your allowance</small></article>
          <article class="ndc-stat"><span>Customer records remaining</span><strong>${cloud.unlimitedRecords ? "Unlimited" : recordsLeft.toLocaleString("en-IN")}</strong><small>${cloud.unlimitedRecords ? "Included in ERP" : "New purchases add to this balance"}</small></article>
          <article class="ndc-stat"><span>Total customer records stored</span><strong>${Number(usage.recordsStored || 0).toLocaleString("en-IN")}</strong><small>Customer records remain as usage evidence</small></article>
          <article class="ndc-stat"><span>Amount paid for cloud allowance</span><strong>${esc(money(cloud.amountPaid || 0))}</strong><small>Total cloud amount paid</small></article>
          <article class="ndc-stat"><span>Cloud allowance</span><strong>${cloud.active ? "Available" : "Not purchased"}</strong><small>Renewing your paid plan does not reset the record balance</small></article>
          <article class="ndc-stat"><span>${standaloneErpTrial ? "Included TR Operator extension logins" : "Extension device allowance"}</span><strong>${standaloneErpTrial ? erpTrial.includedExtensionLogins : Number(account.maxDevices) || 1}</strong></article>
        </div>
        
        <section class="ndc-panel-card"><h2>Cloud device login policy</h2><p>Employee allocations follow your paid plan. Monthly DealerSphere employees have one active login each. Separately purchased VAHAN devices have their own allocation.</p><div class="ndc-stat-grid"><article class="ndc-stat"><span>Dedicated cloud allowance</span><strong>${workspaceDedicated}</strong></article><article class="ndc-stat"><span>Borrowable extension slots</span><strong>${workspaceBorrowable}</strong></article><article class="ndc-stat"><span>Current cloud capacity</span><strong>${workspaceMax}</strong></article><article class="ndc-stat"><span>Active cloud sessions</span><strong>${workspaceActive}</strong></article><article class="ndc-stat"><span>Available cloud slots</span><strong>${workspaceAvailable}</strong></article></div><p>Capacity reflects the latest dashboard data. <a href="https://nextdimensioncustoms.in/dealersphere/policy/#permissions">Read the device login policy</a>.</p></section>
        <section class="ndc-panel-card"><h2>Cloud usage</h2><p>Used: ${recordsUsed.toLocaleString("en-IN")} · Remaining: ${recordsLeft.toLocaleString("en-IN")} · Total purchased allowance: ${recordLimit.toLocaleString("en-IN")}. The record balance does not reset monthly. Documents can be deleted individually. Customer records cannot be deleted and remain as usage and billing evidence.</p></section>
        <section class="ndc-panel-card"><h2>Cloud limit history</h2><p>Each completed cloud purchase adds its customer record allowance to your account. Purchases remain available through paid-plan renewals.</p><div class="ndc-table-wrap"><table class="ndc-table"><thead><tr><th>Cloud plan</th><th>Records added</th><th>Total allowance</th><th>Amount paid</th><th>Purchased</th></tr></thead><tbody>${historyRows}</tbody></table></div></section>
        <section class="ndc-panel-card"><h2>Cloud add-on payments</h2><p>This history contains transactions that included a cloud add-on. The main Payments tab continues to show every paid plan and cloud transaction.</p><div class="ndc-table-wrap"><table class="ndc-table"><thead><tr><th>Date</th><th>Purchase</th><th>Cloud amount</th><th>Status</th><th>Reference</th></tr></thead><tbody>${cloudPaymentRows}</tbody></table></div></section>
        <section class="ndc-panel-card ndc-cloud-purchase" hidden><div class="ndc-card-heading" style="display:flex;justify-content:space-between;align-items:center;gap:16px;margin-bottom:22px"><h2>Buy or add Cloud Storage</h2><button type="button" class="ndc-text-button" data-cloud-purchase-toggle aria-expanded="true" aria-controls="ndcCloudPurchaseBody" aria-label="Collapse cloud storage purchase options" style="min-width:36px;height:36px;padding:0;border:1px solid var(--line);border-radius:10px;font-size:22px;line-height:1">−</button></div><div id="ndcCloudPurchaseBody"><p>A cloud plan is a one-time purchase. It adds records to your existing balance and does not renew your paid subscription.</p>
          <fieldset class="ndc-choice-group"><legend>Choose a cloud plan</legend><div class="ndc-plan-options">${[...(dashboardData.cloudAddonPlans || [])].sort((a, b) => Number(a.recordLimit) - Number(b.recordLimit)).map((plan, index) => '<div class="ndc-cloud-plan-card"><label class="ndc-choice ndc-cloud-purchase-choice"><input type="radio" name="cloudPurchasePlan" value="' + esc(plan.id) + '"' + (index === 0 ? ' checked' : '') + '><span><small>CLOUD STORAGE · ' + (plan.structure === "flex" ? "FLEX · ONE TIME" : "FIXED · ONE TIME") + '</small><strong>' + esc(plan.name) + '</strong><b>' + esc(money(plan.structure === "flex" ? plan.perCustomerPrice : plan.price)) + (plan.structure === "flex" ? '<small> / record · one time</small>' : '<small> one time</small>') + '</b><em>' + (plan.structure === "flex" ? "Select additional records, up to " + Number(plan.recordLimit).toLocaleString("en-IN") : "Adds " + Number(plan.recordLimit).toLocaleString("en-IN") + " customer records") + ' · 12 document slots each</em></span></label>' + (plan.structure === "flex" ? '<label class="ndc-cloud-flex-quantity" data-cloud-purchase-quantity-wrap="' + esc(plan.id) + '" hidden><span>Additional customer records</span><input type="number" min="1" max="' + Number(plan.recordLimit) + '" value="' + Math.min(100, Number(plan.recordLimit) || 100) + '" inputmode="numeric" data-cloud-purchase-quantity="' + esc(plan.id) + '" aria-label="Additional customer records"></label>' : "") + '</div>').join("")}</div></fieldset>
          <div id="ndcCloudOffer"></div><div id="ndcCloudPurchaseTotal" class="ndc-checkout-payment-summary" aria-live="polite"></div>
          ${paymentTermsNotice()}
          <button type="button" class="ndc-home-button ndc-cloud-pay-button" id="ndcCloudPurchaseSubmit">Pay securely</button>${razorpaySecurityPanel()}<p id="ndcCloudPurchaseStatus" role="status" aria-live="polite"></p></div>
        </section></div></div>`}</div>${dealerSphereOwned ? googleDriveSectionShell(account) : ""}`;
    }

    // =======================================================
    // GST INVOICES
    // =======================================================
    else if (activeSection === "gst-invoices") {
      const invoices = Array.isArray(data.gstInvoices) ? data.gstInvoices : [];
      const rows = invoices.length ? invoices.map((invoice) => {
        const invoiceDate = new Date(invoice.date);
        const filterDate = Number.isNaN(invoiceDate.getTime()) ? "" : invoiceDate.toISOString().slice(0, 10);
        const invoiceNumber = invoice.invoiceNumber || "";
        const description = invoice.description || "Subscription payment";
        return `
          <tr data-invoice-row data-invoice-number="${esc(invoiceNumber)}" data-invoice-search="${esc((invoiceNumber + " " + description).toLowerCase())}" data-invoice-date="${esc(filterDate)}">
            <td class="ndc-mono">${esc(invoiceNumber || "Pending")}</td>
            <td>${esc(date(invoice.date))}</td>
            <td>${esc(description)}</td>
            <td>${esc(money(invoice.amount, invoice.currency || "INR"))}</td>
            <td><span class="ndc-invoice-state ndc-invoice-${esc(invoice.status)}">${invoice.status === "ready" ? "Tax invoice ready" : invoice.status === "ready_no_gst" ? "Invoice ready · no GST" : "Pending"}</span><small class="ndc-invoice-reason">${esc(invoice.reason || invoice.invoiceNumber || "")}</small></td>
            <td>${["ready", "ready_no_gst"].includes(invoice.status) ? `<button type="button" class="ndc-home-button" data-download-gst-invoice="${esc(invoice.id)}" data-invoice-number="${esc(invoiceNumber)}">Download PDF</button>` : "Complete details to generate"}</td>
          </tr>`;
      }).join("") : `<tr><td colspan="6" class="ndc-empty">${data.gstInvoiceError ? "Invoice list could not be loaded. Select Refresh invoices or reload the page." : "No paid transactions are available for invoicing yet."}</td></tr>`;
      const invoiceError = data.gstInvoiceError ? `<p class="ndc-invoice-load-error" role="status">${esc(data.gstInvoiceError)}</p>` : "";
      sectionHTML = `
        <div class="ndc-page-heading"><span class="ndc-eyebrow">BILLING RECORDS</span><h1>GST invoices</h1><p>Every paid transaction, including signup, appears here. Our GSTIN allotment is currently pending. Until our GSTIN is allotted and GST billing is enabled, you can download a Commercial Invoice / Receipt; no GST is charged during this period, and the document is not a GST Tax Invoice. Once registration is approved, we will issue GST Tax Invoices for future purchases, with applicable GST clearly shown and calculated on the discounted plan or offer amount. These invoices will show our registered seller details and can support eligible input tax credit claims, subject to applicable GST rules. Earlier payments remain unchanged; GST will not be added retrospectively.</p></div>
        ${invoiceError}
        <section class="ndc-panel-card ndc-invoice-panel">
          <div class="ndc-invoice-filters" role="search" aria-label="Search invoices">
            <label>Invoice number or description<input type="search" id="ndcInvoiceSearch" placeholder="Search by invoice number" autocomplete="off"></label>
            <label>From date<input type="date" id="ndcInvoiceDateFrom"></label>
            <label>To date<input type="date" id="ndcInvoiceDateTo"></label>
            <button type="button" class="ndc-renewal-more" id="ndcInvoiceFilterReset">Clear filters</button><button type="button" class="ndc-renewal-more" id="ndcInvoiceRefresh">Refresh invoices</button>
          </div>
          <p id="ndcInvoiceFilterStatus" class="ndc-invoice-filter-status" aria-live="polite"></p>
          <div class="ndc-table-wrap"><table class="ndc-table"><thead><tr><th>Invoice number</th><th>Date</th><th>Description</th><th>Amount</th><th>Invoice status</th><th>Download</th></tr></thead><tbody>${rows}</tbody></table></div>
        </section>`;
    }

    // =======================================================
    // PAYMENTS
    // =======================================================

    else if (activeSection === "payments") {
      sectionHTML = `

        <div class="ndc-page-heading">
          <span class="ndc-eyebrow">TRANSACTION RECORDS</span>
          <h1>Payment history</h1>
          <p>Payments recorded against your NDC account.</p>
        </div>

        <section class="ndc-panel-card">

          <div class="ndc-table-wrap">

            <table class="ndc-table">

              <thead>
                <tr>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Method</th>
                  <th>Status</th>
                  <th>Reference</th>
                </tr>
              </thead>

              <tbody>
                ${paymentRows}
              </tbody>

            </table>

          </div>

        </section>
      `;
    }

    // =======================================================
    // ACTIVE SESSIONS
    // =======================================================

    else if (activeSection === "sessions") {
      sectionHTML = `

        <div class="ndc-page-heading">
          <span class="ndc-eyebrow">SIGNED-IN DEVICES</span>
          <h1>Active sessions</h1>
          <p>Review devices with access to your customer portal.</p>
        </div>

        <section class="ndc-panel-card">

          <div class="ndc-card-heading">

            <h2>
              ${activeSessions.length} active session(s)
            </h2>

            <button
              class="ndc-text-button"
              id="ndcRefreshDashboard"
            >
              Refresh
            </button>

          </div>

          <div class="ndc-session-list">
            ${sessionRows}
          </div>

        </section>
      `;
    }

    // =======================================================
    // FEATURES
    // =======================================================

    else if (activeSection === "features") {
      sectionHTML = `

        <div class="ndc-page-heading">
          <span class="ndc-eyebrow">ACCOUNT PERMISSIONS</span>
          <h1>Features & access</h1>
          <p>Feature access configured for your account.</p>
        </div>

        <section class="ndc-panel-card">

          ${erpFeatures || `${featureSummary}<div class="ndc-feature-grid">${features}</div>`}

        </section>
      `;
    }

    // =======================================================
    // SECURITY
    // =======================================================

    else if (activeSection === "auto-sign-stamp") {
      sectionHTML = autoSignStampSection();
    }
    else if (activeSection === "security") {
      sectionHTML = `

        <div class="ndc-page-heading">
          <span class="ndc-eyebrow">ACCOUNT PROTECTION</span>
          <h1>Security & status</h1>
          <p>Current access controls for your account.</p>
        </div>

        <section class="ndc-panel-card">

          <div class="ndc-detail-line">
            <span>Account status</span>
            ${badge}
          </div>

          <div class="ndc-detail-line">
            <span>Approved</span>
            <b>${account.approved ? "Yes" : "No"}</b>
          </div>

          <div class="ndc-detail-line">
            <span>Disabled</span>
            <b>${account.disabled ? "Yes" : "No"}</b>
          </div>

          <div class="ndc-detail-line">
            <span>Banned</span>
            <b>${account.banned ? "Yes" : "No"}</b>
          </div>

          <div class="ndc-detail-line">
            <span>${showVahanGrace ? "Paid subscription expired on" : "Expires"}</span>
            <b>${esc(showVahanGrace ? graceDate(billing.paidExpiry) : date(overviewExpiry))}</b>
          </div>
          ${showVahanGrace ? `<div class="ndc-detail-line"><span>${billing.temporaryActive ? "Temporary access until" : "Temporary access deadline"}</span><b>${esc(graceDate(billing.temporaryUntil))}</b></div>` : ""}

          <div class="ndc-detail-line">
            <span>${standaloneErpTrial ? "Included TR Operator extension logins" : "Maximum devices"}</span>
            <b>${standaloneErpTrial ? erpTrial.includedExtensionLogins : overviewDevices}</b>
          </div>

          <div class="ndc-password-settings">
            <h2>Change password</h2>
            <p>Update the password used for your customer panel and VAHAN extension. All devices will be signed out after the change.</p>
            <form id="ndcPasswordForm">
              <label for="ndcCurrentPassword">Current password</label>
              <input id="ndcCurrentPassword" type="password" autocomplete="current-password" required maxlength="72">
              <label for="ndcNewPassword">New password</label>
              <input id="ndcNewPassword" type="password" autocomplete="new-password" required minlength="12" maxlength="72" aria-describedby="ndcPasswordHelp">
              <label for="ndcConfirmPassword">Confirm new password</label>
              <input id="ndcConfirmPassword" type="password" autocomplete="new-password" required minlength="12" maxlength="72">
              <small id="ndcPasswordHelp">Use 12–72 UTF-8 bytes. Never share your password.</small>
              <label class="ndc-password-visibility"><input id="ndcShowPasswords" type="checkbox"> Show passwords</label>
              <button class="ndc-home-button" id="ndcPasswordSubmit" type="submit">Confirm password change</button>
              <p id="ndcPasswordStatus" role="status" aria-live="polite"></p>
            </form>
          </div>

          <p class="ndc-note">
            For account changes, renewals or payment questions, contact
            NDC support. Security restrictions can only be changed by
            an authorized administrator.
          </p>

        </section>
      `;
    }

    // -------------------------------------------------------
    // INSERT SECTION
    // -------------------------------------------------------

    if (activeSection === "contact") sectionHTML = "<section\r\n        class=\"ndc-contact\"\r\n        id=\"contact\"\r\n        aria-labelledby=\"ndcContactHeading\"\r\n      >\r\n        <div class=\"container\">\r\n          <div class=\"ndc-contact-heading\">\r\n            <div>\r\n              <span class=\"kicker\">LET’S TALK</span>\r\n              <h2 class=\"section-title\" id=\"ndcContactHeading\">\r\n                A real person.<br /><span class=\"gold\"\r\n                  >A clearer next step.</span\r\n                >\r\n              </h2>\r\n            </div>\r\n            <p>\r\n              From your first VAHAN upload to account and subscription\r\n              questions, get in touch with Next Dimension Customs.\r\n            </p>\r\n          </div>\r\n          <div class=\"ndc-contact-grid\">\r\n            <div class=\"ndc-contact-main\">\r\n              <div class=\"ndc-contact-brand\">\r\n                <img\r\n                  src=\"logo.png\"\r\n                  alt=\"Next Dimension Customs\"\r\n                  width=\"48\"\r\n                  height=\"48\"\r\n                /><span\r\n                  >NEXT DIMENSION CUSTOMS<small\r\n                    >Support for NDC VAHAN TOOL</small\r\n                  ></span\r\n                >\r\n              </div>\r\n              <span class=\"ndc-contact-channel\">START A CONVERSATION</span>\r\n              <h3>Tell us what<br />you need help with.</h3>\r\n              <p>\r\n                Send your question on WhatsApp. For account or payment help,\r\n                include your username or payment reference so we can find the\r\n                right details.\r\n              </p>\r\n              <a\r\n                class=\"btn btn-primary\"\r\n                href=\"https://wa.me/919052691719?text=Hi%2C%20I%20need%20assistance%20with%20NDC%20VAHAN%20TOOL.\"\r\n                target=\"_blank\"\r\n                rel=\"noopener noreferrer\"\r\n                >Chat on WhatsApp <span aria-hidden=\"true\">↗</span></a\r\n              >\r\n              <small class=\"ndc-contact-safety\"\r\n                >Please keep passwords and verification codes private.</small\r\n              >\r\n            </div>\r\n            <div class=\"ndc-contact-options\">\r\n              <a class=\"ndc-contact-option\" href=\"tel:+919052691719\"\r\n                ><span class=\"ndc-contact-option-icon\" aria-hidden=\"true\"\r\n                  ><svg class=\"ndc-icon ndc-ui-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\"><path d=\"m7 3 3 5-3 3c2 3 3 4 6 6l3-3 5 3-2 4C10 22 2 14 3 5Z\"/></svg></span\r\n                ><span\r\n                  ><small>GIVE US A CALL</small><strong>+91 90526 91719</strong\r\n                  ><span>Talk through setup or account questions.</span></span\r\n                ><span aria-hidden=\"true\">↗</span></a\r\n              >\r\n              <a\r\n                class=\"ndc-contact-option\"\r\n                href=\"mailto:nextdimensioncustoms@gmail.com\"\r\n                ><span class=\"ndc-contact-option-icon\" aria-hidden=\"true\"\r\n                  ><svg class=\"ndc-icon ndc-ui-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\"/><path d=\"m3 6 9 7 9-7\"/></svg></span\r\n                ><span\r\n                  ><small>WRITE TO US</small\r\n                  ><strong>nextdimensioncustoms@gmail.com</strong\r\n                  ><span\r\n                    >Share your question and any useful details.</span\r\n                  ></span\r\n                ><span aria-hidden=\"true\">↗</span></a\r\n              >\r\n              <a\r\n                class=\"ndc-contact-option\"\r\n                href=\"https://nextdimensioncustoms.in/\"\r\n                target=\"_blank\"\r\n                rel=\"noopener noreferrer\"\r\n                ><span class=\"ndc-contact-option-icon\" aria-hidden=\"true\"\r\n                  ><svg class=\"ndc-icon ndc-ui-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\">\r\n          <path d=\"M5 12h14m-6-6 6 6-6 6\" />\r\n        </svg></span\r\n                ><span\r\n                  ><small>MEET NEXT DIMENSION CUSTOMS</small\r\n                  ><strong>Explore our company</strong\r\n                  ><span>Discover more of what we do.</span></span\r\n                ><span aria-hidden=\"true\">↗</span></a\r\n              >\r\n            </div>\r\n          </div>\r\n          <section aria-label=\"Legal and business details\" style=\"margin-top:24px;padding:18px;border:1px solid #d4af3740;border-radius:12px;line-height:1.75;overflow-wrap:anywhere;text-align:left\">\n  <h3 style=\"font-size:1rem;margin:0 0 10px;color:inherit\">Legal &amp; business details</h3>\n  <div style=\"font-size:.875rem\"><strong>Legal name:</strong> Adepu Nandu Kumar<br />\n<strong>Trade name:</strong> NEXT DIMENSION CUSTOMS<br />\n<strong>GSTIN:</strong> 36GGXPA5237E1Z6<br />\n<strong>GST state code:</strong> 36<br />\n<strong>SAC:</strong> 997331<br />\n<strong>GST rate:</strong> 18% (where applicable)<br />\n<strong>Business address:</strong> 1st Floor, House No. 3-3-591/A M2 M2, Nagaram Electricity Section, Chandra Nagar, Nizamabad, Telangana - 503001, India</div>\n  <a href=\"privacy-policy.html\" style=\"display:inline-block;margin-top:10px;text-decoration:underline;color:inherit\">Privacy policy ↗</a>\n</section>\n          <div class=\"ndc-contact-bottom\">\r\n            <span>Ready to get started on your own?</span\r\n            ><a href=\"index.html#access\">Get the extension ↗</a\r\n            ><a href=\"index.html#pricing\">Compare plans ↗</a\r\n            ><a href=\"index.html\">Visit website ↗</a>\r\n          </div>\r\n        </div>\r\n      </section>";
    const content = $("ndcDashboardContent");

    if (!content) return;

    if (["profile", "security", "payments"].includes(activeSection)) sectionHTML += emailSettings(account);
    if (activeSection === 'security') sectionHTML += '<aside class="ndc-security-note" aria-label="Security information"><span class="ndc-security-icon" aria-hidden="true">🔒</span><div><h2>Security information</h2><p><strong>DealerSphere:</strong> Documents you upload are sent over HTTPS and stored encrypted at rest in the configured MongoDB Atlas storage. Signed-in users in your registered dealership account can retrieve them. Limited Cloud Workspace documents expire 30 days after upload. DealerSphere ERP documents (paid or demo) are not automatically deleted after 30 days, even if ERP access expires. Existing legacy retention permissions remain protected. Associated customer records and usage history may remain.</p><p><strong>Desktop extension workflow:</strong> When you select local customer folders directly in the extension, matching and preparation happen on your device. Account and subscription checks do not send those local document files to NDC. The extension submits selected files to the official VAHAN portal as part of your workflow.</p><p class="ndc-security-foot">Retention follows your product and preserved legacy permissions. Account, subscription and login security records are maintained separately. <a href="privacy-policy.html">Read our privacy policy ↗</a></p></div></aside>';
    if(activeSection==='cloud'&&data.workspace?.limited)sectionHTML=limitedCloudUsageView(account);
    if((activeSection==='subscription'&&!erpBilling)||activeSection==='cloud-storage')sectionHTML+=dealerSphereSubscriptionDetails(data);
    if(activeSection==='subscription'&&!erpBilling)sectionHTML+=`<section class="ndc-panel-card" hidden><h2>Monthly renewal - limited Cloud Workspace</h2><p>Limited Cloud Workspace is a separate monthly product.</p><p>₹2,000/month + applicable GST. One user; 400 new customer records per calendar month (India time), no carry-forward; customer forms, TR and documents; each document expires 30 days after upload. No ERP features. Existing legacy entitlements and retention policies remain protected.</p><p>${data.cloudWorkspaceSubscription?.expiresAt?'Cloud Workspace expiry: '+esc(date(data.cloudWorkspaceSubscription.expiresAt)):'Monthly Cloud Workspace is independent of VAHAN and DealerSphere.'}</p><button class="ndc-home-button" id="ndcCloudWorkspaceRenew" hidden>${data.cloudWorkspaceSubscription?'Renew':'Subscribe to'} Cloud Workspace</button><p id="ndcCloudWorkspaceStatus" role="status"></p></section>`;
    for(const node of document.querySelectorAll('[data-section="auto-sign-stamp"],[data-section="google-drive"]'))node.hidden=data.workspace?.limited===true;
    if(activeSection==='subscription'&&!erpBilling)sectionHTML=sectionHTML.replace(/(<form[^>]*id="ndcRenewalForm"[^>]*>)/,'$1'+workspaceRenewalChoices(data));
    content.innerHTML = sectionHTML;
    if (activeSection === "auto-sign-stamp") void mountAutoSignStamp();
    if (activeSection === "cloud-storage" && !data.workspace?.limited && (data.dealerSphere?.accessAllowed === true)) { void mountCloudSubUsers(); void mountDealerLogo(); }
    if (activeSection === "cloud-storage" && !data.workspace?.limited && (data.dealerSphere?.accessAllowed === true) && account.isGoogleDriveAllowed === true) {
      applyGoogleDriveDashboardVisibility();
      void mountGoogleDriveIntegration();
    }
    const cloudNav = $("ndcCloudStorageNav");
    if (cloudNav) cloudNav.hidden = data.workspace?.limited===true;
    const limitedNav=$("ndcLimitedCloudNav");if(limitedNav)limitedNav.hidden=data.workspace?.limited!==true;
    content.querySelectorAll('.ndc-device-alias-form').forEach(form => form.addEventListener('submit', async event => {
      event.preventDefault(); const button = form.querySelector('button'), status = form.querySelector('[role="status"]');
      button.disabled = true;
      try {
        await api(`/api/panel/sessions/${encodeURIComponent(form.dataset.deviceSession)}/alias`, { method: "PUT", body: JSON.stringify({ type: form.dataset.deviceType, alias: form.elements.alias.value }) });
        // Update every row for this device from fresh server data.
        await loadDashboard();
      } catch (error) { status.textContent = error.message; button.disabled = false; }
    }));
    content.querySelector('[data-copy-referral]')?.addEventListener('click', async (event) => {
      const button = event.currentTarget, code = content.querySelector('[data-referral-code]');
      const status = content.querySelector('[data-referral-status]');
      if (!code || !account.referralCode) return;
      button.disabled = true;
      try {
        await navigator.clipboard.writeText(String(account.referralCode));
        status.textContent = 'Code copied. Ready to share!';
      } catch {
        const selection = window.getSelection(), range = document.createRange();
        code.focus(); range.selectNodeContents(code); selection?.removeAllRanges(); selection?.addRange(range);
        status.textContent = 'Select and copy the highlighted code to share it.';
      } finally { button.disabled = false; }
    });
    if (activeSection === "setup") formatSetupGuide(content);

    const assignedPlan = currentPlanId(account);
    const selectedRadio = document.querySelector(`input[name="renewalPlan"][value="${assignedPlan}"]`);
    if (selectedRadio) selectedRadio.checked = true;
    mountRenewalOffer();
    // Storage add-on purchase UI retired, history preserved.
    renewalTotal();
    const erpQuote = dealerSphereQuote(data.dealerSphere?.checkoutPlan);
    if (erpQuote) renderRenewalSummary(erpQuote, "ndcDealerSphereTotal");
    cloudPurchaseTotal();
    $("ndcQuickRenew")?.addEventListener("click", () => {
      const planId = currentPlanId(dashboardData.account);
      if (!planId) return;
      if (activeSection !== "subscription") navigate("subscription");
      const plan = document.querySelector(`input[name="renewalPlan"][value="${planId}"]`);
      if (plan) plan.checked = true;
      const month = document.querySelector('input[name="renewalMonths"][value="1"]'); if (month) month.checked = true;
      renewalTotal();
      $("ndcRenewalForm")?.scrollIntoView({ behavior: "smooth", block: "center" });
      const message = $("ndcQuickRenewStatus"); if (message) message.textContent = "Review your billing details and payment summary, then continue to checkout.";
    });
    $("ndcMoreMonths")?.addEventListener("click", () => {
      if (activeSection !== "subscription") navigate("subscription");
      $("ndcRenewalForm")?.scrollIntoView({ behavior: "smooth", block: "center" });
      document.querySelector('input[name="renewalMonths"]')?.focus({ preventScroll: true });
    });
    setPaymentBusy(paymentBusy);

    content.querySelector("#ndcGstProfileForm")?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget, status = form.querySelector("[data-gst-profile-status]"), button = form.querySelector('button[type="submit"]');
      const fields = Object.fromEntries(new FormData(form).entries());
      button.disabled = true; status.textContent = "Saving…";
      try {
        const result = await api("/api/panel/gst-profile", { method: "PATCH", body: JSON.stringify(fields) });
        dashboardData.gstProfile = result.profile; dashboardData.gstInvoicelocked = result.gstinLocked; dashboardData.gstProfileLocked = result.profileLocked === true;
        const invoices = await api("/api/panel/gst-invoices"); dashboardData.gstInvoices = invoices.invoices || [];
        status.textContent = "Business details saved."; renderDashboard();
      } catch (error) { status.textContent = error.message; }
      finally { button.disabled = false; }
    });
    const invoiceSearch = content.querySelector("#ndcInvoiceSearch");
    const invoiceFrom = content.querySelector("#ndcInvoiceDateFrom");
    const invoiceTo = content.querySelector("#ndcInvoiceDateTo");
    const invoiceRows = [...content.querySelectorAll("[data-invoice-row]")];
    const applyInvoiceFilters = () => {
      const term = (invoiceSearch?.value || "").trim().toLowerCase(), from = invoiceFrom?.value || "", to = invoiceTo?.value || "";
      let visible = 0;
      for (const row of invoiceRows) {
        const match = (!term || row.dataset.invoiceSearch.includes(term)) && (!from || row.dataset.invoiceDate >= from) && (!to || row.dataset.invoiceDate <= to);
        row.hidden = !match; if (match) visible++;
      }
      const status = content.querySelector("#ndcInvoiceFilterStatus");
      if (status) status.textContent = invoicesSummary(visible, invoiceRows.length);
    };
    const invoicesSummary = (visible, total) => total ? `Showing ${visible} of ${total} invoice(s).` : (dashboardData?.gstInvoiceError ? "Invoice records could not be loaded." : "No paid invoices yet.");
    invoiceSearch?.addEventListener("input", applyInvoiceFilters);
    invoiceFrom?.addEventListener("change", applyInvoiceFilters);
    invoiceTo?.addEventListener("change", applyInvoiceFilters);
    content.querySelector("#ndcInvoiceFilterReset")?.addEventListener("click", () => { if (invoiceSearch) invoiceSearch.value = ""; if (invoiceFrom) invoiceFrom.value = ""; if (invoiceTo) invoiceTo.value = ""; applyInvoiceFilters(); });
    content.querySelector("#ndcInvoiceRefresh")?.addEventListener("click", () => { void loadDashboard(); });
    applyInvoiceFilters();

    content.querySelectorAll("[data-download-gst-invoice]").forEach((button) => button.addEventListener("click", async () => {
      button.disabled = true; const token = sessionStorage.getItem(TOKEN_KEY);
      try {
        const response = await fetch(API_BASE + "/api/panel/gst-invoices/" + encodeURIComponent(button.dataset.downloadGstInvoice) + "/pdf", { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
        if (!response.ok) { const error = await response.json().catch(() => ({})); throw new Error(error.error || "Invoice download failed."); }
        const disposition = response.headers.get("Content-Disposition") || "";
        const headerFilename = disposition.match(/filename="?([^";]+)"?/i)?.[1] || "";
        const invoiceNumber = button.dataset.invoiceNumber || "";
        const invoiceFilename = invoiceNumber ? "NDC-GST-Invoice-" + invoiceNumber.replace(/[^a-zA-Z0-9._-]/g, "_") + ".pdf" : "";
        const blob = await response.blob(), url = URL.createObjectURL(blob), a = document.createElement("a");
        a.href = url; a.download = headerFilename || invoiceFilename || "NDC-GST-Invoice.pdf";
        a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (error) { alert(error.message); } finally { button.disabled = false; }
    }));

    // Update active navigation button.
    document.querySelectorAll("[data-section]").forEach((element) => {
      element.classList.toggle(
        "is-active",
        element.dataset.section === activeSection
      );
    });

    // Dashboard internal navigation.
    document.querySelectorAll("[data-go-section]").forEach((element) => {
      element.addEventListener("click", () => {
        navigate(element.dataset.goSection);
      });
    });

    // Session revocation.
    document.querySelectorAll("[data-revoke-session]").forEach((element) => {
      element.addEventListener("click", async () => {
        const sessionId = element.dataset.revokeSession;

        const sessionType =
          element.dataset.sessionType || "customer_portal";

        if (!sessionId) {
          alert("Session ID is unavailable.");
          return;
        }

        if (
          !confirm(
            "Revoke this device session? That device will need to sign in again."
          )
        ) {
          return;
        }

        element.disabled = true;
        element.textContent = "Revoking…";

        try {
          await api(
            `/api/panel/sessions/${encodeURIComponent(sessionId)}?type=${encodeURIComponent(sessionType)}`,
            {
              method: "DELETE"
            }
          );

          await loadDashboard();

        } catch (error) {
          alert(error.message);

          element.disabled = false;
          element.textContent = "Revoke";
        }
      });
    });

    // Refresh dashboard data.
    $("ndcRefreshDashboard")?.addEventListener(
      "click",
      loadDashboard
    );
  }

  // ---------------------------------------------------------
  // SECTION NAVIGATION
  // ---------------------------------------------------------

  function navigate(section) {
    const allowedSections = [
      "overview",
      "profile",
      "setup",
      "subscription",
      "extra-devices",
      "cloud-storage",
      "cloud",
      "payments",
      "gst-invoices",
      "sessions",
      "features",
      "security",
      "auto-sign-stamp",
      "contact"
    ];

    if (!allowedSections.includes(section)) {
      return;
    }

    activeSection = section === "extra-devices" && isErpBillingAccount(dashboardData) ? "subscription" : section;

    renderDashboard();
    renewalTotal();
    extraDevicePurchaseTotal();
  }

  function mountRenewalOffer() {
    appliedOffer = null; offerWidget = null;
    const root = $("ndcRenewalOffer");
    if (!root || !window.NDCOfferCode) return;
    offerWidget = NDCOfferCode.mount(root, {
      request: code => api('/api/panel/offers/preview', { method: 'POST', body: JSON.stringify({ code }) }), isBusy: () => paymentBusy,
      onApply: offer => {
        if (offer.type === 'cloud_plan' || offer.type === 'mixed_plan_cloud') throw Error('DealerSphere checkout is independent. Storage add-on offers are temporarily unavailable.');
        const plan = [...document.querySelectorAll('input[name="renewalPlan"]')].find(n => n.value === offer.planId);
        const months = [...document.querySelectorAll('input[name="renewalMonths"]')].find(n => Number(n.value) === offer.months);
        if (!plan || !months) throw Error('This offer is not available for your account.');
        if (offer.type === 'mixed_plan_cloud') {
          const cloud = [...document.querySelectorAll('input[name="renewalCloudAddon"]')].find(n => n.value === offer.cloudAddonPlanId);
          if (!cloud) throw Error('The cloud plan required by this offer is unavailable.');
          $('ndcRenewalCloudEnabled').checked = true; $('ndcRenewalCloudOptions').hidden = false; cloud.checked = true;
        }
        appliedOffer = offer; plan.checked = true; months.checked = true; renewalTotal();
      },
      onClear: () => { appliedOffer = null; renewalTotal(); }
    });
    offerWidget.setBusy(paymentBusy);
  }
  function mountCloudOffer() {
    cloudAppliedOffer = null; cloudOfferWidget = null;
    const root = $('ndcCloudOffer'); if (!root || !window.NDCOfferCode) return;
    cloudOfferWidget = NDCOfferCode.mount(root, {
      request: code => api('/api/panel/offers/preview', { method: 'POST', body: JSON.stringify({ code }) }), isBusy: () => paymentBusy,
      onApply: offer => {
        if (offer.type !== 'cloud_plan') throw Error('This offer can be applied from the Subscription tab.');
        const plan = [...document.querySelectorAll('input[name="cloudPurchasePlan"]')].find(n => n.value === offer.cloudAddonPlanId);
        if (!plan || Number(offer.months) !== 1) throw Error('This cloud offer is not available for your account.');
        plan.checked = true; cloudAppliedOffer = offer; cloudPurchaseTotal();
      },
      onClear: () => { cloudAppliedOffer = null; cloudPurchaseTotal(); }
    });
    cloudOfferWidget.setBusy(paymentBusy);
  }
  function cloudPurchaseQuantity(plan) {
    const input = [...document.querySelectorAll('[data-cloud-purchase-quantity]')].find(node => node.dataset.cloudPurchaseQuantity === plan?.id);
    const quantity = Number(input?.value), maximum = Number(plan?.recordLimit);
    return Number.isInteger(quantity) && quantity > 0 && quantity <= maximum ? quantity : 0;
  }
  function cloudPurchaseTotal() {
    const planId = document.querySelector('input[name="cloudPurchasePlan"]:checked')?.value, plan = (dashboardData?.cloudAddonPlans || []).find(item => item.id === planId);
    document.querySelectorAll('[data-cloud-purchase-quantity-wrap]').forEach(wrap => {
      const selected = wrap.dataset.cloudPurchaseQuantityWrap === planId;
      wrap.hidden = !selected;
      const input = wrap.querySelector('[data-cloud-purchase-quantity]');
      if (input) {
        input.disabled = paymentBusy || !selected;
        const max = Number(plan?.recordLimit) || 1;
        input.max = String(max);
        if (selected && (!Number.isInteger(Number(input.value)) || Number(input.value) < 1)) input.value = String(Math.min(100, max));
      }
    });
    const recordLimit = plan ? (plan.structure === 'flex' ? cloudPurchaseQuantity(plan) : Number(plan.recordLimit)) : 0;
    const list = plan ? (plan.structure === 'flex' ? Number(plan.perCustomerPrice) * recordLimit : Number(plan.price)) : 0;
    const taxable = cloudAppliedOffer ? Number(cloudAppliedOffer.amountPaise) / 100 : list;
    const rate = Number(dashboardData?.gstCheckout?.gstRate) || 18, gst = dashboardData?.gstCheckout?.enabled ? Math.round(taxable * rate) / 100 : 0, total = taxable + gst, root = $('ndcCloudPurchaseTotal');
    if (root) renderRenewalSummary({ planAmount: 0, cloudAmount: list, list, discount: Math.max(0, list - taxable), taxable, gst, gstRate: rate, gstEnabled: dashboardData?.gstCheckout?.enabled === true, total, recordsAdded: recordLimit }, "ndcCloudPurchaseTotal");
    const payButton = $("ndcCloudPurchaseSubmit");
    if (payButton) { payButton.disabled = paymentBusy || !plan; if (!paymentBusy && !plan) payButton.textContent = "Select a cloud plan"; }
  }
  const RENEWAL_PRICES = {};
  function cloudQuantityFor(plan) {
    const input = [...document.querySelectorAll("[data-cloud-quantity]")].find(node => node.dataset.cloudQuantity === plan?.id);
    const quantity = Number(input?.value), maximum = Number(plan?.recordLimit);
    return Number.isInteger(quantity) && quantity > 0 && quantity <= maximum ? quantity : 0;
  }
  function syncCloudQuantityFields() {
    const selectedId = document.querySelector('input[name="renewalCloudAddon"]:checked')?.value;
    document.querySelectorAll("[data-cloud-quantity-wrap]").forEach(wrap => {
      const selected = wrap.dataset.cloudQuantityWrap === selectedId;
      wrap.hidden = !selected;
      const input = wrap.querySelector("[data-cloud-quantity]");
      if (!input) return;
      const plan = (dashboardData?.cloudAddonPlans || []).find(item => item.id === selectedId);
      const max = Math.max(1, Number(plan?.recordLimit) || 1);
      input.max = String(max);
      const value = Number(input.value);
      if (!Number.isInteger(value) || value < 1) input.value = String(Math.min(100, max));
      else if (value > max) input.value = String(max);
      input.disabled = paymentBusy || !selected;
    });
  }
  function renewalTotal() {
    if (isErpBillingAccount(dashboardData)) return;
    const plan = document.querySelector('input[name="renewalPlan"]:checked')?.value, months = Number(document.querySelector('input[name="renewalMonths"]:checked')?.value || 1);
    const cloudEnabled = false; // Legacy storage add-ons cannot be purchased.
    const addonId = cloudEnabled ? document.querySelector('input[name="renewalCloudAddon"]:checked')?.value : null;
    const addonPlan = (dashboardData?.cloudAddonPlans || []).find(item => item.id === addonId);
    const extraDeviceQuantity = plan ? Number($("ndcExtraDeviceRenewalQuantity")?.value) || 0 : 0;
    const extraDeviceAmount = extraDeviceQuantity * Number(extraDevicesData?.settings?.monthlyPrice || 0) * months;
    syncCloudQuantityFields();
    const planAmount = (Number(RENEWAL_PRICES[plan]) || 0) * months;
    const customCloud=dashboardData?.account?.cloudAddon?.customPlan;
    const cloudAmount = customCloud ? Number(customCloud.pricePaise)/100*months : document.querySelector('input[name="renewalWorkspaceAddon"]:checked')?.value==="cloud" ? 2000*months : addonPlan ? (addonPlan.structure === "flex" ? Number(addonPlan.perCustomerPrice) * cloudQuantityFor(addonPlan) : Number(addonPlan.price)) : 0;
    if ($("ndcRenewalTotal") && planAmount >= 0) {
      const offerIncludesCloud = !!appliedOffer?.cloudAddonPlanId && cloudEnabled;
      const list = planAmount + cloudAmount + extraDeviceAmount;
      const taxable = (appliedOffer ? Number(appliedOffer.amountPaise) / 100 : planAmount) + (offerIncludesCloud ? 0 : cloudAmount) + extraDeviceAmount;
      const gstRate = Number(dashboardData?.gstCheckout?.gstRate ?? 18), gst = dashboardData?.gstCheckout?.enabled ? Math.round(taxable * gstRate) / 100 : 0;
      renderRenewalSummary({ planAmount, cloudAmount, extraDeviceAmount, list, taxable, discount: Math.max(0, list - taxable), gst, gstRate, gstEnabled: dashboardData?.gstCheckout?.enabled === true, total: taxable + gst });
    }
    renewalPreview();
  }

  function extraDevicePurchaseTotal() {
    const root = $("ndcExtraDevicePurchaseSummary"), quantity = Number($("ndcExtraDevicePurchaseQuantity")?.value) || 0;
    if (!root || !extraDevicesData?.eligible || quantity < 1) return;
    const expiry = Date.parse(extraDevicesData.expiresAt), now = Date.now() + serverClockOffset;
    const remaining = Math.max(0, expiry - now), monthlyPaise = Math.round(Number(extraDevicesData.settings?.monthlyPrice || 0) * 100);
    const taxable = Math.ceil(monthlyPaise * quantity * remaining / (30 * 86400000)) / 100;
    const rate = Number(dashboardData?.gstCheckout?.gstRate) || 18;
    const gst = dashboardData?.gstCheckout?.enabled ? Math.round(taxable * rate) / 100 : 0;
    renderRenewalSummary({ planAmount: 0, cloudAmount: 0, extraDevicePurchaseAmount: taxable, list: taxable, taxable, discount: 0, gst, gstRate: rate, gstEnabled: dashboardData?.gstCheckout?.enabled === true, total: taxable + gst }, "ndcExtraDevicePurchaseSummary");
  }

  function renderRenewalSummary(summary, targetId = "ndcRenewalTotal") {
    const root = $(targetId); if (!root) return;
    const gstRate = Number(summary.gstRate ?? 18), halfRate = gstRate / 2;
    const cgst = Number(summary.cgst ?? (Number(summary.gst) / 2)) || 0;
    const sgst = Number(summary.sgst ?? (Number(summary.gst) - cgst)) || 0;
    const rows = [
      ...(targetId === "ndcDealerSphereTotal" ? [] : [["Plan amount", Number(summary.planAmount ?? summary.list) || 0]]),
      ...(Number(summary.dealerSphereAmount) > 0 ? [["DealerSphere ERP", Number(summary.dealerSphereAmount)]] : []),
      ...(Number(summary.cloudAmount) > 0 ? [["Limited Cloud Workspace", Number(summary.cloudAmount)]] : []),
      ...(Number(summary.extraDeviceAmount) > 0 ? [["Extra device renewal", Number(summary.extraDeviceAmount)]] : []),
      ...(Number(summary.extraDevicePurchaseAmount) > 0 ? [["Extra devices", Number(summary.extraDevicePurchaseAmount)]] : []),
      ["Total", Number(summary.list) || 0],
      ...(targetId === "ndcDealerSphereTotal" ? [] : [["Discount / offer applied", Number(summary.discount) || 0]]),
      ["Taxable amount", Number(summary.taxable) || 0],
      ...(Number.isFinite(Number(summary.recordsAdded)) ? [["Records added", Number(summary.recordsAdded).toLocaleString("en-IN"), true]] : []),
      [summary.gstEnabled ? "CGST (" + halfRate + "%)" : "CGST (" + halfRate + "%) · not charged", cgst],
      [summary.gstEnabled ? "SGST (" + halfRate + "%)" : "SGST (" + halfRate + "%) · not charged", sgst],
      [summary.gstEnabled ? "Total GST (" + gstRate + "%)" : "Total GST (" + gstRate + "%) · not charged", Number(summary.gst) || 0],
      ["Total payable", Number(summary.total) || 0]
    ];
    root.innerHTML = '<div class="ndc-checkout-summary-heading">PAYMENT SUMMARY</div><div class="ndc-checkout-summary-columns"><span>DESCRIPTION</span><span>AMOUNT</span></div>' + rows.map(([label, value, plain]) => '<div class="ndc-checkout-tax-row' + (label === "Total payable" ? ' is-total' : '') + '"><span>' + esc(label) + '</span><strong>' + esc(plain ? value : money(value)) + '</strong></div>').join('') + '<small class="ndc-checkout-summary-note">' + (summary.gstEnabled ? 'GST is calculated after any plan or offer discount.' : 'GST is currently not charged. The amount shown is the amount you will pay.') + '</small>';
    const button = $(targetId === "ndcDealerSphereTotal" ? "ndcDealerSphereSubmit" : targetId === "ndcCloudPurchaseTotal" ? "ndcCloudPurchaseSubmit" : targetId === "ndcExtraDevicePurchaseSummary" ? "ndcExtraDevicePurchaseSubmit" : "ndcRenewalSubmit");
    if (button && !paymentBusy && !button.disabled) button.textContent = (targetId === "ndcDealerSphereTotal" ? (dashboardData?.dealerSphere?.isDemo ? "Convert to paid ERP" : dashboardData?.dealerSphere?.expiresAt ? "Renew DealerSphere" : "Get DealerSphere") : "Pay securely") + " · " + money(summary.total);
  }

  function renewalBillingPayload() {
    const profile = dashboardData?.gstProfile || {};
    const value = (id, key) => String($(id)?.value ?? profile[key] ?? "").trim();
    const values = {
      gstin: value("renewalGstin", "gstin").toUpperCase(),
      tradeName: value("renewalTradeName", "tradeName"),
      businessName: value("renewalBusinessName", "businessName"),
      businessAddress: value("renewalBusinessAddress", "businessAddress"),
      stateCode: value("renewalStateCode", "stateCode"),
      phone: value("renewalBusinessPhone", "phone")
    };
    return values;
  }

  function setPaymentBusy(busy) {
    paymentBusy = busy;
    offerWidget?.setBusy(busy); cloudOfferWidget?.setBusy(busy);
    document.querySelectorAll('input[name="renewalWorkspaceAddon"], input[name="renewalPlan"], input[name="renewalMonths"], input[name="renewalCloudAddon"], #ndcRenewalCloudEnabled, #ndcExtraDeviceRenewalQuantity, [data-cloud-quantity], input[name="cloudPurchasePlan"], [data-cloud-purchase-quantity], #ndcCloudPurchaseSubmit, #ndcExtraDevicePurchaseQuantity, #ndcExtraDevicePurchaseSubmit').forEach(input => input.disabled = busy || (input.matches('[data-cloud-quantity]') && input.closest('[data-cloud-quantity-wrap]')?.hidden) || (input.matches('[data-cloud-purchase-quantity]') && input.closest('[data-cloud-purchase-quantity-wrap]')?.hidden));
    const quick = $("ndcQuickRenew");
    const account = dashboardData?.account || {};
    const paidExpiry = Date.parse(account.expiresAt);
    const panelExpiry = Date.parse(account.panelExpiresAt || account.renewal?.panelExpiresAt) || (paidExpiry + 5 * 86400000);
    if (quick) quick.disabled = busy || !currentPlanId(dashboardData?.account || {}) ||
      !dashboardData?.account?.expiresAt || dashboardData?.account?.renewal?.canRenew === false ||
      dashboardData?.account?.approved !== true || dashboardData?.account?.disabled || dashboardData?.account?.banned ||
      Date.now() + serverClockOffset >= panelExpiry;
    ["ndcRenewalSubmit", "ndcRenewalPlan", "ndcRenewalMonths", "ndcExtraDevicePurchaseSubmit", "ndcDealerSphereSubmit", "ndcErpMonths", "ndcWorkspaceOnlyPurchase"].forEach(id => {
      if ($(id)) $(id).disabled = busy || (id === "ndcDealerSphereSubmit" && !dashboardData?.dealerSphere?.checkoutPlan);
    });
  }

  async function renewSubscription(event) {
    event.preventDefault();
    if (isErpBillingAccount(dashboardData)) return;
    if (offerWidget?.isLoading() || offerWidget?.hasUnapplied()) { $("ndcRenewalStatus").textContent = 'Apply or remove your offer code before continuing.'; return; }
    await startRenewalPayment(document.querySelector('input[name="renewalPlan"]:checked').value, Number(document.querySelector('input[name="renewalMonths"]:checked').value), "ndcRenewalStatus", null, false, Number($("ndcExtraDeviceRenewalQuantity")?.value) || 0, false);
  }

  async function purchaseCloudStorage() {
    return; // Legacy storage checkout is temporarily disabled during DealerSphere transition.
    const planId = document.querySelector('input[name="cloudPurchasePlan"]:checked')?.value;
    if (!planId) { $('ndcCloudPurchaseStatus').textContent = 'Choose a cloud plan first.'; return; }
    if (cloudOfferWidget?.isLoading() || cloudOfferWidget?.hasUnapplied()) { $('ndcCloudPurchaseStatus').textContent = 'Apply or remove your cloud offer code before continuing.'; return; }
    await startRenewalPayment(null, 1, 'ndcCloudPurchaseStatus', planId, true);
  }

  async function purchaseExtraDevices() {
    if (paymentBusy || isErpBillingAccount(dashboardData)) return;
    const quantity = Number($("ndcExtraDevicePurchaseQuantity")?.value);
    const status = $("ndcExtraDevicePurchaseStatus");
    if (!Number.isInteger(quantity) || quantity < 1 || !extraDevicesData?.eligible) { if (status) status.textContent = "Extra devices are not available for this selection."; return; }
    if (typeof Razorpay !== "function") { status.textContent = "Razorpay Checkout did not load. Refresh and retry."; return; }
    setPaymentBusy(true); status.textContent = "Creating secure payment order…";
    try {
      const result = await api("/api/panel/extra-devices/orders", { method: "POST", body: JSON.stringify({ quantity }) });
      const order = result.data || result;
      if (!order.keyId || !order.orderId || !Number.isFinite(Number(order.amount))) throw Error("Invalid payment order response.");
      const gst = order.gst || {}, quote = order.extraDevices || {};
      renderRenewalSummary({ planAmount: 0, cloudAmount: 0, extraDevicePurchaseAmount: Number(quote.taxableAmount) || Number(order.baseAmount) / 100, list: Number(gst.listPrice || order.baseAmount || order.amount) / 100, discount: Number(gst.discountAmount || 0) / 100, taxable: Number(gst.taxableAmount || order.baseAmount || order.amount) / 100, gst: Number(gst.amount || 0) / 100, gstRate: Number(gst.rate || dashboardData?.gstCheckout?.gstRate || 18), gstEnabled: gst.enabled === true, total: Number(order.amount) / 100 }, "ndcExtraDevicePurchaseSummary");
      let verifying = false;
      const verification = $("ndcExtraDeviceVerification");
      const checkout = new Razorpay({
        key: order.keyId, order_id: order.orderId, amount: order.amount, currency: order.currency || "INR",
        name: "Next Dimension Customs", description: order.description || "VAHAN NDC TOOL - Extra devices", theme: { color: "#d7bd55" },
        handler: async payment => {
          if (verifying) return; verifying = true;
          status.textContent = "Verifying your payment…"; if (verification) verification.hidden = false;
          try {
            const verified = await api("/api/panel/payments/verify", { method: "POST", body: JSON.stringify(payment) });
            if (verification) verification.hidden = true;
            status.textContent = verified.manualReview ? "Payment received. Device activation needs a support review." : "Payment verified. Your extra devices are active.";
            await loadDashboard();
          } catch (error) {
            if (verification) verification.hidden = true;
            status.textContent = `Payment received; verification is pending. Save payment ID ${payment.razorpay_payment_id}. ${error.message}`;
          } finally { setPaymentBusy(false); }
        },
        modal: { ondismiss: () => { if (!verifying) { setPaymentBusy(false); status.textContent = "Checkout closed. If money was deducted, wait for payment confirmation before trying again."; } } }
      });
      checkout.on("payment.failed", event => { status.textContent = event?.error?.description || "Payment did not complete. No device access was activated."; setPaymentBusy(false); });
      checkout.open();
    } catch (error) { status.textContent = error.message; setPaymentBusy(false); }
  }

  async function unlinkExtraDevice(button) {
    if (paymentBusy || !button?.dataset.unlinkExtraDevice) return;
    if (!confirm("Unlink this paid extra device allocation now? The unused time is not refunded.")) return;
    button.disabled = true; button.textContent = "Unlinking…";
    try {
      await api(`/api/panel/extra-devices/${encodeURIComponent(button.dataset.unlinkExtraDevice)}`, { method: "DELETE" });
      await loadDashboard();
      if (activeSection === "extra-devices") extraDevicePurchaseTotal();
    } catch (error) {
      alert(error.message);
      button.disabled = false; button.textContent = "Unlink";
    }
  }
    async function startRenewalPayment(planId, months, statusId, cloudAddonPlanId = null, standaloneCloud = false, extraDeviceRenewalQuantity = 0, dealerSphere = false) {
    if (paymentBusy || (isErpBillingAccount(dashboardData) && !dealerSphere)) return;
    if (dealerSphere && $("ndcErpBillingForm") && !$("ndcErpBillingForm").reportValidity()) return;
    const message = (text) => {
      const isRenewalVerification = !standaloneCloud && statusId === "ndcRenewalStatus" &&
        String(text || "").startsWith("Verifying your payment");
      const verificationPanel = $("ndcRenewalVerification");
      if (verificationPanel) {
        verificationPanel.hidden = !isRenewalVerification;
        if (isRenewalVerification) verificationPanel.setAttribute("aria-busy", "true");
        else verificationPanel.removeAttribute("aria-busy");
      }
      // Resolve the current node: navigation may re-render during checkout.
      const node = $(statusId) || $("ndcQuickRenewStatus") || $("ndcRenewalStatus");
      if (node) node.textContent = isRenewalVerification && verificationPanel ? "" : text;
    };
    if (dealerSphere && !dashboardData?.dealerSphere?.checkoutPlan) { message("DealerSphere checkout is currently unavailable."); return; }
    const activeOfferWidget = dealerSphere ? null : standaloneCloud ? cloudOfferWidget : offerWidget;
    if (activeOfferWidget?.isLoading() || activeOfferWidget?.hasUnapplied()) {
      message("Apply or remove your offer code before continuing."); return;
    }
    if (!dealerSphere && !standaloneCloud && statusId !== "ndcRenewalStatus" && appliedOffer) {
      message("An offer is applied. Use Continue to secure payment in the offer checkout below.");
      $("ndcRenewalForm")?.scrollIntoView({ behavior: "smooth", block: "center" }); return;
    }
    if (typeof Razorpay !== "function") {
      message("Razorpay Checkout did not load. Refresh and retry.");
      return;
    }
    const cloudAddonPlan = (dashboardData?.cloudAddonPlans || []).find(item => item.id === cloudAddonPlanId);
    if (standaloneCloud || cloudAddonPlanId) { message("Storage purchases are temporarily unavailable. DealerSphere checkout is independent."); return; }
    const cloudAddonQuantity = cloudAddonPlan?.structure === "flex" ? (standaloneCloud ? cloudPurchaseQuantity(cloudAddonPlan) : cloudQuantityFor(cloudAddonPlan)) : null;
    if (cloudAddonPlan?.structure === "flex" && !cloudAddonQuantity) {
      message("Enter a valid additional customer record quantity for this cloud plan."); return;
    }
    setPaymentBusy(true);
    message("Creating secure payment order…");
    try {
      const result = await api("/api/panel/payments/orders", {
        method: "POST", body: JSON.stringify({ ...(planId ? { planId } : {}), months, ...(extraDeviceRenewalQuantity > 0 && !standaloneCloud ? { extraDeviceRenewalQuantity } : {}), ...(planId&&! ["cloud-workspace","dealersphere-erp"].includes(planId)?(document.querySelector('input[name="renewalWorkspaceAddon"]:checked')?.value==="cloud"?{limitedCloud:true}:{}):(dealerSphere ? { dealerSphere: true } : {})), ...(cloudAddonPlanId ? { cloudAddonPlanId, ...(cloudAddonQuantity ? { cloudAddonQuantity } : {}) } : {}), ...renewalBillingPayload(), ...(standaloneCloud && cloudAppliedOffer?.cloudAddonPlanId === cloudAddonPlanId && cloudAppliedOffer?.months === months ? { offerCode: cloudAppliedOffer.code } : (!dealerSphere && !standaloneCloud && appliedOffer && appliedOffer.months === months && appliedOffer.planId === planId ? { offerCode: appliedOffer.code } : {})) })
      });
      const order = result.data || result;
      if (!order.keyId || !order.orderId || !Number.isFinite(Number(order.amount))) throw Error("Invalid payment order response.");
      const quoteGst = order.gst || {};
      const orderCloudAmount = planId === "cloud-workspace" ? 2000 * months : order.limitedCloud ? Number(order.limitedCloud.amountPaise)/100 : cloudAddonPlan ? (cloudAddonPlan.structure === "flex" ? Number(cloudAddonPlan.perCustomerPrice) * Number(cloudAddonQuantity || 0) : Number(cloudAddonPlan.price)) : 0;
      const orderDealerSphereAmount = order.dealerSphere ? Number(order.dealerSphere.pricePaise || 0) / 100 : 0;
      const orderPlanAmount = planId ? (Number(RENEWAL_PRICES[planId]) || 0) * Number(months || 1) : 0;
      const orderExtraDeviceAmount = Number(order.extraDevices?.taxableAmount) || 0;
      renderRenewalSummary({ planAmount: standaloneCloud ? 0 : orderPlanAmount, cloudAmount: orderCloudAmount, dealerSphereAmount: orderDealerSphereAmount, extraDeviceAmount: orderExtraDeviceAmount, list: Number(quoteGst.listPrice || order.baseAmount || order.amount) / 100, discount: Number(quoteGst.discountAmount || 0) / 100, taxable: Number(quoteGst.taxableAmount || order.baseAmount || order.amount) / 100, gst: Number(quoteGst.amount || 0) / 100, gstRate: Number(quoteGst.rate ?? dashboardData?.gstCheckout?.gstRate ?? 18), gstEnabled: quoteGst.enabled === true, total: Number(order.amount) / 100, ...(standaloneCloud ? { recordsAdded: cloudAddonQuantity ?? cloudAddonPlan?.recordLimit ?? 0 } : {}) }, statusId === "ndcDealerSphereStatus" ? "ndcDealerSphereTotal" : standaloneCloud ? "ndcCloudPurchaseTotal" : "ndcRenewalTotal");
      let verificationStarted = false;
      const checkout = new Razorpay({
        key: order.keyId, order_id: order.orderId, amount: order.amount,
        currency: order.currency || "INR", name: "Next Dimension Customs",
        description: order.description || "VAHAN NDC TOOL - Subscription renewal", theme: { color: "#d7bd55" },
        handler: async payment => {
          if (verificationStarted) return;
          verificationStarted = true;
          message("Verifying your payment…");
          try {
            const result = await api("/api/panel/payments/verify", {
              method: "POST", body: JSON.stringify(payment)
            });
            if (result.manualReview) {
              message("Payment requires manual review. Contact support.");
            } else {
              await loadDashboard();
              message(standaloneCloud ? "Payment verified! Your cloud storage has been updated." : "Payment verified! Your subscription has been updated.");
            }
          } catch (err) {
            message(`Payment completed, but verification is pending: ${err.message}. Save payment ID ${payment.razorpay_payment_id}.`);
          } finally { setPaymentBusy(false); }
        },
        modal: {
          ondismiss: () => {
            if (verificationStarted) return;
            setPaymentBusy(false);
            message("Checkout closed. Check your account before retrying if you paid.");
          }
        }
      });
      checkout.on("payment.failed", e => {
        if (verificationStarted) return;
        setPaymentBusy(false);
        message(e.error?.description || "Payment failed.");
      });
      checkout.open();
    } catch (err) {
      setPaymentBusy(false);
      message(err.message);
    }
  }
  let passwordChangeBusy = false;
  async function changePassword(event) {
    event.preventDefault();
    if (passwordChangeBusy) return;
    const current = $("ndcCurrentPassword"), next = $("ndcNewPassword"), confirm = $("ndcConfirmPassword");
    const button = $("ndcPasswordSubmit"), message = $("ndcPasswordStatus");
    const currentPassword = current.value, newPassword = next.value, confirmPassword = confirm.value;
    if (!currentPassword || new TextEncoder().encode(newPassword).length < 12 || new TextEncoder().encode(newPassword).length > 72) {
      message.textContent = "Enter your current password and a new password of 12–72 UTF-8 bytes."; return;
    }
    if (newPassword !== confirmPassword) { message.textContent = "New passwords do not match."; return; }
    if (newPassword === currentPassword) { message.textContent = "Choose a different new password."; return; }
    passwordChangeBusy = true;
    button.disabled = true;
    message.textContent = "Updating your password…";
    try {
      await api("/api/panel/auth/change-password", {
        method: "POST", body: JSON.stringify({ currentPassword, newPassword, confirmPassword })
      });
      current.value = next.value = confirm.value = "";
      message.textContent = "Password changed. All sessions have been signed out. Returning to sign in…";
      setTimeout(() => { void redirectToLogin(); }, 1800);
    } catch (error) {
      current.value = next.value = confirm.value = "";
      message.textContent = error.message;
      button.disabled = false;
      passwordChangeBusy = false;
    }
  }

  // ---------------------------------------------------------
  // INITIALIZATION
  // ---------------------------------------------------------

  document.addEventListener("DOMContentLoaded", async () => {
    const toggle = $("ndcMenuToggle"), sidebar = $("ndcNavigation"), backdrop = $("ndcMenuBackdrop");
    function menu(open) {
      sidebar.classList.toggle("is-open", open); toggle.setAttribute("aria-expanded", String(open));
      backdrop.hidden = !open; document.body.classList.toggle("ndc-menu-open", open);
      if (open) $("ndcMenuClose").focus(); else toggle.focus();
    }
    toggle.addEventListener("click", () => menu(toggle.getAttribute("aria-expanded") !== "true"));
    $("ndcMenuClose").addEventListener("click", () => menu(false));
    backdrop.addEventListener("click", () => menu(false));
    sidebar.addEventListener("click", event => { if (event.target.closest('[data-section]') && toggle.getAttribute('aria-expanded') === 'true') menu(false); });
    document.addEventListener("keydown", event => {
      if (toggle.getAttribute('aria-expanded') !== 'true') return;
      if (event.key === 'Escape') menu(false);
      if (event.key === 'Tab') {
        const items = [...sidebar.querySelectorAll('button, a[href]')].filter(el => el.getClientRects().length);
        const first = items[0], last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    });
    window.matchMedia?.('(max-width: 760px)').addEventListener('change', () => { if (toggle.getAttribute('aria-expanded') === 'true') menu(false); });
    document.querySelector('[data-menu-logout]').addEventListener('click', () => {
      menu(false);
      $("ndcLogoutButton").click();
    });


    document.addEventListener("input", e => {
      if(e.target?.matches('input[name="renewalWorkspaceAddon"]')){if(e.target.checked)document.querySelectorAll('input[name="renewalWorkspaceAddon"]').forEach(input=>{if(input!==e.target)input.checked=false;});renewalTotal();return;}
      if (e.target?.matches("[data-cloud-quantity]")) renewalTotal();
      if (e.target?.matches("[data-cloud-purchase-quantity]")) cloudPurchaseTotal();
      if (e.target?.id === "ndcExtraDevicePurchaseQuantity") extraDevicePurchaseTotal();
    });
    document.addEventListener("change", e => {
      if (e.target?.name === "erpRenewalMonths") {
        const quote = dealerSphereQuote(dashboardData?.dealerSphere?.checkoutPlan, Number(e.target.value));
        if (quote) renderRenewalSummary(quote, "ndcDealerSphereTotal");
      }
      if (e.target?.id === "ndcRenewalCloudEnabled") {
        $("ndcRenewalCloudOptions").hidden = !e.target.checked;
        if (!e.target.checked) document.querySelectorAll('input[name="renewalCloudAddon"]').forEach(input => input.checked = false);
        if (appliedOffer) offerWidget?.clear("Offer removed because your selection changed.");
        renewalTotal();
      } else if (e.target?.name === "renewalPlan" || e.target?.name === "renewalMonths" || e.target?.name === "renewalCloudAddon" || e.target?.id === "ndcExtraDeviceRenewalQuantity") {
        if (appliedOffer) offerWidget?.clear("Offer removed because your selection changed.");
        renewalTotal();
      } else if (e.target?.matches("[data-cloud-quantity]")) renewalTotal();
      else if (e.target?.matches('input[name="cloudPurchasePlan"], [data-cloud-purchase-quantity]')) cloudPurchaseTotal();
    });
    document.addEventListener("click", e => {
      if(e.target?.closest("#ndcWorkspaceOnlyPurchase")){
        const product=document.querySelector('input[name="renewalWorkspaceAddon"]:checked')?.value;
        if(!product){$("ndcRenewalStatus").textContent="Select Limited Cloud Workspace first.";return;}
        if(!$("ndcRenewalForm")?.reportValidity())return;
        void startRenewalPayment("cloud-workspace",Number(document.querySelector('input[name="renewalMonths"]:checked')?.value||1),"ndcRenewalStatus");return;
      }
      if(e.target?.closest("#ndcCloudWorkspaceRenew")){void startRenewalPayment("cloud-workspace",1,"ndcCloudWorkspaceStatus");return;}
      if (e.target?.closest("#ndcDealerSphereSubmit")) { if (!dashboardData?.dealerSphere?.checkoutPlan) return; void startRenewalPayment(null, Number(document.querySelector('input[name="erpRenewalMonths"]:checked')?.value || 1), "ndcDealerSphereStatus", null, false, 0, true); return; }
      if (e.target?.closest("#ndcExtraDevicePurchaseSubmit")) { void purchaseExtraDevices(); return; }
      const unlink = e.target?.closest("[data-unlink-extra-device]");
      if (unlink) { void unlinkExtraDevice(unlink); return; }
      const toggle = e.target?.closest("[data-cloud-purchase-toggle]");
      if (toggle) {
        const body = document.getElementById(toggle.getAttribute("aria-controls"));
        if (!body) return;
        const expanded = toggle.getAttribute("aria-expanded") === "true";
        body.hidden = expanded;
        toggle.setAttribute("aria-expanded", String(!expanded));
        toggle.setAttribute("aria-label", expanded ? "Expand cloud storage purchase options" : "Collapse cloud storage purchase options");
        toggle.textContent = expanded ? "+" : "−";
        return;
      }
      if (e.target?.closest("#ndcCloudPurchaseSubmit")) purchaseCloudStorage();
    });
    document.addEventListener("submit", e => {
      if (e.target?.id === "ndcErpBillingForm") { e.preventDefault(); if (dashboardData?.dealerSphere?.checkoutPlan) void startRenewalPayment(null, Number(document.querySelector('input[name="erpRenewalMonths"]:checked')?.value || 1), "ndcDealerSphereStatus", null, false, 0, true); }
      if (e.target?.id === "ndcRenewalForm") renewSubscription(e);
      if (e.target?.id === "ndcPasswordForm") changePassword(e);
    });
    document.addEventListener("change", e => {
      if (e.target?.id !== "ndcShowPasswords") return;
      ["ndcCurrentPassword", "ndcNewPassword", "ndcConfirmPassword"].forEach(id => {
        if ($(id)) $(id).type = e.target.checked ? "text" : "password";
      });
    });
    // Footer year.
    const year = $("ndcPortalYear");

    if (year) {
      year.textContent = new Date().getFullYear();
    }

    // Sidebar navigation.
    document.querySelectorAll("[data-section]").forEach((element) => {
      element.addEventListener("click", () => {
        navigate(element.dataset.section);
      });
    });

    // Logout.
    const logoutDialog = $("ndcLogoutDialog");
    async function closeLogoutDialog() {
      if (!logoutDialog.open) return;
      logoutDialog.classList.add("is-closing");
      await new Promise(resolve => setTimeout(resolve, 180));
      logoutDialog.close();
      logoutDialog.classList.remove("is-closing");
    }
    $("ndcLogoutButton")?.addEventListener("click", () => {
      if (logoutInProgress || logoutDialog.open) return;
      $("ndcLogoutMessage").hidden = false;
      $("ndcLogoutLoading").hidden = true;
      $("ndcCancelLogout").disabled = false;
      $("ndcConfirmLogout").disabled = false;
      logoutDialog.classList.remove("is-closing");
      logoutDialog.showModal();
    });
    $("ndcCancelLogout").addEventListener("click", () => { void closeLogoutDialog(); });
    logoutDialog.addEventListener("cancel", event => {
      event.preventDefault();
      if (!logoutInProgress) void closeLogoutDialog();
    });
    logoutDialog.addEventListener("click", event => {
      if (event.target === logoutDialog && !logoutInProgress) void closeLogoutDialog();
    });
    $("ndcConfirmLogout").addEventListener("click", async () => {
      if (logoutInProgress) return;
      logoutInProgress = true;
      accountPlans = [];
      for (const id of Object.keys(RENEWAL_PRICES)) delete RENEWAL_PRICES[id];
      $("ndcCancelLogout").disabled = true;
      $("ndcConfirmLogout").disabled = true;
      $("ndcLogoutMessage").hidden = true;
      $("ndcLogoutLoading").hidden = false;

      try {
        // Start session revocation immediately; the visual transition runs afterward.
        await window.NDCAuth.logout();
      } catch (error) {
        console.warn("[NDC] Could not confirm server session revocation:", error);
      }

      await closeLogoutDialog();
      document.querySelector(".ndc-portal-shell").classList.add("ndc-logout-fade");
      await new Promise(resolve => setTimeout(resolve, 220));
      window.location.replace("index.html");
    });

    // Check authentication client.
    if (!window.NDCAuth) {
      window.location.replace("index.html");
      return;
    }

    // Check for an existing session.
    if (!window.NDCAuth.isLoggedIn()) {
      window.location.replace("index.html");
      return;
    }

    showLoading();

    try {
      const user = await window.NDCAuth.verifySession();

      if (!user || user.useradmin !== true) {
        await redirectToLogin();
        return;
      }

      await loadDashboard();

    } catch (error) {
      console.error("[NDC] Customer dashboard authentication failed:", error);

      await redirectToLogin();
    }
  });

})();

