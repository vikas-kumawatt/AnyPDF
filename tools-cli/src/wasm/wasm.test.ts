import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configScript } from './build.mjs';
import { parseArgs } from './cli.mjs';
import { assetBase } from './fetch.mjs';
import { canonicalJson, sha256, treeDigest } from './hash.mjs';
import {
  REPO_ROOT,
  assetName,
  inputHash,
  joinChunks,
  loadManifest,
  planChunks,
  releaseTag,
  validateManifest,
  type Manifest,
} from './manifest.mjs';

const manifest: Manifest = await loadManifest();

let tmp = '';
beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'anypdf-wasm-test-'));
});
afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe('canonicalJson', () => {
  it('sorts keys at every level, keeps array order and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, 1], c: undefined } })).toBe('{"a":{"d":[3,1]},"b":1}');
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
  });
});

describe('treeDigest', () => {
  it('depends on paths, content, the exec bit and symlinks, not on creation order', async () => {
    const a = join(tmp, 'a');
    const b = join(tmp, 'b');
    for (const [dir, order] of [
      [a, ['x', 'sub/y']],
      [b, ['sub/y', 'x']],
    ] as const) {
      await mkdir(join(dir, 'sub'), { recursive: true });
      for (const f of order) await writeFile(join(dir, f), f);
    }
    const base = await treeDigest(a);
    expect(await treeDigest(b)).toBe(base);

    await chmod(join(b, 'x'), 0o755);
    const exec = await treeDigest(b);
    expect(exec).not.toBe(base);

    await symlink('x', join(b, 'link'));
    expect(await treeDigest(b)).not.toBe(exec);

    await writeFile(join(a, 'x'), 'changed');
    expect(await treeDigest(a)).not.toBe(base);
  });
});

describe('chunks', () => {
  it('leaves small files whole and splits large ones under the limit', () => {
    const small = planChunks('a/b.wasm', new Uint8Array(10), 16);
    expect(small.file.chunks).toBeUndefined();
    expect(small.parts.map((p) => p.name)).toEqual(['a__b.wasm']);

    const data = Uint8Array.from({ length: 40 }, (_, i) => i);
    const { file, parts } = planChunks('soffice.wasm', data, 16);
    expect(file.name).toBe('soffice.wasm');
    expect(parts.map((p) => p.data.byteLength)).toEqual([16, 16, 8]);
    expect(file.chunks?.map((c) => c.name)).toEqual([
      'soffice.wasm.part000',
      'soffice.wasm.part001',
      'soffice.wasm.part002',
    ]);
    expect(
      joinChunks(
        file,
        parts.map((p) => p.data),
      ),
    ).toEqual(data);
  });

  it('rejects a corrupted, missing or reordered chunk', () => {
    const data = Uint8Array.from({ length: 40 }, (_, i) => i);
    const { file, parts } = planChunks('x', data, 16);
    const bytes = parts.map((p) => p.data);
    const bad = bytes.map((p) => p.slice());
    (bad[1] as Uint8Array)[0] = 255;
    expect(() => joinChunks(file, bad)).toThrow(/x.part001: sha256 mismatch/);
    expect(() => joinChunks(file, bytes.slice(0, 2))).toThrow(/expected 3 chunks/);
    expect(() => joinChunks(file, [bytes[1], bytes[0], bytes[2]] as Uint8Array[])).toThrow(
      /sha256 mismatch/,
    );
  });

  it('keeps every chunk of the real limit under Cloudflare Pages’ 25 MiB', () => {
    expect(manifest.chunkSize).toBeLessThanOrEqual(25 * 1024 * 1024);
  });
});

describe('inputHash', () => {
  const engine = manifest.engines['qpdf'];
  if (engine === undefined) throw new Error('qpdf missing from the manifest');
  const base = {
    name: 'qpdf',
    engine,
    recipeDigest: 'r',
    commonDigest: 'c',
    builder: { kind: 'docker' as const, id: 'img@sha256:1' },
  };

  it('is stable and changes with every input that affects the output', () => {
    const h = inputHash(base);
    expect(inputHash(base)).toBe(h);
    expect(inputHash({ ...base, recipeDigest: 'r2' })).not.toBe(h);
    expect(inputHash({ ...base, commonDigest: 'c2' })).not.toBe(h);
    expect(inputHash({ ...base, builder: { kind: 'local', id: 'emcc-7.0.4' } })).not.toBe(h);
    const flags = { ...engine, build: { ...engine.build, args: { cmake: ['-DFOO=1'], link: [] } } };
    expect(inputHash({ ...base, engine: flags })).not.toBe(h);
    const source = {
      ...engine,
      sources: engine.sources.map((s, i) => (i === 0 ? { ...s, sha256: '0'.repeat(64) } : s)),
    };
    expect(inputHash({ ...base, engine: source })).not.toBe(h);
  });

  it("ignores the heavy and network flags, which don't change the output", () => {
    const flagged = { ...engine, build: { ...engine.build, heavy: true, network: true } };
    expect(inputHash({ ...base, engine: flagged })).toBe(inputHash(base));
  });
});

