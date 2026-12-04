import { createRequire } from 'node:module';
import type { Workbook, Worksheet } from 'exceljs';
import type { Db } from '../db/index.ts';
import { all, get, nowIso, run, tx } from '../db/index.ts';
import { badRequest, unprocessable } from '../errors.ts';
import { formatQty, milliToNumber, parseMoneyCents, parseQty } from '../qty.ts';
import { boxReceipt, createBox, type BoxLineInput } from './boxes.ts';
import { getBom, validateItemCode, validateName, validateUnit } from './items.ts';
import { listMovements, type MovementListFilter } from './journal.ts';
import type { BoxesReportRow, StockReportRow } from './reports.ts';
import type { OrderView } from './orders.ts';

const require = createRequire(import.meta.url);
const ExcelJS = require('exceljs') as { Workbook: new () => Workbook };

export function newWorkbook(): Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sklad.Baza — складской учёт';
  wb.created = new Date();
  return wb;
}

function finishSheet(sheet: Worksheet, widths: number[]): void {
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  widths.forEach((width, index) => {
    const column = sheet.getColumn(index + 1);
    column.width = width;
  });
}

async function workbookToBuffer(wb: Workbook): Promise<Buffer> {
  const raw = await wb.xlsx.writeBuffer();
  return Buffer.from(raw as unknown as ArrayBuffer);
}

