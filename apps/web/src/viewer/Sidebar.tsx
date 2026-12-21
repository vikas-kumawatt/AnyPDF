/**
 * The viewer's sidebar (P1-17): page thumbnails (virtualised, rendered at low resolution with batch
 * priority, cancelled when they scroll away) and the document outline.
 */
import type { OutlineItem } from '@anypdf/engine-api';
import { Tabs } from '@anypdf/ui';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CSS_PX_PER_PT, stackLayout, visibleRange, type PageSize } from './layout.ts';
import { RenderCanvas } from './PageView.tsx';
import type { ViewerSession } from './session.ts';
import type { ViewerT } from './types.ts';

export interface SidebarProps {
  readonly session: ViewerSession;
  readonly sizes: readonly PageSize[];
  readonly currentPage: number;
  readonly dpr: number;
  readonly t: ViewerT;
  readonly onGoTo: (page: number) => void;
}

export function Sidebar(props: SidebarProps) {
  const { t } = props;
  const [tab, setTab] = useState('thumbnails');
  return (
    <aside className="viewer-sidebar" aria-label={t('app.viewer.sidebar.label')}>
      <Tabs
        label={t('app.viewer.sidebar.label')}
        value={tab}
        onChange={setTab}
        items={[
          {
            id: 'thumbnails',
            label: t('app.viewer.sidebar.thumbnails'),
            panel: <Thumbnails {...props} />,
          },
          {
            id: 'outline',
            label: t('app.viewer.sidebar.outline'),
            panel: <Outline session={props.session} t={t} onGoTo={props.onGoTo} />,
          },
        ]}
      />
    </aside>
  );
}

function Thumbnails({ session, sizes, currentPage, dpr, t, onGoTo }: SidebarProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 0, width: 1, gap: 0 });
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el === null) return;
    const measure = () => {
      // The thumbnail width and the gap come from tokens (`--thumb-inline-size` on the probe,
      // `--space-3` as the list's row gap), applied by CSS; read them back as pixels.
      setView((v) => ({
        ...v,
        height: el.clientHeight,
        width: Math.max(1, probe.current?.clientWidth ?? 1),
        gap: parseFloat(getComputedStyle(el).rowGap) || 0,
      }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);
  const width = view.width;
  // Each thumbnail is `width` CSS px wide: a page of w × h points becomes width × width·h/w.
  const layout = useMemo(
    () =>
      stackLayout(
        sizes.map((s) => ({ width, height: s.width > 0 ? (width * s.height) / s.width : width })),
        1 / CSS_PX_PER_PT,
        view.gap,
      ),
    [sizes, width, view.gap],
  );
  const range = visibleRange(layout, view.top, view.height, view.height);
  // Keep the current page's thumbnail in view as the document scrolls.
  useEffect(() => {
    const el = scroller.current;
    if (el === null) return;
    const top = layout.tops[currentPage] ?? 0;
    const bottom = top + (layout.heights[currentPage] ?? 0);
    if (top < el.scrollTop || bottom > el.scrollTop + el.clientHeight) {
      el.scrollTop = top - layout.gap;
    }
  }, [currentPage, layout]);
  const items = [];
  for (let i = range.first; i <= range.last; i++) {
    const size = sizes[i];
    if (size === undefined) continue;
    const h = layout.heights[i] ?? 0;
    items.push(
      <li key={i} style={{ insetBlockStart: layout.tops[i] ?? 0, blockSize: h }}>
        <button
          type="button"
          className="viewer-thumb"
          aria-label={t('app.viewer.sidebar.thumbnail', { page: i + 1 })}
          aria-current={i === currentPage ? 'page' : undefined}
          onClick={() => {
            onGoTo(i);
          }}
        >
          {session.pages[i]?.damaged === true ? null : (
            <RenderCanvas
              session={session}
              page={i}
              scale={Math.max(0.01, Math.round(((width * dpr) / size.width) * 100) / 100)}
              priority="batch"
              delay={150}
              className="viewer-thumb-canvas"
            />
          )}
          <span className="viewer-thumb-label" aria-hidden="true">
            {i + 1}
          </span>
        </button>
      </li>,
    );
  }
  return (
    <div
      ref={scroller}
      className="viewer-thumbs"
      onScroll={(e) => {
        const top = e.currentTarget.scrollTop;
        setView((v) => (v.top === top ? v : { ...v, top }));
      }}
    >
      <div ref={probe} className="viewer-thumbs-probe" />
      <ol className="viewer-thumbs-list" style={{ blockSize: layout.totalHeight }}>
        {items}
      </ol>
    </div>
  );
}

function Outline({
  session,
  t,
  onGoTo,
}: {
  session: ViewerSession;
  t: ViewerT;
  onGoTo: (page: number) => void;
}) {
  const [items, setItems] = useState<readonly OutlineItem[] | undefined>(undefined);
  useEffect(() => {
    let live = true;
    session.outline().then(
      (outline) => {
        if (live) setItems(outline);
      },
      () => {
        if (live) setItems([]);
      },
    );
    return () => {
      live = false;
    };
  }, [session]);
  if (items === undefined) return null;
  if (items.length === 0) {
    return <p className="viewer-outline-empty">{t('app.viewer.sidebar.noOutline')}</p>;
  }
  return (
    <nav className="viewer-outline" aria-label={t('app.viewer.sidebar.outline')}>
      <OutlineList items={items} onGoTo={onGoTo} />
    </nav>
  );
}

function OutlineList({
  items,
  onGoTo,
}: {
  items: readonly OutlineItem[];
  onGoTo: (page: number) => void;
}) {
  return (
    <ul>
      {items.map((item, i) => (
        <li key={i}>
          {item.pageIndex === undefined ? (
            <span>{item.title}</span>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (item.pageIndex !== undefined) onGoTo(item.pageIndex);
              }}
            >
              {item.title}
            </button>
          )}
          {item.children.length > 0 && <OutlineList items={item.children} onGoTo={onGoTo} />}
        </li>
      ))}
    </ul>
  );
}
