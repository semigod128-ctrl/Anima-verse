/** Tracking Statistics Dashboard Page. */

import { state } from '../state.js';
import { esc } from '../utils.js';

export function renderStatsPage(container) {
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
