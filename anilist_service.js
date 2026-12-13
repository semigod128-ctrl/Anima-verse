/** Live AniList GraphQL service for AnimeVerse with TTL caching (pure ESM JavaScript). */

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';

const ANILIST_GENRES = [
  'Action', 'Adventure', 'Comedy', 'Drama', 'Ecchi', 'Fantasy',
  'Horror', 'Mahou Shoujo', 'Mecha', 'Music', 'Mystery', 'Psychological',
  'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller',
];

const POPULAR_STUDIOS = [
  'MAPPA', 'ufotable', 'Kyoto Animation', 'MADHOUSE', 'Wit Studio',
  'Bones', 'A-1 Pictures', 'CloverWorks', 'Production I.G', 'Studio Ghibli',
  'Sunrise', 'Toei Animation', 'Shaft', 'TRIGGER', 'Science SARU',
  'Studio Pierrot', 'White Fox', 'CoMix Wave Films',
];

const ALLOWED_SORTS = new Set([
  'TRENDING_DESC', 'POPULARITY_DESC', 'SCORE_DESC',
  'START_DATE_DESC', 'UPDATED_AT_DESC', 'FAVOURITES_DESC', 'TITLE_ROMAJI',
]);

const ALLOWED_FORMATS = new Set([
  'TV', 'TV_SHORT', 'MOVIE', 'SPECIAL', 'OVA', 'ONA',
  'MANGA', 'NOVEL', 'ONE_SHOT',
]);

const ALLOWED_STATUSES = new Set([
  'FINISHED', 'RELEASING', 'NOT_YET_RELEASED', 'CANCELLED', 'HIATUS',
]);

const cache = new Map();

const MEDIA_CARD_FRAGMENT = `
fragment MediaCardFields on Media {
  id
  type
  title { romaji english native userPreferred }
  coverImage { extraLarge large color }
  bannerImage
  averageScore
  popularity
  favourites
  season
  seasonYear
  startDate { year }
  episodes
  chapters
  volumes
  duration
  format
  status
  genres
  description(asHtml: false)
  studios(isMain: true) { nodes { name } }
  nextAiringEpisode { episode airingAt timeUntilAiring }
}
`;

export class NotFoundError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 404;
  }
}

function decodeHtmlEntities(text) {
  const named = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    mdash: '—',
    ndash: '–',
    hellip: '…',
  };
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, code) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const cp = Number.parseInt(code.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
    }
    if (code.startsWith('#')) {
      const cp = Number.parseInt(code.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
    }
    return named[code.toLowerCase()] ?? match;
  });
}

function stripHtmlToParagraphs(raw) {
  if (!raw || typeof raw !== 'string') return [];
  const text = decodeHtmlEntities(
    raw
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<[^>]+>/g, ''),
  );
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function formatFuzzyDate(d) {
  if (!d || !d.year) return null;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const year = Number(d.year);
  const month = d.month ? Number(d.month) : 0;
  const day = d.day ? Number(d.day) : 0;
  if (month >= 1 && month <= 12 && day >= 1) {
    return `${months[month - 1]} ${day}, ${year}`;
  }
  if (month >= 1 && month <= 12) {
    return `${months[month - 1]} ${year}`;
  }
  return String(year);
}

