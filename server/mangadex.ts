const MANGADEX_API = 'https://api.mangadex.org';
const USER_AGENT = 'AnimeVerse-Reader/1.0 (https://animeverse.app)';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGE_PATH_REGEX = /^\/(data|data-saver)\/[a-f0-9]{16,64}\/[a-zA-Z0-9._-]+$/;
const VALID_HOSTNAME_REGEX = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

export interface MangaChapterSummary {
  id: string;
  chapter: string;
  chapterNumber: number | null;
  volume: string | null;
  title: string;
  pages: number;
  publishedAt: string | null;
  scanlationGroup: string | null;
  externalUrl: string | null;
  isHosted: boolean;
}

export interface MangaChapterCatalog {
  mangadexId: string | null;
  matchedTitle: string;
  totalChapters: number;
  hostedCount: number;
  chapters: MangaChapterSummary[];
  fetchedAt: string;
}

export interface MangaChapterPages {
  chapterId: string;
  pages: Array<{
    index: number;
    url: string;
    proxyUrl: string;
    hdUrl: string;
    hdProxyUrl: string;
  }>;
  totalPages: number;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached<T>(key: string, value: T, ttlMs: number): void {
  if (cache.size > 400) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function normalizeTitleKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function safeExternalHttpUrl(raw: unknown): string | null {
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

export function isAllowedMangaDexImageUrl(rawUrl: string): URL | null {
  if (typeof rawUrl !== 'string' || rawUrl.length > 600) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password || parsed.port) return null;
    const host = parsed.hostname.toLowerCase();
    if (!VALID_HOSTNAME_REGEX.test(host)) return null;
    const allowedHost =
      host === 'uploads.mangadex.org' || host.endsWith('.mangadex.network');
    if (!allowedHost) return null;
    if (parsed.pathname.includes('..') || !IMAGE_PATH_REGEX.test(parsed.pathname)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
    },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    throw new Error(`MangaDex API returned HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

interface MangaDexMangaItem {
  id: string;
  attributes?: {
    title?: Record<string, string>;
    altTitles?: Array<Record<string, string>>;
    links?: Record<string, string>;
    year?: number | null;
    availableTranslatedLanguages?: string[];
  };
}

function getBestMangaTitle(item: MangaDexMangaItem, fallback: string): string {
  return (
    item.attributes?.title?.en ||
    item.attributes?.title?.['ja-ro'] ||
    Object.values(item.attributes?.title ?? {})[0] ||
    fallback
  );
}

function scoreMangaCandidate(
  item: MangaDexMangaItem,
  targets: string[],
  anilistId?: number,
): number {
  let score = 0;
  const attrs = item.attributes;
  if (!attrs) return 0;

  if (anilistId && attrs.links?.al && Number(attrs.links.al) === anilistId) {
    score += 1000;
  }

  const candidateTitles: string[] = [];
  if (attrs.title) {
    candidateTitles.push(...Object.values(attrs.title));
  }
  if (Array.isArray(attrs.altTitles)) {
    for (const alt of attrs.altTitles) {
      candidateTitles.push(...Object.values(alt));
    }
  }

  const normalizedCandidates = candidateTitles.map(normalizeTitleKey).filter(Boolean);
  for (const target of targets) {
    const normTarget = normalizeTitleKey(target);
    if (!normTarget) continue;
    for (const cand of normalizedCandidates) {
      if (cand === normTarget) {
        score = Math.max(score, 500);
      } else if (cand.startsWith(normTarget) || normTarget.startsWith(cand)) {
        score = Math.max(score, 240);
      } else if (cand.includes(normTarget) || normTarget.includes(cand)) {
        score = Math.max(score, 120);
      }
    }
  }

  if (
    Array.isArray(attrs.availableTranslatedLanguages) &&
    attrs.availableTranslatedLanguages.includes('en')
  ) {
    score += 40;
  }

  return score;
}

async function searchMangaDexCandidates(params: {
  title: string;
  romaji?: string;
  anilistId?: number;
}): Promise<Array<{ id: string; title: string; score: number }>> {
  const queries = [params.title, params.romaji]
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter((v, idx, arr) => v.length >= 2 && arr.indexOf(v) === idx);

  if (queries.length === 0) return [];

  const candidates = new Map<string, MangaDexMangaItem>();

  const runSearch = async (requireEnglish: boolean) => {
    for (const query of queries) {
      const qs = new URLSearchParams();
      qs.set('title', query);
      qs.set('limit', '10');
      qs.append('contentRating[]', 'safe');
      qs.append('contentRating[]', 'suggestive');
      qs.set('hasAvailableChapters', 'true');
      if (requireEnglish) {
        qs.append('availableTranslatedLanguage[]', 'en');
      }
      qs.set('order[relevance]', 'desc');

      try {
        const payload = await fetchJson<{ data?: MangaDexMangaItem[] }>(
          `${MANGADEX_API}/manga?${qs.toString()}`,
        );
        for (const item of payload.data ?? []) {
          if (item?.id && UUID_REGEX.test(item.id)) {
            candidates.set(item.id, item);
          }
        }
      } catch {
        // Try next title query
      }
    }
  };

  await runSearch(true);
  if (candidates.size === 0) {
    await runSearch(false);
  }

  return Array.from(candidates.values())
    .map((item) => ({
      id: item.id,
      title: getBestMangaTitle(item, params.title),
      score: scoreMangaCandidate(item, queries, params.anilistId),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}

interface MangaDexFeedItem {
  id: string;
  attributes?: {
    volume?: string | null;
    chapter?: string | null;
    title?: string | null;
    pages?: number;
    publishAt?: string | null;
    externalUrl?: string | null;
  };
  relationships?: Array<{
    type: string;
    attributes?: { name?: string };
  }>;
}

async function fetchFeedForMangaId(mangaId: string): Promise<MangaChapterSummary[]> {
  const rawChapters: MangaDexFeedItem[] = [];
  for (const offset of [0, 100]) {
    const qs = new URLSearchParams();
    qs.append('translatedLanguage[]', 'en');
    qs.append('contentRating[]', 'safe');
    qs.append('contentRating[]', 'suggestive');
    qs.append('includes[]', 'scanlation_group');
    qs.set('order[chapter]', 'asc');
    qs.set('limit', '100');
    qs.set('offset', String(offset));

    const feed = await fetchJson<{ data?: MangaDexFeedItem[]; total?: number }>(
      `${MANGADEX_API}/manga/${mangaId}/feed?${qs.toString()}`,
    );
    const items = feed.data ?? [];
    rawChapters.push(...items);
    if (items.length < 100 || rawChapters.length >= (feed.total ?? 0)) {
      break;
    }
  }

  // Deduplicate by chapter label, preferring hosted chapters with pages > 0
  const deduped = new Map<string, MangaChapterSummary>();
  for (const item of rawChapters) {
    if (!item?.id || !UUID_REGEX.test(item.id)) continue;
    const attrs = item.attributes ?? {};
    const chLabel = (attrs.chapter ?? '').trim() || 'Oneshot';
    const parsedNum = Number(attrs.chapter);
    const chapterNumber =
      attrs.chapter && Number.isFinite(parsedNum) ? parsedNum : null;
    const externalUrl = safeExternalHttpUrl(attrs.externalUrl);
    const pages = typeof attrs.pages === 'number' && attrs.pages > 0 ? attrs.pages : 0;
    const isHosted = pages > 0 && !externalUrl;
    if (!isHosted && !externalUrl) continue;

    const groupRel = item.relationships?.find((r) => r.type === 'scanlation_group');
    const summary: MangaChapterSummary = {
      id: item.id,
      chapter: chLabel,
      chapterNumber,
      volume: attrs.volume ?? null,
      title: (attrs.title ?? '').trim(),
      pages,
      publishedAt: attrs.publishAt ?? null,
      scanlationGroup: groupRel?.attributes?.name ?? null,
      externalUrl,
      isHosted,
    };

    const key = chLabel.toLowerCase();
    const existing = deduped.get(key);
    if (!existing) {
      deduped.set(key, summary);
    } else if (!existing.isHosted && summary.isHosted) {
      deduped.set(key, summary);
    } else if (existing.isHosted && summary.isHosted && summary.pages > existing.pages) {
      deduped.set(key, summary);
    }
  }

  return Array.from(deduped.values()).sort((a, b) => {
    if (a.chapterNumber !== null && b.chapterNumber !== null) {
      return a.chapterNumber - b.chapterNumber;
    }
    if (a.chapterNumber !== null) return -1;
    if (b.chapterNumber !== null) return 1;
    return a.chapter.localeCompare(b.chapter);
  });
}

export async function fetchMangaChapters(params: {
  title: string;
  romaji?: string;
  anilistId?: number;
}): Promise<MangaChapterCatalog> {
  const cleanTitle = params.title.trim().slice(0, 160);
  const cleanRomaji = params.romaji?.trim().slice(0, 160);
  const cacheKey = `md:chapters:v2:${params.anilistId ?? ''}:${normalizeTitleKey(cleanTitle)}:${normalizeTitleKey(cleanRomaji ?? '')}`;
  const cached = getCached<MangaChapterCatalog>(cacheKey);
  if (cached) return cached;

  const candidates = await searchMangaDexCandidates({
    title: cleanTitle,
    romaji: cleanRomaji,
    anilistId: params.anilistId,
  });

  if (candidates.length === 0) {
    const empty: MangaChapterCatalog = {
      mangadexId: null,
      matchedTitle: cleanTitle,
      totalChapters: 0,
      hostedCount: 0,
      chapters: [],
      fetchedAt: new Date().toISOString(),
    };
    setCached(cacheKey, empty, 5 * 60 * 1000);
    return empty;
  }

  let bestMatch = candidates[0];
  let bestChapters: MangaChapterSummary[] = [];
  let bestHostedCount = 0;

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    // Only fall back to secondary matches that have a meaningful title overlap
    if (i > 0 && candidate.score < 120) break;
    try {
      const chapters = await fetchFeedForMangaId(candidate.id);
      const hostedCount = chapters.filter((c) => c.isHosted).length;
      if (
        hostedCount > bestHostedCount ||
        (bestHostedCount === 0 && chapters.length > bestChapters.length)
      ) {
        bestMatch = candidate;
        bestChapters = chapters;
        bestHostedCount = hostedCount;
      }
      if (hostedCount > 0) break;
    } catch {
      // Try next candidate
    }
  }

  const payload: MangaChapterCatalog = {
    mangadexId: bestMatch.id,
    matchedTitle: bestMatch.title,
    totalChapters: bestChapters.length,
    hostedCount: bestHostedCount,
    chapters: bestChapters,
    fetchedAt: new Date().toISOString(),
  };

  setCached(cacheKey, payload, 10 * 60 * 1000);
  return payload;
}

export async function fetchMangaChapterPages(chapterId: string): Promise<MangaChapterPages> {
  if (!UUID_REGEX.test(chapterId)) {
    throw new Error('Invalid chapter identifier.');
  }

  const cacheKey = `md:pages:v1:${chapterId}`;
  const cached = getCached<MangaChapterPages>(cacheKey);
  if (cached) return cached;

  const data = await fetchJson<{
    baseUrl?: string;
    chapter?: {
      hash?: string;
      data?: string[];
      dataSaver?: string[];
    };
  }>(`${MANGADEX_API}/at-home/server/${chapterId}`);

  const baseUrl = data.baseUrl?.replace(/\/+$/, '') ?? '';
  const hash = data.chapter?.hash ?? '';
  const dataFiles = Array.isArray(data.chapter?.data) ? data.chapter!.data : [];
  const saverFiles = Array.isArray(data.chapter?.dataSaver) ? data.chapter!.dataSaver : [];

  const primaryList = saverFiles.length > 0 ? saverFiles : dataFiles;
  const primaryFolder = saverFiles.length > 0 ? 'data-saver' : 'data';

  const pages: MangaChapterPages['pages'] = [];
  for (let i = 0; i < primaryList.length; i += 1) {
    const file = primaryList[i];
    const hdFile = dataFiles[i] ?? file;
    const rawUrl = `${baseUrl}/${primaryFolder}/${hash}/${file}`;
    const rawHdUrl = `${baseUrl}/${dataFiles[i] ? 'data' : primaryFolder}/${hash}/${hdFile}`;

    const safeUrl = isAllowedMangaDexImageUrl(rawUrl);
    const safeHdUrl = isAllowedMangaDexImageUrl(rawHdUrl) ?? safeUrl;
    if (!safeUrl || !safeHdUrl) continue;

    pages.push({
      index: pages.length + 1,
      url: safeUrl.toString(),
      proxyUrl: `/api/manga/image?src=${encodeURIComponent(safeUrl.toString())}`,
      hdUrl: safeHdUrl.toString(),
      hdProxyUrl: `/api/manga/image?src=${encodeURIComponent(safeHdUrl.toString())}`,
    });
  }

  const payload: MangaChapterPages = {
    chapterId,
    pages,
    totalPages: pages.length,
  };

  // At-Home server tokens expire in ~15 minutes, so cache for 8 minutes
  setCached(cacheKey, payload, 8 * 60 * 1000);
  return payload;
}
