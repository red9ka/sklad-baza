import type { Db } from '../db/index.ts';
import { all, get, nowIso, run, tx } from '../db/index.ts';
import { badRequest, conflict, notFound } from '../errors.ts';
import { randomBoxToken, randomCode } from '../security.ts';
import { formatQty } from '../qty.ts';
import { addMovement, newTxnId } from './journal.ts';

export type BoxStatus = 'active' | 'closed' | 'scrapped';

export interface BoxLineInput {
  itemId: number;
  qtyMilli: number;
}

export interface BoxLine {
  itemId: number;
  code: string;
  name: string;
  unit: string;
  qtyMilli: number;
}

export interface BoxView {
  id: number;
  code: string;
  token: string;
  location: string | null;
  status: BoxStatus;
  note: string | null;
  createdAt: string;
  closedAt: string | null;
  createdByName: string | null;
  lines: BoxLine[];
  lineCount: number;
  totalQtyMilli: number;
}

export interface OpContext {
  userId: number;
  ip?: string | null;
}

interface ItemForBox {
  id: number;
  code: string;
  name: string;
  unit: string;
  kind: string;
  is_archived: number;
}

function loadItem(db: Db, itemId: number): ItemForBox {
  const item = get<ItemForBox>(
    db,
    'SELECT id, code, name, unit, kind, is_archived FROM items WHERE id = ?',
    itemId,
  );
  if (!item) throw notFound(`Артикул #${itemId} не найден`);
  if (item.kind !== 'part') throw badRequest(`«${item.name}» — изделие, а не деталь`);
  if (Number(item.is_archived) === 1) throw badRequest(`Артикул ${item.code} в архиве`);
  return item;
}

export function normalizeLines(
  db: Db,
  lines: BoxLineInput[],
  options: { allowZero: boolean },
): Map<number, number> {
  const merged = new Map<number, number>();
  for (const line of lines) {
    const itemId = Number(line.itemId);
    const qty = Number(line.qtyMilli);
    if (!Number.isSafeInteger(qty)) throw badRequest('Некорректное количество');
    if (qty < 0) throw badRequest('Количество не может быть отрицательным');
    if (qty === 0 && !options.allowZero) continue;
    loadItem(db, itemId);
    merged.set(itemId, (merged.get(itemId) ?? 0) + qty);
  }
  return merged;
}

function boxRow(db: Db, boxId: number): { id: number; code: string; status: BoxStatus; location: string | null } {
  const box = get<{ id: number; code: string; status: BoxStatus; location: string | null }>(
    db,
    'SELECT id, code, status, location FROM boxes WHERE id = ?',
    boxId,
  );
  if (!box) throw notFound('Коробка не найдена');
  return box;
}

function assertActive(box: { code: string; status: BoxStatus }): void {
  if (box.status !== 'active') throw conflict(`Коробка ${box.code} закрыта`);
}

function currentQty(db: Db, boxId: number, itemId: number): number {
  const row = get<{ qty_milli: number }>(
    db,
    'SELECT qty_milli FROM box_items WHERE box_id = ? AND item_id = ?',
    boxId,
    itemId,
  );
  return row ? Number(row.qty_milli) : 0;
}

function setQty(db: Db, boxId: number, itemId: number, qty: number): void {
  if (qty < 0) throw conflict('Остаток в коробке не может быть отрицательным');
  if (qty === 0) {
    run(db, 'DELETE FROM box_items WHERE box_id = ? AND item_id = ?', boxId, itemId);
  } else if (get(db, 'SELECT 1 AS x FROM box_items WHERE box_id = ? AND item_id = ?', boxId, itemId)) {
    run(db, 'UPDATE box_items SET qty_milli = ? WHERE box_id = ? AND item_id = ?', qty, boxId, itemId);
  } else {
    run(db, 'INSERT INTO box_items (box_id, item_id, qty_milli) VALUES (?, ?, ?)', boxId, itemId, qty);
  }
}

function applyDelta(db: Db, boxId: number, itemId: number, delta: number): void {
  if (delta === 0) return;
  setQty(db, boxId, itemId, currentQty(db, boxId, itemId) + delta);
}

function generateBoxCode(db: Db, id: number): string {
  return `BX-${String(id).padStart(5, '0')}`;
}

export interface CreateBoxInput {
  code?: string;
  location?: string | null;
  note?: string | null;
  lines?: BoxLineInput[];
}

