import type { ListEntryRecord, ListStatus } from './types.ts';

export interface UserStatistics {
  totalTracked: number;
  animeCount: number;
  mangaCount: number;
  episodesWatched: number;
  chaptersRead: number;
  minutesWatched: number;
  daysWatched: number;
  meanScore: number;
  statusBreakdown: Record<ListStatus, number>;
  genreBreakdown: Array<{ genre: string; count: number; meanScore: number }>;
  studioBreakdown: Array<{ studio: string; count: number }>;
  scoreDistribution: Array<{ score: number; count: number }>;
}

export function computeUserStatistics(entries: ListEntryRecord[]): UserStatistics {
  const statusBreakdown: Record<ListStatus, number> = {
    watching: 0,
    completed: 0,
    planning: 0,
    on_hold: 0,
    dropped: 0,
    rewatching: 0,
  };

  let animeCount = 0;
  let mangaCount = 0;
  let episodesWatched = 0;
  let chaptersRead = 0;
  let minutesWatched = 0;
  let scoreSum = 0;
  let scoredCount = 0;

  const genreMap = new Map<string, { count: number; scoreSum: number; scored: number }>();
  const studioMap = new Map<string, number>();
  const scoreMap = new Map<number, number>();

  for (let s = 1; s <= 10; s += 1) {
    scoreMap.set(s, 0);
  }

  for (const entry of entries) {
    if (entry.status in statusBreakdown) {
      statusBreakdown[entry.status] += 1;
    }

    if (entry.mediaType === 'MANGA') {
      mangaCount += 1;
      chaptersRead += Math.max(0, Number(entry.progress) || 0);
    } else {
      animeCount += 1;
      const eps = Math.max(0, Number(entry.progress) || 0);
      episodesWatched += eps;
      const dur = entry.duration && entry.duration > 0 ? entry.duration : 24;
      minutesWatched += eps * dur;
    }

    const score = Number(entry.score) || 0;
    if (score > 0) {
      scoreSum += score;
      scoredCount += 1;
      const rounded = Math.min(10, Math.max(1, Math.round(score)));
      scoreMap.set(rounded, (scoreMap.get(rounded) || 0) + 1);
    }

    for (const genre of entry.genres || []) {
      const curr = genreMap.get(genre) ?? { count: 0, scoreSum: 0, scored: 0 };
      curr.count += 1;
      if (score > 0) {
        curr.scoreSum += score;
        curr.scored += 1;
      }
      genreMap.set(genre, curr);
    }

    for (const studio of entry.studios || []) {
      studioMap.set(studio, (studioMap.get(studio) || 0) + 1);
    }
  }

  const genreBreakdown = Array.from(genreMap.entries())
    .map(([genre, data]) => ({
      genre,
      count: data.count,
      meanScore: data.scored > 0 ? Number((data.scoreSum / data.scored).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  const studioBreakdown = Array.from(studioMap.entries())
    .map(([studio, count]) => ({ studio, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const scoreDistribution = Array.from(scoreMap.entries()).map(([score, count]) => ({
    score,
    count,
  }));

  return {
    totalTracked: entries.length,
    animeCount,
    mangaCount,
    episodesWatched,
    chaptersRead,
    minutesWatched,
    daysWatched: Number((minutesWatched / 1440).toFixed(2)),
    meanScore: scoredCount > 0 ? Number((scoreSum / scoredCount).toFixed(2)) : 0,
    statusBreakdown,
    genreBreakdown,
    studioBreakdown,
    scoreDistribution,
  };
}
