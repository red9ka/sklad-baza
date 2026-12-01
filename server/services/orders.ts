import type { Db } from '../db/index.ts';
import { all, get, nowIso, run, tx } from '../db/index.ts';
import { badRequest, conflict, notFound } from '../errors.ts';
import { parsePositiveQty } from '../qty.ts';
import { randomCode } from '../security.ts';
import { getBom, getItemRow, type BomLineView } from './items.ts';
import { addMovement, newTxnId } from './journal.ts';
import { stockFor } from './stock.ts';

export type OrderStatus = 'reserved' | 'in_progress' | 'done' | 'cancelled';

export const ORDER_STATUS_TITLES: Record<OrderStatus, string> = {
  reserved: 'Зарезервирован',
  in_progress: 'В работе',
  done: 'Выполнен',
  cancelled: 'Отменён',
};

export interface OrderNeed {
  itemId: number;
  code: string;
  name: string;
  unit: string;
  perUnitMilli: number;
  requiredMilli: number;
  onHandMilli: number;
  reservedOtherMilli: number;
  availableMilli: number;
  shortageMilli: number;
}

export interface OrderView {
  id: number;
  number: string;
  status: OrderStatus;
  productItemId: number;
  productCode: string;
  productName: string;
  productUnit: string;
  qtyPlannedMilli: number;
  qtyDoneMilli: number;
  remainingMilli: number;
  createdAt: string;
  dueDate: string | null;
  comment: string | null;
  createdByName: string | null;
  needs: OrderNeed[];
}

export interface OpContext {
  userId: number;
  ip?: string | null;
}

interface OrderRow {
  id: number;
  number: string;
  product_item_id: number;
  qty_planned_milli: number;
  qty_done_milli: number;
  status: OrderStatus;
  created_at: string;
  due_date: string | null;
  comment: string | null;
  created_by_name: string | null;
  product_code: string;
  product_name: string;
  product_unit: string;
}

const ORDER_SELECT = `
  SELECT o.id, o.number, o.product_item_id, o.qty_planned_milli, o.qty_done_milli, o.status,
         o.created_at, o.due_date, o.comment,
         i.code AS product_code, i.name AS product_name, i.unit AS product_unit,
         u.full_name AS created_by_name
    FROM orders o
    JOIN items i ON i.id = o.product_item_id
    LEFT JOIN users u ON u.id = o.created_by
`;

function buildNeeds(
  db: Db,
  bom: BomLineView[],
  qtyMilli: number,
  excludeOrderId?: number,
): OrderNeed[] {
  if (bom.length === 0) return [];
  const stock = stockFor(db, bom.map((line) => line.componentItemId), excludeOrderId);
  return bom.map((line) => {
    const required = Math.round((qtyMilli * line.qtyPerUnitMilli) / 1000);
    const row = stock.get(line.componentItemId);
    const onHand = row?.onHand ?? 0;
    const reservedOther = row?.reserved ?? 0;
    const available = onHand - reservedOther;
    return {
      itemId: line.componentItemId,
      code: line.code,
      name: line.name,
      unit: line.unit,
      perUnitMilli: line.qtyPerUnitMilli,
      requiredMilli: required,
      onHandMilli: onHand,
      reservedOtherMilli: reservedOther,
      availableMilli: available,
      shortageMilli: Math.max(0, required - available),
    };
  });
}

function toOrderView(db: Db, row: OrderRow): OrderView {
  const bom = getBom(db, Number(row.product_item_id));
  const remaining = Number(row.qty_planned_milli) - Number(row.qty_done_milli);
  return {
    id: Number(row.id),
    number: row.number,
    status: row.status,
    productItemId: Number(row.product_item_id),
    productCode: row.product_code,
    productName: row.product_name,
    productUnit: row.product_unit,
    qtyPlannedMilli: Number(row.qty_planned_milli),
    qtyDoneMilli: Number(row.qty_done_milli),
    remainingMilli: remaining,
    createdAt: row.created_at,
    dueDate: row.due_date,
    comment: row.comment,
    createdByName: row.created_by_name,
    needs:
      row.status === 'cancelled' || remaining <= 0 ? [] : buildNeeds(db, bom, remaining, Number(row.id)),
  };
}

