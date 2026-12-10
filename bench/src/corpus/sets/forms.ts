/**
 * AcroForm and XFA files for form filling (EDT-06), flattening (OPT-07) and the no-JavaScript
 * rule (ADR-0006). Field values are obviously fake (text.ts FAKE_PERSON).
 */
import { A4, pdfLiteral, type DocBuilder, type Page } from '../../gen/doc.ts';
import type { Ref } from '../../gen/pdf.ts';
import { Stream, bstr, flateStream, fmtNum, n, s, type Dict } from '../../gen/pdf.ts';
import { FAKE_PERSON } from '../../gen/text.ts';
import { at, utf8 } from '../../gen/util.ts';
import type { Spec, Truth } from '../types.ts';
import { gen, pdf } from './common.ts';

const G = gen('forms.ts');

const FF = {
  readOnly: 1,
  required: 1 << 1,
  multiline: 1 << 12,
  password: 1 << 13,
  noToggleToOff: 1 << 14,
  radio: 1 << 15,
  combo: 1 << 17,
  comb: 1 << 24,
};

class Form {
  readonly fields: Ref[] = [];
  readonly truth: NonNullable<Truth['fields']> = [];
  readonly helv: Ref;
  readonly zadb: Ref;
  readonly b: DocBuilder;
  readonly withAppearances: boolean;
  constructor(b: DocBuilder, withAppearances: boolean) {
    this.b = b;
    this.withAppearances = withAppearances;
    this.helv = b.doc.add({
      Type: n('Font'),
      Subtype: n('Type1'),
      BaseFont: n('Helvetica'),
      Encoding: n('WinAnsiEncoding'),
    });
    this.zadb = b.doc.add({ Type: n('Font'), Subtype: n('Type1'), BaseFont: n('ZapfDingbats') });
  }

  private ap(w: number, h: number, ops: string): Ref {
    return this.b.doc.add(
      flateStream(
        {
          Type: n('XObject'),
          Subtype: n('Form'),
          BBox: [0, 0, w, h],
          Resources: { Font: { Helv: this.helv, ZaDb: this.zadb } },
        },
        utf8(ops),
      ),
    );
  }

  label(p: Page, x: number, y: number, t: string) {
    p.fonts['Helv'] = this.helv;
    p.op(`BT /Helv 10 Tf ${fmtNum(x)} ${fmtNum(y)} Td ${pdfLiteral(t)} Tj ET`);
    p.truth.push(t);
  }

  private widget(p: Page, rect: number[], d: Dict): Ref {
    const r = this.b.doc.add({
      Type: n('Annot'),
      Subtype: n('Widget'),
      P: p.ref,
      Rect: rect,
      F: 4,
      ...d,
    });
    p.annots.push(r);
    return r;
  }

  text(
    p: Page,
    name: string,
    x: number,
    y: number,
    w: number,
    value = '',
    flags = 0,
    extra: Dict = {},
  ) {
    const h = flags & FF.multiline ? 60 : 20;
    const d: Dict = {
      FT: n('Tx'),
      T: s(name),
      DA: bstr('/Helv 10 Tf 0 g'),
      Ff: flags,
      MK: { BC: [0, 0, 0] },
      ...extra,
    };
    if (value) d['V'] = s(value);
    if (this.withAppearances) {
      d['AP'] = {
        N: this.ap(
          w,
          h,
          `/Tx BMC q BT /Helv 10 Tf 2 ${fmtNum(h - 14)} Td ${pdfLiteral(flags & FF.password ? '*'.repeat(value.length) : value)} Tj ET Q EMC`,
        ),
      };
    }
    this.fields.push(this.widget(p, [x, y, x + w, y + h], d));
    this.truth.push({
      name,
      type: flags & FF.password ? 'password' : flags & FF.multiline ? 'text-multiline' : 'text',
      value,
    });
  }

