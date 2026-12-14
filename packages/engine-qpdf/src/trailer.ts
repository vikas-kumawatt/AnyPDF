/**
 * Works around a qpdf 12.4.3 quirk found in P1-12: when the input has no trailer at all (qpdf warns
 * "unable to find trailer dictionary while recovering damaged file", e.g. the corpus file
 * `damaged/objects-only-no-structure.pdf`), the file it writes has a trailer without `/Size`, so the
 * "repaired" file still needs reconstruction when opened again.
 *
 * qpdf writes a classic xref table (`xref`, then `0 N`, then `trailer << … >>`) at the end of a
 * non-linearised file. `/Size` must be N (PDF 32000-1 §7.5.5). Inserting it inside the trailer
 * changes no byte before the trailer, so every xref offset and `startxref` stay valid.
 */
const latin1 = new TextDecoder('latin1');

/** Returns a copy with `/Size N` added to the last trailer, or undefined if nothing needs fixing. */
export function addMissingTrailerSize(bytes: Uint8Array): Uint8Array | undefined {
  const text = latin1.decode(bytes);
  const xref = text.lastIndexOf('\nxref\n');
  const trailer = text.lastIndexOf('\ntrailer <<');
  if (xref < 0 || trailer < xref) return undefined;
  const end = text.indexOf('>>\nstartxref', trailer);
  if (end < 0 || text.slice(trailer, end).includes('/Size')) return undefined;
  const header = /^0 (\d+)\n/.exec(text.slice(xref + '\nxref\n'.length));
  if (header === null) return undefined;
  const at = trailer + '\ntrailer <<'.length;
  const insert = new TextEncoder().encode(` /Size ${header[1] ?? ''}`);
  const out = new Uint8Array(bytes.byteLength + insert.byteLength);
  out.set(bytes.subarray(0, at), 0);
  out.set(insert, at);
  out.set(bytes.subarray(at), at + insert.byteLength);
  return out;
}
