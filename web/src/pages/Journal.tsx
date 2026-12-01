import { useState } from 'react';
import { Link } from 'react-router-dom';
import { get, post } from '../api';
import { useAuth } from '../auth';
import { Badge, Button, Empty, ErrorBox, Field, PageHeader, Spinner } from '../components/UI';
import { MOVEMENT_LABELS, MOVEMENT_TONES } from '../dictionary';
import { formatDateTime, formatQty } from '../format';
import { useFetch } from '../hooks';
import type { Movement, MovementKind } from '../types';

export function Journal() {
  const { timezone, isAdmin } = useAuth();
  const [kind, setKind] = useState<'' | MovementKind>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [limit, setLimit] = useState(100);
  const [error, setError] = useState<unknown>(null);

  const state = useFetch(() => {
    const params = new URLSearchParams();
    if (kind) params.set('kind', kind);
    if (from) params.set('from', new Date(`${from}T00:00:00`).toISOString());
    if (to) params.set('to', new Date(`${to}T23:59:59`).toISOString());
    params.set('limit', String(limit));
    return get<{ movements: Movement[]; total: number }>(`/api/movements?${params.toString()}`);
  }, [kind, from, to, limit]);

  const rows = state.data?.movements ?? [];
  const total = state.data?.total ?? 0;

  const reverse = async (txnId: string): Promise<void> => {
    if (!window.confirm('Отменить операцию? Будет создано сторно, история сохранится.')) return;
    setError(null);
    try {
      await post(`/api/movements/txn/${txnId}/reverse`);
      state.reload();
    } catch (cause) {
      setError(cause);
    }
  };

  return (
    <div>
      <PageHeader
        title="Журнал движений"
        subtitle="Неизменяемый журнал: ошибки исправляются только сторно"
      />

      <div className="search-row">
        <Field label="Операция">
          <select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
            <option value="">Все</option>
            {Object.entries(MOVEMENT_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="С даты">
          <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        </Field>
        <Field label="По дату">
          <input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        </Field>
        <Button
          onClick={() => {
            setKind('');
            setFrom('');
            setTo('');
          }}
        >
          Сбросить
        </Button>
      </div>

      {error ? <ErrorBox error={error} /> : null}
      {state.loading ? <Spinner /> : null}
      {state.error ? <ErrorBox error={state.error} onRetry={state.reload} /> : null}

      {!state.loading && !state.error ? (
        rows.length === 0 ? (
          <Empty>Движений по выбранным условиям нет.</Empty>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th>Операция</th>
                    <th>Артикул</th>
                    <th className="num">Количество</th>
                    <th>Коробка</th>
                    <th>Заказ</th>
                    <th>Пользователь</th>
                    <th>Комментарий</th>
                    {isAdmin ? <th /> : null}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.id}
                      className={row.reversed ? 'row-void' : undefined}
                    >
                      <td className="small muted nowrap">{formatDateTime(row.ts, timezone)}</td>
                      <td>
                        <Badge tone={MOVEMENT_TONES[row.kind]}>{MOVEMENT_LABELS[row.kind]}</Badge>
                        {row.reversed ? (
                          <span className="badge badge-danger" style={{ marginLeft: 6 }}>
                            отменено
                          </span>
                        ) : null}
                      </td>
                      <td>
                        {row.itemCode ? <span className="mono small">{row.itemCode}</span> : null}{' '}
                        {row.itemName ?? (row.kind === 'move' ? '—' : '')}
                      </td>
                      <td className="num">
                        {row.qtyMilli !== 0
                          ? `${row.qtyMilli > 0 ? '+' : ''}${formatQty(row.qtyMilli, row.itemUnit ?? 'шт')} ${row.itemUnit ?? ''}`
                          : '—'}
                      </td>
                      <td>
                        {row.boxId ? (
                          <Link className="mono small" to={`/boxes/${row.boxId}`}>
                            {row.boxCode}
                          </Link>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        {row.orderId ? (
                          <Link className="mono small" to={`/orders/${row.orderId}`}>
                            {row.orderNumber}
                          </Link>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="small">{row.userName ?? row.userLogin ?? '—'}</td>
                      <td className="small">{row.comment ?? '—'}</td>
                      {isAdmin ? (
                        <td className="right">
                          {row.kind !== 'reversal' && !row.reversed ? (
                            <button type="button" className="link" onClick={() => reverse(row.txnId)}>
                              Отменить
                            </button>
                          ) : null}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <span className="muted small">
                Показано {rows.length} из {total}
              </span>
              <span className="spacer" />
              {rows.length < total && limit < 500 ? (
                <Button onClick={() => setLimit((value) => Math.min(value + 100, 500))}>
                  Показать ещё
                </Button>
              ) : null}
            </div>
          </>
        )
      ) : null}
    </div>
  );
}
