/**
 * The document view (P1-17, VIEW-01): toolbar, sidebar, the virtualised page stack, find, night
 * mode, presentation mode and print.
 *
 * Virtualisation: pages are laid out once per zoom (layout.ts) and only the pages within one
 * screen of the window are mounted. A page that leaves that band unmounts, which cancels its render
 * jobs (P1-08); pages that only fly past wait a moment before asking for pixels.
 */
import type { PageText } from '@anypdf/engine-api';
import { Button, IconButton, Input, Progress } from '@anypdf/ui';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  clampZoom,
  currentPage as pageInView,
  displaySizes,
  fitZoom,
  stackLayout,
  stepZoom,
  visibleRange,
  ZOOM_STEPS,
  type FitMode,
} from './layout.ts';
import { PageView } from './PageView.tsx';
import { Presentation } from './Presentation.tsx';
import { printDocument } from './print.ts';
import {
  buildIndex,
  findInPage,
  normaliseQuery,
  type SearchIndex,
  type SearchMatch,
} from './search.ts';
import type { ViewerSession } from './session.ts';
import { Sidebar } from './Sidebar.tsx';
import type { ViewerT } from './types.ts';

const NIGHT_KEY = 'anypdf.viewer.night';
/** Pages searched at once; the pool runs as many as it has workers. */
const SEARCH_CHUNK = 16;
const NO_MATCHES: readonly SearchMatch[] = [];

export interface ViewerProps {
  readonly session: ViewerSession;
  readonly name: string;
  readonly t: ViewerT;
  readonly onClose: () => void;
}

type Zoom = { readonly mode: FitMode } | { readonly mode: 'custom'; readonly value: number };

interface SearchState {
  readonly query: string;
  readonly matches: readonly SearchMatch[];
  readonly done: number;
  readonly current: number;
}

function readNight(): boolean {
  try {
    return localStorage.getItem(NIGHT_KEY) === '1';
  } catch {
    return false;
  }
}

