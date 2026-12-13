import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BookOpen, FolderPlus, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  createCollection,
  deleteCollection,
  deleteListEntry,
  getUserCollections,
  getUserListEntries,
  removeCollectionItem,
  upsertListEntry,
} from '../lib/firestoreService.ts';
import {
  formatStatusLabel,
  type CustomCollection,
  type ListEntry,
  type ListStatus,
  type MediaSummary,
} from '../types.ts';

interface TrackerPageProps {
  onSelectMedia: (id: number) => void;
  onEditEntry: (media: MediaSummary) => void;
  onReadManga: (media: MediaSummary, initialChapter?: number) => void;
  onOpenBrowse: () => void;
  refreshSignal: number;
}

const STATUS_TABS: Array<{ id: 'all' | ListStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'watching', label: 'Watching' },
  { id: 'completed', label: 'Completed' },
  { id: 'planning', label: 'Planning' },
  { id: 'on_hold', label: 'On Hold' },
  { id: 'dropped', label: 'Dropped' },
  { id: 'rewatching', label: 'Rewatching' },
];

export function TrackerPage({
  onSelectMedia,
  onEditEntry,
  onReadManga,
  onOpenBrowse,
  refreshSignal,
}: TrackerPageProps) {
  const { user, openAuthModal, refreshMyList } = useAuth();
  const [viewMode, setViewMode] = useState<'lists' | 'collections'>('lists');
  const [statusFilter, setStatusFilter] = useState<'all' | ListStatus>('all');
  const [mediaTypeFilter, setMediaTypeFilter] = useState<'ALL' | 'ANIME' | 'MANGA'>('ALL');
  const [sortBy, setSortBy] = useState<'updated' | 'score' | 'title' | 'progress'>('updated');
  const [searchText, setSearchText] = useState('');
  const [entries, setEntries] = useState<ListEntry[]>([]);
  const [collections, setCollections] = useState<CustomCollection[]>([]);
  const [loading, setLoading] = useState(false);

  // Create collection form
  const [colName, setColName] = useState('');
  const [colDesc, setColDesc] = useState('');
  const [colPublic, setColPublic] = useState(true);
  const [colError, setColError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [allEntries, allCols] = await Promise.all([
        getUserListEntries(user.id),
        getUserCollections(user.id),
      ]);
      let next = allEntries;
      if (statusFilter !== 'all') {
        next = next.filter((e) => e.status === statusFilter);
      }
      if (mediaTypeFilter !== 'ALL') {
        next = next.filter((e) => e.mediaType === mediaTypeFilter);
      }
      next = [...next].sort((a, b) => {
        if (sortBy === 'score') return b.score - a.score;
        if (sortBy === 'title') return a.title.localeCompare(b.title);
        if (sortBy === 'progress') return b.progress - a.progress;
        return b.updatedAt.localeCompare(a.updatedAt);
      });
      setEntries(next);
      setCollections(allCols);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [user, statusFilter, mediaTypeFilter, sortBy]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshSignal]);

  const handleQuickIncrement = async (entry: ListEntry) => {
    if (!user) return;
    const nextProgress = entry.totalEpisodes
      ? Math.min(entry.totalEpisodes, entry.progress + 1)
      : entry.progress + 1;
    const nextStatus: ListStatus =
      entry.totalEpisodes && nextProgress >= entry.totalEpisodes ? 'completed' : entry.status;

    try {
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
        status: nextStatus,
        progress: nextProgress,
        score: entry.score,
        notes: entry.notes,
        rewatchCount: entry.rewatchCount,
        shareActivity: false,
      });
      await refreshMyList();
      await loadData();
    } catch {
      // ignore
    }
  };

  const handleRemoveEntry = async (mediaId: number) => {
    if (!user) return;
    try {
      await deleteListEntry(user.id, mediaId);
      await refreshMyList();
      await loadData();
    } catch {
      // ignore
    }
  };

  const handleCreateCollection = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setColError(null);
    try {
      await createCollection(user.id, {
        name: colName,
        description: colDesc,
        isPublic: colPublic,
      });
      setColName('');
      setColDesc('');
      await loadData();
    } catch (err) {
      setColError(err instanceof Error ? err.message : 'Unable to create collection');
    }
  };

  const handleDeleteCollection = async (id: string) => {
    if (!user) return;
    try {
      await deleteCollection(user.id, id);
      await loadData();
    } catch {
      // ignore
    }
  };

  const handleRemoveFromCollection = async (collectionId: string, mediaId: number) => {
    if (!user) return;
    try {
      await removeCollectionItem(user.id, collectionId, mediaId);
      await loadData();
    } catch {
      // ignore
    }
  };

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-20 text-center">
        <h1 className="text-3xl font-bold text-slate-950 dark:text-white">
          Personal Anime & Manga Tracker
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 max-w-md mx-auto">
          Sign in or create a free account to track episodes, organize watchlists across 6 categories, rate titles, and curate custom collections.
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => openAuthModal('register')}
            className="h-10 px-5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium cursor-pointer"
          >
            Create Free Account
          </button>
          <button
            type="button"
            onClick={() => openAuthModal('login')}
            className="h-10 px-5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-sm font-medium cursor-pointer"
          >
            Sign In
          </button>
        </div>
      </div>
    );
  }

  const filteredEntries = entries.filter((e) =>
    !searchText.trim()
      ? true
      : e.title.toLowerCase().includes(searchText.trim().toLowerCase()) ||
        e.notes.toLowerCase().includes(searchText.trim().toLowerCase()),
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-16">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
            My Watchlist & Collections
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Track episode progress, ratings, personal notes, and custom thematic shelves.
          </p>
        </div>

        <div className="inline-flex items-center p-1 rounded-lg bg-slate-200/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 self-start">
          <button
            type="button"
            onClick={() => setViewMode('lists')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              viewMode === 'lists'
                ? 'bg-white dark:bg-[#182030] text-slate-950 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Tracked List ({entries.length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('collections')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              viewMode === 'collections'
                ? 'bg-white dark:bg-[#182030] text-slate-950 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Custom Collections ({collections.length})
          </button>
        </div>
      </div>

      {viewMode === 'lists' ? (
        <>
          {/* Filter Controls */}
          <div className="space-y-4 mb-6">
            <div className="flex flex-wrap items-center gap-1.5">
              {STATUS_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-rose-600 text-white'
                      : 'bg-white dark:bg-[#121824] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Filter your list by title or personal note..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121824] text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <select
                aria-label="Filter media type"
                value={mediaTypeFilter}
                onChange={(e) => setMediaTypeFilter(e.target.value as typeof mediaTypeFilter)}
                className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121824] text-xs text-slate-800 dark:text-slate-200"
              >
                <option value="ALL">Anime & Manga</option>
                <option value="ANIME">Anime Only</option>
                <option value="MANGA">Manga Only</option>
              </select>
              <select
                aria-label="Sort list"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121824] text-xs text-slate-800 dark:text-slate-200"
              >
                <option value="updated">Recently Updated</option>
                <option value="score">Highest Rated</option>
                <option value="progress">Most Progress</option>
                <option value="title">Alphabetical</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((n) => (
                <div key={n} className="h-20 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
              ))}
            </div>
          ) : filteredEntries.length === 0 ? (
            <div className="py-16 text-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]">
              <p className="text-base font-semibold text-slate-900 dark:text-white">
                Your list is currently empty
              </p>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Browse the catalog and click the + button on any anime or manga to start tracking.
              </p>
              <button
                type="button"
                onClick={onOpenBrowse}
                className="mt-4 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium cursor-pointer"
              >
                Browse Titles
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] overflow-hidden divide-y divide-slate-200 dark:divide-slate-800">
              {filteredEntries.map((entry) => {
                const pct =
                  entry.totalEpisodes && entry.totalEpisodes > 0
                    ? Math.min(100, Math.round((entry.progress / entry.totalEpisodes) * 100))
                    : entry.status === 'completed'
                      ? 100
                      : 0;
                const unit = entry.mediaType === 'MANGA' ? 'ch' : 'ep';

                return (
                  <div
                    key={entry.id}
                    className="p-4 flex flex-col md:flex-row md:items-center gap-4 hover:bg-slate-50/80 dark:hover:bg-slate-800/35 transition-colors"
                  >
                    <div className="flex items-center gap-3.5 flex-1 min-w-0">
                      <button
                        type="button"
                        onClick={() => onSelectMedia(entry.mediaId)}
                        className="shrink-0 cursor-pointer"
                      >
                        <img
                          src={entry.coverImage}
                          alt={entry.title}
                          referrerPolicy="no-referrer"
                          className="w-12 h-16 rounded-lg object-cover bg-slate-200 dark:bg-slate-800"
                        />
                      </button>
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => onSelectMedia(entry.mediaId)}
                          className="text-sm font-semibold text-slate-900 dark:text-white hover:text-rose-500 text-left line-clamp-1 cursor-pointer"
                        >
                          {entry.title}
                        </button>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {formatStatusLabel(entry.status)} · {entry.mediaType}
                          {entry.releaseYear ? ` · ${entry.releaseYear}` : ''}
                        </p>
                        {entry.notes && (
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-1">
                            Note: {entry.notes}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 md:gap-6 shrink-0">
                      <div className="w-36">
                        <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300 mb-1">
                          <span>
                            {entry.progress} / {entry.totalEpisodes ?? '?'} {unit}
                          </span>
                          <span>{pct}%</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-rose-600 dark:bg-rose-500 rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>

                      <div className="w-16 text-right font-mono tabular-nums">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">
                          {entry.score > 0 ? `${entry.score}/10` : '—'}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Score</p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {entry.mediaType === 'MANGA' && (
                          <button
                            type="button"
                            onClick={() =>
                              onReadManga(
                                {
                                  id: entry.mediaId,
                                  type: 'MANGA',
                                  title: entry.title,
                                  englishTitle: entry.title,
                                  romajiTitle: entry.title,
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
                                  duration: entry.duration,
                                  format: entry.format,
                                  status: null,
                                  genres: entry.genres,
                                  studios: entry.studios,
                                  description: '',
                                },
                                entry.progress > 0 ? entry.progress : 1,
                              )
                            }
                            title={`Resume reading ${entry.title}`}
                            className="h-8 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <BookOpen className="w-3.5 h-3.5" />
                            Read
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleQuickIncrement(entry)}
                          title="Increment progress by 1"
                          className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-600 hover:text-white text-slate-700 dark:text-slate-200 text-xs font-mono font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />1
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onEditEntry({
                              id: entry.mediaId,
                              type: entry.mediaType,
                              title: entry.title,
                              englishTitle: entry.title,
                              romajiTitle: entry.title,
                              nativeTitle: null,
                              coverImage: entry.coverImage,
                              coverColor: null,
                              bannerImage: null,
                              averageScore: entry.averageScore,
                              popularity: 0,
                              favourites: 0,
                              releaseYear: entry.releaseYear,
                              season: null,
                              episodes: entry.mediaType === 'ANIME' ? entry.totalEpisodes : null,
                              chapters: entry.mediaType === 'MANGA' ? entry.totalEpisodes : null,
                              volumes: null,
                              duration: entry.duration,
                              format: entry.format,
                              status: null,
                              genres: entry.genres,
                              studios: entry.studios,
                              description: '',
                            })
                          }
                          aria-label={`Edit ${entry.title}`}
                          className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveEntry(entry.mediaId)}
                          aria-label={`Remove ${entry.title}`}
                          className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-500 inline-flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* New Collection Form */}
          <form
            onSubmit={handleCreateCollection}
            className="lg:col-span-4 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-4 self-start"
          >
            <h2 className="text-lg font-bold text-slate-950 dark:text-white flex items-center gap-2">
              <FolderPlus className="w-5 h-5 text-rose-500" />
              New Collection
            </h2>
            {colError && <p className="text-xs text-rose-500">{colError}</p>}
            <label className="block">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Collection Name
              </span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={colName}
                onChange={(e) => setColName(e.target.value)}
                placeholder="e.g. Rainy Night Classics"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Description
              </span>
              <textarea
                rows={3}
                maxLength={300}
                value={colDesc}
                onChange={(e) => setColDesc(e.target.value)}
                placeholder="What connects these titles?"
                className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={colPublic}
                onChange={(e) => setColPublic(e.target.checked)}
              />
              Show on my public profile
            </label>
            <button
              type="submit"
              className="w-full h-10 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium cursor-pointer"
            >
              Create Collection
            </button>
          </form>

          {/* Collections Grid */}
          <div className="lg:col-span-8 space-y-4">
            {collections.length === 0 ? (
              <div className="p-10 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-center text-sm text-slate-500 dark:text-slate-400">
                No custom collections yet. Create one on the left, then use the Collect button on any anime or manga page.
              </div>
            ) : (
              collections.map((col) => (
                <div
                  key={col.id}
                  className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-4"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-base font-bold text-slate-950 dark:text-white">
                        {col.name}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {col.isPublic ? 'Public' : 'Private'} · {col.items.length} titles
                      </p>
                      {col.description && (
                        <p className="text-sm text-slate-600 dark:text-slate-300 mt-2">
                          {col.description}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteCollection(col.id)}
                      className="p-2 rounded-lg text-slate-500 hover:text-rose-500 cursor-pointer"
                      aria-label={`Delete ${col.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {col.items.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {col.items.map((item) => (
                        <div key={item.mediaId} className="group relative">
                          <button
                            type="button"
                            onClick={() => onSelectMedia(item.mediaId)}
                            className="block w-full text-left cursor-pointer"
                          >
                            <img
                              src={item.coverImage}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="aspect-[2/3] w-full rounded-lg object-cover bg-slate-200 dark:bg-slate-800"
                            />
                            <p className="mt-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                              {item.title}
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveFromCollection(col.id, item.mediaId)}
                            aria-label={`Remove ${item.title}`}
                            className="absolute top-1.5 right-1.5 p-1 rounded bg-slate-950/75 text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
