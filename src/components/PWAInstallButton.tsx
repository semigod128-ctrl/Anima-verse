import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Download,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  compact?: boolean;
  onAction?: () => void;
}

export function PWAInstallButton({ compact = false, onAction }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, isInIframe, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [platformTab, setPlatformTab] = useState<'ios' | 'android'>(
    isIOS ? 'ios' : isAndroid ? 'android' : 'ios',
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!guideOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGuideOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [guideOpen]);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome !== 'unavailable') {
        onAction?.();
        return;
      }
    }
    setPlatformTab(isIOS ? 'ios' : isAndroid ? 'android' : 'ios');
    setGuideOpen(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label="Install AnimeVerse app on your phone"
        title="Install AnimeVerse app"
        className={
          compact
            ? 'h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer'
            : 'px-3 py-2 inline-flex items-center gap-2 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        <span className={compact ? 'hidden lg:inline' : ''}>Install App</span>
      </button>

      {guideOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-install-title"
            onClick={() => setGuideOpen(false)}
          >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="AnimeVerse icon"
                  className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700"
                />
                <div>
                  <h2
                    id="pwa-install-title"
                    className="font-display text-base font-bold text-slate-950 dark:text-white"
                  >
                    Add AnimeVerse to Home Screen
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Launch full-screen like a native app
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Close install guide"
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {isInIframe && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                  Open this app directly in your phone&apos;s browser (outside preview mode) to
                  install it onto your home screen.
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setPlatformTab('ios')}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    platformTab === 'ios'
                      ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  iPhone / iPad (Safari)
                </button>
                <button
                  type="button"
                  onClick={() => setPlatformTab('android')}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    platformTab === 'android'
                      ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Android (Chrome)
                </button>
              </div>

              {platformTab === 'ios' ? (
                <ol className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-rose-600/15 text-rose-600 dark:text-rose-400 font-mono text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      Open AnimeVerse in <strong>Safari</strong> on your iPhone or iPad.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-rose-600/15 text-rose-600 dark:text-rose-400 font-mono text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span className="flex items-center flex-wrap gap-1.5">
                      Tap the <strong>Share</strong> icon
                      <Share className="w-4 h-4 text-rose-500 inline" />
                      in Safari&apos;s toolbar.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-rose-600/15 text-rose-600 dark:text-rose-400 font-mono text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span className="flex items-center flex-wrap gap-1.5">
                      Scroll down, tap <strong>Add to Home Screen</strong>
                      <PlusSquare className="w-4 h-4 text-rose-500 inline" />, then tap{' '}
                      <strong>Add</strong>.
                    </span>
                  </li>
                </ol>
              ) : (
                <ol className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-rose-600/15 text-rose-600 dark:text-rose-400 font-mono text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      Open AnimeVerse in <strong>Chrome</strong> on your Android phone.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-rose-600/15 text-rose-600 dark:text-rose-400 font-mono text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span className="flex items-center flex-wrap gap-1.5">
                      Tap the <strong>menu</strong> icon
                      <MoreVertical className="w-4 h-4 text-rose-500 inline" />
                      in the top-right corner of Chrome.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-rose-600/15 text-rose-600 dark:text-rose-400 font-mono text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span className="flex items-center flex-wrap gap-1.5">
                      Tap <strong>Add to Home screen</strong> → <strong>Install</strong> (or{' '}
                      <strong>Create shortcut</strong>)
                      <Smartphone className="w-4 h-4 text-rose-500 inline" /> and confirm.
                    </span>
                  </li>
                </ol>
              )}

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      Link Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy App Link
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setGuideOpen(false)}
                  className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>,
          document.body,
        )}
    </>
  );
}
