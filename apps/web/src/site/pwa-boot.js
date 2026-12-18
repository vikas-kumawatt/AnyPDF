/*
 * Service worker registration (P1-04, ADR-0009). Inlined in <head> of every page by src/site/pwa.ts,
 * so the first page a visitor opens, even one with no other script, installs the offline app. The CSP
 * allows it by hash (scripts/postbuild.ts). Block comments are stripped before inlining; keep it ES2019
 * and self-contained. The literals below must match src/pwa/config.ts (pwa.test.ts checks):
 * SW_URL, SW_SCOPE, SW_TRUSTED_TYPES_POLICY and SW_MESSAGE.cacheUrls.
 * - Under `require-trusted-types-for 'script'`, register() needs a TrustedScriptURL: the policy only
 *   ever passes the one URL.
 * - Registers after `load`, so installing never competes with the page itself.
 * - On the first visit nothing is controlled yet, so the page and the fonts it already loaded went past
 *   the worker. Once it is active, the page asks it to cache them (the precache has the rest).
 */
(function () {
  var sw = navigator.serviceWorker;
  if (!sw) return;
  var SW = '/sw.js';
  var tt = window.trustedTypes;
  function scriptUrl() {
    if (!tt || !tt.createPolicy) return SW;
    return tt
      .createPolicy('anypdf-sw', {
        createScriptURL: function (u) {
          if (u !== SW) throw new TypeError('anypdf-sw: ' + u);
          return u;
        },
      })
      .createScriptURL(SW);
  }
  function warm(reg) {
    var urls = [location.pathname];
    performance.getEntriesByType('resource').forEach(function (e) {
      var u = new URL(e.name);
      if (u.origin === location.origin && /^\/_astro\/[^/]+\.woff2$/.test(u.pathname)) {
        urls.push(u.pathname);
      }
    });
    if (reg.active) reg.active.postMessage({ type: 'CACHE_URLS', urls: urls });
  }
  window.addEventListener('load', function () {
    var first = !sw.controller;
    sw.register(scriptUrl(), { scope: '/' })
      .then(function () {
        return first ? sw.ready.then(warm) : undefined;
      })
      .catch(function () {});
  });
})();
