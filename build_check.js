/** Pure Node.js build & syntax verifier for AnimeVerse. */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname);

const requiredFiles = [
  'server.js',
  'database.js',
  'anilist_service.js',
  'index.html',
  'styles.css',
  'app.js',
  'public/manifest.webmanifest',
  'public/sw.js',
];

for (const rel of requiredFiles) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    console.error(`Missing required file: ${rel}`);
    process.exit(1);
  }
}

const jsFiles = ['server.js', 'database.js', 'anilist_service.js', 'app.js', 'public/sw.js'];
for (const rel of jsFiles) {
  execFileSync(process.execPath, ['--check', path.join(ROOT, rel)], { stdio: 'inherit' });
}

console.log('AnimeVerse HTML/CSS/JS verification passed.');
