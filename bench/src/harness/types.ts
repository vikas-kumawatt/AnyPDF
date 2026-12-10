/**
 * The engine-agnostic adapter contract. An engine (P0-03 and later) implements some tasks; the
 * runner gives each adapter only the files whose purposes match a task it supports, and scores
 * the output against the corpus truth with bench/src/metrics. Adapters never see the truth
 * except the built-in `oracle`, which exists to check the scoring pipeline.
 */
import type { ManifestEntry, Truth } from '../corpus/types.ts';

export const TASKS = [
  'open',
  'extract-text',
  'ocr',
  'tables',
  'pdf-to-docx',
  'compress',
  'redaction',
  'convert-to-pdf',
] as const;
export type TaskKind = (typeof TASKS)[number];

export interface TaskInput {
  entry: ManifestEntry;
  /** Absolute path of the corpus file. */
  path: string;
  bytes: Uint8Array;
  /** User password from the manifest expectation, when the file is encrypted. */
  password?: string;
  /** Redaction only: the strings to remove. */
  secrets?: string[];
  /** Only for adapters with `usesTruth` (the oracle). */
  truth?: Truth;
}

export type TaskOutput =
  /** open: did it open, how many pages, or which error class. */
  | { kind: 'open'; ok: boolean; pages?: number; errorClass?: string }
  /** extract-text, ocr: text per page; ocr may add word boxes in the truth's coordinate space. */
  | {
      kind: 'text';
      pages: string[];
      words?: { text: string; box: [number, number, number, number] }[][];
    }
  | { kind: 'tables'; tables: string[][][] }
  /** pdf-to-docx: the converted document's text, tables and image count (read back by the adapter). */
  | { kind: 'docx'; bytes?: Uint8Array; text: string; tables?: string[][][]; images?: number }
  /** compress, redaction, convert-to-pdf: the output file (plus its extracted text, for redaction). */
  | { kind: 'file'; bytes: Uint8Array; pages?: number; text?: string }
  | { kind: 'unsupported'; reason: string };

export interface Adapter {
  name: string;
  version: string;
  /** Short description shown in the report. */
  description: string;
  tasks: readonly TaskKind[];
  usesTruth?: boolean;
  run(task: TaskKind, input: TaskInput): Promise<TaskOutput> | TaskOutput;
  close?(): Promise<void> | void;
}

export interface Score {
  /** 0..1, higher is better; undefined when the task only records a measurement. */
  score?: number;
  pass?: boolean;
  /** Named measurements (cer, wer, iou, ratio, leaks…). */
  metrics: Record<string, number>;
  note?: string;
}

export interface ResultRow {
  adapter: string;
  task: TaskKind;
  id: string;
  category: string;
  ms: number;
  status: 'ok' | 'error' | 'unsupported' | 'skipped';
  error?: string;
  score?: number;
  pass?: boolean;
  metrics: Record<string, number>;
  note?: string;
}

export interface Summary {
  adapter: string;
  task: TaskKind;
  files: number;
  ok: number;
  errors: number;
  unsupported: number;
  passRate?: number;
  meanScore?: number;
  /** Means of each named metric over rows that report it. */
  means: Record<string, number>;
  msP50: number;
  msP95: number;
}

export interface Results {
  schema: 1;
  corpus: string;
  manifestSha256: string;
  startedAt: string;
  durationMs: number;
  environment: { node: string; platform: string; arch: string; gitCommit?: string };
  adapters: { name: string; version: string; description: string; tasks: readonly TaskKind[] }[];
  corpusCheck: {
    entries: number;
    checked: number;
    missing: string[];
    mismatched: string[];
    notBuilt: string[];
  };
  summaries: Summary[];
  rows: ResultRow[];
}