export function getOrder(db: Db, orderId: number): OrderView {
  const row = get<OrderRow>(db, `${ORDER_SELECT} WHERE o.id = ?`, orderId);
  if (!row) throw notFound('Заказ не найден');
  return toOrderView(db, row);
}

export function listOrders(
  db: Db,
  filter: { status?: OrderStatus; search?: string; openOnly?: boolean },
): OrderView[] {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.status) {
    where.push('o.status = ?');
    params.push(filter.status);
  }
  if (filter.openOnly) where.push("o.status IN ('reserved', 'in_progress')");
  if (filter.search) {
    where.push('(o.number LIKE ? OR i.code LIKE ? OR i.name LIKE ?)');
    const like = `%${filter.search.trim()}%`;
    params.push(like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = all<OrderRow>(db, `${ORDER_SELECT} ${clause} ORDER BY o.created_at DESC, o.id DESC`, ...params);
  return rows.map((row) => toOrderView(db, row));
}

export interface CreateOrderInput {
  productItemId: unknown;
  qty: unknown;
  dueDate?: unknown;
  comment?: unknown;
}

export function createOrder(db: Db, ctx: OpContext, input: CreateOrderInput): OrderView {
  const product = getItemRow(db, Number(input.productItemId));
  if (product.kind !== 'product') throw badRequest('Заказ создаётся только на изделие');
  if (product.isArchived) throw badRequest('Изделие в архиве');
  const qty = parsePositiveQty(input.qty, 'Количество изделий');
  const bom = getBom(db, product.id);
  if (bom.length === 0) throw conflict('У изделия не задана спецификация (BOM)');

  const dueDate = input.dueDate ? String(input.dueDate).trim() : '';
  if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    throw badRequest('Срок изготовления: формат ГГГГ-ММ-ДД');
  }

  const needs = buildNeeds(db, bom, qty);
  const shortages = needs.filter((need) => need.shortageMilli > 0);
  if (shortages.length > 0) {
    throw conflict('Недостаточно деталей для резерва', {
      shortages: shortages.map((need) => ({
        code: need.code,
        name: need.name,
        unit: need.unit,
        requiredMilli: need.requiredMilli,
        availableMilli: need.availableMilli,
        shortageMilli: need.shortageMilli,
      })),
    });
  }

  const id = tx(db, () => {
    const inserted = run(
      db,
      `INSERT INTO orders (number, product_item_id, qty_planned_milli, qty_done_milli, status, created_by, created_at, due_date, comment)
       VALUES (?, ?, ?, 0, 'reserved', ?, ?, ?, ?)`,
      `tmp-${randomCode(8)}`,
      product.id,
      qty,
      ctx.userId,
      nowIso(),
      dueDate || null,
      (input.comment ? String(input.comment).trim() : null) || null,
    );
    const orderId = inserted.lastInsertRowid;
    run(db, 'UPDATE orders SET number = ? WHERE id = ?', `ORD-${String(orderId).padStart(5, '0')}`, orderId);
    return orderId;
  });
  return getOrder(db, id);
}

function allocateFifo(
  db: Db,
  ctx: OpContext,
  itemId: number,
  needMilli: number,
  txnId: string,
  orderId: number,
): void {
  const rows = all<{ box_id: number; qty_milli: number }>(
    db,
    `SELECT bi.box_id, bi.qty_milli
       FROM box_items bi
       JOIN boxes b ON b.id = bi.box_id
      WHERE bi.item_id = ? AND b.status = 'active'
      ORDER BY b.created_at ASC, b.id ASC`,
    itemId,
  );
  let remaining = needMilli;
  for (const row of rows) {
    if (remaining <= 0) break;
    const available = Number(row.qty_milli);
    const take = Math.min(remaining, available);
    const next = available - take;
    if (next === 0) {
      run(db, 'DELETE FROM box_items WHERE box_id = ? AND item_id = ?', row.box_id, itemId);
    } else {
      run(db, 'UPDATE box_items SET qty_milli = ? WHERE box_id = ? AND item_id = ?', next, row.box_id, itemId);
    }
    addMovement(
      db,
      { txnId, userId: ctx.userId },
      {
        kind: 'assembly_writeoff',
        itemId,
        qtyMilli: -take,
        boxId: Number(row.box_id),
        orderId,
        comment: 'Списание при сборке (FIFO)',
      },
    );
    remaining -= take;
  }
  if (remaining > 0) {
    throw conflict('Недостаточно деталей для списания — остаток изменился, повторите сборку');
  }
}

