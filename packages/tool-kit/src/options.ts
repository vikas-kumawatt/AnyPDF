/**
 * Tool options: a zod object (zod/mini, about 6 KiB gzip against 20 for classic zod, which matters on
 * the tool page budget) that drives both validation and the generated form (architecture §6.1).
 *
 * ```ts
 * const options = z.object({
 *   angle: option(z._default(z.enum(['90', '180', '270']), '90'), { widget: 'segmented' }),
 *   quality: option(z._default(z.int().check(z.minimum(1), z.maximum(100)), 80), { widget: 'slider' }),
 * });
 * ```
 *
 * `describeOptions` reads the schema into a list of fields the form generator renders. Supported:
 * `boolean`, `enum`, `number` (with min, max, step and integer checks) and `string` (with max
 * length). Every field must have a default. Anything else throws, so a tool that needs more writes
 * its own `Options.tsx` (Development.md §5) instead of getting a broken form.
 *
 * Strings by convention, under the tool's namespace in `tools.json`:
 * `tools.<id>.options.<field>.label`, `.hint` (when `hint: true`) and `.values.<value>` for enums.
 */
import * as z from 'zod/mini';

/** The options of a tool: a zod/mini object. */
export type OptionsSchema = z.ZodMiniObject;

/** The values a schema describes. */
export type OptionsOf<S extends OptionsSchema> = z.infer<S>;

export type Widget =
  'toggle' | 'checkbox' | 'select' | 'radio' | 'segmented' | 'number' | 'slider' | 'text';

/** How a field is shown. Everything is optional; `describeOptions` picks sensible defaults. */
export interface OptionUi {
  readonly widget?: Widget;
  /** Shown only under "Advanced" (design.md §4.2). */
  readonly advanced?: boolean;
  /** The field has a hint at `tools.<id>.options.<field>.hint`. */
  readonly hint?: boolean;
  /** Number fields: the unit, as the key of an already translated word (`mm`, `%`). */
  readonly unit?: string;
}

const uiHints = new WeakMap<object, OptionUi>();

/** Attaches UI hints to one option's schema (the schema with its default). */
export function option<T extends z.ZodMiniType>(schema: T, ui: OptionUi): T {
  uiHints.set(schema, ui);
  return schema;
}

interface FieldBase {
  readonly name: string;
  readonly labelKey: string;
  readonly hintKey: string | undefined;
  readonly advanced: boolean;
}

export type FieldSpec =
  | (FieldBase & {
      readonly kind: 'boolean';
      readonly widget: 'toggle' | 'checkbox';
      readonly defaultValue: boolean;
    })
  | (FieldBase & {
      readonly kind: 'enum';
      readonly widget: 'select' | 'radio' | 'segmented';
      readonly values: readonly string[];
      /** `tools.<id>.options.<field>.values.<value>`, in the order of `values`. */
      readonly valueKeys: readonly string[];
      readonly defaultValue: string;
    })
  | (FieldBase & {
      readonly kind: 'number';
      readonly widget: 'number' | 'slider';
      readonly min: number | undefined;
      readonly max: number | undefined;
      readonly step: number | undefined;
      readonly integer: boolean;
      readonly unitKey: string | undefined;
      readonly defaultValue: number;
    })
  | (FieldBase & {
      readonly kind: 'text';
      readonly widget: 'text';
      readonly maxLength: number | undefined;
      readonly defaultValue: string;
    });

/** The bits of zod's internal definition this module reads (stable across zod 4 minor versions). */
interface Def {
  readonly type: string;
  readonly innerType?: { readonly _zod: { readonly def: Def } };
  readonly defaultValue?: unknown;
  readonly entries?: Readonly<Record<string, string | number>>;
  readonly checks?: readonly { readonly _zod: { readonly def: CheckDef } }[];
  readonly format?: string;
}

interface CheckDef {
  readonly check: string;
  readonly value?: number;
  readonly inclusive?: boolean;
  readonly maximum?: number;
}

function defOf(schema: z.core.$ZodType): Def {
  return (schema as unknown as { _zod: { def: Def } })._zod.def;
}

/** Thrown at build or test time when a manifest's options can't be turned into a form. */
export class OptionsSchemaError extends Error {
  override readonly name = 'OptionsSchemaError';
}

