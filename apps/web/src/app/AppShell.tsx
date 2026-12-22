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
 * The workspace (P1-25) is loaded on its own route only; TODO(P2+): the other real screens.
 * File intake (P1-16): `IntakeHost` takes drops anywhere, pastes, "Open with" and shares for every
 * route; the viewer and the workspace say what they do with files, the other routes send them to the
 * viewer.
 */

/** Its own chunk: storage (Dexie) and the file tray load only on /workspace/. */
const Workspace = lazy(() => import('./workspace/Workspace.tsx'));

interface ShellContext {
  readonly segment: string;
  readonly t: ReturnType<typeof useT>;
  readonly i18n: IslandI18n;
}

/** The viewer (P1-17) is loaded only on its route, so the other app routes don't carry it. */
const ViewerScreen = lazy(() => import('../viewer/ViewerScreen.tsx'));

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
  const { segment, t, i18n } = useShell();
  const navigate = useNavigate();
  const hooks = useMemo(
    () => ({
      // The viewer reads `?file=<id>` when it mounts (P1-17); ids are UUIDs, safe in a query.
      open: (fileId: string) => {
        void navigate({ href: `${appPath(segment, 'viewer')}?file=${encodeURIComponent(fileId)}` });
      },
    }),
    [navigate, segment],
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
          {/* TODO(P1-13): hooks.useInTool. */}
          <Workspace i18n={i18n} hooks={hooks} />
        </Suspense>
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
  /** `appShellMessages(locale)` from the page: `common`, `app`, `ui` and intake's `errors` messages. */
  i18n: IslandI18n;
}

export default function AppShell({ i18n }: AppShellProps) {
  const t = useT(i18n);
  const segment = findLocaleByCode(i18n.locale)?.segment ?? i18n.locale.toLowerCase();
  const ctx = useMemo(() => ({ segment, t, i18n }), [segment, t, i18n]);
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
