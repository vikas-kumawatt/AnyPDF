// P8-01 spike: summarises results/browser.json (all rounds) into results/summary.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RES = fileURLToPath(new URL('../results/', import.meta.url));
const b = JSON.parse(readFileSync(join(RES, 'browser.json'), 'utf8'));

const stats = (xs) => {
  const s = [...xs].sort((a, c) => a - c);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))];
  return {
    n: s.length,
    min: +s[0].toFixed(0),
    median: +q(0.5).toFixed(0),
    max: +s.at(-1).toFixed(0),
  };
};

const all = b.rounds.flatMap((r) => r.conversions);
const byFile = {};
for (const c of all) {
  const k = c.name;
  byFile[k] ??= { first: [], warm: [], load: [], export: [], pdfBytes: c.pdfBytes };
  (c.pass === 1 ? byFile[k].first : byFile[k].warm).push(c.totalMs);
  if (c.pass === 2) {
    byFile[k].load.push(c.loadMs);
    byFile[k].export.push(c.exportMs);
  }
}
const summary = {
  label: 'Measured',
  measured: b.measured,
  machine: b.machine,
  rounds: b.rounds.length,
  failures: all.filter((c) => !c.ok).length,
  coldStartReadyMs: stats(b.rounds.map((r) => r.boot.marks.ready)),
  coldStartMarksMs: Object.fromEntries(
    ['scriptLoaded', 'preRun', 'unoMain', 'ready'].map((k) => [
      k,
      stats(b.rounds.map((r) => r.boot.marks[k])),
    ]),
  ),
  firstConversionAfterBootMs: stats(b.rounds.map((r) => r.conversions[0].totalMs)),
  firstConversionFile: b.rounds[0].conversions[0].name,
  warmAllFilesMs: stats(all.filter((c) => c.pass === 2).map((c) => c.totalMs)),
  perFile: Object.fromEntries(
    Object.entries(byFile).map(([k, v]) => [
      k,
      {
        pass1: stats(v.first),
        warm: stats(v.warm),
        warmLoad: stats(v.load),
        warmExport: stats(v.export),
        pdfBytes: v.pdfBytes,
      },
    ]),
  ),
  jsHeapAfterBootBytes: stats(b.rounds.map((r) => r.heapAfterBoot)),
};
writeFileSync(join(RES, 'summary.json'), JSON.stringify(summary, null, 1) + '\n');
console.log(JSON.stringify(summary, null, 1));
