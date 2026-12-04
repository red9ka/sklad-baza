import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { APP_VERSION } from './http.ts';

export interface BuildInfo {
  version: string;
  revision: string | null;
  builtAt: string | null;
}

const startedAt = new Date().toISOString();
let cached: BuildInfo | null = null;

/**
 * Сведения о сборке читаются один раз при старте процесса. Если файлы на диске обновят
 * без перезапуска, сервер продолжит сообщать старую ревизию — по расхождению с интерфейсом
 * это сразу видно в админке.
 */
export function initBuildInfo(webDist: string): BuildInfo {
  if (cached) return cached;
  let revision: string | null = null;
  let builtAt: string | null = null;
  try {
    const file = path.join(webDist, 'build.json');
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<BuildInfo>;
      revision = typeof raw.revision === 'string' && raw.revision ? raw.revision : null;
      builtAt = typeof raw.builtAt === 'string' ? raw.builtAt : null;
    }
  } catch {
    // файла сборки нет — покажем только версию и время запуска
  }
  cached = { version: APP_VERSION, revision, builtAt };
  return cached;
}

export function getBuildInfo(): BuildInfo {
  return cached ?? { version: APP_VERSION, revision: null, builtAt: null };
}

export function getServerStartedAt(): string {
  return startedAt;
}
