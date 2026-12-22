/*
 * Drop guard for pages whose files are taken by an island that hydrates late (tool pages, `client:idle`;
 * P1-16, ADR-0001 §6). Inlined in the page by src/intake/early-drop.ts and allowed by its CSP hash
 * (scripts/postbuild.ts). Block comments are stripped before inlining; keep it ES2019 and self-contained.
 * Until the island listens (window.__anypdfIntakeReady), a file dropped on the page would replace the
 * page with the file: this stops that and keeps the files in window.__anypdfEarlyDrops, which
 * usePageIntake hands to the island when it starts. The literals must match early-drop-keys.ts.
 */
(function () {
  function files(e) {
    var t = e.dataTransfer;
    return t && Array.prototype.indexOf.call(t.types, 'Files') >= 0;
  }
  window.addEventListener('dragover', function (e) {
    if (!window.__anypdfIntakeReady && files(e)) e.preventDefault();
  });
  window.addEventListener('drop', function (e) {
    if (window.__anypdfIntakeReady || !files(e)) return;
    e.preventDefault();
    var list = window.__anypdfEarlyDrops || (window.__anypdfEarlyDrops = []);
    Array.prototype.forEach.call(e.dataTransfer.files, function (f) {
      list.push(f);
    });
  });
})();
