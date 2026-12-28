import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowLeftRight,
  ChevronDown,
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
  Rows2,
  Smartphone,
  SmilePlus,
  Sparkles,
  SwitchCamera,
  Video,
  VideoOff,
  WifiOff,
  X,
} from 'lucide-react';
import {
  CALL_CAMERA_FILTER_CSS,
  type CallCameraFilterId,
  useAudioCall,
} from '../contexts/AudioCallContext';
import { useAuth } from '../contexts/AuthContext';
import { useBackButtonClose } from '../lib/backNavigation';
import { hapticTap } from '../lib/haptics';
import { Avatar } from './Avatar';
import { MobileScreenPresenter, type MobilePresenterMode } from './MobileScreenPresenter';

type VideoStageMode = 'remote_screen' | 'local_screen' | 'split_screens' | 'camera';
type CameraLayoutMode = 'pip' | 'split';
type PipCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
type DockTray = 'none' | 'effects' | 'reactions';

const CALL_REACTIONS = ['❤️', '😂', '🔥', '😍', '😭', '👏', '😮', '🎉'];

const CAMERA_FILTERS: Array<{
  id: CallCameraFilterId;
  label: string;
  swatch: string;
}> = [
  { id: 'none', label: 'Original', swatch: 'from-slate-600 to-slate-800' },
  { id: 'warm', label: 'Sunset', swatch: 'from-amber-400 via-orange-500 to-rose-500' },
  { id: 'glow', label: 'Soft Glow', swatch: 'from-rose-200 via-amber-200 to-orange-300' },
  { id: 'vivid', label: 'Vivid', swatch: 'from-sky-400 via-indigo-500 to-pink-500' },
  { id: 'cinema', label: 'Cinema', swatch: 'from-slate-500 via-sky-900 to-zinc-900' },
  { id: 'noir', label: 'Noir', swatch: 'from-zinc-200 via-zinc-500 to-zinc-950' },
];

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
  tone?: 'neutral' | 'warm' | 'rose';
}

function CallAmbientBackdrop({ avatarUrl, tone = 'neutral' }: CallAmbientBackdropProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const orbClasses =
    tone === 'rose'
      ? {
          primary: 'bg-rose-500/24',
          secondary: 'bg-amber-500/14',
        }
      : tone === 'warm'
        ? {
            primary: 'bg-[#FF5A36]/18',
            secondary: 'bg-[#1A63F5]/16',
          }
        : {
            primary: 'bg-slate-400/14',
            secondary: 'bg-sky-500/12',
          };

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#090B10]">
      {avatarUrl && !imgFailed && (
        <img
          src={avatarUrl}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="absolute inset-0 h-full w-full object-cover scale-125 blur-3xl opacity-45 saturate-125"
        />
      )}
      <div
        className={`absolute -top-24 -left-20 h-72 w-72 rounded-full blur-3xl animate-call-drift ${orbClasses.primary}`}
      />
      <div
        className={`absolute -bottom-24 -right-16 h-80 w-80 rounded-full blur-3xl animate-call-drift-slow ${orbClasses.secondary}`}
      />
      <div className="absolute inset-0 bg-gradient-to-b from-black/62 via-black/32 to-black/84" />
    </div>
  );
}

interface VideoFeedProps {
  stream: MediaStream | null;
  mediaVersion: number;
  mirrored?: boolean;
  cssFilter?: string;
  className?: string;
  label: string;
}

function VideoFeed({
  stream,
  mediaVersion,
  mirrored = false,
  cssFilter,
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
      style={cssFilter && cssFilter !== 'none' ? { filter: cssFilter } : undefined}
      className={`${className} ${mirrored ? '-scale-x-100' : ''}`}
    />
  );
}

interface AvatarPortraitStageProps {
  avatarUrl?: string | null;
  name: string;
  subtitle?: string;
  isMuted?: boolean;
  audioLevel?: number;
  ringVariant?: 'ringing' | 'connected' | 'reconnecting' | 'idle';
  compact?: boolean;
}

