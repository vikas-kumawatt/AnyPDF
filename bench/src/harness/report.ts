/**
 * Self-contained HTML report (no scripts, no external resources), monochrome like the product
 * UI. Developer tooling only: its strings are English and are not part of the i18n catalogue.
 */
import type { ResultRow, Results } from './types.ts';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = (v: number | undefined, digits = 3) =>
  v === undefined ? '' : Number.isInteger(v) ? String(v) : v.toFixed(digits);
const pct = (v: number | undefined) => (v === undefined ? '' : `${(v * 100).toFixed(1)}%`);

const CSS = `
:root{color-scheme:light dark;--fg:#111;--bg:#fff;--muted:#666;--line:#ccc;--soft:#f2f2f2}
@media (prefers-color-scheme:dark){:root{--fg:#eee;--bg:#111;--muted:#aaa;--line:#444;--soft:#1d1d1d}}
body{font:14px/1.45 system-ui,sans-serif;color:var(--fg);background:var(--bg);margin:2rem auto;max-width:72rem;padding:0 1rem}
h1{font-size:1.5rem;margin:0 0 .25rem}h2{font-size:1.15rem;margin:2rem 0 .5rem}
p.meta{color:var(--muted);margin:0 0 1rem}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
th,td{border-bottom:1px solid var(--line);padding:.3rem .5rem;text-align:left;vertical-align:top}
th{position:sticky;top:0;background:var(--bg)}td.n{text-align:right}
tr.bad td{background:var(--soft);font-weight:600}
details{margin:.5rem 0}summary{cursor:pointer}
.bar{display:inline-block;height:.6rem;background:var(--fg);vertical-align:middle;margin-right:.4rem}
code{font-family:ui-monospace,monospace}
`;

function rowTable(rows: readonly ResultRow[]): string {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r.metrics)))].sort();
  const head = `<tr><th>File</th><th>Category</th><th>Status</th><th>Score</th><th>Pass</th>${keys.map((k) => `<th>${esc(k)}</th>`).join('')}<th>ms</th><th>Note</th></tr>`;
  const body = rows
    .map((r) => {
      const bad = r.status === 'error' || r.pass === false;
      return `<tr${bad ? ' class="bad"' : ''}><td><code>${esc(r.id)}</code></td><td>${esc(r.category)}</td><td>${r.status}</td><td class="n">${fmt(r.score)}</td><td>${r.pass === undefined ? '' : r.pass ? 'yes' : 'no'}</td>${keys.map((k) => `<td class="n">${fmt(r.metrics[k])}</td>`).join('')}<td class="n">${r.ms.toFixed(1)}</td><td>${esc(r.error ?? r.note ?? '')}</td></tr>`;
    })
    .join('');
  return `<table>${head}${body}</table>`;
}

export function renderHtml(r: Results): string {
  const c = r.corpusCheck;
  const summary = r.summaries
    .map(
      (s) =>
        `<tr><td>${esc(s.adapter)}</td><td>${s.task}</td><td class="n">${String(s.files)}</td><td class="n">${String(s.ok)}</td><td class="n">${String(s.errors)}</td><td class="n">${String(s.unsupported)}</td><td>${s.meanScore === undefined ? '' : `<span class="bar" style="width:${(s.meanScore * 6).toFixed(2)}rem"></span>${fmt(s.meanScore)}`}</td><td class="n">${pct(s.passRate)}</td><td>${Object.entries(
          s.means,
        )
          .map(([k, v]) => `${esc(k)} ${fmt(v)}`)
          .join(
            ', ',
          )}</td><td class="n">${s.msP50.toFixed(1)}</td><td class="n">${s.msP95.toFixed(1)}</td></tr>`,
    )
    .join('');
  const details = r.summaries
    .map(
      (s) =>
        `<details><summary>${esc(s.adapter)} · ${s.task} (${String(s.files)} files)</summary>${rowTable(r.rows.filter((x) => x.adapter === s.adapter && x.task === s.task))}</details>`,
    )
    .join('');
  const list = (label: string, ids: string[]) =>
    ids.length
      ? `<p><strong>${label}:</strong> ${ids.map((i) => `<code>${esc(i)}</code>`).join(', ')}</p>`
      : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AnyPDF benchmark ${esc(r.startedAt.slice(0, 10))}</title><style>${CSS}</style></head><body>
<h1>AnyPDF benchmark</h1>
<p class="meta">Corpus ${esc(r.corpus)} (manifest ${esc(r.manifestSha256.slice(0, 12))}) · ${esc(r.startedAt)} · ${(r.durationMs / 1000).toFixed(1)} s · Node ${esc(r.environment.node)} ${esc(r.environment.platform)}/${esc(r.environment.arch)}${r.environment.gitCommit ? ` · commit ${esc(r.environment.gitCommit.slice(0, 12))}` : ''}</p>
<h2>Corpus check</h2>
<p>${String(c.checked)} of ${String(c.entries)} files present with a matching sha256.</p>
${list('Not built (generated, run pnpm bench:corpus --large)', c.notBuilt)}${list('Missing', c.missing)}${list('sha256 mismatch', c.mismatched)}
<h2>Adapters</h2>
<table><tr><th>Name</th><th>Version</th><th>Tasks</th><th>Description</th></tr>${r.adapters.map((a) => `<tr><td>${esc(a.name)}</td><td>${esc(a.version)}</td><td>${a.tasks.join(', ')}</td><td>${esc(a.description)}</td></tr>`).join('')}</table>
<h2>Summary</h2>
<table><tr><th>Adapter</th><th>Task</th><th>Files</th><th>OK</th><th>Errors</th><th>Unsupported</th><th>Mean score</th><th>Pass</th><th>Metric means</th><th>p50 ms</th><th>p95 ms</th></tr>${summary}</table>
<h2>Per file</h2>
${details}
</body></html>
`;
}