export function createBox(db: Db, ctx: OpContext, input: CreateBoxInput): BoxView {
  const code = (input.code ?? '').trim();
  if (code.length > 40) throw badRequest('Код коробки длиннее 40 символов');
  if (code && !/^[A-Za-zА-Яа-я0-9._-]+$/.test(code)) {
    throw badRequest('Код коробки: допустимы буквы, цифры, точка, дефис и подчёркивание');
  }
  const location = input.location?.trim() || null;
  const note = input.note?.trim() || null;
  const lines = input.lines ?? [];

  const boxId = tx(db, () => {
    if (code) {
      const exists = get(db, 'SELECT 1 AS x FROM boxes WHERE code = ?', code);
      if (exists) throw conflict(`Коробка с кодом ${code} уже существует`);
    }
    let token = randomBoxToken();
    while (get(db, 'SELECT 1 AS x FROM boxes WHERE token = ?', token)) {
      token = randomBoxToken();
    }
    const inserted = run(
      db,
      `INSERT INTO boxes (code, token, location, note, status, created_by, created_at)
       VALUES (?, ?, ?, ?, 'active', ?, ?)`,
      code || `pending-${randomCode(8)}`,
      token,
      location,
      note,
      ctx.userId,
      nowIso(),
    );
    const id = inserted.lastInsertRowid;
    if (!code) {
      run(db, 'UPDATE boxes SET code = ? WHERE id = ?', generateBoxCode(db, id), id);
    }
    if (lines.length > 0) {
      boxReceipt(db, ctx, id, lines);
    }
    return id;
  });
  return getBoxById(db, boxId);
}

export function boxReceipt(db: Db, ctx: OpContext, boxId: number, lines: BoxLineInput[]): void {
  const merged = normalizeLines(db, lines, { allowZero: false });
  tx(db, () => {
    const box = boxRow(db, boxId);
    assertActive(box);
    const txnId = newTxnId();
    for (const [itemId, qty] of merged) {
      applyDelta(db, boxId, itemId, qty);
      addMovement(db, { txnId, userId: ctx.userId }, { kind: 'receipt', itemId, qtyMilli: qty, boxId });
    }
  });
}

export function boxIssue(db: Db, ctx: OpContext, boxId: number, lines: BoxLineInput[], comment?: string): void {
  const merged = normalizeLines(db, lines, { allowZero: false });
  if (merged.size === 0) throw badRequest('Укажите хотя бы одну позицию');
  tx(db, () => {
    const box = boxRow(db, boxId);
    assertActive(box);
    for (const [itemId, qty] of merged) {
      const available = currentQty(db, boxId, itemId);
      const item = loadItem(db, itemId);
      if (available < qty) {
        throw conflict(
          `В коробке ${box.code} только ${formatQty(available, item.unit)} ${item.unit} «${item.code}»`,
        );
      }
    }
    const txnId = newTxnId();
    for (const [itemId, qty] of merged) {
      applyDelta(db, boxId, itemId, -qty);
      addMovement(
        db,
        { txnId, userId: ctx.userId },
        { kind: 'issue', itemId, qtyMilli: -qty, boxId, comment: comment ?? null },
      );
    }
  });
}

export function boxMove(db: Db, ctx: OpContext, boxId: number, location: string | null): void {
  const next = (location ?? '').trim() || null;
  tx(db, () => {
    const box = boxRow(db, boxId);
    if (box.location === next) throw badRequest('Новое место совпадает с текущим');
    const txnId = newTxnId();
    run(db, 'UPDATE boxes SET location = ? WHERE id = ?', next, boxId);
    addMovement(
      db,
      { txnId, userId: ctx.userId },
      { kind: 'move', boxId, meta: { from: box.location, to: next } },
    );
  });
}

/** Инвентаризация: переданные количества считаются фактическими, отсутствующие — нулём. */
export function boxInventory(db: Db, ctx: OpContext, boxId: number, lines: BoxLineInput[]): void {
  const counted = normalizeLines(db, lines, { allowZero: true });
  tx(db, () => {
    const box = boxRow(db, boxId);
    assertActive(box);
    const txnId = newTxnId();
    const current = new Map<number, number>();
    for (const row of all<{ item_id: number; qty_milli: number }>(
      db,
      'SELECT item_id, qty_milli FROM box_items WHERE box_id = ?',
      boxId,
    )) {
      current.set(Number(row.item_id), Number(row.qty_milli));
    }
    const ids = new Set<number>([...current.keys(), ...counted.keys()]);
    for (const itemId of ids) {
      const before = current.get(itemId) ?? 0;
      const after = counted.get(itemId) ?? 0;
      const delta = after - before;
      if (delta === 0) continue;
      setQty(db, boxId, itemId, after);
      addMovement(
        db,
        { txnId, userId: ctx.userId },
        { kind: 'adjustment', itemId, qtyMilli: delta, boxId, comment: 'Инвентаризация' },
      );
    }
  });
}

export function closeBox(db: Db, ctx: OpContext, boxId: number): void {
  tx(db, () => {
    const box = boxRow(db, boxId);
    if (box.status === 'closed') throw conflict('Коробка уже закрыта');
    if (box.status === 'scrapped') throw conflict('Коробка списана');
    const remaining = Number(
      get<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM box_items WHERE box_id = ?', boxId)?.c ?? 0,
    );
    if (remaining > 0) throw conflict('Нельзя закрыть непустую коробку — сначала спишите содержимое');
    run(db, 'UPDATE boxes SET status = ?, closed_at = ? WHERE id = ?', 'closed', nowIso(), boxId);
  });
}

