import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { all, get } from '../db/index.ts';
import {
  boxState,
  createPart,
  createProduct,
  createUser,
  loginAs,
  setBomLines,
  startTestServer,
  type TestClient,
  type TestServer,
} from './helpers.ts';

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

let counter = 0;

interface Fixture {
  partA: number;
  partB: number;
  product: number;
  boxA: number;
  boxB: number;
}

async function makeFixture(): Promise<Fixture> {
  counter += 1;
  const tag = String(counter);
  const partA = createPart(server.db, `A-ORD-${tag}`);
  const partB = createPart(server.db, `B-ORD-${tag}`);
  const product = createProduct(server.db, `P-ORD-${tag}`);
  setBomLines(server.db, product, [
    [partA, 2000],
    [partB, 1000],
  ]);
  const boxAResponse = await admin.post('/api/boxes', {
    code: `BA-${tag}`,
    lines: [{ itemId: partA, qty: '10' }],
  });
  const boxBResponse = await admin.post('/api/boxes', {
    code: `BB-${tag}`,
    lines: [{ itemId: partB, qty: '3' }],
  });
  assert.equal(boxAResponse.status, 201);
  assert.equal(boxBResponse.status, 201);
  return {
    partA,
    partB,
    product,
    boxA: (boxAResponse.data.box as { id: number }).id,
    boxB: (boxBResponse.data.box as { id: number }).id,
  };
}

