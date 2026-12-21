import { describe, expect, it } from 'vitest';
import {
  baseName,
  defaultPattern,
  outputName,
  patternProblem,
  sanitizeBaseName,
  uniqueNames,
} from './naming';

const date = new Date(2026, 11, 18);

describe('outputName (R-C10)', () => {
  it('names outputs after the input and the tool by default', () => {
    expect(
      outputName(defaultPattern(false), {
        inputName: 'Report 2026.pdf',
        suffix: 'merged',
        n: 1,
        type: 'application/pdf',
      }),
    ).toBe('Report 2026-merged.pdf');
    expect(
      outputName(defaultPattern(true), {
        inputName: 'a.b.pdf',
        suffix: 'page',
        n: 3,
        type: 'image/png',
      }),
    ).toBe('a.b-page-3.png');
  });

  it('applies every token, and falls back to the default for a bad pattern', () => {
    const parts = { inputName: 'x.pdf', suffix: 'rotated', n: 2, type: 'application/pdf', date };
    expect(outputName('{date}_{name}_{n}_{suffix}', parts)).toBe('2026-12-18_x_2_rotated.pdf');
    expect(outputName('{nope}', parts)).toBe('x-rotated.pdf');
    expect(outputName('out', { ...parts, extension: '.txt' })).toBe('out.txt');
  });

  it('never makes a path or an unsafe name', () => {
    const parts = { suffix: 's', n: 1, type: 'application/pdf' };
    expect(outputName('{name}', { ...parts, inputName: '../../etc/passwd.pdf' })).toBe(
      '_.._etc_passwd.pdf',
    );
    expect(outputName('{name}', { ...parts, inputName: 'a:b*c?.pdf' })).toBe('a_b_c_.pdf');
    expect(outputName('{name}', { ...parts, inputName: 'CON.pdf' })).toBe('_CON.pdf');
    expect(outputName('{name}', { ...parts, inputName: '...pdf' })).toBe('file.pdf');
    expect(sanitizeBaseName('x'.repeat(400)).length).toBe(180);
    expect(sanitizeBaseName(' tab\there ')).toBe('tab_here');
  });

  it('checks patterns', () => {
    expect(patternProblem('{name}-{suffix}')).toBeUndefined();
    expect(patternProblem('  ')).toBe('empty');
    expect(patternProblem('{size}')).toBe('unknown-token');
    expect(patternProblem('{name')).toBe('unbalanced');
    expect(patternProblem('x'.repeat(121))).toBe('too-long');
  });

  it('splits base names', () => {
    expect(baseName('a.pdf')).toBe('a');
    expect(baseName('.pdf')).toBe('.pdf');
    expect(baseName('noext')).toBe('noext');
  });
});

describe('uniqueNames (memory.md quick rule 8)', () => {
  it('numbers duplicates without overwriting, ignoring case', () => {
    expect(uniqueNames(['a.pdf', 'a.pdf', 'A.pdf', 'a (2).pdf', 'b'])).toEqual([
      'a.pdf',
      'a (2).pdf',
      'A (3).pdf',
      'a (2) (2).pdf',
      'b',
    ]);
  });

  it('keeps names already taken in a folder', () => {
    expect(uniqueNames(['a.pdf', 'c.pdf'], ['A.PDF', 'a (2).pdf'])).toEqual(['a (3).pdf', 'c.pdf']);
  });
});
