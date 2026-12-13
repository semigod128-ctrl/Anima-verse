import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  Info,
  Plus,
  RefreshCw,
  Search,
  Star,
  X,
} from 'lucide-react';
import { MediaCard } from '../components/MediaCard.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import { upsertListEntry } from '../lib/firestoreService.ts';
import {
  formatMediaFormat,
  formatStatusLabel,
  HERO_FALLBACK_IMAGE,
  type BrowseParams,
  type ListEntry,
  type MangaHubPayload,
  type MediaSummary,
} from '../types.ts';

interface MangaPageProps {
  onSelectMedia: (mediaId: number) => void;
  onReadManga: (media: MediaSummary, initialChapter?: number) => void;
  onQuickTrack: (media: MediaSummary) => void;
  onOpenBrowse: (params: BrowseParams) => void;
}

type ShelfFilter = 'ALL' | 'TRENDING' | 'ONGOING' | 'MANHWA' | 'TOP_RATED' | 'COMPLETED';

const SHELF_TABS: Array<{ id: ShelfFilter; label: string }> = [
  { id: 'ALL', label: 'All Shelves' },
  { id: 'TRENDING', label: 'Trending' },
  { id: 'ONGOING', label: 'Ongoing' },
  { id: 'MANHWA', label: 'Manhwa' },
  { id: 'TOP_RATED', label: 'Top Rated' },
  { id: 'COMPLETED', label: 'Completed' },
];

const QUICK_GENRES = [
  'All',
  'Action',
  'Fantasy',
  'Adventure',
  'Drama',
  'Romance',
  'Sci-Fi',
  'Psychological',
  'Slice of Life',
];

function entryToMediaSummary(entry: ListEntry): MediaSummary {
  return {
    id: entry.mediaId,
    type: 'MANGA',
    title: entry.title,
    englishTitle: entry.title,
    romajiTitle: null,
    nativeTitle: null,
    coverImage: entry.coverImage,
    coverColor: null,
    bannerImage: null,
    averageScore: entry.averageScore,
    popularity: 0,
    favourites: 0,
    releaseYear: entry.releaseYear,
    season: null,
    episodes: null,
    chapters: entry.totalEpisodes,
    volumes: null,
    duration: null,
    format: entry.format,
    status: null,
    genres: entry.genres,
    studios: entry.studios,
    description: '',
  };
}

interface MangaShelfProps {
  title: string;
  subtitle: string;
  items: MediaSummary[];
  onExplore: () => void;
  onSelectMedia: (id: number) => void;
  onQuickTrack: (media: MediaSummary) => void;
  onReadManga: (media: MediaSummary, initialChapter?: number) => void;
}

function MangaShelf({
  title,
  subtitle,
  items,
  onExplore,
  onSelectMedia,
  onQuickTrack,
  onReadManga,
}: MangaShelfProps) {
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
            onReadManga={(m) => onReadManga(m)}
          />
        ))}
      </div>
    </section>
  );
}

