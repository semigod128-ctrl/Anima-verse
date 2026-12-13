import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  fetchDailyFeed,
  fetchHomeCatalog,
  fetchMangaHub,
  fetchMediaDetail,
  fetchSuggestions,
  fetchWatchHub,
  getAniListMeta,
  searchAniListMedia,
} from './anilist.ts';
import {
  fetchMangaChapterPages,
  fetchMangaChapters,
  isAllowedMangaDexImageUrl,
} from './mangadex.ts';
import {
  generateSessionToken,
  generateShortCode,
  hashSecret,
  hashSessionToken,
  isSafeImageUrl,
  timingSafeComparePlain,
  verifySecret,
} from './security.ts';
import { computeUserStatistics } from './stats.ts';
import {
  DEFAULT_AVATAR,
  DEFAULT_BANNER,
  findUserByEmail,
  findUserById,
  findUserByUsername,
  getDb,
  pruneExpiredSessions,
  saveDb,
  toPublicUser,
} from './store.ts';
import type {
  CustomCatalogRecord,
  ListStatus,
  MediaDetail,
  MediaType,
  UserRecord,
} from './types.ts';

interface AuthRequest extends Request {
  authUser?: UserRecord;
  authTokenHash?: string;
}

const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token || null;
}

function attachOptionalAuth(req: AuthRequest, _res: Response, next: NextFunction): void {
  pruneExpiredSessions();
  const token = extractBearer(req);
  if (token) {
    const tokenHash = hashSessionToken(token);
    const db = getDb();
    const session = db.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > Date.now());
    if (session) {
      const user = findUserById(session.userId);
      if (user && user.status === 'active') {
        req.authUser = user;
        req.authTokenHash = tokenHash;
      }
    }
  }
  next();
}

function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Please sign in to perform this action.' });
    return;
  }
  next();
}

function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.authUser.role !== 'admin') {
    res.status(403).json({ error: 'Administrator access required.' });
    return;
  }
  next();
}

function createNotification(params: {
  userId: string;
  actorId: string | null;
  type: 'follow' | 'like' | 'comment' | 'review_like' | 'system';
  message: string;
  linkView?: string;
  linkId?: string;
}) {
  if (params.actorId && params.actorId === params.userId) return;
  const db = getDb();
  db.notifications.unshift({
    id: crypto.randomUUID(),
    userId: params.userId,
    actorId: params.actorId,
    type: params.type,
    message: params.message,
    linkView: params.linkView,
    linkId: params.linkId,
    read: false,
    createdAt: new Date().toISOString(),
  });
  if (db.notifications.length > 500) {
    db.notifications = db.notifications.slice(0, 500);
  }
}

function mapCustomToDetail(item: CustomCatalogRecord): MediaDetail {
  return {
    ...item,
    synonyms: [],
    meanScore: item.averageScore,
    source: 'ORIGINAL',
    countryOfOrigin: 'JP',
    startDate: item.releaseYear ? String(item.releaseYear) : null,
    endDate: null,
    synopsisParagraphs: item.description ? [item.description] : ['No synopsis provided yet.'],
    tags: item.genres.map((g, idx) => ({ id: idx + 1, name: g, rank: 80, isMediaSpoiler: false })),
    studioDetails: item.studios.map((s, idx) => ({ id: idx + 1, name: s, isMain: true })),
    characters: [],
    relations: [],
    recommendations: [],
    scoreDistribution: [],
    statusDistribution: [],
    trailer: null,
    streamingEpisodes: [],
    streamingLinks: [],
  };
}

