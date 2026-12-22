/**
 * The app shell's messages (build time): `common`, `app` and `ui`, plus only the `errors` messages
 * file intake shows (P1-16: `intake/unsupported-type` and its "Choose another file" button). The whole
 * `errors` namespace would add about 5.7 KiB gzip to every app page, and so to the precache.
 */
import type { IslandI18n, MessageTree } from '@anypdf/i18n';
import { getCatalogue, islandMessages } from '@anypdf/i18n/catalogues';

/** Paths under `errors` that intake's `ErrorPanel` reads. */
export const INTAKE_ERROR_PATHS = [
  ['copy', 'unsupportedType'],
  ['action', 'chooseAnotherFile'],
] as const;

function pick(tree: MessageTree, path: readonly string[]): MessageTree | string | undefined {
  let node: MessageTree | string | undefined = tree;
  for (const key of path) node = typeof node === 'object' ? node[key] : undefined;
  return node;
}

/** Sets `value` at `path` in `out`, making the branches on the way. */
function place(out: Record<string, unknown>, path: readonly string[], value: unknown): void {
  let node = out;
  path.forEach((key, i) => {
    if (i === path.length - 1) node[key] = value;
    else node = (node[key] ??= {}) as Record<string, unknown>;
  });
}

export function appShellMessages(code: string): IslandI18n {
  const base = islandMessages(code, ['common', 'app', 'ui']);
  const errors = getCatalogue(code).messages.errors;
  const picked: Record<string, unknown> = {};
  for (const path of INTAKE_ERROR_PATHS) {
    const value = pick(errors, path);
    if (value === undefined) throw new Error(`intake messages: errors.${path.join('.')} missing`);
    place(picked, path, value);
  }
  return { ...base, messages: { ...base.messages, errors: picked as MessageTree } };
}
