(() => {
  'use strict';

  const state = {
    view: 'home',
    user: null,
    watchlist: [],
    meta: null,
    authMode: 'login',
    selectedMedia: null,
    browseFilters: { search: '', type: 'ANIME', genre: '', sort: 'TRENDING_DESC', page: 1 },
    dailyDayKey: toLocalDayKey(Math.floor(Date.now() / 1000)),
  };

  const root = document.getElementById('appRoot');
  const authArea = document.getElementById('authArea');
  const themeToggle = document.getElementById('themeToggle');

  function escapeHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeImg(url) {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) return url;
    return '';
  }

  function toLocalDayKey(unixSec) {
    const d = new Date(unixSec * 1000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function initTheme() {
    const saved = localStorage.getItem('animeverse-py-theme') || 'dark';
    document.documentElement.dataset.theme = saved;
    themeToggle.textContent = saved === 'dark' ? 'Light' : 'Dark';
    themeToggle.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      localStorage.setItem('animeverse-py-theme', next);
      themeToggle.textContent = next === 'dark' ? 'Light' : 'Dark';
    });
  }

  function renderAuthArea() {
    if (!state.user) {
      authArea.innerHTML = `<button type="button" id="openAuthBtn" class="btn btn-primary">Sign In</button>`;
      document.getElementById('openAuthBtn').addEventListener('click', () => openModal('authModal'));
      return;
    }
    authArea.innerHTML = `
      <span class="mono" style="font-size:0.82rem;margin-right:6px;">${escapeHtml(state.user.username)}</span>
      <button type="button" id="logoutBtn" class="btn btn-outline">Sign Out</button>
    `;
    document.getElementById('logoutBtn').addEventListener('click', async () => {
      await api('/api/auth/logout', { method: 'POST' });
      state.user = null;
      state.watchlist = [];
      renderAuthArea();
      renderView();
    });
  }

  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
  }

  function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
  }

  function renderMediaCard(item) {
    const score = item.averageScore ? `${(item.averageScore / 10).toFixed(1)} ★` : '—';
    const img = safeImg(item.coverImage);
    return `
      <article class="media-card">
        <div class="media-poster" data-open-media="${item.id}">
          ${img ? `<img src="${escapeHtml(img)}" alt="${escapeHtml(item.title)}" loading="lazy" />` : ''}
          <span class="score-tag">${score}</span>
        </div>
        <div class="media-body">
          <div class="media-title" data-open-media="${item.id}">${escapeHtml(item.title)}</div>
          <div class="media-meta">${escapeHtml(item.releaseYear || 'TBA')} · ${escapeHtml(item.format || item.type)}</div>
          <button type="button" class="btn btn-outline" style="margin-top:auto;" data-track-id="${item.id}">+ Track</button>
        </div>
      </article>
    `;
  }

  const mediaCache = new Map();
  function rememberMedia(items) {
    for (const m of items || []) {
      if (m && m.id) mediaCache.set(Number(m.id), m);
    }
  }

  function bindMediaActions(container) {
    container.querySelectorAll('[data-open-media]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = Number(el.getAttribute('data-open-media'));
        if (id) openDetail(id);
      });
    });
    container.querySelectorAll('[data-track-id]').forEach((el) => {
      el.addEventListener('click', () => {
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
    const existing = state.watchlist.find((w) => Number(w.mediaId) === Number(media.id));
    state.selectedMedia = media;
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

  async function renderHome() {
    root.innerHTML = `<div class="container loading-box">Loading live AniList catalog...</div>`;
    const [home, daily] = await Promise.all([
      api('/api/anilist/home'),
      api('/api/anilist/daily-feed').catch(() => ({ schedule: [] })),
    ]);
    const allSections = [
      ['Trending Anime', home.trendingAnime],
      ['Currently Airing', home.airingAnime],
      ['Popular Anime', home.popularAnime],
      ['Top Rated Anime', home.topRatedAnime],
      ['Popular Manga', home.popularManga],
      ['Recommended Titles', home.recommendedAnime],
    ];
    allSections.forEach(([, list]) => rememberMedia(list));
    (daily.schedule || []).forEach((s) => rememberMedia([s.media]));

    const hero = (home.trendingAnime || [])[0];
    const heroBg = safeImg(hero?.bannerImage || hero?.coverImage || '');
    const todayItems = (daily.schedule || []).slice(0, 6);

    root.innerHTML = `
      <section class="hero">
        <div class="hero-bg" style="background-image:url('${escapeHtml(heroBg)}')"></div>
        <div class="hero-overlay"></div>
        <div class="container hero-content">
          <div class="eyebrow">Live AniList Catalog · Python Backend</div>
          <h1>${escapeHtml(hero ? hero.title : 'Discover Anime & Manga')}</h1>
          <p>${escapeHtml(hero ? hero.description : 'Track watchlists, follow daily episode schedules, and explore stats.')}</p>
          <form id="heroSearchForm" class="search-bar">
            <input type="search" id="heroSearchInput" placeholder="Search anime or manga (e.g. Frieren, One Piece)..." />
            <button type="submit" class="btn btn-primary">Search</button>
          </form>
        </div>
      </section>

      <div class="container">
        ${
          todayItems.length
            ? `
          <section class="section">
            <div class="section-head">
              <div>
                <div class="eyebrow">Updated Daily</div>
                <h2>Today's Daily Feed</h2>
              </div>
              <button type="button" class="btn btn-outline" id="gotoDailyBtn">Full 7-Day Feed →</button>
            </div>
            <div class="daily-grid">
              ${todayItems
                .map((item) => {
                  const clock = new Date(item.airingAt * 1000).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  return `
                    <div class="daily-card">
                      <img src="${escapeHtml(safeImg(item.media.coverImage))}" alt="${escapeHtml(item.media.title)}" data-open-media="${item.media.id}" />
                      <div class="daily-info">
                        <div>
                          <div style="display:flex;justify-content:space-between;">
                            <span class="mono ep-label">EP ${item.episode}</span>
                            <span class="mono muted">${escapeHtml(clock)}</span>
                          </div>
                          <div class="media-title" data-open-media="${item.media.id}">${escapeHtml(item.media.title)}</div>
                        </div>
                        <button type="button" class="btn btn-outline" data-track-id="${item.media.id}">+ Track</button>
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

        ${allSections
          .map(
            ([title, items]) => `
          <section class="section">
            <div class="section-head">
              <h2>${escapeHtml(title)}</h2>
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

    document.getElementById('heroSearchForm').addEventListener('submit', (e) => {
      e.preventDefault();
      state.browseFilters.search = document.getElementById('heroSearchInput').value.trim();
      state.browseFilters.page = 1;
      navigate('browse');
    });
    const gotoDaily = document.getElementById('gotoDailyBtn');
    if (gotoDaily) gotoDaily.addEventListener('click', () => navigate('daily'));
    bindMediaActions(root);
  }

  async function renderDaily() {
    root.innerHTML = `<div class="container loading-box">Loading Daily Updated Feed...</div>`;
    const feed = await api('/api/anilist/daily-feed');
    (feed.schedule || []).forEach((s) => rememberMedia([s.media]));
    rememberMedia(feed.recentAnimeUpdates);
    rememberMedia(feed.recentMangaUpdates);

    const now = new Date();
    const days = [];
    for (let i = -1; i <= 5; i += 1) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const key = toLocalDayKey(Math.floor(d.getTime() / 1000));
      const label = i === -1 ? 'Yesterday' : i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString(undefined, { weekday: 'short' });
      const count = (feed.schedule || []).filter((s) => toLocalDayKey(s.airingAt) === key).length;
      days.push({ key, label, sub: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), count });
    }

    const activeItems = (feed.schedule || []).filter((s) => toLocalDayKey(s.airingAt) === state.dailyDayKey);

    root.innerHTML = `
      <div class="container" style="padding-top:28px;">
        <div class="section-head">
          <div>
            <div class="eyebrow">Updated Daily</div>
            <h2>Daily Updated Feed</h2>
            <p class="muted">Live episode airing schedule and recently updated anime &amp; manga.</p>
          </div>
          <button type="button" id="refreshDailyBtn" class="btn btn-outline">Refresh</button>
        </div>

        <div class="day-strip">
          ${days
            .map(
              (d) => `
            <button type="button" class="day-btn ${d.key === state.dailyDayKey ? 'active' : ''}" data-day-key="${d.key}">
              <div style="display:flex;justify-content:space-between;font-weight:700;">
                <span>${escapeHtml(d.label)}</span>
                <span class="mono" style="font-size:0.76rem;">${d.count} ep</span>
              </div>
              <div class="muted" style="font-size:0.78rem;">${escapeHtml(d.sub)}</div>
            </button>
          `,
            )
            .join('')}
        </div>

        <div class="daily-grid">
          ${
            activeItems.length
              ? activeItems
                  .map((item) => {
                    const clock = new Date(item.airingAt * 1000).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                    const aired = item.airingAt * 1000 <= Date.now();
                    return `
                      <div class="daily-card">
                        <img src="${escapeHtml(safeImg(item.media.coverImage))}" alt="${escapeHtml(item.media.title)}" data-open-media="${item.media.id}" />
                        <div class="daily-info">
                          <div>
                            <div style="display:flex;justify-content:space-between;">
                              <span class="mono ep-label">EP ${item.episode}</span>
                              <span class="mono muted">${escapeHtml(clock)}</span>
                            </div>
                            <div class="media-title" data-open-media="${item.media.id}">${escapeHtml(item.media.title)}</div>
                            <div class="muted" style="font-size:0.78rem;">${aired ? 'Aired' : 'Airing soon'}</div>
                          </div>
                          <button type="button" class="btn btn-outline" data-track-id="${item.media.id}">+ Track</button>
                        </div>
                      </div>
                    `;
                  })
                  .join('')
              : `<div class="panel-card">No episodes scheduled for this day.</div>`
          }
        </div>

        <section class="section">
          <div class="section-head"><h2>Daily Manga Updates</h2></div>
          <div class="media-grid">
            ${(feed.recentMangaUpdates || []).slice(0, 6).map(renderMediaCard).join('')}
          </div>
        </section>
      </div>
    `;

    root.querySelectorAll('[data-day-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.dailyDayKey = btn.getAttribute('data-day-key');
        renderDaily();
      });
    });
    document.getElementById('refreshDailyBtn').addEventListener('click', () => renderDaily());
    bindMediaActions(root);
  }

  async function renderBrowse() {
    if (!state.meta) state.meta = await api('/api/anilist/meta');
    const qs = new URLSearchParams();
    Object.entries(state.browseFilters).forEach(([k, v]) => {
      if (v) qs.set(k, String(v));
    });
    root.innerHTML = `<div class="container loading-box">Searching AniList...</div>`;
    const res = await api(`/api/anilist/search?${qs.toString()}`);
    rememberMedia(res.items);

    root.innerHTML = `
      <div class="container" style="padding-top:28px;">
        <h2>Browse Catalog</h2>
        <form id="browseForm" class="filter-bar">
          <input type="search" name="search" value="${escapeHtml(state.browseFilters.search)}" placeholder="Title keyword..." />
          <select name="type">
            <option value="ANIME" ${state.browseFilters.type === 'ANIME' ? 'selected' : ''}>Anime</option>
            <option value="MANGA" ${state.browseFilters.type === 'MANGA' ? 'selected' : ''}>Manga</option>
          </select>
          <select name="genre">
            <option value="">All Genres</option>
            ${(state.meta.genres || [])
              .map((g) => `<option value="${escapeHtml(g)}" ${state.browseFilters.genre === g ? 'selected' : ''}>${escapeHtml(g)}</option>`)
              .join('')}
          </select>
          <select name="sort">
            ${(state.meta.sorts || [])
              .map((s) => `<option value="${escapeHtml(s.value)}" ${state.browseFilters.sort === s.value ? 'selected' : ''}>${escapeHtml(s.label)}</option>`)
              .join('')}
          </select>
          <button type="submit" class="btn btn-primary">Apply Filters</button>
        </form>
        <div class="media-grid">
          ${(res.items || []).map(renderMediaCard).join('')}
        </div>
      </div>
    `;

    document.getElementById('browseForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      state.browseFilters = {
        search: String(fd.get('search') || '').trim(),
        type: String(fd.get('type') || 'ANIME'),
        genre: String(fd.get('genre') || ''),
        sort: String(fd.get('sort') || 'TRENDING_DESC'),
        page: 1,
      };
      renderBrowse();
    });
    bindMediaActions(root);
  }

  async function openDetail(mediaId) {
    root.innerHTML = `<div class="container loading-box">Loading title details...</div>`;
    const item = await api(`/api/anilist/media/${mediaId}`);
    rememberMedia([item]);
    root.innerHTML = `
      <div class="container" style="padding-top:28px;">
        <button type="button" class="btn btn-outline" id="backHomeBtn">← Back</button>
        <div class="detail-layout">
          <div>
            <img src="${escapeHtml(safeImg(item.coverImage))}" alt="${escapeHtml(item.title)}" style="width:100%;border-radius:12px;" />
            <button type="button" class="btn btn-primary full-width" style="margin-top:12px;" data-track-id="${item.id}">+ Add / Edit Watchlist</button>
          </div>
          <div>
            <div class="eyebrow">${escapeHtml(item.type)} · ${escapeHtml(item.status || '')}</div>
            <h1 style="margin:4px 0 8px;">${escapeHtml(item.title)}</h1>
            <p class="muted mono">Score: ${item.averageScore ? (item.averageScore / 10).toFixed(1) : '—'} · Episodes: ${item.episodes ?? '—'} · Year: ${item.releaseYear ?? 'TBA'}</p>
            <p class="muted">Genres: ${escapeHtml((item.genres || []).join(', '))}</p>
            <div style="margin-top:18px;">
              ${(item.synopsisParagraphs || [item.description]).map((p) => `<p>${escapeHtml(p)}</p>`).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
    document.getElementById('backHomeBtn').addEventListener('click', () => navigate('home'));
    bindMediaActions(root);
  }

  async function renderList() {
    if (!state.user) {
      root.innerHTML = `<div class="container loading-box">Sign in to manage your personal watchlist.</div>`;
      return;
    }
    const data = await api('/api/watchlist');
    state.watchlist = data.items || [];
    root.innerHTML = `
      <div class="container" style="padding-top:28px;">
        <h2>My Watchlist (${state.watchlist.length})</h2>
        <div class="daily-grid" style="margin-top:16px;">
          ${
            state.watchlist.length
              ? state.watchlist
                  .map(
                    (e) => `
              <div class="daily-card">
                <img src="${escapeHtml(safeImg(e.coverImage))}" alt="${escapeHtml(e.title)}" data-open-media="${e.mediaId}" />
                <div class="daily-info">
                  <div>
                    <div class="mono ep-label">${escapeHtml(e.status)}</div>
                    <div class="media-title" data-open-media="${e.mediaId}">${escapeHtml(e.title)}</div>
                    <div class="muted mono">Progress: ${e.progress}${e.totalUnits ? '/' + e.totalUnits : ''} · Score: ${e.score ?? '—'}</div>
                  </div>
                  <button type="button" class="btn btn-outline" data-edit-wl="${e.mediaId}">Edit</button>
                </div>
              </div>
            `,
                  )
                  .join('')
              : `<div class="panel-card">Your list is empty. Browse titles and click + Track!</div>`
          }
        </div>
      </div>
    `;
    root.querySelectorAll('[data-edit-wl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mid = Number(btn.getAttribute('data-edit-wl'));
        const entry = state.watchlist.find((w) => Number(w.mediaId) === mid);
        if (entry) openTrackerModal({ id: entry.mediaId, title: entry.title, type: entry.mediaType, coverImage: entry.coverImage, genres: entry.genres, studios: entry.studios });
      });
    });
    bindMediaActions(root);
  }

  async function renderSocial() {
    const data = await api('/api/posts');
    const posts = data.items || [];
    root.innerHTML = `
      <div class="container" style="padding-top:28px;max-width:780px;">
        <h2>Community Feed</h2>
        <form id="postForm" class="panel-card form-stack" style="margin:16px 0;">
          <textarea name="content" rows="3" required placeholder="Share an update, review, or recommendation..."></textarea>
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <label style="font-size:0.84rem;"><input type="checkbox" name="hasSpoiler" /> Contains spoilers</label>
            <button type="submit" class="btn btn-primary">Post</button>
          </div>
        </form>
        <div class="form-stack">
          ${posts
            .map(
              (p) => `
            <article class="panel-card">
              <div style="display:flex;justify-content:space-between;margin-bottom:6px;">
                <strong>${escapeHtml(p.username)}</strong>
                <span class="muted mono">${new Date(p.createdAt * 1000).toLocaleDateString()}</span>
              </div>
              <p style="margin:6px 0;">${p.hasSpoiler ? '<em class="muted">[Spoiler] </em>' : ''}${escapeHtml(p.content)}</p>
              <button type="button" class="btn btn-outline" data-like-post="${p.id}">♥ ${p.likes}</button>
            </article>
          `,
            )
            .join('')}
        </div>
      </div>
    `;
    document.getElementById('postForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!state.user) return openModal('authModal');
      const fd = new FormData(e.target);
      await api('/api/posts', {
        method: 'POST',
        body: JSON.stringify({ content: fd.get('content'), hasSpoiler: Boolean(fd.get('hasSpoiler')) }),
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
  }

  async function renderStats() {
    if (!state.user) {
      root.innerHTML = `<div class="container loading-box">Sign in to view your anime statistics dashboard.</div>`;
      return;
    }
    const stats = await api('/api/stats');
    const maxGenre = Math.max(1, ...(stats.topGenres || []).map((g) => g.count));
    root.innerHTML = `
      <div class="container" style="padding-top:28px;">
        <h2>Statistics Dashboard</h2>
        <div class="stats-grid" style="margin-top:16px;">
          <div class="stat-card"><div class="muted">Total Tracked</div><div class="stat-value">${stats.totalTitles}</div></div>
          <div class="stat-card"><div class="muted">Episodes Watched</div><div class="stat-value">${stats.totalEpisodes}</div></div>
          <div class="stat-card"><div class="muted">Watch Time</div><div class="stat-value">${stats.totalHours}h</div></div>
          <div class="stat-card"><div class="muted">Average Rating</div><div class="stat-value">${stats.averageRating}</div></div>
        </div>
        <div class="panel-card">
          <h3 style="margin-top:0;">Favourite Genres</h3>
          ${
            (stats.topGenres || []).length
              ? stats.topGenres
                  .map(
                    (g) => `
              <div class="bar-row">
                <span style="width:120px;">${escapeHtml(g.name)}</span>
                <div class="bar-track"><div class="bar-fill" style="width:${Math.round((g.count / maxGenre) * 100)}%"></div></div>
                <span class="mono">${g.count}</span>
              </div>
            `,
                  )
                  .join('')
              : `<p class="muted">Track a few titles to unlock genre charts.</p>`
          }
        </div>
      </div>
    `;
  }

  function navigate(view) {
    state.view = view;
    document.querySelectorAll('.nav-link').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-view') === view);
    });
    renderView();
  }

  async function renderView() {
    try {
      if (state.view === 'home') await renderHome();
      else if (state.view === 'daily') await renderDaily();
      else if (state.view === 'browse') await renderBrowse();
      else if (state.view === 'list') await renderList();
      else if (state.view === 'social') await renderSocial();
      else if (state.view === 'stats') await renderStats();
    } catch (err) {
      root.innerHTML = `<div class="container loading-box">${escapeHtml(err.message)}</div>`;
    }
  }

  function wireGlobalEvents() {
    document.querySelectorAll('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => navigate(btn.getAttribute('data-view')));
    });
    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close')));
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
        const res = await api(endpoint, { method: 'POST', body: JSON.stringify(payload) });
        state.user = res.user;
        const wl = await api('/api/watchlist').catch(() => ({ items: [] }));
        state.watchlist = wl.items || [];
        closeModal('authModal');
        renderAuthArea();
        renderView();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      }
    });

    document.getElementById('trackerForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const m = state.selectedMedia || {};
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
        }),
      });
      const wl = await api('/api/watchlist');
      state.watchlist = wl.items || [];
      closeModal('trackerModal');
      if (state.view === 'list' || state.view === 'stats') renderView();
    });

    document.getElementById('trackerDeleteBtn').addEventListener('click', async () => {
      const id = document.getElementById('trackerForm').mediaId.value;
      await api(`/api/watchlist/${id}`, { method: 'DELETE' });
      const wl = await api('/api/watchlist');
      state.watchlist = wl.items || [];
      closeModal('trackerModal');
      if (state.view === 'list' || state.view === 'stats') renderView();
    });
  }

  async function bootstrap() {
    initTheme();
    wireGlobalEvents();
    try {
      const me = await api('/api/auth/me');
      state.user = me.user || null;
      if (state.user) {
        const wl = await api('/api/watchlist').catch(() => ({ items: [] }));
        state.watchlist = wl.items || [];
      }
    } catch {
      state.user = null;
    }
    renderAuthArea();
    await renderView();
  }

  bootstrap();
})();