function normalizeMediaSummary(raw) {
  const titleObj = raw.title || {};
  const preferred =
    titleObj.english ||
    titleObj.romaji ||
    titleObj.userPreferred ||
    titleObj.native ||
    'Untitled';
  const paragraphs = stripHtmlToParagraphs(raw.description);
  const studioNodes = raw.studios?.nodes || [];
  const cover = raw.coverImage || {};
  const startDate = raw.startDate || {};
  const nextEp = raw.nextAiringEpisode;

  return {
    id: Number(raw.id),
    type: raw.type === 'MANGA' ? 'MANGA' : 'ANIME',
    title: preferred,
    englishTitle: titleObj.english || null,
    romajiTitle: titleObj.romaji || null,
    nativeTitle: titleObj.native || null,
    coverImage: cover.extraLarge || cover.large || '',
    coverColor: cover.color || null,
    bannerImage: raw.bannerImage || null,
    averageScore: typeof raw.averageScore === 'number' ? raw.averageScore : null,
    popularity: typeof raw.popularity === 'number' ? raw.popularity : 0,
    favourites: typeof raw.favourites === 'number' ? raw.favourites : 0,
    releaseYear: raw.seasonYear || startDate.year || null,
    season: raw.season || null,
    episodes: typeof raw.episodes === 'number' ? raw.episodes : null,
    chapters: typeof raw.chapters === 'number' ? raw.chapters : null,
    volumes: typeof raw.volumes === 'number' ? raw.volumes : null,
    duration: typeof raw.duration === 'number' ? raw.duration : null,
    format: raw.format || null,
    status: raw.status || null,
    genres: Array.isArray(raw.genres) ? raw.genres : [],
    studios: studioNodes.filter((s) => s && typeof s.name === 'string').map((s) => s.name),
    description: paragraphs.join(' ').slice(0, 320),
    nextAiringEpisode:
      nextEp && typeof nextEp === 'object'
        ? {
            episode: nextEp.episode,
            airingAt: nextEp.airingAt,
            timeUntilAiring: nextEp.timeUntilAiring,
          }
        : null,
  };
}

function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.val;
}

function setCached(key, val, ttlSeconds) {
  if (cache.size > 400) {
    const firstKey = cache.keys().next().value;
    if (firstKey !== undefined) cache.delete(firstKey);
  }
  cache.set(key, { expiresAt: Date.now() + ttlSeconds * 1000, val });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function queryAniList(query, variables, cacheKey, ttlSeconds) {
  const cached = getCached(cacheKey);
  if (cached !== null) return cached;

  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const resp = await fetch(ANILIST_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'AnimeVerse/2.0',
        },
        body: JSON.stringify({ query, variables }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!resp.ok) {
        lastError = new Error(`AniList API returned HTTP ${resp.status}`);
        if (resp.status === 429 && attempt === 0) {
          await sleep(1000);
          continue;
        }
        break;
      }

      const rawJson = await resp.json();
      if (rawJson.errors && !rawJson.data) {
        throw new Error(rawJson.errors[0]?.message || 'AniList query failed');
      }
      if (!rawJson.data || typeof rawJson.data !== 'object') {
        throw new Error('AniList returned an empty payload');
      }
      setCached(cacheKey, rawJson.data, ttlSeconds);
      return rawJson.data;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt === 0) {
        await sleep(500);
        continue;
      }
      break;
    }
  }

  throw lastError || new Error('Unable to reach AniList API');
}

export async function fetchHomeCatalog() {
  const query = `
    ${MEDIA_CARD_FRAGMENT}
    query HomeCatalog {
      trendingAnime: Page(page: 1, perPage: 12) {
        media(type: ANIME, sort: TRENDING_DESC, isAdult: false) { ...MediaCardFields }
      }
      popularAnime: Page(page: 1, perPage: 12) {
        media(type: ANIME, sort: POPULARITY_DESC, isAdult: false) { ...MediaCardFields }
      }
      airingAnime: Page(page: 1, perPage: 12) {
        media(type: ANIME, status: RELEASING, sort: TRENDING_DESC, isAdult: false) { ...MediaCardFields }
      }
      upcomingAnime: Page(page: 1, perPage: 12) {
        media(type: ANIME, status: NOT_YET_RELEASED, sort: POPULARITY_DESC, isAdult: false) { ...MediaCardFields }
      }
      topRatedAnime: Page(page: 1, perPage: 12) {
        media(type: ANIME, sort: SCORE_DESC, isAdult: false) { ...MediaCardFields }
      }
      popularManga: Page(page: 1, perPage: 12) {
        media(type: MANGA, sort: POPULARITY_DESC, isAdult: false) { ...MediaCardFields }
      }
      recentManga: Page(page: 1, perPage: 12) {
        media(type: MANGA, status: RELEASING, sort: TRENDING_DESC, isAdult: false) { ...MediaCardFields }
      }
      recommendedAnime: Page(page: 1, perPage: 12) {
        media(type: ANIME, sort: FAVOURITES_DESC, averageScore_greater: 78, isAdult: false) { ...MediaCardFields }
      }
    }
  `;
  const data = await queryAniList(query, {}, 'home:catalog:v1', 300);
  const sections = [
    'trendingAnime', 'popularAnime', 'airingAnime', 'upcomingAnime',
    'topRatedAnime', 'popularManga', 'recentManga', 'recommendedAnime',
  ];
  const result = {};
  for (const key of sections) {
    result[key] = (data[key]?.media || []).map(normalizeMediaSummary);
  }
  result.fetchedAt = new Date().toISOString();
  return result;
}

