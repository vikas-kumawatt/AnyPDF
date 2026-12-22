import { PasswordDialog } from '@anypdf/ui';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { PasswordAnswer, PasswordProvider, PasswordRequest } from '../passwords';

interface Pending {
  readonly id: number;
  readonly request: PasswordRequest;
  readonly resolve: (answer: PasswordAnswer | undefined) => void;
}

export interface PasswordPrompt {
  /** The provider to pass to `runTool` (`passwords`) or `withPassword`. Stable across renders. */
  readonly ask: PasswordProvider;
  /** The dialog; render it once in the screen (inside a `UiProvider` with the `ui` namespace). */
  readonly dialog: ReactNode;
}

/**
 * The password prompt as a {@link PasswordProvider} (P1-21). Requests are answered one at a time, in
 * the order they came: a batch whose runs overlap (P1-22) still shows one dialog, file after file. A
 * request whose `signal` aborts leaves the queue and resolves `undefined`. A password goes from the
 * dialog straight to the promise of the request that asked for it; this hook keeps none.
 */
export function usePasswordPrompt(): PasswordPrompt {
  const queue = useRef<Pending[]>([]);
  const nextId = useRef(1);
  const [current, setCurrent] = useState<Pending | undefined>(undefined);
  const show = useCallback(() => {
    setCurrent(queue.current[0]);
  }, []);

  const settle = useCallback(
    (id: number, answer: PasswordAnswer | undefined) => {
      const pending = queue.current.find((p) => p.id === id);
      if (pending === undefined) return;
      queue.current = queue.current.filter((p) => p.id !== id);
      pending.resolve(answer);
      show();
    },
    [show],
  );

  const ask = useCallback<PasswordProvider>(
    (request) =>
      new Promise((resolve) => {
        if (request.signal?.aborted === true) {
          resolve(undefined);
          return;
        }
        const id = nextId.current++;
        queue.current = [...queue.current, { id, request, resolve }];
        request.signal?.addEventListener(
          'abort',
          () => {
            settle(id, undefined);
          },
          { once: true },
        );
        show();
      }),
    [settle, show],
  );

  // Leaving the screen cancels every open question.
  useEffect(
    () => () => {
      for (const pending of queue.current) pending.resolve(undefined);
      queue.current = [];
    },
    [],
  );

  // Always rendered, so the native dialog closes properly (focus goes back where it was).
  const dialog = (
    <PasswordDialog
      open={current !== undefined}
      fileName={current?.request.fileName ?? ''}
      reason={current?.request.reason ?? 'required'}
      requestKey={current?.id ?? 0}
      canKeepOnResult={current?.request.canKeepOnResult}
      onSubmit={(answer) => {
        if (current !== undefined) settle(current.id, answer);
      }}
      onCancel={() => {
        if (current !== undefined) settle(current.id, undefined);
      }}
    />
  );
  return { ask, dialog };
}
