/** AnimeVerse — Pure Vanilla JavaScript Application (ES Modules, No Frameworks). */

import { createMangaReaderController } from './js/reader.js';
import {
  apiFetch,
  buildDayOptions,
  esc,
  formatListStatus,
  formatLocalClock,
  formatMediaFormat,
  formatRelativeAirTime,
  formatStatusLabel,
  getAuthToken,
  renderMediaCardHtml,
  renderSkeletonGridHtml,
  safeUrl,
  setAuthToken,
  showToast,
  toLocalDayKey,
} from './js/utils.js';
import { createWatchController } from './js/watch.js';

const THEME_KEY = 'animeverse:theme';
const AUDIO_KEY = 'animeverse:stream-audio:v1';
const GUEST_LIST_KEY = 'animeverse:guest-list:v1';

const state = {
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

function readStoredAudio() {
  try {
    const raw = window.localStorage.getItem(AUDIO_KEY);
    if (raw === 'dub-en' || raw === 'dub-hi' || raw === 'sub') return raw;
  } catch {
    // ignore
  }
  return 'sub';
}

function loadGuestList() {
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

function saveGuestList() {
  try {
    window.localStorage.setItem(
      GUEST_LIST_KEY,
      JSON.stringify(Array.from(state.trackedMap.values())),
    );
  } catch {
    // ignore
  }
}

function registerMediaItems(items) {
  if (!Array.isArray(items)) return;
  for (const item of items) {
    if (item && item.id) {
      state.mediaRegistry.set(Number(item.id), item);
    }
  }
}

function entryToMediaSummary(entry) {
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

async function refreshTrackedList() {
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

async function saveTrackEntry(media, fields) {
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

async function removeTrackEntry(mediaId) {
  const numId = Number(mediaId);
  if (state.user && getAuthToken()) {
    await apiFetch(`/api/lists/${encodeURIComponent(numId)}`, { method: 'DELETE' });
    state.trackedMap.delete(numId);
  } else {
    state.trackedMap.delete(numId);
    saveGuestList();
  }
}

async function syncProgress(media, unitNumber) {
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
  if (state.view === 'manga' || state.view === 'list') {
    void renderActiveView();
  }
}

// Initialize Manga Reader & Watch Controllers
const mangaReader = createMangaReaderController({
  onSyncProgress: async (media, chapterNum) => {
    await syncProgress(media, chapterNum);
  },
});

const watchController = createWatchController({
  getAudioTrack: () => state.audioTrack,
  setAudioTrack: (track) => {
    if (track === 'sub' || track === 'dub-en' || track === 'dub-hi') {
      state.audioTrack = track;
      try {
        window.localStorage.setItem(AUDIO_KEY, track);
      } catch {
        // ignore
      }
    }
  },
  getTrackedEntry: (id) => state.trackedMap.get(Number(id)),
  registerMediaItems,
  syncProgress,
});

// =========================================================================
// HEADER, THEME & NAVIGATION
// =========================================================================

function syncThemeUi() {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  const btn = document.getElementById('theme-toggle-btn');
  if (btn) btn.textContent = current === 'dark' ? 'Light' : 'Dark';
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  try {
    window.localStorage.setItem(THEME_KEY, next);
  } catch {
    // ignore
  }
  syncThemeUi();
}

function renderAccountSlot() {
  const slot = document.getElementById('account-slot');
  if (!slot) return;
  if (state.user) {
    const avatar = safeUrl(state.user.avatarUrl);
    slot.innerHTML = `
      <span class="account-chip" title="Signed in as ${esc(state.user.username)}">
        ${avatar ? `<img src="${esc(avatar)}" alt="${esc(state.user.username)}" referrerpolicy="no-referrer" class="account-avatar" />` : ''}
        <span>${esc(state.user.username)}</span>
      </span>
      <button type="button" id="auth-logout-btn" class="btn btn-ghost btn-sm">Sign Out</button>
    `;
    const logoutBtn = document.getElementById('auth-logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        try {
          await apiFetch('/api/auth/logout', { method: 'POST' });
        } catch {
          // ignore
        }
        setAuthToken(null);
        state.user = null;
        loadGuestList();
        renderAccountSlot();
        showToast('Signed out');
        void renderActiveView();
      });
    }
  } else {
    slot.innerHTML = '<button type="button" id="auth-open-btn" class="btn btn-primary btn-sm">Sign In</button>';
    const openBtn = document.getElementById('auth-open-btn');
    if (openBtn) openBtn.addEventListener('click', () => openAuthModal('login'));
  }
}

function syncNavHighlight() {
  document.querySelectorAll('[data-nav]').forEach((el) => {
    const target = el.getAttribute('data-nav');
    const isActive =
      target === state.view ||
      (target === 'watch' && state.view === 'watch-room') ||
      (target === 'home' && state.view === 'detail');
    el.classList.toggle('is-active', isActive);
  });
}

function navigate(view, opts = {}) {
  if (state.view === 'watch-room' && view !== 'watch-room') {
    watchController.cleanupRoomResources();
  }
  if (view === 'detail' && opts.mediaId) {
    state.previousView = state.view === 'detail' ? state.previousView : state.view;
    state.detailId = Number(opts.mediaId);
  } else if (view === 'watch-room' && opts.mediaId) {
    state.previousView = state.view === 'watch-room' ? state.previousView : state.view;
    state.watchId = Number(opts.mediaId);
    state.watchEp = Math.max(1, Number(opts.episode) || 1);
    if (opts.audio) {
      state.audioTrack = opts.audio;
      try {
        window.localStorage.setItem(AUDIO_KEY, opts.audio);
      } catch {
        // ignore
      }
    }
  } else if (view === 'browse' && opts.browseParams) {
    state.browseParams = {
      type: opts.browseParams.type || 'ANIME',
      search: opts.browseParams.search || '',
      genre: opts.browseParams.genre || '',
      status: opts.browseParams.status || '',
      sort: opts.browseParams.sort || 'TRENDING_DESC',
      page: 1,
    };
  }

  state.view = view;
  const mobileDrawer = document.getElementById('mobile-nav-drawer');
  if (mobileDrawer) mobileDrawer.hidden = true;
  syncNavHighlight();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  void renderActiveView();
}

// =========================================================================
// MODALS (AUTH & LIST TRACKER EDITOR)
// =========================================================================

function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}

function openAuthModal(initialMode = 'login') {
  const root = document.getElementById('modal-root');
  if (!root) return;
  let mode = initialMode;

  const draw = (errMsg = '') => {
    root.innerHTML = `
      <div class="modal-backdrop" id="auth-modal-backdrop" role="dialog" aria-modal="true" aria-label="Account sign in">
        <div class="modal-box">
          <div class="modal-header">
            <h2 class="modal-title">${mode === 'login' ? 'Sign In to AnimeVerse' : 'Create Free Account'}</h2>
            <button type="button" class="btn btn-ghost btn-sm" id="modal-close-btn">Close</button>
          </div>
          <div class="segmented" style="margin-bottom:16px;width:100%;">
            <button type="button" class="seg-btn ${mode === 'login' ? 'is-active' : ''}" style="flex:1;" data-auth-tab="login">Sign In</button>
            <button type="button" class="seg-btn ${mode === 'register' ? 'is-active' : ''}" style="flex:1;" data-auth-tab="register">Register</button>
          </div>
          ${errMsg ? `<div class="form-error" style="margin-bottom:14px;">${esc(errMsg)}</div>` : ''}
          <form id="auth-form" class="form-stack">
            ${
              mode === 'register'
                ? `
              <label class="form-label">
                Username
                <input type="text" name="username" class="input-field" required minlength="3" maxlength="24" placeholder="otaku_reader" />
              </label>
              <label class="form-label">
                Email
                <input type="email" name="email" class="input-field" required placeholder="you@example.com" />
              </label>
            `
                : `
              <label class="form-label">
                Username or Email
                <input type="text" name="identifier" class="input-field" required placeholder="username or email" />
              </label>
            `
            }
            <label class="form-label">
              Password
              <input type="password" name="password" class="input-field" required minlength="8" placeholder="At least 8 characters" />
            </label>
            <button type="submit" class="btn btn-primary" style="width:100%;margin-top:4px;">
              ${mode === 'login' ? 'Sign In' : 'Create Free Account'}
            </button>
          </form>
        </div>
      </div>
    `;

    root.querySelector('#modal-close-btn')?.addEventListener('click', closeModal);
    root.querySelector('#auth-modal-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'auth-modal-backdrop') closeModal();
    });
    root.querySelectorAll('[data-auth-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        mode = btn.getAttribute('data-auth-tab') || 'login';
        draw('');
      });
    });

    root.querySelector('#auth-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        if (mode === 'register') {
          const res = await apiFetch('/api/auth/register', {
            method: 'POST',
            body: JSON.stringify({
              username: String(fd.get('username') || '').trim(),
              email: String(fd.get('email') || '').trim(),
              password: String(fd.get('password') || ''),
            }),
          });
          setAuthToken(res.token);
          state.user = res.user;
        } else {
          const res = await apiFetch('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({
              identifier: String(fd.get('identifier') || '').trim(),
              password: String(fd.get('password') || ''),
            }),
          });
          setAuthToken(res.token);
          state.user = res.user;
        }
        await refreshTrackedList();
        renderAccountSlot();
        closeModal();
        showToast(`Welcome, ${state.user.username}!`);
        void renderActiveView();
      } catch (err) {
        draw(err instanceof Error ? err.message : 'Authentication failed.');
      }
    });
  };

  draw();
}

