/** Fictional example module for the benchmark corpus. */
export interface Box {
  code: string;
  shelf: number;
  pages: number;
}

export function totalPages(boxes: readonly Box[]): number {
  return boxes.reduce((sum, b) => sum + b.pages, 0);
}

export function byShelf(boxes: readonly Box[]): Map<number, Box[]> {
  const out = new Map<number, Box[]>();
  for (const b of boxes) {
    const list = out.get(b.shelf) ?? [];
    list.push(b);
    out.set(b.shelf, list);
  }
  return out;
}

const veryLongLine = 'This line is intentionally long so that a converter must either wrap it or let it run past the right margin of the page';
export default veryLongLine;
