/**
 * Reads what the loader needs from qpdf's JSON output (`--json=2`, qpdf manual "qpdf JSON"):
 * page count, encryption, and each page's crop box and rotation, resolving inherited attributes
 * through `/Parent`. Values in JSON v2: numbers are JSON numbers, names start with `/`, indirect
 * references are strings like `"12 0 R"`, and a stream object is `{ "stream": { "dict": … } }`.
 */
import { normaliseRotation, type PageInfo } from '@anypdf/engine-api';

export interface QpdfJsonSummary {
  readonly pageCount: number;
  readonly encrypted: boolean;
  /** Undefined unless the output included the `qpdf` key (all objects). */
  readonly pages?: readonly PageInfo[];
}

type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };
type JsonObject = { readonly [key: string]: Json };

const REF = /^(\d+) (\d+) R$/;
const MAX_PARENT_DEPTH = 64;
/** Default page size when a damaged file has no usable box anywhere (US Letter, as PDF readers assume). */
const FALLBACK_BOX = [0, 0, 612, 792] as const;

/** Throws a plain Error (the caller maps it) if the output isn't the JSON qpdf promises. */
export function parseQpdfJson(text: string): QpdfJsonSummary {
  const root = JSON.parse(text) as Json;
  if (!isObject(root)) throw new Error('qpdf JSON: not an object');
  const pages = root['pages'];
  const encrypt = root['encrypt'];
  if (!Array.isArray(pages)) throw new Error('qpdf JSON: no pages array');
  const encrypted = isObject(encrypt) && encrypt['encrypted'] === true;
  const objects = objectTable(root['qpdf']);
  if (objects === undefined) return { pageCount: pages.length, encrypted };

  const infos = (pages as readonly Json[]).map((page, index): PageInfo => {
    const ref = isObject(page) && typeof page['object'] === 'string' ? page['object'] : undefined;
    const dict = ref === undefined ? undefined : dictionaryOf(objects, ref);
    const box =
      numberArray(objects, inherited(objects, dict, '/CropBox')) ??
      numberArray(objects, inherited(objects, dict, '/MediaBox')) ??
      FALLBACK_BOX;
    const [x1, y1, x2, y2] = box;
    const rotate = resolve(objects, inherited(objects, dict, '/Rotate'));
    return {
      index,
      width: Math.abs(x2 - x1),
      height: Math.abs(y2 - y1),
      rotation: (typeof rotate === 'number' ? normaliseRotation(rotate) : undefined) ?? 0,
    };
  });
  return { pageCount: pages.length, encrypted, pages: infos };
}

function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `qpdf` key: `[ { header }, { "obj:1 0 R": { "value": … } | { "stream": { "dict": … } }, … } ]`. */
function objectTable(value: Json | undefined): ReadonlyMap<string, Json> | undefined {
  if (!Array.isArray(value)) return undefined;
  const table = (value as readonly Json[])[1];
  if (!isObject(table)) return undefined;
  const objects = new Map<string, Json>();
  for (const [key, entry] of Object.entries(table)) {
    if (!key.startsWith('obj:') || !isObject(entry)) continue;
    const stream = entry['stream'];
    const body = isObject(stream) ? stream['dict'] : entry['value'];
    if (body !== undefined) objects.set(key.slice(4), body);
  }
  return objects;
}

function resolve(objects: ReadonlyMap<string, Json>, value: Json | undefined): Json | undefined {
  let current = value;
  for (let i = 0; i < MAX_PARENT_DEPTH && typeof current === 'string' && REF.test(current); i++) {
    current = objects.get(current);
  }
  return current;
}

function dictionaryOf(objects: ReadonlyMap<string, Json>, ref: string): JsonObject | undefined {
  const value = resolve(objects, ref);
  return isObject(value) ? value : undefined;
}

/** Looks up a page attribute, then its ancestors' (PDF 32000-1 §7.7.3.4), with a cycle guard. */
function inherited(
  objects: ReadonlyMap<string, Json>,
  dict: JsonObject | undefined,
  key: string,
): Json | undefined {
  let node = dict;
  for (let depth = 0; node !== undefined && depth < MAX_PARENT_DEPTH; depth++) {
    if (key in node) return node[key];
    const parent = node['/Parent'];
    node = typeof parent === 'string' ? dictionaryOf(objects, parent) : undefined;
  }
  return undefined;
}

function numberArray(
  objects: ReadonlyMap<string, Json>,
  value: Json | undefined,
): readonly [number, number, number, number] | undefined {
  const array = resolve(objects, value);
  if (!Array.isArray(array) || array.length !== 4) return undefined;
  const numbers = (array as readonly Json[]).map((v) => resolve(objects, v));
  if (!numbers.every((n): n is number => typeof n === 'number' && Number.isFinite(n))) {
    return undefined;
  }
  const [a, b, c, d] = numbers as [number, number, number, number];
  return [a, b, c, d];
}
