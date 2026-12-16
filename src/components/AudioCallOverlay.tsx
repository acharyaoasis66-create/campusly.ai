import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowLeftRight,
  Columns2,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorOff,
  MonitorUp,
  PenTool,
  Phone,
  PhoneOff,
  RotateCcw,
  Smartphone,
  SwitchCamera,
  Video,
  VideoOff,
  WifiOff,
  X,
} from 'lucide-react';
import { useAudioCall } from '../contexts/AudioCallContext';
import { hapticTap } from '../lib/haptics';
import { Avatar } from './Avatar';
import { MobileScreenPresenter, type MobilePresenterMode } from './MobileScreenPresenter';

type VideoStageMode = 'remote_screen' | 'local_screen' | 'split_screens' | 'camera';

function formatCallDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getFirstName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return 'Peer';
  return trimmed.split(/\s+/)[0] || trimmed;
}

/**
 * Lightweight Web Audio API speech level monitor (~18fps) to drive organic
 * voice-reactive rings around the peer avatar during audio / camera-off calls.
 */
function useAudioLevel(stream: MediaStream | null, enabled: boolean): number {
  const [level, setLevel] = useState(0);

  useEffect(() => {
    if (!enabled || !stream) {
      setLevel(0);
      return;
    }
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      setLevel(0);
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    let ctx: AudioContext | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let analyser: AnalyserNode | null = null;
    let timerId: number | null = null;
    let cancelled = false;

    try {
      ctx = new AudioCtx();
      source = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      const samples = new Uint8Array(analyser.frequencyBinCount);
      timerId = window.setInterval(() => {
        if (cancelled || !analyser) return;
        analyser.getByteTimeDomainData(samples);
        let sumSq = 0;
        for (let i = 0; i < samples.length; i += 1) {
          const norm = (samples[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / samples.length);
        const scaled = Math.min(1, Math.max(0, (rms - 0.014) * 5.2));
        setLevel(scaled);
      }, 55);
    } catch {
      setLevel(0);
    }

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearInterval(timerId);
      try {
        source?.disconnect();
      } catch {
        // ignore
      }
      try {
        analyser?.disconnect();
      } catch {
        // ignore
      }
      if (ctx) {
        void ctx.close().catch(() => {});
      }
    };
  }, [stream, enabled]);

  return level;
}

interface CallAmbientBackdropProps {
  avatarUrl?: string | null;
  tone?: 'ocean' | 'warm' | 'rose';
}

function CallAmbientBackdrop({ avatarUrl, tone = 'ocean' }: CallAmbientBackdropProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const orbClasses =
    tone === 'rose'
      ? {
          primary: 'bg-[#FF4D4F]/30',
          secondary: 'bg-[#FF8A3D]/20',
          tertiary: 'bg-[#1A63F5]/14',
        }
      : tone === 'warm'
        ? {
            primary: 'bg-[#FF5A36]/24',
            secondary: 'bg-[#FFB020]/18',
            tertiary: 'bg-[#1A63F5]/20',
          }
        : {
            primary: 'bg-[#1A63F5]/30',
            secondary: 'bg-[#FF5A36]/22',
            tertiary: 'bg-[#0EA5A4]/20',
          };

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#070B13]">
      {avatarUrl && !imgFailed && (
        <img
          src={avatarUrl}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="absolute inset-0 h-full w-full object-cover scale-125 blur-3xl opacity-35 saturate-125"
        />
      )}
      <div
        className={`absolute -top-24 -left-20 h-72 w-72 rounded-full blur-3xl animate-call-drift ${orbClasses.primary}`}
      />
      <div
        className={`absolute -bottom-24 -right-16 h-80 w-80 rounded-full blur-3xl animate-call-drift-slow ${orbClasses.secondary}`}
      />
      <div
        className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-64 w-64 rounded-full blur-3xl opacity-75 ${orbClasses.tertiary}`}
      />
      <div className="absolute inset-0 bg-gradient-to-b from-[#070B13]/65 via-[#070B13]/45 to-[#070B13]/88" />
    </div>
  );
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
    isNativeScreenShareSupported,
    screenShareSource,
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
    startCustomScreenShare,
    stopScreenShare,
    switchToAudioOnly,
    retryFailedCall,
    dismissActiveCall,
    setMinimized,
    dismissNotice,
  } = useAudioCall();

  const [pipCorner, setPipCorner] = useState<'bottom-right' | 'top-right'>('bottom-right');
  const [stageMode, setStageMode] = useState<VideoStageMode>('camera');
  const [shareSheetOpen, setShareSheetOpen] = useState(false);
  const [presenterSession, setPresenterSession] = useState<{
    id: number;
    mode: MobilePresenterMode;
    files?: File[];
  } | null>(null);

  const quickPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const prevRemoteSharingRef = useRef(false);
  const prevLocalSharingRef = useRef(false);

  const isMobileDevice =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

  const hasRemoteScreen = Boolean(isRemoteScreenSharing && remoteScreenStream);
  const hasLocalScreen = Boolean(
    (isScreenSharing && localScreenStream) || presenterSession !== null,
  );
  const bothScreensActive = hasRemoteScreen && hasLocalScreen;
  const anyScreenSharing = Boolean(hasRemoteScreen || hasLocalScreen);

  // Close mobile share sheet & presenter automatically if call ends or switches to audio-only
  useEffect(() => {
    if (!activeCall || activeCall.mode !== 'video' || activeCall.phase !== 'connected') {
      setShareSheetOpen(false);
      setPresenterSession(null);
    }
  }, [activeCall?.callId, activeCall?.mode, activeCall?.phase]);

  const prevCanvasSharingRef = useRef(false);

  // Clear local presenter only if an active canvas share stops externally
  useEffect(() => {
    const isCanvasActive = isScreenSharing && screenShareSource === 'canvas';
    if (prevCanvasSharingRef.current && !isCanvasActive) {
      setPresenterSession(null);
    }
    prevCanvasSharingRef.current = isCanvasActive;
  }, [isScreenSharing, screenShareSource]);

  // Smart focus transitions whenever either participant starts or stops sharing their screen
  useEffect(() => {
    const remoteJustStarted = hasRemoteScreen && !prevRemoteSharingRef.current;
    const localJustStarted = hasLocalScreen && !prevLocalSharingRef.current;

    if (remoteJustStarted) {
      // Immediately show what the other participant started sharing
      setStageMode('remote_screen');
    } else if (localJustStarted) {
      // If peer is already sharing, keep both visible or let user see split view
      setStageMode(hasRemoteScreen ? 'split_screens' : 'local_screen');
    } else {
      // Cleanly fall back if the currently focused screen stops
      setStageMode((cur) => {
        if (!hasRemoteScreen && !hasLocalScreen) return 'camera';
        if (cur === 'remote_screen' && !hasRemoteScreen) {
          return hasLocalScreen ? 'local_screen' : 'camera';
        }
        if (cur === 'local_screen' && !hasLocalScreen) {
          return hasRemoteScreen ? 'remote_screen' : 'camera';
        }
        if (cur === 'split_screens' && !bothScreensActive) {
          return hasRemoteScreen ? 'remote_screen' : hasLocalScreen ? 'local_screen' : 'camera';
        }
        return cur;
      });
    }

    prevRemoteSharingRef.current = hasRemoteScreen;
    prevLocalSharingRef.current = hasLocalScreen;
  }, [hasRemoteScreen, hasLocalScreen, bothScreensActive]);

  const isVideoMode = activeCall?.mode === 'video';
  const isTerminalPhase = activeCall?.phase === 'failed' || activeCall?.phase === 'ended';

  const showRemoteVideoFeed =
    Boolean(remoteStream) &&
    hasRemoteVideo &&
    !isRemoteCameraOff &&
    !isRemoteAudioOnly &&
    (activeCall?.phase === 'connected' || activeCall?.phase === 'reconnecting');

  // Enable live Web Audio reactive rings whenever the avatar is the hero focal point
  const shouldMonitorAudio = Boolean(
    activeCall &&
      activeCall.phase === 'connected' &&
      !isMinimized &&
      (!isVideoMode || (!showRemoteVideoFeed && stageMode === 'camera')),
  );
  const remoteAudioLevel = useAudioLevel(remoteStream, shouldMonitorAudio && !isRemoteMuted);

  if (typeof document === 'undefined') return null;

  const peerFirstName = activeCall ? getFirstName(activeCall.peerName) : 'Peer';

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
        return `Connecting ${mediaWord}...`;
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

  const remoteFallbackMessage = (() => {
    if (!activeCall) return '';
    if (activeCall.phase === 'calling') return 'Requesting secure peer connection...';
    if (activeCall.phase === 'ringing_out') return `Ringing ${peerFirstName}...`;
    if (activeCall.phase === 'connecting') return 'Connecting encrypted video...';
    if (activeCall.phase === 'reconnecting') return 'Network hiccup — reconnecting...';
    if (isRemoteAudioOnly) return `${peerFirstName} switched to audio only`;
    if (isRemoteCameraOff) return `${peerFirstName}'s camera is off`;
    return 'Waiting for video feed...';
  })();

  const showLocalVideoFeed = Boolean(localStream) && !isCameraOff && isVideoMode;
  const preferredScreenStream = hasRemoteScreen
    ? remoteScreenStream
    : hasLocalScreen
      ? localScreenStream
      : null;

  const singleScreenBannerText = hasRemoteScreen
    ? `${peerFirstName} is sharing their screen`
    : 'You are sharing your screen';

  const handleToggleScreenCamera = () => {
    hapticTap('light');
    if (stageMode === 'camera') {
      if (bothScreensActive) {
        setStageMode('split_screens');
      } else if (hasRemoteScreen) {
        setStageMode('remote_screen');
      } else if (hasLocalScreen) {
        setStageMode('local_screen');
      }
    } else {
      setStageMode('camera');
    }
  };

  return createPortal(
    <>
      {/* Non-blocking status/error notice banner (visible both outside and during active calls!) */}
      {notice && (
        <div className="fixed top-[calc(env(safe-area-inset-top)+14px)] right-4 left-4 sm:left-auto sm:w-[400px] z-[110] rounded-2xl bg-white/95 dark:bg-[#121826]/95 backdrop-blur-xl border border-slate-900/10 dark:border-white/14 shadow-2xl p-4 flex items-start gap-3 animate-page-enter">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              notice.kind === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                : 'bg-[#1A63F5]/10 text-[#1A63F5] dark:text-blue-400'
            }`}
          >
            {notice.kind === 'error' ? (
              <AlertCircle className="w-4.5 h-4.5" />
            ) : (
              <Phone className="w-4.5 h-4.5" />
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
            className="min-h-[34px] min-w-[34px] rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-white/10 dark:hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Minimized Active Call Floating Dock */}
      {activeCall && isMinimized && activeCall.phase !== 'incoming' && !isTerminalPhase && (
        <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+78px)] md:bottom-5 right-4 z-[85] rounded-[24px] bg-[#0D121E]/92 backdrop-blur-2xl text-white border border-white/14 shadow-[0_20px_48px_-14px_rgba(0,0,0,0.65)] p-2.5 pl-3 flex items-center gap-3 max-w-[calc(100vw-32px)] animate-page-enter">
          <button
            type="button"
            onClick={() => {
              hapticTap('light');
              setMinimized(false);
            }}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
          >
            {isVideoMode && (hasRemoteScreen || showRemoteVideoFeed) ? (
              <div className="relative w-16 h-11 rounded-xl overflow-hidden bg-black border border-white/15 shrink-0">
                <VideoFeed
                  stream={hasRemoteScreen ? remoteScreenStream : remoteStream}
                  mediaVersion={hasRemoteScreen ? screenMediaVersion : remoteMediaVersion}
                  label={`Minimized view from ${activeCall.peerName}`}
                  className={`w-full h-full ${hasRemoteScreen ? 'object-contain' : 'object-cover'}`}
                />
                {hasRemoteScreen && (
                  <span className="absolute bottom-1 right-1 w-4 h-4 rounded-md bg-emerald-500/90 text-white flex items-center justify-center">
                    <MonitorUp className="w-2.5 h-2.5" />
                  </span>
                )}
              </div>
            ) : (
              <div className="relative shrink-0">
                <Avatar
                  src={activeCall.peerAvatarUrl}
                  name={activeCall.peerName}
                  size="sm"
                  className={
                    activeCall.phase === 'connected'
                      ? 'ring-2 ring-emerald-400/80'
                      : 'ring-2 ring-white/20'
                  }
                />
                {activeCall.phase === 'connected' && (
                  <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0D121E]" />
                )}
              </div>
            )}
            <div className="min-w-0 pr-0.5">
              <p className="text-xs font-bold truncate max-w-[126px] group-hover:text-blue-200 transition-colors">
                {activeCall.peerName}
              </p>
              <p
                className={`text-[11px] font-mono tabular-nums ${
                  activeCall.phase === 'reconnecting'
                    ? 'text-amber-300'
                    : activeCall.phase === 'connected'
                      ? 'text-emerald-400'
                      : 'text-slate-300'
                }`}
              >
                {anyScreenSharing ? `${statusLabel} · Screen` : statusLabel}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                hapticTap('light');
                toggleMute();
              }}
              aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
              className={`min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isMuted ? 'bg-white text-slate-900' : 'bg-white/12 hover:bg-white/22 text-white'
              }`}
            >
              {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            {isVideoMode && (
              <button
                type="button"
                onClick={() => {
                  hapticTap('light');
                  void toggleCamera();
                }}
                aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
                className={`min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  isCameraOff
                    ? 'bg-white text-slate-900'
                    : 'bg-white/12 hover:bg-white/22 text-white'
                }`}
              >
                {isCameraOff ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                hapticTap('light');
                setMinimized(false);
              }}
              aria-label="Expand call window"
              className="min-h-[38px] min-w-[38px] rounded-full bg-white/12 hover:bg-white/22 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                hapticTap('medium');
                void endActiveCall();
              }}
              aria-label="End call"
              className="min-h-[38px] min-w-[38px] rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Full Call Theater / Modal */}
      {activeCall && (!isMinimized || activeCall.phase === 'incoming' || isTerminalPhase) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${activeCall.mode === 'video' ? 'Video' : 'Audio'} call with ${activeCall.peerName}`}
          className={`fixed inset-0 z-[90] flex justify-center ${
            !isTerminalPhase
              ? 'bg-[#070B13] sm:bg-black/78 sm:backdrop-blur-md items-stretch sm:items-center sm:p-5'
              : 'bg-black/70 backdrop-blur-md items-end sm:items-center p-4 pb-[calc(env(safe-area-inset-bottom)+16px)]'
          }`}
        >
          {/* 1. FAILED STATE CARD */}
          {activeCall.phase === 'failed' ? (
            <div className="relative w-full max-w-md rounded-[32px] text-white border border-white/14 shadow-2xl overflow-hidden animate-page-enter">
              <CallAmbientBackdrop avatarUrl={activeCall.peerAvatarUrl} tone="rose" />

              <div className="relative z-10 px-6 pt-5 flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-rose-300/90">
                  Connection Failed · P2P STUN
                </span>
                <button
                  type="button"
                  onClick={dismissActiveCall}
                  aria-label="Close failed call dialog"
                  className="min-h-[40px] min-w-[40px] rounded-full bg-white/10 hover:bg-white/18 flex items-center justify-center text-white/80 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="relative z-10 px-6 py-7 flex flex-col items-center text-center space-y-4">
                <div className="w-16 h-16 rounded-full bg-rose-500/20 border border-rose-400/35 flex items-center justify-center text-rose-300 shadow-[0_0_40px_rgba(244,63,94,0.25)]">
                  <WifiOff className="w-7 h-7" />
                </div>

                <div className="space-y-2">
                  <h2 className="font-display text-2xl font-bold tracking-tight">
                    {activeCall.failureTitle || 'Call connection failed'}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-sm">
                    {activeCall.failureDetail ||
                      'Peer-to-peer connection could not be completed on this network. A restrictive firewall or NAT may require switching networks.'}
                  </p>
                </div>
              </div>

              <div className="relative z-10 px-6 pb-6 pt-1 space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap('medium');
                      void retryFailedCall();
                    }}
                    className="min-h-[50px] rounded-2xl bg-white text-slate-900 hover:bg-slate-100 font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Retry</span>
                  </button>
                  <button
                    type="button"
                    onClick={dismissActiveCall}
                    className="min-h-[50px] rounded-2xl bg-white/12 hover:bg-white/20 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>Close</span>
                  </button>
                </div>
                {activeCall.callType === 'video' && (
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap('light');
                      void retryFailedCall('audio');
                    }}
                    className="w-full min-h-[46px] rounded-2xl border border-white/16 bg-white/6 hover:bg-white/12 text-slate-100 font-medium text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Phone className="w-4 h-4" />
                    <span>Try audio-only call instead</span>
                  </button>
                )}
              </div>
            </div>
          ) : activeCall.phase === 'ended' ? (
            /* 2. ENDED STATE CARD */
            <div className="relative w-full max-w-sm rounded-[32px] text-white border border-white/14 shadow-2xl overflow-hidden animate-page-enter">
              <CallAmbientBackdrop avatarUrl={activeCall.peerAvatarUrl} tone="warm" />
              <div className="relative z-10 px-6 py-8 flex flex-col items-center text-center space-y-4">
                <Avatar
                  src={activeCall.peerAvatarUrl}
                  name={activeCall.peerName}
                  size="xl"
                  className="ring-4 ring-white/15 shadow-2xl"
                />
                <div className="space-y-1.5">
                  <h2 className="font-display text-2xl font-bold tracking-tight">
                    {activeCall.peerName}
                  </h2>
                  <p className="text-sm text-slate-200">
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
                  className="min-h-[46px] px-8 rounded-full bg-white text-slate-900 hover:bg-slate-100 text-sm font-bold transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          ) : activeCall.phase === 'incoming' ? (
            /* 3. INCOMING CALL SCREEN (Full-bleed mobile / sculpted FaceTime-style card on desktop) */
            <div className="relative w-full h-[100dvh] sm:h-[min(640px,86vh)] sm:max-w-[400px] sm:rounded-[36px] text-white sm:border sm:border-white/14 shadow-2xl overflow-hidden flex flex-col justify-between">
              <CallAmbientBackdrop avatarUrl={activeCall.peerAvatarUrl} tone="ocean" />

              {/* Top Call Type Label */}
              <div className="relative z-10 px-6 pt-[calc(env(safe-area-inset-top)+24px)] sm:pt-7 flex items-center justify-center">
                <div className="inline-flex items-center gap-2 text-xs font-medium tracking-wide text-white/80">
                  {activeCall.callType === 'video' ? (
                    <Video className="w-3.5 h-3.5 text-sky-300" />
                  ) : (
                    <Phone className="w-3.5 h-3.5 text-emerald-300" />
                  )}
                  <span>
                    {activeCall.callType === 'video'
                      ? 'Campusly Video Call'
                      : 'Campusly Audio Call'}
                  </span>
                </div>
              </div>

              {/* Center Caller Identity + Sonar Ring */}
              <div className="relative z-10 px-6 flex flex-col items-center text-center">
                <div className="relative flex items-center justify-center mb-7">
                  <span className="pointer-events-none absolute w-36 h-36 rounded-full border border-sky-300/35 animate-call-ring" />
                  <span
                    className="pointer-events-none absolute w-36 h-36 rounded-full border border-emerald-300/30 animate-call-ring"
                    style={{ animationDelay: '0.85s' }}
                  />
                  <Avatar
                    src={activeCall.peerAvatarUrl}
                    name={activeCall.peerName}
                    size="xl"
                    className="w-28 h-28 text-3xl ring-4 ring-white/25 shadow-[0_20px_50px_rgba(0,0,0,0.55)]"
                  />
                </div>
                <h2 className="font-display text-3xl font-bold tracking-tight text-white">
                  {activeCall.peerName}
                </h2>
                <p className="mt-2 text-sm font-medium text-white/75">{statusLabel}</p>
              </div>

              {/* Bottom Tactile Answer / Decline Controls */}
              <div className="relative z-10 px-7 pb-[calc(env(safe-area-inset-bottom)+32px)] sm:pb-9 space-y-5">
                {activeCall.callType === 'video' && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('medium');
                        void acceptIncomingCall('audio');
                      }}
                      className="min-h-[42px] px-5 rounded-full bg-white/12 hover:bg-white/20 backdrop-blur-md border border-white/14 text-white/95 font-medium text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>Answer with audio only</span>
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-around max-w-[280px] mx-auto">
                  <div className="flex flex-col items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('medium');
                        void declineIncomingCall();
                      }}
                      aria-label="Decline call"
                      className="w-[68px] h-[68px] rounded-full bg-rose-500 hover:bg-rose-600 active:scale-95 text-white flex items-center justify-center shadow-[0_14px_32px_-6px_rgba(244,63,94,0.65)] transition-all cursor-pointer"
                    >
                      <PhoneOff className="w-7 h-7" />
                    </button>
                    <span className="text-xs font-medium text-white/80">Decline</span>
                  </div>

                  <div className="flex flex-col items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('success');
                        void acceptIncomingCall(
                          activeCall.callType === 'video' ? 'video' : 'audio',
                        );
                      }}
                      aria-label="Accept call"
                      className="w-[68px] h-[68px] rounded-full bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white flex items-center justify-center shadow-[0_14px_32px_-6px_rgba(16,185,129,0.65)] transition-all cursor-pointer"
                    >
                      {activeCall.callType === 'video' ? (
                        <Video className="w-7 h-7" />
                      ) : (
                        <Phone className="w-7 h-7" />
                      )}
                    </button>
                    <span className="text-xs font-medium text-white/80">Accept</span>
                  </div>
                </div>
              </div>
            </div>
          ) : isVideoMode ? (
            /* 4. ACTIVE VIDEO CALL THEATER (With Full Two-Way Screen Sharing & Split View) */
            <div className="relative w-full h-[100dvh] sm:h-[min(88vh,780px)] sm:max-w-5xl sm:rounded-[34px] bg-[#070B13] text-white sm:border sm:border-white/14 shadow-2xl overflow-hidden flex flex-col">
              {/* Primary Stage Canvas */}
              <div className="relative flex-1 w-full h-full bg-[#070B13] overflow-hidden">
                {stageMode === 'split_screens' && bothScreensActive ? (
                  /* TWO-WAY SIMULTANEOUS SCREEN SHARE SPLIT VIEW */
                  <div className="w-full h-full bg-[#05080F] pt-[calc(env(safe-area-inset-top)+104px)] sm:pt-28 pb-[calc(env(safe-area-inset-bottom)+104px)] sm:pb-24 px-3 sm:px-5 grid grid-cols-1 md:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('light');
                        setStageMode('remote_screen');
                      }}
                      className="relative w-full h-full min-h-[180px] rounded-2xl overflow-hidden bg-black border border-emerald-400/35 hover:border-emerald-400/70 transition-colors cursor-pointer group"
                    >
                      <VideoFeed
                        stream={remoteScreenStream}
                        mediaVersion={screenMediaVersion}
                        label={`${activeCall.peerName}'s shared screen`}
                        className="w-full h-full object-contain"
                      />
                      <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-md border border-white/15 text-[11px] font-semibold text-emerald-300 inline-flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                        <span>{peerFirstName}&apos;s screen</span>
                      </div>
                      <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-md text-[11px] text-white/85 opacity-0 group-hover:opacity-100 transition-opacity">
                        Focus
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('light');
                        setStageMode('local_screen');
                      }}
                      className="relative w-full h-full min-h-[180px] rounded-2xl overflow-hidden bg-black border border-sky-400/35 hover:border-sky-400/70 transition-colors cursor-pointer group"
                    >
                      <VideoFeed
                        stream={localScreenStream}
                        mediaVersion={screenMediaVersion}
                        label="Your shared screen"
                        className="w-full h-full object-contain"
                      />
                      <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-md border border-white/15 text-[11px] font-semibold text-sky-300 inline-flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                        <span>Your screen</span>
                      </div>
                      <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-md text-[11px] text-white/85 opacity-0 group-hover:opacity-100 transition-opacity">
                        Focus
                      </span>
                    </button>
                  </div>
                ) : stageMode === 'remote_screen' && hasRemoteScreen ? (
                  /* PEER'S SHARED SCREEN PRIMARY VIEW */
                  <div className="w-full h-full bg-[#05080F] flex items-center justify-center">
                    <VideoFeed
                      stream={remoteScreenStream}
                      mediaVersion={screenMediaVersion}
                      label={`${activeCall.peerName}'s shared screen`}
                      className="w-full h-full object-contain"
                    />
                  </div>
                ) : stageMode === 'local_screen' && hasLocalScreen ? (
                  /* LOCAL USER'S SHARED SCREEN PRIMARY VIEW (or interactive canvas presenter when active) */
                  presenterSession ? null : (
                    <div className="w-full h-full bg-[#05080F] flex items-center justify-center">
                      <VideoFeed
                        stream={localScreenStream}
                        mediaVersion={screenMediaVersion}
                        label="Your shared screen"
                        className="w-full h-full object-contain"
                      />
                    </div>
                  )
                ) : showRemoteVideoFeed ? (
                  /* REMOTE CAMERA FULL-BLEED VIEW */
                  <VideoFeed
                    stream={remoteStream}
                    mediaVersion={remoteMediaVersion}
                    label={`Live video from ${activeCall.peerName}`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  /* CAMERA OFF / CONNECTING AMBIENT PORTRAIT */
                  <div className="relative w-full h-full flex flex-col items-center justify-center px-6 text-center">
                    <CallAmbientBackdrop avatarUrl={activeCall.peerAvatarUrl} tone="ocean" />
                    <div className="relative z-10 flex flex-col items-center space-y-5">
                      <div className="relative flex items-center justify-center">
                        {(activeCall.phase === 'ringing_out' ||
                          activeCall.phase === 'calling' ||
                          activeCall.phase === 'connecting') && (
                          <span className="pointer-events-none absolute w-32 h-32 rounded-full border border-sky-300/35 animate-call-ring" />
                        )}
                        <div
                          className="rounded-full transition-transform duration-100"
                          style={{
                            boxShadow:
                              remoteAudioLevel > 0.05
                                ? `0 0 0 ${Math.round(6 + remoteAudioLevel * 18)}px rgba(56, 189, 248, ${(
                                    0.14 +
                                    remoteAudioLevel * 0.28
                                  ).toFixed(2)})`
                                : undefined,
                          }}
                        >
                          <Avatar
                            src={activeCall.peerAvatarUrl}
                            name={activeCall.peerName}
                            size="xl"
                            className={`w-28 h-28 text-3xl ring-4 shadow-2xl ${
                              activeCall.phase === 'reconnecting'
                                ? 'ring-amber-400/70'
                                : activeCall.phase === 'connected'
                                  ? 'ring-emerald-400/70'
                                  : 'ring-white/20'
                            }`}
                          />
                        </div>
                      </div>
                      <div className="space-y-1.5 max-w-sm">
                        <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
                          {activeCall.peerName}
                        </h2>
                        <p
                          className={`text-sm ${
                            activeCall.phase === 'reconnecting'
                              ? 'text-amber-300 font-medium'
                              : 'text-white/75'
                          }`}
                        >
                          {remoteFallbackMessage}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Live Mobile Photo / Screenshot / Whiteboard Presenter (stays mounted while streaming so switching views never interrupts the WebRTC stream) */}
                {presenterSession && (
                  <MobileScreenPresenter
                    key={presenterSession.id}
                    mode={presenterSession.mode}
                    initialFiles={presenterSession.files}
                    visible={stageMode === 'local_screen'}
                    onStreamReady={(stream) => {
                      void startCustomScreenShare(stream, 'canvas').then((ok) => {
                        if (!ok) setPresenterSession(null);
                      });
                    }}
                  />
                )}

                {/* Hidden Photo/Screenshot Picker triggered synchronously from Mobile Share Sheet */}
                <input
                  ref={quickPhotoInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const files = e.target.files ? Array.from(e.target.files) : [];
                    e.target.value = '';
                    if (files.length === 0) return;
                    setShareSheetOpen(false);
                    setPresenterSession({
                      id: Date.now(),
                      mode: 'photos',
                      files,
                    });
                    setStageMode('local_screen');
                  }}
                />

                {/* Top Overlay Header + Two-Way Screen Share Switcher */}
                <div className="pointer-events-none absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/80 via-black/38 to-transparent px-4 sm:px-6 pt-[calc(env(safe-area-inset-top)+14px)] sm:pt-5 pb-12 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-display text-base sm:text-lg font-bold tracking-tight truncate drop-shadow-sm">
                        {activeCall.peerName}
                      </h2>
                      <div className="mt-0.5 flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs font-mono tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              activeCall.phase === 'reconnecting'
                                ? 'bg-amber-400'
                                : activeCall.phase === 'connected'
                                  ? 'bg-emerald-400'
                                  : 'bg-sky-300 animate-pulse'
                            }`}
                          />
                          <span
                            className={
                              activeCall.phase === 'reconnecting'
                                ? 'text-amber-300'
                                : activeCall.phase === 'connected'
                                  ? 'text-emerald-300'
                                  : 'text-white/80'
                            }
                          >
                            {activeCall.phase === 'reconnecting' ? 'Reconnecting...' : statusLabel}
                          </span>
                        </span>
                        <span className="text-white/35">·</span>
                        <span className="text-white/70 uppercase tracking-[0.08em] text-[10px]">
                          {bothScreensActive
                            ? '2 Screens Live'
                            : anyScreenSharing
                              ? 'Screen Share'
                              : 'P2P Video'}
                        </span>
                        {isRemoteMuted && activeCall.phase === 'connected' && (
                          <>
                            <span className="text-white/35">·</span>
                            <span className="text-amber-300 inline-flex items-center gap-1">
                              <MicOff className="w-3 h-3" />
                              {peerFirstName} muted
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('light');
                        setMinimized(true);
                      }}
                      aria-label="Minimize video call"
                      className="pointer-events-auto min-h-[44px] min-w-[44px] rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-md border border-white/15 flex items-center justify-center text-white transition-colors cursor-pointer shrink-0"
                    >
                      <Minimize2 className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Active Screen-Sharing Switcher Bar */}
                  {bothScreensActive ? (
                    /* BOTH PARTICIPANTS ARE SHARING — Full Interactive Stage Switcher */
                    <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
                      <div className="inline-flex items-center p-1 rounded-2xl bg-[#0B101B]/82 backdrop-blur-xl border border-white/15 shadow-xl text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            hapticTap('light');
                            setStageMode('remote_screen');
                          }}
                          className={`px-3 py-1.5 rounded-xl font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                            stageMode === 'remote_screen'
                              ? 'bg-emerald-500 text-white shadow-sm'
                              : 'text-white/75 hover:text-white'
                          }`}
                        >
                          <MonitorUp className="w-3.5 h-3.5" />
                          <span>{peerFirstName}&apos;s screen</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            hapticTap('light');
                            setStageMode('local_screen');
                          }}
                          className={`px-3 py-1.5 rounded-xl font-semibold transition-colors cursor-pointer ${
                            stageMode === 'local_screen'
                              ? 'bg-[#1A63F5] text-white shadow-sm'
                              : 'text-white/75 hover:text-white'
                          }`}
                        >
                          Your screen
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            hapticTap('light');
                            setStageMode('split_screens');
                          }}
                          className={`px-3 py-1.5 rounded-xl font-semibold transition-colors cursor-pointer inline-flex items-center gap-1 ${
                            stageMode === 'split_screens'
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-white/75 hover:text-white'
                          }`}
                        >
                          <Columns2 className="w-3.5 h-3.5" />
                          <span>Split</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            hapticTap('light');
                            setStageMode('camera');
                          }}
                          className={`px-2.5 py-1.5 rounded-xl font-semibold transition-colors cursor-pointer ${
                            stageMode === 'camera'
                              ? 'bg-white/22 text-white'
                              : 'text-white/75 hover:text-white'
                          }`}
                        >
                          Cameras
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          hapticTap('medium');
                          setPresenterSession(null);
                          void stopScreenShare();
                        }}
                        className="px-3 py-2 rounded-2xl bg-[#FF5A36] hover:bg-[#E54522] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-lg transition-colors cursor-pointer"
                      >
                        <MonitorOff className="w-3.5 h-3.5" />
                        <span>Stop yours</span>
                      </button>
                    </div>
                  ) : anyScreenSharing ? (
                    /* SINGLE PARTICIPANT SHARING */
                    <div className="pointer-events-auto inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-2xl bg-[#0B101B]/82 border border-white/15 backdrop-blur-xl shadow-xl text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                        <MonitorUp className="w-3.5 h-3.5 shrink-0" />
                        <span>{singleScreenBannerText}</span>
                      </span>
                      <button
                        type="button"
                        onClick={handleToggleScreenCamera}
                        className="px-2.5 py-1 rounded-xl bg-white/12 hover:bg-white/22 text-white font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <ArrowLeftRight className="w-3 h-3" />
                        <span>{stageMode === 'camera' ? 'Screen view' : 'Camera view'}</span>
                      </button>
                      {(isScreenSharing || presenterSession) && (
                        <button
                          type="button"
                          onClick={() => {
                            hapticTap('medium');
                            setPresenterSession(null);
                            void stopScreenShare();
                          }}
                          className="px-2.5 py-1 rounded-xl bg-[#FF5A36] hover:bg-[#E54522] text-white font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <MonitorOff className="w-3 h-3" />
                          <span>Stop sharing</span>
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>

                {/* Floating Picture-in-Picture Preview */}
                {anyScreenSharing ? (
                  <button
                    type="button"
                    onClick={handleToggleScreenCamera}
                    aria-label={
                      stageMode === 'camera'
                        ? 'Switch main view to shared screen'
                        : 'Switch main view to camera'
                    }
                    title={
                      stageMode === 'camera'
                        ? 'Tap to return to shared screen'
                        : 'Tap to focus camera view'
                    }
                    className={`absolute right-3 sm:right-5 z-20 w-[124px] h-[92px] sm:w-[206px] sm:h-[128px] rounded-[20px] overflow-hidden border border-white/25 bg-[#101624] shadow-[0_18px_40px_-10px_rgba(0,0,0,0.75)] transition-all hover:scale-[1.02] cursor-pointer ${
                      pipCorner === 'bottom-right'
                        ? 'bottom-[calc(env(safe-area-inset-bottom)+106px)] sm:bottom-24'
                        : 'top-[calc(env(safe-area-inset-top)+120px)] sm:top-28'
                    }`}
                  >
                    {stageMode !== 'camera' ? (
                      /* Always show the OTHER participant's camera while presenting or viewing a screen */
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
                            {peerFirstName}
                          </span>
                        </div>
                      )
                    ) : preferredScreenStream ? (
                      <VideoFeed
                        stream={preferredScreenStream}
                        mediaVersion={screenMediaVersion}
                        label="Shared screen preview"
                        className="w-full h-full object-contain bg-black"
                      />
                    ) : null}

                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-2.5 py-1.5 flex items-center justify-between text-[11px] font-medium text-white">
                      <span className="truncate">
                        {stageMode !== 'camera'
                          ? peerFirstName
                          : hasRemoteScreen
                            ? `${peerFirstName}'s screen`
                            : 'Your screen'}
                      </span>
                      <ArrowLeftRight className="w-3 h-3 shrink-0 opacity-85" />
                    </div>
                  </button>
                ) : (
                  /* Normal 1:1 Video Call — Self-View PiP (Tap to switch corner) */
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap('light');
                      setPipCorner((c) => (c === 'bottom-right' ? 'top-right' : 'bottom-right'));
                    }}
                    aria-label="Move self-view preview position"
                    title="Tap to move preview"
                    className={`absolute right-3 sm:right-5 z-20 w-[108px] h-[152px] sm:w-[186px] sm:h-[124px] rounded-[22px] overflow-hidden border border-white/24 bg-[#101624] shadow-[0_18px_40px_-10px_rgba(0,0,0,0.75)] transition-all duration-300 cursor-pointer ${
                      pipCorner === 'bottom-right'
                        ? 'bottom-[calc(env(safe-area-inset-bottom)+106px)] sm:bottom-24'
                        : 'top-[calc(env(safe-area-inset-top)+74px)] sm:top-20'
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

                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2.5 py-1.5 flex items-center justify-between text-[11px] font-medium text-white">
                      <span>You</span>
                      {isMuted && <MicOff className="w-3.5 h-3.5 text-amber-300" />}
                    </div>
                  </button>
                )}

                {/* Bottom Frosted Floating Control Dock */}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-3 sm:px-6 pt-12 pb-[calc(env(safe-area-inset-bottom)+18px)] sm:pb-6 flex justify-center">
                  <div className="pointer-events-auto inline-flex items-center justify-center gap-1.5 sm:gap-2.5 px-2.5 sm:px-3.5 py-2 rounded-[28px] bg-[#0D1320]/78 backdrop-blur-2xl border border-white/14 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.75)]">
                    {/* Mute / Unmute */}
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('light');
                        toggleMute();
                      }}
                      aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                      aria-pressed={isMuted}
                      title={isMuted ? 'Unmute' : 'Mute'}
                      className={`min-h-[48px] min-w-[48px] sm:px-4 rounded-full font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer ${
                        isMuted
                          ? 'bg-white text-slate-900 shadow-md'
                          : 'bg-white/12 hover:bg-white/22 text-white'
                      }`}
                    >
                      {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                      <span className="hidden sm:inline">{isMuted ? 'Unmute' : 'Mute'}</span>
                    </button>

                    {/* Camera On / Off */}
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('light');
                        void toggleCamera();
                      }}
                      aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
                      aria-pressed={isCameraOff}
                      title={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
                      className={`min-h-[48px] min-w-[48px] sm:px-4 rounded-full font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer ${
                        isCameraOff
                          ? 'bg-white text-slate-900 shadow-md'
                          : 'bg-white/12 hover:bg-white/22 text-white'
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

                    {/* Share / Stop Screen (Works on Desktop, Android & iPhone!) */}
                    <button
                      type="button"
                      disabled={!isScreenShareSupported || activeCall.phase !== 'connected'}
                      onClick={() => {
                        hapticTap('medium');
                        if (isScreenSharing || presenterSession) {
                          setPresenterSession(null);
                          void stopScreenShare();
                          return;
                        }
                        if (isMobileDevice || !isNativeScreenShareSupported) {
                          setShareSheetOpen(true);
                        } else {
                          void startScreenShare();
                        }
                      }}
                      aria-label={
                        isScreenSharing || presenterSession
                          ? 'Stop sharing screen'
                          : 'Share screen, photos, or whiteboard'
                      }
                      aria-pressed={Boolean(isScreenSharing || presenterSession)}
                      title={
                        isScreenSharing || presenterSession
                          ? 'Stop sharing'
                          : isMobileDevice || !isNativeScreenShareSupported
                            ? 'Share screen, photos, or live whiteboard'
                            : 'Share your screen, window, or tab'
                      }
                      className={`min-h-[48px] min-w-[48px] sm:px-4 rounded-full font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
                        isScreenSharing || presenterSession
                          ? 'bg-[#FF5A36] hover:bg-[#E54522] text-white shadow-[0_8px_22px_-4px_rgba(255,90,54,0.6)]'
                          : 'bg-white/12 hover:bg-white/22 text-white'
                      }`}
                    >
                      {isScreenSharing || presenterSession ? (
                        <MonitorOff className="w-5 h-5" />
                      ) : (
                        <MonitorUp className="w-5 h-5" />
                      )}
                      <span className="hidden sm:inline">
                        {isScreenSharing || presenterSession ? 'Stop Share' : 'Share'}
                      </span>
                    </button>

                    {/* Switch Front/Rear Camera */}
                    {canSwitchCamera && !isCameraOff && (
                      <button
                        type="button"
                        disabled={isSwitchingCamera}
                        onClick={() => {
                          hapticTap('light');
                          void switchCamera();
                        }}
                        aria-label="Switch front or rear camera"
                        title="Switch camera"
                        className="min-h-[48px] min-w-[48px] sm:px-3.5 rounded-full bg-white/12 hover:bg-white/22 disabled:opacity-50 text-white font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                      >
                        {isSwitchingCamera ? (
                          <Loader2 className="w-5 h-5 animate-spin" />
                        ) : (
                          <SwitchCamera className="w-5 h-5" />
                        )}
                        <span className="hidden md:inline">Flip</span>
                      </button>
                    )}

                    {/* Switch to Audio Only */}
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('light');
                        void switchToAudioOnly();
                      }}
                      aria-label="Switch to audio only without disconnecting"
                      title="Switch to audio only"
                      className="min-h-[48px] min-w-[48px] sm:px-3.5 rounded-full bg-white/12 hover:bg-white/22 text-white font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                    >
                      <Phone className="w-4.5 h-4.5" />
                      <span className="hidden md:inline">Audio</span>
                    </button>

                    {/* End Call */}
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('medium');
                        void endActiveCall();
                      }}
                      aria-label="End video call"
                      title="End call"
                      className="min-h-[48px] min-w-[54px] sm:px-5 rounded-full bg-rose-500 hover:bg-rose-600 text-white font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-[0_10px_24px_-6px_rgba(244,63,94,0.65)] transition-all active:scale-95 cursor-pointer"
                    >
                      <PhoneOff className="w-5 h-5" />
                      <span className="hidden sm:inline">End</span>
                    </button>
                  </div>
                </div>

                {/* Mobile & Universal Share Action Sheet */}
                {shareSheetOpen && (
                  <div
                    onClick={() => setShareSheetOpen(false)}
                    className="absolute inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-5 animate-page-enter"
                  >
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="w-full max-w-sm rounded-[28px] bg-[#101624]/96 backdrop-blur-2xl border border-white/14 shadow-2xl p-4 pb-[calc(env(safe-area-inset-bottom)+16px)] sm:pb-4 space-y-2.5 text-white animate-sheet-up"
                    >
                      <div className="flex items-center justify-between px-1 pb-1">
                        <div>
                          <h3 className="font-display text-base font-bold tracking-tight">
                            Share in call
                          </h3>
                          <p className="text-[11.5px] text-white/60">
                            {peerFirstName} will see this live on their screen
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShareSheetOpen(false)}
                          aria-label="Close share options"
                          className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/18 flex items-center justify-center text-white/80 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Option 1: Native Phone Screen Capture (when browser supports getDisplayMedia, e.g. Android Chrome/Edge) */}
                      {isNativeScreenShareSupported && (
                        <button
                          type="button"
                          onClick={() => {
                            hapticTap('medium');
                            setShareSheetOpen(false);
                            void startScreenShare();
                          }}
                          className="w-full p-3.5 rounded-2xl bg-[#1A63F5]/20 hover:bg-[#1A63F5]/30 border border-[#1A63F5]/40 flex items-center gap-3.5 text-left transition-colors active:scale-[0.99] cursor-pointer"
                        >
                          <div className="w-10 h-10 rounded-full bg-[#1A63F5] text-white flex items-center justify-center shrink-0">
                            <Smartphone className="w-5 h-5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-white">Share phone screen</p>
                            <p className="text-xs text-white/70">
                              Broadcast your entire screen or another app live
                            </p>
                          </div>
                        </button>
                      )}

                      {/* Option 2: Share Photos, Screenshots & Slides (Works on 100% of iOS & Android phones) */}
                      <button
                        type="button"
                        onClick={() => {
                          hapticTap('light');
                          quickPhotoInputRef.current?.click();
                        }}
                        className="w-full p-3.5 rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 flex items-center gap-3.5 text-left transition-colors active:scale-[0.99] cursor-pointer"
                      >
                        <div className="w-10 h-10 rounded-full bg-[#FF5A36] text-white flex items-center justify-center shrink-0">
                          <ImageIcon className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-white">
                            Share photos &amp; screenshots
                          </p>
                          <p className="text-xs text-white/65">
                            Pick slides or screenshots and draw on them live
                          </p>
                        </div>
                      </button>

                      {/* Option 3: Interactive Live Whiteboard (Works on 100% of iOS & Android phones) */}
                      <button
                        type="button"
                        onClick={() => {
                          hapticTap('light');
                          setShareSheetOpen(false);
                          setPresenterSession({
                            id: Date.now(),
                            mode: 'whiteboard',
                          });
                          setStageMode('local_screen');
                        }}
                        className="w-full p-3.5 rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 flex items-center gap-3.5 text-left transition-colors active:scale-[0.99] cursor-pointer"
                      >
                        <div className="w-10 h-10 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0">
                          <PenTool className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-white">Live whiteboard</p>
                          <p className="text-xs text-white/65">
                            Sketch diagrams, notes, or equations in real time
                          </p>
                        </div>
                      </button>

                      {/* Option 4: Quick Switch to Rear Camera (point at laptop/notebook) */}
                      {canSwitchCamera && !isCameraOff && facingMode === 'user' && (
                        <button
                          type="button"
                          onClick={() => {
                            hapticTap('light');
                            setShareSheetOpen(false);
                            void switchCamera();
                          }}
                          className="w-full p-3 rounded-2xl bg-white/[0.05] hover:bg-white/[0.11] border border-white/8 flex items-center gap-3.5 text-left transition-colors active:scale-[0.99] cursor-pointer"
                        >
                          <div className="w-9 h-9 rounded-full bg-white/12 text-white flex items-center justify-center shrink-0">
                            <SwitchCamera className="w-4.5 h-4.5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-white">Show rear camera</p>
                            <p className="text-xs text-white/60">
                              Point at a laptop screen, notebook, or textbook
                            </p>
                          </div>
                        </button>
                      )}

                      {!isNativeScreenShareSupported && (
                        <p className="px-1 pt-1 text-[11px] text-white/55 leading-relaxed">
                          This mobile browser restricts capturing other apps directly — use Photos,
                          Screenshots, or Live Whiteboard above to stream live right now.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* 5. ACTIVE AUDIO CALL SCREEN (Voice-reactive avatar + ambient portrait backdrop) */
            <div className="relative w-full h-[100dvh] sm:h-[min(640px,86vh)] sm:max-w-[400px] sm:rounded-[36px] text-white sm:border sm:border-white/14 shadow-2xl overflow-hidden flex flex-col justify-between">
              <CallAmbientBackdrop avatarUrl={activeCall.peerAvatarUrl} tone="ocean" />

              {/* Top Bar */}
              <div className="relative z-10 px-5 pt-[calc(env(safe-area-inset-top)+18px)] sm:pt-6 flex items-center justify-between">
                <div className="inline-flex items-center gap-2 text-xs font-medium text-white/75">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      activeCall.phase === 'reconnecting'
                        ? 'bg-amber-400'
                        : activeCall.phase === 'connected'
                          ? 'bg-emerald-400'
                          : 'bg-sky-300 animate-pulse'
                    }`}
                  />
                  <span>Campusly Audio</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    hapticTap('light');
                    setMinimized(true);
                  }}
                  aria-label="Minimize call"
                  className="min-h-[42px] min-w-[42px] rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/12 flex items-center justify-center text-white transition-colors cursor-pointer"
                >
                  <Minimize2 className="w-4 h-4" />
                </button>
              </div>

              {/* Center Voice-Reactive Portrait */}
              <div className="relative z-10 px-6 flex flex-col items-center text-center">
                <div className="relative flex items-center justify-center mb-7">
                  {(activeCall.phase === 'calling' ||
                    activeCall.phase === 'ringing_out' ||
                    activeCall.phase === 'connecting') && (
                    <>
                      <span className="pointer-events-none absolute w-36 h-36 rounded-full border border-sky-300/35 animate-call-ring" />
                      <span
                        className="pointer-events-none absolute w-36 h-36 rounded-full border border-white/20 animate-call-ring"
                        style={{ animationDelay: '0.8s' }}
                      />
                    </>
                  )}
                  <div
                    className="rounded-full transition-shadow duration-100"
                    style={{
                      boxShadow:
                        activeCall.phase === 'connected' && remoteAudioLevel > 0.04
                          ? `0 0 0 ${Math.round(8 + remoteAudioLevel * 22)}px rgba(52, 211, 153, ${(
                              0.14 +
                              remoteAudioLevel * 0.3
                            ).toFixed(2)})`
                          : undefined,
                    }}
                  >
                    <Avatar
                      src={activeCall.peerAvatarUrl}
                      name={activeCall.peerName}
                      size="xl"
                      className={`w-32 h-32 text-4xl ring-4 shadow-[0_24px_60px_rgba(0,0,0,0.6)] ${
                        activeCall.phase === 'reconnecting'
                          ? 'ring-amber-400/75'
                          : activeCall.phase === 'connected'
                            ? 'ring-emerald-400/75'
                            : 'ring-white/20'
                      }`}
                    />
                  </div>
                </div>

                <h2 className="font-display text-3xl font-bold tracking-tight text-white">
                  {activeCall.peerName}
                </h2>
                <p
                  className={`mt-2 text-base font-medium tabular-nums ${
                    activeCall.phase === 'reconnecting'
                      ? 'text-amber-300'
                      : activeCall.phase === 'connected'
                        ? 'font-mono text-emerald-300'
                        : 'text-white/75'
                  }`}
                >
                  {statusLabel}
                </p>

                <div className="mt-3 min-h-[24px] flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs text-white/65">
                  {activeCall.callType === 'video' && <span>Audio-only mode</span>}
                  {activeCall.phase === 'connected' && isMuted && (
                    <span className="text-amber-300 inline-flex items-center gap-1">
                      <MicOff className="w-3.5 h-3.5" />
                      You&apos;re muted
                    </span>
                  )}
                  {activeCall.phase === 'connected' && isRemoteMuted && (
                    <span className="text-white/75 inline-flex items-center gap-1">
                      <MicOff className="w-3.5 h-3.5" />
                      {peerFirstName} is muted
                    </span>
                  )}
                </div>
              </div>

              {/* Bottom Tactile Audio Controls */}
              <div className="relative z-10 px-6 pb-[calc(env(safe-area-inset-bottom)+34px)] sm:pb-9 flex justify-center">
                <div className="inline-flex items-center gap-5 px-6 py-3.5 rounded-[32px] bg-[#0D1320]/70 backdrop-blur-2xl border border-white/14 shadow-2xl">
                  <div className="flex flex-col items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('light');
                        toggleMute();
                      }}
                      aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                      aria-pressed={isMuted}
                      className={`w-14 h-14 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                        isMuted
                          ? 'bg-white text-slate-900 shadow-md'
                          : 'bg-white/14 hover:bg-white/24 text-white'
                      }`}
                    >
                      {isMuted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
                    </button>
                    <span className="text-[11px] font-medium text-white/75">
                      {isMuted ? 'Unmute' : 'Mute'}
                    </span>
                  </div>

                  <div className="flex flex-col items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('light');
                        setMinimized(true);
                      }}
                      aria-label="Minimize call"
                      className="w-14 h-14 rounded-full bg-white/14 hover:bg-white/24 text-white flex items-center justify-center transition-all active:scale-95 cursor-pointer"
                    >
                      <Minimize2 className="w-5 h-5" />
                    </button>
                    <span className="text-[11px] font-medium text-white/75">Hide</span>
                  </div>

                  <div className="flex flex-col items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('medium');
                        void endActiveCall();
                      }}
                      aria-label="End audio call"
                      className="w-14 h-14 rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center shadow-[0_12px_28px_-6px_rgba(244,63,94,0.65)] transition-all active:scale-95 cursor-pointer"
                    >
                      <PhoneOff className="w-6 h-6" />
                    </button>
                    <span className="text-[11px] font-medium text-white/75">End</span>
                  </div>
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
