import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  defaultBackupSchedule,
  isBackupDue,
  isoWeekday,
  localDateKey,
  matchesDay,
  nextBackupAt,
  validateBackupSchedule,
  type BackupSchedule,
} from '../services/backup-schedule.ts';
import { createUser, loginAs, startTestServer, type TestServer } from './helpers.ts';

// 7 декабря 2026 — понедельник.
const MONDAY = new Date(2026, 11, 7, 10, 0, 0);
const SUNDAY = new Date(2026, 11, 6, 10, 0, 0);

let server: TestServer;

before(async () => {
  server = await startTestServer();
  createUser(server.db, { login: 'admin', role: 'admin' });
});

after(async () => {
  await server.stop();
});

function schedule(overrides: Partial<BackupSchedule>): BackupSchedule {
  return { ...defaultBackupSchedule(server.cfg), ...overrides };
}

describe('расписание резервных копий', () => {
  it('определяет день недели в ISO-нумерации', () => {
    assert.equal(isoWeekday(MONDAY), 1);
    assert.equal(isoWeekday(SUNDAY), 7);
    assert.equal(localDateKey(MONDAY), '2026-12-07');
  });

  it('делает копию каждый день после заданного часа ровно один раз', () => {
    const daily = schedule({ enabled: true, mode: 'daily', hour: 2 });
    assert.equal(isBackupDue(daily, new Date(2026, 11, 7, 1, 59), null), false);
    assert.equal(isBackupDue(daily, new Date(2026, 11, 7, 2, 0), null), true);
    assert.equal(isBackupDue(daily, new Date(2026, 11, 7, 15, 0), '2026-12-07'), false);
    assert.equal(isBackupDue(daily, new Date(2026, 11, 7, 15, 0), '2026-12-06'), true);
    assert.equal(isBackupDue({ ...daily, enabled: false }, new Date(2026, 11, 7, 15, 0), null), false);
  });

  it('учитывает выбранные дни недели', () => {
    const weekdays = schedule({ enabled: true, mode: 'weekdays', weekdays: [1, 3, 5], hour: 2 });
    assert.equal(isBackupDue(weekdays, new Date(2026, 11, 7, 3, 0), null), true); // пн
    assert.equal(isBackupDue(weekdays, new Date(2026, 11, 8, 3, 0), null), false); // вт
    assert.equal(isBackupDue(weekdays, new Date(2026, 11, 9, 3, 0), null), true); // ср
    assert.equal(matchesDay(weekdays, new Date(2026, 11, 13, 3, 0)), false); // вс
  });

  it('поддерживает раз в неделю и раз в месяц', () => {
    const weekly = schedule({ enabled: true, mode: 'weekly', weekday: 7, hour: 2 });
    assert.equal(isBackupDue(weekly, new Date(2026, 11, 6, 3, 0), null), true); // вс
    assert.equal(isBackupDue(weekly, new Date(2026, 11, 7, 3, 0), null), false); // пн

    const monthly = schedule({ enabled: true, mode: 'monthly', dayOfMonth: 15, hour: 2 });
    assert.equal(isBackupDue(monthly, new Date(2026, 11, 15, 3, 0), null), true);
    assert.equal(isBackupDue(monthly, new Date(2026, 11, 16, 3, 0), null), false);
  });

  it('вычисляет ближайшую копию', () => {
    const daily = schedule({ enabled: true, mode: 'daily', hour: 2 });
    const nextDaily = nextBackupAt(daily, new Date(2026, 11, 7, 3, 0));
    assert.equal(nextDaily?.getTime(), new Date(2026, 11, 8, 2, 0).getTime());

    const weekly = schedule({ enabled: true, mode: 'weekly', weekday: 1, hour: 2 });
    const nextWeekly = nextBackupAt(weekly, new Date(2026, 11, 6, 10, 0));
    assert.equal(nextWeekly?.getTime(), new Date(2026, 11, 7, 2, 0).getTime());

    const monthly = schedule({ enabled: true, mode: 'monthly', dayOfMonth: 15, hour: 2 });
    const nextMonthly = nextBackupAt(monthly, new Date(2026, 11, 1, 10, 0));
    assert.equal(nextMonthly?.getTime(), new Date(2026, 11, 15, 2, 0).getTime());

    assert.equal(nextBackupAt({ ...daily, enabled: false }, MONDAY), null);
  });

  it('проверяет настройки и нормализует дни недели', () => {
    const valid = validateBackupSchedule(
      { enabled: true, mode: 'weekdays', hour: 5, weekdays: [5, 1, 3, 3] },
      server.cfg,
    );
    assert.deepEqual(valid.weekdays, [1, 3, 5]);

    assert.throws(() => validateBackupSchedule({ mode: 'hourly' }, server.cfg), /Частота/);
    assert.throws(() => validateBackupSchedule({ mode: 'daily', hour: 24 }, server.cfg), /Час/);
    assert.throws(
      () => validateBackupSchedule({ mode: 'weekdays', weekdays: [] }, server.cfg),
      /день недели/,
    );
    assert.throws(
      () => validateBackupSchedule({ mode: 'monthly', dayOfMonth: 31 }, server.cfg),
      /День месяца/,
    );
  });

  it('сохраняет расписание через API и отдаёт статус', async () => {
    const admin = await loginAs(server, 'admin');
    const saved = await admin.patch('/api/admin/settings', {
      backup: { enabled: true, mode: 'weekly', hour: 4, weekday: 6, weekdays: [6], dayOfMonth: 1 },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));

    const settings = await admin.get('/api/admin/settings');
    const backup = (settings.data.settings as { backup: { schedule: BackupSchedule; nextRunAt: string | null; keepDays: number } }).backup;
    assert.equal(backup.schedule.mode, 'weekly');
    assert.equal(backup.schedule.weekday, 6);
    assert.ok(backup.nextRunAt);

    const status = await admin.get('/api/admin/backup');
    const statusData = status.data as { status: { schedule: BackupSchedule } };
    assert.equal(statusData.status.schedule.mode, 'weekly');

    const invalid = await admin.patch('/api/admin/settings', {
      backup: { enabled: true, mode: 'weekdays', hour: 4, weekdays: [] },
    });
    assert.equal(invalid.status, 400);
  });
});
