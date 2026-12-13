/** Database & PBKDF2 authentication layer for AnimeVerse.
 * Uses built-in node:sqlite when available (Node 22.13+), with an automatic
 * pure-JavaScript atomic JSON fallback so Cloud Run deployments work on any
 * Node.js version (18/20/22/24) and even on read-only app directories.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VALID_STATUSES = new Set(['WATCHING', 'COMPLETED', 'PLANNING', 'ON_HOLD', 'DROPPED', 'REWATCHING']);
const DEFAULT_AVATAR = '/images/avatar_anime_reader_1796928880367.jpg';
const DEFAULT_BANNER = '/images/banner_manga_archive_1796928880710.jpg';

export class BadRequestError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 400;
  }
}

export class ForbiddenError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 403;
  }
}

export class NotFoundError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 404;
  }
}

function resolveWritableDataDir() {
  const candidates = [
    path.join(__dirname, 'data'),
    path.join(os.tmpdir(), 'animeverse-data'),
  ];
  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch {
      // Try next writable location
    }
  }
  return os.tmpdir();
}

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function hashPassword(password, saltHex = null) {
  const salt = saltHex ? Buffer.from(saltHex, 'hex') : crypto.randomBytes(16);
  const digest = crypto.pbkdf2Sync(String(password), salt, 200000, 32, 'sha256');
  return `${salt.toString('hex')}:${digest.toString('hex')}`;
}

function verifyPassword(password, stored) {
  if (typeof stored !== 'string' || !stored.includes(':')) return false;
  const [saltHex, expectedHex] = stored.split(':', 2);
  if (!saltHex || !expectedHex) return false;
  try {
    const candidateHex = hashPassword(password, saltHex).split(':', 2)[1];
    const a = Buffer.from(candidateHex, 'hex');
    const b = Buffer.from(expectedHex, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function safeUrl(url, fallback = '') {
  const clean = String(url || '').trim();
  if (!clean) return fallback;
  if (clean.startsWith('/') || /^https?:\/\//i.test(clean)) {
    return clean.slice(0, 500);
  }
  return fallback;
}

function safeJsonArray(raw) {
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function publicUser(row, includeEmail = false) {
  const out = {
    id: Number(row.id),
    username: row.username,
    role: row.role,
    status: row.status,
    bio: row.bio,
    avatarUrl: row.avatar_url || DEFAULT_AVATAR,
    bannerUrl: row.banner_url || DEFAULT_BANNER,
    createdAt: Number(row.created_at),
  };
  if (includeEmail) out.email = row.email;
  return out;
}

// ==================== STORAGE BACKEND SELECTION ====================
let backendMode = 'uninitialized'; // 'sqlite' | 'json'
let sqliteDb = null;
let jsonStorePath = '';
let memStore = null;

function createEmptyStore() {
  return {
    seq: {
      users: 0,
      watchlist: 0,
      favourites: 0,
      collections: 0,
      collection_items: 0,
      reviews: 0,
      posts: 0,
      comments: 0,
      notifications: 0,
    },
    users: [],
    sessions: [],
    watchlist: [],
    favourites: [],
    collections: [],
    collection_items: [],
    reviews: [],
    posts: [],
    comments: [],
    follows: [],
    notifications: [],
  };
}

function persistJsonStore() {
  if (backendMode !== 'json' || !memStore || !jsonStorePath) return;
  try {
    const tmp = `${jsonStorePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(memStore), 'utf-8');
    fs.renameSync(tmp, jsonStorePath);
  } catch (err) {
    console.error('[AnimeVerse] JSON persistence warning:', err?.message || err);
  }
}

function loadJsonStore(filePath) {
  jsonStorePath = filePath;
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.users)) {
        memStore = { ...createEmptyStore(), ...parsed };
        return;
      }
    } catch {
      // Fall through to clean store
    }
  }
  memStore = createEmptyStore();
  persistJsonStore();
}

function nextId(table) {
  memStore.seq[table] = (memStore.seq[table] || 0) + 1;
  return memStore.seq[table];
}

export async function initDb() {
  if (backendMode !== 'uninitialized') return;
  const dataDir = resolveWritableDataDir();

  try {
    const mod = await import('node:sqlite');
    const DatabaseSync = mod.DatabaseSync;
    if (typeof DatabaseSync === 'function') {
      const dbPath = path.join(dataDir, 'animeverse.db');
      sqliteDb = new DatabaseSync(dbPath);
      sqliteDb.exec(`
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT UNIQUE NOT NULL,
          email TEXT UNIQUE NOT NULL,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'user',
          status TEXT NOT NULL DEFAULT 'active',
          bio TEXT NOT NULL DEFAULT '',
          avatar_url TEXT NOT NULL DEFAULT '',
          banner_url TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sessions (
          token TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS watchlist (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          media_id INTEGER NOT NULL,
          media_type TEXT NOT NULL DEFAULT 'ANIME',
          title TEXT NOT NULL,
          cover_image TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'WATCHING',
          progress INTEGER NOT NULL DEFAULT 0,
          total_units INTEGER,
          duration INTEGER NOT NULL DEFAULT 24,
          score REAL,
          notes TEXT NOT NULL DEFAULT '',
          genres_json TEXT NOT NULL DEFAULT '[]',
          studios_json TEXT NOT NULL DEFAULT '[]',
          release_year INTEGER,
          updated_at INTEGER NOT NULL,
          UNIQUE(user_id, media_id),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS favourites (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          media_id INTEGER NOT NULL,
          media_type TEXT NOT NULL DEFAULT 'ANIME',
          title TEXT NOT NULL,
          cover_image TEXT NOT NULL DEFAULT '',
          average_score INTEGER,
          release_year INTEGER,
          created_at INTEGER NOT NULL,
          UNIQUE(user_id, media_id),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS collections (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          is_public INTEGER NOT NULL DEFAULT 1,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS collection_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          collection_id INTEGER NOT NULL,
          media_id INTEGER NOT NULL,
          media_type TEXT NOT NULL DEFAULT 'ANIME',
          title TEXT NOT NULL,
          cover_image TEXT NOT NULL DEFAULT '',
          added_at INTEGER NOT NULL,
          UNIQUE(collection_id, media_id),
          FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS reviews (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          media_id INTEGER NOT NULL,
          media_type TEXT NOT NULL DEFAULT 'ANIME',
          media_title TEXT NOT NULL,
          rating REAL NOT NULL,
          summary TEXT NOT NULL,
          body TEXT NOT NULL,
          has_spoilers INTEGER NOT NULL DEFAULT 0,
          likes INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS posts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          kind TEXT NOT NULL DEFAULT 'post',
          title TEXT NOT NULL DEFAULT '',
          media_id INTEGER,
          media_title TEXT,
          content TEXT NOT NULL,
          has_spoiler INTEGER NOT NULL DEFAULT 0,
          likes INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS comments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          post_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          content TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS follows (
          follower_id INTEGER NOT NULL,
          following_id INTEGER NOT NULL,
          created_at INTEGER NOT NULL,
          PRIMARY KEY (follower_id, following_id),
          FOREIGN KEY (follower_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (following_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS notifications (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          message TEXT NOT NULL,
          link_view TEXT DEFAULT '',
          link_id TEXT DEFAULT '',
          is_read INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
      `);
      backendMode = 'sqlite';
      return;
    }
  } catch (err) {
    console.warn('[AnimeVerse] node:sqlite unavailable, using JSON file storage:', err?.message || err);
  }

  loadJsonStore(path.join(dataDir, 'animeverse-store.json'));
  backendMode = 'json';
}

export function getStorageMode() {
  return backendMode;
}

function notify(userId, message, linkView = '', linkId = '') {
  const cleanMsg = String(message).slice(0, 300);
  if (backendMode === 'sqlite') {
    sqliteDb
      .prepare('INSERT INTO notifications (user_id, message, link_view, link_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(userId, cleanMsg, linkView, linkId, nowSec());
    return;
  }
  memStore.notifications.push({
    id: nextId('notifications'),
    user_id: userId,
    message: cleanMsg,
    link_view: linkView,
    link_id: linkId,
    is_read: 0,
    created_at: nowSec(),
  });
}

export function registerUser(username, email, password) {
  const cleanUser = String(username || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const rawPw = String(password || '');

  if (!/^[a-zA-Z0-9_.-]{3,28}$/.test(cleanUser)) {
    throw new BadRequestError('Username must be 3-28 characters (letters, numbers, _, ., -).');
  }
  if (!cleanEmail.includes('@') || !cleanEmail.includes('.')) {
    throw new BadRequestError('Please enter a valid email address.');
  }
  if (rawPw.length < 6) {
    throw new BadRequestError('Password must be at least 6 characters.');
  }

  const now = nowSec();
  const pwHash = hashPassword(rawPw);

  if (backendMode === 'sqlite') {
    const countRow = sqliteDb.prepare('SELECT COUNT(*) AS cnt FROM users').get();
    const role = Number(countRow?.cnt || 0) === 0 ? 'admin' : 'user';
    let uid;
    try {
      const info = sqliteDb
        .prepare(
          `INSERT INTO users (username, email, password_hash, role, avatar_url, banner_url, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(cleanUser, cleanEmail, pwHash, role, DEFAULT_AVATAR, DEFAULT_BANNER, now);
      uid = Number(info.lastInsertRowid);
    } catch (err) {
      if (String(err?.message || '').includes('UNIQUE')) {
        throw new BadRequestError('Username or email is already taken.');
      }
      throw err;
    }
    const token = crypto.randomBytes(32).toString('base64url');
    sqliteDb.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, uid, now);
    notify(uid, "Welcome to AnimeVerse! Start tracking anime or check today's Daily Feed.", 'daily', '');
    const row = sqliteDb.prepare('SELECT * FROM users WHERE id = ?').get(uid);
    return { user: publicUser(row, true), token };
  }

  if (
    memStore.users.some(
      (u) => u.username.toLowerCase() === cleanUser.toLowerCase() || u.email.toLowerCase() === cleanEmail,
    )
  ) {
    throw new BadRequestError('Username or email is already taken.');
  }
  const role = memStore.users.length === 0 ? 'admin' : 'user';
  const row = {
    id: nextId('users'),
    username: cleanUser,
    email: cleanEmail,
    password_hash: pwHash,
    role,
    status: 'active',
    bio: '',
    avatar_url: DEFAULT_AVATAR,
    banner_url: DEFAULT_BANNER,
    created_at: now,
  };
  memStore.users.push(row);
  const token = crypto.randomBytes(32).toString('base64url');
  memStore.sessions.push({ token, user_id: row.id, created_at: now });
  notify(row.id, "Welcome to AnimeVerse! Start tracking anime or check today's Daily Feed.", 'daily', '');
  persistJsonStore();
  return { user: publicUser(row, true), token };
}

export function loginUser(identifier, password) {
  const ident = String(identifier || '').trim();
  const rawPw = String(password || '');
  if (!ident || !rawPw) {
    throw new BadRequestError('Username/email and password are required.');
  }

  let row;
  if (backendMode === 'sqlite') {
    row = sqliteDb
      .prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?)')
      .get(ident, ident);
  } else {
    const low = ident.toLowerCase();
    row = memStore.users.find((u) => u.email.toLowerCase() === low || u.username.toLowerCase() === low);
  }

  if (!row || !verifyPassword(rawPw, row.password_hash)) {
    throw new BadRequestError('Invalid username/email or password.');
  }
  if (row.status === 'suspended') {
    throw new BadRequestError('This account has been suspended.');
  }

  const token = crypto.randomBytes(32).toString('base64url');
  if (backendMode === 'sqlite') {
    sqliteDb.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, row.id, nowSec());
  } else {
    memStore.sessions.push({ token, user_id: row.id, created_at: nowSec() });
    persistJsonStore();
  }
  return { user: publicUser(row, true), token };
}

export function logoutSession(token) {
  if (!token) return;
  if (backendMode === 'sqlite') {
    sqliteDb.prepare('DELETE FROM sessions WHERE token = ?').run(String(token));
    return;
  }
  memStore.sessions = memStore.sessions.filter((s) => s.token !== String(token));
  persistJsonStore();
}

export function getUserByToken(token) {
  if (!token) return null;
  if (backendMode === 'sqlite') {
    const row = sqliteDb
      .prepare(
        `SELECT u.* FROM users u
         JOIN sessions s ON s.user_id = u.id
         WHERE s.token = ? AND u.status = 'active'`,
      )
      .get(String(token));
    if (!row) return null;
    const user = publicUser(row, true);
    const unreadRow = sqliteDb
      .prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(row.id);
    user.unreadNotifications = Number(unreadRow?.cnt || 0);
    return user;
  }

  const sess = memStore.sessions.find((s) => s.token === String(token));
  if (!sess) return null;
  const row = memStore.users.find((u) => u.id === sess.user_id && u.status === 'active');
  if (!row) return null;
  const user = publicUser(row, true);
  user.unreadNotifications = memStore.notifications.filter((n) => n.user_id === row.id && !n.is_read).length;
  return user;
}

export function updateSettings(userId, payload = {}) {
  const row =
    backendMode === 'sqlite'
      ? sqliteDb.prepare('SELECT * FROM users WHERE id = ?').get(userId)
      : memStore.users.find((u) => u.id === userId);
  if (!row) throw new NotFoundError('User not found.');

  const bio = String(payload.bio !== undefined && payload.bio !== null ? payload.bio : row.bio).slice(0, 400);
  const avatar = safeUrl(payload.avatarUrl, row.avatar_url || DEFAULT_AVATAR);
  const banner = safeUrl(payload.bannerUrl, row.banner_url || DEFAULT_BANNER);
  const newPw = String(payload.newPassword || '');
  let pwHash = row.password_hash;

  if (newPw) {
    const curPw = String(payload.currentPassword || '');
    if (!verifyPassword(curPw, row.password_hash)) {
      throw new BadRequestError('Current password is incorrect.');
    }
    if (newPw.length < 6) {
      throw new BadRequestError('New password must be at least 6 characters.');
    }
    pwHash = hashPassword(newPw);
  }

  if (backendMode === 'sqlite') {
    sqliteDb
      .prepare('UPDATE users SET bio = ?, avatar_url = ?, banner_url = ?, password_hash = ? WHERE id = ?')
      .run(bio, avatar, banner, pwHash, userId);
    const updated = sqliteDb.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    return publicUser(updated, true);
  }

  row.bio = bio;
  row.avatar_url = avatar;
  row.banner_url = banner;
  row.password_hash = pwHash;
  persistJsonStore();
  return publicUser(row, true);
}

export function deleteAccount(userId, password) {
  const row =
    backendMode === 'sqlite'
      ? sqliteDb.prepare('SELECT * FROM users WHERE id = ?').get(userId)
      : memStore.users.find((u) => u.id === userId);
  if (!row || !verifyPassword(String(password || ''), row.password_hash)) {
    throw new BadRequestError('Password confirmation did not match.');
  }

  if (backendMode === 'sqlite') {
    sqliteDb.prepare('DELETE FROM users WHERE id = ?').run(userId);
    return;
  }

  const colIds = new Set(memStore.collections.filter((c) => c.user_id === userId).map((c) => c.id));
  const postIds = new Set(memStore.posts.filter((p) => p.user_id === userId).map((p) => p.id));
  memStore.users = memStore.users.filter((u) => u.id !== userId);
  memStore.sessions = memStore.sessions.filter((s) => s.user_id !== userId);
  memStore.watchlist = memStore.watchlist.filter((w) => w.user_id !== userId);
  memStore.favourites = memStore.favourites.filter((f) => f.user_id !== userId);
  memStore.collections = memStore.collections.filter((c) => c.user_id !== userId);
  memStore.collection_items = memStore.collection_items.filter((i) => !colIds.has(i.collection_id));
  memStore.reviews = memStore.reviews.filter((r) => r.user_id !== userId);
  memStore.posts = memStore.posts.filter((p) => p.user_id !== userId);
  memStore.comments = memStore.comments.filter((c) => c.user_id !== userId && !postIds.has(c.post_id));
  memStore.follows = memStore.follows.filter((f) => f.follower_id !== userId && f.following_id !== userId);
  memStore.notifications = memStore.notifications.filter((n) => n.user_id !== userId);
  persistJsonStore();
}

export function getWatchlist(userId) {
  const rows =
    backendMode === 'sqlite'
      ? sqliteDb.prepare('SELECT * FROM watchlist WHERE user_id = ? ORDER BY updated_at DESC').all(userId)
      : memStore.watchlist.filter((w) => w.user_id === userId).sort((a, b) => b.updated_at - a.updated_at);

  return rows.map((r) => ({
    id: Number(r.id),
    mediaId: Number(r.media_id),
    mediaType: r.media_type,
    title: r.title,
    coverImage: r.cover_image,
    status: r.status,
    progress: Number(r.progress),
    totalUnits: r.total_units !== null && r.total_units !== undefined ? Number(r.total_units) : null,
    duration: Number(r.duration),
    score: r.score !== null && r.score !== undefined ? Number(r.score) : null,
    notes: r.notes,
    genres: safeJsonArray(r.genres_json),
    studios: safeJsonArray(r.studios_json),
    releaseYear: r.release_year !== null && r.release_year !== undefined ? Number(r.release_year) : null,
    updatedAt: Number(r.updated_at),
  }));
}

export function upsertWatchlist(userId, payload = {}) {
  const mediaId = Number.parseInt(String(payload.mediaId || 0), 10);
  if (!Number.isFinite(mediaId) || mediaId <= 0) {
    throw new BadRequestError('Invalid media ID.');
  }
  const status = String(payload.status || 'WATCHING').toUpperCase();
  if (!VALID_STATUSES.has(status)) {
    throw new BadRequestError('Invalid list status.');
  }
  let progress = Math.max(0, Number.parseInt(String(payload.progress || 0), 10) || 0);
  const totalParsed = Number.parseInt(String(payload.totalUnits ?? ''), 10);
  const totalInt = Number.isFinite(totalParsed) && totalParsed > 0 ? totalParsed : null;
  if (status === 'COMPLETED' && totalInt && progress < totalInt) {
    progress = totalInt;
  }

  let scoreVal = null;
  if (payload.score !== null && payload.score !== undefined && payload.score !== '') {
    const parsedScore = Number.parseFloat(String(payload.score));
    if (Number.isFinite(parsedScore)) {
      scoreVal = Math.round(Math.min(10, Math.max(0, parsedScore)) * 10) / 10;
    }
  }

  const title = String(payload.title || 'Untitled').slice(0, 200);
  const mediaType = String(payload.mediaType || 'ANIME').toUpperCase() === 'MANGA' ? 'MANGA' : 'ANIME';
  const coverImage = safeUrl(payload.coverImage, '');
  const duration = Math.max(1, Number.parseInt(String(payload.duration || 24), 10) || 24);
  const notes = String(payload.notes || '').slice(0, 1000);
  const genresJson = JSON.stringify(Array.isArray(payload.genres) ? payload.genres : []);
  const studiosJson = JSON.stringify(Array.isArray(payload.studios) ? payload.studios : []);
  const releaseYear = /^\d+$/.test(String(payload.releaseYear || ''))
    ? Number.parseInt(String(payload.releaseYear), 10)
    : null;
  const now = nowSec();

  if (backendMode === 'sqlite') {
    sqliteDb
      .prepare(
        `INSERT INTO watchlist (
          user_id, media_id, media_type, title, cover_image, status, progress,
          total_units, duration, score, notes, genres_json, studios_json, release_year, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, media_id) DO UPDATE SET
          status = excluded.status,
          progress = excluded.progress,
          total_units = excluded.total_units,
          score = excluded.score,
          notes = excluded.notes,
          updated_at = excluded.updated_at`,
      )
      .run(
        userId, mediaId, mediaType, title, coverImage, status, progress,
        totalInt, duration, scoreVal, notes, genresJson, studiosJson, releaseYear, now,
      );
    return { ok: true, mediaId };
  }

  const existing = memStore.watchlist.find((w) => w.user_id === userId && w.media_id === mediaId);
  if (existing) {
    existing.status = status;
    existing.progress = progress;
    existing.total_units = totalInt;
    existing.score = scoreVal;
    existing.notes = notes;
    existing.updated_at = now;
  } else {
    memStore.watchlist.push({
      id: nextId('watchlist'),
      user_id: userId,
      media_id: mediaId,
      media_type: mediaType,
      title,
      cover_image: coverImage,
      status,
      progress,
      total_units: totalInt,
      duration,
      score: scoreVal,
      notes,
      genres_json: genresJson,
      studios_json: studiosJson,
      release_year: releaseYear,
      updated_at: now,
    });
  }
  persistJsonStore();
  return { ok: true, mediaId };
}

export function deleteWatchlistItem(userId, mediaId) {
  if (backendMode === 'sqlite') {
    sqliteDb.prepare('DELETE FROM watchlist WHERE user_id = ? AND media_id = ?').run(userId, mediaId);
    return;
  }
  memStore.watchlist = memStore.watchlist.filter((w) => !(w.user_id === userId && w.media_id === mediaId));
  persistJsonStore();
}

export function toggleFavourite(userId, payload = {}) {
  const mediaId = Number.parseInt(String(payload.mediaId || 0), 10);
  if (!Number.isFinite(mediaId) || mediaId <= 0) {
    throw new BadRequestError('Invalid mediaId.');
  }
  const avgScore = payload.averageScore !== null && payload.averageScore !== undefined ? Number(payload.averageScore) : null;
  const relYear = payload.releaseYear !== null && payload.releaseYear !== undefined ? Number(payload.releaseYear) : null;

  if (backendMode === 'sqlite') {
    const existing = sqliteDb
      .prepare('SELECT id FROM favourites WHERE user_id = ? AND media_id = ?')
      .get(userId, mediaId);
    if (existing) {
      sqliteDb.prepare('DELETE FROM favourites WHERE id = ?').run(existing.id);
      return { isFavourite: false };
    }
    sqliteDb
      .prepare(
        `INSERT INTO favourites (user_id, media_id, media_type, title, cover_image, average_score, release_year, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        userId,
        mediaId,
        String(payload.mediaType || 'ANIME').toUpperCase() === 'MANGA' ? 'MANGA' : 'ANIME',
        String(payload.title || 'Untitled').slice(0, 200),
        safeUrl(payload.coverImage, ''),
        Number.isFinite(avgScore) ? avgScore : null,
        Number.isFinite(relYear) ? relYear : null,
        nowSec(),
      );
    return { isFavourite: true };
  }

  const idx = memStore.favourites.findIndex((f) => f.user_id === userId && f.media_id === mediaId);
  if (idx !== -1) {
    memStore.favourites.splice(idx, 1);
    persistJsonStore();
    return { isFavourite: false };
  }
  memStore.favourites.push({
    id: nextId('favourites'),
    user_id: userId,
    media_id: mediaId,
    media_type: String(payload.mediaType || 'ANIME').toUpperCase() === 'MANGA' ? 'MANGA' : 'ANIME',
    title: String(payload.title || 'Untitled').slice(0, 200),
    cover_image: safeUrl(payload.coverImage, ''),
    average_score: Number.isFinite(avgScore) ? avgScore : null,
    release_year: Number.isFinite(relYear) ? relYear : null,
    created_at: nowSec(),
  });
  persistJsonStore();
  return { isFavourite: true };
}

export function getFavourites(userId) {
  const rows =
    backendMode === 'sqlite'
      ? sqliteDb.prepare('SELECT * FROM favourites WHERE user_id = ? ORDER BY created_at DESC').all(userId)
      : memStore.favourites.filter((f) => f.user_id === userId).sort((a, b) => b.created_at - a.created_at);
  return rows.map((r) => ({
    mediaId: Number(r.media_id),
    mediaType: r.media_type,
    title: r.title,
    coverImage: r.cover_image,
    averageScore: r.average_score !== null && r.average_score !== undefined ? Number(r.average_score) : null,
    releaseYear: r.release_year !== null && r.release_year !== undefined ? Number(r.release_year) : null,
  }));
}

export function getCollections(userId, publicOnly = false) {
  if (backendMode === 'sqlite') {
    const cols = publicOnly
      ? sqliteDb.prepare('SELECT * FROM collections WHERE user_id = ? AND is_public = 1 ORDER BY created_at DESC').all(userId)
      : sqliteDb.prepare('SELECT * FROM collections WHERE user_id = ? ORDER BY created_at DESC').all(userId);
    const itemsStmt = sqliteDb.prepare('SELECT * FROM collection_items WHERE collection_id = ? ORDER BY added_at DESC');
    return cols.map((c) => ({
      id: Number(c.id),
      name: c.name,
      description: c.description,
      isPublic: Boolean(c.is_public),
      items: itemsStmt.all(c.id).map((i) => ({
        mediaId: Number(i.media_id),
        mediaType: i.media_type,
        title: i.title,
        coverImage: i.cover_image,
      })),
    }));
  }

  const cols = memStore.collections
    .filter((c) => c.user_id === userId && (!publicOnly || c.is_public))
    .sort((a, b) => b.created_at - a.created_at);
  return cols.map((c) => ({
    id: Number(c.id),
    name: c.name,
    description: c.description,
    isPublic: Boolean(c.is_public),
    items: memStore.collection_items
      .filter((i) => i.collection_id === c.id)
      .sort((a, b) => b.added_at - a.added_at)
      .map((i) => ({
        mediaId: Number(i.media_id),
        mediaType: i.media_type,
        title: i.title,
        coverImage: i.cover_image,
      })),
  }));
}

export function createCollection(userId, name, description) {
  const clean = String(name || '').trim();
  if (clean.length < 2 || clean.length > 80) {
    throw new BadRequestError('Collection name must be 2-80 characters.');
  }
  if (backendMode === 'sqlite') {
    const info = sqliteDb
      .prepare('INSERT INTO collections (user_id, name, description, created_at) VALUES (?, ?, ?, ?)')
      .run(userId, clean, String(description || '').trim().slice(0, 300), nowSec());
    return { id: Number(info.lastInsertRowid), ok: true };
  }
  const id = nextId('collections');
  memStore.collections.push({
    id,
    user_id: userId,
    name: clean,
    description: String(description || '').trim().slice(0, 300),
    is_public: 1,
    created_at: nowSec(),
  });
  persistJsonStore();
  return { id, ok: true };
}

export function addToCollection(userId, collectionId, payload = {}) {
  const mediaId = Number.parseInt(String(payload.mediaId || 0), 10);
  if (!Number.isFinite(mediaId) || mediaId <= 0) {
    throw new BadRequestError('Invalid mediaId.');
  }
  if (backendMode === 'sqlite') {
    const col = sqliteDb
      .prepare('SELECT id FROM collections WHERE id = ? AND user_id = ?')
      .get(collectionId, userId);
    if (!col) throw new NotFoundError('Collection not found.');
    sqliteDb
      .prepare(
        `INSERT OR IGNORE INTO collection_items (collection_id, media_id, media_type, title, cover_image, added_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        collectionId,
        mediaId,
        String(payload.mediaType || 'ANIME').toUpperCase() === 'MANGA' ? 'MANGA' : 'ANIME',
        String(payload.title || 'Untitled').slice(0, 200),
        safeUrl(payload.coverImage, ''),
        nowSec(),
      );
    return { ok: true };
  }

  const col = memStore.collections.find((c) => c.id === collectionId && c.user_id === userId);
  if (!col) throw new NotFoundError('Collection not found.');
  if (!memStore.collection_items.some((i) => i.collection_id === collectionId && i.media_id === mediaId)) {
    memStore.collection_items.push({
      id: nextId('collection_items'),
      collection_id: collectionId,
      media_id: mediaId,
      media_type: String(payload.mediaType || 'ANIME').toUpperCase() === 'MANGA' ? 'MANGA' : 'ANIME',
      title: String(payload.title || 'Untitled').slice(0, 200),
      cover_image: safeUrl(payload.coverImage, ''),
      added_at: nowSec(),
    });
    persistJsonStore();
  }
  return { ok: true };
}

export function deleteCollection(userId, collectionId) {
  if (backendMode === 'sqlite') {
    sqliteDb.prepare('DELETE FROM collections WHERE id = ? AND user_id = ?').run(collectionId, userId);
    return;
  }
  const existed = memStore.collections.some((c) => c.id === collectionId && c.user_id === userId);
  if (existed) {
    memStore.collections = memStore.collections.filter((c) => !(c.id === collectionId && c.user_id === userId));
    memStore.collection_items = memStore.collection_items.filter((i) => i.collection_id !== collectionId);
    persistJsonStore();
  }
}

export function listReviews(mediaId) {
  if (backendMode === 'sqlite') {
    const rows = sqliteDb
      .prepare(
        `SELECT r.*, u.username, u.avatar_url FROM reviews r
         JOIN users u ON u.id = r.user_id
         WHERE r.media_id = ?
         ORDER BY r.created_at DESC`,
      )
      .all(mediaId);
    return rows.map((r) => ({
      id: Number(r.id),
      userId: Number(r.user_id),
      username: r.username,
      avatarUrl: r.avatar_url || DEFAULT_AVATAR,
      mediaId: Number(r.media_id),
      mediaTitle: r.media_title,
      rating: Number(r.rating),
      summary: r.summary,
      body: r.body,
      hasSpoilers: Boolean(r.has_spoilers),
      likes: Number(r.likes),
      createdAt: Number(r.created_at),
    }));
  }

  const usersById = new Map(memStore.users.map((u) => [u.id, u]));
  return memStore.reviews
    .filter((r) => r.media_id === mediaId && usersById.has(r.user_id))
    .sort((a, b) => b.created_at - a.created_at)
    .map((r) => {
      const u = usersById.get(r.user_id);
      return {
        id: Number(r.id),
        userId: Number(r.user_id),
        username: u.username,
        avatarUrl: u.avatar_url || DEFAULT_AVATAR,
        mediaId: Number(r.media_id),
        mediaTitle: r.media_title,
        rating: Number(r.rating),
        summary: r.summary,
        body: r.body,
        hasSpoilers: Boolean(r.has_spoilers),
        likes: Number(r.likes),
        createdAt: Number(r.created_at),
      };
    });
}

export function createReview(userId, payload = {}) {
  const summary = String(payload.summary || '').trim();
  const body = String(payload.body || '').trim();
  const rating = Number.parseFloat(String(payload.rating || 0));
  if (summary.length < 3 || summary.length > 140) {
    throw new BadRequestError('Review headline must be 3-140 characters.');
  }
  if (body.length < 12 || body.length > 4000) {
    throw new BadRequestError('Review body must be 12-4000 characters.');
  }
  if (!Number.isFinite(rating) || rating < 1 || rating > 10) {
    throw new BadRequestError('Rating must be between 1 and 10.');
  }

  const mId = Number.parseInt(String(payload.mediaId || 0), 10) || 0;
  const mType = String(payload.mediaType || 'ANIME').toUpperCase() === 'MANGA' ? 'MANGA' : 'ANIME';
  const mTitle = String(payload.mediaTitle || 'Untitled').slice(0, 200);
  const rounded = Math.round(rating * 10) / 10;
  const sp = payload.hasSpoilers ? 1 : 0;

  if (backendMode === 'sqlite') {
    const info = sqliteDb
      .prepare(
        `INSERT INTO reviews (user_id, media_id, media_type, media_title, rating, summary, body, has_spoilers, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(userId, mId, mType, mTitle, rounded, summary, body, sp, nowSec());
    return { id: Number(info.lastInsertRowid), ok: true };
  }

  const id = nextId('reviews');
  memStore.reviews.push({
    id,
    user_id: userId,
    media_id: mId,
    media_type: mType,
    media_title: mTitle,
    rating: rounded,
    summary,
    body,
    has_spoilers: sp,
    likes: 0,
    created_at: nowSec(),
  });
  persistJsonStore();
  return { id, ok: true };
}

export function likeReview(reviewId) {
  if (backendMode === 'sqlite') {
    sqliteDb.prepare('UPDATE reviews SET likes = likes + 1 WHERE id = ?').run(reviewId);
    return;
  }
  const r = memStore.reviews.find((x) => x.id === reviewId);
  if (r) {
    r.likes += 1;
    persistJsonStore();
  }
}

export function computeStats(userId) {
  const entries = getWatchlist(userId);
  let totalAnime = 0;
  let totalManga = 0;
  let totalEpisodes = 0;
  let totalChapters = 0;
  let totalMinutes = 0;
  const scored = [];
  const genreCounts = {};
  const studioCounts = {};
  const statusCounts = {};
  for (const s of VALID_STATUSES) statusCounts[s] = 0;
  const scoreBuckets = {};
  for (let i = 1; i <= 10; i += 1) scoreBuckets[i] = 0;

  for (const e of entries) {
    if (e.mediaType === 'ANIME') {
      totalAnime += 1;
      totalEpisodes += e.progress;
      totalMinutes += e.progress * (e.duration || 24);
    } else {
      totalManga += 1;
      totalChapters += e.progress;
    }
    statusCounts[e.status] = (statusCounts[e.status] || 0) + 1;
    if (typeof e.score === 'number' && e.score > 0) {
      scored.push(e.score);
      if (e.score >= 1) {
        const bucket = Math.min(10, Math.max(1, Math.round(e.score)));
        scoreBuckets[bucket] += 1;
      }
    }
    for (const g of e.genres) genreCounts[g] = (genreCounts[g] || 0) + 1;
    for (const st of e.studios) studioCounts[st] = (studioCounts[st] || 0) + 1;
  }

  const avgRating =
    scored.length > 0 ? Math.round((scored.reduce((a, b) => a + b, 0) / scored.length) * 100) / 100 : 0;

  return {
    totalTitles: entries.length,
    totalAnime,
    totalManga,
    totalEpisodes,
    totalChapters,
    totalHours: Math.round((totalMinutes / 60) * 10) / 10,
    totalDays: Math.round((totalMinutes / 1440) * 10) / 10,
    averageRating: avgRating,
    ratedCount: scored.length,
    statusCounts,
    scoreDistribution: Object.entries(scoreBuckets).map(([score, count]) => ({ score: Number(score), count })),
    topGenres: Object.entries(genreCounts).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 8),
    topStudios: Object.entries(studioCounts).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 8),
  };
}

export function listPosts(scope = 'all', viewerId = null) {
  if (backendMode === 'sqlite') {
    let rows;
    if (scope === 'following' && viewerId) {
      rows = sqliteDb
        .prepare(
          `SELECT p.*, u.username, u.avatar_url FROM posts p
           JOIN users u ON u.id = p.user_id
           WHERE p.user_id = ? OR p.user_id IN (SELECT following_id FROM follows WHERE follower_id = ?)
           ORDER BY p.created_at DESC LIMIT 50`,
        )
        .all(viewerId, viewerId);
    } else if (scope === 'discussion' || scope === 'recommendation') {
      rows = sqliteDb
        .prepare(
          `SELECT p.*, u.username, u.avatar_url FROM posts p
           JOIN users u ON u.id = p.user_id
           WHERE p.kind = ?
           ORDER BY p.created_at DESC LIMIT 50`,
        )
        .all(scope);
    } else {
      rows = sqliteDb
        .prepare(
          `SELECT p.*, u.username, u.avatar_url FROM posts p
           JOIN users u ON u.id = p.user_id
           ORDER BY p.created_at DESC LIMIT 50`,
        )
        .all();
    }
    const commentStmt = sqliteDb.prepare(
      `SELECT c.*, u.username FROM comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.post_id = ?
       ORDER BY c.created_at ASC`,
    );
    return rows.map((r) => ({
      id: Number(r.id),
      userId: Number(r.user_id),
      username: r.username,
      avatarUrl: r.avatar_url || DEFAULT_AVATAR,
      kind: r.kind,
      title: r.title,
      mediaId: r.media_id !== null ? Number(r.media_id) : null,
      mediaTitle: r.media_title,
      content: r.content,
      hasSpoiler: Boolean(r.has_spoiler),
      likes: Number(r.likes),
      createdAt: Number(r.created_at),
      comments: commentStmt.all(r.id).map((c) => ({
        id: Number(c.id),
        username: c.username,
        content: c.content,
        createdAt: Number(c.created_at),
      })),
    }));
  }

  const usersById = new Map(memStore.users.map((u) => [u.id, u]));
  let rows = memStore.posts.filter((p) => usersById.has(p.user_id));
  if (scope === 'following' && viewerId) {
    const following = new Set(memStore.follows.filter((f) => f.follower_id === viewerId).map((f) => f.following_id));
    rows = rows.filter((p) => p.user_id === viewerId || following.has(p.user_id));
  } else if (scope === 'discussion' || scope === 'recommendation') {
    rows = rows.filter((p) => p.kind === scope);
  }
  return rows
    .sort((a, b) => b.created_at - a.created_at)
    .slice(0, 50)
    .map((r) => {
      const u = usersById.get(r.user_id);
      const comments = memStore.comments
        .filter((c) => c.post_id === r.id && usersById.has(c.user_id))
        .sort((a, b) => a.created_at - b.created_at)
        .map((c) => ({
          id: Number(c.id),
          username: usersById.get(c.user_id).username,
          content: c.content,
          createdAt: Number(c.created_at),
        }));
      return {
        id: Number(r.id),
        userId: Number(r.user_id),
        username: u.username,
        avatarUrl: u.avatar_url || DEFAULT_AVATAR,
        kind: r.kind,
        title: r.title,
        mediaId: r.media_id !== null && r.media_id !== undefined ? Number(r.media_id) : null,
        mediaTitle: r.media_title,
        content: r.content,
        hasSpoiler: Boolean(r.has_spoiler),
        likes: Number(r.likes),
        createdAt: Number(r.created_at),
        comments,
      };
    });
}

export function createPost(userId, payload = {}) {
  const content = String(payload.content || '').trim();
  if (content.length < 2 || content.length > 2000) {
    throw new BadRequestError('Post must be 2-2000 characters.');
  }
  const rawKind = String(payload.kind || 'post');
  const kind = ['post', 'discussion', 'recommendation'].includes(rawKind) ? rawKind : 'post';
  const title = String(payload.title || '').trim().slice(0, 160);
  const mediaId = payload.mediaId ? Number.parseInt(String(payload.mediaId), 10) || null : null;
  const mediaTitle = String(payload.mediaTitle || '').slice(0, 200) || null;
  const hasSpoiler = payload.hasSpoiler ? 1 : 0;

  if (backendMode === 'sqlite') {
    const info = sqliteDb
      .prepare(
        `INSERT INTO posts (user_id, kind, title, media_id, media_title, content, has_spoiler, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(userId, kind, title, mediaId, mediaTitle, content, hasSpoiler, nowSec());
    return { id: Number(info.lastInsertRowid), ok: true };
  }

  const id = nextId('posts');
  memStore.posts.push({
    id,
    user_id: userId,
    kind,
    title,
    media_id: mediaId,
    media_title: mediaTitle,
    content,
    has_spoiler: hasSpoiler,
    likes: 0,
    created_at: nowSec(),
  });
  persistJsonStore();
  return { id, ok: true };
}

export function likePost(postId, actorId, actorName) {
  if (backendMode === 'sqlite') {
    const row = sqliteDb.prepare('SELECT user_id FROM posts WHERE id = ?').get(postId);
    if (!row) return;
    sqliteDb.prepare('UPDATE posts SET likes = likes + 1 WHERE id = ?').run(postId);
    if (Number(row.user_id) !== actorId) {
      notify(row.user_id, `${actorName} liked your community post.`, 'social', '');
    }
    return;
  }
  const post = memStore.posts.find((p) => p.id === postId);
  if (!post) return;
  post.likes += 1;
  if (post.user_id !== actorId) {
    notify(post.user_id, `${actorName} liked your community post.`, 'social', '');
  }
  persistJsonStore();
}

export function addComment(postId, userId, actorName, content) {
  const clean = String(content || '').trim();
  if (clean.length < 1 || clean.length > 800) {
    throw new BadRequestError('Comment must be 1-800 characters.');
  }
  if (backendMode === 'sqlite') {
    const post = sqliteDb.prepare('SELECT user_id FROM posts WHERE id = ?').get(postId);
    if (!post) throw new NotFoundError('Post not found.');
    const info = sqliteDb
      .prepare('INSERT INTO comments (post_id, user_id, content, created_at) VALUES (?, ?, ?, ?)')
      .run(postId, userId, clean, nowSec());
    if (Number(post.user_id) !== userId) {
      notify(post.user_id, `${actorName} commented on your post.`, 'social', '');
    }
    return { id: Number(info.lastInsertRowid), ok: true };
  }

  const post = memStore.posts.find((p) => p.id === postId);
  if (!post) throw new NotFoundError('Post not found.');
  const id = nextId('comments');
  memStore.comments.push({ id, post_id: postId, user_id: userId, content: clean, created_at: nowSec() });
  if (post.user_id !== userId) {
    notify(post.user_id, `${actorName} commented on your post.`, 'social', '');
  }
  persistJsonStore();
  return { id, ok: true };
}

export function deletePost(postId, user) {
  if (backendMode === 'sqlite') {
    const row = sqliteDb.prepare('SELECT user_id FROM posts WHERE id = ?').get(postId);
    if (!row) throw new NotFoundError('Post not found.');
    if (Number(row.user_id) !== user.id && user.role !== 'admin') {
      throw new ForbiddenError('Not authorized to delete this post.');
    }
    sqliteDb.prepare('DELETE FROM posts WHERE id = ?').run(postId);
    return;
  }
  const row = memStore.posts.find((p) => p.id === postId);
  if (!row) throw new NotFoundError('Post not found.');
  if (row.user_id !== user.id && user.role !== 'admin') {
    throw new ForbiddenError('Not authorized to delete this post.');
  }
  memStore.posts = memStore.posts.filter((p) => p.id !== postId);
  memStore.comments = memStore.comments.filter((c) => c.post_id !== postId);
  persistJsonStore();
}

export function listUsers(viewerId = null) {
  if (backendMode === 'sqlite') {
    const rows = sqliteDb
      .prepare("SELECT * FROM users WHERE status = 'active' ORDER BY created_at DESC LIMIT 40")
      .all();
    const followingIds = new Set();
    if (viewerId) {
      for (const r of sqliteDb.prepare('SELECT following_id FROM follows WHERE follower_id = ?').all(viewerId)) {
        followingIds.add(Number(r.following_id));
      }
    }
    const followersStmt = sqliteDb.prepare('SELECT COUNT(*) AS cnt FROM follows WHERE following_id = ?');
    const trackedStmt = sqliteDb.prepare('SELECT COUNT(*) AS cnt FROM watchlist WHERE user_id = ?');
    return rows.map((r) => {
      const u = publicUser(r);
      u.isFollowing = followingIds.has(Number(r.id));
      u.followersCount = Number(followersStmt.get(r.id)?.cnt || 0);
      u.trackedCount = Number(trackedStmt.get(r.id)?.cnt || 0);
      return u;
    });
  }

  const followingIds = new Set(
    viewerId ? memStore.follows.filter((f) => f.follower_id === viewerId).map((f) => f.following_id) : [],
  );
  return memStore.users
    .filter((u) => u.status === 'active')
    .sort((a, b) => b.created_at - a.created_at)
    .slice(0, 40)
    .map((r) => {
      const u = publicUser(r);
      u.isFollowing = followingIds.has(r.id);
      u.followersCount = memStore.follows.filter((f) => f.following_id === r.id).length;
      u.trackedCount = memStore.watchlist.filter((w) => w.user_id === r.id).length;
      return u;
    });
}

export function toggleFollow(followerId, followerName, targetId) {
  if (followerId === targetId) {
    throw new BadRequestError('You cannot follow yourself.');
  }
  if (backendMode === 'sqlite') {
    const target = sqliteDb.prepare("SELECT id FROM users WHERE id = ? AND status = 'active'").get(targetId);
    if (!target) throw new NotFoundError('User not found.');
    const existing = sqliteDb
      .prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?')
      .get(followerId, targetId);
    if (existing) {
      sqliteDb.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?').run(followerId, targetId);
      return { isFollowing: false };
    }
    sqliteDb
      .prepare('INSERT INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)')
      .run(followerId, targetId, nowSec());
    notify(targetId, `${followerName} started following you.`, 'profile', followerName);
    return { isFollowing: true };
  }

  const target = memStore.users.find((u) => u.id === targetId && u.status === 'active');
  if (!target) throw new NotFoundError('User not found.');
  const idx = memStore.follows.findIndex((f) => f.follower_id === followerId && f.following_id === targetId);
  if (idx !== -1) {
    memStore.follows.splice(idx, 1);
    persistJsonStore();
    return { isFollowing: false };
  }
  memStore.follows.push({ follower_id: followerId, following_id: targetId, created_at: nowSec() });
  notify(targetId, `${followerName} started following you.`, 'profile', followerName);
  persistJsonStore();
  return { isFollowing: true };
}

export function getProfile(username, viewerId = null) {
  const row =
    backendMode === 'sqlite'
      ? sqliteDb.prepare("SELECT * FROM users WHERE LOWER(username) = LOWER(?) AND status = 'active'").get(String(username || ''))
      : memStore.users.find((u) => u.username.toLowerCase() === String(username || '').toLowerCase() && u.status === 'active');
  if (!row) throw new NotFoundError('User profile not found.');

  const uid = Number(row.id);
  let followers;
  let following;
  let isFollowing = false;

  if (backendMode === 'sqlite') {
    followers = Number(sqliteDb.prepare('SELECT COUNT(*) AS cnt FROM follows WHERE following_id = ?').get(uid)?.cnt || 0);
    following = Number(sqliteDb.prepare('SELECT COUNT(*) AS cnt FROM follows WHERE follower_id = ?').get(uid)?.cnt || 0);
    if (viewerId) {
      isFollowing = Boolean(
        sqliteDb.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(viewerId, uid),
      );
    }
  } else {
    followers = memStore.follows.filter((f) => f.following_id === uid).length;
    following = memStore.follows.filter((f) => f.follower_id === uid).length;
    if (viewerId) {
      isFollowing = memStore.follows.some((f) => f.follower_id === viewerId && f.following_id === uid);
    }
  }

  return {
    profile: publicUser(row, viewerId === uid),
    followersCount: followers,
    followingCount: following,
    isFollowing,
    stats: computeStats(uid),
    favourites: getFavourites(uid),
    watchlist: getWatchlist(uid),
    collections: getCollections(uid, viewerId !== uid),
  };
}

export function getNotifications(userId) {
  const rows =
    backendMode === 'sqlite'
      ? sqliteDb.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30').all(userId)
      : memStore.notifications.filter((n) => n.user_id === userId).sort((a, b) => b.created_at - a.created_at).slice(0, 30);

  return rows.map((r) => ({
    id: Number(r.id),
    message: r.message,
    linkView: r.link_view,
    linkId: r.link_id,
    read: Boolean(r.is_read),
    createdAt: Number(r.created_at),
  }));
}

export function markNotificationsRead(userId) {
  if (backendMode === 'sqlite') {
    sqliteDb.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(userId);
    return;
  }
  for (const n of memStore.notifications) {
    if (n.user_id === userId) n.is_read = 1;
  }
  persistJsonStore();
}

export function getAdminSummary() {
  if (backendMode === 'sqlite') {
    const users = sqliteDb
      .prepare('SELECT id, username, email, role, status, created_at FROM users ORDER BY created_at DESC')
      .all();
    const posts = sqliteDb
      .prepare(
        `SELECT p.id, p.kind, p.content, p.created_at, u.username FROM posts p
         JOIN users u ON u.id = p.user_id ORDER BY p.created_at DESC LIMIT 30`,
      )
      .all();
    const reviews = sqliteDb
      .prepare(
        `SELECT r.id, r.media_title, r.rating, r.summary, r.created_at, u.username FROM reviews r
         JOIN users u ON u.id = r.user_id ORDER BY r.created_at DESC LIMIT 30`,
      )
      .all();
    const wlCount = Number(sqliteDb.prepare('SELECT COUNT(*) AS cnt FROM watchlist').get()?.cnt || 0);
    return {
      totalUsers: users.length,
      totalPosts: posts.length,
      totalReviews: reviews.length,
      totalWatchlistEntries: wlCount,
      users,
      posts,
      reviews,
    };
  }

  const usersById = new Map(memStore.users.map((u) => [u.id, u]));
  const users = [...memStore.users]
    .sort((a, b) => b.created_at - a.created_at)
    .map((u) => ({ id: u.id, username: u.username, email: u.email, role: u.role, status: u.status, created_at: u.created_at }));
  const posts = [...memStore.posts]
    .filter((p) => usersById.has(p.user_id))
    .sort((a, b) => b.created_at - a.created_at)
    .slice(0, 30)
    .map((p) => ({ id: p.id, kind: p.kind, content: p.content, created_at: p.created_at, username: usersById.get(p.user_id).username }));
  const reviews = [...memStore.reviews]
    .filter((r) => usersById.has(r.user_id))
    .sort((a, b) => b.created_at - a.created_at)
    .slice(0, 30)
    .map((r) => ({ id: r.id, media_title: r.media_title, rating: r.rating, summary: r.summary, created_at: r.created_at, username: usersById.get(r.user_id).username }));

  return {
    totalUsers: users.length,
    totalPosts: posts.length,
    totalReviews: reviews.length,
    totalWatchlistEntries: memStore.watchlist.length,
    users,
    posts,
    reviews,
  };
}

export function adminUpdateUser(targetId, role, status) {
  if (backendMode === 'sqlite') {
    if (role === 'user' || role === 'admin') {
      sqliteDb.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, targetId);
    }
    if (status === 'active' || status === 'suspended') {
      sqliteDb.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, targetId);
    }
    return;
  }
  const u = memStore.users.find((x) => x.id === targetId);
  if (!u) return;
  if (role === 'user' || role === 'admin') u.role = role;
  if (status === 'active' || status === 'suspended') u.status = status;
  persistJsonStore();
}

export function adminDeleteReview(reviewId) {
  if (backendMode === 'sqlite') {
    sqliteDb.prepare('DELETE FROM reviews WHERE id = ?').run(reviewId);
    return;
  }
  memStore.reviews = memStore.reviews.filter((r) => r.id !== reviewId);
  persistJsonStore();
}
