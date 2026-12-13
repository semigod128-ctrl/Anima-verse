import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download, Plus, Shield, Trash2 } from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  adminCreateCustomCatalog,
  adminDeleteCustomCatalog,
  adminResolveReport,
  adminSetActivityStatus,
  adminSetReviewStatus,
  adminSetUserStatus,
  adminToggleUserRole,
  deleteUserAccountData,
  getAdminDashboardSnapshot,
} from '../lib/firestoreService.ts';
import type { MediaSummary, PublicUser } from '../types.ts';

interface AdminOverview {
  metrics: {
    totalUsers: number;
    activeUsers: number;
    verifiedUsers: number;
    totalListEntries: number;
    totalReviews: number;
    totalActivities: number;
    totalComments: number;
    openReports: number;
    customCatalogCount: number;
  };
  tableCounts: Array<{ table: string; rows: number }>;
}

interface AdminUserRow extends PublicUser {
  listCount: number;
  reviewCount: number;
}

interface ModerationPayload {
  reviews: Array<{
    id: string;
    mediaTitle: string;
    authorUsername: string;
    rating: number;
    summary: string;
    status: 'published' | 'hidden';
    createdAt: string;
  }>;
  activities: Array<{
    id: string;
    authorUsername: string;
    kind: string;
    title: string;
    body: string;
    status: 'visible' | 'hidden';
    createdAt: string;
  }>;
  reports: Array<{
    id: string;
    reporterUsername: string;
    targetType: string;
    targetId: string;
    reason: string;
    status: 'open' | 'resolved' | 'dismissed';
    resolutionNote: string;
    createdAt: string;
  }>;
}

