/**
 * One page of the viewer (P1-17): the rendered bitmap, sharp tiles at high zoom, the text layer
 * built from PDFium's runs (ADR-0002 §3 point 2), search highlights and a per-page error.
 *
 * Geometry inside a page is in PDF view space, which runs left to right whatever the UI language,
 * so the page box is `dir="ltr"` and its children are placed with inline-start insets.
 */
import type { PageText, Rect } from '@anypdf/engine-api';
import type { JobPriority } from '@anypdf/jobs';
import { Button, Icon } from '@anypdf/ui';
import { Fragment, memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { renderPlan, visibleTiles, type PageSize, type Tile } from './layout.ts';
import { runSeparators, type SearchMatch } from './search.ts';
import type { ViewerSession } from './session.ts';
import type { ViewerT } from './types.ts';

/** Percent of `whole`, as a CSS length. */
export function pct(part: number, whole: number): string {
  return `${String(whole > 0 ? (part / whole) * 100 : 0)}%`;
}

/** Places a child of the page box: a rectangle in points, as percentages of the page. */
export function placeAt(rect: Rect, page: PageSize): CSSProperties {
  return {
    insetInlineStart: pct(rect.x, page.width),
    insetBlockStart: pct(rect.y, page.height),
    inlineSize: pct(rect.width, page.width),
    blockSize: pct(rect.height, page.height),
  };
}

/** Hands a bitmap to a canvas without copying it on the main thread (Development.md §10). */
export function paint(canvas: HTMLCanvasElement, bitmap: ImageBitmap): void {
  const ctx = canvas.getContext('bitmaprenderer');
  if (ctx !== null) {
    ctx.transferFromImageBitmap(bitmap);
    return;
  }
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  bitmap.close();
}

/** The engine error code of a rejected job, if it has one. */
export function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String(error.code)
    : undefined;
}

export interface RenderCanvasProps {
  readonly session: ViewerSession;
  readonly page: number;
  /** Device pixels per point. */
  readonly scale: number;
  readonly region?: Tile;
  readonly priority: JobPriority;
  /** Wait this long before asking for pixels, so pages that only fly past cost nothing. */
  readonly delay: number;
  readonly className: string;
  readonly style?: CSSProperties;
  readonly onPainted?: () => void;
  readonly onFailed?: (code: string | undefined) => void;
}

/**
 * A canvas that renders one page or region in a worker. Unmounting (the page left the window) or a
 * new scale cancels the job (P1-08 cancellation). While a new scale renders, the old bitmap stays,
 * stretched by CSS, so zooming never flashes blank.
 */
export function RenderCanvas(props: RenderCanvasProps) {
  const { session, page, scale, region, delay, className, style } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    const controller = new AbortController();
    let started = false;
    const timer = setTimeout(() => {
      started = true;
      const { priority } = latest.current;
      session
        .render({
          page,
          scale,
          ...(region === undefined ? {} : { region }),
          priority,
          signal: controller.signal,
        })
        .then(
          (bitmap) => {
            const canvas = ref.current;
            if (controller.signal.aborted || canvas === null) {
              bitmap.close();
              return;
            }
            paint(canvas, bitmap);
            canvas.dataset['painted'] = '';
            latest.current.onPainted?.();
          },
          (error: unknown) => {
            if (!controller.signal.aborted) latest.current.onFailed?.(errorCode(error));
          },
        );
    }, delay);
    return () => {
      clearTimeout(timer);
      if (!started) session.stats.skipped++;
      controller.abort();
    };
    // `delay` and `priority` apply to the first request only; a region is identified by its key.
  }, [session, page, scale, region?.key]);
  return <canvas ref={ref} className={className} style={style} aria-hidden="true" />;
}

// ------------------------------------------------------------------ text layer

let measureContext: CanvasRenderingContext2D | null | undefined;
let measureFamily = '';

/** Width of `text` at a 100 px font, in the text layer's font. */
function measure(text: string, family: string): number {
  measureContext ??= document.createElement('canvas').getContext('2d');
  if (measureContext === null) return 0;
  if (family !== measureFamily) {
    measureContext.font = `100px ${family}`;
    measureFamily = family;
  }
  return measureContext.measureText(text).width;
}

const SPACE = ' ';

interface TextLayerProps {
  readonly session: ViewerSession;
  readonly page: number;
  readonly size: PageSize;
  readonly cssScale: number;
}

/**
 * Transparent text over the bitmap, one span per PDFium run, stretched to the run's box so a
 * selection lies on the ink. Line breaks and spaces between runs make copy read like the page.
 * Screen readers read the spans as the page's text.
 */
