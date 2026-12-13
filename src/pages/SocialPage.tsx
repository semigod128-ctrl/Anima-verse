import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Flag,
  Heart,
  MessageSquare,
  Search,
  Send,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import {
  addActivityComment,
  createActivity,
  createReport,
  deleteActivity,
  getCommunityUsers,
  getFeedActivities,
  toggleActivityLike,
  toggleFollowUser,
} from '../lib/firestoreService.ts';
import {
  DEFAULT_AVATAR_IMAGE,
  type ActivityItem,
  type MediaSummary,
  type PublicUser,
} from '../types.ts';

interface SocialPageProps {
  onSelectMedia: (mediaId: number) => void;
  onSelectProfile: (username: string) => void;
}

interface CommunityMember extends PublicUser {
  trackedCount: number;
  followersCount: number;
  isFollowing: boolean;
}

export function SocialPage({ onSelectMedia, onSelectProfile }: SocialPageProps) {
  const { user, openAuthModal } = useAuth();
  const [scope, setScope] = useState<'all' | 'following' | 'discussions' | 'recommendations'>('all');
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Composer state
  const [kind, setKind] = useState<'post' | 'discussion' | 'recommendation'>('post');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [hasSpoilers, setHasSpoilers] = useState(false);
  const [mediaQuery, setMediaQuery] = useState('');
  const [mediaChoices, setMediaChoices] = useState<MediaSummary[]>([]);
  const [selectedMedia, setSelectedMedia] = useState<MediaSummary | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);

  // Comments & Spoilers
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replySpoilers, setReplySpoilers] = useState<Record<string, boolean>>({});
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());
  const [reportNotice, setReportNotice] = useState<string | null>(null);

  // Members directory
  const [memberQuery, setMemberQuery] = useState('');
  const [members, setMembers] = useState<CommunityMember[]>([]);

  const loadFeed = useCallback(async () => {
    setLoading(true);
    try {
      const items = await getFeedActivities(scope, user?.id);
      setActivities(items);
    } catch {
      setActivities([]);
    } finally {
      setLoading(false);
    }
  }, [scope, user?.id]);

  const loadMembers = useCallback(async () => {
    try {
      const users = await getCommunityUsers(memberQuery.trim(), user?.id);
      setMembers(users);
    } catch {
      setMembers([]);
    }
  }, [memberQuery, user?.id]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadMembers();
    }, 200);
    return () => window.clearTimeout(timer);
  }, [loadMembers]);

  useEffect(() => {
    const q = mediaQuery.trim();
    if (q.length < 2) {
      setMediaChoices([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiRequest<{ items: MediaSummary[] }>(
          `/api/anilist/suggest?q=${encodeURIComponent(q)}`,
        );
        setMediaChoices(res.items.slice(0, 5));
      } catch {
        setMediaChoices([]);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [mediaQuery]);

  const handlePublish = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal('login');
      return;
    }
    setSubmitting(true);
    setComposerError(null);
    try {
      await createActivity(user.id, user, {
        kind,
        title: title.trim(),
        body: body.trim(),
        hasSpoilers,
        mediaRef: selectedMedia
          ? {
              mediaId: selectedMedia.id,
              mediaType: selectedMedia.type,
              title: selectedMedia.title,
              coverImage: selectedMedia.coverImage,
            }
          : undefined,
      });
      setTitle('');
      setBody('');
      setHasSpoilers(false);
      setSelectedMedia(null);
      setMediaQuery('');
      setMediaChoices([]);
      await loadFeed();
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : 'Unable to publish');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLike = async (item: ActivityItem) => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    try {
      const res = await toggleActivityLike(item.id, user.id, user.username, item.userId);
      setActivities((prev) =>
        prev.map((a) =>
          a.id === item.id
            ? {
                ...a,
                viewerLiked: res.liked,
                likesCount: Math.max(0, (a.likesCount ?? a.likes.length) + res.delta),
                likes: res.liked ? [user.id] : [],
              }
            : a,
        ),
      );
    } catch {
      // ignore
    }
  };

  const handleReply = async (e: FormEvent, item: ActivityItem) => {
    e.preventDefault();
    if (!user) {
      openAuthModal('login');
      return;
    }
    const text = (replyDrafts[item.id] ?? '').trim();
    if (!text) return;
    try {
      const comment = await addActivityComment(
        item.id,
        user.id,
        user,
        text,
        Boolean(replySpoilers[item.id]),
        item.userId,
      );
      setActivities((prev) =>
        prev.map((a) => (a.id === item.id ? { ...a, comments: [...a.comments, comment] } : a)),
      );
      setReplyDrafts((prev) => ({ ...prev, [item.id]: '' }));
      setReplySpoilers((prev) => ({ ...prev, [item.id]: false }));
    } catch {
      // ignore
    }
  };

  const handleDeletePost = async (activityId: string) => {
    try {
      await deleteActivity(activityId);
      setActivities((prev) => prev.filter((a) => a.id !== activityId));
    } catch {
      // ignore
    }
  };

  const handleReportPost = async (activityId: string) => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    try {
      await createReport(user.id, user.username, {
        targetType: 'activity',
        targetId: activityId,
        reason: 'Reported from community feed for moderation review.',
      });
      setReportNotice('Post flagged for moderator review.');
      window.setTimeout(() => setReportNotice(null), 2800);
    } catch {
      // ignore
    }
  };

  const handleFollowToggle = async (member: CommunityMember) => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    try {
      const isFollowing = await toggleFollowUser(user, { id: member.id, username: member.username });
      setMembers((prev) =>
        prev.map((m) =>
          m.id === member.id
            ? {
                ...m,
                isFollowing,
                followersCount: Math.max(0, m.followersCount + (isFollowing ? 1 : -1)),
              }
            : m,
        ),
      );
    } catch {
      // ignore
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-16">
      <div className="mb-6">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
          Community & Discussions
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Share episode reactions, launch discussions, recommend hidden gems, and follow fellow fans.
        </p>
      </div>

      {reportNotice && (
        <div className="mb-5 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300">
          {reportNotice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Main Feed Column */}
        <div className="lg:col-span-8 space-y-6">
          {/* Composer */}
          <form
            onSubmit={handlePublish}
            className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-4"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'post', label: 'Status Update' },
                { id: 'discussion', label: 'Discussion Thread' },
                { id: 'recommendation', label: 'Recommendation' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setKind(opt.id as typeof kind)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    kind === opt.id
                      ? 'bg-rose-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {composerError && <p className="text-xs text-rose-500">{composerError}</p>}

            {(kind === 'discussion' || kind === 'recommendation') && (
              <input
                type="text"
                required={kind === 'discussion'}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  kind === 'discussion'
                    ? 'Discussion topic title...'
                    : 'Recommendation headline (e.g. Watch this if you loved Frieren)'
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100"
              />
            )}

            <textarea
              rows={3}
              required
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="What are you watching or reading today?"
              className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100"
            />

            {/* Optional Anime/Manga Attachment */}
            <div className="relative">
              {selectedMedia ? (
                <div className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={selectedMedia.coverImage}
                      alt={selectedMedia.title}
                      referrerPolicy="no-referrer"
                      className="w-8 h-11 rounded object-cover"
                    />
                    <span className="text-xs font-medium text-slate-900 dark:text-white truncate">
                      Attached: {selectedMedia.title}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedMedia(null)}
                    className="text-xs text-rose-500 hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <>
                  <input
                    type="text"
                    value={mediaQuery}
                    onChange={(e) => setMediaQuery(e.target.value)}
                    placeholder="Tag an anime or manga title (optional)..."
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-slate-100"
                  />
                  {mediaChoices.length > 0 && (
                    <div className="mt-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121824] shadow-lg divide-y divide-slate-100 dark:divide-slate-800">
                      {mediaChoices.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setSelectedMedia(m);
                            setMediaQuery('');
                            setMediaChoices([]);
                          }}
                          className="w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <img
                            src={m.coverImage}
                            alt={m.title}
                            referrerPolicy="no-referrer"
                            className="w-7 h-10 rounded object-cover"
                          />
                          <span className="text-xs text-slate-900 dark:text-slate-100 truncate">
                            {m.title} ({m.releaseYear ?? 'TBA'})
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasSpoilers}
                  onChange={(e) => setHasSpoilers(e.target.checked)}
                />
                Mark as spoiler
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="h-9 px-5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {user ? (submitting ? 'Posting...' : 'Publish') : 'Sign in to Post'}
              </button>
            </div>
          </form>

          {/* Scope Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: 'Global Activity' },
              { id: 'following', label: 'Following' },
              { id: 'discussions', label: 'Discussions' },
              { id: 'recommendations', label: 'Recommendations' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setScope(tab.id as typeof scope)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                  scope === tab.id
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                    : 'bg-white dark:bg-[#121824] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Activity Stream */}
          {loading ? (
            <div className="space-y-4">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-36 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
              ))}
            </div>
          ) : activities.length === 0 ? (
            <div className="p-12 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] text-center">
              <p className="text-base font-semibold text-slate-900 dark:text-white">
                No community posts in this feed yet
              </p>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Start a discussion, share a recommendation, or update your watchlist to spark the feed.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {activities.map((item) => {
                const liked = item.viewerLiked ?? (user ? item.likes.includes(user.id) : false);
                const likesTotal = item.likesCount ?? item.likes.length;
                const spoilerHidden = item.hasSpoilers && !revealedIds.has(item.id);
                return (
                  <article
                    key={item.id}
                    className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-4"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={item.author?.avatarUrl || DEFAULT_AVATAR_IMAGE}
                          alt={item.author?.username || 'Member'}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-lg object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-sm">
                            <button
                              type="button"
                              onClick={() => item.author && onSelectProfile(item.author.username)}
                              className="font-semibold text-slate-900 dark:text-white hover:text-rose-500 cursor-pointer"
                            >
                              {item.author?.username ?? 'Member'}
                            </button>
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              · {item.kind.replace('_', ' ')}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                            {new Date(item.createdAt).toLocaleString()}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {user && (user.id === item.userId || user.role === 'admin') && (
                          <button
                            type="button"
                            onClick={() => handleDeletePost(item.id)}
                            aria-label="Delete post"
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-500 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                        {user && user.id !== item.userId && (
                          <button
                            type="button"
                            onClick={() => handleReportPost(item.id)}
                            aria-label="Report post"
                            className="p-1.5 rounded-lg text-slate-500 hover:text-amber-500 cursor-pointer"
                          >
                            <Flag className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {item.title && (
                      <h3 className="text-base font-bold text-slate-950 dark:text-white">
                        {item.title}
                      </h3>
                    )}

                    {item.body &&
                      (spoilerHidden ? (
                        <div className="p-4 rounded-xl bg-slate-100 dark:bg-[#0B0F17] flex items-center justify-between gap-4">
                          <span className="text-xs text-slate-600 dark:text-slate-400">
                            Spoiler warning — hidden by author
                          </span>
                          <button
                            type="button"
                            onClick={() => setRevealedIds((s) => new Set(s).add(item.id))}
                            className="px-3 py-1 rounded-lg bg-slate-900 dark:bg-slate-800 text-white text-xs font-medium cursor-pointer"
                          >
                            Reveal
                          </button>
                        </div>
                      ) : (
                        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                          {item.body}
                        </p>
                      ))}

                    {item.mediaRef && (
                      <button
                        type="button"
                        onClick={() => onSelectMedia(item.mediaRef!.mediaId)}
                        className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] hover:border-rose-500/60 w-full text-left transition-colors cursor-pointer"
                      >
                        <img
                          src={item.mediaRef.coverImage}
                          alt={item.mediaRef.title}
                          referrerPolicy="no-referrer"
                          className="w-10 h-14 rounded object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {item.mediaRef.title}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {item.mediaRef.mediaType} · Open detail page
                          </p>
                        </div>
                      </button>
                    )}

                    {/* Action Bar */}
                    <div className="flex items-center gap-4 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                      <button
                        type="button"
                        onClick={() => handleLike(item)}
                        className={`inline-flex items-center gap-1.5 font-mono tabular-nums cursor-pointer ${
                          liked
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-rose-500'
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
                        {likesTotal}
                      </button>
                      <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        <MessageSquare className="w-4 h-4" />
                        {item.comments.length} replies
                      </span>
                    </div>

                    {/* Comments */}
                    {item.comments.length > 0 && (
                      <div className="space-y-2.5 pl-4 border-l border-slate-200 dark:border-slate-800">
                        {item.comments.map((c) => {
                          const cHidden = c.hasSpoilers && !revealedIds.has(c.id);
                          return (
                            <div key={c.id} className="text-xs space-y-1">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => c.author && onSelectProfile(c.author.username)}
                                  className="font-semibold text-slate-900 dark:text-white hover:text-rose-500 cursor-pointer"
                                >
                                  {c.author?.username ?? 'Member'}
                                </button>
                                <span className="text-slate-400 font-mono">
                                  {new Date(c.createdAt).toLocaleDateString()}
                                </span>
                              </div>
                              {cHidden ? (
                                <button
                                  type="button"
                                  onClick={() => setRevealedIds((s) => new Set(s).add(c.id))}
                                  className="text-rose-500 hover:underline cursor-pointer"
                                >
                                  Spoiler comment hidden — click to reveal
                                </button>
                              ) : (
                                <p className="text-slate-700 dark:text-slate-300">{c.body}</p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Reply Form */}
                    <form onSubmit={(e) => handleReply(e, item)} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={replyDrafts[item.id] ?? ''}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        placeholder="Write a reply..."
                        className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-slate-100"
                      />
                      <label className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1 whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={Boolean(replySpoilers[item.id])}
                          onChange={(e) =>
                            setReplySpoilers((prev) => ({ ...prev, [item.id]: e.target.checked }))
                          }
                        />
                        Spoiler
                      </label>
                      <button
                        type="submit"
                        className="h-9 px-3.5 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-rose-600 text-white text-xs font-medium transition-colors cursor-pointer"
                      >
                        Reply
                      </button>
                    </form>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Community Members Sidebar */}
        <aside className="lg:col-span-4 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-4">
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            Community Members
          </h2>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={memberQuery}
              onChange={(e) => setMemberQuery(e.target.value)}
              placeholder="Find fans by username..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {members.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No registered members found yet. Create an account to appear here.
              </p>
            ) : (
              members.map((member) => (
                <div key={member.id} className="py-3 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onSelectProfile(member.username)}
                    className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                  >
                    <img
                      src={member.avatarUrl || DEFAULT_AVATAR_IMAGE}
                      alt={member.username}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-lg object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate hover:text-rose-500">
                        {member.username}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {member.trackedCount} titles · {member.followersCount} followers
                      </p>
                    </div>
                  </button>

                  {user?.id !== member.id && (
                    <button
                      type="button"
                      onClick={() => handleFollowToggle(member)}
                      className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer ${
                        member.isFollowing
                          ? 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                          : 'bg-rose-600 hover:bg-rose-500 text-white'
                      }`}
                    >
                      {member.isFollowing ? (
                        <>
                          <UserCheck className="w-3.5 h-3.5" />
                          Following
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3.5 h-3.5" />
                          Follow
                        </>
                      )}
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
