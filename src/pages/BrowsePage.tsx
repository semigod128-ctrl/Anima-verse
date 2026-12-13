import { useEffect, useState, type FormEvent } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw, Search } from 'lucide-react';
import { MediaCard } from '../components/MediaCard.tsx';
import { apiRequest } from '../lib/api.ts';
import { getCustomCatalogItems } from '../lib/firestoreService.ts';
import type { BrowseParams, MediaSummary } from '../types.ts';

interface BrowsePageProps {
  initialParams: BrowseParams;
  onSelectMedia: (id: number) => void;
  onQuickTrack: (media: MediaSummary) => void;
  onReadManga: (media: MediaSummary) => void;
}

interface MetaPayload {
  genres: string[];
  studios: string[];
  animeFormats: string[];
  mangaFormats: string[];
  statuses: string[];
  sorts: Array<{ value: string; label: string }>;
}

interface SearchResponse {
  items: MediaSummary[];
  pageInfo: {
    total: number;
    currentPage: number;
    lastPage: number;
    hasNextPage: boolean;
    perPage: number;
  };
}

const YEARS = Array.from({ length: 42 }, (_, i) => String(2027 - i));

export function BrowsePage({
  initialParams,
  onSelectMedia,
  onQuickTrack,
  onReadManga,
}: BrowsePageProps) {
  const [meta, setMeta] = useState<MetaPayload | null>(null);
  const [searchInput, setSearchInput] = useState(initialParams.search ?? '');
  const [filters, setFilters] = useState<BrowseParams>({
    search: initialParams.search ?? '',
    type: initialParams.type ?? 'ANIME',
    genre: initialParams.genre ?? '',
    year: initialParams.year ?? '',
    minScore: initialParams.minScore ?? '',
    format: initialParams.format ?? '',
    status: initialParams.status ?? '',
    studio: initialParams.studio ?? '',
    sort: initialParams.sort ?? 'TRENDING_DESC',
    page: initialParams.page ?? 1,
  });

  const [results, setResults] = useState<MediaSummary[]>([]);
  const [pageInfo, setPageInfo] = useState<SearchResponse['pageInfo']>({
    total: 0,
    currentPage: 1,
    lastPage: 1,
    hasNextPage: false,
    perPage: 18,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSearchInput(initialParams.search ?? '');
    setFilters({
      search: initialParams.search ?? '',
      type: initialParams.type ?? '',
      genre: initialParams.genre ?? '',
      year: initialParams.year ?? '',
      minScore: initialParams.minScore ?? '',
      format: initialParams.format ?? '',
      status: initialParams.status ?? '',
      studio: initialParams.studio ?? '',
      sort: initialParams.sort ?? 'TRENDING_DESC',
      page: 1,
    });
  }, [initialParams]);

  useEffect(() => {
    void apiRequest<MetaPayload>('/api/anilist/meta')
      .then(setMeta)
      .catch(() => null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams();
        if (filters.search) qs.set('search', filters.search);
        if (filters.type) qs.set('type', filters.type);
        if (filters.genre) qs.set('genre', filters.genre);
        if (filters.year) qs.set('year', filters.year);
        if (filters.minScore) qs.set('minScore', filters.minScore);
        if (filters.format) qs.set('format', filters.format);
        if (filters.status) qs.set('status', filters.status);
        if (filters.studio) qs.set('studio', filters.studio);
        if (filters.sort) qs.set('sort', filters.sort);
        qs.set('page', String(filters.page ?? 1));
        qs.set('perPage', '18');

        const [data, customItems] = await Promise.all([
          apiRequest<SearchResponse>(`/api/anilist/search?${qs.toString()}`),
          (filters.page ?? 1) === 1
            ? getCustomCatalogItems().catch(() => [] as MediaSummary[])
            : Promise.resolve([] as MediaSummary[]),
        ]);
        const matchingCustom = customItems.filter((item) => {
          if (filters.type && item.type !== filters.type) return false;
          if (
            filters.search &&
            !item.title.toLowerCase().includes(filters.search.toLowerCase()) &&
            !item.description.toLowerCase().includes(filters.search.toLowerCase())
          ) {
            return false;
          }
          if (filters.genre && !item.genres.includes(filters.genre)) return false;
          if (filters.year && String(item.releaseYear ?? '') !== filters.year) return false;
          if (filters.minScore && (item.averageScore ?? 0) < Number(filters.minScore)) return false;
          if (filters.format && item.format !== filters.format) return false;
          if (filters.status && item.status !== filters.status) return false;
          if (
            filters.studio &&
            !item.studios.some((s) => s.toLowerCase().includes(filters.studio!.toLowerCase()))
          ) {
            return false;
          }
          return true;
        });
        const liveItems = Array.isArray(data?.items) ? data.items : [];
        const safePageInfo = data?.pageInfo ?? {
          total: liveItems.length,
          currentPage: filters.page ?? 1,
          lastPage: 1,
          hasNextPage: false,
          perPage: 18,
        };
        if (!cancelled) {
          setResults([...matchingCustom, ...liveItems]);
          setPageInfo({
            ...safePageInfo,
            total: (safePageInfo.total ?? liveItems.length) + matchingCustom.length,
          });
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load results');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [filters]);

  const updateFilter = (patch: Partial<BrowseParams>) => {
    setFilters((prev) => ({ ...prev, ...patch, page: patch.page ?? 1 }));
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    updateFilter({ search: searchInput.trim(), page: 1 });
  };

  const resetAll = () => {
    setSearchInput('');
    setFilters({
      search: '',
      type: 'ANIME',
      genre: '',
      year: '',
      minScore: '',
      format: '',
      status: '',
      studio: '',
      sort: 'TRENDING_DESC',
      page: 1,
    });
  };

  const formatOptions =
    filters.type === 'MANGA'
      ? (meta?.mangaFormats ?? ['MANGA', 'NOVEL', 'ONE_SHOT'])
      : filters.type === 'ANIME'
        ? (meta?.animeFormats ?? ['TV', 'MOVIE', 'OVA', 'ONA', 'SPECIAL'])
        : [...(meta?.animeFormats ?? []), ...(meta?.mangaFormats ?? [])];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-16">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
            Browse Catalog
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Filter the live AniList database by genre, release year, studio, rating, format, and status.
          </p>
        </div>

        {/* Media Type Segmented Switch */}
        <div className="inline-flex items-center p-1 rounded-lg bg-slate-200/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 self-start">
          {[
            { value: '', label: 'All' },
            { value: 'ANIME', label: 'Anime' },
            { value: 'MANGA', label: 'Manga' },
          ].map((tab) => (
            <button
              key={tab.label}
              type="button"
              onClick={() => updateFilter({ type: tab.value as BrowseParams['type'], format: '' })}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                (filters.type ?? '') === tab.value
                  ? 'bg-white dark:bg-[#182030] text-slate-950 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] mb-8 space-y-4">
        <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search titles by English, Romaji, or Japanese name..."
              className="w-full h-10 pl-10 pr-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="h-10 px-5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Apply Search
            </button>
            <button
              type="button"
              onClick={resetAll}
              className="h-10 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>
        </form>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
          <select
            aria-label="Filter by genre"
            value={filters.genre ?? ''}
            onChange={(e) => updateFilter({ genre: e.target.value })}
            className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="">All Genres</option>
            {(meta?.genres ?? []).map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by release year"
            value={filters.year ?? ''}
            onChange={(e) => updateFilter({ year: e.target.value })}
            className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="">Any Year</option>
            {YEARS.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by minimum rating"
            value={filters.minScore ?? ''}
            onChange={(e) => updateFilter({ minScore: e.target.value })}
            className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="">Any Rating</option>
            <option value="85">8.5+ Rating</option>
            <option value="80">8.0+ Rating</option>
            <option value="75">7.5+ Rating</option>
            <option value="70">7.0+ Rating</option>
            <option value="60">6.0+ Rating</option>
          </select>

          <select
            aria-label="Filter by format"
            value={filters.format ?? ''}
            onChange={(e) => updateFilter({ format: e.target.value })}
            className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="">All Formats</option>
            {formatOptions.map((f) => (
              <option key={f} value={f}>
                {f.replace(/_/g, ' ')}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by airing status"
            value={filters.status ?? ''}
            onChange={(e) => updateFilter({ status: e.target.value })}
            className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="">Any Status</option>
            {(meta?.statuses ?? []).map((s) => (
              <option key={s} value={s}>
                {s.replace(/_/g, ' ')}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by animation studio"
            value={filters.studio ?? ''}
            onChange={(e) => updateFilter({ studio: e.target.value })}
            className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="">All Studios</option>
            {(meta?.studios ?? []).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort results"
            value={filters.sort ?? 'TRENDING_DESC'}
            onChange={(e) => updateFilter({ sort: e.target.value })}
            className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-800 dark:text-slate-200"
          >
            {(meta?.sorts ?? [
              { value: 'TRENDING_DESC', label: 'Trending Now' },
              { value: 'POPULARITY_DESC', label: 'Most Popular' },
              { value: 'SCORE_DESC', label: 'Highest Rated' },
            ]).map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Results Header */}
      <div className="flex items-center justify-between mb-5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
        <span>
          {loading
            ? 'Loading catalog...'
            : `${pageInfo.total.toLocaleString()} titles matched · Page ${pageInfo.currentPage}`}
        </span>
      </div>

      {error && (
        <div className="p-5 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-sm text-rose-700 dark:text-rose-300 mb-6">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-x-4 gap-y-7">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div key={idx} className="space-y-2.5">
              <div className="aspect-[2/3] rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
              <div className="h-4 w-4/5 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
              <div className="h-3 w-3/5 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
            </div>
          ))}
        </div>
      ) : results.length === 0 ? (
        <div className="py-16 text-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]">
          <p className="text-base font-semibold text-slate-900 dark:text-white">
            No matching titles found
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Try clearing a filter or broadening your search terms.
          </p>
          <button
            type="button"
            onClick={resetAll}
            className="mt-4 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-x-4 gap-y-7">
            {results.map((media) => (
              <MediaCard
                key={media.id}
                media={media}
                onSelect={onSelectMedia}
                onQuickTrack={onQuickTrack}
                onReadManga={onReadManga}
              />
            ))}
          </div>

          {/* Pagination */}
          <div className="mt-10 flex items-center justify-center gap-3">
            <button
              type="button"
              disabled={(filters.page ?? 1) <= 1}
              onClick={() => updateFilter({ page: Math.max(1, (filters.page ?? 1) - 1) })}
              className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121824] text-sm font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-4 h-4" />
              Previous
            </button>
            <span className="text-sm font-mono tabular-nums text-slate-600 dark:text-slate-400 px-3">
              Page {pageInfo.currentPage}
            </span>
            <button
              type="button"
              disabled={!pageInfo.hasNextPage}
              onClick={() => updateFilter({ page: (filters.page ?? 1) + 1 })}
              className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121824] text-sm font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
            >
              Next
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
