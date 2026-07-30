(() => {
  "use strict";

  const root = document.querySelector(".tools");
  if (!root) return;

  const GITHUB_TOKEN_KEY = "placementiq:github-token";

  const LI_KEYWORDS = [
    "engineer", "developer", "design", "build", "develop", "python", "java", "javascript",
    "react", "machine learning", "data", "cloud", "sql", "led", "team", "api", "product",
  ];
  const LI_VERBS = ["built", "led", "shipped", "launched", "designed", "developed", "improved", "reduced", "increased", "created", "implemented"];

  function escapeHtml(str) {
    return String(str ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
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

  function toolStatus(sel) {
    const el = root.querySelector(sel);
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

  /* ----- Tabs ----- */
  const tabs = root.querySelectorAll("[data-tool-tab]");
  tabs.forEach((tab) =>
    tab.addEventListener("click", () => {
      tabs.forEach((t) => {
        t.classList.toggle("is-active", t === tab);
        t.setAttribute("aria-selected", t === tab ? "true" : "false");
      });
      root.querySelectorAll("[data-tool-panel]").forEach((p) => {
        p.hidden = p.dataset.toolPanel !== tab.dataset.toolTab;
      });
    })
  );

  /* ----- Resume ----- */
  const resumeFile = root.querySelector("[data-resume-file]");
  const resumeRun = root.querySelector("[data-resume-analyze]");
  const resumeStatus = toolStatus("[data-resume-status]");
  const resumeOut = root.querySelector("[data-resume-results]");
  let resumeBytes = null;

  resumeFile.addEventListener("change", () => {
    const f = resumeFile.files[0];
    if (!f) return;
    if (!/\.pdf$/i.test(f.name)) {
      resumeStatus.set("Please choose a PDF file.", "error");
      return;
    }
    if (f.size > 1024 * 1024) {
      resumeStatus.set("Resume is too large — keep it under 1 MB.", "error");
      return;
    }
    resumeBytes = f;
    resumeStatus.set(f.name + " — ready.");
  });

  resumeRun.addEventListener("click", () => {
    if (!resumeBytes) {
      resumeStatus.set("Choose a PDF first.", "error");
      return;
    }
    resumeStatus.set("Analyzing resume…");
    resumeOut.hidden = false;
    resumeOut.innerHTML = skeletonHTML();
    const form = new FormData();
    form.append("resume", resumeBytes);
    fetch("/api/resume/analyze", { method: "POST", body: form })
      .then(async (res) => {
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Analysis failed.");
        return d;
      })
      .then((d) => {
        resumeStatus.clear();
        resumeOut.hidden = false;
        renderResumeTool(d);
      })
      .catch((err) => resumeStatus.set(err.message, "error"));
  });

  function renderResumeTool(r) {
    const chips = (items, cls) =>
      items.length
        ? `<div class="chips">${items.map((i) => `<span class="chip ${cls || ""}">${escapeHtml(i)}</span>`).join("")}</div>`
        : `<p class="none">None detected.</p>`;

    const checks = (r.ats_checks || [])
      .map((c) => `<li class="${c[1] ? "is-pass" : "is-fail"}"><span class="check-mark" aria-hidden="true">${c[1] ? "✓" : "✕"}</span><span>${escapeHtml(c[0])}</span></li>`)
      .join("");

    resumeOut.innerHTML = `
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
            ${chips(r.sections)}
          </div>
          <div>
            <span class="card__label">Technical skills</span>
            ${chips(r.skills)}
            ${r.keyword_suggestions.length ? `<p class="card__note">Add keywords recruiters search for: <span class="keyword-tags">${r.keyword_suggestions.map((k) => escapeHtml(k)).join(", ")}</span></p>` : ""}
          </div>
        </div>
      </div>

      ${r.weak_bullets.length ? `<div class="card card--wide"><span class="card__label">Weak bullets — rewrite these</span><ul class="bullets is-warn">${r.weak_bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul></div>` : ""}
    `;
  }

  /* ----- GitHub ----- */
  const ghUser = root.querySelector("[data-github-user]");
  const ghTokenBox = root.querySelector("[data-github-token-box]");
  const ghToken = root.querySelector("[data-github-token]");
  const ghRun = root.querySelector("[data-github-run]");
  const ghStatus = toolStatus("[data-github-status]");
  const ghOut = root.querySelector("[data-github-results]");

  let savedToken = "";
  try {
    savedToken = localStorage.getItem(GITHUB_TOKEN_KEY) || "";
  } catch (_e) {}
  if (savedToken) ghToken.value = savedToken;

  ghTokenBox.addEventListener("change", () => {
    ghToken.hidden = !ghTokenBox.checked;
    if (ghTokenBox.checked) ghToken.focus();
  });

  ghRun.addEventListener("click", () => {
    const username = ghUser.value.trim();
    if (!username) {
      ghStatus.set("Enter a GitHub username.", "error");
      return;
    }
    const t = ghToken.value.trim();
    try {
      if (t) localStorage.setItem(GITHUB_TOKEN_KEY, t);
      else localStorage.removeItem(GITHUB_TOKEN_KEY);
    } catch (_e) {}
    const headers = t ? { Authorization: "Bearer " + t } : {};
    ghStatus.set("Fetching " + username + "…");
    ghOut.hidden = false;
    ghOut.innerHTML = skeletonHTML();
    const gh = (path) =>
      fetch("https://api.github.com" + path, { headers: { Accept: "application/vnd.github+json", ...headers } });
    Promise.all([gh("/users/" + encodeURIComponent(username)), gh("/users/" + encodeURIComponent(username) + "/repos?per_page=100&sort=updated")])
      .then(async ([ru, rr]) => {
        if (!ru.ok) throw new Error(ru.status === 404 ? "GitHub user not found." : "GitHub request failed — check the token or rate limit.");
        const userData = await ru.json();
        const repos = rr.ok ? await rr.json() : [];
        renderGithubTool(username, userData, repos);
        ghStatus.clear();
      })
      .catch((err) => ghStatus.set(err.message, "error"));
  });

  function renderGithubTool(username, user, repos) {
    ghOut.hidden = false;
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

    ghOut.innerHTML = `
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
    `;
  }

  /* ----- LinkedIn ----- */
  const liText = root.querySelector("[data-linkedin-text]");
  const liRun = root.querySelector("[data-linkedin-run]");
  const liStatus = toolStatus("[data-linkedin-status]");
  const liOut = root.querySelector("[data-linkedin-results]");

  liRun.addEventListener("click", () => {
    const value = liText.value;
    if (value.trim().length < 30) {
      liStatus.set("Paste at least a short profile summary.", "error");
      return;
    }
    renderLinkedinTool(value);
    liStatus.clear();
  });

  function renderLinkedinTool(text) {
    liOut.hidden = false;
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

    liOut.innerHTML = `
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
    `;
  }

  /* ----- Mock interview ----- */
  const mockRole = root.querySelector("[data-mock-role]");
  const mockStart = root.querySelector("[data-mock-start]");
  const mockStatus = toolStatus("[data-mock-status]");
  const mockQuiz = root.querySelector("[data-mock-quiz]");
  const mockOut = root.querySelector("[data-mock-results]");

  mockStart.addEventListener("click", () => {
    mockStatus.set("Loading questions…");
    mockOut.hidden = true;
    mockQuiz.hidden = false;
    mockQuiz.innerHTML = skeletonHTML();
    postJSON("/api/mock/questions", { role: mockRole.value })
      .then((data) => {
        const questions = data.questions || [];
        mockStatus.clear();
        mockQuiz.hidden = false;
        mockQuiz.innerHTML = `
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
        root.querySelector("[data-mock-evaluate]").addEventListener("click", () => {
          const answers = Array.from(mockQuiz.querySelectorAll("textarea[data-question]")).map((t) => ({
            question: t.dataset.question,
            answer: t.value.trim(),
            type: t.dataset.answerType,
          }));
          if (answers.some((a) => !a.answer)) {
            mockStatus.set("Answer every question first.", "error");
            return;
          }
          mockStatus.set("Scoring your answers…");
          mockOut.hidden = false;
          mockOut.innerHTML = skeletonHTML();
          postJSON("/api/mock/evaluate", { role: mockRole.value, answers })
            .then((d) => {
              mockStatus.clear();
              mockQuiz.hidden = true;
              mockOut.hidden = false;
              renderMockTool(d);
            })
            .catch((err) => mockStatus.set(err.message, "error"));
        });
      })
      .catch((err) => mockStatus.set(err.message, "error"));
  });

  function renderMockTool(r) {
    const subRows = Object.entries(r.subscores || {})
      .map(([k, v]) => `<div class="imp__row"><div class="imp__head"><span>${escapeHtml(k.replace(/_/g, " "))}</span><span class="imp__pct">${v}</span></div><div class="imp__bar"><i style="width:${v}%"></i></div></div>`)
      .join("");
    mockOut.innerHTML = `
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
    `;
  }
})();
