/**
 * The one diagnostics log of this tab (P1-23), in `sessionStorage` (log.ts). Kept apart from app.ts
 * so the job scheduler can record into it without importing the pack manager or the locale list.
 */
import { DiagnosticsLog, type LogStorage } from './log.ts';

let log: DiagnosticsLog | undefined;

function sessionStore(): LogStorage | undefined {
  try {
    return (globalThis as { sessionStorage?: Storage }).sessionStorage;
  } catch {
    // Reading sessionStorage throws when storage is blocked for the site.
    return undefined;
  }
}

export function appDiagnosticsLog(): DiagnosticsLog {
  log ??= new DiagnosticsLog({ storage: sessionStore() });
  return log;
}
