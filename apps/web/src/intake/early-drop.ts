/**
 * The drop guard (src/intake/early-drop.js) as the text inlined in tool pages (ToolLayout): the same
 * bytes on every page, so the CSP needs one hash.
 */
import guard from './early-drop.js?raw';
import { inlineBootScript } from '../site/theme-script.ts';

export const EARLY_DROP_SCRIPT = inlineBootScript(guard);
