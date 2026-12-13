import type { ListEntryRecord } from './types.ts';

export interface UserStatistics {
  totalTracked: number;
  totalAnime: number;
  totalManga: number;
  completedCount: number;
  watchingCount: number;
  planningCount: number;
  onHoldCount: number;
  droppedCount: number;
  rewatchingCount: number;
  totalEpisodesCompleted: number;
  totalChaptersRead: number;
  estimatedWatchMinutes: number;
  estimatedWatchHours: number;
  estimatedWatchDays: number;
  averageRating: number;
  ratedCount: number;
  statusBreakdown: Array<{ status: string; label: string; count: number }>;
  scoreDistribution: Array<{ score: string; count: number }>;
  favouriteGenres: Array<{ genre: string; count: number; avgScore: number }>;
  favouriteStudios: Array<{ studio: string; count: number; avgScore: number }>;
  monthlyActivity: Array<{ month: string; entriesUpdated: number; episodesLogged: number }>;
  yearlyBreakdown: Array<{ year: string; count: number; avgScore: number }>;
}

const STATUS_LABELS: Record<string, string> = {
  watching: 'Watching',
  completed: 'Completed',
  planning: 'Planning',
  on_hold: 'On Hold',
  dropped: 'Dropped',
  rewatching: 'Rewatching',
};

