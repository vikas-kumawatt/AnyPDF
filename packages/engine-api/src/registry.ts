/**
 * EngineRegistry: maps each role to the engines that provide it and loads them on demand
 * (architecture §4.2). Engines are registered as descriptors whose `load()` usually does a dynamic
 * `import()` of the adapter package, so no engine code or WASM is fetched until a tool needs it.
 *
 * - A load runs at most once at a time per engine, and its result is cached. Concurrent callers
 *   share it.
 * - A failed load is not cached: the next call tries again (the pack may since have been installed).
 * - A caller's AbortSignal stops that caller's wait, not the shared load.
 * - When several engines provide a role, the `prefer` option wins, then the highest `priority`,
 *   then the first registered. That is how ADR-0002's choice stays reversible per role.
 */
import { raceAbort, throwIfAborted } from './abort';
import type { EngineAdapter, RoleImplementations, RoleKey } from './engine';
import { EngineError, toEngineError } from './errors';

export interface EngineLoadContext {
  /** Aborted when the registry is disposed or the engine unregistered while loading. */
  readonly signal: AbortSignal;
}

export interface EngineDescriptor {
  readonly id: string;
  /** Roles the loaded adapter must provide. Checked after loading. */
  readonly roles: readonly RoleKey[];
  /** Higher wins when several engines provide a role. Default 0. */
  readonly priority?: number;
  /** Loads and initialises the engine. Called only when a role of this engine is first needed. */
  readonly load: (context: EngineLoadContext) => Promise<EngineAdapter>;
}

export interface EngineRegistryOptions {
  /** Engine id to use for a role, overriding priorities. */
  readonly prefer?: Readonly<Partial<Record<RoleKey, string>>>;
}

export interface ResolveOptions {
  /** Use this engine instead of the preferred one. It must provide the role. */
  readonly engineId?: string;
  readonly signal?: AbortSignal;
}

interface Entry {
  readonly descriptor: EngineDescriptor;
  readonly order: number;
  controller: AbortController;
  loading: Promise<EngineAdapter> | undefined;
  adapter: EngineAdapter | undefined;
}

export class EngineRegistry {
  readonly #entries = new Map<string, Entry>();
  readonly #prefer: Readonly<Partial<Record<RoleKey, string>>>;
  #order = 0;

  constructor(options: EngineRegistryOptions = {}) {
    this.#prefer = options.prefer ?? {};
  }

