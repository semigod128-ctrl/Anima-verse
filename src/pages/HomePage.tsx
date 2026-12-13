import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, CalendarDays, Clock, Play, Plus, RefreshCw, Search, Star } from 'lucide-react';
import { motion } from 'motion/react';
import { MediaCard } from '../components/MediaCard.tsx';
import { apiRequest } from '../lib/api.ts';
import { getCustomCatalogItems } from '../lib/firestoreService.ts';
import {
  formatMediaFormat,
  formatStatusLabel,
  HERO_FALLBACK_IMAGE,
  type BrowseParams,
  type DailyAiringItem,
  type DailyFeedPayload,
  type HomeCatalogData,
  type MediaSummary,
} from '../types.ts';

interface HomePageProps {
  onSelectMedia: (mediaId: number) => void;
  onWatchMedia: (mediaId: number, episode?: number) => void;
  onReadManga: (media: MediaSummary) => void;
  onQuickTrack: (media: MediaSummary) => void;
  onOpenBrowse: (params: BrowseParams) => void;
  onOpenDailyFeed: () => void;
  onOpenWatch: () => void;
  onOpenManga: () => void;
}

interface CatalogSectionProps {
  title: string;
  subtitle: string;
  items: MediaSummary[];
  onExplore: () => void;
  onSelectMedia: (id: number) => void;
  onQuickTrack: (media: MediaSummary) => void;
  onReadManga?: (media: MediaSummary) => void;
}

function CatalogSection({
  title,
  subtitle,
  items,
  onExplore,
  onSelectMedia,
  onQuickTrack,
  onReadManga,
}: CatalogSectionProps) {
  if (!Array.isArray(items) || items.length === 0) return null;
  return (
    <section className="py-8 border-t border-slate-200/80 dark:border-slate-800/70 first:border-t-0">
      <div className="flex items-end justify-between gap-4 mb-5">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
            {title}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={onExplore}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-rose-600 dark:text-rose-400 hover:text-rose-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          View all
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-x-4 gap-y-7">
        {items.slice(0, 6).map((media) => (
          <MediaCard
            key={media.id}
            media={media}
            onSelect={onSelectMedia}
            onQuickTrack={onQuickTrack}
            onReadManga={onReadManga}
          />
        ))}
      </div>
    </section>
  );
}

