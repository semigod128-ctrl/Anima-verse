/** AnimeVerse — Modular Application Bootstrapper, URL Hash Router & Global Event Delegation. */

import { apiFetch, setAuthToken } from './api.js';
import { createMangaReaderController } from './components/mangaReader.js';
import { openAuthModal, openListEditorModal } from './components/modals.js';
import { renderBrowsePage } from './pages/browsePage.js';
import { renderDailyFeedPage } from './pages/dailyFeedPage.js';
import { renderDetailPage } from './pages/detailPage.js';
import { renderHomePage } from './pages/homePage.js';
import { renderMangaPage } from './pages/mangaPage.js';
import { renderSocialPage } from './pages/socialPage.js';
import { renderStatsPage } from './pages/statsPage.js';
import { renderTrackerPage } from './pages/trackerPage.js';
import { createWatchController } from './pages/watchPage.js';
import {
  entryToMediaSummary,
  loadGuestList,
  registerMediaItems,
  setAudioTrackPreference,
  state,
  syncProgress,
  THEME_KEY,
} from './state.js';
import { esc, safeUrl, showToast } from './utils.js';

const SIMPLE_VIEWS = new Set([
  'home',
  'daily',
  'watch',
  'manga',
  'browse',
  'list',
  'social',
  'stats',
]);

// =========================================================================
// CONTROLLERS (MANGA READER & WATCH HUB/ROOM)
// =========================================================================

const mangaReader = createMangaReaderController({
  onSyncProgress: async (media, chapterNum) => {
    await syncProgress(media, chapterNum, () => {
      if (state.view === 'manga' || state.view === 'list') {
        void renderActiveView();
      }
    });
  },
});

const watchController = createWatchController({
  getAudioTrack: () => state.audioTrack,
  setAudioTrack: setAudioTrackPreference,
  getTrackedEntry: (id) => state.trackedMap.get(Number(id)),
  registerMediaItems,
  syncProgress: async (media, unitNum) => {
    await syncProgress(media, unitNum, () => {
      if (state.view === 'list') void renderActiveView();
    });
  },
});

// =========================================================================
// THEME & HEADER ACCOUNT UI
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

function triggerAuthModal(mode = 'login') {
  openAuthModal(mode, () => {
    renderAccountSlot();
    void renderActiveView();
  });
}

function renderAccountSlot() {
  const slot = document.getElementById('account-slot');
  if (!slot) return;
  if (state.user) {
    const avatar = safeUrl(state.user.avatarUrl, true);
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
    if (openBtn) openBtn.addEventListener('click', () => triggerAuthModal('login'));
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

// =========================================================================
// URL HASH ROUTER (Supports Browser Back/Forward & Deep Links)
// =========================================================================

function buildHashForState() {
  if (state.view === 'detail' && state.detailId) {
    return `#/detail/${state.detailId}`;
  }
  if (state.view === 'watch-room' && state.watchId) {
    return `#/watch-room/${state.watchId}?ep=${state.watchEp}`;
  }
  return `#/${state.view}`;
}

function parseRouteFromHash() {
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  if (!raw) return { view: 'home', opts: {} };

  const [pathPart, queryPart] = raw.split('?');
  const segments = pathPart.split('/').filter(Boolean);
  const head = segments[0] || 'home';

  if (head === 'detail' && segments[1] && Number(segments[1]) > 0) {
    return { view: 'detail', opts: { mediaId: Number(segments[1]) } };
  }
  if (head === 'watch-room' && segments[1] && Number(segments[1]) > 0) {
    const qs = new URLSearchParams(queryPart || '');
    const ep = Math.max(1, Number(qs.get('ep')) || 1);
    return { view: 'watch-room', opts: { mediaId: Number(segments[1]), episode: ep } };
  }
  if (SIMPLE_VIEWS.has(head)) {
    return { view: head, opts: {} };
  }
  return { view: 'home', opts: {} };
}

let suppressHashEvent = false;

function navigate(view, opts = {}, pushHash = true) {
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
      setAudioTrackPreference(opts.audio);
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
  const mobileBtn = document.getElementById('mobile-menu-btn');
  if (mobileBtn) mobileBtn.setAttribute('aria-expanded', 'false');

  if (pushHash) {
    const nextHash = buildHashForState();
    if (window.location.hash !== nextHash) {
      suppressHashEvent = true;
      window.location.hash = nextHash;
      window.setTimeout(() => {
        suppressHashEvent = false;
      }, 0);
    }
  }

  syncNavHighlight();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  void renderActiveView();
}

async function renderActiveView() {
  const main = document.getElementById('app-main');
  if (!main) return;
  const rerender = () => void renderActiveView();

  if (state.view === 'home') await renderHomePage(main, { navigate });
  else if (state.view === 'daily') await renderDailyFeedPage(main);
  else if (state.view === 'watch') await watchController.renderWatchHub(main);
  else if (state.view === 'watch-room') await watchController.renderWatchRoom(main, state.watchId, state.watchEp);
  else if (state.view === 'manga') await renderMangaPage(main, { navigate, rerender });
  else if (state.view === 'browse') await renderBrowsePage(main);
  else if (state.view === 'detail') await renderDetailPage(main, { navigate });
  else if (state.view === 'list') renderTrackerPage(main, { rerender });
  else if (state.view === 'social') await renderSocialPage(main, { openAuth: triggerAuthModal });
  else if (state.view === 'stats') renderStatsPage(main);
}

// =========================================================================
// GLOBAL EVENT DELEGATION & BOOTSTRAP
// =========================================================================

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
      if (media) openListEditorModal(media, () => void renderActiveView());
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

  window.addEventListener('hashchange', () => {
    if (suppressHashEvent) return;
    const parsed = parseRouteFromHash();
    navigate(parsed.view, parsed.opts, false);
  });
}

function bootstrap() {
  syncThemeUi();
  loadGuestList();
  renderAccountSlot();
  bindGlobalEvents();
  const initial = parseRouteFromHash();
  navigate(initial.view, initial.opts, false);
}

bootstrap();
