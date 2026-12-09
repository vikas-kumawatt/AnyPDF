#!/usr/bin/env node
// @ts-check
/**
 * Licence gate: checks installed production dependencies against tools-cli/licence-policy.json
 * (ADR-0003, Development.md §6). Exits 1 on anything forbidden, unknown, needing an ADR, or
 * under a with-care licence without an entry in approvedWithCare.
 *
 * Usage:
 *   pnpm run licenses                 # production dependencies of every workspace package
 *   pnpm run licenses -- --dev        # also devDependencies (report only: they are never served)
 *   pnpm run licenses -- --input f.json   # check a saved `pnpm licenses list --json` output
 *
 * No dependencies: Node built-ins only, so the gate cannot itself pull in an unvetted licence.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

/** @typedef {'free' | 'with-care' | 'needs-adr' | 'forbidden' | 'unknown'} Category */
/**
 * @typedef {{
 *   categories: Record<'free' | 'with-care' | 'needs-adr' | 'forbidden', string[]>,
 *   exceptions: { allowed: string[] },
 *   aliases: Record<string, string>,
 *   packages: Record<string, { license: string, reason: string } | string>,
 *   denyPackages: Record<string, string>,
 *   approvedWithCare: Record<string, string>,
 *   ignorePackages: { prefixes: string[] },
 * }} Policy
 */
/** @typedef {{ name: string, version: string, license: string }} Dep */
/**
 * @typedef {{ dep: Dep, license: string, category: Category, ok: boolean, why: string }} Verdict
 */

/** Severity order: a higher number is worse. */
const RANK = /** @type {const} */ ({
  free: 0,
  'with-care': 1,
  'needs-adr': 2,
  unknown: 3,
  forbidden: 4,
});

/**
 * Split an SPDX expression into tokens.
 * @param {string} expr
 * @returns {string[]}
 */
export function tokenize(expr) {
  return expr
    .replace(/\(/g, ' ( ')
    .replace(/\)/g, ' ) ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);
}

/**
 * Category of a single licence ID, after aliases.
 * @param {string} id
 * @param {Policy} policy
 * @returns {Category}
 */
export function categoryOfId(id, policy) {
  const spdx = policy.aliases[id] ?? id;
  for (const cat of /** @type {const} */ (['forbidden', 'needs-adr', 'with-care', 'free'])) {
    if (policy.categories[cat].includes(spdx)) return cat;
  }
  return 'unknown';
}

/**
 * Evaluate an SPDX expression. OR takes the best option (we may choose), AND the worst
 * (every part applies), WITH keeps the base licence's category if the exception is known.
 * A malformed expression is unknown.
 * @param {string} expr
 * @param {Policy} policy
 * @returns {Category}
 */
export function evaluate(expr, policy) {
  const whole = policy.aliases[expr.trim()];
  if (whole !== undefined) return categoryOfId(whole, policy);
  const tokens = tokenize(expr);
  let pos = 0;

  /** @returns {Category} */
  const parseOr = () => {
    let best = parseAnd();
    while (tokens[pos]?.toUpperCase() === 'OR') {
      pos++;
      const next = parseAnd();
      if (RANK[next] < RANK[best]) best = next;
    }
    return best;
  };
  /** @returns {Category} */
  const parseAnd = () => {
    let worst = parseWith();
    while (tokens[pos]?.toUpperCase() === 'AND') {
      pos++;
      const next = parseWith();
      if (RANK[next] > RANK[worst]) worst = next;
    }
    return worst;
  };
  /** @returns {Category} */
  const parseWith = () => {
    const base = parseAtom();
    if (tokens[pos]?.toUpperCase() !== 'WITH') return base;
    pos++;
    const exception = tokens[pos++];
    if (exception === undefined || !policy.exceptions.allowed.includes(exception)) {
      return RANK[base] > RANK.unknown ? base : 'unknown';
    }
    return base;
  };
  /** @returns {Category} */
  const parseAtom = () => {
    const tok = tokens[pos++];
    if (tok === undefined) throw new Error('unexpected end');
    if (tok === '(') {
      const inner = parseOr();
      if (tokens[pos++] !== ')') throw new Error('missing )');
      return inner;
    }
    if (tok === ')' || ['AND', 'OR', 'WITH'].includes(tok.toUpperCase())) {
      throw new Error(`unexpected ${tok}`);
    }
    return categoryOfId(tok, policy);
  };

  try {
    const result = parseOr();
    if (pos !== tokens.length) return 'unknown';
    return result;
  } catch {
    return 'unknown';
  }
}

/**
 * Look up a per-package override by name@version, then name.
 * @param {Record<string, unknown>} table
 * @param {Dep} dep
 */
function lookup(table, dep) {
  return table[`${dep.name}@${dep.version}`] ?? table[dep.name];
}

/**
 * Check one dependency.
 * @param {Dep} dep
 * @param {Policy} policy
 * @returns {Verdict}
 */
export function check(dep, policy) {
  const denied = lookup(policy.denyPackages, dep);
  if (typeof denied === 'string') {
    return {
      dep,
      license: dep.license,
      category: 'forbidden',
      ok: false,
      why: `denied: ${denied}`,
    };
  }
  const override = lookup(policy.packages, dep);
  const license =
    typeof override === 'object' && override !== null && 'license' in override
      ? String(override.license)
      : dep.license;
  const category = evaluate(license, policy);
  switch (category) {
    case 'free':
      return { dep, license, category, ok: true, why: '' };
    case 'with-care': {
      const approved = lookup(policy.approvedWithCare, dep);
      return typeof approved === 'string'
        ? { dep, license, category, ok: true, why: approved }
        : {
            dep,
            license,
            category,
            ok: false,
            why: 'with-care licence: add the package to approvedWithCare with its ADR-0003 §4 condition',
          };
    }
    case 'needs-adr':
      return { dep, license, category, ok: false, why: 'needs an ADR before it can ship' };
    case 'forbidden':
      return { dep, license, category, ok: false, why: 'forbidden by ADR-0003 §6.2' };
    default:
      return {
        dep,
        license,
        category,
        ok: false,
        why: 'unknown licence: verify it and add an SPDX ID or a packages override',
      };
  }
}

/**
 * Flatten `pnpm licenses list --json` output into one entry per name@version.
 * pnpm prints plain text, not JSON, when there are no packages.
 * @param {string} raw
 * @returns {Dep[]}
 */
export function parsePnpmLicenses(raw) {
  const text = raw.trim();
  if (text === '' || !text.startsWith('{')) return [];
  /** @type {unknown} */
  const parsed = JSON.parse(text);
  const data =
    /** @type {Record<string, { name: string, versions: string[], license?: string }[]>} */ (
      parsed
    );
  /** @type {Map<string, Dep>} */
  const deps = new Map();
  for (const [groupLicense, pkgs] of Object.entries(data)) {
    for (const pkg of pkgs) {
      for (const version of pkg.versions) {
        const license = pkg.license ?? groupLicense;
        deps.set(`${pkg.name}@${version}`, { name: pkg.name, version, license });
      }
    }
  }
  return [...deps.values()].sort((a, b) =>
    `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`),
  );
}

