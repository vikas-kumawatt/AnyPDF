/**
 * Minimal Office Open XML writers (ECMA-376) for the conversion inputs: DOCX, XLSX and PPTX.
 * Only the parts each feature needs are written. Output is checked by converting it with
 * LibreOffice in the test plan (bench/README.md), not here.
 */
import { zip, type ZipEntry } from './zip.ts';

const x = (t: string) =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const CORE = (title: string) =>
  `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(title)}</dc:title><dc:creator>AnyPDF benchmark generator</dc:creator><dc:description>Synthetic benchmark document. Contains no personal data.</dc:description><dcterms:created xsi:type="dcterms:W3CDTF">2026-12-01T00:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2026-12-01T00:00:00Z</dcterms:modified></cp:coreProperties>`;
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const rels = (items: [string, string, string, string?][]) =>
  `${XML}<Relationships xmlns="${PKG_REL}">${items.map(([id, type, target, mode]) => `<Relationship Id="${id}" Type="${R_NS}/${type}" Target="${x(target)}"${mode ? ` TargetMode="${mode}"` : ''}/>`).join('')}</Relationships>`;
const ROOT_RELS = (main: string) =>
  `${XML}<Relationships xmlns="${PKG_REL}"><Relationship Id="rId1" Type="${R_NS}/officeDocument" Target="${main}"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;
const types = (overrides: [string, string][], defaults: [string, string][] = []) =>
  `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${defaults.map(([e, c]) => `<Default Extension="${e}" ContentType="${c}"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${overrides.map(([p, c]) => `<Override PartName="${p}" ContentType="${c}"/>`).join('')}</Types>`;

// ---------------- DOCX ----------------
export type Block =
  | { t: 'h'; level: 1 | 2 | 3; text: string }
  | { t: 'p'; text: string; rtl?: boolean; lang?: string; bold?: boolean; link?: string }
  | { t: 'li'; text: string; numbered?: boolean; level?: number }
  | { t: 'table'; cells: string[][]; mergeFirstHeader?: number }
  | { t: 'img'; png: Uint8Array; w: number; h: number; alt: string }
  | { t: 'break' }
  | { t: 'cols'; n: number };

export interface DocxOptions {
  title: string;
  blocks: Block[];
  header?: string;
  footer?: string;
  bidi?: boolean;
  font?: { ascii?: string; eastAsia?: string; cs?: string };
  footnote?: string;
}

const W_NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';

function run(text: string, o: { bold?: boolean; rtl?: boolean; lang?: string } = {}): string {
  const rpr = `${o.bold ? '<w:b/>' : ''}${o.rtl ? '<w:rtl/>' : ''}${o.lang ? `<w:lang w:val="${o.lang}" w:bidi="${o.lang}" w:eastAsia="${o.lang}"/>` : ''}`;
  return `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${x(text)}</w:t></w:r>`;
}

export function docx(o: DocxOptions): Uint8Array {
  const relItems: [string, string, string, string?][] = [
    ['rId1', 'styles', 'styles.xml'],
    ['rId2', 'numbering', 'numbering.xml'],
  ];
  const media: ZipEntry[] = [];
  let next = 3;
  let body = '';
  let imgN = 0;
  let cols = 1;
  for (const b of o.blocks) {
    if (b.t === 'h')
      body += `<w:p><w:pPr><w:pStyle w:val="Heading${String(b.level)}"/></w:pPr>${run(b.text)}</w:p>`;
    else if (b.t === 'p') {
      const ppr = b.rtl ? '<w:pPr><w:bidi/><w:jc w:val="right"/></w:pPr>' : '';
      if (b.link) {
        const id = `rId${String(next++)}`;
        relItems.push([id, 'hyperlink', b.link, 'External']);
        body += `<w:p>${ppr}<w:hyperlink r:id="${id}">${run(b.text, b)}</w:hyperlink></w:p>`;
      } else body += `<w:p>${ppr}${run(b.text, b)}</w:p>`;
    } else if (b.t === 'li') {
      body += `<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${String(b.level ?? 0)}"/><w:numId w:val="${b.numbered ? '2' : '1'}"/></w:numPr></w:pPr>${run(b.text)}</w:p>`;
    } else if (b.t === 'table') {
      const cols = b.cells[0]?.length ?? 1;
      const grid = Array.from({ length: cols }, () => '<w:gridCol w:w="1800"/>').join('');
      const rows = b.cells
        .map((r, ri) => {
          const cells = r
            .map((c, ci) => {
              if (ri === 0 && b.mergeFirstHeader && ci > 0 && ci < b.mergeFirstHeader) return '';
              const span =
                ri === 0 && b.mergeFirstHeader && ci === 0
                  ? `<w:gridSpan w:val="${String(b.mergeFirstHeader)}"/>`
                  : '';
              return `<w:tc><w:tcPr><w:tcW w:w="1800" w:type="dxa"/>${span}</w:tcPr><w:p>${run(c, { bold: ri === 0 })}</w:p></w:tc>`;
            })
            .join('');
          return `<w:tr>${ri === 0 ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells}</w:tr>`;
        })
        .join('');
      body += `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/><w:tblBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl><w:p/>`;
    } else if (b.t === 'img') {
      imgN++;
      const id = `rId${String(next++)}`;
      relItems.push([id, 'image', `media/image${String(imgN)}.png`]);
      media.push({ name: `word/media/image${String(imgN)}.png`, data: b.png });
      const cx = b.w * 9525;
      const cy = b.h * 9525;
      body += `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="${String(cx)}" cy="${String(cy)}"/><wp:docPr id="${String(imgN)}" name="Picture ${String(imgN)}" descr="${x(b.alt)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${String(imgN)}" name="image${String(imgN)}.png" descr="${x(b.alt)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${String(cx)}" cy="${String(cy)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    } else if (b.t === 'break') body += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    else cols = b.n;
  }
  let hdrRef = '';
  const extraParts: ZipEntry[] = [];
  const overrides: [string, string][] = [
    [
      '/word/document.xml',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
    ],
    [
      '/word/styles.xml',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml',
    ],
    [
      '/word/numbering.xml',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml',
    ],
  ];
  if (o.header) {
    const id = `rId${String(next++)}`;
    relItems.push([id, 'header', 'header1.xml']);
    extraParts.push({
      name: 'word/header1.xml',
      data: `${XML}<w:hdr ${W_NS}><w:p>${run(o.header)}</w:p></w:hdr>`,
    });
    overrides.push([
      '/word/header1.xml',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
    ]);
    hdrRef += `<w:headerReference w:type="default" r:id="${id}"/>`;
  }
  if (o.footer) {
    const id = `rId${String(next++)}`;
    relItems.push([id, 'footer', 'footer1.xml']);
    extraParts.push({
      name: 'word/footer1.xml',
      data: `${XML}<w:ftr ${W_NS}><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${run(o.footer)}<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`,
    });
    overrides.push([
      '/word/footer1.xml',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml',
    ]);
    hdrRef += `<w:footerReference w:type="default" r:id="${id}"/>`;
  }
  if (o.footnote) {
    const id = `rId${String(next)}`;
    relItems.push([id, 'footnotes', 'footnotes.xml']);
    extraParts.push({
      name: 'word/footnotes.xml',
      data: `${XML}<w:footnotes ${W_NS}><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote><w:footnote w:id="1"><w:p><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>${run(' ' + o.footnote)}</w:p></w:footnote></w:footnotes>`,
    });
    overrides.push([
      '/word/footnotes.xml',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
    ]);
    body += `<w:p>${run('A sentence with a footnote.')}<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="1"/></w:r></w:p>`;
  }
  const sect = `<w:sectPr>${hdrRef}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/>${cols > 1 ? `<w:cols w:num="${String(cols)}" w:space="567"/>` : ''}${o.bidi ? '<w:bidi/>' : ''}</w:sectPr>`;
  const f = o.font ?? {};
  const fonts = `<w:rFonts w:ascii="${f.ascii ?? 'Noto Sans'}" w:hAnsi="${f.ascii ?? 'Noto Sans'}" w:eastAsia="${f.eastAsia ?? 'Noto Sans SC'}" w:cs="${f.cs ?? 'Noto Sans Arabic'}"/>`;
  const styles = `${XML}<w:styles ${W_NS}><w:docDefaults><w:rPrDefault><w:rPr>${fonts}<w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${[
    1, 2, 3,
  ]
    .map(
      (l) =>
        `<w:style w:type="paragraph" w:styleId="Heading${String(l)}"><w:name w:val="heading ${String(l)}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:outlineLvl w:val="${String(l - 1)}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${String(40 - l * 6)}"/></w:rPr></w:style>`,
    )
    .join(
      '',
    )}<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/></w:style></w:styles>`;
  const lvl = (i: number, fmt: string, text: string) =>
    `<w:lvl w:ilvl="${String(i)}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${String(720 * (i + 1))}" w:hanging="360"/></w:pPr></w:lvl>`;
  const numbering = `${XML}<w:numbering ${W_NS}><w:abstractNum w:abstractNumId="0">${lvl(0, 'bullet', '•')}${lvl(1, 'bullet', 'o')}</w:abstractNum><w:abstractNum w:abstractNumId="1">${lvl(0, 'decimal', '%1.')}${lvl(1, 'lowerLetter', '%2)')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`;
  return zip([
    { name: '[Content_Types].xml', data: types(overrides) },
    { name: '_rels/.rels', data: ROOT_RELS('word/document.xml') },
    { name: 'docProps/core.xml', data: CORE(o.title) },
    {
      name: 'word/document.xml',
      data: `${XML}<w:document ${W_NS}><w:body>${body}${sect}</w:body></w:document>`,
    },
    { name: 'word/styles.xml', data: styles },
    { name: 'word/numbering.xml', data: numbering },
    { name: 'word/_rels/document.xml.rels', data: rels(relItems) },
    ...extraParts,
    ...media,
  ]);
}

// ---------------- XLSX ----------------
export type CellV =
  string | number | { f: string; v: number } | { date: number } | { pct: number } | null;
export interface Sheet {
  name: string;
  rows: CellV[][];
  merges?: string[];
  colWidths?: number[];
  freezeHeader?: boolean;
}

const colName = (i: number): string =>
  (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

export function xlsx(title: string, sheets: Sheet[]): Uint8Array {
  const S_NS =
    'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const sheetXml = (s: Sheet) => {
    const rows = s.rows
      .map((r, ri) => {
        const cells = r
          .map((c, ci) => {
            if (c === null) return '';
            const ref = `${colName(ci)}${String(ri + 1)}`;
            if (typeof c === 'number') return `<c r="${ref}"><v>${String(c)}</v></c>`;
            if (typeof c === 'string')
              return `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="1"' : ''}><is><t>${x(c)}</t></is></c>`;
            if ('f' in c) return `<c r="${ref}"><f>${x(c.f)}</f><v>${String(c.v)}</v></c>`;
            if ('date' in c) return `<c r="${ref}" s="2"><v>${String(c.date)}</v></c>`;
            return `<c r="${ref}" s="3"><v>${String(c.pct)}</v></c>`;
          })
          .join('');
        return `<row r="${String(ri + 1)}">${cells}</row>`;
      })
      .join('');
    const cols = s.colWidths
      ? `<cols>${s.colWidths.map((w, i) => `<col min="${String(i + 1)}" max="${String(i + 1)}" width="${String(w)}" customWidth="1"/>`).join('')}</cols>`
      : '';
    const views = s.freezeHeader
      ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
      : '';
    const merges = s.merges?.length
      ? `<mergeCells count="${String(s.merges.length)}">${s.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
      : '';
    return `${XML}<worksheet ${S_NS}>${views}${cols}<sheetData>${rows}</sheetData>${merges}<pageSetup orientation="landscape" fitToWidth="1"/></worksheet>`;
  };
  const styles = `${XML}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Noto Sans"/></font><font><b/><sz val="11"/><name val="Noto Sans"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`;
  const wb = `${XML}<workbook ${S_NS}><sheets>${sheets.map((s, i) => `<sheet name="${x(s.name)}" sheetId="${String(i + 1)}" r:id="rId${String(i + 1)}"/>`).join('')}</sheets></workbook>`;
  const wbRels = rels([
    ...sheets.map((_, i): [string, string, string] => [
      `rId${String(i + 1)}`,
      'worksheet',
      `worksheets/sheet${String(i + 1)}.xml`,
    ]),
    [`rId${String(sheets.length + 1)}`, 'styles', 'styles.xml'],
  ]);
  return zip([
    {
      name: '[Content_Types].xml',
      data: types([
        [
          '/xl/workbook.xml',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
        ],
        [
          '/xl/styles.xml',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml',
        ],
        ...sheets.map((_, i): [string, string] => [
          `/xl/worksheets/sheet${String(i + 1)}.xml`,
          'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml',
        ]),
      ]),
    },
    { name: '_rels/.rels', data: ROOT_RELS('xl/workbook.xml') },
    { name: 'docProps/core.xml', data: CORE(title) },
    { name: 'xl/workbook.xml', data: wb },
    { name: 'xl/_rels/workbook.xml.rels', data: wbRels },
    { name: 'xl/styles.xml', data: styles },
    ...sheets.map((s, i) => ({
      name: `xl/worksheets/sheet${String(i + 1)}.xml`,
      data: sheetXml(s),
    })),
  ]);
}

// ---------------- PPTX ----------------
export interface Slide {
  title: string;
  bullets?: string[];
  table?: string[][];
  image?: { png: Uint8Array; alt: string };
  notes?: string;
}

const P_NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const EMU = 12700; // per point
const sp = (
  id: number,
  name: string,
  ph: string,
  xp: number,
  yp: number,
  w: number,
  h: number,
  paras: string[],
) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${String(id)}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${String(xp * EMU)}" y="${String(yp * EMU)}"/><a:ext cx="${String(w * EMU)}" cy="${String(h * EMU)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>${paras.map((t) => `<a:p><a:r><a:rPr lang="en-GB" dirty="0"/><a:t>${x(t)}</a:t></a:r></a:p>`).join('') || '<a:p/>'}</p:txBody></p:sp>`;
const SP_TREE_HEAD =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

export function pptx(title: string, slides: Slide[]): Uint8Array {
  const theme = `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Bench"><a:themeElements><a:clrScheme name="Bench"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="333333"/></a:dk2><a:lt2><a:srgbClr val="EEEEEE"/></a:lt2>${['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].map((a) => `<a:${a}><a:srgbClr val="777777"/></a:${a}>`).join('')}<a:hlink><a:srgbClr val="0000FF"/></a:hlink><a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme><a:fontScheme name="Bench"><a:majorFont><a:latin typeface="Noto Sans"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Noto Sans"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Bench"><a:fillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${'<a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
  const master = `${XML}<p:sldMaster ${P_NS}><p:cSld><p:spTree>${SP_TREE_HEAD}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`;
  const layout = `${XML}<p:sldLayout ${P_NS} type="obj"><p:cSld name="Title and Content"><p:spTree>${SP_TREE_HEAD}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
  const entries: ZipEntry[] = [];
  const ov: [string, string][] = [
    [
      '/ppt/presentation.xml',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml',
    ],
    [
      '/ppt/slideMasters/slideMaster1.xml',
      'application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml',
    ],
    [
      '/ppt/slideLayouts/slideLayout1.xml',
      'application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml',
    ],
    ['/ppt/theme/theme1.xml', 'application/vnd.openxmlformats-officedocument.theme+xml'],
  ];
  const notesMaster = slides.some((s) => s.notes !== undefined);
  slides.forEach((s, i) => {
    const n = i + 1;
    const srels: [string, string, string][] = [
      ['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'],
    ];
    let shapes = sp(2, 'Title', '<p:ph type="title"/>', 40, 30, 640, 60, [s.title]);
    if (s.bullets)
      shapes += sp(3, 'Content', '<p:ph idx="1"/>', 40, 110, s.image ? 320 : 640, 380, s.bullets);
    if (s.table) {
      const cols = s.table[0]?.length ?? 1;
      const colW = Math.floor(640 / cols) * EMU;
      shapes += `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Table"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${String(40 * EMU)}" y="${String(120 * EMU)}"/><a:ext cx="${String(640 * EMU)}" cy="${String(s.table.length * 28 * EMU)}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${Array.from({ length: cols }, () => `<a:gridCol w="${String(colW)}"/>`).join('')}</a:tblGrid>${s.table
        .map(
          (r) =>
            `<a:tr h="${String(28 * EMU)}">${r.map((c) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-GB"/><a:t>${x(c)}</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>`).join('')}</a:tr>`,
        )
        .join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    }
    if (s.image) {
      srels.push(['rId2', 'image', `../media/image${String(n)}.png`]);
      entries.push({ name: `ppt/media/image${String(n)}.png`, data: s.image.png });
      shapes += `<p:pic><p:nvPicPr><p:cNvPr id="5" name="Picture" descr="${x(s.image.alt)}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${String(380 * EMU)}" y="${String(120 * EMU)}"/><a:ext cx="${String(300 * EMU)}" cy="${String(225 * EMU)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
    }
    if (s.notes) {
      srels.push(['rId3', 'notesSlide', `../notesSlides/notesSlide${String(n)}.xml`]);
      entries.push({
        name: `ppt/notesSlides/notesSlide${String(n)}.xml`,
        data: `${XML}<p:notes ${P_NS}><p:cSld><p:spTree>${SP_TREE_HEAD}${sp(2, 'Notes', '<p:ph type="body" idx="1"/>', 40, 400, 500, 200, [s.notes])}</p:spTree></p:cSld></p:notes>`,
      });
      entries.push({
        name: `ppt/notesSlides/_rels/notesSlide${String(n)}.xml.rels`,
        data: rels([
          ['rId1', 'notesMaster', '../notesMasters/notesMaster1.xml'],
          ['rId2', 'slide', `../slides/slide${String(n)}.xml`],
        ]),
      });
      ov.push([
        `/ppt/notesSlides/notesSlide${String(n)}.xml`,
        'application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml',
      ]);
    }
    entries.push({
      name: `ppt/slides/slide${String(n)}.xml`,
      data: `${XML}<p:sld ${P_NS}><p:cSld><p:spTree>${SP_TREE_HEAD}${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,
    });
    entries.push({ name: `ppt/slides/_rels/slide${String(n)}.xml.rels`, data: rels(srels) });
    ov.push([
      `/ppt/slides/slide${String(n)}.xml`,
      'application/vnd.openxmlformats-officedocument.presentationml.slide+xml',
    ]);
  });
  const presRels: [string, string, string][] = [
    ['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'],
    ['rId2', 'theme', 'theme/theme1.xml'],
    ...slides.map((_, i): [string, string, string] => [
      `rId${String(i + 10)}`,
      'slide',
      `slides/slide${String(i + 1)}.xml`,
    ]),
  ];
  if (notesMaster) {
    presRels.push(['rId3', 'notesMaster', 'notesMasters/notesMaster1.xml']);
    entries.push({
      name: 'ppt/notesMasters/notesMaster1.xml',
      data: `${XML}<p:notesMaster ${P_NS}><p:cSld><p:spTree>${SP_TREE_HEAD}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:notesMaster>`,
    });
    entries.push({
      name: 'ppt/notesMasters/_rels/notesMaster1.xml.rels',
      data: rels([['rId1', 'theme', '../theme/theme1.xml']]),
    });
    ov.push([
      '/ppt/notesMasters/notesMaster1.xml',
      'application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml',
    ]);
  }
  const pres = `${XML}<p:presentation ${P_NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>${notesMaster ? '<p:notesMasterIdLst><p:notesMasterId r:id="rId3"/></p:notesMasterIdLst>' : ''}<p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${String(256 + i)}" r:id="rId${String(i + 10)}"/>`).join('')}</p:sldIdLst><p:sldSz cx="9144000" cy="6858000" type="screen4x3"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`;
  return zip([
    { name: '[Content_Types].xml', data: types(ov) },
    { name: '_rels/.rels', data: ROOT_RELS('ppt/presentation.xml') },
    { name: 'docProps/core.xml', data: CORE(title) },
    { name: 'ppt/presentation.xml', data: pres },
    { name: 'ppt/_rels/presentation.xml.rels', data: rels(presRels) },
    { name: 'ppt/slideMasters/slideMaster1.xml', data: master },
    {
      name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels',
      data: rels([
        ['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'],
        ['rId2', 'theme', '../theme/theme1.xml'],
      ]),
    },
    { name: 'ppt/slideLayouts/slideLayout1.xml', data: layout },
    {
      name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
      data: rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]),
    },
    { name: 'ppt/theme/theme1.xml', data: theme },
    ...entries,
  ]);
}
