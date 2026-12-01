import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import type { AppConfig } from '../config.ts';
import type { Db } from '../db/index.ts';
import {
  getLastBackupDate,
  isBackupDue,
  localDateKey,
  readBackupSchedule,
  setLastBackupDate,
} from './backup-schedule.ts';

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

/**
 * Планировщик копий. Раз в 10 минут проверяет расписание из настроек,
 * поэтому изменения в админке применяются без перезапуска сервиса.
 */
export function startBackupTimer(
  db: Db,
  cfg: AppConfig,
  log: (message: string) => void,
): () => void {
  const check = (): void => {
    try {
      const schedule = readBackupSchedule(db, cfg);
      const now = new Date();
      if (!isBackupDue(schedule, now, getLastBackupDate(db))) return;
      const info = createBackup(db, cfg);
      pruneBackups(cfg);
      setLastBackupDate(db, localDateKey(now));
      log(`backup created: ${info.fileName} (${info.sizeBytes} bytes)`);
    } catch (error) {
      console.error('backup failed:', (error as Error).message);
    }
  };

  // Проверка при старте закрывает пропущенную копию, если сервер был выключен.
  check();
  const timer = setInterval(check, 10 * 60 * 1000);
  timer.unref();
  return () => clearInterval(timer);
}
