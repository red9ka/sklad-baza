import { useState } from 'react';
import { Link } from 'react-router-dom';
import { post } from '../api';
import { Button, ErrorBox, Field, Notice, PageHeader } from '../components/UI';
import { ROLE_LABELS } from '../dictionary';
import type { AdminUser, Role } from '../types';

const USERS_PATH = '/admin?tab=users';

interface CreatedUser {
  login: string;
  password: string;
}

export function UserNew() {
  const [login, setLogin] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<Role>('storekeeper');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<CreatedUser | null>(null);

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await post<{ user: AdminUser; tempPassword: string }>('/api/admin/users', {
        login,
        fullName,
        role,
      });
      setCreated({ login: response.user.login, password: response.tempPassword });
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <div>
        <PageHeader title="Пользователь создан" />
        <div className="card stack">
          <Notice tone="ok">
            Пароль для <strong>{created.login}</strong>:{' '}
            <span className="mono" style={{ fontSize: 16 }}>
              {created.password}
            </span>
            <br />
            Передайте его сотруднику — он сменит пароль при первом входе. Пароль больше не покажется.
          </Notice>
          <div className="row">
            <Button
              onClick={() => {
                setCreated(null);
                setLogin('');
                setFullName('');
                setRole('storekeeper');
              }}
            >
              Создать ещё
            </Button>
            <Link className="btn btn-primary" to={USERS_PATH}>
              К списку пользователей
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Новый пользователь" subtitle="Пароль генерируется автоматически и показывается один раз" />
      <form className="card stack" onSubmit={submit}>
        <div className="form-grid">
          <Field label="Логин" hint="Латиница, 3–32 символа: буквы, цифры, точка, дефис" required>
            <input
              value={login}
              autoFocus
              onChange={(event) => setLogin(event.target.value.toLowerCase())}
            />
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
        <Field label="ФИО" required>
          <input value={fullName} onChange={(event) => setFullName(event.target.value)} />
        </Field>
        {error ? <ErrorBox error={error} /> : null}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Link className="btn" to={USERS_PATH}>
            Отмена
          </Link>
          <button type="submit" className="btn btn-primary" disabled={busy || !login || !fullName}>
            {busy ? 'Создаём…' : 'Создать'}
          </button>
        </div>
      </form>
    </div>
  );
}
