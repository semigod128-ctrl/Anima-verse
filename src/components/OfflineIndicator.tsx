import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl border border-amber-500/30 bg-slate-900/95 text-amber-200 shadow-xl backdrop-blur-md flex items-center gap-2.5 text-xs font-medium max-w-[calc(100vw-2rem)]"
    >
      <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
      <span>You&apos;re offline — showing cached AnimeVerse content</span>
    </div>
  );
}
