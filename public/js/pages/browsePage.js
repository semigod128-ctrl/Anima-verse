/** Browse Catalog Page — Filterable AniList Anime & Manga Explorer. */

import { apiFetch } from '../api.js';
import { renderMediaCardHtml, renderSkeletonGridHtml } from '../components/mediaCard.js';
import { registerMediaItems, state } from '../state.js';
import { esc, formatStatusLabel } from '../utils.js';

export async function renderBrowsePage(container) {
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

      <form id="browse-filter-form" class="browse-filter-form">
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
      void renderBrowsePage(container);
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
    void renderBrowsePage(container);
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
      void renderBrowsePage(container);
    });
    area.querySelector('#browse-next')?.addEventListener('click', () => {
      state.browseParams.page += 1;
      void renderBrowsePage(container);
    });
  } catch (err) {
    if (area) {
      area.innerHTML = `<div class="state-card"><p class="section-sub">${esc(err instanceof Error ? err.message : 'Search failed.')}</p></div>`;
    }
  }
}
