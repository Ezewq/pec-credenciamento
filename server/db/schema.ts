import { DatabaseSync } from 'node:sqlite';

export const SCHEMA_VERSION = 1;

export function openDatabase(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS call_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      stage TEXT NOT NULL,
      team TEXT,
      category TEXT,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS people (
      id INTEGER PRIMARY KEY,
      external_id TEXT UNIQUE NOT NULL,
      badge_id TEXT,
      sector TEXT,
      vip_tier TEXT,
      name TEXT NOT NULL,
      role TEXT,
      team TEXT NOT NULL,
      category TEXT NOT NULL,
      theme TEXT NOT NULL DEFAULT 'dourado',
      token TEXT UNIQUE NOT NULL,
      checked_in_at INTEGER NOT NULL DEFAULT 0,
      arrival_id TEXT,
      origin_device TEXT,
      origin_station TEXT,
      origin_operator TEXT,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_people_token ON people(token);
    CREATE INDEX IF NOT EXISTS idx_people_category ON people(category);

    CREATE TABLE IF NOT EXISTS audit_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT UNIQUE NOT NULL,
      client_event_id TEXT UNIQUE,
      revision INTEGER NOT NULL,
      person_id INTEGER NOT NULL REFERENCES people(id),
      type TEXT NOT NULL CHECK (type IN ('chegada', 'reverter')),
      method TEXT NOT NULL CHECK (method IN ('QR', 'Manual')),
      occurred_at INTEGER NOT NULL,
      queued_at INTEGER,
      source_device TEXT NOT NULL,
      source_station TEXT NOT NULL,
      source_operator TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_audit_revision ON audit_events(revision);

    CREATE TABLE IF NOT EXISTS sync_outbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      operation TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      synced_at INTEGER
    );
  `);
  return db;
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback errors if connection already closed
    }
    throw err;
  }
}
