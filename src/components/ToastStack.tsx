import { AlertCircle, CheckCircle2, Info, Sparkles, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useToast, type ToastItem } from '../contexts/ToastContext';

function ToastToneIcon({ tone }: { tone: ToastItem['tone'] }) {
  if (tone === 'success') {
    return <CheckCircle2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400 shrink-0" />;
  }
  if (tone === 'error') {
    return <AlertCircle className="w-4 h-4 text-rose-500 dark:text-rose-400 shrink-0" />;
  }
  if (tone === 'info') {
    return <Info className="w-4 h-4 text-indigo-500 dark:text-indigo-400 shrink-0" />;
  }
  return <Sparkles className="w-4 h-4 text-[#FF5A36] shrink-0" />;
}

export function ToastStack() {
  const { toasts, dismissToast, pauseToast, resumeToast } = useToast();

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+5.4rem)] lg:bottom-6 left-1/2 -translate-x-1/2 lg:left-auto lg:translate-x-0 lg:right-6 z-[70] w-[calc(100vw-1.5rem)] max-w-[360px] flex flex-col gap-2 pointer-events-none"
    >
      <AnimatePresence initial={false} mode="popLayout">
        {toasts.map((item, idx) => {
          const depthFromFront = toasts.length - 1 - idx;
          const depthScale = Math.max(0.94, 1 - depthFromFront * 0.02);
          const toneBorder =
            item.tone === 'error'
              ? 'border-rose-500/25 dark:border-rose-400/25'
              : item.tone === 'success'
                ? 'border-emerald-500/25 dark:border-emerald-400/25'
                : 'border-slate-900/10 dark:border-white/12';

          return (
            <motion.div
              key={item.id}
              layout
              role="status"
              data-no-flip-swipe
              initial={{ opacity: 0, y: 18, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: depthScale }}
              exit={{ opacity: 0, y: 10, scale: 0.92, transition: { duration: 0.16 } }}
              transition={{ type: 'spring', stiffness: 460, damping: 32, mass: 0.7 }}
              drag="x"
              dragConstraints={{ left: -140, right: 180 }}
              dragElastic={0.22}
              dragMomentum={false}
              onDragEnd={(_, info) => {
                if (Math.abs(info.offset.x) > 68 || Math.abs(info.velocity.x) > 420) {
                  dismissToast(item.id);
                }
              }}
              onMouseEnter={() => pauseToast(item.id)}
              onMouseLeave={() => resumeToast(item.id)}
              onTouchStart={() => pauseToast(item.id)}
              onTouchEnd={() => resumeToast(item.id)}
              onTouchCancel={() => resumeToast(item.id)}
              className={`pointer-events-auto campus-gpu-layer rounded-2xl bg-white/95 dark:bg-[#121826]/95 backdrop-blur-xl border ${toneBorder} shadow-[0_14px_34px_-12px_rgba(15,23,42,0.28)] dark:shadow-[0_18px_40px_-12px_rgba(0,0,0,0.75)] px-3.5 py-2.5 flex items-center gap-2.5 touch-pan-y select-none cursor-grab active:cursor-grabbing`}
            >
              <ToastToneIcon tone={item.tone} />

              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold text-[#0F172A] dark:text-white leading-snug truncate">
                  {item.title}
                </p>
                {item.description && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug line-clamp-2 mt-0.5">
                    {item.description}
                  </p>
                )}
              </div>

              {item.action && (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    item.action?.onClick();
                    dismissToast(item.id);
                  }}
                  className="min-h-[30px] px-2.5 py-1 rounded-xl bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-[11px] font-bold hover:opacity-90 transition-opacity shrink-0 cursor-pointer whitespace-nowrap"
                >
                  {item.action.label}
                </button>
              )}

              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => dismissToast(item.id)}
                aria-label="Dismiss alert"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.08] transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
