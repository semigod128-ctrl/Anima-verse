import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseState, PublicUser, UserRecord } from './types.ts';

export const DEFAULT_AVATAR = '/icon.svg';
export const DEFAULT_BANNER = '';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'animeverse-db.json');

function createEmptyDb(): DatabaseState {
  return {
    adminConfig: {
      claimed: false,
      passcodeHash: null,
      passcodeSalt: null,
      claimedByUserId: null,
    },
    users: [],
    sessions: [],
    listEntries: [],
    collections: [],
    reviews: [],
    activities: [],
    comments: [],
    follows: [],
    notifications: [],
    reports: [],
    customCatalog: [],
  };
}

let cachedDb: DatabaseState | null = null;
let writeChain: Promise<void> = Promise.resolve();

export function getDb(): DatabaseState {
  if (cachedDb) return cachedDb;
  try {
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DatabaseState>;
      const empty = createEmptyDb();
      cachedDb = {
        adminConfig: parsed.adminConfig ?? empty.adminConfig,
        users: Array.isArray(parsed.users) ? parsed.users : [],
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        listEntries: Array.isArray(parsed.listEntries) ? parsed.listEntries : [],
        collections: Array.isArray(parsed.collections) ? parsed.collections : [],
        reviews: Array.isArray(parsed.reviews) ? parsed.reviews : [],
        activities: Array.isArray(parsed.activities) ? parsed.activities : [],
        comments: Array.isArray(parsed.comments) ? parsed.comments : [],
        follows: Array.isArray(parsed.follows) ? parsed.follows : [],
        notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
        reports: Array.isArray(parsed.reports) ? parsed.reports : [],
        customCatalog: Array.isArray(parsed.customCatalog) ? parsed.customCatalog : [],
      };
      return cachedDb;
    }
  } catch (err) {
    console.warn('Could not read existing database JSON; starting fresh:', err);
  }
  cachedDb = createEmptyDb();
  return cachedDb;
}

export function saveDb(): Promise<void> {
  const snapshot = JSON.stringify(getDb(), null, 2);
  writeChain = writeChain
    .then(async () => {
      await fsPromises.mkdir(DATA_DIR, { recursive: true });
      const tmpPath = `${DB_PATH}.${process.pid}.${Date.now()}.tmp`;
      await fsPromises.writeFile(tmpPath, snapshot, 'utf8');
      await fsPromises.rename(tmpPath, DB_PATH);
    })
    .catch((err) => {
      console.error('Failed to persist database:', err);
    });
  return writeChain;
}

export function pruneExpiredSessions(): void {
  const db = getDb();
  const now = Date.now();
  const before = db.sessions.length;
  db.sessions = db.sessions.filter((s) => s.expiresAt > now);
  if (db.sessions.length !== before) {
    void saveDb();
  }
}

export function findUserById(id: string): UserRecord | undefined {
  return getDb().users.find((u) => u.id === id);
}

export function findUserByEmail(email: string): UserRecord | undefined {
  const needle = String(email || '').trim().toLowerCase();
  if (!needle) return undefined;
  return getDb().users.find((u) => u.email.toLowerCase() === needle);
}

export function findUserByUsername(username: string): UserRecord | undefined {
  const needle = String(username || '').trim().toLowerCase();
  if (!needle) return undefined;
  return getDb().users.find((u) => u.username.toLowerCase() === needle);
}

export function toPublicUser(user: UserRecord, includePrivate = false): PublicUser {
  const base: PublicUser = {
    id: user.id,
    username: user.username,
    role: user.role,
    status: user.status,
    emailVerified: user.emailVerified,
    avatarUrl: user.avatarUrl || DEFAULT_AVATAR,
    bannerUrl: user.bannerUrl || DEFAULT_BANNER,
    bio: user.bio || '',
    favourites: Array.isArray(user.favourites) ? user.favourites : [],
    createdAt: user.createdAt,
  };
  if (includePrivate) {
    base.email = user.email;
  }
  return base;
}