export function Viewer({ session, name, t, onClose }: ViewerProps) {
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const sizes = useMemo(() => displaySizes(session.pages), [session]);
  const count = session.pageCount;

  // ---------------------------------------------------------------- viewport and zoom
  const [viewport, setViewport] = useState({ width: 0, height: 0, gap: 0 });
  const [scroll, setScroll] = useState({ top: 0, left: 0 });
  const [zoom, setZoom] = useState<Zoom>({ mode: 'width' });
  const [sidebar, setSidebar] = useState(true);
  const [night, setNight] = useState(readNight);
  const [presenting, setPresenting] = useState(false);
  const [dpr, setDpr] = useState(() => window.devicePixelRatio || 1);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el === null) return;
    const measure = () => {
      // The gap between pages is the `--space-4` token, set as the scroller's column gap.
      const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
      setViewport({ width: el.clientWidth, height: el.clientHeight, gap });
      setDpr(window.devicePixelRatio || 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  const anchorPage = useRef(0);
  const zoomValue = useMemo(() => {
    if (zoom.mode === 'custom') return zoom.value;
    if (viewport.width === 0) return 1;
    const size = sizes[anchorPage.current] ?? sizes[0] ?? { width: 612, height: 792 };
    return fitZoom(zoom.mode, size, viewport, viewport.gap);
  }, [zoom, viewport, sizes]);

  const layout = useMemo(
    () => stackLayout(sizes, zoomValue, viewport.gap),
    [sizes, zoomValue, viewport.gap],
  );
  const contentWidth = Math.max(viewport.width, layout.maxWidth + 2 * layout.gap);
  const current = pageInView(layout, scroll.top, viewport.height);
  anchorPage.current = current;

  // Keep the reading position when the zoom changes: same page, same fraction down it.
  const previousLayout = useRef(layout);
  useLayoutEffect(() => {
    const el = scroller.current;
    const before = previousLayout.current;
    previousLayout.current = layout;
    if (el === null || before === layout || before.scale === layout.scale) return;
    const page = pageInView(before, el.scrollTop, el.clientHeight);
    const offset = el.scrollTop + el.clientHeight / 3 - (before.tops[page] ?? 0);
    const fraction = offset / Math.max(1, before.heights[page] ?? 1);
    const top =
      (layout.tops[page] ?? 0) + fraction * (layout.heights[page] ?? 0) - el.clientHeight / 3;
    el.scrollTop = Math.max(0, top);
    el.scrollLeft = Math.max(0, (contentWidth - el.clientWidth) / 2);
    setScroll({ top: el.scrollTop, left: el.scrollLeft });
  }, [layout, contentWidth]);

  const frame = useRef(0);
  const onScroll = () => {
    if (frame.current !== 0) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const el = scroller.current;
      if (el !== null) setScroll({ top: el.scrollTop, left: el.scrollLeft });
    });
  };
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
    },
    [],
  );

  const goTo = useCallback(
    (page: number, yPoints?: number) => {
      const el = scroller.current;
      if (el === null) return;
      const p = Math.min(count - 1, Math.max(0, page));
      const top = layout.tops[p] ?? 0;
      el.scrollTop =
        yPoints === undefined
          ? top - layout.gap
          : top + yPoints * layout.scale - el.clientHeight / 3;
      setScroll({ top: el.scrollTop, left: el.scrollLeft });
    },
    [layout, count],
  );

  const zoomBy = (direction: 1 | -1) => {
    setZoom({ mode: 'custom', value: stepZoom(zoomValue, direction) });
  };

  // ---------------------------------------------------------------- first paint and stats
  const firstPaint = useRef(false);
  const onPainted = useCallback(() => {
    if (firstPaint.current) return;
    firstPaint.current = true;
    performance.mark('anypdf:viewer:first-page');
    root.current?.setAttribute('data-first-page', 'painted');
  }, []);
  useEffect(() => {
    // Counters for the e2e (renders started, done, cancelled, skipped), as a data attribute.
    const timer = setInterval(() => {
      const el = root.current;
      if (el === null) return;
      const s = session.stats;
      el.dataset['renders'] = [s.started, s.done, s.cancelled, s.skipped].join('/');
    }, 250);
    return () => {
      clearInterval(timer);
    };
  }, [session]);

  // ---------------------------------------------------------------- night mode
  useEffect(() => {
    try {
      localStorage.setItem(NIGHT_KEY, night ? '1' : '0');
    } catch {
      // Storage may be unavailable (private modes); the toggle still works for this visit.
    }
  }, [night]);

  // ---------------------------------------------------------------- find
  const [findOpen, setFindOpen] = useState(false);
  const findBox = useRef<HTMLDivElement>(null);
  const focusFind = () => {
    requestAnimationFrame(() => findBox.current?.querySelector('input')?.select());
  };
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<SearchState>({
    query: '',
    matches: NO_MATCHES,
    done: 0,
    current: -1,
  });
  const indexes = useRef(new WeakMap<PageText, SearchIndex>());

  useEffect(() => {
    const q = normaliseQuery(query);
    if (q === '') {
      setSearch({ query: '', matches: NO_MATCHES, done: 0, current: -1 });
      return;
    }
    const run = { live: true };
    // A function, so the check after each `await` isn't narrowed away.
    const stale = () => !run.live;
    const startPage = anchorPage.current;
    const timer = setTimeout(() => {
      void (async () => {
        const found: SearchMatch[] = [];
        let jumped = false;
        for (let first = 0; first < count && !stale(); first += SEARCH_CHUNK) {
          const pages = Array.from(
            { length: Math.min(SEARCH_CHUNK, count - first) },
            (_, k) => first + k,
          );
          const results = await Promise.all(
            pages.map((p) =>
              session.text(p).then(
                (text) => {
                  let index = indexes.current.get(text);
                  if (index === undefined) {
                    index = buildIndex(text);
                    indexes.current.set(text, index);
                  }
                  return findInPage(text, index, p, q);
                },
                () => [] as SearchMatch[],
              ),
            ),
          );
          if (stale()) return;
          found.push(...results.flat());
          const done = Math.min(count, first + SEARCH_CHUNK);
          let currentMatch = -1;
          if (
            found.length > 0 &&
            !jumped &&
            (done >= count || found.some((m) => m.page >= startPage))
          ) {
            // The first match at or after the page being read, else the first of all.
            const after = found.findIndex((m) => m.page >= startPage);
            currentMatch = after >= 0 ? after : 0;
            jumped = true;
          }
          setSearch((s) => ({
            query: q,
            matches: [...found],
            done,
            current: currentMatch >= 0 ? currentMatch : s.query === q ? s.current : -1,
          }));
        }
      })();
    }, 200);
    return () => {
      run.live = false;
      clearTimeout(timer);
    };
  }, [query, session, count]);

  const focusMatch = useCallback(
    (index: number) => {
      const match = search.matches[index];
      const rect = match?.rects[0];
      if (match === undefined || rect === undefined) return;
      goTo(match.page, rect.y);
    },
    [search.matches, goTo],
  );
  // Scroll to a new current match.
  const shownMatch = useRef(-1);
  useEffect(() => {
    if (search.current >= 0 && search.current !== shownMatch.current) {
      shownMatch.current = search.current;
      focusMatch(search.current);
    }
    if (search.current < 0) shownMatch.current = -1;
  }, [search.current, focusMatch]);

  const stepMatch = (direction: 1 | -1) => {
    const n = search.matches.length;
    if (n === 0) return;
    setSearch((s) => ({ ...s, current: (s.current + direction + n) % n }));
  };

  const matchesByPage = useMemo(() => {
    const map = new Map<number, { matches: SearchMatch[]; first: number }>();
    search.matches.forEach((m, i) => {
      const entry = map.get(m.page);
      if (entry === undefined) map.set(m.page, { matches: [m], first: i });
      else entry.matches.push(m);
    });
    return map;
  }, [search.matches]);

  // ---------------------------------------------------------------- print
  const [printing, setPrinting] = useState<{ done: number; controller: AbortController }>();
  const print = useCallback(() => {
    if (printing !== undefined) return;
    const controller = new AbortController();
    setPrinting({ done: 0, controller });
    printDocument(session, {
      signal: controller.signal,
      onProgress: (done) => {
        setPrinting((p) => (p === undefined ? p : { ...p, done }));
      },
    })
      .catch(() => undefined)
      .finally(() => {
        setPrinting(undefined);
      });
  }, [printing, session]);

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (presenting) return;
      const mod = e.ctrlKey || e.metaKey;
      const target = e.target as HTMLElement | null;
      const typing =
        target !== null &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
      if (mod && e.key.toLowerCase() === 'f') {
        // The browser's own find only sees the mounted pages.
        e.preventDefault();
        setFindOpen(true);
        focusFind();
      } else if (mod && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        print();
      } else if (!typing && !mod && (e.key === '+' || e.key === '=')) {
        e.preventDefault();
        zoomBy(1);
      } else if (!typing && !mod && e.key === '-') {
        e.preventDefault();
        zoomBy(-1);
      } else if (!typing && !mod && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen(true);
        focusFind();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  });

  // ---------------------------------------------------------------- pages
  const range = visibleRange(layout, scroll.top, viewport.height, viewport.height);
  const pages = [];
  if (viewport.height > 0) {
    for (let i = range.first; i <= range.last; i++) {
      const top = layout.tops[i] ?? 0;
      const width = layout.widths[i] ?? 0;
      const height = layout.heights[i] ?? 0;
      const start = Math.round((contentWidth - width) / 2);
      const x0 = Math.max(0, scroll.left - start);
      const y0 = Math.max(0, scroll.top - top);
      const x1 = Math.min(width, scroll.left + viewport.width - start);
      const y1 = Math.min(height, scroll.top + viewport.height - top);
      const visible =
        x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : undefined;
      const entry = matchesByPage.get(i);
      pages.push(
        <PageView
          key={i}
          session={session}
          index={i}
          size={sizes[i] ?? { width: 0, height: 0 }}
          top={top}
          start={start}
          width={width}
          height={height}
          cssScale={layout.scale}
          dpr={dpr}
          visible={visible}
          matches={entry?.matches ?? NO_MATCHES}
          current={entry === undefined ? -1 : search.current - entry.first}
          t={t}
          onPainted={onPainted}
        />,
      );
    }
  }

  const zoomOptions = [
    { value: 'width', label: t('app.viewer.toolbar.fitWidth') },
    { value: 'page', label: t('app.viewer.toolbar.fitPage') },
    ...ZOOM_STEPS.map((z) => ({
      value: String(z),
      label: t('app.viewer.toolbar.zoomValue', { zoom: z }),
    })),
  ];
  const zoomSelect =
    zoom.mode === 'custom'
      ? ZOOM_STEPS.some((z) => Math.abs(z - zoom.value) < 1e-6)
        ? String(zoom.value)
        : 'custom'
      : zoom.mode;
  if (zoomSelect === 'custom') {
    zoomOptions.push({
      value: 'custom',
      label: t('app.viewer.toolbar.zoomValue', { zoom: zoomValue }),
    });
  }

  const findStatus =
    search.query === ''
      ? ''
      : search.done < count
        ? t('app.viewer.find.searching', { done: search.done, count })
        : search.matches.length === 0
          ? t('app.viewer.find.none')
          : search.current >= 0
            ? t('app.viewer.find.position', {
                current: search.current + 1,
                total: search.matches.length,
              })
            : t('app.viewer.find.total', { count: search.matches.length });

  return (
    <div
      ref={root}
      className="viewer"
      data-viewer="ready"
      data-page-count={count}
      data-night={night ? '' : undefined}
      data-sidebar={sidebar ? '' : undefined}
    >
      <h1 className="ui-visually-hidden">{name}</h1>
      <div className="viewer-toolbar" role="toolbar" aria-label={t('app.viewer.toolbar.label')}>
        <IconButton
          icon="sidebar"
          label={t(sidebar ? 'app.viewer.toolbar.sidebarHide' : 'app.viewer.toolbar.sidebarShow')}
          aria-pressed={sidebar}
          onClick={() => {
            setSidebar((s) => !s);
          }}
        />
        <span className="viewer-toolbar-pages">
          <label className="ui-visually-hidden" htmlFor="viewer-page-number">
            {t('app.viewer.toolbar.pageNumber')}
          </label>
          <input
            key={current}
            id="viewer-page-number"
            className="ui-input viewer-page-input"
            inputMode="numeric"
            defaultValue={current + 1}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const n = Number.parseInt(e.currentTarget.value, 10);
                if (Number.isFinite(n)) goTo(n - 1);
              }
            }}
          />
          <span>{t('app.viewer.toolbar.pageCount', { count })}</span>
        </span>
        <span className="viewer-toolbar-group">
          <IconButton
            icon="minus"
            label={t('app.viewer.toolbar.zoomOut')}
            onClick={() => {
              zoomBy(-1);
            }}
          />
          <label className="ui-visually-hidden" htmlFor="viewer-zoom">
            {t('app.viewer.toolbar.zoom')}
          </label>
          <select
            id="viewer-zoom"
            className="ui-input viewer-zoom"
            value={zoomSelect}
            onChange={(e) => {
              const v = e.currentTarget.value;
              if (v === 'width' || v === 'page') setZoom({ mode: v });
              else if (v !== 'custom') setZoom({ mode: 'custom', value: clampZoom(Number(v)) });
            }}
          >
            {zoomOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <IconButton
            icon="plus"
            label={t('app.viewer.toolbar.zoomIn')}
            onClick={() => {
              zoomBy(1);
            }}
          />
        </span>
        <span className="viewer-toolbar-group">
          <IconButton
            icon="search"
            label={t('app.viewer.toolbar.find')}
            aria-pressed={findOpen}
            onClick={() => {
              setFindOpen((o) => !o);
              focusFind();
            }}
          />
          <IconButton
            icon="moon"
            label={t('app.viewer.toolbar.night')}
            aria-pressed={night}
            onClick={() => {
              setNight((n) => !n);
            }}
          />
          <IconButton
            icon="present"
            label={t('app.viewer.toolbar.present')}
            onClick={() => {
              setPresenting(true);
            }}
          />
          <IconButton
            icon="print"
            label={t('app.viewer.toolbar.print')}
            disabled={printing !== undefined}
            onClick={print}
          />
          <IconButton icon="close" label={t('app.viewer.toolbar.close')} onClick={onClose} />
        </span>
      </div>

      {findOpen && (
        <div
          ref={findBox}
          className="viewer-find"
          role="search"
          aria-label={t('app.viewer.find.label')}
        >
          <Input
            type="search"
            label={t('app.viewer.find.input')}
            value={query}
            optional
            onChange={(e) => {
              setQuery(e.currentTarget.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                stepMatch(e.shiftKey ? -1 : 1);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setFindOpen(false);
                setQuery('');
              }
            }}
          />
          <IconButton
            icon="chevron-up"
            label={t('app.viewer.find.previous')}
            disabled={search.matches.length === 0}
            onClick={() => {
              stepMatch(-1);
            }}
          />
          <IconButton
            icon="chevron-down"
            label={t('app.viewer.find.next')}
            disabled={search.matches.length === 0}
            onClick={() => {
              stepMatch(1);
            }}
          />
          <p className="viewer-find-status" role="status" data-matches={search.matches.length}>
            {findStatus}
          </p>
          <IconButton
            icon="close"
            label={t('app.viewer.find.close')}
            onClick={() => {
              setFindOpen(false);
              setQuery('');
            }}
          />
        </div>
      )}

      {printing !== undefined && (
        <div className="viewer-print-status">
          <Progress
            label={t('app.viewer.print.preparing', { done: printing.done, count })}
            value={count > 0 ? printing.done / count : 0}
          />
          <Button
            onClick={() => {
              printing.controller.abort();
            }}
          >
            {t('app.viewer.print.cancel')}
          </Button>
        </div>
      )}

      <div className="viewer-body">
        {sidebar && (
          <Sidebar
            session={session}
            sizes={sizes}
            currentPage={current}
            dpr={dpr}
            t={t}
            onGoTo={(p) => {
              goTo(p);
            }}
          />
        )}
        <div
          ref={scroller}
          className="viewer-scroller"
          role="region"
          aria-label={t('app.viewer.pages.label')}
          tabIndex={0}
          onScroll={onScroll}
        >
          <div
            className="viewer-stack"
            style={{ blockSize: layout.totalHeight, inlineSize: contentWidth }}
          >
            {pages}
          </div>
        </div>
      </div>

      {presenting && (
        <Presentation
          session={session}
          sizes={sizes}
          start={current}
          night={night}
          t={t}
          onExit={(page) => {
            setPresenting(false);
            requestAnimationFrame(() => {
              goTo(page);
            });
          }}
        />
      )}
    </div>
  );
}