function openListEditorModal(media) {
  const root = document.getElementById('modal-root');
  if (!root || !media) return;
  const existing = state.trackedMap.get(Number(media.id));
  const isManga = media.type === 'MANGA';
  const total = isManga ? media.chapters : media.episodes;

  root.innerHTML = `
    <div class="modal-backdrop" id="list-modal-backdrop" role="dialog" aria-modal="true" aria-label="Edit list entry">
      <div class="modal-box">
        <div class="modal-header">
          <h2 class="modal-title">${esc(media.title)}</h2>
          <button type="button" class="btn btn-ghost btn-sm" id="list-modal-close">Close</button>
        </div>
        <form id="list-editor-form" class="form-stack">
          <label class="form-label">
            Status
            <select name="status" class="select-field">
              ${['watching', 'completed', 'planning', 'on_hold', 'dropped', 'rewatching']
                .map(
                  (st) =>
                    `<option value="${st}" ${(existing?.status || 'watching') === st ? 'selected' : ''}>${esc(formatListStatus(st, media.type))}</option>`,
                )
                .join('')}
            </select>
          </label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
            <label class="form-label">
              ${isManga ? 'Chapters Read' : 'Episodes Watched'}${total ? ` (max ${esc(total)})` : ''}
              <input type="number" name="progress" min="0" ${total ? `max="${esc(total)}"` : ''} value="${esc(existing?.progress ?? 0)}" class="input-field mono" />
            </label>
            <label class="form-label">
              Score (0–10)
              <input type="number" name="score" min="0" max="10" step="0.5" value="${esc(existing?.score ?? 0)}" class="input-field mono" />
            </label>
          </div>
          <label class="form-label">
            Notes
            <textarea name="notes" class="textarea-field" placeholder="Personal thoughts, favorite arcs, or chapter notes...">${esc(existing?.notes || '')}</textarea>
          </label>
          <div style="display:flex;justify-content:space-between;gap:10px;margin-top:6px;">
            ${
              existing
                ? '<button type="button" id="list-delete-btn" class="btn btn-ghost">Remove</button>'
                : '<span></span>'
            }
            <button type="submit" class="btn btn-primary">Save to My List</button>
          </div>
        </form>
      </div>
    </div>
  `;

  root.querySelector('#list-modal-close')?.addEventListener('click', closeModal);
  root.querySelector('#list-modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'list-modal-backdrop') closeModal();
  });

  root.querySelector('#list-delete-btn')?.addEventListener('click', async () => {
    try {
      await removeTrackEntry(media.id);
      closeModal();
      showToast(`Removed ${media.title} from My List`);
      void renderActiveView();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to remove entry');
    }
  });

  root.querySelector('#list-editor-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await saveTrackEntry(media, {
        status: String(fd.get('status') || 'watching'),
        progress: Number(fd.get('progress') || 0),
        score: Number(fd.get('score') || 0),
        notes: String(fd.get('notes') || ''),
      });
      closeModal();
      showToast(`Saved ${media.title} to My List`);
      void renderActiveView();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save entry');
    }
  });
}

// =========================================================================
// VIEW 1: DISCOVER (HOME)
// =========================================================================

