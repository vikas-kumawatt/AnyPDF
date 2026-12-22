/**
 * The password flow for encrypted inputs (PRD R-C8, P1-21), without any UI. A screen gives the code
 * that opens files a {@link PasswordProvider}: a function that asks the person for one file's
 * password and resolves with it, or with `undefined` when they cancel. The React prompt
 * (`usePasswordPrompt` in `@anypdf/tool-kit/react`) is one provider; tests pass a fake one.
 *
 * Privacy (PRD §6.3): a password lives only in the memory of the one operation that asked for it
 * (a run, a batch item, the viewer's open document). It is passed to the engine call that needs it
 * and to nothing else: never logged, never stored, never put in an error, a progress event, a
 * warning or the diagnostics log. Errors raised here carry codes and an input index, never the
 * password, and no message of an error ever repeats what was typed.
 *
 * Who calls what:
 * - **Single file or one run of a tool**: `runTool(jobs, manifest, files, options, { passwords })`.
 * - **Batch (P1-22)**: call `runTool` once per file with the same provider. Each file is asked for
 *   on its own; prompts are shown one at a time even when runs overlap (the React prompt queues).
 * - **Workflows (Phase 11)**: a workflow step is a tool run, so a step whose input is encrypted asks
 *   through the provider of the screen that runs the workflow, exactly like a batch item. Until
 *   workflows exist this is the whole contract: there is no workflow runner to wire yet.
 * - **Anything else that opens a file** (the viewer): {@link withPassword}.
 */
import { EngineError, isEngineError } from '@anypdf/engine-api';
import { abortedError } from '@anypdf/jobs';

/** Why the prompt is shown: the file needs a password, or the last one didn't open it. */
export type PasswordReason = 'required' | 'wrong';

export interface PasswordRequest {
  /** The file's name, shown in the prompt so the person knows which file it is. */
  readonly fileName: string;
  readonly reason: PasswordReason;
  /** How many passwords were already tried for this file in this operation (0 on the first ask). */
  readonly attempt: number;
  /**
   * Whether the prompt may offer to keep the password on the result (tools whose output can be
   * re-encrypted, `ToolJobs.encrypt`). `false` = say that the result won't have a password;
   * `undefined` = not a tool (the viewer): say nothing about a result.
   */
  readonly canKeepOnResult?: boolean;
  /** Aborted when the operation is cancelled: the prompt closes and resolves `undefined`. */
  readonly signal?: AbortSignal;
}

export interface PasswordAnswer {
  readonly password: string;
  /** The person chose to put this password on the result (only when `canKeepOnResult`). */
  readonly keepOnResult?: boolean;
}

/** Asks for one file's password. Resolves `undefined` when the person cancels. */
export type PasswordProvider = (request: PasswordRequest) => Promise<PasswordAnswer | undefined>;

/** True for the two engine errors that the password prompt answers. */
export function isPasswordError(error: unknown): error is EngineError {
  return isEngineError(error, 'password-required') || isEngineError(error, 'wrong-password');
}

/**
 * The index of the input an engine error is about, when the code that raised it said so
 * (`details.input`, set by the tool framework's `ctx.openInput`).
 */
export function inputOf(error: unknown): number | undefined {
  if (!isEngineError(error)) return undefined;
  const input = error.details['input'];
  return typeof input === 'number' && Number.isInteger(input) && input >= 0 ? input : undefined;
}

/** The reason to show for a password error, given whether a password was already tried. */
export function reasonFor(error: EngineError, tried: boolean): PasswordReason {
  // Some engines answer a wrong password with "password required" (the password opened nothing).
  return error.code === 'wrong-password' || tried ? 'wrong' : 'required';
}

export interface WithPasswordOptions {
  readonly fileName: string;
  readonly signal?: AbortSignal | undefined;
}

/**
 * Runs `attempt` without a password, and while it rejects with `password-required` or
 * `wrong-password`, asks `provider` and runs it again with the answer. Resolves with the value and
 * the password that worked (keep it only as long as the opened document). When the person cancels,
 * rejects with the last password error, so the caller can show it (`describeError`: "Enter
 * password"). Any other error is passed through.
 */
export async function withPassword<T>(
  attempt: (password: string | undefined) => Promise<T>,
  provider: PasswordProvider | undefined,
  options: WithPasswordOptions,
): Promise<{ readonly value: T; readonly password: string | undefined }> {
  let password: string | undefined;
  for (let tries = 0; ; tries++) {
    try {
      return { value: await attempt(password), password };
    } catch (error) {
      if (!isPasswordError(error) || provider === undefined) throw error;
      throwIfAborted(options.signal);
      const answer = await provider({
        fileName: options.fileName,
        reason: reasonFor(error, password !== undefined),
        attempt: tries,
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      });
      throwIfAborted(options.signal);
      if (answer === undefined) throw cancelledPasswordError(error);
      password = answer.password;
    }
  }
}

/**
 * The error a cancelled prompt leaves: the same code as the one that asked (so the screen shows
 * "This PDF is protected with a password" with "Enter password"), the input index kept, and a
 * fixed message.
 */
export function cancelledPasswordError(error: EngineError): EngineError {
  const input = inputOf(error);
  return new EngineError('password-required', 'The password prompt was cancelled.', {
    ...(error.engineId === undefined ? {} : { engineId: error.engineId }),
    details: input === undefined ? { cancelled: true } : { input, cancelled: true },
  });
}

/** Rejects with the job system's `aborted` error (what `isCancellation` recognises). */
export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw abortedError(signal.reason);
}