function isoToDateText(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export async function stockWorkbook(rows: StockReportRow[]): Promise<Buffer> {
  const wb = newWorkbook();
  const sheet = wb.addWorksheet('Остатки');
  sheet.columns = [
    { header: 'Артикул', key: 'code', width: 18 },
    { header: 'Наименование', key: 'name', width: 36 },
    { header: 'Категория', key: 'category', width: 18 },
    { header: 'Ед.', key: 'unit', width: 8 },
    { header: 'Остаток', key: 'onHand', width: 12 },
    { header: 'Резерв', key: 'reserved', width: 12 },
    { header: 'Доступно', key: 'available', width: 12 },
    { header: 'Мин. остаток', key: 'min', width: 14 },
    { header: 'Дефицит', key: 'deficit', width: 10 },
    { header: 'Цена, ₽', key: 'price', width: 12 },
    { header: 'Стоимость, ₽', key: 'value', width: 14 },
  ];
  for (const row of rows) {
    sheet.addRow({
      code: row.code,
      name: row.name,
      category: row.category ?? '',
      unit: row.unit,
      onHand: milliToNumber(row.onHandMilli),
      reserved: milliToNumber(row.reservedMilli),
      available: milliToNumber(row.availableMilli),
      min: milliToNumber(row.minQtyMilli),
      deficit: row.deficit ? 'да' : '',
      price: milliToNumber(row.priceCents),
      value: milliToNumber(row.valueCents),
    });
  }
  finishSheet(sheet, [18, 36, 18, 8, 12, 12, 12, 14, 10, 12, 14]);
  return workbookToBuffer(wb);
}

export async function boxesWorkbook(rows: BoxesReportRow[]): Promise<Buffer> {
  const wb = newWorkbook();
  const sheet = wb.addWorksheet('Коробки');
  sheet.columns = [
    { header: 'Код коробки', key: 'code', width: 18 },
    { header: 'Место', key: 'location', width: 28 },
    { header: 'Статус', key: 'status', width: 12 },
    { header: 'Позиций', key: 'lineCount', width: 10 },
    { header: 'Всего, ед.', key: 'total', width: 12 },
    { header: 'Содержимое', key: 'contents', width: 60 },
    { header: 'Создана', key: 'createdAt', width: 18 },
  ];
  const statusText: Record<string, string> = { active: 'активна', closed: 'закрыта', scrapped: 'списана' };
  for (const row of rows) {
    sheet.addRow({
      code: row.code,
      location: row.location ?? '',
      status: statusText[row.status] ?? row.status,
      lineCount: row.lineCount,
      total: milliToNumber(row.totalQtyMilli),
      contents: row.contents,
      createdAt: isoToDateText(row.createdAt),
    });
  }
  finishSheet(sheet, [18, 28, 12, 10, 12, 60, 18]);
  return workbookToBuffer(wb);
}

export async function movementsWorkbook(db: Db, filter: MovementListFilter): Promise<Buffer> {
  const { rows } = listMovements(db, { ...filter, limit: 1000 });
  const wb = newWorkbook();
  const sheet = wb.addWorksheet('Журнал');
  sheet.columns = [
    { header: 'Дата', key: 'ts', width: 18 },
    { header: 'Операция', key: 'kind', width: 18 },
    { header: 'Артикул', key: 'item', width: 18 },
    { header: 'Наименование', key: 'name', width: 32 },
    { header: 'Количество', key: 'qty', width: 12 },
    { header: 'Ед.', key: 'unit', width: 8 },
    { header: 'Коробка', key: 'box', width: 16 },
    { header: 'Заказ', key: 'order', width: 12 },
    { header: 'Пользователь', key: 'user', width: 22 },
    { header: 'Комментарий', key: 'comment', width: 30 },
    { header: 'Отменено', key: 'reversed', width: 10 },
  ];
  const kindText: Record<string, string> = {
    receipt: 'Приход',
    issue: 'Расход',
    move: 'Перемещение',
    assembly_writeoff: 'Списание (сборка)',
    assembly_receipt: 'Выпуск изделия',
    adjustment: 'Корректировка',
    reversal: 'Сторно',
  };
  for (const row of rows) {
    sheet.addRow({
      ts: isoToDateText(row.ts),
      kind: kindText[row.kind] ?? row.kind,
      item: row.itemCode ?? '',
      name: row.itemName ?? '',
      qty: milliToNumber(row.qtyMilli),
      unit: row.itemUnit ?? '',
      box: row.boxCode ?? '',
      order: row.orderNumber ?? '',
      user: row.userName ?? row.userLogin ?? '',
      comment: row.comment ?? '',
      reversed: row.reversed ? 'да' : '',
    });
  }
  finishSheet(sheet, [18, 18, 18, 32, 12, 8, 16, 12, 22, 30, 10]);
  return workbookToBuffer(wb);
}

export async function assemblyWorkbook(orders: OrderView[]): Promise<Buffer> {
  const wb = newWorkbook();
  const sheet = wb.addWorksheet('Сборка');
  sheet.columns = [
    { header: 'Заказ', key: 'number', width: 12 },
    { header: 'Изделие', key: 'product', width: 36 },
    { header: 'Статус', key: 'status', width: 14 },
    { header: 'План', key: 'planned', width: 10 },
    { header: 'Выпущено', key: 'done', width: 10 },
    { header: 'Осталось', key: 'remaining', width: 10 },
    { header: 'Срок', key: 'due', width: 12 },
    { header: 'Создан', key: 'created', width: 18 },
    { header: 'Нехватка', key: 'shortages', width: 40 },
  ];
  for (const order of orders) {
    sheet.addRow({
      number: order.number,
      product: `${order.productCode} ${order.productName}`,
      status: order.status,
      planned: milliToNumber(order.qtyPlannedMilli),
      done: milliToNumber(order.qtyDoneMilli),
      remaining: milliToNumber(order.remainingMilli),
      due: order.dueDate ?? '',
      created: isoToDateText(order.createdAt),
      shortages: order.needs
        .filter((need) => need.shortageMilli > 0)
        .map((need) => `${need.code}: ${formatQty(need.shortageMilli, need.unit)}`)
        .join('; '),
    });
  }
  finishSheet(sheet, [12, 36, 14, 10, 10, 10, 12, 18, 40]);
  return workbookToBuffer(wb);
}

export async function itemsTemplateWorkbook(): Promise<Buffer> {
  const wb = newWorkbook();
  const items = wb.addWorksheet('Артикулы');
  items.columns = [
    { header: 'Артикул', key: 'code', width: 18 },
    { header: 'Наименование', key: 'name', width: 40 },
    { header: 'Ед. изм.', key: 'unit', width: 10 },
    { header: 'Категория', key: 'category', width: 20 },
    { header: 'Мин. остаток', key: 'min', width: 14 },
    { header: 'Цена', key: 'price', width: 12 },
  ];
  items.addRow({ code: 'D-001', name: 'Подшипник 6202', unit: 'шт', category: 'Подшипники', min: 20, price: 145 });
  items.addRow({ code: 'D-002', name: 'Провод ПВС 2×1,5', unit: 'м', category: 'Электрика', min: 50, price: 38.5 });
  finishSheet(items, [18, 40, 10, 20, 14, 12]);

  const stock = wb.addWorksheet('Остатки');
  stock.columns = [
    { header: 'Код коробки', key: 'box', width: 18 },
    { header: 'Место', key: 'location', width: 28 },
    { header: 'Артикул', key: 'item', width: 18 },
    { header: 'Количество', key: 'qty', width: 12 },
  ];
  stock.addRow({ box: '', location: 'Стеллаж A, полка 2', item: 'D-001', qty: 100 });
  stock.addRow({ box: '', location: 'Стеллаж A, полка 2', item: 'D-002', qty: 25.5 });
  finishSheet(stock, [18, 28, 18, 12]);

  const help = wb.addWorksheet('Инструкция');
  help.addRow(['Как заполнить']);
  help.addRow(['Артикул — уникальный код, по нему сопоставляются строки остатков.']);
  help.addRow(['Ед. изм.: шт, компл, упак, кг, г, т, м, см, мм, л, мл.']);
  help.addRow(['Код коробки можно оставить пустым — коробка создастся автоматически.']);
  help.addRow(['Место из листа «Остатки» попадёт в созданную коробку.']);
  help.addRow([
    'Пустой код коробки: строки с одинаковым местом попадают в одну коробку, с разным — в разные.',
  ]);
  help.addRow(['У уже существующей коробки место из файла не меняется — только добавляется содержимое.']);
  help.addRow(['Импорт атомарный: при ошибке в любой строке не сохраняется ничего.']);
  help.getRow(1).font = { bold: true };

  return workbookToBuffer(wb);
}

/* ------------------------------- импорт ------------------------------- */

const HEADER_ALIASES: Record<string, string[]> = {
  code: ['артикул', 'код', 'code', 'sku', 'код детали', 'артикул детали'],
  name: ['наименование', 'название', 'name', 'деталь'],
  unit: ['ед. изм.', 'ед.изм', 'единица', 'ед', 'unit', 'ед. изм'],
  category: ['категория', 'группа', 'category'],
  min: ['мин. остаток', 'мин остаток', 'минимальный остаток', 'min', 'min_qty'],
  price: ['цена', 'price', 'стоимость'],
  box: ['код коробки', 'коробка', 'box', 'box_code', 'код бокса'],
  location: ['место', 'локация', 'location', 'ячейка'],
  qty: ['количество', 'кол-во', 'колво', 'qty', 'кол-во, шт', 'количество, шт'],
};

function normalizeHeader(value: unknown): string {
  return cellToText(value)
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[:\u00a0]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.,;]+$/, '');
}