export function reopenBox(db: Db, ctx: OpContext, boxId: number): void {
  tx(db, () => {
    const box = boxRow(db, boxId);
    if (box.status !== 'closed') throw conflict('Открыть можно только закрытую коробку');
    run(db, 'UPDATE boxes SET status = ?, closed_at = NULL WHERE id = ?', 'active', boxId);
  });
}

export function boxLines(db: Db, boxId: number): BoxLine[] {
  return all<{ item_id: number; code: string; name: string; unit: string; qty_milli: number }>(
    db,
    `SELECT bi.item_id, i.code, i.name, i.unit, bi.qty_milli
       FROM box_items bi
       JOIN items i ON i.id = bi.item_id
      WHERE bi.box_id = ?
      ORDER BY i.name`,
    boxId,
  ).map((row) => ({
    itemId: Number(row.item_id),
    code: row.code,
    name: row.name,
    unit: row.unit,
    qtyMilli: Number(row.qty_milli),
  }));
}

interface BoxBaseRow {
  id: number;
  code: string;
  token: string;
  location: string | null;
  status: BoxStatus;
  note: string | null;
  created_at: string;
  closed_at: string | null;
  created_by_name: string | null;
}

const BOX_SELECT = `
  SELECT b.id, b.code, b.token, b.location, b.status, b.note, b.created_at, b.closed_at,
         u.full_name AS created_by_name
    FROM boxes b
    LEFT JOIN users u ON u.id = b.created_by
`;

function toBoxView(db: Db, row: BoxBaseRow): BoxView {
  const lines = boxLines(db, Number(row.id));
  return {
    id: Number(row.id),
    code: row.code,
    token: row.token,
    location: row.location,
    status: row.status,
    note: row.note,
    createdAt: row.created_at,
    closedAt: row.closed_at,
    createdByName: row.created_by_name,
    lines,
    lineCount: lines.length,
    totalQtyMilli: lines.reduce((sum, line) => sum + line.qtyMilli, 0),
  };
}

export function getBoxById(db: Db, boxId: number): BoxView {
  const row = get<BoxBaseRow>(db, `${BOX_SELECT} WHERE b.id = ?`, boxId);
  if (!row) throw notFound('Коробка не найдена');
  return toBoxView(db, row);
}

export function getBoxByToken(db: Db, token: string): BoxView {
  const row = get<BoxBaseRow>(db, `${BOX_SELECT} WHERE b.token = ?`, token);
  if (!row) throw notFound('Коробка не найдена');
  return toBoxView(db, row);
}

export function findBoxByCode(db: Db, code: string): BoxView | undefined {
  const row = get<BoxBaseRow>(db, `${BOX_SELECT} WHERE b.code = ?`, code);
  return row ? toBoxView(db, row) : undefined;
}

export interface BoxListItem {
  id: number;
  code: string;
  token: string;
  location: string | null;
  status: BoxStatus;
  lineCount: number;
  totalQtyMilli: number;
  createdAt: string;
}

export function listLocations(db: Db): string[] {
  return all<{ location: string }>(
    db,
    `SELECT DISTINCT location
       FROM boxes
      WHERE location IS NOT NULL AND TRIM(location) <> ''
      ORDER BY location`,
  ).map((row) => row.location);
}

export function listBoxes(
  db: Db,
  filter: { search?: string; status?: BoxStatus; limit?: number; offset?: number },
): { rows: BoxListItem[]; total: number } {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.status) {
    where.push('b.status = ?');
    params.push(filter.status);
  }
  if (filter.search) {
    where.push('(b.code LIKE ? OR b.location LIKE ? OR b.token = ?)');
    const like = `%${filter.search.trim()}%`;
    params.push(like, like, filter.search.trim());
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const limit = Math.min(Math.max(filter.limit ?? 50, 1), 500);
  const offset = Math.max(filter.offset ?? 0, 0);
  const rows = all<{
    id: number;
    code: string;
    token: string;
    location: string | null;
    status: BoxStatus;
    created_at: string;
    line_count: number;
    total_qty: number;
  }>(
    db,
    `SELECT b.id, b.code, b.token, b.location, b.status, b.created_at,
            (SELECT COUNT(*) FROM box_items bi WHERE bi.box_id = b.id) AS line_count,
            (SELECT COALESCE(SUM(bi.qty_milli), 0) FROM box_items bi WHERE bi.box_id = b.id) AS total_qty
       FROM boxes b
       ${clause}
      ORDER BY b.created_at DESC, b.id DESC
      LIMIT ? OFFSET ?`,
    ...params,
    limit,
    offset,
  );
  const total = Number(
    get<{ c: number }>(db, `SELECT COUNT(*) AS c FROM boxes b ${clause}`, ...params)?.c ?? 0,
  );
  return {
    rows: rows.map((row) => ({
      id: Number(row.id),
      code: row.code,
      token: row.token,
      location: row.location,
      status: row.status,
      lineCount: Number(row.line_count),
      totalQtyMilli: Number(row.total_qty),
      createdAt: row.created_at,
    })),
    total,
  };
}
