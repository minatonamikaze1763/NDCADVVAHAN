const settings = {
  monthlyBudget: {
    value: 0,
    type: "number",
    label: "Monthly budget",
    desc: "Enter monthly budget for preferred ledgers (works if the value is greater than 0)"
  },
  budgetPreferredLedgers: {
    value: "",
    type: "multiselect",
    options: [],
    selected: [],
    label: "Preferred ledgers",
    desc: "Select Monthly budget preferred ledgers."
  },
  // Display & Charts
  defaultFilter: {
    value: "thisMonth",
    type: "select",
    options: [
      "custom",
      "today",
      "yesterday",
      "thisWeek",
      "prevWeek",
      "thisMonth",
      "prevMonth",
      "thisQuarter",
      "prevQuarter",
      "thisHalfYear",
      "prevHalfYear",
      "thisFY",
      "prevFY",
      "thisCY",
      "prevCY",
      "tillDate"
    ],
    label: "Default Filter",
    desc: "Default filter applied."
  },
  currencySymbol: {
    value: "₹",
    type: "select",
    options: [
      "$", "€", "£", "₹", "¥", "₩", "₽", "₺", "R$", "₱",
      "฿", "₦", "₫", "₴", "₡", "₲", "₵", "₸", "₪"
    ],
    label: "Currency Symbol",
    desc: "Symbol for amounts."
  },
  allowDeleteLedger: {
  value: false,
  type: "checkbox",
  label: "Allow deleting linked Ledgers",
  desc: "Allow deletion of ledgers containing linked transfers. Matching transfer records in other ledgers are also removed after confirmation."
},
  chartShowPie: {
    value: true,
    type: "checkbox",
    label: "Show Pie Chart",
    desc: "Enable or disable pie chart."
  },
  chartShowBar: {
    value: true,
    type: "checkbox",
    label: "Show Bar Chart",
    desc: "Enable or disable bar chart."
  },
  chartShowLine: {
    value: true,
    type: "checkbox",
    label: "Show Line Chart",
    desc: "Enable or disable line chart."
  },
  alertSection: {
    value: true,
    type: "checkbox",
    label: "Show Expense Plan",
    desc: "Enable or disable expense plan."
  },
  planLimit: {
    value: 500,
    type: "number",
    label: "Expense Plan limit",
    desc: "Show expense plan when the balance is below the defined amount."
  },
  // Security
};

const SETTINGS_KEY = "vaultSettings";

/* ========= LOAD SETTINGS ========= */
function loadSettings() {
  const saved = VaultCloud.storage.getItem(SETTINGS_KEY);
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      for (const key in parsed) {
        if (settings[key] !== undefined) {
          if ("value" in parsed[key]) {
            settings[key].value = parsed[key].value;
          }
          if ("selected" in parsed[key]) {
            settings[key].selected = parsed[key].selected || [];
          }
        }
      }
    } catch (e) {
      console.error("Failed to parse settings from storage", e);
    }
  }
}

/* ========= SAVE SETTINGS ========= */
function saveSettings() {
  if (!VaultCloud.can("settings")) return;
  // Preserve profile and other account settings when changing ledger preferences.
  const values = JSON.parse(VaultCloud.storage.getItem(SETTINGS_KEY) || "{}");
  for (const key in settings) {
    values[key] = { value: settings[key].value };
    if (settings[key].selected) {
      values[key].selected = settings[key].selected;
    }
  }
  VaultCloud.storage.setItem(SETTINGS_KEY, JSON.stringify(values));
}

/* ========= BUILD SETTINGS FORM ========= */
function buildSettingsForm() {
  const container = document.getElementById("settingsContainer");
  container.innerHTML = "";
  
  for (const key in settings) {
    const setting = settings[key];
    
    const wrapper = document.createElement("div");
    wrapper.className = "mb-4 p-3 border rounded";
    
    const lbl = document.createElement("label");
    lbl.textContent = setting.label;
    lbl.className = "block font-semibold mb-1";
    
    let input;
    
    if (setting.type === "checkbox") {
      input = document.createElement("input");
      input.type = "checkbox";
      input.checked = setting.value;
    } else if (setting.type === "number" || setting.type === "text") {
      input = document.createElement("input");
      input.type = setting.type;
      input.value = setting.value;
      input.className = "border p-1 w-full";
    } else if (setting.type === "select") {
      input = document.createElement("select");
      input.className = "border p-1 w-full";
      setting.options.forEach(opt => {
        const option = document.createElement("option");
        option.value = opt;
        option.textContent = opt;
        if (opt === setting.value) option.selected = true;
        input.appendChild(option);
      });
    } else if (setting.type === "multiselect") {
      const multiContainer = document.createElement("div");
      multiContainer.className = "space-y-1";
      
      setting.options.forEach(opt => {
        const label = document.createElement("label");
        label.className = "flex items-center space-x-2";
        
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.value = opt;
        
        if (setting.selected.includes(opt)) {
          checkbox.checked = true;
        }
        
        checkbox.addEventListener("change", () => {
          if (checkbox.checked) {
            if (!settings[key].selected.includes(opt)) {
              settings[key].selected.push(opt);
            }
          } else {
            settings[key].selected = settings[key].selected.filter(x => x !== opt);
          }
          saveSettings();
        });
        
        const span = document.createElement("span");
        span.textContent = opt;
        
        label.appendChild(span);
        label.appendChild(checkbox);
        multiContainer.appendChild(label);
      });
      
      input = multiContainer;
    }
    
    if (input) {
      input.id = key;
      input.classList.add("setting-input");
      
      if (setting.type !== "multiselect") {
        input.addEventListener("change", () => {
          if (input.type === "checkbox") {
            settings[key].value = input.checked;
          } else {
            settings[key].value = input.value;
          }
          saveSettings();
        });
      }
    }
    
    const description = document.createElement("p");
    description.textContent = setting.desc;
    description.className = "text-sm text-gray-600";
    
    wrapper.appendChild(lbl);
    if (input) wrapper.appendChild(input);
    wrapper.appendChild(description);
    container.appendChild(wrapper);
  }

}

