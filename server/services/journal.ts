import { randomUUID } from 'node:crypto';
import type { Db } from '../db/index.ts';
import { all, get, nowIso, run, tx } from '../db/index.ts';
import { conflict, notFound } from '../errors.ts';
import { formatQty } from '../qty.ts';

export type MovementKind =
  | 'receipt'
  | 'issue'
  | 'move'
  | 'assembly_writeoff'
  | 'assembly_receipt'
  | 'adjustment'
  | 'reversal';

export interface MovementInput {
  kind: MovementKind;
  itemId?: number | null;
  qtyMilli?: number;
  boxId?: number | null;
  orderId?: number | null;
  reversesId?: number | null;
  comment?: string | null;
  meta?: unknown;
}

export function newTxnId(): string {
  return randomUUID();
}

export function addMovement(
  db: Db,
  ctx: { txnId: string; userId: number; ts?: string },
  input: MovementInput,
): number {
  const result = run(
    db,
    `INSERT INTO movements
       (ts, txn_id, user_id, kind, item_id, qty_milli, box_id, order_id, reverses_id, comment, meta)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ctx.ts ?? nowIso(),
    ctx.txnId,
    ctx.userId,
    input.kind,
    input.itemId ?? null,
    input.qtyMilli ?? 0,
    input.boxId ?? null,
    input.orderId ?? null,
    input.reversesId ?? null,
    input.comment ?? null,
    input.meta === undefined ? null : JSON.stringify(input.meta),
  );
  return result.lastInsertRowid;
}

export interface MovementRow {
  id: number;
  ts: string;
  txn_id: string;
  user_id: number | null;
  kind: MovementKind;
  item_id: number | null;
  qty_milli: number;
  box_id: number | null;
  order_id: number | null;
  reverses_id: number | null;
  comment: string | null;
  meta: string | null;
}

export interface MovementListFilter {
  from?: string;
  to?: string;
  itemId?: number;
  boxId?: number;
  userId?: number;
  kind?: MovementKind;
  txnId?: string;
  orderId?: number;
  limit?: number;
  offset?: number;
}

export interface MovementView {
  id: number;
  ts: string;
  txnId: string;
  kind: MovementKind;
  qtyMilli: number;
  itemId: number | null;
  itemCode: string | null;
  itemName: string | null;
  itemUnit: string | null;
  boxId: number | null;
  boxCode: string | null;
  boxLocation: string | null;
  orderId: number | null;
  orderNumber: string | null;
  userId: number | null;
  userLogin: string | null;
  userName: string | null;
  reversesId: number | null;
  reversed: boolean;
  comment: string | null;
  meta: unknown;
}

function mapMovement(row: Record<string, unknown>): MovementView {
  return {
    id: Number(row.id),
    ts: String(row.ts),
    txnId: String(row.txn_id),
    kind: row.kind as MovementKind,
    qtyMilli: Number(row.qty_milli),
    itemId: row.item_id === null ? null : Number(row.item_id),
    itemCode: (row.item_code as string | null) ?? null,
    itemName: (row.item_name as string | null) ?? null,
    itemUnit: (row.item_unit as string | null) ?? null,
    boxId: row.box_id === null ? null : Number(row.box_id),
    boxCode: (row.box_code as string | null) ?? null,
    boxLocation: (row.box_location as string | null) ?? null,
    orderId: row.order_id === null ? null : Number(row.order_id),
    orderNumber: (row.order_number as string | null) ?? null,
    userId: row.user_id === null ? null : Number(row.user_id),
    userLogin: (row.user_login as string | null) ?? null,
    userName: (row.user_name as string | null) ?? null,
    reversesId: row.reverses_id === null ? null : Number(row.reverses_id),
    reversed: Number(row.reversed) === 1,
    comment: (row.comment as string | null) ?? null,
    meta: row.meta ? JSON.parse(String(row.meta)) : null,
  };
}

const MOVEMENT_SELECT = `
  SELECT m.*,
         i.code AS item_code, i.name AS item_name, i.unit AS item_unit,
         b.code AS box_code, b.location AS box_location,
         o.number AS order_number,
         u.login AS user_login, u.full_name AS user_name,
         (SELECT 1 FROM movements r WHERE r.reverses_id = m.id LIMIT 1) AS reversed
    FROM movements m
    LEFT JOIN items i ON i.id = m.item_id
    LEFT JOIN boxes b ON b.id = m.box_id
    LEFT JOIN orders o ON o.id = m.order_id
    LEFT JOIN users u ON u.id = m.user_id
`;

export function listMovements(db: Db, filter: MovementListFilter): { rows: MovementView[]; total: number } {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.from) {
    where.push('m.ts >= ?');
    params.push(filter.from);
  }
  if (filter.to) {
    where.push('m.ts <= ?');
    params.push(filter.to);
  }
  if (filter.itemId) {
    where.push('m.item_id = ?');
    params.push(filter.itemId);
  }
  if (filter.boxId) {
    where.push('m.box_id = ?');
    params.push(filter.boxId);
  }
  if (filter.userId) {
    where.push('m.user_id = ?');
    params.push(filter.userId);
  }
  if (filter.kind) {
    where.push('m.kind = ?');
    params.push(filter.kind);
  }
  if (filter.txnId) {
    where.push('m.txn_id = ?');
    params.push(filter.txnId);
  }
  if (filter.orderId) {
    where.push('m.order_id = ?');
    params.push(filter.orderId);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const limit = Math.min(Math.max(filter.limit ?? 100, 1), 1000);
  const offset = Math.max(filter.offset ?? 0, 0);
  const rows = all<Record<string, unknown>>(
    db,
    `${MOVEMENT_SELECT} ${clause} ORDER BY m.ts DESC, m.id DESC LIMIT ? OFFSET ?`,
    ...params,
    limit,
    offset,
  );
  const total = Number(
    get<{ c: number }>(db, `SELECT COUNT(*) AS c FROM movements m ${clause}`, ...params)?.c ?? 0,
  );
  return { rows: rows.map(mapMovement), total };
}

export function getMovement(db: Db, id: number): MovementView | undefined {
  const row = get<Record<string, unknown>>(db, `${MOVEMENT_SELECT} WHERE m.id = ?`, id);
  return row ? mapMovement(row) : undefined;
}

function parseMeta(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function applyBoxDelta(db: Db, boxId: number, itemId: number, delta: number): void {
  const box = get<{ code: string; status: string }>(db, 'SELECT code, status FROM boxes WHERE id = ?', boxId);
  if (!box) throw notFound('Коробка не найдена');
  if (box.status !== 'active') {
    throw conflict(`Коробка ${box.code} закрыта — операция невозможна`);
  }
  const row = get<{ qty_milli: number }>(
    db,
    'SELECT qty_milli FROM box_items WHERE box_id = ? AND item_id = ?',
    boxId,
    itemId,
  );
  const current = row ? Number(row.qty_milli) : 0;
  const next = current + delta;
  if (next < 0) {
    throw conflict(`В коробке ${box.code} недостаточно деталей для отмены операции`);
  }
  if (next === 0) {
    run(db, 'DELETE FROM box_items WHERE box_id = ? AND item_id = ?', boxId, itemId);
  } else if (row) {
    run(db, 'UPDATE box_items SET qty_milli = ? WHERE box_id = ? AND item_id = ?', next, boxId, itemId);
  } else {
    run(db, 'INSERT INTO box_items (box_id, item_id, qty_milli) VALUES (?, ?, ?)', boxId, itemId, next);
  }
}

function applyProductDelta(db: Db, itemId: number, delta: number): void {
  const item = get<{ code: string; name: string; unit: string; qty_on_hand_milli: number }>(
    db,
    'SELECT code, name, unit, qty_on_hand_milli FROM items WHERE id = ?',
    itemId,
  );
  if (!item) throw notFound('Артикул не найден');
  const next = Number(item.qty_on_hand_milli) + delta;
  if (next < 0) {
    throw conflict(
      `На складе готовой продукции меньше ${formatQty(-delta, item.unit)} ${item.name} — отмена невозможна`,
    );
  }
  run(db, 'UPDATE items SET qty_on_hand_milli = ?, updated_at = ? WHERE id = ?', next, nowIso(), itemId);
}

function adjustOrderAfterReversal(db: Db, orderId: number, qtyMilli: number): void {
  const order = get<{ id: number; status: string; qty_planned_milli: number; qty_done_milli: number }>(
    db,
    'SELECT id, status, qty_planned_milli, qty_done_milli FROM orders WHERE id = ?',
    orderId,
  );
  if (!order) throw notFound('Заказ не найден');
  if (order.status === 'cancelled') throw conflict('Нельзя отменить сборку отменённого заказа');
  const nextDone = Number(order.qty_done_milli) - qtyMilli;
  if (nextDone < 0) throw conflict('Некорректное состояние заказа для отмены');
  const status = nextDone === 0 ? 'reserved' : 'in_progress';
  run(db, 'UPDATE orders SET qty_done_milli = ?, status = ? WHERE id = ?', nextDone, status, orderId);
}

export interface ReverseResult {
  txnId: string;
  reversedMovements: number;
}

/** Сторно: атомарно отменяет все движения одной операции. */
export function reverseTransaction(db: Db, ctx: { userId: number }, txnId: string): ReverseResult {
  return tx(db, () => {
    const rows = all<MovementRow>(
      db,
      'SELECT * FROM movements WHERE txn_id = ? ORDER BY id DESC',
      txnId,
    );
    if (rows.length === 0) throw notFound('Операция не найдена');
    if (rows.some((row) => row.kind === 'reversal')) {
      throw conflict('Нельзя отменить сторно');
    }
    const already = get<{ id: number }>(
      db,
      `SELECT r.id AS id
         FROM movements r
         JOIN movements o ON o.id = r.reverses_id
        WHERE o.txn_id = ?
        LIMIT 1`,
      txnId,
    );
    if (already) throw conflict('Операция уже отменена');

    const reverseTxnId = newTxnId();
    const ts = nowIso();
    for (const movement of rows) {
      const qty = Number(movement.qty_milli);
      switch (movement.kind) {
        case 'receipt':
        case 'assembly_writeoff':
        case 'issue':
          // qty_milli хранится со знаком изменения остатка коробки, поэтому инверсия — минус.
          applyBoxDelta(db, Number(movement.box_id), Number(movement.item_id), -qty);
          break;
        case 'adjustment':
          applyBoxDelta(db, Number(movement.box_id), Number(movement.item_id), -qty);
          break;
        case 'assembly_receipt':
          applyProductDelta(db, Number(movement.item_id), -qty);
          if (movement.order_id !== null) {
            adjustOrderAfterReversal(db, Number(movement.order_id), qty);
          }
          break;
        case 'move': {
          const meta = parseMeta(movement.meta);
          const previous = typeof meta.from === 'string' ? meta.from : null;
          run(db, 'UPDATE boxes SET location = ? WHERE id = ?', previous, Number(movement.box_id));
          break;
        }
        default:
          throw conflict('Этот тип операции нельзя отменить');
      }
      addMovement(
        db,
        { txnId: reverseTxnId, userId: ctx.userId, ts },
        {
          kind: 'reversal',
          itemId: movement.item_id,
          qtyMilli: -qty,
          boxId: movement.box_id,
          orderId: movement.order_id,
          reversesId: Number(movement.id),
          comment: `Отмена операции #${movement.id}`,
          meta: { originalTxn: txnId, originalKind: movement.kind },
        },
      );
    }
    return { txnId: reverseTxnId, reversedMovements: rows.length };
  });
}
