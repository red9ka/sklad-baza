import { useEffect, useRef, useState } from 'react';
import { get } from '../api';
import { useDebounced } from '../hooks';
import type { Item } from '../types';

export function ItemPicker({
  kind,
  onPick,
  placeholder = 'Найти по артикулу или названию…',
  onlyWithBom = false,
}: {
  kind: 'part' | 'product';
  onPick: (item: Item) => void;
  placeholder?: string;
  /** Показывать в раскрытом списке все изделия с заполненной спецификацией. */
  onlyWithBom?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const debounced = useDebounced(query, 250);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const text = debounced.trim();

  useEffect(() => {
    if (!open) return;
    if (text.length === 0 && !onlyWithBom) {
      setItems([]);
      return;
    }
    let cancelled = false;
    setBusy(true);
    const params = new URLSearchParams({ kind });
    if (text) params.set('search', text);
    if (onlyWithBom) params.set('hasBom', '1');
    get<{ items: Item[] }>(`/api/items?${params.toString()}`)
      .then((response) => {
        if (cancelled) return;
        setItems(response.items.filter((item) => !item.isArchived).slice(0, 50));
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, text, kind, onlyWithBom]);

  useEffect(() => {
    const onClick = (event: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const emptyLabel = text
    ? 'Ничего не найдено'
    : onlyWithBom
      ? 'Нет изделий с заполненной спецификацией'
      : '';

  return (
    <div className="picker" ref={containerRef}>
      <input
        value={query}
        placeholder={placeholder}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setOpen(false);
        }}
        aria-label="Поиск артикула"
      />
      {open ? (
        <div className="picker-results">
          {!text && onlyWithBom && items.length > 0 ? (
            <div className="picker-head">
              Изделия со спецификацией: {items.length}
              {items.length === 50 ? ' (первые 50)' : ''}
            </div>
          ) : null}
          {busy && items.length === 0 ? (
            <div className="picker-item muted">{text ? 'Поиск…' : 'Загружаем список…'}</div>
          ) : null}
          {!busy && items.length === 0 && emptyLabel ? (
            <div className="picker-item muted">{emptyLabel}</div>
          ) : null}
          {items.map((item) => (
            <div
              key={item.id}
              className="picker-item"
              onMouseDown={(event) => {
                event.preventDefault();
                onPick(item);
                setQuery('');
                setOpen(false);
              }}
            >
              <span className="mono small">{item.code}</span> — {item.name}
              <span className="muted small"> · {item.unit}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
