import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { all, get, run } from '../db/index.ts';
import {
  boxState,
  createPart,
  createUser,
  ledgerSum,
  loginAs,
  startTestServer,
  type TestClient,
  type TestServer,
} from './helpers.ts';

let server: TestServer;
let admin: TestClient;

before(async () => {
  server = await startTestServer();
  createUser(server.db, { login: 'admin', role: 'admin' });
  createUser(server.db, { login: 'store-j', role: 'storekeeper' });
  admin = await loginAs(server, 'admin');
});

after(async () => {
  await server.stop();
});

interface BoxResponse {
  box: { id: number; token: string; lines: { itemId: number; qtyMilli: number }[] };
}

async function makeBox(code: string, itemId: number, qty: string): Promise<number> {
  const response = await admin.post('/api/boxes', {
    code,
    lines: [{ itemId, qty }],
  });
  assert.equal(response.status, 201, JSON.stringify(response.data));
  return (response.data as BoxResponse).box.id;
}

function boxTxn(boxId: number, kind: string): string {
  const row = get<{ txn_id: string }>(
    server.db,
    'SELECT txn_id FROM movements WHERE box_id = ? AND kind = ? ORDER BY id LIMIT 1',
    boxId,
    kind,
  );
  assert.ok(row?.txn_id, `нет движения ${kind} у коробки ${boxId}`);
  return row.txn_id;
}

describe('журнал движений и сторно', () => {
  it('не позволяет изменить или удалить запись журнала', async () => {
    const part = createPart(server.db, 'J-IMMUT');
    await makeBox('J-BOX-IMMUT', part, '1');
    assert.throws(() => {
      run(server.db, 'UPDATE movements SET qty_milli = 0 WHERE id = (SELECT MIN(id) FROM movements)');
    }, /неизменяем/);
    assert.throws(() => {
      run(server.db, 'DELETE FROM movements WHERE id = (SELECT MIN(id) FROM movements)');
    }, /неизменяем/);
  });

  it('отменяет приход сторно и не даёт отменить дважды', async () => {
    const part = createPart(server.db, 'J-RCPT');
    const boxId = await makeBox('J-BOX-1', part, '5');
    const txn = boxTxn(boxId, 'receipt');

    const reversed = await admin.post(`/api/movements/txn/${txn}/reverse`);
    assert.equal(reversed.status, 200, JSON.stringify(reversed.data));
    assert.equal(boxState(server.db, boxId).get(part), undefined);
    assert.equal(ledgerSum(server.db, boxId), 0);

    const again = await admin.post(`/api/movements/txn/${txn}/reverse`);
    assert.equal(again.status, 409);

    const journal = await admin.get(`/api/movements?boxId=${boxId}`);
    const rows = journal.data.movements as { kind: string; reversesId: number | null; reversed: boolean }[];
    assert.equal(rows.length, 2);
    assert.equal(rows[0]?.kind, 'reversal');
    assert.equal(rows[0]?.reversesId, (rows[1] as unknown as { id: number }).id);
    assert.equal(rows[1]?.reversed, true);
  });

  it('не даёт отменить сторно', async () => {
    const part = createPart(server.db, 'J-REV');
    const boxId = await makeBox('J-BOX-2', part, '3');
    const txn = boxTxn(boxId, 'receipt');
    const reversed = await admin.post(`/api/movements/txn/${txn}/reverse`);
    assert.equal(reversed.status, 200);
    const reversalTxn = (reversed.data as { txnId: string }).txnId;
    const second = await admin.post(`/api/movements/txn/${reversalTxn}/reverse`);
    assert.equal(second.status, 409);
  });

  it('отменяет расход, возвращая детали в коробку', async () => {
    const part = createPart(server.db, 'J-ISSUE');
    const boxId = await makeBox('J-BOX-3', part, '10');
    const issued = await admin.post(`/api/boxes/${boxId}/issue`, {
      lines: [{ itemId: part, qty: '4' }],
    });
    assert.equal(issued.status, 200);
    assert.equal(boxState(server.db, boxId).get(part), 6000);

    const txn = boxTxn(boxId, 'issue');
    const reversed = await admin.post(`/api/movements/txn/${txn}/reverse`);
    assert.equal(reversed.status, 200, JSON.stringify(reversed.data));
    assert.equal(boxState(server.db, boxId).get(part), 10000);
    assert.equal(ledgerSum(server.db, boxId), 10000);
  });

  it('не отменяет приход, если детали уже израсходованы', async () => {
    const part = createPart(server.db, 'J-SHORT');
    const boxId = await makeBox('J-BOX-4', part, '10');
    const txn = boxTxn(boxId, 'receipt');
    await admin.post(`/api/boxes/${boxId}/issue`, { lines: [{ itemId: part, qty: '6' }] });

    const reversed = await admin.post(`/api/movements/txn/${txn}/reverse`);
    assert.equal(reversed.status, 409);
    assert.equal(boxState(server.db, boxId).get(part), 4000);

    const reversals = all(
      server.db,
      "SELECT id FROM movements WHERE box_id = ? AND kind = 'reversal'",
      boxId,
    );
    assert.equal(reversals.length, 0);
  });

  it('отказывает в сторно кладовщику и по неизвестной операции', async () => {
    const part = createPart(server.db, 'J-ACL');
    const boxId = await makeBox('J-BOX-5', part, '1');
    const txn = boxTxn(boxId, 'receipt');

    const store = await loginAs(server, 'store-j');
    const denied = await store.post(`/api/movements/txn/${txn}/reverse`);
    assert.equal(denied.status, 403);

    const missing = await admin.post('/api/movements/txn/00000000-0000-0000-0000-000000000000/reverse');
    assert.equal(missing.status, 404);
  });
});
