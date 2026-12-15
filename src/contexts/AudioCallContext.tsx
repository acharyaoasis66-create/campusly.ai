import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { formatSupabaseError, supabase } from '../lib/supabase';
import { createNotification } from '../services/campuslyService';
import type { CallSession, CallSignal, CallSignalType, CallStatus } from '../types/campusly';
import { useAuth } from './AuthContext';

// Strictly free public STUN servers — zero paid TURN relays or calling subscriptions
const FREE_ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
  iceCandidatePoolSize: 4,
};

const RING_TIMEOUT_MS = 45_000;
const CONNECT_TIMEOUT_MS = 18_000;

export type CallUiPhase =
  | 'idle'
  | 'calling'
  | 'ringing_out'
  | 'incoming'
  | 'connecting'
  | 'connected';

export interface ActiveCallView {
  callId: string;
  conversationId: string;
  direction: 'outgoing' | 'incoming';
  peerId: string;
  peerName: string;
  peerAvatarUrl: string;
  phase: CallUiPhase;
}

export interface CallNotice {
  kind: 'info' | 'error';
  title: string;
  detail: string;
}

interface StartCallInput {
  conversationId: string;
  peerId: string;
  peerName: string;
  peerAvatarUrl?: string;
}

interface AudioCallContextValue {
  activeCall: ActiveCallView | null;
  isMuted: boolean;
  isMinimized: boolean;
  elapsedSeconds: number;
  notice: CallNotice | null;
  isSupported: boolean;
  startCall: (input: StartCallInput) => Promise<void>;
  acceptIncomingCall: () => Promise<void>;
  declineIncomingCall: () => Promise<void>;
  endActiveCall: () => Promise<void>;
  toggleMute: () => void;
  setMinimized: (minimized: boolean) => void;
  dismissNotice: () => void;
}

const AudioCallContext = createContext<AudioCallContextValue | undefined>(undefined);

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

function describeMicError(err: unknown): CallNotice {
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      kind: 'error',
      title: 'Microphone permission denied',
      detail:
        'Allow microphone access in your browser site settings to place or answer Campusly audio calls.',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      kind: 'error',
      title: 'No microphone detected',
      detail: 'Connect or enable a microphone on this device and try again.',
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      kind: 'error',
      title: 'Microphone is busy',
      detail: 'Another app or browser tab is currently using your microphone.',
    };
  }
  return {
    kind: 'error',
    title: 'Unable to access microphone',
    detail:
      err instanceof Error ? err.message : 'Check your device audio permissions and try again.',
  };
}

function isCallMigrationMissing(err: unknown): boolean {
  const msg = formatSupabaseError(err).toLowerCase();
  return (
    msg.includes('start_audio_call') ||
    msg.includes('call_sessions') ||
    msg.includes('does not exist') ||
    msg.includes('pgrst202') ||
    msg.includes('pgrst205')
  );
}

