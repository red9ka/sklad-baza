import { Link, useSearchParams } from 'react-router-dom';
import { get } from '../api';
import { useAuth } from '../auth';
import { Button, Empty, ErrorBox, PageHeader, Spinner } from '../components/UI';
import { useFetch } from '../hooks';
import { DEFAULT_LABEL, describeLabel, labelGridLines } from '../label';
import type { LabelConfig, LabelData } from '../types';

/** Линии для ручной резки листа: тонкие штрихи между ячейками и, по выбору, по краям. */
function LabelGrid({ config }: { config: LabelConfig }) {
  return (
    <svg className="label-grid" viewBox="0 0 210 297" aria-hidden="true">
      {labelGridLines(config).map((line, index) => (
        <line
          key={`${line.x1}-${line.y1}-${line.x2}-${line.y2}-${index}`}
          x1={line.x1}
          y1={line.y1}
          x2={line.x2}
          y2={line.y2}
          stroke={config.gridColor}
          strokeWidth={config.gridWidthMm}
        />
      ))}
    </svg>
  );
}

export function Labels() {
  const [searchParams] = useSearchParams();
  const { meta } = useAuth();
  const tokens = (searchParams.get('tokens') ?? '')
    .split(',')
    .map((token) => token.trim())
    .filter(Boolean);
  const config = meta?.app.label ?? DEFAULT_LABEL;

  const state = useFetch(
    () =>
      tokens.length === 0
        ? Promise.resolve({ labels: [] as LabelData[] })
        : get<{ labels: LabelData[] }>(`/api/labels?tokens=${encodeURIComponent(tokens.join(','))}`),
    [tokens.join(',')],
  );

  const labels = state.data?.labels ?? [];
  const perPage = Math.max(1, config.cols * config.rows);
  const pages: LabelData[][] = [];
  for (let index = 0; index < labels.length; index += perPage) {
    pages.push(labels.slice(index, index + perPage));
  }

  const sheetStyle = {
    '--cols': config.cols,
    '--w': `${config.widthMm}mm`,
    '--h': `${config.heightMm}mm`,
    '--gap': `${config.gapMm}mm`,
    '--mt': `${config.marginTopMm}mm`,
    '--ml': `${config.marginLeftMm}mm`,
  } as React.CSSProperties;

  return (
    <div>
      <div className="no-print">
        <PageHeader
          title="Печать стикеров"
          subtitle={
            labels.length > 0
              ? `Стикеров: ${labels.length} · листов: ${pages.length} · ${describeLabel(config)}`
              : 'Выберите коробки в списке, чтобы напечатать стикеры'
          }
          actions={
            <>
              <Link className="btn" to="/boxes">
                К списку коробок
              </Link>
              <Button variant="primary" onClick={() => window.print()} disabled={labels.length === 0}>
                Печать
              </Button>
            </>
          }
        />
      </div>

      {state.loading ? <Spinner label="Готовим стикеры…" /> : null}
      {state.error ? <ErrorBox error={state.error} onRetry={state.reload} /> : null}

      {!state.loading && !state.error ? (
        tokens.length === 0 ? (
          <Empty>
            Стикеры печатаются из списка коробок (отметьте нужные) или из карточки коробки.{' '}
            <Link to="/boxes">Перейти к коробкам</Link>
          </Empty>
        ) : labels.length === 0 ? (
          <Empty>Коробки по этой ссылке не найдены.</Empty>
        ) : (
          <>
            <div className="no-print alert alert-info" style={{ marginBottom: 12 }}>
              В диалоге печати выберите A4, масштаб 100%, поля «нет». На листе{' '}
              {config.cols * config.rows} стикеров. Пунктирные рамки видны только на экране; линии для
              резки печатаются, если включена сетка (админка → «Стикеры»).
            </div>
            {pages.map((pageLabels, pageIndex) => (
              <div
                className="label-sheet"
                style={sheetStyle}
                key={`page-${pageIndex}`}
                aria-label={`Лист ${pageIndex + 1}`}
              >
                {pageLabels.map((label) => (
                  <div className="sticker" key={label.token}>
                    <div className="sticker-qr">
                      <img src={`/api/qr/${label.token}`} alt={`QR ${label.code}`} />
                    </div>
                    <div className="sticker-text">
                      {config.showCode ? <div className="sticker-code">{label.code}</div> : null}
                      {config.showLocation && label.location ? <div>{label.location}</div> : null}
                      {config.showLines ? (
                        <div className="sticker-lines">
                          {label.lines.length === 0
                            ? 'пусто'
                            : label.lines
                                .slice(0, 3)
                                .map((line) => `${line.code} ${line.qtyText}`)
                                .join(' · ')}
                          {label.lines.length > 3 ? ` +${label.lines.length - 3}` : ''}
                        </div>
                      ) : null}
                      {config.showUrl ? <div className="sticker-url">{label.url}</div> : null}
                    </div>
                  </div>
                ))}
                {Array.from({ length: Math.max(0, perPage - pageLabels.length) }).map((_, index) => (
                  <div className="sticker" key={`empty-${pageIndex}-${index}`} aria-hidden="true" />
                ))}
                {config.gridEnabled ? <LabelGrid config={config} /> : null}
              </div>
            ))}
          </>
        )
      ) : null}
    </div>
  );
}
