/** Immersive Free Manga Reader Modal (Pure Vanilla JS ES Module). */

import { apiFetch, esc, safeUrl, showToast } from './utils.js';

const PREFS_KEY = 'animeverse:reader-prefs:v1';
const BOOKMARK_KEY = 'animeverse:reader-bookmarks:v1';

function readJsonStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function createMangaReaderController({ onSyncProgress }) {
  const root = document.getElementById('reader-root');
  let state = null;
  let localObjectUrls = [];

  function revokeLocalUrls() {
    for (const url of localObjectUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }
    localObjectUrls = [];
  }

  function savePrefs() {
    if (!state) return;
    writeJsonStorage(PREFS_KEY, {
      mode: state.mode,
      direction: state.direction,
      theme: state.theme,
      fit: state.fit,
      zoom: state.zoom,
      hd: state.hd,
    });
  }

  function saveBookmark() {
    if (!state || !state.activeChapter) return;
    const all = readJsonStorage(BOOKMARK_KEY, {});
    all[String(state.media.id)] = {
      chapterId: state.activeChapter.id,
      chapterLabel: state.activeChapter.chapter,
      chapterNumber: state.activeChapter.chapterNumber,
      pageIndex: state.pageIndex,
      updatedAt: Date.now(),
    };
    writeJsonStorage(BOOKMARK_KEY, all);
  }

  function close() {
    window.removeEventListener('keydown', onKeyDown);
    revokeLocalUrls();
    state = null;
    if (root) root.innerHTML = '';
    document.body.style.overflow = '';
  }

  async function maybeAutoSync() {
    if (!state || !state.activeChapter || state.pages.length === 0) return;
    const chNum = state.activeChapter.chapterNumber;
    if (!chNum || chNum <= 0) return;
    const pct = (state.pageIndex + 1) / state.pages.length;
    if (pct >= 0.85 && state.lastAutoSyncedChapter !== chNum) {
      state.lastAutoSyncedChapter = chNum;
      await triggerSync(Math.floor(chNum), true);
    }
  }

  async function triggerSync(chapterNum, silent = false) {
    if (!state || !chapterNum || chapterNum <= 0) return;
    state.syncing = true;
    render();
    try {
      await onSyncProgress(state.media, chapterNum);
      state.syncedChapter = Math.max(state.syncedChapter || 0, chapterNum);
      if (!silent) showToast(`Synced reading progress to Chapter ${chapterNum}`);
    } catch (err) {
      if (!silent) showToast(err instanceof Error ? err.message : 'Unable to sync progress');
    } finally {
      if (state) {
        state.syncing = false;
        render();
      }
    }
  }

  async function selectChapter(chapter, startPageIndex = 0) {
    if (!state || !chapter) return;
    state.activeChapter = chapter;
    state.pages = [];
    state.pageIndex = Math.max(0, startPageIndex);
    state.loadingPages = true;
    state.pageError = null;
    state.drawerOpen = false;
    state.isLocalChapter = false;
    revokeLocalUrls();
    render();

    if (!chapter.isHosted && chapter.externalUrl) {
      state.loadingPages = false;
      render();
      return;
    }

    try {
      const data = await apiFetch(`/api/manga/pages/${encodeURIComponent(chapter.id)}`);
      if (!state || state.activeChapter?.id !== chapter.id) return;
      state.pages = Array.isArray(data?.pages) ? data.pages : [];
      state.pageIndex = Math.min(state.pageIndex, Math.max(0, state.pages.length - 1));
      state.loadingPages = false;
      saveBookmark();
      render();
    } catch (err) {
      if (!state) return;
      state.loadingPages = false;
      state.pageError = err instanceof Error ? err.message : 'Failed to load chapter pages.';
      render();
    }
  }

  function stepPage(delta) {
    if (!state || state.pages.length === 0) return;
    const step = state.mode === 'spread' ? 2 : 1;
    const next = state.pageIndex + delta * step;
    if (next >= 0 && next < state.pages.length) {
      state.pageIndex = next;
      saveBookmark();
      render();
      void maybeAutoSync();
      return;
    }
    // Move to adjacent chapter automatically when stepping past bounds
    if (state.chapters.length > 1 && state.activeChapter) {
      const idx = state.chapters.findIndex((c) => c.id === state.activeChapter.id);
      const nextChIdx = idx + (delta > 0 ? 1 : -1);
      if (nextChIdx >= 0 && nextChIdx < state.chapters.length) {
        void selectChapter(state.chapters[nextChIdx], 0);
      }
    }
  }

  function handleLocalFiles(fileList) {
    if (!state || !fileList || fileList.length === 0) return;
    const images = Array.from(fileList)
      .filter((f) => f.type.startsWith('image/'))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (images.length === 0) {
      showToast('Please select image files (.jpg, .png, .webp).');
      return;
    }
    revokeLocalUrls();
    const pages = images.map((file, idx) => {
      const blobUrl = URL.createObjectURL(file);
      localObjectUrls.push(blobUrl);
      return {
        index: idx + 1,
        url: blobUrl,
        proxyUrl: blobUrl,
        hdUrl: blobUrl,
        hdProxyUrl: blobUrl,
      };
    });
    state.isLocalChapter = true;
    state.activeChapter = {
      id: `local-${Date.now()}`,
      chapter: String((state.syncedChapter || 0) + 1),
      chapterNumber: (state.syncedChapter || 0) + 1,
      title: `Local Chapter (${pages.length} pages)`,
      pages: pages.length,
      isHosted: true,
      externalUrl: null,
    };
    state.pages = pages;
    state.pageIndex = 0;
    state.loadingPages = false;
    state.pageError = null;
    state.drawerOpen = false;
    render();
  }

  function onKeyDown(e) {
    if (!state) return;
    const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (e.key === 'Escape') {
      close();
    } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
      e.preventDefault();
      stepPage(state.direction === 'rtl' ? -1 : 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
      e.preventDefault();
      stepPage(state.direction === 'rtl' ? 1 : -1);
    } else if (e.key === ' ') {
      e.preventDefault();
      stepPage(1);
    } else if (e.key === 'c' || e.key === 'C') {
      state.drawerOpen = !state.drawerOpen;
      state.settingsOpen = false;
      render();
    } else if (e.key === 's' || e.key === 'S') {
      state.settingsOpen = !state.settingsOpen;
      state.drawerOpen = false;
      render();
    } else if (e.key === 'h' || e.key === 'H') {
      state.chromeHidden = !state.chromeHidden;
      render();
    }
  }

  function getPageSrc(page, useProxy = false) {
    if (state.isLocalChapter) return page.url;
    if (state.hd) return useProxy ? page.hdProxyUrl : page.hdUrl;
    return useProxy ? page.proxyUrl : page.url;
  }

  function renderStageContent() {
    if (state.loadingChapters) {
      return '<div class="player-empty"><p>Loading free chapter catalog from MangaDex...</p></div>';
    }
    if (state.catalogError) {
      return `
        <div class="player-empty">
          <p>${esc(state.catalogError)}</p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;">
            <button type="button" class="btn btn-primary btn-sm" data-reader-action="reload-catalog">Retry</button>
            <label class="btn btn-hero-glass btn-sm" style="cursor:pointer;">
              Load Local Chapter Images
              <input type="file" multiple accept="image/*" data-reader-local-input hidden />
            </label>
          </div>
        </div>
      `;
    }
    if (!state.activeChapter) {
      return `
        <div class="player-empty">
          <p style="font-size:16px;font-weight:600;color:#fff;">No hosted English chapters found on MangaDex for this title.</p>
          <p style="max-width:460px;font-size:13px;">You can still read offline chapters directly in this immersive viewer by selecting local page images from your device.</p>
          <label class="btn btn-primary btn-sm" style="cursor:pointer;">
            Load Local Chapter Images
            <input type="file" multiple accept="image/*" data-reader-local-input hidden />
          </label>
        </div>
      `;
    }
    if (!state.activeChapter.isHosted && state.activeChapter.externalUrl) {
      const extUrl = safeUrl(state.activeChapter.externalUrl);
      return `
        <div class="player-empty">
          <p style="font-size:16px;font-weight:600;color:#fff;">Chapter ${esc(state.activeChapter.chapter)} is hosted on an official external reader</p>
          <p style="max-width:440px;font-size:13px;">Open this chapter free on the publisher site, or pick another hosted chapter from the Chapters menu.</p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;">
            ${
              extUrl
                ? `<a href="${esc(extUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">Open Official Chapter</a>`
                : ''
            }
            <button type="button" class="btn btn-hero-glass btn-sm" data-reader-action="toggle-drawer">Browse Chapters</button>
          </div>
        </div>
      `;
    }
    if (state.loadingPages) {
      return `<div class="player-empty"><p>Loading pages for Chapter ${esc(state.activeChapter.chapter)}...</p></div>`;
    }
    if (state.pageError || state.pages.length === 0) {
      return `
        <div class="player-empty">
          <p>${esc(state.pageError || 'No pages available for this chapter.')}</p>
          <button type="button" class="btn btn-primary btn-sm" data-reader-action="retry-pages">Retry Chapter</button>
        </div>
      `;
    }

    const fitClass =
      state.fit === 'width'
        ? 'fit-width'
        : state.fit === 'original'
          ? 'fit-original'
          : 'fit-height';
    const zoomStyle = state.zoom !== 100 ? `width:${state.zoom}%;max-width:none;` : '';

    if (state.mode === 'vertical') {
      return state.pages
        .map((page) => {
          const primary = state.isLocalChapter ? page.url : safeUrl(getPageSrc(page, false), true);
          const fallback = state.isLocalChapter ? '' : safeUrl(getPageSrc(page, true), true);
          return `<img src="${esc(primary)}" data-fallback-src="${esc(fallback)}" alt="Page ${esc(page.index)}" loading="lazy" referrerpolicy="no-referrer" class="reader-page-img ${fitClass}" style="${zoomStyle}" />`;
        })
        .join('');
    }

    if (state.mode === 'spread') {
      const p1 = state.pages[state.pageIndex];
      const p2 = state.pages[state.pageIndex + 1];
      const ordered = state.direction === 'rtl' && p2 ? [p2, p1] : p2 ? [p1, p2] : [p1];
      return `
        <div class="reader-page-pair">
          ${ordered
            .map((page) => {
              const primary = state.isLocalChapter ? page.url : safeUrl(getPageSrc(page, false), true);
              const fallback = state.isLocalChapter ? '' : safeUrl(getPageSrc(page, true), true);
              return `<img src="${esc(primary)}" data-fallback-src="${esc(fallback)}" alt="Page ${esc(page.index)}" referrerpolicy="no-referrer" class="reader-page-img ${fitClass}" style="${zoomStyle}" />`;
            })
            .join('')}
        </div>
      `;
    }

    const current = state.pages[state.pageIndex];
    const primary = state.isLocalChapter ? current.url : safeUrl(getPageSrc(current, false), true);
    const fallback = state.isLocalChapter ? '' : safeUrl(getPageSrc(current, true), true);
    return `<img src="${esc(primary)}" data-fallback-src="${esc(fallback)}" alt="Page ${esc(current.index)}" referrerpolicy="no-referrer" class="reader-page-img ${fitClass}" style="${zoomStyle}" />`;
  }

  function render() {
    if (!root || !state) return;

    const filteredChapters = state.chapters
      .filter((ch) => {
        if (state.hostedOnly && !ch.isHosted) return false;
        if (state.chapterQuery.trim()) {
          const q = state.chapterQuery.trim().toLowerCase();
          return (
            String(ch.chapter).toLowerCase().includes(q) ||
            String(ch.title || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        const na = a.chapterNumber ?? 0;
        const nb = b.chapterNumber ?? 0;
        return state.sortDesc ? nb - na : na - nb;
      });

    const chNum = state.activeChapter?.chapterNumber;
    const canSync = Boolean(chNum && chNum > 0);
    const activeIdx = state.activeChapter
      ? state.chapters.findIndex((c) => c.id === state.activeChapter.id)
      : -1;
    const hasPrevCh = activeIdx > 0;
    const hasNextCh = activeIdx >= 0 && activeIdx < state.chapters.length - 1;

    root.innerHTML = `
      <div class="reader-overlay" data-reader-theme="${esc(state.theme)}" role="dialog" aria-modal="true" aria-label="Manga Reader">
        ${
          !state.chromeHidden
            ? `
          <div class="reader-bar">
            <div style="display:flex;align-items:center;gap:10px;min-width:0;">
              <button type="button" class="btn btn-hero-glass btn-sm" data-reader-action="toggle-drawer">
                Chapters (${esc(state.chapters.length)})
              </button>
              <div style="min-width:0;">
                <div style="font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:36vw;">
                  ${esc(state.media.title)}
                </div>
                <div class="mono" style="font-size:11.5px;color:#94a3b8;">
                  ${
                    state.activeChapter
                      ? `Ch. ${esc(state.activeChapter.chapter)}${state.activeChapter.title ? ` &middot; ${esc(state.activeChapter.title)}` : ''}`
                      : 'Free Manga Reader'
                  }
                </div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              ${
                canSync
                  ? `<button type="button" class="btn btn-emerald btn-sm" data-reader-action="sync" ${state.syncing ? 'disabled' : ''}>
                      ${state.syncing ? 'Syncing...' : `Sync Ch. ${esc(Math.floor(chNum))}`}
                    </button>`
                  : ''
              }
              <button type="button" class="btn btn-hero-glass btn-sm" data-reader-action="toggle-settings">Settings</button>
              <button type="button" class="btn btn-hero-glass btn-sm" data-reader-action="close" aria-label="Close reader">Close</button>
            </div>
          </div>
        `
            : ''
        }

        <div class="reader-stage ${state.mode === 'vertical' ? 'is-vertical' : ''}" id="reader-stage-area">
          ${renderStageContent()}
        </div>

        ${
          !state.chromeHidden
            ? `
          <div class="reader-bar reader-bar-bottom">
            <div style="display:flex;align-items:center;gap:8px;">
              <button type="button" class="btn btn-hero-glass btn-sm" data-reader-action="prev-ch" ${!hasPrevCh ? 'disabled' : ''}>Prev Ch</button>
              <button type="button" class="btn btn-hero-glass btn-sm" data-reader-action="prev-page" ${state.pages.length === 0 ? 'disabled' : ''}>Prev Page</button>
            </div>
            <div style="display:flex;align-items:center;gap:12px;flex:1;max-width:420px;justify-content:center;">
              <span class="mono" style="font-size:12px;white-space:nowrap;">
                Page ${esc(state.pages.length ? state.pageIndex + 1 : 0)} / ${esc(state.pages.length)}
              </span>
              ${
                state.pages.length > 1
                  ? `<input type="range" min="0" max="${esc(state.pages.length - 1)}" value="${esc(state.pageIndex)}" data-reader-scrubber style="flex:1;accent-color:#e11d48;" aria-label="Jump to page" />`
                  : ''
              }
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <button type="button" class="btn btn-hero-glass btn-sm" data-reader-action="next-page" ${state.pages.length === 0 ? 'disabled' : ''}>Next Page</button>
              <button type="button" class="btn btn-hero-glass btn-sm" data-reader-action="next-ch" ${!hasNextCh ? 'disabled' : ''}>Next Ch</button>
            </div>
          </div>
        `
            : ''
        }

        ${
          state.drawerOpen
            ? `
          <aside class="reader-drawer" aria-label="Chapter selector">
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <div>
                <div style="font-weight:700;font-size:15px;">Chapters</div>
                <div style="font-size:11.5px;color:#94a3b8;">${esc(state.matchedTitle || state.media.title)}</div>
              </div>
              <button type="button" class="btn btn-hero-glass btn-sm" data-reader-action="toggle-drawer">Close</button>
            </div>
            <input type="text" class="input-field" value="${esc(state.chapterQuery)}" placeholder="Search chapter number or title..." data-reader-chapter-search style="background:#182030;border-color:rgba(148,163,184,0.22);color:#fff;" />
            <div style="display:flex;gap:8px;align-items:center;justify-content:space-between;">
              <button type="button" class="btn btn-hero-glass btn-sm" data-reader-action="toggle-sort">
                Sort: ${state.sortDesc ? 'Newest First' : 'Ch 1 First'}
              </button>
              <button type="button" class="btn btn-hero-glass btn-sm" data-reader-action="toggle-hosted">
                ${state.hostedOnly ? 'Hosted Only: On' : 'Hosted Only: Off'}
              </button>
            </div>
            <label class="btn btn-primary btn-sm" style="cursor:pointer;width:100%;">
              Load Local Chapter Images
              <input type="file" multiple accept="image/*" data-reader-local-input hidden />
            </label>
            <div class="chapter-list-scroll">
              ${
                filteredChapters.length === 0
                  ? '<p style="font-size:12.5px;color:#94a3b8;text-align:center;padding:20px 0;">No chapters match your filter.</p>'
                  : filteredChapters
                      .map((ch) => {
                        const isActive = state.activeChapter && state.activeChapter.id === ch.id;
                        const isRead =
                          state.syncedChapter &&
                          ch.chapterNumber !== null &&
                          ch.chapterNumber <= state.syncedChapter;
                        return `
                          <button type="button" class="chapter-row-btn ${isActive ? 'is-active' : ''}" data-reader-chapter="${esc(ch.id)}">
                            <div style="min-width:0;">
                              <div class="mono" style="font-size:12.5px;font-weight:600;">
                                Ch. ${esc(ch.chapter)}${isRead ? ' &#10003;' : ''}
                              </div>
                              ${ch.title ? `<div style="font-size:11.5px;opacity:0.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px;">${esc(ch.title)}</div>` : ''}
                            </div>
                            <span class="mono" style="font-size:11px;opacity:0.85;">${ch.isHosted ? `${esc(ch.pages)}p` : 'Ext'}</span>
                          </button>
                        `;
                      })
                      .join('')
              }
            </div>
          </aside>
        `
            : ''
        }

        ${
          state.settingsOpen
            ? `
          <aside class="reader-settings-panel" aria-label="Reader settings">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong style="font-size:14px;">Reader Settings</strong>
              <button type="button" class="btn btn-hero-glass btn-sm" data-reader-action="toggle-settings">Done</button>
            </div>
            <label class="form-label" style="color:#cbd5e1;">
              Layout
              <select class="select-field" data-reader-setting="mode" style="background:#182030;color:#fff;border-color:rgba(148,163,184,0.22);">
                <option value="single" ${state.mode === 'single' ? 'selected' : ''}>Single Page</option>
                <option value="spread" ${state.mode === 'spread' ? 'selected' : ''}>Double Spread</option>
                <option value="vertical" ${state.mode === 'vertical' ? 'selected' : ''}>Vertical Strip</option>
              </select>
            </label>
            <label class="form-label" style="color:#cbd5e1;">
              Reading Direction
              <select class="select-field" data-reader-setting="direction" style="background:#182030;color:#fff;border-color:rgba(148,163,184,0.22);">
                <option value="rtl" ${state.direction === 'rtl' ? 'selected' : ''}>Right to Left (Manga)</option>
                <option value="ltr" ${state.direction === 'ltr' ? 'selected' : ''}>Left to Right (Western/Manhwa)</option>
              </select>
            </label>
            <label class="form-label" style="color:#cbd5e1;">
              Surface Theme
              <select class="select-field" data-reader-setting="theme" style="background:#182030;color:#fff;border-color:rgba(148,163,184,0.22);">
                <option value="ink" ${state.theme === 'ink' ? 'selected' : ''}>Ink Black</option>
                <option value="obsidian" ${state.theme === 'obsidian' ? 'selected' : ''}>Obsidian</option>
                <option value="paper" ${state.theme === 'paper' ? 'selected' : ''}>Warm Paper</option>
              </select>
            </label>
            <label class="form-label" style="color:#cbd5e1;">
              Page Fit
              <select class="select-field" data-reader-setting="fit" style="background:#182030;color:#fff;border-color:rgba(148,163,184,0.22);">
                <option value="height" ${state.fit === 'height' ? 'selected' : ''}>Fit Height</option>
                <option value="width" ${state.fit === 'width' ? 'selected' : ''}>Fit Width</option>
                <option value="original" ${state.fit === 'original' ? 'selected' : ''}>Original Size</option>
              </select>
            </label>
            <label class="form-label" style="color:#cbd5e1;">
              Zoom (${esc(state.zoom)}%)
              <input type="range" min="70" max="160" step="10" value="${esc(state.zoom)}" data-reader-setting="zoom" style="accent-color:#e11d48;" />
            </label>
            <label style="display:flex;align-items:center;gap:8px;font-size:13px;color:#cbd5e1;cursor:pointer;">
              <input type="checkbox" ${state.hd ? 'checked' : ''} data-reader-setting="hd" />
              High-Resolution Pages (HD)
            </label>
            <p style="margin:0;font-size:11.5px;color:#94a3b8;">
              Keys: Arrows/A/D turn pages &middot; C chapters &middot; S settings &middot; H hide bars &middot; Esc close
            </p>
          </aside>
        `
            : ''
        }
      </div>
    `;

    // Bind fallback image error handler safely without inline JS attributes
    root.querySelectorAll('img[data-fallback-src]').forEach((img) => {
      img.addEventListener('error', () => {
        const fb = img.getAttribute('data-fallback-src');
        if (fb && img.getAttribute('data-fb-tried') !== '1') {
          img.setAttribute('data-fb-tried', '1');
          img.setAttribute('src', fb);
        }
      });
    });

    // Click-zone navigation on stage
    const stage = root.querySelector('#reader-stage-area');
    if (stage && state.mode !== 'vertical' && state.pages.length > 0) {
      stage.addEventListener('click', (ev) => {
        if (ev.target && ev.target.closest('button, a, label, input')) return;
        const rect = stage.getBoundingClientRect();
        const relX = (ev.clientX - rect.left) / rect.width;
        if (relX < 0.3) {
          stepPage(state.direction === 'rtl' ? 1 : -1);
        } else if (relX > 0.7) {
          stepPage(state.direction === 'rtl' ? -1 : 1);
        } else {
          state.chromeHidden = !state.chromeHidden;
          render();
        }
      });
    }

    // Bind button actions
    root.querySelectorAll('[data-reader-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.getAttribute('data-reader-action');
        if (act === 'close') close();
        else if (act === 'toggle-drawer') {
          state.drawerOpen = !state.drawerOpen;
          state.settingsOpen = false;
          render();
        } else if (act === 'toggle-settings') {
          state.settingsOpen = !state.settingsOpen;
          state.drawerOpen = false;
          render();
        } else if (act === 'prev-page') stepPage(-1);
        else if (act === 'next-page') stepPage(1);
        else if (act === 'prev-ch' && hasPrevCh) void selectChapter(state.chapters[activeIdx - 1], 0);
        else if (act === 'next-ch' && hasNextCh) void selectChapter(state.chapters[activeIdx + 1], 0);
        else if (act === 'sync' && canSync) void triggerSync(Math.floor(chNum), false);
        else if (act === 'toggle-sort') {
          state.sortDesc = !state.sortDesc;
          render();
        } else if (act === 'toggle-hosted') {
          state.hostedOnly = !state.hostedOnly;
          render();
        } else if (act === 'retry-pages' && state.activeChapter) {
          void selectChapter(state.activeChapter, state.pageIndex);
        } else if (act === 'reload-catalog') {
          void loadCatalog();
        }
      });
    });

    root.querySelectorAll('[data-reader-chapter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-reader-chapter');
        const ch = state.chapters.find((c) => c.id === id);
        if (ch) void selectChapter(ch, 0);
      });
    });

    const scrubber = root.querySelector('[data-reader-scrubber]');
    if (scrubber) {
      scrubber.addEventListener('input', (ev) => {
        state.pageIndex = Number(ev.target.value) || 0;
        saveBookmark();
        render();
        void maybeAutoSync();
      });
    }

    const chSearch = root.querySelector('[data-reader-chapter-search]');
    if (chSearch) {
      chSearch.addEventListener('input', (ev) => {
        state.chapterQuery = ev.target.value;
        const caret = ev.target.selectionStart;
        render();
        const nextInput = root.querySelector('[data-reader-chapter-search]');
        if (nextInput) {
          nextInput.focus();
          if (typeof caret === 'number') nextInput.setSelectionRange(caret, caret);
        }
      });
    }

    root.querySelectorAll('[data-reader-local-input]').forEach((input) => {
      input.addEventListener('change', (ev) => {
        handleLocalFiles(ev.target.files);
      });
    });

    root.querySelectorAll('[data-reader-setting]').forEach((el) => {
      el.addEventListener('change', (ev) => {
        const key = el.getAttribute('data-reader-setting');
        if (key === 'hd') state.hd = Boolean(ev.target.checked);
        else if (key === 'zoom') state.zoom = Number(ev.target.value) || 100;
        else state[key] = ev.target.value;
        savePrefs();
        render();
      });
    });
  }

  async function loadCatalog() {
    if (!state) return;
    state.loadingChapters = true;
    state.catalogError = null;
    render();
    try {
      const qs = new URLSearchParams({ title: state.media.title });
      if (state.media.romajiTitle) qs.set('romaji', state.media.romajiTitle);
      if (state.media.id) qs.set('anilistId', String(state.media.id));
      const catalog = await apiFetch(`/api/manga/chapters?${qs.toString()}`);
      if (!state) return;
      state.chapters = Array.isArray(catalog?.chapters) ? catalog.chapters : [];
      state.matchedTitle = catalog?.matchedTitle || state.media.title;
      state.loadingChapters = false;

      // Auto-select initial chapter: explicit initialChapter -> saved local bookmark -> first hosted chapter
      const bookmarks = readJsonStorage(BOOKMARK_KEY, {});
      const bm = bookmarks[String(state.media.id)];
      let chosen = null;
      let startPage = 0;

      if (state.initialChapter) {
        chosen = state.chapters.find(
          (c) => c.chapterNumber !== null && Math.floor(c.chapterNumber) === state.initialChapter,
        );
      }
      if (!chosen && bm && bm.chapterId) {
        const bmMatch = state.chapters.find((c) => c.id === bm.chapterId);
        if (bmMatch) {
          chosen = bmMatch;
          startPage = bm.pageIndex || 0;
        }
      }
      if (!chosen) {
        chosen = state.chapters.find((c) => c.isHosted) || state.chapters[0] || null;
      }

      if (chosen) {
        await selectChapter(chosen, startPage);
      } else {
        render();
      }
    } catch (err) {
      if (!state) return;
      state.loadingChapters = false;
      state.catalogError = err instanceof Error ? err.message : 'Unable to fetch manga chapters.';
      render();
    }
  }

  function open(media, initialChapter, syncedChapter = 0) {
    const prefs = readJsonStorage(PREFS_KEY, {});
    revokeLocalUrls();
    state = {
      media,
      initialChapter: initialChapter || null,
      syncedChapter: syncedChapter || 0,
      lastAutoSyncedChapter: null,
      matchedTitle: media.title,
      chapters: [],
      activeChapter: null,
      pages: [],
      pageIndex: 0,
      loadingChapters: true,
      loadingPages: false,
      catalogError: null,
      pageError: null,
      drawerOpen: false,
      settingsOpen: false,
      chromeHidden: false,
      chapterQuery: '',
      sortDesc: false,
      hostedOnly: false,
      isLocalChapter: false,
      syncing: false,
      mode: prefs.mode || 'single',
      direction: prefs.direction || 'rtl',
      theme: prefs.theme || 'ink',
      fit: prefs.fit || 'height',
      zoom: prefs.zoom || 100,
      hd: Boolean(prefs.hd),
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    render();
    void loadCatalog();
  }

  return { open, close };
}
