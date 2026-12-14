/** Reusable Editorial Media Poster Card & Skeleton Grid Components. */

import { esc, formatMediaFormat, safeUrl } from '../utils.js';

export function renderMediaCardHtml(media, trackedEntry) {
  const cover = safeUrl(media.coverImage);
  const score = media.averageScore ? (media.averageScore / 10).toFixed(1) : null;
  const isManga = media.type === 'MANGA';
  const unitLabel = isManga
    ? media.chapters
      ? `${media.chapters} ch`
      : formatMediaFormat(media.format)
    : media.episodes
      ? `${media.episodes} eps`
      : formatMediaFormat(media.format);
  const trackText = trackedEntry
    ? `${isManga ? 'Ch.' : 'Ep.'} ${trackedEntry.progress}`
    : '+ Track';

  return `
    <article class="media-card">
      <div class="media-poster-wrap">
        <button type="button" class="media-poster-btn" data-open-detail="${esc(media.id)}" aria-label="View ${esc(media.title)}">
          ${
            cover
              ? `<img src="${esc(cover)}" alt="${esc(media.title)}" loading="lazy" referrerpolicy="no-referrer" class="media-poster-img" />`
              : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;padding:12px;text-align:center;font-size:12px;color:var(--text-muted);">${esc(media.title)}</div>`
          }
          <div class="media-poster-overlay mono">
            <span>${esc(unitLabel)}</span>
            ${score ? `<span style="color:#fbbf24;font-weight:600;">&#9733; ${esc(score)}</span>` : ''}
          </div>
        </button>
        <div class="media-hover-actions">
          ${
            isManga
              ? `<button type="button" class="card-action-btn primary" data-read-manga="${esc(media.id)}">Read</button>`
              : `<button type="button" class="card-action-btn primary" data-watch-media="${esc(media.id)}">Watch</button>`
          }
          <button type="button" class="card-action-btn" data-quick-track="${esc(media.id)}">${esc(trackText)}</button>
        </div>
      </div>
      <button type="button" class="media-title-btn" data-open-detail="${esc(media.id)}">${esc(media.title)}</button>
      <div class="media-meta-text">
        ${esc(media.releaseYear || 'TBA')} &middot; ${esc(formatMediaFormat(media.format))}${media.genres && media.genres[0] ? ` &middot; ${esc(media.genres[0])}` : ''}
      </div>
    </article>
  `;
}

export function renderSkeletonGridHtml(count = 12) {
  return `<div class="skeleton-grid">${Array.from({ length: count })
    .map(() => '<div class="skeleton-box"></div>')
    .join('')}</div>`;
}
