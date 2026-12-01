import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { get, nowIso, run } from '../db/index.ts';
import {
  createUser,
  loginAs,
  startTestServer,
  TEST_PASSWORD,
  type TestServer,
} from './helpers.ts';

let server: TestServer;

before(async () => {
  server = await startTestServer();
});

after(async () => {
  await server.stop();
});

describe('аутентификация и доступ', () => {
  it('входит по паролю и отдаёт текущего пользователя', async () => {
    createUser(server.db, { login: 'store1', role: 'storekeeper' });
    const client = server.client();
    const response = await client.post('/api/auth/login', { login: 'store1', password: TEST_PASSWORD });
    assert.equal(response.status, 200);
    assert.ok(client.cookie().startsWith('sid='));

    const me = await client.get('/api/auth/me');
    assert.equal(me.status, 200);
    const user = me.data.user as { login: string; role: string };
    assert.equal(user.login, 'store1');
    assert.equal(user.role, 'storekeeper');
  });

  it('без cookie закрывает API и /me отвечает пустым пользователем', async () => {
    const client = server.client();
    const items = await client.get('/api/items');
    assert.equal(items.status, 401);
    const me = await client.get('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.data.user, null);
  });

  it('блокирует вход после 5 неудачных попыток', async () => {
    createUser(server.db, { login: 'lock1', role: 'storekeeper' });
    const client = server.client();
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const response = await client.post('/api/auth/login', { login: 'lock1', password: 'wrong-password' });
      assert.equal(response.status, 401, `попытка ${attempt}`);
    }
    const locked = await client.post('/api/auth/login', { login: 'lock1', password: TEST_PASSWORD });
    assert.equal(locked.status, 429);
    const row = get<{ locked_until: string }>(server.db, 'SELECT locked_until FROM users WHERE login = ?', 'lock1');
    assert.ok(row?.locked_until);
  });

  it('отклоняет запросы без Origin и с чужим Origin', async () => {
    const client = server.client();
    const noOrigin = await client.request('POST', '/api/auth/login', { login: 'x', password: 'y' }, {
      origin: 'null',
    });
    assert.equal(noOrigin.status, 403);

    const foreign = await client.request(
      'POST',
      '/api/auth/login',
      { login: 'x', password: 'y' },
      { origin: 'http://evil.example' },
    );
    assert.equal(foreign.status, 403);

    const valid = await fetch(`${server.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ login: 'x', password: 'y' }),
    });
    assert.equal(valid.status, 403);
  });

  it('разграничивает роли', async () => {
    createUser(server.db, { login: 'admin1', role: 'admin' });
    createUser(server.db, { login: 'store2', role: 'storekeeper' });
    createUser(server.db, { login: 'asm1', role: 'assembler' });

    const store = await loginAs(server, 'store2');
    const denied = await store.post('/api/items', { code: 'X-1', name: 'Тест' });
    assert.equal(denied.status, 403);

    const admin = await loginAs(server, 'admin1');
    const created = await admin.post('/api/items', { code: 'X-1', name: 'Тест', unit: 'шт' });
    assert.equal(created.status, 201);
    const item = created.data.item as { id: number; stock: { availableMilli: number } };
    assert.equal(item.stock.availableMilli, 0);

    const assembler = await loginAs(server, 'asm1');
    const assemblerDenied = await assembler.post('/api/items', { code: 'X-2', name: 'Тест' });
    assert.equal(assemblerDenied.status, 403);
  });

  it('требует смены пароля при первом входе', async () => {
    createUser(server.db, { login: 'fresh1', role: 'storekeeper', mustChange: true });
    const client = server.client();
    const login = await client.post('/api/auth/login', { login: 'fresh1', password: TEST_PASSWORD });
    assert.equal(login.status, 200);

    const blocked = await client.get('/api/items');
    assert.equal(blocked.status, 403);
    assert.equal((blocked.data.error as { code: string }).code, 'PASSWORD_CHANGE_REQUIRED');

    const weak = await client.post('/api/auth/change-password', {
      currentPassword: TEST_PASSWORD,
      newPassword: 'short',
    });
    assert.equal(weak.status, 422);

    const changed = await client.post('/api/auth/change-password', {
      currentPassword: TEST_PASSWORD,
      newPassword: 'BrandNewPass123',
    });
    assert.equal(changed.status, 200);

    const allowed = await client.get('/api/items');
    assert.equal(allowed.status, 200);
  });

  it('завершает сессию по истечении срока', async () => {
    createUser(server.db, { login: 'exp1', role: 'storekeeper' });
    const client = await loginAs(server, 'exp1');
    run(server.db, 'UPDATE sessions SET expires_at = ?', nowIso());
    const response = await client.get('/api/items');
    assert.equal(response.status, 401);
  });

  it('разлогинивает и очищает cookie', async () => {
    createUser(server.db, { login: 'out1', role: 'storekeeper' });
    const client = await loginAs(server, 'out1');
    const logout = await client.post('/api/auth/logout');
    assert.equal(logout.status, 200);
    const afterLogout = await client.get('/api/items');
    assert.equal(afterLogout.status, 401);
  });
});
