import { useParams } from 'react-router-dom';
import { get } from '../api';
import { BoxContents } from '../components/BoxContents';
import { BoxStatusBadge } from '../components/Badges';
import { Empty, ErrorBox, Spinner } from '../components/UI';
import { formatQty } from '../format';
import { useFetch } from '../hooks';
import type { Box } from '../types';

/**
 * Упрощённый экран для перехода по QR-коду: только код, место и список деталей.
 * История операций, стикер и действия здесь намеренно не показываются —
 * они доступны в полной карточке коробки из интерфейса сайта.
 */
export function BoxPublic() {
  const { token } = useParams<{ token: string }>();
  const state = useFetch(() => get<{ box: Box }>(`/api/boxes/token/${token}`), [token]);

  if (state.loading) return <Spinner label="Открываем коробку…" />;
  if (state.error) return <ErrorBox error={state.error} onRetry={state.reload} />;
  const box = state.data?.box;
  if (!box) return <Empty>Коробка не найдена</Empty>;

  return (
    <div className="qr-page">
      <div className="qr-head">
        <div className="muted small">Коробка</div>
        <h1 className="mono qr-code">{box.code}</h1>
        <div className="row" style={{ gap: 8 }}>
          <BoxStatusBadge status={box.status} />
          <span>{box.location ?? 'место не указано'}</span>
        </div>
      </div>

      <BoxContents lines={box.lines} emptyText="Коробка пуста." />

      <p className="muted small qr-total">
        Позиций: {box.lineCount} · всего единиц: {formatQty(box.totalQtyMilli, 'шт')}
      </p>
    </div>
  );
}