export function computeUserStatistics(entries: ListEntryRecord[]): UserStatistics {
  const animeEntries = entries.filter((e) => e.mediaType === 'ANIME');
  const mangaEntries = entries.filter((e) => e.mediaType === 'MANGA');

  const statusCounts: Record<string, number> = {
    watching: 0,
    completed: 0,
    planning: 0,
    on_hold: 0,
    dropped: 0,
    rewatching: 0,
  };

  let totalEpisodesCompleted = 0;
  let totalChaptersRead = 0;
  let estimatedWatchMinutes = 0;

  const ratedEntries: ListEntryRecord[] = [];
  const scoreMap = new Map<number, number>();
  for (let i = 1; i <= 10; i++) scoreMap.set(i, 0);

  const genreStats = new Map<string, { count: number; scoreSum: number; scoreCount: number }>();
  const studioStats = new Map<string, { count: number; scoreSum: number; scoreCount: number }>();
  const monthStats = new Map<string, { entriesUpdated: number; episodesLogged: number }>();
  const yearStats = new Map<number, { count: number; scoreSum: number; scoreCount: number }>();

  for (const entry of entries) {
    statusCounts[entry.status] = (statusCounts[entry.status] ?? 0) + 1;

    if (entry.mediaType === 'ANIME') {
      const baseEpisodes =
        entry.status === 'completed' && entry.totalEpisodes
          ? Math.max(entry.progress, entry.totalEpisodes)
          : entry.progress;
      const rewatchEpisodes =
        entry.rewatchCount > 0 && entry.totalEpisodes ? entry.rewatchCount * entry.totalEpisodes : 0;
      const effectiveEpisodes = Math.max(0, baseEpisodes + rewatchEpisodes);
      totalEpisodesCompleted += effectiveEpisodes;
      const minsPerEp = entry.duration && entry.duration > 0 ? entry.duration : 24;
      estimatedWatchMinutes += effectiveEpisodes * minsPerEp;
    } else {
      totalChaptersRead += Math.max(0, entry.progress);
    }

    if (entry.score > 0) {
      ratedEntries.push(entry);
      const rounded = Math.min(10, Math.max(1, Math.round(entry.score)));
      scoreMap.set(rounded, (scoreMap.get(rounded) ?? 0) + 1);
    }

    for (const genre of entry.genres ?? []) {
      const current = genreStats.get(genre) ?? { count: 0, scoreSum: 0, scoreCount: 0 };
      current.count += 1;
      if (entry.score > 0) {
        current.scoreSum += entry.score;
        current.scoreCount += 1;
      }
      genreStats.set(genre, current);
    }

    for (const studio of entry.studios ?? []) {
      const current = studioStats.get(studio) ?? { count: 0, scoreSum: 0, scoreCount: 0 };
      current.count += 1;
      if (entry.score > 0) {
        current.scoreSum += entry.score;
        current.scoreCount += 1;
      }
      studioStats.set(studio, current);
    }

    if (entry.updatedAt) {
      const d = new Date(entry.updatedAt);
      if (!Number.isNaN(d.getTime())) {
        const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
        const m = monthStats.get(key) ?? { entriesUpdated: 0, episodesLogged: 0 };
        m.entriesUpdated += 1;
        m.episodesLogged += Math.max(0, entry.progress);
        monthStats.set(key, m);
      }
    }

    if (entry.releaseYear) {
      const y = yearStats.get(entry.releaseYear) ?? { count: 0, scoreSum: 0, scoreCount: 0 };
      y.count += 1;
      if (entry.score > 0) {
        y.scoreSum += entry.score;
        y.scoreCount += 1;
      }
      yearStats.set(entry.releaseYear, y);
    }
  }

  const averageRating =
    ratedEntries.length > 0
      ? Number((ratedEntries.reduce((acc, e) => acc + e.score, 0) / ratedEntries.length).toFixed(2))
      : 0;

  const favouriteGenres = Array.from(genreStats.entries())
    .map(([genre, s]) => ({
      genre,
      count: s.count,
      avgScore: s.scoreCount > 0 ? Number((s.scoreSum / s.scoreCount).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.count - a.count || b.avgScore - a.avgScore)
    .slice(0, 10);

  const favouriteStudios = Array.from(studioStats.entries())
    .map(([studio, s]) => ({
      studio,
      count: s.count,
      avgScore: s.scoreCount > 0 ? Number((s.scoreSum / s.scoreCount).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.count - a.count || b.avgScore - a.avgScore)
    .slice(0, 8);

  // Build rolling 6-month timeline ending with current month
  const now = new Date();
  const monthlyActivity: UserStatistics['monthlyActivity'] = [];
  for (let offset = 5; offset >= 0; offset--) {
    const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
    const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
    const label = dt.toLocaleString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
    const data = monthStats.get(key) ?? { entriesUpdated: 0, episodesLogged: 0 };
    monthlyActivity.push({
      month: label,
      entriesUpdated: data.entriesUpdated,
      episodesLogged: data.episodesLogged,
    });
  }

  const yearlyBreakdown = Array.from(yearStats.entries())
    .sort((a, b) => a[0] - b[0])
    .slice(-12)
    .map(([year, s]) => ({
      year: String(year),
      count: s.count,
      avgScore: s.scoreCount > 0 ? Number((s.scoreSum / s.scoreCount).toFixed(1)) : 0,
    }));

  return {
    totalTracked: entries.length,
    totalAnime: animeEntries.length,
    totalManga: mangaEntries.length,
    completedCount: statusCounts.completed,
    watchingCount: statusCounts.watching,
    planningCount: statusCounts.planning,
    onHoldCount: statusCounts.on_hold,
    droppedCount: statusCounts.dropped,
    rewatchingCount: statusCounts.rewatching,
    totalEpisodesCompleted,
    totalChaptersRead,
    estimatedWatchMinutes,
    estimatedWatchHours: Number((estimatedWatchMinutes / 60).toFixed(1)),
    estimatedWatchDays: Number((estimatedWatchMinutes / 1440).toFixed(2)),
    averageRating,
    ratedCount: ratedEntries.length,
    statusBreakdown: Object.entries(statusCounts).map(([status, count]) => ({
      status,
      label: STATUS_LABELS[status] ?? status,
      count,
    })),
    scoreDistribution: Array.from(scoreMap.entries()).map(([score, count]) => ({
      score: String(score),
      count,
    })),
    favouriteGenres,
    favouriteStudios,
    monthlyActivity,
    yearlyBreakdown,
  };
}
