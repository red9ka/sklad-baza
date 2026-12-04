import { useState } from 'react';
import { ApiError, api, get, patch, post } from '../api';
import { useAuth } from '../auth';
import { Badge, Button, Empty, ErrorBox, Field, Modal, Notice, PageHeader, Spinner, Tabs } from '../components/UI';
import { BACKUP_MODE_LABELS, ROLE_LABELS, WEEKDAYS } from '../dictionary';
import { formatBytes, formatDateTime } from '../format';
import { useFetch } from '../hooks';
import type {
  AdminUser,
  AppSettings,
  AuditEntry,
  BackupInfo,
  BackupSchedule,
  BackupStatus,
  LabelConfig,
  Role,
} from '../types';

type AdminTab = 'import' | 'audit' | 'users' | 'backup' | 'settings';

export function Admin() {
  const [tab, setTab] = useState<AdminTab>('import');

  return (
    <div>
      <PageHeader title="Администрирование" subtitle="Пользователи, импорт, резервные копии и настройки" />
      <Tabs
        tabs={[
          { id: 'import', label: 'Импорт Excel' },
          { id: 'audit', label: 'Аудит' },
          { id: 'users', label: 'Пользователи' },
          { id: 'backup', label: 'Бэкапы' },
          { id: 'settings', label: 'Настройки' },
        ]}
        active={tab}
        onChange={setTab}
      />
      {tab === 'import' ? <ImportTab /> : null}
      {tab === 'audit' ? <AuditTab /> : null}
      {tab === 'users' ? <UsersTab /> : null}
      {tab === 'backup' ? <BackupTab /> : null}
      {tab === 'settings' ? <SettingsTab /> : null}
    </div>
  );
}

