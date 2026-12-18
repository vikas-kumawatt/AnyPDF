import type { ReactNode } from 'react';

/**
 * Icons drawn for AnyPDF on a 24-unit grid (our own shapes, no icon set copied). They draw in
 * currentColor with the `icon.stroke-width` token (ui.css), so they follow the text colour and the
 * theme. Icons are decorative (`aria-hidden`): the meaning is always in visible text or a label next
 * to them (design.md §2.5). Direction icons carry `data-flip` and mirror in right-to-left text.
 */
export type IconName =
  | 'check'
  | 'warning'
  | 'error'
  | 'info'
  | 'close'
  | 'chevron-end'
  | 'chevron-down'
  | 'arrow-end'
  | 'upload'
  | 'download'
  | 'file'
  | 'search'
  | 'trash'
  | 'pack'
  | 'globe'
  | 'empty'
  | 'plus'
  | 'minus'
  | 'chevron-up'
  | 'moon'
  | 'present'
  | 'print'
  | 'sidebar';

const FLIPS: ReadonlySet<IconName> = new Set(['chevron-end', 'arrow-end', 'sidebar']);

const SHAPES: Record<IconName, ReactNode> = {
  check: <polyline points="4 12 10 18 20 6" />,
  warning: (
    <>
      <path d="M12 3 L22 20 H2 Z" />
      <line x1="12" y1="9" x2="12" y2="14" />
      <line x1="12" y1="17" x2="12" y2="17.01" />
    </>
  ),
  error: (
    <>
      <polygon points="8 2 16 2 22 8 22 16 16 22 8 22 2 16 2 8" />
      <line x1="9" y1="9" x2="15" y2="15" />
      <line x1="15" y1="9" x2="9" y2="15" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="11" x2="12" y2="17" />
      <line x1="12" y1="7.5" x2="12" y2="7.51" />
    </>
  ),
  close: (
    <>
      <line x1="6" y1="6" x2="18" y2="18" />
      <line x1="18" y1="6" x2="6" y2="18" />
    </>
  ),
  'chevron-end': <polyline points="9 5 16 12 9 19" />,
  'chevron-down': <polyline points="5 9 12 16 19 9" />,
  'arrow-end': (
    <>
      <line x1="4" y1="12" x2="20" y2="12" />
      <polyline points="14 6 20 12 14 18" />
    </>
  ),
  upload: (
    <>
      <line x1="12" y1="16" x2="12" y2="4" />
      <polyline points="7 9 12 4 17 9" />
      <path d="M4 16 V20 H20 V16" />
    </>
  ),
  download: (
    <>
      <line x1="12" y1="4" x2="12" y2="16" />
      <polyline points="7 11 12 16 17 11" />
      <line x1="4" y1="20" x2="20" y2="20" />
    </>
  ),
  file: (
    <>
      <path d="M6 2 H14 L19 7 V22 H6 Z" />
      <polyline points="14 2 14 7 19 7" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <line x1="16" y1="16" x2="21" y2="21" />
    </>
  ),
  trash: (
    <>
      <line x1="4" y1="7" x2="20" y2="7" />
      <path d="M9 7 V4 H15 V7" />
      <path d="M6 7 L7 21 H17 L18 7" />
    </>
  ),
  pack: (
    <>
      <polygon points="12 2 21 7 21 17 12 22 3 17 3 7" />
      <polyline points="3 7 12 12 21 7" />
      <line x1="12" y1="12" x2="12" y2="22" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="10" />
      <ellipse cx="12" cy="12" rx="4" ry="10" />
      <line x1="2" y1="12" x2="22" y2="12" />
    </>
  ),
  empty: (
    <>
      <path d="M5 5 H19 L21 13 V19 H3 V13 Z" />
      <path d="M3 13 H8 L10 16 H14 L16 13 H21" />
    </>
  ),
  plus: (
    <>
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </>
  ),
  minus: <line x1="5" y1="12" x2="19" y2="12" />,
  'chevron-up': <polyline points="5 15 12 8 19 15" />,
  moon: <path d="M20 14 A8 8 0 1 1 10 4 A6.5 6.5 0 0 0 20 14 Z" />,
  present: (
    <>
      <rect x="2" y="4" width="20" height="13" />
      <line x1="12" y1="17" x2="12" y2="21" />
      <line x1="8" y1="21" x2="16" y2="21" />
      <polygon points="10 8 15 10.5 10 13" />
    </>
  ),
  print: (
    <>
      <path d="M6 9 V3 H18 V9" />
      <rect x="2" y="9" width="20" height="8" />
      <rect x="6" y="14" width="12" height="7" />
    </>
  ),
  sidebar: (
    <>
      <rect x="3" y="4" width="18" height="16" />
      <line x1="9" y1="4" x2="9" y2="20" />
    </>
  ),
};

export interface IconProps {
  name: IconName;
  size?: 'sm' | 'md' | 'lg';
}

export function Icon({ name, size = 'md' }: IconProps) {
  return (
    <svg
      className="ui-icon"
      data-size={size}
      data-icon={name}
      data-flip={FLIPS.has(name) ? '' : undefined}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      {SHAPES[name]}
    </svg>
  );
}
