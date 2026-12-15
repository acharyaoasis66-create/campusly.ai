import React from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneOff,
  X,
} from 'lucide-react';
import { useAudioCall } from '../contexts/AudioCallContext';
import { Avatar } from './Avatar';

function formatCallDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function AudioCallOverlay() {
  const {
    activeCall,
    isMuted,
    isMinimized,
    elapsedSeconds,
    notice,
    acceptIncomingCall,
    declineIncomingCall,
    endActiveCall,
    toggleMute,
    setMinimized,
    dismissNotice,
  } = useAudioCall();

  if (typeof document === 'undefined') return null;

  const statusLabel = (() => {
    if (!activeCall) return '';
    switch (activeCall.phase) {
      case 'calling':
        return 'Starting call...';
      case 'ringing_out':
        return 'Ringing...';
      case 'incoming':
        return 'Incoming audio call';
      case 'connecting':
        return 'Connecting peer-to-peer audio...';
      case 'connected':
        return formatCallDuration(elapsedSeconds);
      default:
        return '';
    }
  })();

  return createPortal(
    <>
      {/* Non-blocking status/error notice banner */}
      {notice && !activeCall && (
        <div className="fixed top-4 right-4 left-4 sm:left-auto sm:w-[390px] z-[80] rounded-2xl bg-white dark:bg-[#151B28] border border-slate-900/12 dark:border-white/12 shadow-2xl p-4 flex items-start gap-3">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              notice.kind === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400'
                : 'bg-[#2553FF]/10 text-[#2553FF] dark:text-[#7898FF]'
            }`}
          >
            {notice.kind === 'error' ? (
              <AlertCircle className="w-4 h-4" />
            ) : (
              <Phone className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-sm font-bold text-slate-900 dark:text-white">{notice.title}</p>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {notice.detail}
            </p>
          </div>
          <button
            type="button"
            onClick={dismissNotice}
            aria-label="Dismiss call notice"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Minimized Active Call Dock */}
      {activeCall && isMinimized && activeCall.phase !== 'incoming' && (
        <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+76px)] md:bottom-5 right-4 z-[85] rounded-2xl bg-[#11131A] text-white border border-white/15 shadow-2xl px-3.5 py-2.5 flex items-center gap-3 max-w-[calc(100vw-32px)]">
          <button
            type="button"
            onClick={() => setMinimized(false)}
            className="flex items-center gap-2.5 min-w-0 text-left"
          >
            <Avatar src={activeCall.peerAvatarUrl} name={activeCall.peerName} size="sm" />
            <div className="min-w-0">
              <p className="text-xs font-bold truncate max-w-[130px]">{activeCall.peerName}</p>
              <p className="text-[11px] font-mono text-emerald-400 tabular-nums">{statusLabel}</p>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
              className={`min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center transition-colors ${
                isMuted ? 'bg-white text-slate-900' : 'bg-white/12 hover:bg-white/20 text-white'
              }`}
            >
              {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setMinimized(false)}
              aria-label="Expand call window"
              className="min-h-[36px] min-w-[36px] rounded-xl bg-white/12 hover:bg-white/20 text-white flex items-center justify-center"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void endActiveCall()}
              aria-label="End call"
              className="min-h-[36px] min-w-[36px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center"
            >
              <PhoneOff className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Full Incoming or Active Call Modal */}
      {activeCall && (!isMinimized || activeCall.phase === 'incoming') && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Audio call with ${activeCall.peerName}`}
          className="fixed inset-0 z-[90] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-4 pb-[calc(env(safe-area-inset-bottom)+16px)]"
        >
          <div className="w-full max-w-sm rounded-3xl bg-[#11131A] text-white border border-white/12 shadow-2xl overflow-hidden">
            {/* Top bar */}
            <div className="px-5 pt-4 flex items-center justify-between">
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-slate-400">
                Campusly Audio · Free P2P
              </span>
              {activeCall.phase !== 'incoming' && (
                <button
                  type="button"
                  onClick={() => setMinimized(true)}
                  aria-label="Minimize call"
                  className="min-h-[36px] min-w-[36px] rounded-xl hover:bg-white/10 flex items-center justify-center text-slate-300"
                >
                  <Minimize2 className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Center identity & status */}
            <div className="px-6 py-8 flex flex-col items-center text-center space-y-4">
              <div className="relative">
                {(activeCall.phase === 'incoming' ||
                  activeCall.phase === 'ringing_out' ||
                  activeCall.phase === 'connecting') && (
                  <span className="absolute -inset-2.5 rounded-full border-2 border-[#F9632B]/45 animate-ping" />
                )}
                <Avatar
                  src={activeCall.peerAvatarUrl}
                  name={activeCall.peerName}
                  size="xl"
                  className={`relative ring-4 ${
                    activeCall.phase === 'connected'
                      ? 'ring-emerald-500/70'
                      : 'ring-white/15'
                  }`}
                />
              </div>

              <div className="space-y-1">
                <h2 className="font-display text-2xl font-bold tracking-tight">
                  {activeCall.peerName}
                </h2>
                <p
                  className={`text-sm font-medium tabular-nums ${
                    activeCall.phase === 'connected'
                      ? 'font-mono text-emerald-400'
                      : 'text-slate-300'
                  }`}
                >
                  {statusLabel}
                </p>
                {activeCall.phase === 'connected' && isMuted && (
                  <p className="text-xs text-amber-300">Microphone muted</p>
                )}
              </div>
            </div>

            {/* Action Controls */}
            <div className="px-6 pb-7 pt-2">
              {activeCall.phase === 'incoming' ? (
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => void declineIncomingCall()}
                    className="min-h-[52px] rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <PhoneOff className="w-5 h-5" />
                    <span>Decline</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void acceptIncomingCall()}
                    className="min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <Phone className="w-5 h-5" />
                    <span>Accept</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-center gap-4">
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                    className={`min-h-[54px] min-w-[54px] px-5 rounded-2xl font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors ${
                      isMuted
                        ? 'bg-white text-slate-900'
                        : 'bg-white/12 hover:bg-white/20 text-white'
                    }`}
                  >
                    {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                    <span>{isMuted ? 'Unmute' : 'Mute'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void endActiveCall()}
                    aria-label="End audio call"
                    className="min-h-[54px] px-6 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <PhoneOff className="w-5 h-5" />
                    <span>End Call</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>,
    document.body,
  );
}
