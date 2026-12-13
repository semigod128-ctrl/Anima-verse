import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  BookOpen,
  ExternalLink,
  Eye,
  EyeOff,
  Flag,
  FolderPlus,
  Heart,
  Play,
  Star,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { MediaCard } from '../components/MediaCard.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import {
  addCollectionItem,
  createReport,
  createReview,
  deleteReview,
  getCustomCatalogItemById,
  getMediaReviews,
  getUserCollections,
  toggleReviewLike,
  toggleUserFavourite,
} from '../lib/firestoreService.ts';
import {
  DEFAULT_AVATAR_IMAGE,
  formatMediaFormat,
  formatStatusLabel,
  HERO_FALLBACK_IMAGE,
  type CustomCollection,
  type ListEntry,
  type MediaDetail,
  type MediaSummary,
  type ReviewItem,
  type StreamAudioTrack,
} from '../types.ts';

interface MediaDetailPageProps {
  mediaId: number;
  onBack: () => void;
  onSelectMedia: (id: number) => void;
  onWatchMedia: (mediaId: number, episode?: number, audio?: StreamAudioTrack) => void;
  onReadManga: (media: MediaSummary, initialChapter?: number) => void;
  onQuickTrack: (media: MediaSummary) => void;
  onSelectProfile: (username: string) => void;
  refreshSignal: number;
}

interface DetailResponse {
  media: MediaDetail;
  community: {
    trackedCount: number;
    ratedCount: number;
    averageScore: number | null;
    reviews: ReviewItem[];
  };
  viewerState: {
    listEntry: ListEntry | null;
    isFavourite: boolean;
  };
}