/* ========= LEDGERS INTO MULTISELECT ========= */
function addLedgers() {
  let ledgers = JSON.parse(VaultCloud.storage.getItem("ledgers") || "[]");
  settings.budgetPreferredLedgers.options = ledgers.map(l => l.name || l);
}

const PROFILE_FIELDS = ["name", "phone", "designation", "email", "address"];
const ORGANIZATION_FIELDS = ["legalName", "tradeName", "entityType", "businessPhone", "businessEmail", "gstin", "pan", "registrationNumber", "registeredAddress"];

function initProfileSettings() {
  const form = document.getElementById("profileForm");
  const fields = document.getElementById("profileFields");
  const organization = document.getElementById("organizationFields");
  const status = document.getElementById("profileStatus");
  const button = document.getElementById("saveProfile");
  const notice = document.getElementById("profileTypeNotice");
  const getSaved = () => JSON.parse(VaultCloud.storage.getItem(SETTINGS_KEY) || "{}");
  let savedProfile = getSaved().profile?.value || {};
  const getType = () => form.elements.profileType.value;
  const getValue = name => form.elements.namedItem(name).value.trim();
  const say = (message, error = false) => {
    status.textContent = message;
    status.classList.toggle("profile-error", error);
  };
  function showType() {
    const isOrganization = getType() === "organization";
    organization.hidden = !isOrganization;
    organization.disabled = !isOrganization;
    document.getElementById("contactHeading").textContent = isOrganization ? "Authorized contact details" : "Personal details";
    notice.hidden = isOrganization || savedProfile.type !== "organization";
  }
  form.elements.profileType.value = savedProfile.type === "organization" ? "organization" : "individual";
  for (const name of PROFILE_FIELDS) {
    form.elements.namedItem(name).value = typeof savedProfile[name] === "string" ? savedProfile[name] : "";
  }
  for (const name of ORGANIZATION_FIELDS) {
    const value = savedProfile.organization?.[name];
    form.elements.namedItem(name).value = typeof value === "string" ? value : "";
  }
  fields.disabled = false;
  showType();
  for (const radio of form.querySelectorAll('[name="profileType"]')) radio.addEventListener("change", showType);
  form.addEventListener("input", () => say("Unsaved profile changes"));
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!VaultCloud.can("settings")) return;
    const type = getType();
    const profile = { type };
    for (const name of PROFILE_FIELDS) profile[name] = getValue(name);
    if (type === "organization") {
      profile.organization = Object.fromEntries(ORGANIZATION_FIELDS.map(name => [name, getValue(name)]));
    }
    const required = ["name", "phone", "designation", "address"];
    if (type === "organization") required.push("legalName", "entityType", "registeredAddress");
    for (const name of required) {
      if (!getValue(name)) {
        form.elements.namedItem(name).focus();
        return say("Please fill in all required fields.", true);
      }
    }
    VaultCloud.setFormLoading(form, true);
    try {
      const values = getSaved();
      values.profile = { value: profile };
      VaultCloud.storage.setItem(SETTINGS_KEY, JSON.stringify(values));
      if (await VaultCloud.flush()) {
        savedProfile = profile;
        if (profile.type === "individual") {
          for (const name of ORGANIZATION_FIELDS) form.elements.namedItem(name).value = "";
        }
        showType();
        say("Profile saved to NDC Cloud.");
      } else {
        say("Profile has not been saved to the server. Retry saving before leaving.", true);
      }
    } catch (error) {
      say("Unable to save profile. Please try again.", true);
    } finally {
      VaultCloud.setFormLoading(form, false);
    }
  });
}

