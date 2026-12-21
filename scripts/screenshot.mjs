#!/usr/bin/env node
/**
 * Знімок інтерфейсу для візуальної перевірки через headless Chromium (без залежностей).
 * Використання: node scripts/screenshot.mjs [url] [out.png] [width] [height]
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const url = process.argv[2] || 'http://127.0.0.1:8787/';
const out = path.resolve(process.argv[3] || path.join(os.tmpdir(), 'yune-radar-shot.png'));
const width = Number(process.argv[4]) || 1440;
const height = Number(process.argv[5]) || 900;

const candidates = [
  process.env.CHROMIUM_PATH,
  '/data/data/com.termux/files/usr/bin/chromium-browser',
  'chromium-browser',
  'chromium',
  'google-chrome',
  'chrome',
].filter(Boolean);

const browser = candidates.find((candidate) => {
  if (path.isAbsolute(candidate)) return fs.existsSync(candidate);
  const probe = spawnSync('sh', ['-c', `command -v ${candidate}`], { encoding: 'utf8' });
  return probe.status === 0;
});

if (!browser) {
  console.error('Не знайдено Chromium. Вкажіть шлях через CHROMIUM_PATH.');
  process.exit(1);
}

fs.mkdirSync(path.dirname(out), { recursive: true });
const result = spawnSync(
  browser,
  [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    '--first-run',
    '--no-default-browser-check',
    '--force-device-scale-factor=1',
    `--window-size=${width},${height}`,
    '--virtual-time-budget=9000',
    `--screenshot=${out}`,
    url,
  ],
  { encoding: 'utf8', timeout: 90000 },
);

if (!fs.existsSync(out)) {
  console.error('Не вдалося створити знімок.');
  console.error(String(result.stderr || result.stdout || '').split('\n').slice(-8).join('\n'));
  process.exit(1);
}
console.log(`Знімок збережено: ${out} (${width}×${height})`);