export function AudioCallProvider({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth();

  const isSupported =
    typeof window !== 'undefined' &&
    typeof window.RTCPeerConnection !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  const [activeCall, setActiveCall] = useState<ActiveCallView | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isMinimized, setMinimized] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [notice, setNotice] = useState<CallNotice | null>(null);

  // Refs for WebRTC & cleanup hygiene
  const activeCallRef = useRef<ActiveCallView | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeChannelsRef = useRef<Array<ReturnType<typeof supabase.channel>>>([]);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const processedSignalsRef = useRef<Set<string>>(new Set());
  const seenIncomingIdsRef = useRef<Set<string>>(new Set());
  const ringTimerRef = useRef<number | null>(null);
  const connectTimerRef = useRef<number | null>(null);
  const durationTimerRef = useRef<number | null>(null);
  const toneIntervalRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const offerSentRef = useRef(false);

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

  // Complete teardown — guarantees microphone tracks, PeerConnection, timers, and Realtime channels never leak
  const cleanupCallResources = useCallback(() => {
    stopTones();

    if (ringTimerRef.current) {
      window.clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    if (connectTimerRef.current) {
      window.clearTimeout(connectTimerRef.current);
      connectTimerRef.current = null;
    }
    if (durationTimerRef.current) {
      window.clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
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

    if (remoteStreamRef.current) {
      for (const track of remoteStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      remoteStreamRef.current = null;
    }

    if (remoteAudioRef.current) {
      try {
        remoteAudioRef.current.pause();
        remoteAudioRef.current.srcObject = null;
      } catch {
        // ignore
      }
    }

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
    pendingIceRef.current = [];
    processedSignalsRef.current.clear();
    offerSentRef.current = false;

    setIsMuted(false);
    setMinimized(false);
    setElapsedSeconds(0);
    updateActiveCall(null);
  }, [stopTones, updateActiveCall]);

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
    setElapsedSeconds(0);
    durationTimerRef.current = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
  }, []);

  const handleIceFailure = useCallback(
    (callId: string, peerName: string) => {
      void respondCallRpc(callId, 'fail', 'ice_nat_failed');
      cleanupCallResources();
      showNotice(
        {
          kind: 'error',
          title: 'Direct audio connection could not be established',
          detail: `Could not connect directly with ${peerName}. Campusly uses free peer-to-peer WebRTC (STUN only), which some strict campus Wi-Fi firewalls or symmetric NATs block. Try switching networks or continue in chat.`,
        },
        10_000,
      );
    },
    [cleanupCallResources, respondCallRpc, showNotice],
  );

  const createPeerConnection = useCallback(
    (callId: string, peerId: string, peerName: string, localStream: MediaStream) => {
      const pc = new RTCPeerConnection(FREE_ICE_CONFIG);
      pcRef.current = pc;

      for (const track of localStream.getAudioTracks()) {
        pc.addTrack(track, localStream);
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void sendSignal(callId, peerId, 'ice', {
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (event) => {
        const stream = event.streams[0] || new MediaStream([event.track]);
        remoteStreamRef.current = stream;
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = stream;
          void remoteAudioRef.current.play().catch(() => {
            // Audio element autoplay policy fallback handled by user click gesture
          });
        }
      };

      const markConnected = () => {
        if (connectTimerRef.current) {
          window.clearTimeout(connectTimerRef.current);
          connectTimerRef.current = null;
        }
        stopTones();
        if (activeCallRef.current && activeCallRef.current.callId === callId) {
          updateActiveCall({ ...activeCallRef.current, phase: 'connected' });
        }
        startDurationTimer();
        void respondCallRpc(callId, 'connected');
      };

      pc.oniceconnectionstatechange = () => {
        const state = pc.iceConnectionState;
        if (state === 'connected' || state === 'completed') {
          markConnected();
        } else if (state === 'failed') {
          if (activeCallRef.current?.callId === callId) {
            handleIceFailure(callId, peerName);
          }
        }
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        if (state === 'connected') {
          markConnected();
        } else if (state === 'failed') {
          if (activeCallRef.current?.callId === callId) {
            handleIceFailure(callId, peerName);
          }
        }
      };

      return pc;
    },
    [handleIceFailure, respondCallRpc, sendSignal, startDurationTimer, stopTones, updateActiveCall],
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
      if (!profile || signal.senderId === profile.uid) return;
      if (processedSignalsRef.current.has(signal.id)) return;
      processedSignalsRef.current.add(signal.id);

      const pc = pcRef.current;

      if (signal.signalType === 'hangup') {
        const peerName = activeCallRef.current?.peerName || 'The other student';
        cleanupCallResources();
        showNotice({
          kind: 'info',
          title: 'Call ended',
          detail: `${peerName} ended the call.`,
        });
        return;
      }

      if (!pc) return;

      try {
        if (signal.signalType === 'offer' && signal.payload.sdp) {
          await pc.setRemoteDescription(
            new RTCSessionDescription(signal.payload.sdp as RTCSessionDescriptionInit),
          );
          await flushPendingIce(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await sendSignal(callId, peerId, 'answer', {
            sdp: { type: answer.type, sdp: answer.sdp },
          });
        } else if (signal.signalType === 'answer' && signal.payload.sdp) {
          if (!pc.currentRemoteDescription) {
            await pc.setRemoteDescription(
              new RTCSessionDescription(signal.payload.sdp as RTCSessionDescriptionInit),
            );
            await flushPendingIce(pc);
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
    [cleanupCallResources, flushPendingIce, profile, sendSignal, showNotice],
  );

  const attachCallSubscriptions = useCallback(
    (callId: string, peerId: string, peerName: string, direction: 'outgoing' | 'incoming') => {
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
              // Callee accepted! Create & send SDP offer now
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
                    handleIceFailure(callId, peerName);
                  }
                }, CONNECT_TIMEOUT_MS);
              }

              const pc = pcRef.current;
              if (pc && !offerSentRef.current) {
                offerSentRef.current = true;
                void pc
                  .createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: false })
                  .then(async (offer) => {
                    await pc.setLocalDescription(offer);
                    await sendSignal(callId, peerId, 'offer', {
                      sdp: { type: offer.type, sdp: offer.sdp },
                    });
                  })
                  .catch(() => handleIceFailure(callId, peerName));
              }
            } else if (updated.status === 'declined') {
              cleanupCallResources();
              showNotice({
                kind: 'info',
                title: 'Call declined',
                detail: `${peerName} declined the call.`,
              });
            } else if (updated.status === 'missed') {
              cleanupCallResources();
              showNotice({
                kind: 'info',
                title: 'No answer',
                detail:
                  direction === 'outgoing'
                    ? `${peerName} didn't pick up.`
                    : `Missed call from ${peerName}.`,
              });
            } else if (updated.status === 'ended') {
              cleanupCallResources();
              showNotice({
                kind: 'info',
                title: 'Call ended',
                detail: `Call with ${peerName} ended.`,
              });
            } else if (updated.status === 'failed') {
              cleanupCallResources();
              showNotice({
                kind: 'error',
                title: 'Call connection failed',
                detail:
                  'Peer-to-peer audio could not connect on this network. Try switching networks or continue in chat.',
              });
            }
          },
        )
        .subscribe();

      // 2. WebRTC signal stream (offer/answer/ice)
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

      activeChannelsRef.current = [sessionChannel, signalChannel];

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
      handleIceFailure,
      processIncomingSignal,
      sendSignal,
      showNotice,
      stopTones,
      updateActiveCall,
    ],
  );

  // ============================================================================
  // Public Actions
  // ============================================================================

  const startCall = useCallback(
    async ({ conversationId, peerId, peerName, peerAvatarUrl = '' }: StartCallInput) => {
      if (!profile) return;
      if (!isSupported) {
        showNotice({
          kind: 'error',
          title: 'Audio calling unavailable in this browser',
          detail:
            'Your browser does not support WebRTC microphone calling. Try Chrome, Safari, Firefox, or Edge over HTTPS.',
        });
        return;
      }
      if (!navigator.onLine) {
        showNotice({
          kind: 'error',
          title: 'You appear to be offline',
          detail: 'Reconnect to the internet to place an audio call.',
        });
        return;
      }
      if (activeCallRef.current) {
        showNotice({
          kind: 'info',
          title: 'Already on a call',
          detail: 'End your current call before starting another one.',
        });
        return;
      }

      dismissNotice();

      // 1. Request microphone first so permission errors are caught before ringing the peer
      let localStream: MediaStream;
      try {
        localStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
      } catch (err) {
        showNotice(describeMicError(err));
        return;
      }

      localStreamRef.current = localStream;

      // 2. Initiate server-verified call session
      updateActiveCall({
        callId: 'pending',
        conversationId,
        direction: 'outgoing',
        peerId,
        peerName,
        peerAvatarUrl,
        phase: 'calling',
      });

      try {
        const { data, error } = await supabase.rpc('start_audio_call', {
          p_conversation_id: conversationId,
          p_callee_id: peerId,
        });

        if (error) {
          cleanupCallResources();
          if (isCallMigrationMissing(error)) {
            showNotice({
              kind: 'error',
              title: 'Audio calling setup pending',
              detail:
                'Run supabase/migrations/20261215_quests_and_calling.sql in Supabase SQL Editor to enable live audio calling.',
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

        const callId = res.callId;
        updateActiveCall({
          callId,
          conversationId,
          direction: 'outgoing',
          peerId,
          peerName,
          peerAvatarUrl,
          phase: 'ringing_out',
        });

        createPeerConnection(callId, peerId, peerName, localStream);
        attachCallSubscriptions(callId, peerId, peerName, 'outgoing');
        startTone('outgoing');

        // 45s missed-call timeout
        ringTimerRef.current = window.setTimeout(() => {
          if (
            activeCallRef.current?.callId === callId &&
            activeCallRef.current.phase === 'ringing_out'
          ) {
            void respondCallRpc(callId, 'miss', 'no_answer');
            void createNotification({
              recipientId: peerId,
              actor: profile,
              type: 'call',
              title: `Missed audio call from ${profile.displayName}`,
              body: 'Tap to open your conversation.',
              targetType: 'conversation',
              targetId: conversationId,
            }).catch(() => {});
            cleanupCallResources();
            showNotice({
              kind: 'info',
              title: 'No answer',
              detail: `${peerName} didn't answer your call.`,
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
    },
    [
      attachCallSubscriptions,
      cleanupCallResources,
      createPeerConnection,
      dismissNotice,
      isSupported,
      profile,
      respondCallRpc,
      showNotice,
      startTone,
      updateActiveCall,
    ],
  );

  const acceptIncomingCall = useCallback(async () => {
    const current = activeCallRef.current;
    if (!current || current.phase !== 'incoming' || !profile) return;

    if (!isSupported) {
      await respondCallRpc(current.callId, 'decline', 'unsupported_browser');
      cleanupCallResources();
      showNotice({
        kind: 'error',
        title: 'Audio calling unavailable in this browser',
        detail: 'Switch to Chrome, Safari, Firefox, or Edge over HTTPS to answer calls.',
      });
      return;
    }

    stopTones();

    let localStream: MediaStream;
    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch (err) {
      await respondCallRpc(current.callId, 'decline', 'mic_denied');
      cleanupCallResources();
      showNotice(describeMicError(err));
      return;
    }

    localStreamRef.current = localStream;
    updateActiveCall({ ...current, phase: 'connecting' });

    try {
      createPeerConnection(current.callId, current.peerId, current.peerName, localStream);
      attachCallSubscriptions(current.callId, current.peerId, current.peerName, 'incoming');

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

      connectTimerRef.current = window.setTimeout(() => {
        if (
          activeCallRef.current?.callId === current.callId &&
          activeCallRef.current.phase !== 'connected'
        ) {
          handleIceFailure(current.callId, current.peerName);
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
  }, [
    attachCallSubscriptions,
    cleanupCallResources,
    createPeerConnection,
    handleIceFailure,
    isSupported,
    profile,
    respondCallRpc,
    showNotice,
    stopTones,
    updateActiveCall,
  ]);

  const declineIncomingCall = useCallback(async () => {
    const current = activeCallRef.current;
    if (!current) return;
    await respondCallRpc(current.callId, 'decline', 'callee_declined');
    cleanupCallResources();
  }, [cleanupCallResources, respondCallRpc]);

  const endActiveCall = useCallback(async () => {
    const current = activeCallRef.current;
    if (!current) return;
    if (current.callId !== 'pending') {
      await sendSignal(current.callId, current.peerId, 'hangup', { reason: 'user_hangup' });
      await respondCallRpc(current.callId, 'end', 'user_hangup');
    }
    cleanupCallResources();
  }, [cleanupCallResources, respondCallRpc, sendSignal]);

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    setIsMuted((prev) => {
      const next = !prev;
      for (const track of stream.getAudioTracks()) {
        track.enabled = !next;
      }
      return next;
    });
  }, []);

  // ============================================================================
  // Global Incoming Call Listener + Network Drop + Unload Cleanup
  // ============================================================================
  useEffect(() => {
    if (!profile) return;

    const handleIncomingRow = (session: CallSession) => {
      if (session.calleeId !== profile.uid) return;
      if (session.status !== 'ringing') return;
      if (seenIncomingIdsRef.current.has(session.id)) return;
      const expiresMs = session.expiresAt ? new Date(session.expiresAt).getTime() : 0;
      if (expiresMs && expiresMs <= Date.now()) return;

      // Ignore if already in another active call
      if (activeCallRef.current) return;

      seenIncomingIdsRef.current.add(session.id);
      dismissNotice();
      updateActiveCall({
        callId: session.id,
        conversationId: session.conversationId,
        direction: 'incoming',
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
                  title: 'Missed audio call',
                  detail: `${session.callerName} hung up before you answered.`,
                });
              }
            }
          },
        )
        .subscribe();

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

    // Check if there is already an active ringing call right when the tab loads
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

    return () => {
      void supabase.removeChannel(incomingChannel);
    };
  }, [cleanupCallResources, dismissNotice, profile, showNotice, startTone, updateActiveCall]);

  // Network offline drop & tab close hygiene
  useEffect(() => {
    const onOffline = () => {
      const current = activeCallRef.current;
      if (!current) return;
      void respondCallRpc(current.callId, 'fail', 'network_offline');
      cleanupCallResources();
      showNotice({
        kind: 'error',
        title: 'Call dropped — connection lost',
        detail: 'Your internet connection dropped during the call.',
      });
    };

    const onPageExit = () => {
      const current = activeCallRef.current;
      if (current && current.callId !== 'pending') {
        void respondCallRpc(current.callId, 'end', 'tab_closed');
      }
      cleanupCallResources();
    };

    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeunload', onPageExit);
    window.addEventListener('pagehide', onPageExit);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeunload', onPageExit);
      window.removeEventListener('pagehide', onPageExit);
      cleanupCallResources();
    };
  }, [cleanupCallResources, respondCallRpc, showNotice]);

  return (
    <AudioCallContext.Provider
      value={{
        activeCall,
        isMuted,
        isMinimized,
        elapsedSeconds,
        notice,
        isSupported,
        startCall,
        acceptIncomingCall,
        declineIncomingCall,
        endActiveCall,
        toggleMute,
        setMinimized,
        dismissNotice,
      }}
    >
      {children}
      {/* Hidden audio element for remote WebRTC audio stream */}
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
