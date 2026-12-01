import { badRequest } from './errors.ts';

export const MILLI = 1000;

/**
 * Количества хранятся целыми в тысячных долях единицы.
 * Принимаем число или строку ("2,5" / "2.5"), не более 3 знаков после запятой.
 */
export function parseQty(value: unknown, field = 'Количество'): number {
  if (value === null || value === undefined || value === '') {
    throw badRequest(`${field}: значение обязательно`);
  }
  const raw = typeof value === 'number' ? String(value) : String(value).trim().replace(',', '.');
  const match = /^(\d{1,9})(?:\.(\d{1,3}))?$/.exec(raw);
  if (!match) {
    throw badRequest(`${field}: ожидается положительное число не более чем с 3 знаками после запятой`);
  }
  const whole = Number(match[1]);
  const fraction = (match[2] ?? '').padEnd(3, '0');
  const milli = whole * MILLI + Number(fraction);
  if (!Number.isSafeInteger(milli)) {
    throw badRequest(`${field}: слишком большое значение`);
  }
  return milli;
}

/** Строгое положительное количество. */
export function parsePositiveQty(value: unknown, field = 'Количество'): number {
  const milli = parseQty(value, field);
  if (milli <= 0) throw badRequest(`${field}: должно быть больше нуля`);
  return milli;
}

/** Деньги: рубли с копейками -> целые копейки. */
export function parseMoneyCents(value: unknown, field = 'Цена'): number {
  if (value === null || value === undefined || value === '') return 0;
  const raw =
    typeof value === 'number'
      ? String(value)
      : String(value).trim().replace(/\s/g, '').replace(',', '.');
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) throw badRequest(`${field}: ожидается сумма не более чем с 2 знаками после запятой`);
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

export function formatMoney(cents: number): string {
  const rubles = Math.trunc(cents / 100);
  const kopecks = Math.abs(cents % 100);
  return `${rubles},${String(kopecks).padStart(2, '0')}`;
}

const UNIT_DECIMALS: Record<string, number> = {
  шт: 0,
  компл: 0,
  упак: 0,
  кг: 3,
  г: 0,
  т: 3,
  м: 3,
  см: 1,
  мм: 0,
  л: 3,
  мл: 0,
};

export function unitDecimals(unit: string): number {
  return UNIT_DECIMALS[unit] ?? 2;
}

/** Форматирование для интерфейса и Excel: 2500 -> "2,5". */
export function formatQty(milli: number, unit = 'шт'): string {
  const decimals = unitDecimals(unit);
  const negative = milli < 0;
  const abs = Math.abs(milli);
  const whole = Math.floor(abs / MILLI);
  const rest = abs % MILLI;
  let fraction = String(rest).padStart(3, '0').slice(0, decimals);
  if (decimals === 0) fraction = '';
  const trimmed = fraction.replace(/0+$/, '');
  const text = trimmed ? `${whole},${trimmed}` : String(whole);
  return negative ? `-${text}` : text;
}

/** Число для Excel/API без единицы измерения (десятичная дробь). */
export function milliToNumber(milli: number): number {
  return Math.round(milli) / MILLI;
}

export function numberToMilliUnits(value: number): number {
  return Math.round(value * MILLI);
}
