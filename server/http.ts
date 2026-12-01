import type { Request } from 'express';
import { badRequest } from './errors.ts';

export const APP_VERSION = '0.1.1';

export function clientIp(req: Request): string | null {
  return req.ip ?? req.socket.remoteAddress ?? null;
}

export function requireId(value: unknown, field = 'Идентификатор'): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw badRequest(`${field}: некорректное значение`);
  return id;
}

export function queryText(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim();
  return text ? text : undefined;
}

export function queryNumber(value: unknown): number | undefined {
  const text = queryText(value);
  if (text === undefined) return undefined;
  const num = Number(text);
  return Number.isFinite(num) ? num : undefined;
}

export function queryBool(value: unknown): boolean {
  const text = queryText(value);
  if (text === undefined) return false;
  const normalized = text.toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on';
}

export function requireObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw badRequest('Ожидается объект в теле запроса');
  }
  return value as Record<string, unknown>;
}
