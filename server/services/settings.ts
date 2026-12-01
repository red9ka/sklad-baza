import type { AppConfig, LabelConfig } from '../config.ts';
import type { Db } from '../db/index.ts';
import { getSetting, setSetting } from '../db/index.ts';
import { badRequest } from '../errors.ts';
import {
  BACKUP_SETTING_KEY,
  backupStatus,
  validateBackupSchedule,
  type BackupStatus,
} from './backup-schedule.ts';

export interface AppSettings {
  companyName: string;
  baseUrl: string;
  timezone: string;
  sessionTtlHours: number;
  label: LabelConfig;
  backup: BackupStatus;
}

function parseLabel(raw: string | undefined, fallback: LabelConfig): LabelConfig {
  if (!raw) return { ...fallback };
  try {
    const parsed = JSON.parse(raw) as Partial<LabelConfig>;
    return {
      widthMm: Number(parsed.widthMm ?? fallback.widthMm),
      heightMm: Number(parsed.heightMm ?? fallback.heightMm),
      cols: Number(parsed.cols ?? fallback.cols),
      rows: Number(parsed.rows ?? fallback.rows),
      marginTopMm: Number(parsed.marginTopMm ?? fallback.marginTopMm),
      marginLeftMm: Number(parsed.marginLeftMm ?? fallback.marginLeftMm),
      gapMm: Number(parsed.gapMm ?? fallback.gapMm),
      showCode: parsed.showCode ?? fallback.showCode,
      showLocation: parsed.showLocation ?? fallback.showLocation,
      showLines: parsed.showLines ?? fallback.showLines,
      showUrl: parsed.showUrl ?? fallback.showUrl,
    };
  } catch {
    return { ...fallback };
  }
}

export function readSettings(db: Db, cfg: AppConfig): AppSettings {
  const ttl = Number(getSetting(db, 'session_ttl_hours'));
  return {
    companyName: getSetting(db, 'company_name') || 'Склад',
    baseUrl: getSetting(db, 'base_url') || cfg.baseUrl,
    timezone: getSetting(db, 'timezone') || 'Asia/Krasnoyarsk',
    sessionTtlHours: Number.isFinite(ttl) && ttl >= 1 ? ttl : cfg.sessionTtlHours,
    label: parseLabel(getSetting(db, 'label_config'), cfg.label),
    backup: backupStatus(db, cfg),
  };
}

function clampNumber(value: unknown, field: string, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) throw badRequest(`${field}: ожидается число`);
  if (num < min || num > max) throw badRequest(`${field}: допустимо от ${min} до ${max}`);
  return Math.round(num);
}

export function validateTimezone(value: string): string {
  try {
    new Intl.DateTimeFormat('ru-RU', { timeZone: value });
    return value;
  } catch {
    throw badRequest('Неизвестный часовой пояс');
  }
}

export function validateBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^https?:\/\/[^\s/]+$/i.test(trimmed)) {
    throw badRequest('Базовый адрес должен быть вида http://sklad.baza:8008');
  }
  return trimmed;
}

export function updateSettings(db: Db, cfg: AppConfig, patch: Record<string, unknown>): AppSettings {
  if (patch.companyName !== undefined) {
    const name = String(patch.companyName).trim();
    if (!name || name.length > 100) throw badRequest('Название склада: от 1 до 100 символов');
    setSetting(db, 'company_name', name);
  }
  if (patch.baseUrl !== undefined) {
    setSetting(db, 'base_url', validateBaseUrl(String(patch.baseUrl)));
  }
  if (patch.timezone !== undefined) {
    setSetting(db, 'timezone', validateTimezone(String(patch.timezone)));
  }
  if (patch.sessionTtlHours !== undefined) {
    setSetting(
      db,
      'session_ttl_hours',
      String(clampNumber(patch.sessionTtlHours, 'Время жизни сессии', 1, 720)),
    );
  }
  if (patch.label !== undefined) {
    const raw = patch.label as Record<string, unknown>;
    const current = readSettings(db, cfg).label;
    const label: LabelConfig = {
      widthMm: clampNumber(raw.widthMm ?? current.widthMm, 'Ширина этикетки', 20, 210),
      heightMm: clampNumber(raw.heightMm ?? current.heightMm, 'Высота этикетки', 15, 297),
      cols: clampNumber(raw.cols ?? current.cols, 'Колонок', 1, 10),
      rows: clampNumber(raw.rows ?? current.rows, 'Строк', 1, 20),
      marginTopMm: clampNumber(raw.marginTopMm ?? current.marginTopMm, 'Отступ сверху', 0, 60),
      marginLeftMm: clampNumber(raw.marginLeftMm ?? current.marginLeftMm, 'Отступ слева', 0, 60),
      gapMm: clampNumber(raw.gapMm ?? current.gapMm, 'Промежуток', 0, 20),
      showCode: raw.showCode === undefined ? current.showCode : Boolean(raw.showCode),
      showLocation: raw.showLocation === undefined ? current.showLocation : Boolean(raw.showLocation),
      showLines: raw.showLines === undefined ? current.showLines : Boolean(raw.showLines),
      showUrl: raw.showUrl === undefined ? current.showUrl : Boolean(raw.showUrl),
    };
    setSetting(db, 'label_config', JSON.stringify(label));
  }
  if (patch.backup !== undefined) {
    const schedule = validateBackupSchedule(patch.backup, cfg);
    setSetting(db, BACKUP_SETTING_KEY, JSON.stringify(schedule));
  }
  return readSettings(db, cfg);
}
