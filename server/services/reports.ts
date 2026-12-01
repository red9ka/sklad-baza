import type { Db } from '../db/index.ts';
import { boxLines, listBoxes } from './boxes.ts';
import { listItems } from './items.ts';
import { listOrders } from './orders.ts';

export interface StockReportRow {
  id: number;
  code: string;
  name: string;
  unit: string;
  category: string | null;
  onHandMilli: number;
  reservedMilli: number;
  availableMilli: number;
  minQtyMilli: number;
  deficit: boolean;
  priceCents: number;
  valueCents: number;
}

export function stockReport(db: Db, options: { onlyDeficit?: boolean } = {}): StockReportRow[] {
  const rows: StockReportRow[] = listItems(db, { includeArchived: false }).map((item) => {
    const valueCents = Math.round((item.stock.onHandMilli * item.priceCents) / 1000);
    return {
      id: item.id,
      code: item.code,
      name: item.name,
      unit: item.unit,
      category: item.category,
      onHandMilli: item.stock.onHandMilli,
      reservedMilli: item.stock.reservedMilli,
      availableMilli: item.stock.availableMilli,
      minQtyMilli: item.minQtyMilli,
      deficit: item.stock.availableMilli < item.minQtyMilli,
      priceCents: item.priceCents,
      valueCents,
    };
  });
  return options.onlyDeficit ? rows.filter((row) => row.deficit) : rows;
}

export interface BoxesReportRow {
  id: number;
  code: string;
  token: string;
  location: string | null;
  status: string;
  lineCount: number;
  totalQtyMilli: number;
  contents: string;
  createdAt: string;
}

export function boxesReport(db: Db, options: { includeClosed?: boolean } = {}): BoxesReportRow[] {
  const boxes = listBoxes(db, {
    status: options.includeClosed ? undefined : 'active',
    limit: 500,
  });
  const result = boxes.rows.map((box) => {
    const lines = boxLines(db, box.id);
    return {
      id: box.id,
      code: box.code,
      token: box.token,
      location: box.location,
      status: box.status,
      lineCount: box.lineCount,
      totalQtyMilli: box.totalQtyMilli,
      contents: lines.map((line) => `${line.code} × ${line.qtyMilli / 1000}`).join('; '),
      createdAt: box.createdAt,
    };
  });
  return result;
}

export interface AssemblyReportRow {
  id: number;
  number: string;
  product: string;
  status: string;
  qtyPlannedMilli: number;
  qtyDoneMilli: number;
  remainingMilli: number;
  dueDate: string | null;
  createdAt: string;
  shortages: string;
}

export function assemblyReport(db: Db): AssemblyReportRow[] {
  return listOrders(db, {}).map((order) => ({
    id: order.id,
    number: order.number,
    product: `${order.productCode} ${order.productName}`,
    status: order.status,
    qtyPlannedMilli: order.qtyPlannedMilli,
    qtyDoneMilli: order.qtyDoneMilli,
    remainingMilli: order.remainingMilli,
    dueDate: order.dueDate,
    createdAt: order.createdAt,
    shortages: order.needs
      .filter((need) => need.shortageMilli > 0)
      .map((need) => `${need.code}: не хватает ${(need.shortageMilli / 1000).toString()}`)
      .join('; '),
  }));
}
