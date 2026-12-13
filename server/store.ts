import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseState, PublicUser, UserRecord } from './types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'animeverse-db.json');

export const DEFAULT_AVATAR = '/src/assets/images/avatar_anime_reader_1796928880367.jpg';
export const DEFAULT_BANNER = '/src/assets/images/banner_manga_archive_1796928880710.jpg';
export const DEFAULT_HERO_BANNER = '/src/assets/images/hero_tokyo_dusk_1796928881314.jpg';

function createInitialState(): DatabaseState {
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

let state: DatabaseState | null = null;
let persistQueue: Promise<void> = Promise.resolve();

function ensureLoaded(): DatabaseState {
  if (state) return state;
  try {
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DatabaseState>;
      state = {
        ...createInitialState(),
        ...parsed,
        adminConfig: {
          ...createInitialState().adminConfig,
          ...(parsed.adminConfig ?? {}),
        },
      };
      return state;
    }
  } catch (err) {
    console.error('Failed to read existing database file, initializing fresh store:', err);
  }
  state = createInitialState();
  return state;
}

export function getDb(): DatabaseState {
  return ensureLoaded();
}

export function saveDb(): Promise<void> {
  const snapshot = JSON.stringify(ensureLoaded(), null, 2);
  persistQueue = persistQueue
    .then(async () => {
      await fs.promises.mkdir(DATA_DIR, { recursive: true });
      const tmpPath = `${DB_PATH}.${process.pid}.${Date.now()}.tmp`;
      await fs.promises.writeFile(tmpPath, snapshot, 'utf8');
      await fs.promises.rename(tmpPath, DB_PATH);
    })
    .catch((err) => {
      console.error('Failed to persist database:', err);
    });
  return persistQueue;
}

export function toPublicUser(user: UserRecord, includePrivate = false): PublicUser {
  const pub: PublicUser = {
    id: user.id,
    username: user.username,
    role: user.role,
    status: user.status,
    emailVerified: user.emailVerified,
    avatarUrl: user.avatarUrl || DEFAULT_AVATAR,
    bannerUrl: user.bannerUrl || DEFAULT_BANNER,
    bio: user.bio || '',
    favourites: user.favourites ?? [],
    createdAt: user.createdAt,
  };
  if (includePrivate) {
    pub.email = user.email;
  }
  return pub;
}

export function findUserById(userId: string): UserRecord | undefined {
  return getDb().users.find((u) => u.id === userId);
}

export function findUserByUsername(username: string): UserRecord | undefined {
  const lower = username.trim().toLowerCase();
  return getDb().users.find((u) => u.username.toLowerCase() === lower);
}

export function findUserByEmail(email: string): UserRecord | undefined {
  const lower = email.trim().toLowerCase();
  return getDb().users.find((u) => u.email.toLowerCase() === lower);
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
