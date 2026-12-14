/** Dedicated Free Manga & Manhwa Section Page. */

import { apiFetch } from '../api.js';
import { renderMediaCardHtml, renderSkeletonGridHtml } from '../components/mediaCard.js';
import {
  entryToMediaSummary,
  registerMediaItems,
  state,
  syncProgress,
} from '../state.js';
import {
  esc,
  formatMediaFormat,
  formatStatusLabel,
  safeUrl,
} from '../utils.js';

const SHELVES = [
  { id: 'ALL', label: 'All Shelves' },
  { id: 'TRENDING', label: 'Trending' },
  { id: 'ONGOING', label: 'Ongoing' },
  { id: 'MANHWA', label: 'Manhwa' },
  { id: 'TOP_RATED', label: 'Top Rated' },
  { id: 'COMPLETED', label: 'Completed' },
];

const GENRES = [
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

export async function renderMangaPage(container, { navigate, rerender }) {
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
        await syncProgress(entryToMediaSummary(entry), entry.progress + 1, rerender);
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
