/* ==========================================================================
   Layer 2 — AI Career Intelligence flow (runs inside /interview results).
   Triggered by the "Continue" button in interview.js, which dispatches a
   "placementiq:start-career" CustomEvent carrying the ML prediction result.

   Everything in this file is advisory career guidance — clearly separate from
   the Machine Learning Prediction rendered by interview.js.
   ========================================================================== */
(function () {
  "use strict";

  const ai = window.PlacementIQ.ai;
  const resultsRoot = document.querySelector("[data-results-root]");
  const counter = document.querySelector("[data-progress-counter]");
  const CIRC = 2 * Math.PI * 52;

  const ROLE_OPTIONS = [
    "Software Engineer",
    "Frontend Developer",
    "Backend Developer",
    "AI / ML Engineer",
    "Data Scientist",
    "Cybersecurity",
    "Cloud Engineer",
  ];
  const SUGGESTED_SKILLS = [
    "Python", "Java", "SQL", "JavaScript", "Git", "Machine Learning",
    "Web APIs / REST", "React", "Docker", "Data Structures & Algorithms",
    "System Design", "Cloud (AWS/Azure/GCP)", "Testing", "Linux",
  ];

  let mlData = null;
  let sections = [];
  let sectionIndex = 0;
  let phase = "welcome";
  const answers = {};
  const goals = { role: "", skills: [], dreamCompany: "", preferredLocation: "" };
  const profile = { resume: null, github: null, linkedin: null, mock: null };
  const GITHUB_TOKEN_KEY = "placementiq:github-token";

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[c]));
  }

  function postJSON(url, body) {
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(async (res) => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Request failed.");
      return data;
    });
  }

  const LI_KEYWORDS = [
    "engineer", "developer", "design", "build", "develop", "python", "java", "javascript",
    "react", "machine learning", "data", "cloud", "sql", "led", "team", "api", "product",
  ];
  const LI_VERBS = ["built", "led", "shipped", "launched", "designed", "developed", "improved", "reduced", "increased", "created", "implemented"];

  function ringHTML(score, label) {
    const pct = Math.max(0, Math.min(100, score));
    return `
      <div class="ring" style="--pct:${pct}">
        <svg class="ring__gauge" viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="52" class="ring__track"/>
          <circle cx="60" cy="60" r="52" class="ring__bar"/>
        </svg>
        <div class="ring__text"><strong>${score}</strong><span>${escapeHtml(label)}</span></div>
      </div>`;
  }

  function setCounter(text) {
    if (counter) counter.textContent = text;
  }

  function render(html) {
    resultsRoot.innerHTML = html;
    resultsRoot.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /* ----- Question rendering ----- */
  function questionCardHTML(q, i) {
    return `
      <div class="q-card" role="group" aria-labelledby="q-${escapeHtml(q.id)}">
        <div class="q-card__head">
          <span class="q-card__index" aria-hidden="true">${i + 1}</span>
          <div class="q-card__head-text">
            <p class="q-card__prompt" id="q-${escapeHtml(q.id)}">${escapeHtml(q.prompt)}</p>
            <span class="q-card__meta">${q.type === "multiselect" ? "Select all that apply" : "Pick one"}</span>
          </div>
        </div>
        <div class="${q.type === "multiselect" ? "options options--multi" : "options"}" data-${q.type === "multiselect" ? "multi" : "choice"}="${q.id}">
          ${q.options
            .map((o) =>
              q.type === "multiselect"
                ? `<button type="button" class="option option--chip" role="checkbox" aria-checked="false" data-opt="${escapeHtml(o)}">
                     <span class="option__label">${escapeHtml(o)}</span>
                   </button>`
                : `<button type="button" class="option option--card" role="radio" aria-checked="false" data-value="${o.value}">
                     <span class="option__check" aria-hidden="true"></span>
                     <span class="option__label">${escapeHtml(o.label)}</span>
                   </button>`
            )
            .join("")}
        </div>
      </div>`;
  }

  function sectionAnswered(section) {
    return section.questions.every((q) => {
      const val = answers[q.id];
      if (q.type === "multiselect") return Array.isArray(val) && val.length > 0;
      return val !== undefined;
    });
  }

  /* ----- Screens ----- */
  function renderWelcome() {
    phase = "welcome";
    setCounter("AI Career Intelligence");
    const total = sections.reduce((n, s) => n + s.questions.length, 0);
    render(`
      <div class="ci">
        <div class="ci__head">
          <span class="badge">Layer 2 · AI Career Intelligence · optional</span>
          <h2 class="ci__title">Research-backed career plan</h2>
          <p class="ci__text">
            About ${total} short questions across ${sections.length} areas. You'll get a
            career readiness score, strengths and weaknesses, a 30/60/90-day roadmap,
            and skill-gap guidance — separate from the machine-learning prediction above.
          </p>
          <p class="ci__text ci__text--muted">
            Self-reported signals only — they are never fed into the prediction model.
          </p>
        </div>
        <div class="ci__actions">
          <button class="btn btn-ghost" data-ci-back type="button">← Back to prediction</button>
          <button class="btn btn-primary" data-ci-start type="button">Begin →</button>
        </div>
      </div>`);
    resultsRoot.querySelector("[data-ci-back]").addEventListener("click", backToPrediction);
    resultsRoot.querySelector("[data-ci-start]").addEventListener("click", () => showSection(0));
  }

  function showSection(idx) {
    sectionIndex = idx;
    phase = "section";
    const section = sections[idx];
    setCounter(`Career section ${idx + 1} of ${sections.length}`);

    const questionHTML = section.questions.map((q, i) => questionCardHTML(q, i)).join("");
    const answered = sectionAnswered(section);

    render(`
      <div class="ci">
        <div class="ci__head">
          <span class="badge">Section ${idx + 1} of ${sections.length}</span>
          <h2 class="ci__title">${escapeHtml(section.label)}</h2>
          <p class="ci__text">${escapeHtml(section.why)}</p>
        </div>
        <div class="ci__questions">${questionHTML}</div>
        <div class="ci__actions">
          <button class="btn btn-ghost" data-ci-back type="button">← Back</button>
          <button class="btn btn-primary" data-ci-next type="button" ${answered ? "" : "disabled"}>${idx === sections.length - 1 ? "Career goals →" : "Continue →"}</button>
        </div>
      </div>`);

    wireSection(section);
  }

  function wireSection(section) {
    const backBtn = resultsRoot.querySelector("[data-ci-back]");
    const nextBtn = resultsRoot.querySelector("[data-ci-next]");
    backBtn.addEventListener("click", () => (sectionIndex === 0 ? renderWelcome() : showSection(sectionIndex - 1)));

    const container = resultsRoot.querySelector(".ci__questions");

    container.addEventListener("click", (e) => {
      const option = e.target.closest(".option");
      if (!option) return;

      const choiceGroup = option.closest("[data-choice]");
      const multiGroup = option.closest("[data-multi]");

      if (choiceGroup) {
        const qid = choiceGroup.dataset.choice;
        choiceGroup.querySelectorAll(".option").forEach((el) => {
          const active = el === option;
          el.classList.toggle("is-selected", active);
          el.setAttribute("aria-checked", active ? "true" : "false");
        });
        answers[qid] = Number(option.dataset.value);
      } else if (multiGroup) {
        const qid = multiGroup.dataset.multi;
        const opt = option.dataset.opt;
        const selected = Array.isArray(answers[qid]) ? answers[qid] : [];
        const idx = selected.indexOf(opt);
        if (idx === -1) {
          selected.push(opt);
          option.classList.add("is-selected");
          option.setAttribute("aria-checked", "true");
        } else {
          selected.splice(idx, 1);
          option.classList.remove("is-selected");
          option.setAttribute("aria-checked", "false");
        }
        answers[qid] = selected;
      }
      nextBtn.disabled = !sectionAnswered(section);
    });

    container.addEventListener("keydown", (e) => {
      const group = e.target.closest(".options");
      if (!group || (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
      const opts = Array.from(group.querySelectorAll(".option"));
      const idx = opts.indexOf(document.activeElement);
      if (idx === -1) return;
      e.preventDefault();
      let next;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") next = opts[(idx + 1) % opts.length];
      else next = opts[(idx - 1 + opts.length) % opts.length];
      next.focus();
      next.click();
    });

    nextBtn.addEventListener("click", () => {
      if (nextBtn.disabled) return;
      if (sectionIndex === sections.length - 1) renderGoals();
      else showSection(sectionIndex + 1);
    });
  }

  /* ----- Goals screen ----- */
  function renderGoals() {
    phase = "goals";
    setCounter("Career goals");

    const skillChips = goals.skills
      .map((s) => `<span class="chip chip--removable" data-skill="${escapeHtml(s)}">${escapeHtml(s)} <button type="button" data-skill-remove="${escapeHtml(s)}" aria-label="Remove ${escapeHtml(s)}">×</button></span>`)
      .join("");

    render(`
      <div class="ci">
        <div class="ci__head">
          <span class="badge">Almost done</span>
          <h2 class="ci__title">Tell us about your target</h2>
          <p class="ci__text">This powers your skill-gap analysis and company guidance.</p>
        </div>
        <div class="form">
          <div class="form__row">
            <label class="form__label" for="ci-role">Target role</label>
            <select id="ci-role" class="form__input form__select" data-ci-role>
              ${ROLE_OPTIONS.map((r) => `<option value="${r}" ${goals.role === r ? "selected" : ""}>${r}</option>`).join("")}
            </select>
          </div>
          <div class="form__row">
            <label class="form__label" for="ci-skill">Skills you can use without help</label>
            <div class="skill-add">
              <input id="ci-skill" class="form__input" type="text" list="ci-skill-list" placeholder="Type a skill and press Add" data-ci-skill />
              <datalist id="ci-skill-list">
                ${SUGGESTED_SKILLS.map((s) => `<option value="${s}"></option>`).join("")}
              </datalist>
              <button class="btn btn-outline" type="button" data-ci-skill-add>Add</button>
            </div>
            <div class="chips" data-ci-skills>${skillChips}</div>
          </div>
          <div class="form__row">
            <label class="form__label" for="ci-company">Dream company <span class="form__muted">(optional)</span></label>
            <input id="ci-company" class="form__input" type="text" placeholder="e.g. Google" data-ci-company value="${escapeHtml(goals.dreamCompany)}" />
          </div>
          <div class="form__row">
            <label class="form__label" for="ci-location">Preferred location <span class="form__muted">(optional)</span></label>
            <input id="ci-location" class="form__input" type="text" placeholder="e.g. Pune" data-ci-location value="${escapeHtml(goals.preferredLocation)}" />
          </div>
        </div>
        <div class="ci__actions">
          <button class="btn btn-ghost" data-ci-back type="button">← Back</button>
          <button class="btn btn-primary" data-ci-generate type="button">Continue →</button>
        </div>
      </div>`);

    const roleInput = resultsRoot.querySelector("[data-ci-role]");
    const skillInput = resultsRoot.querySelector("[data-ci-skill]");
    const companyInput = resultsRoot.querySelector("[data-ci-company]");
    const locationInput = resultsRoot.querySelector("[data-ci-location]");

    roleInput.addEventListener("change", () => (goals.role = roleInput.value));
    companyInput.addEventListener("input", () => (goals.dreamCompany = companyInput.value));
    locationInput.addEventListener("input", () => (goals.preferredLocation = locationInput.value));

    resultsRoot.querySelector("[data-ci-back]").addEventListener("click", () => showSection(sections.length - 1));
    resultsRoot.querySelector("[data-ci-skill-add]").addEventListener("click", addSkill);
    skillInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addSkill();
      }
    });
    resultsRoot.querySelector("[data-ci-skills]").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-skill-remove]");
      if (btn) {
        goals.skills = goals.skills.filter((s) => s !== btn.dataset.skillRemove);
        renderGoals();
      }
    });
    resultsRoot.querySelector("[data-ci-generate]").addEventListener("click", () => {
      goals.role = roleInput.value;
      renderTools();
    });
  }

  function addSkill() {
    const skillInput = resultsRoot.querySelector("[data-ci-skill]");
    const value = skillInput.value.trim();
    if (value && goals.skills.indexOf(value) === -1) {
      goals.skills.push(value);
      goals.skills = goals.skills.slice(0, 30);
    }
    skillInput.value = "";
    renderGoals();
  }

  /* ----- Profile tools (optional) ----- */
  function renderTools() {
    phase = "tools";
    setCounter("Sharpen your profile");

    const saved = (key) =>
      profile[key]
        ? `<p class="tool__saved">Saved — <strong>${profile[key].score}</strong>/100 will appear in your final dashboard.</p>`
        : "";

    render(`
      <div class="ci tools">
        <div class="ci__head">
          <span class="badge">Optional · sharpen your profile</span>
          <h2 class="ci__title">Review your profile</h2>
          <p class="ci__text">Upload a resume or run any check below — each real score feeds your final dashboard. Every step is optional; skip what you don't have.</p>
        </div>

        <div class="tabs" role="tablist" aria-label="Profile tools">
          <button type="button" class="tabs__btn is-active" role="tab" aria-selected="true" data-tool-tab="resume">Resume</button>
          <button type="button" class="tabs__btn" role="tab" aria-selected="false" data-tool-tab="github">GitHub</button>
          <button type="button" class="tabs__btn" role="tab" aria-selected="false" data-tool-tab="linkedin">LinkedIn</button>
          <button type="button" class="tabs__btn" role="tab" aria-selected="false" data-tool-tab="mock">Mock Interview</button>
        </div>

        <div class="tool" data-tool-panel="resume">
          ${saved("resume")}
          <p class="tool__muted">PDF resumes only, up to 1 MB.</p>
          <div class="tool__row">
            <input class="form__input" type="file" accept="application/pdf" data-resume-file />
            <button class="btn btn-primary" type="button" data-resume-analyze>Analyze resume</button>
          </div>
          <p class="tool__status" data-resume-status aria-live="polite"></p>
          <div class="tool__results" data-resume-results hidden></div>
        </div>

        <div class="tool" data-tool-panel="github" hidden>
          ${saved("github")}
          <div class="tool__row">
            <input class="form__input" type="text" placeholder="GitHub username" data-github-user />
            <button class="btn btn-primary" type="button" data-github-run>Analyze</button>
          </div>
          <label class="tool__muted"><input type="checkbox" data-github-token-box /> Use a personal access token (optional — stays in this browser)</label>
          <input class="form__input" type="password" placeholder="ghp_… (optional)" data-github-token hidden />
          <p class="tool__status" data-github-status aria-live="polite"></p>
          <div class="tool__results" data-github-results hidden></div>
        </div>

        <div class="tool" data-tool-panel="linkedin" hidden>
          ${saved("linkedin")}
          <p class="tool__muted">Paste your LinkedIn About, summary, and experience.</p>
          <textarea class="form__input tool__textarea" rows="6" data-linkedin-text placeholder="Paste your LinkedIn profile text here…"></textarea>
          <div class="tool__row">
            <button class="btn btn-primary" type="button" data-linkedin-run>Review</button>
          </div>
          <p class="tool__status" data-linkedin-status aria-live="polite"></p>
          <div class="tool__results" data-linkedin-results hidden></div>
        </div>

        <div class="tool" data-tool-panel="mock" hidden>
          ${saved("mock")}
          <div class="tool__row">
            <select class="form__input form__select" data-mock-role>
              ${ROLE_OPTIONS.map((r) => `<option value="${r}">${r}</option>`).join("")}
            </select>
            <button class="btn btn-primary" type="button" data-mock-start>Start mock</button>
          </div>
          <p class="tool__status" data-mock-status aria-live="polite"></p>
          <div class="tool__quiz" data-mock-quiz hidden></div>
          <div class="tool__results" data-mock-results hidden></div>
        </div>

        <div class="ci__actions">
          <button class="btn btn-ghost" data-ci-back type="button">← Back</button>
          <button class="btn btn-ghost" data-ci-skip type="button">Skip — show my results</button>
          <button class="btn btn-primary" data-ci-finish type="button">See my final results →</button>
        </div>
      </div>`);

    wireTools();
  }

  function wireTools() {
    const tabs = resultsRoot.querySelectorAll("[data-tool-tab]");
    tabs.forEach((tab) =>
      tab.addEventListener("click", () => {
        tabs.forEach((t) => {
          t.classList.toggle("is-active", t === tab);
          t.setAttribute("aria-selected", t === tab ? "true" : "false");
        });
        resultsRoot.querySelectorAll("[data-tool-panel]").forEach((p) => {
          p.hidden = p.dataset.toolPanel !== tab.dataset.toolTab;
        });
      })
    );

    resultsRoot.querySelector("[data-ci-back]").addEventListener("click", renderGoals);
    resultsRoot.querySelector("[data-ci-finish]").addEventListener("click", generate);
    resultsRoot.querySelector("[data-ci-skip]").addEventListener("click", generate);

    wireResumeTool();
    wireGithubTool();
    wireLinkedinTool();
    wireMockTool();
  }

  function toolStatus(sel) {
    const el = resultsRoot.querySelector(sel);
    return {
      set(msg, kind) {
        el.textContent = msg;
        el.classList.toggle("is-error", kind === "error");
      },
      clear() {
        el.textContent = "";
        el.classList.remove("is-error");
      },
    };
  }

  function skeletonHTML() {
    return `
      <div class="tool__scores">
        <div class="card card--score">
          <span class="card__label">Working…</span>
          <div class="skeleton skeleton--ring" aria-hidden="true"></div>
          <div class="skeleton skeleton--label" aria-hidden="true"></div>
        </div>
        <div class="card card--wide">
          <span class="card__label">Checking…</span>
          <div class="skeleton skeleton--line" aria-hidden="true"></div>
          <div class="skeleton skeleton--line" aria-hidden="true"></div>
          <div class="skeleton skeleton--line" aria-hidden="true"></div>
        </div>
      </div>`;
  }

  /* ----- Resume tool ----- */
  function wireResumeTool() {
    const file = resultsRoot.querySelector("[data-resume-file]");
    const run = resultsRoot.querySelector("[data-resume-analyze]");
    const status = toolStatus("[data-resume-status]");
    const out = resultsRoot.querySelector("[data-resume-results]");
    let bytes = null;

    file.addEventListener("change", () => {
      const f = file.files[0];
      if (!f) return;
      if (!/\.pdf$/i.test(f.name)) {
        status.set("Please choose a PDF file.", "error");
        return;
      }
      if (f.size > 1024 * 1024) {
        status.set("Resume is too large — keep it under 1 MB.", "error");
        return;
      }
      bytes = f;
      status.set(f.name + " — ready.");
    });

    run.addEventListener("click", () => {
      if (!bytes) {
        status.set("Choose a PDF first.", "error");
        return;
      }
      status.set("Analyzing resume…");
      out.hidden = false;
      out.innerHTML = skeletonHTML();
      const form = new FormData();
      form.append("resume", bytes);
      fetch("/api/resume/analyze", { method: "POST", body: form })
        .then(async (res) => {
          const d = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(d.error || "Analysis failed.");
          return d;
        })
        .then((d) => {
          status.clear();
          profile.resume = { score: d.resume_score, label: "Resume" };
          out.hidden = false;
          renderResumeTool(d);
        })
        .catch((err) => status.set(err.message, "error"));
    });
  }

  function renderResumeTool(r) {
    const chips = (items, cls) =>
      items.length
        ? `<div class="chips">${items.map((i) => `<span class="chip ${cls || ""}">${escapeHtml(i)}</span>`).join("")}</div>`
        : `<p class="none">None detected.</p>`;

    const checks = (r.ats_checks || [])
      .map((c) => `<li class="${c[1] ? "is-pass" : "is-fail"}"><span class="check-mark" aria-hidden="true">${c[1] ? "✓" : "✕"}</span><span>${escapeHtml(c[0])}</span></li>`)
      .join("");

    const sections = Object.entries(r.sections || {})
      .filter(([, p]) => p)
      .map(([k]) => k.charAt(0).toUpperCase() + k.slice(1));

    const out = resultsRoot.querySelector("[data-resume-results]");
    out.innerHTML = `
      <div class="tool__scores">
        <div class="card card--score">
          <span class="card__label">Resume score</span>
          ${ringHTML(r.resume_score, "out of 100")}
          <p class="card__note">${r.word_count} words · ${r.skills.length} skills found</p>
        </div>
        <div class="card card--score">
          <span class="card__label">ATS score</span>
          <div class="big-score">${r.ats_score}<span>/100</span></div>
          <ul class="checks">${checks}</ul>
        </div>
      </div>

      <div class="card card--wide">
        <span class="card__label">Suggestions</span>
        <ul class="recs">
          ${(r.suggestions || []).map((s) => `<li class="rec"><span class="rec__dot"></span><p>${escapeHtml(s)}</p></li>`).join("") || `<p class="none">Looking good — no obvious flags.</p>`}
        </ul>
        ${r.missing_sections.length ? `<p class="card__note warn">Missing sections: ${escapeHtml(r.missing_sections.join(", "))}</p>` : ""}
      </div>

      <div class="card card--wide">
        <div class="tool__cols">
          <div>
            <span class="card__label">Sections detected</span>
            ${chips(sections)}
          </div>
          <div>
            <span class="card__label">Technical skills</span>
            ${chips(r.skills)}
            ${r.keyword_suggestions.length ? `<p class="card__note">Add keywords recruiters search for: <span class="keyword-tags">${r.keyword_suggestions.map((k) => escapeHtml(k)).join(", ")}</span></p>` : ""}
          </div>
        </div>
      </div>

      ${r.weak_bullets.length ? `<div class="card card--wide"><span class="card__label">Weak bullets — rewrite these</span><ul class="bullets is-warn">${r.weak_bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul></div>` : ""}

      <p class="tool__saved">Saved — will appear in your final dashboard.</p>
    `;
  }

  /* ----- GitHub tool ----- */
  function wireGithubTool() {
    const user = resultsRoot.querySelector("[data-github-user]");
    const tokenBox = resultsRoot.querySelector("[data-github-token-box]");
    const token = resultsRoot.querySelector("[data-github-token]");
    const run = resultsRoot.querySelector("[data-github-run]");
    const status = toolStatus("[data-github-status]");
    const out = resultsRoot.querySelector("[data-github-results]");

    let saved = "";
    try {
      saved = localStorage.getItem(GITHUB_TOKEN_KEY) || "";
    } catch (_e) {}
    if (saved) token.value = saved;

    tokenBox.addEventListener("change", () => {
      token.hidden = !tokenBox.checked;
      if (tokenBox.checked) token.focus();
    });

    run.addEventListener("click", () => {
      const username = user.value.trim();
      if (!username) {
        status.set("Enter a GitHub username.", "error");
        return;
      }
      const t = token.value.trim();
      try {
        if (t) localStorage.setItem(GITHUB_TOKEN_KEY, t);
        else localStorage.removeItem(GITHUB_TOKEN_KEY);
      } catch (_e) {}
      const headers = t ? { Authorization: "Bearer " + t } : {};
      status.set("Fetching " + username + "…");
      out.hidden = false;
      out.innerHTML = skeletonHTML();
      const gh = (path) =>
        fetch("https://api.github.com" + path, { headers: { Accept: "application/vnd.github+json", ...headers } });
      Promise.all([gh("/users/" + encodeURIComponent(username)), gh("/users/" + encodeURIComponent(username) + "/repos?per_page=100&sort=updated")])
        .then(async ([ru, rr]) => {
          if (!ru.ok) throw new Error(ru.status === 404 ? "GitHub user not found." : "GitHub request failed — check the token or rate limit.");
          const userData = await ru.json();
          const repos = rr.ok ? await rr.json() : [];
          renderGithubTool(username, userData, repos);
          status.clear();
        })
        .catch((err) => status.set(err.message, "error"));
    });
  }

  function renderGithubTool(username, user, repos) {
    const sorted = (repos || []).sort((a, b) => (b.stargazers_count || 0) - (a.stargazers_count || 0));
    const stars = sorted.reduce((s, r) => s + (r.stargazers_count || 0), 0);
    const langs = new Set(sorted.slice(0, 30).map((r) => r.language).filter(Boolean));
    const lastPush = new Date((sorted[0] && sorted[0].pushed_at) || user.updated_at || Date.now());
    const recent = (Date.now() - lastPush.getTime()) / 86400000 < 90;

    let score = 20;
    const flags = [];
    if (user.name || user.bio) { score += 10; flags.push(["Name / bio present", true]); } else flags.push(["Add a name and bio", false]);
    if ((user.public_repos || 0) >= 5) { score += 15; flags.push(["5+ public repositories", true]); } else flags.push(["Aim for 5+ public repositories", false]);
    if (stars >= 10) { score += 15; flags.push(["10+ total stars", true]); } else flags.push(["Stars build trust — improve your top repos", false]);
    if (langs.size >= 3) { score += 15; flags.push(["3+ programming languages", true]); } else flags.push(["Show range with 3+ languages", false]);
    if (recent) { score += 15; flags.push(["Active in the last 90 days", true]); } else flags.push(["Recent activity signals momentum", false]);
    score = Math.min(100, score);
    profile.github = { score, label: "GitHub" };

    const out = resultsRoot.querySelector("[data-github-results]");
    out.hidden = false;
    out.innerHTML = `
      <div class="tool__scores">
        <div class="card card--score">
          <span class="card__label">GitHub profile strength</span>
          ${ringHTML(score, "out of 100")}
          <p class="card__note">${user.public_repos || 0} repos · ${stars} stars · ${langs.size} languages</p>
        </div>
        <div class="card card--wide">
          <span class="card__label">Signals</span>
          <ul class="checks">${flags.map(([f, ok]) => `<li class="${ok ? "is-pass" : "is-fail"}"><span class="check-mark">${ok ? "✓" : "✕"}</span><span>${escapeHtml(f)}</span></li>`).join("")}</ul>
        </div>
      </div>
      <div class="card card--wide">
        <span class="card__label">Top repositories</span>
        <ul class="repos">
          ${sorted.slice(0, 4).map((r) => `<li><a href="${escapeHtml(r.html_url)}" target="_blank" rel="noopener noreferrer"><strong>${escapeHtml(r.name)}</strong></a> <span>★ ${r.stargazers_count || 0}</span> ${r.language ? `<span class="chip">${escapeHtml(r.language)}</span>` : ""}<p>${escapeHtml(r.description || "No description")}</p></li>`).join("")}
        </ul>
      </div>
      <p class="tool__saved">Saved — will appear in your final dashboard.</p>
    `;
  }

  /* ----- LinkedIn tool ----- */
  function wireLinkedinTool() {
    const text = resultsRoot.querySelector("[data-linkedin-text]");
    const run = resultsRoot.querySelector("[data-linkedin-run]");
    const status = toolStatus("[data-linkedin-status]");
    const out = resultsRoot.querySelector("[data-linkedin-results]");

    run.addEventListener("click", () => {
      const value = text.value;
      if (value.trim().length < 30) {
        status.set("Paste at least a short profile summary.", "error");
        return;
      }
      renderLinkedinTool(value);
      status.clear();
    });
  }

  function renderLinkedinTool(text) {
    const lower = text.toLowerCase();
    const wordCount = text.split(/\s+/).filter(Boolean).length;
    const hasContact = /[\w.+-]+@[\w-]+\.[\w.]{2,}/.test(text) || /linkedin\.com\/(in|company)/i.test(text);
    const keywordHits = LI_KEYWORDS.filter((k) => lower.includes(k)).length;
    const verbHits = LI_VERBS.filter((v) => lower.includes(v)).length;
    const hasNumbers = /\d+[%x+]/i.test(text) || /₹|\$|Rs\.?|\b\d{2,}\b/.test(text);
    const emojiCount = (text.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu) || []).length;

    let score = 20;
    const checks = [];
    if (wordCount >= 150) { score += 20; checks.push(["Detailed About (150+ words)", true]); }
    else if (wordCount >= 60) { score += 12; checks.push(["Decent About length (60–150 words)", true]); }
    else checks.push(["About is thin — expand to 150+ words", false]);
    if (keywordHits >= 4) { score += 20; checks.push(["Uses role/industry keywords (" + keywordHits + ")", true]); }
    else checks.push(["Add role keywords recruiters search for (aim for 4+)", false]);
    if (verbHits >= 3) { score += 15; checks.push(["Action verbs used in your writing", true]); }
    else checks.push(["Write with action verbs (built, led, shipped…)", false]);
    if (hasNumbers) { score += 15; checks.push(["Includes numbers / outcomes", true]); }
    else checks.push(["Quantify outcomes — numbers stand out in a scan", false]);
    if (hasContact) { score += 10; checks.push(["Contact or profile URL present", true]); }
    else checks.push(["Add a LinkedIn URL or email", false]);
    if (emojiCount <= 3) { score += 10; checks.push(["Keeps emojis in check", true]); }
    else checks.push(["Too many emojis — keep it professional", false]);
    score = Math.min(100, score);
    profile.linkedin = { score, label: "LinkedIn" };

    const out = resultsRoot.querySelector("[data-linkedin-results]");
    out.hidden = false;
    out.innerHTML = `
      <div class="tool__scores">
        <div class="card card--score">
          <span class="card__label">LinkedIn review</span>
          ${ringHTML(score, "out of 100")}
          <p class="card__note">${wordCount} words pasted</p>
        </div>
        <div class="card card--wide">
          <span class="card__label">Checks</span>
          <ul class="checks">${checks.map(([c, ok]) => `<li class="${ok ? "is-pass" : "is-fail"}"><span class="check-mark">${ok ? "✓" : "✕"}</span><span>${escapeHtml(c)}</span></li>`).join("")}</ul>
        </div>
      </div>
      <p class="tool__saved">Saved — will appear in your final dashboard.</p>
    `;
  }

  /* ----- Mock interview tool ----- */
  function wireMockTool() {
    const role = resultsRoot.querySelector("[data-mock-role]");
    const start = resultsRoot.querySelector("[data-mock-start]");
    const status = toolStatus("[data-mock-status]");
    const quiz = resultsRoot.querySelector("[data-mock-quiz]");
    const out = resultsRoot.querySelector("[data-mock-results]");

    start.addEventListener("click", () => {
      status.set("Loading questions…");
      out.hidden = true;
      quiz.hidden = false;
      quiz.innerHTML = skeletonHTML();
      postJSON("/api/mock/questions", { role: role.value })
        .then((data) => {
          const questions = data.questions || [];
          status.clear();
          quiz.hidden = false;
          quiz.innerHTML = `
            <div class="mock">
              ${questions.map((q, i) => `
                <div class="mock__q">
                  <div class="mock__q-head">
                    <span class="mock__q-tag ${q.type}">${escapeHtml(q.type)}</span>
                    <span class="mock__q-num">Question ${i + 1} / ${questions.length}</span>
                  </div>
                  <p class="mock__q-text">${escapeHtml(q.question)}</p>
                  <textarea class="form__input" rows="3" data-question="${escapeHtml(q.question)}" data-answer-type="${escapeHtml(q.type)}" placeholder="Type your answer…"></textarea>
                </div>`).join("")}
              <button class="btn btn-primary" type="button" data-mock-evaluate>Evaluate my answers</button>
            </div>`;
          resultsRoot.querySelector("[data-mock-evaluate]").addEventListener("click", () => {
            const answers = Array.from(quiz.querySelectorAll("textarea[data-question]")).map((t) => ({
              question: t.dataset.question,
              answer: t.value.trim(),
              type: t.dataset.answerType,
            }));
            if (answers.some((a) => !a.answer)) {
              status.set("Answer every question first.", "error");
              return;
            }
            status.set("Scoring your answers…");
            out.hidden = false;
            out.innerHTML = skeletonHTML();
            postJSON("/api/mock/evaluate", { role: role.value, answers })
              .then((d) => {
                status.clear();
                quiz.hidden = true;
                out.hidden = false;
                renderMockTool(d);
              })
              .catch((err) => status.set(err.message, "error"));
          });
        })
        .catch((err) => status.set(err.message, "error"));
    });
  }

  function renderMockTool(r) {
    const subRows = Object.entries(r.subscores || {})
      .map(([k, v]) => `<div class="imp__row"><div class="imp__head"><span>${escapeHtml(k.replace(/_/g, " "))}</span><span class="imp__pct">${v}</span></div><div class="imp__bar"><i style="width:${v}%"></i></div></div>`)
      .join("");
    profile.mock = { score: r.score, label: "Interview" };

    const out = resultsRoot.querySelector("[data-mock-results]");
    out.innerHTML = `
      <div class="tool__scores">
        <div class="card card--score">
          <span class="card__label">Interview score</span>
          ${ringHTML(r.score, "out of 100")}
          <p class="card__note">${escapeHtml(r.role)}</p>
        </div>
        <div class="card card--wide">
          <span class="card__label">Where you landed</span>
          <div class="imp">${subRows}</div>
        </div>
      </div>
      <p class="tool__saved">Saved — will appear in your final dashboard.</p>
    `;
  }

  /* ----- Generate + loading ----- */
  function generate() {
    phase = "loading";
    setCounter("Analyzing");
    render(`
      <div class="screen__inner screen__inner--center">
        <div class="analysis">
          <div class="analysis__spinner" aria-hidden="true">
            <svg viewBox="0 0 48 48" fill="none"><path d="M24 4a20 20 0 1 0 20 20" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg>
          </div>
          <ul class="analysis__list" aria-label="Analysis steps">
            <li><span class="analysis__check" aria-hidden="true">✓</span><span>Scoring your career signals…</span></li>
            <li><span class="analysis__check" aria-hidden="true">✓</span><span>Mapping strengths and gaps…</span></li>
            <li><span class="analysis__check" aria-hidden="true">✓</span><span>Building your roadmap…</span></li>
          </ul>
          <p class="analysis__status">Building your career plan…</p>
        </div>
      </div>`);

    const list = resultsRoot.querySelectorAll(".analysis__list li");
    list.forEach((li, i) => setTimeout(() => li.classList.add("is-done"), 350 + i * 500));

    const payload = {
      answers,
      internships: mlData.inputs.internships,
      role: goals.role || null,
      skills: goals.skills,
      dream_company: goals.dreamCompany || null,
      target_role: goals.role || null,
      preferred_location: goals.preferredLocation || null,
    };

    const started = Date.now();
    fetch("/api/career/readiness", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Could not compute your career plan.");
        return data;
      })
      .then((data) => {
        const elapsed = Date.now() - started;
        setTimeout(() => renderResults(data), Math.max(0, 1800 - elapsed));
      })
      .catch((err) => {
        setCounter("Your results");
        render(`
          <div class="ci">
            <div class="ci__head">
              <h2 class="ci__title">Something went wrong</h2>
              <p class="ci__text is-error">${escapeHtml(err.message)}</p>
            </div>
            <div class="ci__actions">
              <button class="btn btn-outline" data-ci-back type="button">← Back to prediction</button>
              <button class="btn btn-primary" data-ci-retry type="button">Try again</button>
            </div>
          </div>`);
        resultsRoot.querySelector("[data-ci-back]").addEventListener("click", backToPrediction);
        resultsRoot.querySelector("[data-ci-retry]").addEventListener("click", generate);
      });
  }

  /* ----- Results ----- */
  function renderResults(d) {
    phase = "results";
    setCounter("Your complete picture");
    const r = d.readiness || { score: 0, tier: "Low", subscores: {} };
    const traitLabels = d.trait_labels || {};
    const tierCls = (r.tier || "low").toLowerCase();

    const subRows = Object.entries(r.subscores || {})
      .map(
        ([trait, score]) => `
        <div class="imp__row">
          <div class="imp__head"><span>${escapeHtml(traitLabels[trait] || trait)}</span><span class="imp__pct">${score}</span></div>
          <div class="imp__bar"><i style="width:${score}%"></i></div>
        </div>`
      )
      .join("");

    const sw = d.strengths_weaknesses || { strengths: [], weaknesses: [] };
    const swBlocks = `
      <div class="sw">
        ${sw.strengths.length ? `<div class="sw__col"><span class="sw__label is-pos">Strengths</span><ul class="ai-box__list">${sw.strengths.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ul></div>` : ""}
        ${sw.weaknesses.length ? `<div class="sw__col"><span class="sw__label is-neg">Weaknesses to work on</span><ul class="ai-box__list is-neg">${sw.weaknesses.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ul></div>` : ""}
      </div>`;

    const roadmap = d.roadmap || {};
    const roadmapHTML = Object.entries(roadmap)
      .map(
        ([trait, horizons]) => `
        <article class="card">
          <span class="card__label">${escapeHtml(trait)}</span>
          <div class="roadmap">
            ${[30, 60, 90]
              .map(
                (h) => `
                <div class="roadmap__col">
                  <span class="roadmap__day">${h} days</span>
                  <ul>${(horizons[h] || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
                </div>`
              )
              .join("")}
          </div>
        </article>`
      )
      .join("");

    const gap = d.skill_gap;
    const gapHTML = gap
      ? `
        <article class="card">
          <span class="card__label">Skill gap — ${escapeHtml(gap.role)}</span>
          ${gap.have.length ? `<p class="card__note">Have: <span class="chip chip--ok">${gap.have.map((h) => escapeHtml(h)).join("</span><span class='chip chip--ok'>")}</span></p>` : ""}
          <p class="card__note ${gap.missing.length ? "warn" : ""}">Missing: ${gap.missing.length ? gap.missing.map((m) => escapeHtml(m)).join(", ") : "none — strong match."}</p>
          ${gap.missing.length ? `
            <div class="roadmap__col roadmap__col--wide">
              <span class="roadmap__day">How to close the gap</span>
              <ul>${gap.missing.map((m) => `<li><strong>${escapeHtml(m)}</strong> — ${escapeHtml(gap.resources[m] || "Official docs + structured practice")}</li>`).join("")}</ul>
            </div>` : ""}
        </article>`
      : "";

    const company = d.company_guidance || [];
    const companyHTML = company.length
      ? `
        <article class="card">
          <span class="card__label">Company guidance</span>
          <p class="card__note">Preparation only — we never claim a probability for a specific company.</p>
          <ul class="ai-box__list">${company.map((tip) => `<li>${escapeHtml(tip)}</li>`).join("")}</ul>
        </article>`
      : "";

    const profileEntries = Object.values(profile).filter(Boolean);
    const profileSignalsHTML = profileEntries.length
      ? `
        <article class="card card--wide">
          <span class="card__label">Profile signals — from the tools you ran</span>
          <div class="profile-signals">
            ${profileEntries.map((p) => ringHTML(p.score, p.label)).join("")}
          </div>
          <p class="card__note">Real scores from your resume, GitHub, LinkedIn, or mock interview — separate from the prediction model.</p>
        </article>`
      : "";

    const cs = d.company_suggestions;
    const companySuggestionsHTML =
      cs && cs.companies && cs.companies.length
        ? `
        <article class="card card--wide">
          <span class="card__label">Companies to research — ${escapeHtml(cs.role)}</span>
          <p class="card__note">${escapeHtml(cs.note)}</p>
          <ul class="companies">
            ${cs.companies
              .map(
                (c) => `
              <li class="company">
                <a href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer"><strong>${escapeHtml(c.name)}</strong> ↗</a>
                <span>${escapeHtml(c.note)}</span>
              </li>`
              )
              .join("")}
          </ul>
        </article>`
        : "";

    render(`
      <div class="results">
        <div class="results__head">
          <span class="badge badge--verdict badge--${tierCls}">${r.tier} career readiness</span>
          <h2 class="results__title">Your complete picture</h2>
          <p class="results__sub">Layer 1 prediction plus your Layer 2 career plan.</p>
        </div>

        <div class="results__stats">
          ${mlPanel()}
          <article class="card card--score">
            <span class="card__label">Career readiness</span>
            <div class="score score--career">
              <svg class="score__gauge" viewBox="0 0 120 120" aria-hidden="true">
                <circle cx="60" cy="60" r="52" class="score__track"/>
                <circle cx="60" cy="60" r="52" class="score__bar score__bar--career" data-career-bar/>
              </svg>
              <div class="score__text"><strong>${r.score}</strong><span>/ 100</span></div>
            </div>
            <p class="card__note">${r.tier} — AI Career Intelligence (advisory, not a prediction).</p>
          </article>
        </div>

        <article class="card card--wide">
          <span class="card__label">Career readiness breakdown</span>
          <div class="imp">${subRows}</div>
        </article>

        ${profileSignalsHTML}

        ${swBlocks ? `<article class="card card--wide">${swBlocks}</article>` : ""}

        ${roadmapHTML}

        ${gapHTML}

        ${companyHTML}

        ${companySuggestionsHTML}

        <article class="card card--wide">
          ${ai && ai.active()
            ? `<button class="btn btn-outline" data-ci-ai type="button">Get AI summary (${escapeHtml(ai.active().label)})</button>`
            : `<p class="card__note">Connect an AI key for a narrative summary → <a href="/ai-settings">AI Settings</a></p>`}
        </article>

        <div class="results__actions">
          <button class="btn btn-outline" data-ci-back type="button">← Back to prediction</button>
          <button class="btn btn-primary" data-ci-restart type="button">Retake interview</button>
        </div>
      </div>`);

    // Animate gauges.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const mlBar = resultsRoot.querySelector("[data-ml-bar]");
        const careerBar = resultsRoot.querySelector("[data-career-bar]");
        if (mlBar) {
          mlBar.style.strokeDasharray = CIRC;
          mlBar.style.strokeDashoffset = CIRC * (1 - mlData.probability / 100);
        }
        if (careerBar) {
          careerBar.style.strokeDasharray = CIRC;
          careerBar.style.strokeDashoffset = CIRC * (1 - r.score / 100);
        }
      });
    });

    resultsRoot.querySelector("[data-ci-back]").addEventListener("click", backToPrediction);
    resultsRoot.querySelector("[data-ci-restart]").addEventListener("click", () => window.location.reload());
    const aiBtn = resultsRoot.querySelector("[data-ci-ai]");
    if (aiBtn) aiBtn.addEventListener("click", () => runAiSummary(d, aiBtn));
  }

  function mlPanel() {
    const verdictCls = (mlData.verdict || "low").toLowerCase();
    return `
      <article class="card card--score">
        <span class="badge badge--verdict badge--${verdictCls}">${mlData.verdict} chance</span>
        <div class="score">
          <svg class="score__gauge" viewBox="0 0 120 120" aria-hidden="true">
            <circle cx="60" cy="60" r="52" class="score__track"/>
            <circle cx="60" cy="60" r="52" class="score__bar" data-ml-bar/>
          </svg>
          <div class="score__text"><strong>${mlData.probability.toFixed(1)}%</strong><span>placed</span></div>
        </div>
        <p class="card__note">Layer 1 · Machine Learning Prediction</p>
      </article>`;
  }

  function runAiSummary(d, btn) {
    btn.disabled = true;
    btn.textContent = "Generating…";
    const box = document.createElement("div");
    box.className = "ai-box";
    box.innerHTML = `<span class="ai-box__badge">AI Career Intelligence</span><p>Writing your summary…</p>`;
    btn.replaceWith(box);
    ai.chat({
      system:
        "You are a career coach for engineering students. In 6-8 short bullet points, summarize this student's career intelligence results: what's strong, what to prioritize, and one encouraging takeaway. Be specific and honest. Never claim a placement prediction.",
      prompt:
        "Career readiness score: " + d.readiness.score + " (" + d.readiness.tier + ")\n" +
        "Subscores: " + JSON.stringify(d.readiness.subscores) + "\n" +
        "Strengths: " + (d.strengths_weaknesses.strengths || []).join("; ") + "\n" +
        "Weaknesses: " + (d.strengths_weaknesses.weaknesses || []).join("; ") + "\n" +
        "Roadmap focus: " + Object.keys(d.roadmap || {}).join(", ") + "\n" +
        (d.skill_gap ? "Skill gaps for " + d.skill_gap.role + ": " + (d.skill_gap.missing || []).join(", ") : ""),
    })
      .then((text) => {
        box.innerHTML = `<span class="ai-box__badge">AI Career Intelligence</span><ul class="ai-box__list">${text
          .split(/\n+/)
          .filter(Boolean)
          .map((t) => `<li>${escapeHtml(t)}</li>`)
          .join("")}</ul>`;
      })
      .catch((err) => {
        box.innerHTML = `<span class="ai-box__badge">AI Career Intelligence</span><p class="ai-box__error">${escapeHtml(err.message)}</p>`;
      });
  }

  /* ----- Back to the ML-only prediction view ----- */
  function backToPrediction() {
    window.location.reload();
  }

  /* ----- Entry point ----- */
  window.addEventListener("placementiq:start-career", (e) => {
    mlData = e.detail;
    fetch("/api/career/questions")
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Could not load the career questions.");
        return data;
      })
      .then((data) => {
        sections = data.sections || [];
        if (!sections.length) throw new Error("No career questions available.");
        renderWelcome();
      })
      .catch((err) => {
        setCounter("Your results");
        render(`
          <div class="ci">
            <div class="ci__head">
              <h2 class="ci__title">Could not start</h2>
              <p class="ci__text is-error">${escapeHtml(err.message)}</p>
            </div>
            <div class="ci__actions">
              <button class="btn btn-outline" data-ci-back type="button">← Back to prediction</button>
            </div>
          </div>`);
        resultsRoot.querySelector("[data-ci-back]").addEventListener("click", backToPrediction);
      });
  });
})();
