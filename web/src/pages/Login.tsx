import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { post } from '../api';
import { useAuth } from '../auth';
import { ErrorBox, Field } from '../components/UI';

export function Login() {
  const { user, loading, refresh, meta } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rawNext = searchParams.get('next') ?? '/';
  const next = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/';

  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  if (!loading && user) {
    return <Navigate to={user.mustChangePassword ? '/change-password' : next} replace />;
  }

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post('/api/auth/login', { login, password });
      await refresh();
      navigate(next, { replace: true });
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="row" style={{ gap: 10 }}>
          <span className="brand-mark">SB</span>
          <div>
            <h1>Sklad.Baza</h1>
            <p className="muted small">
              {meta ? `${meta.app.companyName} · ` : ''}учёт деталей, коробок и сборки изделий
            </p>
          </div>
        </div>

        {next.startsWith('/b/') ? (
          <div className="alert alert-info" style={{ marginTop: 14 }}>
            Вы открыли коробку по QR-коду. Войдите — после входа страница коробки откроется сама.
          </div>
        ) : null}

        <form onSubmit={submit}>
          <Field label="Логин" required>
            <input
              value={login}
              autoComplete="username"
              autoFocus
              onChange={(event) => setLogin(event.target.value)}
            />
          </Field>
          <Field label="Пароль" required>
            <input
              type="password"
              value={password}
              autoComplete="current-password"
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
          {error ? <ErrorBox error={error} /> : null}
          <button type="submit" className="btn btn-primary" disabled={busy || !login || !password}>
            {busy ? 'Входим…' : 'Войти'}
          </button>
        </form>

        <p className="muted small" style={{ marginTop: 14 }}>
          Пароль выдаёт администратор. Забыли пароль — попросите сбросить его.
        </p>
      </div>
    </div>
  );
}
