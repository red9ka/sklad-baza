import type { AppConfig } from './config.ts';
import type { Db } from './db/index.ts';

export interface AppDeps {
  db: Db;
  cfg: AppConfig;
}