export async function fetchDailyFeed() {
  const nowSec = Math.floor(Date.now() / 1000);
  const daySec = 86400;
  const startToday = nowSec - (nowSec % daySec);
  const windowStart = startToday - daySec;
  const windowEnd = startToday + 6 * daySec - 1;

  const query = `
    ${MEDIA_CARD_FRAGMENT}
    query DailyUpdatedFeed($start: Int, $end: Int) {
      page1: Page(page: 1, perPage: 50) {
        airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME) {
          id episode airingAt timeUntilAiring
          media { isAdult ...MediaCardFields }
        }
      }
      page2: Page(page: 2, perPage: 50) {
        airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME) {
          id episode airingAt timeUntilAiring
          media { isAdult ...MediaCardFields }
        }
      }
      recentAnimeUpdates: Page(page: 1, perPage: 12) {
        media(type: ANIME, status: RELEASING, sort: UPDATED_AT_DESC, isAdult: false) { ...MediaCardFields }
      }
      recentMangaUpdates: Page(page: 1, perPage: 12) {
        media(type: MANGA, status: RELEASING, sort: UPDATED_AT_DESC, isAdult: false) { ...MediaCardFields }
      }
    }
  `;

  const data = await queryAniList(
    query,
    { start: windowStart, end: windowEnd },
    `daily:feed:${startToday}`,
    300,
  );

  const rawRows = [
    ...(data.page1?.airingSchedules || []),
    ...(data.page2?.airingSchedules || []),
  ];

  const seen = new Set();
  const schedule = [];
  for (const row of rawRows) {
    const media = row.media;
    if (!row.id || !media || media.isAdult) continue;
    const sid = Number(row.id);
    if (seen.has(sid)) continue;
    seen.add(sid);
    const airingAt = Number(row.airingAt || 0);
    schedule.push({
      scheduleId: sid,
      episode: Number(row.episode || 1),
      airingAt,
      timeUntilAiring: airingAt - nowSec,
      media: normalizeMediaSummary(media),
    });
  }

  return {
    schedule,
    recentAnimeUpdates: (data.recentAnimeUpdates?.media || []).map(normalizeMediaSummary),
    recentMangaUpdates: (data.recentMangaUpdates?.media || []).map(normalizeMediaSummary),
    fetchedAt: new Date().toISOString(),
    windowStart,
    windowEnd,
  };
}

export async function fetchSuggestions(search) {
  const clean = String(search || '').trim();
  if (clean.length < 2) return [];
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
  const data = await queryAniList(query, { search: clean }, `suggest:${clean.toLowerCase()}`, 120);
  return (data.Page?.media || []).map(normalizeMediaSummary);
}

