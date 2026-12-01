import { Link } from 'react-router-dom';
import { PageHeader } from '../components/UI';

export function NotFound() {
  return (
    <div>
      <PageHeader title="Страница не найдена" subtitle="Проверьте адрес или вернитесь на главную" />
      <Link className="btn" to="/">
        На главную
      </Link>
    </div>
  );
}
