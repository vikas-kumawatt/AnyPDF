import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from '../icons.tsx';

export interface TabItem {
  id: string;
  label: ReactNode;
  panel: ReactNode;
}

export interface TabsProps {
  /** Accessible name of the tab list. */
  label: string;
  items: readonly TabItem[];
  /** Controlled selected id; uncontrolled when left out. */
  value?: string;
  onChange?: (id: string) => void;
}

/**
 * Tabs (WAI-ARIA tabs pattern, automatic activation). ←/→ follow the visual direction, so they are
 * mirrored in RTL; Home/End jump. The selected tab is bold with a thick underline, not a colour.
 */
export function Tabs({ label, items, value, onChange }: TabsProps) {
  const id = useId();
  const [own, setOwn] = useState(items[0]?.id ?? '');
  const current = value ?? own;
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const select = (i: number) => {
    const item = items[i];
    if (!item) return;
    setOwn(item.id);
    onChange?.(item.id);
    tabs.current[i]?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const n = items.length;
    const keys: Record<string, number> = {
      [rtl ? 'ArrowLeft' : 'ArrowRight']: (i + 1) % n,
      [rtl ? 'ArrowRight' : 'ArrowLeft']: (i - 1 + n) % n,
      Home: 0,
      End: n - 1,
    };
    const to = keys[e.key];
    if (to !== undefined) {
      e.preventDefault();
      select(to);
    }
  };
  return (
    <div className="ui-tabs">
      <div role="tablist" aria-label={label} className="ui-tablist">
        {items.map((item, i) => (
          <button
            key={item.id}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${id}-tab-${item.id}`}
            className="ui-tab"
            aria-selected={item.id === current}
            aria-controls={`${id}-panel-${item.id}`}
            tabIndex={item.id === current ? 0 : -1}
            onClick={() => {
              select(i);
            }}
            onKeyDown={(e) => {
              onKeyDown(e, i);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      {items.map((item) => (
        <div
          key={item.id}
          role="tabpanel"
          id={`${id}-panel-${item.id}`}
          aria-labelledby={`${id}-tab-${item.id}`}
          className="ui-tabpanel"
          hidden={item.id !== current}
          tabIndex={0}
        >
          {item.panel}
        </div>
      ))}
    </div>
  );
}

export interface Crumb {
  name: string;
  href: string;
}

export interface BreadcrumbsProps {
  /** Accessible name of the trail (`common.nav.breadcrumb`). */
  label: string;
  /** From the home page down to the current page, which is last. */
  items: readonly Crumb[];
}

/**
 * The breadcrumb trail (design.md §10). The current page is the last item, marked `aria-current`.
 * Separators are chevrons that mirror in RTL. Pair with `breadcrumbJsonLd()` for `BreadcrumbList`.
 */
export function Breadcrumbs({ label, items }: BreadcrumbsProps) {
  return (
    <nav aria-label={label} className="ui-breadcrumbs">
      <ol>
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <li key={c.href}>
              {last ? (
                <a href={c.href} aria-current="page">
                  {c.name}
                </a>
              ) : (
                <>
                  <a href={c.href}>{c.name}</a>
                  <Icon name="chevron-end" size="sm" />
                </>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export interface LanguageLink {
  /** BCP 47 code (`lang` of the link). */
  code: string;
  hreflang: string;
  dir: 'ltr' | 'rtl';
  /** The language's own name. */
  name: string;
  href: string;
  current: boolean;
  /** URL segment, kept as `data-locale-link` for the app shell (apps/web AppShell.tsx). */
  segment: string;
}

export interface LanguageSwitcherProps {
  links: readonly LanguageLink[];
  /** Name of the list (`common.language.switcher`). */
  label: string;
  /** Visually hidden text for the summary (`common.language.current`). */
  currentLabel: string;
}

/**
 * Every language in its own name, each linking to the same page in that language (design.md §9). A
 * `<details>` disclosure of plain links, so it works without JavaScript. The current language is
 * marked by `aria-current`, a check icon and weight.
 */
export function LanguageSwitcher({ links, label, currentLabel }: LanguageSwitcherProps) {
  const current = links.find((l) => l.current);
  return (
    <details className="ui-language">
      <summary className="ui-language-summary">
        <Icon name="globe" size="sm" />
        <span className="ui-visually-hidden">{currentLabel}</span>
        <span aria-hidden="true">{current?.name}</span>
        <Icon name="chevron-down" size="sm" />
      </summary>
      <nav aria-label={label}>
        <ul className="ui-language-list">
          {links.map((l) => (
            <li key={l.code}>
              <a
                href={l.href}
                hrefLang={l.hreflang}
                lang={l.code}
                dir={l.dir}
                aria-current={l.current ? 'true' : undefined}
                data-locale-link={l.segment}
              >
                {l.current ? <Icon name="check" size="sm" /> : null}
                <span>{l.name}</span>
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </details>
  );
}
