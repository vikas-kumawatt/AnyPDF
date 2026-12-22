import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SERVED_ENGINES, WASM_DIST } from './engines.ts';
import { servedPacks } from './packs.ts';
import {
  collectThirdParty,
  copyrightLines,
  REPO_ROOT,
  shippedNpmPackages,
  sourceUrlOf,
} from './third-party.ts';
import { thirdPartyText } from './third-party-text.ts';

/**
 * Packages the licence gate lists (it reads every workspace package's production dependencies) that
 * the site does not ship, with the reason. Anything else on the gate's list must be on the licences
 * page, so a package added to a shipped workspace package can't be missed.
 */
const GATE_ONLY: Readonly<Record<string, string>> = {
  'postcss-value-parser': '@anypdf/lint-rules runs in lint, never in the site',
  '@types/react': 'type declarations (a peer of @anypdf/ui and tool-kit), no runtime code',
  csstype: 'type declarations, pulled in by @types/react',
  typescript: "an optional peer of i18next for its types; the site doesn't load it",
};

interface GateDep {
  name: string;
  version: string;
  license: string;
}
/** The licence gate (P0-02, tools-cli/src/licenses.mjs): the package list and verdicts CI's "Licence scan" uses. */
interface LicenceGate {
  parsePnpmLicenses: (raw: string) => GateDep[];
  loadPolicy: () => unknown;
  check: (dep: GateDep, policy: unknown) => { ok: boolean };
}
const GATE_MODULE = join(REPO_ROOT, 'tools-cli', 'src', 'licenses.mjs');

const enginesBuilt = SERVED_ENGINES.every((e) =>
  existsSync(join(WASM_DIST, e.engine, 'build-info.json')),
);

describe('copyright lines', () => {
  it('finds statements and skips licence prose and templates', () => {
    expect(
      copyrightLines([
        {
          file: 'LICENSE',
          text: [
            'MIT License Copyright (c) 2025 Someone <a@example.invalid>',
            'Copyright 2018 Google LLC',
            '   (c) 2014-2021 Adobe',
            'copyright license to reproduce, prepare Derivative Works of,',
            '(c) You must retain, in the Source form of any Derivative Works',
            'Copyright [yyyy] [name of copyright owner]',
            'The above copyright notice and this permission notice',
          ].join('\n'),
        },
      ]),
    ).toEqual([
      'Copyright (c) 2025 Someone <a@example.invalid>',
      'Copyright 2018 Google LLC',
      '(c) 2014-2021 Adobe',
    ]);
  });

  it('turns repository fields into https source links', () => {
    expect(sourceUrlOf({ repository: 'git+https://github.com/a/b.git' })).toBe(
      'https://github.com/a/b',
    );
    expect(sourceUrlOf({ repository: { url: 'git://github.com/a/b.git' } })).toBe(
      'https://github.com/a/b',
    );
    expect(sourceUrlOf({ repository: 'a/b' })).toBe('https://github.com/a/b');
    expect(sourceUrlOf({ homepage: 'http://example.invalid' })).toBeUndefined();
  });
});

