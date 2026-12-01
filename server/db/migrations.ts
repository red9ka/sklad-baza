export interface Migration {
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    name: '001_init',
    sql: `
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  login TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'storekeeper', 'assembler')),
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 1 CHECK (must_change_password IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

CREATE TABLE items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'шт',
  category TEXT,
  min_qty_milli INTEGER NOT NULL DEFAULT 0 CHECK (min_qty_milli >= 0),
  price_cents INTEGER NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  kind TEXT NOT NULL DEFAULT 'part' CHECK (kind IN ('part', 'product')),
  qty_on_hand_milli INTEGER NOT NULL DEFAULT 0 CHECK (qty_on_hand_milli >= 0),
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (kind = 'product' OR qty_on_hand_milli = 0)
);
CREATE INDEX idx_items_kind ON items(kind);
CREATE INDEX idx_items_category ON items(category);

CREATE TABLE boxes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  token TEXT NOT NULL UNIQUE,
  location TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed', 'scrapped')),
  note TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  closed_at TEXT
);
CREATE INDEX idx_boxes_status ON boxes(status);
CREATE INDEX idx_boxes_created ON boxes(created_at);

CREATE TABLE box_items (
  box_id INTEGER NOT NULL REFERENCES boxes(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES items(id),
  qty_milli INTEGER NOT NULL CHECK (qty_milli > 0),
  PRIMARY KEY (box_id, item_id)
);
CREATE INDEX idx_box_items_item ON box_items(item_id);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT NOT NULL UNIQUE,
  product_item_id INTEGER NOT NULL REFERENCES items(id),
  qty_planned_milli INTEGER NOT NULL CHECK (qty_planned_milli > 0),
  qty_done_milli INTEGER NOT NULL DEFAULT 0 CHECK (qty_done_milli >= 0),
  status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'in_progress', 'done', 'cancelled')),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  due_date TEXT,
  comment TEXT,
  CHECK (qty_done_milli <= qty_planned_milli)
);

CREATE TABLE bom_lines (
  product_item_id INTEGER NOT NULL REFERENCES items(id),
  component_item_id INTEGER NOT NULL REFERENCES items(id),
  qty_per_unit_milli INTEGER NOT NULL CHECK (qty_per_unit_milli > 0),
  PRIMARY KEY (product_item_id, component_item_id),
  CHECK (product_item_id <> component_item_id)
);
CREATE INDEX idx_bom_component ON bom_lines(component_item_id);

CREATE TABLE movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  txn_id TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('receipt', 'issue', 'move', 'assembly_writeoff', 'assembly_receipt', 'adjustment', 'reversal')),
  item_id INTEGER REFERENCES items(id),
  qty_milli INTEGER NOT NULL DEFAULT 0,
  box_id INTEGER REFERENCES boxes(id),
  order_id INTEGER REFERENCES orders(id),
  reverses_id INTEGER REFERENCES movements(id),
  comment TEXT,
  meta TEXT
);
CREATE INDEX idx_movements_ts ON movements(ts DESC);
CREATE INDEX idx_movements_item ON movements(item_id);
CREATE INDEX idx_movements_box ON movements(box_id);
CREATE INDEX idx_movements_txn ON movements(txn_id);
CREATE INDEX idx_movements_order ON movements(order_id);

CREATE TRIGGER movements_no_update BEFORE UPDATE ON movements
BEGIN
  SELECT RAISE(ABORT, 'Журнал движений неизменяем: используйте сторно');
END;

CREATE TRIGGER movements_no_delete BEFORE DELETE ON movements
BEGIN
  SELECT RAISE(ABORT, 'Журнал движений неизменяем: используйте сторно');
END;

CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  details TEXT,
  ip TEXT
);
CREATE INDEX idx_audit_ts ON audit(ts DESC);
CREATE INDEX idx_audit_user ON audit(user_id);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT INTO settings (key, value) VALUES
  ('timezone', 'Asia/Krasnoyarsk'),
  ('base_url', ''),
  ('session_ttl_hours', '12'),
  ('company_name', 'Склад');
`,
  },
];
