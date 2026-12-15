import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useUi } from '../i18n.tsx';
import { PageThumb } from './Files.tsx';

export interface GridPage {
  /** Stable id of the page (it keeps its id when it moves). */
  id: string;
  width: number;
  height: number;
  src?: string | undefined;
}

export interface PageGridProps {
  pages: readonly GridPage[];
  /** Ids of the selected pages. */
  selected: ReadonlySet<string>;
  onSelect: (selected: Set<string>) => void;
  /** Move the page at `from` to index `to` (Alt + arrow key). Leave out for a read-only order. */
  onReorder?: ((from: number, to: number) => void) | undefined;
  /** Accessible name; defaults to "Pages". */
  label?: string | undefined;
}

/** Whether the element's text runs right to left (arrow keys follow the visual direction). */
function isRtl(el: Element): boolean {
  return getComputedStyle(el).direction === 'rtl';
}

/**
 * The page grid (design.md §8: grid ARIA pattern, keyboard reordering). One focusable cell at a time
 * (roving tabindex). ←/→ move in reading order (mirrored in RTL), ↑/↓ move a visual row, Home/End jump.
 * Space or Enter toggles the selection, Ctrl/Cmd+A selects all; with the mouse, Ctrl/Cmd+click toggles
 * and Shift+click selects a run. Alt with an arrow moves the focused page, and a live region says where.
 */
export function PageGrid({ pages, selected, onSelect, onReorder, label }: PageGridProps) {
  const { t } = useUi();
  const helpId = useId();
  const [focus, setFocus] = useState(0);
  const [anchor, setAnchor] = useState(0);
  const [announce, setAnnounce] = useState('');
  const cells = useRef<(HTMLDivElement | null)[]>([]);
  const wantFocus = useRef(false);

  useEffect(() => {
    if (focus >= pages.length && pages.length > 0) setFocus(pages.length - 1);
  }, [focus, pages.length]);

  useEffect(() => {
    if (wantFocus.current) {
      cells.current[focus]?.focus();
      wantFocus.current = false;
    }
  });

  const moveTo = (i: number) => {
    wantFocus.current = true;
    setFocus(Math.max(0, Math.min(pages.length - 1, i)));
  };

  const toggle = (i: number) => {
    const id = pages[i]?.id;
    if (id === undefined) return;
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelect(next);
    setAnchor(i);
  };

  const selectRun = (i: number) => {
    const [lo, hi] = anchor <= i ? [anchor, i] : [i, anchor];
    onSelect(new Set(pages.slice(lo, hi + 1).map((p) => p.id)));
  };

  /** The cell one visual row up or down from `i`, nearest in the inline direction. */
  const rowNeighbour = (i: number, dir: 1 | -1): number => {
    const here = cells.current[i]?.getBoundingClientRect();
    if (!here) return i;
    let best = i;
    let bestRow = Infinity;
    let bestDx = Infinity;
    cells.current.forEach((el, j) => {
      if (!el || j === i) return;
      const r = el.getBoundingClientRect();
      const dy = (r.top - here.top) * dir;
      if (dy <= 1) return;
      const dx = Math.abs(r.left - here.left);
      if (dy < bestRow - 1 || (Math.abs(dy - bestRow) <= 1 && dx < bestDx)) {
        best = j;
        bestRow = dy;
        bestDx = dx;
      }
    });
    return best;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>, i: number) => {
    const rtl = isRtl(e.currentTarget);
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const backward = rtl ? 'ArrowRight' : 'ArrowLeft';
    if (e.altKey && onReorder && (e.key === forward || e.key === backward)) {
      e.preventDefault();
      const to = e.key === forward ? i + 1 : i - 1;
      if (to < 0 || to >= pages.length) return;
      onReorder(i, to);
      setAnnounce(t('ui.page.moved', { from: i + 1, to: to + 1 }));
      moveTo(to);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      onSelect(new Set(pages.map((p) => p.id)));
      return;
    }
    const next: Record<string, () => number> = {
      [forward]: () => i + 1,
      [backward]: () => i - 1,
      ArrowDown: () => rowNeighbour(i, 1),
      ArrowUp: () => rowNeighbour(i, -1),
      Home: () => 0,
      End: () => pages.length - 1,
    };
    const go = next[e.key];
    if (go) {
      e.preventDefault();
      const to = go();
      moveTo(to);
      if (e.shiftKey) selectRun(to);
      return;
    }
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      toggle(i);
    }
  };

  const onClick = (e: MouseEvent<HTMLDivElement>, i: number) => {
    setFocus(i);
    if (e.shiftKey) selectRun(i);
    else if (e.ctrlKey || e.metaKey) toggle(i);
    else {
      const id = pages[i]?.id;
      if (id !== undefined) onSelect(new Set([id]));
      setAnchor(i);
    }
  };

  return (
    <div className="ui-page-grid-wrap">
      <p id={helpId} className="ui-field-hint">
        {t('ui.page.gridHelp')}
      </p>
      <div
        role="grid"
        className="ui-page-grid"
        aria-label={label ?? t('ui.page.grid')}
        aria-describedby={helpId}
        aria-multiselectable="true"
      >
        <div role="row" className="ui-page-grid-row">
          {pages.map((p, i) => (
            <div
              key={p.id}
              ref={(el) => {
                cells.current[i] = el;
              }}
              role="gridcell"
              data-page-id={p.id}
              className="ui-page-grid-cell"
              tabIndex={i === focus ? 0 : -1}
              aria-selected={selected.has(p.id)}
              onKeyDown={(e) => {
                onKeyDown(e, i);
              }}
              onClick={(e) => {
                onClick(e, i);
              }}
            >
              <PageThumb
                number={i + 1}
                count={pages.length}
                src={p.src}
                width={p.width}
                height={p.height}
                selected={selected.has(p.id)}
              />
            </div>
          ))}
        </div>
      </div>
      <p className="ui-field-hint" aria-live="polite">
        {t('ui.page.selectedCount', { count: selected.size })}
      </p>
      <p className="ui-visually-hidden" aria-live="assertive">
        {announce}
      </p>
    </div>
  );
}
