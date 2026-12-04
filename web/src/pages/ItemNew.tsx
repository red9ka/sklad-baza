import { Link, useNavigate } from 'react-router-dom';
import { ItemForm } from '../components/ItemForm';
import { PageHeader } from '../components/UI';

export function ItemNew() {
  const navigate = useNavigate();

  return (
    <div>
      <PageHeader
        title="Новый артикул"
        subtitle="Деталь или изделие — тип нельзя изменить после создания"
        actions={
          <Link className="btn" to="/items">
            К списку
          </Link>
        }
      />
      <div className="card">
        <ItemForm
          onCancel={() => navigate('/items')}
          onSaved={(item) =>
            navigate(`/items/${item.id}`, { state: { notice: 'Артикул создан' } })
          }
        />
      </div>
    </div>
  );
}