describe.skipIf(!enginesBuilt)('third-party notices', () => {
  it('list every package of the licence gate that the site ships, and nothing it has not checked', async () => {
    const raw = execFileSync('pnpm', ['licenses', 'list', '--json', '--recursive', '--prod'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    const { check, loadPolicy, parsePnpmLicenses } = (await import(GATE_MODULE)) as LicenceGate;
    const gate = parsePnpmLicenses(raw);
    const policy = loadPolicy();
    const gateKeys = new Set(gate.map((d) => `${d.name}@${d.version}`));
    const shipped = shippedNpmPackages();
    const shippedKeys = new Set(shipped.map((p) => `${p.name}@${p.version}`));

    // Everything shipped was checked by the gate, and passes it.
    for (const p of shipped) {
      expect(gateKeys, `${p.name}@${p.version} is not in the gate's list`).toContain(
        `${p.name}@${p.version}`,
      );
    }
    for (const d of gate.filter((d) => shippedKeys.has(`${d.name}@${d.version}`))) {
      expect(check(d, policy).ok, `${d.name}@${d.version} fails the gate`).toBe(true);
    }
    // Everything on the gate's list is shipped, or is named in GATE_ONLY with its reason.
    const missing = gate
      .filter((d) => !shippedKeys.has(`${d.name}@${d.version}`))
      .map((d) => d.name)
      .filter((name) => !(name in GATE_ONLY));
    expect(missing).toEqual([]);

    const notices = collectThirdParty().notices.filter((n) => n.kind === 'npm');
    expect(notices.map((n) => n.key).sort()).toEqual(
      [...shippedKeys].map((k) => `npm:${k}`).sort(),
    );
    for (const n of notices)
      expect(n.licences.length, `${n.key} has no licence file`).toBeGreaterThan(0);
  });

  it('list every font of the font manifest with its OFL text, verbatim', () => {
    const fontsDir = join(REPO_ROOT, 'packages', 'tokens', 'fonts');
    const manifest = JSON.parse(readFileSync(join(fontsDir, 'manifest.json'), 'utf8')) as {
      families: { id: string; family: string; licence: { spdx: string; version: string } }[];
    };
    const fonts = collectThirdParty().notices.filter((n) => n.kind === 'font');
    expect(fonts.map((n) => n.key)).toEqual(manifest.families.map((f) => `font:${f.id}`));
    for (const f of manifest.families) {
      const n = fonts.find((x) => x.key === `font:${f.id}`);
      expect(n?.name).toBe(f.family);
      expect(n?.spdx).toBe(f.licence.spdx);
      expect(n?.version).toBe(f.licence.version);
      const text = readFileSync(join(fontsDir, 'licences', `${f.id}.OFL.txt`), 'utf8').trim();
      expect(n?.licences[0]?.text).toBe(text);
    }
  });

  it('list every served engine with the licence files served next to it', () => {
    const manifest = JSON.parse(readFileSync(join(REPO_ROOT, 'wasm', 'manifest.json'), 'utf8')) as {
      engines: Record<
        string,
        { version: string; licence: { spdx: string; noticeFiles: string[] } }
      >;
    };
    const engines = collectThirdParty().notices.filter((n) => n.kind === 'engine');
    expect(engines.map((n) => n.key)).toEqual(SERVED_ENGINES.map((e) => `engine:${e.engine}`));
    for (const spec of SERVED_ENGINES) {
      const entry = manifest.engines[spec.engine];
      const n = engines.find((x) => x.key === `engine:${spec.engine}`);
      expect(n?.spdx).toBe(entry?.licence.spdx);
      expect(n?.version).toBe(entry?.version);
      const texts = [...(n?.licences ?? []), ...(n?.notices ?? [])];
      expect(texts).toHaveLength(entry?.licence.noticeFiles.length ?? -1);
      const servedLicences = Object.values(spec.files).filter((r) => r === 'licence').length;
      expect(n?.servedFiles).toHaveLength(servedLicences);
    }
  });

  it('list every component of every served pack, with its notice file', () => {
    const packs = collectThirdParty().notices.filter((n) => n.kind === 'pack');
    const expected = servedPacks().flatMap((p) =>
      p.manifest.licences.map((l) => `pack:${p.manifest.id}:${l.name}`),
    );
    expect(packs.map((n) => n.key)).toEqual(expected);
    for (const n of packs) expect(n.licences[0]?.text.length).toBeGreaterThan(0);
  });

  it('put every licence and notice text in /third-party-licenses.txt', () => {
    const data = collectThirdParty();
    const text = thirdPartyText(data);
    for (const n of data.notices) {
      expect(text).toContain(`${n.name} ${n.version}`);
      for (const t of [...n.licences, ...n.notices]) expect(text).toContain(t.text);
    }
    expect(text).toContain(readFileSync(join(REPO_ROOT, 'LICENSE'), 'utf8').trim());
  });
});
