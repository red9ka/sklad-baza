import express from 'express';
import type { Router as ExpressRouter } from 'express';
import { requireRole, requireUser, ROLES, type Role } from '../auth.ts';
import { audit } from '../audit.ts';
import type { AppDeps } from '../deps.ts';
import { badRequest, conflict } from '../errors.ts';
import { clientIp, queryBool, queryNumber, queryText, requireId, requireObject } from '../http.ts';
import { all, get, nowIso, run, tx } from '../db/index.ts';
import { hashPassword, randomPassword } from '../security.ts';
import { createBackup, backupFilePath, listBackups, pruneBackups } from '../services/backups.ts';
import { backupStatus } from '../services/backup-schedule.ts';
import { importWorkbook, itemsTemplateWorkbook } from '../services/xlsx.ts';
import { readSettings, updateSettings } from '../services/settings.ts';

interface UserRow {
  id: number;
  login: string;
  full_name: string;
  role: Role;
  is_active: number;
  must_change_password: number;
  last_login_at: string | null;
  locked_until: string | null;
  created_at: string;
}

function userView(row: UserRow) {
  return {
    id: Number(row.id),
    login: row.login,
    fullName: row.full_name,
    role: row.role,
    isActive: Number(row.is_active) === 1,
    mustChangePassword: Number(row.must_change_password) === 1,
    lastLoginAt: row.last_login_at,
    lockedUntil: row.locked_until,
    createdAt: row.created_at,
  };
}

function activeAdminCount(db: AppDeps['db'], excludeUserId?: number): number {
  const row = get<{ c: number }>(
    db,
    `SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND is_active = 1 AND id <> ?`,
    excludeUserId ?? -1,
  );
  return Number(row?.c ?? 0);
}

function validateRole(value: unknown): Role {
  const role = String(value ?? '');
  if (!ROLES.includes(role as Role)) throw badRequest('Некорректная роль');
  return role as Role;
}

function validateLogin(value: unknown): string {
  const login = String(value ?? '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(login)) {
    throw badRequest('Логин: 3–32 символа, латиница, цифры, точка, дефис, подчёркивание');
  }
  return login;
}

function validateFullName(value: unknown): string {
  const name = String(value ?? '').trim();
  if (!name || name.length > 100) throw badRequest('ФИО: от 1 до 100 символов');
  return name;
}

