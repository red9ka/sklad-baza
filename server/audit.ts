import type { Db } from './db/index.ts';
import { nowIso, run } from './db/index.ts';

export interface AuditEntry {
  userId: number | null;
  action: string;
  entity?: string | null;
  entityId?: string | number | null;
  details?: unknown;
  ip?: string | null;
}

export function audit(db: Db, entry: AuditEntry): void {
  try {
    run(
      db,
      `INSERT INTO audit (ts, user_id, action, entity, entity_id, details, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      nowIso(),
      entry.userId,
      entry.action,
      entry.entity ?? null,
      entry.entityId === undefined || entry.entityId === null ? null : String(entry.entityId),
      entry.details === undefined ? null : JSON.stringify(entry.details),
      entry.ip ?? null,
    );
  } catch (error) {
    // Аудит не должен ломать основную операцию.
    console.error('audit failed:', (error as Error).message);
  }
}
