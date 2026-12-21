#!/usr/bin/env node
/**
 * Режим розробки: API-проксі (server.js) + Vite dev-сервер із гарячим оновленням.
 * Використання: npm run dev   (API_PORT=8787, WEB_PORT=5173)
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apiPort = Number(process.env.API_PORT || process.env.PORT) || 8787;
const webPort = Number(process.env.WEB_PORT) || 5173;

const children = [];
let shuttingDown = false;

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(code), 350).unref();
}

function run(label, args, env) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  children.push(child);
  child.on('exit', (code) => {
    if (shuttingDown) return;
    if (code && code !== 0) console.error(`[dev] ${label} завершився з кодом ${code}`);
    shutdown(code || 0);
  });
  return child;
}

run('api', ['server.js'], { PORT: String(apiPort), HOST: '127.0.0.1' });
run('vite', ['node_modules/vite/bin/vite.js', '--host', '--port', String(webPort), '--strictPort'], {
  API_PORT: String(apiPort),
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => shutdown(0));
}
