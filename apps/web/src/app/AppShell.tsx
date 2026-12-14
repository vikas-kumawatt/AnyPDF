import {
  Link,
  Outlet,
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
  useRouterState,
} from '@tanstack/react-router';
import { DEFAULT_LOCALE, isLocaleSegment, type LocaleSegment } from '../site/locales.ts';
import { t } from '../site/messages.ts';
import { APP_ROUTES, type AppRoute } from '../site/routes.ts';

/**
 * Client app shell for the noindex app-only pages (ADR-0001 §3 point 3): /{locale}/workspace/,
 * /viewer/, /workflows/, /settings/. Each of those URLs is also a static Astro page that mounts this
 * shell, so a reload or a deep link works on a static host; navigation between them stays client-side.
 * TODO(P1-03/P2+): real screens. TODO(P1-19): strings.
 */

/** The locale is the first path segment of every app route (`/$locale/…/`). */
function useLocale(): LocaleSegment {
  const segment = useRouterState({ select: (s) => s.location.pathname.split('/')[1] ?? '' });
  return isLocaleSegment(segment) ? segment : DEFAULT_LOCALE;
}

function Root() {
  const locale = useLocale();
  return (
    <div className="app-shell" data-app-shell="ready">
      <nav aria-label={t(locale, 'nav.primary')}>
        <ul>
          {APP_ROUTES.map((route) => (
            <li key={route}>
              <Link to={`/$locale/${route}/`} params={{ locale }}>
                {t(locale, `nav.${route}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <Outlet />
    </div>
  );
}

function AppScreen({ route }: { route: AppRoute }) {
  const locale = useLocale();
  return (
    <section data-app-route={route}>
      <h1>{t(locale, `app.${route}.title`)}</h1>
      <p>{t(locale, 'app.placeholderBody')}</p>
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

export default function AppShell() {
  return <RouterProvider router={router} />;
}
