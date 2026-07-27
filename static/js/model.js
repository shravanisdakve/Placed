/* /model — renders model facts + feature importance from /api/model-info. */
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

  const metricsEl = document.querySelector("[data-metrics]");
  const importanceEl = document.querySelector("[data-importance]");
  const streamsEl = document.querySelector("[data-streams]");

  function showLoadError() {
    if (metricsEl) metricsEl.innerHTML = '<p class="card__sub">Could not load model details. Please refresh.</p>';
  }

  fetch("/api/model-info")
    .then((res) => (res.ok ? res.json() : Promise.reject()))
    .then((info) => {
      if (metricsEl) {
        const metric = (label, value, sub) => `
          <div class="metric">
            <span class="metric__label">${label}</span>
            <strong class="metric__value">${value}</strong>
            <span class="metric__sub">${sub}</span>
          </div>`;
        metricsEl.innerHTML =
          metric("Accuracy", `${info.accuracy}%`, "on held-out data") +
          metric("Training data", info.students.toLocaleString(), "campus placement records") +
          metric("Model", "Random Forest", `${info.estimators} trees`) +
          metric("Decision boundary", "50%", "placed vs. not placed");
      }

      if (importanceEl) {
        importanceEl.innerHTML = info.feature_importance
          .map((f) => {
            const pct = Math.round(f.weight * 100);
            return `
              <div class="imp__row">
                <div class="imp__head"><span>${f.feature}</span><span class="imp__pct">${pct}%</span></div>
                <div class="imp__bar"><i style="width:${pct}%"></i></div>
              </div>`;
          })
          .join("");
      }

      if (streamsEl) {
        streamsEl.innerHTML = Object.entries(info.dataset.stream_placed)
          .sort((a, b) => b[1] - a[1])
          .map(
            ([k, rate]) => `
              <div class="stream__row">
                <span class="stream__name">${STREAM_NAMES[k] || "Other"}</span>
                <div class="stream__bar"><i style="width:${rate}%"></i></div>
                <strong class="stream__pct">${rate}%</strong>
              </div>`
          )
          .join("");
      }
    })
    .catch(showLoadError);
})();
