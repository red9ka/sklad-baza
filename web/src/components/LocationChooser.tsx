import { useEffect, useState } from 'react';
import { get } from '../api';
import { useFitRows, useFetch } from '../hooks';
import { Pager } from './Pager';
import { ErrorBox, Spinner } from './UI';

/** Список существующих мест хранения: выбрать готовое или вписать новое рядом. */
export function LocationChooser({
  selected,
  onPick,
}: {
  selected: string;
  onPick: (location: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const { containerRef, pageSize } = useFitRows(38);
  const state = useFetch(() => get<{ locations: string[] }>('/api/boxes/locations'), []);

  const text = query.trim().toLowerCase();
  const locations = (state.data?.locations ?? []).filter(
    (location) => !text || location.toLowerCase().includes(text),
  );

  useEffect(() => {
    setPage(0);
  }, [query]);

  const totalPages = Math.max(1, Math.ceil(locations.length / pageSize));
  const current = Math.min(page, totalPages - 1);
  const visible = locations.slice(current * pageSize, current * pageSize + pageSize);

  return (
    <section className="card bom-panel" ref={containerRef}>
      <div className="bom-toolbar">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Поиск места хранения…"
          aria-label="Поиск места хранения"
        />
        <span className="muted small">{locations.length}</span>
      </div>
      {state.loading ? (
        <Spinner label="Загружаем места…" />
      ) : state.error ? (
        <ErrorBox error={state.error} onRetry={state.reload} />
      ) : locations.length === 0 ? (
        <p className="muted small" style={{ padding: 12 }}>
          Мест пока нет — впишите новое справа.
        </p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Место хранения</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {visible.map((location) => (
              <tr key={location} className={location === selected ? 'chooser-row-added' : undefined}>
                <td>{location}</td>
                <td className="right">
                  <button type="button" className="link" onClick={() => onPick(location)}>
                    {location === selected ? 'выбрано' : 'выбрать'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="chooser-foot">
        <Pager page={current} totalPages={totalPages} onChange={setPage} />
      </div>
    </section>
  );
}
