/**
 * Remembered options and named presets per tool (PRD R-C9), in `localStorage` under
 * `anypdf.tool.<id>`. Small JSON only; files never go here. "Clear everything" (P1-06) removes it.
 *
 * Everything read back is checked against the tool's current schema (`coerceOptions`), so options
 * saved by an older version of a tool can't break the form. Storage errors (private mode, quota) are
 * swallowed: presets are a convenience, never a reason for a tool to fail.
 */
import { patternProblem } from './naming';
import { coerceOptions, type OptionsOf, type OptionsSchema } from './options';

export interface ToolSettings<O> {
  readonly options: O;
  /** The output name pattern (R-C10); undefined = the tool's default. */
  readonly pattern: string | undefined;
}

export interface Preset<O> extends ToolSettings<O> {
  readonly name: string;
}

/** The part of the Web Storage API this module uses (tests pass a Map-backed fake). */
export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem'>;

interface Stored {
  readonly v: 1;
  readonly last?: { readonly options: unknown; readonly pattern?: string };
  readonly presets?: readonly {
    readonly name: string;
    readonly options: unknown;
    readonly pattern?: string;
  }[];
}

export const MAX_PRESETS = 20;
export const MAX_PRESET_NAME = 60;

export function storageKey(toolId: string): string {
  return `anypdf.tool.${toolId}`;
}

/** The browser's localStorage, or undefined where it is blocked (some private modes throw on access). */
export function browserStore(): KeyValueStore | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export class PresetStore<S extends OptionsSchema> {
  readonly #toolId: string;
  readonly #schema: S;
  readonly #store: KeyValueStore | undefined;

  constructor(toolId: string, schema: S, store: KeyValueStore | undefined = browserStore()) {
    this.#toolId = toolId;
    this.#schema = schema;
    this.#store = store;
  }

  #read(): Stored {
    try {
      const raw = this.#store?.getItem(storageKey(this.#toolId));
      if (raw === null || raw === undefined) return { v: 1 };
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null && (parsed as { v?: unknown }).v === 1) {
        return parsed as Stored;
      }
    } catch {
      // Unreadable or not JSON: start again.
    }
    return { v: 1 };
  }

  #write(next: Stored): boolean {
    try {
      this.#store?.setItem(storageKey(this.#toolId), JSON.stringify(next));
      return this.#store !== undefined;
    } catch {
      return false;
    }
  }

  #settings(raw: { options: unknown; pattern?: unknown }): ToolSettings<OptionsOf<S>> {
    const pattern =
      typeof raw.pattern === 'string' && patternProblem(raw.pattern) === undefined
        ? raw.pattern
        : undefined;
    return { options: coerceOptions(this.#schema, raw.options), pattern };
  }

  /** The options used last time, checked against the schema, or the defaults. */
  last(): ToolSettings<OptionsOf<S>> {
    const stored = this.#read().last;
    return this.#settings(stored ?? { options: {} });
  }

  /** Remembers the options of a run (called when a run starts). */
  remember(settings: ToolSettings<OptionsOf<S>>): boolean {
    const stored = this.#read();
    return this.#write({ ...stored, last: pack(settings) });
  }

  list(): Preset<OptionsOf<S>>[] {
    const out: Preset<OptionsOf<S>>[] = [];
    for (const preset of this.#read().presets ?? []) {
      if (typeof preset.name !== 'string' || preset.name.trim() === '') continue;
      out.push({ name: preset.name, ...this.#settings(preset) });
    }
    return out;
  }

  /**
   * Saves a named preset, replacing one with the same name (compared without case). Returns false if
   * the name is empty or too long, the list is full, or storage refused it.
   */
  save(name: string, settings: ToolSettings<OptionsOf<S>>): boolean {
    const clean = name.trim();
    if (clean === '' || clean.length > MAX_PRESET_NAME) return false;
    const stored = this.#read();
    const others = (stored.presets ?? []).filter(
      (p) => p.name.toLowerCase() !== clean.toLowerCase(),
    );
    if (others.length >= MAX_PRESETS) return false;
    return this.#write({ ...stored, presets: [...others, { name: clean, ...pack(settings) }] });
  }

  remove(name: string): boolean {
    const stored = this.#read();
    const presets = (stored.presets ?? []).filter((p) => p.name !== name);
    return this.#write({ ...stored, presets });
  }
}

function pack<O>(settings: ToolSettings<O>): { options: O; pattern?: string } {
  return settings.pattern === undefined
    ? { options: settings.options }
    : { options: settings.options, pattern: settings.pattern };
}
