/* Shared branded, accessible confirmation dialogs. No browser confirm/alert fallback. */
(function () {
  "use strict";
  let active = false;

  function show({ title, message, detail = "", confirmLabel = "Confirm", cancelLabel = "Cancel", variant = "primary", icon = "", notice = false, input = null }) {
    if (active) return Promise.resolve(input ? null : false);
    active = true;
    return new Promise(resolve => {
      const previousFocus = document.activeElement;
      const dialog = document.createElement("dialog");
      dialog.className = "vault-confirm-dialog";
      dialog.setAttribute("aria-labelledby", "vault-dialog-title");
      dialog.setAttribute("aria-describedby", detail ? "vault-dialog-message vault-dialog-detail" : "vault-dialog-message");
      const emblem = document.createElement("div");
      emblem.className = "vault-dialog-emblem" + (variant === "danger" ? " is-danger" : variant === "success" ? " is-success" : "");
      emblem.setAttribute("aria-hidden", "true");
      const glyph = document.createElement("i");
      glyph.className = "fa-solid " + (icon || (variant === "danger" ? "fa-triangle-exclamation" : variant === "success" ? "fa-circle-check" : notice ? "fa-circle-info" : "fa-circle-question"));
      emblem.append(glyph);
      const heading = document.createElement("h2");
      heading.id = "vault-dialog-title";
      heading.textContent = title;
      const body = document.createElement("p");
      body.id = "vault-dialog-message";
      body.textContent = message;
      dialog.append(emblem, heading, body);
      if (detail) {
        const note = document.createElement("p");
        note.id = "vault-dialog-detail";
        note.className = "vault-dialog-detail";
        note.textContent = detail;
        dialog.append(note);
      }
      let field, error;
      if (input) {
        const label = document.createElement("label");
        label.className = "vault-dialog-field";
        label.htmlFor = "vault-dialog-input";
        label.textContent = input.label || "Name";
        field = document.createElement("input");
        field.id = "vault-dialog-input";
        field.type = "text";
        field.value = input.value || "";
        field.placeholder = input.placeholder || "";
        field.maxLength = input.maxLength || 80;
        field.setAttribute("aria-describedby", "vault-dialog-error");
        error = document.createElement("p");
        error.id = "vault-dialog-error";
        error.className = "vault-dialog-error";
        error.setAttribute("role", "alert");
        field.addEventListener("input", () => { error.textContent = ""; field.removeAttribute("aria-invalid"); });
        label.append(field);
        dialog.append(label, error);
      }
      const actions = document.createElement("div");
      actions.className = "vault-dialog-actions";
      const makeButton = (label, className) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        if (className) button.className = className;
        return button;
      };
      const cancel = makeButton(cancelLabel, "vault-dialog-cancel");
      const approve = makeButton(confirmLabel, variant === "danger" ? "danger-button" : "primary");
      if (!notice) actions.append(cancel);
      actions.append(approve);
      dialog.append(actions);
      let accepted = input ? null : false, settled = false;
      function finish() {
        if (settled) return;
        settled = true;
        active = false;
        dialog.remove();
        if (previousFocus?.isConnected) previousFocus.focus();
        resolve(accepted);
      }
      cancel.addEventListener("click", () => dialog.close());
      function approveAction() {
        if (field) {
          const name = field.value.trim();
          const validation = !name ? "Enter a name." : input.validate?.(name);
          if (validation) {
            error.textContent = validation;
            field.setAttribute("aria-invalid", "true");
            field.focus();
            return;
          }
          accepted = name;
        } else accepted = true;
        dialog.close();
      }
      approve.addEventListener("click", approveAction);
      if (field) field.addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); approveAction(); }
      });
      dialog.addEventListener("cancel", event => { event.preventDefault(); dialog.close(); });
      dialog.addEventListener("close", finish, { once: true });
      document.body.append(dialog);
      try {
        dialog.showModal();
        (field || (notice ? approve : cancel)).focus();
      } catch { finish(); }
    });
  }

  window.VaultDialog = {
    confirm(options) { return show(options); },
    input(options) { return show({ ...options, input: options.input || {} }); },
    notice(options) { return show({ ...options, confirmLabel: "OK", notice: true }); }
  };
})();
