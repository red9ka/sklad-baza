import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, get, post } from '../api';
import { useAuth } from '../auth';
import { OrderStatusBadge, ShortageTable } from '../components/Badges';
import { ItemPicker } from '../components/ItemPicker';
import { Button, Empty, ErrorBox, Field, Modal, PageHeader, Spinner } from '../components/UI';
import { formatDate, formatQty } from '../format';
import { useDebounced, useFetch } from '../hooks';
import type { Item, Order, Shortage } from '../types';

export function ShortagesFromError({ error }: { error: unknown }) {
  if (!(error instanceof ApiError)) return null;
  const details = error.details as { shortages?: Shortage[] } | null;
  if (!details?.shortages || details.shortages.length === 0) return null;
  return <ShortageTable shortages={details.shortages} />;
}

export function Orders() {
  const { canAssemble, timezone } = useAuth();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'open' | 'all' | 'done' | 'cancelled'>('open');
  const [creating, setCreating] = useState(false);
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
            <Button variant="primary" onClick={() => setCreating(true)}>
              Новый заказ
            </Button>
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

      {creating ? (
        <OrderCreateModal
          onClose={() => setCreating(false)}
          onCreated={(order) => {
            setCreating(false);
            navigate(`/orders/${order.id}`);
          }}
        />
      ) : null}
    </div>
  );
}

function OrderCreateModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (order: Order) => void;
}) {
  const [product, setProduct] = useState<Item | null>(null);
  const [qty, setQty] = useState('1');
  const [dueDate, setDueDate] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    if (!product) return;
    setBusy(true);
    setError(null);
    try {
      const response = await post<{ order: Order }>('/api/orders', {
        productItemId: product.id,
        qty,
        dueDate: dueDate || undefined,
        comment: comment || undefined,
      });
      onCreated(response.order);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Новый заказ на изготовление"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Отмена</Button>
          <Button variant="primary" onClick={submit} disabled={busy || !product || !qty}>
            {busy ? 'Резервируем…' : 'Создать и зарезервировать'}
          </Button>
        </>
      }
    >
      <div className="stack">
        <Field label="Изделие" required>
          {product ? (
            <div className="line-row">
              <span className="line-name">
                <span className="mono small">{product.code}</span> {product.name}
              </span>
              <button type="button" className="link" onClick={() => setProduct(null)}>
                сменить
              </button>
            </div>
          ) : (
            <ItemPicker kind="product" onPick={setProduct} placeholder="Найти изделие…" />
          )}
        </Field>
        <div className="form-grid">
          <Field label="Количество изделий" required>
            <input value={qty} inputMode="decimal" onChange={(event) => setQty(event.target.value)} />
          </Field>
          <Field label="Срок изготовления">
            <input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
          </Field>
        </div>
        <Field label="Комментарий">
          <input value={comment} onChange={(event) => setComment(event.target.value)} />
        </Field>
        {error ? <ErrorBox error={error} /> : null}
        <ShortagesFromError error={error} />
      </div>
    </Modal>
  );
}
