import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { formatSupabaseError, supabase } from '../lib/supabase';
import {
  createNotification,
  formatCallDurationCompact,
  syncConversationCallPreview,
} from '../services/campuslyService';
import type {
  CallSession,
  CallSignal,
  CallSignalType,
  CallStatus,
  CallType,
} from '../types/campusly';
import { useAuth } from './AuthContext';

// Strictly free public STUN servers — zero paid TURN relays, SFUs, or calling subscriptions
const FREE_ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
  iceCandidatePoolSize: 4,
};

const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

const RING_TIMEOUT_MS = 45_000;
const CONNECT_TIMEOUT_MS = 20_000;
const RECONNECT_TIMEOUT_MS = 12_000;
const ENDED_DISPLAY_MS = 2_400;

export type CameraFacingMode = 'user' | 'environment';

export type CallUiPhase =
  | 'idle'
  | 'calling'
  | 'ringing_out'
  | 'incoming'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed'
  | 'ended';

export interface ActiveCallView {
  callId: string;
  conversationId: string;
  direction: 'outgoing' | 'incoming';
  callType: CallType;
  mode: CallType;
  peerId: string;
  peerName: string;
  peerAvatarUrl: string;
  phase: CallUiPhase;
  failureTitle?: string;
  failureDetail?: string;
  endedDetail?: string;
}

export interface CallNotice {
  kind: 'info' | 'error';
  title: string;
  detail: string;
}

export interface StartCallInput {
  conversationId: string;
  peerId: string;
  peerName: string;
  peerAvatarUrl?: string;
  callType?: CallType;
}

export type ScreenShareSource = 'none' | 'display' | 'canvas';

export type CallCameraFilterId = 'none' | 'warm' | 'glow' | 'vivid' | 'cinema' | 'noir';

export const CALL_CAMERA_FILTER_CSS: Record<CallCameraFilterId, string> = {
  none: 'none',
  warm: 'brightness(1.06) contrast(1.04) saturate(1.24) sepia(0.14)',
  glow: 'brightness(1.1) contrast(0.95) saturate(1.12)',
  vivid: 'brightness(1.04) contrast(1.1) saturate(1.36)',
  cinema: 'brightness(0.96) contrast(1.15) saturate(0.84)',
  noir: 'grayscale(1) contrast(1.18) brightness(1.04)',
};

export interface CallReactionBurst {
  id: string;
  emoji: string;
  senderId: string;
  senderName: string;
  isSelf: boolean;
  xPercent: number;
}

interface AudioCallContextValue {
  activeCall: ActiveCallView | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  localScreenStream: MediaStream | null;
  remoteScreenStream: MediaStream | null;
  localMediaVersion: number;
  remoteMediaVersion: number;
  screenMediaVersion: number;
  isMuted: boolean;
  isCameraOff: boolean;
  isRemoteCameraOff: boolean;
  isRemoteAudioOnly: boolean;
  isRemoteMuted: boolean;
  hasRemoteVideo: boolean;
  isScreenSharing: boolean;
  isRemoteScreenSharing: boolean;
  isScreenShareSupported: boolean;
  isNativeScreenShareSupported: boolean;
  screenShareSource: ScreenShareSource;
  facingMode: CameraFacingMode;
  canSwitchCamera: boolean;
  isSwitchingCamera: boolean;
  activeCameraFilter: CallCameraFilterId;
  callReactions: CallReactionBurst[];
  isMinimized: boolean;
  elapsedSeconds: number;
  notice: CallNotice | null;
  isSupported: boolean;
  startCall: (input: StartCallInput) => Promise<void>;
  acceptIncomingCall: (acceptMode?: CallType) => Promise<void>;
  declineIncomingCall: () => Promise<void>;
  endActiveCall: () => Promise<void>;
  toggleMute: () => void;
  toggleCamera: () => Promise<void>;
  switchCamera: () => Promise<void>;
  setCameraFilter: (filterId: CallCameraFilterId) => Promise<void>;
  sendCallReaction: (emoji: string) => void;
  upgradeToVideo: () => Promise<boolean>;
  startScreenShare: () => Promise<boolean>;
  startCustomScreenShare: (
    stream: MediaStream,
    source?: Exclude<ScreenShareSource, 'none'>,
  ) => Promise<boolean>;
  stopScreenShare: () => Promise<void>;
  switchToAudioOnly: () => Promise<void>;
  retryFailedCall: (overrideType?: CallType) => Promise<void>;
  dismissActiveCall: () => void;
  setMinimized: (minimized: boolean) => void;
  dismissNotice: () => void;
}

const AudioCallContext = createContext<AudioCallContextValue | undefined>(undefined);

function isLiveCallPhase(phase: CallUiPhase): boolean {
  return (
    phase === 'calling' ||
    phase === 'ringing_out' ||
    phase === 'incoming' ||
    phase === 'connecting' ||
    phase === 'connected' ||
    phase === 'reconnecting'
  );
}

function buildVideoConstraints(
  facingMode: CameraFacingMode,
  exact = false,
): MediaTrackConstraints {
  return {
    facingMode: exact ? { exact: facingMode } : { ideal: facingMode },
    width: { ideal: 1280, max: 1920 },
    height: { ideal: 720, max: 1080 },
    frameRate: { ideal: 30, max: 30 },
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapCallSession(row: any): CallSession {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    callerId: row.caller_id,
    calleeId: row.callee_id,
    callerName: row.caller_name || 'Student',
    callerAvatarUrl: row.caller_avatar_url || '',
    calleeName: row.callee_name || 'Student',
    calleeAvatarUrl: row.callee_avatar_url || '',
    callType: (row.call_type === 'video' ? 'video' : 'audio') as CallType,
    status: (row.status || 'ringing') as CallStatus,
    endedReason: row.ended_reason || '',
    createdAt: row.created_at ?? null,
    answeredAt: row.answered_at ?? null,
    endedAt: row.ended_at ?? null,
    expiresAt: row.expires_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapCallSignal(row: any): CallSignal {
  return {
    id: row.id,
    callId: row.call_id,
    senderId: row.sender_id,
    recipientId: row.recipient_id,
    signalType: row.signal_type as CallSignalType,
    payload: (row.payload || {}) as Record<string, unknown>,
    createdAt: row.created_at ?? null,
  };
}

function describeMediaError(err: unknown, needsVideo: boolean): CallNotice {
  const name = err instanceof Error ? err.name : '';
  const devicesLabel = needsVideo ? 'camera and microphone' : 'microphone';
  const callLabel = needsVideo ? 'video' : 'audio';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      kind: 'error',
      title: needsVideo ? 'Camera or microphone permission denied' : 'Microphone permission denied',
      detail: `Allow ${devicesLabel} access in your browser site settings to place or answer Campusly ${callLabel} calls.`,
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      kind: 'error',
      title: needsVideo ? 'No camera or microphone detected' : 'No microphone detected',
      detail: needsVideo
        ? 'Connect a camera and microphone on this device, or start an audio-only call instead.'
        : 'Connect or enable a microphone on this device and try again.',
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      kind: 'error',
      title: needsVideo ? 'Camera or microphone is busy' : 'Microphone is busy',
      detail: `Another app or browser tab is currently using your ${devicesLabel}. Close it and try again.`,
    };
  }
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return {
      kind: 'error',
      title: 'Camera format unsupported',
      detail: 'Your device camera could not match the requested video settings. Try again or use audio only.',
    };
  }
  return {
    kind: 'error',
    title: needsVideo ? 'Unable to access camera or microphone' : 'Unable to access microphone',
    detail:
      err instanceof Error
        ? err.message
        : `Check your device ${devicesLabel} permissions and try again.`,
  };
}

function isAudioCallMigrationMissing(err: unknown): boolean {
  const msg = formatSupabaseError(err).toLowerCase();
  return (
    msg.includes('start_audio_call') ||
    msg.includes('call_sessions') ||
    msg.includes('does not exist') ||
    msg.includes('pgrst202') ||
    msg.includes('pgrst205')
  );
}

function isVideoCallMigrationMissing(err: unknown): boolean {
  const msg = formatSupabaseError(err).toLowerCase();
  return (
    msg.includes('start_call') ||
    msg.includes('call_type') ||
    msg.includes('pgrst202') ||
    msg.includes('could not find the function')
  );
}

async function acquireUserMedia(
  wantVideo: boolean,
  facingMode: CameraFacingMode,
): Promise<MediaStream> {
  if (!wantVideo) {
    return navigator.mediaDevices.getUserMedia({
      audio: AUDIO_CONSTRAINTS,
      video: false,
    });
  }

  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: AUDIO_CONSTRAINTS,
      video: buildVideoConstraints(facingMode, false),
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
      return navigator.mediaDevices.getUserMedia({
        audio: AUDIO_CONSTRAINTS,
        video: true,
      });
    }
    throw err;
  }
}

