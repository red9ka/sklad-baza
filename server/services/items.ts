import type { Db } from '../db/index.ts';
import { all, get, nowIso, run, tx } from '../db/index.ts';
import { badRequest, conflict, notFound } from '../errors.ts';
import { parseMoneyCents, parseQty } from '../qty.ts';
import { stockFor } from './stock.ts';

export const UNITS = ['шт', 'компл', 'упак', 'кг', 'г', 'т', 'м', 'см', 'мм', 'л', 'мл'] as const;
export type Unit = (typeof UNITS)[number];

export type ItemKind = 'part' | 'product';

export interface ItemBase {
  id: number;
  code: string;
  name: string;
  unit: string;
  category: string | null;
  minQtyMilli: number;
  priceCents: number;
  kind: ItemKind;
  qtyOnHandMilli: number;
  isArchived: boolean;
}

export interface ItemStockView {
  onHandMilli: number;
  reservedMilli: number;
  availableMilli: number;
}

export interface ItemView extends ItemBase {
  stock: ItemStockView;
  boxCount: number;
}

export interface ItemDetail extends ItemView {
  boxes: { id: number; code: string; location: string | null; qtyMilli: number; status: string }[];
  bom: BomLineView[];
  usedIn: { productId: number; code: string; name: string }[];
}

export interface BomLineView {
  componentItemId: number;
  code: string;
  name: string;
  unit: string;
  qtyPerUnitMilli: number;
}

interface ItemRow {
  id: number;
  code: string;
  name: string;
  unit: string;
  category: string | null;
  min_qty_milli: number;
  price_cents: number;
  kind: ItemKind;
  qty_on_hand_milli: number;
  is_archived: number;
}

function toBase(row: ItemRow): ItemBase {
  return {
    id: Number(row.id),
    code: row.code,
    name: row.name,
    unit: row.unit,
    category: row.category,
    minQtyMilli: Number(row.min_qty_milli),
    priceCents: Number(row.price_cents),
    kind: row.kind,
    qtyOnHandMilli: Number(row.qty_on_hand_milli),
    isArchived: Number(row.is_archived) === 1,
  };
}

export function validateUnit(unit: unknown): string {
  const value = String(unit ?? '').trim();
  if (!(UNITS as readonly string[]).includes(value)) {
    throw badRequest(`Единица измерения: допустимо ${UNITS.join(', ')}`);
  }
  return value;
}

export function validateItemCode(code: unknown): string {
  const value = String(code ?? '').trim();
  if (!value) throw badRequest('Укажите артикул');
  if (value.length > 50) throw badRequest('Артикул длиннее 50 символов');
  if (!/^[A-Za-zА-Яа-яЁё0-9._/-]+$/.test(value)) {
    throw badRequest('Артикул: допустимы буквы, цифры, точка, дефис, слэш и подчёркивание');
  }
  return value;
}

export function validateName(name: unknown): string {
  const value = String(name ?? '').trim();
  if (!value) throw badRequest('Укажите наименование');
  if (value.length > 200) throw badRequest('Наименование длиннее 200 символов');
  return value;
}

export function validateKind(kind: unknown): ItemKind {
  const value = String(kind ?? 'part');
  if (value !== 'part' && value !== 'product') throw badRequest('Тип артикула: part или product');
  return value;
}

