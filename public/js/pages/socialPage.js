/** Community Social Feed Page — Discussions, Recommendations & Likes. */

import { apiFetch } from '../api.js';
import { state } from '../state.js';
import { esc, showToast } from '../utils.js';

export async function renderSocialPage(container, { openAuth }) {
  container.innerHTML = '<div class="container page-section"><p class="section-sub">Loading community feed...</p></div>';
  try {
    const res = await apiFetch(`/api/feed?scope=${encodeURIComponent(state.socialScope)}`);
    if (state.view !== 'social') return;
    const activities = Array.isArray(res?.activities) ? res.activities : [];

    container.innerHTML = `
      <div class="container page-section">
        <div class="section-head">
          <div>
            <h1 class="section-title">Community Feed</h1>
            <p class="section-sub">Discussions, recommendations, and tracking updates from AnimeVerse members</p>
          </div>
          <div class="segmented">
            <button type="button" class="seg-btn ${state.socialScope === 'all' ? 'is-active' : ''}" data-social-scope="all">All</button>
            <button type="button" class="seg-btn ${state.socialScope === 'discussions' ? 'is-active' : ''}" data-social-scope="discussions">Discussions</button>
            <button type="button" class="seg-btn ${state.socialScope === 'recommendations' ? 'is-active' : ''}" data-social-scope="recommendations">Recommendations</button>
          </div>
        </div>

        <div class="feed-layout">
          <div>
            ${
              activities.length === 0
                ? '<div class="state-card"><p class="section-sub">No posts yet. Be the first to share a recommendation or discussion.</p></div>'
                : activities
                    .map(
                      (a) => `
                  <article class="feed-card">
                    <div style="display:flex;justify-content:space-between;gap:12px;font-size:12.5px;color:var(--text-muted);">
                      <strong style="color:var(--text);">${esc(a.author?.username || 'Member')}</strong>
                      <span class="mono">${esc(new Date(a.createdAt).toLocaleDateString())}</span>
                    </div>
                    ${a.title ? `<h3 style="margin:8px 0 4px;font-size:15px;">${esc(a.title)}</h3>` : ''}
                    ${a.body ? `<p style="margin:6px 0 0;color:var(--text-secondary);font-size:14px;">${esc(a.body)}</p>` : ''}
                    <div style="margin-top:12px;display:flex;align-items:center;gap:12px;font-size:12.5px;color:var(--text-muted);">
                      <button type="button" class="btn btn-ghost btn-sm" data-like-activity="${esc(a.id)}">
                        Like (${esc((a.likes || []).length)})
                      </button>
                      ${a.mediaRef ? `<button type="button" class="text-link-btn" data-open-detail="${esc(a.mediaRef.mediaId)}">${esc(a.mediaRef.title)}</button>` : ''}
                    </div>
                  </article>
                `,
                    )
                    .join('')
            }
          </div>

          <aside class="panel-card">
            <h2 class="section-title" style="font-size:1.1rem;">Share with Community</h2>
            ${
              state.user
                ? `
              <form id="social-post-form" class="form-stack" style="margin-top:12px;">
                <select name="kind" class="select-field">
                  <option value="post">Status Update</option>
                  <option value="discussion">Discussion Topic</option>
                  <option value="recommendation">Recommendation</option>
                </select>
                <input type="text" name="title" class="input-field" placeholder="Headline (required for discussions)" />
                <textarea name="body" class="textarea-field" required minlength="3" placeholder="What are you watching or reading?"></textarea>
                <button type="submit" class="btn btn-primary">Publish Post</button>
              </form>
            `
                : `
              <p class="section-sub" style="margin-top:8px;">Sign in to publish discussions, reviews, and recommendations.</p>
              <button type="button" class="btn btn-primary" style="margin-top:14px;width:100%;" id="social-signin-btn">Sign In</button>
            `
            }
          </aside>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-social-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.socialScope = btn.getAttribute('data-social-scope') || 'all';
        void renderSocialPage(container, { openAuth });
      });
    });

    container.querySelector('#social-signin-btn')?.addEventListener('click', () => openAuth('login'));

    container.querySelector('#social-post-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await apiFetch('/api/feed', {
          method: 'POST',
          body: JSON.stringify({
            kind: String(fd.get('kind') || 'post'),
            title: String(fd.get('title') || '').trim(),
            body: String(fd.get('body') || '').trim(),
          }),
        });
        showToast('Published to Community Feed');
        void renderSocialPage(container, { openAuth });
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to post.');
      }
    });

    container.querySelectorAll('[data-like-activity]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!state.user) {
          openAuth('login');
          return;
        }
        try {
          await apiFetch(`/api/feed/${encodeURIComponent(btn.getAttribute('data-like-activity'))}/like`, {
            method: 'POST',
          });
          void renderSocialPage(container, { openAuth });
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Unable to like post');
        }
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="container page-section"><div class="state-card"><p class="section-sub">${esc(err instanceof Error ? err.message : 'Unable to load community feed.')}</p></div></div>`;
  }
}