export function cellToText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.richText)) {
      return record.richText
        .map((part) => (typeof part === 'object' && part ? String((part as { text?: unknown }).text ?? '') : ''))
        .join('')
        .trim();
    }
    if ('text' in record) return String(record.text ?? '').trim();
    if ('result' in record) return cellToText(record.result);
    if ('formula' in record && 'result' in record) return cellToText(record.result);
  }
  return String(value).trim();
}

function numberText(value: unknown): string {
  const text = cellToText(value).replace(/\s/g, '').replace(',', '.');
  return text;
}

interface ColumnMap {
  index: Map<string, number>;
}

function readHeader(sheet: Worksheet): ColumnMap {
  const headerRow = sheet.getRow(1);
  const index = new Map<string, number>();
  headerRow.eachCell((cell, colNumber) => {
    const header = normalizeHeader(cell.value);
    if (!header) return;
    for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(header)) {
        if (!index.has(key)) index.set(key, colNumber);
      }
    }
  });
  return { index };
}

function column(map: ColumnMap, key: string): number | undefined {
  return map.index.get(key);
}

function cellAt(sheet: Worksheet, rowNumber: number, col: number | undefined): unknown {
  if (!col) return undefined;
  return sheet.getRow(rowNumber).getCell(col).value;
}

export interface ImportRowError {
  sheet: string;
  row: number;
  message: string;
}

export interface ImportSummary {
  itemsCreated: number;
  itemsUpdated: number;
  boxesCreated: number;
  linesReceived: number;
  totalQtyMilli: number;
}

interface ParsedItem {
  row: number;
  code: string;
  name: string;
  unit: string;
  category: string | null;
  minQtyMilli: number;
  priceCents: number;
}

interface ParsedStock {
  row: number;
  boxCode: string | null;
  location: string | null;
  itemCode: string;
  qtyMilli: number;
}

function findSheet(wb: Workbook, names: string[]): Worksheet | undefined {
  const normalized = names.map((name) => normalizeHeader(name));
  return wb.worksheets.find((sheet) => normalized.includes(normalizeHeader(sheet.name)));
}

