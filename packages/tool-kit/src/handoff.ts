/**
 * "Continue with…" (design.md §4.2): the outputs of one tool become the inputs of another. Tool
 * pages are separate documents, so the outputs travel through the app's file storage (OPFS, P1-06),
 * and a small record in `sessionStorage` (this tab only) tells the next page which files to take.
 * The next page opens them, removes them from storage, and clears the record. A record older than
 * `HANDOFF_TTL_MS`, or one for another tool, is discarded with its files.
 *
 * "Use in tool…" in the workspace (P1-25) hands over files that are already stored and belong to the
 * workspace (`handOffStored`): the record says `keep`, so the next page reads them and leaves them,
 * and a discarded record removes nothing. Only "Continue with…" copies are ever deleted.
 *
 * Nothing leaves the device; the record holds file ids, never names or contents.
 */

/** The part of `@anypdf/storage`'s FileRepository a hand-off needs. */
export interface HandoffFiles {
  put(input: { name: string; type: string; data: Blob }): Promise<{ id: string }>;
  open(id: string): Promise<File>;
  remove(id: string): Promise<void>;
}

export type SessionStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const HANDOFF_KEY = 'anypdf.handoff';
export const HANDOFF_TTL_MS = 10 * 60 * 1000;

interface HandoffRecord {
  readonly v: 1;
  readonly from: string;
  readonly to: string;
  readonly ids: readonly string[];
  readonly at: number;
  /** The files are the workspace's own (`handOffStored`): read them, never remove them. */
  readonly keep?: true;
}

function readRecord(session: SessionStore): HandoffRecord | undefined {
  try {
    const raw = session.getItem(HANDOFF_KEY);
    if (raw === null) return undefined;
    const record = JSON.parse(raw) as Partial<HandoffRecord>;
    const keep: unknown = record.keep;
    if (
      record.v === 1 &&
      typeof record.to === 'string' &&
      typeof record.from === 'string' &&
      typeof record.at === 'number' &&
      Array.isArray(record.ids) &&
      record.ids.every((id) => typeof id === 'string') &&
      (keep === undefined || keep === true)
    ) {
      return record as HandoffRecord;
    }
  } catch {
    // Not ours or damaged: dropped below.
  }
  session.removeItem(HANDOFF_KEY);
  return undefined;
}

/** True if this tab has a hand-off waiting (cheap: no storage is opened). */
export function hasHandoff(session: SessionStore): boolean {
  try {
    return session.getItem(HANDOFF_KEY) !== null;
  } catch {
    return false;
  }
}

/** Stores the outputs and records them for `to`. Replaces (and cleans up) any earlier hand-off. */
export async function handOff(
  files: HandoffFiles,
  session: SessionStore,
  from: string,
  to: string,
  outputs: readonly { name: string; type: string; blob: Blob }[],
  now: () => number = Date.now,
): Promise<void> {
  await discard(files, session);
  const ids: string[] = [];
  try {
    for (const output of outputs) {
      const record = await files.put({ name: output.name, type: output.type, data: output.blob });
      ids.push(record.id);
    }
    const record: HandoffRecord = { v: 1, from, to, ids, at: now() };
    session.setItem(HANDOFF_KEY, JSON.stringify(record));
  } catch (error) {
    await Promise.all(ids.map((id) => files.remove(id).catch(() => undefined)));
    throw error;
  }
}

/**
 * Hands files that are already in storage to `to` without copying them, and without giving them up:
 * the next page reads them and they stay where they are, with their versions ("Use in tool…" in the
 * workspace, P1-25). Replaces (and cleans up) any earlier hand-off.
 */
export async function handOffStored(
  files: HandoffFiles,
  session: SessionStore,
  from: string,
  to: string,
  ids: readonly string[],
  now: () => number = Date.now,
): Promise<void> {
  await discard(files, session);
  const record: HandoffRecord = { v: 1, from, to, ids: [...ids], at: now(), keep: true };
  session.setItem(HANDOFF_KEY, JSON.stringify(record));
}

export interface ReceivedHandoff {
  /** The tool that handed the files over, or the `from` given to `handOffStored`. */
  readonly from: string;
  /** In-memory copies: nothing the tool does to them touches storage. */
  readonly files: File[];
  /** True if the stored files were left in place (`handOffStored`). */
  readonly kept: boolean;
}

/**
 * The files handed to `toolId`. "Continue with…" copies are removed from storage once read; files
 * handed over with `handOffStored` are read and left alone. Empty if there is no hand-off for this
 * tool; a stale or foreign one is cleaned up.
 */
export async function receiveHandoff(
  files: HandoffFiles,
  session: SessionStore,
  toolId: string,
  now: () => number = Date.now,
): Promise<ReceivedHandoff | undefined> {
  const record = readRecord(session);
  if (record === undefined) return undefined;
  if (record.to !== toolId || now() - record.at > HANDOFF_TTL_MS || now() < record.at) {
    await discard(files, session);
    return undefined;
  }
  const opened: File[] = [];
  for (const id of record.ids) opened.push(await files.open(id));
  // Read the bytes before the stored copies go: an OPFS-backed File reads lazily.
  const copies = await Promise.all(
    opened.map(
      async (f) =>
        new File([await f.arrayBuffer()], f.name, { type: f.type, lastModified: f.lastModified }),
    ),
  );
  await discard(files, session);
  return { from: record.from, files: copies, kept: record.keep === true };
}

async function discard(files: HandoffFiles, session: SessionStore): Promise<void> {
  const record = readRecord(session);
  session.removeItem(HANDOFF_KEY);
  if (record === undefined || record.keep === true) return;
  await Promise.all(record.ids.map((id) => files.remove(id).catch(() => undefined)));
}