export function AudioCallProvider({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth();

  const isSupported =
    typeof window !== 'undefined' &&
    typeof window.RTCPeerConnection !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  const isNativeScreenShareSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (navigator.mediaDevices &&
        typeof navigator.mediaDevices.getDisplayMedia === 'function') ||
        typeof (navigator as Navigator & { getDisplayMedia?: unknown }).getDisplayMedia ===
          'function',
    );

  const isCanvasCaptureSupported =
    typeof document !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function';

  const isScreenShareSupported = isNativeScreenShareSupported || isCanvasCaptureSupported;

  const [activeCall, setActiveCall] = useState<ActiveCallView | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remoteScreenStream, setRemoteScreenStream] = useState<MediaStream | null>(null);
  const [localMediaVersion, setLocalMediaVersion] = useState(0);
  const [remoteMediaVersion, setRemoteMediaVersion] = useState(0);
  const [screenMediaVersion, setScreenMediaVersion] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [isRemoteCameraOff, setIsRemoteCameraOff] = useState(false);
  const [isRemoteAudioOnly, setIsRemoteAudioOnly] = useState(false);
  const [isRemoteMuted, setIsRemoteMuted] = useState(false);
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isRemoteScreenSharing, setIsRemoteScreenSharing] = useState(false);
  const [screenShareSource, setScreenShareSource] = useState<ScreenShareSource>('none');
  const [facingMode, setFacingMode] = useState<CameraFacingMode>('user');
  const [canSwitchCamera, setCanSwitchCamera] = useState(false);
  const [isSwitchingCamera, setIsSwitchingCamera] = useState(false);
  const [activeCameraFilter, setActiveCameraFilter] = useState<CallCameraFilterId>('none');
  const [callReactions, setCallReactions] = useState<CallReactionBurst[]>([]);
  const [isMinimized, setMinimized] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [notice, setNotice] = useState<CallNotice | null>(null);

  // Refs for WebRTC & cleanup hygiene
  const activeCallRef = useRef<ActiveCallView | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const videoSenderRef = useRef<RTCRtpSender | null>(null);
  const screenSenderRef = useRef<RTCRtpSender | null>(null);
  const screenTransceiverRef = useRef<RTCRtpTransceiver | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const rawVideoTrackRef = useRef<MediaStreamTrack | null>(null);
  const filteredTrackRef = useRef<MediaStreamTrack | null>(null);
  const filterVideoElRef = useRef<HTMLVideoElement | null>(null);
  const filterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const filterRafRef = useRef<number | null>(null);
  const activeCameraFilterRef = useRef<CallCameraFilterId>('none');
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);
  const remoteScreenStreamRef = useRef<MediaStream | null>(null);
  const remoteCameraTrackIdRef = useRef<string | null>(null);
  const remoteCameraMidRef = useRef<string | null>(null);
  const remoteScreenTrackIdRef = useRef<string | null>(null);
  const remoteScreenStreamIdRef = useRef<string | null>(null);
  const remoteScreenMidRef = useRef<string | null>(null);
  const pendingScreenRenegotiationRef = useRef(false);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeChannelsRef = useRef<Array<ReturnType<typeof supabase.channel>>>([]);
  const fxChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const reactionTimeoutsRef = useRef<number[]>([]);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const processedSignalsRef = useRef<Set<string>>(new Set());
  const seenIncomingIdsRef = useRef<Set<string>>(new Set());
  const ringTimerRef = useRef<number | null>(null);
  const connectTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const endedTimerRef = useRef<number | null>(null);
  const durationTimerRef = useRef<number | null>(null);
  const connectedAtMsRef = useRef<number | null>(null);
  const toneIntervalRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const offerSentRef = useRef(false);
  const iceRestartAttemptedRef = useRef(false);
  const isMutedRef = useRef(false);
  const isCameraOffRef = useRef(false);
  const isScreenSharingRef = useRef(false);
  const isRemoteScreenSharingRef = useRef(false);
  const facingModeRef = useRef<CameraFacingMode>('user');
  const isSwitchingCameraRef = useRef(false);
  const startingCallRef = useRef(false);
  const acceptingCallRef = useRef(false);
  const endingCallRef = useRef(false);
  const isTogglingCameraRef = useRef(false);
  const isUpgradingVideoRef = useRef(false);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  const updateActiveCall = useCallback((next: ActiveCallView | null) => {
    activeCallRef.current = next;
    setActiveCall(next);
  }, []);

  const showNotice = useCallback((next: CallNotice, durationMs = 7500) => {
    setNotice(next);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), durationMs);
  }, []);

  const dismissNotice = useCallback(() => {
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    setNotice(null);
  }, []);

  const refreshCameraCapabilities = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      setCanSwitchCamera(false);
      return;
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter((d) => d.kind === 'videoinput');
      setCanSwitchCamera(videoInputs.length > 1);
    } catch {
      setCanSwitchCamera(false);
    }
  }, []);

  // Gentle synthesized ringtone / ringback via Web Audio API (zero external audio files needed)
  const stopTones = useCallback(() => {
    if (toneIntervalRef.current) {
      window.clearInterval(toneIntervalRef.current);
      toneIntervalRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        void audioCtxRef.current.close();
      } catch {
        // ignore
      }
      audioCtxRef.current = null;
    }
  }, []);

  const startTone = useCallback(
    (mode: 'incoming' | 'outgoing') => {
      stopTones();
      if (typeof window === 'undefined') return;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const playPulse = () => {
        try {
          const ctx = audioCtxRef.current || new AudioCtx();
          audioCtxRef.current = ctx;
          if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => {});
          }
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(mode === 'incoming' ? 587.33 : 440, ctx.currentTime);
          if (mode === 'incoming') {
            osc.frequency.setValueAtTime(783.99, ctx.currentTime + 0.16);
          }
          gain.gain.setValueAtTime(0.0001, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.045, ctx.currentTime + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.42);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.44);
        } catch {
          // Ignore autoplay restrictions before gesture
        }
      };

      playPulse();
      toneIntervalRef.current = window.setInterval(playPulse, mode === 'incoming' ? 1800 : 2600);
    },
    [stopTones],
  );

  const stopFilterPipeline = useCallback(() => {
    if (filterRafRef.current !== null) {
      window.cancelAnimationFrame(filterRafRef.current);
      filterRafRef.current = null;
    }
    if (filteredTrackRef.current) {
      try {
        filteredTrackRef.current.stop();
      } catch {
        // ignore
      }
      if (localStreamRef.current) {
        try {
          localStreamRef.current.removeTrack(filteredTrackRef.current);
        } catch {
          // ignore
        }
      }
      filteredTrackRef.current = null;
    }
    if (filterVideoElRef.current) {
      try {
        filterVideoElRef.current.pause();
        filterVideoElRef.current.srcObject = null;
      } catch {
        // ignore
      }
      filterVideoElRef.current = null;
    }
    filterCanvasRef.current = null;
  }, []);

  const applyCameraFilterToTrack = useCallback(
    async (filterId: CallCameraFilterId, rawTrack: MediaStreamTrack | null) => {
      stopFilterPipeline();

      const stream = localStreamRef.current;
      if (!stream || !rawTrack || rawTrack.readyState !== 'live') {
        return;
      }

      const replaceLocalVideoTrack = async (displayTrack: MediaStreamTrack) => {
        for (const existing of [...stream.getVideoTracks()]) {
          if (existing.id !== displayTrack.id) {
            stream.removeTrack(existing);
          }
        }
        if (!stream.getVideoTracks().some((t) => t.id === displayTrack.id)) {
          stream.addTrack(displayTrack);
        }

        const sender =
          videoSenderRef.current ??
          pcRef.current?.getSenders().find((s) => s !== screenSenderRef.current && s.track?.kind === 'video') ??
          null;
        if (sender) {
          videoSenderRef.current = sender;
          try {
            await sender.replaceTrack(displayTrack);
          } catch (err) {
            console.warn('Camera filter replaceTrack error:', err);
          }
        }
        setLocalMediaVersion((v) => v + 1);
      };

      if (filterId === 'none') {
        await replaceLocalVideoTrack(rawTrack);
        return;
      }

      const supportsCanvasFilter =
        typeof document !== 'undefined' &&
        typeof HTMLCanvasElement !== 'undefined' &&
        typeof HTMLCanvasElement.prototype.captureStream === 'function' &&
        typeof CanvasRenderingContext2D !== 'undefined' &&
        'filter' in CanvasRenderingContext2D.prototype;

      if (!supportsCanvasFilter) {
        // Fallback: keep raw track over WebRTC; local UI still previews filter cleanly via CSS
        await replaceLocalVideoTrack(rawTrack);
        return;
      }

      try {
        const srcVideo = document.createElement('video');
        srcVideo.muted = true;
        srcVideo.playsInline = true;
        srcVideo.autoplay = true;
        srcVideo.srcObject = new MediaStream([rawTrack]);
        await srcVideo.play().catch(() => {});

        const canvas = document.createElement('canvas');
        const settings = rawTrack.getSettings();
        const rawW = srcVideo.videoWidth || settings.width || 1280;
        const rawH = srcVideo.videoHeight || settings.height || 720;
        const scale = Math.min(1, 960 / Math.max(rawW, rawH));
        canvas.width = Math.max(2, Math.round(rawW * scale));
        canvas.height = Math.max(2, Math.round(rawH * scale));

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          srcVideo.pause();
          srcVideo.srcObject = null;
          await replaceLocalVideoTrack(rawTrack);
          return;
        }

        filterVideoElRef.current = srcVideo;
        filterCanvasRef.current = canvas;

        const cssFilter = CALL_CAMERA_FILTER_CSS[filterId] || 'none';
        let lastFrameAt = 0;

        const renderLoop = (now: number) => {
          if (
            activeCameraFilterRef.current !== filterId ||
            rawVideoTrackRef.current?.id !== rawTrack.id ||
            rawTrack.readyState !== 'live'
          ) {
            return;
          }
          if (now - lastFrameAt >= 40) {
            lastFrameAt = now;
            if (srcVideo.videoWidth > 0 && srcVideo.videoHeight > 0) {
              const targetScale = Math.min(1, 960 / Math.max(srcVideo.videoWidth, srcVideo.videoHeight));
              const w = Math.max(2, Math.round(srcVideo.videoWidth * targetScale));
              const h = Math.max(2, Math.round(srcVideo.videoHeight * targetScale));
              if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w;
                canvas.height = h;
              }
            }
            ctx.save();
            ctx.filter = cssFilter;
            ctx.drawImage(srcVideo, 0, 0, canvas.width, canvas.height);
            ctx.restore();

            if (filterId === 'glow') {
              const grad = ctx.createRadialGradient(
                canvas.width / 2,
                canvas.height / 2,
                canvas.width * 0.18,
                canvas.width / 2,
                canvas.height / 2,
                canvas.width * 0.72,
              );
              grad.addColorStop(0, 'rgba(255, 226, 204, 0.08)');
              grad.addColorStop(1, 'rgba(20, 12, 18, 0.22)');
              ctx.fillStyle = grad;
              ctx.fillRect(0, 0, canvas.width, canvas.height);
            } else if (filterId === 'cinema') {
              const grad = ctx.createRadialGradient(
                canvas.width / 2,
                canvas.height / 2,
                canvas.width * 0.25,
                canvas.width / 2,
                canvas.height / 2,
                canvas.width * 0.75,
              );
              grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
              grad.addColorStop(1, 'rgba(4, 8, 18, 0.38)');
              ctx.fillStyle = grad;
              ctx.fillRect(0, 0, canvas.width, canvas.height);
            }
          }
          filterRafRef.current = window.requestAnimationFrame(renderLoop);
        };

        renderLoop(performance.now());

        const captured = canvas.captureStream(24);
        const processedTrack = captured.getVideoTracks()[0];
        if (!processedTrack) {
          stopFilterPipeline();
          await replaceLocalVideoTrack(rawTrack);
          return;
        }
        filteredTrackRef.current = processedTrack;
        await replaceLocalVideoTrack(processedTrack);
      } catch (err) {
        console.warn('Camera filter pipeline fallback:', err);
        stopFilterPipeline();
        await replaceLocalVideoTrack(rawTrack);
      }
    },
    [stopFilterPipeline],
  );

  // Stop all media tracks, PeerConnection, timers, and Realtime channels (optionally clearing activeCall UI)
  const releaseMediaAndConnection = useCallback(() => {
    stopTones();
    stopFilterPipeline();

    if (ringTimerRef.current) {
      window.clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    if (connectTimerRef.current) {
      window.clearTimeout(connectTimerRef.current);
      connectTimerRef.current = null;
    }
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (durationTimerRef.current) {
      window.clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }
    for (const tid of reactionTimeoutsRef.current) {
      window.clearTimeout(tid);
    }
    reactionTimeoutsRef.current = [];

    if (rawVideoTrackRef.current) {
      try {
        rawVideoTrackRef.current.stop();
      } catch {
        // ignore
      }
      rawVideoTrackRef.current = null;
    }

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      localStreamRef.current = null;
    }
    setLocalStream(null);

    if (remoteStreamRef.current) {
      for (const track of remoteStreamRef.current.getTracks()) {
        try {
          track.onmute = null;
          track.onunmute = null;
          track.onended = null;
          track.stop();
        } catch {
          // ignore
        }
      }
      remoteStreamRef.current = null;
    }
    setRemoteStream(null);
    setHasRemoteVideo(false);

    if (localScreenStreamRef.current) {
      for (const track of localScreenStreamRef.current.getTracks()) {
        try {
          track.onended = null;
          track.stop();
        } catch {
          // ignore
        }
      }
      localScreenStreamRef.current = null;
    }
    setLocalScreenStream(null);

    if (remoteScreenStreamRef.current) {
      for (const track of remoteScreenStreamRef.current.getTracks()) {
        try {
          track.onmute = null;
          track.onunmute = null;
          track.onended = null;
          track.stop();
        } catch {
          // ignore
        }
      }
      remoteScreenStreamRef.current = null;
    }
    setRemoteScreenStream(null);

    if (remoteAudioRef.current) {
      try {
        remoteAudioRef.current.pause();
        remoteAudioRef.current.srcObject = null;
      } catch {
        // ignore
      }
    }

    videoSenderRef.current = null;
    screenSenderRef.current = null;
    screenTransceiverRef.current = null;
    remoteCameraTrackIdRef.current = null;
    remoteCameraMidRef.current = null;
    remoteScreenTrackIdRef.current = null;
    remoteScreenStreamIdRef.current = null;
    remoteScreenMidRef.current = null;
    pendingScreenRenegotiationRef.current = false;

    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }

    for (const ch of activeChannelsRef.current) {
      void supabase.removeChannel(ch);
    }
    activeChannelsRef.current = [];
    fxChannelRef.current = null;
    pendingIceRef.current = [];
    processedSignalsRef.current.clear();
    offerSentRef.current = false;
    iceRestartAttemptedRef.current = false;
    isSwitchingCameraRef.current = false;
    startingCallRef.current = false;
    acceptingCallRef.current = false;
    endingCallRef.current = false;
    isTogglingCameraRef.current = false;
    isUpgradingVideoRef.current = false;

    if (wakeLockRef.current) {
      try {
        void wakeLockRef.current.release();
      } catch {
        // ignore
      }
      wakeLockRef.current = null;
    }

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = 'none';
        for (const action of ['hangup', 'togglemicrophone', 'togglecamera']) {
          try {
            navigator.mediaSession.setActionHandler(action as MediaSessionAction, null);
          } catch {
            // Unsupported action handler on this browser
          }
        }
      } catch {
        // Unsupported MediaSession properties on some browsers
      }
    }

    isMutedRef.current = false;
    isCameraOffRef.current = false;
    isScreenSharingRef.current = false;
    isRemoteScreenSharingRef.current = false;
    facingModeRef.current = 'user';
    activeCameraFilterRef.current = 'none';

    setIsMuted(false);
    setIsCameraOff(false);
    setIsRemoteCameraOff(false);
    setIsRemoteAudioOnly(false);
    setIsRemoteMuted(false);
    setIsScreenSharing(false);
    setIsRemoteScreenSharing(false);
    setScreenShareSource('none');
    setFacingMode('user');
    setCanSwitchCamera(false);
    setIsSwitchingCamera(false);
    setActiveCameraFilter('none');
    setCallReactions([]);
    setMinimized(false);
    setLocalMediaVersion((v) => v + 1);
    setRemoteMediaVersion((v) => v + 1);
    setScreenMediaVersion((v) => v + 1);
  }, [stopFilterPipeline, stopTones]);

  const cleanupCallResources = useCallback(() => {
    if (endedTimerRef.current) {
      window.clearTimeout(endedTimerRef.current);
      endedTimerRef.current = null;
    }
    connectedAtMsRef.current = null;
    releaseMediaAndConnection();
    setElapsedSeconds(0);
    updateActiveCall(null);
  }, [releaseMediaAndConnection, updateActiveCall]);

  const dismissActiveCall = useCallback(() => {
    cleanupCallResources();
  }, [cleanupCallResources]);

  const transitionToEnded = useCallback(
    (detail: string) => {
      const current = activeCallRef.current;
      releaseMediaAndConnection();
      if (!current) {
        updateActiveCall(null);
        return;
      }
      updateActiveCall({
        ...current,
        phase: 'ended',
        endedDetail: detail,
      });
      if (endedTimerRef.current) window.clearTimeout(endedTimerRef.current);
      endedTimerRef.current = window.setTimeout(() => {
        if (activeCallRef.current?.phase === 'ended') {
          setElapsedSeconds(0);
          updateActiveCall(null);
        }
      }, ENDED_DISPLAY_MS);
    },
    [releaseMediaAndConnection, updateActiveCall],
  );

  const sendSignal = useCallback(
    async (
      callId: string,
      recipientId: string,
      signalType: CallSignalType,
      payload: Record<string, unknown>,
    ) => {
      if (!profile) return;
      const { error } = await supabase.from('call_signals').insert({
        call_id: callId,
        sender_id: profile.uid,
        recipient_id: recipientId,
        signal_type: signalType,
        payload,
      });
      if (error) {
        console.warn('Call signal insert error:', error);
      }
    },
    [profile],
  );

  const emitCallSessionUpdated = useCallback((conversationId?: string) => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('campusly:call-session-updated', {
        detail: { conversationId: conversationId || '' },
      }),
    );
  }, []);

  const respondCallRpc = useCallback(
    async (
      callId: string,
      action: 'accept' | 'connected' | 'decline' | 'miss' | 'fail' | 'end',
      reason = '',
    ) => {
      try {
        await supabase.rpc('respond_to_audio_call', {
          p_call_id: callId,
          p_action: action,
          p_reason: reason,
        });
      } catch {
        // Best-effort state sync if already closed
      }
    },
    [],
  );

  const startDurationTimer = useCallback(() => {
    if (durationTimerRef.current) return;
    connectedAtMsRef.current = Date.now();
    setElapsedSeconds(0);
    durationTimerRef.current = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
  }, []);

  const handleIceFailure = useCallback(
    (callId: string, peerName: string, reason = 'ice_nat_failed') => {
      const current = activeCallRef.current;
      void respondCallRpc(callId, 'fail', reason);
      releaseMediaAndConnection();

      const isVideo = current?.callType === 'video' || current?.mode === 'video';
      const title = isVideo
        ? 'Direct video connection could not be established'
        : 'Direct audio connection could not be established';
      const detail = `Could not connect directly with ${peerName}. Campusly uses free peer-to-peer WebRTC (STUN only), which strict campus Wi-Fi firewalls or symmetric NATs can block when a TURN relay would be required. Try switching networks, retrying${
        isVideo ? ', or trying audio only' : ''
      }.`;

      if (current && current.callId === callId) {
        updateActiveCall({
          ...current,
          phase: 'failed',
          failureTitle: title,
          failureDetail: detail,
        });
      } else {
        updateActiveCall(null);
        showNotice({ kind: 'error', title, detail }, 10_000);
      }
    },
    [releaseMediaAndConnection, respondCallRpc, showNotice, updateActiveCall],
  );

  const attemptIceRestart = useCallback(
    async (callId: string, peerId: string) => {
      const pc = pcRef.current;
      if (!pc || pc.signalingState !== 'stable') return;
      if (iceRestartAttemptedRef.current) return;
      iceRestartAttemptedRef.current = true;

      try {
        const isVideo = activeCallRef.current?.callType === 'video';
        const offer = await pc.createOffer({
          iceRestart: true,
          offerToReceiveAudio: true,
          offerToReceiveVideo: Boolean(isVideo),
        });
        await pc.setLocalDescription(offer);
        await sendSignal(callId, peerId, 'offer', {
          sdp: { type: offer.type, sdp: offer.sdp },
          iceRestart: true,
        });
      } catch (err) {
        console.warn('ICE restart attempt failed:', err);
      }
    },
    [sendSignal],
  );

  const createPeerConnection = useCallback(
    (callId: string, peerId: string, peerName: string, stream: MediaStream) => {
      const pc = new RTCPeerConnection(FREE_ICE_CONFIG);
      pcRef.current = pc;
      videoSenderRef.current = null;

      for (const track of stream.getTracks()) {
        const sender = pc.addTrack(track, stream);
        if (track.kind === 'video') {
          videoSenderRef.current = sender;
        }
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void sendSignal(callId, peerId, 'ice', {
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (event) => {
        const incomingTrack = event.track;
        const incomingStreamId = event.streams?.[0]?.id || '';
        const incomingMid = event.transceiver?.mid || null;

        if (incomingTrack.kind === 'video') {
          const matchesScreenMid = Boolean(
            remoteScreenMidRef.current && incomingMid && incomingMid === remoteScreenMidRef.current,
          );
          const matchesScreenSignal = Boolean(
            matchesScreenMid ||
              (remoteScreenStreamIdRef.current && incomingStreamId === remoteScreenStreamIdRef.current) ||
              (remoteScreenTrackIdRef.current && incomingTrack.id === remoteScreenTrackIdRef.current),
          );
          const isSecondVideoTrack = Boolean(
            (remoteCameraTrackIdRef.current && incomingTrack.id !== remoteCameraTrackIdRef.current) ||
              (remoteCameraMidRef.current && incomingMid && incomingMid !== remoteCameraMidRef.current),
          );
          const isScreenTrack = Boolean(
            matchesScreenSignal ||
              isSecondVideoTrack ||
              (isRemoteScreenSharingRef.current && !remoteCameraTrackIdRef.current),
          );

          if (isScreenTrack) {
            if (incomingMid) remoteScreenMidRef.current = incomingMid;
            const screenStream = new MediaStream([incomingTrack]);
            remoteScreenStreamRef.current = screenStream;
            setRemoteScreenStream(screenStream);
            setIsRemoteScreenSharing(true);
            isRemoteScreenSharingRef.current = true;
            setScreenMediaVersion((v) => v + 1);

            const syncScreenState = () => {
              if (incomingTrack.readyState === 'ended') {
                isRemoteScreenSharingRef.current = false;
                setIsRemoteScreenSharing(false);
                setRemoteScreenStream(null);
              } else if (isRemoteScreenSharingRef.current) {
                const refreshed = new MediaStream([incomingTrack]);
                remoteScreenStreamRef.current = refreshed;
                setRemoteScreenStream(refreshed);
              }
              setScreenMediaVersion((v) => v + 1);
            };
            incomingTrack.onunmute = syncScreenState;
            incomingTrack.onmute = syncScreenState;
            incomingTrack.onended = syncScreenState;
            return;
          }

          if (!remoteCameraTrackIdRef.current) {
            remoteCameraTrackIdRef.current = incomingTrack.id;
          }
          if (!remoteCameraMidRef.current && incomingMid) {
            remoteCameraMidRef.current = incomingMid;
          }
        }

        if (!remoteStreamRef.current) {
          remoteStreamRef.current = new MediaStream();
        }
        const combined = remoteStreamRef.current;

        if (!combined.getTracks().some((t) => t.id === incomingTrack.id)) {
          combined.addTrack(incomingTrack);
        }

        if (incomingTrack.kind === 'audio' && remoteAudioRef.current) {
          if (remoteAudioRef.current.srcObject !== combined) {
            remoteAudioRef.current.srcObject = combined;
          }
          void remoteAudioRef.current.play().catch(() => {
            // Autoplay fallback handled by user click gesture
          });
        }

        if (incomingTrack.kind === 'video') {
          const syncRemoteVideoLive = () => {
            const liveVideo = combined
              .getVideoTracks()
              .some((t) => t.readyState === 'live' && !t.muted);
            setHasRemoteVideo(liveVideo);
            setRemoteMediaVersion((v) => v + 1);
          };

          incomingTrack.onunmute = syncRemoteVideoLive;
          incomingTrack.onmute = syncRemoteVideoLive;
          incomingTrack.onended = syncRemoteVideoLive;
          syncRemoteVideoLive();
        }

        setRemoteStream(combined);
        setRemoteMediaVersion((v) => v + 1);
      };

      const markConnected = () => {
        if (connectTimerRef.current) {
          window.clearTimeout(connectTimerRef.current);
          connectTimerRef.current = null;
        }
        if (reconnectTimerRef.current) {
          window.clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = null;
        }
        iceRestartAttemptedRef.current = false;
        stopTones();
        if (activeCallRef.current && activeCallRef.current.callId === callId) {
          if (activeCallRef.current.phase !== 'connected') {
            updateActiveCall({ ...activeCallRef.current, phase: 'connected' });
          }
        }
        startDurationTimer();
        void respondCallRpc(callId, 'connected').then(() => emitCallSessionUpdated(activeCallRef.current?.conversationId));
      };

      const markReconnecting = () => {
        const cur = activeCallRef.current;
        if (!cur || cur.callId !== callId) return;
        if (cur.phase !== 'connected' && cur.phase !== 'reconnecting') return;

        if (cur.phase !== 'reconnecting') {
          updateActiveCall({ ...cur, phase: 'reconnecting' });
        }

        if (cur.direction === 'outgoing') {
          void attemptIceRestart(callId, peerId);
        }

        if (!reconnectTimerRef.current) {
          reconnectTimerRef.current = window.setTimeout(() => {
            if (
              activeCallRef.current?.callId === callId &&
              activeCallRef.current.phase === 'reconnecting'
            ) {
              handleIceFailure(callId, peerName, 'ice_reconnect_timeout');
            }
          }, RECONNECT_TIMEOUT_MS);
        }
      };

      pc.oniceconnectionstatechange = () => {
        const state = pc.iceConnectionState;
        if (state === 'connected' || state === 'completed') {
          markConnected();
        } else if (state === 'disconnected') {
          markReconnecting();
        } else if (state === 'failed') {
          if (activeCallRef.current?.callId === callId) {
            handleIceFailure(callId, peerName, 'ice_connection_failed');
          }
        }
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        if (state === 'connected') {
          markConnected();
        } else if (state === 'disconnected') {
          markReconnecting();
        } else if (state === 'failed') {
          if (activeCallRef.current?.callId === callId) {
            handleIceFailure(callId, peerName, 'peer_connection_failed');
          }
        }
      };

      return pc;
    },
    [
      attemptIceRestart,
      handleIceFailure,
      respondCallRpc,
      sendSignal,
      startDurationTimer,
      stopTones,
      updateActiveCall,
    ],
  );

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    const queued = [...pendingIceRef.current];
    pendingIceRef.current = [];
    for (const candidateInit of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidateInit));
      } catch {
        // Ignore stale ICE candidate
      }
    }
  }, []);

  const processIncomingSignal = useCallback(
    async (signal: CallSignal, callId: string, peerId: string) => {
      if (!profile) return;
      // Strict participant and call-session validation
      if (signal.callId !== callId) return;
      if (signal.senderId !== peerId) return;
      if (signal.recipientId !== profile.uid) return;
      if (processedSignalsRef.current.has(signal.id)) return;
      processedSignalsRef.current.add(signal.id);

      if (signal.signalType === 'hangup') {
        const peerName = activeCallRef.current?.peerName || 'The other student';
        transitionToEnded(`${peerName} ended the call.`);
        return;
      }

      if (signal.signalType === 'media_state') {
        const payload = signal.payload;
        if (typeof payload.cameraOff === 'boolean') {
          setIsRemoteCameraOff(payload.cameraOff);
        }
        if (typeof payload.audioOnly === 'boolean') {
          setIsRemoteAudioOnly(payload.audioOnly);
          if (payload.audioOnly) {
            setIsRemoteCameraOff(true);
            isRemoteScreenSharingRef.current = false;
            setIsRemoteScreenSharing(false);
            setRemoteScreenStream(null);
          } else {
            const cur = activeCallRef.current;
            if (cur && cur.callId === callId && cur.mode === 'audio') {
              updateActiveCall({
                ...cur,
                callType: 'video',
                mode: 'video',
              });
            }
          }
        }
        if (typeof payload.muted === 'boolean') {
          setIsRemoteMuted(payload.muted);
        }
        if (typeof payload.screenMid === 'string' && payload.screenMid) {
          remoteScreenMidRef.current = payload.screenMid;
        }
        if (typeof payload.screenTrackId === 'string' && payload.screenTrackId) {
          remoteScreenTrackIdRef.current = payload.screenTrackId;
        }
        if (typeof payload.screenStreamId === 'string' && payload.screenStreamId) {
          remoteScreenStreamIdRef.current = payload.screenStreamId;
        }
        if (typeof payload.screenSharing === 'boolean') {
          isRemoteScreenSharingRef.current = payload.screenSharing;
          setIsRemoteScreenSharing(payload.screenSharing);
          if (payload.screenSharing) {
            let liveTrack =
              remoteScreenStreamRef.current
                ?.getVideoTracks()
                .find((t) => t.readyState === 'live') ?? null;

            if (!liveTrack && pcRef.current && remoteScreenMidRef.current) {
              const matchedTx = pcRef.current
                .getTransceivers()
                .find((tx) => tx.mid === remoteScreenMidRef.current);
              if (matchedTx?.receiver?.track && matchedTx.receiver.track.readyState === 'live') {
                liveTrack = matchedTx.receiver.track;
              }
            }

            if (liveTrack) {
              const freshStream = new MediaStream([liveTrack]);
              remoteScreenStreamRef.current = freshStream;
              setRemoteScreenStream(freshStream);
            }
          } else {
            setRemoteScreenStream(null);
          }
          setScreenMediaVersion((v) => v + 1);
        }
        return;
      }

      const pc = pcRef.current;
      if (!pc) return;

      const sendPendingScreenOfferIfNeeded = async () => {
        if (!pendingScreenRenegotiationRef.current) return;
        const currentPc = pcRef.current;
        const screenStream = localScreenStreamRef.current;
        const screenTrack = screenStream?.getVideoTracks()[0];
        if (
          !currentPc ||
          currentPc.signalingState !== 'stable' ||
          !isScreenSharingRef.current ||
          !screenStream ||
          !screenTrack
        ) {
          return;
        }
        pendingScreenRenegotiationRef.current = false;
        try {
          const retryOffer = await currentPc.createOffer();
          await currentPc.setLocalDescription(retryOffer);
          const myMid = screenTransceiverRef.current?.mid || '';
          await sendSignal(callId, peerId, 'offer', {
            sdp: { type: retryOffer.type, sdp: retryOffer.sdp },
            renegotiation: true,
            screenMid: myMid,
            screenStreamId: screenStream.id,
            screenTrackId: screenTrack.id,
          });
        } catch (err) {
          console.warn('Deferred screen renegotiation failed:', err);
        }
      };

      try {
        if (signal.signalType === 'offer' && signal.payload.sdp) {
          if (signal.payload.videoUpgrade === true) {
            const cur = activeCallRef.current;
            if (cur && cur.callId === callId && cur.mode === 'audio') {
              updateActiveCall({
                ...cur,
                callType: 'video',
                mode: 'video',
              });
            }
          }
          if (typeof signal.payload.screenMid === 'string' && signal.payload.screenMid) {
            remoteScreenMidRef.current = signal.payload.screenMid;
            isRemoteScreenSharingRef.current = true;
            setIsRemoteScreenSharing(true);
          }
          if (typeof signal.payload.screenStreamId === 'string' && signal.payload.screenStreamId) {
            remoteScreenStreamIdRef.current = signal.payload.screenStreamId;
            isRemoteScreenSharingRef.current = true;
            setIsRemoteScreenSharing(true);
          }
          if (typeof signal.payload.screenTrackId === 'string' && signal.payload.screenTrackId) {
            remoteScreenTrackIdRef.current = signal.payload.screenTrackId;
          }

          // Perfect Negotiation glare safety when both peers start screen-sharing simultaneously
          const isPolite = activeCallRef.current?.direction === 'incoming';
          if (pc.signalingState === 'have-local-offer') {
            if (!isPolite) {
              return;
            }
            if (isScreenSharingRef.current && screenTransceiverRef.current) {
              pendingScreenRenegotiationRef.current = true;
            }
            await pc.setLocalDescription({ type: 'rollback' });
          }

          await pc.setRemoteDescription(
            new RTCSessionDescription(signal.payload.sdp as RTCSessionDescriptionInit),
          );
          await flushPendingIce(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await sendSignal(callId, peerId, 'answer', {
            sdp: { type: answer.type, sdp: answer.sdp },
          });

          if (pendingScreenRenegotiationRef.current) {
            window.setTimeout(() => {
              void sendPendingScreenOfferIfNeeded();
            }, 120);
          }
        } else if (signal.signalType === 'answer' && signal.payload.sdp) {
          if (pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription(
              new RTCSessionDescription(signal.payload.sdp as RTCSessionDescriptionInit),
            );
            await flushPendingIce(pc);
            if (pendingScreenRenegotiationRef.current) {
              window.setTimeout(() => {
                void sendPendingScreenOfferIfNeeded();
              }, 80);
            }
          }
        } else if (signal.signalType === 'ice' && signal.payload.candidate) {
          const cand = signal.payload.candidate as RTCIceCandidateInit;
          if (pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(cand));
          } else {
            pendingIceRef.current.push(cand);
          }
        }
      } catch (err) {
        console.warn('WebRTC signaling error:', err);
      }
    },
    [flushPendingIce, profile, sendSignal, transitionToEnded, updateActiveCall],
  );

  const attachCallSubscriptions = useCallback(
    (
      callId: string,
      peerId: string,
      peerName: string,
      direction: 'outgoing' | 'incoming',
      callType: CallType,
    ) => {
      // Remove any pre-answer channels before attaching live call channels
      for (const existing of activeChannelsRef.current) {
        void supabase.removeChannel(existing);
      }
      activeChannelsRef.current = [];

      // 1. Session status updates
      const sessionChannel = supabase
        .channel(`call_session_${callId}_${Math.random().toString(36).slice(2, 7)}`)
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'call_sessions',
            filter: `id=eq.${callId}`,
          },
          (payload) => {
            const updated = mapCallSession(payload.new);
            if (activeCallRef.current?.callId !== callId) return;

            if (updated.status === 'connecting' && direction === 'outgoing') {
              // Callee accepted — create & send SDP offer now
              if (ringTimerRef.current) {
                window.clearTimeout(ringTimerRef.current);
                ringTimerRef.current = null;
              }
              stopTones();
              updateActiveCall({ ...activeCallRef.current, phase: 'connecting' });

              // Start ICE connection timeout
              if (!connectTimerRef.current) {
                connectTimerRef.current = window.setTimeout(() => {
                  if (
                    activeCallRef.current?.callId === callId &&
                    activeCallRef.current.phase !== 'connected'
                  ) {
                    handleIceFailure(callId, peerName, 'ice_connect_timeout');
                  }
                }, CONNECT_TIMEOUT_MS);
              }

              const pc = pcRef.current;
              if (pc && !offerSentRef.current) {
                offerSentRef.current = true;
                void pc
                  .createOffer({
                    offerToReceiveAudio: true,
                    offerToReceiveVideo: callType === 'video',
                  })
                  .then(async (offer) => {
                    await pc.setLocalDescription(offer);
                    await sendSignal(callId, peerId, 'offer', {
                      sdp: { type: offer.type, sdp: offer.sdp },
                    });
                  })
                  .catch(() => handleIceFailure(callId, peerName, 'offer_failed'));
              }
            } else if (updated.status === 'declined') {
              emitCallSessionUpdated(updated.conversationId);
              cleanupCallResources();
              showNotice({
                kind: 'info',
                title: 'Call declined',
                detail: `${peerName} declined the ${callType} call.`,
              });
            } else if (updated.status === 'missed') {
              emitCallSessionUpdated(updated.conversationId);
              cleanupCallResources();
              showNotice({
                kind: 'info',
                title: 'No answer',
                detail:
                  direction === 'outgoing'
                    ? `${peerName} didn't pick up.`
                    : `Missed ${callType} call from ${peerName}.`,
              });
            } else if (updated.status === 'ended') {
              emitCallSessionUpdated(updated.conversationId);
              transitionToEnded(`Call with ${peerName} ended.`);
            } else if (updated.status === 'failed') {
              emitCallSessionUpdated(updated.conversationId);
              if (activeCallRef.current?.phase !== 'failed') {
                handleIceFailure(callId, peerName, updated.endedReason || 'remote_failed');
              }
            }
          },
        )
        .subscribe();

      // 2. WebRTC signal stream (offer/answer/ice/hangup/media_state)
      const signalChannel = supabase
        .channel(`call_signals_${callId}_${Math.random().toString(36).slice(2, 7)}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'call_signals',
            filter: `call_id=eq.${callId}`,
          },
          (payload) => {
            const sig = mapCallSignal(payload.new);
            void processIncomingSignal(sig, callId, peerId);
          },
        )
        .subscribe();

      // 3. Ephemeral Broadcast channel for synced live emoji reactions
      const fxChannel = supabase
        .channel(`call_fx_${callId}`)
        .on('broadcast', { event: 'reaction' }, ({ payload }) => {
          if (!payload || !profile) return;
          const senderId = typeof payload.senderId === 'string' ? payload.senderId : '';
          const emoji = typeof payload.emoji === 'string' ? payload.emoji : '';
          if (!emoji || senderId === profile.uid) return;
          const senderName =
            typeof payload.senderName === 'string' && payload.senderName
              ? payload.senderName
              : peerName;
          const burstId =
            typeof payload.id === 'string' && payload.id
              ? payload.id
              : `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          const xPercent =
            typeof payload.xPercent === 'number'
              ? payload.xPercent
              : 18 + Math.random() * 64;

          setCallReactions((prev) => [
            ...prev.slice(-14),
            { id: burstId, emoji, senderId, senderName, isSelf: false, xPercent },
          ]);
          const tid: number = window.setTimeout(() => {
            reactionTimeoutsRef.current = reactionTimeoutsRef.current.filter((id) => id !== tid);
            setCallReactions((prev) => prev.filter((item) => item.id !== burstId));
          }, 2600);
          reactionTimeoutsRef.current.push(tid);
        })
        .subscribe();

      fxChannelRef.current = fxChannel;
      activeChannelsRef.current = [sessionChannel, signalChannel, fxChannel];

      // Catch up on any signals inserted right before subscription finished
      void supabase
        .from('call_signals')
        .select('*')
        .eq('call_id', callId)
        .order('created_at', { ascending: true })
        .then(({ data }) => {
          for (const row of data || []) {
            void processIncomingSignal(mapCallSignal(row), callId, peerId);
          }
        });
    },
    [
      cleanupCallResources,
      emitCallSessionUpdated,
      handleIceFailure,
      processIncomingSignal,
      profile,
      sendSignal,
      showNotice,
      stopTones,
      transitionToEnded,
      updateActiveCall,
    ],
  );

  // ============================================================================
  // Public Actions
  // ============================================================================

  const startCall = useCallback(
    async ({
      conversationId,
      peerId,
      peerName,
      peerAvatarUrl = '',
      callType = 'audio',
    }: StartCallInput) => {
      if (!profile) return;
      if (!isSupported) {
        showNotice({
          kind: 'error',
          title: `${callType === 'video' ? 'Video' : 'Audio'} calling unavailable in this browser`,
          detail:
            'Your browser does not support WebRTC calling. Try Chrome, Safari, Firefox, or Edge over HTTPS.',
        });
        return;
      }
      if (!navigator.onLine) {
        showNotice({
          kind: 'error',
          title: 'You appear to be offline',
          detail: `Reconnect to the internet to place a ${callType} call.`,
        });
        return;
      }

      // Clear any lingering terminal card (failed/ended) before starting a fresh call
      if (activeCallRef.current && !isLiveCallPhase(activeCallRef.current.phase)) {
        cleanupCallResources();
      }

      if (startingCallRef.current) return;

      if (activeCallRef.current) {
        showNotice({
          kind: 'info',
          title: 'Already on a call',
          detail: 'End your current call before starting another one.',
        });
        return;
      }

      startingCallRef.current = true;
      dismissNotice();

      try {
        // 1. Request media first so permission errors are caught before ringing the peer
        let stream: MediaStream;
        try {
          stream = await acquireUserMedia(callType === 'video', 'user');
        } catch (err) {
          showNotice(describeMediaError(err, callType === 'video'));
          return;
        }

        // Guard in case an incoming call arrived or another call started while awaiting media
        if (activeCallRef.current) {
          for (const track of stream.getTracks()) {
            try {
              track.stop();
            } catch {
              // ignore
            }
          }
          return;
        }

        localStreamRef.current = stream;
      rawVideoTrackRef.current = stream.getVideoTracks()[0] ?? null;
      setLocalStream(stream);
      setLocalMediaVersion((v) => v + 1);
      isCameraOffRef.current = callType !== 'video';
      setIsCameraOff(callType !== 'video');
      facingModeRef.current = 'user';
      setFacingMode('user');

      if (callType === 'video') {
        void refreshCameraCapabilities();
      }

      // 2. Initiate server-verified call session
      updateActiveCall({
        callId: 'pending',
        conversationId,
        direction: 'outgoing',
        callType,
        mode: callType,
        peerId,
        peerName,
        peerAvatarUrl,
        phase: 'calling',
      });

      try {
        let rpcResult = await supabase.rpc('start_call', {
          p_conversation_id: conversationId,
          p_callee_id: peerId,
          p_call_type: callType,
        });

        // Graceful backward compatibility if the new migration hasn't been applied yet for audio calls
        if (rpcResult.error && callType === 'audio' && isVideoCallMigrationMissing(rpcResult.error)) {
          rpcResult = await supabase.rpc('start_audio_call', {
            p_conversation_id: conversationId,
            p_callee_id: peerId,
          });
        }

        const { data, error } = rpcResult;

        if (error) {
          cleanupCallResources();
          if (callType === 'video' && isVideoCallMigrationMissing(error)) {
            showNotice({
              kind: 'error',
              title: 'Video calling database update required',
              detail:
                'Run supabase/migrations/20261215_video_calling.sql in Supabase SQL Editor to enable 1-to-1 video calling.',
            });
          } else if (isAudioCallMigrationMissing(error)) {
            showNotice({
              kind: 'error',
              title: 'Calling setup pending',
              detail:
                'Run supabase/migrations/20261215_quests_and_calling.sql and 20261215_video_calling.sql in Supabase SQL Editor.',
            });
          } else {
            showNotice({
              kind: 'error',
              title: 'Unable to start call',
              detail: formatSupabaseError(error),
            });
          }
          return;
        }

        const res = data as { callId: string; status: CallStatus };
        if (res.status === 'busy') {
          cleanupCallResources();
          showNotice({
            kind: 'info',
            title: `${peerName} is busy`,
            detail: `${peerName} is already on another call right now.`,
          });
          return;
        }

        // Guard in case user cancelled while RPC was in flight
        const currentPending = activeCallRef.current as ActiveCallView | null;
        if (!currentPending || currentPending.callId !== 'pending') {
          void respondCallRpc(res.callId, 'end', 'caller_cancelled');
          cleanupCallResources();
          return;
        }

        const callId = res.callId;
        updateActiveCall({
          callId,
          conversationId,
          direction: 'outgoing',
          callType,
          mode: callType,
          peerId,
          peerName,
          peerAvatarUrl,
          phase: 'ringing_out',
        });

        createPeerConnection(callId, peerId, peerName, stream);
        attachCallSubscriptions(callId, peerId, peerName, 'outgoing', callType);
        startTone('outgoing');
        emitCallSessionUpdated(conversationId);
        void syncConversationCallPreview(
          conversationId,
          profile.uid,
          callType === 'video' ? 'Started a video chat' : 'Started an audio call',
        );

        // Send an immediate incoming-call notification so Web Push alerts the callee even when Campusly is minimized or closed
        void createNotification({
          recipientId: peerId,
          actor: profile,
          type: 'call',
          title:
            callType === 'video'
              ? `Incoming video call from ${profile.displayName}`
              : `Incoming audio call from ${profile.displayName}`,
          body: 'Tap to answer on Campusly.',
          targetType: 'conversation',
          targetId: conversationId,
        }).catch(() => {});

        // 45s missed-call timeout
        ringTimerRef.current = window.setTimeout(() => {
          if (
            activeCallRef.current?.callId === callId &&
            activeCallRef.current.phase === 'ringing_out'
          ) {
            void respondCallRpc(callId, 'miss', 'no_answer').then(() =>
              emitCallSessionUpdated(conversationId),
            );
            void syncConversationCallPreview(
              conversationId,
              profile.uid,
              callType === 'video' ? 'Missed video call' : 'Missed audio call',
            );
            void createNotification({
              recipientId: peerId,
              actor: profile,
              type: 'call',
              title: `Missed ${callType} call from ${profile.displayName}`,
              body: 'Tap to open your conversation.',
              targetType: 'conversation',
              targetId: conversationId,
            }).catch(() => {});
            cleanupCallResources();
            showNotice({
              kind: 'info',
              title: 'No answer',
              detail: `${peerName} didn't answer your ${callType} call.`,
            });
          }
        }, RING_TIMEOUT_MS);
        } catch (err) {
          cleanupCallResources();
          showNotice({
            kind: 'error',
            title: 'Unable to start call',
            detail: err instanceof Error ? err.message : 'Unexpected calling error.',
          });
        }
      } finally {
        startingCallRef.current = false;
      }
    },
    [
      attachCallSubscriptions,
      cleanupCallResources,
      createPeerConnection,
      dismissNotice,
      emitCallSessionUpdated,
      isSupported,
      profile,
      refreshCameraCapabilities,
      respondCallRpc,
      showNotice,
      startTone,
      updateActiveCall,
    ],
  );

  const acceptIncomingCall = useCallback(
    async (acceptMode?: CallType) => {
      const current = activeCallRef.current;
      if (!current || current.phase !== 'incoming' || !profile) return;
      if (acceptingCallRef.current) return;
      acceptingCallRef.current = true;

      try {
        const desiredMode: CallType =
          current.callType === 'video' ? (acceptMode ?? 'video') : 'audio';

        if (!isSupported) {
          await respondCallRpc(current.callId, 'decline', 'unsupported_browser');
          cleanupCallResources();
          showNotice({
            kind: 'error',
            title: `${desiredMode === 'video' ? 'Video' : 'Audio'} calling unavailable in this browser`,
            detail: 'Switch to Chrome, Safari, Firefox, or Edge over HTTPS to answer calls.',
          });
          return;
        }

        stopTones();
        if (ringTimerRef.current) {
          window.clearTimeout(ringTimerRef.current);
          ringTimerRef.current = null;
        }

      let stream: MediaStream;
      try {
        stream = await acquireUserMedia(desiredMode === 'video', 'user');
      } catch (err) {
        await respondCallRpc(current.callId, 'decline', 'media_denied');
        cleanupCallResources();
        showNotice(describeMediaError(err, desiredMode === 'video'));
        return;
      }

      // Guard if caller hung up while callee was in the browser permission prompt
      if (activeCallRef.current?.callId !== current.callId) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }

      localStreamRef.current = stream;
      rawVideoTrackRef.current = stream.getVideoTracks()[0] ?? null;
      setLocalStream(stream);
      setLocalMediaVersion((v) => v + 1);
      isCameraOffRef.current = desiredMode !== 'video';
      setIsCameraOff(desiredMode !== 'video');
      facingModeRef.current = 'user';
      setFacingMode('user');

      if (desiredMode === 'video') {
        void refreshCameraCapabilities();
      }

      updateActiveCall({
        ...current,
        mode: desiredMode,
        phase: 'connecting',
      });

      try {
        createPeerConnection(current.callId, current.peerId, current.peerName, stream);
        attachCallSubscriptions(
          current.callId,
          current.peerId,
          current.peerName,
          'incoming',
          current.callType,
        );

        const { error } = await supabase.rpc('respond_to_audio_call', {
          p_call_id: current.callId,
          p_action: 'accept',
          p_reason: '',
        });
        if (error) {
          cleanupCallResources();
          showNotice({
            kind: 'info',
            title: 'Call no longer active',
            detail: formatSupabaseError(error),
          });
          return;
        }

        // Notify caller if we answered a video call in audio-only mode
        if (current.callType === 'video' && desiredMode === 'audio') {
          void sendSignal(current.callId, current.peerId, 'media_state', {
            audioOnly: true,
            cameraOff: true,
            muted: false,
          });
        }

        connectTimerRef.current = window.setTimeout(() => {
          if (
            activeCallRef.current?.callId === current.callId &&
            activeCallRef.current.phase !== 'connected'
          ) {
            handleIceFailure(current.callId, current.peerName, 'ice_connect_timeout');
          }
        }, CONNECT_TIMEOUT_MS);
        } catch (err) {
          cleanupCallResources();
          showNotice({
            kind: 'error',
            title: 'Unable to answer call',
            detail: err instanceof Error ? err.message : 'Connection failed.',
          });
        }
      } finally {
        acceptingCallRef.current = false;
      }
    },
    [
      attachCallSubscriptions,
      cleanupCallResources,
      createPeerConnection,
      handleIceFailure,
      isSupported,
      profile,
      refreshCameraCapabilities,
      respondCallRpc,
      sendSignal,
      showNotice,
      stopTones,
      updateActiveCall,
    ],
  );

  const declineIncomingCall = useCallback(async () => {
    const current = activeCallRef.current;
    if (!current) return;
    await respondCallRpc(current.callId, 'decline', 'callee_declined');
    if (profile) {
      void syncConversationCallPreview(
        current.conversationId,
        profile.uid,
        current.callType === 'video' ? 'Declined video chat' : 'Declined audio call',
      );
    }
    emitCallSessionUpdated(current.conversationId);
    cleanupCallResources();
  }, [cleanupCallResources, emitCallSessionUpdated, profile, respondCallRpc]);

  const endActiveCall = useCallback(async () => {
    const current = activeCallRef.current;
    if (!current || endingCallRef.current) return;
    endingCallRef.current = true;
    try {
      const wasConnected = current.phase === 'connected' || current.phase === 'reconnecting';
      const durSecs =
        wasConnected && connectedAtMsRef.current
          ? Math.max(1, Math.round((Date.now() - connectedAtMsRef.current) / 1000))
          : 0;
      if (current.callId !== 'pending' && isLiveCallPhase(current.phase)) {
        await sendSignal(current.callId, current.peerId, 'hangup', { reason: 'user_hangup' });
        await respondCallRpc(current.callId, 'end', 'user_hangup');
      }
      if (profile && current.callId !== 'pending') {
        const label = current.mode === 'video' || current.callType === 'video' ? 'Video chat' : 'Audio call';
        const summary = wasConnected
          ? `${label} · ${formatCallDurationCompact(durSecs)}`
          : current.direction === 'outgoing'
            ? `Missed ${label.toLowerCase()}`
            : `${label} ended`;
        void syncConversationCallPreview(current.conversationId, profile.uid, summary);
      }
      emitCallSessionUpdated(current.conversationId);
      if (wasConnected) {
        transitionToEnded('Call ended.');
      } else {
        cleanupCallResources();
      }
    } finally {
      endingCallRef.current = false;
    }
  }, [cleanupCallResources, emitCallSessionUpdated, profile, respondCallRpc, sendSignal, transitionToEnded]);

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !isMutedRef.current;
    isMutedRef.current = next;
    for (const track of stream.getAudioTracks()) {
      track.enabled = !next;
    }
    setIsMuted(next);

    const current = activeCallRef.current;
    if (current && current.callId !== 'pending' && isLiveCallPhase(current.phase)) {
      void sendSignal(current.callId, current.peerId, 'media_state', {
        muted: next,
        cameraOff: isCameraOffRef.current,
        audioOnly: current.callType === 'video' && current.mode === 'audio',
      });
    }
  }, [sendSignal]);

  const toggleCamera = useCallback(async () => {
    const current = activeCallRef.current;
    const stream = localStreamRef.current;
    if (!current || !stream || current.mode !== 'video') return;
    if (isSwitchingCameraRef.current) return;

    const turningOff = !isCameraOffRef.current;

    if (turningOff) {
      stopFilterPipeline();
      if (rawVideoTrackRef.current) {
        try {
          rawVideoTrackRef.current.stop();
        } catch {
          // ignore
        }
        rawVideoTrackRef.current = null;
      }

      // Stop local video tracks immediately so the hardware camera LED turns off
      for (const track of stream.getVideoTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
        stream.removeTrack(track);
      }

      const sender =
        videoSenderRef.current ??
        pcRef.current
          ?.getSenders()
          .find((s) => s !== screenSenderRef.current && s.track?.kind === 'video') ??
        null;
      if (sender) {
        videoSenderRef.current = sender;
        try {
          await sender.replaceTrack(null);
        } catch (err) {
          console.warn('replaceTrack(null) error:', err);
        }
      }

      isCameraOffRef.current = true;
      setIsCameraOff(true);
      setLocalMediaVersion((v) => v + 1);

      if (current.callId !== 'pending' && isLiveCallPhase(current.phase)) {
        void sendSignal(current.callId, current.peerId, 'media_state', {
          cameraOff: true,
          audioOnly: false,
          muted: isMutedRef.current,
        });
      }
      return;
    }

    // Turning camera back ON
    if (isTogglingCameraRef.current) return;
    isTogglingCameraRef.current = true;
    try {
      let freshVideoStream: MediaStream;
      try {
        freshVideoStream = await navigator.mediaDevices.getUserMedia({
          video: buildVideoConstraints(facingModeRef.current, false),
          audio: false,
        });
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
          try {
            freshVideoStream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          } catch (fallbackErr) {
            showNotice(describeMediaError(fallbackErr, true));
            return;
          }
        } else {
          showNotice(describeMediaError(err, true));
          return;
        }
      }

      const newTrack = freshVideoStream.getVideoTracks()[0];
      if (!newTrack) return;

      // Ensure call didn't end or switch to audio-only while awaiting getUserMedia
      if (
        !activeCallRef.current ||
        activeCallRef.current.callId !== current.callId ||
        activeCallRef.current.mode !== 'video' ||
        !localStreamRef.current
      ) {
        newTrack.stop();
        return;
      }

      rawVideoTrackRef.current = newTrack;
      localStreamRef.current.addTrack(newTrack);

      const sender = videoSenderRef.current;
      if (sender) {
        try {
          await sender.replaceTrack(newTrack);
        } catch (err) {
          console.warn('replaceTrack(newTrack) error:', err);
        }
      } else if (pcRef.current) {
        videoSenderRef.current = pcRef.current.addTrack(newTrack, localStreamRef.current);
      }

      isCameraOffRef.current = false;
      setIsCameraOff(false);
      setLocalMediaVersion((v) => v + 1);
      void refreshCameraCapabilities();

      if (activeCameraFilterRef.current !== 'none') {
        await applyCameraFilterToTrack(activeCameraFilterRef.current, newTrack);
      }

      if (current.callId !== 'pending' && isLiveCallPhase(current.phase)) {
        void sendSignal(current.callId, current.peerId, 'media_state', {
          cameraOff: false,
          audioOnly: false,
          muted: isMutedRef.current,
        });
      }
    } finally {
      isTogglingCameraRef.current = false;
    }
  }, [applyCameraFilterToTrack, refreshCameraCapabilities, sendSignal, showNotice, stopFilterPipeline]);

  const switchCamera = useCallback(async () => {
    const current = activeCallRef.current;
    const stream = localStreamRef.current;
    if (!current || !stream || current.mode !== 'video') return;
    if (isCameraOffRef.current || isSwitchingCameraRef.current) return;

    const prevFacing = facingModeRef.current;
    const nextFacing: CameraFacingMode = prevFacing === 'user' ? 'environment' : 'user';

    isSwitchingCameraRef.current = true;
    setIsSwitchingCamera(true);

    try {
      stopFilterPipeline();
      if (rawVideoTrackRef.current) {
        try {
          rawVideoTrackRef.current.stop();
        } catch {
          // ignore
        }
        rawVideoTrackRef.current = null;
      }

      // Stop existing video track BEFORE opening the opposite camera (required on Android & iOS)
      for (const track of stream.getVideoTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
        stream.removeTrack(track);
      }

      let nextStream: MediaStream | null = null;
      try {
        nextStream = await navigator.mediaDevices.getUserMedia({
          video: buildVideoConstraints(nextFacing, true),
          audio: false,
        });
      } catch {
        try {
          nextStream = await navigator.mediaDevices.getUserMedia({
            video: buildVideoConstraints(nextFacing, false),
            audio: false,
          });
        } catch {
          // Attempt to restore previous camera so the user isn't left without video
          nextStream = await navigator.mediaDevices.getUserMedia({
            video: buildVideoConstraints(prevFacing, false),
            audio: false,
          });
          showNotice({
            kind: 'info',
            title: 'Camera switch unavailable',
            detail: 'Could not switch to another camera on this device.',
          });
        }
      }

      const nextTrack = nextStream?.getVideoTracks()[0];
      if (!nextTrack) return;

      if (
        !activeCallRef.current ||
        activeCallRef.current.callId !== current.callId ||
        activeCallRef.current.mode !== 'video' ||
        !localStreamRef.current
      ) {
        nextTrack.stop();
        return;
      }

      rawVideoTrackRef.current = nextTrack;
      localStreamRef.current.addTrack(nextTrack);
      const actualFacing = nextTrack.getSettings().facingMode;
      const resolvedFacing: CameraFacingMode =
        actualFacing === 'environment'
          ? 'environment'
          : actualFacing === 'user'
            ? 'user'
            : nextFacing;

      const sender = videoSenderRef.current;
      if (sender) {
        await sender.replaceTrack(nextTrack);
      } else if (pcRef.current) {
        videoSenderRef.current = pcRef.current.addTrack(nextTrack, localStreamRef.current);
      }

      facingModeRef.current = resolvedFacing;
      setFacingMode(resolvedFacing);
      setLocalMediaVersion((v) => v + 1);

      if (activeCameraFilterRef.current !== 'none') {
        await applyCameraFilterToTrack(activeCameraFilterRef.current, nextTrack);
      }
    } catch (err) {
      showNotice(describeMediaError(err, true));
    } finally {
      isSwitchingCameraRef.current = false;
      setIsSwitchingCamera(false);
    }
  }, [applyCameraFilterToTrack, showNotice, stopFilterPipeline]);

  const setCameraFilter = useCallback(
    async (filterId: CallCameraFilterId) => {
      activeCameraFilterRef.current = filterId;
      setActiveCameraFilter(filterId);

      const rawTrack = rawVideoTrackRef.current;
      if (
        activeCallRef.current?.mode === 'video' &&
        !isCameraOffRef.current &&
        rawTrack &&
        rawTrack.readyState === 'live'
      ) {
        await applyCameraFilterToTrack(filterId, rawTrack);
      }
    },
    [applyCameraFilterToTrack],
  );

  const sendCallReaction = useCallback(
    (emoji: string) => {
      const current = activeCallRef.current;
      if (!current || !profile || !emoji) return;
      const burstId = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const xPercent = 18 + Math.random() * 64;

      setCallReactions((prev) => [
        ...prev.slice(-14),
        {
          id: burstId,
          emoji,
          senderId: profile.uid,
          senderName: profile.displayName,
          isSelf: true,
          xPercent,
        },
      ]);

      const tid: number = window.setTimeout(() => {
        reactionTimeoutsRef.current = reactionTimeoutsRef.current.filter((id) => id !== tid);
        setCallReactions((prev) => prev.filter((item) => item.id !== burstId));
      }, 2600);
      reactionTimeoutsRef.current.push(tid);

      if (fxChannelRef.current && current.callId !== 'pending' && isLiveCallPhase(current.phase)) {
        void fxChannelRef.current.send({
          type: 'broadcast',
          event: 'reaction',
          payload: {
            id: burstId,
            emoji,
            senderId: profile.uid,
            senderName: profile.displayName,
            xPercent,
          },
        });
      }
    },
    [profile],
  );

  const upgradeToVideo = useCallback(async (): Promise<boolean> => {
    const current = activeCallRef.current;
    const stream = localStreamRef.current;
    const pc = pcRef.current;
    if (!current || !stream || !pc || current.mode === 'video') return false;
    if (current.phase !== 'connected' && current.phase !== 'connecting') return false;
    if (isUpgradingVideoRef.current) return false;
    isUpgradingVideoRef.current = true;

    try {
      let videoStream: MediaStream;
      try {
        videoStream = await navigator.mediaDevices.getUserMedia({
          video: buildVideoConstraints(facingModeRef.current, false),
          audio: false,
        });
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
          try {
            videoStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } catch (fallbackErr) {
            showNotice(describeMediaError(fallbackErr, true));
            return false;
          }
        } else {
          showNotice(describeMediaError(err, true));
          return false;
        }
      }

      const newTrack = videoStream.getVideoTracks()[0];
      if (!newTrack) return false;

      if (
        !activeCallRef.current ||
        activeCallRef.current.callId !== current.callId ||
        activeCallRef.current.mode === 'video' ||
        !localStreamRef.current
      ) {
        newTrack.stop();
        return false;
      }

      rawVideoTrackRef.current = newTrack;
      localStreamRef.current.addTrack(newTrack);

      let needsRenegotiation = false;
      const existingSender =
        videoSenderRef.current ??
        pc.getSenders().find((s) => s !== screenSenderRef.current && s.track?.kind === 'video') ??
        null;
      const existingVideoTx = pc
        .getTransceivers()
        .find(
          (tx) =>
            tx !== screenTransceiverRef.current &&
            (tx.sender === existingSender ||
              tx.receiver?.track?.kind === 'video' ||
              tx.sender?.track?.kind === 'video'),
        );

      if (existingVideoTx) {
        videoSenderRef.current = existingVideoTx.sender;
        if (existingVideoTx.direction !== 'sendrecv') {
          existingVideoTx.direction = 'sendrecv';
          needsRenegotiation = true;
        }
        await existingVideoTx.sender.replaceTrack(newTrack);
      } else if (existingSender) {
        videoSenderRef.current = existingSender;
        await existingSender.replaceTrack(newTrack);
      } else {
        videoSenderRef.current = pc.addTrack(newTrack, localStreamRef.current);
        needsRenegotiation = true;
      }

      isCameraOffRef.current = false;
      setIsCameraOff(false);
      setLocalMediaVersion((v) => v + 1);
      updateActiveCall({
        ...current,
        callType: 'video',
        mode: 'video',
      });
      void refreshCameraCapabilities();

      if (activeCameraFilterRef.current !== 'none') {
        await applyCameraFilterToTrack(activeCameraFilterRef.current, newTrack);
      }

      if (needsRenegotiation && pc.signalingState === 'stable') {
        try {
          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: true,
          });
          await pc.setLocalDescription(offer);
          await sendSignal(current.callId, current.peerId, 'offer', {
            sdp: { type: offer.type, sdp: offer.sdp },
            renegotiation: true,
            videoUpgrade: true,
          });
        } catch (err) {
          console.warn('Video upgrade renegotiation error:', err);
        }
      }

      if (current.callId !== 'pending' && isLiveCallPhase(current.phase)) {
        void sendSignal(current.callId, current.peerId, 'media_state', {
          audioOnly: false,
          cameraOff: false,
          muted: isMutedRef.current,
        });
      }

      return true;
    } finally {
      isUpgradingVideoRef.current = false;
    }
  }, [applyCameraFilterToTrack, refreshCameraCapabilities, sendSignal, showNotice, updateActiveCall]);

  const stopScreenShare = useCallback(async () => {
    const current = activeCallRef.current;
    const screenStream = localScreenStreamRef.current;

    if (screenStream) {
      for (const track of screenStream.getTracks()) {
        try {
          track.onended = null;
          track.stop();
        } catch {
          // ignore
        }
      }
      localScreenStreamRef.current = null;
    }

    if (screenSenderRef.current) {
      try {
        await screenSenderRef.current.replaceTrack(null);
      } catch (err) {
        console.warn('stopScreenShare replaceTrack(null) error:', err);
      }
    }

    const wasSharing = isScreenSharingRef.current;
    isScreenSharingRef.current = false;
    setIsScreenSharing(false);
    setScreenShareSource('none');
    setLocalScreenStream(null);
    setScreenMediaVersion((v) => v + 1);

    if (wasSharing && current && current.callId !== 'pending' && isLiveCallPhase(current.phase)) {
      void sendSignal(current.callId, current.peerId, 'media_state', {
        screenSharing: false,
        cameraOff: isCameraOffRef.current,
        audioOnly: current.mode === 'audio',
        muted: isMutedRef.current,
      });
    }
  }, [sendSignal]);

  const publishScreenStream = useCallback(
    async (
      screenStream: MediaStream,
      source: Exclude<ScreenShareSource, 'none'>,
    ): Promise<boolean> => {
      const current = activeCallRef.current;
      const pcCurrent = pcRef.current;
      const screenTrack = screenStream.getVideoTracks()[0];

      if (
        !current ||
        current.mode !== 'video' ||
        current.phase !== 'connected' ||
        !pcCurrent ||
        !screenTrack
      ) {
        for (const t of screenStream.getTracks()) t.stop();
        return false;
      }

      try {
        screenTrack.contentHint = 'detail';
      } catch {
        // Optional hint unsupported on some browsers
      }

      // Immediately clean up and restore UI if browser's native "Stop sharing" bar ends the track
      screenTrack.onended = () => {
        void stopScreenShare();
      };

      localScreenStreamRef.current = screenStream;
      isScreenSharingRef.current = true;
      setLocalScreenStream(screenStream);
      setIsScreenSharing(true);
      setScreenShareSource(source);
      setScreenMediaVersion((v) => v + 1);

      try {
        let needsRenegotiation = false;

        if (screenSenderRef.current && screenTransceiverRef.current) {
          await screenSenderRef.current.replaceTrack(screenTrack);
          if (screenTransceiverRef.current.direction !== 'sendonly') {
            screenTransceiverRef.current.direction = 'sendonly';
          }
          const curDir = screenTransceiverRef.current.currentDirection;
          if (curDir !== 'sendonly' && curDir !== 'sendrecv') {
            needsRenegotiation = true;
          }
        } else {
          // Dedicated sendonly transceiver keeps each participant's screen share independent
          // so both participants can share simultaneously without colliding on the same m-line
          const transceiver = pcCurrent.addTransceiver(screenTrack, {
            direction: 'sendonly',
            streams: [screenStream],
          });
          screenTransceiverRef.current = transceiver;
          screenSenderRef.current = transceiver.sender;
          needsRenegotiation = true;
        }

        if (needsRenegotiation) {
          if (pcCurrent.signalingState !== 'stable') {
            pendingScreenRenegotiationRef.current = true;
            await sendSignal(current.callId, current.peerId, 'media_state', {
              screenSharing: true,
              screenTrackId: screenTrack.id,
              screenStreamId: screenStream.id,
              cameraOff: isCameraOffRef.current,
              audioOnly: false,
              muted: isMutedRef.current,
            });
          } else {
            const offer = await pcCurrent.createOffer();
            await pcCurrent.setLocalDescription(offer);
            const screenMid = screenTransceiverRef.current?.mid || '';

            await sendSignal(current.callId, current.peerId, 'media_state', {
              screenSharing: true,
              screenMid,
              screenTrackId: screenTrack.id,
              screenStreamId: screenStream.id,
              cameraOff: isCameraOffRef.current,
              audioOnly: false,
              muted: isMutedRef.current,
            });
            await sendSignal(current.callId, current.peerId, 'offer', {
              sdp: { type: offer.type, sdp: offer.sdp },
              renegotiation: true,
              screenMid,
              screenStreamId: screenStream.id,
              screenTrackId: screenTrack.id,
            });
          }
        } else {
          const screenMid = screenTransceiverRef.current?.mid || '';
          await sendSignal(current.callId, current.peerId, 'media_state', {
            screenSharing: true,
            screenMid,
            screenTrackId: screenTrack.id,
            screenStreamId: screenStream.id,
            cameraOff: isCameraOffRef.current,
            audioOnly: false,
            muted: isMutedRef.current,
          });
        }
        return true;
      } catch (err) {
        console.warn('Screen share WebRTC negotiation error:', err);
        await stopScreenShare();
        showNotice({
          kind: 'error',
          title: 'Screen share connection failed',
          detail:
            'Could not send your shared screen over the call. Your camera and audio are still active.',
        });
        return false;
      }
    },
    [sendSignal, showNotice, stopScreenShare],
  );

  const startCustomScreenShare = useCallback(
    async (
      stream: MediaStream,
      source: Exclude<ScreenShareSource, 'none'> = 'canvas',
    ): Promise<boolean> => {
      const current = activeCallRef.current;
      if (!current || current.mode !== 'video') {
        for (const t of stream.getTracks()) t.stop();
        return false;
      }
      if (current.phase !== 'connected') {
        for (const t of stream.getTracks()) t.stop();
        showNotice({
          kind: 'info',
          title: 'Wait until the call connects',
          detail: 'Sharing can start as soon as the video call connects.',
        });
        return false;
      }
      if (localScreenStreamRef.current) {
        await stopScreenShare();
      }
      return publishScreenStream(stream, source);
    },
    [publishScreenStream, showNotice, stopScreenShare],
  );

  const startScreenShare = useCallback(async (): Promise<boolean> => {
    const current = activeCallRef.current;
    const pc = pcRef.current;
    if (!current || !pc || current.mode !== 'video') return false;

    if (!isNativeScreenShareSupported) {
      showNotice({
        kind: 'info',
        title: 'Direct screen capture restricted by mobile browser',
        detail:
          'This mobile browser blocks full-screen capture, so use Share Photos/Screenshots or Live Whiteboard from the Share menu instead.',
      });
      return false;
    }

    if (current.phase !== 'connected') {
      showNotice({
        kind: 'info',
        title: 'Wait until the call connects',
        detail: 'Screen sharing can start as soon as the peer-to-peer video call connects.',
      });
      return false;
    }

    // Stop any previous stale screen stream first (leaves camera & mic untouched)
    if (localScreenStreamRef.current) {
      await stopScreenShare();
    }

    const isMobileUa =
      typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

    const requestDisplayStream = async (): Promise<MediaStream> => {
      const mediaDevices = navigator.mediaDevices;
      const legacyNav = navigator as Navigator & {
        getDisplayMedia?: (constraints?: DisplayMediaStreamOptions) => Promise<MediaStream>;
      };

      if (mediaDevices && typeof mediaDevices.getDisplayMedia === 'function') {
        // Mobile browsers (especially Android Chrome) reject desktop frameRate/resolution constraints,
        // so try clean minimal constraints first on mobile, and fall back gracefully on desktop too.
        const attempts: DisplayMediaStreamOptions[] = isMobileUa
          ? [{ video: true, audio: false }, { video: true }]
          : [
              { video: { frameRate: { ideal: 30, max: 30 } }, audio: false },
              { video: true, audio: false },
              { video: true },
            ];

        let lastErr: unknown;
        for (const constraints of attempts) {
          try {
            return await mediaDevices.getDisplayMedia(constraints);
          } catch (err) {
            lastErr = err;
            const name = err instanceof Error ? err.name : '';
            if (name === 'AbortError' || name === 'NotAllowedError') {
              throw err;
            }
          }
        }
        throw lastErr;
      }

      if (typeof legacyNav.getDisplayMedia === 'function') {
        return legacyNav.getDisplayMedia({ video: true });
      }

      throw new Error('Display capture is unavailable in this browser.');
    };

    let screenStream: MediaStream;
    try {
      screenStream = await requestDisplayStream();
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'AbortError' || name === 'NotAllowedError') {
        if (name === 'NotAllowedError') {
          showNotice({
            kind: 'info',
            title: 'Screen sharing cancelled',
            detail: 'Permission to capture your screen was cancelled or denied.',
          });
        }
        return false;
      }
      showNotice({
        kind: 'error',
        title: 'Unable to capture phone screen',
        detail:
          isMobileUa
            ? 'Your mobile browser blocked screen capture. You can still share Photos, Screenshots, or the Live Whiteboard right from the Share menu.'
            : err instanceof Error
              ? err.message
              : 'Your browser could not capture the selected screen.',
      });
      return false;
    }

    // Verify call didn't end or switch to audio-only while picker was open
    if (
      !activeCallRef.current ||
      activeCallRef.current.callId !== current.callId ||
      activeCallRef.current.mode !== 'video' ||
      !pcRef.current
    ) {
      for (const t of screenStream.getTracks()) t.stop();
      return false;
    }

    return publishScreenStream(screenStream, 'display');
  }, [isNativeScreenShareSupported, publishScreenStream, showNotice, stopScreenShare]);

  const switchToAudioOnly = useCallback(async () => {
    const current = activeCallRef.current;
    const stream = localStreamRef.current;
    if (!current || current.mode === 'audio') return;

    if (localScreenStreamRef.current || isScreenSharingRef.current) {
      await stopScreenShare();
    }

    stopFilterPipeline();
    if (rawVideoTrackRef.current) {
      try {
        rawVideoTrackRef.current.stop();
      } catch {
        // ignore
      }
      rawVideoTrackRef.current = null;
    }

    if (stream) {
      for (const track of stream.getVideoTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
        stream.removeTrack(track);
      }
    }

    const sender =
      videoSenderRef.current ??
      pcRef.current
        ?.getSenders()
        .find((s) => s !== screenSenderRef.current && s.track?.kind === 'video') ??
      null;
    if (sender) {
      videoSenderRef.current = sender;
      try {
        await sender.replaceTrack(null);
      } catch (err) {
        console.warn('switchToAudioOnly replaceTrack(null) error:', err);
      }
    }

    isCameraOffRef.current = true;
    setIsCameraOff(true);
    setLocalMediaVersion((v) => v + 1);

    updateActiveCall({
      ...current,
      mode: 'audio',
    });

    if (current.callId !== 'pending' && isLiveCallPhase(current.phase)) {
      void sendSignal(current.callId, current.peerId, 'media_state', {
        audioOnly: true,
        cameraOff: true,
        screenSharing: false,
        muted: isMutedRef.current,
      });
    }
  }, [sendSignal, stopFilterPipeline, stopScreenShare, updateActiveCall]);

  const retryFailedCall = useCallback(
    async (overrideType?: CallType) => {
      const current = activeCallRef.current;
      if (!current) return;
      const target: StartCallInput = {
        conversationId: current.conversationId,
        peerId: current.peerId,
        peerName: current.peerName,
        peerAvatarUrl: current.peerAvatarUrl,
        callType: overrideType ?? current.callType,
      };
      cleanupCallResources();
      await startCall(target);
    },
    [cleanupCallResources, startCall],
  );

  // ============================================================================
  // Devicechange watcher while in video call
  // ============================================================================
  useEffect(() => {
    if (activeCall?.mode !== 'video') return;
    void refreshCameraCapabilities();
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.addEventListener) return;
    const onDeviceChange = () => void refreshCameraCapabilities();
    mediaDevices.addEventListener('devicechange', onDeviceChange);
    return () => {
      mediaDevices.removeEventListener('devicechange', onDeviceChange);
    };
  }, [activeCall?.mode, refreshCameraCapabilities]);

  // ============================================================================
  // Global Incoming Call Listener + Logout Cleanup
  // ============================================================================
  useEffect(() => {
    if (!profile) {
      cleanupCallResources();
      return;
    }

    const handleIncomingRow = (session: CallSession) => {
      if (session.calleeId !== profile.uid) return;
      if (session.status !== 'ringing') return;
      if (seenIncomingIdsRef.current.has(session.id)) return;
      const expiresMs = session.expiresAt ? new Date(session.expiresAt).getTime() : 0;
      if (expiresMs && expiresMs <= Date.now()) return;

      // Clear finished/failed banner if present; ignore if already on a live call
      if (activeCallRef.current) {
        if (isLiveCallPhase(activeCallRef.current.phase)) return;
        cleanupCallResources();
      }

      seenIncomingIdsRef.current.add(session.id);
      dismissNotice();
      updateActiveCall({
        callId: session.id,
        conversationId: session.conversationId,
        direction: 'incoming',
        callType: session.callType,
        mode: session.callType,
        peerId: session.callerId,
        peerName: session.callerName,
        peerAvatarUrl: session.callerAvatarUrl,
        phase: 'incoming',
      });
      startTone('incoming');

      // Watch if caller cancels/misses before we answer
      const preAnswerChannel = supabase
        .channel(`call_pre_${session.id}_${Math.random().toString(36).slice(2, 6)}`)
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'call_sessions',
            filter: `id=eq.${session.id}`,
          },
          (payload) => {
            const updated = mapCallSession(payload.new);
            if (
              activeCallRef.current?.callId === session.id &&
              activeCallRef.current.phase === 'incoming' &&
              ['ended', 'missed', 'declined', 'failed'].includes(updated.status)
            ) {
              cleanupCallResources();
              if (updated.status === 'missed' || updated.status === 'ended') {
                showNotice({
                  kind: 'info',
                  title: `Missed ${session.callType} call`,
                  detail: `${session.callerName} hung up before you answered.`,
                });
              }
            }
          },
        )
        .subscribe();

      for (const ch of activeChannelsRef.current) {
        void supabase.removeChannel(ch);
      }
      activeChannelsRef.current = [preAnswerChannel];

      // Local safety timeout matching expires_at
      const remainingMs = expiresMs ? Math.max(2000, expiresMs - Date.now()) : RING_TIMEOUT_MS;
      ringTimerRef.current = window.setTimeout(() => {
        if (
          activeCallRef.current?.callId === session.id &&
          activeCallRef.current.phase === 'incoming'
        ) {
          cleanupCallResources();
        }
      }, remainingMs);
    };

    const incomingChannel = supabase
      .channel(`incoming_calls_${profile.uid}_${Math.random().toString(36).slice(2, 6)}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'call_sessions',
          filter: `callee_id=eq.${profile.uid}`,
        },
        (payload) => {
          handleIncomingRow(mapCallSession(payload.new));
        },
      )
      .subscribe();

    const checkPendingIncomingCalls = () => {
      if (activeCallRef.current && isLiveCallPhase(activeCallRef.current.phase)) return;
      void supabase
        .from('call_sessions')
        .select('*')
        .eq('callee_id', profile.uid)
        .eq('status', 'ringing')
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .limit(1)
        .then(({ data }) => {
          if (data && data[0]) {
            handleIncomingRow(mapCallSession(data[0]));
          }
        });
    };

    // Check immediately on mount and whenever returning from background / tapping a call push notification
    checkPendingIncomingCalls();

    const onReturnCheck = () => {
      if (document.visibilityState === 'visible') {
        checkPendingIncomingCalls();
      }
    };

    document.addEventListener('visibilitychange', onReturnCheck);
    window.addEventListener('focus', checkPendingIncomingCalls);
    window.addEventListener('online', checkPendingIncomingCalls);
    window.addEventListener('campusly:check-incoming-call', checkPendingIncomingCalls);

    return () => {
      document.removeEventListener('visibilitychange', onReturnCheck);
      window.removeEventListener('focus', checkPendingIncomingCalls);
      window.removeEventListener('online', checkPendingIncomingCalls);
      window.removeEventListener('campusly:check-incoming-call', checkPendingIncomingCalls);
      void supabase.removeChannel(incomingChannel);
    };
  }, [cleanupCallResources, dismissNotice, profile, showNotice, startTone, updateActiveCall]);

  // Ensure active call always has the peer's latest live profile picture & display name
  useEffect(() => {
    const peerId = activeCall?.peerId;
    const callId = activeCall?.callId;
    if (!peerId || !callId) return;

    let cancelled = false;
    void supabase
      .from('profiles')
      .select('display_name, avatar_url')
      .eq('id', peerId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        const current = activeCallRef.current;
        if (!current || current.callId !== callId || current.peerId !== peerId) return;
        const liveAvatar = (data.avatar_url || '').trim();
        const liveName = (data.display_name || '').trim();
        if (
          (liveAvatar && liveAvatar !== current.peerAvatarUrl) ||
          (liveName && liveName !== current.peerName)
        ) {
          updateActiveCall({
            ...current,
            peerAvatarUrl: liveAvatar || current.peerAvatarUrl,
            peerName: liveName || current.peerName,
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeCall?.callId, activeCall?.peerId, updateActiveCall]);

  // Keep active calls registered with OS Media Session & Screen Wake Lock so audio runs in the background when minimized or another app is opened
  useEffect(() => {
    const isLive = Boolean(activeCall && isLiveCallPhase(activeCall.phase));
    if (!isLive || !activeCall) return;

    const acquireWakeLock = async () => {
      if (
        typeof navigator === 'undefined' ||
        !('wakeLock' in navigator) ||
        document.visibilityState !== 'visible'
      ) {
        return;
      }
      try {
        if (!wakeLockRef.current || wakeLockRef.current.released) {
          wakeLockRef.current = await navigator.wakeLock.request('screen');
        }
      } catch {
        // Wake lock can fail if battery saver is active or tab is not visible
      }
    };

    void acquireWakeLock();

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        const rawAvatar = (activeCall.peerAvatarUrl || '').trim();
        let resolvedAvatar = '';
        if (rawAvatar) {
          try {
            const parsed = new URL(rawAvatar, window.location.origin);
            if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
              resolvedAvatar = parsed.href;
            }
          } catch {
            // Fall back to default icon below
          }
        }

        // Omit hardcoded type/sizes on external/user avatars so JPEG, WebP, and PNG profile pictures render reliably across Android & desktop MediaSession
        const artwork: MediaImage[] = resolvedAvatar
          ? [{ src: resolvedAvatar }]
          : [
              {
                src: `${window.location.origin}/pwa-192x192.png`,
                sizes: '192x192',
                type: 'image/png',
              },
            ];

        navigator.mediaSession.metadata = new MediaMetadata({
          title: activeCall.peerName,
          artist:
            activeCall.mode === 'video' ? 'Campusly Video Call' : 'Campusly Audio Call',
          album: 'Campusly',
          artwork,
        });
        navigator.mediaSession.playbackState = 'playing';

        const safeSetHandler = (
          action: MediaSessionAction | 'hangup' | 'togglemicrophone' | 'togglecamera',
          handler: MediaSessionActionHandler | null,
        ) => {
          try {
            navigator.mediaSession.setActionHandler(action as MediaSessionAction, handler);
          } catch {
            // Action unsupported in this browser
          }
        };

        safeSetHandler('hangup', () => {
          void endActiveCall();
        });
        safeSetHandler('togglemicrophone', () => {
          toggleMute();
        });
        safeSetHandler('togglecamera', () => {
          void toggleCamera();
        });

        const extendedMediaSession = navigator.mediaSession as MediaSession & {
          setMicrophoneActive?: (active: boolean) => void;
          setCameraActive?: (active: boolean) => void;
        };
        extendedMediaSession.setMicrophoneActive?.(!isMuted);
        extendedMediaSession.setCameraActive?.(activeCall.mode === 'video' && !isCameraOff);
      } catch {
        // Ignore MediaSession errors on older browsers
      }
    }
  }, [
    activeCall?.callId,
    activeCall?.mode,
    activeCall?.peerAvatarUrl,
    activeCall?.peerName,
    activeCall?.phase,
    endActiveCall,
    isCameraOff,
    isMuted,
    toggleCamera,
    toggleMute,
  ]);

  // Background persistence + foreground recovery (NEVER disconnect on minimize/app-switch!)
  useEffect(() => {
    const syncActiveCallOnForeground = async () => {
      const current = activeCallRef.current;
      if (!current || !isLiveCallPhase(current.phase)) return;

      // 1. Re-acquire wake lock when returning to foreground
      if (
        typeof navigator !== 'undefined' &&
        'wakeLock' in navigator &&
        (!wakeLockRef.current || wakeLockRef.current.released)
      ) {
        try {
          wakeLockRef.current = await navigator.wakeLock.request('screen');
        } catch {
          // ignore
        }
      }

      // 2. Ensure remote audio keeps playing if the OS paused media briefly
      if (remoteAudioRef.current && remoteAudioRef.current.srcObject) {
        void remoteAudioRef.current.play().catch(() => {});
      }

      // 3. Reconcile call session state & catch up on signals missed if Realtime paused in background
      if (current.callId !== 'pending') {
        void supabase
          .from('call_sessions')
          .select('*')
          .eq('id', current.callId)
          .maybeSingle()
          .then(({ data }) => {
            if (!data || activeCallRef.current?.callId !== current.callId) return;
            const latest = mapCallSession(data);
            if (latest.status === 'ended') {
              transitionToEnded(`Call with ${current.peerName} ended.`);
            } else if (latest.status === 'declined') {
              cleanupCallResources();
              showNotice({
                kind: 'info',
                title: 'Call declined',
                detail: `${current.peerName} declined the ${current.callType} call.`,
              });
            } else if (latest.status === 'missed') {
              cleanupCallResources();
              showNotice({
                kind: 'info',
                title: 'No answer',
                detail:
                  current.direction === 'outgoing'
                    ? `${current.peerName} didn't pick up.`
                    : `Missed ${current.callType} call from ${current.peerName}.`,
              });
            }
          });

        void supabase
          .from('call_signals')
          .select('*')
          .eq('call_id', current.callId)
          .order('created_at', { ascending: true })
          .then(({ data }) => {
            for (const row of data || []) {
              void processIncomingSignal(mapCallSignal(row), current.callId, current.peerId);
            }
          });
      }

      // 4. If mobile OS ended the camera track for privacy while another app was open, seamlessly restore it
      if (current.mode === 'video' && !isCameraOffRef.current && localStreamRef.current) {
        const activeHardwareTrack = rawVideoTrackRef.current;
        const hasLiveVideo =
          activeHardwareTrack?.readyState === 'live' ||
          localStreamRef.current.getVideoTracks().some((t) => t.readyState === 'live');
        if (!hasLiveVideo) {
          try {
            stopFilterPipeline();
            const restored = await navigator.mediaDevices.getUserMedia({
              video: buildVideoConstraints(facingModeRef.current, false),
              audio: false,
            });
            const newTrack = restored.getVideoTracks()[0];
            if (newTrack) {
              if (
                activeCallRef.current?.callId === current.callId &&
                activeCallRef.current.mode === 'video' &&
                !isCameraOffRef.current &&
                localStreamRef.current
              ) {
                rawVideoTrackRef.current = newTrack;
                for (const deadTrack of localStreamRef.current.getVideoTracks()) {
                  localStreamRef.current.removeTrack(deadTrack);
                }
                localStreamRef.current.addTrack(newTrack);
                await videoSenderRef.current?.replaceTrack(newTrack);
                setLocalMediaVersion((v) => v + 1);
                if (activeCameraFilterRef.current !== 'none') {
                  await applyCameraFilterToTrack(activeCameraFilterRef.current, newTrack);
                }
              } else {
                newTrack.stop();
              }
            }
          } catch {
            // Keep audio running even if camera could not immediately resume
          }
        }
      }

      // 5. Heal ICE if the connection went stale while backgrounded
      const pc = pcRef.current;
      if (
        pc &&
        current.callId !== 'pending' &&
        (pc.iceConnectionState === 'disconnected' || pc.connectionState === 'disconnected') &&
        current.direction === 'outgoing'
      ) {
        iceRestartAttemptedRef.current = false;
        void attemptIceRestart(current.callId, current.peerId);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        // Explicitly keep call audio alive in background — never tear down on minimize or app switch
        const current = activeCallRef.current;
        if (current && isLiveCallPhase(current.phase)) {
          if (remoteAudioRef.current && remoteAudioRef.current.srcObject) {
            void remoteAudioRef.current.play().catch(() => {});
          }
          if ('mediaSession' in navigator) {
            try {
              navigator.mediaSession.playbackState = 'playing';
            } catch {
              // ignore
            }
          }
        }
        return;
      }
      void syncActiveCallOnForeground();
    };

    const onOffline = () => {
      const current = activeCallRef.current;
      if (!current || !isLiveCallPhase(current.phase)) return;
      // Allow brief network handoffs (e.g., Wi-Fi <-> cellular or app switching) to reconnect instead of dropping immediately
      if (current.phase === 'connected') {
        updateActiveCall({ ...current, phase: 'reconnecting' });
      }
      if (!reconnectTimerRef.current) {
        reconnectTimerRef.current = window.setTimeout(() => {
          if (
            activeCallRef.current?.callId === current.callId &&
            activeCallRef.current.phase !== 'connected'
          ) {
            handleIceFailure(current.callId, current.peerName, 'network_offline');
          }
        }, RECONNECT_TIMEOUT_MS);
      }
    };

    const onOnline = () => {
      const current = activeCallRef.current;
      if (!current || !isLiveCallPhase(current.phase)) return;
      iceRestartAttemptedRef.current = false;
      void syncActiveCallOnForeground();
    };

    // Only tear down on genuine tab/window close (beforeunload) or React unmount — NEVER on pagehide/visibilitychange so minimizing or opening another app keeps the call running!
    const onBeforeUnload = () => {
      const current = activeCallRef.current;
      if (current && current.callId !== 'pending' && isLiveCallPhase(current.phase)) {
        void respondCallRpc(current.callId, 'end', 'tab_closed');
      }
      cleanupCallResources();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [
    applyCameraFilterToTrack,
    attemptIceRestart,
    cleanupCallResources,
    handleIceFailure,
    processIncomingSignal,
    respondCallRpc,
    showNotice,
    stopFilterPipeline,
    transitionToEnded,
    updateActiveCall,
  ]);

  // Tear down media & PeerConnection strictly on provider unmount (never on dependency updates)
  const cleanupOnUnmountRef = useRef(cleanupCallResources);
  cleanupOnUnmountRef.current = cleanupCallResources;
  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
      cleanupOnUnmountRef.current();
    };
  }, []);

  return (
    <AudioCallContext.Provider
      value={{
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
        isSupported,
        startCall,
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
      }}
    >
      {children}
      {/* Single persistent hidden audio element for remote WebRTC audio so minimizing or switching to audio-only never interrupts playback */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
    </AudioCallContext.Provider>
  );
}

export function useAudioCall() {
  const ctx = useContext(AudioCallContext);
  if (!ctx) {
    throw new Error('useAudioCall must be used inside AudioCallProvider');
  }
  return ctx;
}
