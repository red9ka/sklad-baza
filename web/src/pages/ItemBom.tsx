import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { get, put } from '../api';
import { Empty, ErrorBox, PageHeader, Spinner } from '../components/UI';
import { formatQty } from '../format';
import { useDebounced, useFetch } from '../hooks';
import type { Item, ItemDetail } from '../types';

interface BomLine {
  itemId: number;
  code: string;
  name: string;
  unit: string;
  qty: string;
}

export function ItemBom() {
  const { id } = useParams<{ id: string }>();
  const itemId = Number(id);
  const state = useFetch(() => get<{ item: ItemDetail }>(`/api/items/${itemId}`), [itemId]);

  if (state.loading) return <Spinner label="Загружаем артикул…" />;
  if (state.error) return <ErrorBox error={state.error} onRetry={state.reload} />;

  const item = state.data?.item;
  if (!item) {
    return (
      <div>
        <PageHeader title="Артикул не найден" />
        <Empty>
          <Link to="/items">К списку артикулов</Link>
        </Empty>
      </div>
    );
  }
  if (item.kind !== 'product') {
    return (
      <div>
        <PageHeader title="Спецификация" />
        <Empty>Спецификация задаётся только для изделия.</Empty>
        <p style={{ marginTop: 10 }}>
          <Link to={`/items/${item.id}`}>К артикулу</Link>
        </p>
      </div>
    );
  }

  return <BomEditor key={item.id} item={item} />;
}

function BomEditor({ item }: { item: ItemDetail }) {
  const navigate = useNavigate();
  const [bom, setBom] = useState<BomLine[]>(() =>
    item.bom.map((line) => ({
      itemId: line.componentItemId,
      code: line.code,
      name: line.name,
      unit: line.unit,
      qty: formatQty(line.qtyPerUnitMilli, line.unit),
    })),
  );
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const debounced = useDebounced(query, 250);
  const qtyRefs = useRef(new Map<number, HTMLInputElement | null>());
  const highlightTimer = useRef<number | null>(null);

  const partsState = useFetch(() => {
    const params = new URLSearchParams({ kind: 'part' });
    const text = debounced.trim();
    if (text) params.set('search', text);
    return get<{ items: Item[] }>(`/api/items?${params.toString()}`);
  }, [debounced]);

  const parts = (partsState.data?.items ?? []).filter((part) => !part.isArchived);
  const added = new Set(bom.map((line) => line.itemId));

  const flashRow = (componentId: number): void => {
    setHighlight(componentId);
    if (highlightTimer.current) window.clearTimeout(highlightTimer.current);
    highlightTimer.current = window.setTimeout(() => setHighlight(null), 1600);
  };

  const focusRow = (componentId: number): void => {
    flashRow(componentId);
    const input = qtyRefs.current.get(componentId);
    input?.scrollIntoView({ block: 'nearest' });
    input?.focus();
    input?.select();
  };

  const addPart = (part: Item): void => {
    if (bom.some((line) => line.itemId === part.id)) {
      focusRow(part.id);
      return;
    }
    setBom((current) => [
      ...current,
      { itemId: part.id, code: part.code, name: part.name, unit: part.unit, qty: '1' },
    ]);
    window.setTimeout(() => focusRow(part.id), 0);
  };

  const removePart = (componentId: number): void => {
    setBom((current) => current.filter((line) => line.itemId !== componentId));
  };

  const changeQty = (componentId: number, qty: string): void => {
    setBom((current) =>
      current.map((line) => (line.itemId === componentId ? { ...line, qty } : line)),
    );
  };

  const save = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await put(`/api/items/${item.id}/bom`, {
        lines: bom.map((line) => ({ componentItemId: line.itemId, qty: line.qty })),
      });
      navigate(`/items/${item.id}`, { state: { notice: 'Спецификация сохранена' } });
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={
          <span>
            Спецификация <span className="mono">{item.code}</span>
          </span>
        }
        subtitle={item.name}
        actions={
          <>
            <Link className="btn" to={`/items/${item.id}`}>
              Отмена
            </Link>
            <button type="submit" form="bom-form" className="btn btn-primary" disabled={busy}>
              {busy ? 'Сохраняем…' : 'Сохранить'}
            </button>
          </>
        }
      />

      <form id="bom-form" className="stack" onSubmit={save}>
        <div className="bom-layout">
          <section className="card bom-panel">
            <div className="bom-toolbar">
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Поиск по артикулу или названию…"
                aria-label="Поиск детали"
              />
              <span className="muted small">Найдено: {parts.length}</span>
            </div>
            <div className="bom-scroll">
              {partsState.loading ? (
                <Spinner label="Ищем детали…" />
              ) : parts.length === 0 ? (
                <p className="muted small" style={{ padding: 10 }}>
                  {query.trim() ? 'Ничего не найдено.' : 'Деталей пока нет — создайте их в «Артикулах».'}
                </p>
              ) : (
                <table className="table bom-table bom-table-parts">
                  <thead>
                    <tr>
                      <th>Артикул</th>
                      <th>Наименование</th>
                      <th>Ед.</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {parts.map((part) => (
                      <tr key={part.id} className={added.has(part.id) ? 'bom-row-added' : undefined}>
                        <td className="mono small">{part.code}</td>
                        <td title={part.name}>{part.name}</td>
                        <td className="small muted">{part.unit}</td>
                        <td className="right">
                          <button
                            type="button"
                            className="icon-btn bom-add"
                            title={added.has(part.id) ? 'Уже в спецификации — показать строку' : 'Добавить в спецификацию'}
                            aria-label={`Добавить ${part.code}`}
                            onClick={() => addPart(part)}
                          >
                            →
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>

          <section className="card bom-panel">
            <div className="bom-toolbar">
              <strong>Состав спецификации</strong>
              <span className="muted small">
                {bom.length === 0 ? 'пусто' : `${bom.length} поз.`}
              </span>
            </div>
            <div className="bom-scroll">
              {bom.length === 0 ? (
                <p className="muted small" style={{ padding: 10 }}>
                  Добавьте детали из списка слева кнопкой «→».
                </p>
              ) : (
                <table className="table bom-table bom-table-bom">
                  <thead>
                    <tr>
                      <th>Артикул</th>
                      <th>Наименование</th>
                      <th className="num">На 1 изделие</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {bom.map((line) => (
                      <tr
                        key={line.itemId}
                        className={highlight === line.itemId ? 'bom-row-highlight' : undefined}
                      >
                        <td className="mono small">{line.code}</td>
                        <td title={line.name}>{line.name}</td>
                        <td className="num">
                          <span className="bom-qty">
                            <input
                              ref={(element) => {
                                qtyRefs.current.set(line.itemId, element);
                              }}
                              value={line.qty}
                              inputMode="decimal"
                              aria-label={`Количество для ${line.code}`}
                              onChange={(event) => changeQty(line.itemId, event.target.value)}
                            />
                            <span className="muted small">{line.unit}</span>
                          </span>
                        </td>
                        <td className="right">
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ color: 'var(--danger)' }}
                            aria-label={`Убрать ${line.code}`}
                            onClick={() => removePart(line.itemId)}
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </div>

        <p className="muted small">
          Количество — расход на одно изделие, в единицах измерения детали. Пустая спецификация
          допустима: изделие нельзя будет поставить в заказ.
        </p>
        {error ? <ErrorBox error={error} /> : null}
      </form>
    </div>
  );
}
