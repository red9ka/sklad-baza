import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const rootDir = import.meta.dirname;
const packageJson = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8')) as {
  version: string;
};

function gitRevision(): string {
  try {
    return execSync('git rev-parse --short HEAD', {
      cwd: rootDir,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
  } catch {
    return '';
  }
}

const version = packageJson.version;
// install.sh передаёт ревизию из git-клона: каталог сборки (.app) копируется без .git.
const revision = (process.env.SKLAD_BAZA_BUILD_REVISION ?? '').trim() || gitRevision();
const builtAt = new Date().toISOString();

/** Пишет web/dist/build.json: сервер читает его при старте и показывает в админке. */
function buildInfoPlugin(): Plugin {
  return {
    name: 'sklad-build-info',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'build.json',
        source: `${JSON.stringify({ version, revision: revision || null, builtAt }, null, 2)}\n`,
      });
    },
  };
}

export default defineConfig({
  root: 'web',
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __APP_REVISION__: JSON.stringify(revision),
    __APP_BUILT_AT__: JSON.stringify(builtAt),
  },
  plugins: [react(), buildInfoPlugin()],
  esbuild: {
    jsx: 'automatic',
    jsxImportSource: 'react',
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8008',
        changeOrigin: false,
      },
    },
  },
});
