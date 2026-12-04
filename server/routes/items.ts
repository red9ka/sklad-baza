import express from 'express';
import type { Router as ExpressRouter } from 'express';
import { requireRole, requireUser } from '../auth.ts';
import { audit } from '../audit.ts';
import type { AppDeps } from '../deps.ts';
import { badRequest } from '../errors.ts';
import { clientIp, queryBool, queryText, requireId, requireObject } from '../http.ts';
import { parsePositiveQty } from '../qty.ts';
import {
  archiveItem,
  categoryList,
  createItem,
  deleteItem,
  getItemDetail,
  listItems,
  restoreItem,
  setBom,
  updateItem,
  type BomInputLine,
  type ItemKind,
} from '../services/items.ts';

export function itemRoutes(deps: AppDeps): ExpressRouter {
  const router = express.Router();

  router.get('/', (req, res) => {
    const kindParam = queryText(req.query.kind);
    const kind = kindParam === 'part' || kindParam === 'product' ? (kindParam as ItemKind) : undefined;
    const rows = listItems(deps.db, {
      search: queryText(req.query.search),
      kind,
      category: queryText(req.query.category),
      includeArchived: queryBool(req.query.includeArchived),
      hasBom: queryBool(req.query.hasBom),
    });
    res.json({ items: rows, categories: categoryList(deps.db) });
  });

  router.get('/categories', (req, res) => {
    res.json({ categories: categoryList(deps.db) });
  });

  router.get('/:id', (req, res) => {
    res.json({ item: getItemDetail(deps.db, requireId(req.params.id)) });
  });

  router.post('/', requireRole('admin'), (req, res) => {
    const body = requireObject(req.body);
    const id = createItem(deps.db, body);
    audit(deps.db, {
      userId: requireUser(res).id,
      action: 'item_created',
      entity: 'item',
      entityId: id,
      details: { code: body.code, name: body.name },
      ip: clientIp(req),
    });
    res.status(201).json({ item: getItemDetail(deps.db, id) });
  });

  router.patch('/:id', requireRole('admin'), (req, res) => {
    const id = requireId(req.params.id);
    const body = requireObject(req.body);
    updateItem(deps.db, id, body);
    audit(deps.db, {
      userId: requireUser(res).id,
      action: 'item_updated',
      entity: 'item',
      entityId: id,
      details: body,
      ip: clientIp(req),
    });
    res.json({ item: getItemDetail(deps.db, id) });
  });

  router.post('/:id/archive', requireRole('admin'), (req, res) => {
    const id = requireId(req.params.id);
    archiveItem(deps.db, id);
    audit(deps.db, {
      userId: requireUser(res).id,
      action: 'item_archived',
      entity: 'item',
      entityId: id,
      ip: clientIp(req),
    });
    res.json({ ok: true });
  });

  router.post('/:id/restore', requireRole('admin'), (req, res) => {
    const id = requireId(req.params.id);
    restoreItem(deps.db, id);
    audit(deps.db, {
      userId: requireUser(res).id,
      action: 'item_restored',
      entity: 'item',
      entityId: id,
      ip: clientIp(req),
    });
    res.json({ ok: true });
  });

  router.delete('/:id', requireRole('admin'), (req, res) => {
    const id = requireId(req.params.id);
    const removed = deleteItem(deps.db, id);
    audit(deps.db, {
      userId: requireUser(res).id,
      action: 'item_deleted',
      entity: 'item',
      entityId: id,
      details: removed,
      ip: clientIp(req),
    });
    res.json({ ok: true });
  });

  router.put('/:id/bom', requireRole('admin'), (req, res) => {
    const id = requireId(req.params.id);
    const body = requireObject(req.body);
    if (!Array.isArray(body.lines)) throw badRequest('Ожидается список строк спецификации');
    const lines: BomInputLine[] = (body.lines as unknown[]).map((raw) => {
      const line = requireObject(raw);
      return {
        componentItemId: requireId(line.componentItemId, 'Деталь'),
        qtyPerUnitMilli: parsePositiveQty(line.qty, 'Норма расхода'),
      };
    });
    setBom(deps.db, id, lines);
    audit(deps.db, {
      userId: requireUser(res).id,
      action: 'bom_updated',
      entity: 'item',
      entityId: id,
      details: { lines: lines.length },
      ip: clientIp(req),
    });
    res.json({ item: getItemDetail(deps.db, id) });
  });

  return router;
}
