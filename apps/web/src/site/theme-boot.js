/*
 * Theme boot (P1-02, PLAT-06). Inlined in <head> of every page by src/site/theme.ts, so it runs before
 * the first paint: no flash of the wrong theme. The CSP allows it by hash (scripts/postbuild.ts), and
 * it touches no Trusted Types sink. Block comments are stripped before inlining; keep it ES2019 and
 * self-contained. The preference ("light", "dark" or absent for "system") lives in localStorage
 * under the key below (keep in step with THEME_STORAGE_KEY); nothing leaves the device. It also wires
 * every [data-theme-control] <select> by delegation, follows the system setting while on "system", and
 * follows changes made in other tabs.
 */
(function () {
  var KEY = 'anypdf.theme';
  var root = document.documentElement;
  var media = window.matchMedia('(prefers-color-scheme: dark)');
  function valid(v) {
    return v === 'light' || v === 'dark' ? v : 'system';
  }
  function read() {
    try {
      return valid(localStorage.getItem(KEY));
    } catch {
      return 'system';
    }
  }
  function apply(pref) {
    root.setAttribute('data-theme', pref === 'system' ? (media.matches ? 'dark' : 'light') : pref);
    root.setAttribute('data-theme-preference', pref);
    var controls = document.querySelectorAll('[data-theme-control]');
    for (var i = 0; i < controls.length; i++) controls[i].value = pref;
  }
  apply(read());
  media.addEventListener('change', function () {
    apply(read());
  });
  window.addEventListener('storage', function (e) {
    if (e.key === KEY || e.key === null) apply(read());
  });
  document.addEventListener('DOMContentLoaded', function () {
    apply(read());
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!(t instanceof HTMLSelectElement) || !t.hasAttribute('data-theme-control')) return;
    var pref = valid(t.value);
    try {
      if (pref === 'system') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, pref);
    } catch {
      /* Storage blocked: the choice lasts for this page only. */
    }
    apply(pref);
  });
})();
