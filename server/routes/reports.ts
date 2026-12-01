import express from 'express';
import type { Response, Router as ExpressRouter } from 'express';
import type { AppDeps } from '../deps.ts';
import { queryBool, queryNumber, queryText } from '../http.ts';
import { assemblyReport, boxesReport, stockReport } from '../services/reports.ts';
import { listOrders } from '../services/orders.ts';
import {
  assemblyWorkbook,
  boxesWorkbook,
  movementsWorkbook,
  stockWorkbook,
} from '../services/xlsx.ts';
import type { MovementKind } from '../services/journal.ts';

const KINDS: MovementKind[] = [
  'receipt',
  'issue',
  'move',
  'assembly_writeoff',
  'assembly_receipt',
  'adjustment',
  'reversal',
];

function movementsFilter(req: express.Request): Parameters<typeof movementsWorkbook>[1] {
  const kindParam = queryText(req.query.kind);
  return {
    from: queryText(req.query.from),
    to: queryText(req.query.to),
    itemId: queryNumber(req.query.itemId),
    boxId: queryNumber(req.query.boxId),
    userId: queryNumber(req.query.userId),
    kind: KINDS.includes(kindParam as MovementKind) ? (kindParam as MovementKind) : undefined,
    orderId: queryNumber(req.query.orderId),
  };
}

function sendXlsx(res: Response, buffer: Buffer, name: string): void {
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  res.setHeader('Content-Disposition', `attachment; filename="${name}-${stamp}.xlsx"`);
  res.setHeader('Cache-Control', 'no-store');
  res.end(buffer);
}

export function reportRoutes(deps: AppDeps): ExpressRouter {
  const router = express.Router();

  router.get('/stock', (req, res) => {
    res.json({ rows: stockReport(deps.db, { onlyDeficit: queryBool(req.query.onlyDeficit) }) });
  });

  router.get('/boxes', (req, res) => {
    res.json({ rows: boxesReport(deps.db, { includeClosed: queryBool(req.query.includeClosed) }) });
  });

  router.get('/assembly', (req, res) => {
    res.json({ orders: listOrders(deps.db, {}), rows: assemblyReport(deps.db) });
  });

  router.get('/export/stock', async (req, res) => {
    const rows = stockReport(deps.db, { onlyDeficit: queryBool(req.query.onlyDeficit) });
    sendXlsx(res, await stockWorkbook(rows), 'stock');
  });

  router.get('/export/boxes', async (req, res) => {
    const rows = boxesReport(deps.db, { includeClosed: queryBool(req.query.includeClosed) });
    sendXlsx(res, await boxesWorkbook(rows), 'boxes');
  });

  router.get('/export/movements', async (req, res) => {
    const buffer = await movementsWorkbook(deps.db, { ...movementsFilter(req), limit: 1000 });
    sendXlsx(res, buffer, 'movements');
  });

  router.get('/export/assembly', async (req, res) => {
    const orders = listOrders(deps.db, {});
    sendXlsx(res, await assemblyWorkbook(orders), 'assembly');
  });

  return router;
}