function AvatarPortraitStage({
  avatarUrl,
  name,
  subtitle,
  isMuted = false,
  audioLevel = 0,
  ringVariant = 'idle',
  compact = false,
}: AvatarPortraitStageProps) {
  const avatarRing =
    ringVariant === 'reconnecting'
      ? 'ring-amber-400/75'
      : ringVariant === 'connected'
        ? 'ring-white/30'
        : 'ring-white/20';

  return (
    <div className="relative w-full h-full flex flex-col items-center justify-center px-5 text-center select-none">
      <CallAmbientBackdrop avatarUrl={avatarUrl} tone="neutral" />
      <div className={`relative z-10 flex flex-col items-center ${compact ? 'space-y-3' : 'space-y-5'}`}>
        <div className="relative flex items-center justify-center">
          {ringVariant === 'ringing' && (
            <>
              <span
                className={`pointer-events-none absolute rounded-full border border-white/25 animate-call-ring ${
                  compact ? 'w-24 h-24' : 'w-36 h-36'
                }`}
              />
              <span
                className={`pointer-events-none absolute rounded-full border border-white/15 animate-call-ring ${
                  compact ? 'w-24 h-24' : 'w-36 h-36'
                }`}
                style={{ animationDelay: '0.85s' }}
              />
            </>
          )}
          <div
            className="relative rounded-full transition-shadow duration-100"
            style={{
              boxShadow:
                audioLevel > 0.04
                  ? `0 0 0 ${Math.round(6 + audioLevel * 18)}px rgba(255, 255, 255, ${(
                      0.12 +
                      audioLevel * 0.24
                    ).toFixed(2)})`
                  : undefined,
            }}
          >
            <Avatar
              src={avatarUrl}
              name={name}
              size="xl"
              className={`${
                compact ? 'w-20 h-20 sm:w-24 sm:h-24 text-2xl' : 'w-28 h-28 sm:w-32 sm:h-32 text-3xl'
              } ring-2 shadow-[0_24px_56px_rgba(0,0,0,0.65)] ${avatarRing}`}
            />
            {isMuted && (
              <span
                aria-label="Muted"
                className="absolute -bottom-0.5 -right-0.5 w-7 h-7 rounded-full bg-[#151923] border border-white/20 text-white flex items-center justify-center shadow-lg"
              >
                <MicOff className="w-3.5 h-3.5" />
              </span>
            )}
          </div>
        </div>

        <div className="space-y-1 max-w-xs">
          <h3
            className={`font-display font-bold tracking-tight text-white drop-shadow-sm ${
              compact ? 'text-base sm:text-lg' : 'text-2xl sm:text-3xl'
            }`}
          >
            {name}
          </h3>
          {subtitle && (
            <p
              className={`${compact ? 'text-xs' : 'text-sm'} ${
                ringVariant === 'reconnecting' ? 'text-amber-300 font-medium' : 'text-white/70'
              }`}
            >
              {subtitle}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function AudioCallOverlay() {
  const { profile } = useAuth();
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
    activeCameraFilter,
    callReactions,
    isMinimized,
    elapsedSeconds,
    notice,
    acceptIncomingCall,
    declineIncomingCall,
    endActiveCall,
    toggleMute,
    toggleCamera,
    switchCamera,
    setCameraFilter,
    sendCallReaction,
    upgradeToVideo,
    startScreenShare,
    startCustomScreenShare,
    stopScreenShare,
    switchToAudioOnly,
    retryFailedCall,
    dismissActiveCall,
    setMinimized,
    dismissNotice,
  } = useAudioCall();

  const [pipCorner, setPipCorner] = useState<PipCorner>('bottom-right');
  const [videoLayout, setVideoLayout] = useState<CameraLayoutMode>('pip');
  const [isLocalFocused, setIsLocalFocused] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [activeTray, setActiveTray] = useState<DockTray>('none');
  const [incomingExpanded, setIncomingExpanded] = useState(false);
  const [isUpgradingVideo, setIsUpgradingVideo] = useState(false);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number } | null>(null);
  const [stageMode, setStageMode] = useState<VideoStageMode>('camera');
  const [shareSheetOpen, setShareSheetOpen] = useState(false);
  const [presenterSession, setPresenterSession] = useState<{
    id: number;
    mode: MobilePresenterMode;
    files?: File[];
  } | null>(null);

  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const dragOriginRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const quickPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const prevRemoteSharingRef = useRef(false);
  const prevLocalSharingRef = useRef(false);

  const isMobileDevice =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

  const supportsCanvasFilter =
    typeof document !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function' &&
    typeof CanvasRenderingContext2D !== 'undefined' &&
    'filter' in CanvasRenderingContext2D.prototype;

  const localCssFilterFallback = !supportsCanvasFilter
    ? CALL_CAMERA_FILTER_CSS[activeCameraFilter]
    : undefined;

  const hasRemoteScreen = Boolean(isRemoteScreenSharing && remoteScreenStream);
  const hasLocalScreen = Boolean(
    (isScreenSharing && localScreenStream) || presenterSession !== null,
  );
  const bothScreensActive = hasRemoteScreen && hasLocalScreen;
  const anyScreenSharing = Boolean(hasRemoteScreen || hasLocalScreen);

  useBackButtonClose(shareSheetOpen, () => setShareSheetOpen(false));
  useBackButtonClose(activeTray !== 'none', () => setActiveTray('none'));
  useBackButtonClose(
    Boolean(activeCall && activeCall.phase === 'incoming' && incomingExpanded),
    () => setIncomingExpanded(false),
  );

  useEffect(() => {
    const isIncomingExpanded = Boolean(
      activeCall && activeCall.phase === 'incoming' && incomingExpanded,
    );
    if (!shareSheetOpen && activeTray === 'none' && !isIncomingExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (shareSheetOpen) {
        setShareSheetOpen(false);
      } else if (activeTray !== 'none') {
        setActiveTray('none');
      } else if (isIncomingExpanded) {
        setIncomingExpanded(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shareSheetOpen, activeTray, activeCall?.phase, incomingExpanded]);

  // Reset call-scoped UI state cleanly when call ends or changes
  useEffect(() => {
    setIncomingExpanded(false);
  }, [activeCall?.callId]);

  useEffect(() => {
    if (!activeCall) {
      dragOriginRef.current = null;
      setShareSheetOpen(false);
      setPresenterSession(null);
      setActiveTray('none');
      setIncomingExpanded(false);
      setIsLocalFocused(false);
      setVideoLayout('pip');
      setControlsVisible(true);
      setDragOffset(null);
      return;
    }
    if (activeCall.phase !== 'incoming') {
      setIncomingExpanded(false);
    }
    if (activeCall.mode !== 'video' || activeCall.phase !== 'connected') {
      setShareSheetOpen(false);
      setPresenterSession(null);
      if (activeCall.mode !== 'video') {
        setIsLocalFocused(false);
        setVideoLayout('pip');
      }
      if (!isLiveOrConnecting(activeCall.phase)) {
        setActiveTray('none');
      }
    }
  }, [activeCall?.callId, activeCall?.mode, activeCall?.phase]);

  function isLiveOrConnecting(phase: string) {
    return phase === 'connected' || phase === 'reconnecting' || phase === 'connecting';
  }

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
      setStageMode('remote_screen');
      setControlsVisible(true);
    } else if (localJustStarted) {
      setStageMode(hasRemoteScreen ? 'split_screens' : 'local_screen');
      setControlsVisible(true);
    } else {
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

  // Enable live Web Audio reactive rings whenever peer avatar is the hero focal point
  const shouldMonitorAudio = Boolean(
    activeCall &&
      activeCall.phase === 'connected' &&
      !isMinimized &&
      (!isVideoMode || (!showRemoteVideoFeed && stageMode === 'camera')),
  );
  const remoteAudioLevel = useAudioLevel(remoteStream, shouldMonitorAudio && !isRemoteMuted);

  if (typeof document === 'undefined') return null;

  const peerFirstName = activeCall ? getFirstName(activeCall.peerName) : 'Peer';
  const selfName = profile?.displayName || 'You';
  const selfAvatarUrl = profile?.avatarUrl || '';

  const statusLabel = (() => {
    if (!activeCall) return '';
    const mediaWord = activeCall.mode === 'video' ? 'video' : 'audio';
    switch (activeCall.phase) {
      case 'calling':
        return `Starting ${mediaWord}...`;
      case 'ringing_out':
        return 'Calling...';
      case 'incoming':
        return activeCall.callType === 'video' ? 'Video chat · Campusly' : 'Audio call · Campusly';
      case 'connecting':
        return 'Connecting...';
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
    if (activeCall.phase === 'calling') return 'Starting camera & audio...';
    if (activeCall.phase === 'ringing_out') return 'Ringing...';
    if (activeCall.phase === 'connecting') return 'Connecting...';
    if (activeCall.phase === 'reconnecting') return 'Reconnecting...';
    if (isRemoteAudioOnly) return 'Switched to audio only';
    if (isRemoteCameraOff) return 'Camera is off';
    return 'Waiting for video...';
  })();

  const showLocalVideoFeed = Boolean(localStream) && !isCameraOff && isVideoMode;
  const preferredScreenStream = hasRemoteScreen
    ? remoteScreenStream
    : hasLocalScreen
      ? localScreenStream
      : null;

  const singleScreenBannerText = hasRemoteScreen
    ? `${peerFirstName} is sharing screen`
    : 'Sharing your screen';

  // HUD automatically stays visible unless in pure connected video stage and user tapped to hide it
  const hudShown =
    controlsVisible ||
    activeTray !== 'none' ||
    shareSheetOpen ||
    anyScreenSharing ||
    activeCall?.phase !== 'connected' ||
    (!showRemoteVideoFeed && !isLocalFocused);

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

  const handlePipTapAction = () => {
    hapticTap('light');
    if (anyScreenSharing) {
      handleToggleScreenCamera();
    } else {
      setIsLocalFocused((prev) => !prev);
    }
  };

  const handlePipPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic/mobile pointer capture failures
    }
    dragOriginRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    };
  };

  const handlePipPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current;
    if (!origin || origin.pointerId !== e.pointerId) return;
    const dx = e.clientX - origin.startX;
    const dy = e.clientY - origin.startY;
    if (!origin.moved && Math.hypot(dx, dy) > 8) {
      origin.moved = true;
    }
    if (origin.moved) {
      setDragOffset({ x: dx, y: dy });
    }
  };

  const handlePipPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current;
    if (!origin || origin.pointerId !== e.pointerId) return;
    dragOriginRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (!origin.moved) {
      setDragOffset(null);
      handlePipTapAction();
      return;
    }

    // Snap PiP to the nearest of the 4 safe corners inside the video theater
    const stageRect = stageContainerRef.current?.getBoundingClientRect();
    if (stageRect) {
      const relX = e.clientX - stageRect.left;
      const relY = e.clientY - stageRect.top;
      const isRight = relX >= stageRect.width / 2;
      const isBottom = relY >= stageRect.height / 2;
      const nextCorner: PipCorner = isBottom
        ? isRight
          ? 'bottom-right'
          : 'bottom-left'
        : isRight
          ? 'top-right'
          : 'top-left';
      hapticTap('light');
      setPipCorner(nextCorner);
    }
    setDragOffset(null);
  };

  const pipCornerClasses = (() => {
    const bottomInset = hudShown
      ? anyScreenSharing
        ? 'bottom-[calc(env(safe-area-inset-bottom)+106px)] sm:bottom-24'
        : 'bottom-[calc(env(safe-area-inset-bottom)+108px)] sm:bottom-24'
      : 'bottom-[calc(env(safe-area-inset-bottom)+20px)] sm:bottom-6';

    const topInset = anyScreenSharing
      ? 'top-[calc(env(safe-area-inset-top)+118px)] sm:top-28'
      : hudShown
        ? 'top-[calc(env(safe-area-inset-top)+72px)] sm:top-20'
        : 'top-[calc(env(safe-area-inset-top)+18px)] sm:top-5';

    switch (pipCorner) {
      case 'top-left':
        return `${topInset} left-3 sm:left-5`;
      case 'top-right':
        return `${topInset} right-3 sm:right-5`;
      case 'bottom-left':
        return `${bottomInset} left-3 sm:left-5`;
      case 'bottom-right':
      default:
        return `${bottomInset} right-3 sm:right-5`;
    }
  })();

  const pipIsShowingSelf = !anyScreenSharing && !isLocalFocused;

  const floatingReactionsLayer = callReactions.length > 0 && (
    <div className="pointer-events-none fixed sm:absolute inset-0 z-30 overflow-hidden">
      {callReactions.map((burst) => (
        <div
          key={burst.id}
          style={{ left: `${burst.xPercent}%` }}
          className="absolute bottom-28 -translate-x-1/2 flex flex-col items-center animate-call-reaction-float"
        >
          <span className="text-4xl sm:text-5xl drop-shadow-[0_10px_24px_rgba(0,0,0,0.45)]">
            {burst.emoji}
          </span>
          {!burst.isSelf && (
            <span className="mt-0.5 px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-md text-[10px] font-semibold text-white/90 whitespace-nowrap">
              {getFirstName(burst.senderName)}
            </span>
          )}
        </div>
      ))}
    </div>
  );

  const hasTopIncomingBanner = Boolean(
    activeCall && activeCall.phase === 'incoming' && !incomingExpanded,
  );
  const hasTopOngoingBanner = Boolean(
    activeCall && isMinimized && activeCall.phase !== 'incoming' && !isTerminalPhase,
  );
  const hasTopCallBanner = hasTopIncomingBanner || hasTopOngoingBanner;
  const callModeLabel = isVideoMode ? 'Video chat' : 'Audio call';

  return createPortal(
    <>
      {/* Non-blocking status/error notice banner (offset below top call banner when visible) */}
      {notice && (
        <div
          className={`fixed ${
            hasTopCallBanner
              ? 'top-[calc(env(safe-area-inset-top)+82px)]'
              : 'top-[calc(env(safe-area-inset-top)+14px)]'
          } right-4 left-4 sm:left-auto sm:w-[400px] z-[110] rounded-2xl bg-white/95 dark:bg-[#121826]/95 backdrop-blur-xl border border-slate-900/10 dark:border-white/14 shadow-2xl p-4 flex items-start gap-3 animate-page-enter`}
        >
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

      {/* Instagram-Style Top In-App Incoming Call Notification Banner */}
      {activeCall && hasTopIncomingBanner && (
        <div
          role="alert"
          className="fixed top-[calc(env(safe-area-inset-top)+8px)] inset-x-3 sm:left-1/2 sm:-translate-x-1/2 sm:w-[460px] z-[95] rounded-[24px] bg-[#0D121C]/95 backdrop-blur-2xl text-white border border-white/16 shadow-[0_24px_60px_-14px_rgba(0,0,0,0.75)] p-2.5 pl-3 flex items-center gap-3 animate-page-enter"
        >
          <button
            type="button"
            onClick={() => {
              hapticTap('light');
              setIncomingExpanded(true);
            }}
            className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer group"
          >
            <div className="relative shrink-0">
              <Avatar
                src={activeCall.peerAvatarUrl}
                name={activeCall.peerName}
                size="md"
                className="w-11 h-11 ring-2 ring-emerald-400/60"
              />
              <span className="absolute -bottom-0.5 -right-0.5 w-4.5 h-4.5 rounded-full bg-emerald-500 text-white ring-2 ring-[#0D121C] flex items-center justify-center">
                {activeCall.callType === 'video' ? (
                  <Video className="w-2.5 h-2.5" />
                ) : (
                  <Phone className="w-2.5 h-2.5" />
                )}
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-bold text-white truncate group-hover:text-white/85 transition-colors leading-tight">
                {activeCall.peerName}
              </p>
              <p className="mt-0.5 text-[11.5px] font-medium text-white/70 truncate">
                {activeCall.callType === 'video' ? 'Incoming video chat' : 'Incoming audio call'} · Tap to expand
              </p>
            </div>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                hapticTap('medium');
                void declineIncomingCall();
              }}
              aria-label="Decline call"
              className="w-11 h-11 rounded-full bg-rose-500 hover:bg-rose-600 active:scale-95 text-white flex items-center justify-center shadow-lg transition-all cursor-pointer"
            >
              <PhoneOff className="w-4.5 h-4.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                hapticTap('success');
                void acceptIncomingCall(activeCall.callType === 'video' ? 'video' : 'audio');
              }}
              aria-label="Accept call"
              className="w-11 h-11 rounded-full bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white flex items-center justify-center shadow-lg transition-all cursor-pointer"
            >
              {activeCall.callType === 'video' ? (
                <Video className="w-4.5 h-4.5" />
              ) : (
                <Phone className="w-4.5 h-4.5" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Instagram-Style Top In-App Ongoing Call Notification Strip (when minimized across Campusly) */}
      {activeCall && hasTopOngoingBanner && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-[calc(env(safe-area-inset-top)+8px)] inset-x-3 sm:left-1/2 sm:-translate-x-1/2 sm:w-[460px] z-[95] rounded-[22px] bg-[#0D121C]/94 backdrop-blur-2xl text-white border border-white/16 shadow-[0_20px_50px_-14px_rgba(0,0,0,0.72)] p-2 pl-2.5 flex items-center gap-2.5 animate-page-enter"
        >
          <button
            type="button"
            onClick={() => {
              hapticTap('light');
              setMinimized(false);
            }}
            className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer group"
          >
            {isVideoMode && (hasRemoteScreen || showRemoteVideoFeed) ? (
              <div className="relative w-11 h-11 rounded-2xl overflow-hidden bg-black border border-white/18 shrink-0">
                <VideoFeed
                  stream={hasRemoteScreen ? remoteScreenStream : remoteStream}
                  mediaVersion={hasRemoteScreen ? screenMediaVersion : remoteMediaVersion}
                  label={`Ongoing call with ${activeCall.peerName}`}
                  className={`w-full h-full ${hasRemoteScreen ? 'object-contain' : 'object-cover'}`}
                />
                {hasRemoteScreen && (
                  <span className="absolute bottom-0.5 right-0.5 w-4 h-4 rounded-md bg-emerald-500/90 text-white flex items-center justify-center">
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
                  className="w-10 h-10 ring-2 ring-white/20"
                />
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full ring-2 ring-[#0D121C] ${
                    activeCall.phase === 'reconnecting'
                      ? 'bg-amber-400'
                      : activeCall.phase === 'connected'
                        ? 'bg-emerald-400 animate-pulse'
                        : 'bg-sky-400'
                  }`}
                />
              </div>
            )}

            <div className="min-w-0 flex-1 pr-0.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <p className="text-[13px] font-bold text-white truncate group-hover:text-white/85 transition-colors leading-tight">
                  {activeCall.peerName}
                </p>
                {isMuted && (
                  <MicOff className="w-3 h-3 text-amber-300 shrink-0" aria-label="Muted" />
                )}
              </div>
              <p
                className={`mt-0.5 text-[11px] font-mono tabular-nums truncate ${
                  activeCall.phase === 'reconnecting'
                    ? 'text-amber-300'
                    : activeCall.phase === 'connected'
                      ? 'text-emerald-400'
                      : 'text-white/70'
                }`}
              >
                {callModeLabel} · {anyScreenSharing ? `${statusLabel} · Screen` : statusLabel}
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
              className={`min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isMuted ? 'bg-white text-slate-900' : 'bg-white/14 hover:bg-white/24 text-white'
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
                className={`min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  isCameraOff
                    ? 'bg-white text-slate-900'
                    : 'bg-white/14 hover:bg-white/24 text-white'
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
              aria-label="Return to call"
              className="hidden sm:flex min-h-[40px] min-w-[40px] rounded-full bg-white/14 hover:bg-white/24 text-white items-center justify-center transition-colors cursor-pointer"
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
              className="min-h-[40px] min-w-[40px] rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Full Call Theater / Modal */}
      {activeCall &&
        ((!isMinimized && activeCall.phase !== 'incoming') ||
          (activeCall.phase === 'incoming' && incomingExpanded) ||
          isTerminalPhase) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${activeCall.mode === 'video' ? 'Video' : 'Audio'} call with ${activeCall.peerName}`}
          className={`fixed inset-0 z-[90] flex justify-center ${
            !isTerminalPhase
              ? 'bg-[#090B10] sm:bg-black/82 sm:backdrop-blur-md items-stretch sm:items-center sm:p-5'
              : 'bg-black/72 backdrop-blur-md items-end sm:items-center p-4 pb-[calc(env(safe-area-inset-bottom)+16px)]'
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
                  className="w-24 h-24 ring-2 ring-white/20 shadow-2xl"
                />
                <div className="space-y-1.5">
                  <h2 className="font-display text-2xl font-bold tracking-tight">
                    {activeCall.peerName}
                  </h2>
                  <p className="text-sm text-white/75">
                    {activeCall.endedDetail || 'Call ended.'}
                  </p>
                  {elapsedSeconds > 0 && (
                    <p className="font-mono text-xs text-white/55 tabular-nums">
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
            /* 3. INCOMING CALL SCREEN (Instagram blurred-portrait aesthetic) */
            <div className="relative w-full h-[100dvh] sm:h-[min(660px,86vh)] sm:max-w-[400px] sm:rounded-[36px] text-white sm:border sm:border-white/14 shadow-2xl overflow-hidden flex flex-col justify-between">
              <CallAmbientBackdrop avatarUrl={activeCall.peerAvatarUrl} tone="neutral" />

              {/* Top Call Descriptor + Collapse to Notification Banner */}
              <div className="relative z-10 px-5 pt-[calc(env(safe-area-inset-top)+20px)] sm:pt-6 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    hapticTap('light');
                    setIncomingExpanded(false);
                  }}
                  aria-label="Collapse incoming call to top notification"
                  className="w-10 h-10 rounded-full bg-white/12 hover:bg-white/22 backdrop-blur-md flex items-center justify-center text-white transition-colors cursor-pointer"
                >
                  <ChevronDown className="w-5 h-5" />
                </button>
                <div className="inline-flex items-center gap-2 text-xs font-medium tracking-wide text-white/80">
                  {activeCall.callType === 'video' ? (
                    <Video className="w-3.5 h-3.5 text-white/85" />
                  ) : (
                    <Phone className="w-3.5 h-3.5 text-white/85" />
                  )}
                  <span>{statusLabel}</span>
                </div>
                <span className="w-10 h-10" aria-hidden="true" />
              </div>

              {/* Center Caller Identity + Sonar Ring */}
              <div className="relative z-10 px-6 flex flex-col items-center text-center">
                <div className="relative flex items-center justify-center mb-7">
                  <span className="pointer-events-none absolute w-36 h-36 rounded-full border border-white/30 animate-call-ring" />
                  <span
                    className="pointer-events-none absolute w-36 h-36 rounded-full border border-white/18 animate-call-ring"
                    style={{ animationDelay: '0.85s' }}
                  />
                  <Avatar
                    src={activeCall.peerAvatarUrl}
                    name={activeCall.peerName}
                    size="xl"
                    className="w-28 h-28 text-3xl ring-2 ring-white/30 shadow-[0_24px_60px_rgba(0,0,0,0.6)]"
                  />
                </div>
                <h2 className="font-display text-3xl font-bold tracking-tight text-white">
                  {activeCall.peerName}
                </h2>
                <p className="mt-2 text-sm font-medium text-white/75">
                  {activeCall.callType === 'video'
                    ? 'Would like to video chat'
                    : 'Audio call incoming...'}
                </p>
              </div>

              {/* Bottom Tactile Answer / Decline Controls */}
              <div className="relative z-10 px-7 pb-[calc(env(safe-area-inset-bottom)+34px)] sm:pb-9 space-y-5">
                {activeCall.callType === 'video' && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('medium');
                        void acceptIncomingCall('audio');
                      }}
                      className="min-h-[44px] px-5 rounded-full bg-white/14 hover:bg-white/22 backdrop-blur-xl border border-white/15 text-white font-medium text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>Join with audio only</span>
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
            /* 4. INSTAGRAM-STYLE ACTIVE VIDEO CALL THEATER */
            <div className="relative w-full h-[100dvh] sm:h-[min(88vh,800px)] sm:max-w-5xl sm:rounded-[34px] bg-[#090B10] text-white sm:border sm:border-white/14 shadow-2xl overflow-hidden flex flex-col">
              {/* Primary Stage Canvas (tap empty stage in full-screen call to toggle HUD) */}
              <div
                ref={stageContainerRef}
                onClick={() => {
                  if (shareSheetOpen) return;
                  if (activeTray !== 'none') {
                    setActiveTray('none');
                    return;
                  }
                  if (
                    activeCall.phase === 'connected' &&
                    stageMode === 'camera' &&
                    videoLayout === 'pip' &&
                    !anyScreenSharing &&
                    (showRemoteVideoFeed || (isLocalFocused && showLocalVideoFeed))
                  ) {
                    setControlsVisible((v) => !v);
                  }
                }}
                className="relative flex-1 w-full h-full bg-[#090B10] overflow-hidden"
              >
                {stageMode === 'split_screens' && bothScreensActive ? (
                  /* TWO-WAY SIMULTANEOUS SCREEN SHARE SPLIT VIEW */
                  <div className="w-full h-full bg-[#05070C] pt-[calc(env(safe-area-inset-top)+104px)] sm:pt-28 pb-[calc(env(safe-area-inset-bottom)+104px)] sm:pb-24 px-3 sm:px-5 grid grid-cols-1 md:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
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
                      <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-md text-[11px] font-semibold text-emerald-300 inline-flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                        <span>{peerFirstName}&apos;s screen</span>
                      </span>
                      <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-md text-[11px] text-white/85 opacity-0 group-hover:opacity-100 transition-opacity">
                        Focus
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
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
                      <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-md text-[11px] font-semibold text-sky-300 inline-flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                        <span>Your screen</span>
                      </span>
                      <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-md text-[11px] text-white/85 opacity-0 group-hover:opacity-100 transition-opacity">
                        Focus
                      </span>
                    </button>
                  </div>
                ) : stageMode === 'remote_screen' && hasRemoteScreen ? (
                  /* PEER'S SHARED SCREEN PRIMARY VIEW */
                  <div className="w-full h-full bg-[#05070C] flex items-center justify-center">
                    <VideoFeed
                      stream={remoteScreenStream}
                      mediaVersion={screenMediaVersion}
                      label={`${activeCall.peerName}'s shared screen`}
                      className="w-full h-full object-contain"
                    />
                  </div>
                ) : stageMode === 'local_screen' && hasLocalScreen ? (
                  /* LOCAL USER'S SHARED SCREEN PRIMARY VIEW */
                  presenterSession ? null : (
                    <div className="w-full h-full bg-[#05070C] flex items-center justify-center">
                      <VideoFeed
                        stream={localScreenStream}
                        mediaVersion={screenMediaVersion}
                        label="Your shared screen"
                        className="w-full h-full object-contain"
                      />
                    </div>
                  )
                ) : videoLayout === 'split' && !anyScreenSharing ? (
                  /* INSTAGRAM 50/50 SPLIT-SCREEN CAMERA LAYOUT (Peer top/left · You bottom/right) */
                  <div className="w-full h-full grid grid-rows-2 md:grid-rows-1 md:grid-cols-2 gap-1.5 p-1.5 bg-black">
                    {/* Peer Half */}
                    <div className="relative w-full h-full rounded-[22px] overflow-hidden bg-[#0E1119]">
                      {showRemoteVideoFeed ? (
                        <VideoFeed
                          stream={remoteStream}
                          mediaVersion={remoteMediaVersion}
                          label={`Live video from ${activeCall.peerName}`}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <AvatarPortraitStage
                          avatarUrl={activeCall.peerAvatarUrl}
                          name={activeCall.peerName}
                          subtitle={remoteFallbackMessage}
                          isMuted={isRemoteMuted}
                          audioLevel={remoteAudioLevel}
                          ringVariant={
                            activeCall.phase === 'reconnecting'
                              ? 'reconnecting'
                              : activeCall.phase === 'connected'
                                ? 'connected'
                                : 'ringing'
                          }
                          compact
                        />
                      )}
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-white">
                        <span className="truncate">{peerFirstName}</span>
                        {isRemoteMuted && <MicOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
                      </div>
                    </div>

                    {/* Local Self Half */}
                    <div className="relative w-full h-full rounded-[22px] overflow-hidden bg-[#0E1119]">
                      {showLocalVideoFeed ? (
                        <VideoFeed
                          stream={localStream}
                          mediaVersion={localMediaVersion}
                          mirrored={facingMode === 'user'}
                          cssFilter={localCssFilterFallback}
                          label="Your camera preview"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <AvatarPortraitStage
                          avatarUrl={selfAvatarUrl}
                          name={selfName}
                          subtitle="Camera off"
                          isMuted={isMuted}
                          compact
                        />
                      )}
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-white">
                        <span>You</span>
                        {isMuted && <MicOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
                      </div>
                    </div>
                  </div>
                ) : isLocalFocused ? (
                  /* SWAPPED MAIN STAGE: LOCAL USER FULL-BLEED (CAMERA OR SELF PROFILE PICTURE) */
                  showLocalVideoFeed ? (
                    <VideoFeed
                      stream={localStream}
                      mediaVersion={localMediaVersion}
                      mirrored={facingMode === 'user'}
                      cssFilter={localCssFilterFallback}
                      label="Your camera preview"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <AvatarPortraitStage
                      avatarUrl={selfAvatarUrl}
                      name={selfName}
                      subtitle="Your camera is off"
                      isMuted={isMuted}
                    />
                  )
                ) : showRemoteVideoFeed ? (
                  /* DEFAULT MAIN STAGE: PEER LIVE VIDEO FULL-BLEED */
                  <VideoFeed
                    stream={remoteStream}
                    mediaVersion={remoteMediaVersion}
                    label={`Live video from ${activeCall.peerName}`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  /* PEER CAMERA OFF / RINGING / RECONNECTING: BLURRED PHOTO BACKDROP + LARGE PROFILE PICTURE */
                  <AvatarPortraitStage
                    avatarUrl={activeCall.peerAvatarUrl}
                    name={activeCall.peerName}
                    subtitle={remoteFallbackMessage}
                    isMuted={isRemoteMuted}
                    audioLevel={remoteAudioLevel}
                    ringVariant={
                      activeCall.phase === 'reconnecting'
                        ? 'reconnecting'
                        : activeCall.phase === 'connected'
                          ? 'connected'
                          : 'ringing'
                    }
                  />
                )}

                {/* Floating Live Reactions Overlay */}
                {floatingReactionsLayer}

                {/* Live Mobile Photo / Screenshot / Whiteboard Presenter */}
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

                {/* Hidden Photo/Screenshot Picker */}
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

                {/* Top Overlay Header + Instagram Quick Actions */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  className={`pointer-events-none absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/78 via-black/32 to-transparent px-4 sm:px-6 pt-[calc(env(safe-area-inset-top)+14px)] sm:pt-5 pb-12 space-y-3 transition-all duration-200 ${
                    hudShown ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          hapticTap('light');
                          setMinimized(true);
                        }}
                        aria-label="Minimize video call"
                        title="Minimize"
                        className="pointer-events-auto min-h-[44px] min-w-[44px] rounded-full bg-black/40 hover:bg-black/60 backdrop-blur-xl border border-white/14 flex items-center justify-center text-white transition-colors cursor-pointer shrink-0"
                      >
                        <ChevronDown className="w-5 h-5" />
                      </button>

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
                                  : 'text-white/85'
                              }
                            >
                              {statusLabel}
                            </span>
                          </span>
                          <span className="text-white/35">·</span>
                          <span className="text-white/70 text-[11px] font-sans">
                            {bothScreensActive
                              ? '2 Screens Live'
                              : anyScreenSharing
                                ? 'Screen Share'
                                : videoLayout === 'split'
                                  ? 'Split View'
                                  : 'Video'}
                          </span>
                          {isRemoteMuted && activeCall.phase === 'connected' && (
                            <>
                              <span className="text-white/35">·</span>
                              <span className="text-amber-300 inline-flex items-center gap-1 font-sans">
                                <MicOff className="w-3 h-3" />
                                {peerFirstName} muted
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Top-Right Instagram Controls: Flip · Layout · Audio-only */}
                    <div className="pointer-events-auto flex items-center gap-2 shrink-0">
                      {canSwitchCamera && !isCameraOff && (
                        <button
                          type="button"
                          disabled={isSwitchingCamera}
                          onClick={() => {
                            hapticTap('light');
                            void switchCamera();
                          }}
                          aria-label="Flip front or rear camera"
                          title="Flip camera"
                          className="min-h-[44px] min-w-[44px] rounded-full bg-black/40 hover:bg-black/60 disabled:opacity-50 backdrop-blur-xl border border-white/14 flex items-center justify-center text-white transition-colors cursor-pointer"
                        >
                          {isSwitchingCamera ? (
                            <Loader2 className="w-4.5 h-4.5 animate-spin" />
                          ) : (
                            <SwitchCamera className="w-4.5 h-4.5" />
                          )}
                        </button>
                      )}

                      {!anyScreenSharing && (
                        <button
                          type="button"
                          onClick={() => {
                            hapticTap('light');
                            setIsLocalFocused(false);
                            setVideoLayout((cur) => (cur === 'pip' ? 'split' : 'pip'));
                          }}
                          aria-label={
                            videoLayout === 'split'
                              ? 'Switch to floating picture-in-picture layout'
                              : 'Switch to 50/50 split-screen layout'
                          }
                          aria-pressed={videoLayout === 'split'}
                          title={videoLayout === 'split' ? 'Floating view' : 'Split layout'}
                          className={`min-h-[44px] min-w-[44px] rounded-full backdrop-blur-xl border flex items-center justify-center transition-colors cursor-pointer ${
                            videoLayout === 'split'
                              ? 'bg-white text-slate-900 border-white'
                              : 'bg-black/40 hover:bg-black/60 text-white border-white/14'
                          }`}
                        >
                          {isMobileDevice ? (
                            <Rows2 className="w-4.5 h-4.5" />
                          ) : (
                            <Columns2 className="w-4.5 h-4.5" />
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          hapticTap('light');
                          void switchToAudioOnly();
                        }}
                        aria-label="Switch to audio only without disconnecting"
                        title="Switch to audio only"
                        className="min-h-[44px] min-w-[44px] rounded-full bg-black/40 hover:bg-black/60 backdrop-blur-xl border border-white/14 flex items-center justify-center text-white transition-colors cursor-pointer"
                      >
                        <Phone className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Active Screen-Sharing Switcher Bar */}
                  {bothScreensActive ? (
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

                {/* Draggable 4-Corner Snapping + Tap-to-Swap Floating PiP Preview */}
                {(anyScreenSharing || videoLayout === 'pip') && (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handlePipTapAction();
                      }
                    }}
                    onPointerDown={handlePipPointerDown}
                    onPointerMove={handlePipPointerMove}
                    onPointerUp={handlePipPointerUp}
                    onPointerCancel={() => {
                      dragOriginRef.current = null;
                      setDragOffset(null);
                    }}
                    aria-label={
                      anyScreenSharing
                        ? stageMode === 'camera'
                          ? 'Switch main view to shared screen'
                          : 'Switch main view to camera'
                        : isLocalFocused
                          ? `Tap to focus ${peerFirstName}'s view, or drag to reposition`
                          : 'Tap to swap self view to main screen, or drag to reposition'
                    }
                    title={
                      anyScreenSharing
                        ? 'Tap to switch view · Drag to move'
                        : 'Tap to swap views · Drag to move'
                    }
                    style={
                      dragOffset
                        ? {
                            transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) scale(1.03)`,
                            touchAction: 'none',
                          }
                        : { touchAction: 'none' }
                    }
                    className={`absolute z-20 ${
                      anyScreenSharing
                        ? 'w-[126px] h-[94px] sm:w-[206px] sm:h-[128px]'
                        : 'w-[104px] h-[152px] sm:w-[178px] sm:h-[122px]'
                    } rounded-[22px] overflow-hidden border border-white/25 bg-[#10131C] shadow-[0_20px_44px_-10px_rgba(0,0,0,0.8)] select-none cursor-grab active:cursor-grabbing ${
                      dragOffset ? '' : 'transition-all duration-300'
                    } ${pipCornerClasses}`}
                  >
                    {anyScreenSharing ? (
                      stageMode !== 'camera' ? (
                        showRemoteVideoFeed ? (
                          <VideoFeed
                            stream={remoteStream}
                            mediaVersion={remoteMediaVersion}
                            label={`${activeCall.peerName}'s camera`}
                            className="w-full h-full object-cover pointer-events-none"
                          />
                        ) : (
                          <div className="relative w-full h-full flex flex-col items-center justify-center">
                            <CallAmbientBackdrop avatarUrl={activeCall.peerAvatarUrl} tone="neutral" />
                            <Avatar
                              src={activeCall.peerAvatarUrl}
                              name={activeCall.peerName}
                              size="md"
                              className="relative z-10 w-12 h-12 ring-2 ring-white/25 shadow-lg"
                            />
                          </div>
                        )
                      ) : preferredScreenStream ? (
                        <VideoFeed
                          stream={preferredScreenStream}
                          mediaVersion={screenMediaVersion}
                          label="Shared screen preview"
                          className="w-full h-full object-contain bg-black pointer-events-none"
                        />
                      ) : null
                    ) : pipIsShowingSelf ? (
                      /* Self-View inside PiP: Live camera OR Local user's Profile Picture! */
                      showLocalVideoFeed ? (
                        <VideoFeed
                          stream={localStream}
                          mediaVersion={localMediaVersion}
                          mirrored={facingMode === 'user'}
                          cssFilter={localCssFilterFallback}
                          label="Your camera preview"
                          className="w-full h-full object-cover pointer-events-none"
                        />
                      ) : (
                        <div className="relative w-full h-full flex flex-col items-center justify-center gap-1.5">
                          <CallAmbientBackdrop avatarUrl={selfAvatarUrl} tone="neutral" />
                          <div className="relative z-10 flex flex-col items-center gap-1.5">
                            <Avatar
                              src={selfAvatarUrl}
                              name={selfName}
                              size="md"
                              className="w-12 h-12 sm:w-14 sm:h-14 ring-2 ring-white/25 shadow-xl"
                            />
                            <span className="text-[10px] font-medium text-white/70 inline-flex items-center gap-1">
                              <VideoOff className="w-2.5 h-2.5" />
                              Off
                            </span>
                          </div>
                        </div>
                      )
                    ) : /* Swapped: Remote Peer inside PiP (Live camera OR Peer's Profile Picture!) */
                    showRemoteVideoFeed ? (
                      <VideoFeed
                        stream={remoteStream}
                        mediaVersion={remoteMediaVersion}
                        label={`${activeCall.peerName}'s camera`}
                        className="w-full h-full object-cover pointer-events-none"
                      />
                    ) : (
                      <div className="relative w-full h-full flex flex-col items-center justify-center gap-1.5">
                        <CallAmbientBackdrop avatarUrl={activeCall.peerAvatarUrl} tone="neutral" />
                        <div className="relative z-10 flex flex-col items-center gap-1.5">
                          <Avatar
                            src={activeCall.peerAvatarUrl}
                            name={activeCall.peerName}
                            size="md"
                            className="w-12 h-12 sm:w-14 sm:h-14 ring-2 ring-white/25 shadow-xl"
                          />
                          <span className="text-[10px] font-medium text-white/70 inline-flex items-center gap-1">
                            <VideoOff className="w-2.5 h-2.5" />
                            Off
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/82 to-transparent px-2.5 py-1.5 flex items-center justify-between text-[11px] font-semibold text-white">
                      <span className="truncate">
                        {anyScreenSharing
                          ? stageMode !== 'camera'
                            ? peerFirstName
                            : hasRemoteScreen
                              ? `${peerFirstName}'s screen`
                              : 'Your screen'
                          : pipIsShowingSelf
                            ? 'You'
                            : peerFirstName}
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0">
                        {(pipIsShowingSelf ? isMuted : isRemoteMuted) && (
                          <MicOff className="w-3 h-3 text-amber-300" />
                        )}
                        <ArrowLeftRight className="w-3 h-3 opacity-80" />
                      </span>
                    </div>
                  </div>
                )}

                {/* Bottom Instagram Trays (Camera Effects or Live Reactions) + Floating Control Dock */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/84 via-black/38 to-transparent px-3 sm:px-6 pt-12 pb-[calc(env(safe-area-inset-bottom)+18px)] sm:pb-6 flex flex-col items-center gap-3 transition-all duration-200 ${
                    hudShown ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3'
                  }`}
                >
                  {/* Tray 1: Instagram Live Camera Effects Strip */}
                  {activeTray === 'effects' && (
                    <div className="pointer-events-auto max-w-full rounded-[26px] bg-[#11151F]/88 backdrop-blur-2xl border border-white/14 shadow-2xl px-3 py-2.5 animate-sheet-up">
                      <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar">
                        {CAMERA_FILTERS.map((filter) => {
                          const selected = activeCameraFilter === filter.id;
                          return (
                            <button
                              key={filter.id}
                              type="button"
                              onClick={() => {
                                hapticTap('light');
                                if (isCameraOff) {
                                  void toggleCamera();
                                }
                                void setCameraFilter(filter.id);
                              }}
                              className="flex flex-col items-center gap-1.5 shrink-0 min-w-[54px] cursor-pointer group"
                            >
                              <div
                                className={`w-12 h-12 rounded-full p-0.5 transition-all ${
                                  selected
                                    ? 'ring-2 ring-white scale-105'
                                    : 'ring-1 ring-white/20 opacity-85 group-hover:opacity-100'
                                }`}
                              >
                                <div
                                  className={`w-full h-full rounded-full overflow-hidden bg-gradient-to-br ${filter.swatch} flex items-center justify-center`}
                                >
                                  {selfAvatarUrl ? (
                                    <img
                                      src={selfAvatarUrl}
                                      alt=""
                                      referrerPolicy="no-referrer"
                                      style={{ filter: CALL_CAMERA_FILTER_CSS[filter.id] }}
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <Sparkles className="w-4 h-4 text-white/90" />
                                  )}
                                </div>
                              </div>
                              <span
                                className={`text-[10.5px] font-medium whitespace-nowrap ${
                                  selected ? 'text-white font-semibold' : 'text-white/70'
                                }`}
                              >
                                {filter.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Tray 2: Instagram Live Emoji Reaction Bar */}
                  {activeTray === 'reactions' && (
                    <div className="pointer-events-auto max-w-full rounded-full bg-[#11151F]/88 backdrop-blur-2xl border border-white/14 shadow-2xl px-2.5 py-2 flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar animate-sheet-up">
                      {CALL_REACTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => {
                            hapticTap('light');
                            sendCallReaction(emoji);
                          }}
                          aria-label={`Send ${emoji} reaction`}
                          className="min-h-[44px] min-w-[44px] rounded-full hover:bg-white/14 active:scale-125 flex items-center justify-center text-2xl transition-transform cursor-pointer shrink-0"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Instagram Frosted Bottom Control Dock */}
                  <div className="pointer-events-auto inline-flex items-center justify-center gap-2 sm:gap-3 px-3 sm:px-4 py-2.5 rounded-[30px] bg-[#11151F]/80 backdrop-blur-2xl border border-white/12 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.82)]">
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
                      className={`min-h-[46px] min-w-[46px] sm:min-h-[50px] sm:min-w-[50px] rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                        isCameraOff
                          ? 'bg-white text-slate-900 shadow-md'
                          : 'bg-white/14 hover:bg-white/24 text-white'
                      }`}
                    >
                      {isCameraOff ? (
                        <VideoOff className="w-5 h-5" />
                      ) : (
                        <Video className="w-5 h-5" />
                      )}
                    </button>

                    {/* Mic Mute / Unmute */}
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('light');
                        toggleMute();
                      }}
                      aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                      aria-pressed={isMuted}
                      title={isMuted ? 'Unmute' : 'Mute'}
                      className={`min-h-[46px] min-w-[46px] sm:min-h-[50px] sm:min-w-[50px] rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                        isMuted
                          ? 'bg-white text-slate-900 shadow-md'
                          : 'bg-white/14 hover:bg-white/24 text-white'
                      }`}
                    >
                      {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                    </button>

                    {/* Instagram Camera Effects */}
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('light');
                        setActiveTray((t) => (t === 'effects' ? 'none' : 'effects'));
                      }}
                      aria-label="Camera effects and filters"
                      aria-pressed={activeTray === 'effects' || activeCameraFilter !== 'none'}
                      title="Effects"
                      className={`relative min-h-[46px] min-w-[46px] sm:min-h-[50px] sm:min-w-[50px] rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                        activeTray === 'effects'
                          ? 'bg-white text-slate-900 shadow-md'
                          : activeCameraFilter !== 'none'
                            ? 'bg-white/28 text-white ring-1 ring-white/40'
                            : 'bg-white/14 hover:bg-white/24 text-white'
                      }`}
                    >
                      <Sparkles className="w-5 h-5" />
                      {activeCameraFilter !== 'none' && activeTray !== 'effects' && (
                        <span className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-amber-300" />
                      )}
                    </button>

                    {/* Live Call Reactions */}
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('light');
                        setActiveTray((t) => (t === 'reactions' ? 'none' : 'reactions'));
                      }}
                      aria-label="Send live reaction"
                      aria-pressed={activeTray === 'reactions'}
                      title="Reactions"
                      className={`min-h-[46px] min-w-[46px] sm:min-h-[50px] sm:min-w-[50px] rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                        activeTray === 'reactions'
                          ? 'bg-white text-slate-900 shadow-md'
                          : 'bg-white/14 hover:bg-white/24 text-white'
                      }`}
                    >
                      <SmilePlus className="w-5 h-5" />
                    </button>

                    {/* Share Screen / Photos / Whiteboard */}
                    <button
                      type="button"
                      disabled={!isScreenShareSupported || activeCall.phase !== 'connected'}
                      onClick={() => {
                        hapticTap('medium');
                        setActiveTray('none');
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
                          : 'Share screen, photos, or whiteboard'
                      }
                      className={`min-h-[46px] min-w-[46px] sm:min-h-[50px] sm:min-w-[50px] rounded-full flex items-center justify-center transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
                        isScreenSharing || presenterSession
                          ? 'bg-[#FF5A36] hover:bg-[#E54522] text-white shadow-[0_8px_22px_-4px_rgba(255,90,54,0.6)]'
                          : 'bg-white/14 hover:bg-white/24 text-white'
                      }`}
                    >
                      {isScreenSharing || presenterSession ? (
                        <MonitorOff className="w-5 h-5" />
                      ) : (
                        <MonitorUp className="w-5 h-5" />
                      )}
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
                      className="min-h-[46px] min-w-[54px] sm:min-h-[50px] sm:min-w-[60px] rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center shadow-[0_10px_24px_-6px_rgba(244,63,94,0.65)] transition-all active:scale-95 cursor-pointer"
                    >
                      <PhoneOff className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                {/* Mobile & Universal Share Action Sheet */}
                {shareSheetOpen && (
                  <div
                    onClick={() => setShareSheetOpen(false)}
                    className="absolute inset-0 z-40 bg-black/62 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-5 animate-page-enter"
                  >
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="w-full max-w-sm rounded-[28px] bg-[#10141E]/96 backdrop-blur-2xl border border-white/14 shadow-2xl p-4 pb-[calc(env(safe-area-inset-bottom)+16px)] sm:pb-4 space-y-2.5 text-white animate-sheet-up"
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
                          className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/18 flex items-center justify-center text-white/80 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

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
            /* 5. INSTAGRAM-STYLE ACTIVE AUDIO CALL SCREEN */
            <div className="relative w-full h-[100dvh] sm:h-[min(660px,86vh)] sm:max-w-[400px] sm:rounded-[36px] text-white sm:border sm:border-white/14 shadow-2xl overflow-hidden flex flex-col justify-between">
              <CallAmbientBackdrop avatarUrl={activeCall.peerAvatarUrl} tone="neutral" />

              {floatingReactionsLayer}

              {/* Top Bar */}
              <div className="relative z-10 px-5 pt-[calc(env(safe-area-inset-top)+18px)] sm:pt-6 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    hapticTap('light');
                    setMinimized(true);
                  }}
                  aria-label="Minimize audio call"
                  className="min-h-[44px] min-w-[44px] rounded-full bg-white/12 hover:bg-white/22 backdrop-blur-xl border border-white/12 flex items-center justify-center text-white transition-colors cursor-pointer"
                >
                  <ChevronDown className="w-5 h-5" />
                </button>

                <div className="inline-flex items-center gap-2 text-xs font-medium text-white/80">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      activeCall.phase === 'reconnecting'
                        ? 'bg-amber-400'
                        : activeCall.phase === 'connected'
                          ? 'bg-emerald-400'
                          : 'bg-sky-300 animate-pulse'
                    }`}
                  />
                  <span>Audio call</span>
                </div>

                <div className="w-[44px]" aria-hidden="true" />
              </div>

              {/* Center Voice-Reactive Portrait */}
              <div className="relative z-10 px-6 flex flex-col items-center text-center">
                <div className="relative flex items-center justify-center mb-7">
                  {(activeCall.phase === 'calling' ||
                    activeCall.phase === 'ringing_out' ||
                    activeCall.phase === 'connecting') && (
                    <>
                      <span className="pointer-events-none absolute w-36 h-36 rounded-full border border-white/28 animate-call-ring" />
                      <span
                        className="pointer-events-none absolute w-36 h-36 rounded-full border border-white/16 animate-call-ring"
                        style={{ animationDelay: '0.8s' }}
                      />
                    </>
                  )}
                  <div
                    className="rounded-full transition-shadow duration-100"
                    style={{
                      boxShadow:
                        activeCall.phase === 'connected' && remoteAudioLevel > 0.04
                          ? `0 0 0 ${Math.round(8 + remoteAudioLevel * 22)}px rgba(255, 255, 255, ${(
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
                      className={`w-32 h-32 text-4xl ring-2 shadow-[0_24px_60px_rgba(0,0,0,0.65)] ${
                        activeCall.phase === 'reconnecting'
                          ? 'ring-amber-400/80'
                          : 'ring-white/25'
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
                        ? 'font-mono text-white/85'
                        : 'text-white/75'
                  }`}
                >
                  {statusLabel}
                </p>

                <div className="mt-3 min-h-[24px] flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-white/70">
                  {activeCall.callType === 'video' && <span>Audio-only mode</span>}
                  {activeCall.callType === 'video' &&
                    activeCall.phase === 'connected' &&
                    (isMuted || isRemoteMuted) && <span className="text-white/35">·</span>}
                  {activeCall.phase === 'connected' && isMuted && (
                    <span className="text-amber-300 inline-flex items-center gap-1">
                      <MicOff className="w-3.5 h-3.5" />
                      You&apos;re muted
                    </span>
                  )}
                  {activeCall.phase === 'connected' && isMuted && isRemoteMuted && (
                    <span className="text-white/35">·</span>
                  )}
                  {activeCall.phase === 'connected' && isRemoteMuted && (
                    <span className="text-white/80 inline-flex items-center gap-1">
                      <MicOff className="w-3.5 h-3.5" />
                      {peerFirstName} is muted
                    </span>
                  )}
                </div>
              </div>

              {/* Bottom Tactile Instagram Audio Controls + Reaction Pop Bar */}
              <div className="relative z-10 px-4 pb-[calc(env(safe-area-inset-bottom)+28px)] sm:pb-8 flex flex-col items-center gap-3">
                {activeTray === 'reactions' && (
                  <div className="max-w-full rounded-full bg-[#11151F]/88 backdrop-blur-2xl border border-white/14 shadow-2xl px-2.5 py-2 flex items-center gap-1 overflow-x-auto no-scrollbar animate-sheet-up">
                    {CALL_REACTIONS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => {
                          hapticTap('light');
                          sendCallReaction(emoji);
                        }}
                        aria-label={`Send ${emoji} reaction`}
                        className="min-h-[42px] min-w-[42px] rounded-full hover:bg-white/14 active:scale-125 flex items-center justify-center text-2xl transition-transform cursor-pointer shrink-0"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}

                <div className="inline-flex items-center justify-center gap-3 sm:gap-4 px-4 py-3 rounded-[30px] bg-[#11151F]/76 backdrop-blur-2xl border border-white/12 shadow-2xl">
                  {/* Switch Live to Video Call */}
                  <button
                    type="button"
                    disabled={
                      isUpgradingVideo ||
                      (activeCall.phase !== 'connected' && activeCall.phase !== 'connecting')
                    }
                    onClick={() => {
                      hapticTap('light');
                      setActiveTray('none');
                      setIsUpgradingVideo(true);
                      void upgradeToVideo().finally(() => setIsUpgradingVideo(false));
                    }}
                    aria-label="Turn camera on and switch to video call"
                    title="Turn on video"
                    className="w-12 h-12 sm:w-13 sm:h-13 rounded-full bg-white/14 hover:bg-white/24 disabled:opacity-40 text-white flex items-center justify-center transition-all active:scale-95 cursor-pointer"
                  >
                    {isUpgradingVideo ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Video className="w-5 h-5" />
                    )}
                  </button>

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
                    className={`w-12 h-12 sm:w-13 sm:h-13 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                      isMuted
                        ? 'bg-white text-slate-900 shadow-md'
                        : 'bg-white/14 hover:bg-white/24 text-white'
                    }`}
                  >
                    {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                  </button>

                  {/* Live Reactions */}
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap('light');
                      setActiveTray((t) => (t === 'reactions' ? 'none' : 'reactions'));
                    }}
                    aria-label="Send live reaction"
                    aria-pressed={activeTray === 'reactions'}
                    title="Reactions"
                    className={`w-12 h-12 sm:w-13 sm:h-13 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                      activeTray === 'reactions'
                        ? 'bg-white text-slate-900 shadow-md'
                        : 'bg-white/14 hover:bg-white/24 text-white'
                    }`}
                  >
                    <SmilePlus className="w-5 h-5" />
                  </button>

                  {/* Minimize */}
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap('light');
                      setMinimized(true);
                    }}
                    aria-label="Minimize call"
                    title="Hide"
                    className="w-12 h-12 sm:w-13 sm:h-13 rounded-full bg-white/14 hover:bg-white/24 text-white flex items-center justify-center transition-all active:scale-95 cursor-pointer"
                  >
                    <Minimize2 className="w-5 h-5" />
                  </button>

                  {/* End Call */}
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap('medium');
                      void endActiveCall();
                    }}
                    aria-label="End audio call"
                    title="End call"
                    className="w-14 h-12 sm:h-13 rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center shadow-[0_12px_28px_-6px_rgba(244,63,94,0.65)] transition-all active:scale-95 cursor-pointer"
                  >
                    <PhoneOff className="w-5 h-5" />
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
