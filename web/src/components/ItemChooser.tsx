import { useEffect, useState } from 'react';
import { get } from '../api';
import { formatQty } from '../format';
import { useDebounced, useFetch, useFitRows } from '../hooks';
import type { Item } from '../types';
import { Pager } from './Pager';
import { ErrorBox, Spinner } from './UI';

/** Список деталей с поиском и постраничным листанием: строки — по высоте экрана. */
export function ItemChooser({
  boxQty,
  addedIds,
  onPick,
}: {
  boxQty: Map<number, number>;
  addedIds: Set<number>;
  onPick: (item: Item) => void;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const debounced = useDebounced(query, 250);
  const { containerRef, pageSize } = useFitRows(38);

  const state = useFetch(() => {
    const params = new URLSearchParams({ kind: 'part' });
    const text = debounced.trim();
    if (text) params.set('search', text);
    return get<{ items: Item[] }>(`/api/items?${params.toString()}`);
  }, [debounced]);

  const items = (state.data?.items ?? []).filter((item) => !item.isArchived);

  useEffect(() => {
    setPage(0);
  }, [debounced]);

  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(page, totalPages - 1);
  const visible = items.slice(current * pageSize, current * pageSize + pageSize);

  return (
    <section className="card bom-panel" ref={containerRef}>
      <div className="bom-toolbar">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Поиск по артикулу или названию…"
          aria-label="Поиск детали"
        />
        <span className="muted small">{items.length}</span>
      </div>
      {state.loading ? (
        <Spinner label="Загружаем детали…" />
      ) : state.error ? (
        <ErrorBox error={state.error} onRetry={state.reload} />
      ) : items.length === 0 ? (
        <p className="muted small" style={{ padding: 12 }}>
          {query.trim() ? 'Ничего не найдено.' : 'Деталей пока нет — создайте их в «Артикулах».'}
        </p>
      ) : (
        <table className="table chooser-table">
          <thead>
            <tr>
              <th>Артикул</th>
              <th>Наименование</th>
              <th className="num">В коробке</th>
              <th className="num">На складе</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {visible.map((item) => {
              const added = addedIds.has(item.id);
              return (
                <tr key={item.id} className={added ? 'chooser-row-added' : 'chooser-row'}>
                  <td className="mono small">{item.code}</td>
                  <td title={item.name}>{item.name}</td>
                  <td className="num">{formatQty(boxQty.get(item.id) ?? 0, item.unit)}</td>
                  <td className="num">{formatQty(item.stock.onHandMilli, item.unit)}</td>
                  <td className="right">
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={added}
                      title={added ? 'Уже добавлено в операцию' : 'Добавить в операцию'}
                      aria-label={`Добавить ${item.code}`}
                      onClick={() => onPick(item)}
                    >
                      +
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="chooser-foot">
        <Pager page={current} totalPages={totalPages} onChange={setPage} />
      </div>
    </section>
  );
}
