/**
 * The text "Copy diagnostics" puts on the clipboard (P1-23), and that the panel shows before it is
 * copied, so the person sees exactly what they would paste.
 *
 * It is a technical record for whoever reads the bug report, like a log line: fixed English keys,
 * values from the report's fixed sets and allowlists, never translated (Development.md §4.2 covers
 * text for users; this is data). As a last guard every line is printable ASCII: a character outside
 * it would mean a value slipped past its allowlist, and the line is replaced.
 */
import { FEATURES, type DiagnosticsReport } from './collect.ts';

const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;
export const DROPPED_LINE = '(line removed: unexpected characters)';

function yesNo(value: boolean | null): string {
  return value === null ? 'unknown' : value ? 'yes' : 'no';
}

function size(bytes: number | null): string {
  if (bytes === null) return 'unknown';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return unit === 0 ? `${String(Math.round(value))} B` : `${value.toFixed(1)} ${units[unit] ?? ''}`;
}

export function formatDiagnostics(report: DiagnosticsReport): string {
  const lines: string[] = [];
  const add = (key: string, value: string): void => {
    lines.push(`${key}: ${value}`);
  };

  lines.push(`AnyPDF diagnostics (schema ${String(report.schema)})`);
  add('collected', report.collectedAt);

  add('app.version', report.app.version);
  add('app.commit', report.app.commit);
  add('app.locale', report.app.locale);
  for (const engine of report.app.engines) add(`engine.${engine.id}`, engine.version);

  const b = report.browser;
  add('browser', `${b.name} ${b.major === null ? '?' : String(b.major)} (${b.engine})`);
  add('os', b.os);
  add('cpu.cores', b.cores === null ? 'unknown' : String(b.cores));
  add('installed-app', yesNo(b.installed));

  for (const feature of FEATURES) add(`feature.${feature}`, yesNo(report.features[feature]));

  const s = report.storage;
  add('storage.opfs', s.opfs);
  add('storage.persistence', s.persistence);
  add('storage.usage', `${size(s.usage)} of ${size(s.quota)} (${s.level})`);

  const p = report.packs;
  if (p.status !== 'ok') add('packs', p.status);
  else if (p.installed.length === 0) add('packs', 'none');
  else
    for (const pack of p.installed) add(`pack.${pack.id}`, `${pack.version} (${size(pack.bytes)})`);

  const w = report.serviceWorker;
  add('sw.supported', yesNo(w.supported));
  if (w.supported) {
    add('sw.controls-page', yesNo(w.controlled));
    add('sw.active', w.active ?? 'unknown');
    add('sw.waiting', yesNo(w.waiting));
    add('sw.installing', yesNo(w.installing));
  }

  for (const pool of report.jobs.pools) {
    add(
      `pool.${pool.name}`,
      `${String(pool.workers)} workers, ${String(pool.busy)} busy, ${String(pool.queued)} queued, ` +
        `${String(pool.spawned)} started, ${String(pool.terminated)} stopped`,
    );
  }
  if (report.jobs.recent.length === 0) add('jobs', 'none');
  for (const job of report.jobs.recent) {
    add(
      `job.${job.pool}.${job.op}`,
      `${String(job.count)} run, ${String(job.failed)} failed, ${String(job.cancelled)} cancelled, ` +
        `median ${String(job.medianRunMs)} ms, max ${String(job.maxRunMs)} ms`,
    );
  }

  if (report.errors.length === 0) add('errors', 'none');
  for (const error of report.errors) {
    add(
      `error.${error.source}.${error.code}`,
      `${String(error.count)}x, first ${error.first}, last ${error.last}`,
    );
  }

  return lines.map((line) => (PRINTABLE_ASCII.test(line) ? line : DROPPED_LINE)).join('\n');
}
