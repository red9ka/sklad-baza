import { Badge } from './UI';
import { formatQty } from '../format';
import type { Box, OrderStatus, Shortage } from '../types';

const BOX_STATUS: Record<Box['status'], { label: string; tone: 'ok' | 'neutral' | 'danger' }> = {
  active: { label: 'Активна', tone: 'ok' },
  closed: { label: 'Закрыта', tone: 'neutral' },
  scrapped: { label: 'Списана', tone: 'danger' },
};

export function BoxStatusBadge({ status }: { status: Box['status'] }) {
  const value = BOX_STATUS[status];
  return <Badge tone={value.tone}>{value.label}</Badge>;
}

const ORDER_STATUS: Record<OrderStatus, { label: string; tone: 'ok' | 'warn' | 'info' | 'neutral' }> = {
  reserved: { label: 'Зарезервирован', tone: 'info' },
  in_progress: { label: 'В работе', tone: 'warn' },
  done: { label: 'Выполнен', tone: 'ok' },
  cancelled: { label: 'Отменён', tone: 'neutral' },
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const value = ORDER_STATUS[status];
  return <Badge tone={value.tone}>{value.label}</Badge>;
}

export function ShortageTable({ shortages }: { shortages: Shortage[] }) {
  return (
    <div className="table-wrap" style={{ marginTop: 8 }}>
      <table className="table">
        <thead>
          <tr>
            <th>Артикул</th>
            <th>Наименование</th>
            <th className="num">Нужно</th>
            <th className="num">Доступно</th>
            <th className="num">Не хватает</th>
          </tr>
        </thead>
        <tbody>
          {shortages.map((row) => (
            <tr key={row.code} className="row-deficit">
              <td className="mono">{row.code}</td>
              <td>{row.name}</td>
              <td className="num">
                {formatQty(row.requiredMilli, row.unit)} {row.unit}
              </td>
              <td className="num">
                {formatQty(row.availableMilli, row.unit)} {row.unit}
              </td>
              <td className="num">
                <strong>{formatQty(row.shortageMilli, row.unit)}</strong> {row.unit}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
