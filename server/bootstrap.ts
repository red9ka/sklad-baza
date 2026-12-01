import type { AppConfig } from './config.ts';
import type { Db } from './db/index.ts';
import { nowIso, run, scalar } from './db/index.ts';
import { hashPassword, randomPassword } from './security.ts';

export interface InitialAdmin {
  login: string;
  password: string;
}

/** Первый запуск: создаём администратора со случайным паролем. */
export function ensureInitialAdmin(db: Db, cfg: AppConfig): InitialAdmin | null {
  const users = Number(scalar<number>(db, 'SELECT COUNT(*) AS c FROM users') ?? 0);
  if (users > 0) return null;

  const login = 'admin';
  const password = randomPassword();
  const { hash, salt } = hashPassword(password);
  const now = nowIso();
  run(
    db,
    `INSERT INTO users (login, full_name, role, password_hash, password_salt, must_change_password, is_active, failed_attempts, created_at, updated_at)
     VALUES (?, ?, 'admin', ?, ?, 1, 1, 0, ?, ?)`,
    login,
    'Администратор системы',
    hash,
    salt,
    now,
    now,
  );

  const address = cfg.baseUrl || `http://<IP-сервера>:${cfg.port}`;
  console.log(
    [
      '',
      '============================================================',
      ' Первый запуск: создана учётная запись администратора',
      `   логин:  ${login}`,
      `   пароль: ${password}`,
      `   адрес:  ${address}`,
      ' Пароль показан один раз — смените его при первом входе.',
      '============================================================',
      '',
    ].join('\n'),
  );
  return { login, password };
}
