import { describe, expect, it } from 'vitest';
import { parseQpdfJson } from './json';

const doc = (objects: Record<string, unknown>, pages: string[], encrypted = false) =>
  JSON.stringify({
    version: 2,
    pages: pages.map((object) => ({ object })),
    encrypt: { encrypted },
    qpdf: [{ jsonversion: 2 }, objects],
  });

describe('parseQpdfJson', () => {
  it('counts pages and reads encryption without the object table', () => {
    const summary = parseQpdfJson(
      JSON.stringify({
        pages: [{ object: '3 0 R' }, { object: '4 0 R' }],
        encrypt: { encrypted: true },
      }),
    );
    expect(summary).toEqual({ pageCount: 2, encrypted: true });
  });

  it('inherits MediaBox and Rotate from the page tree, prefers CropBox, and resolves references', () => {
    const summary = parseQpdfJson(
      doc(
        {
          'obj:2 0 R': {
            value: { '/Type': '/Pages', '/MediaBox': [0, 0, 612, 792], '/Rotate': -90 },
          },
          'obj:3 0 R': { value: { '/Type': '/Page', '/Parent': '2 0 R' } },
          'obj:4 0 R': {
            value: { '/Type': '/Page', '/Parent': '2 0 R', '/CropBox': '9 0 R', '/Rotate': 180 },
          },
          'obj:9 0 R': { value: [10, 20, 110, '10 0 R'] },
          'obj:10 0 R': { value: 220 },
        },
        ['3 0 R', '4 0 R'],
      ),
    );
    expect(summary.pages).toEqual([
      { index: 0, width: 612, height: 792, rotation: 270 },
      { index: 1, width: 100, height: 200, rotation: 180 },
    ]);
  });

  it('reads a page dictionary stored as a stream, survives a /Parent cycle, and falls back to Letter', () => {
    const summary = parseQpdfJson(
      doc(
        {
          'obj:2 0 R': { value: { '/Parent': '3 0 R' } },
          'obj:3 0 R': { stream: { dict: { '/Parent': '2 0 R', '/Rotate': 45 } } },
        },
        ['3 0 R'],
      ),
    );
    expect(summary.pages).toEqual([{ index: 0, width: 612, height: 792, rotation: 0 }]);
  });

  it('throws on output that is not qpdf JSON', () => {
    expect(() => parseQpdfJson('[]')).toThrow();
    expect(() => parseQpdfJson('{"pages": 1}')).toThrow();
  });
});
