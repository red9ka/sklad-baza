import { useState } from 'react';
import { Link } from 'react-router-dom';
import { get } from '../api';
import { useAuth } from '../auth';
import { Badge, Empty, ErrorBox, Field, PageHeader, Spinner, Tabs } from '../components/UI';
import { formatDate, formatMoney, formatQty } from '../format';
import { useFetch } from '../hooks';
import type { AssemblyReportRow, BoxesReportRow, StockReportRow } from '../types';

type Tab = 'stock' | 'boxes' | 'assembly';

export function Reports() {
  const { timezone } = useAuth();
  const [tab, setTab] = useState<Tab>('stock');
  const [onlyDeficit, setOnlyDeficit] = useState(false);
  const [includeClosed, setIncludeClosed] = useState(false);
  const [search, setSearch] = useState('');

  const stock = useFetch(
    () => get<{ rows: StockReportRow[] }>(`/api/reports/stock?onlyDeficit=${onlyDeficit ? '1' : '0'}`),
    [onlyDeficit],
  );
  const boxes = useFetch(
    () => get<{ rows: BoxesReportRow[] }>(`/api/reports/boxes?includeClosed=${includeClosed ? '1' : '0'}`),
    [includeClosed],
  );
  const assembly = useFetch(() => get<{ rows: AssemblyReportRow[] }>('/api/reports/assembly'), []);

  const query = search.trim().toLowerCase();
  const stockRows = (stock.data?.rows ?? []).filter(
    (row) =>
      !query ||
      row.code.toLowerCase().includes(query) ||
      row.name.toLowerCase().includes(query) ||
      (row.category ?? '').toLowerCase().includes(query),
  );
  const boxRows = (boxes.data?.rows ?? []).filter(
    (row) =>
      !query ||
      row.code.toLowerCase().includes(query) ||
      (row.location ?? '').toLowerCase().includes(query) ||
      row.contents.toLowerCase().includes(query),
  );
  const assemblyRows = (assembly.data?.rows ?? []).filter(
    (row) => !query || row.number.toLowerCase().includes(query) || row.product.toLowerCase().includes(query),
  );

  const error = stock.error ?? boxes.error ?? assembly.error;

  return (
    <div>
      <PageHeader title="Отчёты" subtitle="Остатки, содержимое коробок и ход сборки" />

      <Tabs
        tabs={[
          { id: 'stock', label: 'Остатки' },
          { id: 'boxes', label: 'Коробки' },
          { id: 'assembly', label: 'Сборка' },
        ]}
        active={tab}
        onChange={setTab}
      />

      <div className="search-row">
        <Field label="Фильтр по таблице">
          <input
            value={search}
            placeholder="Артикул, наименование, код коробки…"
            onChange={(event) => setSearch(event.target.value)}
          />
        </Field>
        {tab === 'stock' ? (
          <label className="row small" style={{ gap: 6, paddingBottom: 9 }}>
            <input
              type="checkbox"
              checked={onlyDeficit}
              style={{ width: 'auto', minHeight: 'auto' }}
              onChange={(event) => setOnlyDeficit(event.target.checked)}
            />
            Только дефицит
          </label>
        ) : null}
        {tab === 'boxes' ? (
          <label className="row small" style={{ gap: 6, paddingBottom: 9 }}>
            <input
              type="checkbox"
              checked={includeClosed}
              style={{ width: 'auto', minHeight: 'auto' }}
              onChange={(event) => setIncludeClosed(event.target.checked)}
            />
            Включая закрытые
          </label>
        ) : null}
        <span className="spacer" />
        {tab === 'stock' ? (
          <a className="btn" href={`/api/reports/export/stock?onlyDeficit=${onlyDeficit ? '1' : '0'}`}>
            Экспорт в Excel
          </a>
        ) : null}
        {tab === 'boxes' ? (
          <a className="btn" href={`/api/reports/export/boxes?includeClosed=${includeClosed ? '1' : '0'}`}>
            Экспорт в Excel
          </a>
        ) : null}
        {tab === 'assembly' ? (
          <a className="btn" href="/api/reports/export/assembly">
            Экспорт в Excel
          </a>
        ) : null}
      </div>

      {error ? <ErrorBox error={error} onRetry={() => { stock.reload(); boxes.reload(); assembly.reload(); }} /> : null}

      {tab === 'stock' ? (
        stock.loading ? (
          <Spinner />
        ) : stockRows.length === 0 ? (
          <Empty>Нет данных для отчёта.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Артикул</th>
                  <th>Наименование</th>
                  <th>Категория</th>
                  <th className="num">Остаток</th>
                  <th className="num">Резерв</th>
                  <th className="num">Доступно</th>
                  <th className="num">Мин.</th>
                  <th className="num">Цена, ₽</th>
                  <th className="num">Стоимость, ₽</th>
                </tr>
              </thead>
              <tbody>
                {stockRows.map((row) => (
                  <tr key={row.id} className={row.deficit ? 'row-deficit' : undefined}>
                    <td className="mono">
                      <Link to={`/items/${row.id}`}>{row.code}</Link>
                    </td>
                    <td>{row.name}</td>
                    <td className="small muted">{row.category ?? '—'}</td>
                    <td className="num">{formatQty(row.onHandMilli, row.unit)}</td>
                    <td className="num">{formatQty(row.reservedMilli, row.unit)}</td>
                    <td className="num">
                      {formatQty(row.availableMilli, row.unit)}{' '}
                      {row.deficit ? <Badge tone="warn">дефицит</Badge> : null}
                    </td>
                    <td className="num">{formatQty(row.minQtyMilli, row.unit)}</td>
                    <td className="num">{formatMoney(row.priceCents)}</td>
                    <td className="num">{formatMoney(row.valueCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}

      {tab === 'boxes' ? (
        boxes.loading ? (
          <Spinner />
        ) : boxRows.length === 0 ? (
          <Empty>Коробок нет.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Код</th>
                  <th>Место</th>
                  <th>Статус</th>
                  <th className="num">Позиций</th>
                  <th className="num">Единиц</th>
                  <th>Содержимое</th>
                </tr>
              </thead>
              <tbody>
                {boxRows.map((row) => (
                  <tr key={row.id}>
                    <td className="mono">
                      <Link to={`/boxes/${row.id}`}>{row.code}</Link>
                    </td>
                    <td>{row.location ?? '—'}</td>
                    <td>
                      <Badge tone={row.status === 'active' ? 'ok' : 'neutral'}>
                        {row.status === 'active' ? 'активна' : 'закрыта'}
                      </Badge>
                    </td>
                    <td className="num">{row.lineCount}</td>
                    <td className="num">{formatQty(row.totalQtyMilli, 'шт')}</td>
                    <td className="small">{row.contents || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}

      {tab === 'assembly' ? (
        assembly.loading ? (
          <Spinner />
        ) : assemblyRows.length === 0 ? (
          <Empty>Заказов на изготовление нет.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Заказ</th>
                  <th>Изделие</th>
                  <th>Статус</th>
                  <th className="num">План</th>
                  <th className="num">Выпущено</th>
                  <th>Срок</th>
                  <th>Создан</th>
                  <th>Нехватка</th>
                </tr>
              </thead>
              <tbody>
                {assemblyRows.map((row) => (
                  <tr key={row.id} className={row.shortages ? 'row-deficit' : undefined}>
                    <td className="mono">
                      <Link to={`/orders/${row.id}`}>{row.number}</Link>
                    </td>
                    <td>{row.product}</td>
                    <td className="small">{row.status}</td>
                    <td className="num">{formatQty(row.qtyPlannedMilli, 'шт')}</td>
                    <td className="num">{formatQty(row.qtyDoneMilli, 'шт')}</td>
                    <td className="small">{row.dueDate ?? '—'}</td>
                    <td className="small muted">{formatDate(row.createdAt, timezone)}</td>
                    <td className="small">{row.shortages || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}
    </div>
  );
}
