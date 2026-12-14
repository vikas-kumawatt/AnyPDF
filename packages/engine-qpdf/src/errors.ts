/**
 * Maps qpdf's exit codes and messages to EngineError codes, and turns its output into
 * StructureIssues. Messages are for logs only (errors.ts in engine-api), but they still never carry
 * a password: every text that leaves the adapter goes through {@link redact}.
 */
import { EngineError, type StructureIssue } from '@anypdf/engine-api';
import type { QpdfResult } from './runtime';

export const ENGINE_ID = 'qpdf';

/** The path the input is written to inside the module; shown as "input" in messages. */
export const INPUT_PATH = '/in.pdf';
export const OUTPUT_PATH = '/out.pdf';

/** Replaces every non-empty secret in `text` and the internal file paths. */
export function redact(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of secrets) {
    if (secret !== '') out = out.split(secret).join('[redacted]');
  }
  return out.split(INPUT_PATH).join('input').split(OUTPUT_PATH).join('output');
}

/** Lines qpdf printed, without the program-name prefix and the "succeeded with warnings" summary. */
function messageLines(result: QpdfResult): string[] {
  return `${result.stdout}\n${result.stderr}`
    .split('\n')
    .map((line) => line.replace(/^qpdf: /, '').trim())
    .filter(
      (line) =>
        line !== '' &&
        !/^(checking |PDF Version:|File is (not )?(encrypted|linearized)|No syntax or stream encoding errors|errors that qpdf cannot detect|operation succeeded with warnings)/.test(
          line,
        ),
    );
}

/**
 * The warnings and errors in a qpdf run. qpdf prefixes recoverable problems with `WARNING:`; on exit
 * code 2 the other lines are the error that stopped it. Duplicates are dropped.
 */
export function issuesOf(result: QpdfResult, secrets: readonly string[]): StructureIssue[] {
  const seen = new Set<string>();
  const issues: StructureIssue[] = [];
  for (const line of messageLines(result)) {
    const warning = line.startsWith('WARNING: ');
    const message = redact(warning ? line.slice('WARNING: '.length) : line, secrets);
    if (seen.has(message)) continue;
    seen.add(message);
    if (warning) issues.push({ severity: 'warning', message });
    else if (result.exitCode === 2) issues.push({ severity: 'error', message });
  }
  return issues;
}

/**
 * True if the bytes could be a PDF, even a damaged one: a `%PDF-` header anywhere near the start
 * (leading garbage is allowed) or an indirect object (`1 0 obj`) without a header.
 */
export function looksLikePdf(bytes: Uint8Array): boolean {
  if (bytes.byteLength === 0) return false;
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024 * 1024));
  return /%PDF-/.test(head) || /\d+\s+\d+\s+obj\b/.test(head);
}

export interface FailureContext {
  readonly input: Uint8Array;
  /** A non-empty password was given for the input. */
  readonly passwordGiven: boolean;
  readonly secrets: readonly string[];
  readonly operation: string;
}

/** The EngineError for a qpdf run that exited with code 2. */
export function failureOf(result: QpdfResult, context: FailureContext): EngineError {
  const lines = messageLines(result);
  const text = lines.join('\n');
  const last = redact(
    lines.filter((l) => !l.startsWith('WARNING: ')).pop() ?? 'unknown error',
    context.secrets,
  );
  const options = {
    engineId: ENGINE_ID,
    details: { operation: context.operation, exitCode: result.exitCode },
  };
  const message = `qpdf ${context.operation} failed: ${last}`;

  if (/invalid password/i.test(text)) {
    return context.passwordGiven
      ? new EngineError('wrong-password', `qpdf ${context.operation}: wrong password.`, options)
      : new EngineError(
          'password-required',
          `qpdf ${context.operation}: the file needs a password.`,
          options,
        );
  }
  if (/unsupported encryption|unknown security handler|unsupported .*crypt/i.test(text)) {
    return new EngineError('unsupported-feature', message, options);
  }
  if (/bad_alloc|out of memory|cannot enlarge memory/i.test(text)) {
    return new EngineError('out-of-memory', message, options);
  }
  if (!looksLikePdf(context.input)) return new EngineError('not-a-pdf', message, options);
  return new EngineError('damaged-file', message, options);
}
