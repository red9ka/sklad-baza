import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { createApp } from '../app.ts';
import { loadConfig, type AppConfig } from '../config.ts';
import { nowIso, openDatabase, run, type Db } from '../db/index.ts';
import { hashPassword } from '../security.ts';
import type { Role } from '../auth.ts';

export interface TestServer {
  db: Db;
  cfg: AppConfig;
  baseUrl: string;
  client: () => TestClient;
  stop: () => Promise<void>;
}

export interface ApiResponse {
  status: number;
  // В тестах ответ разбирается точечно, поэтому допускаем any.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
}

export interface TestClient {
  request: (method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<ApiResponse>;
  get: (path: string, headers?: Record<string, string>) => Promise<ApiResponse>;
  post: (path: string, body?: unknown, headers?: Record<string, string>) => Promise<ApiResponse>;
  patch: (path: string, body?: unknown) => Promise<ApiResponse>;
  put: (path: string, body?: unknown) => Promise<ApiResponse>;
  del: (path: string) => Promise<ApiResponse>;
  cookie: () => string;
}

export async function startTestServer(): Promise<TestServer> {
  const dir = mkdtempSync(path.join(tmpdir(), 'sklad-baza-test-'));
  const previous = process.env.SKLAD_BAZA_DATA_DIR;
  process.env.SKLAD_BAZA_DATA_DIR = dir;
  let cfg: AppConfig;
  try {
    cfg = loadConfig(process.cwd());
  } finally {
    if (previous === undefined) delete process.env.SKLAD_BAZA_DATA_DIR;
    else process.env.SKLAD_BAZA_DATA_DIR = previous;
  }
  cfg.port = 0;
  cfg.host = '127.0.0.1';
  cfg.webDist = path.join(dir, 'no-web');
  cfg.backup = { enabled: false, keepDays: 30, hour: 2 };
  cfg.isProduction = false;

  const db = openDatabase(cfg);
  const app = createApp({ db, cfg });
  const server: Server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    db,
    cfg,
    baseUrl,
    client: () => makeClient(baseUrl),
    stop: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export function makeClient(baseUrl: string): TestClient {
  let cookie = '';
  const request = async (
    method: string,
    urlPath: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<ApiResponse> => {
    const hasBody = body !== undefined;
    const response = await fetch(baseUrl + urlPath, {
      method,
      headers: {
        origin: baseUrl,
        ...(hasBody ? { 'content-type': 'application/json' } : {}),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      body: hasBody ? JSON.stringify(body) : undefined,
    });
    for (const raw of response.headers.getSetCookie()) {
      const pair = raw.split(';')[0];
      if (pair) cookie = pair;
    }
    const text = await response.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text };
    }
    return { status: response.status, data: data as ApiResponse['data'] };
  };
  return {
    request,
    get: (urlPath, headers) => request('GET', urlPath, undefined, headers),
    post: (urlPath, body, headers) => request('POST', urlPath, body, headers),
    patch: (urlPath, body) => request('PATCH', urlPath, body),
    put: (urlPath, body) => request('PUT', urlPath, body),
    del: (urlPath) => request('DELETE', urlPath),
    cookie: () => cookie,
  };
}

export const TEST_PASSWORD = 'TestPassw0rd!';

export function createUser(
  db: Db,
  options: { login: string; role?: Role; fullName?: string; password?: string; mustChange?: boolean },
): number {
  const { hash, salt } = hashPassword(options.password ?? TEST_PASSWORD);
  const now = nowIso();
  return run(
    db,
    `INSERT INTO users (login, full_name, role, password_hash, password_salt, must_change_password, is_active, failed_attempts, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
    options.login,
    options.fullName ?? options.login,
    options.role ?? 'storekeeper',
    hash,
    salt,
    options.mustChange ? 1 : 0,
    now,
    now,
  ).lastInsertRowid;
}

export async function loginAs(
  server: TestServer,
  login: string,
  password = TEST_PASSWORD,
): Promise<TestClient> {
  const client = server.client();
  const response = await client.post('/api/auth/login', { login, password });
  if (response.status !== 200) {
    throw new Error(`login failed for ${login}: ${response.status} ${JSON.stringify(response.data)}`);
  }
  return client;
}

export function createPart(
  db: Db,
  code: string,
  options: { name?: string; unit?: string; minQtyMilli?: number; priceCents?: number } = {},
): number {
  const now = nowIso();
  return run(
    db,
    `INSERT INTO items (code, name, unit, category, min_qty_milli, price_cents, kind, qty_on_hand_milli, is_archived, created_at, updated_at)
     VALUES (?, ?, ?, NULL, ?, ?, 'part', 0, 0, ?, ?)`,
    code,
    options.name ?? `Деталь ${code}`,
    options.unit ?? 'шт',
    options.minQtyMilli ?? 0,
    options.priceCents ?? 0,
    now,
    now,
  ).lastInsertRowid;
}

export function createProduct(db: Db, code: string, name = `Изделие ${code}`): number {
  const now = nowIso();
  return run(
    db,
    `INSERT INTO items (code, name, unit, category, min_qty_milli, price_cents, kind, qty_on_hand_milli, is_archived, created_at, updated_at)
     VALUES (?, ?, 'шт', NULL, 0, 0, 'product', 0, 0, ?, ?)`,
    code,
    name,
    now,
    now,
  ).lastInsertRowid;
}

export function setBomLines(db: Db, productId: number, lines: [number, number][]): void {
  for (const [componentId, qtyMilli] of lines) {
    run(
      db,
      'INSERT INTO bom_lines (product_item_id, component_item_id, qty_per_unit_milli) VALUES (?, ?, ?)',
      productId,
      componentId,
      qtyMilli,
    );
  }
}

export function boxState(db: Db, boxId: number): Map<number, number> {
  const rows = db
    .prepare('SELECT item_id, qty_milli FROM box_items WHERE box_id = ?')
    .all(boxId) as { item_id: number; qty_milli: number }[];
  const map = new Map<number, number>();
  for (const row of rows) map.set(Number(row.item_id), Number(row.qty_milli));
  return map;
}

export function ledgerSum(db: Db, boxId: number): number {
  const row = db
    .prepare('SELECT COALESCE(SUM(qty_milli), 0) AS total FROM movements WHERE box_id = ?')
    .get(boxId) as { total: number };
  return Number(row.total);
}
