/** Discover (Home) Page — Spotlight Hero, Instant Live Search, Daily Strip & Curated Shelves. */

import { apiFetch } from '../api.js';
import { renderMediaCardHtml, renderSkeletonGridHtml } from '../components/mediaCard.js';
import { registerMediaItems, state } from '../state.js';
import {
  esc,
  formatMediaFormat,
  formatRelativeAirTime,
  formatStatusLabel,
  safeUrl,
} from '../utils.js';

export async function renderHomePage(container, { navigate }) {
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
      container
        .querySelector('#home-retry-btn')
        ?.addEventListener('click', () => void renderHomePage(container, { navigate }));
    }
  }
}
