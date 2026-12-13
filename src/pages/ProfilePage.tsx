import { useCallback, useEffect, useState } from 'react';
import { Settings, UserCheck, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { getPublicProfileByUsername, toggleFollowUser } from '../lib/firestoreService.ts';
import { computeStatisticsFromEntries } from '../lib/statsClient.ts';
import {
  DEFAULT_AVATAR_IMAGE,
  DEFAULT_BANNER_IMAGE,
  formatStatusLabel,
  type CustomCollection,
  type ListEntry,
  type PublicUser,
  type UserStatistics,
} from '../types.ts';

interface ProfilePageProps {
  username: string;
  onSelectMedia: (id: number) => void;
  onSelectProfile: (username: string) => void;
  onOpenSettings: () => void;
}

interface ProfileResponse {
  profile: PublicUser;
  stats: UserStatistics;
  entries: ListEntry[];
  collections: CustomCollection[];
  followers: PublicUser[];
  following: PublicUser[];
  isFollowing: boolean;
}

export function ProfilePage({
  username,
  onSelectMedia,
  onSelectProfile,
  onOpenSettings,
}: ProfilePageProps) {
  const { user, openAuthModal } = useAuth();
  const [data, setData] = useState<ProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'overview' | 'list' | 'collections' | 'social'>('overview');

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getPublicProfileByUsername(username, user?.id);
      setData({
        ...res,
        stats: computeStatisticsFromEntries(res.entries),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Profile not found');
    } finally {
      setLoading(false);
    }
  }, [username, user?.id]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const handleFollowToggle = async () => {
    if (!user || !data) {
      openAuthModal('login');
      return;
    }
    try {
      await toggleFollowUser(user, { id: data.profile.id, username: data.profile.username });
      await loadProfile();
    } catch {
      // ignore
    }
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-6">
        <div className="h-56 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-24 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center">
        <p className="text-lg font-bold text-slate-900 dark:text-white">
          {error ?? 'User profile not found'}
        </p>
      </div>
    );
  }

  const { profile, stats, entries, collections, followers, following, isFollowing } = data;
  const isOwner = user?.id === profile.id;
  const watchingNow = entries.filter((e) => e.status === 'watching' || e.status === 'rewatching');
  const completedList = entries.filter((e) => e.status === 'completed');

  return (
    <div className="pb-16">
      {/* Banner */}
      <div className="relative h-52 sm:h-64 w-full overflow-hidden bg-slate-950 border-b border-slate-200 dark:border-slate-800">
        <img
          src={profile.bannerUrl || DEFAULT_BANNER_IMAGE}
          alt={`${profile.username} cover banner`}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover opacity-70"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-50 dark:from-[#0B0F17] via-transparent to-transparent" />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 -mt-14 relative z-10">
        {/* Identity Bar */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-end gap-4">
            <img
              src={profile.avatarUrl || DEFAULT_AVATAR_IMAGE}
              alt={profile.username}
              referrerPolicy="no-referrer"
              className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl object-cover border-4 border-slate-50 dark:border-[#0B0F17] bg-slate-200 dark:bg-slate-800 shadow-lg"
            />
            <div className="pb-1">
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-950 dark:text-white">
                {profile.username}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-1">
                Joined {new Date(profile.createdAt).toLocaleDateString()} · {followers.length}{' '}
                followers · {following.length} following
              </p>
            </div>
          </div>

          <div>
            {isOwner ? (
              <button
                type="button"
                onClick={onOpenSettings}
                className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121824] text-sm font-medium text-slate-800 dark:text-slate-200 inline-flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Settings className="w-4 h-4" />
                Edit Profile
              </button>
            ) : (
              <button
                type="button"
                onClick={handleFollowToggle}
                className={`h-9 px-4 rounded-lg text-sm font-medium inline-flex items-center gap-2 cursor-pointer ${
                  isFollowing
                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                    : 'bg-rose-600 hover:bg-rose-500 text-white'
                }`}
              >
                {isFollowing ? (
                  <>
                    <UserCheck className="w-4 h-4" />
                    Following
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    Follow
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Bio & Quick Metrics */}
        <div className="py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7">
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {profile.bio || 'No biography added yet.'}
            </p>
          </div>
          <div className="lg:col-span-5 grid grid-cols-4 gap-3 text-center">
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]">
              <p className="text-lg font-bold font-mono tabular-nums text-slate-950 dark:text-white">
                {stats.totalTracked}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Tracked</p>
            </div>
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]">
              <p className="text-lg font-bold font-mono tabular-nums text-slate-950 dark:text-white">
                {stats.completedCount}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Completed</p>
            </div>
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]">
              <p className="text-lg font-bold font-mono tabular-nums text-slate-950 dark:text-white">
                {stats.totalEpisodesCompleted}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Episodes</p>
            </div>
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824]">
              <p className="text-lg font-bold font-mono tabular-nums text-slate-950 dark:text-white">
                {stats.averageRating > 0 ? stats.averageRating.toFixed(1) : '—'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Avg Score</p>
            </div>
          </div>
        </div>

        {/* Profile Tabs */}
        <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 mb-6 overflow-x-auto">
          {[
            { id: 'overview', label: 'Overview & Favourites' },
            { id: 'list', label: `Public Anime List (${entries.length})` },
            { id: 'collections', label: `Collections (${collections.length})` },
            { id: 'social', label: `Followers & Following (${followers.length + following.length})` },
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

        {tab === 'overview' && (
          <div className="space-y-10">
            {/* Favourite Anime */}
            <section>
              <h2 className="text-lg font-bold text-slate-950 dark:text-white mb-4">
                Favourite Anime & Manga
              </h2>
              {profile.favourites.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No favourites pinned yet.
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-4">
                  {profile.favourites.map((fav) => (
                    <button
                      key={fav.mediaId}
                      type="button"
                      onClick={() => onSelectMedia(fav.mediaId)}
                      className="text-left group cursor-pointer"
                    >
                      <img
                        src={fav.coverImage}
                        alt={fav.title}
                        referrerPolicy="no-referrer"
                        className="aspect-[2/3] w-full rounded-xl object-cover bg-slate-200 dark:bg-slate-800 group-hover:scale-[1.02] transition-transform"
                      />
                      <p className="mt-2 text-xs font-semibold text-slate-900 dark:text-white line-clamp-1">
                        {fav.title}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Currently Watching */}
            <section>
              <h2 className="text-lg font-bold text-slate-950 dark:text-white mb-4">
                Currently Watching ({watchingNow.length})
              </h2>
              {watchingNow.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Not actively watching any titles right now.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {watchingNow.slice(0, 6).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectMedia(item.mediaId)}
                      className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-left hover:border-rose-500/60 cursor-pointer"
                    >
                      <img
                        src={item.coverImage}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="w-12 h-16 rounded-lg object-cover shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {item.title}
                        </p>
                        <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
                          Progress: {item.progress}/{item.totalEpisodes ?? '?'}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Completed Highlights */}
            <section>
              <h2 className="text-lg font-bold text-slate-950 dark:text-white mb-4">
                Recently Completed ({completedList.length})
              </h2>
              {completedList.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No completed titles yet.
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-4">
                  {completedList.slice(0, 6).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectMedia(item.mediaId)}
                      className="text-left cursor-pointer"
                    >
                      <img
                        src={item.coverImage}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="aspect-[2/3] w-full rounded-xl object-cover bg-slate-200 dark:bg-slate-800"
                      />
                      <p className="mt-1.5 text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {item.title}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {item.score > 0 ? `Rated ${item.score}/10` : 'Completed'}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'list' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] overflow-hidden divide-y divide-slate-200 dark:divide-slate-800">
            {entries.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">No entries tracked yet.</p>
            ) : (
              entries.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onSelectMedia(entry.mediaId)}
                  className="w-full p-4 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={entry.coverImage}
                      alt={entry.title}
                      referrerPolicy="no-referrer"
                      className="w-10 h-14 rounded object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {entry.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {formatStatusLabel(entry.status)} · {entry.mediaType}
                      </p>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums text-xs shrink-0">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {entry.score > 0 ? `${entry.score}/10` : '—'}
                    </p>
                    <p className="text-slate-500 dark:text-slate-400">
                      {entry.progress}/{entry.totalEpisodes ?? '?'}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        )}

        {tab === 'collections' && (
          <div className="space-y-4">
            {collections.length === 0 ? (
              <p className="text-sm text-slate-500">No public collections shared.</p>
            ) : (
              collections.map((col) => (
                <div
                  key={col.id}
                  className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-3"
                >
                  <div>
                    <h3 className="text-base font-bold text-slate-950 dark:text-white">
                      {col.name}
                    </h3>
                    {col.description && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {col.description}
                      </p>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    {col.items.map((item) => (
                      <button
                        key={item.mediaId}
                        type="button"
                        onClick={() => onSelectMedia(item.mediaId)}
                        className="text-left cursor-pointer"
                      >
                        <img
                          src={item.coverImage}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="aspect-[2/3] w-full rounded-lg object-cover"
                        />
                        <p className="mt-1 text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                          {item.title}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'social' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-3">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">
                Followers ({followers.length})
              </h3>
              {followers.length === 0 ? (
                <p className="text-xs text-slate-500">No followers yet.</p>
              ) : (
                followers.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onSelectProfile(f.username)}
                    className="w-full flex items-center gap-3 py-2 text-left hover:text-rose-500 cursor-pointer"
                  >
                    <img
                      src={f.avatarUrl || DEFAULT_AVATAR_IMAGE}
                      alt={f.username}
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded-lg object-cover"
                    />
                    <span className="text-sm font-medium text-slate-900 dark:text-white">
                      {f.username}
                    </span>
                  </button>
                ))
              )}
            </div>

            <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-3">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">
                Following ({following.length})
              </h3>
              {following.length === 0 ? (
                <p className="text-xs text-slate-500">Not following anyone yet.</p>
              ) : (
                following.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onSelectProfile(f.username)}
                    className="w-full flex items-center gap-3 py-2 text-left hover:text-rose-500 cursor-pointer"
                  >
                    <img
                      src={f.avatarUrl || DEFAULT_AVATAR_IMAGE}
                      alt={f.username}
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded-lg object-cover"
                    />
                    <span className="text-sm font-medium text-slate-900 dark:text-white">
                      {f.username}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
