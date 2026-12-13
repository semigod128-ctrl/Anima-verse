import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  ArrowDownUp,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Columns2,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  List,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
  Rows3,
  Search,
  Settings2,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import { upsertListEntry } from '../lib/firestoreService.ts';
import type {
  ListStatus,
  MangaChapterCatalog,
  MangaChapterPages,
  MangaChapterSummary,
  MediaSummary,
} from '../types.ts';

interface MangaReaderModalProps {
  media: MediaSummary;
  initialChapter?: number;
  onClose: () => void;
  onProgressSynced?: () => void;
}

type ReadingMode = 'single' | 'spread' | 'vertical';
type ReadingDirection = 'rtl' | 'ltr';
type FitMode = 'height' | 'width' | 'original';
type ReaderTheme = 'ink' | 'slate' | 'paper';

interface ReaderPageItem {
  index: number;
  url: string;
  fallbackUrl?: string;
}

interface LocalBookmark {
  chapterId: string;
  chapterLabel: string;
  chapterNumber: number | null;
  pageIndex: number;
  totalPages: number;
  updatedAt: string;
}

interface ReaderPrefs {
  mode: ReadingMode;
  direction: ReadingDirection;
  fit: FitMode;
  theme: ReaderTheme;
  hdQuality: boolean;
  autoSync: boolean;
}

const PREFS_KEY = 'animeverse:manga-reader:prefs:v1';

function readPrefs(): ReaderPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) throw new Error('empty');
    const parsed = JSON.parse(raw) as Partial<ReaderPrefs>;
    return {
      mode: parsed.mode === 'spread' || parsed.mode === 'vertical' ? parsed.mode : 'single',
      direction: parsed.direction === 'ltr' ? 'ltr' : 'rtl',
      fit: parsed.fit === 'width' || parsed.fit === 'original' ? parsed.fit : 'height',
      theme: parsed.theme === 'slate' || parsed.theme === 'paper' ? parsed.theme : 'ink',
      hdQuality: Boolean(parsed.hdQuality),
      autoSync: parsed.autoSync !== false,
    };
  } catch {
    return {
      mode: 'single',
      direction: 'rtl',
      fit: 'height',
      theme: 'ink',
      hdQuality: false,
      autoSync: true,
    };
  }
}

