/**
 * Third-party notices (ADR-0003 §7, P1-18): everything the build ships that someone else wrote, with
 * its licence, copyright and notice texts, collected at build time from the sources of truth, never
 * written by hand:
 *
 * - **npm**: the production dependencies of `@anypdf/web`, followed through the workspace packages
 *   it depends on (their `dependencies` and installed `optionalDependencies`), with the licence and
 *   notice files of each package as installed. SPDX comes from the package, or from the licence gate's
 *   override in tools-cli/licence-policy.json.
 * - **engines**: the engines served under /engines/ (scripts/lib/engines.ts `SERVED_ENGINES`), with
 *   the licence record of wasm/manifest.json and the licence files the build serves next to them.
 * - **fonts**: every family in packages/tokens/fonts/manifest.json, with its OFL text from
 *   packages/tokens/fonts/licences/. Font names are read from the manifest, so no source file here or
 *   under src/ names a font (the token grep guard, ADR-0007 §6 question 1).
 * - **packs**: every component of every pack this build serves (scripts/lib/packs.ts), with the text
 *   of its `noticeFile` from the pack.
 * - **AnyPDF** itself: LICENSE and NOTICE at the repository root.
 *
 * The licences page (/{locale}/licenses/) and /third-party-licenses.txt are both rendered from
 * `collectThirdParty()`, through `virtual:anypdf/third-party` (`thirdPartyVitePlugin`).
 */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SERVED_ENGINES, servedEngineFiles, WASM_DIST } from './engines.ts';
import { packFileBytes, servedPacks, type ServedPack } from './packs.ts';

export const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

export type NoticeKind = 'anypdf' | 'engine' | 'font' | 'pack' | 'npm';
export const NOTICE_KINDS: readonly NoticeKind[] = ['anypdf', 'engine', 'font', 'pack', 'npm'];

export interface NoticeText {
  /** Where the text comes from: a file name inside the package, engine, font or pack. */
  readonly file: string;
  readonly text: string;
}

export interface Notice {
  readonly kind: NoticeKind;
  /** Stable key: `npm:react@19.3.1`, `engine:pdfium`, `font:<id>`, `pack:<id>:<component>`. */
  readonly key: string;
  /** Component name as its authors spell it. Data, not a UI string. */
  readonly name: string;
  readonly version: string;
  /** SPDX expression. */
  readonly spdx: string;
  /** Copyright lines, as the component states them. */
  readonly copyright: readonly string[];
  /** Upstream source (https), when known. */
  readonly source: string | undefined;
  /** How we changed it, when we did (fonts are subset; one is renamed). */
  readonly modification: string | undefined;
  /** For packs: the pack id. For a renamed font: the name it was published under. */
  readonly detail: string | undefined;
  /** Licence texts, verbatim. */
  readonly licences: readonly NoticeText[];
  /** NOTICE-type texts (Apache-2.0 §4(d), attributions), verbatim: shown on the page itself. */
  readonly notices: readonly NoticeText[];
  /** URLs of the licence files the site serves with the component (engines). */
  readonly servedFiles: readonly string[];
}

export interface ThirdParty {
  readonly notices: readonly Notice[];
  /** Ids of the packs the site serves, for Settings → Offline packs. */
  readonly packIds: readonly string[];
}

// --- npm ---------------------------------------------------------------------------------------