function TextLayer({ session, page, size, cssScale }: TextLayerProps) {
  const [text, setText] = useState<PageText | undefined>(undefined);
  const ref = useRef<HTMLDivElement>(null);
  const [family, setFamily] = useState('');
  useEffect(() => {
    let live = true;
    session.text(page, 'interactive').then(
      (t) => {
        if (live) setText(t);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [session, page]);
  useEffect(() => {
    if (ref.current !== null) setFamily(getComputedStyle(ref.current).fontFamily);
  }, [text]);
  const ratios = useMemo(
    () =>
      text?.runs.map((run) => {
        if (family === '' || run.direction === 'ttb' || run.box.height <= 0) return 1;
        const natural = (measure(run.text, family) * run.box.height) / 100;
        return natural > 0 ? run.box.width / natural : 1;
      }) ?? [],
    [text, family],
  );
  if (text === undefined) return <div ref={ref} className="viewer-text" />;
  const separators = runSeparators(text);
  return (
    <div ref={ref} className="viewer-text" data-text-layer="ready">
      {text.runs.map((run, i) => (
        <Fragment key={i}>
          {separators[i] === '\n' ? <br /> : separators[i] === ' ' ? SPACE : null}
          <span
            dir={run.direction === 'rtl' ? 'rtl' : undefined}
            style={{
              insetInlineStart: pct(run.box.x, size.width),
              insetBlockStart: pct(run.box.y, size.height),
              fontSize: run.box.height * cssScale,
              transform: `scaleX(${String(ratios[i] ?? 1)})`,
            }}
          >
            {run.text}
          </span>
        </Fragment>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ page

export interface PageViewProps {
  readonly session: ViewerSession;
  readonly index: number;
  readonly size: PageSize;
  /** Position and size of the page box in the stack, CSS px. */
  readonly top: number;
  readonly start: number;
  readonly width: number;
  readonly height: number;
  /** CSS px per point. */
  readonly cssScale: number;
  readonly dpr: number;
  /** The part of the page on screen, in page CSS px; undefined when off screen. */
  readonly visible: { x: number; y: number; width: number; height: number } | undefined;
  readonly matches: readonly SearchMatch[];
  /** Index into `matches` of the current match, or -1. */
  readonly current: number;
  readonly t: ViewerT;
  readonly onPainted: (index: number) => void;
}

/** Device scales are rounded so a tiny zoom change doesn't ask for a new bitmap. */
const roundScale = (s: number): number => Math.max(0.01, Math.round(s * 100) / 100);

export const PageView = memo(function PageView(props: PageViewProps) {
  const { session, index, size, cssScale, dpr, visible, matches, current, t } = props;
  const info = session.pages[index];
  const [failure, setFailure] = useState<string | undefined>(
    info?.damaged === true ? 'damaged-file' : undefined,
  );
  const [attempt, setAttempt] = useState(0);
  const [painted, setPainted] = useState(false);
  const plan = renderPlan(size, cssScale, dpr);
  const baseScale = roundScale(plan.baseScale);
  const tileScale = plan.tileScale === undefined ? undefined : roundScale(plan.tileScale);
  const tiles =
    tileScale !== undefined && visible !== undefined && painted
      ? visibleTiles(size, cssScale, visible)
      : [];
  const onScreen = visible !== undefined;
  const page = index + 1;

  return (
    <div
      className="viewer-page"
      role="group"
      aria-label={t('app.viewer.pages.page', { page, count: session.pageCount })}
      dir="ltr"
      data-page={index}
      data-state={failure !== undefined ? 'error' : painted ? 'painted' : 'loading'}
      style={{
        insetBlockStart: props.top,
        insetInlineStart: props.start,
        inlineSize: props.width,
        blockSize: props.height,
      }}
    >
      {failure !== undefined ? (
        <PageError
          page={page}
          damaged={failure === 'damaged-file'}
          t={t}
          onRetry={() => {
            setFailure(undefined);
            setAttempt((a) => a + 1);
          }}
        />
      ) : (
        <>
          <RenderCanvas
            key={`base-${String(attempt)}`}
            session={session}
            page={index}
            scale={baseScale}
            priority={onScreen ? 'interactive' : 'batch'}
            delay={onScreen ? 0 : 120}
            className="viewer-canvas"
            onPainted={() => {
              setPainted(true);
              props.onPainted(index);
            }}
            onFailed={(code) => {
              setFailure(code ?? 'failed');
            }}
          />
          {tileScale !== undefined &&
            tiles.map((tile) => (
              <RenderCanvas
                key={`${String(tileScale)}:${tile.key}`}
                session={session}
                page={index}
                scale={tileScale}
                region={tile}
                priority="interactive"
                delay={60}
                className="viewer-tile"
                style={placeAt(tile, size)}
              />
            ))}
          {matches.length > 0 && (
            <div className="viewer-highlights" aria-hidden="true">
              {matches.map((match, m) =>
                match.rects.map((rect, r) => (
                  <div
                    key={`${String(m)}-${String(r)}`}
                    className="viewer-match"
                    data-current={m === current ? '' : undefined}
                    style={placeAt(rect, size)}
                  />
                )),
              )}
            </div>
          )}
          {painted && <TextLayer session={session} page={index} size={size} cssScale={cssScale} />}
        </>
      )}
    </div>
  );
});

interface PageErrorProps {
  readonly page: number;
  readonly damaged: boolean;
  readonly t: ViewerT;
  readonly onRetry: () => void;
}

/**
 * A page that can't be drawn says so in place of a blank (still-open.md "Unloadable pages are
 * invisible"): error icon, "Error:" title, why and what to do (design.md §6).
 */
function PageError({ page, damaged, t, onRetry }: PageErrorProps) {
  return (
    <div className="viewer-page-error ui-status" data-status="error" role="note">
      <Icon name="error" size="lg" />
      <div className="ui-status-body">
        <p className="viewer-page-error-title">
          {t('ui.status.errorMessage', {
            message: t('app.viewer.pageError.title', { page }),
          })}
        </p>
        <p>{t(damaged ? 'app.viewer.pageError.damagedWhy' : 'app.viewer.pageError.failedWhy')}</p>
        <p>{t(damaged ? 'app.viewer.pageError.damagedFix' : 'app.viewer.pageError.failedFix')}</p>
        {!damaged && <Button onClick={onRetry}>{t('app.viewer.pageError.retry')}</Button>}
      </div>
    </div>
  );
}
