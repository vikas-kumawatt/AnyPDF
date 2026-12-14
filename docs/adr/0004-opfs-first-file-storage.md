# ADR-0004: OPFS-first file storage

- **Status:** Accepted (2026-12-09). §6 question 1 answered 2026-12-14 (P1-06)
- **Task:** P0-10 · **Implemented in:** P1-06 (storage package), P1-25 (workspace) · **Related requirements:** PLAT-04, PLAT-09, PLAT-11, PRD §6.3, §6.6

**Labels.** **Verified** means checked against a named source. **Inferred** means reasoned, not yet tested. Browser behaviour in this ADR is from prior knowledge (Inferred) until P1-06 tests it in Chromium, Firefox and WebKit.

---

## 1. Context

Every file stays on the device ([PRD §1.1](../../PRD.md#11-what-fully-local-no-cloud-no-server-means)). The app still has to hold a lot of data locally:

- **User files and their versions.** The workspace keeps files between tool steps and survives a reload (PLAT-04, PRD §6.6). Inputs go up to 2 GB or 10,000 pages (PRD §6.1). Workflows stream files between steps (AUTO-02).
- **Big outputs** (a 600 DPI export, a merged 2 GB file) must not be built as one Blob in memory ([Development.md §10](../../Development.md#10-performance-practices)).
- **Small structured data:** file metadata, version history, presets, workflows, settings, saved signatures.
- **Engine packs** (Office ~70 MB, OCR languages, AI models), which are cached separately (P1-07).

And three rules from the PRD: handle storage pressure with a quota estimate and cleanup (PLAT-09); offer "clear all local data" (PLAT-11); and **clearing all data really deletes OPFS, IndexedDB and caches** (PRD §6.3).

## 2. Options considered

### (a) Memory only (Blobs and ArrayBuffers)
- Simplest. Nothing persists, so the workspace can't survive a reload (fails PRD §6.6), and large files multiply in the JS heap. Rejected.

### (b) IndexedDB for everything, blobs included
- Works in every browser. Storing very large blobs in IndexedDB is slow, has no random access within a blob from a worker, and in some browsers has had size and reliability problems (Inferred).

### (c) OPFS for file blobs, IndexedDB for metadata (chosen)
- The Origin Private File System gives real files per origin, with `FileSystemSyncAccessHandle` in workers for fast, in-place, random-access reads and writes, and `getFile()` / `Blob.slice` for read-only access ([architecture §4.3](../../architecture.md#43-memory-model)).
- IndexedDB (through Dexie) holds what is small and queried: metadata, versions, presets, workflows, settings, signatures.

### (d) File System Access API (user-chosen folders) as the store
- Chromium-only, and a permission prompt per folder. Used for **delivery** (`showSaveFilePicker`) where available, never as the working store.

## 3. Decision

1. **OPFS holds file bytes:** inputs, intermediate results, versions and outputs. Workers read through `FileSystemSyncAccessHandle` (in a worker) or `Blob.slice`, so a large file is copied into the JS heap at most once. Large outputs are written straight to OPFS and delivered with `showSaveFilePicker` (Chromium) or a blob download as the fallback.
2. **IndexedDB, through Dexie, holds metadata:** file records and version history, presets, workflows, settings and saved signatures. Signature images can be encrypted with a key derived from a passphrase (WebCrypto PBKDF2 → AES-GCM; architecture §8).
3. **Engine packs live in Cache Storage**, managed by the pack manager (P1-07), not in OPFS.
4. **Persistence:** call `navigator.storage.persist()` after install ([architecture §7](../../architecture.md#7-pwa-and-offline)). Without it the browser may evict the origin's data under storage pressure.
5. **Quota:** show `navigator.storage.estimate()` in Settings, warn when space is low, and offer cleanup of old versions and packs (PLAT-09).
6. **Clear all data** deletes every OPFS entry, every IndexedDB database and every Cache Storage cache for the origin, and a test proves they are empty afterwards (P1-06 acceptance). By default it keeps the offline app's precache; an "also remove the offline app" option deletes that too (§6, question 1).
7. All access goes through `packages/storage`; no tool touches OPFS or IndexedDB directly. Recent files are opt-in and clearable (PLAT-04).

## 4. Consequences

**Good**
- Files of hundreds of MB or more can be processed page by page without exhausting memory, and the workspace survives reloads.
- Workers and workflows pass files by reference (a path in OPFS) instead of copying bytes between threads.
- Clear-all has exactly three places to wipe, and a test can check each.

**Bad**
- **Browser differences.** OPFS and `createSyncAccessHandle` need recent browsers (in our support range of Chrome/Edge ≥ 120, Firefox ≥ 120, Safari ≥ 17, Inferred) and behave differently in private browsing, where OPFS may be missing or tiny (Inferred). The storage package needs feature detection and an in-memory fallback that says files won't survive a reload.
- **Sync access handles are exclusive.** Only one `FileSystemSyncAccessHandle` can be open on a file at a time (Inferred, from the spec as we know it). A render pool of several workers can't all hold one on the same file, so read-only consumers must use `getFile()` / `Blob.slice`, and only the single writer holds a sync handle.
- **Eviction without persistence.** If `persist()` is denied, the workspace can vanish under storage pressure. The UI must say so rather than promise persistence.
- **Data at rest is not encrypted** (except opt-in signature encryption). Files a user leaves in the workspace stay on the device until removed. That is the user's device and expectation, but the privacy page should say it (P12-03).
- Two stores to keep consistent: an IndexedDB record pointing at an OPFS file that no longer exists (or the reverse) after a crash. The storage package needs a reconciliation pass on start-up (Inferred).

## 5. Follow-ups
- **P1-06:** storage package, `persist()`, quota display, clear-all with the emptiness test, Safari and private-mode checks.
- **P1-07:** pack manager on Cache Storage.
- **P1-25:** workspace with version history in OPFS.
- **P1-18:** Settings → storage and "Clear all data".
- **P11-02:** workflow executor streaming through OPFS.
- **P12-03:** privacy page wording on what stays on the device.

## 6. Open questions
1. **What does "clear all data" do to the offline app itself?** *Answered 2026-12-14 in P1-06.* PRD §6.3 says clear-all deletes "caches". The service worker's precache (the app shell and core engines) is also in Cache Storage.

   **Answer.** "Clear all data" deletes every OPFS entry, every IndexedDB database, every Cache Storage cache **except the precache** (so downloaded packs go too), and localStorage and sessionStorage. A second option, "also remove the offline app", deletes the precache as well and unregisters the service worker; then OPFS, IndexedDB and Cache Storage are all empty. The precache is every cache whose name starts with `anypdf-precache` (`PRECACHE_PREFIX` in `packages/storage`); P1-04 must name the Workbox precache to match.

   **Why.** PRD §6.3 is a privacy rule: nothing the user put on the device may survive. The precache holds only public, content-hashed app code, the same bytes for every visitor, and nothing derived from the user's files or settings. Deleting it by default would stop the installed app opening offline until the next online visit, with no privacy gain. The option exists for users who want the origin fully empty (for example on a shared computer), and it is what the P1-06 acceptance test runs. Both modes are tested in `e2e/storage.spec.ts`, and `clearAllData()` reports what is left, so the UI never claims more than was done.

   **If the owner disagrees,** the change is one default: `includeOfflineApp` in `clearAllData()` (`packages/storage/src/clear.ts`).
