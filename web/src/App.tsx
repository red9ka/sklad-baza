import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import { Layout } from './components/Layout';
import { Spinner } from './components/UI';
import { Admin } from './pages/Admin';
import { BoxAction } from './pages/BoxAction';
import { BoxCard } from './pages/BoxCard';
import { BoxNew } from './pages/BoxNew';
import { BoxPublic } from './pages/BoxPublic';
import { Boxes } from './pages/Boxes';
import { ChangePassword } from './pages/ChangePassword';
import { Dashboard } from './pages/Dashboard';
import { ItemBom } from './pages/ItemBom';
import { ItemDetail } from './pages/ItemDetail';
import { ItemEdit } from './pages/ItemEdit';
import { ItemNew } from './pages/ItemNew';
import { Items } from './pages/Items';
import { Journal } from './pages/Journal';
import { Labels } from './pages/Labels';
import { Login } from './pages/Login';
import { NotFound } from './pages/NotFound';
import { OrderDetail } from './pages/OrderDetail';
import { OrderNew } from './pages/OrderNew';
import { Orders } from './pages/Orders';
import { Reports } from './pages/Reports';
import { UserEdit } from './pages/UserEdit';
import { UserNew } from './pages/UserNew';

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="container">
        <Spinner label="Проверяем вход…" />
      </div>
    );
  }
  if (!user) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  if (user.mustChangePassword && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }
  return <>{children}</>;
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (user?.role !== 'admin') return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route
          element={
            <RequireAuth>
              <Layout />
            </RequireAuth>
          }
        >
          <Route index element={<Dashboard />} />
          <Route path="change-password" element={<ChangePassword />} />
          <Route path="items" element={<Items />} />
          <Route path="items/new" element={<ItemNew />} />
          <Route path="items/:id/edit" element={<ItemEdit />} />
          <Route path="items/:id/bom" element={<ItemBom />} />
          <Route path="items/:id" element={<ItemDetail />} />
          <Route path="boxes" element={<Boxes />} />
          <Route path="boxes/new" element={<BoxNew />} />
          <Route path="boxes/:id/actions/:action" element={<BoxAction />} />
          <Route path="boxes/:id" element={<BoxCard />} />
          <Route path="b/:token" element={<BoxPublic />} />
          <Route path="orders" element={<Orders />} />
          <Route path="orders/new" element={<OrderNew />} />
          <Route path="orders/:id" element={<OrderDetail />} />
          <Route path="journal" element={<Journal />} />
          <Route path="reports" element={<Reports />} />
          <Route path="labels" element={<Labels />} />
          <Route
            path="admin"
            element={
              <RequireAdmin>
                <Admin />
              </RequireAdmin>
            }
          />
          <Route
            path="admin/users/new"
            element={
              <RequireAdmin>
                <UserNew />
              </RequireAdmin>
            }
          />
          <Route
            path="admin/users/:id/edit"
            element={
              <RequireAdmin>
                <UserEdit />
              </RequireAdmin>
            }
          />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
