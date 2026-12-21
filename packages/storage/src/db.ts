import { Dexie, type EntityTable } from 'dexie';

import { DB_NAME } from './constants';

/** One file in the workspace. `name` is the user's file name: keep it out of every log. */
export interface FileRecord {
  id: string;
  name: string;
  type: string;
  size: number;
  /** Key of the current bytes in the blob store. */
  blobKey: string;
  createdAt: number;
  updatedAt: number;
}

/** An earlier state of a file: the workspace's version history (P1-25, `FileRepository.restore`). */
export interface VersionRecord {
  id: string;
  fileId: string;
  blobKey: string;
  size: number;
  /** Tool that produced this version, e.g. `ORG-01`. */
  toolId?: string;
  createdAt: number;
}

export interface PresetRecord {
  id: string;
  toolId: string;
  label: string;
  options: unknown;
  updatedAt: number;
}

export interface WorkflowRecord {
  id: string;
  label: string;
  graph: unknown;
  updatedAt: number;
}

export interface SettingRecord {
  key: string;
  value: unknown;
}

/** Saved signature image, optionally encrypted (architecture §8). */
export interface SignatureRecord {
  id: string;
  label: string;
  encrypted: boolean;
  data: Blob | ArrayBuffer;
  createdAt: number;
}

export type AnyPdfDb = Dexie & {
  files: EntityTable<FileRecord, 'id'>;
  versions: EntityTable<VersionRecord, 'id'>;
  presets: EntityTable<PresetRecord, 'id'>;
  workflows: EntityTable<WorkflowRecord, 'id'>;
  settings: EntityTable<SettingRecord, 'key'>;
  signatures: EntityTable<SignatureRecord, 'id'>;
};

/**
 * Opens the metadata database. Schema changes add a new `version(n)` block; never edit an old one.
 * Dexie closes this connection when another tab deletes or upgrades the database, so clear-all in
 * one tab isn't blocked by another (Dexie default `versionchange` handling).
 */
export function openDb(name = DB_NAME): AnyPdfDb {
  const db = new Dexie(name) as AnyPdfDb;
  db.version(1).stores({
    files: 'id, updatedAt',
    versions: 'id, fileId, createdAt',
    presets: 'id, toolId',
    workflows: 'id',
    settings: 'key',
    signatures: 'id',
  });
  return db;
}
