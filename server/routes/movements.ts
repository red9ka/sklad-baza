import express from 'express';
import type { Router as ExpressRouter } from 'express';
import { requireRole, requireUser } from '../auth.ts';
import { audit } from '../audit.ts';
import type { AppDeps } from '../deps.ts';
import { notFound } from '../errors.ts';
import { clientIp, queryNumber, queryText, requireId } from '../http.ts';
import {
  getMovement,
  listMovements,
  reverseTransaction,
  type MovementKind,
} from '../services/journal.ts';

const KINDS: MovementKind[] = [
  'receipt',
  'issue',
  'move',
  'assembly_writeoff',
  'assembly_receipt',
  'adjustment',
  'reversal',
];

export function movementRoutes(deps: AppDeps): ExpressRouter {
  const router = express.Router();

  router.get('/', (req, res) => {
    const kindParam = queryText(req.query.kind);
    const kind = KINDS.includes(kindParam as MovementKind) ? (kindParam as MovementKind) : undefined;
    const result = listMovements(deps.db, {
      from: queryText(req.query.from),
      to: queryText(req.query.to),
      itemId: queryNumber(req.query.itemId),
      boxId: queryNumber(req.query.boxId),
      userId: queryNumber(req.query.userId),
      kind,
      txnId: queryText(req.query.txnId),
      orderId: queryNumber(req.query.orderId),
      limit: queryNumber(req.query.limit) ?? 100,
      offset: queryNumber(req.query.offset) ?? 0,
    });
    res.json({ movements: result.rows, total: result.total });
  });

  router.post('/txn/:txnId/reverse', requireRole('admin'), (req, res) => {
    const user = requireUser(res);
    const txnId = String(req.params.txnId ?? '').trim();
    if (!txnId) throw notFound('Операция не найдена');
    const result = reverseTransaction(deps.db, { userId: user.id }, txnId);
    audit(deps.db, {
      userId: user.id,
      action: 'operation_reversed',
      entity: 'movement_txn',
      entityId: txnId,
      details: { reversedMovements: result.reversedMovements },
      ip: clientIp(req),
    });
    res.json(result);
  });

  router.post('/:id/reverse', requireRole('admin'), (req, res) => {
    const user = requireUser(res);
    const id = requireId(req.params.id);
    const movement = getMovement(deps.db, id);
    if (!movement) throw notFound('Операция не найдена');
    const result = reverseTransaction(deps.db, { userId: user.id }, movement.txnId);
    audit(deps.db, {
      userId: user.id,
      action: 'operation_reversed',
      entity: 'movement_txn',
      entityId: movement.txnId,
      details: { reversedMovements: result.reversedMovements },
      ip: clientIp(req),
    });
    res.json(result);
  });

  return router;
}
