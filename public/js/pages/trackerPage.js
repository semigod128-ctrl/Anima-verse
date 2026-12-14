/** My List (Anime & Manga Tracker) Page. */

import { entryToMediaSummary, state, syncProgress } from '../state.js';
import { esc, formatListStatus, safeUrl } from '../utils.js';

export function renderTrackerPage(container, { rerender }) {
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
      renderTrackerPage(container, { rerender });
    });
  });

  container.querySelectorAll('[data-list-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.listStatusFilter = btn.getAttribute('data-list-status') || 'all';
      renderTrackerPage(container, { rerender });
    });
  });

  container.querySelectorAll('[data-tracker-plus]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-tracker-plus'));
      const entry = state.trackedMap.get(id);
      if (!entry) return;
      await syncProgress(entryToMediaSummary(entry), entry.progress + 1, rerender);
    });
  });
}
