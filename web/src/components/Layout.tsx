import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import type { Role } from '../types';
import { ErrorBoundary } from './ErrorBoundary';

const ROLE_TITLES: Record<Role, string> = {
  admin: 'Администратор',
  storekeeper: 'Кладовщик',
  assembler: 'Сборщик',
};

const MAIN_LINKS = [
  { to: '/', label: 'Главная', end: true },
  { to: '/items', label: 'Артикулы' },
  { to: '/boxes', label: 'Коробки' },
  { to: '/orders', label: 'Сборка' },
  { to: '/journal', label: 'Журнал' },
  { to: '/reports', label: 'Отчёты' },
  { to: '/labels', label: 'Печать' },
];

const MOBILE_LINKS = [
  { to: '/', label: 'Главная', end: true },
  { to: '/boxes', label: 'Коробки' },
  { to: '/orders', label: 'Сборка' },
  { to: '/journal', label: 'Журнал' },
  { to: '/reports', label: 'Отчёты' },
];

export function Layout() {
  const { user, meta, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = async (): Promise<void> => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header-inner">
          <NavLink to="/" className="brand">
            <span className="brand-mark">SB</span>
            <span>Sklad.Baza</span>
            {meta ? <span className="brand-company">{meta.app.companyName}</span> : null}
          </NavLink>

          <nav className="nav-desktop" aria-label="Основная навигация">
            {MAIN_LINKS.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                className={({ isActive }) => (isActive ? 'active' : '')}
              >
                {link.label}
              </NavLink>
            ))}
            {isAdmin ? (
              <NavLink to="/admin" className={({ isActive }) => (isActive ? 'active' : '')}>
                Админка
              </NavLink>
            ) : null}
          </nav>

          <div className="header-user">
            <span>
              <strong>{user?.fullName}</strong>
              {user ? <span className="header-role"> · {ROLE_TITLES[user.role]}</span> : null}
            </span>
            <button type="button" className="btn btn-ghost" onClick={handleLogout}>
              Выйти
            </button>
          </div>
        </div>
      </header>

      <main className="container">
        <ErrorBoundary key={location.pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>

      <nav className="bottom-nav" aria-label="Мобильная навигация">
        {MOBILE_LINKS.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.end}
            className={({ isActive }) => (isActive ? 'active' : '')}
          >
            {link.label}
          </NavLink>
        ))}
        {isAdmin ? (
          <NavLink to="/admin" className={({ isActive }) => (isActive ? 'active' : '')}>
            Админ
          </NavLink>
        ) : null}
      </nav>
    </div>
  );
}
