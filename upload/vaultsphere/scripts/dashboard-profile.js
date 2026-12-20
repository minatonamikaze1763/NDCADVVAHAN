// Render the saved, authenticated profile without a separate server request.
(function () {
  "use strict";
  const value = field => typeof field === "string" ? field.trim() : "";
  function render() {
    const card = document.getElementById("dashboardProfile");
    if (!card || !VaultCloud.ready) return;
    let profile = {};
    try {
      const saved = JSON.parse(VaultCloud.storage.getItem("vaultSettings") || "{}");
      profile = saved?.profile?.value || {};
    } catch { /* Missing or malformed profile: display the setup state. */ }

    const organization = profile.type === "organization";
    const business = organization ? (profile.organization || {}) : {};
    const name = organization ? value(business.tradeName) || value(business.legalName) || value(profile.name) : value(profile.name);
    const configured = !!name;
    const title = document.getElementById("dashboardProfileName");
    const subtitle = document.getElementById("dashboardProfileSubtitle");
    const avatar = document.getElementById("dashboardProfileAvatar");
    const fields = document.getElementById("dashboardProfileFields");
    document.getElementById("dashboardProfileType").textContent = configured ? (organization ? "Organization profile" : "Individual profile") : "Account profile";
    title.textContent = name || "Complete your profile";
    subtitle.textContent = configured ? (organization ? value(business.entityType) : value(profile.designation)) : "Add your details in Settings to personalize your ledger.";
    subtitle.hidden = !subtitle.textContent;
    if (configured) {
      const words = name.split(/\s+/);
      avatar.textContent = (words.length > 1 ? words[0][0] + words[words.length - 1][0] : Array.from(words[0]).slice(0, 2).join("")).toUpperCase();
    }
    document.getElementById("dashboardProfileAction").textContent = configured ? "Edit profile" : "Set up profile";

    fields.replaceChildren();
    function add(label, raw, wide = false) {
      const text = value(raw);
      if (!text) return;
      const group = document.createElement("div");
      if (wide) group.className = "profile-address";
      if (label === "Email" || label === "Business email") {
        group.classList.add("profile-email");
      }
      const term = document.createElement("dt"), detail = document.createElement("dd");
      term.textContent = label;
      detail.textContent = text;
      if (group.classList.contains("profile-email")) detail.title = text;
      group.append(term, detail);
      fields.append(group);
    }
    if (configured) {
      if (organization) {
        add("Legal name", business.legalName);
        add("Authorized contact", profile.name);
        add("Designation", profile.designation);
        add("Business phone", business.businessPhone || profile.phone);
        add("Business email", business.businessEmail || profile.email);
        add("GST registration", business.gstin);
        add("Registered address", business.registeredAddress || profile.address, true);
      } else {
        add("Phone", profile.phone);
        add("Email", profile.email);
        add("Address", profile.address, true);
      }
    }
    // PAN and other legal identifiers remain accessible in Settings instead of the overview.
    fields.hidden = !fields.children.length;
    card.hidden = false;
  }
  document.addEventListener("vault-ready", render);
})();