async function renderHomeView(container) {
  const draw = () => {
    if (!state.homeData) {
      container.innerHTML = `
        <div class="container page-section">
          <h1 class="section-title">Loading AnimeVerse Catalog...</h1>
          <div style="margin-top:24px;">${renderSkeletonGridHtml(12)}</div>
        </div>
      `;
      return;
    }

    const slides = (state.homeData.trendingAnime || []).slice(0, 5);
    const hero = slides[state.homeHeroIdx] || slides[0];
    const heroTracked = hero ? state.trackedMap.get(hero.id) : null;
    const heroBg = hero ? safeUrl(hero.bannerImage || hero.coverImage) : '';
    const heroCover = hero ? safeUrl(hero.coverImage) : '';

    const renderShelf = (title, subtitle, items, actionAttr) => {
      if (!Array.isArray(items) || !items.length) return '';
      return `
        <section class="shelf-section">
          <div class="section-head">
            <div>
              <h2 class="section-title">${esc(title)}</h2>
              <p class="section-sub">${esc(subtitle)}</p>
            </div>
            <button type="button" class="text-link-btn" ${actionAttr}>View all &rarr;</button>
          </div>
          <div class="media-grid">
            ${items
              .slice(0, 6)
              .map((m) => renderMediaCardHtml(m, state.trackedMap.get(m.id)))
              .join('')}
          </div>
        </section>
      `;
    };

    const airingToday = state.dailyData?.schedule
      ? state.dailyData.schedule.slice(0, 6)
      : [];
    const nowSec = Math.floor(Date.now() / 1000);

    container.innerHTML = `
      ${
        hero
          ? `
        <section class="hero-banner">
          ${heroBg ? `<img src="${esc(heroBg)}" alt="${esc(hero.title)}" referrerpolicy="no-referrer" class="hero-backdrop" />` : ''}
          <div class="hero-scrim"></div>
          <div class="container hero-content">
            <div class="hero-grid">
              <button type="button" class="hero-poster" data-open-detail="${esc(hero.id)}" aria-label="Open ${esc(hero.title)}">
                ${heroCover ? `<img src="${esc(heroCover)}" alt="${esc(hero.title)}" referrerpolicy="no-referrer" />` : ''}
              </button>
              <div>
                <div class="hero-meta-line mono">
                  <span class="hero-kicker">Trending Spotlight</span>
                  <span aria-hidden="true">&middot;</span>
                  <span>${esc(formatMediaFormat(hero.format))}</span>
                  <span aria-hidden="true">&middot;</span>
                  <span>${esc(formatStatusLabel(hero.status))}</span>
                  ${hero.releaseYear ? `<span aria-hidden="true">&middot;</span><span>${esc(hero.releaseYear)}</span>` : ''}
                  ${hero.averageScore ? `<span aria-hidden="true">&middot;</span><span class="hero-score">&#9733; ${esc((hero.averageScore / 10).toFixed(1))}</span>` : ''}
                </div>
                <h1 class="hero-title">${esc(hero.title)}</h1>
                ${hero.genres?.length ? `<p class="hero-genres">${esc(hero.genres.slice(0, 4).join(' · '))}</p>` : ''}
                ${hero.description ? `<p class="hero-synopsis">${esc(hero.description)}</p>` : ''}

                <div class="hero-actions">
                  <button type="button" class="btn btn-primary btn-lg" data-watch-media="${esc(hero.id)}">Watch Free</button>
                  <button type="button" class="btn btn-hero-glass btn-lg" data-open-detail="${esc(hero.id)}">Series Details</button>
                  <button type="button" class="btn btn-hero-glass btn-lg" data-quick-track="${esc(hero.id)}">
                    ${heroTracked ? `Tracked: Ep. ${esc(heroTracked.progress)}` : '+ Track Series'}
                  </button>
                </div>

                <!-- Instant Live Search -->
                <div class="search-bar-wrap" id="home-search-wrap">
                  <form id="home-search-form" class="search-input-row">
                    <input type="text" id="home-search-input" class="input-field" placeholder="Search live anime & manga titles (e.g. Frieren, One Piece, Berserk)..." autocomplete="off" />
                    <button type="submit" class="btn btn-primary">Search</button>
                  </form>
                  <div id="home-suggest-box" class="suggest-dropdown" hidden></div>
                </div>
              </div>
            </div>

            ${
              slides.length > 1
                ? `
              <div class="hero-strip">
                ${slides
                  .map((s, idx) => {
                    const img = safeUrl(s.coverImage);
                    return `
                      <button type="button" class="hero-thumb-btn ${idx === state.homeHeroIdx ? 'is-active' : ''}" data-home-hero="${idx}">
                        ${img ? `<img src="${esc(img)}" alt="${esc(s.title)}" referrerpolicy="no-referrer" />` : ''}
                        <div>
                          <div class="hero-thumb-title">${esc(s.title)}</div>
                          <div class="hero-thumb-sub mono">${s.averageScore ? `${esc((s.averageScore / 10).toFixed(1))} · ` : ''}${esc(formatMediaFormat(s.format))}</div>
                        </div>
                      </button>
                    `;
                  })
                  .join('')}
              </div>
            `
                : ''
            }
          </div>
        </section>
      `
          : ''
      }

      <div class="container">
        ${
          airingToday.length > 0
            ? `
          <section class="shelf-section">
            <div class="section-head">
              <div>
                <h2 class="section-title">Daily Airing Feed</h2>
                <p class="section-sub">Fresh episodes airing now and coming up next</p>
              </div>
              <button type="button" class="text-link-btn" data-nav="daily">Open Daily Feed &rarr;</button>
            </div>
            <div class="schedule-grid">
              ${airingToday
                .map((item) => {
                  const thumb = safeUrl(item.media.coverImage);
                  const rel = formatRelativeAirTime(item.airingAt, nowSec);
                  return `
                    <div class="schedule-card">
                      ${thumb ? `<img src="${esc(thumb)}" alt="${esc(item.media.title)}" referrerpolicy="no-referrer" class="schedule-thumb" data-open-detail="${esc(item.media.id)}" />` : ''}
                      <div style="min-width:0;flex:1;">
                        <button type="button" class="media-title-btn" data-open-detail="${esc(item.media.id)}">${esc(item.media.title)}</button>
                        <div class="media-meta-text mono" style="margin-top:4px;">
                          Ep ${esc(item.episode)} &middot; ${esc(rel.text)}
                        </div>
                        <div style="margin-top:8px;">
                          <button type="button" class="btn btn-primary btn-sm" data-watch-media="${esc(item.media.id)}" data-watch-ep="${esc(item.episode)}">Watch Ep ${esc(item.episode)}</button>
                        </div>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </section>
        `
            : ''
        }

        ${renderShelf('Trending Anime', 'Hottest anime series right now on AniList', state.homeData.trendingAnime, 'data-browse-preset="ANIME:TRENDING_DESC"')}
        ${renderShelf('Currently Airing', 'Ongoing seasonal broadcasts with weekly episodes', state.homeData.airingAnime, 'data-nav="watch"')}
        ${renderShelf('All-Time Popular Anime', 'Essential series tracked by millions of fans', state.homeData.popularAnime, 'data-browse-preset="ANIME:POPULARITY_DESC"')}
        ${renderShelf('Popular Manga', 'Read free chapters in the immersive manga reader', state.homeData.popularManga, 'data-nav="manga"')}
        ${renderShelf('Recently Updated Manga', 'Ongoing serializations trending this week', state.homeData.recentManga, 'data-nav="manga"')}
        ${renderShelf('Top-Rated Anime', 'Highest critically acclaimed series and films', state.homeData.topRatedAnime, 'data-browse-preset="ANIME:SCORE_DESC"')}
      </div>
    `;

    container.querySelectorAll('[data-home-hero]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.homeHeroIdx = Number(btn.getAttribute('data-home-hero')) || 0;
        draw();
      });
    });

    container.querySelectorAll('[data-browse-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [type, sort] = String(btn.getAttribute('data-browse-preset') || 'ANIME:TRENDING_DESC').split(':');
        navigate('browse', { browseParams: { type, sort } });
      });
    });

    // Instant live search dropdown
    const searchInput = container.querySelector('#home-search-input');
    const suggestBox = container.querySelector('#home-suggest-box');
    const searchForm = container.querySelector('#home-search-form');
    let debounceTimer = null;

    if (searchForm && searchInput) {
      searchForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const q = searchInput.value.trim();
        if (q) navigate('browse', { browseParams: { type: 'ANIME', search: q, sort: 'POPULARITY_DESC' } });
      });

      searchInput.addEventListener('input', () => {
        const q = searchInput.value.trim();
        window.clearTimeout(debounceTimer);
        if (q.length < 2) {
          if (suggestBox) suggestBox.hidden = true;
          return;
        }
        debounceTimer = window.setTimeout(async () => {
          try {
            const res = await apiFetch(`/api/anilist/suggest?q=${encodeURIComponent(q)}`);
            const items = Array.isArray(res?.items) ? res.items : [];
            registerMediaItems(items);
            if (!suggestBox || searchInput.value.trim() !== q) return;
            if (items.length === 0) {
              suggestBox.hidden = true;
              return;
            }
            suggestBox.innerHTML = items
              .map((m) => {
                const img = safeUrl(m.coverImage);
                return `
                  <button type="button" class="suggest-item" data-open-detail="${esc(m.id)}">
                    ${img ? `<img src="${esc(img)}" alt="${esc(m.title)}" referrerpolicy="no-referrer" />` : ''}
                    <div style="min-width:0;">
                      <div style="font-weight:600;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(m.title)}</div>
                      <div class="mono" style="font-size:11.5px;color:var(--text-muted);">${esc(m.type)} &middot; ${esc(m.releaseYear || 'TBA')}</div>
                    </div>
                  </button>
                `;
              })
              .join('');
            suggestBox.hidden = false;
          } catch {
            if (suggestBox) suggestBox.hidden = true;
          }
        }, 320);
      });
    }
  };

  draw();

  if (!state.homeData) {
    try {
      const data = await apiFetch('/api/anilist/home');
      state.homeData = data;
      registerMediaItems([
        ...(data.trendingAnime || []),
        ...(data.popularAnime || []),
        ...(data.airingAnime || []),
        ...(data.upcomingAnime || []),
        ...(data.topRatedAnime || []),
        ...(data.popularManga || []),
        ...(data.recentManga || []),
        ...(data.recommendedAnime || []),
      ]);
      if (state.view === 'home') draw();

      // Stagger daily feed right after home succeeds to prevent AniList burst 429s
      if (!state.dailyData) {
        apiFetch('/api/anilist/daily-feed')
          .then((daily) => {
            state.dailyData = daily;
            registerMediaItems([
              ...(daily.schedule || []).map((s) => s.media),
              ...(daily.recentAnimeUpdates || []),
              ...(daily.recentMangaUpdates || []),
            ]);
            if (state.view === 'home') draw();
          })
          .catch(() => {});
      }
    } catch (err) {
      container.innerHTML = `
        <div class="container page-section">
          <div class="state-card">
            <h2 class="section-title">Catalog temporarily unavailable</h2>
            <p class="section-sub">${esc(err instanceof Error ? err.message : 'Unable to load catalog.')}</p>
            <button type="button" class="btn btn-primary" style="margin-top:16px;" id="home-retry-btn">Try Again</button>
          </div>
        </div>
      `;
      container.querySelector('#home-retry-btn')?.addEventListener('click', () => void renderHomeView(container));
    }
  }
}

// =========================================================================
// VIEW 2: DAILY FEED
// =========================================================================

async function renderDailyFeedView(container) {
  const days = buildDayOptions();
  if (!state.dailyDayKey && days[1]) state.dailyDayKey = days[1].key;

  const draw = () => {
    if (!state.dailyData) {
      container.innerHTML = `
        <div class="container page-section">
          <h1 class="section-title">Daily Updated Feed</h1>
          <p class="section-sub">Loading live 7-day airing schedule and recent anime/manga updates...</p>
          <div style="margin-top:24px;">${renderSkeletonGridHtml(6)}</div>
        </div>
      `;
      return;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const scheduleForDay = (state.dailyData.schedule || []).filter((item) => {
      if (toLocalDayKey(item.airingAt) !== state.dailyDayKey) return false;
      if (state.dailyTrackedOnly && !state.trackedMap.has(item.media.id)) return false;
      return true;
    });

    container.innerHTML = `
      <div class="container page-section">
        <div class="section-head">
          <div>
            <h1 class="section-title">Daily Updated Feed</h1>
            <p class="section-sub">7-day episode release calendar plus freshly updated ongoing anime &amp; manga</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="daily-tracked-toggle">
              ${state.dailyTrackedOnly ? 'My List Only: On' : 'My List Only: Off'}
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="daily-refresh-btn">Refresh</button>
          </div>
        </div>

        <div class="toolbar-row">
          <div class="segmented">
            <button type="button" class="seg-btn ${state.dailyTab === 'schedule' ? 'is-active' : ''}" data-daily-tab="schedule">Episode Schedule</button>
            <button type="button" class="seg-btn ${state.dailyTab === 'anime' ? 'is-active' : ''}" data-daily-tab="anime">Anime Updates</button>
            <button type="button" class="seg-btn ${state.dailyTab === 'manga' ? 'is-active' : ''}" data-daily-tab="manga">Manga Updates</button>
          </div>
        </div>

        ${
          state.dailyTab === 'schedule'
            ? `
          <div class="filter-strip">
            ${days
              .map(
                (d) => `
              <button type="button" class="filter-btn ${state.dailyDayKey === d.key ? 'is-active' : ''}" data-daily-day="${esc(d.key)}">
                ${esc(d.label)} &middot; ${esc(d.sublabel)}
              </button>
            `,
              )
              .join('')}
          </div>
          ${
            scheduleForDay.length === 0
              ? '<div class="state-card"><p class="section-sub">No episodes scheduled for this filter. Try another day or turn off My List Only.</p></div>'
              : `
            <div class="schedule-grid">
              ${scheduleForDay
                .map((item) => {
                  const thumb = safeUrl(item.media.coverImage);
                  const rel = formatRelativeAirTime(item.airingAt, nowSec);
                  return `
                    <div class="schedule-card">
                      ${thumb ? `<img src="${esc(thumb)}" alt="${esc(item.media.title)}" referrerpolicy="no-referrer" class="schedule-thumb" data-open-detail="${esc(item.media.id)}" />` : ''}
                      <div style="min-width:0;flex:1;">
                        <button type="button" class="media-title-btn" data-open-detail="${esc(item.media.id)}">${esc(item.media.title)}</button>
                        <div class="media-meta-text mono" style="margin-top:4px;">
                          Ep ${esc(item.episode)} &middot; ${esc(formatLocalClock(item.airingAt))} &middot; ${esc(rel.text)}
                        </div>
                        <div style="display:flex;gap:8px;margin-top:8px;">
                          <button type="button" class="btn btn-primary btn-sm" data-watch-media="${esc(item.media.id)}" data-watch-ep="${esc(item.episode)}">Watch Ep ${esc(item.episode)}</button>
                          <button type="button" class="btn btn-secondary btn-sm" data-quick-track="${esc(item.media.id)}">+ Track</button>
                        </div>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `
          }
        `
            : state.dailyTab === 'anime'
              ? `<div class="media-grid">${(state.dailyData.recentAnimeUpdates || []).map((m) => renderMediaCardHtml(m, state.trackedMap.get(m.id))).join('')}</div>`
              : `<div class="media-grid">${(state.dailyData.recentMangaUpdates || []).map((m) => renderMediaCardHtml(m, state.trackedMap.get(m.id))).join('')}</div>`
        }
      </div>
    `;

    container.querySelectorAll('[data-daily-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.dailyTab = btn.getAttribute('data-daily-tab') || 'schedule';
        draw();
      });
    });

    container.querySelectorAll('[data-daily-day]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.dailyDayKey = btn.getAttribute('data-daily-day') || state.dailyDayKey;
        draw();
      });
    });

    container.querySelector('#daily-tracked-toggle')?.addEventListener('click', () => {
      state.dailyTrackedOnly = !state.dailyTrackedOnly;
      draw();
    });

    container.querySelector('#daily-refresh-btn')?.addEventListener('click', async () => {
      state.dailyData = null;
      draw();
      await fetchDaily();
    });
  };

  const fetchDaily = async () => {
    try {
      const daily = await apiFetch('/api/anilist/daily-feed');
      state.dailyData = daily;
      registerMediaItems([
        ...(daily.schedule || []).map((s) => s.media),
        ...(daily.recentAnimeUpdates || []),
        ...(daily.recentMangaUpdates || []),
      ]);
      if (state.view === 'daily') draw();
    } catch (err) {
      container.innerHTML = `
        <div class="container page-section">
          <div class="state-card">
            <h2 class="section-title">Daily Feed temporarily unavailable</h2>
            <p class="section-sub">${esc(err instanceof Error ? err.message : 'Unable to load daily feed.')}</p>
            <button type="button" class="btn btn-primary" style="margin-top:16px;" id="daily-retry">Try Again</button>
          </div>
        </div>
      `;
      container.querySelector('#daily-retry')?.addEventListener('click', () => void fetchDaily());
    }
  };

  draw();
  if (!state.dailyData) await fetchDaily();
}

