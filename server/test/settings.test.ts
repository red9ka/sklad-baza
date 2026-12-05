import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { setSetting } from '../db/index.ts';
import { createUser, loginAs, startTestServer, type TestServer } from './helpers.ts';

let server: TestServer;
let admin: Awaited<ReturnType<typeof loginAs>>;

interface LabelDto {
  widthMm: number;
  heightMm: number;
  cols: number;
  rows: number;
  marginTopMm: number;
  marginLeftMm: number;
  gapMm: number;
  gridEnabled: boolean;
  gridWidthMm: number;
  gridColor: string;
  gridTop: boolean;
  gridRight: boolean;
  gridBottom: boolean;
  gridLeft: boolean;
}

before(async () => {
  server = await startTestServer();
  createUser(server.db, { login: 'admin', role: 'admin' });
  admin = await loginAs(server, 'admin');
});

after(async () => {
  await server.stop();
});

async function readLabel(): Promise<LabelDto> {
  const response = await admin.get('/api/admin/settings');
  assert.equal(response.status, 200, JSON.stringify(response.data));
  return (response.data.settings as { label: LabelDto }).label;
}

describe('настройки этикеток', () => {
  it('сохраняет размеры с точностью до десятых', async () => {
    const response = await admin.patch('/api/admin/settings', {
      label: {
        widthMm: 64.5,
        heightMm: 33.3,
        marginTopMm: 4.2,
        marginLeftMm: 5.7,
        gapMm: 1.6,
        cols: 3,
        rows: 8,
      },
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));

    const label = await readLabel();
    assert.equal(label.widthMm, 64.5);
    assert.equal(label.heightMm, 33.3);
    assert.equal(label.marginTopMm, 4.2);
    assert.equal(label.marginLeftMm, 5.7);
    assert.equal(label.gapMm, 1.6);
  });

  it('округляет до десятых, а не до целых', async () => {
    const response = await admin.patch('/api/admin/settings', {
      label: { widthMm: 64.46, gapMm: 1.04 },
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));

    const label = await readLabel();
    assert.equal(label.widthMm, 64.5);
    assert.equal(label.gapMm, 1);
  });

  it('сохраняет настройки сетки и внешние линии', async () => {
    const response = await admin.patch('/api/admin/settings', {
      label: {
        gridEnabled: true,
        gridWidthMm: 0.2,
        gridColor: '#DC2626',
        gridTop: true,
        gridRight: false,
        gridBottom: true,
        gridLeft: false,
      },
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));

    const label = await readLabel();
    assert.equal(label.gridEnabled, true);
    assert.equal(label.gridWidthMm, 0.2);
    assert.equal(label.gridColor, '#dc2626');
    assert.equal(label.gridTop, true);
    assert.equal(label.gridRight, false);
    assert.equal(label.gridBottom, true);
    assert.equal(label.gridLeft, false);
  });

  it('не принимает неизвестный цвет линий', async () => {
    const response = await admin.patch('/api/admin/settings', {
      label: { gridColor: 'red' },
    });
    assert.equal(response.status, 400);
    assert.match(String(response.data.error?.message ?? ''), /Цвет линий/);
  });

  it('не принимает толщину линии вне диапазона', async () => {
    const response = await admin.patch('/api/admin/settings', {
      label: { gridWidthMm: 5 },
    });
    assert.equal(response.status, 400);
    assert.match(String(response.data.error?.message ?? ''), /Толщина линии/);
  });

  it('не принимает нецелое число колонок', async () => {
    const response = await admin.patch('/api/admin/settings', {
      label: { cols: 2.5 },
    });
    assert.equal(response.status, 400);
    assert.match(String(response.data.error?.message ?? ''), /Колонок/);
  });

  it('дополняет старые настройки параметрами сетки по умолчанию', async () => {
    setSetting(
      server.db,
      'label_config',
      JSON.stringify({
        widthMm: 60,
        heightMm: 30,
        cols: 2,
        rows: 5,
        marginTopMm: 3,
        marginLeftMm: 3,
        gapMm: 1,
        showCode: true,
        showLocation: true,
        showLines: true,
        showUrl: false,
      }),
    );

    const label = await readLabel();
    assert.equal(label.widthMm, 60);
    assert.equal(label.cols, 2);
    assert.equal(label.gridEnabled, false);
    assert.equal(label.gridWidthMm, 0.1);
    assert.equal(label.gridColor, '#64748b');
    assert.equal(label.gridTop, false);
  });

  it('отдаёт параметры сетки клиенту через /api/meta', async () => {
    const response = await admin.get('/api/meta');
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const label = (response.data.app as { label: LabelDto }).label;
    assert.equal(typeof label.gridEnabled, 'boolean');
    assert.equal(typeof label.gridWidthMm, 'number');
    assert.match(label.gridColor, /^#[0-9a-f]{6}$/);
    assert.equal(typeof label.gridLeft, 'boolean');
  });

  it('запрещает менять настройки не администратору', async () => {
    createUser(server.db, { login: 'store-set', role: 'storekeeper' });
    const store = await loginAs(server, 'store-set');

    const response = await store.patch('/api/admin/settings', { label: { widthMm: 50 } });
    assert.equal(response.status, 403);
  });
});
