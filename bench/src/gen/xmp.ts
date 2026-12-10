/** XMP metadata packets (ISO 16684-1) for the corpus, with optional PDF/A identification. */
import { Stream, n } from './pdf.ts';
import { utf8 } from './util.ts';

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function xmpPacket(o: {
  title: string;
  description?: string;
  pdfa?: { part: number; conformance: string };
  pdfua?: number;
  extraRdf?: string;
}): string {
  const date = '2026-12-01T00:00:00Z';
  const pdfa = o.pdfa
    ? `<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>${String(o.pdfa.part)}</pdfaid:part><pdfaid:conformance>${o.pdfa.conformance}</pdfaid:conformance></rdf:Description>`
    : '';
  const pdfua = o.pdfua
    ? `<rdf:Description rdf:about="" xmlns:pdfuaid="http://www.aiim.org/pdfua/ns/id/"><pdfuaid:part>${String(o.pdfua)}</pdfuaid:part></rdf:Description>`
    : '';
  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:format>application/pdf</dc:format>
<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${esc(o.title)}</rdf:li></rdf:Alt></dc:title>
<dc:creator><rdf:Seq><rdf:li>AnyPDF benchmark generator</rdf:li></rdf:Seq></dc:creator>
<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${esc(o.description ?? 'Synthetic benchmark document. Contains no personal data.')}</rdf:li></rdf:Alt></dc:description>
</rdf:Description>
<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/">
<xmp:CreateDate>${date}</xmp:CreateDate>
<xmp:ModifyDate>${date}</xmp:ModifyDate>
<xmp:MetadataDate>${date}</xmp:MetadataDate>
<xmp:CreatorTool>AnyPDF bench corpus generator (P0-07)</xmp:CreatorTool>
</rdf:Description>
<rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
<pdf:Producer>AnyPDF bench pdf writer</pdf:Producer>
</rdf:Description>
${pdfa}${pdfua}${o.extraRdf ?? ''}
</rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

/** Uncompressed metadata stream (PDF/A requires it uncompressed for 1b; harmless elsewhere). */
export function xmpStream(packet: string): Stream {
  return new Stream({ Type: n('Metadata'), Subtype: n('XML') }, utf8(packet));
}
