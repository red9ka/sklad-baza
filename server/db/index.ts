import { DatabaseSync } from 'node:sqlite';
import type { AppConfig } from '../config.ts';
import { MIGRATIONS } from './migrations.ts';

export type Db = DatabaseSync;
export type Row = Record<string, unknown>;

export function nowIso(): string {
  return new Date().toISOString();
}

type Runner = (...params: unknown[]) => unknown;

export function all<T = Row>(db: Db, sql: string, ...params: unknown[]): T[] {
  const stmt = db.prepare(sql);
  const fn = stmt.all.bind(stmt) as Runner;
  return fn(...params) as T[];
}

export function get<T = Row>(db: Db, sql: string, ...params: unknown[]): T | undefined {
  const stmt = db.prepare(sql);
  const fn = stmt.get.bind(stmt) as Runner;
  return fn(...params) as T | undefined;
}

export function run(db: Db, sql: string, ...params: unknown[]): { changes: number; lastInsertRowid: number } {
  const stmt = db.prepare(sql);
  const fn = stmt.run.bind(stmt) as (...args: unknown[]) => { changes: number | bigint; lastInsertRowid: number | bigint };
  const result = fn(...params);
  return { changes: Number(result.changes), lastInsertRowid: Number(result.lastInsertRowid) };
}

export function scalar<T = number>(db: Db, sql: string, ...params: unknown[]): T | undefined {
  const row = get<Row>(db, sql, ...params);
  if (!row) return undefined;
  const values = Object.values(row);
  return values[0] as T;
}

const txDepth = new WeakMap<Db, number>();

export function tx<T>(db: Db, fn: () => T): T {
  const depth = txDepth.get(db) ?? 0;
  const savepoint = depth > 0 ? `sp_${depth}` : null;
  db.exec(savepoint ? `SAVEPOINT ${savepoint}` : 'BEGIN IMMEDIATE');
  txDepth.set(db, depth + 1);
  try {
    const result = fn();
    db.exec(savepoint ? `RELEASE ${savepoint}` : 'COMMIT');
    return result;
  } catch (error) {
    try {
      if (savepoint) {
        db.exec(`ROLLBACK TO ${savepoint}`);
        db.exec(`RELEASE ${savepoint}`);
      } else {
        db.exec('ROLLBACK');
      }
    } catch {
      // соединение уже в согласованном состоянии
    }
    throw error;
  } finally {
    txDepth.set(db, depth);
  }
}

function migrate(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);
  const applied = new Set(
    all<{ name: string }>(db, 'SELECT name FROM schema_migrations').map((row) => row.name),
  );
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.name)) continue;
    tx(db, () => {
      db.exec(migration.sql);
      run(db, 'INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)', migration.name, nowIso());
    });
  }
}

export function openDatabase(cfg: AppConfig): Db {
  const db = new DatabaseSync(cfg.dbFile);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA synchronous = NORMAL');
  migrate(db);
  return db;
}

export function getSetting(db: Db, key: string): string | undefined {
  const row = get<{ value: string }>(db, 'SELECT value FROM settings WHERE key = ?', key);
  return row?.value;
}

export function setSetting(db: Db, key: string, value: string): void {
  run(
    db,
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    value,
  );
}

export function getNumberSetting(db: Db, key: string, fallback: number): number {
  const raw = getSetting(db, key);
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

export function getUserSetting(db: Db, key: string): string | undefined {
  const raw = getSetting(db, key);
  return raw === undefined ? undefined : raw;
}
