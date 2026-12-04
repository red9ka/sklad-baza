import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, describe, it } from 'node:test';
import { all } from '../db/index.ts';
import { createUser, loginAs, startTestServer, type TestClient, type TestServer } from './helpers.ts';

const require = createRequire(import.meta.url);
const ExcelJS = require('exceljs') as {
  Workbook: new () => {
    addWorksheet: (name: string) => { addRow: (values: unknown[]) => void };
    xlsx: { writeBuffer: () => Promise<ArrayBuffer> };
  };
};

let server: TestServer;
let admin: TestClient;

before(async () => {
  server = await startTestServer();
  createUser(server.db, { login: 'admin', role: 'admin' });
  admin = await loginAs(server, 'admin');
});

after(async () => {
  await server.stop();
});

async function buildWorkbook(
  itemRows: unknown[][],
  stockRows: unknown[][] = [],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const items = workbook.addWorksheet('Артикулы');
  items.addRow(['Артикул', 'Наименование', 'Ед. изм.', 'Категория', 'Мин. остаток', 'Цена']);
  for (const row of itemRows) items.addRow(row);
  if (stockRows.length > 0) {
    const stock = workbook.addWorksheet('Остатки');
    stock.addRow(['Код коробки', 'Место', 'Артикул', 'Количество']);
    for (const row of stockRows) stock.addRow(row);
  }
  const raw = await workbook.xlsx.writeBuffer();
  return Buffer.from(raw);
}

async function importFile(
  buffer: Buffer,
  query = '',
): Promise<{ status: number; data: Record<string, unknown> }> {
  const response = await fetch(`${server.baseUrl}/api/admin/import${query}`, {
    method: 'POST',
    headers: {
      origin: server.baseUrl,
      cookie: admin.cookie(),
      'content-type': 'application/octet-stream',
    },
    body: buffer,
  });
  const data = (await response.json()) as Record<string, unknown>;
  return { status: response.status, data };
}

