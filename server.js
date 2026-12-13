/** AnimeVerse Node.js Web Server — Pure ESM JavaScript (Cloud Run & Dev Ready). */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as anilist from './anilist_service.js';
import * as db from './database.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ROOT_DIR = path.resolve(__dirname);
const PUBLIC_DIR = path.resolve(ROOT_DIR, 'public');
const SESSION_COOKIE = 'animeverse_session';
const MAX_BODY_BYTES = 1024 * 1024;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, payload, extraHeaders = {}, isHead = false) {
  const body = Buffer.from(JSON.stringify(payload), 'utf-8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(body.length),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(isHead ? undefined : body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        reject(new db.BadRequestError('Request body too large.'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf-8'));
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        reject(new db.BadRequestError('Invalid JSON body.'));
      }
    });
    req.on('error', reject);
  });
}

function getSessionToken(req) {
  const rawCookie = req.headers.cookie;
  if (!rawCookie) return null;
  for (const part of rawCookie.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === SESSION_COOKIE) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

function cookieFlags(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const isHttps = proto === 'https' || Boolean(req.socket?.encrypted);
  if (isHttps) {
    return 'HttpOnly; Path=/; Secure; SameSite=None; Partitioned';
  }
  return 'HttpOnly; Path=/; SameSite=Lax';
}

function verifyCsrf(req) {
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  if (!origin) return true;
  const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host.toLowerCase() === expectedHost;
  } catch {
    return false;
  }
}

