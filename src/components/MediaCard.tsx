import { useState } from 'react';
import { BookOpen, Check, Film, Plus, Star } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { formatMediaFormat, formatStatusLabel, type MediaSummary } from '../types.ts';

interface MediaCardProps {
  media: MediaSummary;
  onSelect: (mediaId: number) => void;
  onQuickTrack: (media: MediaSummary) => void;
  onReadManga?: (media: MediaSummary) => void;
}

export function MediaCard({ media, onSelect, onQuickTrack, onReadManga }: MediaCardProps) {
  const { myListMap } = useAuth();
  const [imgFailed, setImgFailed] = useState(false);
  const existingEntry = myListMap.get(media.id);

  const countLabel =
    media.type === 'MANGA'
      ? media.chapters
        ? `${media.chapters} ch`
        : 'Manga'
      : media.episodes
        ? `${media.episodes} eps`
        : formatMediaFormat(media.format);

  const displayScore = media.averageScore ? (media.averageScore / 10).toFixed(1) : '—';

  return (
    <article className="group flex flex-col">
      <div className="relative aspect-[2/3] w-full rounded-xl overflow-hidden bg-slate-200 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80">
        <button
          type="button"
          onClick={() => onSelect(media.id)}
          className="block w-full h-full text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-rose-500"
          aria-label={`View details for ${media.title}`}
        >
          {media.coverImage && !imgFailed ? (
            <img
              src={media.coverImage}
              alt={media.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.03]"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-gradient-to-br from-slate-200 via-slate-100 to-slate-200 dark:from-slate-800 dark:via-slate-900 dark:to-slate-950">
              <Film className="w-7 h-7 text-slate-400 dark:text-slate-600 mb-2" />
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400 line-clamp-3">
                {media.title}
              </span>
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/75 via-black/30 to-transparent opacity-90 pointer-events-none" />
          <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between text-xs text-white/95 pointer-events-none">
            <span className="font-mono font-medium tabular-nums inline-flex items-center gap-1">
              <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
              {displayScore}
            </span>
            <span className="text-[11px] font-medium text-white/85 truncate">
              {formatStatusLabel(media.status)}
            </span>
          </div>
        </button>

        {media.type === 'MANGA' && onReadManga && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onReadManga(media);
            }}
            title={`Read ${media.title} in Manga Reader`}
            aria-label={`Read ${media.title}`}
            className="absolute top-2.5 left-2.5 h-8 px-2.5 rounded-lg bg-rose-600/95 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-all duration-150 cursor-pointer shadow-sm"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Read
          </button>
        )}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onQuickTrack(media);
          }}
          title={existingEntry ? `In list: ${formatStatusLabel(existingEntry.status)}` : 'Add to watchlist'}
          aria-label={existingEntry ? `Edit ${media.title} in list` : `Add ${media.title} to list`}
          className={`absolute top-2.5 right-2.5 h-8 w-8 rounded-lg flex items-center justify-center transition-all duration-150 cursor-pointer shadow-sm ${
            existingEntry
              ? 'bg-emerald-600 text-white opacity-100'
              : 'bg-slate-950/80 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-rose-600'
          }`}
        >
          {existingEntry ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
        </button>
      </div>

      <div className="mt-2.5 flex flex-col gap-1">
        <button
          type="button"
          onClick={() => onSelect(media.id)}
          className="text-left text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-rose-600 dark:hover:text-rose-400 transition-colors line-clamp-1 cursor-pointer"
        >
          {media.title}
        </button>
        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
          <span>{media.releaseYear ?? 'TBA'}</span>
          <span aria-hidden="true">·</span>
          <span>{countLabel}</span>
          {existingEntry && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-sans text-emerald-600 dark:text-emerald-400 font-medium">
                {formatStatusLabel(existingEntry.status)}
              </span>
            </>
          )}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
          {media.genres.slice(0, 3).join(', ') || formatMediaFormat(media.format)}
        </p>
      </div>
    </article>
  );
}