document.addEventListener("vault-ready", () => {
  addLedgers(); loadSettings(); buildSettingsForm(); initProfileSettings();
  if (!VaultCloud.can("settings")) {
    document.getElementById("profileFields").disabled = true;
    document.getElementById("saveProfile").hidden = true;
    document.querySelectorAll("#settingsContainer input,#settingsContainer select,#settingsContainer button").forEach(el => { el.disabled = true; });
    document.querySelector(".preferences-description").textContent = "Read-only access. Settings management permission is not enabled.";
    document.getElementById("profileStatus").textContent = "Read-only profile access.";
  }
  if (VaultCloud.isOwner) void initSubUsers();
  else {
    const info = document.getElementById("subUserAccess");
    info.hidden = false;
    info.querySelector("strong").textContent = VaultCloud.username;
    info.querySelector("[data-entry-access]").textContent = VaultCloud.can("entries") ? "Allowed" : "Read only";
    info.querySelector("[data-master-access]").textContent = VaultCloud.can("masters") ? "Allowed" : "Read only";
    info.querySelector("[data-settings-access]").textContent = VaultCloud.can("settings") ? "Allowed" : "Read only";
    info.querySelector("[data-edit-access]").textContent = VaultCloud.can("editTransactions") ? "Allowed" : "Not allowed";
    info.querySelector("[data-delete-access]").textContent = VaultCloud.can("deleteTransactions") ? "Allowed" : "Not allowed";
  }
});
async function initSubUsers() {
  const section = document.getElementById("subUserSettings");
  const form = document.getElementById("subUserForm");
  const list = document.getElementById("subUserList");
  const status = document.getElementById("subUserStatus");
  const say = (message, error = false) => { status.textContent = message; status.classList.toggle("profile-error", error); };
  section.hidden = false;
  const control = (tag, text) => { const element = document.createElement(tag); if (text) element.textContent = text; return element; };
  const permission = (label, enabled) => {
    const wrapper = control("label"), input = control("input");
    input.type = "checkbox"; input.checked = enabled;
    wrapper.append(input, document.createTextNode(" " + label));
    return [wrapper, input];
  };
  async function refresh() {
    list.replaceChildren(control("p", "Loading sub IDs…"));
    try {
      const { users } = await VaultCloud.listSubUsers();
      list.replaceChildren();
      if (!users.length) list.append(control("p", "No sub IDs yet."));
      for (const user of users) {
        const row = control("div"); row.className = "card sub-user-row";
        const header = control("h3", user.username + (user.disabled ? " · Disabled" : " · Active"));
        const edit = control("form"); edit.className = "sub-user-form";
        const [entryLabel, entries] = permission("Entry and transfers allowed", user.permissions.entries);
        const [accountingLabel, accounting] = permission("Accounting write access", user.permissions.accounting === true);
        const [masterLabel, masters] = permission("Manage masters, accounts and ledgers", user.permissions.masters);
        const [settingsLabel, manageSettings] = permission("Settings management", user.permissions.settings === true);
        const [editLabel, editTransactions] = permission("Edit transactions", user.permissions.editTransactions === true);
        const [deleteLabel, deleteTransactions] = permission("Delete transactions", user.permissions.deleteTransactions === true);
        const [disabledLabel, disabled] = permission("Disable this sub ID", user.disabled);
        const passLabel = control("label", "New password (optional)"), password = control("input");
        password.type = "password"; password.autocomplete = "new-password"; password.minLength = 12; password.maxLength = 72; passLabel.append(password);
        const save = control("button", "Save access"); save.type = "submit";
        edit.append(entryLabel, accountingLabel, masterLabel, settingsLabel, editLabel, deleteLabel, disabledLabel, passLabel, save);
        edit.addEventListener("submit", async event => {
          event.preventDefault();
          VaultCloud.setFormLoading(edit, true);
          try {
            await VaultCloud.updateSubUser(user.username, { permissions: { accounting: accounting.checked, entries: entries.checked, masters: masters.checked, settings: manageSettings.checked, editTransactions: editTransactions.checked, deleteTransactions: deleteTransactions.checked }, disabled: disabled.checked, ...(password.value ? { password: password.value } : {}) });
            password.value = ""; say("Access updated. Existing sessions have been signed out."); await refresh();
          } catch (error) { say(error.message, true); } finally { VaultCloud.setFormLoading(edit, false); }
        });
        row.append(header, edit); list.append(row);
      }
    } catch (error) { list.replaceChildren(); say(error.message, true); }
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    VaultCloud.setFormLoading(form, true);
    try {
      await VaultCloud.createSubUser({ username: form.elements.username.value.trim(), password: form.elements.password.value,
        permissions: { accounting: form.elements.namedItem("accounting").checked, entries: form.elements.namedItem("entries").checked, masters: form.elements.namedItem("masters").checked, settings: form.elements.namedItem("settings").checked, editTransactions: form.elements.namedItem("editTransactions").checked, deleteTransactions: form.elements.namedItem("deleteTransactions").checked } });
      form.reset(); say("Sub ID created. It can sign in using the same VaultSphere login page."); await refresh();
    } catch (error) { say(error.message, true); } finally { VaultCloud.setFormLoading(form, false); }
  });
  await refresh();
}

