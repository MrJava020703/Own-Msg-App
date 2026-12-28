import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneOff,
  PictureInPicture2,
  RefreshCw,
  Volume2,
} from 'lucide-react';
import { api } from '../../services/api';
import { socket } from '../../services/socket';
import { useAppStore } from '../../store/useAppStore';
import { Avatar, formatDuration } from '../common/UI';
import type { User } from '../../types';

interface ActiveCall {
  id: string;
  callerId: string;
  receiverId?: string | null;
  groupId?: string | null;
  type: 'VOICE' | 'VIDEO';
  isGroup?: boolean;
  status: string;
}

export function CallOverlay() {
  const me = useAppStore((s) => s.user);
  const toast = useAppStore((s) => s.toast);

  const [call, setCall] = useState<ActiveCall | null>(null);
  const [peer, setPeer] = useState<User | null>(null);
  const [groupName, setGroupName] = useState<string | null>(null);
  const [phase, setPhase] = useState<'RINGING' | 'CALLING' | 'CONNECTING' | 'CONNECTED'>('RINGING');
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [fullscreen, setFullscreen] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const callRef = useRef<ActiveCall | null>(null);
  const peerRef = useRef<User | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const pendingOfferRef = useRef<RTCSessionDescriptionInit | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const restartTimerRef = useRef<number | null>(null);
  const iceConfigRef = useRef<Promise<void> | null>(null);
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }]);
  const attachLocal = useCallback((el: HTMLVideoElement | null) => {
    localVideoRef.current = el;
    if (el) { el.srcObject = localStreamRef.current; el.muted = true; }
  }, []);
  const attachRemote = useCallback((el: HTMLVideoElement | null) => {
    remoteVideoRef.current = el;
    if (el) { el.muted = true; el.srcObject = remoteStreamRef.current; }
  }, []);
  const attachAudio = useCallback((el: HTMLAudioElement | null) => {
    remoteAudioRef.current = el;
    if (el) {
      el.srcObject = remoteStreamRef.current;
      if (el.srcObject) void el.play().catch(() => setAudioBlocked(true));
    }
  }, []);

  useEffect(() => {
    iceConfigRef.current = api<{ iceServers: RTCIceServer[] }>('/calls/config')
      .then((c) => {
        if (Array.isArray(c.iceServers) && c.iceServers.length > 0) {
          iceServersRef.current = c.iceServers;
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (phase !== 'CONNECTED') return;
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [phase]);

  const cleanup = () => {
    if (restartTimerRef.current !== null) window.clearTimeout(restartTimerRef.current);
    restartTimerRef.current = null;
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    remoteStreamRef.current = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) {
      remoteAudioRef.current.pause();
      remoteAudioRef.current.srcObject = null;
    }
    pendingOfferRef.current = null;
    pendingIceRef.current = [];
    callRef.current = null;
    peerRef.current = null;
    setCall(null);
    setPeer(null);
    setGroupName(null);
    setMuted(false);
    setCameraOff(false);
    setSeconds(0);
    setError(null);
    setAudioBlocked(false);
  };

  const getMedia = async (type: 'VOICE' | 'VIDEO', mode: 'user' | 'environment' = 'user') => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone/camera access is not supported in this browser.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: type === 'VIDEO' ? { facingMode: mode, width: { ideal: 1280 }, height: { ideal: 720 } } : false,
    });
    localStreamRef.current = stream;
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
      localVideoRef.current.muted = true;
    }
    return stream;
  };

  const flushIce = async (pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current;
    pendingIceRef.current = [];
    for (const c of queued) {
      try {
        await pc.addIceCandidate(c);
      } catch {
        // ignore stale candidate
      }
    }
  };

  const createPc = async (c: ActiveCall, targetPeerId: string, stream: MediaStream) => {
    await iceConfigRef.current;
    const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
    pcRef.current = pc;
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    pc.ontrack = (ev) => {
      const remoteStream = remoteStreamRef.current ?? new MediaStream();
      if (!remoteStream.getTracks().some((t) => t.id === ev.track.id)) remoteStream.addTrack(ev.track);
      remoteStreamRef.current = remoteStream;
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream;
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
        remoteAudioRef.current.play().catch(() => setAudioBlocked(true));
      }
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate && socket.connected) {
        socket.emit('webrtc:ice-candidate', {
          callId: c.id,
          targetId: targetPeerId,
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        if (restartTimerRef.current !== null) window.clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
        setError(null);
        setPhase('CONNECTED');
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        setPhase('CONNECTING');
        if (restartTimerRef.current !== null) window.clearTimeout(restartTimerRef.current);
        restartTimerRef.current = window.setTimeout(() => {
          if (pcRef.current !== pc || pc.connectionState === 'connected') return;
          setError('Connection interrupted. Trying to reconnect.');
          if (c.callerId !== me?.id || !socket.connected || pc.signalingState !== 'stable') return;
          void (async () => {
            try {
              const offer = await pc.createOffer({ iceRestart: true });
              await pc.setLocalDescription(offer);
              socket.emit('webrtc:offer', { callId: c.id, targetId: targetPeerId, sdp: offer });
            } catch { setError('Could not reconnect. Check your network and TURN configuration.'); }
          })();
        }, 3000);
      }
    };

    return pc;
  };

  const answerOffer = async (pc: RTCPeerConnection, c: ActiveCall, targetId: string, sdp: RTCSessionDescriptionInit) => {
    if (pc.signalingState !== 'stable') return;
    await pc.setRemoteDescription(sdp);
    await flushIce(pc);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    socket.emit('webrtc:answer', { callId: c.id, targetId, sdp: answer });
  };

  useEffect(() => {
    if (!me) return;

    const onIncoming = (payload: { call: ActiveCall; caller: User; groupName?: string }) => {
      if (callRef.current) return;
      callRef.current = payload.call;
      peerRef.current = payload.caller;
      setCall(payload.call);
      setPeer(payload.caller);
      setGroupName(payload.groupName ?? null);
      setPhase('RINGING');
      setError(null);
      setSeconds(0);
    };

    const onOffer = async (payload: { callId: string; fromId: string; sdp: RTCSessionDescriptionInit }) => {
      if (callRef.current?.id !== payload.callId || peerRef.current?.id !== payload.fromId) return;
      if (pcRef.current && callRef.current.receiverId === me.id) {
        try { await answerOffer(pcRef.current, callRef.current, payload.fromId, payload.sdp); }
        catch { setError('Failed to establish connection.'); }
        return;
      }
      pendingOfferRef.current = payload.sdp;
    };

    const onAnswer = async (payload: { callId: string; sdp: RTCSessionDescriptionInit }) => {
      const pc = pcRef.current;
      if (!pc || callRef.current?.id !== payload.callId) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        await flushIce(pc);
      } catch {
        setError('Failed to establish connection.');
      }
    };

    const onIce = async (payload: { callId: string; candidate: RTCIceCandidateInit }) => {
      const pc = pcRef.current;
      if (callRef.current && callRef.current.id !== payload.callId) return;
      if (!pc || !pc.remoteDescription) {
        pendingIceRef.current.push(payload.candidate);
        return;
      }
      try {
        await pc.addIceCandidate(payload.candidate);
      } catch {
        // ignore
      }
    };

    const onAccepted = () => setPhase('CONNECTING');
    const onRejected = (payload: { call?: ActiveCall }) => {
      if (payload.call?.id !== callRef.current?.id) return;
      toast({ title: 'Call declined', tone: 'info' });
      cleanup();
    };
    const onEnded = (payload: { call?: ActiveCall }) => {
      if (payload.call?.id === callRef.current?.id) cleanup();
    };

    socket.on('call:incoming', onIncoming);
    socket.on('call:accepted', onAccepted);
    socket.on('call:rejected', onRejected);
    socket.on('call:ended', onEnded);
    socket.on('webrtc:offer', onOffer);
    socket.on('webrtc:answer', onAnswer);
    socket.on('webrtc:ice-candidate', onIce);

    const onStartCall = async (ev: Event) => {
      const detail = (ev as CustomEvent).detail as {
        peer?: User;
        groupId?: string;
        groupName?: string;
        conversationId?: string;
        type: 'VOICE' | 'VIDEO';
      };
      if (callRef.current) return;
      try {
        setPhase('CALLING');
        setError(null);
        const created = await new Promise<ActiveCall>((resolve, reject) => {
          socket.emit(
            'call:initiate',
            {
              receiverId: detail.peer?.id,
              groupId: detail.groupId,
              conversationId: detail.conversationId,
              type: detail.type,
            },
            (res: { success: boolean; data?: unknown; error?: string }) => (res.success ? resolve(res.data as unknown as ActiveCall) : reject(new Error(res.error)))
          );
        });
        callRef.current = created;
        peerRef.current = detail.peer ?? null;
        setCall(created);
        setPeer(detail.peer ?? null);
        setGroupName(detail.groupName ?? null);

        const stream = await getMedia(detail.type);
        if (detail.peer?.id) {
          const pc = await createPc(created, detail.peer.id, stream);
          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: detail.type === 'VIDEO',
          });
          await pc.setLocalDescription(offer);
          socket.emit('webrtc:offer', { callId: created.id, targetId: detail.peer.id, sdp: offer });
        } else {
          setPhase('CONNECTED');
        }
      } catch (err) {
        if (callRef.current) {
          socket.emit('call:end', { callId: callRef.current.id }, () => {});
        }
        toast({ title: 'Could not start call', description: err instanceof Error ? err.message : undefined, tone: 'error' });
        cleanup();
      }
    };

    window.addEventListener('relay:start-call', onStartCall);
    return () => {
      socket.off('call:incoming', onIncoming);
      socket.off('call:accepted', onAccepted);
      socket.off('call:rejected', onRejected);
      socket.off('call:ended', onEnded);
      socket.off('webrtc:offer', onOffer);
      socket.off('webrtc:answer', onAnswer);
      socket.off('webrtc:ice-candidate', onIce);
      window.removeEventListener('relay:start-call', onStartCall);
    };
  }, [me, toast]);

  const acceptCall = async () => {
    const c = callRef.current;
    const p = peerRef.current;
    if (!c) return;
    try {
      setPhase('CONNECTING');
      const stream = await getMedia(c.type);
      socket.emit('call:accept', { callId: c.id }, () => {});
      if (p?.id) {
        const pc = await createPc(c, p.id, stream);
        if (pendingOfferRef.current) {
          const offer = pendingOfferRef.current;
          pendingOfferRef.current = null;
          await answerOffer(pc, c, p.id, offer);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to answer call.');
      setPhase('RINGING');
    }
  };

  const rejectCall = () => {
    if (callRef.current) socket.emit('call:reject', { callId: callRef.current.id }, () => {});
    cleanup();
  };

  const endCall = () => {
    if (callRef.current) socket.emit('call:end', { callId: callRef.current.id }, () => {});
    cleanup();
  };

  const toggleMute = () => {
    const next = !muted;
    localStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
  };

  const toggleCamera = () => {
    const next = !cameraOff;
    localStreamRef.current?.getVideoTracks().forEach((t) => (t.enabled = !next));
    setCameraOff(next);
  };

  const switchCamera = async () => {
    if (!call || call.type !== 'VIDEO') return;
    const nextFacing = facing === 'user' ? 'environment' : 'user';
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: nextFacing } });
      const newTrack = newStream.getVideoTracks()[0];
      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && newTrack) await sender.replaceTrack(newTrack);
      localStreamRef.current?.getVideoTracks().forEach((t) => t.stop());
      localStreamRef.current = new MediaStream([
        ...(localStreamRef.current?.getAudioTracks() ?? []),
        newTrack,
      ]);
      if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
      setFacing(nextFacing);
    } catch {
      toast({ title: 'Camera switch unavailable', tone: 'warning' });
    }
  };

  const togglePiP = async () => {
    const v = remoteVideoRef.current;
    if (!v || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await v.requestPictureInPicture();
    } catch {
      // ignore
    }
  };

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      await containerRef.current.requestFullscreen().catch(() => null);
      setFullscreen(true);
    } else {
      await document.exitFullscreen().catch(() => null);
      setFullscreen(false);
    }
  };

  if (!call) return null;

  const isVideo = call.type === 'VIDEO';
  const isIncoming = phase === 'RINGING' && call.receiverId === me?.id;
  const displayName = groupName || peer?.displayName || 'Call';

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[110] bg-[#060911]/95 backdrop-blur-xl text-white flex flex-col items-center justify-between p-6"
    >
      {isVideo && (
        <video
          ref={attachRemote}
          autoPlay
          playsInline
          className="absolute inset-0 w-full h-full object-cover opacity-90"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-black/25 to-black/80 pointer-events-none" />

      {/* Top Info */}
      <div className="relative z-10 text-center mt-2">
        <p className="text-xs uppercase tracking-widest text-blue-300 font-semibold">
          {call.isGroup ? 'Group ' : ''}
          {isVideo ? 'Video Call' : 'Voice Call'}
        </p>
        <h2 className="font-display text-2xl font-bold mt-1">{displayName}</h2>
        <p className="text-sm text-slate-300 mt-0.5 tabular-nums">
          {phase === 'CONNECTED'
            ? formatDuration(seconds)
            : isIncoming
            ? 'Incoming call...'
            : phase === 'CALLING'
            ? 'Ringing...'
            : 'Connecting...'}
        </p>
      </div>

      {/* Center Avatar for Voice Call */}
      {!isVideo && (
        <div className="relative z-10 flex items-center justify-center">
          <span className="absolute w-36 h-36 rounded-full bg-blue-500/20 animate-pulse-ring" />
          <Avatar name={displayName} src={peer?.avatar} size="xl" className="w-28 h-28 text-4xl shadow-2xl" />
        </div>
      )}

      {/* Local PiP preview for video */}
      {isVideo && (
        <div className="absolute right-5 bottom-28 z-20 w-32 sm:w-44 aspect-video rounded-2xl overflow-hidden border border-white/20 bg-slate-900 shadow-2xl">
          <video ref={attachLocal} autoPlay muted playsInline className="w-full h-full object-cover" />
          {cameraOff && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-900/90 text-xs text-slate-300">
              Camera off
            </div>
          )}
        </div>
      )}

      {/* Error or Audio Unblock */}
      <div className="relative z-10 flex flex-col items-center gap-3 w-full">
        {error && <div className="px-4 py-2 rounded-xl bg-rose-500/20 border border-rose-500/40 text-xs text-rose-200">{error}</div>}
        {audioBlocked && (
          <button
            onClick={() => remoteAudioRef.current?.play().then(() => setAudioBlocked(false)).catch(() => null)}
            className="px-4 py-2 rounded-full bg-amber-500 text-black text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Volume2 className="w-4 h-4" /> Tap to enable audio
          </button>
        )}

        {/* Controls */}
        {isIncoming ? (
          <div className="flex items-center gap-8 pb-4">
            <button
              onClick={rejectCall}
              aria-label="Reject call"
              className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 flex items-center justify-center shadow-xl cursor-pointer transition hover:scale-105"
            >
              <PhoneOff className="w-7 h-7" />
            </button>
            <button
              onClick={acceptCall}
              aria-label="Accept call"
              className="w-16 h-16 rounded-full bg-emerald-600 hover:bg-emerald-500 flex items-center justify-center shadow-xl cursor-pointer transition hover:scale-105"
            >
              <Phone className="w-7 h-7" />
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-center gap-3 px-4 py-3 rounded-full bg-white/10 backdrop-blur-md border border-white/15">
            <button
              onClick={toggleMute}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className={`w-12 h-12 rounded-full flex items-center justify-center cursor-pointer transition ${
                muted ? 'bg-white text-slate-900' : 'bg-white/15 hover:bg-white/25'
              }`}
            >
              {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
            {isVideo && (
              <>
                <button
                  onClick={toggleCamera}
                  aria-label="Toggle camera"
                  className={`w-12 h-12 rounded-full flex items-center justify-center cursor-pointer transition ${
                    cameraOff ? 'bg-white text-slate-900' : 'bg-white/15 hover:bg-white/25'
                  }`}
                >
                  {cameraOff ? <CameraOff className="w-5 h-5" /> : <Camera className="w-5 h-5" />}
                </button>
                <button
                  onClick={switchCamera}
                  aria-label="Switch camera"
                  className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
                >
                  <RefreshCw className="w-5 h-5" />
                </button>
                <button
                  onClick={togglePiP}
                  aria-label="Picture in picture"
                  className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
                >
                  <PictureInPicture2 className="w-5 h-5" />
                </button>
                <button
                  onClick={toggleFullscreen}
                  aria-label="Fullscreen"
                  className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
                >
                  {fullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
                </button>
              </>
            )}
            <button
              onClick={endCall}
              aria-label="End call"
              className="w-14 h-12 rounded-full bg-rose-600 hover:bg-rose-500 flex items-center justify-center shadow-lg cursor-pointer"
            >
              <PhoneOff className="w-5 h-5" />
            </button>
          </div>
        )}
      </div>

      <audio ref={attachAudio} autoPlay />
    </div>
  );
}