function UsersTab() {
  const { timezone } = useAuth();
  const state = useFetch(() => get<{ users: AdminUser[] }>('/api/admin/users'), []);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [credentials, setCredentials] = useState<{ login: string; password: string } | null>(null);
  const [error, setError] = useState<unknown>(null);

  const resetPassword = async (user: AdminUser): Promise<void> => {
    if (!window.confirm(`Сбросить пароль пользователя ${user.login}?`)) return;
    setError(null);
    try {
      const response = await post<{ tempPassword: string }>(`/api/admin/users/${user.id}/reset-password`);
      setCredentials({ login: user.login, password: response.tempPassword });
      state.reload();
    } catch (cause) {
      setError(cause);
    }
  };

  const unlock = async (user: AdminUser): Promise<void> => {
    setError(null);
    try {
      await post(`/api/admin/users/${user.id}/unlock`);
      state.reload();
    } catch (cause) {
      setError(cause);
    }
  };

  const users = state.data?.users ?? [];

  return (
    <div>
      <div className="row" style={{ marginBottom: 12 }}>
        <Button variant="primary" onClick={() => setCreating(true)}>
          Добавить пользователя
        </Button>
        <span className="muted small">Всего учётных записей: {users.length}</span>
      </div>

      {credentials ? (
        <Notice tone="ok">
          Пароль для <strong>{credentials.login}</strong>:{' '}
          <span className="mono" style={{ fontSize: 16 }}>
            {credentials.password}
          </span>
          <br />
          Передайте его сотруднику — он сменит пароль при первом входе. Пароль больше не покажется.
        </Notice>
      ) : null}
      {error ? <ErrorBox error={error} /> : null}

      {state.loading ? <Spinner /> : null}
      {state.error ? <ErrorBox error={state.error} onRetry={state.reload} /> : null}

      {!state.loading && !state.error ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Логин</th>
                <th>ФИО</th>
                <th>Роль</th>
                <th>Статус</th>
                <th>Последний вход</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id}>
                  <td className="mono">{user.login}</td>
                  <td>{user.fullName}</td>
                  <td>{ROLE_LABELS[user.role]}</td>
                  <td>
                    {user.isActive ? <Badge tone="ok">активен</Badge> : <Badge tone="danger">отключён</Badge>}
                    {user.mustChangePassword ? (
                      <Badge tone="warn">
                        <span style={{ marginLeft: 4 }}>сменить пароль</span>
                      </Badge>
                    ) : null}
                    {user.lockedUntil ? <Badge tone="warn">заблокирован</Badge> : null}
                  </td>
                  <td className="small muted">
                    {user.lastLoginAt ? formatDateTime(user.lastLoginAt, timezone) : '—'}
                  </td>
                  <td className="right">
                    <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                      <button type="button" className="link" onClick={() => setEditing(user)}>
                        Изменить
                      </button>
                      <button type="button" className="link" onClick={() => resetPassword(user)}>
                        Сбросить пароль
                      </button>
                      {user.lockedUntil ? (
                        <button type="button" className="link" onClick={() => unlock(user)}>
                          Разблокировать
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {creating ? (
        <CreateUserModal
          onClose={() => setCreating(false)}
          onCreated={(login, password) => {
            setCreating(false);
            setCredentials({ login, password });
            state.reload();
          }}
        />
      ) : null}

      {editing ? (
        <EditUserModal
          user={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            state.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function CreateUserModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (login: string, password: string) => void;
}) {
  const [login, setLogin] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<Role>('storekeeper');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const response = await post<{ user: AdminUser; tempPassword: string }>('/api/admin/users', {
        login,
        fullName,
        role,
      });
      onCreated(response.user.login, response.tempPassword);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Новый пользователь"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Отмена</Button>
          <Button variant="primary" onClick={submit} disabled={busy || !login || !fullName}>
            {busy ? 'Создаём…' : 'Создать'}
          </Button>
        </>
      }
    >
      <div className="stack">
        <Field label="Логин" hint="Латиница, 3–32 символа: буквы, цифры, точка, дефис" required>
          <input value={login} onChange={(event) => setLogin(event.target.value.toLowerCase())} />
        </Field>
        <Field label="ФИО" required>
          <input value={fullName} onChange={(event) => setFullName(event.target.value)} />
        </Field>
        <Field label="Роль">
          <select value={role} onChange={(event) => setRole(event.target.value as Role)}>
            {Object.entries(ROLE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        {error ? <ErrorBox error={error} /> : null}
        <p className="muted small">Пароль будет сгенерирован и показан один раз.</p>
      </div>
    </Modal>
  );
}

function EditUserModal({
  user,
  onClose,
  onSaved,
}: {
  user: AdminUser;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [fullName, setFullName] = useState(user.fullName);
  const [role, setRole] = useState<Role>(user.role);
  const [isActive, setIsActive] = useState(user.isActive);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const save = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await patch(`/api/admin/users/${user.id}`, { fullName, role, isActive });
      onSaved();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Пользователь ${user.login}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Отмена</Button>
          <Button variant="primary" onClick={save} disabled={busy || !fullName}>
            {busy ? 'Сохраняем…' : 'Сохранить'}
          </Button>
        </>
      }
    >
      <div className="stack">
        <Field label="ФИО" required>
          <input value={fullName} onChange={(event) => setFullName(event.target.value)} />
        </Field>
        <Field label="Роль">
          <select value={role} onChange={(event) => setRole(event.target.value as Role)}>
            {Object.entries(ROLE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <label className="row" style={{ gap: 8 }}>
          <input
            type="checkbox"
            checked={isActive}
            style={{ width: 'auto', minHeight: 'auto' }}
            onChange={(event) => setIsActive(event.target.checked)}
          />
          Учётная запись активна
        </label>
        {error ? <ErrorBox error={error} /> : null}
      </div>
    </Modal>
  );
}

function ImportTab() {
  const [file, setFile] = useState<File | null>(null);
  const [createMissing, setCreateMissing] = useState(true);
  const [summary, setSummary] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ sheet: string; row: number; message: string }[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const upload = async (): Promise<void> => {
    if (!file) return;
    setBusy(true);
    setError(null);
    setSummary(null);
    setErrors(null);
    try {
      const buffer = await file.arrayBuffer();
      const response = await api<{ summary: Record<string, number> }>(
        `/api/admin/import?createMissingBoxes=${createMissing ? '1' : '0'}`,
        {
          method: 'POST',
          raw: buffer,
          headers: { 'content-type': 'application/octet-stream' },
        },
      );
      setSummary(
        `Артикулов создано: ${response.summary.itemsCreated ?? 0}, обновлено: ${
          response.summary.itemsUpdated ?? 0
        }. Коробок создано: ${response.summary.boxesCreated ?? 0}. Строк остатков: ${
          response.summary.linesReceived ?? 0
        }.`,
      );
    } catch (cause) {
      setError(cause);
      if (cause instanceof ApiError) {
        const details = cause.details as { errors?: { sheet: string; row: number; message: string }[] } | null;
        if (details?.errors) setErrors(details.errors);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ maxWidth: 760 }}>
      <div className="card stack">
        <p>
          Импорт атомарный: если в файле есть ошибка, не сохраняется ничего. Шаблон — два листа:{' '}
          «Артикулы» и «Остатки».
        </p>
        <p>
          <a className="btn" href="/api/admin/import/template">
            Скачать шаблон .xlsx
          </a>
        </p>
        <Field label="Файл .xlsx">
          <input
            type="file"
            accept=".xlsx"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </Field>
        <label className="row" style={{ gap: 8 }}>
          <input
            type="checkbox"
            checked={createMissing}
            style={{ width: 'auto', minHeight: 'auto' }}
            onChange={(event) => setCreateMissing(event.target.checked)}
          />
          Создавать отсутствующие коробки из листа «Остатки»
        </label>
        <div className="row">
          <Button variant="primary" onClick={upload} disabled={busy || !file}>
            {busy ? 'Импортируем…' : 'Загрузить и импортировать'}
          </Button>
          {file ? <span className="muted small">{file.name}</span> : null}
        </div>
        {summary ? <Notice tone="ok">{summary}</Notice> : null}
        {error ? <ErrorBox error={error} /> : null}
        {errors ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Лист</th>
                  <th className="num">Строка</th>
                  <th>Ошибка</th>
                </tr>
              </thead>
              <tbody>
                {errors.map((row, index) => (
                  <tr key={`${row.sheet}-${row.row}-${index}`}>
                    <td>{row.sheet}</td>
                    <td className="num">{row.row}</td>
                    <td>{row.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function describeSchedule(schedule: BackupSchedule): string {
  const weekdayLabel = (value: number): string =>
    WEEKDAYS.find((day) => day.value === value)?.label ?? String(value);
  const time = `${String(schedule.hour).padStart(2, '0')}:00`;
  switch (schedule.mode) {
    case 'daily':
      return `Каждый день в ${time}`;
    case 'weekdays':
      return `По дням: ${schedule.weekdays.map(weekdayLabel).join(', ')} в ${time}`;
    case 'weekly':
      return `Раз в неделю, ${weekdayLabel(schedule.weekday)}, в ${time}`;
    case 'monthly':
      return `Раз в месяц, ${schedule.dayOfMonth} числа, в ${time}`;
    default:
      return `${BACKUP_MODE_LABELS[schedule.mode]}, в ${time}`;
  }
}

function BackupTab() {
  const { timezone } = useAuth();
  const state = useFetch(
    () => get<{ backups: BackupInfo[]; status: BackupStatus }>('/api/admin/backup'),
    [],
  );
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const create = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await post('/api/admin/backup');
      state.reload();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  const backups = state.data?.backups ?? [];
  const status = state.data?.status;

  return (
    <div>
      <div className="row" style={{ marginBottom: 12 }}>
        <Button variant="primary" onClick={create} disabled={busy}>
          {busy ? 'Копируем…' : 'Создать копию сейчас'}
        </Button>
        <span className="muted small">Расписание настраивается в разделе «Настройки».</span>
      </div>

      {status ? (
        <div className="card card-tight" style={{ marginBottom: 12 }}>
          <div className="row" style={{ gap: 8 }}>
            <Badge tone={status.schedule.enabled ? 'ok' : 'neutral'}>
              {status.schedule.enabled ? 'Автокопии включены' : 'Автокопии выключены'}
            </Badge>
            <span className="small">
              {status.schedule.enabled ? describeSchedule(status.schedule) : 'Копии только вручную'}
            </span>
          </div>
          <p className="muted small" style={{ marginTop: 6 }}>
            Хранить: {status.keepDays} дней
            {status.lastRun ? ` · последняя: ${status.lastRun}` : ''}
            {status.nextRunAt ? ` · следующая: ${formatDateTime(status.nextRunAt, timezone)}` : ''}
          </p>
        </div>
      ) : null}

      {error ? <ErrorBox error={error} /> : null}
      {state.loading ? <Spinner /> : null}
      {state.error ? <ErrorBox error={state.error} onRetry={state.reload} /> : null}
      {!state.loading && !state.error ? (
        backups.length === 0 ? (
          <Empty>Резервных копий ещё нет.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Дата</th>
                  <th>Файл</th>
                  <th className="num">Размер</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {backups.map((backup) => (
                  <tr key={backup.fileName}>
                    <td className="small">{formatDateTime(backup.createdAt, timezone)}</td>
                    <td className="mono small">{backup.fileName}</td>
                    <td className="num">{formatBytes(backup.sizeBytes)}</td>
                    <td className="right">
                      <a className="link" href={`/api/admin/backup/${encodeURIComponent(backup.fileName)}`}>
                        Скачать
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}
    </div>
  );
}

function AuditTab() {
  const { timezone } = useAuth();
  const state = useFetch(() => get<{ entries: AuditEntry[] }>('/api/admin/audit?limit=200'), []);
  const entries = state.data?.entries ?? [];

  if (state.loading) return <Spinner />;
  if (state.error) return <ErrorBox error={state.error} onRetry={state.reload} />;

  return entries.length === 0 ? (
    <Empty>Записей аудита нет.</Empty>
  ) : (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Дата</th>
            <th>Действие</th>
            <th>Пользователь</th>
            <th>Объект</th>
            <th>Детали</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id}>
              <td className="small muted nowrap">{formatDateTime(entry.ts, timezone)}</td>
              <td className="mono small">{entry.action}</td>
              <td className="small">{entry.userName ?? entry.login ?? '—'}</td>
              <td className="small">
                {entry.entity ?? '—'} {entry.entityId ? `#${entry.entityId}` : ''}
              </td>
              <td className="small" style={{ maxWidth: 420, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {entry.details ? JSON.stringify(entry.details) : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SettingsTab() {
  const state = useFetch(
    () => get<{ settings: AppSettings }>('/api/admin/settings'),
    [],
  );

  if (state.loading) return <Spinner />;
  if (state.error) return <ErrorBox error={state.error} onRetry={state.reload} />;

  const settings = state.data?.settings;
  if (!settings) return <Empty>Настройки недоступны.</Empty>;

  return <SettingsForm initial={settings} onSaved={state.reload} />;
}

function SettingsForm({ initial, onSaved }: { initial: AppSettings; onSaved: () => void }) {
  const { refresh, timezone } = useAuth();
  const [companyName, setCompanyName] = useState(initial.companyName);
  const [baseUrl, setBaseUrl] = useState(initial.baseUrl);
  const [timezoneValue, setTimezoneValue] = useState(initial.timezone);
  const [sessionTtlHours, setSessionTtlHours] = useState(String(initial.sessionTtlHours));
  const [label, setLabel] = useState<LabelConfig>(initial.label);
  // Сервер предыдущей версии мог не присылать расписание копий: тогда показываем
  // предупреждение вместо падения с «белым экраном».
  const [backup, setBackup] = useState<BackupSchedule | null>(initial.backup?.schedule ?? null);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const updateLabel = (patchValue: Partial<LabelConfig>): void => {
    setLabel((current) => ({ ...current, ...patchValue }));
  };

  const save = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const payload: Record<string, unknown> = {
        companyName,
        baseUrl,
        timezone: timezoneValue,
        sessionTtlHours,
        label: {
          ...label,
          widthMm: Number(label.widthMm),
          heightMm: Number(label.heightMm),
          cols: Number(label.cols),
          rows: Number(label.rows),
          marginTopMm: Number(label.marginTopMm),
          marginLeftMm: Number(label.marginLeftMm),
          gapMm: Number(label.gapMm),
        },
      };
      if (backup) {
        payload.backup = {
          ...backup,
          hour: Number(backup.hour),
          weekday: Number(backup.weekday),
          dayOfMonth: Number(backup.dayOfMonth),
        };
      }
      await patch('/api/admin/settings', payload);
      setSaved(true);
      onSaved();
      await refresh();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  const numberField = (
    key: keyof LabelConfig,
    title: string,
    min: number,
    max: number,
    hint?: string,
  ) => (
    <Field label={title} hint={hint}>
      <input
        type="number"
        min={min}
        max={max}
        value={String(label[key])}
        onChange={(event) => updateLabel({ [key]: Number(event.target.value) } as Partial<LabelConfig>)}
      />
    </Field>
  );

  return (
    <div style={{ maxWidth: 860 }}>
      <div className="card stack">
        <h2>Общие</h2>
        <div className="form-grid">
          <Field label="Название склада">
            <input value={companyName} onChange={(event) => setCompanyName(event.target.value)} />
          </Field>
          <Field label="Базовый адрес для QR" hint="Например: http://sklad.baza:8008">
            <input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} />
          </Field>
          <Field label="Часовой пояс" hint="IANA, например Asia/Krasnoyarsk">
            <input value={timezoneValue} onChange={(event) => setTimezoneValue(event.target.value)} />
          </Field>
          <Field label="Сессия, часов" hint="Через сколько нужно снова войти">
            <input
              type="number"
              min={1}
              max={720}
              value={sessionTtlHours}
              onChange={(event) => setSessionTtlHours(event.target.value)}
            />
          </Field>
        </div>

        <h2 style={{ marginTop: 8 }}>Этикетки</h2>
        <div className="form-grid">
          {numberField('widthMm', 'Ширина, мм', 20, 210)}
          {numberField('heightMm', 'Высота, мм', 15, 297)}
          {numberField('cols', 'Колонок', 1, 10)}
          {numberField('rows', 'Строк', 1, 20)}
          {numberField('marginTopMm', 'Отступ сверху, мм', 0, 60)}
          {numberField('marginLeftMm', 'Отступ слева, мм', 0, 60)}
          {numberField('gapMm', 'Промежуток, мм', 0, 20)}
        </div>
        <div className="row">
          <label className="row small" style={{ gap: 6 }}>
            <input
              type="checkbox"
              checked={label.showCode}
              style={{ width: 'auto', minHeight: 'auto' }}
              onChange={(event) => updateLabel({ showCode: event.target.checked })}
            />
            Код коробки
          </label>
          <label className="row small" style={{ gap: 6 }}>
            <input
              type="checkbox"
              checked={label.showLocation}
              style={{ width: 'auto', minHeight: 'auto' }}
              onChange={(event) => updateLabel({ showLocation: event.target.checked })}
            />
            Место
          </label>
          <label className="row small" style={{ gap: 6 }}>
            <input
              type="checkbox"
              checked={label.showLines}
              style={{ width: 'auto', minHeight: 'auto' }}
              onChange={(event) => updateLabel({ showLines: event.target.checked })}
            />
            Содержимое
          </label>
          <label className="row small" style={{ gap: 6 }}>
            <input
              type="checkbox"
              checked={label.showUrl}
              style={{ width: 'auto', minHeight: 'auto' }}
              onChange={(event) => updateLabel({ showUrl: event.target.checked })}
            />
            Адрес ссылкой
          </label>
        </div>

        <h2 style={{ marginTop: 8 }}>Резервные копии</h2>
        {backup ? (
          <>
            <label className="row" style={{ gap: 8 }}>
              <input
                type="checkbox"
                checked={backup.enabled}
                style={{ width: 'auto', minHeight: 'auto' }}
                onChange={(event) => setBackup({ ...backup, enabled: event.target.checked })}
              />
              Делать копии автоматически
            </label>
            <div className="form-grid">
              <Field label="Частота">
                <select
                  value={backup.mode}
                  onChange={(event) =>
                    setBackup({ ...backup, mode: event.target.value as BackupSchedule['mode'] })
                  }
                >
                  <option value="daily">Каждый день</option>
                  <option value="weekdays">В выбранные дни недели</option>
                  <option value="weekly">Раз в неделю</option>
                  <option value="monthly">Раз в месяц</option>
                </select>
              </Field>
              <Field label="Час (0–23)">
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={backup.hour}
                  onChange={(event) => setBackup({ ...backup, hour: Number(event.target.value) })}
                />
              </Field>
              {backup.mode === 'weekly' ? (
                <Field label="День недели">
                  <select
                    value={backup.weekday}
                    onChange={(event) => setBackup({ ...backup, weekday: Number(event.target.value) })}
                  >
                    {WEEKDAYS.map((day) => (
                      <option key={day.value} value={day.value}>
                        {day.label}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : null}
              {backup.mode === 'monthly' ? (
                <Field label="День месяца" hint="1–28">
                  <input
                    type="number"
                    min={1}
                    max={28}
                    value={backup.dayOfMonth}
                    onChange={(event) => setBackup({ ...backup, dayOfMonth: Number(event.target.value) })}
                  />
                </Field>
              ) : null}
            </div>
            {backup.mode === 'weekdays' ? (
              <div className="row">
                {WEEKDAYS.map((day) => (
                  <label key={day.value} className="row small" style={{ gap: 6 }}>
                    <input
                      type="checkbox"
                      checked={backup.weekdays.includes(day.value)}
                      style={{ width: 'auto', minHeight: 'auto' }}
                      onChange={(event) => {
                        const next = event.target.checked
                          ? [...backup.weekdays, day.value]
                          : backup.weekdays.filter((value) => value !== day.value);
                        setBackup({ ...backup, weekdays: next.sort((a, b) => a - b) });
                      }}
                    />
                    {day.label}
                  </label>
                ))}
              </div>
            ) : null}
            <p className="muted small">
              {backup.enabled ? describeSchedule(backup) : 'Автоматические копии выключены'}. Хранить:{' '}
              {initial.backup?.keepDays ?? '—'} дней.
              {initial.backup?.nextRunAt
                ? ` Следующая по текущим настройкам: ${formatDateTime(initial.backup.nextRunAt, timezone)}.`
                : ''}
            </p>
          </>
        ) : (
          <Notice tone="warn">
            Сервер не прислал расписание резервных копий: обновлён только интерфейс, а служба на
            сервере работает в старой версии. Перезапустите службу командой{' '}
            <code>sudo systemctl restart sklad-baza</code> и обновите страницу.
          </Notice>
        )}

        {error ? <ErrorBox error={error} /> : null}
        {saved ? <Notice tone="ok">Настройки сохранены.</Notice> : null}
        <div className="row">
          <Button variant="primary" onClick={save} disabled={busy}>
            {busy ? 'Сохраняем…' : 'Сохранить настройки'}
          </Button>
        </div>
      </div>
    </div>
  );
}