export function completeOrder(
  db: Db,
  ctx: OpContext,
  orderId: number,
  qtyInput: unknown,
  comment?: string,
): OrderView {
  tx(db, () => {
    const order = get<{
      id: number;
      status: OrderStatus;
      product_item_id: number;
      qty_planned_milli: number;
      qty_done_milli: number;
    }>(db, 'SELECT id, status, product_item_id, qty_planned_milli, qty_done_milli FROM orders WHERE id = ?', orderId);
    if (!order) throw notFound('Заказ не найден');
    if (order.status !== 'reserved' && order.status !== 'in_progress') {
      throw conflict('Заказ уже завершён или отменён');
    }
    const remaining = Number(order.qty_planned_milli) - Number(order.qty_done_milli);
    const qty = parsePositiveQty(qtyInput, 'Количество к выпуску');
    if (qty > remaining) throw badRequest('К выпуску больше, чем осталось по заказу');

    const bom = getBom(db, Number(order.product_item_id));
    if (bom.length === 0) throw conflict('У изделия не задана спецификация (BOM)');
    const needs = buildNeeds(db, bom, qty, orderId);
    const shortages = needs.filter((need) => need.shortageMilli > 0);
    if (shortages.length > 0) {
      throw conflict('Недостаточно деталей для выпуска', {
        shortages: shortages.map((need) => ({
          code: need.code,
          name: need.name,
          unit: need.unit,
          requiredMilli: need.requiredMilli,
          availableMilli: need.availableMilli,
          shortageMilli: need.shortageMilli,
        })),
      });
    }

    const txnId = newTxnId();
    for (const need of needs) {
      allocateFifo(db, ctx, need.itemId, need.requiredMilli, txnId, orderId);
    }
    run(
      db,
      'UPDATE items SET qty_on_hand_milli = qty_on_hand_milli + ?, updated_at = ? WHERE id = ?',
      qty,
      nowIso(),
      Number(order.product_item_id),
    );
    addMovement(
      db,
      { txnId, userId: ctx.userId },
      {
        kind: 'assembly_receipt',
        itemId: Number(order.product_item_id),
        qtyMilli: qty,
        orderId,
        comment: comment?.trim() || 'Выпуск изделий',
      },
    );
    const nextDone = Number(order.qty_done_milli) + qty;
    const status: OrderStatus = nextDone >= Number(order.qty_planned_milli) ? 'done' : 'in_progress';
    run(db, 'UPDATE orders SET qty_done_milli = ?, status = ? WHERE id = ?', nextDone, status, orderId);
  });
  return getOrder(db, orderId);
}

export function cancelOrder(db: Db, ctx: OpContext, orderId: number): OrderView {
  const order = get<{ status: OrderStatus; qty_done_milli: number }>(
    db,
    'SELECT status, qty_done_milli FROM orders WHERE id = ?',
    orderId,
  );
  if (!order) throw notFound('Заказ не найден');
  if (order.status === 'cancelled') throw conflict('Заказ уже отменён');
  if (order.status === 'done') throw conflict('Выполненный заказ нельзя отменить');
  if (Number(order.qty_done_milli) > 0) {
    throw conflict('По заказу уже есть выпуск: сначала оформите сторно сборки');
  }
  run(db, 'UPDATE orders SET status = ? WHERE id = ?', 'cancelled', orderId);
  return getOrder(db, orderId);
}
