import type { Db } from '../db/index.ts';
import { all } from '../db/index.ts';

export interface StockRow {
  itemId: number;
  onHand: number;
  reserved: number;
  available: number;
}

/** Остаток деталей = сумма по активным коробкам (в тысячных долях). */
export function boxStockMap(db: Db): Map<number, number> {
  const rows = all<{ item_id: number; qty: number }>(
    db,
    `SELECT bi.item_id AS item_id, SUM(bi.qty_milli) AS qty
       FROM box_items bi
       JOIN boxes b ON b.id = bi.box_id
      WHERE b.status = 'active'
      GROUP BY bi.item_id`,
  );
  const map = new Map<number, number>();
  for (const row of rows) map.set(Number(row.item_id), Number(row.qty));
  return map;
}

/** Резерв = невыполненная потребность открытых заказов. */
export function reservedMap(db: Db, excludeOrderId?: number): Map<number, number> {
  const params: unknown[] = [];
  let extra = '';
  if (excludeOrderId !== undefined) {
    extra = 'AND o.id <> ?';
    params.push(excludeOrderId);
  }
  const rows = all<{ item_id: number; remaining: number; per: number }>(
    db,
    `SELECT bl.component_item_id AS item_id,
            o.qty_planned_milli - o.qty_done_milli AS remaining,
            bl.qty_per_unit_milli AS per
       FROM orders o
       JOIN bom_lines bl ON bl.product_item_id = o.product_item_id
      WHERE o.status IN ('reserved', 'in_progress') ${extra}`,
    ...params,
  );
  const map = new Map<number, number>();
  for (const row of rows) {
    const itemId = Number(row.item_id);
    const reserve = Math.round((Number(row.remaining) * Number(row.per)) / 1000);
    map.set(itemId, (map.get(itemId) ?? 0) + reserve);
  }
  return map;
}

export function stockFor(db: Db, itemIds?: number[], excludeOrderId?: number): Map<number, StockRow> {
  const onHand = boxStockMap(db);
  const reserved = reservedMap(db, excludeOrderId);
  const products = all<{ id: number; qty_on_hand_milli: number }>(
    db,
    'SELECT id, qty_on_hand_milli FROM items WHERE kind = ?',
    'product',
  );
  for (const product of products) {
    if (!onHand.has(Number(product.id))) onHand.set(Number(product.id), 0);
    if (Number(product.qty_on_hand_milli) > 0) {
      onHand.set(Number(product.id), (onHand.get(Number(product.id)) ?? 0) + Number(product.qty_on_hand_milli));
    }
  }
  const ids = itemIds ?? Array.from(new Set([...onHand.keys(), ...reserved.keys()]));
  const result = new Map<number, StockRow>();
  for (const id of ids) {
    const hand = onHand.get(id) ?? 0;
    const res = reserved.get(id) ?? 0;
    result.set(id, { itemId: id, onHand: hand, reserved: res, available: hand - res });
  }
  return result;
}

export function stockForItem(db: Db, itemId: number, excludeOrderId?: number): StockRow {
  return stockFor(db, [itemId], excludeOrderId).get(itemId) ?? {
    itemId,
    onHand: 0,
    reserved: 0,
    available: 0,
  };
}
