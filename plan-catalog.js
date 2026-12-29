/* Display catalog only. The server calculates every checkout and entitlement. */
window.NDCPlans = (() => {
  let plans = [], dealerSphere = null;
  const labels = {
    automaticUploadRecovery: "Upload recovery assistance",
    liveUploadActivityLogs: "Live upload activity logs",
    submissionSummary: "Readable submission summary",
    localApplicationDetails: "Locally saved application details",
    rtaOfficeSummary: "RTA office in your summary",
    autoCopySubmissionDetails: "Optional clipboard copy of application details"
  };
  const label = key => labels[key] || key.replace(/([A-Z])/g, " $1").replace(/^./, c => c.toUpperCase());
  const inr = paise => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(paise / 100);
  function dealerSpherePrice(plan) {
    const term = plan.durationMonths === 1 ? "month" : plan.durationMonths + " calendar months";
    const totalPaise = plan.pricePaise + Math.round(plan.pricePaise * plan.gstRate / 100);
    return inr(plan.pricePaise) + " / " + term + " + " + plan.gstRate + "% GST = " + inr(totalPaise);
  }
  function renderDealerSphereComparison(plan) {
    for (const node of document.querySelectorAll("[data-dealersphere-price]")) {
      node.textContent = plan ? dealerSpherePrice(plan) + ". Updates and technical support included." : "Checkout currently unavailable";
    }
    if (!plan) return;
    const text = {
      employees: plan.trOperatorLimit + " TR Operators, " + plan.otherEmployeeLimit + " other employees, " + plan.totalEmployeeLimit + " total. One active login per employee.",
      usage: plan.unlimitedUsage ? "Unlimited customer records" : plan.recordLimit + " customer records per calendar month",
      extension: plan.vahanExtensionIncluded ? plan.extensionDeviceLimit + " included VAHAN NDC TOOL logins for eligible TR Operators" : "Separately purchased VAHAN access"
    };
    for (const node of document.querySelectorAll("[data-dealersphere-feature]")) {
      node.textContent = text[node.dataset.dealersphereFeature] || node.textContent;
    }
  }
  const ready = fetch("https://server.nextdimensioncustoms.in/api/public/subscription-plans", { cache: "no-store" })
    .then(async response => {
      if (!response.ok) throw Error("Unable to load subscription plans.");
      const data = await response.json();
      if (!Array.isArray(data.plans)) throw Error("Subscription plans are unavailable.");
      plans = data.plans.filter(p => p.status === "active");
      dealerSphere = data.dealerSpherePlan?.active === true ? data.dealerSpherePlan : null;
      renderDealerSphereComparison(dealerSphere);
      return plans;
    });
  ready.catch(() => { });
  return {
    ready,
    label,
    dealerSpherePrice,
    get dealerSphere() { return structuredClone(dealerSphere); },
    featureLabel: (plan, key) => plan.featureLabels?.[key] || label(key),
    get all() {
      return structuredClone(plans);
    },
    get visible() {
      return structuredClone(plans);
    }
  };

})();
