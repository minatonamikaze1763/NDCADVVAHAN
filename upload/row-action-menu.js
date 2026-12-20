"use strict";
(() => {
  // Keep original controls and handlers in place (inventory history also reads them).
  const compact = "data-ndc-menu-compact", triggerAttr = "data-ndc-row-trigger";
  const controls = "button:not([" + triggerAttr + "])";
  const states = new WeakMap();
  let active = null, queued = false;

  function visibleActions(group) {
    const wasCompact = group.hasAttribute(compact);
    if (wasCompact) group.removeAttribute(compact);
    try {
      if (group.hidden || getComputedStyle(group).display === "none") return [];
      return Array.from(group.children).filter(button => button.matches(controls) &&
        !button.hidden && button.getAttribute("aria-hidden") !== "true" &&
        getComputedStyle(button).display !== "none" && getComputedStyle(button).visibility === "visible");
    } finally {
      if (wasCompact) group.setAttribute(compact, "");
    }
  }
  function close(restoreFocus = false) {
    if (!active) return;
    const {trigger, panel} = active;
    active = null;
    panel.remove();
    trigger.setAttribute("aria-expanded", "false");
    if (restoreFocus && trigger.isConnected && !trigger.hidden) trigger.focus();
  }
  function open(group, trigger) {
    const same = active?.trigger === trigger;
    close();
    if (same) return;
    const actions = visibleActions(group);
    if (!actions.length || (actions.length < 2 && !group.hasAttribute("data-ndc-force-menu"))) return;
    const panel = document.createElement("div");
    panel.className = "ndc-row-action-panel";
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", "Row actions");
    for (const original of actions) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "ndc-row-action-item";
      item.textContent = original.textContent.trim() || original.getAttribute("aria-label") || original.title || "Action";
      item.disabled = original.disabled || original.getAttribute("aria-disabled") === "true";
      item.addEventListener("click", event => {
        event.stopPropagation();
        // Recheck permissions and state immediately before forwarding.
        const allowed = original.isConnected && visibleActions(group).includes(original) &&
          !original.disabled && original.getAttribute("aria-disabled") !== "true";
        close(true);
        if (allowed) original.click();
      });
      panel.append(item);
    }
    (trigger.closest("dialog[open]") || document.body).append(panel);
    active = {trigger, panel, group, actions};
    trigger.setAttribute("aria-expanded", "true");
    const rect = trigger.getBoundingClientRect();
    const width = panel.offsetWidth, height = panel.offsetHeight;
    panel.style.left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)) + "px";
    panel.style.top = Math.max(8, rect.bottom + height + 8 <= window.innerHeight ?
      rect.bottom + 4 : Math.min(rect.top - height - 4, window.innerHeight - height - 8)) + "px";
    (panel.querySelector("button:not(:disabled)") || panel).focus();
  }
  function sync(group) {
    const actions = visibleActions(group);
    let trigger = states.get(group);
    const shouldCompact = actions.length > 1 || (actions.length === 1 && group.hasAttribute("data-ndc-force-menu"));
    if (!trigger && !shouldCompact) return;
    if (!trigger) {
      trigger = document.createElement("button");
      trigger.type = "button";
      trigger.className = "ndc-row-action-trigger";
      trigger.setAttribute(triggerAttr, "");
      trigger.setAttribute("data-no-action-icon", "");
      trigger.setAttribute("aria-label", "More row actions");
      trigger.setAttribute("aria-expanded", "false");
      trigger.title = "More actions";
      trigger.textContent = "⋮";
      trigger.addEventListener("click", event => { event.stopPropagation(); open(group, trigger); });
      if (group.matches("td")) group.append(trigger);
      else group.after(trigger);
      states.set(group, trigger);
    }
    if (shouldCompact) group.setAttribute(compact, "");
    else group.removeAttribute(compact);
    if (trigger.hidden === shouldCompact) trigger.hidden = !shouldCompact;
    if (active?.group === group && (!shouldCompact || actions.length !== active.actions.length ||
      actions.some((action, index) => action !== active.actions[index] ||
        (action.disabled || action.getAttribute("aria-disabled") === "true") !== active.panel.children[index].disabled))) close();
  }
  function scan() {
    queued = false;
    if (active && (!active.trigger.isConnected || !active.trigger.getClientRects().length)) close();
    for (const cell of document.querySelectorAll("table td")) {
      // Existing dedicated menus and ordinary one/two-action layouts stay untouched.
      if (cell.querySelector(".ba-row-menu")) continue;
      for (const group of [cell, ...cell.children]) {
        if (states.has(group) || group.hasAttribute("data-ndc-force-menu") || Array.from(group.children).filter(child => child.matches(controls)).length > 1) sync(group);
      }
    }
  }
  function schedule() {
    if (!queued) { queued = true; requestAnimationFrame(scan); }
  }
  document.addEventListener("pointerdown", event => {
    if (active && !active.panel.contains(event.target) && !active.trigger.contains(event.target)) close();
  }, true);
  document.addEventListener("keydown", event => {
    if (!active) return;
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); }
    if (event.key === "Tab") {
      const items = Array.from(active.panel.querySelectorAll("button:not(:disabled)"));
      if (!items.length || (event.shiftKey ? document.activeElement === items[0] : document.activeElement === items[items.length - 1])) close(true);
    }
  }, true);
  window.addEventListener("resize", () => { close(); schedule(); });
  window.addEventListener("scroll", event => {
    if (active && (!(event.target instanceof Node) || !active.panel.contains(event.target))) close();
  }, true);
  new MutationObserver(records => {
    if (records.some(record => {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      if (!target || target.closest(".ndc-row-action-panel,[" + triggerAttr + "]")) return false;
      return target === document.body || !!target.closest("table") ||
        (record.type === "attributes" && !!target.querySelector("table")) ||
        Array.from(record.addedNodes).some(node => node.nodeType === 1 &&
          (node.matches("table") || node.querySelector("table")));
    })) schedule();
  }).observe(document.body, {subtree:true, childList:true, attributes:true,
    attributeFilter:["hidden", "class", "style", "disabled", "aria-hidden", "aria-disabled"]});
  schedule();
})();
