import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createApiRouter } from './server/routes.ts';

dotenv.config();

const PORT = 3000;
const ROOT = path.resolve(process.cwd());
const DIST_DIR = path.join(ROOT, 'dist');
const JS_DIR = path.join(ROOT, 'js');
const PUBLIC_DIR = path.join(ROOT, 'public');

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.use('/api', createApiRouter());

  const useDist =
    process.env.NODE_ENV === 'production' && fs.existsSync(path.join(DIST_DIR, 'index.html'));

  if (useDist) {
    app.use(express.static(DIST_DIR, { extensions: ['html'] }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  } else {
    // Serve only explicit static web assets (HTML, CSS, JS, and public/) — never expose server/ or config files
    app.get('/styles.css', (_req, res) => {
      res.sendFile(path.join(ROOT, 'styles.css'));
    });
    app.get('/app.js', (_req, res) => {
      res.sendFile(path.join(ROOT, 'app.js'));
    });
    app.use('/js', express.static(JS_DIR));
    if (fs.existsSync(PUBLIC_DIR)) {
      app.use(express.static(PUBLIC_DIR));
    }
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(ROOT, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`AnimeVerse HTML/JS/CSS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start AnimeVerse server:', err);
  process.exit(1);
});
