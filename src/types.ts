export type MediaType = 'ANIME' | 'MANGA';

export type StreamAudioTrack = 'sub' | 'dub-en' | 'dub-hi';

export type ListStatus =
  | 'watching'
  | 'completed'
  | 'planning'
  | 'on_hold'
  | 'dropped'
  | 'rewatching';

export type AppView =
  | 'home'
  | 'daily'
  | 'watch'
  | 'watch-room'
  | 'manga'
  | 'browse'
  | 'detail'
  | 'list'
  | 'social'
  | 'stats'
  | 'profile'
  | 'settings'
  | 'admin';

export interface MediaSummary {
  id: number;
  type: MediaType;
  title: string;
  englishTitle: string | null;
  romajiTitle: string | null;
  nativeTitle: string | null;
  coverImage: string;
  coverColor: string | null;
  bannerImage: string | null;
  averageScore: number | null;
  popularity: number;
  favourites: number;
  releaseYear: number | null;
  season: string | null;
  episodes: number | null;
  chapters: number | null;
  volumes: number | null;
  duration: number | null;
  format: string | null;
  status: string | null;
  genres: string[];
  studios: string[];
  description: string;
  nextAiringEpisode?: {
    episode: number;
    airingAt: number;
    timeUntilAiring: number;
  } | null;
  isCustom?: boolean;
}

export interface CharacterEntry {
  id: number;
  role: string;
  name: string;
  nativeName: string | null;
  image: string | null;
  voiceActors: Array<{
    id: number;
    name: string;
    language: string;
    image: string | null;
  }>;
}

export interface RelationEntry {
  relationType: string;
  id: number;
  type: MediaType;
  title: string;
  coverImage: string;
  format: string | null;
  status: string | null;
  averageScore: number | null;
  releaseYear: number | null;
}

export interface MediaTrailer {
  id: string;
  site: 'youtube' | 'dailymotion';
  thumbnail: string | null;
  embedUrl: string;
  watchUrl: string;
}

export interface StreamingEpisode {
  title: string;
  thumbnail: string | null;
  url: string;
  site: string;
}

export interface StreamingLink {
  id: number;
  site: string;
  url: string;
  color: string | null;
  language: string | null;
  notes: string | null;
  isFree: boolean;
}

export interface WatchCardItem extends MediaSummary {
  trailer: MediaTrailer | null;
  streamingLinks: StreamingLink[];
  streamingEpisodeCount: number;
  hasFreeStream: boolean;
}

export interface WatchPlatformSummary {
  site: string;
  count: number;
  isFree: boolean;
}

export interface WatchHubPayload {
  airingNow: WatchCardItem[];
  trendingWatch: WatchCardItem[];
  topStreamed: WatchCardItem[];
  platforms: WatchPlatformSummary[];
  fetchedAt: string;
}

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

export interface MangaHubPayload {
  trendingManga: MediaSummary[];
  popularManga: MediaSummary[];
  topRatedManga: MediaSummary[];
  releasingManga: MediaSummary[];
  manhwaWebtoons: MediaSummary[];
  completedClassics: MediaSummary[];
  fetchedAt: string;
}

export interface MediaDetail extends MediaSummary {
  synonyms: string[];
  meanScore: number | null;
  source: string | null;
  countryOfOrigin: string | null;
  startDate: string | null;
  endDate: string | null;
  synopsisParagraphs: string[];
  tags: Array<{
    id: number;
    name: string;
    rank: number;
    isMediaSpoiler: boolean;
  }>;
  studioDetails: Array<{
    id: number;
    name: string;
    isMain: boolean;
  }>;
  characters: CharacterEntry[];
  relations: RelationEntry[];
  recommendations: MediaSummary[];
  scoreDistribution: Array<{ score: number; amount: number }>;
  statusDistribution: Array<{ status: string; amount: number }>;
  trailer?: MediaTrailer | null;
  streamingEpisodes?: StreamingEpisode[];
  streamingLinks?: StreamingLink[];
}

export interface FavouriteItem {
  mediaId: number;
  mediaType: MediaType;
  title: string;
  coverImage: string;
  releaseYear: number | null;
  averageScore: number | null;
}

export interface PublicUser {
  id: string;
  username: string;
  email?: string;
  role: 'user' | 'admin';
  status: 'active' | 'suspended';
  emailVerified: boolean;
  avatarUrl: string;
  bannerUrl: string;
  bio: string;
  favourites: FavouriteItem[];
  createdAt: string;
}

export interface ListEntry {
  id: string;
  userId: string;
  mediaId: number;
  mediaType: MediaType;
  title: string;
  coverImage: string;
  genres: string[];
  studios: string[];
  format: string | null;
  totalEpisodes: number | null;
  duration: number | null;
  averageScore: number | null;
  releaseYear: number | null;
  status: ListStatus;
  progress: number;
  score: number;
  notes: string;
  rewatchCount: number;
  updatedAt: string;
}

