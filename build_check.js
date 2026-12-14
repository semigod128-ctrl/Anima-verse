/** Pure HTML/CSS/JS modular structure verifier & static bundle builder for AnimeVerse. */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname);
const PUBLIC_DIR = path.join(ROOT, 'public');
const DIST_DIR = path.join(ROOT, 'dist');

const requiredFiles = [
  'public/index.html',
  'public/css/main.css',
  'public/css/tokens.css',
  'public/css/layout.css',
  'public/css/components.css',
  'public/css/reader.css',
  'public/js/main.js',
  'public/js/state.js',
  'public/js/api.js',
  'public/js/utils.js',
];

for (const rel of requiredFiles) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    console.error(`Missing required frontend file: ${rel}`);
    process.exit(1);
  }
}

function collectJsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectJsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      results.push(full);
    }
  }
  return results;
}

const jsDir = path.join(PUBLIC_DIR, 'js');
const jsFiles = collectJsFiles(jsDir);
if (jsFiles.length === 0) {
  console.error('No JavaScript modules found under public/js/');
  process.exit(1);
}

for (const file of jsFiles) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
}

// Assemble clean static production bundle in dist/ from public/
fs.rmSync(DIST_DIR, { recursive: true, force: true });
fs.cpSync(PUBLIC_DIR, DIST_DIR, { recursive: true, force: true });

console.log(
  `AnimeVerse modular HTML/CSS/JS build passed (${jsFiles.length} ES modules verified, dist/ assembled).`,
);
