import { all } from '../db/index.ts';
import { loadConfig } from '../config.ts';
import { openDatabase } from '../db/index.ts';

interface BoxCheck {
  id: number;
  code: string;
  state: number;
  ledger: number;
}

interface ProductCheck {
  id: number;
  code: string;
  on_hand: number;
  ledger: number;
}

interface OrderCheck {
  id: number;
  number: string;
  done: number;
  ledger: number;
}

const cfg = loadConfig();
const db = openDatabase(cfg);
const problems: string[] = [];

for (const row of all<BoxCheck>(
  db,
  `SELECT b.id, b.code,
          COALESCE((SELECT SUM(qty_milli) FROM box_items WHERE box_id = b.id), 0) AS state,
          COALESCE((SELECT SUM(qty_milli) FROM movements WHERE box_id = b.id), 0) AS ledger
     FROM boxes b`,
)) {
  if (Number(row.state) !== Number(row.ledger)) {
    problems.push(
      `Коробка ${row.code}: в наличии ${Number(row.state) / 1000}, по журналу ${Number(row.ledger) / 1000}`,
    );
  }
}

for (const row of all<{ code: string }>(
  db,
  `SELECT b.code FROM boxes b
    WHERE b.status <> 'active'
      AND EXISTS (SELECT 1 FROM box_items bi WHERE bi.box_id = b.id)`,
)) {
  problems.push(`Закрытая коробка ${row.code} содержит позиции`);
}

for (const row of all<ProductCheck>(
  db,
  `SELECT i.id, i.code, i.qty_on_hand_milli AS on_hand,
          COALESCE((SELECT SUM(m.qty_milli) FROM movements m WHERE m.item_id = i.id AND m.box_id IS NULL), 0) AS ledger
     FROM items i
    WHERE i.kind = 'product'`,
)) {
  if (Number(row.on_hand) !== Number(row.ledger)) {
    problems.push(
      `Изделие ${row.code}: на складе ${Number(row.on_hand) / 1000}, по журналу ${Number(row.ledger) / 1000}`,
    );
  }
}

for (const row of all<OrderCheck>(
  db,
  `SELECT o.id, o.number, o.qty_done_milli AS done,
          COALESCE((SELECT SUM(m.qty_milli) FROM movements m
                     WHERE m.order_id = o.id AND m.item_id = o.product_item_id), 0) AS ledger
     FROM orders o`,
)) {
  if (Number(row.done) !== Number(row.ledger)) {
    problems.push(
      `Заказ ${row.number}: выпущено ${Number(row.done) / 1000}, по журналу ${Number(row.ledger) / 1000}`,
    );
  }
}

const orphan = all<{ c: number }>(
  db,
  `SELECT COUNT(*) AS c FROM box_items bi
    LEFT JOIN boxes b ON b.id = bi.box_id
    LEFT JOIN items i ON i.id = bi.item_id
   WHERE b.id IS NULL OR i.id IS NULL`,
)[0];
if (Number(orphan?.c ?? 0) > 0) {
  problems.push('Есть строки коробок без коробки или артикула');
}

db.close();

if (problems.length === 0) {
  console.log('Проверка целостности: расхождений нет.');
  process.exit(0);
}

console.error(`Найдено расхождений: ${problems.length}`);
for (const problem of problems) console.error(` - ${problem}`);
process.exit(1);
