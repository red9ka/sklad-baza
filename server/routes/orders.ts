import express from 'express';
import type { Router as ExpressRouter } from 'express';
import { requireRole, requireUser } from '../auth.ts';
import { audit } from '../audit.ts';
import type { AppDeps } from '../deps.ts';
import { badRequest } from '../errors.ts';
import { clientIp, queryBool, queryText, requireId, requireObject } from '../http.ts';
import {
  cancelOrder,
  completeOrder,
  createOrder,
  getOrder,
  listOrders,
  type OrderStatus,
} from '../services/orders.ts';

const STATUSES: OrderStatus[] = ['reserved', 'in_progress', 'done', 'cancelled'];

export function orderRoutes(deps: AppDeps): ExpressRouter {
  const router = express.Router();

  router.get('/', (req, res) => {
    const statusParam = queryText(req.query.status);
    const status = STATUSES.includes(statusParam as OrderStatus)
      ? (statusParam as OrderStatus)
      : undefined;
    res.json({
      orders: listOrders(deps.db, {
        status,
        search: queryText(req.query.search),
        openOnly: queryBool(req.query.openOnly),
      }),
    });
  });

  router.get('/:id', (req, res) => {
    res.json({ order: getOrder(deps.db, requireId(req.params.id)) });
  });

  router.post('/', requireRole('admin', 'assembler', 'storekeeper'), (req, res) => {
    const user = requireUser(res);
    const body = requireObject(req.body);
    const order = createOrder(deps.db, { userId: user.id, ip: clientIp(req) }, {
      productItemId: body.productItemId,
      qty: body.qty,
      dueDate: body.dueDate,
      comment: body.comment,
    });
    audit(deps.db, {
      userId: user.id,
      action: 'order_created',
      entity: 'order',
      entityId: order.id,
      details: { number: order.number, qty: order.qtyPlannedMilli },
      ip: clientIp(req),
    });
    res.status(201).json({ order });
  });

  router.post('/:id/complete', requireRole('admin', 'assembler', 'storekeeper'), (req, res) => {
    const user = requireUser(res);
    const orderId = requireId(req.params.id);
    const body = requireObject(req.body);
    if (body.qty === undefined) throw badRequest('Укажите количество к выпуску');
    const order = completeOrder(
      deps.db,
      { userId: user.id, ip: clientIp(req) },
      orderId,
      body.qty,
      body.comment === undefined ? undefined : String(body.comment ?? ''),
    );
    audit(deps.db, {
      userId: user.id,
      action: 'order_completed',
      entity: 'order',
      entityId: orderId,
      details: { qty: body.qty, status: order.status },
      ip: clientIp(req),
    });
    res.json({ order });
  });

  router.post('/:id/cancel', requireRole('admin', 'assembler', 'storekeeper'), (req, res) => {
    const user = requireUser(res);
    const orderId = requireId(req.params.id);
    const order = cancelOrder(deps.db, { userId: user.id, ip: clientIp(req) }, orderId);
    audit(deps.db, {
      userId: user.id,
      action: 'order_cancelled',
      entity: 'order',
      entityId: orderId,
      details: { number: order.number },
      ip: clientIp(req),
    });
    res.json({ order });
  });

  return router;
}
