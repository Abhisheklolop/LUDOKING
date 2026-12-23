import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlayerInfo } from '../types/game';

interface SocketLike {
  id?: string;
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
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

function serializeSdp(desc: RTCSessionDescription | null): RTCSessionDescriptionInit | null {
  if (!desc) return null;
  return { type: desc.type, sdp: desc.sdp };
}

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
  const audioSendersRef = useRef<Map<string, RTCRtpSender>>(new Map());
  const videoSendersRef = useRef<Map<string, RTCRtpSender>>(new Map());
  const makingOfferRef = useRef<Map<string, boolean>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const silentPeersRef = useRef<Set<string>>(new Set());
  const analyserIntervalRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const isSpeakerMutedRef = useRef(isSpeakerMuted);
  isSpeakerMutedRef.current = isSpeakerMuted;

  const unlockRemoteAudio = useCallback(() => {
    audioElsRef.current.forEach((el) => {
      el.muted = isSpeakerMutedRef.current;
      el.play().catch(() => {});
    });
  }, []);

  const cleanupPeer = useCallback((remoteSocketId: string) => {
    const pc = peersRef.current.get(remoteSocketId);
    if (pc) {
      pc.close();
      peersRef.current.delete(remoteSocketId);
    }
    audioSendersRef.current.delete(remoteSocketId);
    videoSendersRef.current.delete(remoteSocketId);
    makingOfferRef.current.delete(remoteSocketId);
    pendingIceRef.current.delete(remoteSocketId);
    silentPeersRef.current.delete(remoteSocketId);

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

  const attachLocalTracks = useCallback((remoteSocketId: string, pc: RTCPeerConnection) => {
    let needsOffer = false;
    const isSilent = silentPeersRef.current.has(remoteSocketId);
    const targetDir: RTCRtpTransceiverDirection = isSilent ? 'sendonly' : 'sendrecv';

    const bindTrackToPeer = (
      kind: 'audio' | 'video',
      track: MediaStreamTrack,
      stream: MediaStream,
      sendersMap: Map<string, RTCRtpSender>
    ) => {
      const existingSender = sendersMap.get(remoteSocketId);
      if (existingSender) {
        if (existingSender.track !== track) {
          existingSender.replaceTrack(track).catch(() => {});
        }
        const trans = pc.getTransceivers().find((t) => t.sender === existingSender);
        if (trans && trans.direction !== targetDir) {
          trans.direction = targetDir;
          needsOffer = true;
        }
        return;
      }

      // Reuse an existing matching transceiver (essential when answering a recvonly spectator offer!)
      const existingTrans = pc.getTransceivers().find((t) => {
        const tKind = t.receiver?.track?.kind || t.sender?.track?.kind;
        return tKind === kind && !t.sender.track;
      });
      if (existingTrans) {
        existingTrans.sender.replaceTrack(track).catch(() => {});
        if (typeof (existingTrans.sender as any).setStreams === 'function') {
          try {
            (existingTrans.sender as any).setStreams(stream);
          } catch {
            // ignore
          }
        }
        existingTrans.direction = targetDir;
        sendersMap.set(remoteSocketId, existingTrans.sender);
        needsOffer = true;
        return;
      }

      const sender = pc.addTrack(track, stream);
      sendersMap.set(remoteSocketId, sender);
      const addedTrans = pc.getTransceivers().find((t) => t.sender === sender);
      if (addedTrans && isSilent) {
        addedTrans.direction = 'sendonly';
      }
      needsOffer = true;
    };

    const audioTrack = localStreamRef.current?.getAudioTracks()[0] || null;
    if (audioTrack && localStreamRef.current) {
      bindTrackToPeer('audio', audioTrack, localStreamRef.current, audioSendersRef.current);
    }

    const videoTrack = localVideoStreamRef.current?.getVideoTracks()[0] || null;
    if (videoTrack && localVideoStreamRef.current) {
      bindTrackToPeer('video', videoTrack, localVideoStreamRef.current, videoSendersRef.current);
    }

    return needsOffer;
  }, []);

  const sendOfferToPeer = useCallback(
    async (remoteSocketId: string, pc: RTCPeerConnection) => {
      if (!socket || !roomCode) return;
      try {
        makingOfferRef.current.set(remoteSocketId, true);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        const sdp = serializeSdp(pc.localDescription);
        if (sdp) {
          socket.emit('webrtc_offer', {
            targetSocketId: remoteSocketId,
            sdp,
            code: roomCode,
          });
        }
      } catch {
        // ignore transient offer error
      } finally {
        makingOfferRef.current.set(remoteSocketId, false);
      }
    },
    [roomCode, socket]
  );

  const createPeerConnection = useCallback(
    (remoteSocketId: string) => {
      const existing = peersRef.current.get(remoteSocketId);
      if (existing) {
        return existing;
      }

      const pc = new RTCPeerConnection(ICE_SERVERS);
      peersRef.current.set(remoteSocketId, pc);

      pc.onicecandidate = (e) => {
        if (e.candidate && socket && roomCode) {
          const candidateJson =
            typeof e.candidate.toJSON === 'function'
              ? e.candidate.toJSON()
              : {
                  candidate: e.candidate.candidate,
                  sdpMid: e.candidate.sdpMid,
                  sdpMLineIndex: e.candidate.sdpMLineIndex,
                };
          socket.emit('webrtc_ice', {
            targetSocketId: remoteSocketId,
            candidate: candidateJson,
            code: roomCode,
          });
        }
      };

      pc.ontrack = (e) => {
        const track = e.track;
        if (track.kind === 'audio') {
          let audioEl = audioElsRef.current.get(remoteSocketId);
          if (!audioEl) {
            audioEl = document.createElement('audio');
            audioEl.autoplay = true;
            audioEl.setAttribute('playsinline', 'true');
            document.body.appendChild(audioEl);
            audioElsRef.current.set(remoteSocketId, audioEl);
          }
          audioEl.srcObject = new MediaStream([track]);
          audioEl.muted = isSpeakerMutedRef.current;
          audioEl.volume = 1;
          audioEl.play().catch(() => {});
          track.onunmute = () => {
            if (audioEl) {
              audioEl.srcObject = new MediaStream([track]);
              audioEl.muted = isSpeakerMutedRef.current;
              audioEl.play().catch(() => {});
            }
          };
        } else if (track.kind === 'video') {
          const updateRemoteStream = () => {
            setRemoteVideoStreams((prev) => ({
              ...prev,
              [remoteSocketId]: new MediaStream([track]),
            }));
          };
          updateRemoteStream();
          track.onunmute = updateRemoteStream;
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
    [attachLocalTracks, cleanupPeer, roomCode, socket]
  );

  const renegotiateAllPeers = useCallback(async () => {
    if (!socket || !roomCode || !enabledMode) return;
    const remotePeers = players.filter(
      (p) => !p.isBot && p.connected && p.playerId !== myPlayerId && p.socketId
    );
    for (const peer of remotePeers) {
      const remoteSocketId = peer.socketId!;
      const hadPeer = peersRef.current.has(remoteSocketId);
      const pc = createPeerConnection(remoteSocketId);
      const addedNewTrack = attachLocalTracks(remoteSocketId, pc);
      if (!hadPeer || addedNewTrack) {
        await sendOfferToPeer(remoteSocketId, pc);
      }
    }
    for (const silentSocketId of silentPeersRef.current) {
      const pc = peersRef.current.get(silentSocketId);
      if (pc) {
        const addedNewTrack = attachLocalTracks(silentSocketId, pc);
        if (addedNewTrack) {
          await sendOfferToPeer(silentSocketId, pc);
        }
      }
    }
  }, [attachLocalTracks, createPeerConnection, enabledMode, myPlayerId, players, roomCode, sendOfferToPeer, socket]);

  // Sync speaker mute across remote audio elements
  useEffect(() => {
    audioElsRef.current.forEach((el) => {
      el.muted = isSpeakerMuted;
      if (!isSpeakerMuted) {
        el.play().catch(() => {});
      }
    });
  }, [isSpeakerMuted]);

  // Unlock mobile/browser remote <audio> playback on any user interaction while in a room
  useEffect(() => {
    if (!enabledMode) return;
    const onGesture = () => unlockRemoteAudio();
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [enabledMode, unlockRemoteAudio]);

  // WebRTC socket signaling listeners with Polite Peer glare handling + ICE queue
  useEffect(() => {
    if (!socket || !enabledMode) return;

    const flushIceQueue = async (remoteSocketId: string, pc: RTCPeerConnection) => {
      const queued = pendingIceRef.current.get(remoteSocketId);
      if (!queued || queued.length === 0) return;
      pendingIceRef.current.delete(remoteSocketId);
      for (const c of queued) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(c));
        } catch {
          // ignore stale candidate
        }
      }
    };

    const handleOffer = async ({
      fromSocketId,
      sdp,
      isSpectator,
    }: {
      fromSocketId: string;
      sdp: RTCSessionDescriptionInit;
      isSpectator?: boolean;
    }) => {
      if (!fromSocketId || !sdp || !sdp.type) return;
      try {
        if (isSpectator) {
          silentPeersRef.current.add(fromSocketId);
        }
        const pc = createPeerConnection(fromSocketId);
        const isPolite = (socket.id || '') < fromSocketId;
        const offerCollision = makingOfferRef.current.get(fromSocketId) || pc.signalingState !== 'stable';
        if (offerCollision) {
          if (!isPolite) return;
          await pc.setLocalDescription({ type: 'rollback' });
        }
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        await flushIceQueue(fromSocketId, pc);
        // Attach our active audio/video tracks before answering so bidirectional media works
        attachLocalTracks(fromSocketId, pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        const answerSdp = serializeSdp(pc.localDescription);
        if (answerSdp) {
          socket.emit('webrtc_answer', {
            targetSocketId: fromSocketId,
            sdp: answerSdp,
            code: roomCode,
          });
        }
      } catch {
        // ignore transient signaling error
      }
    };

    const handleAnswer = async ({
      fromSocketId,
      sdp,
    }: {
      fromSocketId: string;
      sdp: RTCSessionDescriptionInit;
    }) => {
      if (!fromSocketId || !sdp || !sdp.type) return;
      try {
        const pc = peersRef.current.get(fromSocketId);
        if (pc && pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          await flushIceQueue(fromSocketId, pc);
        }
      } catch {
        // ignore
      }
    };

    const handleIce = async ({
      fromSocketId,
      candidate,
    }: {
      fromSocketId: string;
      candidate: RTCIceCandidateInit;
    }) => {
      if (!fromSocketId || !candidate || !candidate.candidate) return;
      try {
        const pc = peersRef.current.get(fromSocketId);
        if (pc && pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } else {
          const list = pendingIceRef.current.get(fromSocketId) || [];
          list.push(candidate);
          pendingIceRef.current.set(fromSocketId, list);
        }
      } catch {
        // ignore
      }
    };

    const handleAdminMediaStop = ({ spectatorSocketId }: { spectatorSocketId?: string }) => {
      if (spectatorSocketId && silentPeersRef.current.has(spectatorSocketId)) {
        cleanupPeer(spectatorSocketId);
      }
    };

    socket.on('webrtc_offer', handleOffer);
    socket.on('webrtc_answer', handleAnswer);
    socket.on('webrtc_ice', handleIce);
    socket.on('admin_media_stop', handleAdminMediaStop);

    return () => {
      socket.off('webrtc_offer', handleOffer);
      socket.off('webrtc_answer', handleAnswer);
      socket.off('webrtc_ice', handleIce);
      socket.off('admin_media_stop', handleAdminMediaStop);
    };
  }, [attachLocalTracks, cleanupPeer, createPeerConnection, enabledMode, roomCode, socket]);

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
    audioSendersRef.current.forEach((sender) => {
      sender.replaceTrack(null).catch(() => {});
    });
    setIsMicOn(false);
    setIsSpeaking(false);
    if (socket && roomCode) {
      socket.emit('mic_state', { code: roomCode, isMicOn: false, isSpeaking: false });
    }
  }, [roomCode, socket]);

  const startMic = useCallback(async () => {
    setMicError(null);
    unlockRemoteAudio();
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

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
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
          const nowSpeaking = avg > 14;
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
  }, [renegotiateAllPeers, roomCode, socket, unlockRemoteAudio]);

  const stopCamera = useCallback(() => {
    try {
      if (localVideoStreamRef.current) {
        localVideoStreamRef.current.getTracks().forEach((t) => t.stop());
        localVideoStreamRef.current = null;
      }
      videoSendersRef.current.forEach((sender) => {
        sender.replaceTrack(null).catch(() => {});
      });
      setLocalVideoStream(null);
      setIsCameraOn(false);
      if (socket && roomCode && videoRoomEnabled) {
        socket.emit('camera_state', { code: roomCode, isCameraOn: false });
      }
    } catch {
      setIsCameraOn(false);
    }
  }, [roomCode, socket, videoRoomEnabled]);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    unlockRemoteAudio();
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
      if (localVideoStreamRef.current) {
        localVideoStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      localVideoStreamRef.current = stream;
      setLocalVideoStream(stream);
      setIsCameraOn(true);

      if (socket && roomCode) {
        socket.emit('camera_state', { code: roomCode, isCameraOn: true });
      }

      await renegotiateAllPeers();
    } catch {
      setCameraError('Camera permission denied or no camera detected.');
      setIsCameraOn(false);
    }
  }, [renegotiateAllPeers, roomCode, socket, unlockRemoteAudio, videoRoomEnabled]);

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

