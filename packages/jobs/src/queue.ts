/**
 * The job queue: interactive jobs before batch jobs, first in first out within a class. Small and
 * array-backed on purpose: a pool rarely has more than a few hundred jobs waiting, and the scheduler
 * needs to scan it in order (a job may be pinned to one worker or prefer one).
 */
import type { JobPriority } from './types';

const RANK: Readonly<Record<JobPriority, number>> = { interactive: 0, batch: 1 };

export interface Queueable {
  readonly priority: JobPriority;
  /** Submission order; ties are broken by it. */
  readonly seq: number;
}

export class JobQueue<T extends Queueable> {
  readonly #items: T[] = [];

  get size(): number {
    return this.#items.length;
  }

  /** Inserts after every item of the same or a higher class (stable). */
  push(item: T): void {
    const rank = RANK[item.priority];
    let at = this.#items.length;
    while (at > 0) {
      const before = this.#items[at - 1];
      if (before === undefined || RANK[before.priority] <= rank) break;
      at--;
    }
    this.#items.splice(at, 0, item);
  }

  /** Removes an item; returns false if it was not queued. */
  remove(item: T): boolean {
    const at = this.#items.indexOf(item);
    if (at < 0) return false;
    this.#items.splice(at, 1);
    return true;
  }

  /** The items in the order they should start. Don't modify the queue while iterating it. */
  [Symbol.iterator](): IterableIterator<T> {
    return this.#items[Symbol.iterator]();
  }

  /** Removes and returns every item. */
  drain(): T[] {
    return this.#items.splice(0, this.#items.length);
  }
}
