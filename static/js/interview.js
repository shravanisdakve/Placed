/* ==========================================================================
   Guided placement interview
   Screens -> analysis loading -> results dashboard. State is client-side;
   the model runs server-side at /api/predict.
   ========================================================================== */
(function () {
  "use strict";

  /* ----- Question definitions (values match the trained model) ----- */
  const QUESTIONS = {
    age: {
      options: [
        { label: "18", value: 18 },
        { label: "19", value: 19 },
        { label: "20", value: 20 },
        { label: "21", value: 21 },
        { label: "22+", value: 22 },
      ],
    },
    gender: {
      options: [
        { label: "Male", value: 1, sub: "He / him" },
        { label: "Female", value: 0, sub: "She / her" },
      ],
    },
    stream: {
      options: [
        { label: "Computer Science", value: 2, monogram: "CS" },
        { label: "Information Technology", value: 3, monogram: "IT" },
        { label: "Electronics & Telecom", value: 1, monogram: "EC" },
        { label: "Mechanical", value: 4, monogram: "ME" },
        { label: "Electrical", value: 5, monogram: "EL" },
        { label: "Civil", value: 6, monogram: "CV" },
      ],
    },
    internships: {
      options: [
        { label: "0", value: 0, sub: "None" },
        { label: "1", value: 1, sub: "One" },
        { label: "2", value: 2, sub: "Two" },
        { label: "3+", value: 3, sub: "Three or more" },
      ],
    },
    hostel: {
      options: [
        { label: "Yes", value: 1, sub: "Hosteller" },
        { label: "No", value: 0, sub: "Day scholar" },
      ],
    },
    backlogs: {
      options: [
        { label: "None", value: 0 },
        { label: "1", value: 1, sub: "One backlog" },
        { label: "2+", value: 2, sub: "Two or more" },
      ],
    },
  };

  const STREAM_NAMES = {
    1: "Electronics & Telecom",
    2: "Computer Science",
    3: "Information Technology",
    4: "Mechanical",
    5: "Electrical",
    6: "Civil",
  };

  const STREAM_ORDER = ["age", "gender", "stream", "internships", "cgpa", "hostel", "backlogs"];
  const NUM_QUESTIONS = STREAM_ORDER.length;
  const MIN_ANALYSIS_MS = 2600;
  const ANALYSIS_STEPS = [
    "Analyzing academic profile…",
    "Processing CGPA",
    "Comparing historical placements",
    "Running Random Forest model",
  ];

  const state = { age: null, gender: null, stream: null, internships: null, cgpa: null, hostel: null, backlogs: null };
  let current = "welcome";

  /* ----- DOM refs ----- */
  const screens = Array.from(document.querySelectorAll("[data-screen]"));
  const counter = document.querySelector("[data-progress-counter]");
  const bar = document.querySelector("[data-progress-bar]");
  const resultsRoot = document.querySelector("[data-results-root]");
  const analysisList = document.querySelector("[data-analysis-list]");
  const analysisStatus = document.querySelector("[data-analysis-status]");
  const cgpaInput = document.querySelector("[data-cgpa]");
  const cgpaValue = document.querySelector("[data-cgpa-value]");

  const screenEl = (name) => screens.find((s) => s.dataset.screen === name);

  /* ----- Helpers ----- */
  function buildOption(opt) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "option";
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", "false");
    btn.dataset.value = String(opt.value);

    const check = document.createElement("span");
    check.className = "option__check";
    btn.appendChild(check);

    if (opt.monogram) {
      const m = document.createElement("span");
      m.className = "option__monogram";
      m.textContent = opt.monogram;
      btn.appendChild(m);
    }
    const label = document.createElement("span");
    label.className = "option__label";
    label.textContent = opt.label;
    btn.appendChild(label);
    if (opt.sub) {
      const sub = document.createElement("span");
      sub.className = "option__sub";
      sub.textContent = opt.sub;
      btn.appendChild(sub);
    }
    return btn;
  }

  function buildOptions() {
    Object.keys(QUESTIONS).forEach((name) => {
      const group = document.querySelector(`[data-options="${name}"]`);
      if (!group) return;
      QUESTIONS[name].options.forEach((opt) => group.appendChild(buildOption(opt)));
    });
  }

  let autoAdvanceTimer = null;
  function selectOption(btn) {
    const group = btn.closest(".options");
    group.querySelectorAll(".option").forEach((el) => {
      const active = el === btn;
      el.classList.toggle("is-selected", active);
      el.setAttribute("aria-checked", active ? "true" : "false");
    });
    const name = group.dataset.options;
    state[name] = Number(btn.dataset.value);
    updateContinue();

    // Auto-advance to the next screen immediately upon option selection
    clearTimeout(autoAdvanceTimer);
    autoAdvanceTimer = setTimeout(() => {
      goNext();
    }, 220);
  }

  function wireKeyboard() {
    document.querySelectorAll(".options").forEach((group) => {
      group.addEventListener("click", (e) => {
        const btn = e.target.closest(".option");
        if (btn) selectOption(btn);
      });
      group.addEventListener("keydown", (e) => {
        const opts = Array.from(group.querySelectorAll(".option"));
        const idx = opts.indexOf(document.activeElement);
        if (idx === -1) return;
        let next = null;
        if (e.key === "ArrowRight" || e.key === "ArrowDown") next = opts[(idx + 1) % opts.length];
        else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = opts[(idx - 1 + opts.length) % opts.length];
        else return;
        e.preventDefault();
        next.focus();
        selectOption(next);
      });
    });
  }

  function updateContinue() {
    const screen = screenEl(current);
    if (!screen) return;
    const btn = screen.querySelector('[data-action="next"]');
    if (!btn) return;
    btn.disabled = !hasAnswer(current);
  }

  function hasAnswer(name) {
    if (name === "cgpa") return state.cgpa !== null;
    return state[name] !== null;
  }

  /* ----- CGPA slider ----- */
  function paintSlider() {
    const val = Number(cgpaInput.value);
    const pct = (val / 10) * 100;
    cgpaInput.style.setProperty("--fill", pct + "%");
    cgpaValue.textContent = val.toFixed(1);

    const tagEl = document.querySelector("[data-cgpa-tag]");
    if (tagEl) {
      if (val >= 9.0) {
        tagEl.textContent = "🌟 Top Tier Academic";
        tagEl.className = "cgpa-status-tag tag--excellent";
      } else if (val >= 8.0) {
        tagEl.textContent = "✨ High Performance";
        tagEl.className = "cgpa-status-tag tag--high";
      } else if (val >= 7.0) {
        tagEl.textContent = "👍 Solid Standing";
        tagEl.className = "cgpa-status-tag tag--good";
      } else if (val >= 6.0) {
        tagEl.textContent = "📈 Average Range";
        tagEl.className = "cgpa-status-tag tag--avg";
      } else if (val > 0) {
        tagEl.textContent = "⚡ Focus Required";
        tagEl.className = "cgpa-status-tag tag--low";
      } else {
        tagEl.textContent = "Drag slider to set score";
        tagEl.className = "cgpa-status-tag";
      }
    }
  }

  function wireCgpa() {
    cgpaInput.addEventListener("input", () => {
      state.cgpa = Number(cgpaInput.value);
      paintSlider();
      updateContinue();
    });
  }

  /* ----- Screen navigation ----- */
  function show(name) {
    current = name;
    screens.forEach((s) => {
      const active = s.dataset.screen === name;
      s.classList.toggle("is-active", active);
      s.hidden = !active;
    });

    // Restore previous selection when revisiting a question.
    if (name !== "cgpa" && QUESTIONS[name]) {
      const group = document.querySelector(`[data-options="${name}"]`);
      group.querySelectorAll(".option").forEach((el) => {
        const active = Number(el.dataset.value) === state[name];
        el.classList.toggle("is-selected", active);
        el.setAttribute("aria-checked", active ? "true" : "false");
      });
    }
    if (name === "cgpa") {
      cgpaInput.value = state.cgpa === null ? 0 : String(state.cgpa);
      paintSlider();
    }

    updateCounter();
    updateProgress();
    updateContinue();

    // Focus management for keyboard users.
    requestAnimationFrame(() => {
      const el = screenEl(name);
      if (!el) return;
      if (name === "welcome") el.querySelector("[data-action]").focus();
      else if (name === "loading" || name === "results") return;
      else {
        const head = el.querySelector(".question__head");
        head.setAttribute("tabindex", "-1");
        head.focus();
      }
    });
  }

  function updateCounter() {
    const idx = STREAM_ORDER.indexOf(current);
    if (current === "welcome") counter.textContent = "Get started";
    else if (current === "loading") counter.textContent = "Analyzing";
    else if (current === "results") counter.textContent = "Your results";
    else counter.textContent = `Question ${idx + 1} of ${NUM_QUESTIONS}`;
  }

  function updateProgress() {
    const idx = STREAM_ORDER.indexOf(current);
    bar.style.width = `${Math.max(idx + 1, 0) * (100 / NUM_QUESTIONS)}%`;
  }

  function goNext() {
    const idx = STREAM_ORDER.indexOf(current);
    if (idx === -1) return;
    if (idx === STREAM_ORDER.length - 1) {
      startAnalysis();
    } else {
      show(STREAM_ORDER[idx + 1]);
    }
  }

  function goBack() {
    const idx = STREAM_ORDER.indexOf(current);
    if (idx <= 0) show("welcome");
    else show(STREAM_ORDER[idx - 1]);
  }

  function restart() {
    Object.keys(state).forEach((k) => (state[k] = null));
    analysisList.innerHTML = "";
    resultsRoot.innerHTML = "";
    show("welcome");
  }

  /* ----- Analysis + API ----- */
  function startAnalysis() {
    show("loading");
    analysisList.innerHTML = "";
    analysisStatus.textContent = "";
    analysisStatus.classList.remove("is-error");

    ANALYSIS_STEPS.forEach((step, i) => {
      const li = document.createElement("li");
      li.innerHTML = `<span class="analysis__check" aria-hidden="true">✓</span><span>${step}</span>`;
      analysisList.appendChild(li);
      setTimeout(() => li.classList.add("is-done"), 350 + i * 550);
    });

    const started = Date.now();
    const payload = {
      age: state.age,
      gender: state.gender,
      stream: state.stream,
      internships: state.internships,
      cgpa: state.cgpa,
      hostel: state.hostel,
      backlogs: state.backlogs,
    };

    const request = fetch("/api/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).then(async (res) => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Prediction failed.");
      return data;
    });

    const elapsed = Date.now() - started;
    Promise.all([request, new Promise((r) => setTimeout(r, Math.max(0, MIN_ANALYSIS_MS - elapsed)))])
      .then(([data]) => renderResults(data))
      .catch((err) => showAnalysisError(err.message));
  }

  function showAnalysisError(message) {
    analysisStatus.textContent = message || "Something went wrong. Please try again.";
    analysisStatus.classList.add("is-error");
    const retry = document.createElement("button");
    retry.className = "btn btn-primary";
    retry.textContent = "Retry";
    retry.addEventListener("click", startAnalysis);
    analysisStatus.appendChild(retry);
  }

  /* ----- Results dashboard ----- */
  const KIND_META = {
    positive: { label: "Helping", icon: "✓", cls: "is-pos" },
    negative: { label: "Holding back", icon: "•", cls: "is-neg" },
    neutral: { label: "Neutral", icon: "–", cls: "is-neu" },
  };

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[c]));
  }

  let toastTimer = null;
  function notify(message) {
    const t = resultsRoot.querySelector("[data-toast]");
    if (!t) return;
    t.textContent = message;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      t.hidden = true;
    }, 2600);
  }

  function buildRadarSVG(inputs, readinessScore) {
    const width = 380;
    const height = 290;
    const cx = width / 2;
    const cy = height / 2 - 10;
    const radius = 95;
    const N = 5;
    const labels = ["CGPA", "Internships", "No Backlogs", "Stream Factor", "Readiness"];

    const streamMap = { 2: 88, 3: 86, 1: 78, 5: 70, 4: 68, 6: 65 };
    const streamScore = streamMap[inputs.stream] || 75;
    const cgpaScore = Math.min(Math.max((inputs.cgpa / 10) * 100, 0), 100);
    const intScore = Math.min((inputs.internships / 3) * 100, 100);
    const backScore = inputs.backlogs === 0 ? 100 : inputs.backlogs === 1 ? 50 : 20;
    const readiness = Math.min(Math.max(readinessScore, 0), 100);

    const studentVals = [cgpaScore, intScore, backScore, streamScore, readiness];
    const benchVals = [75, 66.7, 90, 75, 75];

    function getPoint(val, index) {
      const angle = -Math.PI / 2 + (2 * Math.PI * index) / N;
      const r = (val / 100) * radius;
      return {
        x: cx + r * Math.cos(angle),
        y: cy + r * Math.sin(angle),
      };
    }

    function polyPoints(vals) {
      return vals
        .map((v, i) => {
          const p = getPoint(v, i);
          return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        })
        .join(" ");
    }

    const gridPolys = [25, 50, 75, 100]
      .map((pct) => {
        const points = polyPoints([pct, pct, pct, pct, pct]);
        return `<polygon points="${points}" class="radar__grid-poly" />`;
      })
      .join("");

    let axesHtml = "";
    for (let i = 0; i < N; i++) {
      const p100 = getPoint(100, i);
      const pLabel = getPoint(120, i);
      let textAnchor = "middle";
      if (pLabel.x < cx - 30) textAnchor = "end";
      else if (pLabel.x > cx + 30) textAnchor = "start";

      axesHtml += `<line x1="${cx}" y1="${cy}" x2="${p100.x.toFixed(1)}" y2="${p100.y.toFixed(1)}" class="radar__axis-line" />`;
      axesHtml += `<text x="${pLabel.x.toFixed(1)}" y="${pLabel.y.toFixed(1)}" text-anchor="${textAnchor}" dominant-baseline="middle" class="radar__label">${labels[i]}</text>`;
    }

    const benchPoly = polyPoints(benchVals);
    const studentPoly = polyPoints(studentVals);

    const studentDots = studentVals
      .map((v, i) => {
        const p = getPoint(v, i);
        return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" class="radar__dot" />`;
      })
      .join("");

    return `
      <div class="radar-card__wrapper">
        <svg class="radar__svg" viewBox="0 0 ${width} ${height}" aria-label="Academic Profile Radar">
          <g class="radar__grid">${gridPolys}</g>
          <g class="radar__axes">${axesHtml}</g>
          <polygon points="${benchPoly}" class="radar__poly-bench" />
          <polygon points="${studentPoly}" class="radar__poly-student" />
          <g class="radar__dots">${studentDots}</g>
        </svg>
        <div class="radar__legend">
          <span class="legend-item legend-item--student"><i class="legend-dot"></i> Your Profile</span>
          <span class="legend-item legend-item--bench"><i class="legend-dot"></i> Placed Benchmark</span>
        </div>
      </div>
    `;
  }

  let whatifTimer = null;
  function wireWhatIfSimulator(baseResult) {
    const card = resultsRoot.querySelector(".card--whatif");
    if (!card) return;

    const cgpaInput = card.querySelector("#whatif-cgpa");
    const intInput = card.querySelector("#whatif-internships");
    const backlogsInput = card.querySelector("#whatif-backlogs");

    const cgpaVal = card.querySelector("#whatif-cgpa-val");
    const intVal = card.querySelector("#whatif-internships-val");
    const backlogsVal = card.querySelector("#whatif-backlogs-val");

    const probVal = card.querySelector("#whatif-prob");
    const deltaBadge = card.querySelector("#whatif-delta");
    const deltaSub = card.querySelector("#whatif-delta-sub");
    const barEl = card.querySelector("#whatif-bar");

    function updateSimulation() {
      const simCgpa = parseFloat(cgpaInput.value);
      const simInt = parseInt(intInput.value, 10);
      const simBack = parseInt(backlogsInput.value, 10);

      cgpaVal.textContent = simCgpa.toFixed(1);
      intVal.textContent = String(simInt);
      backlogsVal.textContent = simBack === 0 ? "None" : String(simBack);

      clearTimeout(whatifTimer);
      whatifTimer = setTimeout(() => {
        const payload = {
          ...baseResult.inputs,
          cgpa: simCgpa,
          internships: simInt,
          backlogs: simBack,
        };

        fetch("/api/predict", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
          .then((res) => res.json())
          .then((data) => {
            if (!data.ok) return;
            const newProb = data.probability;
            const origProb = baseResult.probability;
            const diff = newProb - origProb;

            probVal.textContent = `${newProb.toFixed(1)}%`;
            barEl.style.width = `${Math.max(0, Math.min(100, newProb))}%`;

            if (Math.abs(diff) < 0.1) {
              deltaBadge.className = "badge badge--neutral";
              deltaBadge.textContent = "Baseline";
              deltaSub.textContent = "Baseline odds from your profile";
            } else if (diff > 0) {
              deltaBadge.className = "badge badge--success";
              deltaBadge.textContent = `+${diff.toFixed(1)}% Placement Boost`;
              deltaSub.textContent = `Pushes your odds from ${origProb.toFixed(1)}% to ${newProb.toFixed(1)}%`;
            } else {
              deltaBadge.className = "badge badge--danger";
              deltaBadge.textContent = `${diff.toFixed(1)}% Drop`;
              deltaSub.textContent = `Lowers your odds from ${origProb.toFixed(1)}% to ${newProb.toFixed(1)}%`;
            }
          })
          .catch(() => {});
      }, 150);
    }

    [cgpaInput, intInput, backlogsInput].forEach((input) => {
      input.addEventListener("input", updateSimulation);
    });
  }

  function renderResults(r) {
    show("results");
    const headline = (() => {
      if (r.probability >= 70) return "Strong placement odds — keep up the momentum.";
      if (r.probability >= 50) return "You're in a good position — a little more push could seal it.";
      if (r.probability >= 40) return "Close call — a few targeted changes can tip the scale.";
      return "Tough odds right now — here's exactly what to improve.";
    })();

    const summary = [
      ["Age", `${r.inputs.age} years`],
      ["Gender", r.inputs.gender === 1 ? "Male" : "Female"],
      ["Stream", STREAM_NAMES[r.inputs.stream]],
      ["Internships", `${r.inputs.internships} internship${r.inputs.internships === 1 ? "" : "s"}`],
      ["CGPA", `${r.inputs.cgpa.toFixed(1)} / 10`],
      ["Residence", r.inputs.hostel === 1 ? "Hosteller" : "Day scholar"],
      ["Backlogs", r.inputs.backlogs === 0 ? "None" : r.inputs.backlogs === 1 ? "1 backlog" : "2+ backlogs"],
    ];

    const explainItems = (r.explanation || [])
      .map((item) => {
        const meta = KIND_META[item.kind] || KIND_META.neutral;
        return `
          <li class="explain__item ${meta.cls}">
            <span class="explain__icon" aria-hidden="true">${meta.icon}</span>
            <div class="explain__body">
              <div class="explain__row">
                <strong>${escapeHtml(item.title)}</strong>
                <span class="explain__tag">${meta.label}</span>
              </div>
              <p>${escapeHtml(item.detail)}</p>
              <div class="explain__bar" aria-hidden="true"><i style="width:${Math.round(item.weight * 100)}%"></i></div>
            </div>
          </li>`;
      })
      .join("");

    const compareRows = (r.comparison || [])
      .map(
        (c) => `
          <div class="compare__row">
            <span class="compare__label">${escapeHtml(c.label)}</span>
            <span class="compare__you"><b>${escapeHtml(c.you)}</b></span>
            <span class="compare__avg">${escapeHtml(c.avg)}</span>
            <span class="compare__verdict ${c.favorable ? "is-good" : "is-bad"}">${c.favorable ? "Better than typical" : "Below typical"}</span>
          </div>`
      )
      .join("");

    const importanceBars = (r.feature_importance || [])
      .map((f) => {
        const pct = Math.round(f.weight * 100);
        return `
          <div class="imp__row">
            <div class="imp__head"><span>${escapeHtml(f.feature)}</span><span class="imp__pct">${pct}%</span></div>
            <div class="imp__bar"><i style="width:${pct}%"></i></div>
          </div>`;
      })
      .join("");

    // Per-instance SHAP contributions (optional; None when shap is not installed).
    const shapFeatures = (r.shap && r.shap.features) || [];
    const shapMax = Math.max(...shapFeatures.map((f) => Math.abs(f.value)), 0.0001);
    const shapRows = shapFeatures
      .map((f) => {
        const pct = (Math.abs(f.value) / shapMax) * 100;
        const pos = f.value >= 0;
        return `
          <div class="shap__row">
            <span class="shap__feature">${escapeHtml(f.feature)}</span>
            <div class="shap__bar"><i class="${pos ? "is-pos" : "is-neg"}" style="width:${pct}%"></i></div>
            <span class="shap__val ${pos ? "is-pos" : "is-neg"}">${f.value > 0 ? "+" : ""}${f.value.toFixed(2)}</span>
          </div>`;
      })
      .join("");
    const shapCard = shapRows
      ? `
        <article class="card card--wide">
          <span class="card__label">Model explainability — SHAP</span>
          <p class="card__note">How each factor pushed <em>this</em> prediction toward placement. Positive = toward placed.</p>
          <div class="shap">${shapRows}</div>
        </article>`
      : "";

    const recItems = (r.recommendations || [])
      .map(
        (rec, i) => `
          <li class="rec">
            <span class="rec__num">${i + 1}</span>
            <div><strong>${escapeHtml(rec.title)}</strong><p>${escapeHtml(rec.detail)}</p></div>
          </li>`
      )
      .join("");

    resultsRoot.innerHTML = `
      <div class="results">
        <div class="results__head">
          <span class="badge badge--verdict badge--${verdictKey(r.verdict)}">${r.verdict} chance</span>
          <h2 class="results__title">Your placement prediction</h2>
          <p class="results__sub">${headline}</p>
        </div>

        <div class="results__stats">
          <article class="card card--score">
            <span class="card__label">Placement probability</span>
            <div class="score">
              <svg class="score__gauge" viewBox="0 0 120 120" aria-hidden="true">
                <circle cx="60" cy="60" r="52" class="score__track"/>
                <circle cx="60" cy="60" r="52" class="score__bar" data-gauge-bar/>
              </svg>
              <div class="score__text"><strong>${r.probability.toFixed(1)}%</strong><span>placed</span></div>
            </div>
            <p class="card__note">Compared against a 50% decision boundary.</p>
          </article>

          <article class="card card--score">
            <span class="card__label">Placement readiness</span>
            <div class="score score--readiness" data-readiness="${readinessKey(r.readiness_tier)}">
              <svg class="score__gauge" viewBox="0 0 120 120" aria-hidden="true">
                <circle cx="60" cy="60" r="52" class="score__track"/>
                <circle cx="60" cy="60" r="52" class="score__bar score__bar--readiness" data-readiness-bar/>
              </svg>
              <div class="score__text"><strong>${r.readiness.toFixed(0)}</strong><span>/ 100 readiness</span></div>
            </div>
            <p class="card__note">${r.readiness_tier} — blends model confidence with your academic profile.</p>
          </article>

          <article class="card card--score">
            <span class="card__label">Model confidence</span>
            <div class="conf"><strong>${r.confidence.toFixed(0)}%</strong></div>
            <p class="card__note">${confidenceNote(r.confidence)}</p>
          </article>
        </div>

        <!-- Radar / Spider Chart -->
        <article class="card card--wide card--radar">
          <div class="radar-card__head">
            <span class="card__label">Profile Breakdown</span>
            <h3 class="radar-card__title">Academic &amp; Skill Competency Radar</h3>
            <p class="card__note">Visualizing your 5 core placement dimensions relative to successfully placed candidates.</p>
          </div>
          ${buildRadarSVG(r.inputs, r.readiness)}
        </article>

        <!-- Live What-If Simulator -->
        <article class="card card--wide card--whatif">
          <div class="whatif__head">
            <span class="card__label">Interactive Simulation</span>
            <h3 class="whatif__title">⚡ Live "What-If" Scenario Simulator</h3>
            <p class="card__note">Adjust parameters to see how improving your CGPA, clearing backlogs, or adding internships instantly impacts your placement probability.</p>
          </div>
          <div class="whatif__body">
            <div class="whatif__controls">
              <div class="whatif__field">
                <div class="whatif__label-row">
                  <label for="whatif-cgpa">CGPA Score</label>
                  <span class="whatif__val" id="whatif-cgpa-val">${r.inputs.cgpa.toFixed(1)}</span>
                </div>
                <input type="range" class="whatif__slider" id="whatif-cgpa" min="0" max="10" step="0.1" value="${r.inputs.cgpa}">
              </div>

              <div class="whatif__field">
                <div class="whatif__label-row">
                  <label for="whatif-internships">Internships</label>
                  <span class="whatif__val" id="whatif-internships-val">${r.inputs.internships}</span>
                </div>
                <input type="range" class="whatif__slider" id="whatif-internships" min="0" max="3" step="1" value="${r.inputs.internships}">
              </div>

              <div class="whatif__field">
                <div class="whatif__label-row">
                  <label for="whatif-backlogs">Backlogs</label>
                  <span class="whatif__val" id="whatif-backlogs-val">${r.inputs.backlogs === 0 ? "None" : r.inputs.backlogs}</span>
                </div>
                <input type="range" class="whatif__slider" id="whatif-backlogs" min="0" max="2" step="1" value="${r.inputs.backlogs}">
              </div>
            </div>

            <div class="whatif__result">
              <div class="whatif__metric">
                <span class="whatif__metric-label">Simulated Placement Odds</span>
                <div class="whatif__metric-value"><strong id="whatif-prob">${r.probability.toFixed(1)}%</strong></div>
              </div>
              <div class="whatif__delta-box">
                <span class="badge badge--neutral" id="whatif-delta">Baseline</span>
                <p class="whatif__delta-sub" id="whatif-delta-sub">Move sliders to simulate profile improvements</p>
              </div>
              <div class="whatif__bar-wrap">
                <div class="whatif__bar" id="whatif-bar" style="width: ${r.probability}%"></div>
              </div>
            </div>
          </div>
        </article>

        <article class="card card--wide">
          <span class="card__label">Profile summary</span>
          <dl class="summary">
            ${summary.map(([k, v]) => `<div class="summary__row"><dt>${k}</dt><dd>${v}</dd></div>`).join("")}
          </dl>
        </article>

        <article class="card card--wide">
          <span class="card__label">Why this prediction</span>
          <p class="card__note">The factors that pulled your odds up or down, weighted by the model.</p>
          <ul class="explain">${explainItems}</ul>
        </article>

        <article class="card card--wide">
          <span class="card__label">How you compare</span>
          <p class="card__note">Your profile versus the typical applicant in the training data.</p>
          <div class="compare">
            <div class="compare__head" aria-hidden="true">
              <span>Factor</span><span>Your value</span><span>Typical applicant</span><span></span>
            </div>
            ${compareRows}
          </div>
        </article>

        <article class="card card--wide">
          <span class="card__label">What matters most</span>
          <p class="card__note">How strongly each factor drives placement, across all applicants.</p>
          <div class="imp">${importanceBars}</div>
        </article>

        ${shapCard}

        <article class="card card--wide">
          <span class="card__label">Recommendations</span>
          <p class="card__note">Prioritized next steps based on your biggest gaps.</p>
          <ol class="recs">${recItems}</ol>
        </article>

        <article class="card card--wide card--career">
          <div class="career-cta">
            <div>
              <span class="card__label">Layer 2 · AI Career Intelligence (optional)</span>
              <h3>Build a research-backed career plan</h3>
              <p>
                Answer about 20 short questions to get a career readiness score,
                strengths and weaknesses, a 30/60/90-day roadmap, and skill-gap
                guidance. Separate from the machine-learning prediction above.
              </p>
            </div>
            <button class="btn btn-primary" data-action="career" type="button">Continue →</button>
          </div>
        </article>

        <article class="card card--wide card--limits">
          <span class="card__label">Model confidence &amp; limitations</span>
          <div class="limits">
            <span class="limits__badge limits__badge--${confidenceKey(r.confidence)}">${confidenceLevel(r.confidence)}</span>
            <p>
              This prediction is based on historical campus placement data. It is an
              estimate — <strong>not a guarantee</strong> — of placement. Skills, projects,
              and interview performance are not part of the model, so your outcome may differ.
            </p>
          </div>
        </article>

        <div class="results__actions">
          <button class="btn btn-outline" data-action="restart">Retake interview</button>
          <button class="btn btn-outline" data-action="report">Download PDF</button>
          <button class="btn btn-outline" data-action="copy">Copy summary</button>
          <button class="btn btn-outline" data-action="share">Share</button>
          <a class="btn btn-primary" href="/">Back home</a>
        </div>
      </div>
      <div class="toast" data-toast role="status" aria-live="polite" hidden></div>
    `;

    // Persist to local history for the /history page.
    try {
      window.PlacementIQ.history.save({
        probability: r.probability,
        verdict: r.verdict,
        confidence: r.confidence,
        readiness: r.readiness,
        readiness_tier: r.readiness_tier,
        inputs: r.inputs,
        stream_label: r.stream_label,
      });
    } catch (_e) {
      /* history is best-effort */
    }

    const actions = resultsRoot.querySelector(".results__actions");
    actions.querySelector('[data-action="restart"]').addEventListener("click", restart);
    actions.querySelector('[data-action="report"]').addEventListener("click", () => downloadReport(r));
    actions.querySelector('[data-action="copy"]').addEventListener("click", () => copySummary(r));
    actions.querySelector('[data-action="share"]').addEventListener("click", () => shareResult(r));

    // Wire up interactive what-if simulator
    wireWhatIfSimulator(r);

    // Kick off the optional Layer 2 (AI Career Intelligence) flow.
    const careerBtn = resultsRoot.querySelector('[data-action="career"]');
    if (careerBtn) {
      careerBtn.addEventListener("click", () => {
        window.dispatchEvent(new CustomEvent("placementiq:start-career", { detail: r }));
      });
    }

    // Animate the probability gauge.
    const barEl = resultsRoot.querySelector("[data-gauge-bar]");
    const CIRC = 2 * Math.PI * 52;
    barEl.style.strokeDasharray = CIRC;
    // Animate the readiness gauge.
    const readinessBar = resultsRoot.querySelector("[data-readiness-bar]");
    readinessBar.style.strokeDasharray = CIRC;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        barEl.style.strokeDashoffset = CIRC * (1 - r.probability / 100);
        readinessBar.style.strokeDashoffset = CIRC * (1 - r.readiness / 100);
      });
    });
  }

  function verdictKey(verdict) {
    return verdict.toLowerCase();
  }

  function readinessKey(tier) {
    return (tier || "low").toLowerCase();
  }

  function confidenceKey(conf) {
    if (conf >= 60) return "high";
    if (conf >= 30) return "moderate";
    return "low";
  }

  function confidenceLevel(conf) {
    const key = confidenceKey(conf);
    return key.charAt(0).toUpperCase() + key.slice(1);
  }

  function confidenceNote(conf) {
    if (conf >= 60) return "The model is highly certain about this outcome.";
    if (conf >= 30) return "The model is reasonably certain about this outcome.";
    return "The model is less certain — small profile changes could matter.";
  }

  function buildReportPayload(r) {
    return {
      verdict: r.verdict,
      probability: r.probability,
      confidence: r.confidence,
      readiness: r.readiness,
      readiness_tier: r.readiness_tier,
      inputs: r.inputs,
      stream_label: r.stream_label,
      explanation: r.explanation,
      feature_importance: r.feature_importance,
      recommendations: r.recommendations,
    };
  }

  function downloadReport(r) {
    fetch("/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildReportPayload(r)),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("Download failed.");
        return res.blob();
      })
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "placementiq-report.pdf";
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        notify("Report downloaded.");
      })
      .catch((err) => notify(err.message));
  }

  function summaryText(r) {
    const profile = [
      `${r.inputs.cgpa.toFixed(1)} CGPA`,
      STREAM_NAMES[r.inputs.stream],
      `${r.inputs.internships} internship${r.inputs.internships === 1 ? "" : "s"}`,
      r.inputs.hostel === 1 ? "Hosteller" : "Day scholar",
      r.inputs.backlogs === 0 ? "no backlogs" : `${r.inputs.backlogs}+ backlogs`,
    ].join(" · ");
    const recs = (r.recommendations || [])
      .slice(0, 3)
      .map((rec) => `• ${rec.title}`)
      .join("\n");
    return `My placement prediction: ${r.verdict.toLowerCase()} chance (${r.probability.toFixed(1)}%)\n${profile}\n\nPlacement readiness: ${r.readiness.toFixed(0)}/100\n\nNext steps:\n${recs}\n\n— Placed`;
  }

  function copySummary(r) {
    const text = summaryText(r);
    const done = () => notify("Summary copied to clipboard.");
    const fallback = () => {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        done();
      } catch (_e) {
        notify("Could not copy — long press to select.");
      }
      ta.remove();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(fallback);
    } else {
      fallback();
    }
  }

  function shareResult(r) {
    const shareData = {
      title: "My placement prediction",
      text: summaryText(r),
      url: window.location.origin + "/interview",
    };
    if (navigator.share) {
      navigator.share(shareData).catch(() => {});
    } else {
      copySummary(r);
    }
  }

  /* ----- Actions + init ----- */
  function wireActions() {
    document.querySelector(".interview").addEventListener("click", (e) => {
      const start = e.target.closest('[data-action="start"]');
      const next = e.target.closest('[data-action="next"]');
      const back = e.target.closest('[data-action="back"]');
      if (start) show("age");
      else if (next && !next.disabled) goNext();
      else if (back) goBack();
    });
  }

  buildOptions();
  wireKeyboard();
  wireCgpa();
  wireActions();
  show("welcome");
})();
