/**
 * Names this package owns in the origin's storage. Everything AnyPDF keeps on the device lives
 * under these names, so "clear all data" knows exactly what to remove (ADR-0004 §3).
 */

/** The Dexie (IndexedDB) database that holds metadata. */
export const DB_NAME = 'anypdf';

/**
 * Databases to delete when `indexedDB.databases()` is missing (Firefox before 126, Inferred).
 * Dexie keeps its own `__dbnames` list in browsers without `databases()`.
 */
export const KNOWN_DATABASES: readonly string[] = [DB_NAME, '__dbnames'];

/** OPFS folder holding file bytes. Entries are named by random id, never by the user's file name. */
export const OPFS_FILES_DIR = 'files';

/**
 * OPFS folder for working files that only live while a job needs them: batch outputs and the batch
 * ZIP (P1-22), written there by the tools worker so a 100-file batch doesn't hold 100 outputs in
 * memory. Keys are random ids; nothing here has a database record, so `FileRepository.reconcile()`
 * (which only looks at `files/`) never sees it. Entries are removed by their batch, entries older
 * than a day by the next batch (`removeStale`), and everything by "clear all data".
 */
export const OPFS_TEMP_DIR = 'tmp';

/**
 * Cache Storage names starting with this prefix belong to the service-worker precache (the app
 * shell and core engines: public, content-hashed code, no user data). P1-04 must give the Workbox
 * precache this prefix, e.g. `setCacheNameDetails({ prefix: 'anypdf', precache: 'precache' })`.
 * Clear-all keeps these unless the user also removes the offline app (ADR-0004 §6, question 1).
 */
export const PRECACHE_PREFIX = 'anypdf-precache';

/**
 * IndexedDB databases the service worker owns (P1-04): Workbox's ExpirationPlugin keeps the URLs and
 * times of the runtime-cached pages and fonts there, never user data. The worker holds a connection
 * open, so deleting the database is blocked while it runs (P1-18: clear-all waited 5 s and reported
 * it left, whenever the worker had opened it). Clear-all empties it instead when it keeps the offline
 * app, and deletes it with the app otherwise.
 */
export const OFFLINE_APP_DATABASES: readonly string[] = ['workbox-expiration'];
