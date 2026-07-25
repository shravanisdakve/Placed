/* History + settings persistence. Adds to the window.PlacementIQ namespace
   created by theme.js (theme.js must load first). */
(function () {
  var KEY = "placementiq:history";
  var MAX_ENTRIES = 50;

  function read() {
    try {
      var raw = localStorage.getItem(KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (_e) {
      return [];
    }
  }

  function write(list) {
    try {
      localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_ENTRIES)));
    } catch (_e) {
      /* storage unavailable — ignore */
    }
  }

  function stamp(record) {
    return {
      id: "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      ts: Date.now(),
      ...record,
    };
  }

  window.PlacementIQ = window.PlacementIQ || {};
  window.PlacementIQ.history = {
    all: function () {
      return read();
    },
    save: function (record) {
      var list = read();
      list.unshift(stamp(record));
      write(list);
      return list[0];
    },
    remove: function (id) {
      write(read().filter(function (r) { return r.id !== id; }));
    },
    clear: function () {
      write([]);
    },
    count: function () {
      return read().length;
    },
  };

  window.PlacementIQ.settings = window.PlacementIQ.settings || {
    get: function () { return {}; },
    set: function () {},
  };
})();
