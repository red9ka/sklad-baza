import { useId, useState } from 'react';
import { get, patch, post } from '../api';
import { ErrorBox, Field } from '../components/UI';
import { UNITS } from '../dictionary';
import { formatQty } from '../format';
import { useFetch } from '../hooks';
import type { Item } from '../types';

export function ItemForm({
  item,
  onSaved,
  onCancel,
}: {
  item?: Item;
  onSaved: (item: Item) => void;
  onCancel: () => void;
}) {
  const [code, setCode] = useState(item?.code ?? '');
  const [name, setName] = useState(item?.name ?? '');
  const [kind, setKind] = useState<'part' | 'product'>(item?.kind ?? 'part');
  const [unit, setUnit] = useState(item?.unit ?? 'шт');
  const [category, setCategory] = useState(item?.category ?? '');
  const [minQty, setMinQty] = useState(item ? formatQty(item.minQtyMilli, item.unit) : '0');
  const [price, setPrice] = useState(
    item ? (item.priceCents / 100).toFixed(2).replace('.', ',') : '0,00',
  );
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const categoriesState = useFetch(() => get<{ categories: string[] }>('/api/items/categories'), []);
  const categories = categoriesState.data?.categories ?? [];
  const categoryListId = useId();

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const body = { code, name, unit, category, minQty, price, ...(item ? {} : { kind }) };
    try {
      const response = item
        ? await patch<{ item: Item }>(`/api/items/${item.id}`, body)
        : await post<{ item: Item }>('/api/items', body);
      onSaved(response.item);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="stack" onSubmit={submit}>
      {!item ? (
        <Field label="Тип" hint="Тип нельзя изменить после создания">
          <select value={kind} onChange={(event) => setKind(event.target.value as 'part' | 'product')}>
            <option value="part">Деталь</option>
            <option value="product">Изделие</option>
          </select>
        </Field>
      ) : null}
      <div className="form-grid">
        <Field label="Артикул" required>
          <input value={code} onChange={(event) => setCode(event.target.value)} autoFocus />
        </Field>
        <Field label="Единица измерения">
          <select value={unit} onChange={(event) => setUnit(event.target.value)}>
            {UNITS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Наименование" required>
        <input value={name} onChange={(event) => setName(event.target.value)} />
      </Field>
      <Field label="Категория" hint="Можно выбрать из существующих или вписать новую">
        <input
          value={category}
          list={categoryListId}
          onChange={(event) => setCategory(event.target.value)}
          placeholder="Например: Крепёж"
        />
        <datalist id={categoryListId}>
          {categories.map((value) => (
            <option key={value} value={value} />
          ))}
        </datalist>
      </Field>
      <div className="form-grid">
        <Field label="Мин. остаток" hint="Порог для отчёта о дефиците">
          <input
            value={minQty}
            inputMode="decimal"
            onChange={(event) => setMinQty(event.target.value)}
          />
        </Field>
        <Field label="Цена, ₽" hint="Для оценки запасов">
          <input
            value={price}
            inputMode="decimal"
            onChange={(event) => setPrice(event.target.value)}
          />
        </Field>
      </div>
      {error ? <ErrorBox error={error} /> : null}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={onCancel}>
          Отмена
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy || !code || !name}>
          {busy ? 'Сохраняем…' : item ? 'Сохранить' : 'Создать'}
        </button>
      </div>
    </form>
  );
}
