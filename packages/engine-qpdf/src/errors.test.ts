import { describe, expect, it } from 'vitest';
import { failureOf, issuesOf, looksLikePdf, redact } from './errors';

const enc = (s: string) => new TextEncoder().encode(s);
const result = (exitCode: number, stderr: string, stdout = '') => ({
  exitCode,
  stdout,
  stderr,
  outputs: new Map<string, Uint8Array>(),
});

describe('qpdf output mapping', () => {
  it('redacts passwords and internal paths', () => {
    expect(redact('qpdf: /in.pdf: bad s3cret and s3cret', ['s3cret', ''])).toBe(
      'qpdf: input: bad [redacted] and [redacted]',
    );
  });

  it('turns WARNING lines into warnings and, on exit 2, the rest into errors', () => {
    const r = result(
      2,
      'WARNING: /in.pdf: file is damaged\nWARNING: /in.pdf: file is damaged\nqpdf: /in.pdf: unable to find /Root dictionary',
    );
    expect(issuesOf(r, [])).toEqual([
      { severity: 'warning', message: 'input: file is damaged' },
      { severity: 'error', message: 'input: unable to find /Root dictionary' },
    ]);
    expect(issuesOf(result(3, 'qpdf: operation succeeded with warnings'), [])).toEqual([]);
  });

  it('recognises PDFs with leading garbage or no header, and rejects other formats', () => {
    expect(looksLikePdf(enc('junk junk\n%PDF-1.7\n'))).toBe(true);
    expect(looksLikePdf(enc('1 0 obj\n<< >>\nendobj'))).toBe(true);
    expect(looksLikePdf(enc('<!doctype html><html>'))).toBe(false);
    expect(looksLikePdf(new Uint8Array())).toBe(false);
  });

  it('maps qpdf failures to engine error codes', () => {
    const ctx = { input: enc('%PDF-1.7'), passwordGiven: false, secrets: [], operation: 'check' };
    const code = (stderr: string, extra: Partial<typeof ctx> = {}) =>
      failureOf(result(2, stderr), { ...ctx, ...extra }).code;
    expect(code('qpdf: /in.pdf: invalid password')).toBe('password-required');
    expect(code('qpdf: /in.pdf: invalid password', { passwordGiven: true })).toBe('wrong-password');
    expect(
      code('qpdf: /in.pdf (encryption dictionary, offset 399): unsupported encryption filter'),
    ).toBe('unsupported-feature');
    expect(code('qpdf: std::bad_alloc')).toBe('out-of-memory');
    expect(code('qpdf: /in.pdf: unable to find trailer dictionary')).toBe('damaged-file');
    expect(code('qpdf: /in.pdf: unable to find trailer dictionary', { input: enc('<html>') })).toBe(
      'not-a-pdf',
    );
  });

  it('never puts a password into the error message', () => {
    const error = failureOf(result(2, 'qpdf: /in.pdf: something about hunter2'), {
      input: enc('%PDF-1.7'),
      passwordGiven: true,
      secrets: ['hunter2'],
      operation: 'decrypt',
    });
    expect(JSON.stringify(error.toJSON())).not.toContain('hunter2');
    expect(error.message).toContain('[redacted]');
  });
});