  checkbox(p: Page, name: string, x: number, y: number, on: boolean) {
    const d: Dict = {
      FT: n('Btn'),
      T: s(name),
      V: n(on ? 'Yes' : 'Off'),
      AS: n(on ? 'Yes' : 'Off'),
      DA: bstr('/ZaDb 0 Tf 0 g'),
      MK: { CA: s('4') },
    };
    if (this.withAppearances) {
      d['AP'] = {
        N: {
          Yes: this.ap(14, 14, 'q BT /ZaDb 12 Tf 1 2 Td (4) Tj ET Q 0.5 w 0.5 0.5 13 13 re S'),
          Off: this.ap(14, 14, '0.5 w 0.5 0.5 13 13 re S'),
        },
      };
    }
    this.fields.push(this.widget(p, [x, y, x + 14, y + 14], d));
    this.truth.push({ name, type: 'checkbox', value: on ? 'Yes' : 'Off' });
  }

  radio(p: Page, name: string, x: number, y: number, options: string[], chosen: string) {
    const parent = this.b.doc.alloc();
    const kids = options.map((o, i) => {
      const d: Dict = { Parent: parent, AS: n(o === chosen ? o : 'Off'), MK: { CA: s('l') } };
      if (this.withAppearances) {
        d['AP'] = {
          N: {
            [o]: this.ap(14, 14, 'q BT /ZaDb 10 Tf 2 3 Td (l) Tj ET Q'),
            Off: this.ap(14, 14, '0.5 w 1 1 12 12 re S'),
          },
        };
      }
      this.label(p, x + i * 90 + 18, y + 3, o);
      return this.widget(p, [x + i * 90, y, x + i * 90 + 14, y + 14], d);
    });
    this.b.doc.set(parent, {
      FT: n('Btn'),
      T: s(name),
      Ff: FF.radio | FF.noToggleToOff,
      V: n(chosen),
      Kids: kids,
      DA: bstr('/ZaDb 0 Tf 0 g'),
    });
    this.fields.push(parent);
    this.truth.push({ name, type: 'radio', value: chosen });
  }

  choice(
    p: Page,
    name: string,
    x: number,
    y: number,
    options: string[],
    value: string,
    combo: boolean,
  ) {
    const h = combo ? 20 : 60;
    const d: Dict = {
      FT: n('Ch'),
      T: s(name),
      Ff: combo ? FF.combo : 0,
      Opt: options.map((o) => s(o)),
      V: s(value),
      DA: bstr('/Helv 10 Tf 0 g'),
    };
    if (this.withAppearances) {
      d['AP'] = {
        N: this.ap(
          150,
          h,
          `/Tx BMC q BT /Helv 10 Tf 2 ${fmtNum(h - 14)} Td ${pdfLiteral(value)} Tj ET Q EMC`,
        ),
      };
    }
    this.fields.push(this.widget(p, [x, y, x + 150, y + h], d));
    this.truth.push({ name, type: combo ? 'combo' : 'list', value });
  }

  signature(p: Page, name: string, x: number, y: number) {
    this.fields.push(this.widget(p, [x, y, x + 200, y + 50], { FT: n('Sig'), T: s(name) }));
    this.truth.push({ name, type: 'signature' });
  }

  finish(extra: Dict = {}) {
    this.b.catalog['AcroForm'] = {
      Fields: this.fields,
      DA: bstr('/Helv 0 Tf 0 g'),
      DR: { Font: { Helv: this.helv, ZaDb: this.zadb } },
      ...(this.withAppearances ? {} : { NeedAppearances: true }),
      ...extra,
    };
  }
}