/**
 * @param {Dep[]} deps
 * @param {Policy} policy
 * @returns {Verdict[]}
 */
export function checkAll(deps, policy) {
  return deps
    .filter((d) => !policy.ignorePackages.prefixes.some((p) => d.name.startsWith(p)))
    .map((d) => check(d, policy));
}

/** @returns {Policy} */
export function loadPolicy(
  path = resolve(dirname(fileURLToPath(import.meta.url)), '../licence-policy.json'),
) {
  /** @type {unknown} */
  const parsed = JSON.parse(readFileSync(path, 'utf8'));
  return /** @type {Policy} */ (parsed);
}

/** @param {string[]} argv */
function main(argv) {
  const policy = loadPolicy();
  const inputIdx = argv.indexOf('--input');
  const dev = argv.includes('--dev');
  const inputPath = inputIdx >= 0 ? argv[inputIdx + 1] : undefined;
  const raw =
    inputPath !== undefined
      ? readFileSync(inputPath, 'utf8')
      : execFileSync(
          'pnpm',
          ['licenses', 'list', '--json', '--recursive', ...(dev ? [] : ['--prod'])],
          {
            encoding: 'utf8',
            maxBuffer: 64 * 1024 * 1024,
          },
        );
  const verdicts = checkAll(parsePnpmLicenses(raw), policy);
  const failures = verdicts.filter((v) => !v.ok);
  const scope = dev ? 'production and development' : 'production';

  for (const v of verdicts.filter((x) => x.ok && x.category === 'with-care')) {
    console.log(`with care  ${v.dep.name}@${v.dep.version}  ${v.license}  (${v.why})`);
  }
  for (const v of failures) {
    console.error(
      `FAIL ${v.category.padEnd(9)} ${v.dep.name}@${v.dep.version}  ${v.license}  (${v.why})`,
    );
  }
  console.log(
    `licenses: ${String(verdicts.length)} ${scope} packages checked, ${String(failures.length)} failing (policy: tools-cli/licence-policy.json)`,
  );
  return failures.length === 0 || dev ? 0 : 1;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