describe('manifest', () => {
  it('is valid', () => {
    expect(validateManifest(manifest)).toEqual([]);
  });

  it('pins every source (sha256 for files, commit + tree digest for git)', () => {
    for (const [name, e] of Object.entries(manifest.engines)) {
      for (const s of e.sources) {
        const pin = s.type === 'git' ? s.treeSha256 : s.sha256;
        expect(pin, `${name}/${s.name}`).toMatch(/^[0-9a-f]{64}$/);
      }
    }
  });

  it('reports malformed entries', () => {
    const broken = structuredClone(manifest);
    broken.chunkSize = 30 * 1024 * 1024;
    const qpdf = broken.engines['qpdf'];
    if (qpdf?.sources[0] === undefined) throw new Error('qpdf missing');
    qpdf.sources[0].url = 'http://example.invalid/qpdf.tar.gz';
    qpdf.toolchain = 'emsdk-0.0.0';
    const errors = validateManifest(broken);
    expect(errors.join('\n')).toMatch(/chunkSize/);
    expect(errors.join('\n')).toMatch(/url must be https/);
    expect(errors.join('\n')).toMatch(/toolchain must name an entry/);
  });

  it('has a recipe folder for every engine, and a Dockerfile pinned to the manifest toolchain', async () => {
    for (const [name, e] of Object.entries(manifest.engines)) {
      const files = await readdir(join(REPO_ROOT, e.build.recipe));
      if (e.kind === 'vendored') continue;
      expect(files, name).toContain('build.sh');
      expect(files, name).toContain('Dockerfile');
      const tc = manifest.toolchains[e.toolchain ?? ''];
      if (tc === undefined) throw new Error(`${name}: no toolchain`);
      const dockerfile = await readFile(join(REPO_ROOT, e.build.recipe, 'Dockerfile'), 'utf8');
      const froms = [...dockerfile.matchAll(/^FROM (\S+)/gm)]
        .map((m) => m[1])
        .filter((f) => f !== 'scratch' && !f?.match(/^[a-z]+$/));
      expect(froms, name).toContain(`${tc.image}@${tc.digest}`);
      for (const f of froms)
        expect(f, `${name}: every FROM is pinned by digest`).toMatch(/@sha256:[0-9a-f]{64}$/);
    }
  });

  it('marks MPL and LGPL engines for a source offer (ADR-0003 §7)', () => {
    for (const [name, e] of Object.entries(manifest.engines)) {
      if (/MPL|LGPL/.test(e.licence.spdx)) expect(e.licence.sourceOffer, name).toBe(true);
    }
  });

  it('configures LibreOffice without its GPL parts and without Qt (register §3.3)', () => {
    const args = manifest.engines['libreoffice']?.build.args?.['configure'] ?? [];
    for (const flag of [
      '--disable-gui',
      '--disable-poppler',
      '--without-myspell-dicts',
      '--without-fonts',
      '--with-theme=colibre',
    ]) {
      expect(args).toContain(flag);
    }
    for (const forbidden of [
      '--enable-qt5',
      '--enable-qt6',
      '--enable-gui',
      '--with-myspell-dicts',
      '--enable-poppler',
    ]) {
      expect(args).not.toContain(forbidden);
    }
  });
});

describe('release naming', () => {
  it('builds tags, asset names and bases from the manifest templates', () => {
    const hash = sha256('x');
    expect(releaseTag(manifest, 'qpdf', '12.4.3', hash)).toBe(
      `wasm-qpdf-12.4.3-${hash.slice(0, 12)}`,
    );
    expect(assetName('licenses/qpdf-NOTICE.md')).toBe('licenses__qpdf-NOTICE.md');
    expect(assetBase(manifest, 'wasm-qpdf-1', null)).toBe(
      'https://github.com/vikas-kumawatt/AnyPDF/releases/download/wasm-qpdf-1/',
    );
    expect(assetBase(manifest, 'wasm-qpdf-1', 'http://127.0.0.1:8000')).toBe(
      'http://127.0.0.1:8000/wasm-qpdf-1/',
    );
    expect(assetBase(manifest, 'wasm-qpdf-1', '/tmp/rel')).toBe('/tmp/rel/wasm-qpdf-1');
  });
});

describe('configScript', () => {
  it('turns build.args into bash arrays and quotes every word', () => {
    const e = manifest.engines['libreoffice'];
    if (e === undefined) throw new Error('libreoffice missing');
    const script = configScript('libreoffice', e);
    expect(script).toContain("'--with-wasm-module=writer calc impress'");
    expect(script).toContain('ARGS_CONFIGURE=(');
    expect(script).toContain(`export SOURCE_DATE_EPOCH=${String(e.build.sourceDateEpoch)}`);
    const tricky = { ...e, build: { ...e.build, args: { link: ["it's"] } } };
    expect(configScript('x', tricky)).toContain(`ARGS_LINK=('it'\\''s')`);
  });
});

describe('parseArgs', () => {
  it('separates engines, flags and valued options', () => {
    const r = parseArgs(['qpdf', '--local', '--jobs', '2', '--', 'openjpeg']);
    expect(r.engines).toEqual(['qpdf', 'openjpeg']);
    expect([...r.flags]).toEqual(['--local']);
    expect(r.values.get('--jobs')).toBe('2');
    expect(() => parseArgs(['--nope'])).toThrow(/unknown option/);
    expect(() => parseArgs(['--from'])).toThrow(/needs a value/);
  });
});
