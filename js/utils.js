/** Shared security, formatting, API, and UI helper utilities (Pure ES Module JS). */

let inMemoryAuthToken = null;

export function setAuthToken(token) {
  inMemoryAuthToken = typeof token === 'string' && token.trim() ? token.trim() : null;
}

export function getAuthToken() {
  return inMemoryAuthToken;
}

export function esc(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeUrl(raw, allowRelative = false) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (allowRelative && trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  return '';
}

export async function apiFetch(url, options = {}) {
  const headers = {
    Accept: 'application/json',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };
  if (inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }
  const response = await fetch(url, { ...options, headers });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const msg = (data && data.error) || `Request failed (${response.status})`;
    throw new Error(msg);
  }
  return data;
}

export function showToast(message) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast-item';
  el.textContent = String(message || '');
  root.appendChild(el);
  window.setTimeout(() => {
    el.remove();
  }, 3200);
}

export function formatMediaFormat(format) {
  const map = {
    TV: 'TV',
    TV_SHORT: 'TV Short',
    MOVIE: 'Movie',
    SPECIAL: 'Special',
    OVA: 'OVA',
    ONA: 'ONA',
    MANGA: 'Manga',
    NOVEL: 'Light Novel',
    ONE_SHOT: 'One-shot',
  };
  return map[format] || format || 'Series';
}

export function formatStatusLabel(status) {
  const map = {
    RELEASING: 'Ongoing',
    FINISHED: 'Completed',
    NOT_YET_RELEASED: 'Upcoming',
    HIATUS: 'Hiatus',
    CANCELLED: 'Cancelled',
  };
  return map[status] || status || 'Unknown';
}

export function formatListStatus(status, mediaType) {
  const isManga = mediaType === 'MANGA';
  const map = {
    watching: isManga ? 'Reading' : 'Watching',
    completed: 'Completed',
    planning: isManga ? 'Plan to Read' : 'Plan to Watch',
    on_hold: 'On Hold',
    dropped: 'Dropped',
    rewatching: isManga ? 'Rereading' : 'Rewatching',
  };
  return map[status] || status || 'Tracked';
}

export function toLocalDayKey(unixSec) {
  const d = new Date(unixSec * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function buildDayOptions() {
  const now = new Date();
  const days = [];
  for (let offset = -1; offset <= 5; offset += 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const label =
      offset === -1
        ? 'Yesterday'
        : offset === 0
          ? 'Today'
          : offset === 1
            ? 'Tomorrow'
            : d.toLocaleDateString(undefined, { weekday: 'short' });
    const sublabel = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    days.push({ key, label, sublabel });
  }
  return days;
}

export function formatRelativeAirTime(airingAt, nowSec) {
  const diff = airingAt - nowSec;
  const abs = Math.abs(diff);
  const days = Math.floor(abs / 86400);
  const hours = Math.floor((abs % 86400) / 3600);
  const mins = Math.floor((abs % 3600) / 60);

  if (diff <= 0) {
    if (days > 0) return { text: `Aired ${days}d ${hours}h ago`, aired: true };
    if (hours > 0) return { text: `Aired ${hours}h ${mins}m ago`, aired: true };
    return { text: mins <= 1 ? 'Just aired' : `Aired ${mins}m ago`, aired: true };
  }
  if (days > 0) return { text: `Airs in ${days}d ${hours}h`, aired: false };
  if (hours > 0) return { text: `Airs in ${hours}h ${mins}m`, aired: false };
  return { text: mins <= 1 ? 'Airing now' : `Airs in ${mins}m`, aired: false };
}

export function formatLocalClock(airingAt) {
  return new Date(airingAt * 1000).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function convertSrtToVtt(srtText) {
  const cleaned = String(srtText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/^\uFEFF/, '');
  const converted = cleaned.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return `WEBVTT\n\n${converted}`;
}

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
