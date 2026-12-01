import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export interface LabelConfig {
  widthMm: number;
  heightMm: number;
  cols: number;
  rows: number;
  marginTopMm: number;
  marginLeftMm: number;
  gapMm: number;
  showCode: boolean;
  showLocation: boolean;
  showLines: boolean;
  showUrl: boolean;
}

export interface AppConfig {
  port: number;
  host: string;
  dataDir: string;
  dbFile: string;
  backupDir: string;
  baseUrl: string;
  sessionTtlHours: number;
  backup: { enabled: boolean; keepDays: number; hour: number };
  label: LabelConfig;
  webDist: string;
  isProduction: boolean;
}

const DEFAULT_LABEL: LabelConfig = {
  widthMm: 64,
  heightMm: 34,
  cols: 3,
  rows: 8,
  marginTopMm: 4,
  marginLeftMm: 5,
  gapMm: 2,
  showCode: true,
  showLocation: true,
  showLines: true,
  showUrl: false,
};

interface RawConfig {
  port?: number;
  host?: string;
  dataDir?: string;
  baseUrl?: string;
  sessionTtlHours?: number;
  backup?: { enabled?: boolean; keepDays?: number; hour?: number };
  label?: Partial<LabelConfig>;
}

function readRawConfig(root: string): RawConfig {
  const file = process.env.SKLAD_BAZA_CONFIG
    ? path.resolve(process.env.SKLAD_BAZA_CONFIG)
    : path.join(root, 'config.json');
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as RawConfig;
  } catch (error) {
    throw new Error(`Не удалось прочитать ${file}: ${(error as Error).message}`);
  }
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export function loadConfig(root = process.cwd()): AppConfig {
  const raw = readRawConfig(root);

  const dataDir = path.resolve(root, process.env.SKLAD_BAZA_DATA_DIR ?? raw.dataDir ?? 'data');
  const backupDir = path.join(dataDir, 'backups');
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(backupDir, { recursive: true });

  const port = clampInt(process.env.SKLAD_BAZA_PORT ?? raw.port, 8008, 1, 65535);
  const rawLabel = raw.label ?? {};

  return {
    port,
    host: process.env.SKLAD_BAZA_HOST ?? raw.host ?? '0.0.0.0',
    dataDir,
    dbFile: path.join(dataDir, 'sklad-baza.db'),
    backupDir,
    baseUrl: (process.env.SKLAD_BAZA_BASE_URL ?? raw.baseUrl ?? '').trim().replace(/\/+$/, ''),
    sessionTtlHours: clampInt(raw.sessionTtlHours, 12, 1, 24 * 30),
    backup: {
      enabled: raw.backup?.enabled ?? true,
      keepDays: clampInt(raw.backup?.keepDays, 30, 1, 3650),
      hour: clampInt(raw.backup?.hour, 2, 0, 23),
    },
    label: {
      widthMm: clampInt(rawLabel.widthMm, DEFAULT_LABEL.widthMm, 20, 210),
      heightMm: clampInt(rawLabel.heightMm, DEFAULT_LABEL.heightMm, 15, 297),
      cols: clampInt(rawLabel.cols, DEFAULT_LABEL.cols, 1, 10),
      rows: clampInt(rawLabel.rows, DEFAULT_LABEL.rows, 1, 20),
      marginTopMm: clampInt(rawLabel.marginTopMm, DEFAULT_LABEL.marginTopMm, 0, 60),
      marginLeftMm: clampInt(rawLabel.marginLeftMm, DEFAULT_LABEL.marginLeftMm, 0, 60),
      gapMm: clampInt(rawLabel.gapMm, DEFAULT_LABEL.gapMm, 0, 20),
      showCode: rawLabel.showCode ?? DEFAULT_LABEL.showCode,
      showLocation: rawLabel.showLocation ?? DEFAULT_LABEL.showLocation,
      showLines: rawLabel.showLines ?? DEFAULT_LABEL.showLines,
      showUrl: rawLabel.showUrl ?? DEFAULT_LABEL.showUrl,
    },
    webDist: path.join(root, 'web', 'dist'),
    isProduction: process.env.NODE_ENV === 'production',
  };
}
