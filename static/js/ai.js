/* ==========================================================================
   AI Career Intelligence — Bring Your Own Key (BYOK) provider clients.
   Keys live ONLY in browser localStorage and are never sent to this server.
   Every provider call happens directly from the browser (the CSP allows the
   provider domains). Any text produced by these providers is LABELED as
   "AI Career Intelligence" in the UI — it is never a model prediction.
   ========================================================================== */
(function () {
  "use strict";

  const KEYS_STORE = "placementiq:ai-keys";

  function readKeys() {
    try {
      const raw = localStorage.getItem(KEYS_STORE);
      const obj = raw ? JSON.parse(raw) : {};
      return obj && typeof obj === "object" ? obj : {};
    } catch (_e) {
      return {};
    }
  }

  function writeKeys(patch) {
    const next = { ...readKeys(), ...patch };
    Object.keys(next).forEach((k) => {
      if (!next[k]) delete next[k];
    });
    try {
      localStorage.setItem(KEYS_STORE, JSON.stringify(next));
    } catch (_e) {
      /* storage unavailable — ignore */
    }
    return next;
  }

  async function parseError(res) {
    let message = "Request failed (" + res.status + ").";
    try {
      const body = await res.json();
      if (body.error) {
        message = body.error.message || body.error;
      } else if (body.message) {
        message = body.message;
      }
    } catch (_e) {
      /* keep default message */
    }
    return String(message).slice(0, 240);
  }

  /* ----- Provider definitions ----- */
  const PROVIDERS = {
    gemini: {
      id: "gemini",
      label: "Google Gemini",
      model: "gemini-2.0-flash",
      keyHint: "AIza…",
      keyUrl: "https://aistudio.google.com/app/apikey",
      async test(key) {
        const res = await fetch(
          "https://generativelanguage.googleapis.com/v1beta/models?key=" + encodeURIComponent(key)
        );
        if (!res.ok) throw new Error(await parseError(res));
        return "Connected to Google Gemini.";
      },
      async chat(key, { system, prompt }) {
        const res = await fetch(
          "https://generativelanguage.googleapis.com/v1beta/models/" +
            this.model +
            ":generateContent?key=" +
            encodeURIComponent(key),
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: system }] },
              contents: [{ role: "user", parts: [{ text: prompt }] }],
            }),
          }
        );
        if (!res.ok) throw new Error(await parseError(res));
        const data = await res.json();
        const parts = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "");
        return parts.join("").trim();
      },
    },

    openrouter: {
      id: "openrouter",
      label: "OpenRouter",
      model: "openai/gpt-4o-mini",
      keyHint: "sk-or-…",
      keyUrl: "https://openrouter.ai/keys",
      async test(key) {
        const res = await fetch("https://openrouter.ai/api/v1/auth/key", {
          headers: { Authorization: "Bearer " + key },
        });
        if (!res.ok) throw new Error(await parseError(res));
        return "Connected to OpenRouter.";
      },
      async chat(key, { system, prompt }) {
        const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + key,
          },
          body: JSON.stringify({
            model: this.model,
            messages: [
              { role: "system", content: system },
              { role: "user", content: prompt },
            ],
          }),
        });
        if (!res.ok) throw new Error(await parseError(res));
        const data = await res.json();
        return (data.choices?.[0]?.message?.content || "").trim();
      },
    },

    openai: {
      id: "openai",
      label: "OpenAI",
      model: "gpt-4o-mini",
      keyHint: "sk-…",
      keyUrl: "https://platform.openai.com/api-keys",
      async test(key) {
        const res = await fetch("https://api.openai.com/v1/models", {
          headers: { Authorization: "Bearer " + key },
        });
        if (!res.ok) throw new Error(await parseError(res));
        return "Connected to OpenAI.";
      },
      async chat(key, { system, prompt }) {
        const res = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + key,
          },
          body: JSON.stringify({
            model: this.model,
            messages: [
              { role: "system", content: system },
              { role: "user", content: prompt },
            ],
          }),
        });
        if (!res.ok) throw new Error(await parseError(res));
        const data = await res.json();
        return (data.choices?.[0]?.message?.content || "").trim();
      },
    },

    anthropic: {
      id: "anthropic",
      label: "Anthropic Claude",
      model: "claude-3-5-haiku-latest",
      keyHint: "sk-ant-…",
      keyUrl: "https://console.anthropic.com/settings/keys",
      async test(key) {
        const res = await fetch("https://api.anthropic.com/v1/models", {
          headers: {
            "x-api-key": key,
            "anthropic-version": "2023-06-01",
          },
        });
        if (!res.ok) throw new Error(await parseError(res));
        return "Connected to Anthropic Claude.";
      },
      async chat(key, { system, prompt }) {
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": key,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify({
            model: this.model,
            max_tokens: 1024,
            system,
            messages: [{ role: "user", content: prompt }],
          }),
        });
        if (!res.ok) throw new Error(await parseError(res));
        const data = await res.json();
        return (data.content || []).map((c) => c.text || "").join("").trim();
      },
    },
  };

  /* ----- Public API ----- */
  window.PlacementIQ = window.PlacementIQ || {};
  window.PlacementIQ.ai = {
    providers: PROVIDERS,
    keys: readKeys,
    saveKeys: writeKeys,
    removeKeys(providerId) {
      const next = { ...readKeys() };
      delete next[providerId];
      try {
        localStorage.setItem(KEYS_STORE, JSON.stringify(next));
      } catch (_e) {
        /* ignore */
      }
      return next;
    },
    configured() {
      const keys = readKeys();
      return Object.values(PROVIDERS).filter((p) => keys[p.id]);
    },
    active() {
      const keys = readKeys();
      return Object.values(PROVIDERS).find((p) => keys[p.id]) || null;
    },
    chatWith(providerId, { system, prompt }) {
      const keys = readKeys();
      const provider = PROVIDERS[providerId];
      const key = provider && keys[providerId];
      if (!provider || !key) {
        return Promise.reject(new Error("Add an AI provider key first (Settings → AI Keys)."));
      }
      return provider.chat(key, { system, prompt });
    },
    chat({ system, prompt }) {
      const active = this.active();
      if (!active) {
        return Promise.reject(new Error("Add an AI provider key first (Settings → AI Keys)."));
      }
      return active.chat(active.id, readKeys()[active.id], { system, prompt });
    },
    test(providerId) {
      const keys = readKeys();
      const provider = PROVIDERS[providerId];
      const key = provider && keys[providerId];
      if (!provider || !key) {
        return Promise.reject(new Error("Save an API key for this provider first."));
      }
      return provider.test(key);
    },
  };
})();
