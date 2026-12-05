import type { LabelConfig } from './types';

/** Значения по умолчанию, если сервер ещё не прислал настройки этикеток. */
export const DEFAULT_LABEL: LabelConfig = {
  widthMm: 64,
  heightMm: 34,
  cols: 3,
  rows: 8,
  marginTopMm: 4,
  marginLeftMm: 5,
  gapMm: 2,
  showCode: true,
  showLocation: true,
  showLines: true,
  showUrl: false,
  gridEnabled: false,
  gridWidthMm: 0.1,
  gridColor: '#64748b',
  gridTop: false,
  gridRight: false,
  gridBottom: false,
  gridLeft: false,
};

/** Предустановленные цвета линий сетки. */
export const GRID_COLORS: { value: string; title: string }[] = [
  { value: '#000000', title: 'Чёрный' },
  { value: '#334155', title: 'Тёмно-серый' },
  { value: '#64748b', title: 'Серый' },
  { value: '#1d4ed8', title: 'Синий' },
  { value: '#dc2626', title: 'Красный' },
];

/** Миллиметры с десятыми через запятую: 64.5 → «64,5». */
export function formatMm(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return String(Math.round(value * 10) / 10).replace('.', ',');
}

/** Разбор введённых миллиметров: принимает и точку, и запятую. */
export function parseMm(text: string): number | null {
  const normalized = text.replace(',', '.').trim();
  if (!normalized) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/** Краткое описание текущей раскладки для подписи в админке и на печати. */
export function describeLabel(config: LabelConfig): string {
  return [
    `сетка ${config.cols}×${config.rows}`,
    `ячейка ${formatMm(config.widthMm)}×${formatMm(config.heightMm)} мм`,
    `поля ${formatMm(config.marginTopMm)}/${formatMm(config.marginLeftMm)} мм`,
    `промежуток ${formatMm(config.gapMm)} мм`,
  ].join(' · ');
}

export interface GridLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Линии для ручной резки в координатах листа A4 (1 единица = 1 мм):
 * внутренние идут по центру промежутка между ячейками, внешние — по краю раскладки.
 */
export function labelGridLines(config: LabelConfig): GridLine[] {
  const left = config.marginLeftMm;
  const top = config.marginTopMm;
  const right = left + config.cols * config.widthMm + (config.cols - 1) * config.gapMm;
  const bottom = top + config.rows * config.heightMm + (config.rows - 1) * config.gapMm;
  const pitchX = config.widthMm + config.gapMm;
  const pitchY = config.heightMm + config.gapMm;

  const lines: GridLine[] = [];
  for (let col = 1; col < config.cols; col += 1) {
    const x = left + col * pitchX - config.gapMm / 2;
    lines.push({ x1: x, y1: top, x2: x, y2: bottom });
  }
  for (let row = 1; row < config.rows; row += 1) {
    const y = top + row * pitchY - config.gapMm / 2;
    lines.push({ x1: left, y1: y, x2: right, y2: y });
  }
  if (config.gridTop) lines.push({ x1: left, y1: top, x2: right, y2: top });
  if (config.gridRight) lines.push({ x1: right, y1: top, x2: right, y2: bottom });
  if (config.gridBottom) lines.push({ x1: left, y1: bottom, x2: right, y2: bottom });
  if (config.gridLeft) lines.push({ x1: left, y1: top, x2: left, y2: bottom });
  return lines;
}
