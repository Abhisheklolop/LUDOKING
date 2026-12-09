import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Copy,
  Check,
  MessageSquare,
  Mic,
  MicOff,
  Settings,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  COLOR_META,
  TURN_DURATION_MS,
  getMovableTokenIds,
  getTokenGridPos,
} from '../../shared/ludoCore.js';
import {
  GIFT_OPTIONS,
  QUICK_CHATS,
  type ChatMessage,
  type GiftEvent,
  type PlayerColor,
  type RoomState,
  type StepAnimationState,
} from '../types/game';
import { soundEngine } from '../utils/soundEngine';
import type { PlayerProfile } from '../utils/retentionStore';
import { LudoBoard } from './LudoBoard';
import { PlayerPod } from './PlayerPod';
import { ChatDrawer } from './ChatDrawer';
import { PodiumModal } from './RetentionModals';

interface GameArenaProps {
  room: RoomState;
  myPlayerId: string;
  profile: PlayerProfile;
  isRolling: boolean;
  stepAnim: StepAnimationState | null;
  activeGifts: Record<PlayerColor, GiftEvent | null>;
  speechBubbles: Record<PlayerColor, string | null>;
  bannerToast: string | null;
  captureFlashCell: { row: number; col: number; key: number } | null;
  onRollDice: () => void;
  onSelectToken: (tokenIndex: number) => void;
  onSendChat: (text: string, quickChat?: boolean) => void;
  onSendGift: (toColor: PlayerColor, emoji: string, label: string) => void;
  onRematch: () => void;
  onExit: () => void;
  isMicOn: boolean;
  isCameraOn?: boolean;
  isSpeakerMuted: boolean;
  onToggleMic: () => void;
  onToggleCamera?: () => void;
  onToggleSpeaker: () => void;
  micError: string | null;
  cameraError?: string | null;
  localVideoStream?: MediaStream | null;
  remoteVideoStreams?: Record<string, MediaStream>;
  voiceSupported: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onOpenSettings: () => void;
}

