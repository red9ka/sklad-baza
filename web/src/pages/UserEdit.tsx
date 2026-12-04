import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { get, patch } from '../api';
import { Empty, ErrorBox, Field, PageHeader, Spinner } from '../components/UI';
import { ROLE_LABELS } from '../dictionary';
import { useFetch } from '../hooks';
import type { AdminUser, Role } from '../types';

const USERS_PATH = '/admin?tab=users';

export function UserEdit() {
  const { id } = useParams<{ id: string }>();
  const userId = Number(id);
  const state = useFetch(() => get<{ users: AdminUser[] }>('/api/admin/users'), []);

  if (state.loading) return <Spinner label="Загружаем пользователя…" />;
  if (state.error) return <ErrorBox error={state.error} onRetry={state.reload} />;

  const user = (state.data?.users ?? []).find((row) => row.id === userId);
  if (!user) {
    return (
      <div>
        <PageHeader title="Пользователь не найден" />
        <Empty>
          <Link to={USERS_PATH}>К списку пользователей</Link>
        </Empty>
      </div>
    );
  }

  return <UserEditForm key={user.id} user={user} />;
}

function UserEditForm({ user }: { user: AdminUser }) {
  const navigate = useNavigate();
  const [fullName, setFullName] = useState(user.fullName);
  const [role, setRole] = useState<Role>(user.role);
  const [isActive, setIsActive] = useState(user.isActive);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const save = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await patch(`/api/admin/users/${user.id}`, { fullName, role, isActive });
      navigate(USERS_PATH, { state: { notice: `Пользователь ${user.login} сохранён` } });
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title={`Пользователь ${user.login}`} subtitle="ФИО, роль и доступ к системе" />
      <form className="card stack" onSubmit={save}>
        <div className="form-grid">
          <Field label="ФИО" required>
            <input value={fullName} autoFocus onChange={(event) => setFullName(event.target.value)} />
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
        </div>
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
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Link className="btn" to={USERS_PATH}>
            Отмена
          </Link>
          <button type="submit" className="btn btn-primary" disabled={busy || !fullName}>
            {busy ? 'Сохраняем…' : 'Сохранить'}
          </button>
        </div>
      </form>
    </div>
  );
}
