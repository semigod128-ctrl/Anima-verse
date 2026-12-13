import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripHtmlToParagraphs } from './security.ts';
import type {
  MangaHubPayload,
  MediaDetail,
  MediaSummary,
  MediaTrailer,
  MediaType,
  StreamingEpisode,
  StreamingLink,
  WatchCardItem,
  WatchHubPayload,
  WatchPlatformSummary,
} from './types.ts';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
const DISK_CACHE_PATH = path.join(os.tmpdir(), 'animeverse-anilist-cache-v1.json');
const MAX_CACHE_ENTRIES = 350;
const STALE_WINDOW_MS = 24 * 60 * 60 * 1000; // 24h stale-on-error / SWR window

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  staleUntil: number;
}

const cache = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

// Global rate-limit & outbound request serialization state
let requestChain: Promise<void> = Promise.resolve();
let lastRequestAt = 0;
let rateLimitedUntil = 0;
let lastRateLimitRemaining = 30;
let diskSaveTimer: ReturnType<typeof setTimeout> | null = null;

function loadDiskCache(): void {
  try {
    if (!fs.existsSync(DISK_CACHE_PATH)) return;
    const raw = fs.readFileSync(DISK_CACHE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, CacheEntry<unknown>>;
    const now = Date.now();
    for (const [key, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry === 'object' &&
        'value' in entry &&
        typeof entry.staleUntil === 'number' &&
        entry.staleUntil > now
      ) {
        cache.set(key, entry);
      }
    }
  } catch {
    // Ignore corrupt or missing temp cache file
  }
}

function scheduleDiskCacheSave(): void {
  if (diskSaveTimer) return;
  diskSaveTimer = setTimeout(() => {
    diskSaveTimer = null;
    try {
      const now = Date.now();
      const serializable: Record<string, CacheEntry<unknown>> = {};
      let count = 0;
      for (const [key, entry] of cache.entries()) {
        if (entry.staleUntil <= now) continue;
        // Persist catalog, daily feed, watch hub, manga hub, and media detail caches
        if (
          key.startsWith('home:') ||
          key.startsWith('daily:') ||
          key.startsWith('watch:') ||
          key.startsWith('manga:') ||
          key.startsWith('detail:')
        ) {
          serializable[key] = entry;
          count += 1;
          if (count >= 80) break;
        }
      }
      const tmpPath = `${DISK_CACHE_PATH}.${process.pid}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(serializable), 'utf8');
      fs.renameSync(tmpPath, DISK_CACHE_PATH);
    } catch {
      // Non-fatal if temp storage is unavailable
    }
  }, 1500);
}

loadDiskCache();

const ANILIST_GENRES = [
  'Action',
  'Adventure',
  'Comedy',
  'Drama',
  'Ecchi',
  'Fantasy',
  'Horror',
  'Mahou Shoujo',
  'Mecha',
  'Music',
  'Mystery',
  'Psychological',
  'Romance',
  'Sci-Fi',
  'Slice of Life',
  'Sports',
  'Supernatural',
  'Thriller',
];

const POPULAR_STUDIOS = [
  'MAPPA',
  'ufotable',
  'Kyoto Animation',
  'MADHOUSE',
  'Wit Studio',
  'Bones',
  'A-1 Pictures',
  'CloverWorks',
  'Production I.G',
  'Studio Ghibli',
  'Sunrise',
  'Toei Animation',
  'Shaft',
  'TRIGGER',
  'Science SARU',
  'Studio Pierrot',
  'White Fox',
  'CoMix Wave Films',
];

function getFreshCached<T>(key: string): T | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() <= hit.expiresAt) {
    return hit.value as T;
  }
  return null;
}

function getStaleCached<T>(key: string): T | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() <= hit.staleUntil) {
    return hit.value as T;
  }
  cache.delete(key);
  return null;
}

function getAnyCachedByPrefix<T>(prefix: string): T | null {
  const now = Date.now();
  let newest: CacheEntry<unknown> | null = null;
  for (const [key, entry] of cache.entries()) {
    if (!key.startsWith(prefix)) continue;
    if (entry.staleUntil <= now) continue;
    if (!newest || entry.expiresAt > newest.expiresAt) {
      newest = entry;
    }
  }
  return newest ? (newest.value as T) : null;
}

function setCached<T>(
  key: string,
  value: T,
  ttlMs: number,
  staleWindowMs = STALE_WINDOW_MS,
): void {
  if (cache.size >= MAX_CACHE_ENTRIES && !cache.has(key)) {
    const firstKey = cache.keys().next().value;
    if (firstKey) cache.delete(firstKey);
  }
  const now = Date.now();
  cache.set(key, {
    value,
    expiresAt: now + ttlMs,
    staleUntil: now + Math.max(ttlMs, staleWindowMs),
  });
  if (
    key.startsWith('home:') ||
    key.startsWith('daily:') ||
    key.startsWith('watch:') ||
    key.startsWith('manga:') ||
    key.startsWith('detail:')
  ) {
    scheduleDiskCacheSave();
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function scheduleAniListFetch<T>(fn: () => Promise<T>): Promise<T> {
  const next = requestChain.then(async () => {
    const now = Date.now();
    // Respect active rate-limit backoff window (capped so callers don't hang forever)
    if (rateLimitedUntil > now) {
      const cooldownWait = Math.min(rateLimitedUntil - now, 6500);
      if (cooldownWait > 0) await sleep(cooldownWait);
    }

    // Adaptive spacing based on remaining quota to prevent burst 429s
    const minSpacingMs =
      lastRateLimitRemaining <= 3 ? 1600 : lastRateLimitRemaining <= 8 ? 700 : 280;
    const elapsed = Date.now() - lastRequestAt;
    if (elapsed < minSpacingMs) {
      await sleep(minSpacingMs - elapsed);
    }

    lastRequestAt = Date.now();
    return fn();
  });

  // Keep queue healthy even when a request fails
  requestChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function executeAniListFetch<T>(
  query: string,
  variables: Record<string, unknown>,
  cacheKey: string,
  ttlMs: number,
): Promise<T> {
  let attempt = 0;
  let lastError: Error | null = null;
  const maxAttempts = 3;

  while (attempt < maxAttempts) {
    attempt += 1;
    try {
      const result = await scheduleAniListFetch(async () => {
        const response = await fetch(ANILIST_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ query, variables }),
          signal: AbortSignal.timeout(12000),
        });

        const remainingHeader = response.headers.get('X-RateLimit-Remaining');
        if (remainingHeader !== null) {
          const parsedRem = Number(remainingHeader);
          if (Number.isFinite(parsedRem)) {
            lastRateLimitRemaining = parsedRem;
          }
        }

        if (response.status === 429) {
          const retryAfterSec = Number(response.headers.get('Retry-After') || '0');
          const resetEpoch = Number(response.headers.get('X-RateLimit-Reset') || '0');
          const resetWaitMs =
            resetEpoch > 0 ? Math.max(0, resetEpoch * 1000 - Date.now()) : 0;
          const retryWaitMs =
            retryAfterSec > 0
              ? retryAfterSec * 1000
              : resetWaitMs > 0
                ? resetWaitMs
                : 2000 * attempt;
          const boundedCooldown = Math.min(Math.max(retryWaitMs, 1500), 15000);
          rateLimitedUntil = Math.max(rateLimitedUntil, Date.now() + boundedCooldown);
          lastRateLimitRemaining = 0;
          return { retry: true as const, waitMs: Math.min(boundedCooldown, 4500), status: 429 };
        }

        if (!response.ok) {
          const text = await response.text().catch(() => '');
          throw new Error(
            `AniList API returned HTTP ${response.status}${text ? `: ${text.slice(0, 140)}` : ''}`,
          );
        }

        const json = (await response.json()) as { data?: T; errors?: Array<{ message: string }> };
        if (json.errors?.length && !json.data) {
          throw new Error(json.errors[0].message || 'AniList GraphQL query failed');
        }
        if (!json.data) {
          throw new Error('AniList returned an empty payload');
        }

        return { retry: false as const, data: json.data };
      });

      if (result.retry) {
        lastError = new Error('AniList API is temporarily rate limited (HTTP 429).');
        if (attempt < maxAttempts) {
          const jitter = Math.floor(Math.random() * 400);
          await sleep(result.waitMs + jitter);
          continue;
        }
        break;
      }

      setCached(cacheKey, result.data, ttlMs);
      return result.data;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error('AniList request failed');
      if (attempt < maxAttempts) {
        await sleep(600 * attempt);
        continue;
      }
      break;
    }
  }

  // Graceful fallback to stale cached payload if available
  const stale = getStaleCached<T>(cacheKey);
  if (stale) {
    return stale;
  }

  throw lastError ?? new Error('Unable to reach AniList API');
}

async function queryAniList<T>(
  query: string,
  variables: Record<string, unknown>,
  cacheKey: string,
  ttlMs: number,
): Promise<T> {
  const fresh = getFreshCached<T>(cacheKey);
  if (fresh) return fresh;

  const stale = getStaleCached<T>(cacheKey);
  if (stale) {
    // Stale-while-revalidate: serve immediately and refresh in background if not rate-limited
    if (Date.now() >= rateLimitedUntil && !inflight.has(cacheKey)) {
      const bg = executeAniListFetch<T>(query, variables, cacheKey, ttlMs).catch(() => stale);
      inflight.set(cacheKey, bg);
      void bg.finally(() => {
        inflight.delete(cacheKey);
      });
    }
    return stale;
  }

  const existing = inflight.get(cacheKey);
  if (existing) return existing as Promise<T>;

  const run = executeAniListFetch<T>(query, variables, cacheKey, ttlMs);
  inflight.set(cacheKey, run);
  try {
    return await run;
  } finally {
    inflight.delete(cacheKey);
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function normalizeMediaSummary(raw: any): MediaSummary {
  const titleObj = raw?.title ?? {};
  const preferred = titleObj.english || titleObj.romaji || titleObj.userPreferred || titleObj.native || 'Untitled';
  const paragraphs = stripHtmlToParagraphs(raw?.description);
  const studioNodes = raw?.studios?.nodes ?? [];

  return {
    id: Number(raw.id),
    type: raw.type === 'MANGA' ? 'MANGA' : 'ANIME',
    title: preferred,
    englishTitle: titleObj.english ?? null,
    romajiTitle: titleObj.romaji ?? null,
    nativeTitle: titleObj.native ?? null,
    coverImage: raw?.coverImage?.extraLarge || raw?.coverImage?.large || '',
    coverColor: raw?.coverImage?.color ?? null,
    bannerImage: raw?.bannerImage ?? null,
    averageScore: typeof raw?.averageScore === 'number' ? raw.averageScore : null,
    popularity: typeof raw?.popularity === 'number' ? raw.popularity : 0,
    favourites: typeof raw?.favourites === 'number' ? raw.favourites : 0,
    releaseYear: raw?.seasonYear ?? raw?.startDate?.year ?? null,
    season: raw?.season ?? null,
    episodes: typeof raw?.episodes === 'number' ? raw.episodes : null,
    chapters: typeof raw?.chapters === 'number' ? raw.chapters : null,
    volumes: typeof raw?.volumes === 'number' ? raw.volumes : null,
    duration: typeof raw?.duration === 'number' ? raw.duration : null,
    format: raw?.format ?? null,
    status: raw?.status ?? null,
    genres: Array.isArray(raw?.genres) ? raw.genres : [],
    studios: studioNodes.map((s: any) => s?.name).filter(Boolean),
    description: paragraphs.join(' ').slice(0, 320),
    nextAiringEpisode: raw?.nextAiringEpisode
      ? {
          episode: raw.nextAiringEpisode.episode,
          airingAt: raw.nextAiringEpisode.airingAt,
          timeUntilAiring: raw.nextAiringEpisode.timeUntilAiring,
        }
      : null,
  };
}

function formatFuzzyDate(d: { year?: number | null; month?: number | null; day?: number | null } | null): string | null {
  if (!d || !d.year) return null;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (d.month && d.day) return `${months[d.month - 1]} ${d.day}, ${d.year}`;
  if (d.month) return `${months[d.month - 1]} ${d.year}`;
  return String(d.year);
}

const FREE_STREAM_SITES = new Set([
  'youtube',
  'tubi tv',
  'tubi',
  'pluto tv',
  'retrocrush',
  'plex',
  'freevee',
  'amazon freevee',
  'contv',
  'asiancrush',
  'bilibili tv',
  'bilibili',
  'iq',
  'iqiyi',
  'viki',
  'abema',
  'muse asia',
  'ani-one',
  'ani-one asia',
  'wetv',
  'tencent video',
  'midnight pulp',
  'the roku channel',
  'roku channel',
]);

const TRAILER_ID_REGEX = /^[a-zA-Z0-9_-]{4,32}$/;

function safeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function isFreePlatform(site: string, notes?: string | null): boolean {
  const lower = site.trim().toLowerCase();
  if (FREE_STREAM_SITES.has(lower)) return true;
  if (lower.includes('youtube') || lower.includes('tubi') || lower.includes('pluto')) return true;
  if (notes && /\bfree\b/i.test(notes)) return true;
  return false;
}

function normalizeTrailer(raw: any): MediaTrailer | null {
  if (!raw || typeof raw.id !== 'string' || typeof raw.site !== 'string') return null;
  const id = raw.id.trim();
  const site = raw.site.trim().toLowerCase();
  if (!TRAILER_ID_REGEX.test(id)) return null;
  if (site !== 'youtube' && site !== 'dailymotion') return null;

  const thumbnail = safeHttpUrl(raw.thumbnail);
  if (site === 'youtube') {
    return {
      id,
      site: 'youtube',
      thumbnail,
      embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`,
      watchUrl: `https://www.youtube.com/watch?v=${id}`,
    };
  }
  return {
    id,
    site: 'dailymotion',
    thumbnail,
    embedUrl: `https://www.dailymotion.com/embed/video/${id}`,
    watchUrl: `https://www.dailymotion.com/video/${id}`,
  };
}

function normalizeStreamingEpisodes(rawList: any): StreamingEpisode[] {
  if (!Array.isArray(rawList)) return [];
  const items: StreamingEpisode[] = [];
  for (const row of rawList) {
    const url = safeHttpUrl(row?.url);
    if (!url) continue;
    items.push({
      title: typeof row?.title === 'string' && row.title.trim() ? row.title.trim() : 'Episode',
      thumbnail: safeHttpUrl(row?.thumbnail),
      url,
      site: typeof row?.site === 'string' && row.site.trim() ? row.site.trim() : 'Official Stream',
    });
  }
  return items;
}

function normalizeStreamingLinks(rawList: any): StreamingLink[] {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  const links: StreamingLink[] = [];

  for (const row of rawList) {
    const type = String(row?.type ?? '').toUpperCase();
    const site = typeof row?.site === 'string' ? row.site.trim() : '';
    const notes = typeof row?.notes === 'string' && row.notes.trim() ? row.notes.trim() : null;
    if (!site) continue;
    if (type !== 'STREAMING' && !isFreePlatform(site, notes)) continue;
    const url = safeHttpUrl(row?.url);
    if (!url) continue;
    const dedupeKey = `${site.toLowerCase()}::${url}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    links.push({
      id: Number(row?.id ?? links.length + 1),
      site,
      url,
      color: typeof row?.color === 'string' ? row.color : null,
      language: typeof row?.language === 'string' ? row.language : null,
      notes,
      isFree: isFreePlatform(site, notes),
    });
  }

  return links.sort((a, b) => {
    if (a.isFree !== b.isFree) return a.isFree ? -1 : 1;
    return a.site.localeCompare(b.site);
  });
}

const MEDIA_CARD_FRAGMENT = `
  fragment MediaCardFields on Media {
    id
    type
    title {
      romaji
      english
      native
      userPreferred
    }
    coverImage {
      extraLarge
      large
      color
    }
    bannerImage
    averageScore
    popularity
    favourites
    season
    seasonYear
    startDate {
      year
    }
    episodes
    chapters
    volumes
    duration
    format
    status
    genres
    description(asHtml: false)
    studios(isMain: true) {
      nodes {
        name
      }
    }
    nextAiringEpisode {
      episode
      airingAt
      timeUntilAiring
    }
  }
`;

export interface HomeCatalogPayload {
  trendingAnime: MediaSummary[];
  popularAnime: MediaSummary[];
  airingAnime: MediaSummary[];
  upcomingAnime: MediaSummary[];
  topRatedAnime: MediaSummary[];
  popularManga: MediaSummary[];
  recentManga: MediaSummary[];
  recommendedAnime: MediaSummary[];
  fetchedAt: string;
}

export async function fetchHomeCatalog(): Promise<HomeCatalogPayload> {
  const query = `
    ${MEDIA_CARD_FRAGMENT}
    query HomeCatalog {
      trendingAnime: Page(page: 1, perPage: 8) {
        media(type: ANIME, sort: TRENDING_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      popularAnime: Page(page: 1, perPage: 8) {
        media(type: ANIME, sort: POPULARITY_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      airingAnime: Page(page: 1, perPage: 8) {
        media(type: ANIME, status: RELEASING, sort: TRENDING_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      upcomingAnime: Page(page: 1, perPage: 8) {
        media(type: ANIME, status: NOT_YET_RELEASED, sort: POPULARITY_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      topRatedAnime: Page(page: 1, perPage: 8) {
        media(type: ANIME, sort: SCORE_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      popularManga: Page(page: 1, perPage: 8) {
        media(type: MANGA, sort: POPULARITY_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      recentManga: Page(page: 1, perPage: 8) {
        media(type: MANGA, status: RELEASING, sort: TRENDING_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      recommendedAnime: Page(page: 1, perPage: 8) {
        media(type: ANIME, sort: FAVOURITES_DESC, averageScore_greater: 78, isAdult: false) {
          ...MediaCardFields
        }
      }
    }
  `;

  let data: Record<string, { media: any[] }>;
  try {
    data = await queryAniList<Record<string, { media: any[] }>>(
      query,
      {},
      'home:catalog:v1',
      20 * 60 * 1000,
    );
  } catch (err) {
    const fallback = getAnyCachedByPrefix<Record<string, { media: any[] }>>('home:catalog:');
    if (fallback) {
      data = fallback;
    } else {
      throw err;
    }
  }

  return {
    trendingAnime: (data.trendingAnime?.media ?? []).map(normalizeMediaSummary),
    popularAnime: (data.popularAnime?.media ?? []).map(normalizeMediaSummary),
    airingAnime: (data.airingAnime?.media ?? []).map(normalizeMediaSummary),
    upcomingAnime: (data.upcomingAnime?.media ?? []).map(normalizeMediaSummary),
    topRatedAnime: (data.topRatedAnime?.media ?? []).map(normalizeMediaSummary),
    popularManga: (data.popularManga?.media ?? []).map(normalizeMediaSummary),
    recentManga: (data.recentManga?.media ?? []).map(normalizeMediaSummary),
    recommendedAnime: (data.recommendedAnime?.media ?? []).map(normalizeMediaSummary),
    fetchedAt: new Date().toISOString(),
  };
}

export async function fetchSuggestions(search: string): Promise<MediaSummary[]> {
  const clean = search.trim();
  if (!clean) return [];

  const query = `
    ${MEDIA_CARD_FRAGMENT}
    query InstantSuggest($search: String) {
      Page(page: 1, perPage: 8) {
        media(search: $search, sort: [SEARCH_MATCH, POPULARITY_DESC], isAdult: false) {
          ...MediaCardFields
        }
      }
    }
  `;

  const data = await queryAniList<{ Page: { media: any[] } }>(
    query,
    { search: clean },
    `suggest:${clean.toLowerCase()}`,
    5 * 60 * 1000,
  );

  return (data.Page?.media ?? []).map(normalizeMediaSummary);
}

export interface SearchFilters {
  search?: string;
  type?: MediaType;
  genre?: string;
  year?: number;
  minScore?: number;
  format?: string;
  status?: string;
  studio?: string;
  sort?: string;
  page?: number;
  perPage?: number;
}

export interface SearchResultPayload {
  items: MediaSummary[];
  pageInfo: {
    total: number;
    currentPage: number;
    lastPage: number;
    hasNextPage: boolean;
    perPage: number;
  };
}

const ALLOWED_SORTS = new Set([
  'TRENDING_DESC',
  'POPULARITY_DESC',
  'SCORE_DESC',
  'START_DATE_DESC',
  'UPDATED_AT_DESC',
  'FAVOURITES_DESC',
  'TITLE_ROMAJI',
]);

const ALLOWED_FORMATS = new Set([
  'TV',
  'TV_SHORT',
  'MOVIE',
  'SPECIAL',
  'OVA',
  'ONA',
  'MANGA',
  'NOVEL',
  'ONE_SHOT',
]);

const ALLOWED_STATUSES = new Set([
  'FINISHED',
  'RELEASING',
  'NOT_YET_RELEASED',
  'CANCELLED',
  'HIATUS',
]);

async function fetchMediaByStudio(
  studioName: string,
  filters: SearchFilters,
): Promise<SearchResultPayload> {
  const page = Math.max(1, filters.page ?? 1);
  const perPage = Math.min(24, Math.max(1, filters.perPage ?? 20));
  const sort = filters.sort && ALLOWED_SORTS.has(filters.sort) ? filters.sort : 'POPULARITY_DESC';

  const query = `
    ${MEDIA_CARD_FRAGMENT}
    query StudioSearch($studio: String, $page: Int, $perPage: Int, $sort: [MediaSort]) {
      Studio(search: $studio) {
        id
        name
        media(page: $page, perPage: $perPage, sort: $sort, isMain: true) {
          pageInfo {
            total
            currentPage
            lastPage
            hasNextPage
            perPage
          }
          nodes {
            ...MediaCardFields
          }
        }
      }
    }
  `;

  const cacheKey = `studio:${studioName.toLowerCase()}:${sort}:${page}:${perPage}`;
  const data = await queryAniList<{
    Studio: {
      media: {
        pageInfo: SearchResultPayload['pageInfo'];
        nodes: any[];
      };
    } | null;
  }>(query, { studio: studioName, page, perPage, sort: [sort] }, cacheKey, 5 * 60 * 1000);

  if (!data.Studio?.media) {
    return {
      items: [],
      pageInfo: { total: 0, currentPage: page, lastPage: 1, hasNextPage: false, perPage },
    };
  }

  let items = data.Studio.media.nodes.map(normalizeMediaSummary);

  // Apply secondary filters client-side on studio result slice
  if (filters.type) items = items.filter((m) => m.type === filters.type);
  if (filters.genre) items = items.filter((m) => m.genres.includes(filters.genre!));
  if (filters.year) items = items.filter((m) => m.releaseYear === filters.year);
  if (filters.minScore) items = items.filter((m) => (m.averageScore ?? 0) >= filters.minScore!);
  if (filters.format) items = items.filter((m) => m.format === filters.format);
  if (filters.status) items = items.filter((m) => m.status === filters.status);
  if (filters.search) {
    const q = filters.search.toLowerCase();
    items = items.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        (m.romajiTitle?.toLowerCase().includes(q) ?? false) ||
        (m.englishTitle?.toLowerCase().includes(q) ?? false),
    );
  }

  return {
    items,
    pageInfo: data.Studio.media.pageInfo,
  };
}

export async function searchAniListMedia(filters: SearchFilters): Promise<SearchResultPayload> {
  if (filters.studio && filters.studio.trim()) {
    return fetchMediaByStudio(filters.studio.trim(), filters);
  }

  const page = Math.max(1, filters.page ?? 1);
  const perPage = Math.min(24, Math.max(1, filters.perPage ?? 20));
  const sort = filters.sort && ALLOWED_SORTS.has(filters.sort) ? filters.sort : 'TRENDING_DESC';
  const sortArray = filters.search?.trim() ? ['SEARCH_MATCH', sort] : [sort];

  const variables: Record<string, unknown> = {
    page,
    perPage,
    sort: sortArray,
  };

  if (filters.search?.trim()) variables.search = filters.search.trim();
  if (filters.type === 'ANIME' || filters.type === 'MANGA') variables.type = filters.type;
  if (filters.genre?.trim()) variables.genre = filters.genre.trim();
  if (filters.year && filters.year >= 1950 && filters.year <= 2030) {
    variables.startDateGreater = filters.year * 10000;
    variables.startDateLesser = (filters.year + 1) * 10000;
  }
  if (filters.minScore && filters.minScore > 0 && filters.minScore <= 100) {
    variables.averageScoreGreater = filters.minScore - 1;
  }
  if (filters.format && ALLOWED_FORMATS.has(filters.format)) {
    variables.format = filters.format;
  }
  if (filters.status && ALLOWED_STATUSES.has(filters.status)) {
    variables.status = filters.status;
  }

  const query = `
    ${MEDIA_CARD_FRAGMENT}
    query SearchCatalog(
      $page: Int
      $perPage: Int
      $search: String
      $type: MediaType
      $genre: String
      $format: MediaFormat
      $status: MediaStatus
      $startDateGreater: FuzzyDateInt
      $startDateLesser: FuzzyDateInt
      $averageScoreGreater: Int
      $sort: [MediaSort]
    ) {
      Page(page: $page, perPage: $perPage) {
        pageInfo {
          total
          currentPage
          lastPage
          hasNextPage
          perPage
        }
        media(
          search: $search
          type: $type
          genre: $genre
          format: $format
          status: $status
          startDate_greater: $startDateGreater
          startDate_lesser: $startDateLesser
          averageScore_greater: $averageScoreGreater
          sort: $sort
          isAdult: false
        ) {
          ...MediaCardFields
        }
      }
    }
  `;

  const cacheKey = `search:${JSON.stringify(variables)}`;
  const data = await queryAniList<{
    Page: {
      pageInfo: SearchResultPayload['pageInfo'];
      media: any[];
    };
  }>(query, variables, cacheKey, 10 * 60 * 1000);

  return {
    items: (data.Page?.media ?? []).map(normalizeMediaSummary),
    pageInfo: data.Page?.pageInfo ?? {
      total: 0,
      currentPage: page,
      lastPage: 1,
      hasNextPage: false,
      perPage,
    },
  };
}

export async function fetchMediaDetail(mediaId: number): Promise<MediaDetail> {
  const query = `
    ${MEDIA_CARD_FRAGMENT}
    query MediaDetail($id: Int) {
      Media(id: $id, isAdult: false) {
        ...MediaCardFields
        synonyms
        meanScore
        source
        countryOfOrigin
        startDate {
          year
          month
          day
        }
        endDate {
          year
          month
          day
        }
        tags {
          id
          name
          rank
          isMediaSpoiler
        }
        allStudios: studios {
          edges {
            isMain
            node {
              id
              name
            }
          }
        }
        characters(sort: [ROLE, RELEVANCE, ID], perPage: 18) {
          edges {
            role
            node {
              id
              name {
                full
                native
              }
              image {
                large
              }
            }
            voiceActors(sort: [RELEVANCE, ID]) {
              id
              name {
                full
              }
              languageV2
              image {
                large
              }
            }
          }
        }
        relations {
          edges {
            relationType(version: 2)
            node {
              id
              type
              title {
                english
                romaji
                userPreferred
              }
              coverImage {
                large
              }
              format
              status
              averageScore
              seasonYear
              startDate {
                year
              }
            }
          }
        }
        recommendations(sort: RATING_DESC, perPage: 8) {
          nodes {
            mediaRecommendation {
              ...MediaCardFields
            }
          }
        }
        stats {
          scoreDistribution {
            score
            amount
          }
          statusDistribution {
            status
            amount
          }
        }
        trailer {
          id
          site
          thumbnail
        }
        streamingEpisodes {
          title
          thumbnail
          url
          site
        }
        externalLinks {
          id
          url
          site
          type
          color
          language
          notes
        }
      }
    }
  `;

  const data = await queryAniList<{ Media: any }>(
    query,
    { id: mediaId },
    `detail:v2:${mediaId}`,
    30 * 60 * 1000,
  );

  const raw = data.Media;
  if (!raw) {
    throw new Error('Title not found on AniList');
  }

  const base = normalizeMediaSummary(raw);
  const studioDetails = (raw.allStudios?.edges ?? []).map((edge: any) => ({
    id: Number(edge?.node?.id ?? 0),
    name: String(edge?.node?.name ?? ''),
    isMain: Boolean(edge?.isMain),
  }));

  const characters = (raw.characters?.edges ?? []).map((edge: any) => {
    const vas = (edge?.voiceActors ?? [])
      .filter((va: any) => va?.languageV2 === 'Japanese' || va?.languageV2 === 'English')
      .slice(0, 2)
      .map((va: any) => ({
        id: Number(va.id),
        name: String(va?.name?.full ?? 'Unknown'),
        language: String(va?.languageV2 ?? 'Japanese'),
        image: va?.image?.large ?? null,
      }));

    return {
      id: Number(edge?.node?.id ?? 0),
      role: String(edge?.role ?? 'SUPPORTING'),
      name: String(edge?.node?.name?.full ?? 'Unknown'),
      nativeName: edge?.node?.name?.native ?? null,
      image: edge?.node?.image?.large ?? null,
      voiceActors: vas,
    };
  });

  const relations = (raw.relations?.edges ?? [])
    .filter((edge: any) => edge?.node?.id)
    .map((edge: any) => ({
      relationType: String(edge.relationType ?? 'OTHER'),
      id: Number(edge.node.id),
      type: edge.node.type === 'MANGA' ? ('MANGA' as MediaType) : ('ANIME' as MediaType),
      title:
        edge.node.title?.english ||
        edge.node.title?.romaji ||
        edge.node.title?.userPreferred ||
        'Untitled',
      coverImage: edge.node.coverImage?.large || '',
      format: edge.node.format ?? null,
      status: edge.node.status ?? null,
      averageScore: typeof edge.node.averageScore === 'number' ? edge.node.averageScore : null,
      releaseYear: edge.node.seasonYear ?? edge.node.startDate?.year ?? null,
    }));

  const recommendations = (raw.recommendations?.nodes ?? [])
    .map((n: any) => n?.mediaRecommendation)
    .filter(Boolean)
    .map(normalizeMediaSummary);

  return {
    ...base,
    studios: studioDetails.filter((s: { isMain: boolean }) => s.isMain).map((s: { name: string }) => s.name),
    synonyms: Array.isArray(raw.synonyms) ? raw.synonyms.filter(Boolean) : [],
    meanScore: typeof raw.meanScore === 'number' ? raw.meanScore : null,
    source: raw.source ?? null,
    countryOfOrigin: raw.countryOfOrigin ?? null,
    startDate: formatFuzzyDate(raw.startDate),
    endDate: formatFuzzyDate(raw.endDate),
    synopsisParagraphs: stripHtmlToParagraphs(raw.description),
    tags: (raw.tags ?? []).slice(0, 14).map((t: any) => ({
      id: Number(t.id),
      name: String(t.name),
      rank: Number(t.rank ?? 0),
      isMediaSpoiler: Boolean(t.isMediaSpoiler),
    })),
    studioDetails,
    characters,
    relations,
    recommendations,
    scoreDistribution: (raw.stats?.scoreDistribution ?? []).map((d: any) => ({
      score: Number(d.score),
      amount: Number(d.amount),
    })),
    statusDistribution: (raw.stats?.statusDistribution ?? []).map((d: any) => ({
      status: String(d.status),
      amount: Number(d.amount),
    })),
    trailer: normalizeTrailer(raw.trailer),
    streamingEpisodes: normalizeStreamingEpisodes(raw.streamingEpisodes),
    streamingLinks: normalizeStreamingLinks(raw.externalLinks),
  };
}

function normalizeWatchCard(raw: any): WatchCardItem {
  const base = normalizeMediaSummary(raw);
  const streamingLinks = normalizeStreamingLinks(raw?.externalLinks);
  const trailer = normalizeTrailer(raw?.trailer);
  const streamingEpisodeCount = Array.isArray(raw?.streamingEpisodes)
    ? raw.streamingEpisodes.length
    : 0;

  return {
    ...base,
    trailer,
    streamingLinks,
    streamingEpisodeCount,
    hasFreeStream: streamingLinks.some((link) => link.isFree),
  };
}

export async function fetchWatchHub(): Promise<WatchHubPayload> {
  const WATCH_FIELDS = `
    ...MediaCardFields
    trailer {
      id
      site
      thumbnail
    }
    streamingEpisodes {
      title
    }
    externalLinks {
      id
      url
      site
      type
      color
      language
      notes
    }
  `;

  const query = `
    ${MEDIA_CARD_FRAGMENT}
    query WatchHubCatalog {
      airingNow: Page(page: 1, perPage: 10) {
        media(type: ANIME, status: RELEASING, sort: TRENDING_DESC, isAdult: false) {
          ${WATCH_FIELDS}
        }
      }
      trendingWatch: Page(page: 1, perPage: 10) {
        media(type: ANIME, sort: TRENDING_DESC, isAdult: false) {
          ${WATCH_FIELDS}
        }
      }
      topStreamed: Page(page: 1, perPage: 10) {
        media(type: ANIME, sort: POPULARITY_DESC, isAdult: false) {
          ${WATCH_FIELDS}
        }
      }
    }
  `;

  const data = await queryAniList<{
    airingNow?: { media?: any[] };
    trendingWatch?: { media?: any[] };
    topStreamed?: { media?: any[] };
  }>(query, {}, 'watch:hub:v1', 20 * 60 * 1000);

  const airingNow = (data.airingNow?.media ?? []).map(normalizeWatchCard);
  const trendingWatch = (data.trendingWatch?.media ?? []).map(normalizeWatchCard);
  const topStreamed = (data.topStreamed?.media ?? []).map(normalizeWatchCard);

  const uniqueById = new Map<number, WatchCardItem>();
  for (const item of [...airingNow, ...trendingWatch, ...topStreamed]) {
    if (!uniqueById.has(item.id)) uniqueById.set(item.id, item);
  }

  const platformCounts = new Map<string, { site: string; count: number; isFree: boolean }>();
  for (const item of uniqueById.values()) {
    const seenSites = new Set<string>();
    for (const link of item.streamingLinks) {
      const key = link.site.toLowerCase();
      if (seenSites.has(key)) continue;
      seenSites.add(key);
      const prev = platformCounts.get(key);
      if (prev) {
        prev.count += 1;
        prev.isFree = prev.isFree || link.isFree;
      } else {
        platformCounts.set(key, {
          site: link.site,
          count: 1,
          isFree: link.isFree,
        });
      }
    }
  }

  const platforms: WatchPlatformSummary[] = Array.from(platformCounts.values()).sort((a, b) => {
    if (a.isFree !== b.isFree) return a.isFree ? -1 : 1;
    if (b.count !== a.count) return b.count - a.count;
    return a.site.localeCompare(b.site);
  });

  return {
    airingNow,
    trendingWatch,
    topStreamed,
    platforms,
    fetchedAt: new Date().toISOString(),
  };
}

export interface DailyAiringItem {
  scheduleId: number;
  episode: number;
  airingAt: number;
  timeUntilAiring: number;
  media: MediaSummary;
}

export interface DailyFeedPayload {
  schedule: DailyAiringItem[];
  recentAnimeUpdates: MediaSummary[];
  recentMangaUpdates: MediaSummary[];
  fetchedAt: string;
  windowStart: number;
  windowEnd: number;
}

export async function fetchDailyFeed(): Promise<DailyFeedPayload> {
  const nowSec = Math.floor(Date.now() / 1000);
  // Start 24h ago so "Yesterday" and already-aired episodes today are always populated; extend 6 days forward
  const daySeconds = 86400;
  const startOfTodayUtc = nowSec - (nowSec % daySeconds);
  const windowStart = startOfTodayUtc - daySeconds;
  const windowEnd = startOfTodayUtc + 6 * daySeconds - 1;

  const query = `
    ${MEDIA_CARD_FRAGMENT}
    query DailyUpdatedFeed($start: Int, $end: Int) {
      page1: Page(page: 1, perPage: 50) {
        airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME) {
          id
          episode
          airingAt
          timeUntilAiring
          media {
            isAdult
            ...MediaCardFields
          }
        }
      }
      page2: Page(page: 2, perPage: 30) {
        airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME) {
          id
          episode
          airingAt
          timeUntilAiring
          media {
            isAdult
            ...MediaCardFields
          }
        }
      }
      recentAnimeUpdates: Page(page: 1, perPage: 10) {
        media(type: ANIME, status: RELEASING, sort: UPDATED_AT_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      recentMangaUpdates: Page(page: 1, perPage: 10) {
        media(type: MANGA, status: RELEASING, sort: UPDATED_AT_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
    }
  `;

  type DailyFeedRaw = {
    page1?: { airingSchedules?: any[] };
    page2?: { airingSchedules?: any[] };
    recentAnimeUpdates?: { media?: any[] };
    recentMangaUpdates?: { media?: any[] };
  };

  // Cache key includes current UTC day so the feed refreshes daily + 15-min fresh TTL (countdowns stay live dynamically)
  const cacheKey = `daily:feed:${startOfTodayUtc}`;
  let data: DailyFeedRaw;
  try {
    data = await queryAniList<DailyFeedRaw>(
      query,
      { start: windowStart, end: windowEnd },
      cacheKey,
      15 * 60 * 1000,
    );
  } catch (err) {
    // Fallback 1: any previous day's cached daily feed
    const priorFeed = getAnyCachedByPrefix<DailyFeedRaw>('daily:feed:');
    if (priorFeed) {
      data = priorFeed;
    } else {
      // Fallback 2: synthesize from cached Home catalog's airing anime & manga if available
      const cachedHome = getAnyCachedByPrefix<Record<string, { media?: any[] }>>('home:catalog:');
      if (cachedHome) {
        const airingList = (cachedHome.airingAnime?.media ?? []).map(normalizeMediaSummary);
        const recentManga = (cachedHome.recentManga?.media ?? []).map(normalizeMediaSummary);
        const synthesized: DailyAiringItem[] = airingList
          .filter((m) => m.nextAiringEpisode)
          .map((m) => ({
            scheduleId: m.id * 1000 + (m.nextAiringEpisode?.episode ?? 1),
            episode: m.nextAiringEpisode?.episode ?? 1,
            airingAt: m.nextAiringEpisode?.airingAt ?? nowSec,
            timeUntilAiring: (m.nextAiringEpisode?.airingAt ?? nowSec) - nowSec,
            media: m,
          }))
          .sort((a, b) => a.airingAt - b.airingAt);
        return {
          schedule: synthesized,
          recentAnimeUpdates: airingList,
          recentMangaUpdates: recentManga,
          fetchedAt: new Date().toISOString(),
          windowStart,
          windowEnd,
        };
      }
      throw err;
    }
  }

  const rawSchedules = [
    ...(data.page1?.airingSchedules ?? []),
    ...(data.page2?.airingSchedules ?? []),
  ];

  const seenScheduleIds = new Set<number>();
  const schedule: DailyAiringItem[] = [];

  for (const row of rawSchedules) {
    if (!row?.id || !row?.media || row.media.isAdult) continue;
    const schedId = Number(row.id);
    if (seenScheduleIds.has(schedId)) continue;
    seenScheduleIds.add(schedId);
    const airingAt = Number(row.airingAt ?? 0);
    schedule.push({
      scheduleId: schedId,
      episode: Number(row.episode ?? 1),
      airingAt,
      timeUntilAiring: airingAt - nowSec,
      media: normalizeMediaSummary(row.media),
    });
  }

  return {
    schedule,
    recentAnimeUpdates: (data.recentAnimeUpdates?.media ?? []).map(normalizeMediaSummary),
    recentMangaUpdates: (data.recentMangaUpdates?.media ?? []).map(normalizeMediaSummary),
    fetchedAt: new Date().toISOString(),
    windowStart,
    windowEnd,
  };
}

export async function fetchMangaHub(): Promise<MangaHubPayload> {
  const query = `
    ${MEDIA_CARD_FRAGMENT}
    query MangaHubCatalog {
      trendingManga: Page(page: 1, perPage: 8) {
        media(type: MANGA, sort: TRENDING_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      popularManga: Page(page: 1, perPage: 10) {
        media(type: MANGA, sort: POPULARITY_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      topRatedManga: Page(page: 1, perPage: 10) {
        media(type: MANGA, sort: SCORE_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      releasingManga: Page(page: 1, perPage: 10) {
        media(type: MANGA, status: RELEASING, sort: UPDATED_AT_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      manhwaWebtoons: Page(page: 1, perPage: 8) {
        media(type: MANGA, countryOfOrigin: "KR", sort: TRENDING_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      completedClassics: Page(page: 1, perPage: 8) {
        media(type: MANGA, status: FINISHED, sort: SCORE_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
    }
  `;

  type MangaHubRaw = {
    trendingManga?: { media?: any[] };
    popularManga?: { media?: any[] };
    topRatedManga?: { media?: any[] };
    releasingManga?: { media?: any[] };
    manhwaWebtoons?: { media?: any[] };
    completedClassics?: { media?: any[] };
  };

  let data: MangaHubRaw;
  try {
    data = await queryAniList<MangaHubRaw>(query, {}, 'manga:hub:v1', 20 * 60 * 1000);
  } catch (err) {
    const prior = getAnyCachedByPrefix<MangaHubRaw>('manga:hub:');
    if (prior) {
      data = prior;
    } else {
      const cachedHome = getAnyCachedByPrefix<Record<string, { media?: any[] }>>('home:catalog:');
      if (cachedHome) {
        const pop = (cachedHome.popularManga?.media ?? []).map(normalizeMediaSummary);
        const rec = (cachedHome.recentManga?.media ?? []).map(normalizeMediaSummary);
        return {
          trendingManga: rec.length > 0 ? rec : pop,
          popularManga: pop,
          topRatedManga: [...pop].sort((a, b) => (b.averageScore ?? 0) - (a.averageScore ?? 0)),
          releasingManga: rec,
          manhwaWebtoons: [],
          completedClassics: pop.filter((m) => m.status === 'FINISHED'),
          fetchedAt: new Date().toISOString(),
        };
      }
      throw err;
    }
  }

  return {
    trendingManga: (data.trendingManga?.media ?? []).map(normalizeMediaSummary),
    popularManga: (data.popularManga?.media ?? []).map(normalizeMediaSummary),
    topRatedManga: (data.topRatedManga?.media ?? []).map(normalizeMediaSummary),
    releasingManga: (data.releasingManga?.media ?? []).map(normalizeMediaSummary),
    manhwaWebtoons: (data.manhwaWebtoons?.media ?? []).map(normalizeMediaSummary),
    completedClassics: (data.completedClassics?.media ?? []).map(normalizeMediaSummary),
    fetchedAt: new Date().toISOString(),
  };
}

export function getAniListMeta() {
  return {
    genres: ANILIST_GENRES,
    studios: POPULAR_STUDIOS,
    animeFormats: ['TV', 'MOVIE', 'OVA', 'ONA', 'SPECIAL', 'TV_SHORT'],
    mangaFormats: ['MANGA', 'NOVEL', 'ONE_SHOT'],
    statuses: ['RELEASING', 'FINISHED', 'NOT_YET_RELEASED', 'HIATUS', 'CANCELLED'],
    sorts: [
      { value: 'TRENDING_DESC', label: 'Trending Now' },
      { value: 'POPULARITY_DESC', label: 'Most Popular' },
      { value: 'SCORE_DESC', label: 'Highest Rated' },
      { value: 'FAVOURITES_DESC', label: 'Most Favourited' },
      { value: 'START_DATE_DESC', label: 'Newest Releases' },
      { value: 'UPDATED_AT_DESC', label: 'Recently Updated' },
    ],
  };
}