// =========================================================================
// VIEW 3: DEDICATED MANGA SECTION
// =========================================================================

async function renderMangaView(container) {
  const SHELVES = [
    { id: 'ALL', label: 'All Shelves' },
    { id: 'TRENDING', label: 'Trending' },
    { id: 'ONGOING', label: 'Ongoing' },
    { id: 'MANHWA', label: 'Manhwa' },
    { id: 'TOP_RATED', label: 'Top Rated' },
    { id: 'COMPLETED', label: 'Completed' },
  ];
  const GENRES = ['All', 'Action', 'Fantasy', 'Adventure', 'Drama', 'Romance', 'Sci-Fi', 'Psychological', 'Slice of Life'];

  const draw = () => {
    if (!state.mangaData) {
      container.innerHTML = `
        <div class="container page-section">
          <h1 class="section-title">Free Manga &amp; Manhwa Library</h1>
          <p class="section-sub">Loading trending manga, manhwa, and ongoing serializations...</p>
          <div style="margin-top:24px;">${renderSkeletonGridHtml(12)}</div>
        </div>
      `;
      return;
    }

    const slides = (state.mangaData.trendingManga || state.mangaData.popularManga || []).slice(0, 5);
    const hero = slides[state.mangaHeroIdx] || slides[0];
    const heroTracked = hero ? state.trackedMap.get(hero.id) : null;
    const heroBg = hero ? safeUrl(hero.bannerImage || hero.coverImage) : '';
    const heroCover = hero ? safeUrl(hero.coverImage) : '';

    const continueReading = Array.from(state.trackedMap.values())
      .filter((e) => e.mediaType === 'MANGA' && (e.status === 'watching' || e.status === 'rewatching' || e.progress > 0))
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
      .slice(0, 4);

    const filterFn = (list) => {
      const q = state.mangaSearch.trim().toLowerCase();
      return (list || []).filter((item) => {
        if (state.mangaGenre !== 'All' && !(item.genres || []).includes(state.mangaGenre)) return false;
        if (q) {
          const matchTitle = item.title.toLowerCase().includes(q);
          const matchRomaji = (item.romajiTitle || '').toLowerCase().includes(q);
          if (!matchTitle && !matchRomaji) return false;
        }
        return true;
      });
    };

    const isFiltered = state.mangaShelf !== 'ALL' || state.mangaGenre !== 'All' || state.mangaSearch.trim().length > 0;
    const getFilteredItems = () => {
      const seen = new Set();
      const dedupe = (arr) =>
        arr.filter((m) => {
          if (seen.has(m.id)) return false;
          seen.add(m.id);
          return true;
        });
      if (state.mangaShelf === 'TRENDING') return dedupe(filterFn(state.mangaData.trendingManga));
      if (state.mangaShelf === 'ONGOING') return dedupe(filterFn(state.mangaData.releasingManga));
      if (state.mangaShelf === 'MANHWA') return dedupe(filterFn(state.mangaData.manhwaWebtoons));
      if (state.mangaShelf === 'TOP_RATED') return dedupe(filterFn(state.mangaData.topRatedManga));
      if (state.mangaShelf === 'COMPLETED') return dedupe(filterFn(state.mangaData.completedClassics));
      return dedupe(
        filterFn([
          ...(state.mangaData.trendingManga || []),
          ...(state.mangaData.popularManga || []),
          ...(state.mangaData.releasingManga || []),
          ...(state.mangaData.manhwaWebtoons || []),
          ...(state.mangaData.topRatedManga || []),
          ...(state.mangaData.completedClassics || []),
        ]),
      );
    };

    const renderShelf = (title, subtitle, items, sort) => {
      if (!items.length) return '';
      return `
        <section class="shelf-section">
          <div class="section-head">
            <div>
              <h2 class="section-title">${esc(title)}</h2>
              <p class="section-sub">${esc(subtitle)}</p>
            </div>
            <button type="button" class="text-link-btn" data-manga-browse="${esc(sort)}">View all &rarr;</button>
          </div>
          <div class="media-grid">
            ${items.slice(0, 6).map((m) => renderMediaCardHtml(m, state.trackedMap.get(m.id))).join('')}
          </div>
        </section>
      `;
    };

    const focusedItems = isFiltered ? getFilteredItems() : [];

    container.innerHTML = `
      ${
        hero
          ? `
        <section class="hero-banner">
          ${heroBg ? `<img src="${esc(heroBg)}" alt="${esc(hero.title)}" referrerpolicy="no-referrer" class="hero-backdrop" />` : ''}
          <div class="hero-scrim"></div>
          <div class="container hero-content">
            <div class="hero-grid">
              <button type="button" class="hero-poster" data-read-manga="${esc(hero.id)}" aria-label="Read ${esc(hero.title)}">
                ${heroCover ? `<img src="${esc(heroCover)}" alt="${esc(hero.title)}" referrerpolicy="no-referrer" />` : ''}
              </button>
              <div>
                <div class="hero-meta-line mono">
                  <span class="hero-kicker">Free Manga Library</span>
                  <span aria-hidden="true">&middot;</span>
                  <span>${esc(formatMediaFormat(hero.format))}</span>
                  <span aria-hidden="true">&middot;</span>
                  <span>${esc(formatStatusLabel(hero.status))}</span>
                  ${hero.chapters ? `<span aria-hidden="true">&middot;</span><span>${esc(hero.chapters)} chapters</span>` : ''}
                  ${hero.averageScore ? `<span aria-hidden="true">&middot;</span><span class="hero-score">&#9733; ${esc((hero.averageScore / 10).toFixed(1))}</span>` : ''}
                </div>
                <h1 class="hero-title">${esc(hero.title)}</h1>
                ${hero.genres?.length ? `<p class="hero-genres">${esc(hero.genres.slice(0, 4).join(' · '))}</p>` : ''}
                ${hero.description ? `<p class="hero-synopsis">${esc(hero.description)}</p>` : ''}
                <div class="hero-actions">
                  <button type="button" class="btn btn-primary btn-lg" data-read-manga="${esc(hero.id)}">
                    ${heroTracked && heroTracked.progress > 0 ? `Resume Ch. ${esc(heroTracked.progress)}` : 'Read Free Now'}
                  </button>
                  <button type="button" class="btn btn-hero-glass btn-lg" data-open-detail="${esc(hero.id)}">Series Details</button>
                  <button type="button" class="btn btn-hero-glass btn-lg" data-quick-track="${esc(hero.id)}">
                    ${heroTracked ? `Ch. ${esc(heroTracked.progress)}` : '+ Track Series'}
                  </button>
                </div>
              </div>
            </div>

            ${
              slides.length > 1
                ? `
              <div class="hero-strip">
                ${slides
                  .map((s, idx) => {
                    const img = safeUrl(s.coverImage);
                    return `
                      <button type="button" class="hero-thumb-btn ${idx === state.mangaHeroIdx ? 'is-active' : ''}" data-manga-hero="${idx}">
                        ${img ? `<img src="${esc(img)}" alt="${esc(s.title)}" referrerpolicy="no-referrer" />` : ''}
                        <div>
                          <div class="hero-thumb-title">${esc(s.title)}</div>
                          <div class="hero-thumb-sub mono">${s.averageScore ? `${esc((s.averageScore / 10).toFixed(1))} · ` : ''}${esc(formatMediaFormat(s.format))}</div>
                        </div>
                      </button>
                    `;
                  })
                  .join('')}
              </div>
            `
                : ''
            }
          </div>
        </section>
      `
          : ''
      }

      <div class="container page-section">
        ${
          continueReading.length > 0
            ? `
          <section style="margin-bottom:32px;padding-bottom:28px;border-bottom:1px solid var(--border);">
            <div class="section-head">
              <div>
                <h2 class="section-title">Continue Reading</h2>
                <p class="section-sub">Resume your synced chapters right where you left off</p>
              </div>
            </div>
            <div class="continue-grid">
              ${continueReading
                .map((entry) => {
                  const thumb = safeUrl(entry.coverImage);
                  const pct =
                    entry.totalEpisodes && entry.totalEpisodes > 0
                      ? Math.min(100, Math.round((entry.progress / entry.totalEpisodes) * 100))
                      : entry.progress > 0
                        ? 35
                        : 0;
                  const resumeCh = Math.max(1, entry.progress);
                  return `
                    <div class="continue-card">
                      ${thumb ? `<img src="${esc(thumb)}" alt="${esc(entry.title)}" referrerpolicy="no-referrer" class="continue-thumb" data-open-detail="${esc(entry.mediaId)}" />` : ''}
                      <div class="continue-body">
                        <div>
                          <button type="button" class="media-title-btn" data-open-detail="${esc(entry.mediaId)}">${esc(entry.title)}</button>
                          <div class="media-meta-text mono" style="margin-top:3px;">
                            Ch. ${esc(entry.progress)}${entry.totalEpisodes ? ` / ${esc(entry.totalEpisodes)}` : ''}
                          </div>
                          <div class="progress-bar-track"><div class="progress-bar-fill" style="width:${pct}%;"></div></div>
                        </div>
                        <div style="display:flex;gap:6px;margin-top:10px;">
                          <button type="button" class="btn btn-primary btn-sm" style="flex:1;" data-read-manga="${esc(entry.mediaId)}" data-read-ch="${esc(resumeCh)}">Read Ch. ${esc(resumeCh)}</button>
                          <button type="button" class="btn btn-secondary btn-sm mono" data-manga-plus-one="${esc(entry.mediaId)}">+1</button>
                        </div>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </section>
        `
            : ''
        }

        <div class="toolbar-row">
          <div class="segmented">
            ${SHELVES.map(
              (s) =>
                `<button type="button" class="seg-btn ${state.mangaShelf === s.id ? 'is-active' : ''}" data-manga-shelf="${esc(s.id)}">${esc(s.label)}</button>`,
            ).join('')}
          </div>
          <form id="manga-search-form" style="display:flex;gap:8px;align-items:center;">
            <input type="text" id="manga-search-input" class="input-field" style="width:240px;" value="${esc(state.mangaSearch)}" placeholder="Filter or search manga..." />
            <button type="submit" class="btn btn-secondary btn-sm">Full Catalog</button>
          </form>
        </div>

        <div class="filter-strip">
          ${GENRES.map(
            (g) =>
              `<button type="button" class="filter-btn ${state.mangaGenre === g ? 'is-active' : ''}" data-manga-genre="${esc(g)}">${esc(g)}</button>`,
          ).join('')}
        </div>

        ${
          isFiltered
            ? focusedItems.length > 0
              ? `<div class="media-grid">${focusedItems.map((m) => renderMediaCardHtml(m, state.trackedMap.get(m.id))).join('')}</div>`
              : `
                <div class="state-card">
                  <h2 class="section-title">No matching titles in featured shelves</h2>
                  <p class="section-sub">Search the full AniList manga database or reset filters.</p>
                  <div style="display:flex;gap:10px;justify-content:center;margin-top:16px;">
                    <button type="button" class="btn btn-primary" id="manga-full-search-btn">Search Full Catalog</button>
                    <button type="button" class="btn btn-secondary" id="manga-reset-btn">Reset Filters</button>
                  </div>
                </div>
              `
            : `
              ${renderShelf('Trending Manga', 'Most read manga series across the community right now', state.mangaData.trendingManga || [], 'TRENDING_DESC')}
              ${renderShelf('Recently Updated Ongoing', 'Active serializations with fresh chapter releases', state.mangaData.releasingManga || [], 'UPDATED_AT_DESC')}
              ${renderShelf('Popular Manhwa & Webtoons', 'Full-color Korean webtoons built for vertical strip reading', state.mangaData.manhwaWebtoons || [], 'POPULARITY_DESC')}
              ${renderShelf('Highest Rated Masterpieces', 'Critically acclaimed manga ranked by reader scores', state.mangaData.topRatedManga || [], 'SCORE_DESC')}
              ${renderShelf('Completed Classics', 'Finished series you can read from chapter one to the finale', state.mangaData.completedClassics || [], 'SCORE_DESC')}
            `
        }
      </div>
    `;

    container.querySelectorAll('[data-manga-hero]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mangaHeroIdx = Number(btn.getAttribute('data-manga-hero')) || 0;
        draw();
      });
    });

    container.querySelectorAll('[data-manga-shelf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mangaShelf = btn.getAttribute('data-manga-shelf') || 'ALL';
        draw();
      });
    });

    container.querySelectorAll('[data-manga-genre]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mangaGenre = btn.getAttribute('data-manga-genre') || 'All';
        draw();
      });
    });

    container.querySelectorAll('[data-manga-browse]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigate('browse', {
          browseParams: { type: 'MANGA', sort: btn.getAttribute('data-manga-browse') || 'TRENDING_DESC' },
        });
      });
    });

    container.querySelectorAll('[data-manga-plus-one]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-manga-plus-one'));
        const entry = state.trackedMap.get(id);
        if (!entry) return;
        await syncProgress(entryToMediaSummary(entry), entry.progress + 1);
      });
    });

    const mInput = container.querySelector('#manga-search-input');
    if (mInput) {
      mInput.addEventListener('input', () => {
        state.mangaSearch = mInput.value;
        const pos = mInput.selectionStart;
        draw();
        const nextEl = container.querySelector('#manga-search-input');
        if (nextEl) {
          nextEl.focus();
          if (typeof pos === 'number') nextEl.setSelectionRange(pos, pos);
        }
      });
    }

    container.querySelector('#manga-search-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      navigate('browse', {
        browseParams: {
          type: 'MANGA',
          search: state.mangaSearch.trim(),
          genre: state.mangaGenre !== 'All' ? state.mangaGenre : '',
          sort: 'POPULARITY_DESC',
        },
      });
    });

    container.querySelector('#manga-full-search-btn')?.addEventListener('click', () => {
      navigate('browse', {
        browseParams: {
          type: 'MANGA',
          search: state.mangaSearch.trim(),
          genre: state.mangaGenre !== 'All' ? state.mangaGenre : '',
          sort: 'POPULARITY_DESC',
        },
      });
    });

    container.querySelector('#manga-reset-btn')?.addEventListener('click', () => {
      state.mangaShelf = 'ALL';
      state.mangaGenre = 'All';
      state.mangaSearch = '';
      draw();
    });
  };

  const fetchManga = async () => {
    try {
      const data = await apiFetch('/api/anilist/manga');
      state.mangaData = data;
      registerMediaItems([
        ...(data.trendingManga || []),
        ...(data.popularManga || []),
        ...(data.topRatedManga || []),
        ...(data.releasingManga || []),
        ...(data.manhwaWebtoons || []),
        ...(data.completedClassics || []),
      ]);
      if (state.view === 'manga') draw();
    } catch (err) {
      container.innerHTML = `
        <div class="container page-section">
          <div class="state-card">
            <h2 class="section-title">Manga library temporarily unavailable</h2>
            <p class="section-sub">${esc(err instanceof Error ? err.message : 'Unable to load manga.')}</p>
            <button type="button" class="btn btn-primary" style="margin-top:16px;" id="manga-retry">Try Again</button>
          </div>
        </div>
      `;
      container.querySelector('#manga-retry')?.addEventListener('click', () => void fetchManga());
    }
  };

  draw();
  if (!state.mangaData) await fetchManga();
}

// =========================================================================
// VIEW 4: BROWSE CATALOG
// =========================================================================

async function renderBrowseView(container) {
  if (!state.meta) {
    state.meta = await apiFetch('/api/anilist/meta').catch(() => ({
      genres: ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Romance', 'Sci-Fi', 'Slice of Life', 'Thriller'],
      statuses: ['RELEASING', 'FINISHED', 'NOT_YET_RELEASED'],
      sorts: [
        { value: 'TRENDING_DESC', label: 'Trending Now' },
        { value: 'POPULARITY_DESC', label: 'Most Popular' },
        { value: 'SCORE_DESC', label: 'Highest Rated' },
        { value: 'UPDATED_AT_DESC', label: 'Recently Updated' },
      ],
    }));
  }

  const p = state.browseParams;
  container.innerHTML = `
    <div class="container page-section">
      <div class="section-head">
        <div>
          <h1 class="section-title">Browse ${p.type === 'MANGA' ? 'Manga' : 'Anime'} Catalog</h1>
          <p class="section-sub">Filter live AniList titles by genre, release status, and ranking</p>
        </div>
        <div class="segmented">
          <button type="button" class="seg-btn ${p.type === 'ANIME' ? 'is-active' : ''}" data-browse-type="ANIME">Anime</button>
          <button type="button" class="seg-btn ${p.type === 'MANGA' ? 'is-active' : ''}" data-browse-type="MANGA">Manga</button>
        </div>
      </div>

      <form id="browse-filter-form" style="display:grid;grid-template-columns:2fr 1fr 1fr 1fr auto;gap:10px;margin-bottom:24px;">
        <input type="text" name="search" class="input-field" value="${esc(p.search)}" placeholder="Search title..." />
        <select name="genre" class="select-field">
          <option value="">All Genres</option>
          ${(state.meta.genres || [])
            .map((g) => `<option value="${esc(g)}" ${p.genre === g ? 'selected' : ''}>${esc(g)}</option>`)
            .join('')}
        </select>
        <select name="status" class="select-field">
          <option value="">All Statuses</option>
          ${(state.meta.statuses || [])
            .map((s) => `<option value="${esc(s)}" ${p.status === s ? 'selected' : ''}>${esc(formatStatusLabel(s))}</option>`)
            .join('')}
        </select>
        <select name="sort" class="select-field">
          ${(state.meta.sorts || [])
            .map((s) => `<option value="${esc(s.value)}" ${p.sort === s.value ? 'selected' : ''}>${esc(s.label)}</option>`)
            .join('')}
        </select>
        <button type="submit" class="btn btn-primary">Apply</button>
      </form>

      <div id="browse-results-area">${renderSkeletonGridHtml(12)}</div>
    </div>
  `;

  container.querySelectorAll('[data-browse-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.browseParams.type = btn.getAttribute('data-browse-type') || 'ANIME';
      state.browseParams.page = 1;
      void renderBrowseView(container);
    });
  });

  container.querySelector('#browse-filter-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    state.browseParams.search = String(fd.get('search') || '').trim();
    state.browseParams.genre = String(fd.get('genre') || '');
    state.browseParams.status = String(fd.get('status') || '');
    state.browseParams.sort = String(fd.get('sort') || 'TRENDING_DESC');
    state.browseParams.page = 1;
    void renderBrowseView(container);
  });

  const qs = new URLSearchParams({
    type: p.type,
    sort: p.sort,
    page: String(p.page),
    perPage: '18',
  });
  if (p.search) qs.set('search', p.search);
  if (p.genre) qs.set('genre', p.genre);
  if (p.status) qs.set('status', p.status);

  const area = container.querySelector('#browse-results-area');
  try {
    const res = await apiFetch(`/api/anilist/search?${qs.toString()}`);
    if (state.view !== 'browse' || !area) return;
    const items = Array.isArray(res?.items) ? res.items : [];
    registerMediaItems(items);
    const pageInfo = res?.pageInfo || { currentPage: 1, hasNextPage: false };

    area.innerHTML =
      items.length === 0
        ? '<div class="state-card"><p class="section-sub">No titles matched your filters. Try adjusting your search.</p></div>'
        : `
          <div class="media-grid">
            ${items.map((m) => renderMediaCardHtml(m, state.trackedMap.get(m.id))).join('')}
          </div>
          <div style="display:flex;justify-content:center;align-items:center;gap:12px;margin-top:28px;">
            <button type="button" class="btn btn-secondary btn-sm" id="browse-prev" ${pageInfo.currentPage <= 1 ? 'disabled' : ''}>&larr; Previous</button>
            <span class="mono" style="font-size:13px;">Page ${esc(pageInfo.currentPage)}</span>
            <button type="button" class="btn btn-secondary btn-sm" id="browse-next" ${!pageInfo.hasNextPage ? 'disabled' : ''}>Next &rarr;</button>
          </div>
        `;

    area.querySelector('#browse-prev')?.addEventListener('click', () => {
      state.browseParams.page = Math.max(1, state.browseParams.page - 1);
      void renderBrowseView(container);
    });
    area.querySelector('#browse-next')?.addEventListener('click', () => {
      state.browseParams.page += 1;
      void renderBrowseView(container);
    });
  } catch (err) {
    if (area) {
      area.innerHTML = `<div class="state-card"><p class="section-sub">${esc(err instanceof Error ? err.message : 'Search failed.')}</p></div>`;
    }
  }
}

// =========================================================================
// VIEW 5: MEDIA DETAIL PAGE
// =========================================================================

async function renderDetailView(container) {
  if (!state.detailId) {
    navigate('home');
    return;
  }

  container.innerHTML = '<div class="container page-section"><p class="section-sub">Loading series details...</p></div>';

  try {
    const res = await apiFetch(`/api/anilist/media/${encodeURIComponent(state.detailId)}`);
    if (state.view !== 'detail') return;
    const media = res.media;
    const community = res.community || { reviews: [] };
    registerMediaItems([media, ...(media.recommendations || [])]);
    const tracked = state.trackedMap.get(media.id);
    const isManga = media.type === 'MANGA';
    const banner = safeUrl(media.bannerImage || media.coverImage);
    const cover = safeUrl(media.coverImage);

    container.innerHTML = `
      <section class="hero-banner">
        ${banner ? `<img src="${esc(banner)}" alt="${esc(media.title)}" referrerpolicy="no-referrer" class="hero-backdrop" />` : ''}
        <div class="hero-scrim"></div>
        <div class="container hero-content" style="padding:28px 0;">
          <button type="button" class="btn btn-hero-glass btn-sm" id="detail-back-btn">&larr; Back</button>
        </div>
      </section>

      <div class="container page-section">
        <div class="detail-layout">
          <aside>
            ${cover ? `<img src="${esc(cover)}" alt="${esc(media.title)}" referrerpolicy="no-referrer" class="detail-cover" />` : ''}
            <div style="display:flex;flex-direction:column;gap:8px;margin-top:14px;">
              ${
                isManga
                  ? `<button type="button" class="btn btn-primary" style="width:100%;" data-read-manga="${esc(media.id)}">
                      ${tracked && tracked.progress > 0 ? `Resume Ch. ${esc(tracked.progress)}` : 'Open Manga Reader'}
                    </button>`
                  : `
                    <button type="button" class="btn btn-primary" style="width:100%;" data-watch-media="${esc(media.id)}" data-watch-audio="sub">Watch Sub (JP)</button>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                      <button type="button" class="btn btn-secondary btn-sm" data-watch-media="${esc(media.id)}" data-watch-audio="dub-en">English Dub</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-watch-media="${esc(media.id)}" data-watch-audio="dub-hi">Hindi Dub</button>
                    </div>
                  `
              }
              <button type="button" class="btn btn-secondary" style="width:100%;" data-quick-track="${esc(media.id)}">
                ${tracked ? `Edit List (${esc(formatListStatus(tracked.status, media.type))} · ${esc(tracked.progress)})` : '+ Add to My List'}
              </button>
            </div>

            <div class="kv-list">
              <div class="kv-row"><span class="kv-label">Format</span><strong>${esc(formatMediaFormat(media.format))}</strong></div>
              <div class="kv-row"><span class="kv-label">Status</span><strong>${esc(formatStatusLabel(media.status))}</strong></div>
              ${media.releaseYear ? `<div class="kv-row"><span class="kv-label">Year</span><strong class="mono">${esc(media.releaseYear)}</strong></div>` : ''}
              ${media.episodes ? `<div class="kv-row"><span class="kv-label">Episodes</span><strong class="mono">${esc(media.episodes)}</strong></div>` : ''}
              ${media.chapters ? `<div class="kv-row"><span class="kv-label">Chapters</span><strong class="mono">${esc(media.chapters)}</strong></div>` : ''}
              ${media.averageScore ? `<div class="kv-row"><span class="kv-label">AniList Score</span><strong class="mono">${esc((media.averageScore / 10).toFixed(1))} / 10</strong></div>` : ''}
              ${media.studios?.length ? `<div class="kv-row"><span class="kv-label">Studio</span><strong>${esc(media.studios.join(', '))}</strong></div>` : ''}
            </div>
          </aside>

          <div style="display:flex;flex-direction:column;gap:28px;">
            <div>
              <div class="hero-meta-line mono" style="color:var(--text-muted);">
                <span>${esc(media.type)}</span>
                ${media.genres?.length ? `<span aria-hidden="true">&middot;</span><span>${esc(media.genres.join(' · '))}</span>` : ''}
              </div>
              <h1 class="section-title" style="font-size:clamp(1.75rem,3vw,2.5rem);margin-top:8px;">${esc(media.title)}</h1>
              ${media.romajiTitle && media.romajiTitle !== media.title ? `<p class="section-sub">${esc(media.romajiTitle)}</p>` : ''}
              <div style="margin-top:16px;color:var(--text-secondary);line-height:1.7;">
                ${(media.synopsisParagraphs || [media.description || 'No synopsis available.'])
                  .map((p) => `<p style="margin:0 0 12px;">${esc(p)}</p>`)
                  .join('')}
              </div>
            </div>

            ${
              media.characters?.length
                ? `
              <section>
                <h2 class="section-title" style="font-size:1.25rem;margin-bottom:14px;">Characters &amp; Voice Cast</h2>
                <div class="char-grid">
                  ${media.characters
                    .slice(0, 9)
                    .map((ch) => {
                      const img = safeUrl(ch.image);
                      const va = ch.voiceActors && ch.voiceActors[0];
                      return `
                        <div class="char-card">
                          ${img ? `<img src="${esc(img)}" alt="${esc(ch.name)}" loading="lazy" referrerpolicy="no-referrer" />` : ''}
                          <div style="min-width:0;">
                            <div style="font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(ch.name)}</div>
                            <div style="font-size:11.5px;color:var(--text-muted);">${esc(ch.role)}${va ? ` · ${esc(va.name)}` : ''}</div>
                          </div>
                        </div>
                      `;
                    })
                    .join('')}
                </div>
              </section>
            `
                : ''
            }

            ${
              media.recommendations?.length
                ? `
              <section>
                <h2 class="section-title" style="font-size:1.25rem;margin-bottom:14px;">Recommended Similar Titles</h2>
                <div class="media-grid">
                  ${media.recommendations
                    .slice(0, 6)
                    .map((m) => renderMediaCardHtml(m, state.trackedMap.get(m.id)))
                    .join('')}
                </div>
              </section>
            `
                : ''
            }

            <section class="panel-card">
              <h2 class="section-title" style="font-size:1.15rem;">Community Reviews (${esc(community.reviews.length)})</h2>
              ${
                community.reviews.length === 0
                  ? '<p class="section-sub" style="margin-top:8px;">No community reviews yet for this title.</p>'
                  : community.reviews
                      .slice(0, 6)
                      .map(
                        (r) => `
                    <div style="padding:14px 0;border-bottom:1px solid var(--border);">
                      <div style="display:flex;justify-content:space-between;font-size:13px;">
                        <strong>${esc(r.summary)}</strong>
                        <span class="mono" style="color:var(--amber);font-weight:600;">${esc(r.rating)}/10</span>
                      </div>
                      <p style="margin:6px 0 0;font-size:13.5px;color:var(--text-secondary);">${esc(r.body)}</p>
                      <div style="margin-top:6px;font-size:11.5px;color:var(--text-muted);">
                        By ${esc(r.author?.username || 'Member')}
                      </div>
                    </div>
                  `,
                      )
                      .join('')
              }
            </section>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#detail-back-btn')?.addEventListener('click', () => {
      navigate(state.previousView === 'detail' ? 'home' : state.previousView);
    });
  } catch (err) {
    container.innerHTML = `
      <div class="container page-section">
        <div class="state-card">
          <h2 class="section-title">Title could not be loaded</h2>
          <p class="section-sub">${esc(err instanceof Error ? err.message : 'Not found.')}</p>
          <button type="button" class="btn btn-primary" style="margin-top:16px;" data-nav="home">Return Home</button>
        </div>
      </div>
    `;
  }
}