function savePrefs(prefs: ReaderPrefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

function bookmarkStorageKey(mediaId: number): string {
  return `animeverse:manga-reader:bookmark:v1:${mediaId}`;
}

function readLocalBookmark(mediaId: number): LocalBookmark | null {
  try {
    const raw = window.localStorage.getItem(bookmarkStorageKey(mediaId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalBookmark;
    if (!parsed || typeof parsed.chapterId !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeLocalBookmark(mediaId: number, bookmark: LocalBookmark): void {
  try {
    window.localStorage.setItem(bookmarkStorageKey(mediaId), JSON.stringify(bookmark));
  } catch {
    // ignore
  }
}

function isSafeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
    return null;
  } catch {
    return null;
  }
}

interface ResilientMangaPageProps {
  page: ReaderPageItem;
  alt: string;
  className: string;
  style?: React.CSSProperties;
  isPaper: boolean;
}

function ResilientMangaPage({ page, alt, className, style, isPaper }: ResilientMangaPageProps) {
  const [src, setSrc] = useState(page.url);
  const [usedFallback, setUsedFallback] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setSrc(page.url);
    setUsedFallback(false);
    setLoaded(false);
    setFailed(false);
  }, [page.url, page.fallbackUrl]);

  const handleError = () => {
    if (!usedFallback && page.fallbackUrl && src !== page.fallbackUrl) {
      setUsedFallback(true);
      setSrc(page.fallbackUrl);
      return;
    }
    setFailed(true);
    setLoaded(true);
  };

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center rounded-xl border p-8 text-center min-h-[360px] w-full max-w-md ${
          isPaper
            ? 'border-stone-300 bg-stone-200/70 text-stone-700'
            : 'border-white/10 bg-white/5 text-slate-300'
        }`}
      >
        <BookOpen className="w-8 h-8 opacity-60 mb-2" />
        <p className="text-sm font-semibold">Page {page.index} could not load</p>
        <button
          type="button"
          onClick={() => {
            setFailed(false);
            setLoaded(false);
            setSrc(page.fallbackUrl || page.url);
          }}
          className="mt-3 h-8 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry Page
        </button>
      </div>
    );
  }

  return (
    <div className="relative flex items-center justify-center">
      {!loaded && (
        <div
          className={`absolute inset-0 flex items-center justify-center rounded-lg ${
            isPaper ? 'bg-stone-200/80 text-stone-600' : 'bg-white/[0.03] text-slate-400'
          }`}
        >
          <div className="flex flex-col items-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-rose-500" />
            <span className="text-xs font-mono tabular-nums">Loading page {page.index}</span>
          </div>
        </div>
      )}
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={handleError}
        style={style}
        className={`${className} transition-opacity duration-200 select-none ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
        draggable={false}
      />
    </div>
  );
}

export function MangaReaderModal({
  media,
  initialChapter,
  onClose,
  onProgressSynced,
}: MangaReaderModalProps) {
  const { user, myListMap, refreshMyList, openAuthModal } = useAuth();
  const existingEntry = myListMap.get(media.id) ?? null;
  const syncedChapter = existingEntry?.progress ?? 0;

  // Preferences
  const [prefs, setPrefs] = useState<ReaderPrefs>(() => readPrefs());
  const [zoom, setZoom] = useState(100);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Catalog & chapter state
  const [catalog, setCatalog] = useState<MangaChapterCatalog | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [chapterSearch, setChapterSearch] = useState('');
  const [chapterSortAsc, setChapterSortAsc] = useState(true);
  const [hostedOnly, setHostedOnly] = useState(false);

  // Active chapter & pages
  const [activeChapter, setActiveChapter] = useState<MangaChapterSummary | null>(null);
  const [remotePages, setRemotePages] = useState<MangaChapterPages | null>(null);
  const [pagesLoading, setPagesLoading] = useState(false);
  const [pagesError, setPagesError] = useState<string | null>(null);
  const [pageIndex, setPageIndex] = useState(0);

  // Local device chapter images fallback
  const [localPages, setLocalPages] = useState<Array<{ index: number; url: string; name: string }>>([]);
  const [localChapterLabel, setLocalChapterLabel] = useState<string | null>(null);
  const localBlobUrlsRef = useRef<string[]>([]);

  // Sync status
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const lastAutoSyncedChapterRef = useRef<number>(syncedChapter);

  const modalRef = useRef<HTMLDivElement | null>(null);
  const verticalRefs = useRef<Array<HTMLDivElement | null>>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const updatePrefs = useCallback((patch: Partial<ReaderPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePrefs(next);
      return next;
    });
  }, []);

  // Keep synced ref up to date
  useEffect(() => {
    lastAutoSyncedChapterRef.current = Math.max(lastAutoSyncedChapterRef.current, syncedChapter);
  }, [syncedChapter]);

  // Body scroll lock & fullscreen listener
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('fullscreenchange', onFsChange);
      for (const u of localBlobUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      localBlobUrlsRef.current = [];
    };
  }, []);

  // Load MangaDex chapter catalog
  const loadChapters = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const qs = new URLSearchParams();
      qs.set('title', media.title);
      if (media.romajiTitle && media.romajiTitle !== media.title) {
        qs.set('romaji', media.romajiTitle);
      }
      if (media.id > 0 && media.id < 90000000) {
        qs.set('anilistId', String(media.id));
      }
      const data = await apiRequest<MangaChapterCatalog>(`/api/manga/chapters?${qs.toString()}`);
      setCatalog(data);

      // Select initial chapter: explicit prop -> local bookmark -> Firestore progress -> first hosted -> first
      const chapters = data.chapters ?? [];
      if (chapters.length > 0) {
        const bookmark = readLocalBookmark(media.id);
        let target: MangaChapterSummary | undefined;
        let restorePage = 0;

        if (typeof initialChapter === 'number' && initialChapter > 0) {
          target =
            chapters.find((c) => c.chapterNumber === initialChapter) ??
            chapters.find((c) => c.chapterNumber !== null && c.chapterNumber >= initialChapter);
        }

        if (!target && bookmark) {
          const byId = chapters.find((c) => c.id === bookmark.chapterId);
          if (byId) {
            target = byId;
            restorePage = Math.max(0, bookmark.pageIndex);
          }
        }

        if (!target && syncedChapter > 0) {
          const resumeNum = syncedChapter;
          target =
            chapters.find((c) => c.chapterNumber === resumeNum) ??
            chapters.find((c) => c.chapterNumber !== null && c.chapterNumber >= resumeNum);
        }

        if (!target) {
          target = chapters.find((c) => c.isHosted) ?? chapters[0];
        }

        setActiveChapter(target);
        setPageIndex(restorePage);
      } else {
        setActiveChapter(null);
      }
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : 'Unable to fetch chapters right now.',
      );
    } finally {
      setCatalogLoading(false);
    }
  }, [media.id, media.title, media.romajiTitle, initialChapter, syncedChapter]);

  useEffect(() => {
    void loadChapters();
    // Only run on mount / media change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media.id, initialChapter]);

  // Load chapter pages when activeChapter changes
  const loadChapterPages = useCallback(async (chapter: MangaChapterSummary) => {
    if (!chapter.isHosted) {
      setRemotePages(null);
      setPagesError(null);
      setPagesLoading(false);
      return;
    }
    setPagesLoading(true);
    setPagesError(null);
    try {
      const data = await apiRequest<MangaChapterPages>(`/api/manga/pages/${chapter.id}`);
      setRemotePages(data);
      setPageIndex((prev) =>
        data.totalPages > 0 ? Math.min(prev, Math.max(0, data.totalPages - 1)) : 0,
      );
    } catch (err) {
      setPagesError(err instanceof Error ? err.message : 'Failed to load chapter pages.');
      setRemotePages(null);
    } finally {
      setPagesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (localPages.length > 0) return;
    if (activeChapter) {
      void loadChapterPages(activeChapter);
    }
  }, [activeChapter, loadChapterPages, localPages.length]);

  // Active page items (either local uploaded images or MangaDex pages)
  const displayPages: ReaderPageItem[] = useMemo(() => {
    if (localPages.length > 0) {
      return localPages.map((p) => ({ index: p.index, url: p.url }));
    }
    if (!remotePages) return [];
    return remotePages.pages.map((p) => ({
      index: p.index,
      url: prefs.hdQuality ? p.hdUrl : p.url,
      fallbackUrl: prefs.hdQuality ? p.hdProxyUrl : p.proxyUrl,
    }));
  }, [localPages, remotePages, prefs.hdQuality]);

  const totalPages = displayPages.length;

  // Preload next 2 pages in the background for zero-lag page flipping
  useEffect(() => {
    if (displayPages.length === 0 || prefs.mode === 'vertical') return;
    const toPreload = [pageIndex + 1, pageIndex + 2]
      .filter((idx) => idx >= 0 && idx < displayPages.length)
      .map((idx) => displayPages[idx]);
    for (const p of toPreload) {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = p.url;
    }
  }, [displayPages, pageIndex, prefs.mode]);

  // Persist local page bookmark whenever chapter or page changes
  useEffect(() => {
    if (!activeChapter || localPages.length > 0) return;
    writeLocalBookmark(media.id, {
      chapterId: activeChapter.id,
      chapterLabel: activeChapter.chapter,
      chapterNumber: activeChapter.chapterNumber,
      pageIndex,
      totalPages,
      updatedAt: new Date().toISOString(),
    });
  }, [media.id, activeChapter, pageIndex, totalPages, localPages.length]);

  // Firestore reading progress sync handler
  const syncChapterProgress = useCallback(
    async (targetChapterNum: number, silent = false) => {
      const cleanChapter = Math.max(1, Math.round(targetChapterNum));
      if (!user) {
        if (!silent) {
          setSyncMessage(`Saved locally at Ch. ${cleanChapter}. Sign in to sync to cloud.`);
          openAuthModal('login');
        }
        return;
      }

      setSyncState('syncing');
      try {
        const totalChapters = media.chapters ?? existingEntry?.totalEpisodes ?? null;
        const nextProgress = Math.max(cleanChapter, existingEntry?.progress ?? 0);
        const nextStatus: ListStatus =
          totalChapters && nextProgress >= totalChapters
            ? 'completed'
            : existingEntry?.status === 'completed'
              ? 'completed'
              : 'watching';

        await upsertListEntry(user.id, user, {
          mediaId: media.id,
          mediaType: 'MANGA',
          title: media.title,
          coverImage: media.coverImage,
          genres: media.genres,
          studios: media.studios,
          format: media.format,
          totalEpisodes: totalChapters,
          duration: media.duration,
          averageScore: media.averageScore,
          releaseYear: media.releaseYear,
          status: nextStatus,
          progress: nextProgress,
          score: existingEntry?.score ?? 0,
          notes: existingEntry?.notes ?? '',
          rewatchCount: existingEntry?.rewatchCount ?? 0,
          shareActivity: false,
        });

        lastAutoSyncedChapterRef.current = Math.max(
          lastAutoSyncedChapterRef.current,
          nextProgress,
        );
        await refreshMyList();
        onProgressSynced?.();
        setSyncState('synced');
        setSyncMessage(`Synced Ch. ${nextProgress}${totalChapters ? ` / ${totalChapters}` : ''}`);
      } catch {
        setSyncState('error');
        setSyncMessage('Could not sync progress');
      }
    },
    [user, media, existingEntry, refreshMyList, onProgressSynced, openAuthModal],
  );

  // Auto-sync when reaching >= 85% or the last page of a chapter
  useEffect(() => {
    if (!prefs.autoSync || !user || !activeChapter || totalPages === 0) return;
    const chNum = activeChapter.chapterNumber;
    if (chNum === null || chNum <= 0) return;
    const roundedCh = Math.floor(chNum);
    if (roundedCh <= lastAutoSyncedChapterRef.current) return;

    const stepReach = prefs.mode === 'spread' ? pageIndex + 2 : pageIndex + 1;
    const ratio = stepReach / totalPages;
    if (stepReach >= totalPages || ratio >= 0.85) {
      lastAutoSyncedChapterRef.current = roundedCh;
      void syncChapterProgress(roundedCh, true);
    }
  }, [prefs.autoSync, prefs.mode, user, activeChapter, pageIndex, totalPages, syncChapterProgress]);

  // Vertical strip intersection observer to update active page index while scrolling
  useEffect(() => {
    if (prefs.mode !== 'vertical' || displayPages.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx = -1;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
            const idx = Number((entry.target as HTMLElement).dataset.pageIndex);
            if (Number.isInteger(idx)) {
              bestRatio = entry.intersectionRatio;
              bestIdx = idx;
            }
          }
        }
        if (bestIdx >= 0) {
          setPageIndex(bestIdx);
        }
      },
      { threshold: [0.25, 0.5, 0.75] },
    );

    for (const el of verticalRefs.current) {
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [prefs.mode, displayPages.length]);

  // Filtered chapters for drawer
  const chaptersList = catalog?.chapters ?? [];
  const activeChapterIdx = useMemo(() => {
    if (!activeChapter) return -1;
    return chaptersList.findIndex((c) => c.id === activeChapter.id);
  }, [chaptersList, activeChapter]);

  const prevChapter = activeChapterIdx > 0 ? chaptersList[activeChapterIdx - 1] : null;
  const nextChapter =
    activeChapterIdx >= 0 && activeChapterIdx < chaptersList.length - 1
      ? chaptersList[activeChapterIdx + 1]
      : null;

  const filteredDrawerChapters = useMemo(() => {
    const q = chapterSearch.trim().toLowerCase();
    const list = chaptersList.filter((c) => {
      if (hostedOnly && !c.isHosted) return false;
      if (!q) return true;
      return (
        c.chapter.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        (c.scanlationGroup ?? '').toLowerCase().includes(q)
      );
    });
    return chapterSortAsc ? list : [...list].reverse();
  }, [chaptersList, chapterSearch, chapterSortAsc, hostedOnly]);

  const selectChapter = useCallback((chapter: MangaChapterSummary) => {
    // Clear local images when switching to catalog chapter
    if (localBlobUrlsRef.current.length > 0) {
      for (const u of localBlobUrlsRef.current) URL.revokeObjectURL(u);
      localBlobUrlsRef.current = [];
      setLocalPages([]);
      setLocalChapterLabel(null);
    }
    setActiveChapter(chapter);
    setPageIndex(0);
    setChaptersOpen(false);
    setSyncMessage(null);
  }, []);

  // Page stepping (with chapter boundary rollover)
  const stepSize = prefs.mode === 'spread' ? 2 : 1;

  const goToNextPage = useCallback(() => {
    if (totalPages === 0) return;
    if (pageIndex + stepSize < totalPages) {
      setPageIndex((p) => Math.min(totalPages - 1, p + stepSize));
    } else if (nextChapter && localPages.length === 0) {
      selectChapter(nextChapter);
    }
  }, [totalPages, pageIndex, stepSize, nextChapter, localPages.length, selectChapter]);

  const goToPrevPage = useCallback(() => {
    if (totalPages === 0) return;
    if (pageIndex > 0) {
      setPageIndex((p) => Math.max(0, p - stepSize));
    } else if (prevChapter && localPages.length === 0) {
      selectChapter(prevChapter);
    }
  }, [totalPages, pageIndex, stepSize, prevChapter, localPages.length, selectChapter]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement && modalRef.current) {
        await modalRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be restricted in iframe
    }
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        if (e.key === 'Escape') {
          target.blur();
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        if (chaptersOpen) {
          setChaptersOpen(false);
        } else if (settingsOpen) {
          setSettingsOpen(false);
        } else {
          onClose();
        }
        return;
      }

      if (e.key === 'c' || e.key === 'C') {
        setChaptersOpen((v) => !v);
        setSettingsOpen(false);
        return;
      }
      if (e.key === 's' || e.key === 'S') {
        setSettingsOpen((v) => !v);
        setChaptersOpen(false);
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setChromeVisible((v) => !v);
        return;
      }
      if (e.key === 'f' || e.key === 'F') {
        void toggleFullscreen();
        return;
      }

      if (prefs.mode !== 'vertical') {
        if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
          e.preventDefault();
          if (prefs.direction === 'rtl') goToNextPage();
          else goToPrevPage();
        } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
          e.preventDefault();
          if (prefs.direction === 'rtl') goToPrevPage();
          else goToNextPage();
        } else if (e.key === ' ' || e.key === 'PageDown') {
          e.preventDefault();
          if (e.shiftKey) goToPrevPage();
          else goToNextPage();
        } else if (e.key === 'PageUp') {
          e.preventDefault();
          goToPrevPage();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    chaptersOpen,
    settingsOpen,
    onClose,
    prefs.mode,
    prefs.direction,
    goToNextPage,
    goToPrevPage,
    toggleFullscreen,
  ]);

  // Local image files upload handler
  const handleLocalImagesUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
      .filter((f) => f.type.startsWith('image/'))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    if (files.length === 0) return;

    for (const u of localBlobUrlsRef.current) {
      URL.revokeObjectURL(u);
    }

    const urls = files.map((f) => URL.createObjectURL(f));
    localBlobUrlsRef.current = urls;
    setLocalPages(
      files.map((f, idx) => ({
        index: idx + 1,
        url: urls[idx],
        name: f.name,
      })),
    );
    setLocalChapterLabel(`Local Chapter (${files.length} pages)`);
    setPageIndex(0);
    setChaptersOpen(false);
    e.target.value = '';
  };

  // Theme styles
  const isPaper = prefs.theme === 'paper';
  const canvasClass =
    prefs.theme === 'paper'
      ? 'bg-[#F5F0E6] text-stone-900'
      : prefs.theme === 'slate'
        ? 'bg-[#0B0F17] text-slate-100'
        : 'bg-[#050505] text-slate-100';

  const chromeClass = isPaper
    ? 'bg-[#F5F0E6]/95 border-stone-300/90 text-stone-900'
    : 'bg-[#0B0F17]/92 border-white/10 text-slate-100';

  const mutedTextClass = isPaper ? 'text-stone-600' : 'text-slate-400';

  const pageImageClass = useMemo(() => {
    if (prefs.mode === 'vertical') {
      return prefs.fit === 'original' ? 'max-w-none' : 'w-full max-w-3xl h-auto';
    }
    if (prefs.mode === 'spread') {
      return prefs.fit === 'width'
        ? 'w-1/2 max-w-2xl h-auto object-contain'
        : 'max-h-[calc(100vh-8.5rem)] max-w-[48vw] w-auto object-contain';
    }
    if (prefs.fit === 'width') {
      return 'w-full max-w-4xl h-auto object-contain';
    }
    if (prefs.fit === 'original') {
      return 'max-w-none h-auto';
    }
    return chromeVisible
      ? 'max-h-[calc(100vh-8.5rem)] max-w-[94vw] w-auto object-contain'
      : 'max-h-[96vh] max-w-[96vw] w-auto object-contain';
  }, [prefs.mode, prefs.fit, chromeVisible]);

  // Pages to show in Spread mode
  const spreadPages = useMemo(() => {
    if (prefs.mode !== 'spread' || displayPages.length === 0) return [];
    const first = displayPages[pageIndex];
    const second = displayPages[pageIndex + 1];
    if (!first) return [];
    if (!second) return [first];
    return prefs.direction === 'rtl' ? [second, first] : [first, second];
  }, [prefs.mode, prefs.direction, displayPages, pageIndex]);

  const activeChapterNum = activeChapter?.chapterNumber ?? null;
  const activeChapterIsSynced =
    activeChapterNum !== null && syncedChapter >= Math.floor(activeChapterNum);
  const safeExternalChapterUrl = isSafeExternalUrl(activeChapter?.externalUrl);

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (prefs.mode === 'vertical') {
      setChromeVisible((v) => !v);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    if (relX < 0.3) {
      if (prefs.direction === 'rtl') goToNextPage();
      else goToPrevPage();
    } else if (relX > 0.7) {
      if (prefs.direction === 'rtl') goToPrevPage();
      else goToNextPage();
    } else {
      setChromeVisible((v) => !v);
    }
  };

  return (
    <div
      ref={modalRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Manga Reader: ${media.title}`}
      className={`fixed inset-0 z-50 flex flex-col overflow-hidden transition-colors duration-200 ${canvasClass}`}
    >
      {/* Hidden local images picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleLocalImagesUpload}
        className="hidden"
      />

      {/* TOP FLOATING HUD BAR */}
      <header
        className={`fixed top-0 inset-x-0 z-30 h-14 px-3 sm:px-5 border-b backdrop-blur-md flex items-center justify-between gap-3 transition-all duration-200 ${chromeClass} ${
          chromeVisible ? 'translate-y-0 opacity-100' : '-translate-y-full opacity-0 pointer-events-none'
        }`}
      >
        {/* Left: Chapters button + Title & Chapter metadata */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              setChaptersOpen((v) => !v);
              setSettingsOpen(false);
            }}
            aria-label="Toggle chapter list"
            className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              chaptersOpen
                ? 'bg-rose-600 border-rose-600 text-white'
                : isPaper
                  ? 'border-stone-300 bg-white/80 hover:bg-white text-stone-900'
                  : 'border-white/15 bg-white/5 hover:bg-white/10 text-white'
            }`}
          >
            <List className="w-4 h-4" />
            <span className="hidden sm:inline">Chapters</span>
          </button>

          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-bold tracking-tight truncate">
              {media.title}
            </h2>
            <p className={`text-xs truncate font-mono tabular-nums ${mutedTextClass}`}>
              {localChapterLabel
                ? localChapterLabel
                : activeChapter
                  ? `Ch. ${activeChapter.chapter}${activeChapter.title ? ` · ${activeChapter.title}` : ''}`
                  : catalogLoading
                    ? 'Finding chapters...'
                    : 'No chapters loaded'}
            </p>
          </div>
        </div>

        {/* Right: Sync Progress, Settings, Fullscreen, Close */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Progress Sync Action */}
          <button
            type="button"
            onClick={() => {
              const ch =
                activeChapterNum !== null && activeChapterNum > 0
                  ? Math.floor(activeChapterNum)
                  : Math.max(1, syncedChapter + 1);
              void syncChapterProgress(ch, false);
            }}
            disabled={syncState === 'syncing'}
            title={
              user
                ? 'Sync current chapter progress to your cloud reading list'
                : 'Sign in to sync reading progress across devices'
            }
            className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeChapterIsSynced
                ? 'bg-emerald-600/15 border border-emerald-500/40 text-emerald-500'
                : 'bg-rose-600 hover:bg-rose-500 text-white'
            }`}
          >
            {syncState === 'syncing' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : user ? (
              activeChapterIsSynced ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Cloud className="w-3.5 h-3.5" />
              )
            ) : (
              <CloudOff className="w-3.5 h-3.5" />
            )}
            <span className="hidden md:inline">
              {syncState === 'syncing'
                ? 'Syncing...'
                : activeChapterIsSynced
                  ? `Synced · Ch. ${syncedChapter}`
                  : activeChapterNum !== null
                    ? `Sync Ch. ${Math.floor(activeChapterNum)}`
                    : 'Sync Progress'}
            </span>
          </button>

          {/* Settings Toggle */}
          <button
            type="button"
            onClick={() => {
              setSettingsOpen((v) => !v);
              setChaptersOpen(false);
            }}
            aria-label="Reader settings"
            className={`h-9 w-9 rounded-lg border inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
              settingsOpen
                ? 'bg-rose-600 border-rose-600 text-white'
                : isPaper
                  ? 'border-stone-300 bg-white/80 hover:bg-white text-stone-900'
                  : 'border-white/15 bg-white/5 hover:bg-white/10 text-white'
            }`}
          >
            <Settings2 className="w-4 h-4" />
          </button>

          {/* Fullscreen Toggle */}
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            className={`hidden sm:inline-flex h-9 w-9 rounded-lg border items-center justify-center transition-colors shrink-0 cursor-pointer ${
              isPaper
                ? 'border-stone-300 bg-white/80 hover:bg-white text-stone-900'
                : 'border-white/15 bg-white/5 hover:bg-white/10 text-white'
            }`}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          {/* Close Reader */}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close manga reader"
            className={`h-9 w-9 rounded-lg border inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
              isPaper
                ? 'border-stone-300 bg-white/80 hover:bg-rose-600 hover:text-white hover:border-rose-600 text-stone-900'
                : 'border-white/15 bg-white/5 hover:bg-rose-600 hover:border-rose-600 text-white'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* FLOATING SHOW-HUD PILL WHEN IMMERSIVE CHROME IS HIDDEN */}
      {!chromeVisible && (
        <button
          type="button"
          onClick={() => setChromeVisible(true)}
          aria-label="Show reader controls"
          className="fixed top-3 right-3 z-30 h-9 px-3 rounded-lg bg-black/70 hover:bg-black/90 border border-white/15 text-white text-xs font-medium inline-flex items-center gap-1.5 backdrop-blur-md cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" />
          <span className="font-mono tabular-nums">
            {totalPages > 0 ? `${pageIndex + 1}/${totalPages}` : 'Controls'}
          </span>
        </button>
      )}

      {/* READER SETTINGS POPOVER */}
      {settingsOpen && (
        <aside
          className={`fixed top-16 right-3 sm:right-5 z-40 w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl border shadow-2xl p-4 space-y-4 ${
            isPaper
              ? 'bg-[#FBF8F1] border-stone-300 text-stone-900'
              : 'bg-[#121824] border-slate-700/90 text-slate-100'
          }`}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold">Reading Preferences</h3>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="p-1 rounded-md opacity-70 hover:opacity-100 cursor-pointer"
              aria-label="Close settings"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Layout Mode */}
          <div className="space-y-1.5">
            <p className={`text-xs font-medium ${mutedTextClass}`}>Page Layout</p>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'single', label: 'Single', icon: Square },
                  { id: 'spread', label: 'Spread', icon: Columns2 },
                  { id: 'vertical', label: 'Strip', icon: Rows3 },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => updatePrefs({ mode: id })}
                  className={`h-9 px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 border transition-colors cursor-pointer ${
                    prefs.mode === id
                      ? 'bg-rose-600 border-rose-600 text-white'
                      : isPaper
                        ? 'border-stone-300 bg-white hover:bg-stone-100'
                        : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Reading Direction */}
          {prefs.mode !== 'vertical' && (
            <div className="space-y-1.5">
              <p className={`text-xs font-medium ${mutedTextClass}`}>Reading Direction</p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => updatePrefs({ direction: 'rtl' })}
                  className={`h-9 px-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    prefs.direction === 'rtl'
                      ? 'bg-rose-600 border-rose-600 text-white'
                      : isPaper
                        ? 'border-stone-300 bg-white'
                        : 'border-slate-700 bg-slate-900'
                  }`}
                >
                  Right-to-Left (Manga)
                </button>
                <button
                  type="button"
                  onClick={() => updatePrefs({ direction: 'ltr' })}
                  className={`h-9 px-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    prefs.direction === 'ltr'
                      ? 'bg-rose-600 border-rose-600 text-white'
                      : isPaper
                        ? 'border-stone-300 bg-white'
                        : 'border-slate-700 bg-slate-900'
                  }`}
                >
                  Left-to-Right
                </button>
              </div>
            </div>
          )}

          {/* Page Fit & Zoom */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <p className={`text-xs font-medium ${mutedTextClass}`}>Page Fit &amp; Zoom</p>
              <span className="text-xs font-mono tabular-nums">{zoom}%</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'height', label: 'Fit Height' },
                  { id: 'width', label: 'Fit Width' },
                  { id: 'original', label: 'Original' },
                ] as const
              ).map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    updatePrefs({ fit: id });
                    setZoom(100);
                  }}
                  className={`h-8 px-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    prefs.fit === id
                      ? 'bg-rose-600 border-rose-600 text-white'
                      : isPaper
                        ? 'border-stone-300 bg-white'
                        : 'border-slate-700 bg-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(70, z - 10))}
                aria-label="Zoom out"
                className="p-1.5 rounded-md border border-slate-700/40 hover:border-rose-500 cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <input
                type="range"
                min={70}
                max={160}
                step={5}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                aria-label="Zoom percentage"
                className="flex-1 accent-rose-600 cursor-pointer"
              />
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(160, z + 10))}
                aria-label="Zoom in"
                className="p-1.5 rounded-md border border-slate-700/40 hover:border-rose-500 cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Canvas Theme */}
          <div className="space-y-1.5">
            <p className={`text-xs font-medium ${mutedTextClass}`}>Background Surface</p>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'ink', label: 'Ink Black' },
                  { id: 'slate', label: 'Obsidian' },
                  { id: 'paper', label: 'Warm Paper' },
                ] as const
              ).map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => updatePrefs({ theme: id })}
                  className={`h-8 px-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    prefs.theme === id
                      ? 'bg-rose-600 border-rose-600 text-white'
                      : isPaper
                        ? 'border-stone-300 bg-white'
                        : 'border-slate-700 bg-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Quality & Auto-Sync Toggles */}
          <div className="space-y-2 pt-2 border-t border-slate-500/20">
            <label className="flex items-center justify-between text-xs cursor-pointer">
              <span>HD Image Quality (slower)</span>
              <input
                type="checkbox"
                checked={prefs.hdQuality}
                onChange={(e) => updatePrefs({ hdQuality: e.target.checked })}
                className="accent-rose-600 rounded"
              />
            </label>
            <label className="flex items-center justify-between text-xs cursor-pointer">
              <span>Auto-sync chapter at end</span>
              <input
                type="checkbox"
                checked={prefs.autoSync}
                onChange={(e) => updatePrefs({ autoSync: e.target.checked })}
                className="accent-rose-600 rounded"
              />
            </label>
          </div>

          <p className={`text-[11px] leading-relaxed ${mutedTextClass}`}>
            Shortcuts: Arrow keys / Space flip pages · C chapters · S settings · H hide bars · F fullscreen · Esc close.
          </p>
        </aside>
      )}

      {/* SLIDE-OVER CHAPTER SELECTOR DRAWER */}
      {chaptersOpen && (
        <div className="fixed inset-0 top-14 z-30 flex">
          <aside
            className={`w-88 max-w-[90vw] h-full border-r flex flex-col shadow-2xl ${
              isPaper
                ? 'bg-[#FBF8F1] border-stone-300 text-stone-900'
                : 'bg-[#0F1420] border-slate-800 text-slate-100'
            }`}
          >
            <div className="p-4 border-b border-slate-500/20 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold">Chapter Selector</h3>
                  <p className={`text-xs font-mono tabular-nums ${mutedTextClass}`}>
                    {catalog
                      ? `${catalog.totalChapters} chapters · ${catalog.hostedCount} readable here`
                      : 'Loading catalog...'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setChapterSortAsc((v) => !v)}
                  title="Reverse chapter order"
                  className="h-8 px-2.5 rounded-lg border border-slate-500/30 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <ArrowDownUp className="w-3.5 h-3.5" />
                  {chapterSortAsc ? '1 → End' : 'Latest'}
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                <input
                  type="search"
                  value={chapterSearch}
                  onChange={(e) => setChapterSearch(e.target.value)}
                  placeholder="Jump to chapter # or title..."
                  className={`w-full h-9 pl-8 pr-3 rounded-lg border text-xs focus:outline-none focus:border-rose-500 ${
                    isPaper
                      ? 'border-stone-300 bg-white text-stone-900'
                      : 'border-slate-700 bg-slate-900/90 text-white'
                  }`}
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={hostedOnly}
                    onChange={(e) => setHostedOnly(e.target.checked)}
                    className="accent-rose-600 rounded"
                  />
                  <span>In-app pages only</span>
                </label>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-rose-500 hover:underline font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Load Local
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-500/15">
              {catalogLoading ? (
                <div className="p-6 text-center text-xs opacity-70">
                  <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-rose-500" />
                  Searching chapters...
                </div>
              ) : filteredDrawerChapters.length === 0 ? (
                <div className="p-6 text-center text-xs opacity-75 space-y-2">
                  <p>No matching chapters found.</p>
                  {hostedOnly && (
                    <button
                      type="button"
                      onClick={() => setHostedOnly(false)}
                      className="text-rose-500 hover:underline cursor-pointer"
                    >
                      Show official external chapters too
                    </button>
                  )}
                </div>
              ) : (
                filteredDrawerChapters.map((ch) => {
                  const isActive = activeChapter?.id === ch.id && localPages.length === 0;
                  const isRead =
                    ch.chapterNumber !== null && syncedChapter >= Math.floor(ch.chapterNumber);
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => selectChapter(ch)}
                      className={`w-full px-4 py-3 text-left transition-colors flex items-start justify-between gap-3 cursor-pointer ${
                        isActive
                          ? 'bg-rose-600/15 text-rose-500'
                          : isPaper
                            ? 'hover:bg-stone-200/70'
                            : 'hover:bg-white/5'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono font-semibold tabular-nums">
                            Ch. {ch.chapter}
                          </span>
                          {ch.volume && (
                            <span className={`text-[11px] font-mono ${mutedTextClass}`}>
                              Vol. {ch.volume}
                            </span>
                          )}
                          {isRead && (
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-500">
                              <Check className="w-3 h-3" />
                              Read
                            </span>
                          )}
                        </div>
                        {ch.title && (
                          <p
                            className={`text-xs truncate mt-0.5 ${
                              isActive ? 'font-semibold' : ''
                            }`}
                          >
                            {ch.title}
                          </p>
                        )}
                        <p className={`text-[11px] mt-0.5 truncate ${mutedTextClass}`}>
                          {ch.isHosted ? `${ch.pages} pages` : 'Official External Reader'}
                          {ch.scanlationGroup ? ` · ${ch.scanlationGroup}` : ''}
                        </p>
                      </div>
                      {!ch.isHosted && (
                        <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-1 opacity-60" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Click backdrop to dismiss drawer */}
          <button
            type="button"
            aria-label="Close chapter drawer"
            onClick={() => setChaptersOpen(false)}
            className="flex-1 bg-black/50 backdrop-blur-[1px] cursor-pointer"
          />
        </div>
      )}

      {/* MAIN IMMERSIVE READING STAGE */}
      <main
        className={`flex-1 overflow-auto ${
          chromeVisible ? 'pt-14 pb-16' : 'pt-0 pb-0'
        } transition-all duration-200`}
      >
        {/* Loading Chapters State */}
        {catalogLoading && localPages.length === 0 && (
          <div className="h-full min-h-[70vh] flex flex-col items-center justify-center p-6 text-center gap-3">
            <Loader2 className="w-7 h-7 animate-spin text-rose-500" />
            <p className="text-sm font-semibold">Loading chapters for {media.title}...</p>
            <p className={`text-xs max-w-sm ${mutedTextClass}`}>
              Fetching live free English chapter catalog and syncing your reading bookmark.
            </p>
          </div>
        )}

        {/* Catalog Error or No Chapters Fallback */}
        {!catalogLoading && localPages.length === 0 && (catalogError || chaptersList.length === 0) && (
          <div className="h-full min-h-[70vh] flex items-center justify-center p-6">
            <div
              className={`max-w-lg w-full rounded-2xl border p-6 sm:p-8 text-center space-y-4 ${
                isPaper
                  ? 'bg-white border-stone-300'
                  : 'bg-[#121824] border-slate-800'
              }`}
            >
              <BookOpen className="w-9 h-9 text-rose-500 mx-auto" />
              <div className="space-y-1.5">
                <h3 className="font-display text-lg font-bold">
                  {catalogError
                    ? 'Could not reach chapter catalog'
                    : 'No free hosted English chapters indexed yet'}
                </h3>
                <p className={`text-xs sm:text-sm leading-relaxed ${mutedTextClass}`}>
                  {catalogError
                    ? catalogError
                    : `MangaDex does not currently host public English chapters for ${media.title}. You can open local chapter image files from your device to read right here, or jump to official free previews.`}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-10 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <FolderOpen className="w-4 h-4" />
                  Open Local Chapter Images
                </button>
                <a
                  href={`https://mangaplus.shueisha.co.jp/search_result?keyword=${encodeURIComponent(
                    media.title,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-10 px-4 rounded-lg border border-slate-500/35 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 hover:border-rose-500"
                >
                  Search MangaPlus Free
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                {catalogError && (
                  <button
                    type="button"
                    onClick={() => void loadChapters()}
                    className="h-10 px-4 rounded-lg border border-slate-500/35 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Official External Simulpub Chapter Card (e.g., MangaPlus chapters on MangaDex) */}
        {!catalogLoading &&
          localPages.length === 0 &&
          activeChapter &&
          !activeChapter.isHosted && (
            <div className="h-full min-h-[70vh] flex items-center justify-center p-6">
              <div
                className={`max-w-lg w-full rounded-2xl border p-6 sm:p-8 text-center space-y-5 ${
                  isPaper
                    ? 'bg-white border-stone-300'
                    : 'bg-[#121824] border-slate-800'
                }`}
              >
                <div className="space-y-1">
                  <p className="text-xs font-mono font-semibold text-rose-500">
                    Chapter {activeChapter.chapter}
                    {activeChapter.volume ? ` · Vol. ${activeChapter.volume}` : ''}
                  </p>
                  <h3 className="font-display text-xl font-bold">
                    {activeChapter.title || `${media.title} — Chapter ${activeChapter.chapter}`}
                  </h3>
                  <p className={`text-xs sm:text-sm pt-1 leading-relaxed ${mutedTextClass}`}>
                    This chapter is published directly by an official free partner
                    {activeChapter.scanlationGroup ? ` (${activeChapter.scanlationGroup})` : ''}.
                    Open it on the official reader, or load your own chapter images below.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  {safeExternalChapterUrl && (
                    <a
                      href={safeExternalChapterUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-10 px-5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold inline-flex items-center gap-2"
                    >
                      Read Official Chapter Free
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const ch =
                        activeChapterNum !== null && activeChapterNum > 0
                          ? Math.floor(activeChapterNum)
                          : Math.max(1, syncedChapter + 1);
                      void syncChapterProgress(ch, false);
                    }}
                    className="h-10 px-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    Mark Ch. {activeChapter.chapter} Read
                  </button>
                </div>

                <div className="pt-3 border-t border-slate-500/20 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setChaptersOpen(true)}
                    className="text-rose-500 hover:underline font-medium cursor-pointer"
                  >
                    Browse all {chaptersList.length} chapters
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className={`${mutedTextClass} hover:text-rose-500 inline-flex items-center gap-1 cursor-pointer`}
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Or load local pages
                  </button>
                </div>
              </div>
            </div>
          )}

        {/* Loading Hosted Chapter Pages */}
        {!catalogLoading && pagesLoading && localPages.length === 0 && (
          <div className="h-full min-h-[70vh] flex flex-col items-center justify-center p-6 text-center gap-3">
            <Loader2 className="w-7 h-7 animate-spin text-rose-500" />
            <p className="text-sm font-semibold">
              Fetching Chapter {activeChapter?.chapter} pages...
            </p>
          </div>
        )}

        {/* Pages Error */}
        {!catalogLoading && !pagesLoading && pagesError && localPages.length === 0 && (
          <div className="h-full min-h-[70vh] flex flex-col items-center justify-center p-6 text-center gap-3">
            <p className="text-sm font-semibold text-rose-500">{pagesError}</p>
            <button
              type="button"
              onClick={() => activeChapter && void loadChapterPages(activeChapter)}
              className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry Chapter
            </button>
          </div>
        )}

        {/* ACTIVE PAGE VIEWER: SINGLE PAGE / DOUBLE SPREAD */}
        {displayPages.length > 0 && prefs.mode !== 'vertical' && (
          <div
            onClick={handleStageClick}
            className="min-h-full w-full flex flex-col items-center justify-center px-2 sm:px-6 py-4 cursor-pointer relative select-none"
          >
            {prefs.mode === 'single' && displayPages[pageIndex] && (
              <ResilientMangaPage
                page={displayPages[pageIndex]}
                alt={`${media.title} Chapter ${activeChapter?.chapter ?? ''} Page ${pageIndex + 1}`}
                className={`${pageImageClass} rounded-sm shadow-2xl`}
                style={zoom !== 100 ? { transform: `scale(${zoom / 100})`, transformOrigin: 'center top' } : undefined}
                isPaper={isPaper}
              />
            )}

            {prefs.mode === 'spread' && spreadPages.length > 0 && (
              <div
                className="flex items-center justify-center gap-1.5 max-w-full"
                style={zoom !== 100 ? { transform: `scale(${zoom / 100})`, transformOrigin: 'center top' } : undefined}
              >
                {spreadPages.map((p) => (
                  <ResilientMangaPage
                    key={p.index}
                    page={p}
                    alt={`${media.title} Chapter ${activeChapter?.chapter ?? ''} Page ${p.index}`}
                    className={`${pageImageClass} rounded-sm shadow-2xl`}
                    isPaper={isPaper}
                  />
                ))}
              </div>
            )}

            {/* End-of-chapter quick action banner on final page */}
            {pageIndex + stepSize >= totalPages && (
              <div
                onClick={(e) => e.stopPropagation()}
                className={`mt-6 px-5 py-3.5 rounded-xl border flex flex-wrap items-center justify-center gap-3 ${
                  isPaper
                    ? 'bg-white border-stone-300 text-stone-900'
                    : 'bg-[#121824] border-slate-800 text-slate-100'
                }`}
              >
                <span className="text-xs font-medium">
                  End of {localChapterLabel ?? `Chapter ${activeChapter?.chapter}`}
                </span>
                {nextChapter && localPages.length === 0 && (
                  <button
                    type="button"
                    onClick={() => selectChapter(nextChapter)}
                    className="h-8 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    Next: Ch. {nextChapter.chapter}
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* ACTIVE PAGE VIEWER: VERTICAL STRIP */}
        {displayPages.length > 0 && prefs.mode === 'vertical' && (
          <div
            onClick={() => setChromeVisible((v) => !v)}
            className="w-full flex flex-col items-center gap-2 px-2 sm:px-4 py-4 cursor-pointer"
          >
            {displayPages.map((p, idx) => (
              <div
                key={p.index}
                data-page-index={idx}
                ref={(el) => {
                  verticalRefs.current[idx] = el;
                }}
                className="w-full flex justify-center"
              >
                <ResilientMangaPage
                  page={p}
                  alt={`${media.title} Chapter ${activeChapter?.chapter ?? ''} Page ${p.index}`}
                  className={pageImageClass}
                  style={zoom !== 100 ? { width: `${zoom}%`, maxWidth: 'none' } : undefined}
                  isPaper={isPaper}
                />
              </div>
            ))}

            {/* Chapter footer navigation in strip mode */}
            <div
              onClick={(e) => e.stopPropagation()}
              className={`my-6 p-5 rounded-2xl border w-full max-w-xl flex flex-wrap items-center justify-between gap-3 ${
                isPaper
                  ? 'bg-white border-stone-300'
                  : 'bg-[#121824] border-slate-800'
              }`}
            >
              <button
                type="button"
                disabled={!prevChapter}
                onClick={() => prevChapter && selectChapter(prevChapter)}
                className="h-9 px-3.5 rounded-lg border border-slate-500/30 text-xs font-medium inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-4 h-4" />
                {prevChapter ? `Ch. ${prevChapter.chapter}` : 'First Chapter'}
              </button>

              <button
                type="button"
                disabled={!nextChapter}
                onClick={() => nextChapter && selectChapter(nextChapter)}
                className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                {nextChapter ? `Next: Ch. ${nextChapter.chapter}` : 'Latest Chapter'}
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </main>

      {/* BOTTOM FLOATING PROGRESS & NAVIGATION BAR */}
      <footer
        className={`fixed bottom-0 inset-x-0 z-30 h-16 px-3 sm:px-5 border-t backdrop-blur-md flex items-center justify-between gap-3 transition-all duration-200 ${chromeClass} ${
          chromeVisible ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0 pointer-events-none'
        }`}
      >
        {/* Left: Prev/Next Chapter + Hide HUD */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!prevChapter || localPages.length > 0}
            onClick={() => prevChapter && selectChapter(prevChapter)}
            title={prevChapter ? `Previous: Chapter ${prevChapter.chapter}` : 'No previous chapter'}
            className={`h-9 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed ${
              isPaper ? 'border-stone-300 bg-white/80' : 'border-white/15 bg-white/5 hover:bg-white/10'
            }`}
          >
            <ChevronLeft className="w-4 h-4" />
            <span className="hidden md:inline">Prev Ch.</span>
          </button>

          <button
            type="button"
            disabled={!nextChapter || localPages.length > 0}
            onClick={() => nextChapter && selectChapter(nextChapter)}
            title={nextChapter ? `Next: Chapter ${nextChapter.chapter}` : 'No next chapter'}
            className={`h-9 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed ${
              isPaper ? 'border-stone-300 bg-white/80' : 'border-white/15 bg-white/5 hover:bg-white/10'
            }`}
          >
            <span className="hidden md:inline">Next Ch.</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Center: Page Scrubber + Live Counter */}
        <div className="flex-1 max-w-2xl flex items-center gap-3 min-w-0">
          {totalPages > 0 ? (
            <>
              <button
                type="button"
                onClick={prefs.direction === 'rtl' && prefs.mode !== 'vertical' ? goToNextPage : goToPrevPage}
                aria-label={prefs.direction === 'rtl' && prefs.mode !== 'vertical' ? 'Next page' : 'Previous page'}
                className="h-8 w-8 rounded-lg border border-slate-500/30 inline-flex items-center justify-center shrink-0 hover:border-rose-500 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="flex-1 flex flex-col gap-0.5 min-w-0">
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, totalPages - 1)}
                  value={pageIndex}
                  onChange={(e) => {
                    const nextIdx = Number(e.target.value);
                    setPageIndex(nextIdx);
                    if (prefs.mode === 'vertical') {
                      verticalRefs.current[nextIdx]?.scrollIntoView({ behavior: 'smooth' });
                    }
                  }}
                  aria-label="Page scrubber"
                  className="w-full accent-rose-600 cursor-pointer"
                  style={
                    prefs.direction === 'rtl' && prefs.mode !== 'vertical'
                      ? { direction: 'rtl' }
                      : undefined
                  }
                />
                <div
                  className={`flex items-center justify-between text-[11px] font-mono tabular-nums ${mutedTextClass}`}
                >
                  <span>
                    Page {pageIndex + 1} / {totalPages}
                  </span>
                  <span className="truncate ml-2">
                    {syncMessage
                      ? syncMessage
                      : prefs.mode === 'vertical'
                        ? 'Vertical Strip'
                        : prefs.direction === 'rtl'
                          ? 'RTL · Click left for next'
                          : 'LTR · Click right for next'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={prefs.direction === 'rtl' && prefs.mode !== 'vertical' ? goToPrevPage : goToNextPage}
                aria-label={prefs.direction === 'rtl' && prefs.mode !== 'vertical' ? 'Previous page' : 'Next page'}
                className="h-8 w-8 rounded-lg border border-slate-500/30 inline-flex items-center justify-center shrink-0 hover:border-rose-500 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          ) : (
            <p className={`text-xs mx-auto truncate ${mutedTextClass}`}>
              {syncMessage ?? 'Select a chapter or load local chapter pages to start reading'}
            </p>
          )}
        </div>

        {/* Right: Hide HUD button */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setChromeVisible(false)}
            title="Hide reader bars (H)"
            aria-label="Hide reader bars"
            className={`h-9 w-9 rounded-lg border inline-flex items-center justify-center cursor-pointer ${
              isPaper ? 'border-stone-300 bg-white/80' : 'border-white/15 bg-white/5 hover:bg-white/10'
            }`}
          >
            <EyeOff className="w-4 h-4" />
          </button>
        </div>
      </footer>
    </div>
  );
}
