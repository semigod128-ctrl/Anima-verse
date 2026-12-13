import { useState, type FormEvent } from 'react';
import { Trash2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { deleteListEntry, upsertListEntry } from '../lib/firestoreService.ts';
import type { ListEntry, ListStatus, MediaSummary } from '../types.ts';

interface ListEditorModalProps {
  media: MediaSummary;
  existingEntry?: ListEntry | null;
  onClose: () => void;
  onSaved: () => void;
}

const STATUS_OPTIONS: Array<{ value: ListStatus; label: string }> = [
  { value: 'watching', label: 'Watching' },
  { value: 'completed', label: 'Completed' },
  { value: 'planning', label: 'Planning to Watch' },
  { value: 'on_hold', label: 'On Hold' },
  { value: 'dropped', label: 'Dropped' },
  { value: 'rewatching', label: 'Rewatching' },
];

export function ListEditorModal({
  media,
  existingEntry,
  onClose,
  onSaved,
}: ListEditorModalProps) {
  const { user, refreshMyList } = useAuth();
  const [status, setStatus] = useState<ListStatus>(existingEntry?.status ?? 'watching');
  const [progress, setProgress] = useState<number>(existingEntry?.progress ?? 0);
  const [score, setScore] = useState<number>(existingEntry?.score ?? 0);
  const [rewatchCount, setRewatchCount] = useState<number>(existingEntry?.rewatchCount ?? 0);
  const [notes, setNotes] = useState<string>(existingEntry?.notes ?? '');
  const [shareActivity, setShareActivity] = useState<boolean>(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totalCount = media.type === 'MANGA' ? media.chapters : media.episodes;
  const unitLabel = media.type === 'MANGA' ? 'Chapters Read' : 'Episodes Watched';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setError(null);
    try {
      await upsertListEntry(user.id, user, {
        mediaId: media.id,
        mediaType: media.type,
        title: media.title,
        coverImage: media.coverImage,
        genres: media.genres,
        studios: media.studios,
        format: media.format,
        totalEpisodes: totalCount,
        duration: media.duration,
        averageScore: media.averageScore,
        releaseYear: media.releaseYear,
        status,
        progress: Math.max(0, Number(progress) || 0),
        score: Math.min(10, Math.max(0, Number(score) || 0)),
        rewatchCount: Math.max(0, Number(rewatchCount) || 0),
        notes,
        shareActivity,
      });
      await refreshMyList();
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update list');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!user) return;
    setSaving(true);
    setError(null);
    try {
      await deleteListEntry(user.id, media.id);
      await refreshMyList();
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove entry');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="list-editor-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3.5 min-w-0">
            {media.coverImage && (
              <img
                src={media.coverImage}
                alt={media.title}
                referrerPolicy="no-referrer"
                className="w-11 h-16 rounded-lg object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
              />
            )}
            <div className="min-w-0">
              <h2
                id="list-editor-title"
                className="text-lg font-semibold text-slate-950 dark:text-white truncate"
              >
                {media.title}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                {media.type} · {media.releaseYear ?? 'TBA'} ·{' '}
                {totalCount ? `${totalCount} ${media.type === 'MANGA' ? 'ch' : 'eps'}` : 'Ongoing'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close list editor"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-sm text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Status
              </span>
              <select
                value={status}
                onChange={(e) => {
                  const next = e.target.value as ListStatus;
                  setStatus(next);
                  if (next === 'completed' && totalCount) {
                    setProgress(totalCount);
                  }
                }}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100"
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Rating (0–10)
              </span>
              <input
                type="number"
                min={0}
                max={10}
                step={0.5}
                value={score}
                onChange={(e) => setScore(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                {unitLabel} {totalCount ? `(of ${totalCount})` : ''}
              </span>
              <input
                type="number"
                min={0}
                max={totalCount ? Math.max(totalCount, 9999) : 9999}
                value={progress}
                onChange={(e) => setProgress(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Rewatch Count
              </span>
              <input
                type="number"
                min={0}
                max={100}
                value={rewatchCount}
                onChange={(e) => setRewatchCount(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>

          <label className="block">
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Personal Notes
            </span>
            <textarea
              rows={3}
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Favourite episode, studio impressions, or reminders..."
              className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100 resize-none"
            />
          </label>

          <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={shareActivity}
              onChange={(e) => setShareActivity(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700 text-rose-600 focus:ring-rose-500"
            />
            Share this update to the community activity feed
          </label>

          <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
            {existingEntry ? (
              <button
                type="button"
                disabled={saving}
                onClick={handleDelete}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                Remove
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Entry'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