export async function importWorkbook(
  db: Db,
  ctx: { userId: number },
  buffer: Buffer,
  options: { createMissingBoxes: boolean },
): Promise<ImportSummary> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as never);

  const sheetItems = findSheet(wb, ['Артикулы', 'Детали', 'Items']) ?? wb.worksheets[0];
  const sheetStock = findSheet(wb, ['Остатки', 'Stock', 'Коробки']);
  if (!sheetItems) throw badRequest('В файле нет листа с артикулами');
  const errors: ImportRowError[] = [];

  const itemsMap = readHeader(sheetItems);
  if (!column(itemsMap, 'code') || !column(itemsMap, 'name')) {
    throw badRequest('Лист «Артикулы»: нужны колонки «Артикул» и «Наименование»');
  }

  const items: ParsedItem[] = [];
  const seenCodes = new Set<string>();
  for (let rowNumber = 2; rowNumber <= sheetItems.rowCount; rowNumber += 1) {
    const code = cellToText(cellAt(sheetItems, rowNumber, column(itemsMap, 'code')));
    const name = cellToText(cellAt(sheetItems, rowNumber, column(itemsMap, 'name')));
    if (!code && !name) continue;
    try {
      if (!code) throw new Error('не указан артикул');
      if (!name) throw new Error('не указано наименование');
      const codeKey = validateItemCode(code).toLowerCase();
      validateName(name);
      if (seenCodes.has(codeKey)) throw new Error(`артикул ${code} повторяется в файле`);
      seenCodes.add(codeKey);
      const unit = validateUnit(
        cellToText(cellAt(sheetItems, rowNumber, column(itemsMap, 'unit'))) || 'шт',
      );
      const category = cellToText(cellAt(sheetItems, rowNumber, column(itemsMap, 'category'))) || null;
      const minQtyMilli = parseQty(
        numberText(cellAt(sheetItems, rowNumber, column(itemsMap, 'min'))) || 0,
        'Мин. остаток',
      );
      const priceCents = parseMoneyCents(
        numberText(cellAt(sheetItems, rowNumber, column(itemsMap, 'price'))) || 0,
        'Цена',
      );
      items.push({ row: rowNumber, code, name, unit, category, minQtyMilli, priceCents });
    } catch (error) {
      errors.push({ sheet: sheetItems.name, row: rowNumber, message: (error as Error).message });
    }
  }
  if (items.length === 0 && errors.length === 0) {
    throw badRequest('Лист «Артикулы» пуст');
  }

  const stock: ParsedStock[] = [];
  if (sheetStock) {
    const stockMap = readHeader(sheetStock);
    if (!column(stockMap, 'code')) {
      throw badRequest('Лист «Остатки»: нужна колонка «Артикул»');
    }
    for (let rowNumber = 2; rowNumber <= sheetStock.rowCount; rowNumber += 1) {
      const itemCode = cellToText(cellAt(sheetStock, rowNumber, column(stockMap, 'code')));
      const qtyText = numberText(cellAt(sheetStock, rowNumber, column(stockMap, 'qty')));
      const boxCode = cellToText(cellAt(sheetStock, rowNumber, column(stockMap, 'box'))) || null;
      const location = cellToText(cellAt(sheetStock, rowNumber, column(stockMap, 'location'))) || null;
      if (!itemCode && !qtyText) continue;
      try {
        if (!itemCode) throw new Error('не указан артикул');
        if (!qtyText) throw new Error('не указано количество');
        const qtyMilli = parseQty(qtyText, 'Количество');
        if (qtyMilli <= 0) throw new Error('количество должно быть больше нуля');
        stock.push({ row: rowNumber, boxCode, location, itemCode, qtyMilli });
      } catch (error) {
        errors.push({ sheet: sheetStock.name, row: rowNumber, message: (error as Error).message });
      }
    }
  }

  const itemIds = new Map<string, number>();
  const fileCodes = new Set(items.map((row) => row.code.toLowerCase()));
  for (const row of items) {
    const existing = get<{ id: number; kind: string }>(
      db,
      'SELECT id, kind FROM items WHERE code = ?',
      row.code,
    );
    if (existing && existing.kind !== 'part') {
      errors.push({
        sheet: sheetItems.name,
        row: row.row,
        message: `«${row.code}» — изделие, импорт остатков детали невозможен`,
      });
      continue;
    }
    if (existing) itemIds.set(row.code.toLowerCase(), Number(existing.id));
  }

  for (const row of stock) {
    const key = row.itemCode.toLowerCase();
    if (!itemIds.has(key) && !fileCodes.has(key)) {
      const existing = get<{ id: number; kind: string }>(
        db,
        'SELECT id, kind FROM items WHERE code = ?',
        row.itemCode,
      );
      if (!existing) {
        errors.push({ sheet: sheetStock?.name ?? 'Остатки', row: row.row, message: `артикул ${row.itemCode} не найден` });
      } else if (existing.kind !== 'part') {
        errors.push({
          sheet: sheetStock?.name ?? 'Остатки',
          row: row.row,
          message: `«${row.itemCode}» — изделие, положить в коробку нельзя`,
        });
      }
    }
    if (row.boxCode) {
      const box = get(db, 'SELECT id FROM boxes WHERE code = ?', row.boxCode);
      if (!box && !options.createMissingBoxes) {
        errors.push({
          sheet: sheetStock?.name ?? 'Остатки',
          row: row.row,
          message: `коробка ${row.boxCode} не найдена (включите создание коробок)`,
        });
      }
    }
  }

  if (errors.length > 0) {
    throw unprocessable('Импорт не выполнен: найдены ошибки в файле', { errors: errors.slice(0, 100) });
  }

  return tx(db, () => {
    const summary: ImportSummary = {
      itemsCreated: 0,
      itemsUpdated: 0,
      boxesCreated: 0,
      linesReceived: 0,
      totalQtyMilli: 0,
    };
    for (const row of items) {
      const existing = get<{ id: number }>(db, 'SELECT id FROM items WHERE code = ?', row.code);
      if (existing) {
        run(
          db,
          `UPDATE items SET name = ?, unit = ?, category = ?, min_qty_milli = ?, price_cents = ?, updated_at = ?
            WHERE id = ?`,
          row.name,
          row.unit,
          row.category,
          row.minQtyMilli,
          row.priceCents,
          nowIso(),
          Number(existing.id),
        );
        itemIds.set(row.code.toLowerCase(), Number(existing.id));
        summary.itemsUpdated += 1;
      } else {
        const inserted = run(
          db,
          `INSERT INTO items (code, name, unit, category, min_qty_milli, price_cents, kind, qty_on_hand_milli, is_archived, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'part', 0, 0, ?, ?)`,
          row.code,
          row.name,
          row.unit,
          row.category,
          row.minQtyMilli,
          row.priceCents,
          nowIso(),
          nowIso(),
        );
        itemIds.set(row.code.toLowerCase(), inserted.lastInsertRowid);
        summary.itemsCreated += 1;
      }
    }

    const byBox = new Map<
      string,
      { boxCode: string | null; location: string | null; lines: BoxLineInput[] }
    >();
    for (const row of stock) {
      const itemId = itemIds.get(row.itemCode.toLowerCase());
      if (!itemId) throw badRequest(`Артикул ${row.itemCode} не найден`);
      // Без кода коробку определяет место: строки с одинаковым местом попадают в одну коробку.
      const key = row.boxCode ? `box:${row.boxCode}` : `new:${row.location ?? ''}`;
      const group = byBox.get(key) ?? { boxCode: row.boxCode, location: row.location, lines: [] };
      group.lines.push({ itemId, qtyMilli: row.qtyMilli });
      byBox.set(key, group);
      summary.linesReceived += 1;
      summary.totalQtyMilli += row.qtyMilli;
    }

    for (const group of byBox.values()) {
      if (!group.boxCode) {
        createBox(db, ctx, { location: group.location, lines: group.lines });
        summary.boxesCreated += 1;
        continue;
      }
      const existing = get<{ id: number; status: string }>(
        db,
        'SELECT id, status FROM boxes WHERE code = ?',
        group.boxCode,
      );
      if (existing) {
        if (existing.status !== 'active') {
          throw badRequest(`Коробка ${group.boxCode} закрыта — импорт в неё невозможен`);
        }
        boxReceipt(db, ctx, Number(existing.id), group.lines);
      } else {
        createBox(db, ctx, { code: group.boxCode, location: group.location, lines: group.lines });
        summary.boxesCreated += 1;
      }
    }
    return summary;
  });
}

/** Проверка, что все артикулы из остатков существуют (используется в тестах). */
export function importItemCount(db: Db): number {
  return Number(get<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM items')?.c ?? 0);
}

export function movementKinds(db: Db): string[] {
  return all<{ kind: string }>(db, 'SELECT DISTINCT kind FROM movements').map((row) => row.kind);
}

export function bomFor(db: Db, productItemId: number): number {
  return getBom(db, productItemId).length;
}