function serveFile(res, targetPath, cacheControl = 'no-cache', isHead = false) {
  const content = fs.readFileSync(targetPath);
  const ext = path.extname(targetPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': String(content.length),
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(isHead ? undefined : content);
}

function serveStatic(res, reqPath, isHead = false) {
  let decoded;
  try {
    decoded = decodeURIComponent(reqPath);
  } catch {
    sendJson(res, 400, { error: 'Malformed URL path' }, {}, isHead);
    return;
  }
  if (decoded.includes('\0')) {
    sendJson(res, 400, { error: 'Invalid path' }, {}, isHead);
    return;
  }

  const clean = decoded.replace(/^\/+/, '');
  if (clean === '' || clean === 'index.html') {
    serveFile(res, path.join(ROOT_DIR, 'index.html'), 'no-cache', isHead);
    return;
  }
  if (clean === 'styles.css' || clean === 'app.js') {
    serveFile(res, path.join(ROOT_DIR, clean), 'no-cache', isHead);
    return;
  }

  const candidate = path.resolve(PUBLIC_DIR, clean);
  if (candidate.startsWith(PUBLIC_DIR + path.sep) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    const cache = clean === 'sw.js' || clean === 'manifest.webmanifest' ? 'no-cache' : 'public, max-age=86400';
    serveFile(res, candidate, cache, isHead);
    return;
  }

  // SPA fallback for frontend routes
  serveFile(res, path.join(ROOT_DIR, 'index.html'), 'no-cache', isHead);
}

function handleError(res, err) {
  const status = Number(err?.statusCode);
  if (status >= 400 && status < 500) {
    sendJson(res, status, { error: err.message || 'Request error' });
    return;
  }
  console.error('[AnimeVerse] Server error:', err);
  sendJson(res, 500, { error: 'Internal server error' });
}

async function handleGet(req, res, pathname, searchParams) {
  const isHead = req.method === 'HEAD';
  if (pathname === '/api/health') {
    sendJson(res, 200, { status: 'ok', stack: 'html-css-js-node', storage: db.getStorageMode() }, {}, isHead);
    return;
  }

  if (pathname === '/api/anilist/meta') {
    sendJson(res, 200, anilist.getMeta());
    return;
  }

  if (pathname === '/api/anilist/home') {
    sendJson(res, 200, await anilist.fetchHomeCatalog());
    return;
  }

  if (pathname === '/api/anilist/daily-feed') {
    sendJson(res, 200, await anilist.fetchDailyFeed());
    return;
  }

  if (pathname === '/api/anilist/watch') {
    sendJson(res, 200, await anilist.fetchWatchHub());
    return;
  }

  if (pathname === '/api/anilist/suggest') {
    const q = searchParams.get('q') || '';
    sendJson(res, 200, { items: await anilist.fetchSuggestions(q) });
    return;
  }

  if (pathname === '/api/anilist/search') {
    const filters = {};
    for (const [k, v] of searchParams.entries()) {
      if (v) filters[k] = v;
    }
    sendJson(res, 200, await anilist.searchMedia(filters));
    return;
  }

  const mediaMatch = /^\/api\/anilist\/media\/(\d+)$/.exec(pathname);
  if (mediaMatch) {
    const mediaId = Number.parseInt(mediaMatch[1], 10);
    const detail = await anilist.fetchMediaDetail(mediaId);
    const reviews = db.listReviews(mediaId);
    const user = db.getUserByToken(getSessionToken(req));
    const isFavourite = user ? db.getFavourites(user.id).some((f) => f.mediaId === mediaId) : false;
    sendJson(res, 200, { media: detail, reviews, isFavourite });
    return;
  }

  if (pathname === '/api/auth/me') {
    sendJson(res, 200, { user: db.getUserByToken(getSessionToken(req)) });
    return;
  }

  if (pathname === '/api/watchlist') {
    const user = db.getUserByToken(getSessionToken(req));
    if (!user) return sendJson(res, 401, { error: 'Sign in required' });
    sendJson(res, 200, { items: db.getWatchlist(user.id) });
    return;
  }

  if (pathname === '/api/collections') {
    const user = db.getUserByToken(getSessionToken(req));
    if (!user) return sendJson(res, 401, { error: 'Sign in required' });
    sendJson(res, 200, { collections: db.getCollections(user.id) });
    return;
  }

  if (pathname === '/api/stats') {
    const user = db.getUserByToken(getSessionToken(req));
    if (!user) return sendJson(res, 401, { error: 'Sign in required' });
    sendJson(res, 200, db.computeStats(user.id));
    return;
  }

  if (pathname === '/api/posts') {
    const scope = searchParams.get('scope') || 'all';
    const user = db.getUserByToken(getSessionToken(req));
    sendJson(res, 200, { items: db.listPosts(scope, user ? user.id : null) });
    return;
  }

  if (pathname === '/api/users') {
    const user = db.getUserByToken(getSessionToken(req));
    sendJson(res, 200, { users: db.listUsers(user ? user.id : null) });
    return;
  }

  const profileMatch = /^\/api\/users\/([^/]+)$/.exec(pathname);
  if (profileMatch) {
    const username = decodeURIComponent(profileMatch[1]);
    const user = db.getUserByToken(getSessionToken(req));
    sendJson(res, 200, db.getProfile(username, user ? user.id : null));
    return;
  }

  if (pathname === '/api/notifications') {
    const user = db.getUserByToken(getSessionToken(req));
    if (!user) return sendJson(res, 401, { error: 'Sign in required' });
    sendJson(res, 200, { notifications: db.getNotifications(user.id) });
    return;
  }

  if (pathname === '/api/admin/summary') {
    const user = db.getUserByToken(getSessionToken(req));
    if (!user || user.role !== 'admin') return sendJson(res, 403, { error: 'Admin access required' });
    sendJson(res, 200, db.getAdminSummary());
    return;
  }

  if (pathname.startsWith('/api/')) {
    sendJson(res, 404, { error: 'API endpoint not found' }, {}, isHead);
    return;
  }

  serveStatic(res, pathname, isHead);
}

async function handlePost(req, res, pathname) {
  if (!verifyCsrf(req)) {
    sendJson(res, 403, { error: 'Cross-site request blocked.' });
    return;
  }
  const body = await readJsonBody(req);

  if (pathname === '/api/auth/register') {
    const { user, token } = db.registerUser(body.username, body.email, body.password);
    sendJson(res, 201, { user }, { 'Set-Cookie': `${SESSION_COOKIE}=${token}; ${cookieFlags(req)}` });
    return;
  }

  if (pathname === '/api/auth/login') {
    const { user, token } = db.loginUser(body.identifier, body.password);
    sendJson(res, 200, { user }, { 'Set-Cookie': `${SESSION_COOKIE}=${token}; ${cookieFlags(req)}` });
    return;
  }

  if (pathname === '/api/auth/logout') {
    db.logoutSession(getSessionToken(req) || '');
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': `${SESSION_COOKIE}=; Max-Age=0; ${cookieFlags(req)}` });
    return;
  }

  const user = db.getUserByToken(getSessionToken(req));
  if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });

  if (pathname === '/api/auth/settings') {
    sendJson(res, 200, { user: db.updateSettings(user.id, body) });
    return;
  }

  if (pathname === '/api/watchlist') {
    sendJson(res, 200, db.upsertWatchlist(user.id, body));
    return;
  }

  if (pathname === '/api/favourites/toggle') {
    sendJson(res, 200, db.toggleFavourite(user.id, body));
    return;
  }

  if (pathname === '/api/collections') {
    sendJson(res, 201, db.createCollection(user.id, body.name, body.description));
    return;
  }

  const colItemMatch = /^\/api\/collections\/(\d+)\/items$/.exec(pathname);
  if (colItemMatch) {
    sendJson(res, 200, db.addToCollection(user.id, Number.parseInt(colItemMatch[1], 10), body));
    return;
  }

  if (pathname === '/api/reviews') {
    sendJson(res, 201, db.createReview(user.id, body));
    return;
  }

  const reviewLikeMatch = /^\/api\/reviews\/(\d+)\/like$/.exec(pathname);
  if (reviewLikeMatch) {
    db.likeReview(Number.parseInt(reviewLikeMatch[1], 10));
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === '/api/posts') {
    sendJson(res, 201, db.createPost(user.id, body));
    return;
  }

  const likeMatch = /^\/api\/posts\/(\d+)\/like$/.exec(pathname);
  if (likeMatch) {
    db.likePost(Number.parseInt(likeMatch[1], 10), user.id, user.username);
    sendJson(res, 200, { ok: true });
    return;
  }

  const commentMatch = /^\/api\/posts\/(\d+)\/comments$/.exec(pathname);
  if (commentMatch) {
    sendJson(res, 201, db.addComment(Number.parseInt(commentMatch[1], 10), user.id, user.username, body.content));
    return;
  }

  const followMatch = /^\/api\/users\/(\d+)\/follow$/.exec(pathname);
  if (followMatch) {
    sendJson(res, 200, db.toggleFollow(user.id, user.username, Number.parseInt(followMatch[1], 10)));
    return;
  }

  if (pathname === '/api/notifications/read-all') {
    db.markNotificationsRead(user.id);
    sendJson(res, 200, { ok: true });
    return;
  }

  const adminUserMatch = /^\/api\/admin\/users\/(\d+)$/.exec(pathname);
  if (adminUserMatch) {
    if (user.role !== 'admin') return sendJson(res, 403, { error: 'Admin access required' });
    db.adminUpdateUser(Number.parseInt(adminUserMatch[1], 10), body.role, body.status);
    sendJson(res, 200, { ok: true });
    return;
  }

  sendJson(res, 404, { error: 'API endpoint not found' });
}

