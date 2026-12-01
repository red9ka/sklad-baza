import { useState } from 'react';
import { Link } from 'react-router-dom';
import { post } from '../api';
import { useAuth } from '../auth';
import { LinesEditor, linesPayload, type LineDraft } from '../components/LinesEditor';
import { Button, ErrorBox, Field, Notice, PageHeader } from '../components/UI';
import type { Box } from '../types';

export function BoxNew() {
  const { canManageBoxes } = useAuth();
  const [code, setCode] = useState('');
  const [location, setLocation] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Box | null>(null);

  if (!canManageBoxes) {
    return (
      <div>
        <PageHeader title="Новая коробка" />
        <Notice tone="warn">Создавать коробки может кладовщик или администратор.</Notice>
      </div>
    );
  }

  if (created) {
    return (
      <div style={{ maxWidth: 620 }}>
        <PageHeader title={`Коробка ${created.code} создана`} />
        <div className="card stack">
          <p>
            Место: <strong>{created.location ?? 'не указано'}</strong>
          </p>
          <p className="muted small">
            Токен для QR: <span className="mono">{created.token}</span>
          </p>
          <div className="row">
            <Link className="btn btn-primary" to={`/labels?tokens=${created.token}`}>
              Напечатать стикер
            </Link>
            <Link className="btn" to={`/boxes/${created.id}`}>
              Открыть коробку
            </Link>
            <Button onClick={() => {
              setCreated(null);
              setCode('');
              setLocation('');
              setNote('');
              setLines([]);
            }}>
              Создать ещё
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await post<{ box: Box }>('/api/boxes', {
        code: code.trim() || undefined,
        location,
        note,
        lines: linesPayload(lines),
      });
      setCreated(response.box);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ maxWidth: 720 }}>
      <PageHeader
        title="Новая коробка"
        subtitle="Код можно не указывать — система присвоит свой"
        actions={
          <Link className="btn" to="/boxes">
            К списку
          </Link>
        }
      />
      <form className="card stack" onSubmit={submit}>
        <div className="form-grid">
          <Field label="Код коробки" hint="Необязательно. Например: BOX-12 или A-3">
            <input value={code} onChange={(event) => setCode(event.target.value)} />
          </Field>
          <Field label="Место хранения" hint="Например: Стеллаж A, полка 2">
            <input value={location} onChange={(event) => setLocation(event.target.value)} />
          </Field>
        </div>
        <Field label="Примечание">
          <input value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>

        <div>
          <h3>Содержимое</h3>
          <LinesEditor
            lines={lines}
            onChange={setLines}
            emptyHint="Пустую коробку можно наполнить позже — или добавьте детали сразу."
          />
        </div>

        {error ? <ErrorBox error={error} /> : null}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="primary" type="submit" disabled={busy}>
            {busy ? 'Создаём…' : 'Создать коробку'}
          </Button>
        </div>
      </form>
    </div>
  );
}
