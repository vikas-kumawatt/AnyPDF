import { findLocaleByCode, type IslandI18n } from '@anypdf/i18n';
import {
  Link,
  Outlet,
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router';
import { UiProvider } from '@anypdf/ui';
import { createContext, lazy, Suspense, useContext, useEffect, useMemo } from 'react';
import { IntakeHost, useIntake, useIntakeHandler } from '../intake/IntakeHost.tsx';
import { useT } from '../islands/useT.ts';
import { APP_ROUTES, appPath, type AppRoute } from '../site/routes.ts';

/**
 * Client app shell for the noindex app-only pages (ADR-0001 §3 point 3): /{locale}/workspace/,
 * /viewer/, /workflows/, /settings/. Each of those URLs is also a static Astro page that mounts this
 * shell, so a reload or a deep link works on a static host; navigation between them stays client-side.
 * Strings come from the `common`, `app` and `ui` namespaces (and intake's `errors` messages) the page passes in (`useT`).
 * The workspace (P1-25), viewer (P1-17) and settings (P1-18) each load on their own route only;
 * TODO(P2+): workflows.
 * File intake (P1-16): `IntakeHost` takes drops anywhere, pastes, "Open with" and shares for every
 * route; the viewer and the workspace say what they do with files, the other routes send them to the
 * viewer.
 * "Use in tool…" in the workspace leaves the app shell for the tool's static page (`tools`, from the
 * page), with the file handed over by id and kept where it is (`handOffStored`).
 */

/** Its own chunk: storage (Dexie) and the file tray load only on /workspace/. */
const Workspace = lazy(() => import('./workspace/Workspace.tsx'));

/** A framework tool with its name and page URL in this locale (built by `AppPage.astro`). */
export interface ToolLink {
  readonly id: string;
  readonly name: string;
  readonly href: string;
}

/** Marks a hand-off as coming from the workspace; the tool page says so instead of a tool name. */
const WORKSPACE_SOURCE = 'workspace';

interface ShellContext {
  readonly segment: string;
  readonly t: ReturnType<typeof useT>;
  readonly i18n: IslandI18n;
  readonly packIds: readonly string[];
  readonly tools: readonly ToolLink[];
}

/**
 * Opens a tool's page with a stored workspace file. The file is handed over by id with
 * `handOffStored`, so the tool page reads it and leaves it, with its versions, where it is. The
 * storage and tool-kit code load here, on the first use, not with the shell.
 */
async function startTool(tools: readonly ToolLink[], fileId: string, toolId: string) {
  const target = tools.find((tool) => tool.id === toolId);
  if (target === undefined) throw new Error('Unknown tool');
  const [{ handOffStored }, { openAppStorage }] = await Promise.all([
    import('@anypdf/tool-kit'),
    import('../jobs/storage.ts'),
  ]);
  const storage = await openAppStorage();
  try {
    await handOffStored(storage.files, sessionStorage, WORKSPACE_SOURCE, toolId, [fileId]);
  } finally {
    storage.db.close();
  }
  window.location.assign(target.href);
}

/** The viewer (P1-17) is loaded only on its route, so the other app routes don't carry it. */
const ViewerScreen = lazy(() => import('../viewer/ViewerScreen.tsx'));

/** Settings (P1-18): its own chunk too. */
const Settings = lazy(() => import('./settings/Settings.tsx'));

const Shell = createContext<ShellContext | null>(null);

function useShell(): ShellContext {
  const ctx = useContext(Shell);
  if (!ctx) throw new Error('AppShell context missing');
  return ctx;
}

/**
 * The language switcher in the static header and footer links to the page that was loaded. After a
 * client-side navigation, point its links at the current app route instead, so switching language
 * keeps the page (design.md §9). App routes have no localised slugs: only the prefix changes.
 */
function useLanguageLinks(route: AppRoute | undefined): void {
  useEffect(() => {
    if (!route) return;
    for (const a of document.querySelectorAll<HTMLAnchorElement>('a[data-locale-link]')) {
      const segment = a.dataset['localeLink'];
      if (segment) a.setAttribute('href', appPath(segment, route));
    }
  }, [route]);
}

function Root() {
  const { segment, t } = useShell();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const route = APP_ROUTES.find((r) => pathname === appPath(segment, r));
  useLanguageLinks(route);
  return (
    <div className="app-shell" data-app-shell="ready">
      <nav aria-label={t('common.nav.primary')}>
        <ul>
          {APP_ROUTES.map((r) => (
            <li key={r}>
              <Link to={`/$locale/${r}/`} params={{ locale: segment }}>
                {t(`common.nav.${r}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <Outlet />
    </div>
  );
}

/** Routes with no use for files of their own (workflows, settings): files go to the viewer. */
function ToViewer() {
  const { segment, t } = useShell();
  const { park } = useIntake();
  const navigate = useNavigate();
  useIntakeHandler((files) => {
    park(files);
    void navigate({ href: appPath(segment, 'viewer') });
  }, t('app.intake.overlay.open'));
  return null;
}

function AppScreen({ route }: { route: AppRoute }) {
  const { segment, t, i18n, tools, packIds } = useShell();
  const navigate = useNavigate();
  const hooks = useMemo(
    () => ({
      // The viewer reads `?file=<id>` when it mounts (P1-17); ids are UUIDs, safe in a query.
      open: (fileId: string) => {
        void navigate({ href: `${appPath(segment, 'viewer')}?file=${encodeURIComponent(fileId)}` });
      },
      ...(tools.length === 0
        ? {}
        : {
            useInTool: {
              tools,
              start: (fileId: string, toolId: string) => startTool(tools, fileId, toolId),
            },
          }),
    }),
    [navigate, segment, tools],
  );
  if (route === 'viewer') {
    return (
      <Suspense fallback={<h1 data-app-route="viewer">{t('app.screens.viewer')}</h1>}>
        <ViewerScreen i18n={i18n} t={t} heading={t('app.screens.viewer')} segment={segment} />
      </Suspense>
    );
  }
  return (
    <section data-app-route={route}>
      <h1>{t(`app.screens.${route}`)}</h1>
      {route === 'workspace' ? (
        <Suspense fallback={<p role="status">{t('app.workspace.loading')}</p>}>
          <Workspace i18n={i18n} hooks={hooks} />
        </Suspense>
      ) : route === 'settings' ? (
        <>
          {/* Settings has no use for files: a drop or paste opens them in the viewer (P1-16). */}
          <ToViewer />
          <Suspense fallback={<p role="status">{t('app.settings.storage.loading')}</p>}>
            <Settings i18n={i18n} t={t} segment={segment} packIds={packIds} />
          </Suspense>
        </>
      ) : (
        <>
          <ToViewer />
          <p>{t('app.placeholderBody')}</p>
        </>
      )}
    </section>
  );
}

const rootRoute = createRootRoute({ component: Root });

const routeTree = rootRoute.addChildren(
  APP_ROUTES.map((route) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path: `$locale/${route}/`,
      component: () => <AppScreen route={route} />,
    }),
  ),
);

const router = createRouter({ routeTree, trailingSlash: 'always' });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

export interface AppShellProps {
  /** The page's `common`, `app`, `ui` and `errors` messages. */
  i18n: IslandI18n;
  /** Every framework tool, named and linked in this locale ("Use in tool…" in the workspace). */
  tools?: readonly ToolLink[];
  /** Ids of the packs this build serves, for Settings → Offline packs (scripts/lib/packs.ts). */
  packIds: readonly string[];
}

const NO_TOOLS: readonly ToolLink[] = [];

export default function AppShell({ i18n, tools = NO_TOOLS, packIds }: AppShellProps) {
  const t = useT(i18n);
  const segment = findLocaleByCode(i18n.locale)?.segment ?? i18n.locale.toLowerCase();
  const ctx = useMemo(
    () => ({ segment, t, i18n, tools, packIds }),
    [segment, t, i18n, tools, packIds],
  );
  return (
    <Shell.Provider value={ctx}>
      <UiProvider i18n={i18n}>
        <IntakeHost hint={t('app.intake.overlay.hint')}>
          <RouterProvider router={router} />
        </IntakeHost>
      </UiProvider>
    </Shell.Provider>
  );
}
