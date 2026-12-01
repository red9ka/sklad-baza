import { useState } from 'react';
import { Link } from 'react-router-dom';
import { get } from '../api';
import { useAuth } from '../auth';
import { ItemForm } from '../components/ItemForm';
import { Badge, Button, Empty, ErrorBox, Field, Modal, PageHeader, Spinner } from '../components/UI';
import { useDebounced, useFetch } from '../hooks';
import { formatMoney, formatQty } from '../format';
import type { Item } from '../types';

export function Items() {
  const { isAdmin } = useAuth();
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<'all' | 'part' | 'product'>('all');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const debounced = useDebounced(search, 250);

  const state = useFetch(() => {
    const params = new URLSearchParams();
    if (debounced.trim()) params.set('search', debounced.trim());
    if (kind !== 'all') params.set('kind', kind);
    if (includeArchived) params.set('includeArchived', '1');
    return get<{ items: Item[]; categories: string[] }>(`/api/items?${params.toString()}`);
  }, [debounced, kind, includeArchived]);

  const items = state.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Артикулы"
        subtitle="Детали и изделия, остатки и резервы"
        actions={
          isAdmin ? (
            <Button variant="primary" onClick={() => setCreating(true)}>
              Добавить артикул
            </Button>
          ) : null
        }
      />

      <div className="search-row">
        <Field label="Поиск">
          <input
            value={search}
            placeholder="Артикул, наименование, категория"
            onChange={(event) => setSearch(event.target.value)}
          />
        </Field>
        <Field label="Тип">
          <select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
            <option value="all">Все</option>
            <option value="part">Детали</option>
            <option value="product">Изделия</option>
          </select>
        </Field>
        <label className="row small" style={{ gap: 6, paddingBottom: 9 }}>
          <input
            type="checkbox"
            checked={includeArchived}
            style={{ width: 'auto', minHeight: 'auto' }}
            onChange={(event) => setIncludeArchived(event.target.checked)}
          />
          Показать архив
        </label>
      </div>

      {state.loading ? <Spinner /> : null}
      {state.error ? <ErrorBox error={state.error} onRetry={state.reload} /> : null}

      {!state.loading && !state.error ? (
        items.length === 0 ? (
          <Empty>Артикулов пока нет. Добавьте первый — или загрузите из Excel в админке.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Артикул</th>
                  <th>Наименование</th>
                  <th>Тип</th>
                  <th>Ед.</th>
                  <th className="num">Остаток</th>
                  <th className="num">Резерв</th>
                  <th className="num">Доступно</th>
                  <th className="num">Мин.</th>
                  <th className="num">Цена</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr
                    key={item.id}
                    className={
                      item.stock.availableMilli < item.minQtyMilli ? 'row-deficit' : undefined
                    }
                  >
                    <td className="mono">
                      <Link to={`/items/${item.id}`}>{item.code}</Link>
                    </td>
                    <td>
                      {item.name}
                      {item.isArchived ? <span className="muted small"> (архив)</span> : null}
                    </td>
                    <td>
                      {item.kind === 'product' ? (
                        <Badge tone="info">изделие</Badge>
                      ) : (
                        <Badge>деталь</Badge>
                      )}
                    </td>
                    <td>{item.unit}</td>
                    <td className="num">{formatQty(item.stock.onHandMilli, item.unit)}</td>
                    <td className="num">{formatQty(item.stock.reservedMilli, item.unit)}</td>
                    <td className="num">
                      {formatQty(item.stock.availableMilli, item.unit)}
                      {item.stock.availableMilli < item.minQtyMilli ? (
                        <span className="badge badge-warn" style={{ marginLeft: 6 }}>
                          мало
                        </span>
                      ) : null}
                    </td>
                    <td className="num">{formatQty(item.minQtyMilli, item.unit)}</td>
                    <td className="num">{formatMoney(item.priceCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}

      {creating ? (
        <Modal title="Новый артикул" onClose={() => setCreating(false)}>
          <ItemForm
            onCancel={() => setCreating(false)}
            onSaved={() => {
              setCreating(false);
              state.reload();
            }}
          />
        </Modal>
      ) : null}
    </div>
  );
}
