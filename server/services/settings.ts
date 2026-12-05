import { normalizeLabelColor, type AppConfig, type LabelConfig } from '../config.ts';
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

const LABEL_COLOR_HINT = 'Цвет линий: ожидается значение вида #64748b';

function roundTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

function parseLabel(raw: string | undefined, fallback: LabelConfig): LabelConfig {
  if (!raw) return { ...fallback };
  try {
    const parsed = JSON.parse(raw) as Partial<LabelConfig>;
    return {
      widthMm: roundTenth(Number(parsed.widthMm ?? fallback.widthMm)),
      heightMm: roundTenth(Number(parsed.heightMm ?? fallback.heightMm)),
      cols: Number(parsed.cols ?? fallback.cols),
      rows: Number(parsed.rows ?? fallback.rows),
      marginTopMm: roundTenth(Number(parsed.marginTopMm ?? fallback.marginTopMm)),
      marginLeftMm: roundTenth(Number(parsed.marginLeftMm ?? fallback.marginLeftMm)),
      gapMm: roundTenth(Number(parsed.gapMm ?? fallback.gapMm)),
      showCode: parsed.showCode ?? fallback.showCode,
      showLocation: parsed.showLocation ?? fallback.showLocation,
      showLines: parsed.showLines ?? fallback.showLines,
      showUrl: parsed.showUrl ?? fallback.showUrl,
      gridEnabled: parsed.gridEnabled ?? fallback.gridEnabled,
      gridWidthMm: roundTenth(Number(parsed.gridWidthMm ?? fallback.gridWidthMm)),
      gridColor: normalizeLabelColor(parsed.gridColor, fallback.gridColor),
      gridTop: parsed.gridTop ?? fallback.gridTop,
      gridRight: parsed.gridRight ?? fallback.gridRight,
      gridBottom: parsed.gridBottom ?? fallback.gridBottom,
      gridLeft: parsed.gridLeft ?? fallback.gridLeft,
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

function labelTenth(value: unknown, field: string, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) throw badRequest(`${field}: ожидается число`);
  if (num < min || num > max) {
    throw badRequest(`${field}: допустимо от ${min} до ${max} мм, с шагом 0,1`);
  }
  return roundTenth(num);
}

function labelCount(value: unknown, field: string, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw badRequest(`${field}: целое число от ${min} до ${max}`);
  }
  return num;
}

function labelColor(value: unknown): string {
  const color = normalizeLabelColor(value, '');
  if (!color) throw badRequest(LABEL_COLOR_HINT);
  return color;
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
      widthMm: labelTenth(raw.widthMm ?? current.widthMm, 'Ширина этикетки', 20, 210),
      heightMm: labelTenth(raw.heightMm ?? current.heightMm, 'Высота этикетки', 15, 297),
      cols: labelCount(raw.cols ?? current.cols, 'Колонок', 1, 10),
      rows: labelCount(raw.rows ?? current.rows, 'Строк', 1, 20),
      marginTopMm: labelTenth(raw.marginTopMm ?? current.marginTopMm, 'Отступ сверху', 0, 60),
      marginLeftMm: labelTenth(raw.marginLeftMm ?? current.marginLeftMm, 'Отступ слева', 0, 60),
      gapMm: labelTenth(raw.gapMm ?? current.gapMm, 'Промежуток', 0, 20),
      showCode: raw.showCode === undefined ? current.showCode : Boolean(raw.showCode),
      showLocation: raw.showLocation === undefined ? current.showLocation : Boolean(raw.showLocation),
      showLines: raw.showLines === undefined ? current.showLines : Boolean(raw.showLines),
      showUrl: raw.showUrl === undefined ? current.showUrl : Boolean(raw.showUrl),
      gridEnabled: raw.gridEnabled === undefined ? current.gridEnabled : Boolean(raw.gridEnabled),
      gridWidthMm:
        raw.gridWidthMm === undefined
          ? current.gridWidthMm
          : labelTenth(raw.gridWidthMm, 'Толщина линии', 0.1, 2),
      gridColor: raw.gridColor === undefined ? current.gridColor : labelColor(raw.gridColor),
      gridTop: raw.gridTop === undefined ? current.gridTop : Boolean(raw.gridTop),
      gridRight: raw.gridRight === undefined ? current.gridRight : Boolean(raw.gridRight),
      gridBottom: raw.gridBottom === undefined ? current.gridBottom : Boolean(raw.gridBottom),
      gridLeft: raw.gridLeft === undefined ? current.gridLeft : Boolean(raw.gridLeft),
    };
    setSetting(db, 'label_config', JSON.stringify(label));
  }
  if (patch.backup !== undefined) {
    const schedule = validateBackupSchedule(patch.backup, cfg);
    setSetting(db, BACKUP_SETTING_KEY, JSON.stringify(schedule));
  }
  return readSettings(db, cfg);
}