  /** Adds an engine. Nothing is loaded. Rejects a duplicate id with `invalid-argument`. */
  register(descriptor: EngineDescriptor): void {
    if (this.#entries.has(descriptor.id)) {
      throw new EngineError('invalid-argument', `Engine "${descriptor.id}" is already registered.`);
    }
    if (descriptor.roles.length === 0) {
      throw new EngineError('invalid-argument', `Engine "${descriptor.id}" declares no roles.`);
    }
    this.#entries.set(descriptor.id, {
      descriptor,
      order: this.#order++,
      controller: new AbortController(),
      loading: undefined,
      adapter: undefined,
    });
  }

  /** Removes an engine, aborting its load and disposing it if loaded. */
  async unregister(id: string): Promise<void> {
    const entry = this.#entries.get(id);
    if (entry === undefined) return;
    this.#entries.delete(id);
    await this.#unload(entry);
  }

  /** Registered engines that provide the role, best first. */
  providers(role: RoleKey): readonly EngineDescriptor[] {
    const preferred = this.#prefer[role];
    return [...this.#entries.values()]
      .filter((e) => e.descriptor.roles.includes(role))
      .sort(
        (a, b) =>
          Number(b.descriptor.id === preferred) - Number(a.descriptor.id === preferred) ||
          (b.descriptor.priority ?? 0) - (a.descriptor.priority ?? 0) ||
          a.order - b.order,
      )
      .map((e) => e.descriptor);
  }

  has(role: RoleKey): boolean {
    return this.providers(role).length > 0;
  }

  isLoaded(id: string): boolean {
    return this.#entries.get(id)?.adapter !== undefined;
  }

  /** Loads (once) and returns an engine by id. */
  async engine(
    id: string,
    options: { readonly signal?: AbortSignal } = {},
  ): Promise<EngineAdapter> {
    throwIfAborted(options.signal);
    const entry = this.#entries.get(id);
    if (entry === undefined) {
      throw new EngineError('engine-unavailable', `No engine "${id}" is registered.`, {
        engineId: id,
      });
    }
    if (entry.adapter !== undefined) return entry.adapter;
    if (entry.loading === undefined) {
      const loading: Promise<EngineAdapter> = this.#load(entry, entry.controller.signal).finally(
        () => {
          if (entry.loading === loading) entry.loading = undefined;
        },
      );
      entry.loading = loading;
    }
    return raceAbort(entry.loading, options.signal, id);
  }

  /** Loads and returns the engine that provides a role. Use it to get several roles sharing handles. */
  async engineFor(role: RoleKey, options: ResolveOptions = {}): Promise<EngineAdapter> {
    throwIfAborted(options.signal);
    const descriptor =
      options.engineId === undefined
        ? this.providers(role)[0]
        : this.providers(role).find((d) => d.id === options.engineId);
    if (descriptor === undefined) {
      throw new EngineError(
        'engine-unavailable',
        options.engineId === undefined
          ? `No engine provides the "${role}" role.`
          : `Engine "${options.engineId}" does not provide the "${role}" role.`,
        {
          details: { role },
          ...(options.engineId === undefined ? {} : { engineId: options.engineId }),
        },
      );
    }
    return this.engine(
      descriptor.id,
      options.signal === undefined ? {} : { signal: options.signal },
    );
  }

  /** Loads the engine that provides a role and returns that role's implementation. */
  async get<R extends RoleKey>(
    role: R,
    options: ResolveOptions = {},
  ): Promise<RoleImplementations[R]> {
    const adapter = await this.engineFor(role, options);
    const implementation = adapter.roles[role];
    if (implementation === undefined) {
      // #load checks declared roles, so this means the adapter removed a role after loading.
      throw new EngineError(
        'engine-unavailable',
        `Engine "${adapter.info.id}" lost the "${role}" role.`,
        {
          engineId: adapter.info.id,
        },
      );
    }
    return implementation;
  }

  /** Aborts pending loads and disposes every loaded engine. Registrations stay; engines reload on demand. */
  async dispose(): Promise<void> {
    await Promise.all([...this.#entries.values()].map((entry) => this.#unload(entry)));
  }

  async #load(entry: Entry, signal: AbortSignal): Promise<EngineAdapter> {
    const { descriptor } = entry;
    try {
      const adapter = await descriptor.load({ signal });
      if (signal.aborted) {
        await adapter.dispose().catch(() => undefined);
        throw new EngineError('aborted', `Loading engine "${descriptor.id}" was cancelled.`, {
          engineId: descriptor.id,
        });
      }
      const missing = descriptor.roles.filter((role) => adapter.roles[role] === undefined);
      if (adapter.info.id !== descriptor.id || missing.length > 0) {
        await adapter.dispose().catch(() => undefined);
        throw new EngineError(
          'engine-unavailable',
          adapter.info.id === descriptor.id
            ? `Engine "${descriptor.id}" does not provide the roles it declares: ${missing.join(', ')}.`
            : `Engine "${descriptor.id}" loaded an adapter with id "${adapter.info.id}".`,
          { engineId: descriptor.id },
        );
      }
      entry.adapter = adapter;
      return adapter;
    } catch (error) {
      const engineError = toEngineError(error, descriptor.id);
      if (engineError.code === 'aborted' || engineError.code === 'engine-unavailable')
        throw engineError;
      throw new EngineError('engine-unavailable', `Engine "${descriptor.id}" failed to load.`, {
        engineId: descriptor.id,
        details: { reason: engineError.code },
        cause: error,
      });
    }
  }

  async #unload(entry: Entry): Promise<void> {
    entry.controller.abort();
    entry.controller = new AbortController();
    entry.loading = undefined;
    const adapter = entry.adapter;
    entry.adapter = undefined;
    if (adapter !== undefined) await adapter.dispose();
  }
}
