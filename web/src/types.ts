export type Role = 'admin' | 'storekeeper' | 'assembler';

export interface User {
  id: number;
  login: string;
  fullName: string;
  role: Role;
  mustChangePassword: boolean;
}

export interface LabelConfig {
  widthMm: number;
  heightMm: number;
  cols: number;
  rows: number;
  marginTopMm: number;
  marginLeftMm: number;
  gapMm: number;
  showCode: boolean;
  showLocation: boolean;
  showLines: boolean;
  showUrl: boolean;
  gridEnabled: boolean;
  gridWidthMm: number;
  gridColor: string;
  gridTop: boolean;
  gridRight: boolean;
  gridBottom: boolean;
  gridLeft: boolean;
}

export interface Meta {
  app: {
    version: string;
    companyName: string;
    timezone: string;
    label: LabelConfig;
    baseUrl: string;
    build?: {
      version: string;
      revision: string | null;
      builtAt: string | null;
    };
    serverStartedAt?: string;
  };
  user: User;
}

export interface Stock {
  onHandMilli: number;
  reservedMilli: number;
  availableMilli: number;
}

export interface Item {
  id: number;
  code: string;
  name: string;
  unit: string;
  category: string | null;
  minQtyMilli: number;
  priceCents: number;
  kind: 'part' | 'product';
  qtyOnHandMilli: number;
  isArchived: boolean;
  stock: Stock;
  boxCount: number;
}

export interface BomLine {
  componentItemId: number;
  code: string;
  name: string;
  unit: string;
  qtyPerUnitMilli: number;
}

export interface ItemDetail extends Item {
  boxes: { id: number; code: string; location: string | null; qtyMilli: number; status: string }[];
  bom: BomLine[];
  usedIn: { productId: number; code: string; name: string }[];
}

export interface BoxLine {
  itemId: number;
  code: string;
  name: string;
  unit: string;
  qtyMilli: number;
}

export interface Box {
  id: number;
  code: string;
  token: string;
  location: string | null;
  status: 'active' | 'closed' | 'scrapped';
  note: string | null;
  createdAt: string;
  closedAt: string | null;
  createdByName: string | null;
  lines: BoxLine[];
  lineCount: number;
  totalQtyMilli: number;
}

export interface BoxListItem {
  id: number;
  code: string;
  token: string;
  location: string | null;
  status: 'active' | 'closed' | 'scrapped';
  lineCount: number;
  totalQtyMilli: number;
  createdAt: string;
}

export type MovementKind =
  | 'receipt'
  | 'issue'
  | 'move'
  | 'assembly_writeoff'
  | 'assembly_receipt'
  | 'adjustment'
  | 'reversal';

export interface Movement {
  id: number;
  ts: string;
  txnId: string;
  kind: MovementKind;
  qtyMilli: number;
  itemId: number | null;
  itemCode: string | null;
  itemName: string | null;
  itemUnit: string | null;
  boxId: number | null;
  boxCode: string | null;
  boxLocation: string | null;
  orderId: number | null;
  orderNumber: string | null;
  userId: number | null;
  userLogin: string | null;
  userName: string | null;
  reversesId: number | null;
  reversed: boolean;
  comment: string | null;
  meta: { from?: string | null; to?: string | null; originalTxn?: string; originalKind?: string } | null;
}

export interface OrderNeed {
  itemId: number;
  code: string;
  name: string;
  unit: string;
  perUnitMilli: number;
  requiredMilli: number;
  onHandMilli: number;
  reservedOtherMilli: number;
  availableMilli: number;
  shortageMilli: number;
}

export type OrderStatus = 'reserved' | 'in_progress' | 'done' | 'cancelled';

export interface Order {
  id: number;
  number: string;
  status: OrderStatus;
  productItemId: number;
  productCode: string;
  productName: string;
  productUnit: string;
  qtyPlannedMilli: number;
  qtyDoneMilli: number;
  remainingMilli: number;
  createdAt: string;
  dueDate: string | null;
  comment: string | null;
  createdByName: string | null;
  needs: OrderNeed[];
}

export interface StockReportRow {
  id: number;
  code: string;
  name: string;
  unit: string;
  category: string | null;
  onHandMilli: number;
  reservedMilli: number;
  availableMilli: number;
  minQtyMilli: number;
  deficit: boolean;
  priceCents: number;
  valueCents: number;
}

export interface BoxesReportRow {
  id: number;
  code: string;
  token: string;
  location: string | null;
  status: string;
  lineCount: number;
  totalQtyMilli: number;
  contents: string;
  createdAt: string;
}

export interface AssemblyReportRow {
  id: number;
  number: string;
  product: string;
  status: string;
  qtyPlannedMilli: number;
  qtyDoneMilli: number;
  remainingMilli: number;
  dueDate: string | null;
  createdAt: string;
  shortages: string;
}

export interface LabelData {
  token: string;
  code: string;
  location: string | null;
  lines: { code: string; name: string; qtyText: string }[];
  totalText: string;
  url: string;
}

export interface AdminUser {
  id: number;
  login: string;
  fullName: string;
  role: Role;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  createdAt: string;
}

export interface AuditEntry {
  id: number;
  ts: string;
  action: string;
  entity: string | null;
  entityId: string | null;
  details: unknown;
  ip: string | null;
  login: string | null;
  userName: string | null;
}

export interface BackupInfo {
  fileName: string;
  sizeBytes: number;
  createdAt: string;
}

export type BackupMode = 'daily' | 'weekdays' | 'weekly' | 'monthly';

export interface BackupSchedule {
  enabled: boolean;
  mode: BackupMode;
  hour: number;
  weekdays: number[];
  weekday: number;
  dayOfMonth: number;
}

export interface BackupStatus {
  schedule: BackupSchedule;
  keepDays: number;
  lastRun: string | null;
  nextRunAt: string | null;
}

export interface AppSettings {
  companyName: string;
  baseUrl: string;
  timezone: string;
  sessionTtlHours: number;
  label: LabelConfig;
  backup: BackupStatus;
}

export interface Shortage {
  code: string;
  name: string;
  unit: string;
  requiredMilli: number;
  availableMilli: number;
  shortageMilli: number;
}
