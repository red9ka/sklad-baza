import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { get, post } from '../api';
import { useAuth } from '../auth';
import { BoxStatusBadge } from '../components/Badges';
import { BoxContents } from '../components/BoxContents';
import { Badge, Button, Empty, ErrorBox, Notice, PageHeader, Spinner } from '../components/UI';
import { MOVEMENT_LABELS, MOVEMENT_TONES } from '../dictionary';
import { formatDateTime, formatQty } from '../format';
import { useFetch, useFlash } from '../hooks';
import type { Box, Movement } from '../types';

function BoxHistory({
  boxId,
  refreshKey,
  onChanged,
}: {
  boxId: number;
  refreshKey: number;
  onChanged: () => void;
}) {
  const { timezone, isAdmin } = useAuth();
  const state = useFetch(
    () => get<{ movements: Movement[]; total: number }>(`/api/movements?boxId=${boxId}&limit=50`),
    [boxId, refreshKey],
  );
  const [error, setError] = useState<unknown>(null);

  const reverse = async (txnId: string): Promise<void> => {
    if (!window.confirm('Отменить операцию? Движения будут сторнированы, история сохранится.')) return;
    setError(null);
    try {
      await post(`/api/movements/txn/${txnId}/reverse`);
      onChanged();
    } catch (cause) {
      setError(cause);
    }
  };

  if (state.loading) return <Spinner />;
  if (state.error) return <ErrorBox error={state.error} onRetry={state.reload} />;
  const rows = state.data?.movements ?? [];

  return (
    <div>
      {error ? <ErrorBox error={error} /> : null}
      {rows.length === 0 ? (
        <Empty>По этой коробке ещё не было движений.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Дата</th>
                <th>Операция</th>
                <th>Артикул</th>
                <th className="num">Количество</th>
                <th>Пользователь</th>
                <th>Комментарий</th>
                {isAdmin ? <th /> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className={row.reversed ? 'row-void' : undefined}>
                  <td className="small muted nowrap">{formatDateTime(row.ts, timezone)}</td>
                  <td>
                    <Badge tone={MOVEMENT_TONES[row.kind]}>{MOVEMENT_LABELS[row.kind]}</Badge>
                    {row.reversed ? <span className="badge badge-danger" style={{ marginLeft: 6 }}>отменено</span> : null}
                  </td>
                  <td>
                    {row.itemCode ? <span className="mono small">{row.itemCode}</span> : null}{' '}
                    {row.itemName ?? (row.kind === 'move' ? 'перемещение' : '')}
                  </td>
                  <td className="num">
                    {row.qtyMilli !== 0
                      ? `${row.qtyMilli > 0 ? '+' : ''}${formatQty(row.qtyMilli, row.itemUnit ?? 'шт')} ${row.itemUnit ?? ''}`
                      : '—'}
                  </td>
                  <td className="small">{row.userName ?? row.userLogin ?? '—'}</td>
                  <td className="small">{row.comment ?? '—'}</td>
                  {isAdmin ? (
                    <td className="right">
                      {row.kind !== 'reversal' && !row.reversed ? (
                        <button type="button" className="link" onClick={() => reverse(row.txnId)}>
                          Отменить
                        </button>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function BoxCard() {
  const { id } = useParams<{ id: string }>();
  const { canManageBoxes, isAdmin, timezone } = useAuth();
  const state = useFetch(() => get<{ box: Box }>(`/api/boxes/${id}`), [id]);
  const notice = useFlash();

  const [pageError, setPageError] = useState<unknown>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const box = state.data?.box;

  if (state.loading) return <Spinner label="Загружаем коробку…" />;
  if (state.error) return <ErrorBox error={state.error} onRetry={state.reload} />;
  if (!box) return <Empty>Коробка не найдена</Empty>;

  const isActive = box.status === 'active';
  const canEdit = canManageBoxes && isActive;

  const closeBox = async (): Promise<void> => {
    if (!window.confirm('Закрыть коробку? Она должна быть пустой.')) return;
    setPageError(null);
    try {
      await post(`/api/boxes/${box.id}/close`);
      state.reload();
      setRefreshKey((value) => value + 1);
    } catch (cause) {
      setPageError(cause);
    }
  };

  const reopenBox = async (): Promise<void> => {
    setPageError(null);
    try {
      await post(`/api/boxes/${box.id}/reopen`);
      state.reload();
    } catch (cause) {
      setPageError(cause);
    }
  };

  return (
    <div>
      <PageHeader
        title={
          <span>
            Коробка <span className="mono">{box.code}</span>
          </span>
        }
        subtitle={
          <span className="row" style={{ gap: 8 }}>
            <BoxStatusBadge status={box.status} />
            <span>{box.location ?? 'место не указано'}</span>
            <span className="muted small">· создана {formatDateTime(box.createdAt, timezone)}</span>
            {box.createdByName ? <span className="muted small">· {box.createdByName}</span> : null}
          </span>
        }
        actions={
          <>
            <Link className="btn" to="/boxes">
              К списку
            </Link>
            <Link className="btn" to={`/labels?tokens=${box.token}`}>
              Стикер
            </Link>
            {canEdit ? (
              <>
                <Link className="btn" to={`/boxes/${box.id}/actions/receipt`}>
                  Приход
                </Link>
                <Link className="btn" to={`/boxes/${box.id}/actions/issue`}>
                  Расход
                </Link>
                <Link className="btn" to={`/boxes/${box.id}/actions/move`}>
                  Переместить
                </Link>
                <Link className="btn" to={`/boxes/${box.id}/actions/inventory`}>
                  Пересчёт
                </Link>
                <Button variant="danger" onClick={closeBox}>
                  Закрыть
                </Button>
              </>
            ) : null}
            {isAdmin && box.status === 'closed' ? <Button onClick={reopenBox}>Открыть заново</Button> : null}
          </>
        }
      />

      {!isActive ? (
        <Notice tone="warn">
          Коробка {box.status === 'closed' ? 'закрыта' : 'списана'} — операции с содержимым недоступны.
        </Notice>
      ) : null}

      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      {pageError ? <ErrorBox error={pageError} /> : null}

      <div className="section box-layout">
        <div>
          <h2>Содержимое</h2>
          <BoxContents lines={box.lines} />
          <p className="muted small" style={{ marginTop: 8 }}>
            Позиций: {box.lineCount} · всего единиц: {formatQty(box.totalQtyMilli, 'шт')}
          </p>
        </div>

        <div className="card box-qr-card" style={{ textAlign: 'center' }}>
          <h3>QR-стикер</h3>
          <img
            src={`/api/qr/${box.token}`}
            alt={`QR коробки ${box.code}`}
            style={{ width: 160, height: 160, margin: '6px auto', display: 'block' }}
          />
          <p className="mono small" style={{ wordBreak: 'break-all' }}>
            {`${window.location.origin}/b/${box.token}`}
          </p>
          <Link className="btn" style={{ marginTop: 8 }} to={`/labels?tokens=${box.token}`}>
            Печать
          </Link>
        </div>
      </div>

      <div className="section">
        <h2>История операций</h2>
        <BoxHistory boxId={box.id} refreshKey={refreshKey} onChanged={() => {
          state.reload();
          setRefreshKey((value) => value + 1);
        }} />
      </div>
    </div>
  );
}
