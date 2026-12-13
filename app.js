(() => {
  'use strict';

  const HERO_FALLBACK = '/images/hero_tokyo_dusk_1796928881314.jpg';
  const DEFAULT_AVATAR = '/images/avatar_anime_reader_1796928880367.jpg';

  const state = {
    view: 'home',
    previousView: 'home',
    user: null,
    watchlist: [],
    collections: [],
    meta: null,
    heroIndex: 0,
    authMode: 'login',
    selectedMediaId: null,
    selectedProfile: '',
    trackerMedia: null,
    browse: {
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
    },
    dailyTab: 'schedule',
    dailyDayKey: toLocalDayKey(Math.floor(Date.now() / 1000)),
    dailyTrackedOnly: false,
    listFilterStatus: 'ALL',
    listSort: 'updated',
    socialScope: 'all',
    watchPlatform: 'FREE',
    watchMediaId: null,
    watchMediaDetail: null,
    watchEpisodeNum: 1,
    watchMode: 'trailer',
    localVideoUrl: '',
    localVideoName: '',
    localVideoIsBlob: false,
    lightsOut: false,
    deferredPrompt: null,
  };

  const mediaCache = new Map();
  const root = document.getElementById('appRoot');
  const authArea = document.getElementById('authArea');
  const notifWrap = document.getElementById('notifWrap');
  const notifBadge = document.getElementById('notifBadge');
  const notifMenu = document.getElementById('notifMenu');
  const themeToggle = document.getElementById('themeToggle');
  const mobileDrawer = document.getElementById('mobileDrawer');
  const offlineBanner = document.getElementById('offlineBanner');
  const pwaInstallBtn = document.getElementById('pwaInstallBtn');

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(url, fallback = '') {
    if (typeof url === 'string' && (url.startsWith('/') || /^https?:\/\//i.test(url))) {
      return url;
    }
    return fallback;
  }

  function toLocalDayKey(unixSec) {
    const d = new Date(unixSec * 1000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function formatStatus(s) {
    const map = {
      RELEASING: 'Airing',
      FINISHED: 'Finished',
      NOT_YET_RELEASED: 'Upcoming',
      HIATUS: 'Hiatus',
      CANCELLED: 'Cancelled',
      WATCHING: 'Watching',
      COMPLETED: 'Completed',
      PLANNING: 'Planning',
      ON_HOLD: 'On Hold',
      DROPPED: 'Dropped',
      REWATCHING: 'Rewatching',
    };
    return map[s] || String(s || '').replace(/_/g, ' ');
  }

  function relativeAirTime(airingAt) {
    const diff = airingAt - Math.floor(Date.now() / 1000);
    const abs = Math.abs(diff);
    const d = Math.floor(abs / 86400);
    const h = Math.floor((abs % 86400) / 3600);
    const m = Math.floor((abs % 3600) / 60);
    if (diff <= 0) {
      if (d > 0) return { text: `Aired ${d}d ${h}h ago`, aired: true };
      if (h > 0) return { text: `Aired ${h}h ${m}m ago`, aired: true };
      return { text: m <= 1 ? 'Just aired' : `Aired ${m}m ago`, aired: true };
    }
    if (d > 0) return { text: `Airs in ${d}d ${h}h`, aired: false };
    if (h > 0) return { text: `Airs in ${h}h ${m}m`, aired: false };
    return { text: m <= 1 ? 'Airing now' : `Airs in ${m}m`, aired: false };
  }

  function formatClock(unixSec) {
    return new Date(unixSec * 1000).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }

  function rememberMedia(items) {
    for (const item of items || []) {
      if (item && item.id) mediaCache.set(Number(item.id), item);
    }
  }

  function watchlistMap() {
    const map = new Map();
    for (const entry of state.watchlist) map.set(Number(entry.mediaId), entry);
    return map;
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...(options.headers || {}),
      },
      ...options,
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new Error(`Unexpected response from server (${res.status})`);
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
  }

  function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
  }

  function initPWA() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    if (isStandalone) {
      pwaInstallBtn.classList.add('hidden');
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredPrompt = e;
    });

    window.addEventListener('appinstalled', () => {
      state.deferredPrompt = null;
      pwaInstallBtn.classList.add('hidden');
    });

    const updateOnline = () => {
      offlineBanner.classList.toggle('hidden', navigator.onLine);
    };
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    updateOnline();

    const renderInstallSteps = (os) => {
      const list = document.getElementById('installSteps');
      if (os === 'android') {
        list.innerHTML = `
          <li>Open AnimeVerse in <strong>Chrome</strong> on your Android phone.</li>
          <li>Tap the <strong>three-dot menu (&vellip;)</strong> in the top-right corner.</li>
          <li>Tap <strong>Add to Home screen</strong> &rarr; <strong>Install</strong> (or <strong>Create shortcut</strong>).</li>
        `;
      } else {
        list.innerHTML = `
          <li>Open AnimeVerse in <strong>Safari</strong> on your iPhone or iPad.</li>
          <li>Tap the <strong>Share</strong> icon in Safari's toolbar.</li>
          <li>Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</li>
        `;
      }
    };

    const isAndroid = /Android/i.test(navigator.userAgent);
    renderInstallSteps(isAndroid ? 'android' : 'ios');
    document.querySelectorAll('[data-install-os]').forEach((btn) => {
      const os = btn.getAttribute('data-install-os');
      btn.classList.toggle('active', os === (isAndroid ? 'android' : 'ios'));
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-install-os]').forEach((b) => b.classList.toggle('active', b === btn));
        renderInstallSteps(os);
      });
    });

    pwaInstallBtn.addEventListener('click', async () => {
      if (state.deferredPrompt) {
        await state.deferredPrompt.prompt();
        state.deferredPrompt = null;
        return;
      }
      openModal('installModal');
    });

    document.getElementById('copyAppLinkBtn').addEventListener('click', async (e) => {
      try {
        await navigator.clipboard.writeText(window.location.origin);
        e.currentTarget.textContent = 'Link Copied!';
        setTimeout(() => {
          e.currentTarget.textContent = 'Copy App Link';
        }, 2000);
      } catch {
        // clipboard unavailable
      }
    });
  }

  function initTheme() {
    const syncLabel = () => {
      const isDark = document.documentElement.dataset.theme !== 'light';
      themeToggle.textContent = isDark ? 'Light' : 'Dark';
    };
    syncLabel();
    themeToggle.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      document.documentElement.dataset.theme = next;
      localStorage.setItem('animeverse-theme', next);
      syncLabel();
    });
  }

  async function refreshSession() {
    try {
      const me = await api('/api/auth/me');
      state.user = me.user || null;
      if (state.user) {
        const [wl, cols] = await Promise.all([
          api('/api/watchlist').catch(() => ({ items: [] })),
          api('/api/collections').catch(() => ({ collections: [] })),
        ]);
        state.watchlist = wl.items || [];
        state.collections = cols.collections || [];
      } else {
        state.watchlist = [];
        state.collections = [];
      }
    } catch {
      state.user = null;
      state.watchlist = [];
      state.collections = [];
    }
    renderNavbarAuth();
  }

  function renderNavbarAuth() {
    if (!state.user) {
      notifWrap.classList.add('hidden');
      authArea.innerHTML = `<button type="button" id="openLoginBtn" class="btn btn-primary">Sign In</button>`;
      document.getElementById('openLoginBtn').addEventListener('click', () => openModal('authModal'));
      return;
    }

    notifWrap.classList.remove('hidden');
    const unread = Number(state.user.unreadNotifications || 0);
    notifBadge.textContent = unread > 9 ? '9+' : String(unread);
    notifBadge.classList.toggle('hidden', unread <= 0);

    authArea.innerHTML = `
      <button type="button" id="accountMenuBtn" class="avatar-chip">
        <img src="${esc(safeUrl(state.user.avatarUrl, DEFAULT_AVATAR))}" alt="${esc(state.user.username)}" />
        <span class="hide-sm">${esc(state.user.username)}</span>
      </button>
      <div id="accountDropdown" class="popover-menu hidden">
        <div class="popover-head">
          <span>${esc(state.user.username)}</span>
          <span class="muted-xs">${esc(state.user.role)}</span>
        </div>
        <button type="button" class="menu-item" id="menuProfile">My Profile</button>
        <button type="button" class="menu-item" id="menuSettings">Account Settings</button>
        ${state.user.role === 'admin' ? `<button type="button" class="menu-item" id="menuAdmin">Admin Console</button>` : ''}
        <button type="button" class="menu-item danger" id="menuLogout">Sign Out</button>
      </div>
    `;

    const dropdown = document.getElementById('accountDropdown');
    document.getElementById('accountMenuBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      notifMenu.classList.add('hidden');
      dropdown.classList.toggle('hidden');
    });
    document.getElementById('menuProfile').addEventListener('click', () => {
      dropdown.classList.add('hidden');
      openProfile(state.user.username);
    });
    document.getElementById('menuSettings').addEventListener('click', () => {
      dropdown.classList.add('hidden');
      navigate('settings');
    });
    const adminBtn = document.getElementById('menuAdmin');
    if (adminBtn) {
      adminBtn.addEventListener('click', () => {
        dropdown.classList.add('hidden');
        navigate('admin');
      });
    }
    document.getElementById('menuLogout').addEventListener('click', async () => {
      dropdown.classList.add('hidden');
      await api('/api/auth/logout', { method: 'POST' });
      await refreshSession();
      renderView();
    });
  }

  async function toggleNotifications() {
    const accountDrop = document.getElementById('accountDropdown');
    if (accountDrop) accountDrop.classList.add('hidden');
    const opening = notifMenu.classList.contains('hidden');
    notifMenu.classList.toggle('hidden');
    if (!opening || !state.user) return;

    notifMenu.classList.add('wide');
    notifMenu.innerHTML = `<div class="popover-head"><span>Notifications</span></div><div style="padding:14px;" class="muted-xs">Loading...</div>`;
    try {
      const data = await api('/api/notifications');
      const items = data.notifications || [];
      notifMenu.innerHTML = `
        <div class="popover-head">
          <span>Notifications</span>
          ${items.some((n) => !n.read) ? `<button type="button" id="markReadBtn" class="link-btn" style="font-size:0.74rem;">Mark all read</button>` : ''}
        </div>
        <div style="max-height:280px;overflow-y:auto;">
          ${
            items.length
              ? items
                  .map(
                    (n) => `
              <div class="menu-item" style="${n.read ? '' : 'background:var(--accent-soft);'}">
                <div style="font-size:0.8rem;">${esc(n.message)}</div>
                <div class="muted-xs mono">${new Date(n.createdAt * 1000).toLocaleDateString()}</div>
              </div>
            `,
                  )
                  .join('')
              : `<div style="padding:18px;text-align:center;" class="muted-xs">No notifications yet.</div>`
          }
        </div>
      `;
      const markBtn = document.getElementById('markReadBtn');
      if (markBtn) {
        markBtn.addEventListener('click', async () => {
          await api('/api/notifications/read-all', { method: 'POST' });
          state.user.unreadNotifications = 0;
          renderNavbarAuth();
          notifMenu.classList.add('hidden');
        });
      }
    } catch {
      notifMenu.innerHTML = `<div style="padding:14px;" class="muted-xs">Could not load notifications.</div>`;
    }
  }

  function renderMediaCard(media) {
    const score = media.averageScore ? `${(media.averageScore / 10).toFixed(1)} ★` : '—';
    const img = safeUrl(media.coverImage);
    const tracked = watchlistMap().get(Number(media.id));
    return `
      <article class="media-card">
        <div class="media-poster" data-open-media="${media.id}">
          ${img ? `<img src="${esc(img)}" alt="${esc(media.title)}" loading="lazy" referrerpolicy="no-referrer" />` : ''}
          <span class="score-tag mono">${score}</span>
          <button type="button" class="quick-add-btn" data-track-id="${media.id}" title="${tracked ? 'Edit in watchlist' : 'Add to watchlist'}">${tracked ? '✓' : '+'}</button>
        </div>
        <div class="media-title" data-open-media="${media.id}">${esc(media.title)}</div>
        <div class="media-meta mono">${esc(media.releaseYear || 'TBA')} &middot; ${esc(media.format || media.type)} &middot; ${esc(formatStatus(media.status))}</div>
      </article>
    `;
  }

  function bindMediaEvents(container) {
    container.querySelectorAll('[data-open-media]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-track-id]') || e.target.closest('[data-watch-id]')) return;
        const id = Number(el.getAttribute('data-open-media'));
        if (id) openDetail(id);
      });
    });
    container.querySelectorAll('[data-watch-id]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = Number(el.getAttribute('data-watch-id'));
        const ep = Number(el.getAttribute('data-watch-ep') || 0);
        if (id) openWatchRoom(id, ep);
      });
    });
    container.querySelectorAll('[data-track-id]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = Number(el.getAttribute('data-track-id'));
        const media = mediaCache.get(id);
        if (media) openTrackerModal(media);
      });
    });
  }

  function openTrackerModal(media) {
    if (!state.user) {
      openModal('authModal');
      return;
    }
    const existing = watchlistMap().get(Number(media.id));
    state.trackerMedia = media;
    const form = document.getElementById('trackerForm');
    document.getElementById('trackerTitle').textContent = media.title;
    form.mediaId.value = media.id;
    form.status.value = existing ? existing.status : 'WATCHING';
    form.score.value = existing && existing.score != null ? existing.score : '';
    form.progress.value = existing ? existing.progress : 0;
    form.notes.value = existing ? existing.notes : '';
    document.getElementById('trackerDeleteBtn').classList.toggle('hidden', !existing);
    openModal('trackerModal');
  }

  function navigate(view) {
    state.view = view;
    mobileDrawer.classList.add('hidden');
    document.querySelectorAll('.nav-link, .mobile-nav-btn').forEach((btn) => {
      const target = btn.getAttribute('data-view');
      const active =
        target === view ||
        (target === 'home' && view === 'detail') ||
        (target === 'watch' && view === 'watch-room');
      btn.classList.toggle('active', active);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    renderView();
  }

  function openDetail(mediaId) {
    state.previousView = state.view === 'detail' ? state.previousView : state.view;
    state.selectedMediaId = mediaId;
    navigate('detail');
  }

  function openWatchRoom(mediaId, epNum = 0) {
    state.previousView = state.view === 'watch-room' ? state.previousView : state.view;
    if (state.watchMediaId !== Number(mediaId)) {
      state.watchMediaDetail = null;
    }
    state.watchMediaId = Number(mediaId);
    const tracked = watchlistMap().get(Number(mediaId));
    state.watchEpisodeNum = epNum > 0 ? epNum : tracked ? Math.max(1, tracked.progress + 1) : 1;
    state.watchMode = epNum > 0 ? 'episodes' : 'trailer';
    navigate('watch-room');
  }

  function openProfile(username) {
    state.selectedProfile = username;
    navigate('profile');
  }

  function openBrowseWith(patch) {
    state.browse = { ...state.browse, ...patch, page: 1 };
    navigate('browse');
  }

  // ==================== VIEW: HOME (DISCOVER) ====================
  async function renderHome() {
    root.innerHTML = `<div class="container loading-box">Loading live AniList catalog...</div>`;
    const [home, daily] = await Promise.all([
      api('/api/anilist/home'),
      api('/api/anilist/daily-feed').catch(() => ({ schedule: [] })),
    ]);

    const sections = [
      ['Trending Anime', 'Most active series across AniList right now', home.trendingAnime, { type: 'ANIME', sort: 'TRENDING_DESC' }],
      ['Currently Airing', 'Ongoing seasonal anime releasing new episodes', home.airingAnime, { type: 'ANIME', status: 'RELEASING', sort: 'TRENDING_DESC' }],
      ['All-Time Popular Anime', 'Essential titles tracked by millions of fans', home.popularAnime, { type: 'ANIME', sort: 'POPULARITY_DESC' }],
      ['Top-Rated Anime', 'Highest critically acclaimed series and films', home.topRatedAnime, { type: 'ANIME', sort: 'SCORE_DESC' }],
      ['Upcoming Releases', 'Most anticipated anime premiering soon', home.upcomingAnime, { type: 'ANIME', status: 'NOT_YET_RELEASED', sort: 'POPULARITY_DESC' }],
      ['Popular Manga', 'Iconic manga and light novels loved by readers', home.popularManga, { type: 'MANGA', sort: 'POPULARITY_DESC' }],
      ['Recently Updated Manga', 'Ongoing serializations trending this week', home.recentManga, { type: 'MANGA', status: 'RELEASING', sort: 'TRENDING_DESC' }],
      ['Recommended Titles', 'Favourited masterpieces rated 7.8+ across the community', home.recommendedAnime, { type: 'ANIME', minScore: '78', sort: 'FAVOURITES_DESC' }],
    ];
    sections.forEach(([, , list]) => rememberMedia(list));
    (daily.schedule || []).forEach((s) => rememberMedia([s.media]));

    const spotlight = (home.trendingAnime || []).slice(0, 5);
    const hero = spotlight[state.heroIndex] || spotlight[0] || null;
    const nowSec = Math.floor(Date.now() / 1000);
    const todayItems = (daily.schedule || [])
      .filter((i) => i.airingAt >= nowSec - 12 * 3600 && i.airingAt <= nowSec + 36 * 3600)
      .slice(0, 6);
    const dailyPreview = todayItems.length ? todayItems : (daily.schedule || []).slice(0, 6);

    root.innerHTML = `
      <section class="hero">
        <img class="hero-bg" src="${esc(safeUrl(hero?.bannerImage, HERO_FALLBACK))}" alt="${esc(hero?.title || 'AnimeVerse')}" referrerpolicy="no-referrer" />
        <div class="hero-scrim"></div>
        <div class="container hero-grid">
          <div>
            <div class="eyebrow">Featured Trending Series</div>
            <h1>${esc(hero ? hero.title : 'Discover, track, and discuss every anime and manga.')}</h1>
            ${
              hero
                ? `
              <div class="hero-meta mono">
                <span class="star-amber">&#9733; ${hero.averageScore ? (hero.averageScore / 10).toFixed(1) : '—'}</span>
                <span>&middot;</span>
                <span>${esc(hero.releaseYear || 'TBA')}</span>
                <span>&middot;</span>
                <span>${hero.episodes ? `${hero.episodes} episodes` : esc(hero.format || 'Series')}</span>
                <span>&middot;</span>
                <span>${esc(formatStatus(hero.status))}</span>
                ${hero.genres?.length ? `<span>&middot;</span><span>${esc(hero.genres.slice(0, 3).join(', '))}</span>` : ''}
              </div>
            `
                : ''
            }
            <p class="hero-desc">${esc(hero?.description || 'Live AniList discovery paired with personal tracking, daily episode schedules, analytics, and community discussions.')}</p>
            ${
              hero
                ? `
              <div class="hero-actions">
                <button type="button" class="btn btn-primary btn-lg" data-watch-id="${hero.id}">&#9654; Watch &amp; Stream</button>
                <button type="button" class="btn btn-glass btn-lg" data-open-media="${hero.id}">Details &rarr;</button>
                <button type="button" class="btn btn-glass btn-lg" data-track-id="${hero.id}">+ Watchlist</button>
              </div>
            `
                : ''
            }
            <div class="search-wrap" id="heroSearchWrap">
              <form id="heroSearchForm" class="search-form">
                <input type="search" id="heroSearchInput" autocomplete="off" placeholder="Search anime, manga, or studios (e.g. Frieren, Berserk, MAPPA)..." />
                <button type="submit" class="btn btn-primary" style="height:44px;">Search</button>
              </form>
              <div id="suggestBox" class="suggest-box hidden"></div>
            </div>
          </div>

          <div class="spotlight-rail">
            ${spotlight
              .map(
                (item, idx) => `
              <button type="button" class="spotlight-btn ${idx === state.heroIndex ? 'active' : ''}" data-spot-idx="${idx}">
                <img src="${esc(safeUrl(item.coverImage))}" alt="${esc(item.title)}" referrerpolicy="no-referrer" />
                <div style="min-width:0;">
                  <div style="font-size:0.8rem;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:190px;">${esc(item.title)}</div>
                  <div class="mono muted-xs">${esc(item.releaseYear || 'TBA')} &middot; ${item.averageScore ? `${(item.averageScore / 10).toFixed(1)} ★` : '—'}</div>
                </div>
              </button>
            `,
              )
              .join('')}
          </div>
        </div>
      </section>

      <div class="container">
        ${
          dailyPreview.length
            ? `
          <section class="section">
            <div class="section-head">
              <div>
                <div class="eyebrow">Updated Daily</div>
                <h2>Today's Daily Feed</h2>
                <p class="muted">Freshly aired and upcoming episodes scheduled for today</p>
              </div>
              <button type="button" id="openFullDaily" class="link-btn">Full 7-day feed &rarr;</button>
            </div>
            <div class="daily-grid">
              ${dailyPreview
                .map((item) => {
                  const rel = relativeAirTime(item.airingAt);
                  return `
                    <article class="daily-card">
                      <img src="${esc(safeUrl(item.media.coverImage))}" alt="${esc(item.media.title)}" loading="lazy" referrerpolicy="no-referrer" data-open-media="${item.media.id}" />
                      <div class="daily-info">
                        <div>
                          <div class="daily-top mono">
                            <span class="ep-label">EP ${item.episode}</span>
                            <span class="muted-xs">${esc(formatClock(item.airingAt))}</span>
                          </div>
                          <div class="media-title" style="margin-top:4px;" data-open-media="${item.media.id}">${esc(item.media.title)}</div>
                        </div>
                        <div class="daily-foot">
                          <span class="mono ${rel.aired ? 'status-aired' : 'status-soon'}">${esc(rel.text)}</span>
                          <div style="display:flex;gap:6px;align-items:center;">
                            <button type="button" class="btn btn-primary btn-sm" data-watch-id="${item.media.id}" data-watch-ep="${item.episode}">&#9654; Watch</button>
                            <button type="button" class="btn btn-outline btn-sm" data-track-id="${item.media.id}">+ Track</button>
                          </div>
                        </div>
                      </div>
                    </article>
                  `;
                })
                .join('')}
            </div>
          </section>
        `
            : ''
        }

        ${sections
          .map(
            ([title, subtitle, items], idx) => `
          <section class="section">
            <div class="section-head">
              <div>
                <h2>${esc(title)}</h2>
                <p class="muted">${esc(subtitle)}</p>
              </div>
              <button type="button" class="link-btn" data-explore-idx="${idx}">View all &rarr;</button>
            </div>
            <div class="media-grid">
              ${(items || []).slice(0, 6).map(renderMediaCard).join('')}
            </div>
          </section>
        `,
          )
          .join('')}
      </div>
    `;

    root.querySelectorAll('[data-spot-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.heroIndex = Number(btn.getAttribute('data-spot-idx'));
        renderHome();
      });
    });

    root.querySelectorAll('[data-explore-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-explore-idx'));
        openBrowseWith(sections[idx][3]);
      });
    });

    const fullDaily = document.getElementById('openFullDaily');
    if (fullDaily) fullDaily.addEventListener('click', () => navigate('daily'));

    const searchInput = document.getElementById('heroSearchInput');
    const suggestBox = document.getElementById('suggestBox');
    let timer = null;
    searchInput.addEventListener('input', () => {
      clearTimeout(timer);
      const q = searchInput.value.trim();
      if (q.length < 2) {
        suggestBox.classList.add('hidden');
        return;
      }
      timer = setTimeout(async () => {
        try {
          const data = await api(`/api/anilist/suggest?q=${encodeURIComponent(q)}`);
          const list = data.items || [];
          rememberMedia(list);
          if (!list.length) {
            suggestBox.classList.add('hidden');
            return;
          }
          suggestBox.innerHTML = list
            .map(
              (m) => `
            <button type="button" class="suggest-item" data-open-media="${m.id}">
              <img src="${esc(safeUrl(m.coverImage))}" alt="${esc(m.title)}" referrerpolicy="no-referrer" />
              <div style="min-width:0;flex:1;">
                <div style="font-size:0.86rem;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(m.title)}</div>
                <div class="muted-xs mono">${esc(m.type)} &middot; ${esc(m.releaseYear || 'TBA')} &middot; ${m.averageScore ? `${(m.averageScore / 10).toFixed(1)} ★` : 'No rating'}</div>
              </div>
            </button>
          `,
            )
            .join('');
          suggestBox.classList.remove('hidden');
          bindMediaEvents(suggestBox);
        } catch {
          suggestBox.classList.add('hidden');
        }
      }, 260);
    });

    document.getElementById('heroSearchForm').addEventListener('submit', (e) => {
      e.preventDefault();
      suggestBox.classList.add('hidden');
      openBrowseWith({ search: searchInput.value.trim(), sort: 'POPULARITY_DESC' });
    });

    bindMediaEvents(root);
  }

  // ==================== VIEW: DAILY UPDATED FEED ====================
  async function renderDaily() {
    root.innerHTML = `<div class="container loading-box">Loading Daily Updated Feed...</div>`;
    const feed = await api('/api/anilist/daily-feed');
    (feed.schedule || []).forEach((s) => rememberMedia([s.media]));
    rememberMedia(feed.recentAnimeUpdates);
    rememberMedia(feed.recentMangaUpdates);

    const now = new Date();
    const days = [];
    for (let offset = -1; offset <= 5; offset += 1) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
      const key = toLocalDayKey(Math.floor(d.getTime() / 1000));
      const label = offset === -1 ? 'Yesterday' : offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : d.toLocaleDateString(undefined, { weekday: 'short' });
      const sub = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      const count = (feed.schedule || []).filter((s) => toLocalDayKey(s.airingAt) === key).length;
      days.push({ key, label, sub, count });
    }

    const wlMap = watchlistMap();
    const activeItems = (feed.schedule || []).filter((s) => {
      if (toLocalDayKey(s.airingAt) !== state.dailyDayKey) return false;
      if (state.dailyTrackedOnly && !wlMap.has(Number(s.media.id))) return false;
      return true;
    });

    const todayLabel = now.toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });

    root.innerHTML = `
      <div class="container">
        <div class="page-header">
          <div>
            <div class="eyebrow">${esc(todayLabel)}</div>
            <h1>Daily Updated Feed</h1>
            <p class="muted">Live daily episode airing schedule in your local timezone alongside newly updated anime and manga.</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <button type="button" id="dailyOpenWatchBtn" class="btn btn-primary">Free Watch Hub</button>
            <button type="button" id="refreshDailyBtn" class="btn btn-outline">Refresh Feed</button>
          </div>
        </div>

        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-top:20px;">
          <div class="segmented">
            <button type="button" class="seg-btn ${state.dailyTab === 'schedule' ? 'active' : ''}" data-daily-tab="schedule">Daily Airing Schedule</button>
            <button type="button" class="seg-btn ${state.dailyTab === 'anime' ? 'active' : ''}" data-daily-tab="anime">Fresh Anime Updates</button>
            <button type="button" class="seg-btn ${state.dailyTab === 'manga' ? 'active' : ''}" data-daily-tab="manga">Daily Manga Updates</button>
          </div>
          ${
            state.dailyTab === 'schedule'
              ? `<label style="font-size:0.82rem;color:var(--muted);display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
                   <input type="checkbox" id="dailyTrackedCheck" ${state.dailyTrackedOnly ? 'checked' : ''} />
                   Only shows in my watchlist
                 </label>`
              : ''
          }
        </div>

        ${
          state.dailyTab === 'schedule'
            ? `
          <div class="day-strip">
            ${days
              .map(
                (d) => `
              <button type="button" class="day-btn ${d.key === state.dailyDayKey ? 'active' : ''}" data-day-key="${d.key}">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <strong style="font-size:0.86rem;">${esc(d.label)}</strong>
                  <span class="mono muted-xs">${d.count} ep</span>
                </div>
                <div class="muted-xs">${esc(d.sub)}</div>
              </button>
            `,
              )
              .join('')}
          </div>

          ${
            activeItems.length
              ? `
            <div class="daily-grid">
              ${activeItems
                .map((item) => {
                  const rel = relativeAirTime(item.airingAt);
                  const tracked = wlMap.get(Number(item.media.id));
                  return `
                    <article class="daily-card">
                      <img src="${esc(safeUrl(item.media.coverImage))}" alt="${esc(item.media.title)}" loading="lazy" referrerpolicy="no-referrer" data-open-media="${item.media.id}" />
                      <div class="daily-info">
                        <div>
                          <div class="daily-top mono">
                            <span class="ep-label">EP ${item.episode}${item.media.episodes ? ` / ${item.media.episodes}` : ''}</span>
                            <span class="muted-xs">${esc(formatClock(item.airingAt))}</span>
                          </div>
                          <div class="media-title" style="margin-top:4px;" data-open-media="${item.media.id}">${esc(item.media.title)}</div>
                          <div class="muted-xs">${item.media.averageScore ? `★ ${(item.media.averageScore / 10).toFixed(1)} · ` : ''}${esc((item.media.genres || []).slice(0, 2).join(', '))}</div>
                        </div>
                        <div class="daily-foot">
                          <span class="mono ${rel.aired ? 'status-aired' : 'status-soon'}">${esc(rel.text)}</span>
                          <div style="display:flex;gap:6px;align-items:center;">
                            <button type="button" class="btn btn-primary btn-sm" data-watch-id="${item.media.id}" data-watch-ep="${item.episode}">&#9654; Watch</button>
                            <button type="button" class="btn btn-outline btn-sm" data-track-id="${item.media.id}">${tracked ? `✓ ${tracked.progress}/${item.media.episodes || '?'}` : '+ Track'}</button>
                          </div>
                        </div>
                      </div>
                    </article>
                  `;
                })
                .join('')}
            </div>
          `
              : `<div class="panel-card" style="text-align:center;padding:36px;">No episodes scheduled for this filter/day.</div>`
          }
        `
            : state.dailyTab === 'anime'
              ? `<div class="media-grid" style="margin-top:22px;">${(feed.recentAnimeUpdates || []).map(renderMediaCard).join('')}</div>`
              : `<div class="media-grid" style="margin-top:22px;">${(feed.recentMangaUpdates || []).map(renderMediaCard).join('')}</div>`
        }
      </div>
    `;

    const dailyWatchBtn = document.getElementById('dailyOpenWatchBtn');
    if (dailyWatchBtn) dailyWatchBtn.addEventListener('click', () => navigate('watch'));
    document.getElementById('refreshDailyBtn').addEventListener('click', () => renderDaily());
    root.querySelectorAll('[data-daily-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.dailyTab = btn.getAttribute('data-daily-tab');
        renderDaily();
      });
    });
    root.querySelectorAll('[data-day-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.dailyDayKey = btn.getAttribute('data-day-key');
        renderDaily();
      });
    });
    const trackedCheck = document.getElementById('dailyTrackedCheck');
    if (trackedCheck) {
      trackedCheck.addEventListener('change', () => {
        state.dailyTrackedOnly = trackedCheck.checked;
        renderDaily();
      });
    }
    bindMediaEvents(root);
  }

  // ==================== VIEW: BROWSE & ADVANCED SEARCH ====================
  async function renderBrowse() {
    if (!state.meta) state.meta = await api('/api/anilist/meta');
    const qs = new URLSearchParams();
    Object.entries(state.browse).forEach(([k, v]) => {
      if (v !== '' && v != null) qs.set(k, String(v));
    });
    root.innerHTML = `<div class="container loading-box">Querying AniList catalog...</div>`;
    const res = await api(`/api/anilist/search?${qs.toString()}`);
    rememberMedia(res.items);
    const info = res.pageInfo || { currentPage: 1, lastPage: 1, hasNextPage: false, total: 0 };
    const formats = state.browse.type === 'MANGA' ? state.meta.mangaFormats : state.meta.animeFormats;

    root.innerHTML = `
      <div class="container">
        <div class="page-header">
          <div>
            <div class="eyebrow">Advanced Discovery</div>
            <h1>Browse Anime &amp; Manga</h1>
          </div>
          <span class="mono muted-xs">${info.total || (res.items || []).length} results</span>
        </div>

        <form id="browseForm" class="filter-bar">
          <input type="search" name="search" value="${esc(state.browse.search)}" placeholder="Title keyword..." />
          <select name="type">
            <option value="ANIME" ${state.browse.type === 'ANIME' ? 'selected' : ''}>Anime</option>
            <option value="MANGA" ${state.browse.type === 'MANGA' ? 'selected' : ''}>Manga</option>
          </select>
          <select name="genre">
            <option value="">All Genres</option>
            ${(state.meta.genres || []).map((g) => `<option value="${esc(g)}" ${state.browse.genre === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}
          </select>
          <input type="number" name="year" value="${esc(state.browse.year)}" placeholder="Year (e.g. 2024)" min="1950" max="2030" />
          <select name="minScore">
            <option value="">Any Rating</option>
            <option value="90" ${state.browse.minScore === '90' ? 'selected' : ''}>9.0+</option>
            <option value="80" ${state.browse.minScore === '80' ? 'selected' : ''}>8.0+</option>
            <option value="70" ${state.browse.minScore === '70' ? 'selected' : ''}>7.0+</option>
          </select>
          <select name="format">
            <option value="">All Formats</option>
            ${(formats || []).map((f) => `<option value="${esc(f)}" ${state.browse.format === f ? 'selected' : ''}>${esc(f)}</option>`).join('')}
          </select>
          <select name="status">
            <option value="">All Statuses</option>
            ${(state.meta.statuses || []).map((s) => `<option value="${esc(s)}" ${state.browse.status === s ? 'selected' : ''}>${esc(formatStatus(s))}</option>`).join('')}
          </select>
          <select name="studio">
            <option value="">All Studios</option>
            ${(state.meta.studios || []).map((s) => `<option value="${esc(s)}" ${state.browse.studio === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
          </select>
          <select name="sort">
            ${(state.meta.sorts || []).map((s) => `<option value="${esc(s.value)}" ${state.browse.sort === s.value ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
          </select>
          <button type="submit" class="btn btn-primary">Filter</button>
        </form>

        <div class="media-grid">
          ${(res.items || []).length ? res.items.map(renderMediaCard).join('') : `<div class="panel-card" style="grid-column:1/-1;text-align:center;">No titles matched these filters.</div>`}
        </div>

        <div class="pagination">
          <button type="button" id="prevPageBtn" class="btn btn-outline" ${info.currentPage <= 1 ? 'disabled' : ''}>&larr; Prev</button>
          <span class="mono muted-xs">Page ${info.currentPage}</span>
          <button type="button" id="nextPageBtn" class="btn btn-outline" ${!info.hasNextPage ? 'disabled' : ''}>Next &rarr;</button>
        </div>
      </div>
    `;

    document.getElementById('browseForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      state.browse = {
        search: String(fd.get('search') || '').trim(),
        type: String(fd.get('type') || 'ANIME'),
        genre: String(fd.get('genre') || ''),
        year: String(fd.get('year') || ''),
        minScore: String(fd.get('minScore') || ''),
        format: String(fd.get('format') || ''),
        status: String(fd.get('status') || ''),
        studio: String(fd.get('studio') || ''),
        sort: String(fd.get('sort') || 'TRENDING_DESC'),
        page: 1,
      };
      renderBrowse();
    });
    document.getElementById('prevPageBtn').addEventListener('click', () => {
      if (state.browse.page > 1) {
        state.browse.page -= 1;
        renderBrowse();
      }
    });
    document.getElementById('nextPageBtn').addEventListener('click', () => {
      if (info.hasNextPage) {
        state.browse.page += 1;
        renderBrowse();
      }
    });
    bindMediaEvents(root);
  }

  // ==================== VIEW: MEDIA DETAIL ====================
  async function renderDetail() {
    root.innerHTML = `<div class="container loading-box">Loading title details...</div>`;
    const payload = await api(`/api/anilist/media/${state.selectedMediaId}`);
    const m = payload.media;
    const reviews = payload.reviews || [];
    let isFav = Boolean(payload.isFavourite);
    rememberMedia([m, ...(m.recommendations || [])]);
    const tracked = watchlistMap().get(Number(m.id));

    root.innerHTML = `
      <div class="detail-banner">
        <img src="${esc(safeUrl(m.bannerImage || m.coverImage, HERO_FALLBACK))}" alt="${esc(m.title)}" referrerpolicy="no-referrer" />
      </div>

      <div class="container">
        <div class="detail-layout">
          <div class="stack">
            <img class="detail-cover" src="${esc(safeUrl(m.coverImage))}" alt="${esc(m.title)}" referrerpolicy="no-referrer" />
            ${
              m.type === 'ANIME'
                ? `<button type="button" class="btn btn-primary full-width" data-watch-id="${m.id}">&#9654; Open Watch Room</button>`
                : ''
            }
            <button type="button" class="btn ${m.type === 'ANIME' ? 'btn-outline' : 'btn-primary'} full-width" data-track-id="${m.id}">${tracked ? `Tracked: ${formatStatus(tracked.status)} (${tracked.progress})` : '+ Add to Watchlist'}</button>
            <button type="button" id="favToggleBtn" class="btn btn-outline full-width">${isFav ? '♥ Favourited' : '♡ Add to Favourites'}</button>
            ${
              state.collections.length
                ? `
              <form id="addColForm" class="stack" style="gap:6px;">
                <select name="collectionId" class="input">
                  ${state.collections.map((c) => `<option value="${c.id}">Add to: ${esc(c.name)}</option>`).join('')}
                </select>
                <button type="submit" class="btn btn-outline full-width">Add to Collection</button>
              </form>
            `
                : ''
            }
            <div class="panel-card stack" style="gap:6px;font-size:0.8rem;">
              <div><strong class="muted-xs">Format:</strong> ${esc(m.format || m.type)}</div>
              <div><strong class="muted-xs">Status:</strong> ${esc(formatStatus(m.status))}</div>
              <div><strong class="muted-xs">Episodes / Ch.:</strong> ${esc(m.episodes || m.chapters || 'TBA')}</div>
              <div><strong class="muted-xs">Released:</strong> ${esc(m.startDate || m.releaseYear || 'TBA')}</div>
              <div><strong class="muted-xs">Studios:</strong> ${esc((m.studios || []).join(', ') || 'Unknown')}</div>
            </div>
          </div>

          <div class="stack">
            <div>
              <button type="button" id="detailBackBtn" class="link-btn" style="margin-bottom:8px;">&larr; Back</button>
              <h1 style="margin:0;font-size:clamp(1.7rem,3vw,2.5rem);">${esc(m.title)}</h1>
              <p class="muted-xs">${esc([m.romajiTitle, m.nativeTitle].filter(Boolean).join(' · '))}</p>
              <div class="hero-meta mono" style="color:var(--muted);margin-top:10px;">
                <span class="star-amber">&#9733; ${m.averageScore ? (m.averageScore / 10).toFixed(1) : '—'}</span>
                <span>&middot;</span>
                <span>Popularity #${m.popularity || 0}</span>
                <span>&middot;</span>
                <span>${esc((m.genres || []).join(', '))}</span>
              </div>
            </div>

            <div class="panel-card">
              <h3 style="margin-top:0;">Synopsis</h3>
              ${(m.synopsisParagraphs || [m.description]).map((p) => `<p style="margin:0 0 10px;">${esc(p)}</p>`).join('')}
            </div>

            ${
              m.type === 'ANIME' && ((m.streamingLinks || []).length || (m.streamingEpisodes || []).length || m.trailer)
                ? `
              <section class="panel-card stack">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
                  <div>
                    <h3 style="margin:0;">Watch &amp; Official Streaming</h3>
                    <p class="muted-xs">Trailers, licensed streams, and episode progress synced to your list</p>
                  </div>
                  <button type="button" class="btn btn-primary btn-sm" data-watch-id="${m.id}">&#9654; Launch Theatre</button>
                </div>
                ${
                  (m.streamingLinks || []).length
                    ? `<div class="stream-links-row">
                        ${m.streamingLinks
                          .map(
                            (l) => `
                          <a class="stream-link-btn" href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener noreferrer">
                            <span class="stream-dot" style="background:${esc(l.color || '#E11D48')};"></span>
                            <span>${esc(l.site)}</span>
                            ${l.language ? `<span class="muted-xs">(${esc(l.language)})</span>` : ''}
                          </a>
                        `,
                          )
                          .join('')}
                      </div>`
                    : ''
                }
                ${
                  (m.streamingEpisodes || []).length
                    ? `<div class="ep-gallery">
                        ${m.streamingEpisodes
                          .slice(0, 6)
                          .map(
                            (ep) => `
                          <a class="ep-thumb-card" href="${esc(safeUrl(ep.url))}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">
                            <div class="ep-thumb-media">
                              <img src="${esc(safeUrl(ep.thumbnail || m.bannerImage || m.coverImage))}" alt="${esc(ep.title)}" loading="lazy" referrerpolicy="no-referrer" />
                            </div>
                            <div class="ep-thumb-info">
                              <div class="media-title">${esc(ep.title)}</div>
                              <div class="muted-xs">${esc(ep.site)} &middot; Watch Official &#8599;</div>
                            </div>
                          </a>
                        `,
                          )
                          .join('')}
                      </div>`
                    : ''
                }
              </section>
            `
                : ''
            }

            ${
              (m.relations || []).length
                ? `
              <section>
                <h3>Related Anime &amp; Manga</h3>
                <div class="daily-grid">
                  ${m.relations
                    .slice(0, 6)
                    .map(
                      (r) => `
                    <div class="daily-card" style="cursor:pointer;" data-open-media="${r.id}">
                      <img src="${esc(safeUrl(r.coverImage))}" alt="${esc(r.title)}" referrerpolicy="no-referrer" style="width:54px;height:78px;" />
                      <div>
                        <div class="ep-label mono">${esc(r.relationType.replace(/_/g, ' '))}</div>
                        <div class="media-title">${esc(r.title)}</div>
                        <div class="muted-xs">${esc(r.format || r.type)}</div>
                      </div>
                    </div>
                  `,
                    )
                    .join('')}
                </div>
              </section>
            `
                : ''
            }

            ${
              (m.characters || []).length
                ? `
              <section>
                <h3>Characters &amp; Voice Actors</h3>
                <div class="char-grid">
                  ${m.characters
                    .slice(0, 12)
                    .map((c) => {
                      const va = (c.voiceActors || [])[0];
                      return `
                        <div class="char-card">
                          <div class="char-side">
                            <img src="${esc(safeUrl(c.image))}" alt="${esc(c.name)}" referrerpolicy="no-referrer" />
                            <div>
                              <div style="font-weight:700;">${esc(c.name)}</div>
                              <div class="muted-xs">${esc(c.role)}</div>
                            </div>
                          </div>
                          ${
                            va
                              ? `<div class="char-side" style="text-align:right;">
                                   <div>
                                     <div style="font-weight:600;">${esc(va.name)}</div>
                                     <div class="muted-xs">${esc(va.language)}</div>
                                   </div>
                                   <img src="${esc(safeUrl(va.image))}" alt="${esc(va.name)}" referrerpolicy="no-referrer" />
                                 </div>`
                              : ''
                          }
                        </div>
                      `;
                    })
                    .join('')}
                </div>
              </section>
            `
                : ''
            }

            <section class="stack">
              <h3 style="margin-bottom:0;">Community Reviews (${reviews.length})</h3>
              <form id="reviewForm" class="panel-card form-stack">
                <div class="field-row">
                  <label class="field">
                    <span>Headline</span>
                    <input type="text" name="summary" required minlength="3" maxlength="140" placeholder="A visual masterpiece..." />
                  </label>
                  <label class="field">
                    <span>Score (1–10)</span>
                    <input type="number" name="rating" required min="1" max="10" step="0.5" value="8.5" />
                  </label>
                </div>
                <label class="field">
                  <span>Your Review</span>
                  <textarea name="body" rows="3" required minlength="12" placeholder="Share your thoughts on story, animation, pacing, and characters..."></textarea>
                </label>
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <label style="font-size:0.82rem;color:var(--muted);"><input type="checkbox" name="hasSpoilers" /> Contains spoilers</label>
                  <button type="submit" class="btn btn-primary">Publish Review</button>
                </div>
              </form>

              ${reviews
                .map(
                  (r) => `
                <article class="panel-card">
                  <div class="post-head">
                    <div>
                      <strong>${esc(r.summary)}</strong>
                      <div class="muted-xs">by <button type="button" class="link-btn" data-open-profile="${esc(r.username)}">${esc(r.username)}</button> &middot; ★ ${r.rating}/10</div>
                    </div>
                    <button type="button" class="btn btn-outline btn-sm" data-like-review="${r.id}">♥ ${r.likes}</button>
                  </div>
                  <p class="${r.hasSpoilers ? 'spoiler-blur' : ''}" title="${r.hasSpoilers ? 'Click to reveal spoiler' : ''}">${esc(r.body)}</p>
                </article>
              `,
                )
                .join('')}
            </section>
          </div>
        </div>
      </div>
    `;

    document.getElementById('detailBackBtn').addEventListener('click', () => navigate(state.previousView || 'home'));
    document.getElementById('favToggleBtn').addEventListener('click', async (e) => {
      if (!state.user) return openModal('authModal');
      const res = await api('/api/favourites/toggle', {
        method: 'POST',
        body: JSON.stringify({
          mediaId: m.id,
          mediaType: m.type,
          title: m.title,
          coverImage: m.coverImage,
          averageScore: m.averageScore,
          releaseYear: m.releaseYear,
        }),
      });
      isFav = Boolean(res.isFavourite);
      e.currentTarget.textContent = isFav ? '♥ Favourited' : '♡ Add to Favourites';
    });

    const colForm = document.getElementById('addColForm');
    if (colForm) {
      colForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const colId = new FormData(colForm).get('collectionId');
        await api(`/api/collections/${colId}/items`, {
          method: 'POST',
          body: JSON.stringify({ mediaId: m.id, mediaType: m.type, title: m.title, coverImage: m.coverImage }),
        });
        await refreshSession();
        colForm.querySelector('button').textContent = 'Added!';
      });
    }

    document.getElementById('reviewForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!state.user) return openModal('authModal');
      const fd = new FormData(e.target);
      await api('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({
          mediaId: m.id,
          mediaType: m.type,
          mediaTitle: m.title,
          rating: Number(fd.get('rating')),
          summary: fd.get('summary'),
          body: fd.get('body'),
          hasSpoilers: Boolean(fd.get('hasSpoilers')),
        }),
      });
      renderDetail();
    });

    root.querySelectorAll('[data-like-review]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!state.user) return openModal('authModal');
        await api(`/api/reviews/${btn.getAttribute('data-like-review')}/like`, { method: 'POST' });
        renderDetail();
      });
    });

    root.querySelectorAll('.spoiler-blur').forEach((el) => {
      el.addEventListener('click', () => el.classList.toggle('revealed'));
    });

    root.querySelectorAll('[data-open-profile]').forEach((btn) => {
      btn.addEventListener('click', () => openProfile(btn.getAttribute('data-open-profile')));
    });

    bindMediaEvents(root);
  }

  // ==================== VIEW: PERSONAL TRACKER & COLLECTIONS ====================
  async function renderList() {
    if (!state.user) {
      root.innerHTML = `
        <div class="container loading-box">
          <h2>Personal Anime &amp; Manga Tracker</h2>
          <p class="muted">Sign in to organize your lists, update episode progress, rate shows, and build custom collections.</p>
          <button type="button" id="listSignInBtn" class="btn btn-primary" style="margin-top:14px;">Sign In</button>
        </div>
      `;
      document.getElementById('listSignInBtn').addEventListener('click', () => openModal('authModal'));
      return;
    }

    const [wlRes, colRes] = await Promise.all([api('/api/watchlist'), api('/api/collections')]);
    state.watchlist = wlRes.items || [];
    state.collections = colRes.collections || [];

    const statuses = ['ALL', 'WATCHING', 'COMPLETED', 'PLANNING', 'ON_HOLD', 'DROPPED', 'REWATCHING'];
    let items = state.watchlist.filter((e) => state.listFilterStatus === 'ALL' || e.status === state.listFilterStatus);
    items = [...items].sort((a, b) => {
      if (state.listSort === 'score') return (b.score || 0) - (a.score || 0);
      if (state.listSort === 'title') return a.title.localeCompare(b.title);
      if (state.listSort === 'progress') return b.progress - a.progress;
      return b.updatedAt - a.updatedAt;
    });

    root.innerHTML = `
      <div class="container">
        <div class="page-header">
          <div>
            <div class="eyebrow">Personal Library</div>
            <h1>My Anime &amp; Manga List</h1>
          </div>
          <select id="listSortSelect" class="input" style="width:auto;">
            <option value="updated" ${state.listSort === 'updated' ? 'selected' : ''}>Recently Updated</option>
            <option value="score" ${state.listSort === 'score' ? 'selected' : ''}>Highest Rated</option>
            <option value="progress" ${state.listSort === 'progress' ? 'selected' : ''}>Most Progress</option>
            <option value="title" ${state.listSort === 'title' ? 'selected' : ''}>Title A–Z</option>
          </select>
        </div>

        <div class="segmented" style="margin:18px 0;">
          ${statuses.map((s) => `<button type="button" class="seg-btn ${state.listFilterStatus === s ? 'active' : ''}" data-wl-status="${s}">${s === 'ALL' ? `All (${state.watchlist.length})` : esc(formatStatus(s))}</button>`).join('')}
        </div>

        <div class="daily-grid">
          ${
            items.length
              ? items
                  .map(
                    (e) => `
              <article class="daily-card">
                <img src="${esc(safeUrl(e.coverImage))}" alt="${esc(e.title)}" referrerpolicy="no-referrer" data-open-media="${e.mediaId}" />
                <div class="daily-info">
                  <div>
                    <div class="daily-top mono">
                      <span class="ep-label">${esc(formatStatus(e.status))}</span>
                      <span class="star-amber">${e.score ? `★ ${e.score}` : '—'}</span>
                    </div>
                    <div class="media-title" data-open-media="${e.mediaId}">${esc(e.title)}</div>
                    <div class="muted-xs mono">Progress: ${e.progress}${e.totalUnits ? ` / ${e.totalUnits}` : ''}</div>
                  </div>
                  <div class="daily-foot">
                    <button type="button" class="btn btn-rose-soft btn-sm" data-inc-wl="${e.mediaId}">+1 Ep</button>
                    <button type="button" class="btn btn-outline btn-sm" data-edit-wl="${e.mediaId}">Edit</button>
                  </div>
                </div>
              </article>
            `,
                  )
                  .join('')
              : `<div class="panel-card" style="grid-column:1/-1;text-align:center;">No titles in this category yet.</div>`
          }
        </div>

        <section class="section">
          <div class="section-head">
            <div>
              <h2>Custom Collections</h2>
              <p class="muted">Curate themed lists like "All-Time Sci-Fi" or "Weekend Rewatches"</p>
            </div>
          </div>
          <form id="createColForm" class="filter-bar" style="margin-top:0;">
            <input type="text" name="name" required minlength="2" maxlength="80" placeholder="New collection name..." />
            <input type="text" name="description" maxlength="300" placeholder="Short description (optional)" />
            <button type="submit" class="btn btn-primary">Create Collection</button>
          </form>
          <div class="daily-grid">
            ${state.collections
              .map(
                (c) => `
              <div class="panel-card stack" style="gap:8px;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <strong>${esc(c.name)}</strong>
                  <button type="button" class="btn btn-outline btn-sm" data-del-col="${c.id}">Delete</button>
                </div>
                <p class="muted-xs">${esc(c.description || `${c.items.length} titles`)}</p>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  ${c.items.map((i) => `<button type="button" class="btn btn-outline btn-sm" data-open-media="${i.mediaId}">${esc(i.title)}</button>`).join('')}
                </div>
              </div>
            `,
              )
              .join('')}
          </div>
        </section>
      </div>
    `;

    document.getElementById('listSortSelect').addEventListener('change', (e) => {
      state.listSort = e.target.value;
      renderList();
    });
    root.querySelectorAll('[data-wl-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.listFilterStatus = btn.getAttribute('data-wl-status');
        renderList();
      });
    });
    root.querySelectorAll('[data-inc-wl]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const mid = Number(btn.getAttribute('data-inc-wl'));
        const e = state.watchlist.find((x) => Number(x.mediaId) === mid);
        if (!e) return;
        const nextProg = e.progress + 1;
        const nextStatus = e.totalUnits && nextProg >= e.totalUnits ? 'COMPLETED' : e.status;
        await api('/api/watchlist', {
          method: 'POST',
          body: JSON.stringify({ ...e, progress: nextProg, status: nextStatus }),
        });
        renderList();
      });
    });
    root.querySelectorAll('[data-edit-wl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mid = Number(btn.getAttribute('data-edit-wl'));
        const e = state.watchlist.find((x) => Number(x.mediaId) === mid);
        if (e) {
          openTrackerModal({
            id: e.mediaId,
            title: e.title,
            type: e.mediaType,
            coverImage: e.coverImage,
            episodes: e.totalUnits,
            duration: e.duration,
            genres: e.genres,
            studios: e.studios,
            releaseYear: e.releaseYear,
          });
        }
      });
    });
    document.getElementById('createColForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await api('/api/collections', {
        method: 'POST',
        body: JSON.stringify({ name: fd.get('name'), description: fd.get('description') }),
      });
      renderList();
    });
    root.querySelectorAll('[data-del-col]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/collections/${btn.getAttribute('data-del-col')}`, { method: 'DELETE' });
        renderList();
      });
    });
    bindMediaEvents(root);
  }

  // ==================== VIEW: SOCIAL COMMUNITY ====================
  async function renderSocial() {
    const [postsRes, usersRes] = await Promise.all([
      api(`/api/posts?scope=${encodeURIComponent(state.socialScope)}`),
      api('/api/users'),
    ]);
    const posts = postsRes.items || [];
    const users = usersRes.users || [];

    root.innerHTML = `
      <div class="container">
        <div class="page-header">
          <div>
            <div class="eyebrow">AnimeVerse Community</div>
            <h1>Social Feed &amp; Discussions</h1>
          </div>
          <div class="segmented">
            <button type="button" class="seg-btn ${state.socialScope === 'all' ? 'active' : ''}" data-scope="all">All</button>
            <button type="button" class="seg-btn ${state.socialScope === 'following' ? 'active' : ''}" data-scope="following">Following</button>
            <button type="button" class="seg-btn ${state.socialScope === 'discussion' ? 'active' : ''}" data-scope="discussion">Discussions</button>
            <button type="button" class="seg-btn ${state.socialScope === 'recommendation' ? 'active' : ''}" data-scope="recommendation">Recommendations</button>
          </div>
        </div>

        <div class="social-layout">
          <div class="stack">
            <form id="socialPostForm" class="panel-card form-stack">
              <div class="field-row">
                <select name="kind" class="input">
                  <option value="post">Status Update</option>
                  <option value="discussion">Discussion Topic</option>
                  <option value="recommendation">Recommendation</option>
                </select>
                <input type="text" name="title" class="input" placeholder="Optional topic title..." />
              </div>
              <textarea name="content" rows="3" required placeholder="Share what you're watching, discuss a finale, or recommend a hidden gem..."></textarea>
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <label style="font-size:0.82rem;color:var(--muted);"><input type="checkbox" name="hasSpoiler" /> Spoiler warning</label>
                <button type="submit" class="btn btn-primary">Publish</button>
              </div>
            </form>

            ${
              posts.length
                ? posts
                    .map(
                      (p) => `
                <article class="panel-card">
                  <div class="post-head">
                    <div class="post-author" data-open-profile="${esc(p.username)}">
                      <img src="${esc(safeUrl(p.avatarUrl, DEFAULT_AVATAR))}" alt="${esc(p.username)}" />
                      <div>
                        <strong>${esc(p.username)}</strong>
                        <div class="muted-xs mono">${esc(p.kind.toUpperCase())} &middot; ${new Date(p.createdAt * 1000).toLocaleDateString()}</div>
                      </div>
                    </div>
                    <div style="display:flex;gap:6px;">
                      <button type="button" class="btn btn-outline btn-sm" data-like-post="${p.id}">♥ ${p.likes}</button>
                      ${state.user && (state.user.id === p.userId || state.user.role === 'admin') ? `<button type="button" class="btn btn-outline btn-sm" data-del-post="${p.id}">Delete</button>` : ''}
                    </div>
                  </div>
                  ${p.title ? `<h3 style="margin:6px 0;">${esc(p.title)}</h3>` : ''}
                  <p class="${p.hasSpoiler ? 'spoiler-blur' : ''}" style="margin:6px 0;" title="${p.hasSpoiler ? 'Click to reveal spoiler' : ''}">${esc(p.content)}</p>

                  <div class="comment-list">
                    ${(p.comments || [])
                      .map((c) => `<div class="comment-item"><strong>${esc(c.username)}:</strong> ${esc(c.content)}</div>`)
                      .join('')}
                    <form class="search-form" data-comment-post="${p.id}" style="margin-top:4px;">
                      <input type="text" name="content" class="input" required placeholder="Write a reply..." style="height:34px;" />
                      <button type="submit" class="btn btn-outline btn-sm" style="height:34px;">Reply</button>
                    </form>
                  </div>
                </article>
              `,
                    )
                    .join('')
                : `<div class="panel-card" style="text-align:center;">No posts here yet. Start a conversation!</div>`
            }
          </div>

          <aside class="stack">
            <div class="panel-card stack">
              <h3 style="margin:0;">Community Members</h3>
              ${users
                .map(
                  (u) => `
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                  <div class="post-author" data-open-profile="${esc(u.username)}">
                    <img src="${esc(safeUrl(u.avatarUrl, DEFAULT_AVATAR))}" alt="${esc(u.username)}" />
                    <div>
                      <div style="font-size:0.86rem;font-weight:700;">${esc(u.username)}</div>
                      <div class="muted-xs mono">${u.trackedCount} tracked &middot; ${u.followersCount} followers</div>
                    </div>
                  </div>
                  ${
                    state.user && state.user.id !== u.id
                      ? `<button type="button" class="btn ${u.isFollowing ? 'btn-outline' : 'btn-primary'} btn-sm" data-follow-id="${u.id}">${u.isFollowing ? 'Following' : 'Follow'}</button>`
                      : ''
                  }
                </div>
              `,
                )
                .join('')}
            </div>
          </aside>
        </div>
      </div>
    `;

    root.querySelectorAll('[data-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.socialScope = btn.getAttribute('data-scope');
        renderSocial();
      });
    });
    document.getElementById('socialPostForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!state.user) return openModal('authModal');
      const fd = new FormData(e.target);
      await api('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          kind: fd.get('kind'),
          title: fd.get('title'),
          content: fd.get('content'),
          hasSpoiler: Boolean(fd.get('hasSpoiler')),
        }),
      });
      renderSocial();
    });
    root.querySelectorAll('[data-like-post]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!state.user) return openModal('authModal');
        await api(`/api/posts/${btn.getAttribute('data-like-post')}/like`, { method: 'POST' });
        renderSocial();
      });
    });
    root.querySelectorAll('[data-del-post]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/posts/${btn.getAttribute('data-del-post')}`, { method: 'DELETE' });
        renderSocial();
      });
    });
    root.querySelectorAll('[data-comment-post]').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!state.user) return openModal('authModal');
        const pid = form.getAttribute('data-comment-post');
        await api(`/api/posts/${pid}/comments`, {
          method: 'POST',
          body: JSON.stringify({ content: new FormData(form).get('content') }),
        });
        renderSocial();
      });
    });
    root.querySelectorAll('[data-follow-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/users/${btn.getAttribute('data-follow-id')}/follow`, { method: 'POST' });
        renderSocial();
      });
    });
    root.querySelectorAll('.spoiler-blur').forEach((el) => {
      el.addEventListener('click', () => el.classList.toggle('revealed'));
    });
    root.querySelectorAll('[data-open-profile]').forEach((el) => {
      el.addEventListener('click', () => openProfile(el.getAttribute('data-open-profile')));
    });
  }

  // ==================== VIEW: STATISTICS DASHBOARD ====================
  async function renderStats() {
    if (!state.user) {
      root.innerHTML = `
        <div class="container loading-box">
          <h2>Personal Statistics Dashboard</h2>
          <p class="muted">Sign in to visualize your watch hours, episode totals, genre breakdown, and studio favourites.</p>
          <button type="button" id="statsSignInBtn" class="btn btn-primary" style="margin-top:14px;">Sign In</button>
        </div>
      `;
      document.getElementById('statsSignInBtn').addEventListener('click', () => openModal('authModal'));
      return;
    }

    const s = await api('/api/stats');
    const barChart = (rows, labelKey, countKey) => {
      const maxVal = Math.max(1, ...rows.map((r) => Number(r[countKey] || 0)));
      if (!rows.length) return `<p class="muted-xs">Track a few titles to populate this chart.</p>`;
      return rows
        .map(
          (r) => `
        <div class="bar-row">
          <span class="bar-label">${esc(r[labelKey])}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.round((r[countKey] / maxVal) * 100)}%"></div></div>
          <span class="mono muted-xs">${r[countKey]}</span>
        </div>
      `,
        )
        .join('');
    };

    const statusRows = Object.entries(s.statusCounts || {}).map(([k, v]) => ({ name: formatStatus(k), count: v }));

    root.innerHTML = `
      <div class="container">
        <div class="page-header">
          <div>
            <div class="eyebrow">Watching Analytics</div>
            <h1>Statistics Dashboard</h1>
          </div>
        </div>

        <div class="stats-grid">
          <div class="stat-card"><div class="muted-xs">Total Tracked</div><div class="stat-value mono">${s.totalTitles}</div></div>
          <div class="stat-card"><div class="muted-xs">Episodes Watched</div><div class="stat-value mono">${s.totalEpisodes}</div></div>
          <div class="stat-card"><div class="muted-xs">Watch Time</div><div class="stat-value mono">${s.totalHours}h <span class="muted-xs">(${s.totalDays}d)</span></div></div>
          <div class="stat-card"><div class="muted-xs">Average Rating</div><div class="stat-value mono">${s.averageRating || '—'}</div></div>
        </div>

        <div class="charts-grid">
          <div class="panel-card"><h3 style="margin-top:0;">Favourite Genres</h3>${barChart(s.topGenres || [], 'name', 'count')}</div>
          <div class="panel-card"><h3 style="margin-top:0;">Favourite Studios</h3>${barChart(s.topStudios || [], 'name', 'count')}</div>
          <div class="panel-card"><h3 style="margin-top:0;">Score Distribution (1–10)</h3>${barChart(s.scoreDistribution || [], 'score', 'count')}</div>
          <div class="panel-card"><h3 style="margin-top:0;">List Status Breakdown</h3>${barChart(statusRows, 'name', 'count')}</div>
        </div>
      </div>
    `;
  }

  // ==================== VIEW: PROFILE ====================
  async function renderProfile() {
    const username = state.selectedProfile || state.user?.username;
    if (!username) return navigate('home');
    const data = await api(`/api/users/${encodeURIComponent(username)}`);
    const p = data.profile;

    root.innerHTML = `
      <div class="detail-banner">
        <img src="${esc(safeUrl(p.bannerUrl, HERO_FALLBACK))}" alt="${esc(p.username)}" />
      </div>
      <div class="container" style="margin-top:-48px;position:relative;">
        <div class="panel-card" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px;">
          <div style="display:flex;align-items:center;gap:14px;">
            <img src="${esc(safeUrl(p.avatarUrl, DEFAULT_AVATAR))}" alt="${esc(p.username)}" style="width:74px;height:74px;border-radius:14px;object-fit:cover;border:2px solid var(--accent);" />
            <div>
              <h1 style="margin:0;font-size:1.6rem;">${esc(p.username)}</h1>
              <p class="muted" style="margin:2px 0;">${esc(p.bio || 'Anime & manga enthusiast on AnimeVerse.')}</p>
              <div class="muted-xs mono">${data.followersCount} followers &middot; ${data.followingCount} following &middot; ${data.stats.totalTitles} tracked</div>
            </div>
          </div>
          ${
            state.user && state.user.username === p.username
              ? `<button type="button" id="editProfBtn" class="btn btn-outline">Edit Settings</button>`
              : state.user
                ? `<button type="button" id="profileFollowBtn" class="btn ${data.isFollowing ? 'btn-outline' : 'btn-primary'}">${data.isFollowing ? 'Following' : 'Follow'}</button>`
                : ''
          }
        </div>

        <section class="section">
          <h2>Favourite Titles (${(data.favourites || []).length})</h2>
          <div class="media-grid">
            ${(data.favourites || []).length ? data.favourites.map((f) => renderMediaCard({ id: f.mediaId, type: f.mediaType, title: f.title, coverImage: f.coverImage, averageScore: f.averageScore, releaseYear: f.releaseYear })).join('') : `<div class="panel-card" style="grid-column:1/-1;">No favourites pinned yet.</div>`}
          </div>
        </section>
      </div>
    `;

    const editBtn = document.getElementById('editProfBtn');
    if (editBtn) editBtn.addEventListener('click', () => navigate('settings'));
    const followBtn = document.getElementById('profileFollowBtn');
    if (followBtn) {
      followBtn.addEventListener('click', async () => {
        await api(`/api/users/${p.id}/follow`, { method: 'POST' });
        renderProfile();
      });
    }
    bindMediaEvents(root);
  }

  // ==================== VIEW: SETTINGS ====================
  async function renderSettings() {
    if (!state.user) return openModal('authModal');
    root.innerHTML = `
      <div class="container" style="max-width:680px;">
        <div class="page-header">
          <div>
            <div class="eyebrow">Account</div>
            <h1>Profile &amp; Security Settings</h1>
          </div>
        </div>
        <form id="settingsForm" class="panel-card form-stack" style="margin-top:20px;">
          <label class="field"><span>Biography</span><textarea name="bio" rows="3">${esc(state.user.bio || '')}</textarea></label>
          <label class="field"><span>Avatar Image URL</span><input type="text" name="avatarUrl" value="${esc(state.user.avatarUrl || '')}" /></label>
          <label class="field"><span>Banner Image URL</span><input type="text" name="bannerUrl" value="${esc(state.user.bannerUrl || '')}" /></label>
          <div class="field-row">
            <label class="field"><span>Current Password (to change)</span><input type="password" name="currentPassword" /></label>
            <label class="field"><span>New Password</span><input type="password" name="newPassword" minlength="6" /></label>
          </div>
          <p id="settingsMsg" class="muted-xs"></p>
          <button type="submit" class="btn btn-primary">Save Changes</button>
        </form>

        <form id="deleteAccForm" class="panel-card form-stack" style="margin-top:20px;border-color:var(--accent-border);">
          <h3 style="margin:0;color:#fb7185;">Delete Account</h3>
          <p class="muted-xs">Confirm your password to permanently remove your profile, watchlist, and posts.</p>
          <input type="password" name="password" class="input" required placeholder="Enter password to confirm" />
          <button type="submit" class="btn btn-rose-soft">Delete My Account</button>
        </form>
      </div>
    `;

    document.getElementById('settingsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const msg = document.getElementById('settingsMsg');
      try {
        const res = await api('/api/auth/settings', {
          method: 'POST',
          body: JSON.stringify(Object.fromEntries(fd.entries())),
        });
        state.user = res.user;
        renderNavbarAuth();
        msg.textContent = 'Settings updated successfully.';
      } catch (err) {
        msg.textContent = err.message;
      }
    });

    document.getElementById('deleteAccForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pw = new FormData(e.target).get('password');
      await api('/api/auth/account', { method: 'DELETE', body: JSON.stringify({ password: pw }) });
      await refreshSession();
      navigate('home');
    });
  }

  // ==================== VIEW: ADMIN CONSOLE ====================
  async function renderAdmin() {
    if (!state.user || state.user.role !== 'admin') {
      root.innerHTML = `<div class="container loading-box">Administrator access required. The first registered account is automatically granted Admin role.</div>`;
      return;
    }
    const data = await api('/api/admin/summary');
    root.innerHTML = `
      <div class="container">
        <div class="page-header">
          <div>
            <div class="eyebrow">Moderation &amp; Analytics</div>
            <h1>Admin Dashboard</h1>
          </div>
        </div>
        <div class="stats-grid">
          <div class="stat-card"><div class="muted-xs">Users</div><div class="stat-value mono">${data.totalUsers}</div></div>
          <div class="stat-card"><div class="muted-xs">Watchlist Entries</div><div class="stat-value mono">${data.totalWatchlistEntries}</div></div>
          <div class="stat-card"><div class="muted-xs">Posts</div><div class="stat-value mono">${data.totalPosts}</div></div>
          <div class="stat-card"><div class="muted-xs">Reviews</div><div class="stat-value mono">${data.totalReviews}</div></div>
        </div>

        <div class="panel-card" style="overflow-x:auto;">
          <h3 style="margin-top:0;">User Management</h3>
          <table class="admin-table">
            <thead><tr><th>Username</th><th>Email</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              ${(data.users || [])
                .map(
                  (u) => `
                <tr>
                  <td><strong>${esc(u.username)}</strong></td>
                  <td class="mono">${esc(u.email)}</td>
                  <td>${esc(u.role)}</td>
                  <td>${esc(u.status)}</td>
                  <td>
                    ${
                      u.id !== state.user.id
                        ? `<button type="button" class="btn btn-outline btn-sm" data-admin-toggle="${u.id}" data-next-status="${u.status === 'active' ? 'suspended' : 'active'}">${u.status === 'active' ? 'Suspend' : 'Restore'}</button>`
                        : '<span class="muted-xs">Current admin</span>'
                    }
                  </td>
                </tr>
              `,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    root.querySelectorAll('[data-admin-toggle]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/admin/users/${btn.getAttribute('data-admin-toggle')}`, {
          method: 'POST',
          body: JSON.stringify({ status: btn.getAttribute('data-next-status') }),
        });
        renderAdmin();
      });
    });
  }

  // ==================== VIEW: WATCH & STREAMING HUB ====================
  async function renderWatchHub() {
    root.innerHTML = `<div class="container loading-box">Loading live streaming catalog and trailers...</div>`;
    const hub = await api('/api/anilist/watch');
    rememberMedia([...(hub.airingNow || []), ...(hub.trendingWatch || []), ...(hub.topStreamed || [])]);

    const continueList = (state.watchlist || [])
      .filter((w) => w.mediaType === 'ANIME' && (w.status === 'WATCHING' || w.status === 'REWATCHING'))
      .slice(0, 6);

    const filterByPlatform = (list) => {
      if (state.watchPlatform === 'ALL') return list || [];
      if (state.watchPlatform === 'FREE') {
        return (list || []).filter((item) => item.hasFreeStream || (item.freePlatforms || []).length > 0);
      }
      return (list || []).filter((item) => (item.platforms || []).includes(state.watchPlatform));
    };

    const watchCardHtml = (item) => {
      const thumb = item.latestEpisodeThumb || item.trailer?.thumbnail || item.bannerImage || item.coverImage;
      const freeLabel = (item.freePlatforms || []).slice(0, 2).join(' · ');
      const platformText = freeLabel || (item.platforms || []).slice(0, 2).join(' · ') || 'Free Official Trailer';
      return `
        <article class="watch-card">
          <div class="watch-thumb" data-watch-id="${item.id}">
            <img src="${esc(safeUrl(thumb, HERO_FALLBACK))}" alt="${esc(item.title)}" loading="lazy" referrerpolicy="no-referrer" />
            <div class="watch-play-badge">
              <div class="watch-play-circle">&#9654;</div>
            </div>
            ${item.hasFreeStream ? `<span class="free-tag" style="position:absolute;top:8px;left:8px;">Free</span>` : ''}
            ${item.averageScore ? `<span class="score-tag mono">&#9733; ${(item.averageScore / 10).toFixed(1)}</span>` : ''}
          </div>
          <div class="watch-card-body">
            <div class="media-title" style="cursor:pointer;" data-watch-id="${item.id}">${esc(item.title)}</div>
            <div class="muted-xs mono">
              ${item.streamingEpisodesCount ? `${item.streamingEpisodesCount} streamed eps` : item.episodes ? `${item.episodes} eps` : 'Ongoing'}
              &middot; ${esc(platformText)}
            </div>
            <div style="display:flex;gap:8px;margin-top:auto;padding-top:8px;">
              <button type="button" class="btn btn-primary btn-sm" style="flex:1;" data-watch-id="${item.id}">&#9654; Watch Free</button>
              <button type="button" class="btn btn-outline btn-sm" data-track-id="${item.id}" title="Add to watchlist">+ List</button>
              <button type="button" class="btn btn-outline btn-sm" data-open-media="${item.id}">Info</button>
            </div>
          </div>
        </article>
      `;
    };

    const airingFiltered = filterByPlatform(hub.airingNow);
    const trendingFiltered = filterByPlatform(hub.trendingWatch);
    const topFiltered = filterByPlatform(hub.topStreamed);

    root.innerHTML = `
      <div class="container" style="padding:28px 0 48px;">
        <div class="section-head">
          <div>
            <div class="eyebrow">100% Free Anime Cinema &amp; Streaming Hub</div>
            <h1 style="margin:6px 0 0;font-size:clamp(1.7rem,3vw,2.4rem);">Watch &amp; Stream Free</h1>
            <p class="muted">Zero paywalls — watch free official trailers, find free ad-supported legal streams (YouTube, Tubi, Pluto TV, Bilibili, RetroCrush), or play your own video files in Theatre Mode.</p>
          </div>
          <button type="button" id="watchDailyJump" class="btn btn-outline">Today's Airing Schedule &rarr;</button>
        </div>

        ${
          continueList.length
            ? `
          <section class="section" style="padding-top:16px;">
            <div class="section-head">
              <div>
                <h2>Continue Watching</h2>
                <p class="muted">Pick up right where you left off in your watchlist</p>
              </div>
            </div>
            <div class="watch-hero-strip">
              ${continueList
                .map((w) => {
                  const nextEp = w.progress + 1;
                  const pct = w.totalUnits ? Math.min(100, Math.round((w.progress / w.totalUnits) * 100)) : 35;
                  return `
                    <article class="continue-card">
                      <img src="${esc(safeUrl(w.coverImage))}" alt="${esc(w.title)}" referrerpolicy="no-referrer" style="cursor:pointer;" data-watch-id="${w.mediaId}" data-watch-ep="${nextEp}" />
                      <div style="min-width:0;">
                        <div class="media-title" style="cursor:pointer;" data-watch-id="${w.mediaId}" data-watch-ep="${nextEp}">${esc(w.title)}</div>
                        <div class="muted-xs mono">Ep ${w.progress}${w.totalUnits ? ` / ${w.totalUnits}` : ''} &middot; Next: Ep ${nextEp}</div>
                        <div class="progress-track"><div class="progress-fill" style="width:${pct}%;"></div></div>
                        <div style="display:flex;gap:6px;">
                          <button type="button" class="btn btn-primary btn-sm" data-watch-id="${w.mediaId}" data-watch-ep="${nextEp}">&#9654; Ep ${nextEp}</button>
                          <button type="button" class="btn btn-outline btn-sm" data-quick-ep="${w.mediaId}">+1 Ep</button>
                        </div>
                      </div>
                    </article>
                  `;
                })
                .join('')}
            </div>
          </section>
        `
            : ''
        }

        <section class="section" style="padding-top:20px;">
          <div class="section-head" style="margin-bottom:12px;">
            <div>
              <h2>Filter by Official Platform</h2>
              <p class="muted">Narrow down shows by licensed streaming availability</p>
            </div>
          </div>
          <div class="platform-filter-bar">
            <button type="button" class="platform-btn ${state.watchPlatform === 'FREE' ? 'active' : ''}" data-platform="FREE">Free to Watch</button>
            <button type="button" class="platform-btn ${state.watchPlatform === 'ALL' ? 'active' : ''}" data-platform="ALL">All Platforms</button>
            ${(hub.platforms || [])
              .map(
                (p) => `
              <button type="button" class="platform-btn ${state.watchPlatform === p.name ? 'active' : ''}" data-platform="${esc(p.name)}">${esc(p.name)}${p.isFree ? ' · Free' : ''} (${p.count})</button>
            `,
              )
              .join('')}
          </div>

          <div class="section-head">
            <div>
              <h2>Currently Airing Streams</h2>
              <p class="muted">Active seasonal anime with trailers and simulcast links</p>
            </div>
          </div>
          ${
            airingFiltered.length
              ? `<div class="watch-grid">${airingFiltered.slice(0, 8).map(watchCardHtml).join('')}</div>`
              : `<div class="panel-card muted">No airing titles matched "${esc(state.watchPlatform)}". Try selecting All Platforms.</div>`
          }
        </section>

        <section class="section">
          <div class="section-head">
            <div>
              <h2>Trending Watchlist Picks</h2>
              <p class="muted">Most watched shows across AniList right now</p>
            </div>
          </div>
          <div class="watch-grid">${(trendingFiltered.length ? trendingFiltered : hub.trendingWatch || []).slice(0, 8).map(watchCardHtml).join('')}</div>
        </section>

        <section class="section">
          <div class="section-head">
            <div>
              <h2>All-Time Streaming Classics</h2>
              <p class="muted">Essential binge-worthy series available on major platforms</p>
            </div>
          </div>
          <div class="watch-grid">${(topFiltered.length ? topFiltered : hub.topStreamed || []).slice(0, 8).map(watchCardHtml).join('')}</div>
        </section>
      </div>
    `;

    document.getElementById('watchDailyJump').addEventListener('click', () => navigate('daily'));
    root.querySelectorAll('[data-platform]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.watchPlatform = btn.getAttribute('data-platform') || 'ALL';
        renderWatchHub();
      });
    });
    root.querySelectorAll('[data-quick-ep]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!state.user) return openModal('authModal');
        const id = Number(btn.getAttribute('data-quick-ep'));
        const item = watchlistMap().get(id);
        if (!item) return;
        const nextProgress = item.totalUnits ? Math.min(item.totalUnits, item.progress + 1) : item.progress + 1;
        await api('/api/watchlist', {
          method: 'POST',
          body: JSON.stringify({
            mediaId: item.mediaId,
            mediaType: item.mediaType,
            title: item.title,
            coverImage: item.coverImage,
            status: item.totalUnits && nextProgress >= item.totalUnits ? 'COMPLETED' : item.status,
            progress: nextProgress,
            totalUnits: item.totalUnits,
            duration: item.duration,
            score: item.score,
            notes: item.notes,
            genres: item.genres,
            studios: item.studios,
            releaseYear: item.releaseYear,
          }),
        });
        await refreshSession();
        renderWatchHub();
      });
    });
    bindMediaEvents(root);
  }

  // ==================== VIEW: CINEMA WATCH ROOM ====================
  async function renderWatchRoom() {
    let m = state.watchMediaDetail && Number(state.watchMediaDetail.id) === Number(state.watchMediaId)
      ? state.watchMediaDetail
      : null;
    if (!m) {
      root.innerHTML = `<div class="container loading-box">Preparing Watch Room...</div>`;
      const payload = await api(`/api/anilist/media/${state.watchMediaId}`);
      m = payload.media;
      state.watchMediaDetail = m;
    }
    rememberMedia([m, ...(m.recommendations || [])]);

    const tracked = watchlistMap().get(Number(m.id));
    const watchedCount = tracked ? tracked.progress : 0;
    const totalEps = m.episodes || Math.max((m.streamingEpisodes || []).length, watchedCount, 12);
    const currentEp = Math.min(Math.max(1, state.watchEpisodeNum || 1), Math.max(totalEps, 1));
    state.watchEpisodeNum = currentEp;

    const streamingEps = m.streamingEpisodes || [];
    const streamingLinks = m.streamingLinks || [];
    const freeLinks = streamingLinks.filter((l) => l.isFree);
    const activeStreamEp = streamingEps[currentEp - 1] || streamingEps[0] || null;
    const hasTrailer = Boolean(m.trailer && m.trailer.embedUrl);
    const showLocalPlayer = state.watchMode === 'player';
    const showTrailer = state.watchMode === 'trailer' && hasTrailer;

    const freeYouTubeSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
      `${m.title} episode ${currentEp} official anime`,
    )}`;
    const primaryStreamUrl = freeLinks[0]?.url || activeStreamEp?.url || freeYouTubeSearchUrl;
    const primaryStreamLabel = freeLinks[0]?.site || (activeStreamEp ? activeStreamEp.site : 'Free Official YouTube');

    const epCap = Math.min(totalEps, 100);
    const epButtons = [];
    for (let i = 1; i <= epCap; i += 1) {
      const cls = i === currentEp ? 'current' : i <= watchedCount ? 'watched' : '';
      epButtons.push(`<button type="button" class="ep-num-btn ${cls}" data-pick-ep="${i}">${i}</button>`);
    }

    root.innerHTML = `
      <div class="theatre-shell ${state.lightsOut ? 'lights-out' : ''}">
        <div class="container">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:16px;flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
              <button type="button" id="watchBackBtn" class="btn btn-outline btn-sm">&larr; Back</button>
              <div>
                <div class="muted-xs mono">FREE WATCH ROOM &middot; EPISODE ${currentEp}${m.episodes ? ` OF ${m.episodes}` : ''}</div>
                <h1 style="margin:2px 0 0;font-size:clamp(1.25rem,2.4vw,1.8rem);">${esc(m.title)}</h1>
              </div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" id="lightsToggleBtn" class="btn btn-outline btn-sm">${state.lightsOut ? 'Lights On' : 'Lights Out'}</button>
              <button type="button" class="btn btn-outline btn-sm" data-open-media="${m.id}">Full Details</button>
            </div>
          </div>

          <div class="theatre-layout">
            <div class="stack">
              <div class="theatre-stage">
                ${
                  showLocalPlayer
                    ? state.localVideoUrl
                      ? `<video id="cinemaVideo" class="theatre-video" controls autoplay playsinline src="${esc(state.localVideoIsBlob && state.localVideoUrl.startsWith('blob:') ? state.localVideoUrl : safeUrl(state.localVideoUrl))}"></video>`
                      : `<div class="theatre-fallback">
                          <img src="${esc(safeUrl(m.bannerImage || m.coverImage, HERO_FALLBACK))}" alt="${esc(m.title)}" referrerpolicy="no-referrer" />
                          <div class="theatre-fallback-inner">
                            <div class="eyebrow">100% Free Built-In HTML5 Cinema Player</div>
                            <h2 style="margin:8px 0 10px;font-size:1.45rem;">Load Your Video File or Direct Stream</h2>
                            <p style="margin:0;color:#cbd5e1;font-size:0.88rem;">
                              Pick a local MP4/WebM video file from your device or paste a direct stream URL below. Includes Skip Intro (+85s), playback speed, Lights Out mode, and automatic episode tracking.
                            </p>
                          </div>
                        </div>`
                    : showTrailer
                      ? `<iframe
                          src="${esc(safeUrl(m.trailer.embedUrl))}"
                          title="${esc(m.title)} Official Trailer"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowfullscreen
                          referrerpolicy="strict-origin-when-cross-origin"
                        ></iframe>`
                      : `<div class="theatre-fallback">
                          <img src="${esc(safeUrl(activeStreamEp?.thumbnail || m.bannerImage || m.coverImage, HERO_FALLBACK))}" alt="${esc(m.title)}" referrerpolicy="no-referrer" />
                          <div class="theatre-fallback-inner">
                            <div class="eyebrow">Episode ${currentEp} &middot; Free Official Access</div>
                            <h2 style="margin:8px 0 10px;font-size:1.5rem;">${esc(activeStreamEp?.title || `${m.title} — Episode ${currentEp}`)}</h2>
                            <p style="margin:0 0 18px;color:#cbd5e1;font-size:0.9rem;">
                              Watch free via official ad-supported channels (YouTube Muse Asia / Ani-One / Tubi / Pluto TV) or load your own video in the built-in player, then mark Episode ${currentEp} watched.
                            </p>
                            <div style="display:flex;gap:10px;flex-wrap:wrap;">
                              <a class="btn btn-primary" href="${esc(safeUrl(primaryStreamUrl))}" target="_blank" rel="noopener noreferrer">&#9654; Watch Free on ${esc(primaryStreamLabel)} &#8599;</a>
                              <button type="button" id="openLocalPlayerBtn" class="btn btn-glass">Use Built-In Video Player</button>
                              ${
                                hasTrailer
                                  ? `<button type="button" id="switchTrailerBtn" class="btn btn-glass">Play Trailer</button>`
                                  : ''
                              }
                            </div>
                          </div>
                        </div>`
                }
              </div>

              ${
                showLocalPlayer
                  ? `
                <div class="local-player-bar">
                  <label class="btn btn-primary btn-sm" style="cursor:pointer;">
                    Choose Video File
                    <input type="file" id="localVideoFile" accept="video/*" style="display:none;" />
                  </label>
                  <form id="directStreamForm" style="display:flex;gap:8px;flex:1;min-width:240px;">
                    <input type="url" name="videoUrl" placeholder="Or paste direct https:// MP4 / WebM URL..." value="${esc(state.localVideoIsBlob ? '' : state.localVideoUrl)}" />
                    <button type="submit" class="btn btn-outline btn-sm">Load URL</button>
                  </form>
                  ${
                    state.localVideoUrl
                      ? `
                    <button type="button" id="rewind10Btn" class="btn btn-outline btn-sm">-10s</button>
                    <button type="button" id="skipIntroBtn" class="btn btn-outline btn-sm">Skip Intro (+85s)</button>
                    <select id="speedSelect" class="input" style="width:auto;height:32px;padding:0 8px;">
                      <option value="0.75">0.75x</option>
                      <option value="1" selected>1.0x</option>
                      <option value="1.25">1.25x</option>
                      <option value="1.5">1.5x</option>
                      <option value="2">2.0x</option>
                    </select>
                  `
                      : ''
                  }
                </div>
              `
                  : ''
              }

              <div class="theatre-toolbar">
                <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                  ${
                    hasTrailer
                      ? `<button type="button" class="btn btn-sm ${showTrailer ? 'btn-primary' : 'btn-outline'}" data-watch-mode="trailer">Free Trailer</button>`
                      : ''
                  }
                  <button type="button" class="btn btn-sm ${!showTrailer && !showLocalPlayer ? 'btn-primary' : 'btn-outline'}" data-watch-mode="episodes">Free Streams (Ep ${currentEp})</button>
                  <button type="button" class="btn btn-sm ${showLocalPlayer ? 'btn-primary' : 'btn-outline'}" data-watch-mode="player">My Video Player</button>
                  ${
                    showTrailer && m.trailer?.watchUrl
                      ? `<a class="btn btn-outline btn-sm" href="${esc(safeUrl(m.trailer.watchUrl))}" target="_blank" rel="noopener noreferrer">Open on ${esc(m.trailer.site === 'dailymotion' ? 'Dailymotion' : 'YouTube')} &#8599;</a>`
                      : ''
                  }
                </div>

                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <button type="button" id="prevEpBtn" class="btn btn-outline btn-sm" ${currentEp <= 1 ? 'disabled' : ''}>&larr; Prev</button>
                  <button type="button" id="markWatchedBtn" class="btn btn-primary btn-sm">
                    ${watchedCount >= currentEp ? `&#10003; Ep ${currentEp} Watched` : `Mark Ep ${currentEp} Watched`}
                  </button>
                  <button type="button" id="nextEpBtn" class="btn btn-outline btn-sm" ${currentEp >= totalEps ? 'disabled' : ''}>Next &rarr;</button>
                </div>
              </div>

              <section class="panel-card stack">
                <div>
                  <h3 style="margin:0;">Free &amp; Official Streaming Sources</h3>
                  <p class="muted-xs">Free ad-supported legal streams listed first — AnimeVerse itself is always 100% free</p>
                </div>
                <div class="stream-links-row">
                  <a class="stream-link-btn" href="${esc(safeUrl(freeYouTubeSearchUrl))}" target="_blank" rel="noopener noreferrer">
                    <span class="stream-dot" style="background:#10b981;"></span>
                    <span>YouTube Official Search</span>
                    <span class="free-tag">Free</span>
                    <span class="muted-xs">&#8599;</span>
                  </a>
                  ${streamingLinks
                    .map(
                      (l) => `
                    <a class="stream-link-btn" href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener noreferrer">
                      <span class="stream-dot" style="background:${esc(l.color || '#E11D48')};"></span>
                      <span>${esc(l.site)}</span>
                      ${l.isFree ? `<span class="free-tag">Free</span>` : ''}
                      ${l.language ? `<span class="muted-xs">(${esc(l.language)})</span>` : ''}
                      <span class="muted-xs">&#8599;</span>
                    </a>
                  `,
                    )
                    .join('')}
                </div>
              </section>

              <section class="panel-card stack">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
                  <div>
                    <h3 style="margin:0;">Episodes &amp; Progress Tracker</h3>
                    <p class="muted-xs">Watched: ${watchedCount} / ${m.episodes || 'Ongoing'} &middot; Click an episode to load it in the stage</p>
                  </div>
                  <button type="button" class="btn btn-outline btn-sm" data-track-id="${m.id}">Edit Watchlist Entry</button>
                </div>
                <div class="ep-number-grid">${epButtons.join('')}</div>
              </section>

              ${
                streamingEps.length
                  ? `
                <section class="panel-card stack">
                  <h3 style="margin:0;">Official Streamed Episodes (${streamingEps.length})</h3>
                  <div class="ep-gallery">
                    ${streamingEps
                      .map(
                        (ep, i) => `
                      <div class="ep-thumb-card ${i + 1 === currentEp ? 'active' : ''}" data-pick-ep="${i + 1}">
                        <div class="ep-thumb-media">
                          <img src="${esc(safeUrl(ep.thumbnail || m.bannerImage || m.coverImage))}" alt="${esc(ep.title)}" loading="lazy" referrerpolicy="no-referrer" />
                        </div>
                        <div class="ep-thumb-info">
                          <div class="media-title">${esc(ep.title)}</div>
                          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                            <span class="muted-xs">${esc(ep.site)}</span>
                            <a href="${esc(safeUrl(ep.url))}" target="_blank" rel="noopener noreferrer" class="link-btn" style="font-size:0.75rem;">Open &#8599;</a>
                          </div>
                        </div>
                      </div>
                    `,
                      )
                      .join('')}
                  </div>
                </section>
              `
                  : ''
              }
            </div>

            <aside class="stack">
              <div class="panel-card stack">
                <div style="display:flex;gap:12px;align-items:center;">
                  <img src="${esc(safeUrl(m.coverImage))}" alt="${esc(m.title)}" referrerpolicy="no-referrer" style="width:62px;height:88px;border-radius:8px;object-fit:cover;" />
                  <div>
                    <div class="media-title">${esc(m.title)}</div>
                    <div class="muted-xs mono">&#9733; ${m.averageScore ? (m.averageScore / 10).toFixed(1) : '—'} &middot; ${esc(m.format || 'ANIME')}</div>
                    <div class="muted-xs">${esc(formatStatus(m.status))} &middot; ${m.duration || 24} min</div>
                  </div>
                </div>
                <p class="muted-xs" style="line-height:1.5;margin:0;">${esc(m.description || '')}</p>
              </div>

              ${
                (m.recommendations || []).length
                  ? `
                <div class="panel-card stack">
                  <h3 style="margin:0;">Up Next &amp; Similar Anime</h3>
                  ${m.recommendations
                    .filter((r) => r.type === 'ANIME')
                    .slice(0, 6)
                    .map(
                      (r) => `
                    <div class="daily-card" style="cursor:pointer;padding:8px;" data-watch-id="${r.id}">
                      <img src="${esc(safeUrl(r.coverImage))}" alt="${esc(r.title)}" referrerpolicy="no-referrer" style="width:46px;height:66px;" />
                      <div style="min-width:0;">
                        <div class="media-title">${esc(r.title)}</div>
                        <div class="muted-xs mono">&#9733; ${r.averageScore ? (r.averageScore / 10).toFixed(1) : '—'} &middot; ${r.episodes ? `${r.episodes} eps` : esc(r.format || 'Anime')}</div>
                      </div>
                    </div>
                  `,
                    )
                    .join('')}
                </div>
              `
                  : ''
              }
            </aside>
          </div>
        </div>
      </div>
    `;

    document.getElementById('watchBackBtn').addEventListener('click', () => navigate(state.previousView || 'watch'));
    document.getElementById('lightsToggleBtn').addEventListener('click', () => {
      state.lightsOut = !state.lightsOut;
      renderWatchRoom();
    });

    const switchTrailer = document.getElementById('switchTrailerBtn');
    if (switchTrailer) {
      switchTrailer.addEventListener('click', () => {
        state.watchMode = 'trailer';
        renderWatchRoom();
      });
    }

    const openLocalPlayerBtn = document.getElementById('openLocalPlayerBtn');
    if (openLocalPlayerBtn) {
      openLocalPlayerBtn.addEventListener('click', () => {
        state.watchMode = 'player';
        renderWatchRoom();
      });
    }

    const localFileInput = document.getElementById('localVideoFile');
    if (localFileInput) {
      localFileInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (state.localVideoIsBlob && state.localVideoUrl) {
          URL.revokeObjectURL(state.localVideoUrl);
        }
        state.localVideoUrl = URL.createObjectURL(file);
        state.localVideoName = file.name;
        state.localVideoIsBlob = true;
        renderWatchRoom();
      });
    }

    const directStreamForm = document.getElementById('directStreamForm');
    if (directStreamForm) {
      directStreamForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const urlVal = String(new FormData(directStreamForm).get('videoUrl') || '').trim();
        let parsedUrl = null;
        try {
          parsedUrl = new URL(urlVal);
        } catch {
          return;
        }
        if (parsedUrl.protocol !== 'https:') return;
        if (state.localVideoIsBlob && state.localVideoUrl) {
          URL.revokeObjectURL(state.localVideoUrl);
        }
        state.localVideoUrl = parsedUrl.toString();
        state.localVideoName = 'Direct Stream';
        state.localVideoIsBlob = false;
        renderWatchRoom();
      });
    }

    const cinemaVideo = document.getElementById('cinemaVideo');
    if (cinemaVideo) {
      const rewind10 = document.getElementById('rewind10Btn');
      if (rewind10) rewind10.addEventListener('click', () => { cinemaVideo.currentTime = Math.max(0, cinemaVideo.currentTime - 10); });
      const skipIntro = document.getElementById('skipIntroBtn');
      if (skipIntro) skipIntro.addEventListener('click', () => { cinemaVideo.currentTime = Math.min(cinemaVideo.duration || cinemaVideo.currentTime + 85, cinemaVideo.currentTime + 85); });
      const speedSel = document.getElementById('speedSelect');
      if (speedSel) speedSel.addEventListener('change', () => { cinemaVideo.playbackRate = Number(speedSel.value) || 1; });
      cinemaVideo.addEventListener('ended', () => {
        if (state.user && watchedCount < currentEp) {
          document.getElementById('markWatchedBtn')?.click();
        }
      });
    }

    root.querySelectorAll('[data-watch-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.watchMode = btn.getAttribute('data-watch-mode') || 'trailer';
        renderWatchRoom();
      });
    });

    root.querySelectorAll('[data-pick-ep]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        state.watchEpisodeNum = Number(btn.getAttribute('data-pick-ep')) || 1;
        state.watchMode = 'episodes';
        renderWatchRoom();
      });
    });

    document.getElementById('prevEpBtn').addEventListener('click', () => {
      if (state.watchEpisodeNum > 1) {
        state.watchEpisodeNum -= 1;
        state.watchMode = 'episodes';
        renderWatchRoom();
      }
    });

    document.getElementById('nextEpBtn').addEventListener('click', () => {
      if (state.watchEpisodeNum < totalEps) {
        state.watchEpisodeNum += 1;
        state.watchMode = 'episodes';
        renderWatchRoom();
      }
    });

    document.getElementById('markWatchedBtn').addEventListener('click', async () => {
      if (!state.user) return openModal('authModal');
      const nextProgress = Math.max(watchedCount, currentEp);
      const isDone = Boolean(m.episodes && nextProgress >= m.episodes);
      await api('/api/watchlist', {
        method: 'POST',
        body: JSON.stringify({
          mediaId: m.id,
          mediaType: m.type || 'ANIME',
          title: m.title,
          coverImage: m.coverImage || '',
          status: isDone ? 'COMPLETED' : tracked?.status || 'WATCHING',
          progress: nextProgress,
          totalUnits: m.episodes || null,
          duration: m.duration || 24,
          score: tracked?.score ?? null,
          notes: tracked?.notes || '',
          genres: m.genres || [],
          studios: m.studios || [],
          releaseYear: m.releaseYear || null,
        }),
      });
      await refreshSession();
      renderWatchRoom();
    });

    bindMediaEvents(root);
  }

  async function renderView() {
    try {
      if (state.view === 'home') await renderHome();
      else if (state.view === 'watch') await renderWatchHub();
      else if (state.view === 'watch-room') await renderWatchRoom();
      else if (state.view === 'daily') await renderDaily();
      else if (state.view === 'browse') await renderBrowse();
      else if (state.view === 'detail') await renderDetail();
      else if (state.view === 'list') await renderList();
      else if (state.view === 'social') await renderSocial();
      else if (state.view === 'stats') await renderStats();
      else if (state.view === 'profile') await renderProfile();
      else if (state.view === 'settings') await renderSettings();
      else if (state.view === 'admin') await renderAdmin();
    } catch (err) {
      root.innerHTML = `<div class="container loading-box"><p>${esc(err.message)}</p><button type="button" id="retryViewBtn" class="btn btn-primary" style="margin-top:10px;">Retry</button></div>`;
      const retry = document.getElementById('retryViewBtn');
      if (retry) retry.addEventListener('click', () => renderView());
    }
  }

  function wireGlobalEvents() {
    document.querySelectorAll('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => navigate(btn.getAttribute('data-view')));
    });
    document.getElementById('mobileMenuBtn').addEventListener('click', () => {
      mobileDrawer.classList.toggle('hidden');
    });
    document.getElementById('notifBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleNotifications();
    });
    document.addEventListener('click', () => {
      notifMenu.classList.add('hidden');
      const acc = document.getElementById('accountDropdown');
      if (acc) acc.classList.add('hidden');
    });
    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close')));
    });
    document.querySelectorAll('.modal').forEach((modal) => {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.classList.add('hidden');
      });
    });

    document.querySelectorAll('[data-auth-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.authMode = btn.getAttribute('data-auth-mode');
        document.querySelectorAll('[data-auth-mode]').forEach((b) => b.classList.toggle('active', b === btn));
        document.getElementById('usernameField').classList.toggle('hidden', state.authMode !== 'register');
        document.getElementById('identifierLabel').textContent = state.authMode === 'register' ? 'Email' : 'Email or Username';
        document.getElementById('authTitle').textContent = state.authMode === 'register' ? 'Create Account' : 'Sign In to AnimeVerse';
      });
    });

    document.getElementById('authForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.getElementById('authError');
      errEl.classList.add('hidden');
      const fd = new FormData(e.target);
      try {
        const endpoint = state.authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
        const payload =
          state.authMode === 'register'
            ? { username: fd.get('username'), email: fd.get('identifier'), password: fd.get('password') }
            : { identifier: fd.get('identifier'), password: fd.get('password') };
        await api(endpoint, { method: 'POST', body: JSON.stringify(payload) });
        await refreshSession();
        closeModal('authModal');
        renderView();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      }
    });

    document.getElementById('trackerForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const m = state.trackerMedia || {};
      await api('/api/watchlist', {
        method: 'POST',
        body: JSON.stringify({
          mediaId: Number(fd.get('mediaId')),
          mediaType: m.type || 'ANIME',
          title: m.title || 'Untitled',
          coverImage: m.coverImage || '',
          status: fd.get('status'),
          progress: Number(fd.get('progress') || 0),
          totalUnits: m.episodes || m.chapters || null,
          duration: m.duration || 24,
          score: fd.get('score') === '' ? null : Number(fd.get('score')),
          notes: fd.get('notes') || '',
          genres: m.genres || [],
          studios: m.studios || [],
          releaseYear: m.releaseYear || null,
        }),
      });
      await refreshSession();
      closeModal('trackerModal');
      renderView();
    });

    document.getElementById('trackerDeleteBtn').addEventListener('click', async () => {
      const id = document.getElementById('trackerForm').mediaId.value;
      await api(`/api/watchlist/${id}`, { method: 'DELETE' });
      await refreshSession();
      closeModal('trackerModal');
      renderView();
    });
  }

  async function bootstrap() {
    initTheme();
    initPWA();
    wireGlobalEvents();
    await refreshSession();
    await renderView();
  }

  bootstrap();
})();