export function adminRoutes(deps: AppDeps): ExpressRouter {
  const router = express.Router();
  router.use(requireRole('admin'));

  router.get('/users', (req, res) => {
    const rows = all<UserRow>(deps.db, 'SELECT * FROM users ORDER BY login');
    res.json({ users: rows.map(userView) });
  });

  router.post('/users', (req, res) => {
    const user = requireUser(res);
    const body = requireObject(req.body);
    const login = validateLogin(body.login);
    const fullName = validateFullName(body.fullName);
    const role = validateRole(body.role);
    if (get(deps.db, 'SELECT 1 AS x FROM users WHERE login = ?', login)) {
      throw conflict(`Пользователь ${login} уже существует`);
    }
    const password = randomPassword();
    const { hash, salt } = hashPassword(password);
    const created = run(
      deps.db,
      `INSERT INTO users (login, full_name, role, password_hash, password_salt, must_change_password, is_active, failed_attempts, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, 1, 0, ?, ?)`,
      login,
      fullName,
      role,
      hash,
      salt,
      nowIso(),
      nowIso(),
    );
    audit(deps.db, {
      userId: user.id,
      action: 'user_created',
      entity: 'user',
      entityId: created.lastInsertRowid,
      details: { login, role },
      ip: clientIp(req),
    });
    res.status(201).json({
      user: userView(get<UserRow>(deps.db, 'SELECT * FROM users WHERE id = ?', created.lastInsertRowid) as UserRow),
      tempPassword: password,
    });
  });

  router.patch('/users/:id', (req, res) => {
    const actor = requireUser(res);
    const id = requireId(req.params.id);
    const target = get<UserRow>(deps.db, 'SELECT * FROM users WHERE id = ?', id);
    if (!target) throw badRequest('Пользователь не найден');
    const body = requireObject(req.body);

    const fullName = body.fullName === undefined ? target.full_name : validateFullName(body.fullName);
    const role = body.role === undefined ? target.role : validateRole(body.role);
    const isActive =
      body.isActive === undefined ? Number(target.is_active) === 1 : Boolean(body.isActive);

    if (id === actor.id && role !== 'admin') {
      throw conflict('Нельзя понизить собственную роль');
    }
    if (id === actor.id && !isActive) {
      throw conflict('Нельзя отключить собственную учётную запись');
    }
    const losesAdmin = target.role === 'admin' && (role !== 'admin' || !isActive);
    if (losesAdmin && activeAdminCount(deps.db, id) < 1) {
      throw conflict('Должен остаться хотя бы один активный администратор');
    }

    tx(deps.db, () => {
      run(
        deps.db,
        'UPDATE users SET full_name = ?, role = ?, is_active = ?, updated_at = ? WHERE id = ?',
        fullName,
        role,
        isActive ? 1 : 0,
        nowIso(),
        id,
      );
      if (!isActive) run(deps.db, 'DELETE FROM sessions WHERE user_id = ?', id);
    });
    audit(deps.db, {
      userId: actor.id,
      action: 'user_updated',
      entity: 'user',
      entityId: id,
      details: { fullName, role, isActive },
      ip: clientIp(req),
    });
    res.json({ user: userView(get<UserRow>(deps.db, 'SELECT * FROM users WHERE id = ?', id) as UserRow) });
  });

  router.post('/users/:id/reset-password', (req, res) => {
    const actor = requireUser(res);
    const id = requireId(req.params.id);
    const target = get<UserRow>(deps.db, 'SELECT * FROM users WHERE id = ?', id);
    if (!target) throw badRequest('Пользователь не найден');
    const password = randomPassword();
    const { hash, salt } = hashPassword(password);
    tx(deps.db, () => {
      run(
        deps.db,
        'UPDATE users SET password_hash = ?, password_salt = ?, must_change_password = 1, failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?',
        hash,
        salt,
        nowIso(),
        id,
      );
      run(deps.db, 'DELETE FROM sessions WHERE user_id = ?', id);
    });
    audit(deps.db, {
      userId: actor.id,
      action: 'user_password_reset',
      entity: 'user',
      entityId: id,
      ip: clientIp(req),
    });
    res.json({ tempPassword: password });
  });

  router.post('/users/:id/unlock', (req, res) => {
    const actor = requireUser(res);
    const id = requireId(req.params.id);
    run(
      deps.db,
      'UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?',
      id,
    );
    audit(deps.db, {
      userId: actor.id,
      action: 'user_unlocked',
      entity: 'user',
      entityId: id,
      ip: clientIp(req),
    });
    res.json({ ok: true });
  });

  router.post(
    '/import',
    express.raw({ type: '*/*', limit: '25mb' }),
    async (req, res) => {
      const actor = requireUser(res);
      const body = req.body as unknown;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        throw badRequest('Загрузите файл .xlsx');
      }
      const summary = await importWorkbook(deps.db, { userId: actor.id }, body, {
        createMissingBoxes: queryBool(req.query.createMissingBoxes),
      });
      audit(deps.db, {
        userId: actor.id,
        action: 'import_done',
        entity: 'import',
        details: summary,
        ip: clientIp(req),
      });
      res.json({ summary });
    },
  );

  router.get('/import/template', async (req, res) => {
    const buffer = await itemsTemplateWorkbook();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', 'attachment; filename="sklad-baza-import-template.xlsx"');
    res.end(buffer);
  });

  router.post('/backup', (req, res) => {
    const actor = requireUser(res);
    const info = createBackup(deps.db, deps.cfg);
    pruneBackups(deps.cfg);
    audit(deps.db, {
      userId: actor.id,
      action: 'backup_created',
      entity: 'backup',
      entityId: info.fileName,
      details: info,
      ip: clientIp(req),
    });
    res.status(201).json({ backup: info });
  });

  router.get('/backup', (req, res) => {
    res.json({
      backups: listBackups(deps.cfg),
      status: backupStatus(deps.db, deps.cfg),
    });
  });

  router.get('/backup/:fileName', (req, res) => {
    const actor = requireUser(res);
    const fileName = String(req.params.fileName ?? '');
    const filePath = backupFilePath(deps.cfg, fileName);
    audit(deps.db, {
      userId: actor.id,
      action: 'backup_downloaded',
      entity: 'backup',
      entityId: fileName,
      ip: clientIp(req),
    });
    res.download(filePath, fileName);
  });

  router.get('/audit', (req, res) => {
    const limit = Math.min(Math.max(queryNumber(req.query.limit) ?? 200, 1), 1000);
    const offset = Math.max(queryNumber(req.query.offset) ?? 0, 0);
    const rows = all<{
      id: number;
      ts: string;
      action: string;
      entity: string | null;
      entity_id: string | null;
      details: string | null;
      ip: string | null;
      login: string | null;
      full_name: string | null;
    }>(
      deps.db,
      `SELECT a.id, a.ts, a.action, a.entity, a.entity_id, a.details, a.ip,
              u.login, u.full_name
         FROM audit a
         LEFT JOIN users u ON u.id = a.user_id
        ORDER BY a.id DESC
        LIMIT ? OFFSET ?`,
      limit,
      offset,
    );
    res.json({
      entries: rows.map((row) => ({
        id: Number(row.id),
        ts: row.ts,
        action: row.action,
        entity: row.entity,
        entityId: row.entity_id,
        details: row.details ? JSON.parse(row.details) : null,
        ip: row.ip,
        login: row.login,
        userName: row.full_name,
      })),
    });
  });

  router.get('/settings', (req, res) => {
    res.json({ settings: readSettings(deps.db, deps.cfg) });
  });

  router.patch('/settings', (req, res) => {
    const actor = requireUser(res);
    const body = requireObject(req.body);
    const settings = updateSettings(deps.db, deps.cfg, body);
    audit(deps.db, {
      userId: actor.id,
      action: 'settings_updated',
      entity: 'settings',
      details: body,
      ip: clientIp(req),
    });
    res.json({ settings });
  });

  return router;
}
