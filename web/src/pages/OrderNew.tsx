import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { post } from '../api';
import { useAuth } from '../auth';
import { ItemPicker } from '../components/ItemPicker';
import { ErrorBox, Field, Notice, PageHeader } from '../components/UI';
import type { Item, Order } from '../types';
import { ShortagesFromError } from './Orders';

export function OrderNew() {
  const { canAssemble } = useAuth();
  const navigate = useNavigate();
  const [product, setProduct] = useState<Item | null>(null);
  const [qty, setQty] = useState('1');
  const [dueDate, setDueDate] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!product) return;
    setBusy(true);
    setError(null);
    try {
      const response = await post<{ order: Order }>('/api/orders', {
        productItemId: product.id,
        qty,
        dueDate: dueDate || undefined,
        comment: comment || undefined,
      });
      navigate(`/orders/${response.order.id}`, { state: { notice: 'Заказ создан и детали зарезервированы' } });
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  if (!canAssemble) {
    return (
      <div>
        <PageHeader title="Новый заказ на изготовление" />
        <Notice tone="warn">Недостаточно прав для создания заказа.</Notice>
        <p style={{ marginTop: 10 }}>
          <Link to="/orders">К списку заказов</Link>
        </p>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Новый заказ на изготовление"
        subtitle="Детали резервируются сразу; если их не хватает — заказ не создастся"
      />
      <form className="card stack" onSubmit={submit}>
        <Field
          label="Изделие"
          required
          hint="В списке — только изделия с заполненной спецификацией; можно ввести артикул или название для поиска"
        >
          {product ? (
            <div className="line-row">
              <span className="line-name">
                <span className="mono small">{product.code}</span> {product.name}
              </span>
              <button type="button" className="link" onClick={() => setProduct(null)}>
                сменить
              </button>
            </div>
          ) : (
            <ItemPicker
              kind="product"
              onlyWithBom
              onPick={setProduct}
              placeholder="Выберите изделие или начните вводить артикул…"
            />
          )}
        </Field>
        <div className="form-grid">
          <Field label="Количество изделий" required>
            <input value={qty} inputMode="decimal" onChange={(event) => setQty(event.target.value)} />
          </Field>
          <Field label="Срок изготовления">
            <input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
          </Field>
        </div>
        <Field label="Комментарий">
          <input value={comment} onChange={(event) => setComment(event.target.value)} />
        </Field>
        {error ? <ErrorBox error={error} /> : null}
        <ShortagesFromError error={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Link className="btn" to="/orders">
            Отмена
          </Link>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || !product || !qty}
          >
            {busy ? 'Резервируем…' : 'Создать и зарезервировать'}
          </button>
        </div>
      </form>
    </div>
  );
}