/** Reads the schema into form fields, in declaration order. Throws `OptionsSchemaError` for unsupported fields. */
export function describeOptions(toolId: string, schema: OptionsSchema): FieldSpec[] {
  const fields: FieldSpec[] = [];
  for (const [name, fieldSchema] of Object.entries(schema.shape)) {
    const ui = uiHints.get(fieldSchema) ?? {};
    const outer = defOf(fieldSchema);
    if (outer.type !== 'default' || outer.innerType === undefined) {
      throw new OptionsSchemaError(`${toolId} option "${name}" has no default (use z._default)`);
    }
    const def = outer.innerType._zod.def;
    const defaultValue = outer.defaultValue;
    const prefix = `tools.${toolId}.options.${name}`;
    const base: FieldBase = {
      name,
      labelKey: `${prefix}.label`,
      hintKey: ui.hint === true ? `${prefix}.hint` : undefined,
      advanced: ui.advanced === true,
    };
    const widget = ui.widget;
    switch (def.type) {
      case 'boolean': {
        if (widget !== undefined && widget !== 'toggle' && widget !== 'checkbox') {
          throw new OptionsSchemaError(
            `${toolId} option "${name}": ${widget} can't show a boolean`,
          );
        }
        fields.push({
          ...base,
          kind: 'boolean',
          widget: widget ?? 'toggle',
          defaultValue: defaultValue === true,
        });
        break;
      }
      case 'enum': {
        const values = Object.values(def.entries ?? {}).map(String);
        if (
          widget !== undefined &&
          widget !== 'select' &&
          widget !== 'radio' &&
          widget !== 'segmented'
        ) {
          throw new OptionsSchemaError(`${toolId} option "${name}": ${widget} can't show a choice`);
        }
        fields.push({
          ...base,
          kind: 'enum',
          widget: widget ?? (values.length <= 4 ? 'segmented' : 'select'),
          values,
          valueKeys: values.map((value) => `${prefix}.values.${value}`),
          defaultValue: String(defaultValue),
        });
        break;
      }
      case 'number': {
        let min: number | undefined;
        let max: number | undefined;
        let step: number | undefined;
        for (const check of def.checks ?? []) {
          const c = check._zod.def;
          if (c.check === 'greater_than' && c.inclusive === true) min = c.value;
          else if (c.check === 'less_than' && c.inclusive === true) max = c.value;
          else if (c.check === 'multiple_of') step = c.value;
          else
            throw new OptionsSchemaError(
              `${toolId} option "${name}": unsupported check ${c.check}`,
            );
        }
        const integer = def.format?.includes('int') === true;
        if (widget === 'slider' && (min === undefined || max === undefined)) {
          throw new OptionsSchemaError(
            `${toolId} option "${name}": a slider needs a minimum and maximum`,
          );
        }
        if (widget !== undefined && widget !== 'number' && widget !== 'slider') {
          throw new OptionsSchemaError(`${toolId} option "${name}": ${widget} can't show a number`);
        }
        fields.push({
          ...base,
          kind: 'number',
          widget: widget ?? 'number',
          min,
          max,
          step: step ?? (integer ? 1 : undefined),
          integer,
          unitKey: ui.unit,
          defaultValue: Number(defaultValue),
        });
        break;
      }
      case 'string': {
        let maxLength: number | undefined;
        for (const check of def.checks ?? []) {
          const c = check._zod.def;
          if (c.check === 'max_length') maxLength = c.maximum;
          else
            throw new OptionsSchemaError(
              `${toolId} option "${name}": unsupported check ${c.check}`,
            );
        }
        if (widget !== undefined && widget !== 'text') {
          throw new OptionsSchemaError(`${toolId} option "${name}": ${widget} can't show text`);
        }
        fields.push({
          ...base,
          kind: 'text',
          widget: 'text',
          maxLength,
          defaultValue: String(defaultValue),
        });
        break;
      }
      default:
        throw new OptionsSchemaError(
          `${toolId} option "${name}" is a ${def.type}: write a custom Options.tsx for it`,
        );
    }
  }
  return fields;
}

/** Every option at its default. */
export function defaultOptions<S extends OptionsSchema>(schema: S): OptionsOf<S> {
  return z.parse(schema, {});
}

/**
 * Valid options from anything (stored options from an older version of the tool, a preset, a
 * hand-off): fields that fail validation or are missing fall back to their defaults one by one,
 * unknown fields are dropped. Never throws.
 */
export function coerceOptions<S extends OptionsSchema>(schema: S, raw: unknown): OptionsOf<S> {
  const source: Readonly<Record<string, unknown>> =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const picked: Record<string, unknown> = {};
  for (const [name, fieldSchema] of Object.entries(schema.shape)) {
    if (!Object.hasOwn(source, name)) continue;
    const result = z.safeParse(fieldSchema, source[name]);
    if (result.success) picked[name] = result.data;
  }
  return z.parse(schema, picked);
}

/** Validates options strictly (the runner, before a job starts). */
export function validateOptions<S extends OptionsSchema>(
  schema: S,
  raw: unknown,
): { ok: true; value: OptionsOf<S> } | { ok: false; fields: string[] } {
  const result = z.safeParse(schema, raw);
  if (result.success) return { ok: true, value: result.data };
  const fields = [...new Set(result.error.issues.map((issue) => String(issue.path[0] ?? '')))];
  return { ok: false, fields };
}