/** A registration-style form with every basic field type. */
function basicForm(b: DocBuilder, withAp: boolean, filled: boolean): Truth {
  const p = b.addPage(...A4);
  const f = new Form(b, withAp);
  f.label(p, 72, 790, 'Sample registration form (synthetic)');
  const rows: [string, string, string][] = [
    ['Name', 'name', FAKE_PERSON.name],
    ['Organisation', 'organisation', FAKE_PERSON.org],
    ['E-mail', 'email', FAKE_PERSON.email],
    ['Phone', 'phone', FAKE_PERSON.phone],
  ];
  let y = 740;
  for (const [label, name, value] of rows) {
    f.label(p, 72, y + 5, label);
    f.text(p, name, 180, y, 250, filled ? value : '');
    y -= 36;
  }
  f.label(p, 72, y + 3, 'Subscribe');
  f.checkbox(p, 'subscribe', 180, y, filled);
  y -= 36;
  f.label(p, 72, y + 3, 'Size');
  f.radio(p, 'size', 180, y, ['Small', 'Medium', 'Large'], filled ? 'Medium' : 'Off');
  y -= 36;
  f.label(p, 72, y + 5, 'Site');
  f.choice(p, 'site', 180, y, ['North', 'South', 'East', 'West'], filled ? 'East' : 'North', true);
  y -= 80;
  f.label(p, 72, y + 45, 'Topics');
  f.choice(
    p,
    'topics',
    180,
    y,
    ['Paper', 'Folders', 'Labels', 'Boxes'],
    filled ? 'Labels' : 'Paper',
    false,
  );
  y -= 50;
  f.label(p, 72, y + 45, 'Comments');
  f.text(
    p,
    'comments',
    180,
    y,
    300,
    filled ? 'Synthetic comment.\nSecond line.' : '',
    FF.multiline,
  );
  f.finish();
  return { fields: f.truth };
}