// =========================================================================
// VIEW 6: MY LIST (TRACKER)
// =========================================================================

function renderTrackerView(container) {
  const entries = Array.from(state.trackedMap.values())
    .filter((e) => {
      if (state.listTypeFilter !== 'ALL' && e.mediaType !== state.listTypeFilter) return false;
      if (state.listStatusFilter !== 'all' && e.status !== state.listStatusFilter) return false;
      return true;
    })
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));

  container.innerHTML = `
    <div class="container page-section">
      <div class="section-head">
        <div>
          <h1 class="section-title">My Anime &amp; Manga List</h1>
          <p class="section-sub">
            ${state.user ? `Synced to your account (${esc(state.user.username)})` : 'Saved locally in your browser — sign in to sync across sessions'}
          </p>
        </div>
        <div class="segmented">
          <button type="button" class="seg-btn ${state.listTypeFilter === 'ALL' ? 'is-active' : ''}" data-list-type="ALL">All</button>
          <button type="button" class="seg-btn ${state.listTypeFilter === 'ANIME' ? 'is-active' : ''}" data-list-type="ANIME">Anime</button>
          <button type="button" class="seg-btn ${state.listTypeFilter === 'MANGA' ? 'is-active' : ''}" data-list-type="MANGA">Manga</button>
        </div>
      </div>

      <div class="filter-strip">
        ${[
          ['all', 'All'],
          ['watching', 'Active'],
          ['completed', 'Completed'],
          ['planning', 'Planning'],
          ['on_hold', 'On Hold'],
          ['dropped', 'Dropped'],
        ]
          .map(
            ([val, label]) =>
              `<button type="button" class="filter-btn ${state.listStatusFilter === val ? 'is-active' : ''}" data-list-status="${val}">${label}</button>`,
          )
          .join('')}
      </div>

      ${
        entries.length === 0
          ? `
        <div class="state-card">
          <h2 class="section-title">Your list is empty</h2>
          <p class="section-sub">Click "+ Track" on any anime or manga to track episodes, chapters, and scores.</p>
          <div style="display:flex;gap:10px;justify-content:center;margin-top:16px;">
            <button type="button" class="btn btn-primary" data-nav="watch">Browse Free Anime</button>
            <button type="button" class="btn btn-secondary" data-nav="manga">Browse Free Manga</button>
          </div>
        </div>
      `
          : `
        <div class="tracker-list">
          ${entries
            .map((e) => {
              const img = safeUrl(e.coverImage);
              const isManga = e.mediaType === 'MANGA';
              return `
                <div class="tracker-row">
                  ${img ? `<img src="${esc(img)}" alt="${esc(e.title)}" referrerpolicy="no-referrer" data-open-detail="${esc(e.mediaId)}" />` : '<div></div>'}
                  <div style="min-width:0;">
                    <button type="button" class="media-title-btn" data-open-detail="${esc(e.mediaId)}">${esc(e.title)}</button>
                    <div class="media-meta-text">${esc(e.mediaType)} &middot; ${esc(formatListStatus(e.status, e.mediaType))}</div>
                  </div>
                  <div class="mono" style="font-size:13px;">
                    ${isManga ? 'Ch.' : 'Ep.'} ${esc(e.progress)}${e.totalEpisodes ? ` / ${esc(e.totalEpisodes)}` : ''}
                  </div>
                  <div class="mono" style="font-size:13px;color:var(--amber);font-weight:600;">
                    ${e.score > 0 ? `${esc(e.score)} / 10` : '—'}
                  </div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
                    ${
                      isManga
                        ? `<button type="button" class="btn btn-primary btn-sm" data-read-manga="${esc(e.mediaId)}" data-read-ch="${esc(Math.max(1, e.progress))}">Read</button>`
                        : `<button type="button" class="btn btn-primary btn-sm" data-watch-media="${esc(e.mediaId)}" data-watch-ep="${esc(Math.max(1, e.progress + 1))}">Watch</button>`
                    }
                    <button type="button" class="btn btn-secondary btn-sm mono" data-tracker-plus="${esc(e.mediaId)}">+1</button>
                    <button type="button" class="btn btn-ghost btn-sm" data-quick-track="${esc(e.mediaId)}">Edit</button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `
      }
    </div>
  `;

  container.querySelectorAll('[data-list-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.listTypeFilter = btn.getAttribute('data-list-type') || 'ALL';
      renderTrackerView(container);
    });
  });

  container.querySelectorAll('[data-list-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.listStatusFilter = btn.getAttribute('data-list-status') || 'all';
      renderTrackerView(container);
    });
  });

  container.querySelectorAll('[data-tracker-plus]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-tracker-plus'));
      const entry = state.trackedMap.get(id);
      if (!entry) return;
      await syncProgress(entryToMediaSummary(entry), entry.progress + 1);
    });
  });
}

// =========================================================================
// VIEW 7: SOCIAL FEED
// =========================================================================

async function renderSocialView(container) {
  container.innerHTML = '<div class="container page-section"><p class="section-sub">Loading community feed...</p></div>';
  try {
    const res = await apiFetch(`/api/feed?scope=${encodeURIComponent(state.socialScope)}`);
    if (state.view !== 'social') return;
    const activities = Array.isArray(res?.activities) ? res.activities : [];

    container.innerHTML = `
      <div class="container page-section">
        <div class="section-head">
          <div>
            <h1 class="section-title">Community Feed</h1>
            <p class="section-sub">Discussions, recommendations, and tracking updates from AnimeVerse members</p>
          </div>
          <div class="segmented">
            <button type="button" class="seg-btn ${state.socialScope === 'all' ? 'is-active' : ''}" data-social-scope="all">All</button>
            <button type="button" class="seg-btn ${state.socialScope === 'discussions' ? 'is-active' : ''}" data-social-scope="discussions">Discussions</button>
            <button type="button" class="seg-btn ${state.socialScope === 'recommendations' ? 'is-active' : ''}" data-social-scope="recommendations">Recommendations</button>
          </div>
        </div>

        <div class="feed-layout">
          <div>
            ${
              activities.length === 0
                ? '<div class="state-card"><p class="section-sub">No posts yet. Be the first to share a recommendation or discussion.</p></div>'
                : activities
                    .map(
                      (a) => `
                  <article class="feed-card">
                    <div style="display:flex;justify-content:space-between;gap:12px;font-size:12.5px;color:var(--text-muted);">
                      <strong style="color:var(--text);">${esc(a.author?.username || 'Member')}</strong>
                      <span class="mono">${esc(new Date(a.createdAt).toLocaleDateString())}</span>
                    </div>
                    ${a.title ? `<h3 style="margin:8px 0 4px;font-size:15px;">${esc(a.title)}</h3>` : ''}
                    ${a.body ? `<p style="margin:6px 0 0;color:var(--text-secondary);font-size:14px;">${esc(a.body)}</p>` : ''}
                    <div style="margin-top:12px;display:flex;align-items:center;gap:12px;font-size:12.5px;color:var(--text-muted);">
                      <button type="button" class="btn btn-ghost btn-sm" data-like-activity="${esc(a.id)}">
                        Like (${esc((a.likes || []).length)})
                      </button>
                      ${a.mediaRef ? `<button type="button" class="text-link-btn" data-open-detail="${esc(a.mediaRef.mediaId)}">${esc(a.mediaRef.title)}</button>` : ''}
                    </div>
                  </article>
                `,
                    )
                    .join('')
            }
          </div>

          <aside class="panel-card">
            <h2 class="section-title" style="font-size:1.1rem;">Share with Community</h2>
            ${
              state.user
                ? `
              <form id="social-post-form" class="form-stack" style="margin-top:12px;">
                <select name="kind" class="select-field">
                  <option value="post">Status Update</option>
                  <option value="discussion">Discussion Topic</option>
                  <option value="recommendation">Recommendation</option>
                </select>
                <input type="text" name="title" class="input-field" placeholder="Headline (required for discussions)" />
                <textarea name="body" class="textarea-field" required minlength="3" placeholder="What are you watching or reading?"></textarea>
                <button type="submit" class="btn btn-primary">Publish Post</button>
              </form>
            `
                : `
              <p class="section-sub" style="margin-top:8px;">Sign in to publish discussions, reviews, and recommendations.</p>
              <button type="button" class="btn btn-primary" style="margin-top:14px;width:100%;" id="social-signin-btn">Sign In</button>
            `
            }
          </aside>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-social-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.socialScope = btn.getAttribute('data-social-scope') || 'all';
        void renderSocialView(container);
      });
    });

    container.querySelector('#social-signin-btn')?.addEventListener('click', () => openAuthModal('login'));

    container.querySelector('#social-post-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await apiFetch('/api/feed', {
          method: 'POST',
          body: JSON.stringify({
            kind: String(fd.get('kind') || 'post'),
            title: String(fd.get('title') || '').trim(),
            body: String(fd.get('body') || '').trim(),
          }),
        });
        showToast('Published to Community Feed');
        void renderSocialView(container);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to post.');
      }
    });

    container.querySelectorAll('[data-like-activity]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!state.user) {
          openAuthModal('login');
          return;
        }
        try {
          await apiFetch(`/api/feed/${encodeURIComponent(btn.getAttribute('data-like-activity'))}/like`, {
            method: 'POST',
          });
          void renderSocialView(container);
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Unable to like post');
        }
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="container page-section"><div class="state-card"><p class="section-sub">${esc(err instanceof Error ? err.message : 'Unable to load community feed.')}</p></div></div>`;
  }
}

// =========================================================================
// VIEW 8: STATS DASHBOARD
// =========================================================================

function renderStatsView(container) {
  const entries = Array.from(state.trackedMap.values());
  const animeEntries = entries.filter((e) => e.mediaType === 'ANIME');
  const mangaEntries = entries.filter((e) => e.mediaType === 'MANGA');
  const totalEpisodes = animeEntries.reduce((sum, e) => sum + (Number(e.progress) || 0), 0);
  const totalChapters = mangaEntries.reduce((sum, e) => sum + (Number(e.progress) || 0), 0);
  const rated = entries.filter((e) => Number(e.score) > 0);
  const meanScore =
    rated.length > 0
      ? (rated.reduce((sum, e) => sum + Number(e.score), 0) / rated.length).toFixed(1)
      : '—';

  const genreCounts = new Map();
  for (const e of entries) {
    for (const g of e.genres || []) {
      genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
    }
  }
  const topGenres = Array.from(genreCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  const maxGenre = topGenres[0]?.[1] || 1;

  container.innerHTML = `
    <div class="container page-section">
      <div class="section-head">
        <div>
          <h1 class="section-title">Tracking Statistics</h1>
          <p class="section-sub">Real-time analytics computed from your tracked anime and manga entries</p>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card"><div class="kpi-label">Tracked Titles</div><div class="kpi-value">${esc(entries.length)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Episodes Watched</div><div class="kpi-value">${esc(totalEpisodes)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Chapters Read</div><div class="kpi-value">${esc(totalChapters)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Mean Score</div><div class="kpi-value">${esc(meanScore)}</div></div>
      </div>

      <div class="panel-card">
        <h2 class="section-title" style="font-size:1.15rem;margin-bottom:16px;">Top Genres</h2>
        ${
          topGenres.length === 0
            ? '<p class="section-sub">Track a few anime or manga titles to see your genre distribution.</p>'
            : topGenres
                .map(
                  ([genre, count]) => `
              <div class="bar-row">
                <span>${esc(genre)}</span>
                <div class="bar-track"><div class="bar-fill" style="width:${Math.round((count / maxGenre) * 100)}%;"></div></div>
                <span class="mono" style="text-align:right;">${esc(count)}</span>
              </div>
            `,
                )
                .join('')
        }
      </div>
    </div>
  `;
}

// =========================================================================
// ROUTER & GLOBAL EVENT DELEGATION
// =========================================================================

async function renderActiveView() {
  const main = document.getElementById('app-main');
  if (!main) return;
  if (state.view === 'home') await renderHomeView(main);
  else if (state.view === 'daily') await renderDailyFeedView(main);
  else if (state.view === 'watch') await watchController.renderWatchHub(main);
  else if (state.view === 'watch-room') await watchController.renderWatchRoom(main, state.watchId, state.watchEp);
  else if (state.view === 'manga') await renderMangaView(main);
  else if (state.view === 'browse') await renderBrowseView(main);
  else if (state.view === 'detail') await renderDetailView(main);
  else if (state.view === 'list') renderTrackerView(main);
  else if (state.view === 'social') await renderSocialView(main);
  else if (state.view === 'stats') renderStatsView(main);
}

function bindGlobalEvents() {
  document.addEventListener('click', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    const navEl = target.closest('[data-nav]');
    if (navEl) {
      const dest = navEl.getAttribute('data-nav');
      if (dest) navigate(dest);
      return;
    }

    const readEl = target.closest('[data-read-manga]');
    if (readEl) {
      e.stopPropagation();
      const id = Number(readEl.getAttribute('data-read-manga'));
      const chAttr = readEl.getAttribute('data-read-ch');
      const tracked = state.trackedMap.get(id);
      const media = state.mediaRegistry.get(id) || (tracked ? entryToMediaSummary(tracked) : null);
      if (media) {
        mangaReader.open(
          media,
          chAttr ? Number(chAttr) : tracked && tracked.progress > 0 ? tracked.progress : undefined,
          tracked ? tracked.progress : 0,
        );
      }
      return;
    }

    const watchEl = target.closest('[data-watch-media]');
    if (watchEl) {
      e.stopPropagation();
      const id = Number(watchEl.getAttribute('data-watch-media'));
      const ep = Number(watchEl.getAttribute('data-watch-ep')) || 1;
      const audio = watchEl.getAttribute('data-watch-audio') || undefined;
      if (id > 0) navigate('watch-room', { mediaId: id, episode: ep, audio });
      return;
    }

    const trackEl = target.closest('[data-quick-track]');
    if (trackEl) {
      e.stopPropagation();
      const id = Number(trackEl.getAttribute('data-quick-track'));
      const tracked = state.trackedMap.get(id);
      const media = state.mediaRegistry.get(id) || (tracked ? entryToMediaSummary(tracked) : null);
      if (media) openListEditorModal(media);
      return;
    }

    const detailEl = target.closest('[data-open-detail]');
    if (detailEl) {
      const id = Number(detailEl.getAttribute('data-open-detail'));
      if (id > 0) navigate('detail', { mediaId: id });
    }
  });

  document.getElementById('theme-toggle-btn')?.addEventListener('click', toggleTheme);

  const mobileBtn = document.getElementById('mobile-menu-btn');
  const mobileDrawer = document.getElementById('mobile-nav-drawer');
  if (mobileBtn && mobileDrawer) {
    mobileBtn.addEventListener('click', () => {
      const nextOpen = mobileDrawer.hidden;
      mobileDrawer.hidden = !nextOpen;
      mobileBtn.setAttribute('aria-expanded', String(nextOpen));
    });
  }
}

function bootstrap() {
  syncThemeUi();
  loadGuestList();
  renderAccountSlot();
  bindGlobalEvents();
  syncNavHighlight();
  void renderActiveView();
}

bootstrap();
