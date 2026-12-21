import { describe, expect, it } from 'vitest';
import * as z from 'zod/mini';
import {
  coerceOptions,
  defaultOptions,
  describeOptions,
  option,
  OptionsSchemaError,
  validateOptions,
} from './options';

const schema = z.object({
  angle: option(z._default(z.enum(['90', '180', '270']), '90'), { hint: true }),
  mode: z._default(z.enum(['a', 'b', 'c', 'd', 'e']), 'b'),
  keep: option(z._default(z.boolean(), true), { widget: 'checkbox', advanced: true }),
  quality: option(z._default(z.int().check(z.minimum(1), z.maximum(100)), 80), {
    widget: 'slider',
    unit: 'app.unit.percent',
  }),
  margin: z._default(z.number().check(z.minimum(0), z.multipleOf(0.5)), 0),
  title: z._default(z.string().check(z.maxLength(40)), ''),
});

describe('describeOptions', () => {
  it('reads every supported field with its widget, keys and limits, in order', () => {
    const fields = describeOptions('ORG-99', schema);
    expect(fields.map((f) => [f.name, f.kind, f.widget, f.advanced])).toEqual([
      ['angle', 'enum', 'segmented', false],
      ['mode', 'enum', 'select', false],
      ['keep', 'boolean', 'checkbox', true],
      ['quality', 'number', 'slider', false],
      ['margin', 'number', 'number', false],
      ['title', 'text', 'text', false],
    ]);
    const [angle, , keep, quality, margin, title] = fields;
    expect(angle).toMatchObject({
      labelKey: 'tools.ORG-99.options.angle.label',
      hintKey: 'tools.ORG-99.options.angle.hint',
      values: ['90', '180', '270'],
      valueKeys: [
        'tools.ORG-99.options.angle.values.90',
        'tools.ORG-99.options.angle.values.180',
        'tools.ORG-99.options.angle.values.270',
      ],
      defaultValue: '90',
    });
    expect(keep).toMatchObject({ hintKey: undefined, defaultValue: true });
    expect(quality).toMatchObject({
      min: 1,
      max: 100,
      step: 1,
      integer: true,
      unitKey: 'app.unit.percent',
    });
    expect(margin).toMatchObject({ min: 0, max: undefined, step: 0.5, integer: false });
    expect(title).toMatchObject({ maxLength: 40, defaultValue: '' });
  });

  it('refuses fields it cannot show, so a tool writes its own Options.tsx instead', () => {
    const cases = [
      z.object({ a: z.enum(['x']) }), // no default
      z.object({ a: z._default(z.array(z.string()), []) }),
      z.object({ a: option(z._default(z.boolean(), false), { widget: 'slider' }) }),
      z.object({ a: option(z._default(z.number(), 1), { widget: 'slider' }) }), // no bounds
      z.object({ a: z._default(z.number().check(z.gt(0)), 1) }),
      z.object({ a: z._default(z.string().check(z.minLength(1)), 'x') }),
    ];
    for (const s of cases) expect(() => describeOptions('ORG-99', s)).toThrow(OptionsSchemaError);
  });
});

describe('option values', () => {
  it('defaults every field', () => {
    expect(defaultOptions(schema)).toEqual({
      angle: '90',
      mode: 'b',
      keep: true,
      quality: 80,
      margin: 0,
      title: '',
    });
  });

  it('coerces stored values field by field and drops unknown ones', () => {
    expect(
      coerceOptions(schema, { angle: '180', quality: 500, keep: 'yes', extra: 1, title: 'ok' }),
    ).toEqual({ angle: '180', mode: 'b', keep: true, quality: 80, margin: 0, title: 'ok' });
    expect(coerceOptions(schema, 'garbage')).toEqual(defaultOptions(schema));
    expect(coerceOptions(schema, null)).toEqual(defaultOptions(schema));
  });

  it('validates strictly and names the failing fields', () => {
    expect(validateOptions(schema, { angle: '45', quality: 2.5 })).toEqual({
      ok: false,
      fields: ['angle', 'quality'],
    });
    expect(validateOptions(schema, { margin: 1.5 })).toMatchObject({
      ok: true,
      value: { margin: 1.5 },
    });
  });
});
