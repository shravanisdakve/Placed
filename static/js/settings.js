/* /settings — appearance, motion, and data controls. */
(function () {
  "use strict";

  const settings = window.PlacementIQ.settings;

  function setPressed(group, value) {
    group.querySelectorAll(".seg__btn").forEach((btn) => {
      const active = btn.dataset.value === value;
      btn.classList.toggle("is-selected", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  document.querySelectorAll("[data-choice]").forEach((group) => {
    const name = group.dataset.choice;
    setPressed(group, settings.get()[name] || "system");
    group.addEventListener("click", (e) => {
      const btn = e.target.closest(".seg__btn");
      if (!btn) return;
      settings.set({ [name]: btn.dataset.value });
      setPressed(group, btn.dataset.value);
    });
  });

  const countEl = document.querySelector("[data-data-count]");
  function refreshCount() {
    const n = window.PlacementIQ.history.count();
    countEl.textContent =
      n === 0
        ? "No saved predictions."
        : `${n} saved prediction${n === 1 ? "" : "s"} on this device.`;
  }

  document.querySelector("[data-export]").addEventListener("click", () => {
    const data = window.PlacementIQ.history.all();
    if (data.length === 0) {
      countEl.textContent = "Nothing to export yet — take the interview first.";
      return;
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "placementiq-history.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  });

  document.querySelector("[data-clear]").addEventListener("click", () => {
    const n = window.PlacementIQ.history.count();
    if (n === 0) return;
    if (confirm(`Delete all ${n} saved predictions? This cannot be undone.`)) {
      window.PlacementIQ.history.clear();
      refreshCount();
    }
  });

  refreshCount();
})();
