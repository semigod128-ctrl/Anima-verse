export type MediaType = 'ANIME' | 'MANGA';

export type ListStatus =
  | 'watching'
  | 'completed'
  | 'planning'
  | 'on_hold'
  | 'dropped'
  | 'rewatching';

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
  trailer: MediaTrailer | null;
  streamingEpisodes: StreamingEpisode[];
  streamingLinks: StreamingLink[];
}

export interface UserRecord {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
  passwordSalt: string;
  role: 'user' | 'admin';
  status: 'active' | 'suspended';
  emailVerified: boolean;
  verificationCode: string | null;
  resetToken: string | null;
  resetTokenExpiresAt: number | null;
  avatarUrl: string;
  bannerUrl: string;
  bio: string;
  favourites: Array<{
    mediaId: number;
    mediaType: MediaType;
    title: string;
    coverImage: string;
    releaseYear: number | null;
    averageScore: number | null;
  }>;
  createdAt: string;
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
  favourites: UserRecord['favourites'];
  createdAt: string;
}

export interface SessionRecord {
  tokenHash: string;
  userId: string;
  createdAt: string;
  expiresAt: number;
}

export interface ListEntryRecord {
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

export interface CustomCollectionRecord {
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

export interface ReviewRecord {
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
  status: 'published' | 'hidden';
  createdAt: string;
  updatedAt: string;
}

export interface ActivityRecord {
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
  status: 'visible' | 'hidden';
  createdAt: string;
}

export interface CommentRecord {
  id: string;
  activityId: string;
  userId: string;
  body: string;
  hasSpoilers: boolean;
  createdAt: string;
}

export interface FollowRecord {
  id: string;
  followerId: string;
  followingId: string;
  createdAt: string;
}

export interface NotificationRecord {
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

export interface ReportRecord {
  id: string;
  reporterId: string;
  targetType: 'review' | 'activity' | 'comment' | 'user';
  targetId: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  resolutionNote: string;
  createdAt: string;
}

export interface CustomCatalogRecord extends MediaSummary {
  createdByUserId: string;
  createdAt: string;
}

export interface AdminConfig {
  claimed: boolean;
  passcodeHash: string | null;
  passcodeSalt: string | null;
  claimedByUserId: string | null;
}

export interface DatabaseState {
  adminConfig: AdminConfig;
  users: UserRecord[];
  sessions: SessionRecord[];
  listEntries: ListEntryRecord[];
  collections: CustomCollectionRecord[];
  reviews: ReviewRecord[];
  activities: ActivityRecord[];
  comments: CommentRecord[];
  follows: FollowRecord[];
  notifications: NotificationRecord[];
  reports: ReportRecord[];
  customCatalog: CustomCatalogRecord[];
}
