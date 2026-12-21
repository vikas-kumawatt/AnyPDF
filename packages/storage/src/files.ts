import type { BlobData, BlobStore } from './blob-store';
import type { AnyPdfDb, FileRecord, VersionRecord } from './db';
import { StorageError } from './errors';

export interface PutFileInput {
  name: string;
  type?: string;
  data: BlobData;
}

export interface ReconcileReport {
  /** Records removed because their bytes were gone. */
  orphanRecords: number;
  /** Stored blobs removed because no record pointed at them. */
  orphanBlobs: number;
}

/**
 * Files in the workspace: bytes in the blob store (OPFS), metadata in IndexedDB (ADR-0004 §3).
 * Bytes are written first and the record second, so a crash leaves at worst an orphan blob,
 * which `reconcile()` removes on the next start.
 */
export class FileRepository {
  readonly #db: AnyPdfDb;
  readonly #blobs: BlobStore;
  readonly #now: () => number;

  constructor(db: AnyPdfDb, blobs: BlobStore, now: () => number = Date.now) {
    this.#db = db;
    this.#blobs = blobs;
    this.#now = now;
  }

  /** False when files only live in memory and will be lost on reload. */
  get persistent(): boolean {
    return this.#blobs.kind === 'opfs';
  }

  async put(input: PutFileInput): Promise<FileRecord> {
    const id = crypto.randomUUID();
    const blobKey = crypto.randomUUID();
    const size = await this.#blobs.write(blobKey, input.data);
    const now = this.#now();
    const record: FileRecord = {
      id,
      name: input.name,
      type: input.type ?? (input.data instanceof Blob ? input.data.type : ''),
      size,
      blobKey,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await this.#db.files.add(record);
    } catch (error) {
      await this.#blobs.remove(blobKey);
      throw error;
    }
    return record;
  }

  get(id: string): Promise<FileRecord | undefined> {
    return this.#db.files.get(id);
  }

  list(): Promise<FileRecord[]> {
    return this.#db.files.orderBy('updatedAt').reverse().toArray();
  }

  /** The current bytes, as a `File` named after the record. Read large files with `slice()`. */
  async open(id: string): Promise<File> {
    const record = await this.#db.files.get(id);
    if (!record) throw new StorageError('not-found', 'No such file');
    const stored = await this.#blobs.read(record.blobKey);
    return new File([stored], record.name, { type: record.type, lastModified: record.updatedAt });
  }

  /**
   * Renames a file. Only the record changes: OPFS entries are named by random key, never by file
   * name. `updatedAt` stays, because it dates the current bytes (it becomes a version's `createdAt`).
   */
  async rename(id: string, name: string): Promise<FileRecord> {
    const record = await this.#db.files.get(id);
    if (!record) throw new StorageError('not-found', 'No such file');
    const next: FileRecord = { ...record, name };
    await this.#db.files.put(next);
    return next;
  }

  /**
   * Replaces a file's bytes and keeps the previous bytes as a version.
   * Versions are kept until the file is removed (no pruning yet, still-open.md).
   */
  async update(id: string, data: BlobData, toolId?: string): Promise<FileRecord> {
    const record = await this.#db.files.get(id);
    if (!record) throw new StorageError('not-found', 'No such file');
    const blobKey = crypto.randomUUID();
    const size = await this.#blobs.write(blobKey, data);
    const now = this.#now();
    const version: VersionRecord = {
      id: crypto.randomUUID(),
      fileId: id,
      blobKey: record.blobKey,
      size: record.size,
      createdAt: record.updatedAt,
      ...(toolId === undefined ? {} : { toolId }),
    };
    const next: FileRecord = { ...record, blobKey, size, updatedAt: now };
    await this.#db.transaction('rw', this.#db.files, this.#db.versions, async () => {
      await this.#db.versions.add(version);
      await this.#db.files.put(next);
    });
    return next;
  }

  /**
   * Makes a version the current bytes again. Nothing is copied or lost: the current bytes become a
   * new version (dated when they were made), and the restored version's bytes become current.
   */
  async restore(fileId: string, versionId: string): Promise<FileRecord> {
    return this.#db.transaction('rw', this.#db.files, this.#db.versions, async () => {
      const record = await this.#db.files.get(fileId);
      const version = await this.#db.versions.get(versionId);
      if (!record || version?.fileId !== fileId) {
        throw new StorageError('not-found', 'No such file or version');
      }
      const previous: VersionRecord = {
        id: crypto.randomUUID(),
        fileId,
        blobKey: record.blobKey,
        size: record.size,
        createdAt: record.updatedAt,
      };
      const next: FileRecord = {
        ...record,
        blobKey: version.blobKey,
        size: version.size,
        updatedAt: this.#now(),
      };
      await this.#db.versions.delete(version.id);
      await this.#db.versions.add(previous);
      await this.#db.files.put(next);
      return next;
    });
  }

  versions(fileId: string): Promise<VersionRecord[]> {
    return this.#db.versions.where('fileId').equals(fileId).sortBy('createdAt');
  }

  async remove(id: string): Promise<void> {
    const record = await this.#db.files.get(id);
    if (!record) return;
    const versions = await this.versions(id);
    await this.#db.transaction('rw', this.#db.files, this.#db.versions, async () => {
      await this.#db.versions.where('fileId').equals(id).delete();
      await this.#db.files.delete(id);
    });
    for (const key of [record.blobKey, ...versions.map((v) => v.blobKey)]) {
      await this.#blobs.remove(key);
    }
  }

  /** Total bytes held by files and their versions. */
  async usage(): Promise<number> {
    let total = 0;
    await this.#db.files.each((f) => (total += f.size));
    await this.#db.versions.each((v) => (total += v.size));
    return total;
  }

  /**
   * Makes the two stores agree after a crash: drops records whose bytes are missing and blobs
   * no record points at (ADR-0004 §4). Run once on start-up, before any write.
   */
  async reconcile(): Promise<ReconcileReport> {
    const stored = new Set(await this.#blobs.keys());
    const referenced = new Set<string>();
    const liveFiles = new Set<string>();
    let orphanRecords = 0;

    for (const file of await this.#db.files.toArray()) {
      if (stored.has(file.blobKey)) {
        referenced.add(file.blobKey);
        liveFiles.add(file.id);
      } else {
        await this.#db.files.delete(file.id);
        orphanRecords++;
      }
    }
    // A version is kept only if its bytes exist and its file is still there.
    for (const version of await this.#db.versions.toArray()) {
      if (stored.has(version.blobKey) && liveFiles.has(version.fileId)) {
        referenced.add(version.blobKey);
      } else {
        await this.#db.versions.delete(version.id);
        orphanRecords++;
      }
    }

    let orphanBlobs = 0;
    for (const key of stored) {
      if (!referenced.has(key)) {
        await this.#blobs.remove(key);
        orphanBlobs++;
      }
    }
    return { orphanRecords, orphanBlobs };
  }
}