async function searchByStudio(studio, filters) {
  const page = Math.max(1, Number.parseInt(filters.page || '1', 10) || 1);
  const perPage = Math.min(24, Math.max(1, Number.parseInt(filters.perPage || '20', 10) || 20));
  const sortRaw = String(filters.sort || 'POPULARITY_DESC');
  const sort = ALLOWED_SORTS.has(sortRaw) ? sortRaw : 'POPULARITY_DESC';

  const query = `
    ${MEDIA_CARD_FRAGMENT}
    query StudioSearch($studio: String, $page: Int, $perPage: Int, $sort: [MediaSort]) {
      Studio(search: $studio) {
        id name
        media(page: $page, perPage: $perPage, sort: $sort, isMain: true) {
          pageInfo { total currentPage lastPage hasNextPage perPage }
          nodes { ...MediaCardFields }
        }
      }
    }
  `;
  const data = await queryAniList(
    query,
    { studio, page, perPage, sort: [sort] },
    `studio:${studio.toLowerCase()}:${sort}:${page}:${perPage}`,
    300,
  );
  const mediaBlock = data.Studio?.media;
  if (!mediaBlock) {
    return {
      items: [],
      pageInfo: { total: 0, currentPage: page, lastPage: 1, hasNextPage: false, perPage },
    };
  }
  let items = (mediaBlock.nodes || []).map(normalizeMediaSummary);
  const mtype = String(filters.type || '').toUpperCase();
  if (mtype === 'ANIME' || mtype === 'MANGA') {
    items = items.filter((m) => m.type === mtype);
  }
  const genre = String(filters.genre || '').trim();
  if (genre) {
    items = items.filter((m) => m.genres.includes(genre));
  }
  if (filters.year && /^\d+$/.test(String(filters.year))) {
    const yearInt = Number.parseInt(String(filters.year), 10);
    items = items.filter((m) => m.releaseYear === yearInt);
  }
  if (filters.minScore && /^\d+$/.test(String(filters.minScore))) {
    const minScore = Number.parseInt(String(filters.minScore), 10);
    items = items.filter((m) => (m.averageScore || 0) >= minScore);
  }
  const fmt = String(filters.format || '').toUpperCase();
  if (ALLOWED_FORMATS.has(fmt)) {
    items = items.filter((m) => m.format === fmt);
  }
  const status = String(filters.status || '').toUpperCase();
  if (ALLOWED_STATUSES.has(status)) {
    items = items.filter((m) => m.status === status);
  }
  const q = String(filters.search || '').trim().toLowerCase();
  if (q) {
    items = items.filter((m) => m.title.toLowerCase().includes(q));
  }
  return { items, pageInfo: mediaBlock.pageInfo };
}

