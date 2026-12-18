import { themes, tokens } from '@anypdf/tokens';

/**
 * Browser UI colour (`<meta name="theme-color">`, P1-04): the page background of each theme, from the
 * tokens, keyed to the system colour scheme. The manifest's `theme_color` uses the light value.
 */
export const THEME_COLORS: readonly { color: string; media: string }[] = [
  { color: tokens['color.bg'], media: '(prefers-color-scheme: light)' },
  { color: themes.dark['color.bg'], media: '(prefers-color-scheme: dark)' },
];
