import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  createPart,
  createProduct,
  createUser,
  loginAs,
  setBomLines,
  startTestServer,
  type TestServer,
} from './helpers.ts';

let server: TestServer;
let admin: Awaited<ReturnType<typeof loginAs>>;

before(async () => {
  server = await startTestServer();
  createUser(server.db, { login: 'admin', role: 'admin' });
  admin = await loginAs(server, 'admin');
});

after(async () => {
  await server.stop();
});

describe('артикулы', () => {
  it('удаляет артикул без следов в учёте', async () => {
    const id = createPart(server.db, 'DEL-1', { name: 'Мусорная деталь' });

    const removed = await admin.del(`/api/items/${id}`);
    assert.equal(removed.status, 200, JSON.stringify(removed.data));

    const check = await admin.get(`/api/items/${id}`);
    assert.equal(check.status, 404);
  });

  it('не удаляет артикул, по которому были движения', async () => {
    const partId = createPart(server.db, 'DEL-2');
    const box = await admin.post('/api/boxes', {
      code: 'DEL-BOX-1',
      lines: [{ itemId: partId, qty: '1' }],
    });
    assert.equal(box.status, 201, JSON.stringify(box.data));

    const removed = await admin.del(`/api/items/${partId}`);
    assert.equal(removed.status, 409);
    assert.match(String(removed.data.error?.message ?? ''), /движения/);
  });

  it('не удаляет деталь, которая входит в спецификацию', async () => {
    const partId = createPart(server.db, 'DEL-3');
    const productId = createProduct(server.db, 'DEL-PROD-1');
    setBomLines(server.db, productId, [[partId, 1000]]);

    const removed = await admin.del(`/api/items/${partId}`);
    assert.equal(removed.status, 409);
    assert.match(String(removed.data.error?.message ?? ''), /спецификаци/i);
  });

  it('не удаляет изделие с заданной спецификацией', async () => {
    const partId = createPart(server.db, 'DEL-4');
    const productId = createProduct(server.db, 'DEL-PROD-2');
    setBomLines(server.db, productId, [[partId, 1000]]);

    const removed = await admin.del(`/api/items/${productId}`);
    assert.equal(removed.status, 409);
    assert.match(String(removed.data.error?.message ?? ''), /спецификация/i);
  });

  it('запрещает удаление кладовщику', async () => {
    const partId = createPart(server.db, 'DEL-5');
    createUser(server.db, { login: 'store-del', role: 'storekeeper' });
    const store = await loginAs(server, 'store-del');

    const removed = await store.del(`/api/items/${partId}`);
    assert.equal(removed.status, 403);
  });

  it('возвращает список категорий', async () => {
    const partId = createPart(server.db, 'CAT-1');
    await admin.patch(`/api/items/${partId}`, { category: 'Крепёж' });

    const response = await admin.get('/api/items/categories');
    assert.equal(response.status, 200);
    const categories = response.data.categories as string[];
    assert.ok(Array.isArray(categories));
    assert.ok(categories.includes('Крепёж'));
  });
});