export interface CustomCollection {
  id: string;
  userId: string;
  name: string;
  description: string;
  isPublic: boolean;
  items: Array<{
    mediaId: number;
    mediaType: MediaType;
    title: string;
    coverImage: string;
    addedAt: string;
  }>;
  createdAt: string;
}

export interface ReviewItem {
  id: string;
  userId: string;
  mediaId: number;
  mediaType: MediaType;
  mediaTitle: string;
  mediaCover: string;
  rating: number;
  summary: string;
  body: string;
  hasSpoilers: boolean;
  likes: string[];
  likesCount?: number;
  viewerLiked?: boolean;
  status: 'published' | 'hidden';
  createdAt: string;
  updatedAt: string;
  author?: PublicUser | null;
}

export interface CommentItem {
  id: string;
  activityId: string;
  userId: string;
  body: string;
  hasSpoilers: boolean;
  createdAt: string;
  author?: PublicUser | null;
}

export interface ActivityItem {
  id: string;
  userId: string;
  kind: 'post' | 'discussion' | 'recommendation' | 'list_update';
  title: string;
  body: string;
  mediaRef?: {
    mediaId: number;
    mediaType: MediaType;
    title: string;
    coverImage: string;
  };
  recommendedMediaRef?: {
    mediaId: number;
    mediaType: MediaType;
    title: string;
    coverImage: string;
  };
  hasSpoilers: boolean;
  likes: string[];
  likesCount?: number;
  viewerLiked?: boolean;
  status: 'visible' | 'hidden';
  createdAt: string;
  author?: PublicUser | null;
  comments: CommentItem[];
}

export interface NotificationItem {
  id: string;
  userId: string;
  actorId: string | null;
  type: 'follow' | 'like' | 'comment' | 'review_like' | 'system';
  message: string;
  linkView?: string;
  linkId?: string;
  read: boolean;
  createdAt: string;
}

export interface UserStatistics {
  totalTracked: number;
  totalAnime: number;
  totalManga: number;
  completedCount: number;
  watchingCount: number;
  planningCount: number;
  onHoldCount: number;
  droppedCount: number;
  rewatchingCount: number;
  totalEpisodesCompleted: number;
  totalChaptersRead: number;
  estimatedWatchMinutes: number;
  estimatedWatchHours: number;
  estimatedWatchDays: number;
  averageRating: number;
  ratedCount: number;
  statusBreakdown: Array<{ status: string; label: string; count: number }>;
  scoreDistribution: Array<{ score: string; count: number }>;
  favouriteGenres: Array<{ genre: string; count: number; avgScore: number }>;
  favouriteStudios: Array<{ studio: string; count: number; avgScore: number }>;
  monthlyActivity: Array<{ month: string; entriesUpdated: number; episodesLogged: number }>;
  yearlyBreakdown: Array<{ year: string; count: number; avgScore: number }>;
}

export interface HomeCatalogData {
  trendingAnime: MediaSummary[];
  popularAnime: MediaSummary[];
  airingAnime: MediaSummary[];
  upcomingAnime: MediaSummary[];
  topRatedAnime: MediaSummary[];
  popularManga: MediaSummary[];
  recentManga: MediaSummary[];
  recommendedAnime: MediaSummary[];
  customCatalog: MediaSummary[];
  fetchedAt: string;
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

export interface BrowseParams {
  search?: string;
  type?: MediaType | '';
  genre?: string;
  year?: string;
  minScore?: string;
  format?: string;
  status?: string;
  studio?: string;
  sort?: string;
  page?: number;
}

export const HERO_FALLBACK_IMAGE = '/src/assets/images/hero_tokyo_dusk_1796928881314.jpg';
export const DEFAULT_AVATAR_IMAGE = '/src/assets/images/avatar_anime_reader_1796928880367.jpg';
export const DEFAULT_BANNER_IMAGE = '/src/assets/images/banner_manga_archive_1796928880710.jpg';

export function formatStatusLabel(status: string | null | undefined): string {
  if (!status) return 'Unknown';
  const map: Record<string, string> = {
    RELEASING: 'Airing',
    FINISHED: 'Finished',
    NOT_YET_RELEASED: 'Upcoming',
    CANCELLED: 'Cancelled',
    HIATUS: 'Hiatus',
    watching: 'Watching',
    completed: 'Completed',
    planning: 'Planning',
    on_hold: 'On Hold',
    dropped: 'Dropped',
    rewatching: 'Rewatching',
  };
  return map[status] ?? status.replace(/_/g, ' ');
}

export function formatMediaFormat(format: string | null | undefined): string {
  if (!format) return 'Series';
  const map: Record<string, string> = {
    TV: 'TV',
    TV_SHORT: 'TV Short',
    MOVIE: 'Film',
    OVA: 'OVA',
    ONA: 'ONA',
    SPECIAL: 'Special',
    MANGA: 'Manga',
    NOVEL: 'Light Novel',
    ONE_SHOT: 'One-Shot',
  };
  return map[format] ?? format;
}
