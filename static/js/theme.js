/* Theme & motion bootstrap — runs before first paint to avoid theme flash.
   Exposes window.PlacementIQ.settings for the settings page. */
(function () {
  var KEY = "placementiq:settings";
  var root = document.documentElement;

  function read() {
    try {
      return JSON.parse(localStorage.getItem(KEY) || "{}");
    } catch (_e) {
      return {};
    }
  }

  function media(query) {
    return window.matchMedia(query);
  }

  function apply() {
    var s = read();
    var theme = s.theme || "system";
    var dark = theme === "dark" || (theme === "system" && media("(prefers-color-scheme: dark)").matches);
    root.setAttribute("data-theme", dark ? "dark" : "light");

    var motion = s.motion || "system";
    var reduce = motion === "reduce" || (motion === "system" && media("(prefers-reduced-motion: reduce)").matches);
    root.setAttribute("data-motion", reduce ? "reduce" : "full");
  }

  apply();

  // Follow OS changes while the user stays on "system".
  media("(prefers-color-scheme: dark)").addEventListener("change", apply);
  media("(prefers-reduced-motion: reduce)").addEventListener("change", apply);

  window.PlacementIQ = window.PlacementIQ || {};
  window.PlacementIQ.settings = {
    get: read,
    set: function (patch) {
      var s = read();
      Object.assign(s, patch);
      try {
        localStorage.setItem(KEY, JSON.stringify(s));
      } catch (_e) {
        /* storage unavailable — ignore */
      }
      apply();
    },
  };
})();
