import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-16 lg:bottom-5 left-4 z-50 flex items-center gap-2 rounded-2xl bg-[#121417] dark:bg-[#1E2636] text-white border border-white/10 px-3.5 py-2 text-xs font-semibold shadow-xl"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#F9632B] shrink-0" />
      <span>Offline mode — showing cached campus data</span>
    </div>
  );
}
