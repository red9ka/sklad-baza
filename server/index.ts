import { networkInterfaces } from 'node:os';
import { createApp } from './app.ts';
import { purgeExpiredSessions } from './auth.ts';
import { ensureInitialAdmin } from './bootstrap.ts';
import { initBuildInfo } from './build-info.ts';
import { loadConfig } from './config.ts';
import { openDatabase } from './db/index.ts';
import { startBackupTimer } from './services/backups.ts';

const cfg = loadConfig();
const db = openDatabase(cfg);
ensureInitialAdmin(db, cfg);
initBuildInfo(cfg.webDist);

const app = createApp({ db, cfg });

const server = app.listen(cfg.port, cfg.host, () => {
  const urls = [`http://localhost:${cfg.port}`];
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === 'IPv4' && !address.internal) {
        urls.push(`http://${address.address}:${cfg.port}`);
      }
    }
  }
  console.log(
    [
      '',
      `Sklad.Baza ${cfg.isProduction ? '' : '(dev)'}`.trim(),
      `База: ${cfg.dbFile}`,
      'Доступ:',
      ...urls.map((url) => `  ${url}`),
      '',
    ].join('\n'),
  );
});

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Порт ${cfg.port} уже занят. Укажите другой в config.json или SKLAD_BAZA_PORT.`);
  } else {
    console.error('Не удалось запустить сервер:', error.message);
  }
  process.exitCode = 1;
});

const stopBackup = startBackupTimer(db, cfg, (message) => console.log(message));
const purgeTimer = setInterval(() => {
  try {
    purgeExpiredSessions(db);
  } catch (error) {
    console.error('session cleanup failed:', (error as Error).message);
  }
}, 60 * 60 * 1000);
purgeTimer.unref();

let closing = false;
function shutdown(signal: string): void {
  if (closing) return;
  closing = true;
  console.log(`Получен ${signal}, останавливаюсь...`);
  stopBackup();
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
