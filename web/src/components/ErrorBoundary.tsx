import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * Ловит ошибки отрисовки, чтобы вместо «белого экрана» (React размонтирует всё дерево)
 * остались шапка и понятное сообщение с причиной.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Ошибка отображения страницы:', error, info.componentStack);
  }

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="alert alert-error" role="alert">
        <div>Не удалось отобразить раздел: {error.message}</div>
        <p className="small" style={{ marginTop: 8 }}>
          Чаще всего это значит, что интерфейс обновили, а серверная служба ещё работает в старой
          версии. Перезапустите службу на сервере: <code>sudo systemctl restart sklad-baza</code>,
          затем обновите страницу.
        </p>
        <button type="button" className="link" onClick={() => window.location.reload()}>
          Обновить страницу
        </button>
      </div>
    );
  }
}