export function createApiRouter(): express.Router {
  const router = express.Router();
  router.use(attachOptionalAuth);

  // =========================================================================
  // 1. ANILIST GRAPHQL BACKEND INTEGRATION
  // =========================================================================

  router.get('/anilist/meta', (_req, res) => {
    res.json(getAniListMeta());
  });

  const sendAniListError = (res: Response, label: string, fallbackMsg: string, error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    const isRateLimited = message.includes('429') || message.toLowerCase().includes('rate limit');
    if (isRateLimited) {
      console.warn(`${label}: upstream rate limit (429)`);
      res.setHeader('Retry-After', '5');
      res.status(429).json({
        error: 'AniList is briefly busy due to high traffic. Please retry in a few seconds.',
      });
      return;
    }
    console.error(`${label}:`, error);
    res.status(502).json({ error: fallbackMsg });
  };

  router.get('/anilist/home', async (_req, res) => {
    try {
      const payload = await fetchHomeCatalog();
      const customItems = getDb().customCatalog;
      res.json({
        ...payload,
        customCatalog: customItems,
      });
    } catch (error) {
      sendAniListError(
        res,
        'AniList home catalog error',
        'Unable to load live AniList data right now. Please try again in a moment.',
        error,
      );
    }
  });

  router.get('/anilist/daily-feed', async (_req, res) => {
    try {
      const payload = await fetchDailyFeed();
      res.json(payload);
    } catch (error) {
      sendAniListError(
        res,
        'AniList daily feed error',
        'Unable to load the daily updated feed right now. Please try again shortly.',
        error,
      );
    }
  });

  router.get('/anilist/watch', async (_req, res) => {
    try {
      const payload = await fetchWatchHub();
      res.json(payload);
    } catch (error) {
      sendAniListError(
        res,
        'AniList watch hub error',
        'Unable to load the free watch & streaming hub right now. Please try again shortly.',
        error,
      );
    }
  });

  router.get('/anilist/manga', async (_req, res) => {
    try {
      const payload = await fetchMangaHub();
      res.json(payload);
    } catch (error) {
      sendAniListError(
        res,
        'AniList manga hub error',
        'Unable to load the Manga hub right now. Please try again shortly.',
        error,
      );
    }
  });

  // =========================================================================
  // 1B. FREE MANGA READER (MANGADEX PUBLIC API + ALLOWLISTED IMAGE PROXY)
  // =========================================================================

  router.get('/manga/chapters', async (req, res) => {
    try {
      const title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
      const romaji = typeof req.query.romaji === 'string' ? req.query.romaji.trim() : undefined;
      const anilistIdRaw =
        typeof req.query.anilistId === 'string' ? Number(req.query.anilistId) : undefined;
      if (title.length < 1 || title.length > 200) {
        res.status(400).json({ error: 'A valid manga title is required.' });
        return;
      }
      const catalog = await fetchMangaChapters({
        title,
        romaji,
        anilistId:
          anilistIdRaw && Number.isInteger(anilistIdRaw) && anilistIdRaw > 0
            ? anilistIdRaw
            : undefined,
      });
      res.json(catalog);
    } catch (error) {
      console.error('Manga chapters lookup error:', error);
      res.status(502).json({
        error: 'Unable to fetch manga chapters right now. Please try again shortly.',
      });
    }
  });

  router.get('/manga/pages/:chapterId', async (req, res) => {
    try {
      const chapterId = String(req.params.chapterId || '').trim();
      const pages = await fetchMangaChapterPages(chapterId);
      res.json(pages);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to load chapter pages.';
      const status = msg.includes('Invalid chapter') ? 400 : 502;
      res.status(status).json({ error: msg });
    }
  });

  router.get('/manga/image', async (req, res) => {
    try {
      const src = typeof req.query.src === 'string' ? req.query.src : '';
      const validated = isAllowedMangaDexImageUrl(src);
      if (!validated) {
        res.status(400).json({ error: 'Invalid or disallowed image source.' });
        return;
      }
      const upstream = await fetch(validated.toString(), {
        redirect: 'error',
        headers: {
          'User-Agent': 'AnimeVerse-Reader/1.0',
          Accept: 'image/webp,image/apng,image/*,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(12_000),
      });
      if (!upstream.ok) {
        res.status(502).json({ error: 'Upstream page image unavailable.' });
        return;
      }
      const contentType = upstream.headers.get('content-type') || '';
      if (!contentType.toLowerCase().startsWith('image/')) {
        res.status(502).json({ error: 'Upstream resource is not an image.' });
        return;
      }
      const contentLength = Number(upstream.headers.get('content-length') || 0);
      if (contentLength > 15 * 1024 * 1024) {
        res.status(413).json({ error: 'Image exceeds maximum allowed size.' });
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.byteLength > 15 * 1024 * 1024) {
        res.status(413).json({ error: 'Image exceeds maximum allowed size.' });
        return;
      }
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(buf);
    } catch (error) {
      console.error('Manga image proxy error:', error);
      res.status(502).json({ error: 'Failed to retrieve manga page image.' });
    }
  });

  router.get('/anilist/suggest', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (q.length < 2) {
        res.json({ items: [] });
        return;
      }
      const liveItems = await fetchSuggestions(q);
      const lower = q.toLowerCase();
      const customMatches = getDb().customCatalog.filter((c) =>
        c.title.toLowerCase().includes(lower),
      );
      res.json({ items: [...customMatches.slice(0, 2), ...liveItems].slice(0, 8) });
    } catch (error) {
      console.error('AniList suggest error:', error);
      res.status(502).json({ error: 'Search suggestions temporarily unavailable.' });
    }
  });

  router.get('/anilist/search', async (req, res) => {
    try {
      const typeParam = typeof req.query.type === 'string' ? req.query.type.toUpperCase() : undefined;
      const type: MediaType | undefined =
        typeParam === 'ANIME' || typeParam === 'MANGA' ? typeParam : undefined;
      const yearRaw = typeof req.query.year === 'string' ? Number(req.query.year) : undefined;
      const minScoreRaw =
        typeof req.query.minScore === 'string' ? Number(req.query.minScore) : undefined;
      const pageRaw = typeof req.query.page === 'string' ? Number(req.query.page) : 1;
      const perPageRaw = typeof req.query.perPage === 'string' ? Number(req.query.perPage) : 20;

      const result = await searchAniListMedia({
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        type,
        genre: typeof req.query.genre === 'string' ? req.query.genre : undefined,
        year: yearRaw && Number.isFinite(yearRaw) ? yearRaw : undefined,
        minScore: minScoreRaw && Number.isFinite(minScoreRaw) ? minScoreRaw : undefined,
        format: typeof req.query.format === 'string' ? req.query.format : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        studio: typeof req.query.studio === 'string' ? req.query.studio : undefined,
        sort: typeof req.query.sort === 'string' ? req.query.sort : 'TRENDING_DESC',
        page: Number.isFinite(pageRaw) ? pageRaw : 1,
        perPage: Number.isFinite(perPageRaw) ? perPageRaw : 20,
      });

      // Merge matching admin custom catalog items on page 1
      if ((result.pageInfo.currentPage ?? 1) === 1) {
        const searchLower =
          typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
        const genreFilter = typeof req.query.genre === 'string' ? req.query.genre : '';
        const matchingCustom = getDb().customCatalog.filter((c) => {
          if (type && c.type !== type) return false;
          if (searchLower && !c.title.toLowerCase().includes(searchLower)) return false;
          if (genreFilter && !c.genres.includes(genreFilter)) return false;
          return true;
        });
        if (matchingCustom.length > 0) {
          result.items = [...matchingCustom, ...result.items];
        }
      }

      res.json(result);
    } catch (error) {
      console.error('AniList search error:', error);
      res.status(502).json({ error: 'Failed to query AniList catalog.' });
    }
  });

  router.get('/anilist/media/:id', async (req: AuthRequest, res) => {
    try {
      const mediaId = Number(req.params.id);
      if (!Number.isInteger(mediaId) || mediaId <= 0) {
        res.status(400).json({ error: 'Invalid media ID.' });
        return;
      }

      const db = getDb();
      const customEntry = db.customCatalog.find((c) => c.id === mediaId);
      const detail: MediaDetail = customEntry
        ? mapCustomToDetail(customEntry)
        : await fetchMediaDetail(mediaId);

      // Compute real AnimeVerse community rating & reviews for this media
      const localEntries = db.listEntries.filter((e) => e.mediaId === mediaId);
      const localRated = localEntries.filter((e) => e.score > 0);
      const localAverageScore =
        localRated.length > 0
          ? Number((localRated.reduce((acc, e) => acc + e.score, 0) / localRated.length).toFixed(1))
          : null;

      const mediaReviews = db.reviews
        .filter((r) => r.mediaId === mediaId && r.status === 'published')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((r) => {
          const author = findUserById(r.userId);
          return {
            ...r,
            author: author ? toPublicUser(author) : null,
          };
        });

      const viewerEntry = req.authUser
        ? db.listEntries.find((e) => e.userId === req.authUser!.id && e.mediaId === mediaId) ?? null
        : null;
      const isFavourite = req.authUser
        ? req.authUser.favourites.some((f) => f.mediaId === mediaId)
        : false;

      res.json({
        media: detail,
        community: {
          trackedCount: localEntries.length,
          ratedCount: localRated.length,
          averageScore: localAverageScore,
          reviews: mediaReviews,
        },
        viewerState: {
          listEntry: viewerEntry,
          isFavourite,
        },
      });
    } catch (error) {
      console.error('AniList detail error:', error);
      res.status(404).json({ error: 'Could not load title details from AniList.' });
    }
  });

  // =========================================================================
  // 2. AUTHENTICATION & ACCOUNT MANAGEMENT
  // =========================================================================

  const registerSchema = z.object({
    username: z
      .string()
      .trim()
      .min(3, 'Username must be at least 3 characters')
      .max(24, 'Username must be at most 24 characters')
      .regex(/^[a-zA-Z0-9_.-]+$/, 'Username may only include letters, numbers, underscores, dots, and hyphens'),
    email: z.string().trim().email('Please enter a valid email address').max(120),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  });

  router.post('/auth/register', async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid registration data.' });
      return;
    }

    const { username, email, password } = parsed.data;
    if (findUserByUsername(username)) {
      res.status(409).json({ error: 'That username is already taken.' });
      return;
    }
    if (findUserByEmail(email)) {
      res.status(409).json({ error: 'An account with that email already exists.' });
      return;
    }

    const { hash, salt } = hashSecret(password);
    const verificationCode = generateShortCode();
    const user: UserRecord = {
      id: crypto.randomUUID(),
      username,
      email: email.toLowerCase(),
      passwordHash: hash,
      passwordSalt: salt,
      role: 'user',
      status: 'active',
      emailVerified: false,
      verificationCode,
      resetToken: null,
      resetTokenExpiresAt: null,
      avatarUrl: DEFAULT_AVATAR,
      bannerUrl: DEFAULT_BANNER,
      bio: '',
      favourites: [],
      createdAt: new Date().toISOString(),
    };

    const token = generateSessionToken();
    const db = getDb();
    db.users.push(user);
    db.sessions.push({
      tokenHash: hashSessionToken(token),
      userId: user.id,
      createdAt: new Date().toISOString(),
      expiresAt: Date.now() + SESSION_TTL_MS,
    });

    createNotification({
      userId: user.id,
      actorId: null,
      type: 'system',
      message: 'Welcome to AnimeVerse! Verify your email in Settings and start tracking your favourite series.',
    });

    await saveDb();
    res.status(201).json({
      token,
      user: toPublicUser(user, true),
      verificationPreviewCode: verificationCode,
    });
  });

  const loginSchema = z.object({
    identifier: z.string().trim().min(1, 'Enter your username or email'),
    password: z.string().min(1, 'Enter your password'),
  });

  router.post('/auth/login', async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid credentials.' });
      return;
    }

    const { identifier, password } = parsed.data;
    const user = identifier.includes('@')
      ? findUserByEmail(identifier)
      : findUserByUsername(identifier);

    if (!user || !verifySecret(password, user.passwordSalt, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid username/email or password.' });
      return;
    }

    if (user.status === 'suspended') {
      res.status(403).json({ error: 'This account has been suspended by a moderator.' });
      return;
    }

    const token = generateSessionToken();
    const db = getDb();
    db.sessions.push({
      tokenHash: hashSessionToken(token),
      userId: user.id,
      createdAt: new Date().toISOString(),
      expiresAt: Date.now() + SESSION_TTL_MS,
    });
    await saveDb();

    res.json({
      token,
      user: toPublicUser(user, true),
    });
  });

  router.post('/auth/logout', requireAuth, async (req: AuthRequest, res) => {
    const db = getDb();
    db.sessions = db.sessions.filter((s) => s.tokenHash !== req.authTokenHash);
    await saveDb();
    res.json({ ok: true });
  });

  router.get('/auth/me', (req: AuthRequest, res) => {
    const db = getDb();
    const envPasscodeSet = Boolean(process.env.ADMIN_PASSCODE?.trim());
    if (!req.authUser) {
      res.json({
        user: null,
        unreadNotifications: 0,
        adminClaimed: db.adminConfig.claimed || envPasscodeSet,
      });
      return;
    }
    const unreadNotifications = db.notifications.filter(
      (n) => n.userId === req.authUser!.id && !n.read,
    ).length;
    res.json({
      user: toPublicUser(req.authUser, true),
      unreadNotifications,
      adminClaimed: db.adminConfig.claimed || envPasscodeSet,
    });
  });

  router.post('/auth/verify-email', requireAuth, async (req: AuthRequest, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const user = req.authUser!;
    if (user.emailVerified) {
      res.json({ user: toPublicUser(user, true) });
      return;
    }
    if (!user.verificationCode || !timingSafeComparePlain(code, user.verificationCode)) {
      res.status(400).json({ error: 'Verification code is invalid.' });
      return;
    }
    user.emailVerified = true;
    user.verificationCode = null;
    await saveDb();
    res.json({ user: toPublicUser(user, true) });
  });

  router.post('/auth/resend-verification', requireAuth, async (req: AuthRequest, res) => {
    const user = req.authUser!;
    if (user.emailVerified) {
      res.json({ alreadyVerified: true });
      return;
    }
    const code = generateShortCode();
    user.verificationCode = code;
    await saveDb();
    res.json({ ok: true, verificationPreviewCode: code });
  });

  router.post('/auth/forgot-password', async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    if (!email) {
      res.status(400).json({ error: 'Please provide your account email.' });
      return;
    }
    const user = findUserByEmail(email);
    if (!user) {
      // Avoid enumerating accounts while still giving clean feedback
      res.json({
        ok: true,
        message: 'If an account matches that email, a password reset code has been generated.',
      });
      return;
    }
    const resetCode = generateShortCode();
    user.resetToken = hashSessionToken(resetCode);
    user.resetTokenExpiresAt = Date.now() + 15 * 60 * 1000;
    await saveDb();
    res.json({
      ok: true,
      message: 'Password reset code generated. Enter it below within 15 minutes.',
      resetPreviewCode: resetCode,
    });
  });

  router.post('/auth/reset-password', async (req, res) => {
    const schema = z.object({
      email: z.string().trim().email(),
      code: z.string().trim().min(4).max(16),
      newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid reset request.' });
      return;
    }

    const user = findUserByEmail(parsed.data.email);
    if (
      !user ||
      !user.resetToken ||
      !user.resetTokenExpiresAt ||
      user.resetTokenExpiresAt < Date.now() ||
      !timingSafeComparePlain(hashSessionToken(parsed.data.code), user.resetToken)
    ) {
      res.status(400).json({ error: 'Invalid or expired reset code.' });
      return;
    }

    const { hash, salt } = hashSecret(parsed.data.newPassword);
    user.passwordHash = hash;
    user.passwordSalt = salt;
    user.resetToken = null;
    user.resetTokenExpiresAt = null;

    // Invalidate existing sessions for this user
    const db = getDb();
    db.sessions = db.sessions.filter((s) => s.userId !== user.id);
    await saveDb();

    res.json({ ok: true, message: 'Password updated. You can now sign in with your new password.' });
  });

  router.patch('/auth/settings', requireAuth, async (req: AuthRequest, res) => {
    const schema = z.object({
      username: z
        .string()
        .trim()
        .min(3)
        .max(24)
        .regex(/^[a-zA-Z0-9_.-]+$/)
        .optional(),
      bio: z.string().max(400).optional(),
      avatarUrl: z.string().max(500).optional(),
      bannerUrl: z.string().max(500).optional(),
      currentPassword: z.string().optional(),
      newPassword: z.string().min(8).max(128).optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid settings update.' });
      return;
    }

    const user = req.authUser!;
    const data = parsed.data;

    if (data.username && data.username.toLowerCase() !== user.username.toLowerCase()) {
      if (findUserByUsername(data.username)) {
        res.status(409).json({ error: 'That username is already in use.' });
        return;
      }
      user.username = data.username;
    }

    if (typeof data.bio === 'string') {
      user.bio = data.bio.trim();
    }

    if (typeof data.avatarUrl === 'string') {
      if (!isSafeImageUrl(data.avatarUrl)) {
        res.status(400).json({ error: 'Avatar URL must be a valid https:// image link.' });
        return;
      }
      user.avatarUrl = data.avatarUrl.trim() || DEFAULT_AVATAR;
    }

    if (typeof data.bannerUrl === 'string') {
      if (!isSafeImageUrl(data.bannerUrl)) {
        res.status(400).json({ error: 'Banner URL must be a valid https:// image link.' });
        return;
      }
      user.bannerUrl = data.bannerUrl.trim() || DEFAULT_BANNER;
    }

    if (data.newPassword) {
      if (!data.currentPassword || !verifySecret(data.currentPassword, user.passwordSalt, user.passwordHash)) {
        res.status(400).json({ error: 'Current password is incorrect.' });
        return;
      }
      const { hash, salt } = hashSecret(data.newPassword);
      user.passwordHash = hash;
      user.passwordSalt = salt;
    }

    await saveDb();
    res.json({ user: toPublicUser(user, true) });
  });

  router.delete('/auth/account', requireAuth, async (req: AuthRequest, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const user = req.authUser!;
    if (!verifySecret(password, user.passwordSalt, user.passwordHash)) {
      res.status(400).json({ error: 'Password confirmation did not match.' });
      return;
    }

    const db = getDb();
    const uid = user.id;
    db.users = db.users.filter((u) => u.id !== uid);
    db.sessions = db.sessions.filter((s) => s.userId !== uid);
    db.listEntries = db.listEntries.filter((e) => e.userId !== uid);
    db.collections = db.collections.filter((c) => c.userId !== uid);
    db.reviews = db.reviews.filter((r) => r.userId !== uid);
    db.activities = db.activities.filter((a) => a.userId !== uid);
    db.comments = db.comments.filter((c) => c.userId !== uid);
    db.follows = db.follows.filter((f) => f.followerId !== uid && f.followingId !== uid);
    db.notifications = db.notifications.filter((n) => n.userId !== uid && n.actorId !== uid);
    await saveDb();

    res.json({ ok: true });
  });

  // =========================================================================
  // 3. PERSONAL ANIME & MANGA TRACKER + FAVOURITES + COLLECTIONS
  // =========================================================================

  router.get('/lists', requireAuth, (req: AuthRequest, res) => {
    const db = getDb();
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
    const mediaTypeFilter = typeof req.query.mediaType === 'string' ? req.query.mediaType.toUpperCase() : 'ALL';
    const sortBy = typeof req.query.sort === 'string' ? req.query.sort : 'updated';

    let items = db.listEntries.filter((e) => e.userId === req.authUser!.id);
    if (statusFilter !== 'all') {
      items = items.filter((e) => e.status === statusFilter);
    }
    if (mediaTypeFilter === 'ANIME' || mediaTypeFilter === 'MANGA') {
      items = items.filter((e) => e.mediaType === mediaTypeFilter);
    }

    items = [...items].sort((a, b) => {
      if (sortBy === 'score') return b.score - a.score || b.updatedAt.localeCompare(a.updatedAt);
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      if (sortBy === 'progress') return b.progress - a.progress;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

    res.json({ entries: items });
  });

  const upsertListSchema = z.object({
    mediaType: z.enum(['ANIME', 'MANGA']),
    title: z.string().trim().min(1).max(200),
    coverImage: z.string().max(600).default(''),
    genres: z.array(z.string().max(50)).max(20).default([]),
    studios: z.array(z.string().max(80)).max(10).default([]),
    format: z.string().nullable().optional(),
    totalEpisodes: z.number().int().nonnegative().nullable().optional(),
    duration: z.number().int().nonnegative().nullable().optional(),
    averageScore: z.number().nullable().optional(),
    releaseYear: z.number().int().nullable().optional(),
    status: z.enum(['watching', 'completed', 'planning', 'on_hold', 'dropped', 'rewatching']),
    progress: z.number().int().min(0).max(50000).default(0),
    score: z.number().min(0).max(10).default(0),
    notes: z.string().max(1000).default(''),
    rewatchCount: z.number().int().min(0).max(100).default(0),
    shareActivity: z.boolean().optional(),
  });

  router.put('/lists/:mediaId', requireAuth, async (req: AuthRequest, res) => {
    const mediaId = Number(req.params.mediaId);
    if (!Number.isInteger(mediaId) || mediaId <= 0) {
      res.status(400).json({ error: 'Invalid media ID.' });
      return;
    }

    const parsed = upsertListSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid list entry.' });
      return;
    }

    const data = parsed.data;
    if (data.coverImage && !isSafeImageUrl(data.coverImage)) {
      res.status(400).json({ error: 'Invalid cover image URL.' });
      return;
    }

    const db = getDb();
    const userId = req.authUser!.id;
    const now = new Date().toISOString();
    let effectiveProgress = data.progress;
    if (data.status === 'completed' && data.totalEpisodes && effectiveProgress < data.totalEpisodes) {
      effectiveProgress = data.totalEpisodes;
    }

    const existing = db.listEntries.find((e) => e.userId === userId && e.mediaId === mediaId);
    let savedEntry;
    if (existing) {
      existing.title = data.title;
      existing.mediaType = data.mediaType;
      existing.coverImage = data.coverImage || existing.coverImage;
      existing.genres = data.genres.length ? data.genres : existing.genres;
      existing.studios = data.studios.length ? data.studios : existing.studios;
      existing.format = data.format ?? existing.format;
      existing.totalEpisodes = data.totalEpisodes ?? existing.totalEpisodes;
      existing.duration = data.duration ?? existing.duration;
      existing.averageScore = data.averageScore ?? existing.averageScore;
      existing.releaseYear = data.releaseYear ?? existing.releaseYear;
      existing.status = data.status as ListStatus;
      existing.progress = effectiveProgress;
      existing.score = data.score;
      existing.notes = data.notes.trim();
      existing.rewatchCount = data.rewatchCount;
      existing.updatedAt = now;
      savedEntry = existing;
    } else {
      savedEntry = {
        id: crypto.randomUUID(),
        userId,
        mediaId,
        mediaType: data.mediaType,
        title: data.title,
        coverImage: data.coverImage,
        genres: data.genres,
        studios: data.studios,
        format: data.format ?? null,
        totalEpisodes: data.totalEpisodes ?? null,
        duration: data.duration ?? null,
        averageScore: data.averageScore ?? null,
        releaseYear: data.releaseYear ?? null,
        status: data.status as ListStatus,
        progress: effectiveProgress,
        score: data.score,
        notes: data.notes.trim(),
        rewatchCount: data.rewatchCount,
        updatedAt: now,
      };
      db.listEntries.push(savedEntry);
    }

    if (data.shareActivity !== false) {
      const unit = data.mediaType === 'MANGA' ? 'ch.' : 'ep.';
      const statusVerb: Record<ListStatus, string> = {
        watching: `is watching ${data.title} (${unit} ${effectiveProgress})`,
        completed: `completed ${data.title}${data.score > 0 ? ` — rated ${data.score}/10` : ''}`,
        planning: `added ${data.title} to Planning`,
        on_hold: `placed ${data.title} on hold at ${unit} ${effectiveProgress}`,
        dropped: `dropped ${data.title} at ${unit} ${effectiveProgress}`,
        rewatching: `is rewatching ${data.title} (${unit} ${effectiveProgress})`,
      };
      db.activities.unshift({
        id: crypto.randomUUID(),
        userId,
        kind: 'list_update',
        title: statusVerb[data.status as ListStatus],
        body: data.notes.trim(),
        mediaRef: {
          mediaId,
          mediaType: data.mediaType,
          title: data.title,
          coverImage: data.coverImage,
        },
        hasSpoilers: false,
        likes: [],
        status: 'visible',
        createdAt: now,
      });
    }

    await saveDb();
    res.json({ entry: savedEntry });
  });

  router.delete('/lists/:mediaId', requireAuth, async (req: AuthRequest, res) => {
    const mediaId = Number(req.params.mediaId);
    const db = getDb();
    db.listEntries = db.listEntries.filter(
      (e) => !(e.userId === req.authUser!.id && e.mediaId === mediaId),
    );
    await saveDb();
    res.json({ ok: true });
  });

  router.post('/favorites/toggle', requireAuth, async (req: AuthRequest, res) => {
    const schema = z.object({
      mediaId: z.number().int().positive(),
      mediaType: z.enum(['ANIME', 'MANGA']),
      title: z.string().trim().min(1).max(200),
      coverImage: z.string().max(600).default(''),
      releaseYear: z.number().int().nullable().optional(),
      averageScore: z.number().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid favourite payload.' });
      return;
    }

    const user = req.authUser!;
    const idx = user.favourites.findIndex((f) => f.mediaId === parsed.data.mediaId);
    let isFavourite: boolean;
    if (idx >= 0) {
      user.favourites.splice(idx, 1);
      isFavourite = false;
    } else {
      user.favourites.unshift({
        mediaId: parsed.data.mediaId,
        mediaType: parsed.data.mediaType,
        title: parsed.data.title,
        coverImage: parsed.data.coverImage,
        releaseYear: parsed.data.releaseYear ?? null,
        averageScore: parsed.data.averageScore ?? null,
      });
      isFavourite = true;
    }
    await saveDb();
    res.json({ isFavourite, favourites: user.favourites });
  });

  // Custom collections
  router.get('/collections', requireAuth, (req: AuthRequest, res) => {
    const collections = getDb()
      .collections.filter((c) => c.userId === req.authUser!.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ collections });
  });

  router.post('/collections', requireAuth, async (req: AuthRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(2, 'Collection name must be at least 2 characters').max(80),
      description: z.string().trim().max(300).default(''),
      isPublic: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid collection.' });
      return;
    }

    const created = {
      id: crypto.randomUUID(),
      userId: req.authUser!.id,
      name: parsed.data.name,
      description: parsed.data.description,
      isPublic: parsed.data.isPublic,
      items: [],
      createdAt: new Date().toISOString(),
    };
    getDb().collections.push(created);
    await saveDb();
    res.status(201).json({ collection: created });
  });

  router.post('/collections/:id/items', requireAuth, async (req: AuthRequest, res) => {
    const col = getDb().collections.find(
      (c) => c.id === req.params.id && c.userId === req.authUser!.id,
    );
    if (!col) {
      res.status(404).json({ error: 'Collection not found.' });
      return;
    }
    const schema = z.object({
      mediaId: z.number().int().positive(),
      mediaType: z.enum(['ANIME', 'MANGA']),
      title: z.string().trim().min(1).max(200),
      coverImage: z.string().max(600).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid collection item.' });
      return;
    }
    if (!col.items.some((i) => i.mediaId === parsed.data.mediaId)) {
      col.items.unshift({
        ...parsed.data,
        addedAt: new Date().toISOString(),
      });
      await saveDb();
    }
    res.json({ collection: col });
  });

  router.delete('/collections/:id/items/:mediaId', requireAuth, async (req: AuthRequest, res) => {
    const col = getDb().collections.find(
      (c) => c.id === req.params.id && c.userId === req.authUser!.id,
    );
    if (!col) {
      res.status(404).json({ error: 'Collection not found.' });
      return;
    }
    const mediaId = Number(req.params.mediaId);
    col.items = col.items.filter((i) => i.mediaId !== mediaId);
    await saveDb();
    res.json({ collection: col });
  });

  router.delete('/collections/:id', requireAuth, async (req: AuthRequest, res) => {
    const db = getDb();
    const before = db.collections.length;
    db.collections = db.collections.filter(
      (c) => !(c.id === req.params.id && c.userId === req.authUser!.id),
    );
    if (db.collections.length === before) {
      res.status(404).json({ error: 'Collection not found.' });
      return;
    }
    await saveDb();
    res.json({ ok: true });
  });

  // =========================================================================
  // 4. STATISTICS DASHBOARD
  // =========================================================================

  router.get('/stats', requireAuth, (req: AuthRequest, res) => {
    const entries = getDb().listEntries.filter((e) => e.userId === req.authUser!.id);
    res.json({ stats: computeUserStatistics(entries) });
  });

  // =========================================================================
  // 5. USER PROFILES & FOLLOW GRAPH
  // =========================================================================

  router.get('/users', (req: AuthRequest, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const db = getDb();
    const viewerFollowing = new Set(
      req.authUser
        ? db.follows.filter((f) => f.followerId === req.authUser!.id).map((f) => f.followingId)
        : [],
    );

    const users = db.users
      .filter((u) => u.status === 'active')
      .filter((u) => !q || u.username.toLowerCase().includes(q) || u.bio.toLowerCase().includes(q))
      .slice(0, 40)
      .map((u) => {
        const trackedCount = db.listEntries.filter((e) => e.userId === u.id).length;
        const followersCount = db.follows.filter((f) => f.followingId === u.id).length;
        return {
          ...toPublicUser(u),
          trackedCount,
          followersCount,
          isFollowing: viewerFollowing.has(u.id),
        };
      });

    res.json({ users });
  });

  router.get('/users/:username', (req: AuthRequest, res) => {
    const target = findUserByUsername(req.params.username);
    if (!target || target.status === 'suspended') {
      res.status(404).json({ error: 'User profile not found.' });
      return;
    }

    const db = getDb();
    const entries = db.listEntries
      .filter((e) => e.userId === target.id)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const stats = computeUserStatistics(entries);
    const publicCollections = db.collections.filter(
      (c) => c.userId === target.id && (c.isPublic || req.authUser?.id === target.id),
    );
    const followerIds = db.follows.filter((f) => f.followingId === target.id).map((f) => f.followerId);
    const followingIds = db.follows.filter((f) => f.followerId === target.id).map((f) => f.followingId);
    const followers = followerIds
      .map((id) => findUserById(id))
      .filter((u): u is UserRecord => Boolean(u && u.status === 'active'))
      .map((u) => toPublicUser(u));
    const following = followingIds
      .map((id) => findUserById(id))
      .filter((u): u is UserRecord => Boolean(u && u.status === 'active'))
      .map((u) => toPublicUser(u));
    const userReviews = db.reviews
      .filter((r) => r.userId === target.id && r.status === 'published')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    res.json({
      profile: toPublicUser(target, req.authUser?.id === target.id),
      stats,
      entries,
      collections: publicCollections,
      followers,
      following,
      reviews: userReviews,
      isFollowing: req.authUser ? followerIds.includes(req.authUser.id) : false,
    });
  });

  router.post('/users/:userId/follow', requireAuth, async (req: AuthRequest, res) => {
    const target = findUserById(req.params.userId);
    if (!target || target.status !== 'active') {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (target.id === req.authUser!.id) {
      res.status(400).json({ error: 'You cannot follow yourself.' });
      return;
    }

    const db = getDb();
    const existingIdx = db.follows.findIndex(
      (f) => f.followerId === req.authUser!.id && f.followingId === target.id,
    );
    let isFollowing: boolean;
    if (existingIdx >= 0) {
      db.follows.splice(existingIdx, 1);
      isFollowing = false;
    } else {
      db.follows.push({
        id: crypto.randomUUID(),
        followerId: req.authUser!.id,
        followingId: target.id,
        createdAt: new Date().toISOString(),
      });
      isFollowing = true;
      createNotification({
        userId: target.id,
        actorId: req.authUser!.id,
        type: 'follow',
        message: `${req.authUser!.username} started following you.`,
        linkView: 'profile',
        linkId: req.authUser!.username,
      });
    }
    await saveDb();
    res.json({ isFollowing });
  });

  // =========================================================================
  // 6. REVIEWS, SOCIAL FEED, COMMENTS, NOTIFICATIONS & REPORTS
  // =========================================================================

  router.post('/reviews', requireAuth, async (req: AuthRequest, res) => {
    const schema = z.object({
      mediaId: z.number().int().positive(),
      mediaType: z.enum(['ANIME', 'MANGA']),
      mediaTitle: z.string().trim().min(1).max(200),
      mediaCover: z.string().max(600).default(''),
      rating: z.number().min(1).max(10),
      summary: z.string().trim().min(4, 'Add a short headline summary').max(140),
      body: z.string().trim().min(20, 'Review body must be at least 20 characters').max(4000),
      hasSpoilers: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid review.' });
      return;
    }

    const db = getDb();
    const now = new Date().toISOString();
    const review = {
      id: crypto.randomUUID(),
      userId: req.authUser!.id,
      ...parsed.data,
      likes: [],
      status: 'published' as const,
      createdAt: now,
      updatedAt: now,
    };
    db.reviews.unshift(review);
    await saveDb();
    res.status(201).json({
      review: {
        ...review,
        author: toPublicUser(req.authUser!),
      },
    });
  });

  router.post('/reviews/:id/like', requireAuth, async (req: AuthRequest, res) => {
    const review = getDb().reviews.find((r) => r.id === req.params.id);
    if (!review) {
      res.status(404).json({ error: 'Review not found.' });
      return;
    }
    const uid = req.authUser!.id;
    const idx = review.likes.indexOf(uid);
    if (idx >= 0) {
      review.likes.splice(idx, 1);
    } else {
      review.likes.push(uid);
      createNotification({
        userId: review.userId,
        actorId: uid,
        type: 'review_like',
        message: `${req.authUser!.username} liked your review of ${review.mediaTitle}.`,
        linkView: 'detail',
        linkId: String(review.mediaId),
      });
    }
    await saveDb();
    res.json({ likes: review.likes });
  });

  router.delete('/reviews/:id', requireAuth, async (req: AuthRequest, res) => {
    const db = getDb();
    const review = db.reviews.find((r) => r.id === req.params.id);
    if (!review) {
      res.status(404).json({ error: 'Review not found.' });
      return;
    }
    if (review.userId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'Not allowed to delete this review.' });
      return;
    }
    db.reviews = db.reviews.filter((r) => r.id !== review.id);
    await saveDb();
    res.json({ ok: true });
  });

  router.get('/feed', (req: AuthRequest, res) => {
    const scope = typeof req.query.scope === 'string' ? req.query.scope : 'all';
    const db = getDb();
    const followingSet = new Set(
      req.authUser
        ? [
            req.authUser.id,
            ...db.follows
              .filter((f) => f.followerId === req.authUser!.id)
              .map((f) => f.followingId),
          ]
        : [],
    );

    let items = db.activities.filter((a) => a.status === 'visible');
    if (scope === 'following' && req.authUser) {
      items = items.filter((a) => followingSet.has(a.userId));
    } else if (scope === 'discussions') {
      items = items.filter((a) => a.kind === 'discussion');
    } else if (scope === 'recommendations') {
      items = items.filter((a) => a.kind === 'recommendation');
    }

    const hydrated = items
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 60)
      .map((a) => {
        const author = findUserById(a.userId);
        const comments = db.comments
          .filter((c) => c.activityId === a.id)
          .sort((x, y) => x.createdAt.localeCompare(y.createdAt))
          .map((c) => {
            const cAuthor = findUserById(c.userId);
            return {
              ...c,
              author: cAuthor ? toPublicUser(cAuthor) : null,
            };
          });
        return {
          ...a,
          author: author ? toPublicUser(author) : null,
          comments,
        };
      });

    res.json({ activities: hydrated });
  });

  router.post('/feed', requireAuth, async (req: AuthRequest, res) => {
    const mediaRefSchema = z
      .object({
        mediaId: z.number().int().positive(),
        mediaType: z.enum(['ANIME', 'MANGA']),
        title: z.string().trim().min(1).max(200),
        coverImage: z.string().max(600).default(''),
      })
      .optional();

    const schema = z.object({
      kind: z.enum(['post', 'discussion', 'recommendation']),
      title: z.string().trim().max(160).default(''),
      body: z.string().trim().min(3, 'Please write a message before posting').max(2500),
      mediaRef: mediaRefSchema,
      recommendedMediaRef: mediaRefSchema,
      hasSpoilers: z.boolean().default(false),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid post.' });
      return;
    }

    if (parsed.data.kind === 'discussion' && parsed.data.title.length < 3) {
      res.status(400).json({ error: 'Discussions require a topic title.' });
      return;
    }

    const activity = {
      id: crypto.randomUUID(),
      userId: req.authUser!.id,
      kind: parsed.data.kind,
      title: parsed.data.title,
      body: parsed.data.body,
      mediaRef: parsed.data.mediaRef,
      recommendedMediaRef: parsed.data.recommendedMediaRef,
      hasSpoilers: parsed.data.hasSpoilers,
      likes: [],
      status: 'visible' as const,
      createdAt: new Date().toISOString(),
    };

    getDb().activities.unshift(activity);
    await saveDb();
    res.status(201).json({
      activity: {
        ...activity,
        author: toPublicUser(req.authUser!),
        comments: [],
      },
    });
  });

  router.post('/feed/:id/like', requireAuth, async (req: AuthRequest, res) => {
    const activity = getDb().activities.find((a) => a.id === req.params.id);
    if (!activity) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const uid = req.authUser!.id;
    const idx = activity.likes.indexOf(uid);
    if (idx >= 0) {
      activity.likes.splice(idx, 1);
    } else {
      activity.likes.push(uid);
      createNotification({
        userId: activity.userId,
        actorId: uid,
        type: 'like',
        message: `${req.authUser!.username} liked your ${activity.kind === 'discussion' ? 'discussion' : 'post'}.`,
        linkView: 'social',
        linkId: activity.id,
      });
    }
    await saveDb();
    res.json({ likes: activity.likes });
  });

  router.post('/feed/:id/comments', requireAuth, async (req: AuthRequest, res) => {
    const activity = getDb().activities.find((a) => a.id === req.params.id);
    if (!activity) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const schema = z.object({
      body: z.string().trim().min(1, 'Comment cannot be empty').max(1200),
      hasSpoilers: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid comment.' });
      return;
    }

    const comment = {
      id: crypto.randomUUID(),
      activityId: activity.id,
      userId: req.authUser!.id,
      body: parsed.data.body,
      hasSpoilers: parsed.data.hasSpoilers,
      createdAt: new Date().toISOString(),
    };
    getDb().comments.push(comment);
    createNotification({
      userId: activity.userId,
      actorId: req.authUser!.id,
      type: 'comment',
      message: `${req.authUser!.username} replied to your post.`,
      linkView: 'social',
      linkId: activity.id,
    });
    await saveDb();
    res.status(201).json({
      comment: {
        ...comment,
        author: toPublicUser(req.authUser!),
      },
    });
  });

  router.delete('/feed/:id', requireAuth, async (req: AuthRequest, res) => {
    const db = getDb();
    const activity = db.activities.find((a) => a.id === req.params.id);
    if (!activity) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    if (activity.userId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'Not authorized to delete this post.' });
      return;
    }
    db.activities = db.activities.filter((a) => a.id !== activity.id);
    db.comments = db.comments.filter((c) => c.activityId !== activity.id);
    await saveDb();
    res.json({ ok: true });
  });

  router.get('/notifications', requireAuth, (req: AuthRequest, res) => {
    const items = getDb()
      .notifications.filter((n) => n.userId === req.authUser!.id)
      .slice(0, 40);
    res.json({ notifications: items });
  });

  router.post('/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
    for (const n of getDb().notifications) {
      if (n.userId === req.authUser!.id) n.read = true;
    }
    await saveDb();
    res.json({ ok: true });
  });

  router.post('/reports', requireAuth, async (req: AuthRequest, res) => {
    const schema = z.object({
      targetType: z.enum(['review', 'activity', 'comment', 'user']),
      targetId: z.string().min(1).max(100),
      reason: z.string().trim().min(5, 'Please describe the reason for reporting').max(500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid report.' });
      return;
    }
    const report = {
      id: crypto.randomUUID(),
      reporterId: req.authUser!.id,
      targetType: parsed.data.targetType,
      targetId: parsed.data.targetId,
      reason: parsed.data.reason,
      status: 'open' as const,
      resolutionNote: '',
      createdAt: new Date().toISOString(),
    };
    getDb().reports.unshift(report);
    await saveDb();
    res.status(201).json({ report });
  });

  // =========================================================================
  // 7. ADMIN DASHBOARD (FIRST-RUN CLAIM + ROLE-PROTECTED ROUTES)
  // =========================================================================

  router.get('/admin/status', (req: AuthRequest, res) => {
    const db = getDb();
    const envPasscodeSet = Boolean(process.env.ADMIN_PASSCODE?.trim());
    res.json({
      claimed: db.adminConfig.claimed || envPasscodeSet,
      envConfigured: envPasscodeSet,
      isAdmin: req.authUser?.role === 'admin',
    });
  });

  router.post('/admin/claim', requireAuth, async (req: AuthRequest, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 8) {
      res.status(400).json({ error: 'Admin passcode must be at least 8 characters.' });
      return;
    }

    const db = getDb();
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();

    if (envPasscode) {
      if (!timingSafeComparePlain(passcode, envPasscode)) {
        res.status(403).json({ error: 'Invalid admin passcode.' });
        return;
      }
      req.authUser!.role = 'admin';
      await saveDb();
      res.json({ user: toPublicUser(req.authUser!, true) });
      return;
    }

    if (!db.adminConfig.claimed) {
      // First-run atomic bootstrap: hash user-chosen passcode and lock setup
      const { hash, salt } = hashSecret(passcode);
      db.adminConfig = {
        claimed: true,
        passcodeHash: hash,
        passcodeSalt: salt,
        claimedByUserId: req.authUser!.id,
      };
      req.authUser!.role = 'admin';
      await saveDb();
      res.json({ user: toPublicUser(req.authUser!, true), claimedNow: true });
      return;
    }

    // Already claimed: verify passcode
    if (
      !db.adminConfig.passcodeSalt ||
      !db.adminConfig.passcodeHash ||
      !verifySecret(passcode, db.adminConfig.passcodeSalt, db.adminConfig.passcodeHash)
    ) {
      res.status(403).json({ error: 'Invalid admin passcode.' });
      return;
    }

    req.authUser!.role = 'admin';
    await saveDb();
    res.json({ user: toPublicUser(req.authUser!, true) });
  });

  router.get('/admin/overview', requireAdmin, (_req, res) => {
    const db = getDb();
    const topTrackedMap = new Map<number, { mediaId: number; title: string; count: number; avgScore: number; sum: number; rated: number }>();
    for (const e of db.listEntries) {
      const cur = topTrackedMap.get(e.mediaId) ?? {
        mediaId: e.mediaId,
        title: e.title,
        count: 0,
        avgScore: 0,
        sum: 0,
        rated: 0,
      };
      cur.count += 1;
      if (e.score > 0) {
        cur.sum += e.score;
        cur.rated += 1;
      }
      topTrackedMap.set(e.mediaId, cur);
    }

    const topTracked = Array.from(topTrackedMap.values())
      .map((t) => ({
        mediaId: t.mediaId,
        title: t.title,
        count: t.count,
        avgScore: t.rated > 0 ? Number((t.sum / t.rated).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    res.json({
      metrics: {
        totalUsers: db.users.length,
        activeUsers: db.users.filter((u) => u.status === 'active').length,
        verifiedUsers: db.users.filter((u) => u.emailVerified).length,
        totalListEntries: db.listEntries.length,
        totalReviews: db.reviews.length,
        totalActivities: db.activities.length,
        totalComments: db.comments.length,
        openReports: db.reports.filter((r) => r.status === 'open').length,
        customCatalogCount: db.customCatalog.length,
      },
      topTracked,
      tableCounts: [
        { table: 'users', rows: db.users.length },
        { table: 'sessions', rows: db.sessions.length },
        { table: 'list_entries', rows: db.listEntries.length },
        { table: 'collections', rows: db.collections.length },
        { table: 'reviews', rows: db.reviews.length },
        { table: 'activities', rows: db.activities.length },
        { table: 'comments', rows: db.comments.length },
        { table: 'follows', rows: db.follows.length },
        { table: 'reports', rows: db.reports.length },
        { table: 'custom_catalog', rows: db.customCatalog.length },
      ],
    });
  });

  router.get('/admin/users', requireAdmin, (_req, res) => {
    const db = getDb();
    const users = db.users.map((u) => ({
      ...toPublicUser(u, true),
      listCount: db.listEntries.filter((e) => e.userId === u.id).length,
      reviewCount: db.reviews.filter((r) => r.userId === u.id).length,
    }));
    res.json({ users });
  });

  router.patch('/admin/users/:id', requireAdmin, async (req: AuthRequest, res) => {
    const target = findUserById(req.params.id);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const schema = z.object({
      role: z.enum(['user', 'admin']).optional(),
      status: z.enum(['active', 'suspended']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user update.' });
      return;
    }
    if (target.id === req.authUser!.id && parsed.data.status === 'suspended') {
      res.status(400).json({ error: 'You cannot suspend your own account.' });
      return;
    }
    if (parsed.data.role) target.role = parsed.data.role;
    if (parsed.data.status) {
      target.status = parsed.data.status;
      if (parsed.data.status === 'suspended') {
        const db = getDb();
        db.sessions = db.sessions.filter((s) => s.userId !== target.id);
      }
    }
    await saveDb();
    res.json({ user: toPublicUser(target, true) });
  });

  router.delete('/admin/users/:id', requireAdmin, async (req: AuthRequest, res) => {
    if (req.params.id === req.authUser!.id) {
      res.status(400).json({ error: 'Cannot delete your own admin account from the dashboard.' });
      return;
    }
    const db = getDb();
    const uid = req.params.id;
    db.users = db.users.filter((u) => u.id !== uid);
    db.sessions = db.sessions.filter((s) => s.userId !== uid);
    db.listEntries = db.listEntries.filter((e) => e.userId !== uid);
    db.reviews = db.reviews.filter((r) => r.userId !== uid);
    db.activities = db.activities.filter((a) => a.userId !== uid);
    await saveDb();
    res.json({ ok: true });
  });

  router.get('/admin/catalog', requireAdmin, (_req, res) => {
    res.json({ items: getDb().customCatalog });
  });

  router.post('/admin/catalog', requireAdmin, async (req: AuthRequest, res) => {
    const schema = z.object({
      title: z.string().trim().min(2).max(160),
      type: z.enum(['ANIME', 'MANGA']),
      format: z.string().trim().max(30).default('TV'),
      status: z.string().trim().max(30).default('RELEASING'),
      releaseYear: z.number().int().min(1950).max(2035),
      episodes: z.number().int().min(0).max(5000).nullable().optional(),
      chapters: z.number().int().min(0).max(5000).nullable().optional(),
      averageScore: z.number().min(0).max(100).nullable().optional(),
      genres: z.array(z.string().trim().min(1).max(40)).min(1).max(8),
      studios: z.array(z.string().trim().min(1).max(80)).max(5).default([]),
      coverImage: z.string().max(600).default(''),
      description: z.string().trim().min(10).max(1500),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid catalog item.' });
      return;
    }
    if (parsed.data.coverImage && !isSafeImageUrl(parsed.data.coverImage)) {
      res.status(400).json({ error: 'Cover image must be a valid https:// URL.' });
      return;
    }

    const db = getDb();
    // Custom IDs start at 90000000 to avoid colliding with AniList IDs
    const nextId =
      db.customCatalog.reduce((max, item) => Math.max(max, item.id), 90000000) + 1;

    const record: CustomCatalogRecord = {
      id: nextId,
      type: parsed.data.type,
      title: parsed.data.title,
      englishTitle: parsed.data.title,
      romajiTitle: parsed.data.title,
      nativeTitle: null,
      coverImage: parsed.data.coverImage,
      coverColor: '#E11D48',
      bannerImage: null,
      averageScore: parsed.data.averageScore ?? 82,
      popularity: 1,
      favourites: 0,
      releaseYear: parsed.data.releaseYear,
      season: null,
      episodes: parsed.data.type === 'ANIME' ? (parsed.data.episodes ?? 12) : null,
      chapters: parsed.data.type === 'MANGA' ? (parsed.data.chapters ?? 24) : null,
      volumes: null,
      duration: 24,
      format: parsed.data.format,
      status: parsed.data.status,
      genres: parsed.data.genres,
      studios: parsed.data.studios,
      description: parsed.data.description,
      isCustom: true,
      createdByUserId: req.authUser!.id,
      createdAt: new Date().toISOString(),
    };

    db.customCatalog.unshift(record);
    await saveDb();
    res.status(201).json({ item: record });
  });

  router.delete('/admin/catalog/:id', requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    db.customCatalog = db.customCatalog.filter((c) => c.id !== id);
    await saveDb();
    res.json({ ok: true });
  });

  router.get('/admin/moderation', requireAdmin, (_req, res) => {
    const db = getDb();
    const reviews = db.reviews.map((r) => ({
      ...r,
      authorUsername: findUserById(r.userId)?.username ?? 'Unknown',
    }));
    const activities = db.activities.slice(0, 80).map((a) => ({
      ...a,
      authorUsername: findUserById(a.userId)?.username ?? 'Unknown',
    }));
    const reports = db.reports.map((rep) => ({
      ...rep,
      reporterUsername: findUserById(rep.reporterId)?.username ?? 'Unknown',
    }));
    res.json({ reviews, activities, reports });
  });

  router.patch('/admin/reviews/:id', requireAdmin, async (req, res) => {
    const review = getDb().reviews.find((r) => r.id === req.params.id);
    if (!review) {
      res.status(404).json({ error: 'Review not found.' });
      return;
    }
    const status = req.body?.status;
    if (status === 'published' || status === 'hidden') {
      review.status = status;
      await saveDb();
      res.json({ review });
      return;
    }
    res.status(400).json({ error: 'Invalid status.' });
  });

  router.patch('/admin/activities/:id', requireAdmin, async (req, res) => {
    const activity = getDb().activities.find((a) => a.id === req.params.id);
    if (!activity) {
      res.status(404).json({ error: 'Activity not found.' });
      return;
    }
    const status = req.body?.status;
    if (status === 'visible' || status === 'hidden') {
      activity.status = status;
      await saveDb();
      res.json({ activity });
      return;
    }
    res.status(400).json({ error: 'Invalid status.' });
  });

  router.patch('/admin/reports/:id', requireAdmin, async (req, res) => {
    const report = getDb().reports.find((r) => r.id === req.params.id);
    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    const status = req.body?.status;
    const resolutionNote = typeof req.body?.resolutionNote === 'string' ? req.body.resolutionNote.trim().slice(0, 300) : '';
    if (status === 'open' || status === 'resolved' || status === 'dismissed') {
      report.status = status;
      report.resolutionNote = resolutionNote;
      await saveDb();
      res.json({ report });
      return;
    }
    res.status(400).json({ error: 'Invalid report status.' });
  });

  router.get('/admin/database/export', requireAdmin, (_req, res) => {
    const db = getDb();
    // Sanitize secrets before export
    const safeExport = {
      exportedAt: new Date().toISOString(),
      users: db.users.map((u) => toPublicUser(u, true)),
      listEntries: db.listEntries,
      collections: db.collections,
      reviews: db.reviews,
      activities: db.activities,
      comments: db.comments,
      follows: db.follows,
      reports: db.reports,
      customCatalog: db.customCatalog,
    };
    res.json(safeExport);
  });

  return router;
}
