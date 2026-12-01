import { useEffect, useRef, useState } from 'react';
import { get } from '../api';
import { useDebounced } from '../hooks';
import type { Item } from '../types';

export function ItemPicker({
  kind,
  onPick,
  placeholder = 'Найти по артикулу или названию…',
}: {
  kind: 'part' | 'product';
  onPick: (item: Item) => void;
  placeholder?: string;
}) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const debounced = useDebounced(query, 250);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const text = debounced.trim();
    if (text.length === 0) {
      setItems([]);
      return;
    }
    let cancelled = false;
    setBusy(true);
    get<{ items: Item[] }>(`/api/items?search=${encodeURIComponent(text)}&kind=${kind}`)
      .then((response) => {
        if (cancelled) return;
        setItems(response.items.filter((item) => !item.isArchived).slice(0, 15));
        setOpen(true);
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
  }, [debounced, kind]);

  useEffect(() => {
    const onClick = (event: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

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
          {busy && items.length === 0 ? <div className="picker-item muted">Поиск…</div> : null}
          {!busy && items.length === 0 && debounced.trim().length > 0 ? (
            <div className="picker-item muted">Ничего не найдено</div>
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
