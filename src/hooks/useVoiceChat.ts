import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlayerInfo } from '../types/game';

interface SocketLike {
  on: (event: string, fn: (...args: any[]) => void) => unknown;
  off: (event: string, fn: (...args: any[]) => void) => unknown;
  emit: (event: string, payload?: any, ack?: (res: any) => void) => unknown;
}

interface UseVoiceChatArgs {
  socket: SocketLike | null;
  roomCode: string | null;
  players: PlayerInfo[];
  myPlayerId: string;
  enabledMode: boolean;
  videoRoomEnabled: boolean;
}

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export function useVoiceChat({
  socket,
  roomCode,
  players,
  myPlayerId,
  enabledMode,
  videoRoomEnabled,
}: UseVoiceChatArgs) {
  const [isMicOn, setIsMicOn] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [localVideoStream, setLocalVideoStream] = useState<MediaStream | null>(null);
  const [remoteVideoStreams, setRemoteVideoStreams] = useState<Record<string, MediaStream>>({});

  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const analyserIntervalRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const cleanupPeer = useCallback((remoteSocketId: string) => {
    const pc = peersRef.current.get(remoteSocketId);
    if (pc) {
      pc.close();
      peersRef.current.delete(remoteSocketId);
    }
    const audioEl = audioElsRef.current.get(remoteSocketId);
    if (audioEl) {
      audioEl.srcObject = null;
      audioEl.remove();
      audioElsRef.current.delete(remoteSocketId);
    }
    setRemoteVideoStreams((prev) => {
      if (!prev[remoteSocketId]) return prev;
      const next = { ...prev };
      delete next[remoteSocketId];
      return next;
    });
  }, []);

  const attachLocalTracks = useCallback((pc: RTCPeerConnection) => {
    const senders = pc.getSenders();
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        if (!senders.some((s) => s.track === track)) {
          pc.addTrack(track, localStreamRef.current!);
        }
      });
    }
    if (localVideoStreamRef.current) {
      localVideoStreamRef.current.getTracks().forEach((track) => {
        if (!senders.some((s) => s.track === track)) {
          pc.addTrack(track, localVideoStreamRef.current!);
        }
      });
    }
  }, []);

  const createPeerConnection = useCallback(
    (remoteSocketId: string) => {
      if (peersRef.current.has(remoteSocketId)) {
        const existing = peersRef.current.get(remoteSocketId)!;
        attachLocalTracks(existing);
        return existing;
      }

      const pc = new RTCPeerConnection(ICE_SERVERS);
      peersRef.current.set(remoteSocketId, pc);
      attachLocalTracks(pc);

      pc.onicecandidate = (e) => {
        if (e.candidate && socket && roomCode) {
          socket.emit('webrtc_ice', {
            targetSocketId: remoteSocketId,
            candidate: e.candidate,
            code: roomCode,
          });
        }
      };

      pc.ontrack = (e) => {
        const track = e.track;
        const stream = e.streams?.[0] || new MediaStream([track]);
        if (track.kind === 'audio') {
          let audioEl = audioElsRef.current.get(remoteSocketId);
          if (!audioEl) {
            audioEl = document.createElement('audio');
            audioEl.autoplay = true;
            audioEl.setAttribute('playsinline', 'true');
            document.body.appendChild(audioEl);
            audioElsRef.current.set(remoteSocketId, audioEl);
          }
          audioEl.srcObject = stream;
          audioEl.muted = isSpeakerMuted;
          audioEl.play().catch(() => {});
        } else if (track.kind === 'video') {
          setRemoteVideoStreams((prev) => ({
            ...prev,
            [remoteSocketId]: new MediaStream([track]),
          }));
          track.onended = () => {
            setRemoteVideoStreams((prev) => {
              const next = { ...prev };
              delete next[remoteSocketId];
              return next;
            });
          };
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          cleanupPeer(remoteSocketId);
        }
      };

      return pc;
    },
    [attachLocalTracks, cleanupPeer, isSpeakerMuted, roomCode, socket]
  );

  const renegotiateAllPeers = useCallback(async () => {
    if (!socket || !roomCode || !enabledMode) return;
    const remotePeers = players.filter(
      (p) => !p.isBot && p.connected && p.playerId !== myPlayerId && p.socketId
    );
    for (const peer of remotePeers) {
      const remoteSocketId = peer.socketId!;
      try {
        const pc = createPeerConnection(remoteSocketId);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('webrtc_offer', {
          targetSocketId: remoteSocketId,
          sdp: pc.localDescription,
          code: roomCode,
        });
      } catch {
        // ignore transient offer error
      }
    }
  }, [createPeerConnection, enabledMode, myPlayerId, players, roomCode, socket]);

  // Sync speaker mute across remote audio elements
  useEffect(() => {
    audioElsRef.current.forEach((el) => {
      el.muted = isSpeakerMuted;
    });
  }, [isSpeakerMuted]);

  // WebRTC socket signaling listeners
  useEffect(() => {
    if (!socket || !enabledMode) return;

    const handleOffer = async ({ fromSocketId, sdp }: { fromSocketId: string; sdp: RTCSessionDescriptionInit }) => {
      try {
        const pc = createPeerConnection(fromSocketId);
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('webrtc_answer', {
          targetSocketId: fromSocketId,
          sdp: pc.localDescription,
          code: roomCode,
        });
      } catch {
        // ignore transient signaling error
      }
    };

    const handleAnswer = async ({ fromSocketId, sdp }: { fromSocketId: string; sdp: RTCSessionDescriptionInit }) => {
      try {
        const pc = peersRef.current.get(fromSocketId);
        if (pc) {
          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        }
      } catch {
        // ignore
      }
    };

    const handleIce = async ({ fromSocketId, candidate }: { fromSocketId: string; candidate: RTCIceCandidateInit }) => {
      try {
        const pc = peersRef.current.get(fromSocketId);
        if (pc && candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        }
      } catch {
        // ignore
      }
    };

    socket.on('webrtc_offer', handleOffer);
    socket.on('webrtc_answer', handleAnswer);
    socket.on('webrtc_ice', handleIce);

    return () => {
      socket.off('webrtc_offer', handleOffer);
      socket.off('webrtc_answer', handleAnswer);
      socket.off('webrtc_ice', handleIce);
    };
  }, [createPeerConnection, enabledMode, roomCode, socket]);

  const stopMic = useCallback(() => {
    if (analyserIntervalRef.current) {
      window.clearInterval(analyserIntervalRef.current);
      analyserIntervalRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setIsMicOn(false);
    setIsSpeaking(false);
    if (socket && roomCode) {
      socket.emit('mic_state', { code: roomCode, isMicOn: false, isSpeaking: false });
    }
  }, [roomCode, socket]);

  const startMic = useCallback(async () => {
    setMicError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMicError('Microphone requires HTTPS or localhost in your browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      localStreamRef.current = stream;
      setIsMicOn(true);

      if (socket && roomCode) {
        socket.emit('mic_state', { code: roomCode, isMicOn: true, isSpeaking: false });
      }

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        let prevSpeaking = false;

        analyserIntervalRef.current = window.setInterval(() => {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i += 1) sum += data[i];
          const avg = sum / data.length;
          const nowSpeaking = avg > 18;
          if (nowSpeaking !== prevSpeaking) {
            prevSpeaking = nowSpeaking;
            setIsSpeaking(nowSpeaking);
            if (socket && roomCode) {
              socket.emit('mic_state', { code: roomCode, isMicOn: true, isSpeaking: nowSpeaking });
            }
          }
        }, 160);
      }

      await renegotiateAllPeers();
    } catch {
      setMicError('Mic permission denied. Allow microphone access in browser settings.');
      setIsMicOn(false);
    }
  }, [renegotiateAllPeers, roomCode, socket]);

  const stopCamera = useCallback(() => {
    if (localVideoStreamRef.current) {
      localVideoStreamRef.current.getTracks().forEach((t) => t.stop());
      localVideoStreamRef.current = null;
    }
    peersRef.current.forEach((pc) => {
      pc.getSenders().forEach((sender) => {
        if (sender.track && sender.track.kind === 'video') {
          sender.replaceTrack(null).catch(() => {});
        }
      });
    });
    setLocalVideoStream(null);
    setIsCameraOn(false);
    if (socket && roomCode && videoRoomEnabled) {
      socket.emit('camera_state', { code: roomCode, isCameraOn: false });
    }
  }, [roomCode, socket, videoRoomEnabled]);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    if (!videoRoomEnabled) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera requires HTTPS or localhost in your browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 320 },
          height: { ideal: 240 },
          frameRate: { ideal: 15, max: 20 },
          facingMode: 'user',
        },
      });
      localVideoStreamRef.current = stream;
      setLocalVideoStream(stream);
      setIsCameraOn(true);

      // Replace existing video sender track if already negotiated, otherwise renegotiate
      const newTrack = stream.getVideoTracks()[0];
      let needsNegotiation = peersRef.current.size === 0;
      peersRef.current.forEach((pc) => {
        const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video' || (!s.track && pc.getTransceivers().some((t) => t.sender === s && t.receiver.track?.kind === 'video')));
        if (videoSender && newTrack) {
          videoSender.replaceTrack(newTrack).catch(() => {});
        } else {
          needsNegotiation = true;
        }
      });

      if (socket && roomCode) {
        socket.emit('camera_state', { code: roomCode, isCameraOn: true });
      }
      if (needsNegotiation || peersRef.current.size > 0) {
        await renegotiateAllPeers();
      }
    } catch {
      setCameraError('Camera permission denied or no camera detected.');
      setIsCameraOn(false);
    }
  }, [renegotiateAllPeers, roomCode, socket, videoRoomEnabled]);

  const toggleMic = useCallback(() => {
    if (isMicOn) stopMic();
    else startMic();
  }, [isMicOn, startMic, stopMic]);

  const toggleCamera = useCallback(() => {
    if (isCameraOn) stopCamera();
    else startCamera();
  }, [isCameraOn, startCamera, stopCamera]);

  const stopAllMedia = useCallback(() => {
    stopMic();
    stopCamera();
    Array.from(peersRef.current.keys()).forEach((id) => cleanupPeer(id));
  }, [cleanupPeer, stopCamera, stopMic]);

  // Connect newly joined remote peers whenever mic or camera is live
  useEffect(() => {
    if ((!isMicOn && !isCameraOn) || !socket || !roomCode || !enabledMode) return;
    const remotePeers = players.filter(
      (p) => !p.isBot && p.connected && p.playerId !== myPlayerId && p.socketId
    );
    remotePeers.forEach(async (peer) => {
      const remoteSocketId = peer.socketId!;
      if (peersRef.current.has(remoteSocketId)) return;
      try {
        const pc = createPeerConnection(remoteSocketId);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('webrtc_offer', {
          targetSocketId: remoteSocketId,
          sdp: pc.localDescription,
          code: roomCode,
        });
      } catch {
        // ignore transient offer failure
      }
    });
  }, [createPeerConnection, enabledMode, isCameraOn, isMicOn, myPlayerId, players, roomCode, socket]);

  useEffect(() => {
    return () => {
      stopAllMedia();
    };
  }, [stopAllMedia]);

  return {
    isMicOn,
    isCameraOn,
    isSpeaking,
    isSpeakerMuted,
    setIsSpeakerMuted,
    micError,
    cameraError,
    localVideoStream,
    remoteVideoStreams,
    toggleMic,
    toggleCamera,
    startCamera,
    stopCamera,
    stopMic: stopAllMedia,
  };
}
