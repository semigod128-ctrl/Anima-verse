/** Security escaping, URL validation, formatting, subtitle conversion, and toast utilities. */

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
