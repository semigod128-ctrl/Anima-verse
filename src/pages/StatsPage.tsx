import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext.tsx';
import { getUserListEntries } from '../lib/firestoreService.ts';
import { computeStatisticsFromEntries } from '../lib/statsClient.ts';
import type { UserStatistics } from '../types.ts';

interface StatsPageProps {
  onOpenBrowse: () => void;
  refreshSignal: number;
}

export function StatsPage({ onOpenBrowse, refreshSignal }: StatsPageProps) {
  const { user, openAuthModal } = useAuth();
  const [stats, setStats] = useState<UserStatistics | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    void getUserListEntries(user.id)
      .then((entries) => setStats(computeStatisticsFromEntries(entries)))
      .catch(() => setStats(null))
      .finally(() => setLoading(false));
  }, [user, refreshSignal]);

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-20 text-center">
        <h1 className="text-3xl font-bold text-slate-950 dark:text-white">
          Personal Statistics Dashboard
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 max-w-md mx-auto">
          Sign in to see real-time analytics computed from your watchlist: total watch time, score curves, favourite genres, studios, and monthly activity.
        </p>
        <button
          type="button"
          onClick={() => openAuthModal('register')}
          className="mt-6 h-10 px-5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium cursor-pointer"
        >
          Create Account to Track Stats
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
      </div>
    );
  }

  if (!stats || stats.totalTracked === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-20 text-center">
        <h1 className="text-3xl font-bold text-slate-950 dark:text-white">
          No Watching Data Yet
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">
          Add anime or manga to your list and log episodes or ratings. Every metric and chart here updates dynamically from your tracked entries.
        </p>
        <button
          type="button"
          onClick={onOpenBrowse}
          className="mt-6 h-10 px-5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium cursor-pointer"
        >
          Discover Titles to Track
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-16 space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
          Statistics Dashboard
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Live analytics computed directly from {user.username}&apos;s tracked anime and manga library.
        </p>
      </div>

      {/* Top KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Titles Tracked
          </p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
            {stats.totalTracked}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {stats.totalAnime} anime · {stats.totalManga} manga
          </p>
        </div>

        <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Episodes Completed
          </p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
            {stats.totalEpisodesCompleted.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {stats.totalChaptersRead.toLocaleString()} manga chapters
          </p>
        </div>

        <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Estimated Watch Time
          </p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
            {stats.estimatedWatchHours}h
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {stats.estimatedWatchDays} full days
          </p>
        </div>

        <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Average Rating
          </p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
            {stats.averageRating > 0 ? stats.averageRating.toFixed(1) : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Across {stats.ratedCount} rated entries
          </p>
        </div>
      </div>

      {/* Primary Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Monthly Activity */}
        <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]">
          <h2 className="text-base font-bold text-slate-950 dark:text-white mb-1">
            Monthly Watching Activity
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Episodes and updates logged over the last 6 months
          </p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stats.monthlyActivity}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                <XAxis dataKey="month" stroke="#64748b" fontSize={12} />
                <YAxis stroke="#64748b" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #1e293b',
                    borderRadius: '8px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="episodesLogged"
                  name="Episodes / Chapters"
                  stroke="#e11d48"
                  fill="#e11d48"
                  fillOpacity={0.2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Score Distribution */}
        <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]">
          <h2 className="text-base font-bold text-slate-950 dark:text-white mb-1">
            Rating Distribution (1–10)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            How strictly or generously you score series
          </p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.scoreDistribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                <XAxis dataKey="score" stroke="#64748b" fontSize={12} />
                <YAxis stroke="#64748b" fontSize={12} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #1e293b',
                    borderRadius: '8px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" name="Titles" fill="#e11d48" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Genres, Studios & Yearly Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Favourite Genres */}
        <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]">
          <h2 className="text-base font-bold text-slate-950 dark:text-white mb-4">
            Favourite Genres
          </h2>
          {stats.favouriteGenres.length === 0 ? (
            <p className="text-xs text-slate-500">No genre data yet.</p>
          ) : (
            <div className="space-y-3">
              {stats.favouriteGenres.slice(0, 7).map((g) => {
                const max = stats.favouriteGenres[0].count || 1;
                const widthPct = Math.round((g.count / max) * 100);
                return (
                  <div key={g.genre} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {g.genre}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {g.count} titles {g.avgScore > 0 ? `· ${g.avgScore} avg` : ''}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-rose-600 dark:bg-rose-500"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Favourite Studios */}
        <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]">
          <h2 className="text-base font-bold text-slate-950 dark:text-white mb-4">
            Favourite Studios
          </h2>
          {stats.favouriteStudios.length === 0 ? (
            <p className="text-xs text-slate-500">Track anime with studio credits to populate.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {stats.favouriteStudios.map((s) => (
                <div key={s.studio} className="py-2.5 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800 dark:text-slate-200 truncate pr-2">
                    {s.studio}
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                    {s.count} {s.count === 1 ? 'title' : 'titles'}
                    {s.avgScore > 0 ? ` · ${s.avgScore}★` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* List Status & Release Years */}
        <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-5">
          <div>
            <h2 className="text-base font-bold text-slate-950 dark:text-white mb-3">
              List Status Breakdown
            </h2>
            <div className="grid grid-cols-2 gap-2.5">
              {stats.statusBreakdown.map((item) => (
                <div
                  key={item.status}
                  className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-xs"
                >
                  <span className="text-slate-600 dark:text-slate-400">{item.label}</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                    {item.count}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {stats.yearlyBreakdown.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-slate-950 dark:text-white mb-2">
                Titles by Release Year
              </h3>
              <div className="h-32">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stats.yearlyBreakdown}>
                    <XAxis dataKey="year" stroke="#64748b" fontSize={10} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        border: '1px solid #1e293b',
                        borderRadius: '8px',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="count" name="Tracked" fill="#64748b" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
