import { describe, expect, it } from 'vitest';
import {
  HANDOFF_KEY,
  HANDOFF_TTL_MS,
  handOff,
  handOffStored,
  hasHandoff,
  receiveHandoff,
  type HandoffFiles,
  type SessionStore,
} from './handoff';

function fakes() {
  const stored = new Map<string, File>();
  let next = 1;
  const files: HandoffFiles = {
    put: ({ name, type, data }) => {
      const id = `f${String(next++)}`;
      stored.set(id, new File([data], name, { type }));
      return Promise.resolve({ id });
    },
    open: (id) => {
      const f = stored.get(id);
      return f === undefined ? Promise.reject(new Error('not-found')) : Promise.resolve(f);
    },
    remove: (id) => {
      stored.delete(id);
      return Promise.resolve();
    },
  };
  const data = new Map<string, string>();
  const session: SessionStore = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  };
  return { stored, files, session, data };
}

const outputs = [
  { name: 'a-merged.pdf', type: 'application/pdf', blob: new Blob(['%PDF-a']) },
  { name: 'b.pdf', type: 'application/pdf', blob: new Blob(['%PDF-b']) },
];

describe('Continue with… hand-off', () => {
  it('passes the outputs to the next tool once, then removes them from storage', async () => {
    const f = fakes();
    await handOff(f.files, f.session, 'ORG-01', 'ORG-06', outputs, () => 1000);
    expect(hasHandoff(f.session)).toBe(true);
    expect(f.stored.size).toBe(2);
    const got = await receiveHandoff(f.files, f.session, 'ORG-06', () => 2000);
    expect(got?.from).toBe('ORG-01');
    expect(got?.files.map((x) => x.name)).toEqual(['a-merged.pdf', 'b.pdf']);
    expect(await got?.files[1]?.text()).toBe('%PDF-b');
    expect(f.stored.size).toBe(0);
    expect(hasHandoff(f.session)).toBe(false);
    expect(await receiveHandoff(f.files, f.session, 'ORG-06')).toBeUndefined();
  });

  it('discards a hand-off for another tool, a stale one and a damaged record', async () => {
    const f = fakes();
    await handOff(f.files, f.session, 'ORG-01', 'ORG-06', outputs, () => 0);
    expect(await receiveHandoff(f.files, f.session, 'OPT-01', () => 1)).toBeUndefined();
    expect(f.stored.size).toBe(0);

    await handOff(f.files, f.session, 'ORG-01', 'ORG-06', outputs, () => 0);
    expect(
      await receiveHandoff(f.files, f.session, 'ORG-06', () => HANDOFF_TTL_MS + 1),
    ).toBeUndefined();
    expect(f.stored.size).toBe(0);

    f.data.set(HANDOFF_KEY, '{"v":2}');
    expect(await receiveHandoff(f.files, f.session, 'ORG-06')).toBeUndefined();
    expect(f.data.has(HANDOFF_KEY)).toBe(false);
  });

  it('replaces an earlier hand-off and cleans up after a failed store', async () => {
    const f = fakes();
    await handOff(f.files, f.session, 'ORG-01', 'ORG-06', outputs);
    await handOff(f.files, f.session, 'ORG-01', 'ORG-06', outputs.slice(0, 1));
    expect(f.stored.size).toBe(1);

    let calls = 0;
    const failing: HandoffFiles = {
      ...f.files,
      put: (input) => (++calls === 2 ? Promise.reject(new Error('quota')) : f.files.put(input)),
    };
    await expect(handOff(failing, f.session, 'ORG-01', 'ORG-06', outputs)).rejects.toThrow('quota');
    expect(f.stored.size).toBe(0);
    expect(hasHandoff(f.session)).toBe(false);
  });

  it('hands stored files over without removing them, and a discarded record removes nothing', async () => {
    const f = fakes();
    const { id } = await f.files.put({
      name: 'kept.pdf',
      type: 'application/pdf',
      data: new Blob(['%PDF-kept']),
    });
    await handOffStored(f.files, f.session, 'workspace', 'ORG-06', [id], () => 1000);
    expect(hasHandoff(f.session)).toBe(true);
    const got = await receiveHandoff(f.files, f.session, 'ORG-06', () => 2000);
    expect(got).toMatchObject({ from: 'workspace', kept: true });
    expect(await got?.files[0]?.text()).toBe('%PDF-kept');
    expect([...f.stored.keys()]).toEqual([id]);
    expect(hasHandoff(f.session)).toBe(false);

    // For another tool, stale, or replaced by a new hand-off: the record goes, the file stays.
    await handOffStored(f.files, f.session, 'workspace', 'ORG-06', [id], () => 0);
    expect(await receiveHandoff(f.files, f.session, 'ORG-01', () => 1)).toBeUndefined();
    await handOffStored(f.files, f.session, 'workspace', 'ORG-06', [id], () => 0);
    expect(
      await receiveHandoff(f.files, f.session, 'ORG-06', () => HANDOFF_TTL_MS + 1),
    ).toBeUndefined();
    await handOffStored(f.files, f.session, 'workspace', 'ORG-06', [id]);
    await handOff(f.files, f.session, 'ORG-01', 'ORG-06', outputs);
    expect(f.stored.has(id)).toBe(true);

    // A "Continue with…" hand-off replaced by a stored one is still cleaned up.
    await handOffStored(f.files, f.session, 'workspace', 'ORG-06', [id]);
    expect([...f.stored.keys()]).toEqual([id]);
  });

  it('reports "Continue with…" copies as not kept, and refuses a record with a bad keep flag', async () => {
    const f = fakes();
    await handOff(f.files, f.session, 'ORG-01', 'ORG-06', outputs);
    expect((await receiveHandoff(f.files, f.session, 'ORG-06'))?.kept).toBe(false);

    f.data.set(
      HANDOFF_KEY,
      JSON.stringify({ v: 1, from: 'a', to: 'ORG-06', ids: [], at: Date.now(), keep: 'yes' }),
    );
    expect(await receiveHandoff(f.files, f.session, 'ORG-06')).toBeUndefined();
  });
});
