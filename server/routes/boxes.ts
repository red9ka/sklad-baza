import express from 'express';
import type { Router as ExpressRouter } from 'express';
import { requireRole, requireUser } from '../auth.ts';
import { audit } from '../audit.ts';
import type { AppDeps } from '../deps.ts';
import { badRequest } from '../errors.ts';
import { clientIp, queryText, requireId, requireObject } from '../http.ts';
import { parsePositiveQty, parseQty } from '../qty.ts';
import {
  boxInventory,
  boxIssue,
  boxMove,
  boxReceipt,
  closeBox,
  createBox,
  getBoxById,
  getBoxByToken,
  listBoxes,
  listLocations,
  reopenBox,
  type BoxLineInput,
  type BoxStatus,
} from '../services/boxes.ts';

function parseLines(value: unknown, allowZero: boolean): BoxLineInput[] {
  if (!Array.isArray(value) || value.length === 0) throw badRequest('Добавьте хотя бы одну позицию');
  return value.map((raw) => {
    const line = requireObject(raw);
    return {
      itemId: requireId(line.itemId, 'Артикул'),
      qtyMilli: allowZero ? parseQty(line.qty, 'Количество') : parsePositiveQty(line.qty, 'Количество'),
    };
  });
}

export function boxRoutes(deps: AppDeps): ExpressRouter {
  const router = express.Router();

  router.get('/', (req, res) => {
    const statusParam = queryText(req.query.status);
    const status =
      statusParam === 'active' || statusParam === 'closed' || statusParam === 'scrapped'
        ? (statusParam as BoxStatus)
        : undefined;
    const result = listBoxes(deps.db, {
      search: queryText(req.query.search),
      status,
      limit: Number(queryText(req.query.limit) ?? 50),
      offset: Number(queryText(req.query.offset) ?? 0),
    });
    res.json(result);
  });

  router.get('/token/:token', (req, res) => {
    const token = String(req.params.token ?? '').trim();
    if (!token) throw badRequest('Не указан код коробки');
    res.json({ box: getBoxByToken(deps.db, token) });
  });

  router.get('/locations', (req, res) => {
    res.json({ locations: listLocations(deps.db) });
  });

  router.get('/:id', (req, res) => {
    res.json({ box: getBoxById(deps.db, requireId(req.params.id)) });
  });

  const canManage = requireRole('admin', 'storekeeper');

  router.post('/', canManage, (req, res) => {
    const user = requireUser(res);
    const body = requireObject(req.body);
    const lines = body.lines === undefined ? [] : parseLines(body.lines, false);
    const box = createBox(deps.db, { userId: user.id, ip: clientIp(req) }, {
      code: body.code === undefined ? undefined : String(body.code),
      location: body.location === undefined ? null : String(body.location ?? ''),
      note: body.note === undefined ? null : String(body.note ?? ''),
      lines,
    });
    audit(deps.db, {
      userId: user.id,
      action: 'box_created',
      entity: 'box',
      entityId: box.id,
      details: { code: box.code, lines: lines.length },
      ip: clientIp(req),
    });
    res.status(201).json({ box });
  });

  router.post('/:id/receipt', canManage, (req, res) => {
    const user = requireUser(res);
    const boxId = requireId(req.params.id);
    const body = requireObject(req.body);
    boxReceipt(deps.db, { userId: user.id, ip: clientIp(req) }, boxId, parseLines(body.lines, false));
    audit(deps.db, {
      userId: user.id,
      action: 'box_receipt',
      entity: 'box',
      entityId: boxId,
      details: { lines: (body.lines as unknown[]).length },
      ip: clientIp(req),
    });
    res.json({ box: getBoxById(deps.db, boxId) });
  });

  router.post('/:id/issue', canManage, (req, res) => {
    const user = requireUser(res);
    const boxId = requireId(req.params.id);
    const body = requireObject(req.body);
    boxIssue(
      deps.db,
      { userId: user.id, ip: clientIp(req) },
      boxId,
      parseLines(body.lines, false),
      body.comment === undefined ? undefined : String(body.comment ?? ''),
    );
    audit(deps.db, {
      userId: user.id,
      action: 'box_issue',
      entity: 'box',
      entityId: boxId,
      details: { lines: (body.lines as unknown[]).length },
      ip: clientIp(req),
    });
    res.json({ box: getBoxById(deps.db, boxId) });
  });

  router.post('/:id/inventory', canManage, (req, res) => {
    const user = requireUser(res);
    const boxId = requireId(req.params.id);
    const body = requireObject(req.body);
    boxInventory(deps.db, { userId: user.id, ip: clientIp(req) }, boxId, parseLines(body.lines, true));
    audit(deps.db, {
      userId: user.id,
      action: 'box_inventory',
      entity: 'box',
      entityId: boxId,
      ip: clientIp(req),
    });
    res.json({ box: getBoxById(deps.db, boxId) });
  });

  router.post('/:id/move', canManage, (req, res) => {
    const user = requireUser(res);
    const boxId = requireId(req.params.id);
    const body = requireObject(req.body);
    boxMove(deps.db, { userId: user.id, ip: clientIp(req) }, boxId, String(body.location ?? ''));
    audit(deps.db, {
      userId: user.id,
      action: 'box_moved',
      entity: 'box',
      entityId: boxId,
      details: { location: body.location },
      ip: clientIp(req),
    });
    res.json({ box: getBoxById(deps.db, boxId) });
  });

  router.post('/:id/close', canManage, (req, res) => {
    const user = requireUser(res);
    const boxId = requireId(req.params.id);
    closeBox(deps.db, { userId: user.id, ip: clientIp(req) }, boxId);
    audit(deps.db, {
      userId: user.id,
      action: 'box_closed',
      entity: 'box',
      entityId: boxId,
      ip: clientIp(req),
    });
    res.json({ box: getBoxById(deps.db, boxId) });
  });

  router.post('/:id/reopen', requireRole('admin'), (req, res) => {
    const user = requireUser(res);
    const boxId = requireId(req.params.id);
    reopenBox(deps.db, { userId: user.id, ip: clientIp(req) }, boxId);
    audit(deps.db, {
      userId: user.id,
      action: 'box_reopened',
      entity: 'box',
      entityId: boxId,
      ip: clientIp(req),
    });
    res.json({ box: getBoxById(deps.db, boxId) });
  });

  return router;
}
