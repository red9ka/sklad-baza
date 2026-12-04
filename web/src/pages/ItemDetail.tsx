import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { del, get, post } from '../api';
import { useAuth } from '../auth';
import { Badge, Button, Empty, ErrorBox, Notice, PageHeader, Spinner } from '../components/UI';
import { formatMoney, formatQty } from '../format';
import { useFetch, useFlash } from '../hooks';
import type { ItemDetail as ItemDetailType } from '../types';

export function ItemDetail() {
  const { id } = useParams();
  const itemId = Number(id);
  const { isAdmin, canManageBoxes } = useAuth();
  const navigate = useNavigate();
  const state = useFetch(() => get<{ item: ItemDetailType }>(`/api/items/${itemId}`), [itemId]);
  const notice = useFlash();

  const [actionError, setActionError] = useState<unknown>(null);

  const item = state.data?.item;

  if (state.loading) return <Spinner label="Загружаем артикул…" />;
  if (state.error) return <ErrorBox error={state.error} onRetry={state.reload} />;
  if (!item) return <Empty>Артикул не найден</Empty>;

  const toggleArchive = async (): Promise<void> => {
    setActionError(null);
    try {
      await post(`/api/items/${item.id}/${item.isArchived ? 'restore' : 'archive'}`);
      state.reload();
    } catch (cause) {
      setActionError(cause);
    }
  };

  const remove = async (): Promise<void> => {
    if (!window.confirm(`Удалить артикул ${item.code}? Действие необратимо.`)) return;
    setActionError(null);
    try {
      await del(`/api/items/${item.id}`);
      navigate('/items', { state: { notice: `Артикул ${item.code} удалён` } });
    } catch (cause) {
      setActionError(cause);
    }
  };

  return (
    <div>
      <PageHeader
        title={
          <span>
            <span className="mono">{item.code}</span> · {item.name}
          </span>
        }
        subtitle={
          <span className="row" style={{ gap: 8 }}>
            {item.kind === 'product' ? <Badge tone="info">изделие</Badge> : <Badge>деталь</Badge>}
            {item.isArchived ? <Badge tone="danger">архив</Badge> : null}
            <span>Ед.: {item.unit}</span>
            {item.category ? <span>· {item.category}</span> : null}
            <span>· Цена: {formatMoney(item.priceCents)} ₽</span>
          </span>
        }
        actions={
          <>
            <Link className="btn" to="/items">
              К списку
            </Link>
            {isAdmin ? (
              <Link className="btn" to={`/items/${item.id}/edit`}>
                Изменить
              </Link>
            ) : null}
            {isAdmin ? (
              <Button variant={item.isArchived ? 'default' : 'danger'} onClick={toggleArchive}>
                {item.isArchived ? 'Вернуть из архива' : 'В архив'}
              </Button>
            ) : null}
            {isAdmin ? (
              <Button
                variant="danger"
                onClick={remove}
                title="Удалить можно только артикул без движений, остатка и связей"
              >
                Удалить
              </Button>
            ) : null}
          </>
        }
      />

      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      {actionError ? <ErrorBox error={actionError} /> : null}

      <div className="grid-cards">
        <div className="stat">
          <div className="stat-label">Остаток</div>
          <div className="stat-value">
            {formatQty(item.kind === 'product' ? item.qtyOnHandMilli : item.stock.onHandMilli, item.unit)}
          </div>
          <div className="stat-note">{item.unit} на складе</div>
        </div>
        <div className="stat">
          <div className="stat-label">Резерв</div>
          <div className="stat-value">{formatQty(item.stock.reservedMilli, item.unit)}</div>
          <div className="stat-note">под открытые заказы</div>
        </div>
        <div className="stat">
          <div className="stat-label">Доступно</div>
          <div className="stat-value">{formatQty(item.stock.availableMilli, item.unit)}</div>
          <div className="stat-note">свободный остаток</div>
        </div>
        <div className="stat">
          <div className="stat-label">Мин. остаток</div>
          <div className="stat-value">{formatQty(item.minQtyMilli, item.unit)}</div>
          <div className="stat-note">{item.stock.availableMilli < item.minQtyMilli ? 'ниже порога' : 'в норме'}</div>
        </div>
      </div>

      {item.kind === 'product' ? (
        <div className="section">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2>Спецификация (BOM)</h2>
            {isAdmin ? (
              <div className="row">
                <Link className="btn" to={`/items/${item.id}/bom`}>
                  {item.bom.length > 0 ? 'Изменить BOM' : 'Задать BOM'}
                </Link>
              </div>
            ) : null}
          </div>
          {item.bom.length === 0 ? (
            <Empty>Спецификация не задана — заказ на изготовление создать нельзя.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Артикул</th>
                    <th>Наименование</th>
                    <th className="num">На 1 изделие</th>
                  </tr>
                </thead>
                <tbody>
                  {item.bom.map((line) => (
                    <tr key={line.componentItemId}>
                      <td className="mono">{line.code}</td>
                      <td>
                        <Link to={`/items/${line.componentItemId}`}>{line.name}</Link>
                      </td>
                      <td className="num">
                        {formatQty(line.qtyPerUnitMilli, line.unit)} {line.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="section">
            <h2>Где лежит</h2>
            {item.boxes.length === 0 ? (
              <Empty>Деталь не лежит ни в одной коробке.</Empty>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Коробка</th>
                      <th>Место</th>
                      <th className="num">Количество</th>
                      <th>Статус</th>
                    </tr>
                  </thead>
                  <tbody>
                    {item.boxes.map((box) => (
                      <tr key={box.id}>
                        <td>
                          <Link className="mono" to={`/boxes/${box.id}`}>
                            {box.code}
                          </Link>
                        </td>
                        <td>{box.location ?? '—'}</td>
                        <td className="num">
                          {formatQty(box.qtyMilli, item.unit)} {item.unit}
                        </td>
                        <td>
                          <Badge tone={box.status === 'active' ? 'ok' : 'neutral'}>
                            {box.status === 'active' ? 'активна' : box.status}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {canManageBoxes ? (
              <p style={{ marginTop: 10 }}>
                <Link to="/boxes/new">Положить в новую коробку →</Link>
              </p>
            ) : null}
          </div>

          {item.usedIn.length > 0 ? (
            <div className="section">
              <h2>Входит в изделия</h2>
              <div className="card">
                <ul className="list-plain">
                  {item.usedIn.map((product) => (
                    <li key={product.productId}>
                      <Link className="mono" to={`/items/${product.productId}`}>
                        {product.code}
                      </Link>
                      <span>{product.name}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