export function AdminPage({ onSelectMedia }: { onSelectMedia: (id: number) => void }) {
  const { user, openAuthModal } = useAuth();
  const [tab, setTab] = useState<'analytics' | 'users' | 'catalog' | 'moderation' | 'database'>(
    'analytics',
  );

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [catalog, setCatalog] = useState<MediaSummary[]>([]);
  const [moderation, setModeration] = useState<ModerationPayload | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Add custom catalog entry
  const [catTitle, setCatTitle] = useState('');
  const [catType, setCatType] = useState<'ANIME' | 'MANGA'>('ANIME');
  const [catYear, setCatYear] = useState(2026);
  const [catEpisodes, setCatEpisodes] = useState(12);
  const [catGenres, setCatGenres] = useState('Action, Fantasy');
  const [catStudio, setCatStudio] = useState('');
  const [catCover, setCatCover] = useState('');
  const [catDesc, setCatDesc] = useState('');

  const loadAdminData = useCallback(async () => {
    if (!user || user.role !== 'admin') return;
    setLoading(true);
    try {
      const snap = await getAdminDashboardSnapshot();
      setOverview(snap.overview);
      setUsers(snap.users);
      setCatalog(snap.catalog);
      setModeration(snap.moderation);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to load admin metrics.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  const handleToggleRole = async (target: AdminUserRow) => {
    if (!user) return;
    try {
      await adminToggleUserRole(target.id, target.role !== 'admin', user.id);
      await loadAdminData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Role update failed.');
    }
  };

  const handleToggleStatus = async (target: AdminUserRow) => {
    try {
      await adminSetUserStatus(target.id, target.status === 'active' ? 'suspended' : 'active');
      await loadAdminData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const handleDeleteUser = async (id: string) => {
    try {
      await deleteUserAccountData(id);
      await loadAdminData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleAddCatalog = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setFeedback(null);
    try {
      await adminCreateCustomCatalog(user.id, {
        title: catTitle,
        type: catType,
        releaseYear: Number(catYear),
        episodes: catType === 'ANIME' ? Number(catEpisodes) : 0,
        chapters: catType === 'MANGA' ? Number(catEpisodes) : 0,
        genres: catGenres
          .split(',')
          .map((g) => g.trim())
          .filter(Boolean),
        studios: catStudio.trim() ? [catStudio.trim()] : [],
        coverImage: catCover.trim(),
        description: catDesc,
      });
      setCatTitle('');
      setCatDesc('');
      setCatCover('');
      setFeedback('Custom catalog title added to Firestore and published to Browse & Home.');
      await loadAdminData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to add title');
    }
  };

  const handleDeleteCatalog = async (id: number) => {
    try {
      await adminDeleteCustomCatalog(id);
      await loadAdminData();
    } catch {
      // ignore
    }
  };

  const handleToggleReview = async (id: string, nextStatus: 'published' | 'hidden') => {
    await adminSetReviewStatus(id, nextStatus);
    await loadAdminData();
  };

  const handleToggleActivity = async (id: string, nextStatus: 'visible' | 'hidden') => {
    await adminSetActivityStatus(id, nextStatus);
    await loadAdminData();
  };

  const handleReportStatus = async (id: string, status: 'resolved' | 'dismissed') => {
    await adminResolveReport(id, status, `Marked ${status} by admin.`);
    await loadAdminData();
  };

  const handleExportDatabase = () => {
    try {
      const snapshot = {
        exportedAt: new Date().toISOString(),
        overview,
        users,
        catalog,
        moderation,
      };
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `animeverse-firestore-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setFeedback('Export failed.');
    }
  };

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center">
        <Shield className="w-10 h-10 text-rose-500 mx-auto mb-3" />
        <h1 className="text-2xl font-bold text-slate-950 dark:text-white">Admin Console</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">
          Sign in with your administrator Google account to manage AnimeVerse.
        </p>
        <button
          type="button"
          onClick={() => openAuthModal('login')}
          className="mt-5 h-10 px-5 rounded-lg bg-rose-600 text-white text-sm font-medium cursor-pointer"
        >
          Sign In
        </button>
      </div>
    );
  }

  if (user.role !== 'admin') {
    return (
      <div className="max-w-md mx-auto px-4 py-20 text-center">
        <div className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-3">
          <Shield className="w-9 h-9 text-rose-500 mx-auto" />
          <h1 className="text-xl font-bold text-slate-950 dark:text-white">
            Administrator Access Required
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Your account ({user.username}) does not have administrator privileges. Admin access is enforced directly via Firebase Security Rules for the project owner and authorized records in the Firestore <code className="font-mono">/admins</code> registry.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-16 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
            Admin Console
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Manage users, custom anime & manga entries, reviews, community reports, and Cloud Firestore collections.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportDatabase}
          className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121824] text-xs font-medium text-slate-800 dark:text-slate-200 inline-flex items-center gap-2 self-start cursor-pointer"
        >
          <Download className="w-4 h-4" />
          Export JSON Backup
        </button>
      </div>

      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {/* Admin Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        {[
          { id: 'analytics', label: 'Analytics' },
          { id: 'users', label: `Users (${users.length})` },
          { id: 'catalog', label: `Catalog (${catalog.length})` },
          {
            id: 'moderation',
            label: `Moderation & Reports (${overview?.metrics.openReports ?? 0} open)`,
          },
          { id: 'database', label: 'Database' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap shrink-0 cursor-pointer ${
              tab === t.id
                ? 'border-rose-600 text-rose-600 dark:text-rose-400'
                : 'border-transparent text-slate-600 dark:text-slate-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading && !overview && (
        <div className="h-48 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
      )}

      {/* TAB 1: ANALYTICS */}
      {tab === 'analytics' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label: 'Registered Users', value: overview.metrics.totalUsers },
              { label: 'Tracked List Entries', value: overview.metrics.totalListEntries },
              { label: 'Published Reviews', value: overview.metrics.totalReviews },
              { label: 'Open Reports', value: overview.metrics.openReports },
            ].map((card) => (
              <div
                key={card.label}
                className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]"
              >
                <p className="text-xs text-slate-500 dark:text-slate-400">{card.label}</p>
                <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
                  {card.value}
                </p>
              </div>
            ))}
          </div>

          <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]">
            <h2 className="text-base font-bold text-slate-950 dark:text-white mb-4">
              Firestore Documents by Collection
            </h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={overview.tableCounts}>
                  <XAxis dataKey="table" stroke="#64748b" fontSize={11} />
                  <YAxis stroke="#64748b" fontSize={11} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid #1e293b',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="rows" name="Documents" fill="#e11d48" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: USERS */}
      {tab === 'users' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">User</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Lists</th>
                <th className="px-4 py-3 font-medium text-right">Reviews</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900 dark:text-white">{u.username}</p>
                    <p className="text-[11px] font-mono text-slate-500">{u.id.slice(0, 12)}...</p>
                  </td>
                  <td className="px-4 py-3 font-mono">{u.role}</td>
                  <td className="px-4 py-3">{u.status}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{u.listCount}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{u.reviewCount}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleRole(u)}
                        className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {u.role === 'admin' ? 'Demote' : 'Make Admin'}
                      </button>
                      {u.id !== user.id && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(u)}
                            className="px-2.5 py-1 rounded border border-amber-300 dark:border-amber-500/40 text-amber-700 dark:text-amber-300 cursor-pointer"
                          >
                            {u.status === 'active' ? 'Suspend' : 'Restore'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteUser(u.id)}
                            aria-label={`Delete ${u.username}`}
                            className="p-1 text-rose-500 hover:bg-rose-500/10 rounded cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: ANIME & MANGA CATALOG */}
      {tab === 'catalog' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddCatalog}
            className="lg:col-span-5 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-3.5"
          >
            <h2 className="text-base font-bold text-slate-950 dark:text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-rose-500" />
              Add Custom Anime / Manga
            </h2>
            <input
              type="text"
              required
              minLength={2}
              value={catTitle}
              onChange={(e) => setCatTitle(e.target.value)}
              placeholder="Title"
              className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
            />
            <div className="grid grid-cols-3 gap-2">
              <select
                value={catType}
                onChange={(e) => setCatType(e.target.value as 'ANIME' | 'MANGA')}
                className="h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
              >
                <option value="ANIME">Anime</option>
                <option value="MANGA">Manga</option>
              </select>
              <input
                type="number"
                value={catYear}
                onChange={(e) => setCatYear(Number(e.target.value))}
                placeholder="Year"
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs font-mono"
              />
              <input
                type="number"
                value={catEpisodes}
                onChange={(e) => setCatEpisodes(Number(e.target.value))}
                placeholder="Eps / Ch"
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs font-mono"
              />
            </div>
            <input
              type="text"
              value={catGenres}
              onChange={(e) => setCatGenres(e.target.value)}
              placeholder="Genres (comma separated)"
              className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
            />
            <input
              type="text"
              value={catStudio}
              onChange={(e) => setCatStudio(e.target.value)}
              placeholder="Studio (optional)"
              className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
            />
            <input
              type="url"
              value={catCover}
              onChange={(e) => setCatCover(e.target.value)}
              placeholder="Cover Image https:// URL (optional)"
              className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
            />
            <textarea
              rows={3}
              required
              minLength={10}
              value={catDesc}
              onChange={(e) => setCatDesc(e.target.value)}
              placeholder="Synopsis..."
              className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
            />
            <button
              type="submit"
              className="w-full h-9 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium cursor-pointer"
            >
              Add to Catalog
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {catalog.length === 0 ? (
              <div className="p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-center text-xs text-slate-500">
                All standard catalog data streams live from the AniList GraphQL API. Add custom editorial titles on the left to extend the catalog.
              </div>
            ) : (
              catalog.map((item) => (
                <div
                  key={item.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] flex items-center justify-between gap-4"
                >
                  <div>
                    <button
                      type="button"
                      onClick={() => onSelectMedia(item.id)}
                      className="text-sm font-semibold text-slate-900 dark:text-white hover:text-rose-500 cursor-pointer"
                    >
                      {item.title}
                    </button>
                    <p className="text-xs text-slate-500 font-mono">
                      ID {item.id} · {item.type} · {item.releaseYear} · {item.genres.join(', ')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteCatalog(item.id)}
                    className="p-2 text-rose-500 hover:bg-rose-500/10 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: MODERATION & REPORTS */}
      {tab === 'moderation' && moderation && (
        <div className="space-y-6">
          <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-3">
            <h2 className="text-base font-bold text-slate-950 dark:text-white">
              User Reports ({moderation.reports.length})
            </h2>
            {moderation.reports.length === 0 ? (
              <p className="text-xs text-slate-500">No reports submitted.</p>
            ) : (
              moderation.reports.map((rep) => (
                <div
                  key={rep.id}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {rep.targetType.toUpperCase()} reported by {rep.reporterUsername} · Status:{' '}
                      {rep.status}
                    </p>
                    <p className="text-slate-600 dark:text-slate-400 mt-1">{rep.reason}</p>
                  </div>
                  {rep.status === 'open' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleReportStatus(rep.id, 'resolved')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-medium cursor-pointer"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReportStatus(rep.id, 'dismissed')}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-3">
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                Review Moderation ({moderation.reviews.length})
              </h2>
              {moderation.reviews.length === 0 ? (
                <p className="text-xs text-slate-500">No reviews posted yet.</p>
              ) : (
                moderation.reviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">
                        {rev.summary} ({rev.rating}/10)
                      </p>
                      <p className="text-slate-500 truncate">
                        {rev.mediaTitle} · by {rev.authorUsername} · {rev.status}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleToggleReview(rev.id, rev.status === 'published' ? 'hidden' : 'published')
                      }
                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 shrink-0 cursor-pointer"
                    >
                      {rev.status === 'published' ? 'Hide' : 'Publish'}
                    </button>
                  </div>
                ))
              )}
            </section>

            <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-3">
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                Feed Moderation ({moderation.activities.length})
              </h2>
              {moderation.activities.length === 0 ? (
                <p className="text-xs text-slate-500">No community posts yet.</p>
              ) : (
                moderation.activities.slice(0, 15).map((act) => (
                  <div
                    key={act.id}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">
                        {act.title || act.body}
                      </p>
                      <p className="text-slate-500">
                        {act.authorUsername} · {act.kind} · {act.status}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleToggleActivity(act.id, act.status === 'visible' ? 'hidden' : 'visible')
                      }
                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 shrink-0 cursor-pointer"
                    >
                      {act.status === 'visible' ? 'Hide' : 'Restore'}
                    </button>
                  </div>
                ))
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 5: DATABASE */}
      {tab === 'database' && overview && (
        <div className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                Cloud Firestore Collections
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Live document counts stored in your provisioned Cloud Firestore database.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportDatabase}
              className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium inline-flex items-center gap-2 self-start cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Download Sanitized Snapshot
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {overview.tableCounts.map((row) => (
              <div
                key={row.table}
                className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800"
              >
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400">{row.table}</p>
                <p className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
                  {row.rows}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
