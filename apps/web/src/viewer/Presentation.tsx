/**
 * Presentation mode (P1-17): one page at a time, fitted to the screen, full screen where the
 * browser allows it (otherwise a fixed overlay over the page). Keys: → ↓ Page Down Space Enter
 * next; ← ↑ Page Up Backspace previous; Home, End; Esc leaves. A click shows the next page.
 */
import { IconButton } from '@anypdf/ui';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CSS_PX_PER_PT, fitZoom, type PageSize } from './layout.ts';
import { RenderCanvas } from './PageView.tsx';
import type { ViewerSession } from './session.ts';
import type { ViewerT } from './types.ts';

export interface PresentationProps {
  readonly session: ViewerSession;
  readonly sizes: readonly PageSize[];
  readonly start: number;
  readonly night: boolean;
  readonly t: ViewerT;
  readonly onExit: (page: number) => void;
}

const NEXT = new Set(['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter']);
const PREVIOUS = new Set(['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace']);

export function Presentation({ session, sizes, start, night, t, onExit }: PresentationProps) {
  const root = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(start);
  const [screen, setScreen] = useState({ width: window.innerWidth, height: window.innerHeight });
  const pageRef = useRef(page);
  pageRef.current = page;
  const exitRef = useRef(onExit);
  exitRef.current = onExit;
  const last = session.pageCount - 1;

  useLayoutEffect(() => {
    const el = root.current;
    if (el === null) return;
    el.focus();
    let entered = false;
    const onChange = () => {
      if (document.fullscreenElement === el) entered = true;
      else if (entered) exitRef.current(pageRef.current);
    };
    document.addEventListener('fullscreenchange', onChange);
    // Full screen needs the click that opened presentation mode; without it, the overlay stays.
    // A resolved request also counts as entered: WebKit can deliver the entering
    // `fullscreenchange` late, when `fullscreenElement` already reads null again (Escape pressed
    // soon after), so that event alone would leave the overlay open after full screen ended.
    el.requestFullscreen().then(
      () => {
        entered = true;
      },
      () => undefined,
    );
    const resize = () => {
      setScreen({ width: el.clientWidth, height: el.clientHeight });
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      observer.disconnect();
      if (document.fullscreenElement === el) document.exitFullscreen().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        exitRef.current(pageRef.current);
      } else if (NEXT.has(e.key)) {
        e.preventDefault();
        setPage((p) => Math.min(last, p + 1));
      } else if (PREVIOUS.has(e.key)) {
        e.preventDefault();
        setPage((p) => Math.max(0, p - 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setPage(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setPage(last);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [last]);

  const size = sizes[page] ?? { width: 1, height: 1 };
  const zoom = fitZoom('page', size, screen, 0);
  const cssScale = zoom * CSS_PX_PER_PT;
  const damaged = session.pages[page]?.damaged === true;
  return (
    <div
      ref={root}
      className="viewer-presentation"
      role="dialog"
      aria-modal="true"
      aria-label={t('app.viewer.presentation.label')}
      tabIndex={-1}
      data-night={night ? '' : undefined}
      onClick={(e) => {
        if (e.target === e.currentTarget || (e.target as Element).tagName === 'CANVAS') {
          setPage((p) => Math.min(last, p + 1));
        }
      }}
    >
      <p className="viewer-presentation-status" aria-live="polite">
        {t('app.viewer.presentation.position', { page: page + 1, count: session.pageCount })}
      </p>
      {damaged ? (
        <p className="viewer-presentation-error">
          {t('ui.status.errorMessage', {
            message: t('app.viewer.pageError.title', { page: page + 1 }),
          })}
        </p>
      ) : (
        <RenderCanvas
          key={page}
          session={session}
          page={page}
          scale={Math.round(cssScale * window.devicePixelRatio * 100) / 100}
          priority="interactive"
          delay={0}
          className="viewer-presentation-canvas"
          style={{ inlineSize: size.width * cssScale, blockSize: size.height * cssScale }}
        />
      )}
      <div className="viewer-presentation-controls">
        <IconButton
          icon="chevron-up"
          label={t('app.viewer.presentation.previous')}
          disabled={page === 0}
          onClick={() => {
            setPage((p) => Math.max(0, p - 1));
          }}
        />
        <IconButton
          icon="chevron-down"
          label={t('app.viewer.presentation.next')}
          disabled={page === last}
          onClick={() => {
            setPage((p) => Math.min(last, p + 1));
          }}
        />
        <IconButton
          icon="close"
          label={t('app.viewer.presentation.exit')}
          onClick={() => {
            onExit(page);
          }}
        />
      </div>
    </div>
  );
}
