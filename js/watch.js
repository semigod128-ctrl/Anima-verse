/** Free Anime Watch Hub & Watch Room (Sub, English Dub, Hindi Dub) — Pure Vanilla JS. */

import {
  apiFetch,
  convertSrtToVtt,
  esc,
  formatMediaFormat,
  safeUrl,
  showToast,
} from './utils.js';

export const AUDIO_TRACKS = [
  { id: 'sub', label: 'Sub (JP)', short: 'Sub', desc: 'Original Japanese audio with subtitles' },
  { id: 'dub-en', label: 'English Dub', short: 'Eng Dub', desc: 'English dubbed streams & trailers' },
  { id: 'dub-hi', label: 'Hindi Dub', short: 'Hindi Dub', desc: 'Hindi dubbed streams & Muse India Hindi' },
];

export function getAudioLabel(track) {
  const found = AUDIO_TRACKS.find((t) => t.id === track);
  return found ? found.short : 'Sub';
}

function buildTailoredFreeLinks(title, episode, audioTrack) {
  const epPart = episode ? ` episode ${episode}` : '';
  const enc = (q) => encodeURIComponent(q);
  if (audioTrack === 'dub-hi') {
    return [
      {
        site: 'Muse India (Official Hindi)',
        note: 'Free licensed Hindi dubbed anime on YouTube',
        url: `https://www.youtube.com/results?search_query=${enc(`${title}${epPart} hindi dub muse india`)}`,
      },
      {
        site: 'YouTube Hindi Dub Search',
        note: 'Free official Hindi dub episodes & clips',
        url: `https://www.youtube.com/results?search_query=${enc(`${title}${epPart} official hindi dub`)}`,
      },
      {
        site: 'Ani-One Asia (Free)',
        note: 'Official free YouTube anime catalog',
        url: `https://www.youtube.com/results?search_query=${enc(`${title}${epPart} ani-one`)}`,
      },
    ];
  }
  if (audioTrack === 'dub-en') {
    return [
      {
        site: 'YouTube English Dub',
        note: 'Official English dub trailers, previews & free episodes',
        url: `https://www.youtube.com/results?search_query=${enc(`${title}${epPart} official english dub`)}`,
      },
      {
        site: 'Tubi TV (Free English Dub)',
        note: 'Free ad-supported anime streaming',
        url: `https://tubitv.com/search/${enc(title)}`,
      },
      {
        site: 'RetroCrush / Pluto TV',
        note: 'Free legal streaming catalog',
        url: `https://www.youtube.com/results?search_query=${enc(`${title} english dub trailer`)}`,
      },
    ];
  }
  return [
    {
      site: 'Muse Asia (Official Free Sub)',
      note: 'Free licensed Japanese Sub episodes on YouTube',
      url: `https://www.youtube.com/results?search_query=${enc(`${title}${epPart} muse asia english sub`)}`,
    },
    {
      site: 'Ani-One Asia (Official Free Sub)',
      note: 'Free simulcast & catalog episodes on YouTube',
      url: `https://www.youtube.com/results?search_query=${enc(`${title}${epPart} ani-one english sub`)}`,
    },
    {
      site: 'YouTube Official Sub',
      note: 'Search official English subbed episodes & PVs',
      url: `https://www.youtube.com/results?search_query=${enc(`${title}${epPart} english sub official`)}`,
    },
  ];
}

