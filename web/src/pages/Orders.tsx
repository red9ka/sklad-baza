import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, get } from '../api';
import { useAuth } from '../auth';
import { OrderStatusBadge, ShortageTable } from '../components/Badges';
import { Empty, ErrorBox, Field, PageHeader, Spinner } from '../components/UI';
import { formatDate, formatQty } from '../format';
import { useDebounced, useFetch } from '../hooks';
import type { Order, Shortage } from '../types';

export function ShortagesFromError({ error }: { error: unknown }) {
  if (!(error instanceof ApiError)) return null;
  const details = error.details as { shortages?: Shortage[] } | null;
  if (!details?.shortages || details.shortages.length === 0) return null;
  return <ShortageTable shortages={details.shortages} />;
}

export function Orders() {
  const { canAssemble, timezone } = useAuth();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'open' | 'all' | 'done' | 'cancelled'>('open');
  const debounced = useDebounced(search, 250);

  const state = useFetch(() => {
    const params = new URLSearchParams();
    if (debounced.trim()) params.set('search', debounced.trim());
    if (status === 'open') params.set('openOnly', '1');
    else if (status !== 'all') params.set('status', status);
    return get<{ orders: Order[] }>(`/api/orders?${params.toString()}`);
  }, [debounced, status]);

  const orders = state.data?.orders ?? [];

  return (
    <div>
      <PageHeader
        title="Сборка изделий"
        subtitle="Заказы резервируют детали, сборка списывает их по FIFO"
        actions={
          canAssemble ? (
            <Link className="btn btn-primary" to="/orders/new">
              Новый заказ
            </Link>
          ) : null
        }
      />

      <div className="search-row">
        <Field label="Поиск">
          <input
            value={search}
            placeholder="Номер заказа, изделие"
            onChange={(event) => setSearch(event.target.value)}
          />
        </Field>
        <Field label="Статус">
          <select value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
            <option value="open">Открытые</option>
            <option value="all">Все</option>
            <option value="done">Выполненные</option>
            <option value="cancelled">Отменённые</option>
          </select>
        </Field>
      </div>

      {state.loading ? <Spinner /> : null}
      {state.error ? <ErrorBox error={state.error} onRetry={state.reload} /> : null}

      {!state.loading && !state.error ? (
        orders.length === 0 ? (
          <Empty>Заказов нет. Создайте заказ — система проверит наличие деталей.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Заказ</th>
                  <th>Изделие</th>
                  <th className="num">План</th>
                  <th className="num">Выпущено</th>
                  <th className="num">Осталось</th>
                  <th>Статус</th>
                  <th>Срок</th>
                  <th>Создан</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td className="mono">
                      <Link to={`/orders/${order.id}`}>{order.number}</Link>
                    </td>
                    <td>
                      <span className="mono small">{order.productCode}</span> {order.productName}
                    </td>
                    <td className="num">{formatQty(order.qtyPlannedMilli, order.productUnit)}</td>
                    <td className="num">{formatQty(order.qtyDoneMilli, order.productUnit)}</td>
                    <td className="num">{formatQty(order.remainingMilli, order.productUnit)}</td>
                    <td>
                      <OrderStatusBadge status={order.status} />
                    </td>
                    <td className="small">{order.dueDate ?? '—'}</td>
                    <td className="small muted">{formatDate(order.createdAt, timezone)}</td>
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