export function MediaDetailPage({
  mediaId,
  onBack,
  onSelectMedia,
  onWatchMedia,
  onReadManga,
  onQuickTrack,
  onSelectProfile,
  refreshSignal,
}: MediaDetailPageProps) {
  const { user, myListMap, openAuthModal, refreshUser } = useAuth();
  const [data, setData] = useState<DetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'characters' | 'reviews'>('overview');
  const [showSpoilerTags, setShowSpoilerTags] = useState(false);
  const [revealedSpoilers, setRevealedSpoilers] = useState<Set<string>>(new Set());

  // Collections picker
  const [collections, setCollections] = useState<CustomCollection[]>([]);
  const [collectionMenuOpen, setCollectionMenuOpen] = useState(false);
  const [collectionFeedback, setCollectionFeedback] = useState<string | null>(null);

  // Review composer
  const [reviewRating, setReviewRating] = useState(8);
  const [reviewSummary, setReviewSummary] = useState('');
  const [reviewBody, setReviewBody] = useState('');
  const [reviewSpoilers, setReviewSpoilers] = useState(false);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  // Report modal inline
  const [reportingReviewId, setReportingReviewId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportMessage, setReportMessage] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let mediaDetail: MediaDetail;
      if (mediaId >= 90000000) {
        const custom = await getCustomCatalogItemById(mediaId);
        if (!custom) throw new Error('Custom catalog title not found.');
        mediaDetail = {
          ...custom,
          synonyms: [],
          meanScore: custom.averageScore,
          source: 'ORIGINAL',
          countryOfOrigin: 'JP',
          startDate: custom.releaseYear ? String(custom.releaseYear) : null,
          endDate: null,
          synopsisParagraphs: custom.description ? [custom.description] : [],
          tags: [],
          studioDetails: custom.studios.map((name, idx) => ({
            id: idx + 1,
            name,
            isMain: idx === 0,
          })),
          characters: [],
          relations: [],
          recommendations: [],
          scoreDistribution: [],
          statusDistribution: [],
        };
      } else {
        const res = await apiRequest<DetailResponse>(`/api/anilist/media/${mediaId}`);
        if (!res?.media) {
          throw new Error('Could not load title details from AniList.');
        }
        mediaDetail = res.media;
      }

      const reviews = await getMediaReviews(mediaId, user?.id).catch(() => [] as ReviewItem[]);
      const ratedCount = reviews.length;
      const averageScore =
        ratedCount > 0
          ? Number((reviews.reduce((sum, r) => sum + r.rating, 0) / ratedCount).toFixed(1))
          : null;
      const listEntry = myListMap.get(mediaId) ?? null;
      const isFavourite = Boolean(user?.favourites?.some((f) => f.mediaId === mediaId));

      setData({
        media: mediaDetail,
        community: {
          trackedCount: reviews.length + (listEntry ? 1 : 0),
          ratedCount,
          averageScore,
          reviews,
        },
        viewerState: {
          listEntry,
          isFavourite,
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load title details');
    } finally {
      setLoading(false);
    }
  }, [mediaId, user?.id, user?.favourites, myListMap]);

  useEffect(() => {
    void loadDetail();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [loadDetail, refreshSignal]);

  useEffect(() => {
    if (!user) {
      setCollections([]);
      return;
    }
    void getUserCollections(user.id)
      .then(setCollections)
      .catch(() => setCollections([]));
  }, [user]);

  const handleToggleFavourite = async () => {
    if (!user || !data) {
      openAuthModal('login');
      return;
    }
    try {
      const isFavourite = await toggleUserFavourite(user.id, {
        mediaId: data.media.id,
        mediaType: data.media.type,
        title: data.media.title,
        coverImage: data.media.coverImage,
        releaseYear: data.media.releaseYear,
        averageScore: data.media.averageScore,
      });
      setData((prev) =>
        prev
          ? { ...prev, viewerState: { ...prev.viewerState, isFavourite } }
          : prev,
      );
      await refreshUser();
    } catch {
      // ignore
    }
  };

  const handleAddToCollection = async (collectionId: string) => {
    if (!user || !data) return;
    try {
      await addCollectionItem(user.id, collectionId, {
        mediaId: data.media.id,
        mediaType: data.media.type,
        title: data.media.title,
        coverImage: data.media.coverImage,
      });
      setCollectionMenuOpen(false);
      setCollectionFeedback('Added to collection.');
      const updatedCols = await getUserCollections(user.id).catch(() => collections);
      setCollections(updatedCols);
      window.setTimeout(() => setCollectionFeedback(null), 2500);
    } catch {
      setCollectionFeedback('Could not update collection.');
    }
  };

  const handleSubmitReview = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !data) {
      openAuthModal('login');
      return;
    }
    setReviewSubmitting(true);
    setReviewError(null);
    try {
      await createReview(user.id, user, {
        mediaId: data.media.id,
        mediaType: data.media.type,
        mediaTitle: data.media.title,
        mediaCover: data.media.coverImage,
        rating: reviewRating,
        summary: reviewSummary,
        body: reviewBody,
        hasSpoilers: reviewSpoilers,
      });
      setReviewSummary('');
      setReviewBody('');
      setReviewSpoilers(false);
      await loadDetail();
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Failed to publish review');
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleLikeReview = async (rev: ReviewItem) => {
    if (!user || !data) {
      openAuthModal('login');
      return;
    }
    try {
      const res = await toggleReviewLike(
        rev.id,
        user.id,
        user.username,
        rev.userId,
        data.media.title,
        data.media.id,
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              community: {
                ...prev.community,
                reviews: prev.community.reviews.map((r) =>
                  r.id === rev.id
                    ? {
                        ...r,
                        viewerLiked: res.liked,
                        likesCount: Math.max(0, (r.likesCount ?? r.likes.length) + res.delta),
                        likes: res.liked ? [user.id] : [],
                      }
                    : r,
                ),
              },
            }
          : prev,
      );
    } catch {
      // ignore
    }
  };

  const handleDeleteReview = async (reviewId: string) => {
    try {
      await deleteReview(reviewId);
      await loadDetail();
    } catch {
      // ignore
    }
  };

  const handleSubmitReport = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !reportingReviewId) return;
    try {
      await createReport(user.id, user.username, {
        targetType: 'review',
        targetId: reportingReviewId,
        reason: reportReason,
      });
      setReportingReviewId(null);
      setReportReason('');
      setReportMessage('Report submitted for moderator review.');
      window.setTimeout(() => setReportMessage(null), 3000);
    } catch {
      setReportMessage('Unable to submit report.');
    }
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-6">
        <div className="h-64 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-8 w-80 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-28 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <p className="text-lg font-semibold text-slate-900 dark:text-white">
          {error ?? 'Title not found'}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 px-4 py-2 rounded-lg bg-rose-600 text-white text-sm font-medium cursor-pointer"
        >
          Back to Discovery
        </button>
      </div>
    );
  }

  const { media, community, viewerState } = data;
  const visibleTags = showSpoilerTags
    ? media.tags
    : media.tags.filter((t) => !t.isMediaSpoiler);
  const spoilerTagCount = media.tags.filter((t) => t.isMediaSpoiler).length;

  return (
    <div className="pb-16">
      {/* Top Banner */}
      <div className="relative h-56 sm:h-72 lg:h-80 w-full overflow-hidden bg-slate-950 border-b border-slate-200 dark:border-slate-800">
        <img
          src={media.bannerImage || HERO_FALLBACK_IMAGE}
          alt={media.title}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-50 dark:from-[#0B0F17] via-slate-950/35 to-transparent" />
        <div className="absolute top-4 left-4 sm:left-6">
          <button
            type="button"
            onClick={onBack}
            className="h-9 px-3.5 rounded-lg bg-slate-950/75 hover:bg-slate-900 border border-white/15 text-white text-xs font-medium inline-flex items-center gap-1.5 backdrop-blur-sm cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
        </div>
      </div>

      {/* Main Header Profile */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 -mt-24 sm:-mt-28 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Cover + Actions */}
          <div className="md:col-span-3 lg:col-span-3 space-y-3">
            <div className="aspect-[2/3] w-44 md:w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-xl bg-slate-200 dark:bg-slate-900">
              {media.coverImage ? (
                <img
                  src={media.coverImage}
                  alt={media.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs text-slate-500 p-4 text-center">
                  {media.title}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2">
              {media.type === 'ANIME' && (
                <button
                  type="button"
                  onClick={() =>
                    onWatchMedia(
                      media.id,
                      viewerState.listEntry
                        ? Math.max(1, viewerState.listEntry.progress + 1)
                        : 1,
                    )
                  }
                  className="w-full h-10 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Open Free Watch Room
                </button>
              )}

              {media.type === 'MANGA' && (
                <button
                  type="button"
                  onClick={() =>
                    onReadManga(
                      media,
                      viewerState.listEntry && viewerState.listEntry.progress > 0
                        ? viewerState.listEntry.progress
                        : undefined,
                    )
                  }
                  className="w-full h-10 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <BookOpen className="w-4 h-4" />
                  {viewerState.listEntry && viewerState.listEntry.progress > 0
                    ? `Resume Ch. ${viewerState.listEntry.progress}`
                    : 'Open Manga Reader'}
                </button>
              )}

              <button
                type="button"
                onClick={() => onQuickTrack(media)}
                className="w-full h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121824] text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <BookmarkPlus className="w-4 h-4" />
                {viewerState.listEntry
                  ? `${formatStatusLabel(viewerState.listEntry.status)} · ${viewerState.listEntry.progress}`
                  : 'Add to List'}
              </button>

              <div className="grid grid-cols-2 gap-2 relative">
                <button
                  type="button"
                  onClick={handleToggleFavourite}
                  className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    viewerState.isFavourite
                      ? 'border-rose-500 bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121824] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${viewerState.isFavourite ? 'fill-current' : ''}`} />
                  {viewerState.isFavourite ? 'Favourited' : 'Favourite'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!user) {
                      openAuthModal('login');
                      return;
                    }
                    setCollectionMenuOpen((o) => !o);
                  }}
                  className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121824] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  Collect
                </button>

                {collectionMenuOpen && (
                  <div className="absolute left-0 right-0 top-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121824] shadow-xl p-2 z-20">
                    {collections.length === 0 ? (
                      <p className="p-2 text-xs text-slate-500 dark:text-slate-400">
                        Create a custom collection in My List first.
                      </p>
                    ) : (
                      collections.map((col) => (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() => handleAddToCollection(col.id)}
                          className="w-full text-left px-2.5 py-2 rounded-lg text-xs text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {col.name} ({col.items.length})
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              {collectionFeedback && (
                <p className="text-xs text-emerald-600 dark:text-emerald-400 text-center">
                  {collectionFeedback}
                </p>
              )}
            </div>
          </div>

          {/* Title & Metadata Column */}
          <div className="md:col-span-9 lg:col-span-9 md:pt-20 space-y-5">
            <div>
              <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-slate-950 dark:text-white">
                {media.title}
              </h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                {media.romajiTitle && media.romajiTitle !== media.title && (
                  <span>{media.romajiTitle}</span>
                )}
                {media.nativeTitle && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{media.nativeTitle}</span>
                  </>
                )}
                {media.synonyms.slice(0, 2).map((syn) => (
                  <span key={syn}>· {syn}</span>
                ))}
              </div>
            </div>

            {/* Clean Key Stats Row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-slate-200 dark:border-slate-800">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">AniList Score</p>
                <p className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-950 dark:text-white inline-flex items-center gap-1.5">
                  <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                  {media.averageScore ? `${(media.averageScore / 10).toFixed(1)} / 10` : 'N/A'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Community Rating</p>
                <p className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
                  {community.averageScore ? `${community.averageScore} / 10` : 'No ratings'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {community.trackedCount} tracked locally
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {media.type === 'MANGA' ? 'Chapters / Vols' : 'Episodes / Length'}
                </p>
                <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-950 dark:text-white">
                  {media.type === 'MANGA'
                    ? `${media.chapters ?? '?'} ch · ${media.volumes ?? '?'} vol`
                    : `${media.episodes ?? '?'} eps · ${media.duration ?? 24}m`}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Release & Status</p>
                <p className="mt-1 text-base font-semibold text-slate-950 dark:text-white">
                  {formatStatusLabel(media.status)}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {media.startDate ?? media.releaseYear ?? 'TBA'} · {formatMediaFormat(media.format)}
                </p>
              </div>
            </div>

            {/* Metadata Details Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm">
              <div className="flex gap-2">
                <span className="text-slate-500 dark:text-slate-400 shrink-0">Genres:</span>
                <span className="text-slate-900 dark:text-slate-100">
                  {media.genres.join(' · ') || '—'}
                </span>
              </div>
              <div className="flex gap-2">
                <span className="text-slate-500 dark:text-slate-400 shrink-0">Studio:</span>
                <span className="text-slate-900 dark:text-slate-100">
                  {media.studioDetails.length > 0
                    ? media.studioDetails
                        .filter((s) => s.isMain)
                        .map((s) => s.name)
                        .join(', ') || media.studioDetails[0].name
                    : '—'}
                </span>
              </div>
              <div className="flex gap-2">
                <span className="text-slate-500 dark:text-slate-400 shrink-0">Source:</span>
                <span className="text-slate-900 dark:text-slate-100">
                  {media.source ? media.source.replace(/_/g, ' ') : '—'}
                </span>
              </div>
              <div className="flex gap-2">
                <span className="text-slate-500 dark:text-slate-400 shrink-0">Popularity:</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {media.popularity.toLocaleString()} fans
                </span>
              </div>
            </div>

            {/* Section Tabs */}
            <div className="flex items-center gap-1 pt-2 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
              {[
                { id: 'overview', label: 'Overview & Relations' },
                { id: 'characters', label: `Characters & Cast (${media.characters.length})` },
                { id: 'reviews', label: `Community Reviews (${community.reviews.length})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as typeof activeTab)}
                  className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeTab === tab.id
                      ? 'border-rose-600 text-rose-600 dark:text-rose-400'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* TAB 1: OVERVIEW */}
            {activeTab === 'overview' && (
              <div className="space-y-10 pt-2">
                <section>
                  <h2 className="text-lg font-bold text-slate-950 dark:text-white mb-3">
                    Synopsis
                  </h2>
                  <div className="space-y-3 text-sm sm:text-[15px] leading-relaxed text-slate-700 dark:text-slate-300 max-w-3xl">
                    {media.synopsisParagraphs.length > 0 ? (
                      media.synopsisParagraphs.map((para, i) => <p key={i}>{para}</p>)
                    ) : (
                      <p>No synopsis available yet.</p>
                    )}
                  </div>
                </section>

                {/* Free Watch & Official Streaming */}
                {media.type === 'ANIME' && (
                  <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                          Watch Free &amp; Official Streaming
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          100% free cinema room with Sub (JP), English Dub, and Hindi Dub streaming channels plus built-in HTML5 player.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {(
                          [
                            { id: 'sub', label: 'Watch Sub' },
                            { id: 'dub-en', label: 'English Dub' },
                            { id: 'dub-hi', label: 'Hindi Dub' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              onWatchMedia(
                                media.id,
                                viewerState.listEntry
                                  ? Math.max(1, viewerState.listEntry.progress + 1)
                                  : 1,
                                opt.id,
                              )
                            }
                            className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                              opt.id === 'sub'
                                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                                : 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-rose-500/60 text-slate-800 dark:text-slate-100'
                            }`}
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <a
                        href={`https://www.youtube.com/results?search_query=${encodeURIComponent(
                          `${media.title} official anime episode 1`,
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-9 px-3.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                      >
                        <span>YouTube Official Free</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>

                      {[...(media.streamingLinks ?? [])]
                        .sort((a, b) => Number(b.isFree) - Number(a.isFree))
                        .filter((link) => {
                          try {
                            const u = new URL(link.url);
                            return u.protocol === 'https:' || u.protocol === 'http:';
                          } catch {
                            return false;
                          }
                        })
                        .map((link) => (
                          <a
                            key={link.id}
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`h-9 px-3.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                              link.isFree
                                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15'
                                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-rose-500/50'
                            }`}
                          >
                            <span>
                              {link.site}
                              {link.isFree ? ' · Free' : ''}
                            </span>
                            <ExternalLink className="w-3.5 h-3.5 opacity-75" />
                          </a>
                        ))}
                    </div>
                  </section>
                )}

                {/* Immersive Manga Reader Card */}
                {media.type === 'MANGA' && (
                  <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                          Immersive Manga Reader
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Chapter selection, single-page / double-spread / vertical strip modes, and automatic reading progress sync.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onReadManga(
                            media,
                            viewerState.listEntry && viewerState.listEntry.progress > 0
                              ? viewerState.listEntry.progress
                              : undefined,
                          )
                        }
                        className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        {viewerState.listEntry && viewerState.listEntry.progress > 0
                          ? `Continue Chapter ${viewerState.listEntry.progress}`
                          : 'Start Reading Free'}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800/80">
                      <span>
                        Progress:{' '}
                        <strong className="text-slate-950 dark:text-white">
                          {viewerState.listEntry?.progress ?? 0} / {media.chapters ?? '?'} chapters
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans">RTL &amp; LTR support</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans">Keyboard &amp; click page-flip</span>
                    </div>
                  </section>
                )}

                {/* Tags */}
                {media.tags.length > 0 && (
                  <section>
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                        Themes & Tags
                      </h2>
                      {spoilerTagCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowSpoilerTags((v) => !v)}
                          className="text-xs font-medium text-rose-600 dark:text-rose-400 inline-flex items-center gap-1 cursor-pointer"
                        >
                          {showSpoilerTags ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          {showSpoilerTags
                            ? 'Hide spoiler tags'
                            : `Reveal ${spoilerTagCount} spoiler tags`}
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                      {visibleTags.map((tag) => (
                        <div
                          key={tag.id}
                          className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-xs"
                        >
                          <span
                            className={`truncate ${
                              tag.isMediaSpoiler
                                ? 'text-rose-600 dark:text-rose-400 font-medium'
                                : 'text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {tag.name}
                          </span>
                          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 ml-2">
                            {tag.rank}%
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Related Anime / Sequels / Prequels */}
                {media.relations.length > 0 && (
                  <section>
                    <h2 className="text-lg font-bold text-slate-950 dark:text-white mb-4">
                      Related Titles, Sequels & Prequels
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {media.relations.slice(0, 9).map((rel) => (
                        <button
                          key={`${rel.relationType}-${rel.id}`}
                          type="button"
                          onClick={() => onSelectMedia(rel.id)}
                          className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] hover:border-rose-500/60 text-left transition-colors cursor-pointer"
                        >
                          <img
                            src={rel.coverImage}
                            alt={rel.title}
                            referrerPolicy="no-referrer"
                            className="w-12 h-16 rounded-md object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
                          />
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                              {rel.relationType.replace(/_/g, ' ')}
                            </p>
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 line-clamp-2 mt-0.5">
                              {rel.title}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                              {formatMediaFormat(rel.format)} · {rel.releaseYear ?? 'TBA'}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* AniList Global Score Distribution */}
                {media.scoreDistribution.length > 0 && (
                  <section>
                    <h2 className="text-lg font-bold text-slate-950 dark:text-white mb-4">
                      Global Score Distribution
                    </h2>
                    <div className="h-52 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={media.scoreDistribution}>
                          <XAxis dataKey="score" stroke="#64748b" fontSize={12} />
                          <YAxis stroke="#64748b" fontSize={11} width={48} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#0f172a',
                              border: '1px solid #1e293b',
                              borderRadius: '8px',
                              color: '#f8fafc',
                              fontSize: '12px',
                            }}
                          />
                          <Bar dataKey="amount" name="Ratings" fill="#e11d48" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </section>
                )}

                {/* Recommendations */}
                {media.recommendations.length > 0 && (
                  <section>
                    <h2 className="text-lg font-bold text-slate-950 dark:text-white mb-4">
                      Recommended If You Like This
                    </h2>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                      {media.recommendations.slice(0, 4).map((rec) => (
                        <MediaCard
                          key={rec.id}
                          media={rec}
                          onSelect={onSelectMedia}
                          onQuickTrack={onQuickTrack}
                          onReadManga={onReadManga}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}

            {/* TAB 2: CHARACTERS & VOICE ACTORS */}
            {activeTab === 'characters' && (
              <div className="pt-2">
                {media.characters.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400 py-8">
                    No character or voice cast records listed for this title.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                    {media.characters.map((char) => {
                      const primaryVA = char.voiceActors[0];
                      return (
                        <div
                          key={char.id}
                          className="flex items-center justify-between gap-4 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <img
                              src={char.image || DEFAULT_AVATAR_IMAGE}
                              alt={char.name}
                              referrerPolicy="no-referrer"
                              className="w-12 h-16 rounded-lg object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                {char.name}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                {char.role}
                                {char.nativeName ? ` · ${char.nativeName}` : ''}
                              </p>
                            </div>
                          </div>

                          {primaryVA && (
                            <div className="flex items-center gap-3 text-right min-w-0">
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
                                  {primaryVA.name}
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                  {primaryVA.language}
                                </p>
                              </div>
                              <img
                                src={primaryVA.image || DEFAULT_AVATAR_IMAGE}
                                alt={primaryVA.name}
                                referrerPolicy="no-referrer"
                                className="w-12 h-16 rounded-lg object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: USER REVIEWS */}
            {activeTab === 'reviews' && (
              <div className="space-y-8 pt-2">
                {reportMessage && (
                  <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300">
                    {reportMessage}
                  </div>
                )}

                {/* Write a Review Form */}
                <form
                  onSubmit={handleSubmitReview}
                  className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-slate-950 dark:text-white">
                      Write a Review
                    </h3>
                    <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                      Rating:
                      <select
                        value={reviewRating}
                        onChange={(e) => setReviewRating(Number(e.target.value))}
                        className="h-8 px-2 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] font-mono text-slate-900 dark:text-white"
                      >
                        {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
                          <option key={n} value={n}>
                            {n} / 10
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {reviewError && (
                    <p className="text-xs text-rose-600 dark:text-rose-400">{reviewError}</p>
                  )}

                  <input
                    type="text"
                    required
                    minLength={4}
                    maxLength={140}
                    value={reviewSummary}
                    onChange={(e) => setReviewSummary(e.target.value)}
                    placeholder="Headline summary of your thoughts..."
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100"
                  />

                  <textarea
                    rows={4}
                    required
                    minLength={20}
                    maxLength={4000}
                    value={reviewBody}
                    onChange={(e) => setReviewBody(e.target.value)}
                    placeholder="Share your critique on pacing, animation, characters, and soundtrack (min 20 characters)..."
                    className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={reviewSpoilers}
                        onChange={(e) => setReviewSpoilers(e.target.checked)}
                        className="rounded border-slate-300 dark:border-slate-700"
                      />
                      Contains plot spoilers (blur body until clicked)
                    </label>

                    <button
                      type="submit"
                      disabled={reviewSubmitting}
                      className="h-9 px-5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-sm font-medium cursor-pointer"
                    >
                      {user ? (reviewSubmitting ? 'Publishing...' : 'Publish Review') : 'Sign in to Review'}
                    </button>
                  </div>
                </form>

                {/* Reviews List */}
                <div className="space-y-4">
                  {community.reviews.length === 0 ? (
                    <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500 dark:text-slate-400">
                      No community reviews for this title yet. Be the first to share your thoughts.
                    </div>
                  ) : (
                    community.reviews.map((rev) => {
                      const isSpoilerHidden = rev.hasSpoilers && !revealedSpoilers.has(rev.id);
                      const liked = rev.viewerLiked ?? (user ? rev.likes.includes(user.id) : false);
                      const likesTotal = rev.likesCount ?? rev.likes.length;
                      return (
                        <article
                          key={rev.id}
                          className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-3"
                        >
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex items-center gap-3">
                              <img
                                src={rev.author?.avatarUrl || DEFAULT_AVATAR_IMAGE}
                                alt={rev.author?.username || 'Member'}
                                referrerPolicy="no-referrer"
                                className="w-9 h-9 rounded-lg object-cover"
                              />
                              <div>
                                <button
                                  type="button"
                                  onClick={() => rev.author && onSelectProfile(rev.author.username)}
                                  className="text-sm font-semibold text-slate-900 dark:text-white hover:text-rose-500 cursor-pointer"
                                >
                                  {rev.author?.username ?? 'Member'}
                                </button>
                                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                  Rated {rev.rating}/10 · {new Date(rev.createdAt).toLocaleDateString()}
                                  {rev.hasSpoilers ? ' · Spoiler Warning' : ''}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleLikeReview(rev)}
                                className={`h-8 px-2.5 rounded-lg border text-xs font-mono tabular-nums inline-flex items-center gap-1.5 cursor-pointer ${
                                  liked
                                    ? 'border-rose-500 text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-500/10'
                                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                <ThumbsUp className="w-3.5 h-3.5" />
                                {likesTotal}
                              </button>
                              {user && (user.id === rev.userId || user.role === 'admin') && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteReview(rev.id)}
                                  aria-label="Delete review"
                                  className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-500 inline-flex items-center justify-center cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {user && user.id !== rev.userId && (
                                <button
                                  type="button"
                                  onClick={() => setReportingReviewId(rev.id)}
                                  aria-label="Report review"
                                  className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-amber-500 inline-flex items-center justify-center cursor-pointer"
                                >
                                  <Flag className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          <h4 className="text-base font-semibold text-slate-900 dark:text-white">
                            {rev.summary}
                          </h4>

                          {isSpoilerHidden ? (
                            <div className="p-4 rounded-xl bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                              <span className="text-xs text-slate-600 dark:text-slate-400">
                                This review contains plot spoilers.
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealedSpoilers((prev) => new Set(prev).add(rev.id))
                                }
                                className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-800 text-white text-xs font-medium cursor-pointer"
                              >
                                Reveal Review
                              </button>
                            </div>
                          ) : (
                            <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                              {rev.body}
                            </p>
                          )}

                          {reportingReviewId === rev.id && (
                            <form
                              onSubmit={handleSubmitReport}
                              className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row gap-2"
                            >
                              <input
                                type="text"
                                required
                                minLength={5}
                                value={reportReason}
                                onChange={(e) => setReportReason(e.target.value)}
                                placeholder="Reason for reporting this review..."
                                className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
                              />
                              <button
                                type="submit"
                                className="h-9 px-3.5 rounded-lg bg-amber-600 text-white text-xs font-medium cursor-pointer"
                              >
                                Submit Report
                              </button>
                              <button
                                type="button"
                                onClick={() => setReportingReviewId(null)}
                                className="h-9 px-3 rounded-lg text-xs text-slate-500 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </form>
                          )}
                        </article>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
