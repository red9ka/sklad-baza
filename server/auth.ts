import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppConfig } from './config.ts';
import type { Db } from './db/index.ts';
import { get, getNumberSetting, nowIso, run } from './db/index.ts';
import { ApiError, forbidden, unauthorized } from './errors.ts';
import { audit } from './audit.ts';
import { randomToken, sha256Hex, verifyPassword } from './security.ts';

export type Role = 'admin' | 'storekeeper' | 'assembler';

export const ROLES: Role[] = ['admin', 'storekeeper', 'assembler'];

export const ROLE_TITLES: Record<Role, string> = {
  admin: 'Администратор',
  storekeeper: 'Кладовщик',
  assembler: 'Сборщик',
};

export interface SessionUser {
  id: number;
  login: string;
  fullName: string;
  role: Role;
  mustChangePassword: boolean;
}

export const SESSION_COOKIE = 'sid';

export function parseCookies(header: string | undefined): Map<string, string> {
  const result = new Map<string, string>();
  if (!header) return result;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!name) continue;
    try {
      result.set(name, decodeURIComponent(value));
    } catch {
      result.set(name, value);
    }
  }
  return result;
}

interface UserRow {
  id: number;
  login: string;
  full_name: string;
  role: Role;
  must_change_password: number;
  is_active: number;
}

function mapUser(row: UserRow): SessionUser {
  return {
    id: Number(row.id),
    login: row.login,
    fullName: row.full_name,
    role: row.role,
    mustChangePassword: Number(row.must_change_password) === 1,
  };
}

export function getCurrentUser(res: Response): SessionUser | undefined {
  return (res.locals as { user?: SessionUser }).user;
}

export function requireUser(res: Response): SessionUser {
  const user = getCurrentUser(res);
  if (!user) throw unauthorized();
  return user;
}

export function sessionTtlHours(db: Db, cfg: AppConfig): number {
  return getNumberSetting(db, 'session_ttl_hours', cfg.sessionTtlHours);
}

export function loadSessionUser(db: Db, token: string): SessionUser | undefined {
  if (!token) return undefined;
  const id = sha256Hex(token);
  const row = get<UserRow & { expires_at: string }>(
    db,
    `SELECT u.id, u.login, u.full_name, u.role, u.must_change_password, u.is_active, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.id = ?`,
    id,
  );
  if (!row) return undefined;
  if (row.expires_at <= nowIso() || Number(row.is_active) !== 1) {
    run(db, 'DELETE FROM sessions WHERE id = ?', id);
    return undefined;
  }
  return mapUser(row);
}

export function createSession(
  db: Db,
  cfg: AppConfig,
  userId: number,
  ip: string | null,
  userAgent: string | null,
): { token: string; expiresAt: string; ttlMs: number } {
  const token = randomToken(32);
  const ttlMs = sessionTtlHours(db, cfg) * 60 * 60 * 1000;
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  run(
    db,
    'INSERT INTO sessions (id, user_id, created_at, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)',
    sha256Hex(token),
    userId,
    nowIso(),
    expiresAt,
    ip,
    userAgent,
  );
  return { token, expiresAt, ttlMs };
}

export function deleteSession(db: Db, token: string | undefined): void {
  if (!token) return;
  run(db, 'DELETE FROM sessions WHERE id = ?', sha256Hex(token));
}

export function deleteUserSessions(db: Db, userId: number): void {
  run(db, 'DELETE FROM sessions WHERE user_id = ?', userId);
}

export function purgeExpiredSessions(db: Db): void {
  run(db, 'DELETE FROM sessions WHERE expires_at <= ?', nowIso());
}

export function attachUser(db: Db): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const token = parseCookies(req.headers.cookie).get(SESSION_COOKIE);
    const user = token ? loadSessionUser(db, token) : undefined;
    if (user) (res.locals as { user?: SessionUser }).user = user;
    next();
  };
}

export function requireAuth(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!getCurrentUser(res)) return next(unauthorized());
    next();
  };
}

export function requireRole(...roles: Role[]): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = getCurrentUser(res);
    if (!user) return next(unauthorized());
    if (!roles.includes(user.role)) return next(forbidden());
    next();
  };
}

export function requirePasswordChanged(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = getCurrentUser(res);
    if (user && user.mustChangePassword) {
      return next(new ApiError(403, 'PASSWORD_CHANGE_REQUIRED', 'Сначала смените пароль'));
    }
    next();
  };
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Защита от CSRF: состояние меняется только запросами со своего Origin.
 * SameSite=Lax-кука дополняет проверку.
 */
export function csrfGuard(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!MUTATING.has(req.method)) return next();
    const origin = req.get('origin') ?? req.get('referer');
    if (!origin) return next(forbidden('Запрос отклонён: отсутствует Origin'));
    let host: string;
    try {
      host = new URL(origin).host;
    } catch {
      return next(forbidden('Запрос отклонён: некорректный Origin'));
    }
    if (host !== req.get('host')) return next(forbidden('Запрос отклонён: чужой Origin'));
    next();
  };
}

export interface AuthenticatedUser extends SessionUser {
  passwordHash: string;
  passwordSalt: string;
}

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

interface AuthRow extends UserRow {
  password_hash: string;
  password_salt: string;
  failed_attempts: number;
  locked_until: string | null;
}

export function authenticate(db: Db, loginInput: string, password: string, ip: string | null): SessionUser {
  const login = loginInput.trim();
  if (!login || !password) throw unauthorized('Неверный логин или пароль');

  const row = get<AuthRow>(db, 'SELECT * FROM users WHERE login = ?', login);
  if (!row || Number(row.is_active) !== 1) {
    audit(db, { userId: null, action: 'login_failed', details: { login }, ip });
    throw unauthorized('Неверный логин или пароль');
  }

  const now = nowIso();
  if (row.locked_until && row.locked_until > now) {
    const minutes = Math.max(1, Math.ceil((Date.parse(row.locked_until) - Date.now()) / 60000));
    throw new ApiError(429, 'LOCKED', `Слишком много попыток. Повторите через ${minutes} мин.`);
  }

  if (!verifyPassword(password, row.password_salt, row.password_hash)) {
    const attempts = Number(row.failed_attempts) + 1;
    if (attempts >= MAX_FAILED) {
      run(
        db,
        'UPDATE users SET failed_attempts = 0, locked_until = ?, updated_at = ? WHERE id = ?',
        new Date(Date.now() + LOCK_MINUTES * 60 * 1000).toISOString(),
        nowIso(),
        row.id,
      );
    } else {
      run(db, 'UPDATE users SET failed_attempts = ? WHERE id = ?', attempts, row.id);
    }
    audit(db, { userId: row.id, action: 'login_failed', details: { login }, ip });
    throw unauthorized('Неверный логин или пароль');
  }

  run(
    db,
    'UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = ?, updated_at = ? WHERE id = ?',
    now,
    now,
    row.id,
  );
  audit(db, { userId: row.id, action: 'login', ip });
  return mapUser(row);
}

export function assertPasswordPolicy(password: string, login: string): void {
  if (typeof password !== 'string' || password.length < 10) {
    throw new ApiError(422, 'WEAK_PASSWORD', 'Пароль должен содержать не менее 10 символов');
  }
  if (password.length > 200) {
    throw new ApiError(422, 'WEAK_PASSWORD', 'Пароль слишком длинный');
  }
  if (password.toLowerCase() === login.toLowerCase()) {
    throw new ApiError(422, 'WEAK_PASSWORD', 'Пароль не должен совпадать с логином');
  }
}
