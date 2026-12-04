import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { get, post } from '../api';
import { useAuth } from '../auth';
import { OrderStatusBadge } from '../components/Badges';
import { Badge, Button, Empty, ErrorBox, Field, Notice, PageHeader, Spinner } from '../components/UI';
import { MOVEMENT_LABELS, MOVEMENT_TONES } from '../dictionary';
import { formatDate, formatDateTime, formatQty } from '../format';
import { useFetch, useFlash } from '../hooks';
import type { Movement, Order } from '../types';
import { ShortagesFromError } from './Orders';

export function OrderDetail() {
  const { id } = useParams();
  const orderId = Number(id);
  const { canAssemble, timezone } = useAuth();
  const state = useFetch(() => get<{ order: Order }>(`/api/orders/${orderId}`), [orderId]);
  const notice = useFlash();
  const history = useFetch(
    () => get<{ movements: Movement[] }>(`/api/movements?orderId=${orderId}&limit=100`),
    [orderId],
  );

  const [qty, setQty] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [pageError, setPageError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const order = state.data?.order;

  if (state.loading) return <Spinner label="Загружаем заказ…" />;
  if (state.error) return <ErrorBox error={state.error} onRetry={state.reload} />;
  if (!order) return <Empty>Заказ не найден</Empty>;

  const remainingText = formatQty(order.remainingMilli, order.productUnit);
  const isOpen = order.status === 'reserved' || order.status === 'in_progress';

  const complete = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await post(`/api/orders/${order.id}/complete`, {
        qty: qty || remainingText,
        comment: comment || undefined,
      });
      setQty('');
      setComment('');
      state.reload();
      history.reload();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (): Promise<void> => {
    if (!window.confirm('Отменить заказ? Резерв будет снят.')) return;
    setPageError(null);
    try {
      await post(`/api/orders/${order.id}/cancel`);
      state.reload();
    } catch (cause) {
      setPageError(cause);
    }
  };

  return (
    <div>
      <PageHeader
        title={
          <span>
            Заказ <span className="mono">{order.number}</span>
          </span>
        }
        subtitle={
          <span className="row" style={{ gap: 8 }}>
            <OrderStatusBadge status={order.status} />
            <span>
              <span className="mono small">{order.productCode}</span> {order.productName}
            </span>
            {order.dueDate ? <span className="muted small">· срок {order.dueDate}</span> : null}
            <span className="muted small">· создан {formatDate(order.createdAt, timezone)}</span>
          </span>
        }
        actions={
          <>
            <Link className="btn" to="/orders">
              К списку
            </Link>
            <Link className="btn" to={`/items/${order.productItemId}`}>
              Изделие
            </Link>
            {canAssemble && isOpen ? (
              <Button variant="danger" onClick={cancel}>
                Отменить заказ
              </Button>
            ) : null}
          </>
        }
      />

      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      {pageError ? <ErrorBox error={pageError} /> : null}

      <div className="grid-cards">
        <div className="stat">
          <div className="stat-label">План</div>
          <div className="stat-value">{formatQty(order.qtyPlannedMilli, order.productUnit)}</div>
          <div className="stat-note">{order.productUnit}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Выпущено</div>
          <div className="stat-value">{formatQty(order.qtyDoneMilli, order.productUnit)}</div>
          <div className="stat-note">на склад готовой продукции</div>
        </div>
        <div className="stat">
          <div className="stat-label">Осталось</div>
          <div className="stat-value">{remainingText}</div>
          <div className="stat-note">{order.productUnit}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Комплектность</div>
          <div className="stat-value">
            {order.needs.length === 0
              ? '—'
              : order.needs.every((need) => need.shortageMilli === 0)
                ? 'OK'
                : 'Не хватает'}
          </div>
          <div className="stat-note">по остатку на складе</div>
        </div>
      </div>

      {order.comment ? <Notice tone="info">Комментарий: {order.comment}</Notice> : null}

      {order.needs.length > 0 ? (
        <div className="section">
          <h2>Потребность в деталях</h2>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Артикул</th>
                  <th>Наименование</th>
                  <th className="num">На 1</th>
                  <th className="num">Нужно</th>
                  <th className="num">Доступно</th>
                  <th className="num">Не хватает</th>
                </tr>
              </thead>
              <tbody>
                {order.needs.map((need) => (
                  <tr key={need.itemId} className={need.shortageMilli > 0 ? 'row-deficit' : undefined}>
                    <td className="mono">
                      <Link to={`/items/${need.itemId}`}>{need.code}</Link>
                    </td>
                    <td>{need.name}</td>
                    <td className="num">{formatQty(need.perUnitMilli, need.unit)}</td>
                    <td className="num">{formatQty(need.requiredMilli, need.unit)}</td>
                    <td className="num">{formatQty(need.availableMilli, need.unit)}</td>
                    <td className="num">
                      {need.shortageMilli > 0 ? (
                        <Badge tone="danger">{formatQty(need.shortageMilli, need.unit)}</Badge>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {canAssemble && isOpen ? (
        <div className="section">
          <h2>Выпуск изделий</h2>
          <div className="card stack">
            <p className="muted small">
              При выпуске детали списываются из коробок по FIFO. Осталось выпустить: {remainingText}{' '}
              {order.productUnit}.
            </p>
            <div className="form-grid">
              <Field label="Количество к выпуску" hint={`Не больше ${remainingText}`}>
                <input
                  value={qty}
                  inputMode="decimal"
                  placeholder={remainingText}
                  onChange={(event) => setQty(event.target.value)}
                />
              </Field>
              <Field label="Комментарий">
                <input value={comment} onChange={(event) => setComment(event.target.value)} />
              </Field>
            </div>
            <div className="row">
              <Button variant="primary" onClick={complete} disabled={busy}>
                {busy ? 'Списываем детали…' : 'Выпустить изделия'}
              </Button>
              <Button onClick={() => setQty(remainingText)}>Всё оставшееся</Button>
            </div>
            {error ? <ErrorBox error={error} /> : null}
            <ShortagesFromError error={error} />
          </div>
        </div>
      ) : null}

      <div className="section">
        <h2>История сборки</h2>
        {history.loading ? <Spinner /> : null}
        {history.error ? <ErrorBox error={history.error} onRetry={history.reload} /> : null}
        {!history.loading && !history.error ? (
          (history.data?.movements.length ?? 0) === 0 ? (
            <Empty>Движений по заказу ещё нет.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th>Операция</th>
                    <th>Артикул</th>
                    <th className="num">Количество</th>
                    <th>Коробка</th>
                    <th>Пользователь</th>
                  </tr>
                </thead>
                <tbody>
                  {history.data?.movements.map((row) => (
                    <tr key={row.id}>
                      <td className="small muted nowrap">{formatDateTime(row.ts, timezone)}</td>
                      <td>
                        <Badge tone={MOVEMENT_TONES[row.kind]}>{MOVEMENT_LABELS[row.kind]}</Badge>
                      </td>
                      <td>
                        {row.itemCode ? <span className="mono small">{row.itemCode}</span> : null}{' '}
                        {row.itemName ?? ''}
                      </td>
                      <td className="num">
                        {row.qtyMilli > 0 ? '+' : ''}
                        {formatQty(row.qtyMilli, row.itemUnit ?? 'шт')} {row.itemUnit ?? ''}
                      </td>
                      <td>{row.boxCode ?? '—'}</td>
                      <td className="small">{row.userName ?? row.userLogin ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}