  const stopAllMediaRef = useRef(stopAllMedia);
  stopAllMediaRef.current = stopAllMedia;

  // Clean up stale peers whose socketId left/changed, and connect newly joined peers while mic or camera is live
  useEffect(() => {
    const activeSocketIds = new Set(
      players
        .filter((p) => !p.isBot && p.connected && p.playerId !== myPlayerId && p.socketId)
        .map((p) => p.socketId!)
    );

    Array.from(peersRef.current.keys()).forEach((existingId) => {
      if (!activeSocketIds.has(existingId) && !silentPeersRef.current.has(existingId)) {
        cleanupPeer(existingId);
      }
    });

    if ((!isMicOn && !isCameraOn) || !socket || !roomCode || !enabledMode) return;
    activeSocketIds.forEach(async (remoteSocketId) => {
      if (!peersRef.current.has(remoteSocketId)) {
        const pc = createPeerConnection(remoteSocketId);
        attachLocalTracks(remoteSocketId, pc);
        await sendOfferToPeer(remoteSocketId, pc);
      }
    });
  }, [
    attachLocalTracks,
    cleanupPeer,
    createPeerConnection,
    enabledMode,
    isCameraOn,
    isMicOn,
    myPlayerId,
    players,
    roomCode,
    sendOfferToPeer,
    socket,
  ]);

  // Stop media ONLY when leaving a room (roomCode becomes null) or on true unmount
  const prevRoomCodeRef = useRef<string | null>(roomCode);
  useEffect(() => {
    if (prevRoomCodeRef.current && !roomCode) {
      stopAllMediaRef.current();
    }
    prevRoomCodeRef.current = roomCode;
  }, [roomCode]);

  useEffect(() => {
    return () => {
      stopAllMediaRef.current();
    };
  }, []);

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