export function listItems(
  db: Db,
  filter: {
    search?: string;
    kind?: ItemKind;
    category?: string;
    includeArchived?: boolean;
    hasBom?: boolean;
  },
): ItemView[] {
  const where: string[] = [];
  const params: unknown[] = [];
  if (!filter.includeArchived) where.push('is_archived = 0');
  if (filter.hasBom) {
    where.push('EXISTS (SELECT 1 FROM bom_lines bl WHERE bl.product_item_id = items.id)');
  }
  if (filter.kind) {
    where.push('kind = ?');
    params.push(filter.kind);
  }
  if (filter.category) {
    where.push('category = ?');
    params.push(filter.category);
  }
  if (filter.search) {
    where.push('(code LIKE ? OR name LIKE ? OR category LIKE ?)');
    const like = `%${filter.search.trim()}%`;
    params.push(like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = all<ItemRow>(db, `SELECT * FROM items ${clause} ORDER BY name, code`, ...params);
  const stock = stockFor(db, rows.map((row) => Number(row.id)));
  const boxCounts = new Map<number, number>();
  for (const row of all<{ item_id: number; c: number }>(
    db,
    `SELECT bi.item_id, COUNT(DISTINCT bi.box_id) AS c
       FROM box_items bi
       JOIN boxes b ON b.id = bi.box_id
      WHERE b.status = 'active'
      GROUP BY bi.item_id`,
  )) {
    boxCounts.set(Number(row.item_id), Number(row.c));
  }
  return rows.map((row) => {
    const base = toBase(row);
    const current = stock.get(base.id);
    return {
      ...base,
      stock: {
        onHandMilli: base.kind === 'product' ? base.qtyOnHandMilli : (current?.onHand ?? 0),
        reservedMilli: current?.reserved ?? 0,
        availableMilli: current?.available ?? 0,
      },
      boxCount: boxCounts.get(base.id) ?? 0,
    };
  });
}

export function getItemRow(db: Db, itemId: number): ItemBase {
  const row = get<ItemRow>(db, 'SELECT * FROM items WHERE id = ?', itemId);
  if (!row) throw notFound('Артикул не найден');
  return toBase(row);
}

export function getItemDetail(db: Db, itemId: number): ItemDetail {
  const base = getItemRow(db, itemId);
  const stock = stockFor(db, [itemId]).get(itemId);
  const boxes = all<{ id: number; code: string; location: string | null; qty_milli: number; status: string }>(
    db,
    `SELECT b.id, b.code, b.location, bi.qty_milli, b.status
       FROM box_items bi
       JOIN boxes b ON b.id = bi.box_id
      WHERE bi.item_id = ?
      ORDER BY b.code`,
    itemId,
  ).map((row) => ({
    id: Number(row.id),
    code: row.code,
    location: row.location,
    qtyMilli: Number(row.qty_milli),
    status: row.status,
  }));
  const bom = base.kind === 'product' ? getBom(db, itemId) : [];
  const usedIn =
    base.kind === 'part'
      ? all<{ product_id: number; code: string; name: string }>(
          db,
          `SELECT bl.product_item_id AS product_id, i.code, i.name
             FROM bom_lines bl
             JOIN items i ON i.id = bl.product_item_id
            WHERE bl.component_item_id = ?
            ORDER BY i.name`,
          itemId,
        ).map((row) => ({ productId: Number(row.product_id), code: row.code, name: row.name }))
      : [];
  return {
    ...base,
    stock: {
      onHandMilli: base.kind === 'product' ? base.qtyOnHandMilli : (stock?.onHand ?? 0),
      reservedMilli: stock?.reserved ?? 0,
      availableMilli: stock?.available ?? 0,
    },
    boxCount: boxes.length,
    boxes,
    bom,
    usedIn,
  };
}

export interface ItemInput {
  code?: unknown;
  name?: unknown;
  unit?: unknown;
  category?: unknown;
  minQty?: unknown;
  price?: unknown;
  kind?: unknown;
}

export function createItem(db: Db, input: ItemInput): number {
  const code = validateItemCode(input.code);
  const name = validateName(input.name);
  const unit = validateUnit(input.unit ?? 'шт');
  const category = String(input.category ?? '').trim() || null;
  const minQtyMilli = parseQty(input.minQty ?? 0, 'Мин. остаток');
  const priceCents = parseMoneyCents(input.price ?? 0);
  const kind = validateKind(input.kind ?? 'part');
  if (get(db, 'SELECT 1 AS x FROM items WHERE code = ?', code)) {
    throw conflict(`Артикул ${code} уже существует`);
  }
  return run(
    db,
    `INSERT INTO items (code, name, unit, category, min_qty_milli, price_cents, kind, qty_on_hand_milli, is_archived, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
    code,
    name,
    unit,
    category,
    minQtyMilli,
    priceCents,
    kind,
    nowIso(),
    nowIso(),
  ).lastInsertRowid;
}

export function updateItem(db: Db, itemId: number, input: ItemInput): void {
  const current = getItemRow(db, itemId);
  if (input.kind !== undefined && validateKind(input.kind) !== current.kind) {
    throw badRequest('Тип артикула изменить нельзя');
  }
  const code = input.code === undefined ? current.code : validateItemCode(input.code);
  if (code !== current.code && get(db, 'SELECT 1 AS x FROM items WHERE code = ? AND id <> ?', code, itemId)) {
    throw conflict(`Артикул ${code} уже существует`);
  }
  const name = input.name === undefined ? current.name : validateName(input.name);
  const unit = input.unit === undefined ? current.unit : validateUnit(input.unit);
  const category =
    input.category === undefined ? current.category : String(input.category ?? '').trim() || null;
  const minQtyMilli =
    input.minQty === undefined ? current.minQtyMilli : parseQty(input.minQty, 'Мин. остаток');
  const priceCents = input.price === undefined ? current.priceCents : parseMoneyCents(input.price);
  run(
    db,
    `UPDATE items SET code = ?, name = ?, unit = ?, category = ?, min_qty_milli = ?, price_cents = ?, updated_at = ?
      WHERE id = ?`,
    code,
    name,
    unit,
    category,
    minQtyMilli,
    priceCents,
    nowIso(),
    itemId,
  );
}

export function archiveItem(db: Db, itemId: number): void {
  const item = getItemRow(db, itemId);
  const stock = stockFor(db, [itemId]).get(itemId);
  const balance = item.kind === 'product' ? item.qtyOnHandMilli : (stock?.onHand ?? 0);
  if (balance > 0) throw conflict('Нельзя архивировать артикул с ненулевым остатком');
  if (item.kind === 'product') {
    const open = get(
      db,
      "SELECT 1 AS x FROM orders WHERE product_item_id = ? AND status IN ('reserved','in_progress')",
      itemId,
    );
    if (open) throw conflict('Нельзя архивировать изделие с открытыми заказами');
  } else {
    const used = get(db, 'SELECT 1 AS x FROM bom_lines WHERE component_item_id = ? LIMIT 1', itemId);
    if (used) throw conflict('Деталь используется в спецификациях — сначала измените BOM');
  }
  run(db, 'UPDATE items SET is_archived = 1, updated_at = ? WHERE id = ?', nowIso(), itemId);
}

export function restoreItem(db: Db, itemId: number): void {
  run(db, 'UPDATE items SET is_archived = 0, updated_at = ? WHERE id = ?', nowIso(), itemId);
}

/** Удаление допустимо только для артикула без следов в учёте: история важнее. */
export function deleteItem(db: Db, itemId: number): { code: string; name: string } {
  const item = getItemRow(db, itemId);
  const code = String(item.code);
  const name = String(item.name);

  if (get(db, 'SELECT 1 AS x FROM movements WHERE item_id = ? LIMIT 1', itemId)) {
    throw conflict('По артикулу есть движения в журнале — удалить нельзя, используйте архив');
  }
  if (get(db, 'SELECT 1 AS x FROM box_items WHERE item_id = ? LIMIT 1', itemId)) {
    throw conflict('Артикул лежит в коробке — сначала уберите его из коробок');
  }
  if (get(db, 'SELECT 1 AS x FROM bom_lines WHERE component_item_id = ? LIMIT 1', itemId)) {
    throw conflict('Деталь входит в спецификации — сначала измените BOM');
  }
  if (get(db, 'SELECT 1 AS x FROM bom_lines WHERE product_item_id = ? LIMIT 1', itemId)) {
    throw conflict('У изделия задана спецификация — сначала очистите BOM');
  }
  if (get(db, 'SELECT 1 AS x FROM orders WHERE product_item_id = ? LIMIT 1', itemId)) {
    throw conflict('По изделию есть заказы — удалить нельзя, используйте архив');
  }

  run(db, 'DELETE FROM items WHERE id = ?', itemId);
  return { code, name };
}

export function getBom(db: Db, productItemId: number): BomLineView[] {
  return all<{
    component_item_id: number;
    code: string;
    name: string;
    unit: string;
    qty_per_unit_milli: number;
  }>(
    db,
    `SELECT bl.component_item_id, i.code, i.name, i.unit, bl.qty_per_unit_milli
       FROM bom_lines bl
       JOIN items i ON i.id = bl.component_item_id
      WHERE bl.product_item_id = ?
      ORDER BY i.name`,
    productItemId,
  ).map((row) => ({
    componentItemId: Number(row.component_item_id),
    code: row.code,
    name: row.name,
    unit: row.unit,
    qtyPerUnitMilli: Number(row.qty_per_unit_milli),
  }));
}

export interface BomInputLine {
  componentItemId: number;
  qtyPerUnitMilli: number;
}

export function setBom(db: Db, productItemId: number, lines: BomInputLine[]): void {
  const product = getItemRow(db, productItemId);
  if (product.kind !== 'product') throw badRequest('Спецификация задаётся только для изделия');
  const merged = new Map<number, number>();
  for (const line of lines) {
    const componentId = Number(line.componentItemId);
    if (componentId === productItemId) throw badRequest('Изделие не может содержать само себя');
    const component = getItemRow(db, componentId);
    if (component.kind !== 'part') throw badRequest('Комплектующее должно быть деталью');
    if (Number(line.qtyPerUnitMilli) <= 0) throw badRequest('Норма расхода должна быть больше нуля');
    merged.set(componentId, (merged.get(componentId) ?? 0) + Number(line.qtyPerUnitMilli));
  }
  tx(db, () => {
    run(db, 'DELETE FROM bom_lines WHERE product_item_id = ?', productItemId);
    for (const [componentId, qty] of merged) {
      run(
        db,
        'INSERT INTO bom_lines (product_item_id, component_item_id, qty_per_unit_milli) VALUES (?, ?, ?)',
        productItemId,
        componentId,
        qty,
      );
    }
    run(db, 'UPDATE items SET updated_at = ? WHERE id = ?', nowIso(), productItemId);
  });
}

export function categoryList(db: Db): string[] {
  return all<{ category: string }>(
    db,
    "SELECT DISTINCT category FROM items WHERE category IS NOT NULL AND category <> '' ORDER BY category",
  ).map((row) => row.category);
}