export const GameArena: React.FC<GameArenaProps> = ({
  room,
  myPlayerId,
  profile,
  isRolling,
  stepAnim,
  activeGifts,
  speechBubbles,
  bannerToast,
  captureFlashCell,
  onRollDice,
  onSelectToken,
  onSendChat,
  onSendGift,
  onRematch,
  onExit,
  isMicOn,
  isCameraOn = false,
  isSpeakerMuted,
  onToggleMic,
  onToggleCamera,
  onToggleSpeaker,
  micError,
  cameraError,
  localVideoStream,
  remoteVideoStreams = {},
  voiceSupported,
  soundEnabled,
  onToggleSound,
  onOpenSettings,
}) => {
  const [chatOpen, setChatOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [giftTargetColor, setGiftTargetColor] = useState<PlayerColor | null>(null);
  const [quickChatOpen, setQuickChatOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const prevMsgCountRef = useRef(room.chatHistory.length);
  const lastTickSecRef = useRef<number | null>(null);

  // Sync clock offset between server & client for accurate 15s countdown
  const clockOffsetRef = useRef(0);
  useEffect(() => {
    if (room.serverNow) {
      clockOffsetRef.current = room.serverNow - Date.now();
    }
  }, [room.serverNow]);

  // 100ms ticker for crisp 15s ring animation
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now() + clockOffsetRef.current);
    }, 100);
    return () => window.clearInterval(id);
  }, []);

  // Unread chat badge counter
  useEffect(() => {
    if (room.chatHistory.length > prevMsgCountRef.current) {
      if (!chatOpen) {
        setUnreadCount((c) => c + (room.chatHistory.length - prevMsgCountRef.current));
      }
    }
    prevMsgCountRef.current = room.chatHistory.length;
  }, [chatOpen, room.chatHistory.length]);

  const timeRemainingMs = useMemo(() => {
    if (!room.turnDeadline || room.status !== 'playing') return TURN_DURATION_MS;
    return Math.max(0, room.turnDeadline - nowMs);
  }, [nowMs, room.status, room.turnDeadline]);

  const timeRemainingSec = timeRemainingMs / 1000;
  const timerPct = timeRemainingMs / TURN_DURATION_MS;

  // Tick warning sound on last 3 seconds
  useEffect(() => {
    if (room.status !== 'playing' || room.phase === 'ANIMATING') {
      lastTickSecRef.current = null;
      return;
    }
    const secCeil = Math.ceil(timeRemainingSec);
    if (secCeil >= 1 && secCeil <= 3 && lastTickSecRef.current !== secCeil) {
      lastTickSecRef.current = secCeil;
      soundEngine.playTimerTick();
    } else if (secCeil > 3) {
      lastTickSecRef.current = null;
    }
  }, [room.phase, room.status, timeRemainingSec]);

  const playerByColor = useMemo(() => {
    const map: Partial<Record<PlayerColor, (typeof room.players)[number]>> = {};
    for (const p of room.players) {
      map[p.color] = p;
    }
    return map;
  }, [room.players]);

  const myPlayer = useMemo(
    () => room.players.find((p) => p.playerId === myPlayerId),
    [myPlayerId, room.players]
  );

  // In passplay, any human seat on turn can act; in computer/online, only local human's color can act
  const activePlayer = playerByColor[room.turnColor];
  const isMyTurnToAct = useMemo(() => {
    if (room.status !== 'playing' || room.phase === 'ANIMATING') return false;
    if (room.mode === 'passplay') return Boolean(activePlayer && !activePlayer.isBot);
    if (room.mode === 'computer') return Boolean(activePlayer && !activePlayer.isBot);
    return Boolean(myPlayer && myPlayer.color === room.turnColor);
  }, [activePlayer, myPlayer, room.mode, room.phase, room.status, room.turnColor]);

  const movableTokenIds = useMemo(() => {
    if (!isMyTurnToAct || room.phase !== 'MOVE' || !room.diceValue) return [];
    return getMovableTokenIds(room.tokens[room.turnColor], room.diceValue);
  }, [isMyTurnToAct, room.diceValue, room.phase, room.tokens, room.turnColor]);

  const rankForColor = (color: PlayerColor) => {
    const idx = room.rankings.indexOf(color);
    return idx === -1 ? null : idx + 1;
  };

  const copyRoomCode = () => {
    navigator.clipboard?.writeText(room.code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1600);
  };

  const renderPod = (color: PlayerColor, side: 'left' | 'right') => {
    const p = playerByColor[color];
    const isTurn = room.status === 'playing' && room.turnColor === color;
    const isLocalHuman =
      Boolean(p) &&
      ((room.mode === 'passplay' && !p!.isBot) ||
        (room.mode === 'computer' && !p!.isBot) ||
        p!.playerId === myPlayerId);
    const isSelf = Boolean(p && p.playerId === myPlayerId);
    const cameraActive =
      room.roomType === 'video' && Boolean(p) && (isSelf ? isCameraOn : Boolean(p!.isCameraOn));
    const videoStream =
      cameraActive && p
        ? isSelf
          ? localVideoStream || null
          : p.socketId
            ? remoteVideoStreams[p.socketId] || null
            : null
        : null;

    return (
      <PlayerPod
        player={p}
        color={color}
        side={side}
        isTurn={isTurn}
        timeRemainingSec={isTurn ? timeRemainingSec : 15}
        timerPct={isTurn ? timerPct : 1}
        diceValue={isTurn ? room.diceValue : null}
        isRolling={isTurn && isRolling}
        canRoll={isTurn && isMyTurnToAct && room.phase === 'ROLL' && !isRolling}
        onRoll={onRollDice}
        onOpenGiftMenu={(c) => setGiftTargetColor(c)}
        onOpenQuickChat={() => setQuickChatOpen((v) => !v)}
        isLocalHuman={isLocalHuman}
        latestBubble={speechBubbles[color]}
        activeGift={activeGifts[color]}
        rankBadge={rankForColor(color)}
        videoStream={videoStream}
        cameraActive={cameraActive}
        isSelf={isSelf}
      />
    );
  };

  return (
    <div className="h-[100dvh] max-h-[100dvh] w-full ludo-royal-bg ludo-royal-pattern flex flex-col items-center justify-between py-1.5 sm:py-2.5 px-1.5 sm:px-4 overflow-hidden touch-manipulation">
      {/* Top HUD Bar */}
      <header className="w-full max-w-[520px] flex items-center justify-between gap-2 z-20">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onExit}
            title="Back to Lobby"
            className="w-9 h-9 rounded-xl ludo-pod-frame flex items-center justify-center text-white hover:brightness-110"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          {(room.mode === 'friends' || room.mode === 'online') && (
            <button
              type="button"
              onClick={copyRoomCode}
              className="px-2.5 py-1.5 rounded-xl ludo-pod-frame text-xs font-extrabold flex items-center gap-1.5 text-amber-300"
            >
              <span>Room: {room.code}</span>
              {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>

        {/* Voice Mic + Speaker + Sound + Friends Chat */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onToggleSound}
            title={soundEnabled ? 'Mute Game SFX' : 'Enable Game SFX'}
            className="w-9 h-9 rounded-xl ludo-pod-frame flex items-center justify-center text-amber-300 hover:brightness-110"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
          </button>

          <button
            type="button"
            disabled={!voiceSupported}
            onClick={onToggleMic}
            title={voiceSupported ? (isMicOn ? 'Mute Mic' : 'Turn Mic ON to talk with friends') : 'Voice Mic available in Online / Friends rooms'}
            className={`px-2.5 h-9 rounded-xl border-2 font-extrabold text-xs flex items-center gap-1.5 transition shadow ${
              !voiceSupported
                ? 'bg-blue-950/60 border-blue-400/20 text-blue-200/40 cursor-not-allowed'
                : isMicOn
                  ? 'bg-emerald-500 border-emerald-200 text-slate-950 shadow-[0_0_14px_rgba(16,185,129,0.65)]'
                  : 'ludo-pod-frame text-white hover:brightness-110'
            }`}
          >
            {isMicOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            <span className="hidden sm:inline">{isMicOn ? 'Mic Live' : 'Mic'}</span>
          </button>

          {voiceSupported && (
            <button
              type="button"
              onClick={onToggleSpeaker}
              title={isSpeakerMuted ? 'Unmute Friends Audio' : 'Mute Friends Audio'}
              className={`w-9 h-9 rounded-xl border-2 flex items-center justify-center ${
                isSpeakerMuted
                  ? 'bg-red-500/80 border-red-300 text-white'
                  : 'ludo-pod-frame text-emerald-300'
              }`}
            >
              {isSpeakerMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          )}

          {room.roomType === 'video' && onToggleCamera && (
            <button
              type="button"
              onClick={onToggleCamera}
              title={isCameraOn ? 'Turn Camera OFF' : 'Turn Camera ON'}
              className={`px-2.5 h-9 rounded-xl border-2 font-extrabold text-xs flex items-center gap-1 transition shadow ${
                isCameraOn
                  ? 'bg-sky-400 border-sky-200 text-slate-950 shadow-[0_0_12px_rgba(56,189,248,0.65)]'
                  : 'ludo-pod-frame text-white hover:brightness-110'
              }`}
            >
              {isCameraOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
              <span className="hidden sm:inline">{isCameraOn ? 'Cam ON' : 'Cam'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSettings}
            title="Game & Camera Settings"
            className="w-9 h-9 rounded-xl ludo-pod-frame flex items-center justify-center text-amber-300 hover:brightness-110"
          >
            <Settings className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setChatOpen(true);
              setUnreadCount(0);
            }}
            className="relative px-3 h-9 rounded-xl ludo-pod-frame flex items-center gap-1.5 text-xs font-extrabold text-amber-300 hover:brightness-110"
          >
            <MessageSquare className="w-4 h-4" />
            <span>Chat</span>
            {unreadCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-extrabold flex items-center justify-center border border-white">
                {unreadCount}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Main Arena Column (fitted to 100dvh so complete match is visible on phone screens) */}
      <main className="relative w-full max-w-[490px] flex-1 min-h-0 flex flex-col items-center justify-center gap-1.5 sm:gap-2.5 my-0.5 sm:my-1">
        {/* Toast Banner (Captures, Home, Timeouts, Triple 6, Mic/Cam warnings) */}
        {(bannerToast || cameraError || micError) && (
          <div className="absolute top-12 z-40 px-4 py-1.5 rounded-full bg-slate-950/90 border-2 border-amber-300 text-amber-300 font-extrabold text-xs sm:text-sm shadow-2xl animate-bounce pointer-events-none">
            {bannerToast || cameraError || micError}
          </div>
        )}

        {/* Top Player Pods: Red (Top-Left) & Green (Top-Right) */}
        <div className="w-full flex items-center justify-between gap-2 px-0.5">
          {renderPod('red', 'left')}
          {renderPod('green', 'right')}
        </div>

        {/* Center 15x15 Ludo Board */}
        <LudoBoard
          activeColors={room.activeColors}
          tokens={room.tokens}
          turnColor={room.turnColor}
          movableTokenIds={movableTokenIds}
          canSelectToken={isMyTurnToAct && room.phase === 'MOVE'}
          onSelectToken={onSelectToken}
          stepAnim={stepAnim}
          captureFlashCell={captureFlashCell}
          themeId={profile.boardTheme}
        />

        {/* Bottom Player Pods: Blue (Bottom-Left) & Yellow (Bottom-Right) */}
        <div className="w-full flex items-center justify-between gap-2 px-0.5">
          {renderPod('blue', 'left')}
          {renderPod('yellow', 'right')}
        </div>

        {/* Turn Hint Footer */}
        <div className="text-center text-xs font-bold text-blue-100/90 mt-0.5">
          {room.status === 'playing' && (
            <>
              <span style={{ color: COLOR_META[room.turnColor].lightHex }}>
                {activePlayer?.name || room.turnColor}&apos;s Turn
              </span>
              {' • '}
              {room.phase === 'ROLL'
                ? isMyTurnToAct
                  ? 'Tap your glowing dice to roll!'
                  : 'Rolling dice...'
                : room.phase === 'MOVE'
                  ? isMyTurnToAct
                    ? 'Tap a glowing cork to step!'
                    : 'Choosing a cork...'
                  : 'Stepping box-by-box...'}
            </>
          )}
        </div>
      </main>

      {/* Quick Chat Popup Tray */}
      {quickChatOpen && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-40 w-[92%] max-w-sm rounded-2xl ludo-pod-frame p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-extrabold text-amber-300">Quick Chat Bubble</span>
            <button type="button" onClick={() => setQuickChatOpen(false)} className="text-blue-200 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_CHATS.map((qc) => (
              <button
                key={qc}
                type="button"
                onClick={() => {
                  onSendChat(qc, true);
                  setQuickChatOpen(false);
                }}
                className="px-2.5 py-1.5 rounded-xl bg-blue-950 hover:bg-amber-400 hover:text-slate-950 text-xs font-bold border border-blue-400/30 transition"
              >
                {qc}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Gift & Popping Emoji Selector Modal */}
      {giftTargetColor && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-xs rounded-3xl ludo-pod-frame p-4 relative">
            <button
              type="button"
              onClick={() => setGiftTargetColor(null)}
              className="absolute top-3 right-3 w-7 h-7 rounded-full bg-blue-950 text-blue-200 hover:text-white flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
            <h4 className="font-display text-lg font-extrabold text-amber-300 mb-1">
              Send Gift Reaction
            </h4>
            <p className="text-[11px] text-blue-100/80 mb-3">
              Pop an animated emoji on{' '}
              <span className="font-extrabold text-white">
                {playerByColor[giftTargetColor]?.name || giftTargetColor}
              </span>
            </p>
            <div className="grid grid-cols-5 gap-2">
              {GIFT_OPTIONS.map((g) => (
                <button
                  key={g.emoji}
                  type="button"
                  onClick={() => {
                    onSendGift(giftTargetColor, g.emoji, g.label);
                    setGiftTargetColor(null);
                  }}
                  className="p-2 rounded-xl bg-blue-950/80 hover:bg-amber-400/25 border border-blue-400/30 hover:border-amber-300 flex flex-col items-center gap-0.5 transition hover:scale-110"
                >
                  <span className="text-2xl">{g.emoji}</span>
                  <span className="text-[9px] font-bold text-blue-100 truncate w-full text-center">
                    {g.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Friends Chat & Voice Drawer */}
      <ChatDrawer
        isOpen={chatOpen}
        onClose={() => setChatOpen(false)}
        messages={room.chatHistory}
        onSendMessage={onSendChat}
        isMicOn={isMicOn}
        isSpeakerMuted={isSpeakerMuted}
        onToggleMic={onToggleMic}
        onToggleSpeaker={onToggleSpeaker}
        micError={micError}
        voiceSupported={voiceSupported}
      />

      {/* Match Podium / Rematch Modal */}
      {room.status === 'finished' && (
        <PodiumModal
          rankings={room.rankings}
          players={room.players}
          onRematch={onRematch}
          onExit={onExit}
        />
      )}
    </div>
  );
};