export async function searchMedia(filters = {}) {
  const studio = String(filters.studio || '').trim();
  if (studio) {
    return searchByStudio(studio, filters);
  }

  const page = Math.max(1, Number.parseInt(filters.page || '1', 10) || 1);
  const perPage = Math.min(24, Math.max(1, Number.parseInt(filters.perPage || '20', 10) || 20));
  const sortRaw = String(filters.sort || 'TRENDING_DESC');
  const sort = ALLOWED_SORTS.has(sortRaw) ? sortRaw : 'TRENDING_DESC';
  const searchQ = String(filters.search || '').trim();

  const variables = {
    page,
    perPage,
    sort: searchQ ? ['SEARCH_MATCH', sort] : [sort],
  };
  if (searchQ) variables.search = searchQ;

  const mediaType = String(filters.type || '').toUpperCase();
  if (mediaType === 'ANIME' || mediaType === 'MANGA') variables.type = mediaType;

  const genre = String(filters.genre || '').trim();
  if (genre) variables.genre = genre;

  if (filters.year !== undefined && /^\d+$/.test(String(filters.year))) {
    const yearInt = Number.parseInt(String(filters.year), 10);
    if (yearInt >= 1950 && yearInt <= 2030) {
      variables.startDateGreater = yearInt * 10000;
      variables.startDateLesser = (yearInt + 1) * 10000;
    }
  }
  if (filters.minScore !== undefined && /^\d+$/.test(String(filters.minScore))) {
    const scoreInt = Number.parseInt(String(filters.minScore), 10);
    if (scoreInt >= 1 && scoreInt <= 100) {
      variables.averageScoreGreater = scoreInt - 1;
    }
  }

  const fmt = String(filters.format || '').toUpperCase();
  if (ALLOWED_FORMATS.has(fmt)) variables.format = fmt;

  const status = String(filters.status || '').toUpperCase();
  if (ALLOWED_STATUSES.has(status)) variables.status = status;

  const query = `
    ${MEDIA_CARD_FRAGMENT}
    query SearchCatalog(
      $page: Int, $perPage: Int, $search: String, $type: MediaType,
      $genre: String, $format: MediaFormat, $status: MediaStatus,
      $startDateGreater: FuzzyDateInt, $startDateLesser: FuzzyDateInt,
      $averageScoreGreater: Int, $sort: [MediaSort]
    ) {
      Page(page: $page, perPage: $perPage) {
        pageInfo { total currentPage lastPage hasNextPage perPage }
        media(
          search: $search, type: $type, genre: $genre, format: $format,
          status: $status, startDate_greater: $startDateGreater,
          startDate_lesser: $startDateLesser, averageScore_greater: $averageScoreGreater,
          sort: $sort, isAdult: false
        ) { ...MediaCardFields }
      }
    }
  `;
  const sortedKeys = Object.keys(variables).sort();
  const cacheKey = `search:${JSON.stringify(variables, sortedKeys)}`;
  const data = await queryAniList(query, variables, cacheKey, 240);
  const pageObj = data.Page || {};
  const items = (pageObj.media || []).map(normalizeMediaSummary);
  return {
    items,
    pageInfo: pageObj.pageInfo || {
      total: items.length,
      currentPage: page,
      lastPage: 1,
      hasNextPage: false,
      perPage,
    },
  };
}

function normalizeTrailer(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const site = String(raw.site || '').toLowerCase();
  const id = String(raw.id || '').trim();
  if (!['youtube', 'dailymotion'].includes(site)) return null;
  if (!/^[a-zA-Z0-9_-]{4,32}$/.test(id)) return null;
  const embedUrl =
    site === 'youtube'
      ? `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`
      : `https://www.dailymotion.com/embed/video/${id}`;
  const watchUrl =
    site === 'youtube'
      ? `https://www.youtube.com/watch?v=${id}`
      : `https://www.dailymotion.com/video/${id}`;
  return {
    id,
    site,
    thumbnail: typeof raw.thumbnail === 'string' && /^https?:\/\//i.test(raw.thumbnail) ? raw.thumbnail : null,
    embedUrl,
    watchUrl,
  };
}

