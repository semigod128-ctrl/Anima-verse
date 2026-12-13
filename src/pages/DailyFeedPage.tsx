import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  Check,
  Clock,
  Flame,
  Play,
  Plus,
  RefreshCw,
  Star,
  Tv,
} from 'lucide-react';
import { MediaCard } from '../components/MediaCard.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import {
  formatMediaFormat,
  type DailyAiringItem,
  type DailyFeedPayload,
  type MediaSummary,
} from '../types.ts';

interface DailyFeedPageProps {
  onSelectMedia: (mediaId: number) => void;
  onWatchMedia: (mediaId: number, episode?: number) => void;
  onReadManga: (media: MediaSummary) => void;
  onQuickTrack: (media: MediaSummary) => void;
  onOpenWatch: () => void;
}

type FeedTab = 'schedule' | 'anime_updates' | 'manga_updates';

function toLocalDayKey(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function buildDayOptions(): Array<{ key: string; label: string; sublabel: string }> {
  const now = new Date();
  const days: Array<{ key: string; label: string; sublabel: string }> = [];
  for (let offset = -1; offset <= 5; offset += 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const label =
      offset === -1
        ? 'Yesterday'
        : offset === 0
          ? 'Today'
          : offset === 1
            ? 'Tomorrow'
            : d.toLocaleDateString(undefined, { weekday: 'short' });
    const sublabel = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    days.push({ key, label, sublabel });
  }
  return days;
}

function formatRelativeAirTime(airingAt: number, nowSec: number): { text: string; aired: boolean } {
  const diff = airingAt - nowSec;
  const abs = Math.abs(diff);
  const days = Math.floor(abs / 86400);
  const hours = Math.floor((abs % 86400) / 3600);
  const mins = Math.floor((abs % 3600) / 60);

  if (diff <= 0) {
    if (days > 0) return { text: `Aired ${days}d ${hours}h ago`, aired: true };
    if (hours > 0) return { text: `Aired ${hours}h ${mins}m ago`, aired: true };
    return { text: mins <= 1 ? 'Just aired' : `Aired ${mins}m ago`, aired: true };
  }
  if (days > 0) return { text: `Airs in ${days}d ${hours}h`, aired: false };
  if (hours > 0) return { text: `Airs in ${hours}h ${mins}m`, aired: false };
  return { text: mins <= 1 ? 'Airing now' : `Airs in ${mins}m`, aired: false };
}

function formatLocalClock(airingAt: number): string {
  return new Date(airingAt * 1000).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function DailyFeedPage({
  onSelectMedia,
  onWatchMedia,
  onReadManga,
  onQuickTrack,
  onOpenWatch,
}: DailyFeedPageProps) {
  const { myListMap } = useAuth();
  const [feed, setFeed] = useState<DailyFeedPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<FeedTab>('schedule');
  const [trackedOnly, setTrackedOnly] = useState(false);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  const dayOptions = useMemo(() => buildDayOptions(), []);
  const todayKey = dayOptions[1]?.key ?? '';
  const [selectedDay, setSelectedDay] = useState(todayKey);

  const loadFeed = async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await apiRequest<DailyFeedPayload>('/api/anilist/daily-feed');
      if (!data || !Array.isArray(data.schedule)) {
        throw new Error('Daily feed returned an unexpected payload.');
      }
      setFeed({
        schedule: data.schedule,
        recentAnimeUpdates: Array.isArray(data.recentAnimeUpdates) ? data.recentAnimeUpdates : [],
        recentMangaUpdates: Array.isArray(data.recentMangaUpdates) ? data.recentMangaUpdates : [],
        fetchedAt: data.fetchedAt ?? new Date().toISOString(),
        windowStart: data.windowStart ?? 0,
        windowEnd: data.windowEnd ?? 0,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load daily updated feed.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadFeed(false);
  }, []);

  // Update relative countdown labels every 60 seconds
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const scheduleByDay = useMemo(() => {
    const map = new Map<string, DailyAiringItem[]>();
    for (const day of dayOptions) {
      map.set(day.key, []);
    }
    for (const item of feed?.schedule ?? []) {
      const key = toLocalDayKey(item.airingAt);
      const list = map.get(key);
      if (list) list.push(item);
    }
    return map;
  }, [dayOptions, feed?.schedule]);

  const activeDayItems = useMemo(() => {
    const items = scheduleByDay.get(selectedDay) ?? [];
    if (!trackedOnly) return items;
    return items.filter((item) => myListMap.has(item.media.id));
  }, [scheduleByDay, selectedDay, trackedOnly, myListMap]);

  const todayFormatted = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-16">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800/80">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">
            <CalendarDays className="w-3.5 h-3.5" />
            <span>{todayFormatted}</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-950 dark:text-white mt-1.5">
            Daily Updated Feed
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
            Live daily episode broadcast schedule in your local timezone alongside newly updated
            ongoing anime and manga releases.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {feed?.fetchedAt && (
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 hidden sm:inline">
              Updated{' '}
              {new Date(feed.fetchedAt).toLocaleTimeString(undefined, {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          )}
          <button
            type="button"
            onClick={onOpenWatch}
            className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Free Watch Hub
          </button>
          <button
            type="button"
            onClick={() => void loadFeed(true)}
            disabled={refreshing}
            className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh Feed
          </button>
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-[#121824] p-1">
          <button
            type="button"
            onClick={() => setActiveTab('schedule')}
            className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'schedule'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Clock className="w-4 h-4" />
            Daily Airing Schedule
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('anime_updates')}
            className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'anime_updates'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Tv className="w-4 h-4" />
            Fresh Anime Updates
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('manga_updates')}
            className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'manga_updates'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            Daily Manga Updates
          </button>
        </div>

        {activeTab === 'schedule' && (
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={trackedOnly}
              onChange={(e) => setTrackedOnly(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700 accent-rose-600"
            />
            Only shows in my watchlist
          </label>
        )}
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-32 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] p-3.5 flex gap-3.5 animate-pulse"
            >
              <div className="w-20 h-full rounded-lg bg-slate-200 dark:bg-slate-800 shrink-0" />
              <div className="flex-1 space-y-2.5 py-1">
                <div className="h-4 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-1/2 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div className="my-12 p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-center max-w-lg mx-auto">
          <p className="text-base font-semibold text-slate-900 dark:text-white">
            Could not load daily updates
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5">{error}</p>
          <button
            type="button"
            onClick={() => void loadFeed(false)}
            className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Retry
          </button>
        </div>
      )}

      {/* Tab 1: 7-Day Episode Schedule */}
      {!loading && !error && feed && activeTab === 'schedule' && (
        <div className="mt-6 space-y-6">
          {/* 7-Day Selector Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {dayOptions.map((day) => {
              const count = (scheduleByDay.get(day.key) ?? []).length;
              const isSelected = selectedDay === day.key;
              return (
                <button
                  key={day.key}
                  type="button"
                  onClick={() => setSelectedDay(day.key)}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-rose-500 bg-rose-600/10 dark:bg-rose-500/15 text-slate-950 dark:text-white'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{day.label}</span>
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        isSelected
                          ? 'text-rose-600 dark:text-rose-400 font-semibold'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {count} ep
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{day.sublabel}</p>
                </button>
              );
            })}
          </div>

          {activeDayItems.length === 0 ? (
            <div className="py-14 px-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-center">
              <Flame className="w-7 h-7 text-slate-400 mx-auto mb-2.5" />
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                {trackedOnly
                  ? 'None of your tracked anime have an episode scheduled on this day.'
                  : 'No episodes scheduled in this local day window.'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {trackedOnly
                  ? 'Turn off the watchlist filter to see all daily releases.'
                  : 'Try another day above or switch to Fresh Anime Updates.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {activeDayItems.map((item) => {
                const rel = formatRelativeAirTime(item.airingAt, nowSec);
                const tracked = myListMap.get(item.media.id);
                return (
                  <article
                    key={item.scheduleId}
                    className="group rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#121824] hover:border-rose-500/50 transition-colors p-3.5 flex gap-3.5"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectMedia(item.media.id)}
                      className="w-20 sm:w-22 aspect-[2/3] rounded-lg overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0 cursor-pointer"
                    >
                      {item.media.coverImage ? (
                        <img
                          src={item.media.coverImage}
                          alt={item.media.title}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : null}
                    </button>

                    <div className="min-w-0 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                          <span className="font-semibold text-rose-600 dark:text-rose-400">
                            EP {item.episode}
                            {item.media.episodes ? ` / ${item.media.episodes}` : ''}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {formatLocalClock(item.airingAt)}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => onSelectMedia(item.media.id)}
                          className="mt-1 text-left text-sm font-semibold text-slate-950 dark:text-white group-hover:text-rose-600 dark:group-hover:text-rose-400 line-clamp-2 leading-snug transition-colors cursor-pointer"
                        >
                          {item.media.title}
                        </button>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {item.media.averageScore ? (
                            <span className="inline-flex items-center gap-0.5 font-mono text-amber-500 dark:text-amber-400">
                              <Star className="w-3 h-3 fill-current" />
                              {(item.media.averageScore / 10).toFixed(1)}
                            </span>
                          ) : null}
                          <span>{formatMediaFormat(item.media.format)}</span>
                          {item.media.genres.length > 0 && (
                            <span className="truncate">{item.media.genres.slice(0, 2).join(', ')}</span>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
                        <span
                          className={`text-xs font-mono tabular-nums ${
                            rel.aired
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {rel.text}
                        </span>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onWatchMedia(item.media.id, item.episode)}
                            className="h-7 px-2.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            Watch
                          </button>
                          <button
                            type="button"
                            onClick={() => onQuickTrack(item.media)}
                            className={`h-7 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
                              tracked
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                                : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {tracked ? (
                              <>
                                <Check className="w-3 h-3" />
                                {tracked.progress}/{item.media.episodes ?? '?'}
                              </>
                            ) : (
                              <>
                                <Plus className="w-3 h-3" />
                                Track
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Fresh Anime Updates */}
      {!loading && !error && feed && activeTab === 'anime_updates' && (
        <div className="mt-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-x-4 gap-y-7">
            {feed.recentAnimeUpdates.map((media) => (
              <MediaCard
                key={media.id}
                media={media}
                onSelect={onSelectMedia}
                onQuickTrack={onQuickTrack}
              />
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: Daily Manga Updates */}
      {!loading && !error && feed && activeTab === 'manga_updates' && (
        <div className="mt-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-x-4 gap-y-7">
            {feed.recentMangaUpdates.map((media) => (
              <MediaCard
                key={media.id}
                media={media}
                onSelect={onSelectMedia}
                onQuickTrack={onQuickTrack}
                onReadManga={onReadManga}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
