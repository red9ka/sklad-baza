import { Link } from 'react-router-dom';
import { get } from '../api';
import { useAuth } from '../auth';
import { OrderStatusBadge } from '../components/Badges';
import { Badge, Empty, ErrorBox, PageHeader, Spinner } from '../components/UI';
import { MOVEMENT_LABELS, MOVEMENT_TONES } from '../dictionary';
import { formatDateTime, formatQty, pluralQty } from '../format';
import { useFetch } from '../hooks';
import type { BoxListItem, Movement, Order, StockReportRow } from '../types';

export function Dashboard() {
  const { timezone, canManageBoxes } = useAuth();
  const stock = useFetch(() => get<{ rows: StockReportRow[] }>('/api/reports/stock'), []);
  const orders = useFetch(() => get<{ orders: Order[] }>('/api/orders?openOnly=1'), []);
  const movements = useFetch(
    () => get<{ movements: Movement[]; total: number }>('/api/movements?limit=8'),
    [],
  );
  const boxes = useFetch(
    () => get<{ rows: BoxListItem[]; total: number }>('/api/boxes?status=active&limit=1'),
    [],
  );

  const error = stock.error ?? orders.error ?? movements.error ?? boxes.error;
  const loading = stock.loading || orders.loading || movements.loading || boxes.loading;

  if (loading && !error) return <Spinner label="Загружаем сводку…" />;
  if (error) return <ErrorBox error={error} onRetry={() => { stock.reload(); orders.reload(); movements.reload(); boxes.reload(); }} />;

  const stockRows = stock.data?.rows ?? [];
  const deficits = stockRows
    .filter((row) => row.deficit)
    .sort((a, b) => a.availableMilli - a.minQtyMilli - (b.availableMilli - b.minQtyMilli))
    .slice(0, 6);
  const openOrders = (orders.data?.orders ?? []).slice(0, 5);
  const lastMovements = movements.data?.movements ?? [];

  return (
    <div>
      <PageHeader
        title="Сводка склада"
        subtitle="Остатки, резервы и последние операции"
        actions={
          canManageBoxes ? (
            <Link className="btn btn-primary" to="/boxes/new">
              Новая коробка
            </Link>
          ) : null
        }
      />

      <div className="grid-cards">
        <div className="stat">
          <div className="stat-label">Позиции</div>
          <div className="stat-value">{stockRows.length}</div>
          <div className="stat-note">
            {pluralQty(stockRows.length, ['артикул', 'артикула', 'артикулов'])} в справочнике
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">Активные коробки</div>
          <div className="stat-value">{boxes.data?.total ?? 0}</div>
          <div className="stat-note">на складе</div>
        </div>
        <div className="stat">
          <div className="stat-label">Открытые заказы</div>
          <div className="stat-value">{orders.data?.orders.length ?? 0}</div>
          <div className="stat-note">на изготовление</div>
        </div>
        <div className="stat">
          <div className="stat-label">Дефицит</div>
          <div className="stat-value" style={{ color: deficits.length > 0 ? 'var(--warn)' : undefined }}>
            {stockRows.filter((row) => row.deficit).length}
          </div>
          <div className="stat-note">ниже минимального остатка</div>
        </div>
      </div>

      <div
        className="section"
        style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))' }}
      >
        <div>
          <h2>Требуют закупки</h2>
          {deficits.length === 0 ? (
            <Empty>Все остатки выше минимальных.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Артикул</th>
                    <th>Наименование</th>
                    <th className="num">Доступно</th>
                    <th className="num">Мин.</th>
                  </tr>
                </thead>
                <tbody>
                  {deficits.map((row) => (
                    <tr key={row.id} className="row-deficit">
                      <td className="mono">{row.code}</td>
                      <td>
                        <Link to={`/items/${row.id}`}>{row.name}</Link>
                      </td>
                      <td className="num">
                        {formatQty(row.availableMilli, row.unit)} {row.unit}
                      </td>
                      <td className="num">
                        {formatQty(row.minQtyMilli, row.unit)} {row.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div>
          <h2>Открытые заказы</h2>
          {openOrders.length === 0 ? (
            <Empty>Заказов на изготовление нет.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Заказ</th>
                    <th>Изделие</th>
                    <th className="num">Готово</th>
                    <th>Статус</th>
                  </tr>
                </thead>
                <tbody>
                  {openOrders.map((order) => (
                    <tr key={order.id}>
                      <td>
                        <Link className="mono" to={`/orders/${order.id}`}>
                          {order.number}
                        </Link>
                      </td>
                      <td>
                        <span className="mono small">{order.productCode}</span> {order.productName}
                      </td>
                      <td className="num">
                        {formatQty(order.qtyDoneMilli, order.productUnit)} /{' '}
                        {formatQty(order.qtyPlannedMilli, order.productUnit)}
                      </td>
                      <td>
                        <OrderStatusBadge status={order.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="section">
        <h2>Последние движения</h2>
        {lastMovements.length === 0 ? (
          <Empty>Журнал пока пуст.</Empty>
        ) : (
          <div className="card">
            <ul className="list-plain">
              {lastMovements.map((row) => (
                <li key={row.id}>
                  <Badge tone={MOVEMENT_TONES[row.kind]}>{MOVEMENT_LABELS[row.kind]}</Badge>
                  <span className="muted small nowrap">{formatDateTime(row.ts, timezone)}</span>
                  <span>
                    {row.itemCode ? <span className="mono small">{row.itemCode}</span> : null}{' '}
                    {row.itemName ?? ''}
                    {row.qtyMilli !== 0 ? (
                      <strong>
                        {' '}
                        {row.qtyMilli > 0 ? '+' : ''}
                        {formatQty(row.qtyMilli, row.itemUnit ?? 'шт')} {row.itemUnit ?? ''}
                      </strong>
                    ) : null}
                  </span>
                  {row.boxCode ? (
                    <Link className="small" to={`/boxes/${row.boxId ?? ''}`}>
                      {row.boxCode}
                    </Link>
                  ) : null}
                  <span className="spacer" />
                  <span className="muted small">{row.userName ?? row.userLogin ?? ''}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p style={{ marginTop: 10 }}>
          <Link to="/journal">Открыть весь журнал →</Link>
        </p>
      </div>
    </div>
  );
}
