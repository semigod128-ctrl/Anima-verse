import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FastForward,
  Film,
  Info,
  Languages,
  Lightbulb,
  Link2,
  Mic,
  Play,
  RotateCcw,
  Subtitles,
  Tv,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import { getCustomCatalogItemById, upsertListEntry } from '../lib/firestoreService.ts';
import {
  formatMediaFormat,
  formatStatusLabel,
  HERO_FALLBACK_IMAGE,
  type MediaDetail,
  type MediaSummary,
  type StreamAudioTrack,
} from '../types.ts';

interface WatchRoomPageProps {
  mediaId: number;
  initialEpisode?: number;
  audioTrack: StreamAudioTrack;
  onChangeAudioTrack: (track: StreamAudioTrack) => void;
  onBack: () => void;
  onWatchMedia: (mediaId: number, episode?: number, audio?: StreamAudioTrack) => void;
  onSelectMedia: (mediaId: number) => void;
  onQuickTrack: (media: MediaSummary) => void;
}

type PlayerMode = 'trailer' | 'streams' | 'player';

interface LoadedTrackSource {
  src: string;
  label: string;
  isBlob: boolean;
}

const AUDIO_TRACK_OPTIONS: Array<{
  id: StreamAudioTrack;
  shortLabel: string;
  fullLabel: string;
  querySuffix: string;
  description: string;
}> = [
  {
    id: 'sub',
    shortLabel: 'Sub (JP)',
    fullLabel: 'Japanese Audio · English Sub',
    querySuffix: 'english sub official free',
    description: 'Original Japanese voice cast with English subtitles',
  },
  {
    id: 'dub-en',
    shortLabel: 'English Dub',
    fullLabel: 'English Dubbed Audio',
    querySuffix: 'english dub official free',
    description: 'English dubbed episodes across free official channels',
  },
  {
    id: 'dub-hi',
    shortLabel: 'Hindi Dub',
    fullLabel: 'Hindi Dubbed Audio (हिन्दी)',
    querySuffix: 'hindi dubbed official free',
    description: 'Hindi dubbed episodes via Muse India, Ani-One & official free channels',
  },
];

function convertSrtToVtt(srtText: string): string {
  const normalized = srtText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (normalized.startsWith('WEBVTT')) return normalized;
  const converted = normalized.replace(
    /(\d{2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}),(\d{3})/g,
    '$1.$2 --> $3.$4',
  );
  return `WEBVTT\n\n${converted}\n`;
}

function isSafeHttpsStreamUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function WatchRoomPage({
  mediaId,
  initialEpisode,
  audioTrack,
  onChangeAudioTrack,
  onBack,
  onWatchMedia,
  onSelectMedia,
  onQuickTrack,
}: WatchRoomPageProps) {
  const { user, myListMap, refreshMyList, openAuthModal } = useAuth();
  const [media, setMedia] = useState<MediaDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<PlayerMode>('trailer');
  const [currentEpisode, setCurrentEpisode] = useState<number>(Math.max(1, initialEpisode ?? 1));
  const [epChunkIndex, setEpChunkIndex] = useState(0);
  const [lightsOut, setLightsOut] = useState(false);

  const [savingProgress, setSavingProgress] = useState(false);
  const [progressFeedback, setProgressFeedback] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackBlobUrlsRef = useRef<Set<string>>(new Set());
  const subtitleBlobUrlRef = useRef<string | null>(null);
  const pendingSeekRef = useRef<{ time: number; resume: boolean } | null>(null);

  const [trackSources, setTrackSources] = useState<
    Partial<Record<StreamAudioTrack, LoadedTrackSource>>
  >({});
  const [subtitleUrl, setSubtitleUrl] = useState<string | null>(null);
  const [subtitleLabel, setSubtitleLabel] = useState<string>('');
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [directUrlInput, setDirectUrlInput] = useState('');
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [autoMarkOnEnd, setAutoMarkOnEnd] = useState(true);

  const activeVideoSource =
    trackSources[audioTrack] ??
    trackSources.sub ??
    trackSources['dub-en'] ??
    trackSources['dub-hi'] ??
    null;
  const videoSrc = activeVideoSource?.src ?? null;
  const videoLabel = activeVideoSource?.label ?? '';

  const clearAllMediaBlobs = useCallback(() => {
    for (const u of trackBlobUrlsRef.current) {
      URL.revokeObjectURL(u);
    }
    trackBlobUrlsRef.current.clear();
    if (subtitleBlobUrlRef.current) {
      URL.revokeObjectURL(subtitleBlobUrlRef.current);
      subtitleBlobUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearAllMediaBlobs();
    };
  }, [clearAllMediaBlobs]);

  const loadMedia = useCallback(async () => {
    setLoading(true);
    setError(null);
    clearAllMediaBlobs();
    setTrackSources({});
    setSubtitleUrl(null);
    setSubtitleLabel('');
    setPlayerError(null);

    try {
      let detail: MediaDetail;
      if (mediaId >= 90000000) {
        const custom = await getCustomCatalogItemById(mediaId);
        if (!custom) throw new Error('Title not found.');
        detail = {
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
          trailer: null,
          streamingEpisodes: [],
          streamingLinks: [],
        };
      } else {
        const res = await apiRequest<{ media?: MediaDetail }>(`/api/anilist/media/${mediaId}`);
        if (!res?.media) throw new Error('Could not load title details.');
        detail = res.media;
      }

      setMedia(detail);
      setMode(detail.trailer ? 'trailer' : 'streams');

      const existing = myListMap.get(mediaId);
      const maxEp = detail.episodes && detail.episodes > 0 ? detail.episodes : 5000;
      const defaultEp = initialEpisode
        ? Math.min(maxEp, Math.max(1, initialEpisode))
        : existing
          ? Math.min(maxEp, Math.max(1, existing.progress + 1))
          : 1;
      setCurrentEpisode(defaultEp);
      setEpChunkIndex(Math.floor((defaultEp - 1) / 50));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load watch room.');
    } finally {
      setLoading(false);
    }
  }, [mediaId, initialEpisode, clearAllMediaBlobs, myListMap]);

  useEffect(() => {
    void loadMedia();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [loadMedia]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, videoSrc]);

  // Toggle HTML5 textTracks when user toggles CC On/Off
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !el.textTracks) return;
    for (let i = 0; i < el.textTracks.length; i += 1) {
      el.textTracks[i].mode = subtitlesEnabled ? 'showing' : 'hidden';
    }
  }, [subtitlesEnabled, subtitleUrl, videoSrc]);

  const trackedEntry = myListMap.get(mediaId) ?? null;

  const totalEpisodes = useMemo(() => {
    if (!media) return 12;
    if (media.episodes && media.episodes > 0) return media.episodes;
    if (media.nextAiringEpisode && media.nextAiringEpisode.episode > 1) {
      return media.nextAiringEpisode.episode - 1;
    }
    if (media.streamingEpisodes && media.streamingEpisodes.length > 0) {
      return media.streamingEpisodes.length;
    }
    return 12;
  }, [media]);

  const chunkCount = Math.max(1, Math.ceil(totalEpisodes / 50));
  const chunkStart = epChunkIndex * 50 + 1;
  const chunkEnd = Math.min(totalEpisodes, chunkStart + 49);

  const handleMarkEpisodeWatched = useCallback(
    async (episodeNum: number) => {
      if (!media) return;
      if (!user) {
        openAuthModal('login');
        return;
      }
      setSavingProgress(true);
      setProgressFeedback(null);
      try {
        const existing = myListMap.get(media.id);
        const reachedEnd = Boolean(media.episodes && episodeNum >= media.episodes);
        await upsertListEntry(user.id, user, {
          mediaId: media.id,
          mediaType: media.type,
          title: media.title,
          coverImage: media.coverImage,
          genres: media.genres,
          studios: media.studios,
          format: media.format,
          totalEpisodes: media.episodes ?? existing?.totalEpisodes ?? null,
          duration: media.duration ?? existing?.duration ?? 24,
          averageScore: media.averageScore ?? existing?.averageScore ?? null,
          releaseYear: media.releaseYear ?? existing?.releaseYear ?? null,
          status: reachedEnd ? 'completed' : existing?.status === 'rewatching' ? 'rewatching' : 'watching',
          progress: episodeNum,
          score: existing?.score ?? 0,
          notes: existing?.notes ?? '',
          rewatchCount: existing?.rewatchCount ?? 0,
          shareActivity: false,
        });
        await refreshMyList();
        setProgressFeedback(
          reachedEnd
            ? `Completed! Marked all ${episodeNum} episodes watched.`
            : `Synced Ep ${episodeNum} to your watchlist.`,
        );
        window.setTimeout(() => setProgressFeedback(null), 3000);
      } catch {
        setProgressFeedback('Could not save progress right now.');
      } finally {
        setSavingProgress(false);
      }
    },
    [media, user, myListMap, openAuthModal, refreshMyList],
  );

  const handleSelectAudioTrack = (nextTrack: StreamAudioTrack) => {
    // Preserve exact timestamp when switching between loaded Sub / English Dub / Hindi Dub video files
    const el = videoRef.current;
    if (el && trackSources[nextTrack] && nextTrack !== audioTrack) {
      pendingSeekRef.current = {
        time: el.currentTime,
        resume: !el.paused,
      };
    }
    onChangeAudioTrack(nextTrack);
  };

  const handleSelectLocalFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      setPlayerError('Please choose a valid video file (MP4, WebM, MKV, MOV).');
      return;
    }
    const prev = trackSources[audioTrack];
    if (prev?.isBlob) {
      URL.revokeObjectURL(prev.src);
      trackBlobUrlsRef.current.delete(prev.src);
    }
    const objUrl = URL.createObjectURL(file);
    trackBlobUrlsRef.current.add(objUrl);
    setTrackSources((current) => ({
      ...current,
      [audioTrack]: { src: objUrl, label: file.name, isBlob: true },
    }));
    setPlayerError(null);
    setMode('player');
    e.target.value = '';
  };

  const handleSelectSubtitleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.vtt') && !lower.endsWith('.srt')) {
      setPlayerError('Please select a .vtt or .srt subtitle file.');
      return;
    }
    try {
      const text = await file.text();
      const vttContent = lower.endsWith('.srt') ? convertSrtToVtt(text) : text;
      if (subtitleBlobUrlRef.current) {
        URL.revokeObjectURL(subtitleBlobUrlRef.current);
      }
      const vttBlob = new Blob([vttContent], { type: 'text/vtt;charset=utf-8' });
      const vttUrl = URL.createObjectURL(vttBlob);
      subtitleBlobUrlRef.current = vttUrl;
      setSubtitleUrl(vttUrl);
      setSubtitleLabel(file.name);
      setSubtitlesEnabled(true);
      setPlayerError(null);
    } catch {
      setPlayerError('Could not read the selected subtitle file.');
    }
    e.target.value = '';
  };

  const handleLoadDirectUrl = (e: FormEvent) => {
    e.preventDefault();
    const valid = isSafeHttpsStreamUrl(directUrlInput);
    if (!valid) {
      setPlayerError('Enter a valid https:// direct MP4 or WebM video URL.');
      return;
    }
    const prev = trackSources[audioTrack];
    if (prev?.isBlob) {
      URL.revokeObjectURL(prev.src);
      trackBlobUrlsRef.current.delete(prev.src);
    }
    setTrackSources((current) => ({
      ...current,
      [audioTrack]: { src: valid, label: 'Direct HTTPS Stream', isBlob: false },
    }));
    setPlayerError(null);
    setMode('player');
  };

  const seekVideoBy = (deltaSec: number) => {
    const el = videoRef.current;
    if (!el) return;
    const next = Math.max(0, Math.min(el.duration || Number.MAX_SAFE_INTEGER, el.currentTime + deltaSec));
    el.currentTime = next;
  };

  const selectEpisode = (ep: number) => {
    const clamped = Math.max(1, Math.min(totalEpisodes, ep));
    setCurrentEpisode(clamped);
    setEpChunkIndex(Math.floor((clamped - 1) / 50));
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="h-8 w-44 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 aspect-video rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="lg:col-span-4 h-96 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !media) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center">
        <p className="text-lg font-semibold text-slate-900 dark:text-white">
          {error ?? 'Could not open watch room.'}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 px-4 py-2 rounded-lg bg-rose-600 text-white text-sm font-medium cursor-pointer"
        >
          Back to Watch Hub
        </button>
      </div>
    );
  }

  const streamingLinks = media.streamingLinks ?? [];
  const freeLinks = streamingLinks.filter((l) => l.isFree);
  const streamingEpisodes = media.streamingEpisodes ?? [];
  const activeTrackMeta =
    AUDIO_TRACK_OPTIONS.find((opt) => opt.id === audioTrack) ?? AUDIO_TRACK_OPTIONS[0];

  const freeYoutubeSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    `${media.title} episode ${currentEpisode} ${activeTrackMeta.querySuffix}`,
  )}`;
  const museIndiaHindiUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    `Muse India ${media.title} hindi episode ${currentEpisode}`,
  )}`;
  const aniOneSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    audioTrack === 'dub-hi'
      ? `Ani-One ${media.title} hindi episode ${currentEpisode}`
      : audioTrack === 'dub-en'
        ? `Ani-One ${media.title} english dub episode ${currentEpisode}`
        : `Ani-One Asia ${media.title} episode ${currentEpisode} english sub`,
  )}`;
  const dubTrailerUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    `${media.title} official ${audioTrack === 'dub-hi' ? 'hindi dub' : 'english dub'} trailer`,
  )}`;
  const isCurrentWatched = Boolean(trackedEntry && trackedEntry.progress >= currentEpisode);

  const upNextItems: MediaSummary[] = [
    ...media.recommendations.filter((r) => r.type === 'ANIME'),
    ...media.relations
      .filter((rel) => rel.type === 'ANIME')
      .map((rel) => ({
        id: rel.id,
        type: rel.type,
        title: rel.title,
        englishTitle: rel.title,
        romajiTitle: null,
        nativeTitle: null,
        coverImage: rel.coverImage,
        coverColor: null,
        bannerImage: null,
        averageScore: rel.averageScore,
        popularity: 0,
        favourites: 0,
        releaseYear: rel.releaseYear,
        season: null,
        episodes: null,
        chapters: null,
        volumes: null,
        duration: null,
        format: rel.format,
        status: rel.status,
        genres: [],
        studios: [],
        description: '',
      })),
  ]
    .filter((item, idx, arr) => item.id !== media.id && arr.findIndex((x) => x.id === item.id) === idx)
    .slice(0, 6);

  return (
    <div
      className={`min-h-screen pb-16 transition-colors duration-300 ${
        lightsOut ? 'bg-[#05070B] text-slate-100' : ''
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6">
        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
            <div className="min-w-0">
              <p className="text-[11px] font-mono uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                Free Cinema Room · Episode {currentEpisode} · {activeTrackMeta.shortLabel}
              </p>
              <h1 className="font-display text-lg sm:text-2xl font-bold tracking-tight text-slate-950 dark:text-white truncate">
                {media.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLightsOut((v) => !v)}
              className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                lightsOut
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Lightbulb className="w-3.5 h-3.5" />
              {lightsOut ? 'Lights On' : 'Lights Out'}
            </button>
            <button
              type="button"
              onClick={() => onSelectMedia(media.id)}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Info className="w-3.5 h-3.5" />
              Details
            </button>
          </div>
        </div>

        {/* Main 12-Column Cinema Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-5">
            {/* Free Mode Switcher + Sub / English Dub / Hindi Dub Selector */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex flex-wrap rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-[#121824] p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setMode('trailer')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'trailer'
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                  }`}
                >
                  <Film className="w-3.5 h-3.5" />
                  Free Trailer
                </button>
                <button
                  type="button"
                  onClick={() => setMode('streams')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'streams'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                  }`}
                >
                  <Tv className="w-3.5 h-3.5" />
                  Free Streams (Ep {currentEpisode})
                </button>
                <button
                  type="button"
                  onClick={() => setMode('player')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'player'
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                  }`}
                >
                  <Play className="w-3.5 h-3.5" />
                  My Video Player
                </button>
              </div>

              {/* Sub & Dub Language Switcher */}
              <div
                role="group"
                aria-label="Audio track and dubbed language"
                className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-[#121824] p-1 gap-1"
              >
                {AUDIO_TRACK_OPTIONS.map((opt) => {
                  const active = audioTrack === opt.id;
                  const hasLoadedTrack = Boolean(trackSources[opt.id]);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectAudioTrack(opt.id)}
                      className={`px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
                      <span>{opt.shortLabel}</span>
                      {hasLoadedTrack && mode === 'player' && (
                        <Check className="w-3 h-3 opacity-90" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 16:9 Cinema Stage */}
            <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-black shadow-2xl">
              {mode === 'trailer' && (
                <div className="aspect-video w-full relative bg-black">
                  {media.trailer ? (
                    <iframe
                      title={`${media.title} Official Trailer`}
                      src={media.trailer.embedUrl}
                      className="w-full h-full border-0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                      referrerPolicy="strict-origin-when-cross-origin"
                    />
                  ) : (
                    <div className="w-full h-full relative flex flex-col items-center justify-center p-6 text-center">
                      <img
                        src={media.bannerImage || media.coverImage || HERO_FALLBACK_IMAGE}
                        alt={media.title}
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover opacity-30"
                      />
                      <div className="relative z-10 max-w-md space-y-3">
                        <p className="text-base font-semibold text-white">
                          No official embeddable trailer listed on AniList
                        </p>
                        <p className="text-xs text-slate-300">
                          Launch a free official channel or play your local episode directly in the
                          built-in cinema player.
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                          <button
                            type="button"
                            onClick={() => setMode('streams')}
                            className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                          >
                            Open Free Streams
                          </button>
                          <button
                            type="button"
                            onClick={() => setMode('player')}
                            className="h-9 px-4 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold cursor-pointer"
                          >
                            Use My Video Player
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {mode === 'streams' && (
                <div className="aspect-video w-full relative overflow-hidden bg-slate-950 flex items-center justify-center p-6">
                  <img
                    src={media.bannerImage || media.coverImage || HERO_FALLBACK_IMAGE}
                    alt={media.title}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover opacity-25"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/75 to-slate-950/50" />

                  <div className="relative z-10 max-w-2xl w-full text-center space-y-4">
                    <p className="text-xs font-mono uppercase tracking-wider text-emerald-400">
                      100% Free Legal Streams · Episode {currentEpisode} · {activeTrackMeta.fullLabel}
                    </p>
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                      Watch {media.title} — Ep {currentEpisode} ({activeTrackMeta.shortLabel})
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-300">
                      {activeTrackMeta.description}
                      {freeLinks.length > 0
                        ? ` · Verified free channels: ${freeLinks.map((l) => l.site).join(', ')}.`
                        : '.'}
                    </p>

                    <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                      <a
                        href={freeYoutubeSearchUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-10 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        Free {activeTrackMeta.shortLabel} on YouTube
                        <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                      </a>

                      {audioTrack === 'dub-hi' && (
                        <a
                          href={museIndiaHindiUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                        >
                          <Languages className="w-4 h-4" />
                          Muse India (Hindi Free)
                          <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                        </a>
                      )}

                      <a
                        href={aniOneSearchUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-10 px-4 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                      >
                        <Tv className="w-4 h-4" />
                        Ani-One ({activeTrackMeta.shortLabel})
                        <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                      </a>

                      {freeLinks.slice(0, 2).map((link) => (
                        <a
                          key={link.id}
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-10 px-4 rounded-lg bg-white/12 hover:bg-white/20 border border-white/20 text-white text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          {link.site}
                          <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                        </a>
                      ))}

                      <button
                        type="button"
                        onClick={() => setMode('player')}
                        className="h-10 px-4 rounded-lg bg-white/12 hover:bg-white/20 border border-white/20 text-white text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <Upload className="w-4 h-4" />
                        Play {activeTrackMeta.shortLabel} File
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {mode === 'player' && (
                <div className="bg-black">
                  <div className="aspect-video w-full relative bg-black flex items-center justify-center">
                    {videoSrc ? (
                      <video
                        ref={videoRef}
                        src={videoSrc}
                        controls
                        playsInline
                        onLoadedMetadata={() => {
                          const el = videoRef.current;
                          if (!el) return;
                          el.playbackRate = playbackRate;
                          if (pendingSeekRef.current) {
                            const { time, resume } = pendingSeekRef.current;
                            pendingSeekRef.current = null;
                            el.currentTime = Math.min(time, el.duration || time);
                            if (resume) {
                              void el.play().catch(() => null);
                            }
                          }
                        }}
                        onEnded={() => {
                          if (autoMarkOnEnd && user) {
                            void handleMarkEpisodeWatched(currentEpisode);
                          }
                        }}
                        className="w-full h-full bg-black"
                      >
                        {subtitleUrl && (
                          <track
                            kind="subtitles"
                            src={subtitleUrl}
                            label={subtitleLabel || 'Subtitles'}
                            srcLang={audioTrack === 'dub-hi' ? 'hi' : 'en'}
                            default={subtitlesEnabled}
                          />
                        )}
                      </video>
                    ) : (
                      <div className="p-6 text-center max-w-lg space-y-4">
                        <Film className="w-9 h-9 text-rose-500 mx-auto" />
                        <div>
                          <p className="text-base font-semibold text-white">
                            Free Built-In Cinema Player ({activeTrackMeta.shortLabel})
                          </p>
                          <p className="text-xs text-slate-400 mt-1">
                            Load a {activeTrackMeta.shortLabel} video file or HTTPS MP4/WebM link, plus optional .vtt / .srt subtitles. You can load separate Sub, English Dub, and Hindi Dub files and switch tracks without losing your timestamp.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-center gap-2.5">
                          <label className="h-10 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors">
                            <Upload className="w-4 h-4" />
                            Load {activeTrackMeta.shortLabel} Video
                            <input
                              type="file"
                              accept="video/*"
                              onChange={handleSelectLocalFile}
                              className="sr-only"
                            />
                          </label>
                          <label className="h-10 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium inline-flex items-center gap-2 cursor-pointer transition-colors">
                            <Subtitles className="w-4 h-4" />
                            {subtitleLabel ? 'Change Subtitles' : 'Add .VTT / .SRT Subtitles'}
                            <input
                              type="file"
                              accept=".vtt,.srt"
                              onChange={handleSelectSubtitleFile}
                              className="sr-only"
                            />
                          </label>
                        </div>

                        <form onSubmit={handleLoadDirectUrl} className="flex gap-2 pt-1">
                          <div className="relative flex-1">
                            <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="url"
                              value={directUrlInput}
                              onChange={(e) => setDirectUrlInput(e.target.value)}
                              placeholder={`https://example.com/episode-${audioTrack}.mp4`}
                              className="w-full h-9 pl-8 pr-3 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
                            />
                          </div>
                          <button
                            type="submit"
                            className="h-9 px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white cursor-pointer"
                          >
                            Load URL
                          </button>
                        </form>

                        {playerError && (
                          <p className="text-xs text-rose-400">{playerError}</p>
                        )}
                      </div>
                    )}
                  </div>

                  {videoSrc && (
                    <div className="px-4 py-2.5 bg-slate-950 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-rose-400">
                          {activeTrackMeta.shortLabel}
                        </span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => seekVideoBy(-10)}
                          className="h-7 px-2.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          -10s
                        </button>
                        <button
                          type="button"
                          onClick={() => seekVideoBy(85)}
                          className="h-7 px-2.5 rounded bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/40 text-rose-300 font-mono inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FastForward className="w-3 h-3" />
                          Skip Intro (+85s)
                        </button>
                        <select
                          aria-label="Playback speed"
                          value={playbackRate}
                          onChange={(e) => setPlaybackRate(Number(e.target.value))}
                          className="h-7 px-2 rounded bg-slate-800 text-slate-200 font-mono border border-slate-700 cursor-pointer"
                        >
                          {[0.75, 1, 1.25, 1.5, 2].map((rate) => (
                            <option key={rate} value={rate}>
                              {rate}x
                            </option>
                          ))}
                        </select>
                        <label className="h-7 px-2.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1 cursor-pointer">
                          <Subtitles className="w-3 h-3" />
                          <span>{subtitleUrl ? 'Sub File' : '+ Sub'}</span>
                          <input
                            type="file"
                            accept=".vtt,.srt"
                            onChange={handleSelectSubtitleFile}
                            className="sr-only"
                          />
                        </label>
                        {subtitleUrl && (
                          <button
                            type="button"
                            onClick={() => setSubtitlesEnabled((v) => !v)}
                            className={`h-7 px-2 rounded font-mono text-[11px] cursor-pointer ${
                              subtitlesEnabled
                                ? 'bg-emerald-600/25 text-emerald-300 border border-emerald-500/40'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            CC {subtitlesEnabled ? 'ON' : 'OFF'}
                          </button>
                        )}
                        <label className="h-7 px-2.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1 cursor-pointer">
                          <Upload className="w-3 h-3" />
                          <span>Set {activeTrackMeta.shortLabel}</span>
                          <input
                            type="file"
                            accept="video/*"
                            onChange={handleSelectLocalFile}
                            className="sr-only"
                          />
                        </label>
                        <span className="text-slate-400 truncate max-w-[140px] hidden md:inline">
                          {videoLabel}
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={autoMarkOnEnd}
                            onChange={(e) => setAutoMarkOnEnd(e.target.checked)}
                            className="accent-rose-600"
                          />
                          Auto-mark Ep {currentEpisode}
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            clearAllMediaBlobs();
                            setTrackSources({});
                            setSubtitleUrl(null);
                            setSubtitleLabel('');
                          }}
                          className="text-slate-400 hover:text-white cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {mode === 'trailer' && media.trailer && (
                <div className="px-4 py-2.5 bg-slate-950 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-300">
                  <span>
                    Official Trailer via{' '}
                    <span className="capitalize font-medium text-white">{media.trailer.site}</span>
                  </span>
                  <div className="flex items-center gap-4">
                    {audioTrack !== 'sub' && (
                      <a
                        href={dubTrailerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-emerald-400 hover:text-emerald-300 font-medium"
                      >
                        {audioTrack === 'dub-hi' ? 'Hindi Dub Trailer' : 'English Dub Trailer'}
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <a
                      href={media.trailer.watchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-rose-400 hover:text-rose-300 font-medium"
                    >
                      Open on {media.trailer.site === 'youtube' ? 'YouTube' : 'Dailymotion'}
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              )}
            </div>

            {/* Episode Navigation & Watchlist Sync Bar */}
            <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentEpisode <= 1}
                  onClick={() => selectEpisode(currentEpisode - 1)}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Prev
                </button>
                <span className="px-2.5 text-xs sm:text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                  Ep {currentEpisode} / {media.episodes ?? totalEpisodes}
                </span>
                <button
                  type="button"
                  disabled={currentEpisode >= totalEpisodes}
                  onClick={() => selectEpisode(currentEpisode + 1)}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={savingProgress}
                  onClick={() => void handleMarkEpisodeWatched(currentEpisode)}
                  className={`h-9 px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 ${
                    isCurrentWatched
                      ? 'bg-emerald-600/15 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-600 hover:bg-rose-500 text-white'
                  }`}
                >
                  <Check className="w-4 h-4" />
                  {savingProgress
                    ? 'Saving...'
                    : isCurrentWatched
                      ? `Ep ${currentEpisode} Watched`
                      : `Mark Ep ${currentEpisode} Watched`}
                </button>

                <button
                  type="button"
                  onClick={() => onQuickTrack(media)}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  {trackedEntry ? formatStatusLabel(trackedEntry.status) : 'Add to List'}
                </button>
              </div>
            </div>

            {progressFeedback && (
              <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 px-1">
                {progressFeedback}
              </p>
            )}

            {/* Interactive Episode Grid */}
            <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-950 dark:text-white">
                    Episodes ({media.episodes ?? totalEpisodes})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {trackedEntry
                      ? `Your progress: ${trackedEntry.progress} watched`
                      : 'Select any episode to track or stream'}
                  </p>
                </div>

                {chunkCount > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from({ length: Math.min(chunkCount, 12) }).map((_, idx) => {
                      const s = idx * 50 + 1;
                      const e = Math.min(totalEpisodes, s + 49);
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setEpChunkIndex(idx)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-mono tabular-nums cursor-pointer ${
                            epChunkIndex === idx
                              ? 'bg-rose-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {s}–{e}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 gap-2">
                {Array.from({ length: chunkEnd - chunkStart + 1 }).map((_, idx) => {
                  const ep = chunkStart + idx;
                  const isSelected = ep === currentEpisode;
                  const watched = Boolean(trackedEntry && ep <= trackedEntry.progress);
                  return (
                    <button
                      key={ep}
                      type="button"
                      onClick={() => selectEpisode(ep)}
                      className={`h-9 rounded-lg font-mono text-xs font-medium tabular-nums transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-rose-600 text-white shadow-sm'
                          : watched
                            ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25'
                            : 'bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-rose-500/60'
                      }`}
                    >
                      {ep}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Free & Official Streaming Sources */}
            <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-950 dark:text-white">
                    Free &amp; Official Streaming Sources ({activeTrackMeta.shortLabel})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {activeTrackMeta.description} · Free ad-supported channels prioritized first
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <a
                  href={freeYoutubeSearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-500/5 hover:bg-emerald-500/10 flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-950 dark:text-white truncate">
                      YouTube Free · {activeTrackMeta.shortLabel}
                    </p>
                    <p className="text-xs text-emerald-700 dark:text-emerald-400">
                      Free · Episode {currentEpisode} ({activeTrackMeta.fullLabel})
                    </p>
                  </div>
                  <ExternalLink className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                </a>

                {audioTrack === 'dub-hi' && (
                  <a
                    href={museIndiaHindiUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-500/5 hover:bg-emerald-500/10 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-950 dark:text-white truncate">
                        Muse India · Official Hindi Dub
                      </p>
                      <p className="text-xs text-emerald-700 dark:text-emerald-400">
                        Free · Licensed Hindi dubbed YouTube channel
                      </p>
                    </div>
                    <ExternalLink className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  </a>
                )}

                <a
                  href={aniOneSearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-500/5 hover:bg-emerald-500/10 flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-950 dark:text-white truncate">
                      Ani-One Official · {activeTrackMeta.shortLabel}
                    </p>
                    <p className="text-xs text-emerald-700 dark:text-emerald-400">
                      Free · Official YouTube simulcast &amp; dub library
                    </p>
                  </div>
                  <ExternalLink className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                </a>

                {streamingLinks.map((link) => (
                  <a
                    key={link.id}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`p-3 rounded-xl border flex items-center justify-between gap-3 transition-colors ${
                      link.isFree
                        ? 'border-emerald-500/35 bg-emerald-500/5 hover:bg-emerald-500/10'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 hover:border-rose-500/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-950 dark:text-white truncate">
                        {link.site}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        <span
                          className={
                            link.isFree
                              ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                              : ''
                          }
                        >
                          {link.isFree ? 'Free' : 'Official'}
                        </span>
                        {link.language ? ` · ${link.language}` : ''}
                        {link.notes ? ` · ${link.notes}` : ''}
                      </p>
                    </div>
                    <ExternalLink className="w-4 h-4 text-slate-400 shrink-0" />
                  </a>
                ))}
              </div>
            </section>

            {/* Official Streamed Episodes Gallery */}
            {streamingEpisodes.length > 0 && (
              <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-4">
                <h2 className="text-base font-bold text-slate-950 dark:text-white">
                  Official Streamed Episode Links ({streamingEpisodes.length})
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {streamingEpisodes.slice(0, 12).map((ep, idx) => (
                    <a
                      key={`${ep.url}-${idx}`}
                      href={ep.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 hover:border-rose-500/60 transition-colors bg-slate-50 dark:bg-slate-900"
                    >
                      <div className="aspect-video bg-slate-900 relative overflow-hidden">
                        {ep.thumbnail ? (
                          <img
                            src={ep.thumbnail}
                            alt={ep.title}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-500">
                            <Play className="w-5 h-5" />
                          </div>
                        )}
                      </div>
                      <div className="p-2.5">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white line-clamp-1 group-hover:text-rose-500">
                          {ep.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center justify-between">
                          <span>{ep.site}</span>
                          <ExternalLink className="w-3 h-3" />
                        </p>
                      </div>
                    </a>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Right 4 Cols: Series Info + Up Next */}
          <aside className="lg:col-span-4 space-y-5">
            <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-4">
              <div className="flex gap-3.5">
                <img
                  src={media.coverImage || HERO_FALLBACK_IMAGE}
                  alt={media.title}
                  referrerPolicy="no-referrer"
                  className="w-20 h-28 rounded-lg object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
                />
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-slate-950 dark:text-white line-clamp-2">
                    {media.title}
                  </h2>
                  <p className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {media.averageScore ? `★ ${(media.averageScore / 10).toFixed(1)}` : '—'} ·{' '}
                    {media.releaseYear ?? 'TBA'} · {formatMediaFormat(media.format)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                    {media.genres.slice(0, 3).join(' · ')}
                  </p>
                  {media.studios.length > 0 && (
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 truncate">
                      Studio: {media.studios[0]}
                    </p>
                  )}
                </div>
              </div>

              {media.synopsisParagraphs.length > 0 && (
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 line-clamp-5">
                  {media.synopsisParagraphs[0]}
                </p>
              )}

              <button
                type="button"
                onClick={() => onSelectMedia(media.id)}
                className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                View Full Cast, Reviews &amp; Stats
              </button>
            </div>

            {upNextItems.length > 0 && (
              <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-3">
                <h2 className="text-sm font-bold text-slate-950 dark:text-white">
                  Up Next &amp; Similar Anime
                </h2>
                <div className="space-y-2.5">
                  {upNextItems.map((rec) => (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => onWatchMedia(rec.id, 1)}
                      className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70 text-left transition-colors cursor-pointer group"
                    >
                      <img
                        src={rec.coverImage || HERO_FALLBACK_IMAGE}
                        alt={rec.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-11 h-16 rounded-md object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white group-hover:text-rose-500 line-clamp-2">
                          {rec.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                          {rec.averageScore ? `★ ${(rec.averageScore / 10).toFixed(1)}` : '—'} ·{' '}
                          {rec.releaseYear ?? 'TBA'}
                        </p>
                      </div>
                      <Play className="w-4 h-4 text-slate-400 group-hover:text-rose-500 shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
