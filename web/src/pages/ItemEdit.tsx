import { Link, useNavigate, useParams } from 'react-router-dom';
import { get } from '../api';
import { ItemForm } from '../components/ItemForm';
import { Empty, ErrorBox, PageHeader, Spinner } from '../components/UI';
import { useFetch } from '../hooks';
import type { ItemDetail } from '../types';

export function ItemEdit() {
  const { id } = useParams<{ id: string }>();
  const itemId = Number(id);
  const navigate = useNavigate();
  const state = useFetch(() => get<{ item: ItemDetail }>(`/api/items/${itemId}`), [itemId]);

  if (state.loading) return <Spinner label="Загружаем артикул…" />;
  if (state.error) return <ErrorBox error={state.error} onRetry={state.reload} />;

  const item = state.data?.item;
  if (!item) {
    return (
      <div>
        <PageHeader title="Артикул не найден" />
        <Empty>
          <Link to="/items">К списку артикулов</Link>
        </Empty>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={
          <span>
            Изменить <span className="mono">{item.code}</span>
          </span>
        }
        subtitle={item.name}
        actions={
          <Link className="btn" to={`/items/${item.id}`}>
            К артикулу
          </Link>
        }
      />
      <div className="card">
        <ItemForm
          key={item.id}
          item={item}
          onCancel={() => navigate(`/items/${item.id}`)}
          onSaved={() =>
            navigate(`/items/${item.id}`, { state: { notice: 'Артикул сохранён' } })
          }
        />
      </div>
    </div>
  );
}
