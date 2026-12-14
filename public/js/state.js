/** Centralized Application Store & Tracking Persistence Helpers. */

import { apiFetch, getAuthToken } from './api.js';
import { buildDayOptions, showToast } from './utils.js';

export const THEME_KEY = 'animeverse:theme';
export const AUDIO_KEY = 'animeverse:stream-audio:v1';
export const GUEST_LIST_KEY = 'animeverse:guest-list:v1';

function readStoredAudio() {
  try {
    const raw = window.localStorage.getItem(AUDIO_KEY);
    if (raw === 'dub-en' || raw === 'dub-hi' || raw === 'sub') return raw;
  } catch {
    // ignore storage errors
  }
  return 'sub';
}

export const state = {
  view: 'home',
  previousView: 'home',
  detailId: null,
  watchId: null,
  watchEp: 1,
  audioTrack: readStoredAudio(),
  user: null,
  trackedMap: new Map(),
  mediaRegistry: new Map(),
  // View caches & local UI state
  homeData: null,
  homeHeroIdx: 0,
  dailyData: null,
  dailyTab: 'schedule',
  dailyDayKey: buildDayOptions()[1]?.key || '',
  dailyTrackedOnly: false,
  mangaData: null,
  mangaHeroIdx: 0,
  mangaShelf: 'ALL',
  mangaGenre: 'All',
  mangaSearch: '',
  browseParams: {
    type: 'ANIME',
    search: '',
    genre: '',
    status: '',
    sort: 'TRENDING_DESC',
    page: 1,
  },
  meta: null,
  listTypeFilter: 'ALL',
  listStatusFilter: 'all',
  socialScope: 'all',
};

export function setAudioTrackPreference(track) {
  if (track === 'sub' || track === 'dub-en' || track === 'dub-hi') {
    state.audioTrack = track;
    try {
      window.localStorage.setItem(AUDIO_KEY, track);
    } catch {
      // ignore
    }
  }
}

export function loadGuestList() {
  try {
    const raw = window.localStorage.getItem(GUEST_LIST_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    if (Array.isArray(arr)) {
      state.trackedMap = new Map(arr.map((e) => [Number(e.mediaId), e]));
    }
  } catch {
    state.trackedMap = new Map();
  }
}

export function saveGuestList() {
  try {
    window.localStorage.setItem(
      GUEST_LIST_KEY,
      JSON.stringify(Array.from(state.trackedMap.values())),
    );
  } catch {
    // ignore
  }
}

export function registerMediaItems(items) {
  if (!Array.isArray(items)) return;
  for (const item of items) {
    if (item && item.id) {
      state.mediaRegistry.set(Number(item.id), item);
    }
  }
}

export function entryToMediaSummary(entry) {
  return {
    id: Number(entry.mediaId),
    type: entry.mediaType === 'MANGA' ? 'MANGA' : 'ANIME',
    title: entry.title || 'Untitled',
    englishTitle: entry.title || null,
    romajiTitle: null,
    nativeTitle: null,
    coverImage: entry.coverImage || '',
    coverColor: null,
    bannerImage: null,
    averageScore: entry.averageScore ?? null,
    popularity: 0,
    favourites: 0,
    releaseYear: entry.releaseYear ?? null,
    season: null,
    episodes: entry.mediaType === 'ANIME' ? entry.totalEpisodes ?? null : null,
    chapters: entry.mediaType === 'MANGA' ? entry.totalEpisodes ?? null : null,
    volumes: null,
    duration: entry.duration ?? null,
    format: entry.format ?? null,
    status: null,
    genres: Array.isArray(entry.genres) ? entry.genres : [],
    studios: Array.isArray(entry.studios) ? entry.studios : [],
    description: '',
  };
}

export async function refreshTrackedList() {
  if (!state.user || !getAuthToken()) {
    loadGuestList();
    return;
  }
  try {
    const res = await apiFetch('/api/lists');
    const entries = Array.isArray(res?.entries) ? res.entries : [];
    state.trackedMap = new Map(entries.map((e) => [Number(e.mediaId), e]));
  } catch {
    // retain current state
  }
}

export async function saveTrackEntry(media, fields) {
  const isManga = media.type === 'MANGA';
  const total = isManga ? media.chapters ?? null : media.episodes ?? null;
  const progress = Math.max(0, Number(fields.progress) || 0);
  const status =
    total && progress >= total && fields.status === 'watching'
      ? 'completed'
      : fields.status || 'watching';

  const payload = {
    mediaType: isManga ? 'MANGA' : 'ANIME',
    title: media.title,
    coverImage: media.coverImage || '',
    genres: Array.isArray(media.genres) ? media.genres : [],
    studios: Array.isArray(media.studios) ? media.studios : [],
    format: media.format ?? null,
    totalEpisodes: total,
    duration: media.duration ?? null,
    averageScore: media.averageScore ?? null,
    releaseYear: media.releaseYear ?? null,
    status,
    progress,
    score: Math.min(10, Math.max(0, Number(fields.score) || 0)),
    notes: String(fields.notes || '').slice(0, 1000),
    rewatchCount: Math.max(0, Number(fields.rewatchCount) || 0),
  };

  if (state.user && getAuthToken()) {
    const res = await apiFetch(`/api/lists/${encodeURIComponent(media.id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    if (res?.entry) {
      state.trackedMap.set(Number(media.id), res.entry);
    }
  } else {
    const entry = {
      id: `local-${media.id}`,
      userId: 'guest',
      mediaId: Number(media.id),
      ...payload,
      updatedAt: new Date().toISOString(),
    };
    state.trackedMap.set(Number(media.id), entry);
    saveGuestList();
  }
}

export async function removeTrackEntry(mediaId) {
  const numId = Number(mediaId);
  if (state.user && getAuthToken()) {
    await apiFetch(`/api/lists/${encodeURIComponent(numId)}`, { method: 'DELETE' });
    state.trackedMap.delete(numId);
  } else {
    state.trackedMap.delete(numId);
    saveGuestList();
  }
}

export async function syncProgress(media, unitNumber, onAfterSync) {
  const existing = state.trackedMap.get(Number(media.id));
  const nextProgress = Math.max(existing ? existing.progress : 0, Math.floor(unitNumber));
  await saveTrackEntry(media, {
    status: existing ? existing.status : 'watching',
    progress: nextProgress,
    score: existing ? existing.score : 0,
    notes: existing ? existing.notes : '',
    rewatchCount: existing ? existing.rewatchCount : 0,
  });
  showToast(
    `Updated ${media.title} to ${media.type === 'MANGA' ? 'Ch.' : 'Ep.'} ${nextProgress}`,
  );
  if (typeof onAfterSync === 'function') {
    onAfterSync();
  }
}