interface PackageJson {
  name?: string;
  version?: string;
  license?: unknown;
  licenses?: unknown;
  homepage?: unknown;
  repository?: unknown;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** Licence and notice files in a package's root, by the names packages use. */
const LICENCE_FILE = /^(?:licen[cs]e|copying|unlicense)(?:[-._].*)?$/i;
const NOTICE_FILE = /^(?:notice|authors|thirdpartynotices|third[-_]party[-_]notices)(?:[-._].*)?$/i;

export function packageTexts(dir: string): { licences: NoticeText[]; notices: NoticeText[] } {
  const licences: NoticeText[] = [];
  const notices: NoticeText[] = [];
  for (const file of readdirSync(dir).sort()) {
    const isLicence = LICENCE_FILE.test(file);
    const isNotice = NOTICE_FILE.test(file);
    if (!isLicence && !isNotice) continue;
    if (!statSync(join(dir, file)).isFile()) continue;
    const entry = { file, text: readFileSync(join(dir, file), 'utf8').trim() };
    (isLicence ? licences : notices).push(entry);
  }
  return { licences, notices };
}

/**
 * A copyright statement, from where it starts in the line ("MIT License Copyright (c) …" has one):
 * "Copyright" followed by (c), © or a year, or (c) or © and a year. Licence prose ("copyright license to…", "(c) You must retain…") and templates
 * ("Copyright [yyyy] [name of copyright owner]") are not statements.
 */
const COPYRIGHT_LINE = /(?:^|\s)((?:copyright\s*(?:\(c\)|©|\d{4})|(?:\(c\)|©)\s*\d{4}).*)$/i;

/** Copyright lines of a licence or notice text. */
export function copyrightLines(texts: readonly NoticeText[]): string[] {
  const lines = new Set<string>();
  for (const { text } of texts) {
    for (const raw of text.split('\n')) {
      const line = raw.trim().replace(/^[#*\s-]+/, '');
      const found = COPYRIGHT_LINE.exec(line)?.[1];
      if (found !== undefined && !found.includes('[')) lines.add(found.replace(/\s+/g, ' '));
    }
  }
  return [...lines];
}

function spdxOf(pkg: PackageJson): string {
  if (typeof pkg.license === 'string') return pkg.license;
  if (typeof pkg.license === 'object' && pkg.license !== null && 'type' in pkg.license)
    return String(pkg.license.type);
  if (Array.isArray(pkg.licenses))
    return pkg.licenses
      .map((l: unknown) =>
        typeof l === 'object' && l !== null && 'type' in l ? String(l.type) : String(l),
      )
      .join(' OR ');
  return 'UNKNOWN';
}

/** An https URL for the package's source, from `repository` or `homepage`. */
export function sourceUrlOf(pkg: PackageJson): string | undefined {
  const repo =
    typeof pkg.repository === 'string'
      ? pkg.repository
      : typeof pkg.repository === 'object' && pkg.repository !== null && 'url' in pkg.repository
        ? String(pkg.repository.url)
        : undefined;
  const candidates = [repo, typeof pkg.homepage === 'string' ? pkg.homepage : undefined];
  for (const c of candidates) {
    if (c === undefined) continue;
    const url = c
      .replace(/^git\+/, '')
      .replace(/^git:\/\//, 'https://')
      .replace(/^github:/, 'https://github.com/')
      .replace(/\.git$/, '');
    const shorthand = /^[\w.-]+\/[\w.-]+$/.test(url) ? `https://github.com/${url}` : url;
    if (shorthand.startsWith('https://')) return shorthand;
  }
  return undefined;
}

/** Node's lookup: `node_modules/<name>` in `from` or any parent, followed to its real path. */
function resolvePackage(name: string, from: string): string | undefined {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return realpathSync(candidate);
    if (dirname(dir) === dir) return undefined;
  }
}

interface LicencePolicy {
  packages: Record<string, { license: string } | string>;
}

function policyLicence(policy: LicencePolicy, name: string, version: string): string | undefined {
  const entry = policy.packages[`${name}@${version}`] ?? policy.packages[name];
  return typeof entry === 'object' ? entry.license : undefined;
}

export interface NpmPackage {
  readonly name: string;
  readonly version: string;
  readonly dir: string;
}

/**
 * Every third-party package reachable from `@anypdf/web`'s production dependencies. Workspace
 * packages (`@anypdf/*`, inside the repository) are followed but not listed: they are AnyPDF.
 */
export function shippedNpmPackages(
  appDir: string = join(REPO_ROOT, 'apps', 'web'),
  repoRoot: string = REPO_ROOT,
): NpmPackage[] {
  const found = new Map<string, NpmPackage>();
  const seen = new Set<string>();
  const visit = (dir: string): void => {
    if (seen.has(dir)) return;
    seen.add(dir);
    const pkg = readJson(join(dir, 'package.json')) as PackageJson;
    const inRepo = !relative(repoRoot, dir).startsWith('..') && !dir.includes('node_modules');
    if (!inRepo && pkg.name !== undefined && pkg.version !== undefined) {
      found.set(`${pkg.name}@${pkg.version}`, { name: pkg.name, version: pkg.version, dir });
    }
    const deps = Object.keys(pkg.dependencies ?? {});
    const optionals = Object.keys(pkg.optionalDependencies ?? {});
    for (const name of [...deps, ...optionals]) {
      const target = resolvePackage(name, dir);
      if (target === undefined) {
        if (optionals.includes(name)) continue;
        throw new Error(`${pkg.name ?? dir}: dependency ${name} is not installed`);
      }
      visit(target);
    }
  };
  visit(appDir);
  return [...found.values()].sort((a, b) =>
    `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`),
  );
}

export function npmNotices(
  packages: readonly NpmPackage[] = shippedNpmPackages(),
  policy: LicencePolicy = readJson(
    join(REPO_ROOT, 'tools-cli', 'licence-policy.json'),
  ) as LicencePolicy,
): Notice[] {
  return packages.map(({ name, version, dir }) => {
    const pkg = readJson(join(dir, 'package.json')) as PackageJson;
    const { licences, notices } = packageTexts(dir);
    return {
      kind: 'npm',
      key: `npm:${name}@${version}`,
      name,
      version,
      spdx: policyLicence(policy, name, version) ?? spdxOf(pkg),
      copyright: copyrightLines([...licences, ...notices]),
      source: sourceUrlOf(pkg),
      modification: undefined,
      detail: undefined,
      licences,
      notices,
      servedFiles: [],
    };
  });
}

// --- engines -----------------------------------------------------------------------------------

interface EngineManifestEntry {
  version: string;
  sources: { name: string; url: string; commit?: string }[];
  licence: { spdx: string; copyright: string; noticeFiles: string[]; modified: boolean };
}

export function engineNotices(
  distDir: string = WASM_DIST,
  manifestPath: string = join(REPO_ROOT, 'wasm', 'manifest.json'),
): Notice[] {
  const manifest = readJson(manifestPath) as { engines: Record<string, EngineManifestEntry> };
  const served = servedEngineFiles(distDir);
  return SERVED_ENGINES.map(({ engine }) => {
    const entry = manifest.engines[engine];
    if (entry === undefined) throw new Error(`wasm/manifest.json has no engine ${engine}`);
    const texts = entry.licence.noticeFiles.map((file) => ({
      file: file.replace(/^licenses\//, ''),
      text: readFileSync(join(distDir, engine, file), 'utf8').trim(),
    }));
    const isNotice = (t: NoticeText): boolean => /notice/i.test(t.file);
    return {
      kind: 'engine',
      key: `engine:${engine}`,
      name: engine,
      version: entry.version,
      spdx: entry.licence.spdx,
      copyright: entry.licence.copyright.split(/;\s*/).filter((s) => s.length > 0),
      source: entry.sources[0]?.url,
      modification: undefined,
      detail: undefined,
      licences: texts.filter((t) => !isNotice(t)),
      notices: texts.filter(isNotice),
      servedFiles: served
        .filter((f) => f.engine === engine && f.role === 'licence')
        .map((f) => f.url),
    };
  });
}

// --- fonts -------------------------------------------------------------------------------------

interface FontFamily {
  id: string;
  family: string;
  rename?: { from: string; to: string };
  licence: {
    spdx: string;
    version: string;
    copyright: string;
    upstream: string;
    modified: boolean;
    modification?: string;
  };
}

export function fontNotices(
  fontsDir: string = join(REPO_ROOT, 'packages', 'tokens', 'fonts'),
): Notice[] {
  const manifest = readJson(join(fontsDir, 'manifest.json')) as { families: FontFamily[] };
  return manifest.families.map((f) => {
    const file = `${f.id}.OFL.txt`;
    return {
      kind: 'font',
      key: `font:${f.id}`,
      name: f.family,
      version: f.licence.version,
      spdx: f.licence.spdx,
      copyright: [f.licence.copyright],
      source: f.licence.upstream,
      modification: f.licence.modified ? f.licence.modification : undefined,
      detail: f.rename?.from,
      licences: [{ file, text: readFileSync(join(fontsDir, 'licences', file), 'utf8').trim() }],
      notices: [],
      servedFiles: [],
    };
  });
}

// --- packs -------------------------------------------------------------------------------------

export function packNotices(packs: readonly ServedPack[] = servedPacks()): Notice[] {
  return packs.flatMap((pack) =>
    pack.manifest.licences.map((l) => ({
      kind: 'pack' as const,
      key: `pack:${pack.manifest.id}:${l.name}`,
      name: l.name,
      version: l.version,
      spdx: l.spdx,
      copyright: [l.copyright],
      source: l.sourceOfferUrl ?? l.sourceUrl,
      modification: undefined,
      detail: pack.manifest.id,
      licences: [
        {
          file: l.noticeFile,
          text: new TextDecoder().decode(packFileBytes(pack, l.noticeFile)).trim(),
        },
      ],
      notices: [
        ...(l.attribution === undefined ? [] : [{ file: 'attribution', text: l.attribution }]),
        ...(l.useRestrictions === undefined
          ? []
          : [{ file: 'use restrictions', text: l.useRestrictions }]),
      ],
      servedFiles: [],
    })),
  );
}

// --- AnyPDF ------------------------------------------------------------------------------------

export function anypdfNotice(repoRoot: string = REPO_ROOT): Notice {
  const version = (readJson(join(repoRoot, 'apps', 'web', 'package.json')) as PackageJson).version;
  const notice = { file: 'NOTICE', text: readFileSync(join(repoRoot, 'NOTICE'), 'utf8').trim() };
  return {
    kind: 'anypdf',
    key: 'anypdf',
    name: 'AnyPDF',
    version: version ?? '0.0.0',
    spdx: 'Apache-2.0',
    copyright: copyrightLines([notice]),
    source: 'https://github.com/vikas-kumawatt/AnyPDF',
    modification: undefined,
    detail: undefined,
    licences: [{ file: 'LICENSE', text: readFileSync(join(repoRoot, 'LICENSE'), 'utf8').trim() }],
    notices: [notice],
    servedFiles: [],
  };
}

export function collectThirdParty(): ThirdParty {
  const packs = servedPacks();
  return {
    notices: [
      anypdfNotice(),
      ...engineNotices(),
      ...fontNotices(),
      ...packNotices(packs),
      ...npmNotices(),
    ],
    packIds: packs.map((p) => p.manifest.id),
  };
}

// --- Vite -----------------------------------------------------------------------------------------

export const THIRD_PARTY_ID = 'virtual:anypdf/third-party';
const RESOLVED = `\0${THIRD_PARTY_ID}`;

/**
 * `virtual:anypdf/third-party` exports `thirdParty` (`ThirdParty`). Only build-time code imports
 * it (the licences page, the text file, the app pages for the pack list): it is never in a client
 * bundle.
 */
export function thirdPartyVitePlugin(collect: () => ThirdParty = collectThirdParty) {
  let source: string | undefined;
  return {
    name: 'anypdf:third-party',
    resolveId: (id: string) => (id === THIRD_PARTY_ID ? RESOLVED : undefined),
    load(id: string) {
      if (id !== RESOLVED) return undefined;
      source ??= `export const thirdParty = ${JSON.stringify(collect())};\n`;
      return source;
    },
  };
}
