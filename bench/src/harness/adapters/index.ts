/** Built-in adapters. Engines from P0-03 on are added here or passed with `--adapter <module>`. */
import type { Adapter } from '../types.ts';
import { oracle } from './oracle.ts';
import { sniff } from './sniff.ts';

export const BUILT_IN: Record<string, Adapter> = {
  [oracle.name]: oracle,
  [sniff.name]: sniff,
};