function renderWatchCardHtml(item, tracked, audioTrack) {
  const thumb = safeUrl(
    (item.trailer && item.trailer.thumbnail) || item.bannerImage || item.coverImage,
  );
  const nextEp = tracked ? tracked.progress + 1 : 1;
  const targetEp =
    item.episodes && nextEp > item.episodes ? item.episodes : Math.max(1, nextEp);
  const badgeText = item.hasFreeStream
    ? 'Free Stream'
    : item.trailer
      ? 'Free Trailer'
      : 'Free Player';
  const audioShort = getAudioLabel(audioTrack);
  const freeSites = (item.streamingLinks || []).filter((l) => l.isFree).map((l) => l.site);
  const score = item.averageScore ? (item.averageScore / 10).toFixed(1) : null;

  return `
    <article class="watch-card">
      <button type="button" class="watch-thumb-btn" data-watch-media="${esc(item.id)}" data-watch-ep="${esc(targetEp)}" aria-label="Watch ${esc(item.title)}">
        ${
          thumb
            ? `<img src="${esc(thumb)}" alt="${esc(item.title)}" loading="lazy" referrerpolicy="no-referrer" />`
            : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:13px;padding:12px;">${esc(item.title)}</div>`
        }
        <div class="watch-thumb-scrim"></div>
        <span class="watch-thumb-top mono">${esc(badgeText)}</span>
        <div class="watch-thumb-bottom mono">
          <span>${
            item.nextAiringEpisode
              ? `Ep ${esc(item.nextAiringEpisode.episode)} soon`
              : item.episodes
                ? `${esc(item.episodes)} eps`
                : esc(formatMediaFormat(item.format))
          }</span>
          ${score ? `<span style="color:#fbbf24;font-weight:600;">&#9733; ${esc(score)}</span>` : ''}
        </div>
      </button>
      <div class="watch-card-body">
        <div>
          <button type="button" class="media-title-btn" data-watch-media="${esc(item.id)}" data-watch-ep="${esc(targetEp)}">${esc(item.title)}</button>
          <div class="media-meta-text" style="margin-top:4px;">
            ${esc(item.releaseYear || 'TBA')} &middot; ${esc(formatMediaFormat(item.format))}${
              freeSites.length
                ? ` &middot; Free on ${esc(freeSites.slice(0, 2).join(', '))}`
                : ' &middot; Free Watch Room'
            }
          </div>
        </div>
        <div class="watch-card-actions">
          <button type="button" class="btn btn-primary btn-sm" style="flex:1;" data-watch-media="${esc(item.id)}" data-watch-ep="${esc(targetEp)}">
            ${tracked && tracked.progress > 0 ? `Ep ${esc(targetEp)} &middot; ${esc(audioShort)}` : `Watch ${esc(audioShort)}`}
          </button>
          <button type="button" class="btn btn-secondary btn-sm" data-open-detail="${esc(item.id)}">Info</button>
        </div>
      </div>
    </article>
  `;
}

export function createWatchController(ctx) {
  let hubCache = null;
  let platformFilter = 'FREE_ONLY';

  // Active Watch Room state & object URL registry for strict cleanup
  let roomState = null;
  const activeObjectUrls = {
    videos: { sub: null, 'dub-en': null, 'dub-hi': null },
    subtitle: null,
  };

  function cleanupRoomResources() {
    for (const key of ['sub', 'dub-en', 'dub-hi']) {
      if (activeObjectUrls.videos[key]) {
        try {
          URL.revokeObjectURL(activeObjectUrls.videos[key]);
        } catch {
          // ignore
        }
        activeObjectUrls.videos[key] = null;
      }
    }
    if (activeObjectUrls.subtitle) {
      try {
        URL.revokeObjectURL(activeObjectUrls.subtitle);
      } catch {
        // ignore
      }
      activeObjectUrls.subtitle = null;
    }
    roomState = null;
  }

  async function renderWatchHub(container) {
    const draw = () => {
      const audioTrack = ctx.getAudioTrack();
      const activeAudioObj = AUDIO_TRACKS.find((t) => t.id === audioTrack) || AUDIO_TRACKS[0];

      if (!hubCache) {
        container.innerHTML = `
          <div class="container page-section">
            <h1 class="section-title">Free Anime Streaming Hub</h1>
            <p class="section-sub">Loading live anime streams, trailers, and Sub / English Dub / Hindi Dub options...</p>
            <div style="margin-top:24px;" class="watch-grid">
              ${Array.from({ length: 8 })
                .map(() => '<div class="skeleton-box" style="aspect-ratio:16/9;"></div>')
                .join('')}
            </div>
          </div>
        `;
        return;
      }

      const filterItems = (list) => {
        if (platformFilter === 'ALL') return list;
        if (platformFilter === 'FREE_ONLY') {
          const freeMatches = list.filter((i) => i.hasFreeStream || i.trailer);
          return freeMatches.length > 0 ? freeMatches : list;
        }
        return list.filter((i) =>
          (i.streamingLinks || []).some(
            (l) => l.site.toLowerCase() === platformFilter.toLowerCase(),
          ),
        );
      };

      const airingNow = filterItems(hubCache.airingNow || []);
      const trendingWatch = filterItems(hubCache.trendingWatch || []);
      const topStreamed = filterItems(hubCache.topStreamed || []);

      const renderWatchShelf = (title, subtitle, items) => {
        if (!items.length) return '';
        return `
          <section class="shelf-section">
            <div class="section-head">
              <div>
                <h2 class="section-title">${esc(title)}</h2>
                <p class="section-sub">${esc(subtitle)}</p>
              </div>
            </div>
            <div class="watch-grid">
              ${items
                .slice(0, 8)
                .map((item) =>
                  renderWatchCardHtml(item, ctx.getTrackedEntry(item.id), audioTrack),
                )
                .join('')}
            </div>
          </section>
        `;
      };

      container.innerHTML = `
        <section class="hero-banner">
          <div class="hero-scrim"></div>
          <div class="container hero-content">
            <div class="hero-meta-line mono">
              <span class="hero-kicker">100% Free Watch Hub</span>
              <span aria-hidden="true">&middot;</span>
              <span>Sub (JP) &middot; English Dub &middot; Hindi Dub</span>
            </div>
            <h1 class="hero-title">Watch Anime Free in Sub, English Dub &amp; Hindi Dub</h1>
            <p class="hero-synopsis">
              Stream official free episodes, YouTube &amp; Muse India Hindi dub links, trailers, or play local episode tracks with instant Sub/Dub audio switching and custom subtitles.
            </p>
            <div class="hero-actions">
              <div class="segmented" style="background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.16);" role="group" aria-label="Preferred audio language">
                ${AUDIO_TRACKS.map(
                  (t) => `
                  <button type="button" class="seg-btn is-accent ${audioTrack === t.id ? 'is-active' : ''}" data-set-audio="${esc(t.id)}" style="${audioTrack === t.id ? '' : 'color:#cbd5e1;'}">
                    ${esc(t.label)}
                  </button>
                `,
                ).join('')}
              </div>
              <button type="button" class="btn btn-hero-glass btn-sm" data-nav="daily">Daily Airing Schedule</button>
            </div>
            <p style="margin:12px 0 0;font-size:12.5px;color:#94a3b8;">
              Active preference: <strong style="color:#fff;">${esc(activeAudioObj.label)}</strong> &mdash; ${esc(activeAudioObj.desc)}
            </p>
          </div>
        </section>

        <div class="container page-section">
          <div class="toolbar-row">
            <div class="segmented" role="group" aria-label="Streaming platform filter">
              <button type="button" class="seg-btn ${platformFilter === 'FREE_ONLY' ? 'is-active' : ''}" data-watch-platform="FREE_ONLY">Free Streams &amp; Trailers</button>
              <button type="button" class="seg-btn ${platformFilter === 'ALL' ? 'is-active' : ''}" data-watch-platform="ALL">All Platforms</button>
              ${(hubCache.platforms || [])
                .slice(0, 6)
                .map(
                  (p) => `
                  <button type="button" class="seg-btn ${platformFilter === p.site ? 'is-active' : ''}" data-watch-platform="${esc(p.site)}">
                    ${esc(p.site)} (${esc(p.count)})
                  </button>
                `,
                )
                .join('')}
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="watch-hub-refresh">Refresh</button>
          </div>

          ${renderWatchShelf('Airing Now — Watch Free', 'Currently releasing seasonal anime with fresh episodes', airingNow)}
          ${renderWatchShelf('Trending Watch List', 'Most watched series across the community today', trendingWatch)}
          ${renderWatchShelf('Most Streamed Classics', 'All-time fan favorites available in Sub, English Dub & Hindi Dub', topStreamed)}
        </div>
      `;

      container.querySelectorAll('[data-set-audio]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ctx.setAudioTrack(btn.getAttribute('data-set-audio'));
          draw();
        });
      });

      container.querySelectorAll('[data-watch-platform]').forEach((btn) => {
        btn.addEventListener('click', () => {
          platformFilter = btn.getAttribute('data-watch-platform') || 'FREE_ONLY';
          draw();
        });
      });

      const refreshBtn = container.querySelector('#watch-hub-refresh');
      if (refreshBtn) {
        refreshBtn.addEventListener('click', async () => {
          hubCache = null;
          draw();
          await fetchHub();
        });
      }
    };

    const fetchHub = async () => {
      try {
        hubCache = await apiFetch('/api/anilist/watch');
        ctx.registerMediaItems([
          ...(hubCache.airingNow || []),
          ...(hubCache.trendingWatch || []),
          ...(hubCache.topStreamed || []),
        ]);
        draw();
      } catch (err) {
        container.innerHTML = `
          <div class="container page-section">
            <div class="state-card">
              <h2 class="section-title">Watch Hub temporarily unavailable</h2>
              <p class="section-sub">${esc(err instanceof Error ? err.message : 'Unable to load watch data.')}</p>
              <button type="button" class="btn btn-primary" style="margin-top:16px;" id="watch-retry">Try Again</button>
            </div>
          </div>
        `;
        const retry = container.querySelector('#watch-retry');
        if (retry) retry.addEventListener('click', () => void fetchHub());
      }
    };

    draw();
    if (!hubCache) {
      await fetchHub();
    }
  }

  async function renderWatchRoom(container, mediaId, initialEpisode) {
    cleanupRoomResources();
    roomState = {
      mediaId,
      media: null,
      episode: Math.max(1, Number(initialEpisode) || 1),
      mode: 'trailer', // 'trailer' | 'cinema'
      ccEnabled: true,
      subtitleLabel: '',
      trackNames: { sub: '', 'dub-en': '', 'dub-hi': '' },
      resumeTimeSec: 0,
    };

    container.innerHTML = `
      <div class="container page-section">
        <p class="section-sub">Loading Free Watch Room...</p>
      </div>
    `;

    try {
      const res = await apiFetch(`/api/anilist/media/${encodeURIComponent(mediaId)}`);
      if (!roomState || roomState.mediaId !== mediaId) return;
      roomState.media = res.media;
      ctx.registerMediaItems([res.media, ...(res.media.recommendations || [])]);
      if (!res.media.trailer) {
        roomState.mode = 'cinema';
      }
      drawWatchRoom(container);
    } catch (err) {
      container.innerHTML = `
        <div class="container page-section">
          <div class="state-card">
            <h2 class="section-title">Unable to open Watch Room</h2>
            <p class="section-sub">${esc(err instanceof Error ? err.message : 'Media not found.')}</p>
            <button type="button" class="btn btn-primary" style="margin-top:16px;" data-nav="watch">Back to Watch Hub</button>
          </div>
        </div>
      `;
    }
  }

  function drawWatchRoom(container) {
    if (!roomState || !roomState.media) return;
    const media = roomState.media;
    const audioTrack = ctx.getAudioTrack();
    const audioShort = getAudioLabel(audioTrack);
    const tracked = ctx.getTrackedEntry(media.id);
    const totalEps = Math.max(media.episodes || 12, roomState.episode, 12);
    const maxRenderedEps = Math.min(totalEps, 100);
    const currentVideoUrl = activeObjectUrls.videos[audioTrack];
    const tailoredLinks = buildTailoredFreeLinks(media.title, roomState.episode, audioTrack);
    const officialLinks = (media.streamingLinks || []).filter((l) => safeUrl(l.url));
    const trailerEmbed = media.trailer ? safeUrl(media.trailer.embedUrl) : '';

    container.innerHTML = `
      <div class="container page-section">
        <div class="toolbar-row">
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" data-nav="watch">&larr; Watch Hub</button>
            <div>
              <h1 class="section-title" style="font-size:1.35rem;">${esc(media.title)}</h1>
              <p class="section-sub mono">
                Episode ${esc(roomState.episode)} &middot; ${esc(audioShort)} &middot; 100% Free Watch Room
              </p>
            </div>
          </div>

          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <div class="segmented" role="group" aria-label="Player mode">
              <button type="button" class="seg-btn ${roomState.mode === 'trailer' ? 'is-active' : ''}" data-wr-mode="trailer">Official Trailer</button>
              <button type="button" class="seg-btn ${roomState.mode === 'cinema' ? 'is-active' : ''}" data-wr-mode="cinema">Free Cinema Player</button>
            </div>

            <div class="segmented" role="group" aria-label="Sub and Dub selector">
              ${AUDIO_TRACKS.map(
                (t) => `
                <button type="button" class="seg-btn is-accent ${audioTrack === t.id ? 'is-active' : ''}" data-wr-audio="${esc(t.id)}">
                  ${esc(t.label)}
                </button>
              `,
              ).join('')}
            </div>
          </div>
        </div>

        <div class="watch-room-grid">
          <div style="display:flex;flex-direction:column;gap:20px;">
            <!-- Player Stage -->
            <div class="player-stage">
              <div class="player-viewport">
                ${
                  roomState.mode === 'trailer' && trailerEmbed
                    ? `<iframe src="${esc(trailerEmbed)}" title="${esc(media.title)} Official Trailer" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`
                    : currentVideoUrl
                      ? `
                        <video id="wr-video-el" controls playsinline>
                          <source src="${esc(currentVideoUrl)}" />
                          ${
                            activeObjectUrls.subtitle && roomState.ccEnabled
                              ? `<track kind="subtitles" srclang="en" label="${esc(roomState.subtitleLabel || 'Subtitles')}" src="${esc(activeObjectUrls.subtitle)}" default />`
                              : ''
                          }
                        </video>
                      `
                      : `
                        <div class="player-empty">
                          <div class="mono" style="font-size:12px;color:#fb7185;">FREE CINEMA PLAYER &middot; ${esc(audioShort.toUpperCase())}</div>
                          <p style="margin:0;font-size:16px;font-weight:700;color:#fff;">
                            No local ${esc(audioShort)} video loaded for Episode ${esc(roomState.episode)} yet
                          </p>
                          <p style="margin:0;max-width:460px;font-size:13px;">
                            Load a video file for <strong>${esc(audioShort)}</strong> (you can load separate files for Sub, English Dub, and Hindi Dub and switch tracks seamlessly without losing your timestamp), or launch one of the free official links below.
                          </p>
                          <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:6px;">
                            <label class="btn btn-primary btn-sm" style="cursor:pointer;">
                              Load ${esc(audioShort)} Video
                              <input type="file" accept="video/*" id="wr-video-upload" hidden />
                            </label>
                            <label class="btn btn-hero-glass btn-sm" style="cursor:pointer;">
                              Load Subtitles (.vtt / .srt)
                              <input type="file" accept=".vtt,.srt,text/vtt,text/plain" id="wr-sub-upload" hidden />
                            </label>
                          </div>
                        </div>
                      `
                }
              </div>

              ${
                roomState.mode === 'cinema'
                  ? `
                <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;background:#0f172a;border-top:1px solid rgba(148,163,184,0.16);color:#e2e8f0;font-size:12.5px;">
                  <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                    <label class="btn btn-hero-glass btn-sm" style="cursor:pointer;">
                      ${roomState.trackNames[audioTrack] ? `Change ${esc(audioShort)} File` : `Load ${esc(audioShort)} Video`}
                      <input type="file" accept="video/*" id="wr-video-upload-bar" hidden />
                    </label>
                    <label class="btn btn-hero-glass btn-sm" style="cursor:pointer;">
                      ${roomState.subtitleLabel ? `Sub: ${esc(roomState.subtitleLabel)}` : 'Add .VTT / .SRT Subtitles'}
                      <input type="file" accept=".vtt,.srt,text/vtt,text/plain" id="wr-sub-upload-bar" hidden />
                    </label>
                    ${
                      activeObjectUrls.subtitle
                        ? `<button type="button" class="btn btn-hero-glass btn-sm" id="wr-toggle-cc">CC: ${roomState.ccEnabled ? 'ON' : 'OFF'}</button>`
                        : ''
                    }
                  </div>
                  <span class="mono" style="color:#94a3b8;">
                    Tracks loaded: ${AUDIO_TRACKS.filter((t) => activeObjectUrls.videos[t.id])
                      .map((t) => t.short)
                      .join(', ') || 'None'}
                  </span>
                </div>
              `
                  : ''
              }
            </div>

            <!-- Action & Progress Sync Bar -->
            <div class="panel-card" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
              <div>
                <div style="font-weight:700;">Episode ${esc(roomState.episode)} Progress Sync</div>
                <div class="section-sub mono">
                  ${tracked ? `Tracked progress: Ep ${esc(tracked.progress)}${media.episodes ? ` / ${esc(media.episodes)}` : ''}` : 'Not in your list yet'}
                </div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn-emerald btn-sm" id="wr-mark-watched">
                  Mark Ep ${esc(roomState.episode)} Watched
                </button>
                <button type="button" class="btn btn-secondary btn-sm" data-open-detail="${esc(media.id)}">
                  Series Info
                </button>
              </div>
            </div>

            <!-- Tailored Free Sub / English Dub / Hindi Dub Links -->
            <div class="panel-card">
              <h2 class="section-title" style="font-size:1.1rem;">
                Free ${esc(audioShort)} Watch Sources for Episode ${esc(roomState.episode)}
              </h2>
              <p class="section-sub">
                Switch between Sub (JP), English Dub, and Hindi Dub above to tailor free legal sources automatically.
              </p>
              <div class="stream-link-list">
                ${tailoredLinks
                  .map(
                    (link) => `
                  <a href="${esc(safeUrl(link.url))}" target="_blank" rel="noopener noreferrer" class="stream-link-card">
                    <strong style="font-size:13.5px;">${esc(link.site)}</strong>
                    <span style="font-size:12px;color:var(--text-muted);">${esc(link.note)}</span>
                    <span style="font-size:12px;color:var(--emerald);font-weight:600;margin-top:2px;">Open Free &rarr;</span>
                  </a>
                `,
                  )
                  .join('')}
                ${officialLinks
                  .slice(0, 6)
                  .map(
                    (link) => `
                  <a href="${esc(safeUrl(link.url))}" target="_blank" rel="noopener noreferrer" class="stream-link-card">
                    <strong style="font-size:13.5px;">${esc(link.site)}</strong>
                    <span style="font-size:12px;color:var(--text-muted);">${link.isFree ? 'Free official stream' : 'Official streaming platform'}</span>
                    <span style="font-size:12px;color:var(--accent);font-weight:600;margin-top:2px;">Watch &rarr;</span>
                  </a>
                `,
                  )
                  .join('')}
              </div>
            </div>
          </div>

          <!-- Episode Selector Sidebar -->
          <aside class="panel-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
              <h2 class="section-title" style="font-size:1.05rem;">Episodes</h2>
              <span class="mono" style="font-size:12px;color:var(--text-muted);">${esc(media.episodes ? `${media.episodes} total` : 'Ongoing')}</span>
            </div>
            <div class="episode-grid">
              ${Array.from({ length: maxRenderedEps }, (_, i) => i + 1)
                .map((ep) => {
                  const isAct = ep === roomState.episode;
                  const isWatched = tracked && ep <= tracked.progress;
                  return `<button type="button" class="ep-btn mono ${isAct ? 'is-active' : isWatched ? 'is-watched' : ''}" data-wr-ep="${esc(ep)}">${esc(ep)}</button>`;
                })
                .join('')}
            </div>
          </aside>
        </div>
      </div>
    `;

    // Restore playback timestamp seamlessly when switching Sub/Eng Dub/Hindi Dub video tracks
    const videoEl = container.querySelector('#wr-video-el');
    if (videoEl && roomState.resumeTimeSec > 0) {
      const targetSec = roomState.resumeTimeSec;
      videoEl.addEventListener(
        'loadedmetadata',
        () => {
          if (Number.isFinite(targetSec) && targetSec < videoEl.duration) {
            videoEl.currentTime = targetSec;
          }
        },
        { once: true },
      );
    }

    container.querySelectorAll('[data-wr-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        roomState.mode = btn.getAttribute('data-wr-mode') || 'trailer';
        drawWatchRoom(container);
      });
    });

    container.querySelectorAll('[data-wr-audio]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const currentVid = container.querySelector('#wr-video-el');
        if (currentVid && Number.isFinite(currentVid.currentTime)) {
          roomState.resumeTimeSec = currentVid.currentTime;
        }
        ctx.setAudioTrack(btn.getAttribute('data-wr-audio'));
        drawWatchRoom(container);
      });
    });

    container.querySelectorAll('[data-wr-ep]').forEach((btn) => {
      btn.addEventListener('click', () => {
        roomState.episode = Number(btn.getAttribute('data-wr-ep')) || 1;
        roomState.resumeTimeSec = 0;
        drawWatchRoom(container);
      });
    });

    const handleVideoUpload = (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const track = ctx.getAudioTrack();
      if (activeObjectUrls.videos[track]) {
        try {
          URL.revokeObjectURL(activeObjectUrls.videos[track]);
        } catch {
          // ignore
        }
      }
      activeObjectUrls.videos[track] = URL.createObjectURL(file);
      roomState.trackNames[track] = file.name;
      roomState.mode = 'cinema';
      drawWatchRoom(container);
      showToast(`Loaded ${getAudioLabel(track)} video track`);
    };

    const handleSubUpload = async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const rawText = await file.text();
      const vttText = file.name.toLowerCase().endsWith('.srt')
        ? convertSrtToVtt(rawText)
        : rawText.startsWith('WEBVTT')
          ? rawText
          : `WEBVTT\n\n${rawText}`;
      if (activeObjectUrls.subtitle) {
        try {
          URL.revokeObjectURL(activeObjectUrls.subtitle);
        } catch {
          // ignore
        }
      }
      const blob = new Blob([vttText], { type: 'text/vtt' });
      activeObjectUrls.subtitle = URL.createObjectURL(blob);
      roomState.subtitleLabel = file.name;
      roomState.ccEnabled = true;
      drawWatchRoom(container);
      showToast(`Loaded subtitles: ${file.name}`);
    };

    ['#wr-video-upload', '#wr-video-upload-bar'].forEach((sel) => {
      const el = container.querySelector(sel);
      if (el) el.addEventListener('change', handleVideoUpload);
    });
    ['#wr-sub-upload', '#wr-sub-upload-bar'].forEach((sel) => {
      const el = container.querySelector(sel);
      if (el) el.addEventListener('change', handleSubUpload);
    });

    const ccBtn = container.querySelector('#wr-toggle-cc');
    if (ccBtn) {
      ccBtn.addEventListener('click', () => {
        roomState.ccEnabled = !roomState.ccEnabled;
        drawWatchRoom(container);
      });
    }

    const markBtn = container.querySelector('#wr-mark-watched');
    if (markBtn) {
      markBtn.addEventListener('click', async () => {
        await ctx.syncProgress(media, roomState.episode);
        drawWatchRoom(container);
      });
    }
  }

  return {
    renderWatchHub,
    renderWatchRoom,
    cleanupRoomResources,
  };
}
