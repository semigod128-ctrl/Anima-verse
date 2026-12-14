/** Daily Feed Page — 7-Day Episode Airing Calendar & Fresh Anime/Manga Updates. */

import { apiFetch } from '../api.js';
import { renderMediaCardHtml, renderSkeletonGridHtml } from '../components/mediaCard.js';
import { registerMediaItems, state } from '../state.js';
import {
  buildDayOptions,
  esc,
  formatLocalClock,
  formatRelativeAirTime,
  safeUrl,
  toLocalDayKey,
} from '../utils.js';

export async function renderDailyFeedPage(container) {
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
