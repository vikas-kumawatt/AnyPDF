import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  EngineBuildMissing,
  enginesIntegration,
  enginesModule,
  enginesVitePlugin,
  hashedName,
  servedEngineFiles,
  servedEngines,
  VIRTUAL_ID,
} from './engines.ts';

const sha = (data: string) => createHash('sha256').update(data).digest('hex');

let dir: string | undefined;
afterEach(() => {
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

/** A fake wasm/dist with a PDFium build (synthetic bytes). */
function fakeDist(tamper = false): string {
  dir = mkdtempSync(join(tmpdir(), 'anypdf-engines-'));
  const files: Record<string, string> = {
    'embedpdf.browser.js': 'export default () => {};',
    'embedpdf.wasm': '\0asm-fake',
    'licenses/embedpdf-LICENSE': 'Apache License',
    'licenses/embedpdf-NOTICE.md': 'notice',
  };
  mkdirSync(join(dir, 'pdfium', 'licenses'), { recursive: true });
  for (const [file, data] of Object.entries(files)) writeFileSync(join(dir, 'pdfium', file), data);
  const outputs = Object.entries(files).map(([file, data]) => ({
    file,
    size: data.length,
    sha256: tamper && file.endsWith('.wasm') ? sha('other') : sha(data),
  }));
  writeFileSync(
    join(dir, 'pdfium', 'build-info.json'),
    JSON.stringify({ engine: 'pdfium', version: '3.6.0', outputs }),
  );
  return dir;
}

describe('engine serving', () => {
  it('names files by content hash, keeping the web extension', () => {
    const h = 'abcdef0123456789ffff';
    expect(hashedName('embedpdf.browser.js', h)).toBe('embedpdf.browser.abcdef0123456789.js');
    expect(hashedName('embedpdf.wasm', h)).toBe('embedpdf.abcdef0123456789.wasm');
    expect(hashedName('licenses/embedpdf-LICENSE', h)).toBe(
      'embedpdf-LICENSE.abcdef0123456789.txt',
    );
    expect(hashedName('licenses/embedpdf-NOTICE.md', h)).toBe(
      'embedpdf-NOTICE.abcdef0123456789.txt',
    );
  });

  it('lists the PDFium files under /engines/pdfium/ with their sha256', () => {
    const dist = fakeDist();
    const files = servedEngineFiles(dist);
    expect(files.map((f) => f.role)).toEqual(['glue', 'wasm', 'licence', 'licence']);
    for (const f of files)
      expect(f.url).toMatch(/^\/engines\/pdfium\/[\w.-]+\.[0-9a-f]{16}\.(js|wasm|txt)$/);
    const engines = servedEngines(files, dist);
    expect(engines['pdfium']).toEqual({
      version: '3.6.0',
      glue: files[0]?.url,
      wasm: files[1]?.url,
      licences: [files[2]?.url, files[3]?.url],
    });
    expect(enginesModule(engines)).toBe(`export const engines = ${JSON.stringify(engines)};\n`);
  });

  it('refuses a missing build with the command to run', () => {
    dir = mkdtempSync(join(tmpdir(), 'anypdf-engines-'));
    expect(() => servedEngineFiles(dir)).toThrow(EngineBuildMissing);
    expect(() => servedEngineFiles(dir)).toThrow(/pnpm wasm:build pdfium/);
  });

  it('lets `astro sync` run without a build, and stops dev and build early', () => {
    dir = mkdtempSync(join(tmpdir(), 'anypdf-engines-'));
    const setup = enginesIntegration(dir).hooks['astro:config:setup'];
    if (setup === undefined) throw new Error('no astro:config:setup hook');
    const run = (command: 'sync' | 'build' | 'dev'): unknown[] => {
      const plugins: unknown[] = [];
      const updateConfig = (config: { vite?: { plugins?: unknown[] } }) => {
        plugins.push(...(config.vite?.plugins ?? []));
      };
      // Only the fields the hook reads; the hook is synchronous.
      void setup({ command, updateConfig } as unknown as Parameters<typeof setup>[0]);
      return plugins;
    };
    expect(run('sync')).toHaveLength(1);
    expect(() => run('build')).toThrow(EngineBuildMissing);
    expect(() => run('dev')).toThrow(EngineBuildMissing);
  });

  it('refuses a file that differs from its recorded sha256', () => {
    expect(() => servedEngineFiles(fakeDist(true))).toThrow(/does not match/);
  });

  it('serves the virtual module', () => {
    const plugin = enginesVitePlugin(fakeDist());
    const id = plugin.resolveId(VIRTUAL_ID);
    expect(id).toBeDefined();
    expect(plugin.resolveId('other')).toBeUndefined();
    expect(plugin.load(id ?? '')).toMatch(/^export const engines = \{"pdfium":/);
  });
});
