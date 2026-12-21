/**
 * The app's diagnostics sources (P1-23): the browser globals, the build, the pack manager and the
 * one diagnostics log of this tab. Browser only (it reads `sessionStorage` and the engines module).
 *
 * - `appDiagnosticsLog()` (app-log.ts): the log every page of the tab shares. The job scheduler records into it
 *   (`createAppScheduler`, src/jobs/scheduler.ts); tool islands record other failures with
 *   `appDiagnosticsLog().recordFailure(error)` (P1-20's error panel is the natural place).
 * - `appDiagnosticsSources(locale)`: everything `collectDiagnostics` needs, for the panel.
 */
import { LOCALES } from '@anypdf/i18n';
import { createPackManager } from '@anypdf/storage/packs';
import { engines } from 'virtual:anypdf/engines';
import type { DiagnosticsEnv, DiagnosticsSources } from './collect.ts';
import { appDiagnosticsLog } from './app-log.ts';

export function appDiagnosticsSources(
  locale: string,
  scheduler?: DiagnosticsSources['scheduler'],
): DiagnosticsSources {
  const env = globalThis as DiagnosticsEnv;
  return {
    build: {
      version: __ANYPDF_BUILD__.version,
      commit: __ANYPDF_BUILD__.commit,
      engines: Object.fromEntries(Object.entries(engines).map(([id, e]) => [id, e.version])),
    },
    locale,
    supportedLocales: LOCALES.map((l) => l.code),
    env,
    ...(env.caches === undefined ? {} : { packs: createPackManager() }),
    log: appDiagnosticsLog(),
    ...(scheduler === undefined ? {} : { scheduler }),
  };
}

export { appDiagnosticsLog };
