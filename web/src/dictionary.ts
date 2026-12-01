import type { BackupMode, MovementKind, Role } from './types';

export const BACKUP_MODE_LABELS: Record<BackupMode, string> = {
  daily: 'Каждый день',
  weekdays: 'В выбранные дни недели',
  weekly: 'Раз в неделю',
  monthly: 'Раз в месяц',
};

export const WEEKDAYS: { value: number; label: string }[] = [
  { value: 1, label: 'Пн' },
  { value: 2, label: 'Вт' },
  { value: 3, label: 'Ср' },
  { value: 4, label: 'Чт' },
  { value: 5, label: 'Пт' },
  { value: 6, label: 'Сб' },
  { value: 7, label: 'Вс' },
];

export const MOVEMENT_LABELS: Record<MovementKind, string> = {
  receipt: 'Приход',
  issue: 'Расход',
  move: 'Перемещение',
  assembly_writeoff: 'Списание на сборку',
  assembly_receipt: 'Выпуск изделия',
  adjustment: 'Корректировка',
  reversal: 'Сторно',
};

export const MOVEMENT_TONES: Record<MovementKind, 'ok' | 'danger' | 'neutral' | 'info' | 'warn'> = {
  receipt: 'ok',
  issue: 'danger',
  move: 'neutral',
  assembly_writeoff: 'warn',
  assembly_receipt: 'info',
  adjustment: 'warn',
  reversal: 'danger',
};

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Администратор',
  storekeeper: 'Кладовщик',
  assembler: 'Сборщик',
};

export const BOX_STATUS_LABELS: Record<string, string> = {
  active: 'Активна',
  closed: 'Закрыта',
  scrapped: 'Списана',
};

export const UNITS = ['шт', 'компл', 'упак', 'кг', 'г', 'т', 'м', 'см', 'мм', 'л', 'мл'] as const;
