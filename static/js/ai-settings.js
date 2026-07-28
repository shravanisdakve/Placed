/* /ai-settings — BYOK provider key management.
   Keys are stored ONLY in browser localStorage (window.PlacementIQ.ai). */
(function () {
  "use strict";

  const ai = window.PlacementIQ.ai;
  const root = document.querySelector("[data-ai-providers]");
  if (!root || !ai) return;

  const savedKeys = ai.keys();

  function statusEl(card) {
    return card.querySelector("[data-status]");
  }

  function setStatus(card, message, kind) {
    const el = statusEl(card);
    el.textContent = message;
    el.className = "provider__status";
    if (kind) el.classList.add("is-" + kind);
  }

  function refreshState(card, providerId) {
    const hasKey = Boolean(ai.keys()[providerId]);
    card.classList.toggle("is-configured", hasKey);
    const removeBtn = card.querySelector('[data-action="remove"]');
    if (removeBtn) removeBtn.hidden = !hasKey;
  }

  function buildCard(provider) {
    const card = document.createElement("section");
    card.className = "provider";
    card.dataset.provider = provider.id;
    card.innerHTML = `
      <div class="provider__head">
        <div>
          <strong class="provider__name">${provider.label}</strong>
          <span class="provider__model">${provider.model}</span>
        </div>
        <a class="provider__key-link" href="${provider.keyUrl}" target="_blank" rel="noopener noreferrer">
          Get a key ↗
        </a>
      </div>
      <div class="provider__row">
        <input class="provider__input" type="password" autocomplete="off"
               placeholder="Paste API key" aria-label="${provider.label} API key" />
        <button class="btn btn-primary btn-sm" data-action="save" type="button">Save</button>
        <button class="btn btn-outline btn-sm" data-action="test" type="button">Test</button>
        <button class="btn btn-outline btn-sm is-danger" data-action="remove" type="button" hidden>Remove</button>
      </div>
      <p class="provider__status" data-status role="status" aria-live="polite"></p>
    `;

    const input = card.querySelector(".provider__input");
    input.value = savedKeys[provider.id] || "";
    refreshState(card, provider.id);

    card.querySelector('[data-action="save"]').addEventListener("click", () => {
      const value = input.value.trim();
      if (!value) {
        setStatus(card, "Paste your API key first.", "error");
        return;
      }
      ai.saveKeys({ [provider.id]: value });
      refreshState(card, provider.id);
      setStatus(card, "Key saved on this device.", "ok");
    });

    card.querySelector('[data-action="test"]').addEventListener("click", () => {
      const value = input.value.trim();
      if (!value) {
        setStatus(card, "Save a key before testing.", "error");
        return;
      }
      ai.saveKeys({ [provider.id]: value });
      refreshState(card, provider.id);
      setStatus(card, "Testing connection…", "");
      ai.test(provider.id)
        .then((message) => setStatus(card, message, "ok"))
        .catch((err) => setStatus(card, err.message, "error"));
    });

    card.querySelector('[data-action="remove"]').addEventListener("click", () => {
      ai.removeKeys(provider.id);
      input.value = "";
      refreshState(card, provider.id);
      setStatus(card, "Key removed from this device.", "");
    });

    return card;
  }

  Object.values(ai.providers).forEach((provider) => root.appendChild(buildCard(provider)));
})();
