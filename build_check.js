/** Pure HTML/CSS/JS build & syntax verifier for AnimeVerse. */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname);
const DIST = path.join(ROOT, 'dist');

const requiredFiles = [
  'index.html',
  'styles.css',
  'app.js',
  'js/utils.js',
  'js/reader.js',
  'js/watch.js',
];

for (const rel of requiredFiles) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    console.error(`Missing required file: ${rel}`);
    process.exit(1);
  }
}

const jsFiles = ['app.js', 'js/utils.js', 'js/reader.js', 'js/watch.js'];
for (const rel of jsFiles) {
  execFileSync(process.execPath, ['--check', path.join(ROOT, rel)], { stdio: 'inherit' });
}

// Assemble clean static production bundle in dist/
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(path.join(DIST, 'js'), { recursive: true });

fs.copyFileSync(path.join(ROOT, 'index.html'), path.join(DIST, 'index.html'));
fs.copyFileSync(path.join(ROOT, 'styles.css'), path.join(DIST, 'styles.css'));
fs.copyFileSync(path.join(ROOT, 'app.js'), path.join(DIST, 'app.js'));

for (const file of ['utils.js', 'reader.js', 'watch.js']) {
  fs.copyFileSync(path.join(ROOT, 'js', file), path.join(DIST, 'js', file));
}

const publicDir = path.join(ROOT, 'public');
if (fs.existsSync(publicDir)) {
  fs.cpSync(publicDir, DIST, { recursive: true, force: true });
}

console.log('AnimeVerse HTML/CSS/JS build & syntax verification passed.');
