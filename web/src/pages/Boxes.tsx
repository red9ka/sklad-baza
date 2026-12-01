import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { get } from '../api';
import { useAuth } from '../auth';
import { BoxStatusBadge } from '../components/Badges';
import { Button, Empty, ErrorBox, Field, PageHeader, Spinner } from '../components/UI';
import { formatDateTime, formatQty } from '../format';
import { useDebounced, useFetch } from '../hooks';
import type { BoxListItem } from '../types';

export function Boxes() {
  const { canManageBoxes, timezone } = useAuth();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'active' | 'closed' | 'all'>('active');
  const [selected, setSelected] = useState<string[]>([]);
  const debounced = useDebounced(search, 250);

  const state = useFetch(() => {
    const params = new URLSearchParams();
    if (debounced.trim()) params.set('search', debounced.trim());
    if (status !== 'all') params.set('status', status);
    params.set('limit', '200');
    return get<{ rows: BoxListItem[]; total: number }>(`/api/boxes?${params.toString()}`);
  }, [debounced, status]);

  const rows = state.data?.rows ?? [];
  const allSelected = rows.length > 0 && selected.length === rows.length;

  const toggle = (token: string): void => {
    setSelected((current) =>
      current.includes(token) ? current.filter((value) => value !== token) : [...current, token],
    );
  };

  return (
    <div>
      <PageHeader
        title="Коробки"
        subtitle={state.data ? `Всего найдено: ${state.data.total}` : undefined}
        actions={
          canManageBoxes ? (
            <Link className="btn btn-primary" to="/boxes/new">
              Новая коробка
            </Link>
          ) : null
        }
      />

      <div className="search-row">
        <Field label="Поиск">
          <input
            value={search}
            placeholder="Код коробки, место или токен"
            onChange={(event) => setSearch(event.target.value)}
          />
        </Field>
        <Field label="Статус">
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as typeof status)}
          >
            <option value="active">Активные</option>
            <option value="closed">Закрытые</option>
            <option value="all">Все</option>
          </select>
        </Field>
        <Button
          onClick={() => navigate(`/labels?tokens=${selected.join(',')}`)}
          disabled={selected.length === 0}
        >
          Печать стикеров ({selected.length})
        </Button>
      </div>

      {state.loading ? <Spinner /> : null}
      {state.error ? <ErrorBox error={state.error} onRetry={state.reload} /> : null}

      {!state.loading && !state.error ? (
        rows.length === 0 ? (
          <Empty>Коробок нет. Создайте первую — или загрузите остатки из Excel.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 32 }}>
                    <input
                      type="checkbox"
                      aria-label="Выбрать все"
                      style={{ width: 'auto', minHeight: 'auto' }}
                      checked={allSelected}
                      onChange={(event) =>
                        setSelected(event.target.checked ? rows.map((row) => row.token) : [])
                      }
                    />
                  </th>
                  <th>Код</th>
                  <th>Место</th>
                  <th>Статус</th>
                  <th className="num">Позиций</th>
                  <th className="num">Единиц</th>
                  <th>Создана</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Выбрать ${row.code}`}
                        style={{ width: 'auto', minHeight: 'auto' }}
                        checked={selected.includes(row.token)}
                        onChange={() => toggle(row.token)}
                      />
                    </td>
                    <td>
                      <Link className="mono" to={`/boxes/${row.id}`}>
                        {row.code}
                      </Link>
                    </td>
                    <td>{row.location ?? '—'}</td>
                    <td>
                      <BoxStatusBadge status={row.status} />
                    </td>
                    <td className="num">{row.lineCount}</td>
                    <td className="num">{formatQty(row.totalQtyMilli, 'шт')}</td>
                    <td className="small muted">{formatDateTime(row.createdAt, timezone)}</td>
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