function normalizeStreamingEpisodes(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((ep) => ep && typeof ep.url === 'string' && /^https?:\/\//i.test(ep.url))
    .map((ep, idx) => ({
      index: idx + 1,
      title: String(ep.title || `Episode ${idx + 1}`).slice(0, 180),
      thumbnail: typeof ep.thumbnail === 'string' && /^https?:\/\//i.test(ep.thumbnail) ? ep.thumbnail : '',
      url: ep.url,
      site: String(ep.site || 'Official Stream').slice(0, 60),
    }));
}

const FREE_STREAM_SITES = new Set([
  'youtube',
  'tubi tv',
  'tubi',
  'pluto tv',
  'retrocrush',
  'plex',
  'freevee',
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
  'midnight pulp',
  'wetv',
  'tencent video',
]);

function isFreePlatform(siteName) {
  const low = String(siteName || '').trim().toLowerCase();
  return FREE_STREAM_SITES.has(low) || low.includes('youtube') || low.includes('tubi') || low.includes('pluto');
}

function normalizeStreamingLinks(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter(
      (link) =>
        link &&
        link.type === 'STREAMING' &&
        typeof link.url === 'string' &&
        /^https?:\/\//i.test(link.url),
    )
    .map((link) => {
      const site = String(link.site || 'Streaming').slice(0, 60);
      return {
        id: Number(link.id || 0),
        site,
        url: link.url,
        isFree: isFreePlatform(site),
        color: typeof link.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(link.color) ? link.color : null,
        language: link.language ? String(link.language).slice(0, 40) : null,
        notes: link.notes ? String(link.notes).slice(0, 100) : null,
      };
    })
    .sort((a, b) => Number(b.isFree) - Number(a.isFree));
}

function normalizeWatchCard(raw) {
  const base = normalizeMediaSummary(raw);
  const streamingLinks = normalizeStreamingLinks(raw.externalLinks);
  const streamingEpisodes = normalizeStreamingEpisodes(raw.streamingEpisodes);
  const trailer = normalizeTrailer(raw.trailer);
  const platforms = [...new Set([
    ...streamingLinks.map((l) => l.site),
    ...streamingEpisodes.map((e) => e.site),
  ])];
  const freePlatforms = [...new Set(streamingLinks.filter((l) => l.isFree).map((l) => l.site))];
  return {
    ...base,
    trailer,
    streamingLinks,
    streamingEpisodesCount: streamingEpisodes.length,
    latestEpisodeThumb: streamingEpisodes.length ? streamingEpisodes[streamingEpisodes.length - 1].thumbnail : '',
    platforms,
    freePlatforms,
    hasFreeStream: freePlatforms.length > 0 || Boolean(trailer),
  };
}

export async function fetchWatchHub() {
  const query = `
    ${MEDIA_CARD_FRAGMENT}
    fragment WatchExtras on Media {
      trailer { id site thumbnail }
      streamingEpisodes { title thumbnail url site }
      externalLinks { id url site type color language notes }
    }
    query WatchHub {
      airingNow: Page(page: 1, perPage: 16) {
        media(type: ANIME, status: RELEASING, sort: TRENDING_DESC, isAdult: false) {
          ...MediaCardFields
          ...WatchExtras
        }
      }
      trendingWatch: Page(page: 1, perPage: 16) {
        media(type: ANIME, sort: TRENDING_DESC, isAdult: false) {
          ...MediaCardFields
          ...WatchExtras
        }
      }
      topStreamed: Page(page: 1, perPage: 16) {
        media(type: ANIME, sort: POPULARITY_DESC, isAdult: false) {
          ...MediaCardFields
          ...WatchExtras
        }
      }
    }
  `;
  const data = await queryAniList(query, {}, 'watch:hub:v2', 300);
  const airingNow = (data.airingNow?.media || []).map(normalizeWatchCard);
  const trendingWatch = (data.trendingWatch?.media || []).map(normalizeWatchCard);
  const topStreamed = (data.topStreamed?.media || []).map(normalizeWatchCard);

  const platformCounts = new Map();
  for (const item of [...airingNow, ...trendingWatch, ...topStreamed]) {
    for (const p of item.platforms) {
      platformCounts.set(p, (platformCounts.get(p) || 0) + 1);
    }
  }
  const platforms = [...platformCounts.entries()]
    .map(([name, count]) => ({ name, count, isFree: isFreePlatform(name) }))
    .sort((a, b) => Number(b.isFree) - Number(a.isFree) || b.count - a.count)
    .slice(0, 10);

  return {
    airingNow,
    trendingWatch,
    topStreamed,
    platforms,
    fetchedAt: new Date().toISOString(),
  };
}

export async function fetchMediaDetail(mediaId) {
  const query = `
    ${MEDIA_CARD_FRAGMENT}
    query MediaDetail($id: Int) {
      Media(id: $id, isAdult: false) {
        ...MediaCardFields
        synonyms meanScore source countryOfOrigin
        startDate { year month day }
        endDate { year month day }
        trailer { id site thumbnail }
        streamingEpisodes { title thumbnail url site }
        externalLinks { id url site type color language notes }
        tags { id name rank isMediaSpoiler }
        allStudios: studios { edges { isMain node { id name } } }
        characters(sort: [ROLE, RELEVANCE, ID], perPage: 16) {
          edges {
            role
            node { id name { full native } image { large } }
            voiceActors(sort: [RELEVANCE, ID]) {
              id name { full } languageV2 image { large }
            }
          }
        }
        relations {
          edges {
            relationType(version: 2)
            node {
              id type title { english romaji userPreferred }
              coverImage { large } format status averageScore seasonYear startDate { year }
            }
          }
        }
        recommendations(sort: RATING_DESC, perPage: 8) {
          nodes { mediaRecommendation { ...MediaCardFields } }
        }
        stats {
          scoreDistribution { score amount }
          statusDistribution { status amount }
        }
      }
    }
  `;
  const data = await queryAniList(query, { id: mediaId }, `detail:v2:${mediaId}`, 600);
  const raw = data.Media;
  if (!raw) throw new NotFoundError('Title not found on AniList');

  const base = normalizeMediaSummary(raw);
  const studioDetails = (raw.allStudios?.edges || []).map((edge) => ({
    id: Number(edge?.node?.id || 0),
    name: String(edge?.node?.name || ''),
    isMain: Boolean(edge?.isMain),
  }));

  const characters = (raw.characters?.edges || []).map((edge) => {
    const node = edge.node || {};
    const voiceActors = (edge.voiceActors || [])
      .filter((va) => va.languageV2 === 'Japanese' || va.languageV2 === 'English')
      .slice(0, 2)
      .map((va) => ({
        id: Number(va.id || 0),
        name: String(va.name?.full || 'Unknown'),
        language: String(va.languageV2 || 'Japanese'),
        image: va.image?.large || null,
      }));
    return {
      id: Number(node.id || 0),
      role: String(edge.role || 'SUPPORTING'),
      name: String(node.name?.full || 'Unknown'),
      nativeName: node.name?.native || null,
      image: node.image?.large || null,
      voiceActors,
    };
  });

  const relations = [];
  for (const edge of raw.relations?.edges || []) {
    const node = edge.node || {};
    if (!node.id) continue;
    const t = node.title || {};
    relations.push({
      relationType: String(edge.relationType || 'OTHER'),
      id: Number(node.id),
      type: node.type === 'MANGA' ? 'MANGA' : 'ANIME',
      title: t.english || t.romaji || t.userPreferred || 'Untitled',
      coverImage: node.coverImage?.large || '',
      format: node.format || null,
      status: node.status || null,
      averageScore: node.averageScore ?? null,
      releaseYear: node.seasonYear || node.startDate?.year || null,
    });
  }

  const recommendations = (raw.recommendations?.nodes || [])
    .filter((node) => node && node.mediaRecommendation)
    .map((node) => normalizeMediaSummary(node.mediaRecommendation));

  return {
    ...base,
    trailer: normalizeTrailer(raw.trailer),
    streamingEpisodes: normalizeStreamingEpisodes(raw.streamingEpisodes),
    streamingLinks: normalizeStreamingLinks(raw.externalLinks),
    studios: studioDetails.filter((s) => s.isMain).map((s) => s.name),
    synonyms: (raw.synonyms || []).filter(Boolean),
    meanScore: raw.meanScore ?? null,
    source: raw.source || null,
    countryOfOrigin: raw.countryOfOrigin || null,
    startDate: formatFuzzyDate(raw.startDate),
    endDate: formatFuzzyDate(raw.endDate),
    synopsisParagraphs: stripHtmlToParagraphs(raw.description),
    tags: (raw.tags || []).slice(0, 14).map((t) => ({
      id: Number(t.id || 0),
      name: String(t.name || ''),
      rank: Number(t.rank || 0),
      isMediaSpoiler: Boolean(t.isMediaSpoiler),
    })),
    studioDetails,
    characters,
    relations,
    recommendations,
    scoreDistribution: raw.stats?.scoreDistribution || [],
    statusDistribution: raw.stats?.statusDistribution || [],
  };
}

export function getMeta() {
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