export function HomePage({
  onSelectMedia,
  onWatchMedia,
  onReadManga,
  onQuickTrack,
  onOpenBrowse,
  onOpenDailyFeed,
  onOpenWatch,
  onOpenManga,
}: HomePageProps) {
  const [catalog, setCatalog] = useState<HomeCatalogData | null>(null);
  const [dailySchedule, setDailySchedule] = useState<DailyAiringItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [heroIndex, setHeroIndex] = useState(0);

  // Instant search state
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<MediaSummary[]>([]);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);

  const loadHome = async () => {
    setLoading(true);
    setError(null);
    try {
      const [data, customItems] = await Promise.all([
        apiRequest<HomeCatalogData>('/api/anilist/home'),
        getCustomCatalogItems().catch(() => [] as MediaSummary[]),
      ]);
      if (!data || typeof data !== 'object' || !Array.isArray(data.trendingAnime)) {
        throw new Error('Catalog data returned an invalid format.');
      }
      setCatalog({
        trendingAnime: Array.isArray(data.trendingAnime) ? data.trendingAnime : [],
        popularAnime: Array.isArray(data.popularAnime) ? data.popularAnime : [],
        airingAnime: Array.isArray(data.airingAnime) ? data.airingAnime : [],
        upcomingAnime: Array.isArray(data.upcomingAnime) ? data.upcomingAnime : [],
        topRatedAnime: Array.isArray(data.topRatedAnime) ? data.topRatedAnime : [],
        popularManga: Array.isArray(data.popularManga) ? data.popularManga : [],
        recentManga: Array.isArray(data.recentManga) ? data.recentManga : [],
        recommendedAnime: Array.isArray(data.recommendedAnime) ? data.recommendedAnime : [],
        customCatalog: Array.isArray(customItems) ? customItems : [],
        fetchedAt: data.fetchedAt ?? new Date().toISOString(),
      });
      setLoading(false);

      // Load daily schedule right after home catalog to avoid parallel AniList burst limits
      const dailyData = await apiRequest<DailyFeedPayload>('/api/anilist/daily-feed').catch(
        () => null,
      );
      if (dailyData && Array.isArray(dailyData.schedule)) {
        const nowSec = Math.floor(Date.now() / 1000);
        const upcomingOrRecent = dailyData.schedule.filter(
          (item) => item.airingAt >= nowSec - 12 * 3600 && item.airingAt <= nowSec + 36 * 3600,
        );
        setDailySchedule(
          (upcomingOrRecent.length > 0 ? upcomingOrRecent : dailyData.schedule).slice(0, 6),
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load catalog');
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadHome();
  }, []);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSuggestOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setSuggestLoading(false);
      return;
    }
    setSuggestLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiRequest<{ items?: MediaSummary[] }>(
          `/api/anilist/suggest?q=${encodeURIComponent(trimmed)}`,
        );
        setSuggestions(Array.isArray(res?.items) ? res.items : []);
        setSuggestOpen(true);
      } catch {
        setSuggestions([]);
      } finally {
        setSuggestLoading(false);
      }
    }, 260);
    return () => window.clearTimeout(timer);
  }, [query]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSuggestOpen(false);
    onOpenBrowse({ search: query.trim(), sort: 'POPULARITY_DESC' });
  };

  const spotlightList = (catalog?.trendingAnime ?? []).filter((m) => m.bannerImage || m.coverImage).slice(0, 5);
  const heroItem = spotlightList[heroIndex] ?? spotlightList[0] ?? null;

  return (
    <div className="pb-16">
      {/* Cinematic Hero Spotlight */}
      <section className="relative overflow-hidden border-b border-slate-200 dark:border-slate-800/80 bg-[#0B0F17]">
        <div className="absolute inset-0">
          <img
            src={heroItem?.bannerImage || HERO_FALLBACK_IMAGE}
            alt={heroItem?.title || 'AnimeVerse Featured Skyline'}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center opacity-55"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0B0F17] via-[#0B0F17]/85 to-[#0B0F17]/40" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0F17] via-transparent to-[#0B0F17]/30" />
        </div>

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-end">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-8 space-y-5"
            >
              <p className="text-xs font-medium text-rose-400 tracking-wide">
                Featured Trending Series
              </p>

              <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white leading-[1.08] max-w-3xl">
                {heroItem ? heroItem.title : 'Discover, track, and discuss every anime and manga.'}
              </h1>

              {heroItem && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-300 font-mono tabular-nums">
                  <span className="inline-flex items-center gap-1 text-amber-400 font-medium">
                    <Star className="w-4 h-4 fill-amber-400" />
                    {heroItem.averageScore ? (heroItem.averageScore / 10).toFixed(1) : '—'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{heroItem.releaseYear ?? 'TBA'}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {heroItem.episodes
                      ? `${heroItem.episodes} episodes`
                      : formatMediaFormat(heroItem.format)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-sans">{formatStatusLabel(heroItem.status)}</span>
                  {heroItem.genres.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans text-slate-300">
                        {heroItem.genres.slice(0, 3).join(', ')}
                      </span>
                    </>
                  )}
                </div>
              )}

              <p className="text-sm sm:text-base text-slate-300 max-w-2xl leading-relaxed line-clamp-3">
                {heroItem?.description ||
                  'Live AniList catalog discovery paired with personal progress tracking, studio and genre analytics, and community discussions.'}
              </p>

              {/* Primary Hero Actions */}
              {heroItem && (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => onWatchMedia(heroItem.id, 1)}
                    className="h-11 px-6 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    Watch Free
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectMedia(heroItem.id)}
                    className="h-11 px-5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Explore Title
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickTrack(heroItem)}
                    className="h-11 px-5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Add to Watchlist
                  </button>
                </div>
              )}

              {/* Instant Search Bar with Live AniList Autocomplete */}
              <div ref={searchWrapRef} className="relative max-w-xl pt-2">
                <form onSubmit={handleSearchSubmit} className="relative flex items-center">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                  <input
                    type="search"
                    value={query}
                    onFocus={() => {
                      if (suggestions.length > 0) setSuggestOpen(true);
                    }}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search anime, manga, or studios (e.g. Frieren, Berserk, MAPPA)..."
                    aria-label="Search anime and manga"
                    className="w-full h-11 pl-10 pr-24 rounded-xl bg-slate-900/90 border border-slate-700/80 text-sm text-white placeholder:text-slate-400 focus:border-rose-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="absolute right-1.5 h-8 px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 transition-colors cursor-pointer"
                  >
                    Search
                  </button>
                </form>

                {suggestOpen && (suggestions.length > 0 || suggestLoading) && (
                  <div className="absolute left-0 right-0 mt-2 rounded-xl border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-[#121824] shadow-2xl overflow-hidden z-30">
                    {suggestLoading ? (
                      <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                        Searching AniList...
                      </div>
                    ) : (
                      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                        {suggestions.map((item) => (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => {
                                setSuggestOpen(false);
                                onSelectMedia(item.id);
                              }}
                              className="w-full px-3.5 py-2.5 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-left transition-colors cursor-pointer"
                            >
                              {item.coverImage ? (
                                <img
                                  src={item.coverImage}
                                  alt={item.title}
                                  referrerPolicy="no-referrer"
                                  className="w-9 h-12 rounded object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
                                />
                              ) : (
                                <div className="w-9 h-12 rounded bg-slate-200 dark:bg-slate-800 shrink-0" />
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                  {item.title}
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                  {item.type} · {item.releaseYear ?? 'TBA'} ·{' '}
                                  {item.averageScore ? `${(item.averageScore / 10).toFixed(1)} ★` : 'No rating'}
                                </p>
                              </div>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </motion.div>

            {/* Spotlight Selector Rail */}
            {spotlightList.length > 1 && (
              <div className="lg:col-span-4 flex lg:flex-col gap-2 overflow-x-auto pb-1">
                {spotlightList.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setHeroIndex(idx)}
                    className={`flex items-center gap-3 p-2 rounded-xl border text-left transition-colors shrink-0 lg:shrink cursor-pointer ${
                      idx === heroIndex
                        ? 'bg-white/12 border-rose-500/70 text-white'
                        : 'bg-slate-950/55 border-white/10 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <img
                      src={item.coverImage}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="w-9 h-12 rounded-md object-cover shrink-0 bg-slate-800"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate max-w-[160px] lg:max-w-[220px]">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                        {item.releaseYear ?? 'TBA'} ·{' '}
                        {item.averageScore ? `${(item.averageScore / 10).toFixed(1)} ★` : '—'}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Live Catalog Rails */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
        {loading && (
          <div className="py-10 space-y-10">
            {[0, 1].map((row) => (
              <div key={row}>
                <div className="h-6 w-48 rounded bg-slate-200 dark:bg-slate-800 mb-5 animate-pulse" />
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div key={idx} className="space-y-2.5">
                      <div className="aspect-[2/3] rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
                      <div className="h-4 w-4/5 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                      <div className="h-3 w-3/5 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {!loading && error && (
          <div className="my-12 p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-center max-w-lg mx-auto">
            <p className="text-base font-semibold text-slate-900 dark:text-white">
              Could not reach AniList catalog
            </p>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5">{error}</p>
            <button
              type="button"
              onClick={() => void loadHome()}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Retry Connection
            </button>
          </div>
        )}

        {!loading && catalog && (
          <>
            {dailySchedule.length > 0 && (
              <section className="py-8">
                <div className="flex items-end justify-between gap-4 mb-5">
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400 mb-1">
                      <CalendarDays className="w-3.5 h-3.5" />
                      <span>Updated Daily</span>
                    </div>
                    <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
                      Today&apos;s Daily Feed
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                      Freshly aired and upcoming episodes scheduled for today
                    </p>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <button
                      type="button"
                      onClick={onOpenWatch}
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Free Watch Hub
                    </button>
                    <button
                      type="button"
                      onClick={onOpenDailyFeed}
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-rose-600 dark:text-rose-400 hover:text-rose-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Full 7-day feed
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {dailySchedule.map((item) => {
                    const airDate = new Date(item.airingAt * 1000);
                    const aired = item.airingAt * 1000 <= Date.now();
                    return (
                      <div
                        key={item.scheduleId}
                        className="group rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#121824] hover:border-rose-500/50 transition-colors p-3 flex items-center gap-3.5"
                      >
                        <button
                          type="button"
                          onClick={() => onSelectMedia(item.media.id)}
                          className="w-14 h-20 rounded-lg overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0 cursor-pointer"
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
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                            <span className="font-semibold text-rose-600 dark:text-rose-400">
                              EP {item.episode}
                            </span>
                            <span
                              className={
                                aired
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }
                            >
                              <Clock className="w-3 h-3 inline mr-1 -mt-0.5" />
                              {airDate.toLocaleTimeString(undefined, {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => onSelectMedia(item.media.id)}
                            className="mt-1 text-left text-sm font-semibold text-slate-950 dark:text-white group-hover:text-rose-600 dark:group-hover:text-rose-400 line-clamp-1 cursor-pointer"
                          >
                            {item.media.title}
                          </button>
                          <div className="mt-1 flex items-center justify-between gap-2">
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {aired ? 'Released today' : 'Airing soon'}
                              {item.media.averageScore
                                ? ` · ★ ${(item.media.averageScore / 10).toFixed(1)}`
                                : ''}
                            </p>
                            <button
                              type="button"
                              onClick={() => onWatchMedia(item.media.id, item.episode)}
                              className="h-6 px-2 rounded-md bg-rose-600/10 hover:bg-rose-600 text-rose-600 dark:text-rose-400 hover:text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors shrink-0 cursor-pointer"
                            >
                              <Play className="w-2.5 h-2.5 fill-current" />
                              Watch
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {catalog.customCatalog?.length > 0 && (
              <CatalogSection
                title="Featured Editorial Additions"
                subtitle="Curated entries managed by AnimeVerse administrators"
                items={catalog.customCatalog}
                onExplore={() => onOpenBrowse({ sort: 'POPULARITY_DESC' })}
                onSelectMedia={onSelectMedia}
                onQuickTrack={onQuickTrack}
              />
            )}

            <CatalogSection
              title="Trending Anime"
              subtitle="Most active series across AniList right now"
              items={catalog.trendingAnime}
              onExplore={() => onOpenBrowse({ type: 'ANIME', sort: 'TRENDING_DESC' })}
              onSelectMedia={onSelectMedia}
              onQuickTrack={onQuickTrack}
            />

            <CatalogSection
              title="Currently Airing"
              subtitle="Ongoing seasonal anime releasing new episodes"
              items={catalog.airingAnime}
              onExplore={() =>
                onOpenBrowse({ type: 'ANIME', status: 'RELEASING', sort: 'TRENDING_DESC' })
              }
              onSelectMedia={onSelectMedia}
              onQuickTrack={onQuickTrack}
            />

            <CatalogSection
              title="All-Time Popular Anime"
              subtitle="Essential titles tracked by millions of fans"
              items={catalog.popularAnime}
              onExplore={() => onOpenBrowse({ type: 'ANIME', sort: 'POPULARITY_DESC' })}
              onSelectMedia={onSelectMedia}
              onQuickTrack={onQuickTrack}
            />

            <CatalogSection
              title="Top-Rated Anime"
              subtitle="Highest critically acclaimed series and films"
              items={catalog.topRatedAnime}
              onExplore={() => onOpenBrowse({ type: 'ANIME', sort: 'SCORE_DESC' })}
              onSelectMedia={onSelectMedia}
              onQuickTrack={onQuickTrack}
            />

            <CatalogSection
              title="Upcoming Releases"
              subtitle="Most anticipated anime premiering soon"
              items={catalog.upcomingAnime}
              onExplore={() =>
                onOpenBrowse({
                  type: 'ANIME',
                  status: 'NOT_YET_RELEASED',
                  sort: 'POPULARITY_DESC',
                })
              }
              onSelectMedia={onSelectMedia}
              onQuickTrack={onQuickTrack}
            />

            <CatalogSection
              title="Popular Manga"
              subtitle="Iconic manga and light novels loved by readers"
              items={catalog.popularManga}
              onExplore={onOpenManga}
              onSelectMedia={onSelectMedia}
              onQuickTrack={onQuickTrack}
              onReadManga={onReadManga}
            />

            <CatalogSection
              title="Recently Updated Manga"
              subtitle="Ongoing serializations trending this week"
              items={catalog.recentManga}
              onExplore={() =>
                onOpenBrowse({ type: 'MANGA', status: 'RELEASING', sort: 'TRENDING_DESC' })
              }
              onSelectMedia={onSelectMedia}
              onQuickTrack={onQuickTrack}
              onReadManga={onReadManga}
            />

            <CatalogSection
              title="Recommended Titles"
              subtitle="Favourited masterpieces rated 7.8+ across the community"
              items={catalog.recommendedAnime}
              onExplore={() =>
                onOpenBrowse({ type: 'ANIME', minScore: '78', sort: 'FAVOURITES_DESC' })
              }
              onSelectMedia={onSelectMedia}
              onQuickTrack={onQuickTrack}
            />
          </>
        )}
      </div>
    </div>
  );
}
