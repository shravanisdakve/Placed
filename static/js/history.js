/* /history — renders stored predictions as analytics widgets + a list. */
(function () {
  "use strict";

  const STREAM_NAMES = {
    1: "Electronics & Telecom",
    2: "Computer Science",
    3: "Information Technology",
    4: "Mechanical",
    5: "Electrical",
    6: "Civil",
  };

  const statsEl = document.querySelector("[data-stats]");
  const listEl = document.querySelector("[data-history-list]");
  const emptyEl = document.querySelector("[data-empty]");
  const clearBtn = document.querySelector("[data-clear]");

  function formatDate(ts) {
    return new Date(ts).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }

  function render() {
    const items = window.PlacementIQ.history.all();
    const isEmpty = items.length === 0;
    emptyEl.hidden = !isEmpty;
    clearBtn.hidden = isEmpty;
    statsEl.hidden = isEmpty;
    if (isEmpty) {
      listEl.innerHTML = "";
      return;
    }
    renderStats(items);
    renderList(items);
  }

  function renderStats(items) {
    const avgProb = items.reduce((s, r) => s + r.probability, 0) / items.length;
    const best = items.reduce((a, b) => (b.probability > a.probability ? b : a), items[0]);
    const high = items.filter((r) => r.verdict === "High").length;
    const mod = items.filter((r) => r.verdict === "Moderate").length;
    const low = items.filter((r) => r.verdict === "Low").length;
    const avgCgpa = items.reduce((s, r) => s + (r.inputs ? r.inputs.cgpa : 0), 0) / items.length;
    const avgReadiness = items.reduce((s, r) => s + (r.readiness || 0), 0) / items.length;

    const stat = (label, value, sub) => `
      <div class="stat">
        <span class="stat__label">${label}</span>
        <strong class="stat__value">${value}</strong>
        <span class="stat__sub">${sub}</span>
      </div>`;

    statsEl.innerHTML = `
      <div class="stat stat--wide">
        <span class="stat__label">Predictions</span>
        <strong class="stat__value">${items.length}</strong>
        <span class="stat__sub">saved on this device</span>
      </div>
      ${stat("Avg. probability", `${avgProb.toFixed(0)}%`, "across all runs")}
      ${stat("Avg. readiness", `${avgReadiness.toFixed(0)}/100`, "blends profile + confidence")}
      ${stat("Avg. CGPA", avgCgpa.toFixed(2), "of predicted profiles")}
      ${stat("Best result", `${best.probability.toFixed(0)}%`, `${best.verdict} chance`)}
      <div class="stat stat--wide">
        <span class="stat__label">Outcome mix</span>
        <div class="mix">
          <span class="mix__seg" style="flex:${high};background:var(--success)" title="High">${high} High</span>
          <span class="mix__seg" style="flex:${mod};background:var(--warning)" title="Moderate">${mod} Moderate</span>
          <span class="mix__seg" style="flex:${low};background:var(--danger)" title="Low">${low} Low</span>
        </div>
        <div class="mix__legend">
          <span><i style="background:var(--success)"></i>High</span>
          <span><i style="background:var(--warning)"></i>Moderate</span>
          <span><i style="background:var(--danger)"></i>Low</span>
        </div>
      </div>`;
  }

  function readinessClass(tier) {
    return (tier || "low").toLowerCase();
  }

  function detailMarkup(r) {
    const inputs = r.inputs || {};
    const rows = [
      ["Age", `${inputs.age} years`],
      ["Gender", inputs.gender === 1 ? "Male" : "Female"],
      ["Stream", STREAM_NAMES[inputs.stream] || r.stream_label || "—"],
      ["Internships", `${inputs.internships} internship${inputs.internships === 1 ? "" : "s"}`],
      ["CGPA", `${Number(inputs.cgpa).toFixed(1)} / 10`],
      ["Residence", inputs.hostel === 1 ? "Hosteller" : "Day scholar"],
      ["Backlogs", inputs.backlogs === 0 ? "None" : `${inputs.backlogs}+`],
    ];
    return `
      <div class="detail__stats">
        <div class="detail__stat">
          <span class="detail__label">Probability</span>
          <strong>${Number(r.probability).toFixed(0)}%</strong>
          <div class="detail__bar"><i style="width:${Number(r.probability).toFixed(0)}%"></i></div>
        </div>
        <div class="detail__stat">
          <span class="detail__label">Readiness</span>
          <strong>${Number(r.readiness || 0).toFixed(0)}/100</strong>
          <div class="detail__bar detail__bar--readiness"><i style="width:${Number(r.readiness || 0).toFixed(0)}%"></i></div>
        </div>
        <div class="detail__stat">
          <span class="detail__label">Confidence</span>
          <strong>${Number(r.confidence || 0).toFixed(0)}%</strong>
          <div class="detail__bar detail__bar--accent"><i style="width:${Number(r.confidence || 0).toFixed(0)}%"></i></div>
        </div>
      </div>
      <dl class="detail__profile">
        ${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}
      </dl>`;
  }

  function renderList(items) {
    listEl.innerHTML = items
      .map((r) => {
        const inputs = r.inputs || {};
        const when = formatDate(r.ts);
        const meta = [
          inputs.cgpa !== undefined ? `${Number(inputs.cgpa).toFixed(1)} CGPA` : null,
          STREAM_NAMES[inputs.stream] || r.stream_label || null,
          inputs.internships !== undefined ? `${inputs.internships} internship${inputs.internships === 1 ? "" : "s"}` : null,
        ]
          .filter(Boolean)
          .join(" · ");
        return `
          <li class="entry">
            <span class="entry__badge badge badge--${r.verdict.toLowerCase()}">${r.verdict}</span>
            <div class="entry__body">
              <div class="entry__row">
                <strong class="entry__prob">${Number(r.probability).toFixed(0)}% placed</strong>
                <span class="entry__readiness readiness--${readinessClass(r.readiness_tier)}">${Number(r.readiness || 0).toFixed(0)} readiness</span>
                <time class="entry__date">${when}</time>
              </div>
              <p class="entry__meta">${meta}</p>
            </div>
            <div class="entry__actions">
              <button class="entry__btn" data-view="${r.id}" type="button" aria-expanded="false" aria-controls="detail-${r.id}">View</button>
              <button class="entry__btn entry__delete" data-remove="${r.id}" type="button">Delete</button>
            </div>
          </li>
          <li class="entry__detail" id="detail-${r.id}" data-detail="${r.id}" hidden>${detailMarkup(r)}</li>`;
      })
      .join("");

    listEl.querySelectorAll("[data-remove]").forEach((btn) =>
      btn.addEventListener("click", () => {
        window.PlacementIQ.history.remove(btn.dataset.remove);
        render();
      })
    );

    listEl.querySelectorAll("[data-view]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const detail = listEl.querySelector(`[data-detail="${btn.dataset.view}"]`);
        const open = !detail.hidden;
        detail.hidden = open;
        btn.setAttribute("aria-expanded", String(!open));
        btn.textContent = open ? "View" : "Hide";
      })
    );
  }

  clearBtn.addEventListener("click", () => {
    if (confirm("Clear your entire prediction history?")) {
      window.PlacementIQ.history.clear();
      render();
    }
  });

  render();
})();