export function MangaPage({
  onSelectMedia,
  onReadManga,
  onQuickTrack,
  onOpenBrowse,
}: MangaPageProps) {
  const { user, myListMap, refreshMyList } = useAuth();
  const [hub, setHub] = useState<MangaHubPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [heroIndex, setHeroIndex] = useState(0);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const [shelfFilter, setShelfFilter] = useState<ShelfFilter>('ALL');
  const [selectedGenre, setSelectedGenre] = useState<string>('All');
  const [searchInput, setSearchInput] = useState('');
  const [incrementingId, setIncrementingId] = useState<number | null>(null);

  const loadHub = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<MangaHubPayload>('/api/anilist/manga');
      setHub(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load the Manga library.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadHub(false);
  }, []);

  const heroSlides = useMemo(() => {
    if (!hub) return [];
    const pool = hub.trendingManga.length > 0 ? hub.trendingManga : hub.popularManga;
    return pool.slice(0, 5);
  }, [hub]);

  const activeHero = heroSlides[heroIndex] ?? heroSlides[0] ?? null;

  useEffect(() => {
    setHeroImgFailed(false);
  }, [activeHero?.id]);

  // User's active tracked manga from Firestore list
  const continueReading = useMemo<ListEntry[]>(() => {
    return Array.from(myListMap.values())
      .filter(
        (entry) =>
          entry.mediaType === 'MANGA' &&
          (entry.status === 'watching' ||
            entry.status === 'rewatching' ||
            entry.status === 'on_hold' ||
            entry.progress > 0),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 4);
  }, [myListMap]);

  const handleQuickIncrementChapter = async (entry: ListEntry) => {
    if (!user) return;
    const nextProgress =
      entry.totalEpisodes && entry.progress + 1 > entry.totalEpisodes
        ? entry.totalEpisodes
        : entry.progress + 1;
    const nextStatus =
      entry.totalEpisodes && nextProgress >= entry.totalEpisodes ? 'completed' : entry.status;
    setIncrementingId(entry.mediaId);
    try {
      await upsertListEntry(user.id, user, {
        mediaId: entry.mediaId,
        mediaType: 'MANGA',
        title: entry.title,
        coverImage: entry.coverImage,
        genres: entry.genres,
        studios: entry.studios,
        format: entry.format,
        totalEpisodes: entry.totalEpisodes,
        duration: entry.duration,
        averageScore: entry.averageScore,
        releaseYear: entry.releaseYear,
        status: nextStatus,
        progress: nextProgress,
        score: entry.score,
        notes: entry.notes,
        rewatchCount: entry.rewatchCount,
      });
      await refreshMyList();
    } catch {
      // ignore transient error
    } finally {
      setIncrementingId(null);
    }
  };

  const filterList = (items: MediaSummary[]): MediaSummary[] => {
    const q = searchInput.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedGenre !== 'All' && !item.genres.includes(selectedGenre)) {
        return false;
      }
      if (q) {
        const matchTitle = item.title.toLowerCase().includes(q);
        const matchRomaji = item.romajiTitle?.toLowerCase().includes(q) ?? false;
        const matchGenre = item.genres.some((g) => g.toLowerCase().includes(q));
        if (!matchTitle && !matchRomaji && !matchGenre) return false;
      }
      return true;
    });
  };

  const filteredShelves = useMemo(() => {
    if (!hub) return null;
    return {
      trending: filterList(hub.trendingManga),
      ongoing: filterList(hub.releasingManga),
      manhwa: filterList(hub.manhwaWebtoons),
      topRated: filterList(hub.topRatedManga),
      completed: filterList(hub.completedClassics),
      popular: filterList(hub.popularManga),
    };
  }, [hub, selectedGenre, searchInput]);

  // Unified filtered grid when a specific tab, search query, or genre is active
  const focusedGridItems = useMemo(() => {
    if (!filteredShelves) return [];
    const seen = new Set<number>();
    const pick = (arr: MediaSummary[]) =>
      arr.filter((m) => {
        if (seen.has(m.id)) return false;
        seen.add(m.id);
        return true;
      });

    if (shelfFilter === 'TRENDING') return pick(filteredShelves.trending);
    if (shelfFilter === 'ONGOING') return pick(filteredShelves.ongoing);
    if (shelfFilter === 'MANHWA') return pick(filteredShelves.manhwa);
    if (shelfFilter === 'TOP_RATED') return pick(filteredShelves.topRated);
    if (shelfFilter === 'COMPLETED') return pick(filteredShelves.completed);

    // ALL tab with active search or genre filter
    return pick([
      ...filteredShelves.trending,
      ...filteredShelves.popular,
      ...filteredShelves.ongoing,
      ...filteredShelves.manhwa,
      ...filteredShelves.topRated,
      ...filteredShelves.completed,
    ]);
  }, [filteredShelves, shelfFilter]);

  const isFilteredView =
    shelfFilter !== 'ALL' || selectedGenre !== 'All' || searchInput.trim().length > 0;

  const handleFullCatalogSearch = (e: FormEvent) => {
    e.preventDefault();
    onOpenBrowse({
      type: 'MANGA',
      search: searchInput.trim() || undefined,
      genre: selectedGenre !== 'All' ? selectedGenre : undefined,
      sort: 'POPULARITY_DESC',
    });
  };

  const resetFilters = () => {
    setShelfFilter('ALL');
    setSelectedGenre('All');
    setSearchInput('');
  };

  const heroTracked = activeHero ? myListMap.get(activeHero.id) : undefined;

  return (
    <div className="min-h-screen">
      {/* Editorial Spotlight Hero */}
      <section className="relative overflow-hidden bg-slate-950 border-b border-slate-800/80">
        {activeHero && (
          <img
            src={
              !heroImgFailed
                ? activeHero.bannerImage || activeHero.coverImage || HERO_FALLBACK_IMAGE
                : HERO_FALLBACK_IMAGE
            }
            alt={activeHero.title}
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-35 scale-105"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/85 to-slate-950/55" />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/30 to-transparent" />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 pt-10 pb-10 sm:pt-12 sm:pb-12">
          {loading && !activeHero ? (
            <div className="grid grid-cols-1 lg:grid-cols-[200px_1fr] gap-8 items-end animate-pulse py-6">
              <div className="hidden lg:block aspect-[2/3] rounded-xl bg-slate-800/80" />
              <div className="space-y-4">
                <div className="h-4 w-48 rounded bg-slate-800" />
                <div className="h-10 w-3/4 max-w-xl rounded bg-slate-800" />
                <div className="h-16 w-full max-w-2xl rounded bg-slate-800/70" />
                <div className="flex gap-3 pt-2">
                  <div className="h-11 w-36 rounded-lg bg-slate-800" />
                  <div className="h-11 w-28 rounded-lg bg-slate-800" />
                </div>
              </div>
            </div>
          ) : activeHero ? (
            <div className="space-y-8">
              <div className="grid grid-cols-1 lg:grid-cols-[190px_1fr] gap-7 lg:gap-9 items-end">
                {/* Crisp Cover Portrait */}
                <button
                  type="button"
                  onClick={() =>
                    onReadManga(
                      activeHero,
                      heroTracked && heroTracked.progress > 0 ? heroTracked.progress : undefined,
                    )
                  }
                  className="hidden lg:block group relative aspect-[2/3] w-[190px] rounded-xl overflow-hidden border border-white/15 bg-slate-900 shadow-2xl text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-rose-500"
                >
                  {activeHero.coverImage ? (
                    <img
                      src={activeHero.coverImage}
                      alt={activeHero.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-400">
                      <BookOpen className="w-8 h-8" />
                    </div>
                  )}
                </button>

                {/* Editorial Hero Copy & Actions */}
                <div className="max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300 font-mono tabular-nums">
                    <span className="text-rose-400 font-semibold">Free Manga Library</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatMediaFormat(activeHero.format)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatStatusLabel(activeHero.status)}</span>
                    {activeHero.releaseYear && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{activeHero.releaseYear}</span>
                      </>
                    )}
                    {activeHero.chapters && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{activeHero.chapters} chapters</span>
                      </>
                    )}
                    {activeHero.averageScore && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                          <Star className="w-3.5 h-3.5 fill-amber-300" />
                          {(activeHero.averageScore / 10).toFixed(1)}
                        </span>
                      </>
                    )}
                  </div>

                  <h1 className="mt-3 font-display text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white leading-[1.1] [text-wrap:balance]">
                    {activeHero.title}
                  </h1>

                  {activeHero.genres.length > 0 && (
                    <p className="mt-2.5 text-xs text-slate-400">
                      {activeHero.genres.slice(0, 4).join(' · ')}
                    </p>
                  )}

                  {activeHero.description && (
                    <p className="mt-3.5 text-sm sm:text-base text-slate-300 leading-relaxed line-clamp-3 max-w-2xl">
                      {activeHero.description}
                    </p>
                  )}

                  <div className="mt-6 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        onReadManga(
                          activeHero,
                          heroTracked && heroTracked.progress > 0
                            ? heroTracked.progress
                            : undefined,
                        )
                      }
                      className="h-11 px-5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <BookOpen className="w-4 h-4" />
                      {heroTracked && heroTracked.progress > 0
                        ? `Resume Ch. ${heroTracked.progress}`
                        : 'Read Free Now'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onSelectMedia(activeHero.id)}
                      className="h-11 px-4 rounded-lg border border-white/20 bg-white/10 hover:bg-white/15 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Info className="w-4 h-4" />
                      Series Details
                    </button>

                    <button
                      type="button"
                      onClick={() => onQuickTrack(activeHero)}
                      className="h-11 px-4 rounded-lg border border-white/15 bg-slate-900/70 hover:bg-slate-800 text-slate-200 text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {heroTracked ? (
                        <>
                          <Check className="w-4 h-4 text-emerald-400" />
                          Ch. {heroTracked.progress}
                        </>
                      ) : (
                        <>
                          <Plus className="w-4 h-4" />
                          Track Series
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Spotlight Switcher Strip */}
              {heroSlides.length > 1 && (
                <div className="pt-5 border-t border-white/10 flex items-center gap-3 overflow-x-auto pb-1">
                  {heroSlides.map((slide, idx) => {
                    const active = idx === heroIndex;
                    return (
                      <button
                        key={slide.id}
                        type="button"
                        onClick={() => setHeroIndex(idx)}
                        className={`flex items-center gap-2.5 pr-3.5 pl-1.5 py-1.5 rounded-lg border text-left transition-colors shrink-0 cursor-pointer ${
                          active
                            ? 'border-rose-500 bg-white/12 text-white'
                            : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                        }`}
                      >
                        <img
                          src={slide.coverImage || HERO_FALLBACK_IMAGE}
                          alt={slide.title}
                          referrerPolicy="no-referrer"
                          className="w-8 h-11 rounded object-cover bg-slate-800 shrink-0"
                        />
                        <div className="max-w-[160px]">
                          <p className="text-xs font-semibold truncate">{slide.title}</p>
                          <p className="text-[11px] text-slate-400 font-mono tabular-nums truncate">
                            {slide.averageScore
                              ? `${(slide.averageScore / 10).toFixed(1)} · `
                              : ''}
                            {formatMediaFormat(slide.format)}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="py-6">
              <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
                Manga & Manhwa Library
              </h1>
              <p className="mt-2 text-sm text-slate-300">
                Read free chapters in the immersive page-by-page reader and sync your progress.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Main Content Container */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        {/* Continue Reading Shelf (Synced from Firestore Tracker) */}
        {continueReading.length > 0 && (
          <section className="mb-9 pb-8 border-b border-slate-200 dark:border-slate-800/80">
            <div className="flex items-end justify-between gap-4 mb-4">
              <div>
                <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-950 dark:text-white">
                  Continue Reading
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                  Pick up right where you left off with automatic chapter progress sync.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenBrowse({ type: 'MANGA', sort: 'TRENDING_DESC' })}
                className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:text-rose-500 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Explore all manga
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {continueReading.map((entry) => {
                const pct =
                  entry.totalEpisodes && entry.totalEpisodes > 0
                    ? Math.min(100, Math.round((entry.progress / entry.totalEpisodes) * 100))
                    : Math.min(100, entry.progress > 0 ? 35 : 0);
                const resumeTarget = Math.max(1, entry.progress);
                return (
                  <div
                    key={entry.mediaId}
                    className="flex gap-3.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] hover:border-rose-500/40 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectMedia(entry.mediaId)}
                      className="w-16 h-24 rounded-lg overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0 cursor-pointer"
                    >
                      {entry.coverImage ? (
                        <img
                          src={entry.coverImage}
                          alt={entry.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-400">
                          <BookOpen className="w-5 h-5" />
                        </div>
                      )}
                    </button>

                    <div className="flex-1 min-w-0 flex flex-col justify-between">
                      <div>
                        <button
                          type="button"
                          onClick={() => onSelectMedia(entry.mediaId)}
                          className="text-left text-sm font-semibold text-slate-950 dark:text-white hover:text-rose-600 dark:hover:text-rose-400 line-clamp-1 cursor-pointer"
                        >
                          {entry.title}
                        </button>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          Ch. {entry.progress}
                          {entry.totalEpisodes ? ` / ${entry.totalEpisodes}` : ''}
                        </p>
                        <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-rose-600 rounded-full transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onReadManga(entryToMediaSummary(entry), resumeTarget)
                          }
                          className="flex-1 h-8 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          Read Ch. {resumeTarget}
                        </button>
                        <button
                          type="button"
                          disabled={incrementingId === entry.mediaId}
                          onClick={() => void handleQuickIncrementChapter(entry)}
                          title="Mark next chapter read"
                          className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-mono font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          {incrementingId === entry.mediaId ? '…' : '+1'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Filter, Search & Collection Toolbar */}
        <div className="space-y-4 mb-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Segmented Shelf Tabs */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
              {SHELF_TABS.map((tab) => {
                const active = shelfFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setShelfFilter(tab.id)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Instant Search + Refresh */}
            <form onSubmit={handleFullCatalogSearch} className="flex items-center gap-2">
              <div className="relative flex-1 sm:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Filter or search manga..."
                  aria-label="Search manga"
                  className="w-full h-10 pl-9 pr-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-rose-500"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => setSearchInput('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <button
                type="submit"
                className="h-10 px-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] hover:border-rose-500/60 text-xs font-semibold text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Full Catalog
              </button>

              <button
                type="button"
                onClick={() => void loadHub(true)}
                disabled={refreshing}
                aria-label="Refresh manga library"
                title="Refresh manga library"
                className="h-10 w-10 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            </form>
          </div>

          {/* Interactive Genre Filter Bar */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {QUICK_GENRES.map((genre) => {
              const active = selectedGenre === genre;
              return (
                <button
                  key={genre}
                  type="button"
                  onClick={() => setSelectedGenre(genre)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-rose-600 bg-rose-600 text-white'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  {genre}
                </button>
              );
            })}
          </div>
        </div>

        {/* Loading State */}
        {loading && !hub && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-x-4 gap-y-7 py-4 animate-pulse">
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="space-y-2.5">
                <div className="aspect-[2/3] rounded-xl bg-slate-200 dark:bg-slate-800/80" />
                <div className="h-3.5 w-4/5 rounded bg-slate-200 dark:bg-slate-800/80" />
                <div className="h-3 w-1/2 rounded bg-slate-200 dark:bg-slate-800/60" />
              </div>
            ))}
          </div>
        )}

        {/* Error State */}
        {error && !hub && (
          <div className="my-10 p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-center max-w-lg mx-auto">
            <BookOpen className="w-8 h-8 text-rose-500 mx-auto mb-3" />
            <h2 className="text-lg font-bold text-slate-950 dark:text-white">
              Manga library temporarily unavailable
            </h2>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">{error}</p>
            <button
              type="button"
              onClick={() => void loadHub(false)}
              className="mt-5 h-10 px-5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Try Again
            </button>
          </div>
        )}

        {/* Filtered Grid View */}
        {hub && filteredShelves && isFilteredView && (
          <section className="py-4">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div className="text-sm text-slate-600 dark:text-slate-400">
                Showing{' '}
                <span className="font-mono font-semibold text-slate-950 dark:text-white tabular-nums">
                  {focusedGridItems.length}
                </span>{' '}
                titles
                {selectedGenre !== 'All' ? ` in ${selectedGenre}` : ''}
                {searchInput.trim() ? ` matching "${searchInput.trim()}"` : ''}
              </div>
              <div className="flex items-center gap-3">
                {searchInput.trim() && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenBrowse({
                        type: 'MANGA',
                        search: searchInput.trim(),
                        genre: selectedGenre !== 'All' ? selectedGenre : undefined,
                      })
                    }
                    className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:text-rose-500 cursor-pointer"
                  >
                    Search all AniList manga →
                  </button>
                )}
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  Reset filters
                </button>
              </div>
            </div>

            {focusedGridItems.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-x-4 gap-y-7">
                {focusedGridItems.map((media) => (
                  <MediaCard
                    key={media.id}
                    media={media}
                    onSelect={onSelectMedia}
                    onQuickTrack={onQuickTrack}
                    onReadManga={(m) => onReadManga(m)}
                  />
                ))}
              </div>
            ) : (
              <div className="py-12 px-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-center">
                <p className="text-base font-semibold text-slate-950 dark:text-white">
                  No matching titles in the featured shelves
                </p>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Search the complete AniList manga catalog or clear your active filters.
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenBrowse({
                        type: 'MANGA',
                        search: searchInput.trim() || undefined,
                        genre: selectedGenre !== 'All' ? selectedGenre : undefined,
                      })
                    }
                    className="h-10 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold cursor-pointer"
                  >
                    Search Full Manga Catalog
                  </button>
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="h-10 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Reset Filters
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Default Editorial Shelves */}
        {hub && filteredShelves && !isFilteredView && (
          <div>
            <MangaShelf
              title="Trending Manga"
              subtitle="Most read manga series across the community right now"
              items={filteredShelves.trending}
              onExplore={() => onOpenBrowse({ type: 'MANGA', sort: 'TRENDING_DESC' })}
              onSelectMedia={onSelectMedia}
              onQuickTrack={onQuickTrack}
              onReadManga={onReadManga}
            />

            <MangaShelf
              title="Recently Updated Ongoing"
              subtitle="Active serializations with fresh chapter releases"
              items={filteredShelves.ongoing}
              onExplore={() =>
                onOpenBrowse({ type: 'MANGA', status: 'RELEASING', sort: 'UPDATED_AT_DESC' })
              }
              onSelectMedia={onSelectMedia}
              onQuickTrack={onQuickTrack}
              onReadManga={onReadManga}
            />

            <MangaShelf
              title="Popular Manhwa & Webtoons"
              subtitle="Full-color Korean webtoons built for vertical strip reading"
              items={filteredShelves.manhwa}
              onExplore={() => onOpenBrowse({ type: 'MANGA', sort: 'POPULARITY_DESC' })}
              onSelectMedia={onSelectMedia}
              onQuickTrack={onQuickTrack}
              onReadManga={onReadManga}
            />

            <MangaShelf
              title="Highest Rated Masterpieces"
              subtitle="Critically acclaimed manga ranked by reader scores"
              items={filteredShelves.topRated}
              onExplore={() => onOpenBrowse({ type: 'MANGA', sort: 'SCORE_DESC' })}
              onSelectMedia={onSelectMedia}
              onQuickTrack={onQuickTrack}
              onReadManga={onReadManga}
            />

            <MangaShelf
              title="Completed Classics"
              subtitle="Finished series you can read from chapter one to the finale"
              items={filteredShelves.completed}
              onExplore={() =>
                onOpenBrowse({ type: 'MANGA', status: 'FINISHED', sort: 'SCORE_DESC' })
              }
              onSelectMedia={onSelectMedia}
              onQuickTrack={onQuickTrack}
              onReadManga={onReadManga}
            />
          </div>
        )}
      </div>
    </div>
  );
}