describe('заказы на изготовление, резерв и списание', () => {
  it('отказывает в резерве при нехватке и не создаёт заказ', async () => {
    const fixture = await makeFixture();
    const response = await admin.post('/api/orders', { productItemId: fixture.product, qty: '5' });
    assert.equal(response.status, 409);
    const details = (response.data.error as { details: { shortages: { code: string }[] } }).details;
    assert.equal(details.shortages.length, 1);
    assert.match(details.shortages[0]?.code ?? '', /B-ORD/);

    const list = await admin.get('/api/orders');
    assert.equal((list.data.orders as unknown[]).length, 0);
  });

  it('резервирует, блокирует второй заказ и списывает FIFO частями', async () => {
    const fixture = await makeFixture();
    await admin.post(`/api/boxes/${fixture.boxB}/receipt`, {
      lines: [{ itemId: fixture.partB, qty: '10' }],
    });

    const created = await admin.post('/api/orders', { productItemId: fixture.product, qty: '5' });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const order = created.data.order as { id: number; number: string; status: string; remainingMilli: number };
    assert.equal(order.status, 'reserved');
    assert.equal(order.remainingMilli, 5000);

    const itemA = await admin.get(`/api/items/${fixture.partA}`);
    const stockA = itemA.data.item as { stock: { onHandMilli: number; reservedMilli: number; availableMilli: number } };
    assert.equal(stockA.stock.onHandMilli, 10000);
    assert.equal(stockA.stock.reservedMilli, 10000);
    assert.equal(stockA.stock.availableMilli, 0);

    const second = await admin.post('/api/orders', { productItemId: fixture.product, qty: '1' });
    assert.equal(second.status, 409);

    const partial = await admin.post(`/api/orders/${order.id}/complete`, { qty: '2' });
    assert.equal(partial.status, 200, JSON.stringify(partial.data));
    const afterPartial = partial.data.order as { status: string; qtyDoneMilli: number; remainingMilli: number };
    assert.equal(afterPartial.status, 'in_progress');
    assert.equal(afterPartial.qtyDoneMilli, 2000);
    assert.equal(afterPartial.remainingMilli, 3000);
    assert.equal(boxState(server.db, fixture.boxA).get(fixture.partA), 6000);
    assert.equal(boxState(server.db, fixture.boxB).get(fixture.partB), 11000);

    const product = await admin.get(`/api/items/${fixture.product}`);
    assert.equal((product.data.item as { qtyOnHandMilli: number }).qtyOnHandMilli, 2000);

    const done = await admin.post(`/api/orders/${order.id}/complete`, { qty: '3' });
    assert.equal(done.status, 200);
    const doneOrder = done.data.order as { status: string; qtyDoneMilli: number };
    assert.equal(doneOrder.status, 'done');
    assert.equal(doneOrder.qtyDoneMilli, 5000);
    assert.equal(boxState(server.db, fixture.boxA).get(fixture.partA), undefined);
    assert.equal(boxState(server.db, fixture.boxB).get(fixture.partB), 8000);

    const over = await admin.post(`/api/orders/${order.id}/complete`, { qty: '1' });
    assert.equal(over.status, 409);
  });

  it('списывает из нескольких коробок в порядке FIFO', async () => {
    counter += 1;
    const tag = `FIFO-${counter}`;
    const part = createPart(server.db, tag);
    const product = createProduct(server.db, `P-${tag}`);
    setBomLines(server.db, product, [[part, 1000]]);

    const first = await admin.post('/api/boxes', {
      code: `F1-${tag}`,
      lines: [{ itemId: part, qty: '10' }],
    });
    const second = await admin.post('/api/boxes', {
      code: `F2-${tag}`,
      lines: [{ itemId: part, qty: '5' }],
    });
    const firstId = (first.data.box as { id: number }).id;
    const secondId = (second.data.box as { id: number }).id;

    const created = await admin.post('/api/orders', { productItemId: product, qty: '12' });
    assert.equal(created.status, 201);
    const orderId = (created.data.order as { id: number }).id;

    const completed = await admin.post(`/api/orders/${orderId}/complete`, { qty: '12' });
    assert.equal(completed.status, 200, JSON.stringify(completed.data));

    assert.equal(boxState(server.db, firstId).get(part), undefined);
    assert.equal(boxState(server.db, secondId).get(part), 3000);

    const writeoffs = all<{ box_id: number; qty_milli: number }>(
      server.db,
      "SELECT box_id, qty_milli FROM movements WHERE order_id = ? AND kind = 'assembly_writeoff' ORDER BY id",
      orderId,
    );
    assert.deepEqual(
      writeoffs.map((row) => [Number(row.box_id), Number(row.qty_milli)]),
      [
        [firstId, -10000],
        [secondId, -2000],
      ],
    );
  });

  it('блокирует выпуск, если остаток забрали после резерва', async () => {
    const fixture = await makeFixture();
    await admin.post(`/api/boxes/${fixture.boxB}/receipt`, {
      lines: [{ itemId: fixture.partB, qty: '10' }],
    });
    const created = await admin.post('/api/orders', { productItemId: fixture.product, qty: '5' });
    assert.equal(created.status, 201);
    const orderId = (created.data.order as { id: number }).id;

    const issue = await admin.post(`/api/boxes/${fixture.boxA}/issue`, {
      lines: [{ itemId: fixture.partA, qty: '5' }],
    });
    assert.equal(issue.status, 200);

    const completed = await admin.post(`/api/orders/${orderId}/complete`, { qty: '5' });
    assert.equal(completed.status, 409);
    assert.equal(boxState(server.db, fixture.boxA).get(fixture.partA), 5000);

    const product = await admin.get(`/api/items/${fixture.product}`);
    assert.equal((product.data.item as { qtyOnHandMilli: number }).qtyOnHandMilli, 0);
  });

  it('отменяет заказ и снимает резерв', async () => {
    const fixture = await makeFixture();
    await admin.post(`/api/boxes/${fixture.boxB}/receipt`, {
      lines: [{ itemId: fixture.partB, qty: '10' }],
    });
    const created = await admin.post('/api/orders', { productItemId: fixture.product, qty: '5' });
    const orderId = (created.data.order as { id: number }).id;

    const cancelled = await admin.post(`/api/orders/${orderId}/cancel`);
    assert.equal(cancelled.status, 200);
    assert.equal((cancelled.data.order as { status: string }).status, 'cancelled');

    const itemA = await admin.get(`/api/items/${fixture.partA}`);
    assert.equal((itemA.data.item as { stock: { availableMilli: number } }).stock.availableMilli, 10000);

    const again = await admin.post(`/api/orders/${orderId}/cancel`);
    assert.equal(again.status, 409);

    const complete = await admin.post(`/api/orders/${orderId}/complete`, { qty: '1' });
    assert.equal(complete.status, 409);
  });

  it('отменяет сборку сторно и возвращает детали', async () => {
    const fixture = await makeFixture();
    await admin.post(`/api/boxes/${fixture.boxB}/receipt`, {
      lines: [{ itemId: fixture.partB, qty: '10' }],
    });
    const created = await admin.post('/api/orders', { productItemId: fixture.product, qty: '5' });
    const orderId = (created.data.order as { id: number }).id;
    await admin.post(`/api/orders/${orderId}/complete`, { qty: '2' });
    await admin.post(`/api/orders/${orderId}/complete`, { qty: '3' });

    const receipt = get<{ txn_id: string }>(
      server.db,
      "SELECT txn_id FROM movements WHERE order_id = ? AND kind = 'assembly_receipt' ORDER BY id DESC LIMIT 1",
      orderId,
    );
    assert.ok(receipt?.txn_id);

    const reversed = await admin.post(`/api/movements/txn/${receipt?.txn_id}/reverse`);
    assert.equal(reversed.status, 200, JSON.stringify(reversed.data));

    const product = await admin.get(`/api/items/${fixture.product}`);
    assert.equal((product.data.item as { qtyOnHandMilli: number }).qtyOnHandMilli, 2000);
    assert.equal(boxState(server.db, fixture.boxA).get(fixture.partA), 6000);
    assert.equal(boxState(server.db, fixture.boxB).get(fixture.partB), 11000);

    const order = await admin.get(`/api/orders/${orderId}`);
    assert.equal((order.data.order as { qtyDoneMilli: number }).qtyDoneMilli, 2000);
    assert.equal((order.data.order as { status: string }).status, 'in_progress');

    const cancel = await admin.post(`/api/orders/${orderId}/cancel`);
    assert.equal(cancel.status, 409);
  });

  it('даёт кладовщику те же права на сборку, что и сборщику', async () => {
    const fixture = await makeFixture();
    await admin.post(`/api/boxes/${fixture.boxB}/receipt`, {
      lines: [{ itemId: fixture.partB, qty: '10' }],
    });
    createUser(server.db, { login: 'store-ord', role: 'storekeeper' });
    const store = await loginAs(server, 'store-ord');

    const created = await store.post('/api/orders', { productItemId: fixture.product, qty: '2' });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const orderId = (created.data.order as { id: number }).id;

    const completed = await store.post(`/api/orders/${orderId}/complete`, { qty: '2' });
    assert.equal(completed.status, 200, JSON.stringify(completed.data));
    assert.equal((completed.data.order as { status: string }).status, 'done');

    const denied = await store.post('/api/items', { code: 'STORE-ITEM', name: 'Нельзя' });
    assert.equal(denied.status, 403);
  });

  it('не даёт сборщику работать со справочником и коробками', async () => {
    const fixture = await makeFixture();
    createUser(server.db, { login: 'asm-ord', role: 'assembler' });
    const assembler = await loginAs(server, 'asm-ord');
    await admin.post(`/api/boxes/${fixture.boxB}/receipt`, {
      lines: [{ itemId: fixture.partB, qty: '10' }],
    });
    const created = await assembler.post('/api/orders', { productItemId: fixture.product, qty: '1' });
    assert.equal(created.status, 201);
    const denied = await assembler.post('/api/boxes', { code: 'ASM-BOX' });
    assert.equal(denied.status, 403);
  });
});
