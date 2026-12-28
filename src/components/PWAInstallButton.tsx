import { useEffect, useState } from 'react';
import { CheckCircle2, Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useBackButtonClose } from '../lib/backNavigation';
import { hapticTap } from '../lib/haptics';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'rail' | 'settings';
}

export function PWAInstallButton({ variant = 'compact' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  useBackButtonClose(showGuide, () => setShowGuide(false));

  useEffect(() => {
    if (!showGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowGuide(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showGuide]);

  // When already running as an installed standalone app, suppress header/rail prompts
  if (isInstalled) {
    if (variant !== 'settings') return null;
    return (
      <div className="flex items-center gap-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900 rounded-2xl px-4 py-3">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>Campusly is installed and running in app mode on this device.</span>
      </div>
    );
  }

  // For compact/rail slots, render when native install prompt is ready OR on iOS Safari
  if (variant !== 'settings' && !isInstallable && !isIOS) {
    return null;
  }

  const handleClick = async () => {
    hapticTap('light');
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      {variant === 'compact' && (
        <button
          type="button"
          onClick={handleClick}
          className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-xl campus-btn-primary inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{isIOS && !isInstallable ? 'Install on iOS' : 'Install App'}</span>
        </button>
      )}

      {variant === 'rail' && (
        <button
          type="button"
          onClick={handleClick}
          className="w-full min-h-[42px] px-3.5 py-2.5 rounded-2xl border border-indigo-200/80 dark:border-indigo-500/25 bg-indigo-50/90 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100/90 dark:hover:bg-indigo-500/22 text-xs font-semibold flex items-center justify-center gap-2 transition-colors active:scale-[0.98]"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>{isIOS && !isInstallable ? 'Add to Home Screen' : 'Install Campusly App'}</span>
        </button>
      )}

      {variant === 'settings' && (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0 flex-1">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Install Campusly on your device
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Launch Campusly full-screen from your home screen or desktop dock with offline caching.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClick}
            className="min-h-[40px] px-4 py-2 rounded-xl campus-btn-primary text-xs font-semibold flex items-center gap-2 shrink-0"
          >
            {isInstallable ? (
              <>
                <Download className="w-4 h-4" />
                <span>Install App</span>
              </>
            ) : (
              <>
                <Smartphone className="w-4 h-4" />
                <span>{isIOS ? 'Install on iOS' : 'How to Install'}</span>
              </>
            )}
          </button>
        </div>
      )}

      {showGuide && (
        <div
          onClick={() => setShowGuide(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm campus-card campus-modal-enter rounded-[26px] p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
                  {isIOS ? <Share className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
                </span>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {isIOS ? 'Install on iPhone / iPad' : 'Install Campusly App'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install guide"
                className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed list-decimal list-inside">
                <li>
                  Open Campusly in <strong>Safari</strong> if you are viewing it inside an embedded
                  frame.
                </li>
                <li>
                  Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.
                </li>
                <li>
                  Scroll down and tap <strong>Add to Home Screen</strong>, then tap{' '}
                  <strong>Add</strong>.
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed list-decimal list-inside">
                <li>
                  Open Campusly directly in its own browser tab (Chrome, Edge, or Brave).
                </li>
                <li>
                  Click the <strong>Install Campusly</strong> icon in the address bar, or open your
                  browser menu and choose <strong>Install app</strong> /{' '}
                  <strong>Add to Home screen</strong>.
                </li>
                <li>Campusly will launch standalone like a native app with offline support.</li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[42px] rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold active:scale-[0.98] transition-transform"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
