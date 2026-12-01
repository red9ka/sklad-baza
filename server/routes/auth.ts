import express from 'express';
import type { Router as ExpressRouter } from 'express';
import {
  assertPasswordPolicy,
  authenticate,
  createSession,
  deleteSession,
  deleteUserSessions,
  getCurrentUser,
  parseCookies,
  purgeExpiredSessions,
  requireAuth,
  requireUser,
  SESSION_COOKIE,
} from '../auth.ts';
import { audit } from '../audit.ts';
import type { AppDeps } from '../deps.ts';
import { badRequest, unauthorized } from '../errors.ts';
import { clientIp, requireObject } from '../http.ts';
import { hashPassword, verifyPassword } from '../security.ts';
import { get, nowIso, run } from '../db/index.ts';

function cookieOptions(maxAge: number): {
  httpOnly: boolean;
  sameSite: 'lax';
  path: string;
  secure: boolean;
  maxAge: number;
} {
  return { httpOnly: true, sameSite: 'lax', path: '/', secure: false, maxAge };
}

export function authRoutes(deps: AppDeps): ExpressRouter {
  const router = express.Router();

  router.post('/login', (req, res) => {
    const body = requireObject(req.body);
    const login = String(body.login ?? '');
    const password = String(body.password ?? '');
    purgeExpiredSessions(deps.db);
    const user = authenticate(deps.db, login, password, clientIp(req));
    const session = createSession(
      deps.db,
      deps.cfg,
      user.id,
      clientIp(req),
      req.get('user-agent') ?? null,
    );
    res.cookie(SESSION_COOKIE, session.token, cookieOptions(session.ttlMs));
    res.json({ user, mustChangePassword: user.mustChangePassword });
  });

  router.post('/logout', (req, res) => {
    const token = parseCookies(req.headers.cookie).get(SESSION_COOKIE);
    deleteSession(deps.db, token);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  router.get('/me', (req, res) => {
    const user = getCurrentUser(res);
    res.json({ user: user ?? null });
  });

  router.post('/change-password', requireAuth(), (req, res) => {
    const current = requireUser(res);
    const body = requireObject(req.body);
    const currentPassword = String(body.currentPassword ?? '');
    const newPassword = String(body.newPassword ?? '');
    const row = get<{ password_hash: string; password_salt: string; login: string }>(
      deps.db,
      'SELECT password_hash, password_salt, login FROM users WHERE id = ?',
      current.id,
    );
    if (!row) throw unauthorized('Пользователь не найден');
    if (!verifyPassword(currentPassword, row.password_salt, row.password_hash)) {
      throw unauthorized('Текущий пароль указан неверно');
    }
    assertPasswordPolicy(newPassword, row.login);
    if (newPassword === currentPassword) {
      throw badRequest('Новый пароль должен отличаться от текущего');
    }
    const { hash, salt } = hashPassword(newPassword);
    run(
      deps.db,
      'UPDATE users SET password_hash = ?, password_salt = ?, must_change_password = 0, failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?',
      hash,
      salt,
      nowIso(),
      current.id,
    );
    deleteUserSessions(deps.db, current.id);
    const session = createSession(deps.db, deps.cfg, current.id, clientIp(req), req.get('user-agent') ?? null);
    res.cookie(SESSION_COOKIE, session.token, cookieOptions(session.ttlMs));
    audit(deps.db, {
      userId: current.id,
      action: 'password_changed',
      entity: 'user',
      entityId: current.id,
      ip: clientIp(req),
    });
    res.json({ ok: true });
  });

  return router;
}
