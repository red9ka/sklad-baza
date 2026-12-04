import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  boxState,
  createPart,
  createUser,
  ledgerSum,
  loginAs,
  startTestServer,
  type TestServer,
} from './helpers.ts';

let server: TestServer;
let admin: Awaited<ReturnType<typeof loginAs>>;
let partA: number;
let partB: number;
let partC: number;

before(async () => {
  server = await startTestServer();
  createUser(server.db, { login: 'admin', role: 'admin' });
  admin = await loginAs(server, 'admin');
  partA = createPart(server.db, 'A-1', { priceCents: 1000 });
  partB = createPart(server.db, 'B-1', { unit: 'кг' });
  partC = createPart(server.db, 'C-1');
});

after(async () => {
  await server.stop();
});

interface BoxBody {
  box: {
    id: number;
    code: string;
    token: string;
    location: string | null;
    status: string;
    lines: { itemId: number; qtyMilli: number; unit: string }[];
    lineCount: number;
    totalQtyMilli: number;
  };
}

async function createBox(body: Record<string, unknown>): Promise<BoxBody['box']> {
  const response = await admin.post('/api/boxes', body);
  assert.equal(response.status, 201, JSON.stringify(response.data));
  return (response.data as BoxBody).box;
}

describe('коробки', () => {
  it('создаёт коробку со смешанным содержимым и находит по токену', async () => {
    const box = await createBox({
      code: 'BOX-TEST-1',
      location: 'Стеллаж A, полка 2',
      lines: [
        { itemId: partA, qty: '5' },
        { itemId: partB, qty: '2,5' },
      ],
    });
    assert.equal(box.code, 'BOX-TEST-1');
    assert.equal(box.token.length, 10);
    assert.equal(box.lines.length, 2);
    assert.equal(box.totalQtyMilli, 7500);
    assert.equal(boxState(server.db, box.id).get(partB), 2500);

    const byToken = await admin.get(`/api/boxes/token/${box.token}`);
    assert.equal(byToken.status, 200);
    assert.equal((byToken.data.box as BoxBody['box']).code, 'BOX-TEST-1');

    const byId = await admin.get(`/api/boxes/${box.id}`);
    assert.equal(byId.status, 200);

    const found = await admin.get('/api/boxes?search=BOX-TEST');
    assert.equal(found.status, 200);
    assert.ok((found.data.rows as unknown[]).length >= 1);
  });

  it('делает приход, расход и не даёт уйти в минус', async () => {
    const box = await createBox({
      code: 'BOX-TEST-2',
      location: null,
      lines: [{ itemId: partA, qty: '10' }],
    });

    const receipt = await admin.post(`/api/boxes/${box.id}/receipt`, {
      lines: [{ itemId: partA, qty: '3' }],
    });
    assert.equal(receipt.status, 200);
    assert.equal(boxState(server.db, box.id).get(partA), 13000);

    const tooMuch = await admin.post(`/api/boxes/${box.id}/issue`, {
      lines: [{ itemId: partA, qty: '100' }],
    });
    assert.equal(tooMuch.status, 409);
    assert.equal(boxState(server.db, box.id).get(partA), 13000);

    const issue = await admin.post(`/api/boxes/${box.id}/issue`, {
      lines: [{ itemId: partA, qty: '13' }],
    });
    assert.equal(issue.status, 200);
    assert.equal(boxState(server.db, box.id).get(partA), undefined);
    assert.equal(ledgerSum(server.db, box.id), 0);
  });

  it('перемещает коробку и пишет это в журнал', async () => {
    const box = await createBox({ code: 'BOX-TEST-3', location: 'Порог' });
    const moved = await admin.post(`/api/boxes/${box.id}/move`, { location: 'Склад 2' });
    assert.equal(moved.status, 200);
    assert.equal((moved.data as BoxBody).box.location, 'Склад 2');

    const same = await admin.post(`/api/boxes/${box.id}/move`, { location: 'Склад 2' });
    assert.equal(same.status, 400);

    const journal = await admin.get(`/api/movements?boxId=${box.id}`);
    assert.equal(journal.status, 200);
    const rows = journal.data.movements as { kind: string; meta: { from: string; to: string } }[];
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.kind, 'move');
    assert.deepEqual(rows[0]?.meta, { from: 'Порог', to: 'Склад 2' });
  });

  it('проводит инвентаризацию: недостача, излишек, новая позиция', async () => {
    const box = await createBox({
      code: 'BOX-TEST-4',
      lines: [
        { itemId: partA, qty: '7' },
        { itemId: partB, qty: '2' },
      ],
    });

    const response = await admin.post(`/api/boxes/${box.id}/inventory`, {
      lines: [
        { itemId: partA, qty: '1' },
        { itemId: partC, qty: '4' },
      ],
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const state = boxState(server.db, box.id);
    assert.equal(state.get(partA), 1000);
    assert.equal(state.get(partB), undefined);
    assert.equal(state.get(partC), 4000);

    const journal = await admin.get(`/api/movements?boxId=${box.id}&kind=adjustment`);
    const rows = journal.data.movements as { qtyMilli: number }[];
    const deltas = rows.map((row) => row.qtyMilli).sort((a, b) => a - b);
    assert.deepEqual(deltas, [-6000, -2000, 4000]);
    const totalState = [...state.values()].reduce((sum, value) => sum + value, 0);
    assert.equal(ledgerSum(server.db, box.id), totalState);
  });

  it('закрывает только пустую коробку и переоткрывает её', async () => {
    const box = await createBox({ code: 'BOX-TEST-5', lines: [{ itemId: partA, qty: '2' }] });

    const notEmpty = await admin.post(`/api/boxes/${box.id}/close`);
    assert.equal(notEmpty.status, 409);

    await admin.post(`/api/boxes/${box.id}/issue`, { lines: [{ itemId: partA, qty: '2' }] });
    const closed = await admin.post(`/api/boxes/${box.id}/close`);
    assert.equal(closed.status, 200);
    assert.equal((closed.data as BoxBody).box.status, 'closed');

    const intoClosed = await admin.post(`/api/boxes/${box.id}/receipt`, {
      lines: [{ itemId: partA, qty: '1' }],
    });
    assert.equal(intoClosed.status, 409);

    const reopened = await admin.post(`/api/boxes/${box.id}/reopen`);
    assert.equal(reopened.status, 200);
    assert.equal((reopened.data as BoxBody).box.status, 'active');
  });

  it('не даёт сборщику менять коробки', async () => {
    createUser(server.db, { login: 'asm-box', role: 'assembler' });
    const assembler = await loginAs(server, 'asm-box');
    const response = await assembler.post('/api/boxes', { code: 'BOX-DENIED' });
    assert.equal(response.status, 403);
    const read = await assembler.get('/api/boxes');
    assert.equal(read.status, 200);
  });

  it('отклоняет неизвестный артикул и нечисловое количество', async () => {
    const unknown = await admin.post('/api/boxes', {
      lines: [{ itemId: 999999, qty: '1' }],
    });
    assert.equal(unknown.status, 404);

    const badQty = await admin.post('/api/boxes', {
      lines: [{ itemId: partA, qty: 'много' }],
    });
    assert.equal(badQty.status, 400);
  });

  it('возвращает уникальные места хранения', async () => {
    await createBox({ code: 'LOC-BOX-1', location: 'Стеллаж Т1' });
    await createBox({ code: 'LOC-BOX-2', location: 'Стеллаж Т1' });
    await createBox({ code: 'LOC-BOX-3', location: 'Стеллаж Т2' });

    const response = await admin.get('/api/boxes/locations');
    assert.equal(response.status, 200);
    const locations = response.data.locations as string[];
    assert.equal(locations.filter((location) => location === 'Стеллаж Т1').length, 1);
    assert.ok(locations.includes('Стеллаж Т2'));
  });
});