async function handleDelete(req, res, pathname) {
  if (!verifyCsrf(req)) {
    sendJson(res, 403, { error: 'Cross-site request blocked.' });
    return;
  }
  const user = db.getUserByToken(getSessionToken(req));
  if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });

  if (pathname === '/api/auth/account') {
    const body = await readJsonBody(req);
    db.deleteAccount(user.id, body.password);
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': `${SESSION_COOKIE}=; Max-Age=0; ${cookieFlags(req)}` });
    return;
  }

  const wlMatch = /^\/api\/watchlist\/(\d+)$/.exec(pathname);
  if (wlMatch) {
    db.deleteWatchlistItem(user.id, Number.parseInt(wlMatch[1], 10));
    sendJson(res, 200, { ok: true });
    return;
  }

  const colMatch = /^\/api\/collections\/(\d+)$/.exec(pathname);
  if (colMatch) {
    db.deleteCollection(user.id, Number.parseInt(colMatch[1], 10));
    sendJson(res, 200, { ok: true });
    return;
  }

  const postMatch = /^\/api\/posts\/(\d+)$/.exec(pathname);
  if (postMatch) {
    db.deletePost(Number.parseInt(postMatch[1], 10), user);
    sendJson(res, 200, { ok: true });
    return;
  }

  const revMatch = /^\/api\/admin\/reviews\/(\d+)$/.exec(pathname);
  if (revMatch) {
    if (user.role !== 'admin') return sendJson(res, 403, { error: 'Admin access required' });
    db.adminDeleteReview(Number.parseInt(revMatch[1], 10));
    sendJson(res, 200, { ok: true });
    return;
  }

  sendJson(res, 404, { error: 'API endpoint not found' });
}

await db.initDb();

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (req.method === 'GET' || req.method === 'HEAD') {
      await handleGet(req, res, url.pathname, url.searchParams);
    } else if (req.method === 'POST') {
      await handlePost(req, res, url.pathname);
    } else if (req.method === 'DELETE') {
      await handleDelete(req, res, url.pathname);
    } else {
      sendJson(res, 405, { error: 'Method not allowed' });
    }
  } catch (err) {
    handleError(res, err);
  }
});

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 3000);

server.listen(PORT, HOST, () => {
  console.log(`AnimeVerse (HTML/CSS/JS + Node.js, storage=${db.getStorageMode()}) listening on http://${HOST}:${PORT}`);
});
