import type { AppConfig } from '../config.ts';
import type { Db } from '../db/index.ts';
import { getSetting, setSetting } from '../db/index.ts';
import { badRequest } from '../errors.ts';

export type BackupMode = 'daily' | 'weekdays' | 'weekly' | 'monthly';

export const BACKUP_MODES: BackupMode[] = ['daily', 'weekdays', 'weekly', 'monthly'];

export const BACKUP_MODE_TITLES: Record<BackupMode, string> = {
  daily: 'Каждый день',
  weekdays: 'В выбранные дни недели',
  weekly: 'Раз в неделю',
  monthly: 'Раз в месяц',
};

/** Дни недели в ISO-нумерации: 1 — понедельник, 7 — воскресенье. */
export interface BackupSchedule {
  enabled: boolean;
  mode: BackupMode;
  hour: number;
  weekdays: number[];
  weekday: number;
  dayOfMonth: number;
}

export const BACKUP_SETTING_KEY = 'backup_schedule';
export const BACKUP_LAST_RUN_KEY = 'backup_last_run';

export function defaultBackupSchedule(cfg: AppConfig): BackupSchedule {
  return {
    enabled: cfg.backup.enabled,
    mode: 'daily',
    hour: cfg.backup.hour,
    weekdays: [1, 2, 3, 4, 5],
    weekday: 1,
    dayOfMonth: 1,
  };
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return value === true || value === 'true' || value === 1 || value === '1';
}

function asInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isInteger(num) || num < min || num > max) return fallback;
  return num;
}

function normalizeWeekdays(value: unknown, fallback: number[]): number[] {
  if (!Array.isArray(value)) return [...fallback];
  const days = value
    .map((item) => Number(item))
    .filter((item) => Number.isInteger(item) && item >= 1 && item <= 7);
  return days.length > 0 ? Array.from(new Set(days)).sort((a, b) => a - b) : [...fallback];
}

/** Чтение настройки с мягким фолбэком: битые данные не ломают планировщик. */
export function readBackupSchedule(db: Db, cfg: AppConfig): BackupSchedule {
  const fallback = defaultBackupSchedule(cfg);
  const raw = getSetting(db, BACKUP_SETTING_KEY);
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      enabled: asBoolean(parsed.enabled, fallback.enabled),
      mode: BACKUP_MODES.includes(parsed.mode as BackupMode)
        ? (parsed.mode as BackupMode)
        : fallback.mode,
      hour: asInt(parsed.hour, fallback.hour, 0, 23),
      weekdays: normalizeWeekdays(parsed.weekdays, fallback.weekdays),
      weekday: asInt(parsed.weekday, fallback.weekday, 1, 7),
      dayOfMonth: asInt(parsed.dayOfMonth, fallback.dayOfMonth, 1, 28),
    };
  } catch {
    return fallback;
  }
}

/** Строгая проверка для админки: ошибки возвращаются пользователю. */
export function validateBackupSchedule(input: unknown, cfg: AppConfig): BackupSchedule {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw badRequest('Некорректные настройки резервных копий');
  }
  const raw = input as Record<string, unknown>;
  const fallback = defaultBackupSchedule(cfg);

  const mode = String(raw.mode ?? fallback.mode);
  if (!BACKUP_MODES.includes(mode as BackupMode)) {
    throw badRequest('Частота копий: daily, weekdays, weekly или monthly');
  }

  const hour = Number(raw.hour ?? fallback.hour);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw badRequest('Час резервной копии: целое число от 0 до 23');
  }

  const weekdays = Array.isArray(raw.weekdays)
    ? raw.weekdays.map((item) => Number(item))
    : [];
  if (mode === 'weekdays') {
    if (weekdays.length === 0) throw badRequest('Выберите хотя бы один день недели');
    if (weekdays.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) {
      throw badRequest('Дни недели: от 1 (понедельник) до 7 (воскресенье)');
    }
  }

  const weekday = Number(raw.weekday ?? fallback.weekday);
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
    throw badRequest('День недели: от 1 (понедельник) до 7 (воскресенье)');
  }

  const dayOfMonth = Number(raw.dayOfMonth ?? fallback.dayOfMonth);
  if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 28) {
    throw badRequest('День месяца: от 1 до 28');
  }

  return {
    enabled: asBoolean(raw.enabled, fallback.enabled),
    mode: mode as BackupMode,
    hour,
    weekdays:
      weekdays.length > 0
        ? Array.from(new Set(weekdays)).sort((a, b) => a - b)
        : [...fallback.weekdays],
    weekday,
    dayOfMonth,
  };
}

export function localDateKey(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 1 — понедельник … 7 — воскресенье (в JS воскресенье = 0). */
export function isoWeekday(date: Date): number {
  const day = date.getDay();
  return day === 0 ? 7 : day;
}

export function matchesDay(schedule: BackupSchedule, date: Date): boolean {
  switch (schedule.mode) {
    case 'daily':
      return true;
    case 'weekdays':
      return schedule.weekdays.includes(isoWeekday(date));
    case 'weekly':
      return isoWeekday(date) === schedule.weekday;
    case 'monthly':
      return date.getDate() === schedule.dayOfMonth;
    default:
      return false;
  }
}

/**
 * Пора ли делать копию: день подходит, время прошло и сегодня копии ещё не было.
 * Если сервер был выключен в плановый час, копия делается при первом запуске после него.
 */
export function isBackupDue(
  schedule: BackupSchedule,
  now: Date,
  lastRunDate: string | null,
): boolean {
  if (!schedule.enabled) return false;
  if (now.getHours() < schedule.hour) return false;
  if (!matchesDay(schedule, now)) return false;
  return lastRunDate !== localDateKey(now);
}

/** Ближайшее время следующей копии (для подсказки в админке). */
export function nextBackupAt(schedule: BackupSchedule, from: Date): Date | null {
  if (!schedule.enabled) return null;
  const candidate = new Date(from);
  candidate.setHours(schedule.hour, 0, 0, 0);
  if (candidate.getTime() <= from.getTime()) {
    candidate.setDate(candidate.getDate() + 1);
  }
  for (let index = 0; index < 400; index += 1) {
    if (matchesDay(schedule, candidate)) return candidate;
    candidate.setDate(candidate.getDate() + 1);
  }
  return null;
}

export function getLastBackupDate(db: Db): string | null {
  return getSetting(db, BACKUP_LAST_RUN_KEY) ?? null;
}

export function setLastBackupDate(db: Db, dateKey: string): void {
  setSetting(db, BACKUP_LAST_RUN_KEY, dateKey);
}

export interface BackupStatus {
  schedule: BackupSchedule;
  keepDays: number;
  lastRun: string | null;
  nextRunAt: string | null;
}

/** Текущее состояние планировщика для админки. */
export function backupStatus(db: Db, cfg: AppConfig): BackupStatus {
  const schedule = readBackupSchedule(db, cfg);
  const next = nextBackupAt(schedule, new Date());
  return {
    schedule,
    keepDays: cfg.backup.keepDays,
    lastRun: getLastBackupDate(db),
    nextRunAt: next ? next.toISOString() : null,
  };
}
