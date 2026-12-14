/** Auth Modal (Sign In / Register) & List Tracker Editor Modal Components. */

import { apiFetch, setAuthToken } from '../api.js';
import {
  refreshTrackedList,
  removeTrackEntry,
  saveTrackEntry,
  state,
} from '../state.js';
import { esc, formatListStatus, showToast } from '../utils.js';

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}

export function openAuthModal(initialMode = 'login', onAuthenticated) {
  const root = document.getElementById('modal-root');
  if (!root) return;
  let mode = initialMode;

  const draw = (errMsg = '') => {
    root.innerHTML = `
      <div class="modal-backdrop" id="auth-modal-backdrop" role="dialog" aria-modal="true" aria-label="Account sign in">
        <div class="modal-box">
          <div class="modal-header">
            <h2 class="modal-title">${mode === 'login' ? 'Sign In to AnimeVerse' : 'Create Free Account'}</h2>
            <button type="button" class="btn btn-ghost btn-sm" id="modal-close-btn">Close</button>
          </div>
          <div class="segmented" style="margin-bottom:16px;width:100%;">
            <button type="button" class="seg-btn ${mode === 'login' ? 'is-active' : ''}" style="flex:1;" data-auth-tab="login">Sign In</button>
            <button type="button" class="seg-btn ${mode === 'register' ? 'is-active' : ''}" style="flex:1;" data-auth-tab="register">Register</button>
          </div>
          ${errMsg ? `<div class="form-error" style="margin-bottom:14px;">${esc(errMsg)}</div>` : ''}
          <form id="auth-form" class="form-stack">
            ${
              mode === 'register'
                ? `
              <label class="form-label">
                Username
                <input type="text" name="username" class="input-field" required minlength="3" maxlength="24" placeholder="otaku_reader" />
              </label>
              <label class="form-label">
                Email
                <input type="email" name="email" class="input-field" required placeholder="you@example.com" />
              </label>
            `
                : `
              <label class="form-label">
                Username or Email
                <input type="text" name="identifier" class="input-field" required placeholder="username or email" />
              </label>
            `
            }
            <label class="form-label">
              Password
              <input type="password" name="password" class="input-field" required minlength="8" placeholder="At least 8 characters" />
            </label>
            <button type="submit" class="btn btn-primary" style="width:100%;margin-top:4px;">
              ${mode === 'login' ? 'Sign In' : 'Create Free Account'}
            </button>
          </form>
        </div>
      </div>
    `;

    root.querySelector('#modal-close-btn')?.addEventListener('click', closeModal);
    root.querySelector('#auth-modal-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'auth-modal-backdrop') closeModal();
    });
    root.querySelectorAll('[data-auth-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        mode = btn.getAttribute('data-auth-tab') || 'login';
        draw('');
      });
    });

    root.querySelector('#auth-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        if (mode === 'register') {
          const res = await apiFetch('/api/auth/register', {
            method: 'POST',
            body: JSON.stringify({
              username: String(fd.get('username') || '').trim(),
              email: String(fd.get('email') || '').trim(),
              password: String(fd.get('password') || ''),
            }),
          });
          setAuthToken(res.token);
          state.user = res.user;
        } else {
          const res = await apiFetch('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({
              identifier: String(fd.get('identifier') || '').trim(),
              password: String(fd.get('password') || ''),
            }),
          });
          setAuthToken(res.token);
          state.user = res.user;
        }
        await refreshTrackedList();
        closeModal();
        showToast(`Welcome, ${state.user.username}!`);
        if (typeof onAuthenticated === 'function') onAuthenticated();
      } catch (err) {
        draw(err instanceof Error ? err.message : 'Authentication failed.');
      }
    });
  };

  draw();
}

export function openListEditorModal(media, onUpdated) {
  const root = document.getElementById('modal-root');
  if (!root || !media) return;
  const existing = state.trackedMap.get(Number(media.id));
  const isManga = media.type === 'MANGA';
  const total = isManga ? media.chapters : media.episodes;

  root.innerHTML = `
    <div class="modal-backdrop" id="list-modal-backdrop" role="dialog" aria-modal="true" aria-label="Edit list entry">
      <div class="modal-box">
        <div class="modal-header">
          <h2 class="modal-title">${esc(media.title)}</h2>
          <button type="button" class="btn btn-ghost btn-sm" id="list-modal-close">Close</button>
        </div>
        <form id="list-editor-form" class="form-stack">
          <label class="form-label">
            Status
            <select name="status" class="select-field">
              ${['watching', 'completed', 'planning', 'on_hold', 'dropped', 'rewatching']
                .map(
                  (st) =>
                    `<option value="${st}" ${(existing?.status || 'watching') === st ? 'selected' : ''}>${esc(formatListStatus(st, media.type))}</option>`,
                )
                .join('')}
            </select>
          </label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
            <label class="form-label">
              ${isManga ? 'Chapters Read' : 'Episodes Watched'}${total ? ` (max ${esc(total)})` : ''}
              <input type="number" name="progress" min="0" ${total ? `max="${esc(total)}"` : ''} value="${esc(existing?.progress ?? 0)}" class="input-field mono" />
            </label>
            <label class="form-label">
              Score (0–10)
              <input type="number" name="score" min="0" max="10" step="0.5" value="${esc(existing?.score ?? 0)}" class="input-field mono" />
            </label>
          </div>
          <label class="form-label">
            Notes
            <textarea name="notes" class="textarea-field" placeholder="Personal thoughts, favorite arcs, or chapter notes...">${esc(existing?.notes || '')}</textarea>
          </label>
          <div style="display:flex;justify-content:space-between;gap:10px;margin-top:6px;">
            ${
              existing
                ? '<button type="button" id="list-delete-btn" class="btn btn-ghost">Remove</button>'
                : '<span></span>'
            }
            <button type="submit" class="btn btn-primary">Save to My List</button>
          </div>
        </form>
      </div>
    </div>
  `;

  root.querySelector('#list-modal-close')?.addEventListener('click', closeModal);
  root.querySelector('#list-modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'list-modal-backdrop') closeModal();
  });

  root.querySelector('#list-delete-btn')?.addEventListener('click', async () => {
    try {
      await removeTrackEntry(media.id);
      closeModal();
      showToast(`Removed ${media.title} from My List`);
      if (typeof onUpdated === 'function') onUpdated();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to remove entry');
    }
  });

  root.querySelector('#list-editor-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await saveTrackEntry(media, {
        status: String(fd.get('status') || 'watching'),
        progress: Number(fd.get('progress') || 0),
        score: Number(fd.get('score') || 0),
        notes: String(fd.get('notes') || ''),
      });
      closeModal();
      showToast(`Saved ${media.title} to My List`);
      if (typeof onUpdated === 'function') onUpdated();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save entry');
    }
  });
}
