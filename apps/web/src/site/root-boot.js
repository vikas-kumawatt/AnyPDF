/*
 * Root language chooser (P1-29, ADR-0008 §3 point 4 and §6 question 3). Inlined at the end of <body>
 * on `/` only, by pages/index.astro through src/site/locale-preference.ts; allowed by its CSP hash. It
 * touches no Trusted Types sink. Block comments are stripped before inlining; keep it ES2019.
 * 1. A saved language (localStorage, written by theme-boot.js when someone picks a language link)
 *    sends the person straight to that locale's home page. Crawlers never have one (Google's renderer
 *    clears storage between page loads), so they always get the chooser, never a redirect.
 * 2. Otherwise nothing moves: the best match from navigator.languages is only offered, by un-hiding
 *    the pre-rendered suggestion for that locale above the full list.
 * Keep the key in step with LOCALE_STORAGE_KEY.
 */
(function () {
  var KEY = 'anypdf.locale';
  function find(attr, value) {
    return value ? document.querySelector('[' + attr + '="' + value + '"]') : null;
  }
  var saved = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    /* Storage blocked: no saved language. */
  }
  var target = saved && /^[a-z0-9-]+$/.test(saved) ? find('data-locale-link', saved) : null;
  if (target) {
    location.replace(target.href);
    return;
  }
  var langs = navigator.languages || [navigator.language];
  for (var i = 0; i < langs.length; i++) {
    var want = String(langs[i]).toLowerCase();
    var tip = find('data-root-suggest', want) || find('data-root-primary', want.split('-')[0]);
    if (tip) {
      tip.removeAttribute('hidden');
      return;
    }
  }
})();