export function formsSpecs(): Spec[] {
  const base = { category: 'forms' as const, generator: G, lang: ['en'] };
  return [
    {
      ...base,
      id: 'forms-acroform-empty-with-appearances',
      file: 'forms/acroform-empty.pdf',
      purposes: ['forms', 'render', 'open'],
      tags: [
        'acroform',
        'text-field',
        'checkbox',
        'radio',
        'combo-box',
        'list-box',
        'multiline',
        'appearance-streams',
      ],
      description: 'An empty form with every basic field type and appearance streams.',
      expect: { opens: true, pages: 1 },
      build: () => pdf('forms-acroform-empty', (b) => basicForm(b, true, false)),
    },
    {
      ...base,
      id: 'forms-acroform-filled',
      file: 'forms/acroform-filled.pdf',
      purposes: ['forms', 'render', 'open', 'lossless'],
      tags: ['acroform', 'filled', 'appearance-streams', 'flatten-input'],
      description:
        'The same form filled with obviously fake values (Sample Person A, example.org, 555-0100). Input for flatten tests.',
      expect: { opens: true, pages: 1 },
      build: () => pdf('forms-acroform-filled', (b) => basicForm(b, true, true)),
    },
    {
      ...base,
      id: 'forms-acroform-need-appearances',
      file: 'forms/acroform-need-appearances.pdf',
      purposes: ['forms', 'render'],
      tags: ['acroform', 'filled', 'need-appearances', 'no-appearance-streams'],
      description:
        'Filled fields without appearance streams and NeedAppearances true: the viewer must generate them.',
      expect: { opens: true, pages: 1 },
      build: () => pdf('forms-acroform-need-appearances', (b) => basicForm(b, false, true)),
    },
    {
      ...base,
      id: 'forms-calculation-javascript',
      file: 'forms/calculation-javascript.pdf',
      purposes: ['forms', 'render'],
      tags: [
        'acroform',
        'javascript',
        'calculation-order',
        'format-action',
        'keystroke-action',
        'never-execute',
        'adr-0006',
      ],
      description:
        'Quantity fields and a total with AFSimple_Calculate, AFNumber_Format and a keystroke script. AnyPDF must not run them (ADR-0006).',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('forms-calculation-javascript', (b) => {
          const p = b.addPage(...A4);
          const f = new Form(b, true);
          f.label(p, 72, 790, 'Order form with calculated total (synthetic)');
          f.label(p, 72, 745, 'Boxes');
          f.text(p, 'qty1', 180, 740, 100, '3', 0, {
            AA: { K: { S: n('JavaScript'), JS: s('AFNumber_Keystroke(0, 0, 0, 0, "", true);') } },
          });
          f.label(p, 72, 705, 'Folders');
          f.text(p, 'qty2', 180, 700, 100, '4');
          f.label(p, 72, 665, 'Total');
          f.text(p, 'total', 180, 660, 100, '7', FF.readOnly, {
            AA: {
              C: {
                S: n('JavaScript'),
                JS: s('AFSimple_Calculate("SUM", new Array("qty1", "qty2"));'),
              },
              F: { S: n('JavaScript'), JS: s('AFNumber_Format(2, 0, 0, 0, "", true);') },
            },
          });
          f.finish({ CO: [at(f.fields, 2)] });
          return {
            fields: f.truth,
            notes: 'The stored total is 7; a tool must not recompute it by running JavaScript.',
          };
        }),
    },
    {
      ...base,
      id: 'forms-field-flags',
      file: 'forms/field-flags.pdf',
      purposes: ['forms', 'render'],
      tags: ['acroform', 'comb', 'max-length', 'password-field', 'read-only', 'required'],
      description:
        'Comb field with MaxLen 6, a password field, a read-only field and a required field.',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('forms-field-flags', (b) => {
          const p = b.addPage(...A4);
          const f = new Form(b, true);
          f.label(p, 72, 745, 'Code (comb)');
          f.text(p, 'code', 180, 740, 120, 'AB12CD', FF.comb, { MaxLen: 6 });
          f.label(p, 72, 705, 'PIN (password)');
          f.text(p, 'pin', 180, 700, 120, '0000', FF.password);
          f.label(p, 72, 665, 'Reference (read-only)');
          f.text(p, 'reference', 180, 660, 160, 'REF-TEST-001', FF.readOnly);
          f.label(p, 72, 625, 'Required');
          f.text(p, 'required', 180, 620, 160, '', FF.required);
          f.finish();
          return { fields: f.truth };
        }),
    },
    {
      ...base,
      id: 'forms-hierarchical-names',
      file: 'forms/hierarchical-names.pdf',
      purposes: ['forms'],
      tags: ['acroform', 'field-hierarchy', 'inherited-ft', 'inherited-da', 'shared-value-widgets'],
      description:
        'Fields named address.street and address.city under a parent with inherited FT and DA, and one field with two widgets on two pages.',
      expect: { opens: true, pages: 2 },
      build: () =>
        pdf('forms-hierarchical-names', (b) => {
          const p1 = b.addPage(...A4);
          const p2 = b.addPage(...A4);
          const f = new Form(b, false);
          const parent = b.doc.alloc();
          const kid = (name: string, y: number, value: string) => {
            const r = b.doc.add({
              Parent: parent,
              T: s(name),
              V: s(value),
              Type: n('Annot'),
              Subtype: n('Widget'),
              P: p1.ref,
              Rect: [180, y, 430, y + 20],
              F: 4,
            });
            p1.annots.push(r);
            return r;
          };
          f.label(p1, 72, 745, 'Street');
          f.label(p1, 72, 705, 'City');
          const k1 = kid('street', 740, '1 Example Street');
          const k2 = kid('city', 700, 'Testville');
          b.doc.set(parent, {
            T: s('address'),
            FT: n('Tx'),
            DA: bstr('/Helv 10 Tf 0 g'),
            Kids: [k1, k2],
          });
          f.fields.push(parent);
          const shared = b.doc.alloc();
          const w1 = b.doc.add({
            Parent: shared,
            Type: n('Annot'),
            Subtype: n('Widget'),
            P: p1.ref,
            Rect: [180, 600, 430, 620],
            F: 4,
          });
          const w2 = b.doc.add({
            Parent: shared,
            Type: n('Annot'),
            Subtype: n('Widget'),
            P: p2.ref,
            Rect: [180, 760, 430, 780],
            F: 4,
          });
          p1.annots.push(w1);
          p2.annots.push(w2);
          b.doc.set(shared, {
            T: s('reference'),
            FT: n('Tx'),
            V: s('Shown on both pages'),
            DA: bstr('/Helv 10 Tf 0 g'),
            Kids: [w1, w2],
          });
          f.fields.push(shared);
          f.label(p1, 72, 605, 'Reference');
          f.label(p2, 72, 765, 'Reference (same field)');
          f.finish();
          return {
            fields: [
              { name: 'address.street', type: 'text', value: '1 Example Street' },
              { name: 'address.city', type: 'text', value: 'Testville' },
              { name: 'reference', type: 'text', value: 'Shown on both pages' },
            ],
          };
        }),
    },
    {
      ...base,
      id: 'forms-signature-field-empty',
      file: 'forms/signature-field-empty.pdf',
      purposes: ['forms', 'render'],
      tags: ['acroform', 'signature-field', 'unsigned', 'sig-flags'],
      description:
        'An unsigned signature field (input for signing tests; contains no signature or certificate).',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('forms-signature-field-empty', (b) => {
          const p = b.addPage(...A4);
          const f = new Form(b, true);
          f.label(p, 72, 760, 'Sign below (synthetic test form)');
          f.signature(p, 'signature1', 72, 680);
          f.finish({ SigFlags: 1 });
          return { fields: f.truth };
        }),
    },
    {
      ...base,
      id: 'forms-xfa-hybrid',
      file: 'forms/xfa-hybrid.pdf',
      purposes: ['forms', 'render'],
      tags: ['xfa', 'hybrid-xfa-acroform', 'xfa-notice'],
      description:
        'An AcroForm with an XFA packet array (hybrid form). AnyPDF should use the AcroForm and show the XFA notice.',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('forms-xfa-hybrid', (b) => {
          const p = b.addPage(...A4);
          const f = new Form(b, true);
          f.label(p, 72, 745, 'Name');
          f.text(p, 'form1[0].name[0]', 180, 740, 250, FAKE_PERSON.name);
          const xml = (t: string) => b.doc.add(new Stream({}, utf8(t)));
          const xfa = [
            s('preamble'),
            xml('<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/">'),
            s('template'),
            xml(
              '<template xmlns="http://www.xfa.org/schema/xfa-template/3.3/"><subform name="form1" layout="tb"><field name="name"><ui><textEdit/></ui></field></subform></template>',
            ),
            s('datasets'),
            xml(
              `<xfa:datasets xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/"><xfa:data><form1><name>${FAKE_PERSON.name}</name></form1></xfa:data></xfa:datasets>`,
            ),
            s('postamble'),
            xml('</xdp:xdp>'),
          ];
          f.finish({ XFA: xfa });
          return {
            fields: f.truth,
            notes: 'Synthetic minimal XFA; not produced by an XFA designer.',
          };
        }),
    },
    {
      ...base,
      id: 'forms-drawn-not-interactive',
      file: 'forms/drawn-not-interactive.pdf',
      purposes: ['forms', 'render', 'extract-text'],
      tags: ['no-acroform', 'printed-form', 'negative-control'],
      description:
        'A form drawn with lines and labels but no fields (negative control: "no fillable fields").',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('forms-drawn-not-interactive', (b, _rng, use) => {
          const p = b.addPage(...A4);
          let y = 760;
          for (const label of ['Name', 'Organisation', 'Date', 'Signature']) {
            b.text(p, use('sans'), 11, 72, y, label);
            p.truth.push(label);
            p.op(`0.5 w 180 ${fmtNum(y - 2)} m 480 ${fmtNum(y - 2)} l S`);
            y -= 40;
          }
          return { fields: [] };
        }),
    },
  ];
}
