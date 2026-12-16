import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowLeftRight,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorOff,
  MonitorUp,
  Phone,
  PhoneOff,
  RotateCcw,
  SwitchCamera,
  Video,
  VideoOff,
  WifiOff,
  X,
} from 'lucide-react';
import { useAudioCall } from '../contexts/AudioCallContext';
import { Avatar } from './Avatar';

function formatCallDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface VideoFeedProps {
  stream: MediaStream | null;
  mediaVersion: number;
  mirrored?: boolean;
  className?: string;
  label: string;
}

function VideoFeed({
  stream,
  mediaVersion,
  mirrored = false,
  className = '',
  label,
}: VideoFeedProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (stream) {
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      void el.play().catch(() => {
        // Autoplay fallback handled by user click gesture
      });
    } else {
      el.srcObject = null;
    }
  }, [stream, mediaVersion]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted
      aria-label={label}
      className={`${className} ${mirrored ? '-scale-x-100' : ''}`}
    />
  );
}

export function AudioCallOverlay() {
  const {
    activeCall,
    localStream,
    remoteStream,
    localScreenStream,
    remoteScreenStream,
    localMediaVersion,
    remoteMediaVersion,
    screenMediaVersion,
    isMuted,
    isCameraOff,
    isRemoteCameraOff,
    isRemoteAudioOnly,
    isRemoteMuted,
    hasRemoteVideo,
    isScreenSharing,
    isRemoteScreenSharing,
    isScreenShareSupported,
    facingMode,
    canSwitchCamera,
    isSwitchingCamera,
    isMinimized,
    elapsedSeconds,
    notice,
    acceptIncomingCall,
    declineIncomingCall,
    endActiveCall,
    toggleMute,
    toggleCamera,
    switchCamera,
    startScreenShare,
    stopScreenShare,
    switchToAudioOnly,
    retryFailedCall,
    dismissActiveCall,
    setMinimized,
    dismissNotice,
  } = useAudioCall();

  const [pipCorner, setPipCorner] = useState<'bottom-right' | 'top-right'>('bottom-right');
  const [stageFocus, setStageFocus] = useState<'screen' | 'camera'>('screen');

  const anyScreenSharing = Boolean(isScreenSharing || isRemoteScreenSharing);

  useEffect(() => {
    if (anyScreenSharing) {
      setStageFocus('screen');
    }
  }, [anyScreenSharing]);

  if (typeof document === 'undefined') return null;

  const isVideoMode = activeCall?.mode === 'video';
  const isTerminalPhase = activeCall?.phase === 'failed' || activeCall?.phase === 'ended';

  const statusLabel = (() => {
    if (!activeCall) return '';
    const mediaWord = activeCall.mode === 'video' ? 'video' : 'audio';
    switch (activeCall.phase) {
      case 'calling':
        return `Starting ${mediaWord} call...`;
      case 'ringing_out':
        return 'Ringing...';
      case 'incoming':
        return activeCall.callType === 'video' ? 'Incoming video call' : 'Incoming audio call';
      case 'connecting':
        return `Connecting peer-to-peer ${mediaWord}...`;
      case 'reconnecting':
        return 'Reconnecting...';
      case 'connected':
        return formatCallDuration(elapsedSeconds);
      case 'failed':
        return 'Connection failed';
      case 'ended':
        return 'Call ended';
      default:
        return '';
    }
  })();

  const showRemoteVideoFeed =
    Boolean(remoteStream) &&
    hasRemoteVideo &&
    !isRemoteCameraOff &&
    !isRemoteAudioOnly &&
    (activeCall?.phase === 'connected' || activeCall?.phase === 'reconnecting');

  const remoteFallbackMessage = (() => {
    if (!activeCall) return '';
    if (activeCall.phase === 'calling') return 'Requesting connection...';
    if (activeCall.phase === 'ringing_out') return 'Waiting for answer...';
    if (activeCall.phase === 'connecting') return 'Establishing encrypted peer-to-peer video...';
    if (activeCall.phase === 'reconnecting') return 'Network interrupted — attempting to reconnect...';
    if (isRemoteAudioOnly) return `${activeCall.peerName} switched to audio only`;
    if (isRemoteCameraOff) return `${activeCall.peerName} turned off their camera`;
    return 'Waiting for video feed...';
  })();

  const showLocalVideoFeed = Boolean(localStream) && !isCameraOff && isVideoMode;
  const activeScreenStream = isRemoteScreenSharing
    ? remoteScreenStream
    : isScreenSharing
      ? localScreenStream
      : null;
  const showScreenAsPrimary = Boolean(anyScreenSharing && activeScreenStream && stageFocus === 'screen');
  const screenSharerText = isRemoteScreenSharing
    ? `${activeCall?.peerName || 'Participant'} is sharing their screen`
    : 'You are sharing your screen';

  return createPortal(
    <>
      {/* Non-blocking status/error notice banner */}
      {notice && !activeCall && (
        <div className="fixed top-4 right-4 left-4 sm:left-auto sm:w-[400px] z-[80] rounded-2xl bg-white dark:bg-[#151B28] border border-slate-900/12 dark:border-white/12 shadow-2xl p-4 flex items-start gap-3">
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
            className="min-h-[32px] min-w-[32px] rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Minimized Active Call Dock */}
      {activeCall && isMinimized && activeCall.phase !== 'incoming' && !isTerminalPhase && (
        <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+76px)] md:bottom-5 right-4 z-[85] rounded-2xl bg-[#11131A] text-white border border-white/15 shadow-2xl p-2.5 flex items-center gap-3 max-w-[calc(100vw-32px)]">
          <button
            type="button"
            onClick={() => setMinimized(false)}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
          >
            {isVideoMode && showRemoteVideoFeed ? (
              <div className="w-16 h-12 rounded-xl overflow-hidden bg-black border border-white/15 shrink-0">
                <VideoFeed
                  stream={remoteStream}
                  mediaVersion={remoteMediaVersion}
                  label={`Minimized video from ${activeCall.peerName}`}
                  className="w-full h-full object-cover"
                />
              </div>
            ) : (
              <Avatar src={activeCall.peerAvatarUrl} name={activeCall.peerName} size="sm" />
            )}
            <div className="min-w-0 pr-1">
              <p className="text-xs font-bold truncate max-w-[128px]">{activeCall.peerName}</p>
              <p
                className={`text-[11px] font-mono tabular-nums ${
                  activeCall.phase === 'reconnecting'
                    ? 'text-amber-300'
                    : activeCall.phase === 'connected'
                      ? 'text-emerald-400'
                      : 'text-slate-300'
                }`}
              >
                {statusLabel}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
              className={`min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                isMuted ? 'bg-white text-slate-900' : 'bg-white/12 hover:bg-white/20 text-white'
              }`}
            >
              {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            {isVideoMode && (
              <button
                type="button"
                onClick={() => void toggleCamera()}
                aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
                className={`min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                  isCameraOff
                    ? 'bg-white text-slate-900'
                    : 'bg-white/12 hover:bg-white/20 text-white'
                }`}
              >
                {isCameraOff ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMinimized(false)}
              aria-label="Expand call window"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-white/12 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void endActiveCall()}
              aria-label="End call"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Full Modal / Video Call Stage */}
      {activeCall && (!isMinimized || activeCall.phase === 'incoming' || isTerminalPhase) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${activeCall.mode === 'video' ? 'Video' : 'Audio'} call with ${activeCall.peerName}`}
          className={`fixed inset-0 z-[90] flex justify-center ${
            isVideoMode && activeCall.phase !== 'incoming' && !isTerminalPhase
              ? 'bg-black sm:bg-black/80 sm:backdrop-blur-sm items-stretch sm:items-center sm:p-5'
              : 'bg-black/65 backdrop-blur-sm items-end sm:items-center p-4 pb-[calc(env(safe-area-inset-bottom)+16px)]'
          }`}
        >
          {/* 1. FAILED STATE CARD */}
          {activeCall.phase === 'failed' ? (
            <div className="w-full max-w-md rounded-3xl bg-[#11131A] text-white border border-white/12 shadow-2xl overflow-hidden">
              <div className="px-6 pt-5 flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-rose-300">
                  Connection Failed · P2P STUN
                </span>
                <button
                  type="button"
                  onClick={dismissActiveCall}
                  aria-label="Close failed call dialog"
                  className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-6 py-6 flex flex-col items-center text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
                  <WifiOff className="w-6 h-6" />
                </div>

                <div className="space-y-2">
                  <h2 className="font-display text-xl font-bold tracking-tight">
                    {activeCall.failureTitle || 'Call connection failed'}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    {activeCall.failureDetail ||
                      'Peer-to-peer connection could not be completed on this network. A restrictive firewall or NAT may require switching networks.'}
                  </p>
                </div>
              </div>

              <div className="px-6 pb-6 pt-1 space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => void retryFailedCall()}
                    className="min-h-[48px] rounded-2xl bg-white text-slate-900 hover:bg-slate-100 font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Retry</span>
                  </button>
                  <button
                    type="button"
                    onClick={dismissActiveCall}
                    className="min-h-[48px] rounded-2xl bg-white/10 hover:bg-white/18 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>Close</span>
                  </button>
                </div>
                {activeCall.callType === 'video' && (
                  <button
                    type="button"
                    onClick={() => void retryFailedCall('audio')}
                    className="w-full min-h-[44px] rounded-2xl border border-white/15 hover:bg-white/8 text-slate-200 font-medium text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Phone className="w-4 h-4" />
                    <span>Try audio-only call instead</span>
                  </button>
                )}
              </div>
            </div>
          ) : activeCall.phase === 'ended' ? (
            /* 2. ENDED STATE BRIEF CARD */
            <div className="w-full max-w-sm rounded-3xl bg-[#11131A] text-white border border-white/12 shadow-2xl overflow-hidden">
              <div className="px-6 py-7 flex flex-col items-center text-center space-y-4">
                <Avatar
                  src={activeCall.peerAvatarUrl}
                  name={activeCall.peerName}
                  size="lg"
                  className="ring-2 ring-white/15"
                />
                <div className="space-y-1">
                  <h2 className="font-display text-xl font-bold tracking-tight">
                    {activeCall.peerName}
                  </h2>
                  <p className="text-sm text-slate-300">
                    {activeCall.endedDetail || 'Call ended.'}
                  </p>
                  {elapsedSeconds > 0 && (
                    <p className="font-mono text-xs text-slate-400 tabular-nums">
                      Duration · {formatCallDuration(elapsedSeconds)}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={dismissActiveCall}
                  className="min-h-[44px] px-6 rounded-2xl bg-white/12 hover:bg-white/20 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          ) : activeCall.phase === 'incoming' ? (
            /* 3. INCOMING AUDIO OR VIDEO CALL MODAL */
            <div className="w-full max-w-sm rounded-3xl bg-[#11131A] text-white border border-white/12 shadow-2xl overflow-hidden">
              <div className="px-5 pt-4 flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-slate-400">
                  {activeCall.callType === 'video'
                    ? 'Campusly Video · Free P2P'
                    : 'Campusly Audio · Free P2P'}
                </span>
              </div>

              <div className="px-6 py-8 flex flex-col items-center text-center space-y-4">
                <Avatar
                  src={activeCall.peerAvatarUrl}
                  name={activeCall.peerName}
                  size="xl"
                  className="ring-4 ring-white/15"
                />
                <div className="space-y-1">
                  <h2 className="font-display text-2xl font-bold tracking-tight">
                    {activeCall.peerName}
                  </h2>
                  <p className="text-sm font-medium text-slate-300">{statusLabel}</p>
                </div>
              </div>

              <div className="px-6 pb-7 pt-1 space-y-2.5">
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => void declineIncomingCall()}
                    className="min-h-[52px] rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <PhoneOff className="w-5 h-5" />
                    <span>Decline</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void acceptIncomingCall(activeCall.callType === 'video' ? 'video' : 'audio')
                    }
                    className="min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    {activeCall.callType === 'video' ? (
                      <Video className="w-5 h-5" />
                    ) : (
                      <Phone className="w-5 h-5" />
                    )}
                    <span>Accept</span>
                  </button>
                </div>

                {activeCall.callType === 'video' && (
                  <button
                    type="button"
                    onClick={() => void acceptIncomingCall('audio')}
                    className="w-full min-h-[44px] rounded-2xl bg-white/8 hover:bg-white/15 text-slate-200 font-medium text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Phone className="w-4 h-4" />
                    <span>Answer with audio only</span>
                  </button>
                )}
              </div>
            </div>
          ) : isVideoMode ? (
            /* 4. ACTIVE VIDEO CALL STAGE (Responsive Mobile Fullscreen + Desktop Theater) */
            <div className="relative w-full h-[100dvh] sm:h-[min(86vh,760px)] sm:max-w-5xl sm:rounded-3xl bg-[#0B0E15] text-white sm:border sm:border-white/12 shadow-2xl overflow-hidden flex flex-col">
              {/* Main Video / Shared Screen Canvas */}
              <div className="relative flex-1 w-full h-full bg-[#0D1017] overflow-hidden">
                {showScreenAsPrimary ? (
                  <div className="w-full h-full bg-[#06080D] flex items-center justify-center">
                    <VideoFeed
                      stream={activeScreenStream}
                      mediaVersion={screenMediaVersion}
                      label={screenSharerText}
                      className="w-full h-full object-contain"
                    />
                  </div>
                ) : showRemoteVideoFeed ? (
                  <VideoFeed
                    stream={remoteStream}
                    mediaVersion={remoteMediaVersion}
                    label={`Live video from ${activeCall.peerName}`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center px-6 text-center space-y-4">
                    <Avatar
                      src={activeCall.peerAvatarUrl}
                      name={activeCall.peerName}
                      size="xl"
                      className={`ring-4 ${
                        activeCall.phase === 'reconnecting'
                          ? 'ring-amber-400/60'
                          : activeCall.phase === 'connected'
                            ? 'ring-emerald-500/60'
                            : 'ring-white/15'
                      }`}
                    />
                    <div className="space-y-1.5 max-w-sm">
                      <h2 className="font-display text-2xl font-bold tracking-tight">
                        {activeCall.peerName}
                      </h2>
                      <p
                        className={`text-sm ${
                          activeCall.phase === 'reconnecting'
                            ? 'text-amber-300 font-medium'
                            : 'text-slate-300'
                        }`}
                      >
                        {remoteFallbackMessage}
                      </p>
                    </div>
                  </div>
                )}

                {/* Top Overlay Bar */}
                <div className="pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-black/80 via-black/40 to-transparent px-4 sm:px-6 pt-[calc(env(safe-area-inset-top)+14px)] sm:pt-5 pb-10 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-display text-base sm:text-lg font-bold tracking-tight truncate">
                        {activeCall.peerName}
                      </h2>
                      <div className="flex items-center flex-wrap gap-x-2.5 gap-y-0.5 text-xs font-mono tabular-nums">
                        <span
                          className={
                            activeCall.phase === 'reconnecting'
                              ? 'text-amber-300'
                              : activeCall.phase === 'connected'
                                ? 'text-emerald-400'
                                : 'text-slate-300'
                          }
                        >
                          {activeCall.phase === 'reconnecting' ? 'Reconnecting...' : statusLabel}
                        </span>
                        <span className="text-white/35">·</span>
                        <span className="text-slate-300 uppercase tracking-[0.08em] text-[10px]">
                          {anyScreenSharing ? 'Screen Share' : 'P2P Video'}
                        </span>
                        {isRemoteMuted && activeCall.phase === 'connected' && (
                          <>
                            <span className="text-white/35">·</span>
                            <span className="text-amber-300 inline-flex items-center gap-1">
                              <MicOff className="w-3 h-3" />
                              Muted
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setMinimized(true)}
                      aria-label="Minimize video call"
                      className="pointer-events-auto min-h-[44px] min-w-[44px] rounded-xl bg-black/45 hover:bg-black/65 border border-white/15 flex items-center justify-center text-white transition-colors cursor-pointer shrink-0"
                    >
                      <Minimize2 className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Active Screen-Sharing Indicator Banner + View Switcher */}
                  {anyScreenSharing && (
                    <div className="pointer-events-auto inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-2xl bg-[#111520]/90 border border-white/15 backdrop-blur-md shadow-lg text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                        <MonitorUp className="w-3.5 h-3.5 shrink-0" />
                        <span>{screenSharerText}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setStageFocus((cur) => (cur === 'screen' ? 'camera' : 'screen'))
                        }
                        className="px-2.5 py-1 rounded-xl bg-white/12 hover:bg-white/22 text-white font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <ArrowLeftRight className="w-3 h-3" />
                        <span>
                          {stageFocus === 'screen' ? 'Camera view' : 'Screen view'}
                        </span>
                      </button>
                      {isScreenSharing && (
                        <button
                          type="button"
                          onClick={() => void stopScreenShare()}
                          className="px-2.5 py-1 rounded-xl bg-[#F9632B] hover:bg-[#E05320] text-white font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <MonitorOff className="w-3 h-3" />
                          <span>Stop sharing</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Floating Picture-in-Picture Window (Camera during Screen Share, or Screen preview when viewing Camera, or Self-view normally) */}
                {anyScreenSharing ? (
                  <button
                    type="button"
                    onClick={() =>
                      setStageFocus((cur) => (cur === 'screen' ? 'camera' : 'screen'))
                    }
                    aria-label={
                      stageFocus === 'screen'
                        ? 'Switch main view to camera'
                        : 'Switch main view to shared screen'
                    }
                    title={
                      stageFocus === 'screen'
                        ? 'Click to focus camera'
                        : 'Click to focus shared screen'
                    }
                    className={`absolute right-3 sm:right-5 z-20 w-[124px] h-[94px] sm:w-[208px] sm:h-[132px] rounded-2xl overflow-hidden border border-white/25 bg-[#151A25] shadow-2xl transition-all hover:scale-[1.02] cursor-pointer ${
                      pipCorner === 'bottom-right'
                        ? 'bottom-[calc(env(safe-area-inset-bottom)+104px)] sm:bottom-24'
                        : 'top-[calc(env(safe-area-inset-top)+116px)] sm:top-28'
                    }`}
                  >
                    {stageFocus === 'screen' ? (
                      isRemoteScreenSharing ? (
                        showRemoteVideoFeed ? (
                          <VideoFeed
                            stream={remoteStream}
                            mediaVersion={remoteMediaVersion}
                            label={`${activeCall.peerName}'s camera`}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-slate-300 px-2">
                            <Avatar
                              src={activeCall.peerAvatarUrl}
                              name={activeCall.peerName}
                              size="sm"
                            />
                            <span className="text-[11px] font-medium truncate max-w-full">
                              {activeCall.peerName}
                            </span>
                          </div>
                        )
                      ) : showLocalVideoFeed ? (
                        <VideoFeed
                          stream={localStream}
                          mediaVersion={localMediaVersion}
                          mirrored={facingMode === 'user'}
                          label="Your camera preview"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-slate-300 px-2">
                          <VideoOff className="w-4 h-4 text-slate-400" />
                          <span className="text-[11px] font-medium">Camera off</span>
                        </div>
                      )
                    ) : activeScreenStream ? (
                      <VideoFeed
                        stream={activeScreenStream}
                        mediaVersion={screenMediaVersion}
                        label="Shared screen preview"
                        className="w-full h-full object-contain bg-black"
                      />
                    ) : null}

                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2.5 py-1.5 flex items-center justify-between text-[11px] font-medium text-white">
                      <span className="truncate">
                        {stageFocus === 'screen'
                          ? isRemoteScreenSharing
                            ? activeCall.peerName
                            : 'Your camera'
                          : 'Shared screen'}
                      </span>
                      <ArrowLeftRight className="w-3 h-3 shrink-0 opacity-80" />
                    </div>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setPipCorner((c) => (c === 'bottom-right' ? 'top-right' : 'bottom-right'))
                    }
                    aria-label="Move self-view preview position"
                    title="Tap to move preview"
                    className={`absolute right-3 sm:right-5 z-20 w-[108px] h-[150px] sm:w-[184px] sm:h-[124px] rounded-2xl overflow-hidden border border-white/25 bg-[#151A25] shadow-2xl transition-all cursor-pointer ${
                      pipCorner === 'bottom-right'
                        ? 'bottom-[calc(env(safe-area-inset-bottom)+104px)] sm:bottom-24'
                        : 'top-[calc(env(safe-area-inset-top)+72px)] sm:top-20'
                    }`}
                  >
                    {showLocalVideoFeed ? (
                      <VideoFeed
                        stream={localStream}
                        mediaVersion={localMediaVersion}
                        mirrored={facingMode === 'user'}
                        label="Your camera preview"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-slate-300 px-2">
                        <VideoOff className="w-5 h-5 text-slate-400" />
                        <span className="text-[11px] font-medium">Camera off</span>
                      </div>
                    )}

                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-2.5 py-1.5 flex items-center justify-between text-[11px] font-medium text-white">
                      <span>You</span>
                      {isMuted && <MicOff className="w-3.5 h-3.5 text-amber-300" />}
                    </div>
                  </button>
                )}

                {/* Bottom Video Call Controls */}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-3 sm:px-6 pt-12 pb-[calc(env(safe-area-inset-bottom)+18px)] sm:pb-6">
                  <div className="mx-auto max-w-xl flex items-center justify-center gap-2 sm:gap-3">
                    {/* Mute / Unmute */}
                    <button
                      type="button"
                      onClick={toggleMute}
                      aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                      aria-pressed={isMuted}
                      title={isMuted ? 'Unmute' : 'Mute'}
                      className={`min-h-[50px] min-w-[50px] sm:px-4 rounded-2xl font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                        isMuted
                          ? 'bg-white text-slate-900'
                          : 'bg-white/14 hover:bg-white/24 text-white border border-white/10'
                      }`}
                    >
                      {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                      <span className="hidden sm:inline">{isMuted ? 'Unmute' : 'Mute'}</span>
                    </button>

                    {/* Camera On / Off */}
                    <button
                      type="button"
                      onClick={() => void toggleCamera()}
                      aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
                      aria-pressed={isCameraOff}
                      title={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
                      className={`min-h-[50px] min-w-[50px] sm:px-4 rounded-2xl font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                        isCameraOff
                          ? 'bg-white text-slate-900'
                          : 'bg-white/14 hover:bg-white/24 text-white border border-white/10'
                      }`}
                    >
                      {isCameraOff ? (
                        <VideoOff className="w-5 h-5" />
                      ) : (
                        <Video className="w-5 h-5" />
                      )}
                      <span className="hidden sm:inline">
                        {isCameraOff ? 'Cam Off' : 'Camera'}
                      </span>
                    </button>

                    {/* Share / Stop Screen */}
                    <button
                      type="button"
                      disabled={!isScreenShareSupported || activeCall.phase !== 'connected'}
                      onClick={() =>
                        void (isScreenSharing ? stopScreenShare() : startScreenShare())
                      }
                      aria-label={isScreenSharing ? 'Stop sharing screen' : 'Share your screen'}
                      aria-pressed={isScreenSharing}
                      title={
                        !isScreenShareSupported
                          ? 'Screen sharing is not supported on this browser'
                          : isScreenSharing
                            ? 'Stop sharing screen'
                            : 'Share screen, window, or browser tab'
                      }
                      className={`min-h-[50px] min-w-[50px] sm:px-4 rounded-2xl font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
                        isScreenSharing
                          ? 'bg-[#F9632B] hover:bg-[#E05320] text-white'
                          : 'bg-white/14 hover:bg-white/24 text-white border border-white/10'
                      }`}
                    >
                      {isScreenSharing ? (
                        <MonitorOff className="w-5 h-5" />
                      ) : (
                        <MonitorUp className="w-5 h-5" />
                      )}
                      <span className="hidden sm:inline">
                        {isScreenSharing ? 'Stop Share' : 'Share'}
                      </span>
                    </button>

                    {/* Switch Front/Rear Camera (only on multi-camera devices when camera is active) */}
                    {canSwitchCamera && !isCameraOff && (
                      <button
                        type="button"
                        disabled={isSwitchingCamera}
                        onClick={() => void switchCamera()}
                        aria-label="Switch front or rear camera"
                        title="Switch camera"
                        className="min-h-[50px] min-w-[50px] sm:px-4 rounded-2xl bg-white/14 hover:bg-white/24 disabled:opacity-50 text-white border border-white/10 font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        {isSwitchingCamera ? (
                          <Loader2 className="w-5 h-5 animate-spin" />
                        ) : (
                          <SwitchCamera className="w-5 h-5" />
                        )}
                        <span className="hidden md:inline">Flip</span>
                      </button>
                    )}

                    {/* Switch to Audio Only (no disconnect) */}
                    <button
                      type="button"
                      onClick={() => void switchToAudioOnly()}
                      aria-label="Switch to audio only without disconnecting"
                      title="Switch to audio only"
                      className="min-h-[50px] min-w-[50px] sm:px-4 rounded-2xl bg-white/14 hover:bg-white/24 text-white border border-white/10 font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Phone className="w-5 h-5" />
                      <span className="hidden sm:inline">Audio Only</span>
                    </button>

                    {/* End Call */}
                    <button
                      type="button"
                      onClick={() => void endActiveCall()}
                      aria-label="End video call"
                      title="End call"
                      className="min-h-[50px] min-w-[56px] sm:px-5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <PhoneOff className="w-5 h-5" />
                      <span className="hidden sm:inline">End</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* 5. ACTIVE AUDIO CALL MODAL (Preserved & Upgraded with Reconnecting / Audio-Only Downgrade Notice) */
            <div className="w-full max-w-sm rounded-3xl bg-[#11131A] text-white border border-white/12 shadow-2xl overflow-hidden">
              <div className="px-5 pt-4 flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-slate-400">
                  Campusly Audio · Free P2P
                </span>
                <button
                  type="button"
                  onClick={() => setMinimized(true)}
                  aria-label="Minimize call"
                  className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
                >
                  <Minimize2 className="w-4 h-4" />
                </button>
              </div>

              <div className="px-6 py-8 flex flex-col items-center text-center space-y-4">
                <Avatar
                  src={activeCall.peerAvatarUrl}
                  name={activeCall.peerName}
                  size="xl"
                  className={`ring-4 ${
                    activeCall.phase === 'reconnecting'
                      ? 'ring-amber-400/70'
                      : activeCall.phase === 'connected'
                        ? 'ring-emerald-500/70'
                        : 'ring-white/15'
                  }`}
                />

                <div className="space-y-1">
                  <h2 className="font-display text-2xl font-bold tracking-tight">
                    {activeCall.peerName}
                  </h2>
                  <p
                    className={`text-sm font-medium tabular-nums ${
                      activeCall.phase === 'reconnecting'
                        ? 'text-amber-300'
                        : activeCall.phase === 'connected'
                          ? 'font-mono text-emerald-400'
                          : 'text-slate-300'
                    }`}
                  >
                    {statusLabel}
                  </p>
                  {activeCall.callType === 'video' && (
                    <p className="text-xs text-slate-400">Audio-only mode · camera off</p>
                  )}
                  {activeCall.phase === 'connected' && isMuted && (
                    <p className="text-xs text-amber-300">Microphone muted</p>
                  )}
                  {activeCall.phase === 'connected' && isRemoteMuted && (
                    <p className="text-xs text-slate-400">{activeCall.peerName} is muted</p>
                  )}
                </div>
              </div>

              <div className="px-6 pb-7 pt-2">
                <div className="flex items-center justify-center gap-4">
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                    aria-pressed={isMuted}
                    className={`min-h-[54px] min-w-[54px] px-5 rounded-2xl font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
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
                    className="min-h-[54px] px-6 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <PhoneOff className="w-5 h-5" />
                    <span>End Call</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </>,
    document.body,
  );
}
