/** Series Detail Page — Synopsis, Watch/Read Actions, Cast, Recommendations & Reviews. */

import { apiFetch } from '../api.js';
import { renderMediaCardHtml } from '../components/mediaCard.js';
import { registerMediaItems, state } from '../state.js';
import {
  esc,
  formatListStatus,
  formatMediaFormat,
  formatStatusLabel,
  safeUrl,
} from '../utils.js';

export async function renderDetailPage(container, { navigate }) {
  if (!state.detailId) {
    navigate('home');
    return;
  }

  container.innerHTML = '<div class="container page-section"><p class="section-sub">Loading series details...</p></div>';

  try {
    const res = await apiFetch(`/api/anilist/media/${encodeURIComponent(state.detailId)}`);
    if (state.view !== 'detail') return;
    const media = res.media;
    const community = res.community || { reviews: [] };
    registerMediaItems([media, ...(media.recommendations || [])]);
    const tracked = state.trackedMap.get(media.id);
    const isManga = media.type === 'MANGA';
    const banner = safeUrl(media.bannerImage || media.coverImage);
    const cover = safeUrl(media.coverImage);

    container.innerHTML = `
      <section class="hero-banner">
        ${banner ? `<img src="${esc(banner)}" alt="${esc(media.title)}" referrerpolicy="no-referrer" class="hero-backdrop" />` : ''}
        <div class="hero-scrim"></div>
        <div class="container hero-content" style="padding:28px 0;">
          <button type="button" class="btn btn-hero-glass btn-sm" id="detail-back-btn">&larr; Back</button>
        </div>
      </section>

      <div class="container page-section">
        <div class="detail-layout">
          <aside>
            ${cover ? `<img src="${esc(cover)}" alt="${esc(media.title)}" referrerpolicy="no-referrer" class="detail-cover" />` : ''}
            <div style="display:flex;flex-direction:column;gap:8px;margin-top:14px;">
              ${
                isManga
                  ? `<button type="button" class="btn btn-primary" style="width:100%;" data-read-manga="${esc(media.id)}">
                      ${tracked && tracked.progress > 0 ? `Resume Ch. ${esc(tracked.progress)}` : 'Open Manga Reader'}
                    </button>`
                  : `
                    <button type="button" class="btn btn-primary" style="width:100%;" data-watch-media="${esc(media.id)}" data-watch-audio="sub">Watch Sub (JP)</button>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                      <button type="button" class="btn btn-secondary btn-sm" data-watch-media="${esc(media.id)}" data-watch-audio="dub-en">English Dub</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-watch-media="${esc(media.id)}" data-watch-audio="dub-hi">Hindi Dub</button>
                    </div>
                  `
              }
              <button type="button" class="btn btn-secondary" style="width:100%;" data-quick-track="${esc(media.id)}">
                ${tracked ? `Edit List (${esc(formatListStatus(tracked.status, media.type))} · ${esc(tracked.progress)})` : '+ Add to My List'}
              </button>
            </div>

            <div class="kv-list">
              <div class="kv-row"><span class="kv-label">Format</span><strong>${esc(formatMediaFormat(media.format))}</strong></div>
              <div class="kv-row"><span class="kv-label">Status</span><strong>${esc(formatStatusLabel(media.status))}</strong></div>
              ${media.releaseYear ? `<div class="kv-row"><span class="kv-label">Year</span><strong class="mono">${esc(media.releaseYear)}</strong></div>` : ''}
              ${media.episodes ? `<div class="kv-row"><span class="kv-label">Episodes</span><strong class="mono">${esc(media.episodes)}</strong></div>` : ''}
              ${media.chapters ? `<div class="kv-row"><span class="kv-label">Chapters</span><strong class="mono">${esc(media.chapters)}</strong></div>` : ''}
              ${media.averageScore ? `<div class="kv-row"><span class="kv-label">AniList Score</span><strong class="mono">${esc((media.averageScore / 10).toFixed(1))} / 10</strong></div>` : ''}
              ${media.studios?.length ? `<div class="kv-row"><span class="kv-label">Studio</span><strong>${esc(media.studios.join(', '))}</strong></div>` : ''}
            </div>
          </aside>

          <div style="display:flex;flex-direction:column;gap:28px;">
            <div>
              <div class="hero-meta-line mono" style="color:var(--text-muted);">
                <span>${esc(media.type)}</span>
                ${media.genres?.length ? `<span aria-hidden="true">&middot;</span><span>${esc(media.genres.join(' · '))}</span>` : ''}
              </div>
              <h1 class="section-title" style="font-size:clamp(1.75rem,3vw,2.5rem);margin-top:8px;">${esc(media.title)}</h1>
              ${media.romajiTitle && media.romajiTitle !== media.title ? `<p class="section-sub">${esc(media.romajiTitle)}</p>` : ''}
              <div style="margin-top:16px;color:var(--text-secondary);line-height:1.7;">
                ${(media.synopsisParagraphs || [media.description || 'No synopsis available.'])
                  .map((p) => `<p style="margin:0 0 12px;">${esc(p)}</p>`)
                  .join('')}
              </div>
            </div>

            ${
              media.characters?.length
                ? `
              <section>
                <h2 class="section-title" style="font-size:1.25rem;margin-bottom:14px;">Characters &amp; Voice Cast</h2>
                <div class="char-grid">
                  ${media.characters
                    .slice(0, 9)
                    .map((ch) => {
                      const img = safeUrl(ch.image);
                      const va = ch.voiceActors && ch.voiceActors[0];
                      return `
                        <div class="char-card">
                          ${img ? `<img src="${esc(img)}" alt="${esc(ch.name)}" loading="lazy" referrerpolicy="no-referrer" />` : ''}
                          <div style="min-width:0;">
                            <div style="font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(ch.name)}</div>
                            <div style="font-size:11.5px;color:var(--text-muted);">${esc(ch.role)}${va ? ` · ${esc(va.name)}` : ''}</div>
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

            ${
              media.recommendations?.length
                ? `
              <section>
                <h2 class="section-title" style="font-size:1.25rem;margin-bottom:14px;">Recommended Similar Titles</h2>
                <div class="media-grid">
                  ${media.recommendations
                    .slice(0, 6)
                    .map((m) => renderMediaCardHtml(m, state.trackedMap.get(m.id)))
                    .join('')}
                </div>
              </section>
            `
                : ''
            }

            <section class="panel-card">
              <h2 class="section-title" style="font-size:1.15rem;">Community Reviews (${esc(community.reviews.length)})</h2>
              ${
                community.reviews.length === 0
                  ? '<p class="section-sub" style="margin-top:8px;">No community reviews yet for this title.</p>'
                  : community.reviews
                      .slice(0, 6)
                      .map(
                        (r) => `
                    <div style="padding:14px 0;border-bottom:1px solid var(--border);">
                      <div style="display:flex;justify-content:space-between;font-size:13px;">
                        <strong>${esc(r.summary)}</strong>
                        <span class="mono" style="color:var(--amber);font-weight:600;">${esc(r.rating)}/10</span>
                      </div>
                      <p style="margin:6px 0 0;font-size:13.5px;color:var(--text-secondary);">${esc(r.body)}</p>
                      <div style="margin-top:6px;font-size:11.5px;color:var(--text-muted);">
                        By ${esc(r.author?.username || 'Member')}
                      </div>
                    </div>
                  `,
                      )
                      .join('')
              }
            </section>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#detail-back-btn')?.addEventListener('click', () => {
      navigate(state.previousView === 'detail' ? 'home' : state.previousView);
    });
  } catch (err) {
    container.innerHTML = `
      <div class="container page-section">
        <div class="state-card">
          <h2 class="section-title">Title could not be loaded</h2>
          <p class="section-sub">${esc(err instanceof Error ? err.message : 'Not found.')}</p>
          <button type="button" class="btn btn-primary" style="margin-top:16px;" data-nav="home">Return Home</button>
        </div>
      </div>
    `;
  }
}
