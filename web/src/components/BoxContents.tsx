import { formatQty } from '../format';
import type { BoxLine } from '../types';

export function BoxContents({
  lines,
  emptyText = 'Коробка пуста.',
}: {
  lines: BoxLine[];
  emptyText?: string;
}) {
  if (lines.length === 0) return <p className="muted">{emptyText}</p>;
  return (
    <ul className="part-list">
      {lines.map((line) => (
        <li className="part-row" key={line.itemId}>
          <div className="part-main">
            <span className="part-code mono">{line.code}</span>
            <span className="part-name">{line.name}</span>
          </div>
          <div className="part-qty">
            {formatQty(line.qtyMilli, line.unit)}
            <span className="part-unit">{line.unit}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