describe('импорт и экспорт Excel', () => {
  it('импортирует артикулы и остатки, создавая коробку', async () => {
    const buffer = await buildWorkbook(
      [
        ['IMP-1', 'Болт М8', 'шт', 'Крепёж', 10, 12.5],
        ['IMP-2', 'Провод', 'м', 'Электрика', 5, 0],
      ],
      [
        ['IMP-BOX-1', 'Стеллаж 1', 'IMP-1', 100],
        ['IMP-BOX-1', 'Стеллаж 1', 'IMP-2', 25.5],
      ],
    );
    const result = await importFile(buffer, '?createMissingBoxes=1');
    assert.equal(result.status, 200, JSON.stringify(result.data));
    const summary = result.data.summary as Record<string, number>;
    assert.equal(summary.itemsCreated, 2);
    assert.equal(summary.boxesCreated, 1);
    assert.equal(summary.linesReceived, 2);

    const items = await admin.get('/api/items?search=IMP-');
    const rows = items.data.items as { code: string; minQtyMilli: number; priceCents: number }[];
    assert.equal(rows.length, 2);
    const bolt = rows.find((row) => row.code === 'IMP-1');
    assert.equal(bolt?.minQtyMilli, 10000);
    assert.equal(bolt?.priceCents, 1250);

    const boxes = await admin.get('/api/boxes?search=IMP-BOX-1');
    const boxRows = boxes.data.rows as { id: number; lineCount: number; totalQtyMilli: number }[];
    assert.equal(boxRows.length, 1);
    assert.equal(boxRows[0]?.lineCount, 2);
    assert.equal(boxRows[0]?.totalQtyMilli, 125500);

    const movements = all<{ c: number }>(
      server.db,
      "SELECT COUNT(*) AS c FROM movements WHERE kind = 'receipt' AND box_id IN (SELECT id FROM boxes WHERE code = 'IMP-BOX-1')",
    );
    assert.equal(Number(movements[0]?.c ?? 0), 2);
  });

  it('обновляет существующий артикул при повторном импорте', async () => {
    const buffer = await buildWorkbook([['IMP-1', 'Болт М8 оцинкованный', 'шт', 'Крепёж', 20, 13]]);
    const result = await importFile(buffer);
    assert.equal(result.status, 200, JSON.stringify(result.data));
    assert.equal((result.data.summary as Record<string, number>).itemsUpdated, 1);

    const item = await admin.get('/api/items?search=IMP-1');
    const rows = item.data.items as { name: string; minQtyMilli: number }[];
    assert.equal(rows[0]?.name, 'Болт М8 оцинкованный');
    assert.equal(rows[0]?.minQtyMilli, 20000);
  });

  it('откатывает весь импорт при неизвестной коробке', async () => {
    const buffer = await buildWorkbook(
      [['IMP-NEW-1', 'Новая деталь', 'шт', '', 0, 0]],
      [['NO-SUCH-BOX', '', 'IMP-NEW-1', 5]],
    );
    const result = await importFile(buffer);
    assert.equal(result.status, 422);
    const error = result.data.error as { details: { errors: { row: number }[] } };
    assert.equal(error.details.errors.length, 1);

    const items = await admin.get('/api/items?search=IMP-NEW-1');
    assert.equal((items.data.items as unknown[]).length, 0);
  });

  it('создаёт коробки без кода с местом из строки и группирует по месту', async () => {
    const buffer = await buildWorkbook(
      [
        ['IMP-LOC-A', 'Деталь А', 'шт', '', 0, 0],
        ['IMP-LOC-B', 'Деталь Б', 'шт', '', 0, 0],
      ],
      [
        ['', 'Стеллаж 70', 'IMP-LOC-A', 5],
        ['', 'Стеллаж 70', 'IMP-LOC-B', 3],
        ['', 'Стеллаж 71', 'IMP-LOC-A', 2],
        ['', 'Стеллаж 71', 'IMP-LOC-B', 1],
      ],
    );
    const result = await importFile(buffer, '?createMissingBoxes=1');
    assert.equal(result.status, 200, JSON.stringify(result.data));
    const summary = result.data.summary as Record<string, number>;
    assert.equal(summary.boxesCreated, 2);
    assert.equal(summary.linesReceived, 4);

    const first = await admin.get(`/api/boxes?search=${encodeURIComponent('Стеллаж 70')}`);
    const firstRows = first.data.rows as {
      location: string | null;
      lineCount: number;
      totalQtyMilli: number;
    }[];
    assert.equal(firstRows.length, 1);
    assert.equal(firstRows[0]?.location, 'Стеллаж 70');
    assert.equal(firstRows[0]?.lineCount, 2);
    assert.equal(firstRows[0]?.totalQtyMilli, 8000);

    const second = await admin.get(`/api/boxes?search=${encodeURIComponent('Стеллаж 71')}`);
    const secondRows = second.data.rows as { location: string | null; lineCount: number }[];
    assert.equal(secondRows.length, 1);
    assert.equal(secondRows[0]?.location, 'Стеллаж 71');
    assert.equal(secondRows[0]?.lineCount, 2);
  });

  it('не меняет место существующей коробки при повторном импорте', async () => {
    const created = await importFile(
      await buildWorkbook(
        [['IMP-KEEP-1', 'Деталь К', 'шт', '', 0, 0]],
        [['IMP-KEEP-BOX', 'Место А', 'IMP-KEEP-1', 4]],
      ),
      '?createMissingBoxes=1',
    );
    assert.equal(created.status, 200, JSON.stringify(created.data));

    const again = await importFile(
      await buildWorkbook(
        [['IMP-KEEP-2', 'Деталь Л', 'шт', '', 0, 0]],
        [['IMP-KEEP-BOX', 'Место Б', 'IMP-KEEP-2', 2]],
      ),
      '?createMissingBoxes=1',
    );
    assert.equal(again.status, 200, JSON.stringify(again.data));

    const boxes = await admin.get('/api/boxes?search=IMP-KEEP-BOX');
    const rows = boxes.data.rows as { location: string | null; lineCount: number }[];
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.location, 'Место А');
    assert.equal(rows[0]?.lineCount, 2);
  });

  it('сообщает об ошибках в строках: единица измерения и дубликат', async () => {
    const badUnit = await importFile(await buildWorkbook([['IMP-BAD-1', 'Деталь', 'ведро', '', 0, 0]]));
    assert.equal(badUnit.status, 422);

    const duplicate = await importFile(
      await buildWorkbook([
        ['IMP-DUP', 'Первая', 'шт', '', 0, 0],
        ['IMP-DUP', 'Вторая', 'шт', '', 0, 0],
      ]),
    );
    assert.equal(duplicate.status, 422);
    const errors = (duplicate.data.error as { details: { errors: { message: string }[] } }).details.errors;
    assert.match(errors[0]?.message ?? '', /повторяется/);
  });

  it('выгружает остатки и шаблон в xlsx', async () => {
    const response = await fetch(`${server.baseUrl}/api/reports/export/stock`, {
      headers: { origin: server.baseUrl, cookie: admin.cookie() },
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /spreadsheetml/);
    const buffer = Buffer.from(await response.arrayBuffer());
    assert.equal(buffer.subarray(0, 2).toString('utf8'), 'PK');

    const template = await fetch(`${server.baseUrl}/api/admin/import/template`, {
      headers: { cookie: admin.cookie() },
    });
    assert.equal(template.status, 200);
    const templateBuffer = Buffer.from(await template.arrayBuffer());
    assert.equal(templateBuffer.subarray(0, 2).toString('utf8'), 'PK');
  });

  it('запрещает импорт кладовщику', async () => {
    createUser(server.db, { login: 'store-x', role: 'storekeeper' });
    const store = await loginAs(server, 'store-x');
    const response = await fetch(`${server.baseUrl}/api/admin/import`, {
      method: 'POST',
      headers: {
        origin: server.baseUrl,
        cookie: store.cookie(),
        'content-type': 'application/octet-stream',
      },
      body: Buffer.from('fake'),
    });
    assert.equal(response.status, 403);
  });
});
