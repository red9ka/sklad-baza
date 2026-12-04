import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { get, post } from '../api';
import { useAuth } from '../auth';
import { ItemChooser } from '../components/ItemChooser';
import { LinesEditor, linesPayload, type LineDraft } from '../components/LinesEditor';
import { LocationChooser } from '../components/LocationChooser';
import { Empty, ErrorBox, Field, Notice, PageHeader, Spinner } from '../components/UI';
import { formatQty } from '../format';
import { useFetch } from '../hooks';
import type { Box, Item } from '../types';

type ActionKind = 'receipt' | 'issue' | 'inventory' | 'move';

const ACTION_TITLES: Record<ActionKind, string> = {
  receipt: 'Приход в коробку',
  issue: 'Расход из коробки',
  move: 'Переместить коробку',
  inventory: 'Инвентаризация коробки',
};

function isActionKind(value: string | undefined): value is ActionKind {
  return value === 'receipt' || value === 'issue' || value === 'inventory' || value === 'move';
}

export function BoxAction() {
  const { id, action } = useParams<{ id: string; action: string }>();
  const { canManageBoxes } = useAuth();
  const state = useFetch(() => get<{ box: Box }>(`/api/boxes/${id}`), [id]);

  if (!isActionKind(action)) {
    return (
      <div>
        <PageHeader title="Неизвестная операция" />
        <Empty>
          <Link to={id ? `/boxes/${id}` : '/boxes'}>Вернуться к коробке</Link>
        </Empty>
      </div>
    );
  }

  if (state.loading) return <Spinner label="Загружаем коробку…" />;
  if (state.error) return <ErrorBox error={state.error} onRetry={state.reload} />;

  const box = state.data?.box;
  if (!box) {
    return (
      <div>
        <PageHeader title={ACTION_TITLES[action]} />
        <Empty>
          <Link to="/boxes">К списку коробок</Link>
        </Empty>
      </div>
    );
  }

  const blockedNotice = !canManageBoxes
    ? 'Недостаточно прав для этой операции.'
    : box.status !== 'active'
      ? `Коробка ${box.status === 'closed' ? 'закрыта' : 'списана'} — операции с содержимым недоступны.`
      : null;

  if (blockedNotice) {
    return (
      <div>
        <PageHeader title={ACTION_TITLES[action]} subtitle={<span className="mono">{box.code}</span>} />
        <Notice tone="warn">{blockedNotice}</Notice>
        <p style={{ marginTop: 10 }}>
          <Link to={`/boxes/${box.id}`}>Вернуться к коробке</Link>
        </p>
      </div>
    );
  }

  return <BoxActionForm key={`${box.id}-${action}`} box={box} kind={action} />;
}

function BoxActionForm({ box, kind }: { box: Box; kind: ActionKind }) {
  const navigate = useNavigate();
  const [lines, setLines] = useState<LineDraft[]>(() =>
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
  const [location, setLocation] = useState(box.location ?? '');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (kind === 'move') {
        await post(`/api/boxes/${box.id}/move`, { location });
      } else {
        await post(`/api/boxes/${box.id}/${kind}`, { lines: linesPayload(lines) });
      }
      navigate(`/boxes/${box.id}`, { state: { notice: `${ACTION_TITLES[kind]}: готово` } });
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  const submitDisabled = busy || (kind !== 'move' && lines.length === 0);
  const boxQty = new Map(box.lines.map((line) => [line.itemId, line.qtyMilli]));
  const addedIds = new Set(lines.map((line) => line.itemId));

  const addLine = (item: Item): void => {
    setLines((current) =>
      current.some((line) => line.itemId === item.id)
        ? current
        : [
            ...current,
            { itemId: item.id, code: item.code, name: item.name, unit: item.unit, qty: '1' },
          ],
    );
  };

  return (
    <div>
      <PageHeader
        title={ACTION_TITLES[kind]}
        subtitle={
          <span className="row" style={{ gap: 8 }}>
            <span>
              Коробка <span className="mono">{box.code}</span>
            </span>
            {box.location ? <span className="muted">· {box.location}</span> : null}
          </span>
        }
      />
      <form className="stack" onSubmit={submit}>
        {kind === 'move' ? (
          <div className="bom-layout">
            <LocationChooser selected={location} onPick={setLocation} />
            <section className="card stack">
              <Field label="Новое место хранения" hint="Выберите слева или впишите своё">
                <input
                  value={location}
                  autoFocus
                  onChange={(event) => setLocation(event.target.value)}
                />
              </Field>
              <p className="muted small">Текущее место: {box.location ?? 'не указано'}</p>
            </section>
          </div>
        ) : kind === 'inventory' ? (
          <section className="card stack">
            <Notice tone="warn">
              Укажите фактическое количество по всем позициям. Позиции, убранные из списка, будут
              списаны в ноль.
            </Notice>
            <LinesEditor
              lines={lines}
              onChange={setLines}
              qtyLabel="Факт"
              emptyHint="В коробке нет позиций — добавьте найденные."
            />
          </section>
        ) : (
          <div className="bom-layout">
            <ItemChooser boxQty={boxQty} addedIds={addedIds} onPick={addLine} />
            <section className="card bom-panel">
              <div className="bom-toolbar">
                <strong>{kind === 'receipt' ? 'Принимаем' : 'Списываем'}</strong>
                <span className="muted small">
                  {lines.length === 0 ? 'пусто' : `${lines.length} поз.`}
                </span>
              </div>
              <div className="chooser-body">
                <LinesEditor
                  lines={lines}
                  onChange={setLines}
                  qtyLabel="Количество"
                  emptyHint="Выберите детали в списке слева."
                  showPicker={false}
                />
              </div>
            </section>
          </div>
        )}
        <section className="card stack">
          {error ? <ErrorBox error={error} /> : null}
          <p className="muted small">
            Операция попадёт в журнал. Отменить её сможет администратор через сторно.
          </p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Link className="btn" to={`/boxes/${box.id}`}>
              Отмена
            </Link>
            <button type="submit" className="btn btn-primary" disabled={submitDisabled}>
              {busy ? 'Выполняем…' : 'Применить'}
            </button>
          </div>
        </section>
      </form>
    </div>
  );
}
