import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { get, post } from '../api';
import { useAuth } from '../auth';
import { BoxStatusBadge } from '../components/Badges';
import { LinesEditor, linesPayload, type LineDraft } from '../components/LinesEditor';
import { Badge, Button, Empty, ErrorBox, Field, Modal, Notice, PageHeader, Spinner } from '../components/UI';
import { MOVEMENT_LABELS, MOVEMENT_TONES } from '../dictionary';
import { formatDateTime, formatQty } from '../format';
import { useFetch } from '../hooks';
import type { Box, Movement } from '../types';

type ActionKind = 'receipt' | 'issue' | 'inventory' | 'move';

const ACTION_TITLES: Record<ActionKind, string> = {
  receipt: 'Приход в коробку',
  issue: 'Расход из коробки',
  inventory: 'Инвентаризация коробки',
  move: 'Переместить коробку',
};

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
  const params = useParams<{ id?: string; token?: string }>();
  const { canManageBoxes, isAdmin, timezone } = useAuth();
  const state = useFetch(
    () =>
      params.token
        ? get<{ box: Box }>(`/api/boxes/token/${params.token}`)
        : get<{ box: Box }>(`/api/boxes/${params.id}`),
    [params.id, params.token],
  );

  const [action, setAction] = useState<ActionKind | null>(null);
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [location, setLocation] = useState('');
  const [modalError, setModalError] = useState<unknown>(null);
  const [pageError, setPageError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const box = state.data?.box;

  if (state.loading) return <Spinner label="Загружаем коробку…" />;
  if (state.error) return <ErrorBox error={state.error} onRetry={state.reload} />;
  if (!box) return <Empty>Коробка не найдена</Empty>;

  const isActive = box.status === 'active';
  const canEdit = canManageBoxes && isActive;

  const openAction = (kind: ActionKind): void => {
    setModalError(null);
    setLines(
      kind === 'inventory'
        ? box.lines.map((line) => ({
            itemId: line.itemId,
            code: line.code,
            name: line.name,
            unit: line.unit,
            qty: formatQty(line.qtyMilli, line.unit),
          }))
        : [],
    );
    setLocation(box.location ?? '');
    setAction(kind);
  };

  const runAction = async (): Promise<void> => {
    setBusy(true);
    setModalError(null);
    try {
      if (action === 'move') {
        await post(`/api/boxes/${box.id}/move`, { location });
      } else if (action === 'receipt') {
        await post(`/api/boxes/${box.id}/receipt`, { lines: linesPayload(lines) });
      } else if (action === 'issue') {
        await post(`/api/boxes/${box.id}/issue`, { lines: linesPayload(lines) });
      } else if (action === 'inventory') {
        await post(`/api/boxes/${box.id}/inventory`, { lines: linesPayload(lines) });
      }
      setAction(null);
      state.reload();
      setRefreshKey((value) => value + 1);
    } catch (cause) {
      setModalError(cause);
    } finally {
      setBusy(false);
    }
  };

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
                <Button onClick={() => openAction('receipt')}>Приход</Button>
                <Button onClick={() => openAction('issue')}>Расход</Button>
                <Button onClick={() => openAction('move')}>Переместить</Button>
                <Button onClick={() => openAction('inventory')}>Пересчёт</Button>
                <Button variant="danger" onClick={closeBox}>
                  Закрыть
                </Button>
              </>
            ) : null}
            {isAdmin && box.status === 'closed' ? <Button onClick={reopenBox}>Открыть заново</Button> : null}
          </>
        }
      />

      {params.token ? (
        <Notice tone="info">
          Коробка открыта по QR-коду. Ссылка: <span className="mono small">{`${window.location.origin}/b/${box.token}`}</span>
        </Notice>
      ) : null}

      {!isActive ? (
        <Notice tone="warn">
          Коробка {box.status === 'closed' ? 'закрыта' : 'списана'} — операции с содержимым недоступны.
        </Notice>
      ) : null}

      {pageError ? <ErrorBox error={pageError} /> : null}

      <div
        className="section"
        style={{ display: 'grid', gap: 14, gridTemplateColumns: 'minmax(0, 2fr) minmax(240px, 1fr)' }}
      >
        <div>
          <h2>Содержимое</h2>
          {box.lines.length === 0 ? (
            <Empty>Коробка пуста.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Артикул</th>
                    <th>Наименование</th>
                    <th className="num">Количество</th>
                    <th className="num">Ед.</th>
                  </tr>
                </thead>
                <tbody>
                  {box.lines.map((line) => (
                    <tr key={line.itemId}>
                      <td className="mono">
                        <Link to={`/items/${line.itemId}`}>{line.code}</Link>
                      </td>
                      <td>{line.name}</td>
                      <td className="num">{formatQty(line.qtyMilli, line.unit)}</td>
                      <td>{line.unit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted small" style={{ marginTop: 8 }}>
            Позиций: {box.lineCount} · всего единиц: {formatQty(box.totalQtyMilli, 'шт')}
          </p>
        </div>

        <div className="card" style={{ textAlign: 'center' }}>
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

      {action ? (
        <Modal
          title={ACTION_TITLES[action]}
          onClose={() => setAction(null)}
          footer={
            <>
              <Button onClick={() => setAction(null)}>Отмена</Button>
              <Button
                variant="primary"
                onClick={runAction}
                disabled={busy || (action !== 'move' && lines.length === 0)}
              >
                {busy ? 'Выполняем…' : 'Применить'}
              </Button>
            </>
          }
        >
          {action === 'move' ? (
            <Field label="Новое место хранения" hint="Например: Стеллаж Б, полка 1">
              <input value={location} onChange={(event) => setLocation(event.target.value)} autoFocus />
            </Field>
          ) : (
            <div className="stack">
              {action === 'inventory' ? (
                <Notice tone="warn">
                  Укажите фактическое количество по всем позициям. Позиции, убранные из списка, будут списаны в ноль.
                </Notice>
              ) : null}
              <LinesEditor
                lines={lines}
                onChange={setLines}
                qtyLabel={action === 'inventory' ? 'Факт' : 'Количество'}
                emptyHint={action === 'inventory'
                  ? 'В коробке нет позиций — добавьте найденные.'
                  : 'Добавьте позиции через поиск.'}
              />
            </div>
          )}
          {modalError ? <ErrorBox error={modalError} /> : null}
          <p className="muted small" style={{ marginTop: 10 }}>
            Операция попадёт в журнал. Отменить её сможет администратор через сторно.
          </p>
        </Modal>
      ) : null}
    </div>
  );
}
