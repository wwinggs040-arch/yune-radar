#!/usr/bin/env node
/**
 * Продакшн-запуск YUNE RADAR: за потреби збирає фронтенд і стартує server.js.
 * Використання: npm run serve [-- --build]   (PORT=8787 за замовчуванням)
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distIndex = path.join(root, 'dist/index.html');
const forceBuild = process.argv.includes('--build');

if (forceBuild || !fs.existsSync(distIndex)) {
  console.log('→ Збірка фронтенду (vite build)…');
  const build = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
  });
  if (build.status !== 0) process.exit(build.status ?? 1);
}

const child = spawn(process.execPath, ['server.js'], { cwd: root, stdio: 'inherit', env: process.env });

child.on('exit', (code, signal) => {
  process.exit(code ?? (signal ? 1 : 0));
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    if (!child.killed) child.kill(sig);
  });
}
