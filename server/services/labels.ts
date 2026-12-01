import QRCode from 'qrcode';
import type { AppConfig } from '../config.ts';
import type { Db } from '../db/index.ts';
import { getSetting } from '../db/index.ts';
import { formatQty } from '../qty.ts';
import { boxLines, getBoxByToken } from './boxes.ts';

export interface LabelLine {
  code: string;
  name: string;
  qtyText: string;
}

export interface LabelData {
  token: string;
  code: string;
  location: string | null;
  lines: LabelLine[];
  totalText: string;
  url: string;
}

export function baseUrlFor(db: Db, cfg: AppConfig, requestHost: string): string {
  const fromSettings = (getSetting(db, 'base_url') ?? '').trim().replace(/\/+$/, '');
  if (fromSettings) return fromSettings;
  if (cfg.baseUrl) return cfg.baseUrl;
  const host = requestHost || `127.0.0.1:${cfg.port}`;
  return `http://${host}`;
}

export function boxUrl(db: Db, cfg: AppConfig, requestHost: string, token: string): string {
  return `${baseUrlFor(db, cfg, requestHost)}/b/${token}`;
}

export async function qrSvg(text: string, size = 240): Promise<string> {
  return QRCode.toString(text, {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 0,
    width: size,
  });
}

export function buildLabels(
  db: Db,
  cfg: AppConfig,
  requestHost: string,
  tokens: string[],
): LabelData[] {
  const result: LabelData[] = [];
  for (const token of tokens) {
    if (!token) continue;
    let box;
    try {
      box = getBoxByToken(db, token);
    } catch {
      continue;
    }
    const lines = boxLines(db, box.id);
    result.push({
      token: box.token,
      code: box.code,
      location: box.location,
      lines: lines.map((line) => ({
        code: line.code,
        name: line.name,
        qtyText: `${formatQty(line.qtyMilli, line.unit)} ${line.unit}`,
      })),
      totalText: String(lines.length),
      url: boxUrl(db, cfg, requestHost, box.token),
    });
  }
  return result;
}
