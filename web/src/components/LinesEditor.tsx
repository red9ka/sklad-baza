import { ItemPicker } from './ItemPicker';
import type { Item } from '../types';

export interface LineDraft {
  itemId: number;
  code: string;
  name: string;
  unit: string;
  qty: string;
}

export function LinesEditor({
  lines,
  onChange,
  kind = 'part',
  qtyLabel = 'Кол-во',
  emptyHint = 'Добавьте позиции через поиск выше.',
  showPicker = true,
}: {
  lines: LineDraft[];
  onChange: (lines: LineDraft[]) => void;
  kind?: 'part' | 'product';
  qtyLabel?: string;
  emptyHint?: string;
  showPicker?: boolean;
}) {
  const addItem = (item: Item): void => {
    if (lines.some((line) => line.itemId === item.id)) return;
    onChange([
      ...lines,
      { itemId: item.id, code: item.code, name: item.name, unit: item.unit, qty: '1' },
    ]);
  };

  return (
    <div className="lines-editor">
      {showPicker ? <ItemPicker kind={kind} onPick={addItem} /> : null}
      {lines.length === 0 ? <p className="muted small">{emptyHint}</p> : null}
      {lines.map((line, index) => (
        <div className="line-row" key={line.itemId}>
          <span className="line-name" title={line.name}>
            <span className="mono small">{line.code}</span> {line.name}
          </span>
          <input
            value={line.qty}
            inputMode="decimal"
            aria-label={`${qtyLabel} для ${line.code}`}
            onChange={(event) => {
              const next = [...lines];
              const current = next[index];
              if (!current) return;
              next[index] = { ...current, qty: event.target.value };
              onChange(next);
            }}
          />
          <span className="muted small">{line.unit}</span>
          <button
            type="button"
            className="icon-btn"
            style={{ color: 'var(--danger)' }}
            aria-label={`Убрать ${line.code}`}
            onClick={() => onChange(lines.filter((_, position) => position !== index))}
          >
            ×
          </button>
        </div>
      ))}
      {lines.length > 0 ? (
        <p className="muted small">{qtyLabel} указывается в единицах артикула.</p>
      ) : null}
    </div>
  );
}

export function linesPayload(lines: LineDraft[]): { itemId: number; qty: string }[] {
  return lines.map((line) => ({ itemId: line.itemId, qty: line.qty }));
}
