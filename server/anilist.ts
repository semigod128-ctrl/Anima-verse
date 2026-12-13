import { stripHtmlToParagraphs } from './security.ts';
import type { MediaDetail, MediaSummary, MediaType } from './types.ts';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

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

function getCached<T>(key: string): T | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    cache.delete(key);
    return null;
  }
  return hit.value as T;
}

function setCached<T>(key: string, value: T, ttlMs: number): void {
  if (cache.size > 400) {
    const firstKey = cache.keys().next().value;
    if (firstKey) cache.delete(firstKey);
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

async function queryAniList<T>(
  query: string,
  variables: Record<string, unknown>,
  cacheKey: string,
  ttlMs: number,
): Promise<T> {
  const cached = getCached<T>(cacheKey);
  if (cached) return cached;

  const existing = inflight.get(cacheKey);
  if (existing) return existing as Promise<T>;

  const run = (async () => {
    let attempt = 0;
    let lastError: Error | null = null;

    while (attempt < 2) {
      attempt += 1;
      try {
        const response = await fetch(ANILIST_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ query, variables }),
          signal: AbortSignal.timeout(12000),
        });

        if (response.status === 429 && attempt < 2) {
          const retryAfter = Number(response.headers.get('Retry-After') || '1');
          const waitMs = Math.min(Math.max(retryAfter * 1000, 750), 2500);
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }

        if (!response.ok) {
          const text = await response.text().catch(() => '');
          throw new Error(`AniList API returned HTTP ${response.status}${text ? `: ${text.slice(0, 140)}` : ''}`);
        }

        const json = (await response.json()) as { data?: T; errors?: Array<{ message: string }> };
        if (json.errors?.length && !json.data) {
          throw new Error(json.errors[0].message || 'AniList GraphQL query failed');
        }
        if (!json.data) {
          throw new Error('AniList returned an empty payload');
        }

        setCached(cacheKey, json.data, ttlMs);
        return json.data;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error('AniList request failed');
        if (attempt >= 2) break;
      }
    }

    throw lastError ?? new Error('Unable to reach AniList API');
  })();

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
      trendingAnime: Page(page: 1, perPage: 12) {
        media(type: ANIME, sort: TRENDING_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      popularAnime: Page(page: 1, perPage: 12) {
        media(type: ANIME, sort: POPULARITY_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      airingAnime: Page(page: 1, perPage: 12) {
        media(type: ANIME, status: RELEASING, sort: TRENDING_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      upcomingAnime: Page(page: 1, perPage: 12) {
        media(type: ANIME, status: NOT_YET_RELEASED, sort: POPULARITY_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      topRatedAnime: Page(page: 1, perPage: 12) {
        media(type: ANIME, sort: SCORE_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      popularManga: Page(page: 1, perPage: 12) {
        media(type: MANGA, sort: POPULARITY_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      recentManga: Page(page: 1, perPage: 12) {
        media(type: MANGA, status: RELEASING, sort: TRENDING_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      recommendedAnime: Page(page: 1, perPage: 12) {
        media(type: ANIME, sort: FAVOURITES_DESC, averageScore_greater: 78, isAdult: false) {
          ...MediaCardFields
        }
      }
    }
  `;

  const data = await queryAniList<Record<string, { media: any[] }>>(
    query,
    {},
    'home:catalog:v1',
    5 * 60 * 1000,
  );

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
    2 * 60 * 1000,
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
  }>(query, variables, cacheKey, 4 * 60 * 1000);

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
      }
    }
  `;

  const data = await queryAniList<{ Media: any }>(
    query,
    { id: mediaId },
    `detail:${mediaId}`,
    10 * 60 * 1000,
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
      page2: Page(page: 2, perPage: 50) {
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
      recentAnimeUpdates: Page(page: 1, perPage: 12) {
        media(type: ANIME, status: RELEASING, sort: UPDATED_AT_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
      recentMangaUpdates: Page(page: 1, perPage: 12) {
        media(type: MANGA, status: RELEASING, sort: UPDATED_AT_DESC, isAdult: false) {
          ...MediaCardFields
        }
      }
    }
  `;

  // Cache key includes current UTC day so the feed refreshes daily + 5-min TTL for live countdown freshness
  const cacheKey = `daily:feed:${startOfTodayUtc}`;
  const data = await queryAniList<{
    page1?: { airingSchedules?: any[] };
    page2?: { airingSchedules?: any[] };
    recentAnimeUpdates?: { media?: any[] };
    recentMangaUpdates?: { media?: any[] };
  }>(query, { start: windowStart, end: windowEnd }, cacheKey, 5 * 60 * 1000);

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
