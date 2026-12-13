import { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  Check,
  Film,
  Info,
  Mic,
  Play,
  Plus,
  RefreshCw,
  Star,
  Subtitles,
  Tv,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import { upsertListEntry } from '../lib/firestoreService.ts';
import {
  formatMediaFormat,
  type ListEntry,
  type MediaSummary,
  type StreamAudioTrack,
  type WatchCardItem,
  type WatchHubPayload,
} from '../types.ts';

interface WatchPageProps {
  audioTrack: StreamAudioTrack;
  onChangeAudioTrack: (track: StreamAudioTrack) => void;
  onWatchMedia: (mediaId: number, episode?: number, audio?: StreamAudioTrack) => void;
  onSelectMedia: (mediaId: number) => void;
  onQuickTrack: (media: MediaSummary) => void;
  onOpenDailyFeed: () => void;
}

type PlatformFilter = 'FREE_ONLY' | 'ALL' | string;

const HUB_AUDIO_OPTIONS: Array<{ id: StreamAudioTrack; label: string; badge: string }> = [
  { id: 'sub', label: 'Sub (JP)', badge: 'Sub' },
  { id: 'dub-en', label: 'English Dub', badge: 'Eng Dub' },
  { id: 'dub-hi', label: 'Hindi Dub', badge: 'Hindi Dub' },
];

interface WatchCardProps {
  item: WatchCardItem;
  tracked: ListEntry | undefined;
  audioTrack: StreamAudioTrack;
  onWatch: (mediaId: number, episode?: number, audio?: StreamAudioTrack) => void;
  onSelectMedia: (mediaId: number) => void;
  onQuickTrack: (media: MediaSummary) => void;
}

function WatchCard({
  item,
  tracked,
  audioTrack,
  onWatch,
  onSelectMedia,
  onQuickTrack,
}: WatchCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const thumb = item.trailer?.thumbnail || item.bannerImage || item.coverImage;
  const freeSites = item.streamingLinks.filter((l) => l.isFree).map((l) => l.site);
  const nextEp = tracked ? tracked.progress + 1 : 1;
  const targetEp =
    item.episodes && nextEp > item.episodes ? item.episodes : Math.max(1, nextEp);
  const audioLabel =
    audioTrack === 'dub-hi' ? 'Hindi Dub' : audioTrack === 'dub-en' ? 'Eng Dub' : 'Sub';

  return (
    <article className="group flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#121824] hover:border-rose-500/50 transition-colors overflow-hidden">
      {/* 16:9 Cinema Preview Thumbnail */}
      <button
        type="button"
        onClick={() => onWatch(item.id, targetEp, audioTrack)}
        className="relative aspect-video w-full overflow-hidden bg-slate-900 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-rose-500"
      >
        {thumb && !imgFailed ? (
          <img
            src={thumb}
            alt={item.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-slate-900 text-slate-400 px-4 text-center">
            <Film className="w-6 h-6 mb-1.5 opacity-60" />
            <span className="text-xs font-medium line-clamp-2">{item.title}</span>
          </div>
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/20 to-slate-950/30" />

        {/* Subtle Top-Left Free / Trailer Indicator */}
        <div className="absolute top-2.5 left-2.5 flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-wider">
          <span className="px-2 py-0.5 rounded bg-emerald-600/90 text-white backdrop-blur-sm">
            {item.hasFreeStream ? 'Free Stream' : item.trailer ? 'Free Trailer' : 'Free Player'}
          </span>
        </div>

        {/* Bottom Overlay Stats */}
        <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-white/95">
          <span>
            {item.nextAiringEpisode
              ? `Ep ${item.nextAiringEpisode.episode} soon`
              : item.episodes
                ? `${item.episodes} eps`
                : formatMediaFormat(item.format)}
          </span>
          {item.averageScore ? (
            <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
              <Star className="w-3 h-3 fill-amber-300" />
              {(item.averageScore / 10).toFixed(1)}
            </span>
          ) : null}
        </div>

        {/* Center Play Hover Cue */}
        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
          <span className="w-11 h-11 rounded-full bg-rose-600/95 text-white flex items-center justify-center shadow-lg">
            <Play className="w-5 h-5 fill-white ml-0.5" />
          </span>
        </div>
      </button>

      {/* Card Body */}
      <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={() => onWatch(item.id, targetEp)}
            className="text-left text-sm font-semibold text-slate-950 dark:text-white group-hover:text-rose-600 dark:group-hover:text-rose-400 line-clamp-1 transition-colors cursor-pointer"
          >
            {item.title}
          </button>

          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
            {item.releaseYear ?? 'TBA'} · {formatMediaFormat(item.format)}
            {freeSites.length > 0
              ? ` · Free on ${freeSites.slice(0, 2).join(', ')}`
              : item.streamingLinks.length > 0
                ? ` · ${item.streamingLinks.slice(0, 2).map((l) => l.site).join(', ')}`
                : ' · Trailer & Cinema Player'}
          </p>
        </div>

        <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
          <button
            type="button"
            onClick={() => onWatch(item.id, targetEp, audioTrack)}
            className="flex-1 h-8 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {tracked && tracked.progress > 0
              ? `Ep ${targetEp} · ${audioLabel}`
              : `Watch ${audioLabel}`}
          </button>

          <button
            type="button"
            onClick={() => onQuickTrack(item)}
            title={tracked ? 'Edit watchlist entry' : 'Add to watchlist'}
            className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tracked
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                : 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            {tracked ? (
              <>
                <Check className="w-3.5 h-3.5" />
                {tracked.progress}
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                List
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onSelectMedia(item.id)}
            aria-label={`View details for ${item.title}`}
            title="Series details"
            className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Info className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </article>
  );
}

export function WatchPage({
  audioTrack,
  onChangeAudioTrack,
  onWatchMedia,
  onSelectMedia,
  onQuickTrack,
  onOpenDailyFeed,
}: WatchPageProps) {
  const { user, myListMap, refreshMyList } = useAuth();
  const [data, setData] = useState<WatchHubPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedPlatform, setSelectedPlatform] = useState<PlatformFilter>('FREE_ONLY');
  const [incrementingId, setIncrementingId] = useState<number | null>(null);

  const loadHub = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const payload = await apiRequest<WatchHubPayload>('/api/anilist/watch');
      if (!payload || !Array.isArray(payload.airingNow)) {
        throw new Error('Watch hub returned an unexpected response.');
      }
      setData(payload);

      const freeCount = [
        ...payload.airingNow,
        ...payload.trendingWatch,
        ...payload.topStreamed,
      ].filter((item) => item.hasFreeStream).length;
      if (!isManual && freeCount < 3) {
        setSelectedPlatform('ALL');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load streaming catalog.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadHub(false);
  }, []);

  const continueWatching = useMemo(() => {
    return Array.from(myListMap.values())
      .filter(
        (entry) =>
          entry.mediaType === 'ANIME' &&
          (entry.status === 'watching' || entry.status === 'rewatching'),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 6);
  }, [myListMap]);

  const handleQuickIncrement = async (entry: ListEntry) => {
    if (!user) return;
    setIncrementingId(entry.mediaId);
    try {
      const nextProgress = entry.progress + 1;
      const reachedEnd = Boolean(entry.totalEpisodes && nextProgress >= entry.totalEpisodes);
      await upsertListEntry(user.id, user, {
        mediaId: entry.mediaId,
        mediaType: entry.mediaType,
        title: entry.title,
        coverImage: entry.coverImage,
        genres: entry.genres,
        studios: entry.studios,
        format: entry.format,
        totalEpisodes: entry.totalEpisodes,
        duration: entry.duration,
        averageScore: entry.averageScore,
        releaseYear: entry.releaseYear,
        status: reachedEnd ? 'completed' : entry.status,
        progress: reachedEnd && entry.totalEpisodes ? entry.totalEpisodes : nextProgress,
        score: entry.score,
        notes: entry.notes,
        rewatchCount: entry.rewatchCount,
        shareActivity: false,
      });
      await refreshMyList();
    } catch {
      // keep existing UI state on transient error
    } finally {
      setIncrementingId(null);
    }
  };

  const filterItems = (items: WatchCardItem[]): WatchCardItem[] => {
    if (selectedPlatform === 'ALL') return items;
    if (selectedPlatform === 'FREE_ONLY') {
      return items.filter((item) => item.hasFreeStream);
    }
    const target = selectedPlatform.toLowerCase();
    return items.filter((item) =>
      item.streamingLinks.some((link) => link.site.toLowerCase() === target),
    );
  };

  const airingFiltered = useMemo(
    () => filterItems(data?.airingNow ?? []),
    [data?.airingNow, selectedPlatform],
  );
  const trendingFiltered = useMemo(
    () => filterItems(data?.trendingWatch ?? []),
    [data?.trendingWatch, selectedPlatform],
  );
  const classicsFiltered = useMemo(
    () => filterItems(data?.topStreamed ?? []),
    [data?.topStreamed, selectedPlatform],
  );

  const totalMatches = airingFiltered.length + trendingFiltered.length + classicsFiltered.length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-16">
      {/* Editorial Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800/80">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            100% Free · No Subscriptions Required
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-950 dark:text-white mt-1.5">
            Watch &amp; Streaming Hub
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
            Stream official trailers, launch free ad-supported channels, or play your own episodes
            in the built-in cinema room with live episode progress tracking.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenDailyFeed}
            className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <CalendarDays className="w-3.5 h-3.5 text-rose-500" />
            Today&apos;s Daily Feed
          </button>
          <button
            type="button"
            onClick={() => void loadHub(true)}
            disabled={refreshing}
            className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Continue Watching Rail */}
      {continueWatching.length > 0 && (
        <section className="py-7 border-b border-slate-200 dark:border-slate-800/80">
          <div className="flex items-end justify-between gap-4 mb-4">
            <div>
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-950 dark:text-white">
                Continue Watching
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Resume right where you left off across your synced watchlist
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {continueWatching.map((entry) => {
              const nextEp = entry.totalEpisodes
                ? Math.min(entry.totalEpisodes, entry.progress + 1)
                : entry.progress + 1;
              const pct =
                entry.totalEpisodes && entry.totalEpisodes > 0
                  ? Math.min(100, Math.round((entry.progress / entry.totalEpisodes) * 100))
                  : 0;

              return (
                <div
                  key={entry.mediaId}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] p-3 flex items-center gap-3.5"
                >
                  <button
                    type="button"
                    onClick={() => onWatchMedia(entry.mediaId, nextEp)}
                    className="w-14 h-20 rounded-lg overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0 cursor-pointer"
                  >
                    {entry.coverImage ? (
                      <img
                        src={entry.coverImage}
                        alt={entry.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : null}
                  </button>

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onWatchMedia(entry.mediaId, nextEp)}
                      className="text-left text-sm font-semibold text-slate-950 dark:text-white hover:text-rose-600 dark:hover:text-rose-400 line-clamp-1 cursor-pointer"
                    >
                      {entry.title}
                    </button>

                    <div className="mt-1 flex items-center justify-between text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      <span>
                        Ep {entry.progress}
                        {entry.totalEpisodes ? ` / ${entry.totalEpisodes}` : ''}
                      </span>
                      {entry.totalEpisodes ? <span>{pct}%</span> : null}
                    </div>

                    <div className="mt-1.5 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-rose-600 rounded-full transition-all duration-300"
                        style={{ width: `${entry.totalEpisodes ? pct : 35}%` }}
                      />
                    </div>

                    <div className="mt-2.5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onWatchMedia(entry.mediaId, nextEp)}
                        className="h-7 px-3 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        Watch Ep {nextEp}
                      </button>
                      <button
                        type="button"
                        disabled={incrementingId === entry.mediaId}
                        onClick={() => void handleQuickIncrement(entry)}
                        className="h-7 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-mono font-medium text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                      >
                        {incrementingId === entry.mediaId ? '...' : '+1 Ep'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Audio Language Switcher (Sub / English Dub / Hindi Dub) + Platform Filters */}
      {!loading && data && (
        <div className="mt-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Preferred streaming audio track"
              className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-[#121824] p-1 gap-1"
            >
              {HUB_AUDIO_OPTIONS.map((opt) => {
                const active = audioTrack === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeAudioTrack(opt.id)}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-rose-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                    }`}
                  >
                    {opt.id === 'sub' ? (
                      <Subtitles className="w-3.5 h-3.5" />
                    ) : (
                      <Mic className="w-3.5 h-3.5" />
                    )}
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              {audioTrack === 'dub-hi'
                ? 'Showing Hindi Dubbed free streaming options (Muse India, Ani-One & YouTube Official)'
                : audioTrack === 'dub-en'
                  ? 'Showing English Dubbed free streaming options & multi-track cinema player'
                  : 'Showing original Japanese audio with English subtitles across free channels'}
            </p>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-2">
          <button
            type="button"
            onClick={() => setSelectedPlatform('FREE_ONLY')}
            className={`h-9 px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              selectedPlatform === 'FREE_ONLY'
                ? 'bg-emerald-600 text-white'
                : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-slate-700 dark:text-slate-300 hover:border-emerald-500/60'
            }`}
          >
            Free Ad-Supported Channels
          </button>

          <button
            type="button"
            onClick={() => setSelectedPlatform('ALL')}
            className={`h-9 px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              selectedPlatform === 'ALL'
                ? 'bg-rose-600 text-white'
                : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            All Free Cinema Titles
          </button>

          {data.platforms.slice(0, 12).map((platform) => {
            const active = selectedPlatform === platform.site;
            return (
              <button
                key={platform.site}
                type="button"
                onClick={() => setSelectedPlatform(platform.site)}
                className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                    : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <span>{platform.site}</span>
                {platform.isFree && (
                  <span
                    className={`text-[10px] font-mono uppercase ${
                      active
                        ? 'text-emerald-300 dark:text-emerald-700'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    Free
                  </span>
                )}
                <span className="font-mono text-[11px] opacity-65 tabular-nums">
                  {platform.count}
                </span>
              </button>
            );
          })}
          </div>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] overflow-hidden animate-pulse"
            >
              <div className="aspect-video bg-slate-200 dark:bg-slate-800" />
              <div className="p-4 space-y-2.5">
                <div className="h-4 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-1/2 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-8 w-full rounded bg-slate-200 dark:bg-slate-800 mt-3" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div className="my-12 p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-center max-w-lg mx-auto">
          <p className="text-base font-semibold text-slate-900 dark:text-white">
            Could not load streaming hub
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5">{error}</p>
          <button
            type="button"
            onClick={() => void loadHub(false)}
            className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Retry
          </button>
        </div>
      )}

      {/* Empty Filter State */}
      {!loading && !error && data && totalMatches === 0 && (
        <div className="mt-10 py-14 px-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-center">
          <Tv className="w-7 h-7 text-slate-400 mx-auto mb-2.5" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            No titles match this channel filter right now.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Switch to All Free Cinema Titles to watch trailers, free official YouTube streams, or
            use the built-in video player.
          </p>
          <button
            type="button"
            onClick={() => setSelectedPlatform('ALL')}
            className="mt-4 h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
          >
            Show All Free Cinema Titles
          </button>
        </div>
      )}

      {/* Streaming Rails */}
      {!loading && !error && data && totalMatches > 0 && (
        <div className="mt-4 space-y-10">
          {airingFiltered.length > 0 && (
            <section className="pt-4">
              <div className="mb-4">
                <h2 className="text-xl font-bold tracking-tight text-slate-950 dark:text-white">
                  Currently Airing Streams
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Seasonal episodes airing this week with free trailers and official channels
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {airingFiltered.map((item) => (
                  <WatchCard
                    key={`airing-${item.id}`}
                    item={item}
                    tracked={myListMap.get(item.id)}
                    audioTrack={audioTrack}
                    onWatch={onWatchMedia}
                    onSelectMedia={onSelectMedia}
                    onQuickTrack={onQuickTrack}
                  />
                ))}
              </div>
            </section>
          )}

          {trendingFiltered.length > 0 && (
            <section className="pt-6 border-t border-slate-200 dark:border-slate-800/80">
              <div className="mb-4">
                <h2 className="text-xl font-bold tracking-tight text-slate-950 dark:text-white">
                  Trending Watchlist Picks
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Most-watched series right now ready to open in the Free Cinema Room
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {trendingFiltered.map((item) => (
                  <WatchCard
                    key={`trending-${item.id}`}
                    item={item}
                    tracked={myListMap.get(item.id)}
                    audioTrack={audioTrack}
                    onWatch={onWatchMedia}
                    onSelectMedia={onSelectMedia}
                    onQuickTrack={onQuickTrack}
                  />
                ))}
              </div>
            </section>
          )}

          {classicsFiltered.length > 0 && (
            <section className="pt-6 border-t border-slate-200 dark:border-slate-800/80">
              <div className="mb-4">
                <h2 className="text-xl font-bold tracking-tight text-slate-950 dark:text-white">
                  All-Time Streaming Classics
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Essential iconic anime with trailers, legal free streams, and episode tracking
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {classicsFiltered.map((item) => (
                  <WatchCard
                    key={`classic-${item.id}`}
                    item={item}
                    tracked={myListMap.get(item.id)}
                    audioTrack={audioTrack}
                    onWatch={onWatchMedia}
                    onSelectMedia={onSelectMedia}
                    onQuickTrack={onQuickTrack}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
