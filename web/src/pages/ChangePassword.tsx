import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { post } from '../api';
import { useAuth } from '../auth';
import { ErrorBox, Field, Notice, PageHeader } from '../components/UI';

export function ChangePassword() {
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (newPassword !== repeat) {
      setError(new Error('Новый пароль и повтор не совпадают'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await post('/api/auth/change-password', { currentPassword, newPassword });
      await refresh();
      navigate('/', { replace: true });
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ maxWidth: 460 }}>
      <PageHeader title="Смена пароля" subtitle={user ? `Логин: ${user.login}` : undefined} />
      {user?.mustChangePassword ? (
        <Notice tone="warn">
          Это первый вход: задайте свой пароль. Пока пароль не изменён, остальные разделы закрыты.
        </Notice>
      ) : null}
      <form className="card stack" style={{ marginTop: 14 }} onSubmit={submit}>
        <Field label="Текущий пароль" required>
          <input
            type="password"
            value={currentPassword}
            autoComplete="current-password"
            onChange={(event) => setCurrentPassword(event.target.value)}
          />
        </Field>
        <Field label="Новый пароль" hint="Не менее 10 символов, не совпадает с логином" required>
          <input
            type="password"
            value={newPassword}
            autoComplete="new-password"
            onChange={(event) => setNewPassword(event.target.value)}
          />
        </Field>
        <Field label="Повторите новый пароль" required>
          <input
            type="password"
            value={repeat}
            autoComplete="new-password"
            onChange={(event) => setRepeat(event.target.value)}
          />
        </Field>
        {error ? <ErrorBox error={error} /> : null}
        <button
          type="submit"
          className="btn btn-primary"
          disabled={busy || !currentPassword || newPassword.length < 10 || !repeat}
        >
          {busy ? 'Сохраняем…' : 'Сменить пароль'}
        </button>
      </form>
    </div>
  );
}
