import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import type { AppConfig } from '../config.ts';
import type { Db } from '../db/index.ts';

export interface BackupInfo {
  fileName: string;
  sizeBytes: number;
  createdAt: string;
}

function timestampName(prefix = 'sklad-baza'): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '');
  return `${prefix}-${stamp}.db`;
}

export function backupFilePath(cfg: AppConfig, fileName: string): string {
  const safe = path.basename(fileName);
  if (!/^[A-Za-z0-9._-]+\.db$/.test(safe)) {
    throw new Error('Некорректное имя файла резервной копии');
  }
  return path.join(cfg.backupDir, safe);
}

export function createBackup(db: Db, cfg: AppConfig, prefix = 'sklad-baza'): BackupInfo {
  mkdirSync(cfg.backupDir, { recursive: true });
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  const fileName = timestampName(prefix);
  const target = path.join(cfg.backupDir, fileName);
  copyFileSync(cfg.dbFile, target);
  const stat = statSync(target);
  return { fileName, sizeBytes: stat.size, createdAt: new Date(stat.mtimeMs).toISOString() };
}

export function listBackups(cfg: AppConfig): BackupInfo[] {
  if (!existsSync(cfg.backupDir)) return [];
  return readdirSync(cfg.backupDir)
    .filter((name) => name.endsWith('.db'))
    .map((name) => {
      const stat = statSync(path.join(cfg.backupDir, name));
      return {
        fileName: name,
        sizeBytes: stat.size,
        createdAt: new Date(stat.mtimeMs).toISOString(),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function pruneBackups(cfg: AppConfig): number {
  const cutoff = Date.now() - cfg.backup.keepDays * 24 * 60 * 60 * 1000;
  let removed = 0;
  for (const backup of listBackups(cfg)) {
    if (Date.parse(backup.createdAt) < cutoff) {
      try {
        unlinkSync(path.join(cfg.backupDir, backup.fileName));
        removed += 1;
      } catch (error) {
        console.error('backup prune failed:', (error as Error).message);
      }
    }
  }
  return removed;
}

/** Ежедневная копия по локальному времени сервера. */
export function startBackupTimer(
  db: Db,
  cfg: AppConfig,
  log: (message: string) => void,
): () => void {
  let timer: NodeJS.Timeout | undefined;
  const run = (): void => {
    try {
      const info = createBackup(db, cfg);
      pruneBackups(cfg);
      log(`backup created: ${info.fileName} (${info.sizeBytes} bytes)`);
    } catch (error) {
      console.error('backup failed:', (error as Error).message);
    }
  };
  const schedule = (): void => {
    const now = new Date();
    const next = new Date(now);
    next.setHours(cfg.backup.hour, 0, 0, 0);
    if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
    const delay = Math.min(next.getTime() - now.getTime(), 24 * 60 * 60 * 1000);
    timer = setTimeout(() => {
      run();
      schedule();
    }, delay);
    timer.unref();
  };
  if (cfg.backup.enabled) schedule();
  return () => {
    if (timer) clearTimeout(timer);
  };
}
