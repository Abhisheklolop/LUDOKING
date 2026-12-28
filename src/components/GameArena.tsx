import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Copy,
  Check,
  Gift,
  MessageCircle,
  MessageSquare,
  Mic,
  MicOff,
  Moon,
  Music,
  Settings,
  Sun,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  COLOR_META,
  TURN_DURATION_MS,
  getBoardMetrics,
  getMovableTokenIds,
} from '../../shared/ludoCore.js';
import { canSnakePlayerMove } from '../../shared/snakesLaddersCore.js';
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
import type { PlayerProfile, ThemeCatalogItem } from '../utils/retentionStore';
import { getArenaThemeVisuals } from '../utils/themeStyles';
import { LudoBoard } from './LudoBoard';
import { SnakesBoard } from './SnakesBoard';
import { PlayerPod } from './PlayerPod';
import { ChatDrawer } from './ChatDrawer';
import { PodiumModal } from './RetentionModals';
import { AvatarDisplay } from './AvatarDisplay';

const EMPTY_TOKEN_IDS: number[] = [];

interface GameArenaProps {
  room: RoomState;
  myPlayerId: string;
  profile: PlayerProfile;
  isRolling: boolean;
  stepAnim: StepAnimationState | null;
  activeGifts: Partial<Record<PlayerColor, GiftEvent | null>>;
  speechBubbles: Partial<Record<PlayerColor, string | null>>;
  bannerToast: string | null;
  captureFlashCell: { row: number; col: number; key: number } | null;
  onRollDice: () => void;
  onSelectToken: (tokenIndex: number) => void;
  onSendChat: (text: string, quickChat?: boolean) => void;
  onSendGift: (toColor: PlayerColor, emoji: string, label: string) => void;
  onRematch: () => void;
  onExit: (mode?: 'minimize' | 'leave') => void;
  externalLeaveSignal?: number;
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
  musicEnabled?: boolean;
  onToggleMusic?: () => void;
  nightMode?: boolean;
  onToggleNightMode?: () => void;
  themeCatalog?: ThemeCatalogItem[];
  onOpenSettings: () => void;
  onReportPlayer?: (targetPlayerId: string, targetName: string, reason: string) => void;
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
  externalLeaveSignal = 0,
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
  musicEnabled = true,
  onToggleMusic,
  nightMode = false,
  onToggleNightMode,
  themeCatalog,
  onOpenSettings,
  onReportPlayer,
}) => {
  const [chatOpen, setChatOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [giftPanelOpen, setGiftPanelOpen] = useState(false);
  const [giftTargetColor, setGiftTargetColor] = useState<PlayerColor | null>(null);
  const [quickChatOpen, setQuickChatOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const prevMsgCountRef = useRef(room.chatHistory.length);

  useEffect(() => {
    if (externalLeaveSignal > 0 && room.status === 'playing') {
      setLeaveConfirmOpen(true);
    }
  }, [externalLeaveSignal, room.status]);

  // Sync clock offset between server & client for accurate 15s countdown without re-rendering GameArena every 100ms
  const clockOffsetMs = useMemo(
    () => (room.serverNow ? room.serverNow - Date.now() : 0),
    [room.serverNow]
  );

  // Unread chat badge counter
  useEffect(() => {
    if (room.chatHistory.length > prevMsgCountRef.current) {
      if (!chatOpen) {
        setUnreadCount((c) => c + (room.chatHistory.length - prevMsgCountRef.current));
      }
    }
    prevMsgCountRef.current = room.chatHistory.length;
  }, [chatOpen, room.chatHistory.length]);

  const effectiveTurnMs = room.turnDurationMs || TURN_DURATION_MS;

  // Schedule tick warning sound on last 3 seconds without per-100ms state updates
  useEffect(() => {
    if (room.status !== 'playing' || room.phase === 'ANIMATING' || !room.turnDeadline) {
      return;
    }
    const remMs = room.turnDeadline - (Date.now() + clockOffsetMs);
    const timers: number[] = [];
    for (const sec of [3, 2, 1]) {
      const delay = remMs - sec * 1000;
      if (delay >= 0) {
        timers.push(window.setTimeout(() => soundEngine.playTimerTick(), delay));
      }
    }
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [clockOffsetMs, room.phase, room.status, room.turnDeadline]);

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
    if (!isMyTurnToAct || room.phase !== 'MOVE' || !room.diceValue) return EMPTY_TOKEN_IDS;
    if (room.gameType === 'snakes') {
      return canSnakePlayerMove(room.tokens[room.turnColor], room.diceValue) ? [0] : EMPTY_TOKEN_IDS;
    }
    return getMovableTokenIds(room.tokens[room.turnColor], room.diceValue);
  }, [isMyTurnToAct, room.diceValue, room.gameType, room.phase, room.tokens, room.turnColor]);

  const isMultiSeat = room.activeColors.length > 4;
  const isSnakes = room.gameType === 'snakes';

  const rankForColor = (color: PlayerColor) => {
    const idx = room.rankings.indexOf(color);
    return idx === -1 ? null : idx + 1;
  };

  const copyRoomCode = () => {
    navigator.clipboard?.writeText(room.code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1600);
  };

  // In online modes (Online / Play With Friends), rotate the board so the local player's seat is ALWAYS at Bottom-Left
  const isOnlinePerspective =
    (room.mode === 'online' || room.mode === 'friends') && Boolean(myPlayer);

  const perspective = useMemo<{
    rotationDeg: number;
    topLeft: PlayerColor;
    topRight: PlayerColor;
    bottomLeft: PlayerColor;
    bottomRight: PlayerColor;
    topRowColors: PlayerColor[];
    bottomRowColors: PlayerColor[];
  }>(() => {
    const myColor = isOnlinePerspective ? myPlayer!.color : 'blue';
    const metrics = getBoardMetrics(room.activeColors);

    if (metrics.armCount > 4) {
      const order = metrics.armOrder as PlayerColor[];
      const myIdx = Math.max(0, order.indexOf(myColor));
      const rot = 180 - (myIdx * 360) / metrics.armCount;
      // Arrange seats cleanly into top half and bottom half relative to local viewer
      const half = Math.ceil(order.length / 2);
      const shifted: PlayerColor[] = [];
      for (let i = 0; i < order.length; i += 1) {
        shifted.push(order[(myIdx + i) % order.length]);
      }
      const bottomRowColors = shifted.slice(0, half);
      const topRowColors = shifted.slice(half).reverse();
      return {
        rotationDeg: rot,
        topLeft: topRowColors[0] || 'red',
        topRight: topRowColors[1] || 'green',
        bottomLeft: bottomRowColors[0] || 'blue',
        bottomRight: bottomRowColors[1] || 'yellow',
        topRowColors,
        bottomRowColors,
      };
    }

    switch (myColor) {
      case 'red':
        return {
          rotationDeg: 270,
          topLeft: 'green',
          topRight: 'yellow',
          bottomLeft: 'red',
          bottomRight: 'blue',
          topRowColors: ['green', 'yellow'],
          bottomRowColors: ['red', 'blue'],
        };
      case 'green':
        return {
          rotationDeg: 180,
          topLeft: 'yellow',
          topRight: 'blue',
          bottomLeft: 'green',
          bottomRight: 'red',
          topRowColors: ['yellow', 'blue'],
          bottomRowColors: ['green', 'red'],
        };
      case 'yellow':
        return {
          rotationDeg: 90,
          topLeft: 'blue',
          topRight: 'red',
          bottomLeft: 'yellow',
          bottomRight: 'green',
          topRowColors: ['blue', 'red'],
          bottomRowColors: ['yellow', 'green'],
        };
      case 'blue':
      default:
        return {
          rotationDeg: 0,
          topLeft: 'red',
          topRight: 'green',
          bottomLeft: 'blue',
          bottomRight: 'yellow',
          topRowColors: ['red', 'green'],
          bottomRowColors: ['blue', 'yellow'],
        };
    }
  }, [isOnlinePerspective, myPlayer, room.activeColors]);

  // Default gift target to first opponent when opening side gift panel
  const effectiveGiftTarget: PlayerColor = useMemo(() => {
    if (giftTargetColor && room.activeColors.includes(giftTargetColor)) return giftTargetColor;
    const opp = room.players.find((p) => p.color !== (myPlayer?.color || room.turnColor));
    return opp?.color || room.activeColors[0];
  }, [giftTargetColor, myPlayer?.color, room.activeColors, room.players, room.turnColor]);

  const renderPod = (color: PlayerColor, side: 'left' | 'right', compact = false) => {
    const p = playerByColor[color];
    const isTurn = room.status === 'playing' && room.turnColor === color;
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
        key={`pod-${color}`}
        player={p}
        color={color}
        side={side}
        isTurn={isTurn}
        turnDeadline={isTurn ? room.turnDeadline : null}
        turnDurationMs={effectiveTurnMs}
        clockOffsetMs={clockOffsetMs}
        diceValue={isTurn ? room.diceValue : null}
        isRolling={isTurn && isRolling}
        canRoll={isTurn && isMyTurnToAct && room.phase === 'ROLL' && !isRolling}
        onRoll={onRollDice}
        latestBubble={speechBubbles[color]}
        activeGift={activeGifts[color]}
        rankBadge={rankForColor(color)}
        videoStream={videoStream}
        cameraActive={cameraActive}
        isSelf={isSelf}
        themeId={activeThemeId}
        themeConfig={activeThemeConfig}
        compact={compact}
        challengeMode={Boolean(room.challengeMode)}
      />
    );
  };

  const activeThemeId =
    room.themeId ||
    (isSnakes ? profile.snakesTheme || 'snakes_classic' : profile.boardTheme || 'classic');
  const activeThemeConfig =
    room.themeConfig || themeCatalog?.find((t) => t.id === activeThemeId) || null;
  const visuals = getArenaThemeVisuals(activeThemeId, activeThemeConfig);

  useEffect(() => {
    soundEngine.setTheme(activeThemeId);
    return () => {
      soundEngine.setTheme(profile.boardTheme || 'classic');
    };
  }, [activeThemeId, profile.boardTheme]);

  return (
    <div className={`relative h-[100dvh] max-h-[100dvh] w-full ${visuals.arenaBgClass} flex flex-col items-center justify-between py-1.5 sm:py-2.5 px-1.5 sm:px-4 overflow-hidden touch-manipulation`}>
      {visuals.backdropUrl && (
        <>
          <img
            src={visuals.backdropUrl}
            alt=""
            aria-hidden="true"
            decoding="async"
            className="arena-backdrop-img absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none z-0"
          />
          <div className="absolute inset-0 bg-slate-950/15 pointer-events-none z-0" />
        </>
      )}
      {/* Top HUD Bar */}
      <header className="relative w-full max-w-[520px] flex items-center justify-between gap-2 z-20">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (room.status === 'playing') {
                setLeaveConfirmOpen(true);
              } else {
                onExit('leave');
              }
            }}
            title="Back / Leave Match"
            className={`w-9 h-9 rounded-xl ${visuals.hudBtnClass} flex items-center justify-center hover:brightness-110`}
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          {(room.mode === 'friends' || room.mode === 'online') && (
            <button
              type="button"
              onClick={copyRoomCode}
              className={`px-2.5 py-1.5 rounded-xl ${visuals.hudBtnClass} text-xs font-extrabold flex items-center gap-1.5`}
            >
              <span>Room: {room.code}</span>
              {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          )}

          {room.challengeMode && (room.totalPot || 0) > 0 && (
            <span className="px-2 py-1 rounded-xl bg-amber-400 text-slate-950 text-[11px] font-extrabold shadow flex items-center gap-1">
              ⚔️ 🪙 {(room.totalPot || 0).toLocaleString()}
            </span>
          )}
        </div>

        {/* Top Header Controls: Night/Light + Song + SFX + Camera (Video Rooms) + Settings */}
        <div className="flex items-center gap-1 sm:gap-1.5">
          {onToggleNightMode && (
            <button
              type="button"
              onClick={onToggleNightMode}
              title={nightMode ? 'Switch to Light Mode' : 'Switch to Night Eye-Comfort Mode'}
              aria-label={nightMode ? 'Switch to Light Mode' : 'Switch to Night Mode'}
              className={`w-9 h-9 rounded-xl border-2 flex items-center justify-center transition ${visuals.hudBtnClass}`}
            >
              {nightMode ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-sky-200" />}
            </button>
          )}
          {onToggleMusic && (
            <button
              type="button"
              onClick={onToggleMusic}
              title={musicEnabled ? 'Mute Background Song' : 'Play Background Song'}
              className={`w-9 h-9 rounded-xl border-2 flex items-center justify-center transition ${visuals.hudBtnClass} ${
                !musicEnabled ? 'opacity-60' : ''
              }`}
            >
              <Music className={`w-4 h-4 ${musicEnabled ? 'text-emerald-300' : 'text-slate-400 line-through'}`} />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleSound}
            title={soundEnabled ? 'Mute Game SFX' : 'Enable Game SFX'}
            className={`w-9 h-9 rounded-xl border-2 flex items-center justify-center transition ${visuals.hudBtnClass} ${
              !soundEnabled ? 'opacity-60' : ''
            }`}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
          </button>

          {room.roomType === 'video' && onToggleCamera && (
            <button
              type="button"
              onClick={onToggleCamera}
              title={isCameraOn ? 'Turn Camera OFF' : 'Turn Camera ON'}
              className={`px-2.5 h-9 rounded-xl border-2 font-extrabold text-xs flex items-center gap-1 transition shadow ${
                isCameraOn
                  ? 'bg-sky-400 border-sky-200 text-slate-950 shadow-[0_0_12px_rgba(56,189,248,0.65)]'
                  : `${visuals.hudBtnClass} hover:brightness-110`
              }`}
            >
              {isCameraOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
              <span className="hidden sm:inline">{isCameraOn ? 'Cam ON' : 'Cam'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSettings}
            title="Game Settings"
            className={`w-9 h-9 rounded-xl ${visuals.hudBtnClass} flex items-center justify-center hover:brightness-110`}
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Arena Column (fitted cleanly with fixed board body) */}
      <main className="relative z-10 w-full max-w-[540px] flex-1 min-h-0 flex flex-col items-center justify-center gap-1.5 sm:gap-2 my-0.5">
        {/* Toast Banner (Captures, Home, Timeouts, Triple 6, Mic/Cam warnings) */}
        {(bannerToast || cameraError || micError) && (
          <div className="absolute top-12 z-40 px-4 py-1.5 rounded-full bg-slate-950/90 border-2 border-amber-300 text-amber-300 font-extrabold text-xs sm:text-sm shadow-2xl animate-bounce pointer-events-none">
            {bannerToast || cameraError || micError}
          </div>
        )}

        {/* Top Player Pods */}
        {isMultiSeat ? (
          <div className="w-full flex items-center justify-center gap-1 px-0.5">
            {perspective.topRowColors.map((c, idx) =>
              renderPod(c, idx >= perspective.topRowColors.length / 2 ? 'right' : 'left', true)
            )}
          </div>
        ) : (
          <div className="w-full max-w-[490px] flex items-center justify-between gap-2 px-0.5">
            {renderPod(perspective.topLeft, 'left')}
            {renderPod(perspective.topRight, 'right')}
          </div>
        )}

        {/* Center Board (Snakes & Ladders OR Ludo 4P/6P/8P) */}
        {isSnakes ? (
          <SnakesBoard
            activeColors={room.activeColors}
            tokens={room.tokens}
            turnColor={room.turnColor}
            movableTokenIds={movableTokenIds}
            canSelectToken={isMyTurnToAct && room.phase === 'MOVE'}
            onSelectToken={onSelectToken}
            stepAnim={stepAnim}
            themeId={activeThemeId}
            themeConfig={activeThemeConfig}
            boardMaxWidth={isMultiSeat ? 'min(88vw, 405px, calc(100dvh - 235px))' : undefined}
          />
        ) : (
          <LudoBoard
            activeColors={room.activeColors}
            tokens={room.tokens}
            turnColor={room.turnColor}
            movableTokenIds={movableTokenIds}
            canSelectToken={isMyTurnToAct && room.phase === 'MOVE'}
            onSelectToken={onSelectToken}
            stepAnim={stepAnim}
            captureFlashCell={captureFlashCell}
            themeId={activeThemeId}
            themeConfig={activeThemeConfig}
            rotationDeg={perspective.rotationDeg}
            boardMaxWidth={isMultiSeat ? 'min(88vw, 405px, calc(100dvh - 235px))' : undefined}
          />
        )}

        {/* Bottom Player Pods */}
        {isMultiSeat ? (
          <div className="w-full flex items-center justify-center gap-1 px-0.5">
            {perspective.bottomRowColors.map((c, idx) =>
              renderPod(c, idx >= perspective.bottomRowColors.length / 2 ? 'right' : 'left', true)
            )}
          </div>
        ) : (
          <div className="w-full max-w-[490px] flex items-center justify-between gap-2 px-0.5">
            {renderPod(perspective.bottomLeft, 'left')}
            {renderPod(perspective.bottomRight, 'right')}
          </div>
        )}
      </main>

      {/* Bottom Action Bar: Chat + Quick Chat + Mic (moved down as requested) + Turn Status */}
      <footer className="w-full max-w-[520px] flex items-center justify-between gap-2 z-20 pt-0.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setChatOpen(true);
              setUnreadCount(0);
            }}
            className={`relative px-3 h-9 rounded-xl ${visuals.hudBtnClass} flex items-center gap-1.5 text-xs font-extrabold hover:brightness-110`}
          >
            <MessageSquare className="w-4 h-4" />
            <span>Chat</span>
            {unreadCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-extrabold flex items-center justify-center border border-white">
                {unreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setQuickChatOpen((v) => !v)}
            title="Quick Chat Bubble"
            className={`px-2.5 h-9 rounded-xl ${visuals.hudBtnClass} flex items-center gap-1 text-xs font-extrabold hover:brightness-110`}
          >
            <MessageCircle className="w-4 h-4" />
            <span className="hidden sm:inline">Quick</span>
          </button>

          <button
            type="button"
            disabled={!voiceSupported}
            onClick={onToggleMic}
            title={voiceSupported ? (isMicOn ? 'Mute Mic' : 'Turn Mic ON to talk with friends') : 'Voice Mic available in Online / Friends rooms'}
            className={`px-2.5 h-9 rounded-xl border-2 font-extrabold text-xs flex items-center gap-1 transition shadow ${
              !voiceSupported
                ? 'bg-blue-950/60 border-blue-400/20 text-blue-200/40 cursor-not-allowed'
                : isMicOn
                  ? 'bg-emerald-500 border-emerald-200 text-slate-950 shadow-[0_0_14px_rgba(16,185,129,0.65)]'
                  : `${visuals.hudBtnClass} hover:brightness-110`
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
                  : `${visuals.hudBtnClass} text-emerald-300`
              }`}
            >
              {isSpeakerMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          )}
        </div>

        <div className="flex-1 text-right text-[11px] sm:text-xs font-bold text-blue-100/90 truncate flex justify-end">
          {room.status === 'playing' && (
            <span
              className={
                visuals.isClassic
                  ? 'truncate'
                  : 'inline-block px-2.5 py-1 rounded-full bg-black/55 border border-white/15 backdrop-blur-[2px] truncate shadow'
              }
            >
              <span style={{ color: COLOR_META[room.turnColor].lightHex }}>
                {activePlayer?.name || room.turnColor}
              </span>
              {' • '}
              {room.phase === 'ROLL'
                ? isMyTurnToAct
                  ? 'Roll dice!'
                  : 'Rolling...'
                : room.phase === 'MOVE'
                  ? isMyTurnToAct
                    ? 'Tap glowing cork!'
                    : 'Moving...'
                  : 'Stepping...'}
            </span>
          )}
        </div>
      </footer>

      {/* Side Gift Dock ONLY (Music/SFX moved to top header; tucked away from board corks) */}
      <aside className="fixed right-0 top-1/2 -translate-y-1/2 z-30 flex flex-col items-end gap-2">
        <button
          type="button"
          onClick={() => setGiftPanelOpen((v) => !v)}
          title="Send Gift Reaction"
          className={`pl-2 pr-1.5 py-2.5 rounded-l-2xl border-2 border-r-0 flex flex-col items-center justify-center gap-0.5 shadow-xl transition-transform hover:scale-105 ${visuals.giftBtnClass}`}
        >
          <Gift className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="text-[8px] font-extrabold uppercase tracking-tight">Gift</span>
        </button>
      </aside>

      {/* Quick Chat Popup Tray (anchored near bottom Chat dock) */}
      {quickChatOpen && (
        <div className={`fixed bottom-14 left-3 z-40 w-[90%] max-w-xs rounded-2xl ${visuals.podFrameClass} p-3 shadow-2xl`}>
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

      {/* Side Gift Reaction Drawer */}
      {giftPanelOpen && (
        <div className={`fixed right-2 sm:right-4 top-1/2 -translate-y-1/2 z-50 w-64 rounded-3xl ${visuals.podFrameClass} p-3.5 shadow-2xl`}>
          <div className="flex items-center justify-between mb-2">
            <h4 className="font-display text-base font-extrabold text-amber-300 flex items-center gap-1.5">
              <Gift className="w-4 h-4" /> Send Gift
            </h4>
            <button
              type="button"
              onClick={() => setGiftPanelOpen(false)}
              className="w-7 h-7 rounded-full bg-blue-950 text-blue-200 hover:text-white flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Target Player Selector */}
          <div className="flex flex-wrap gap-1.5 mb-2.5">
            {room.players.map((pl) => {
              const selected = effectiveGiftTarget === pl.color;
              return (
                <button
                  key={pl.color}
                  type="button"
                  onClick={() => setGiftTargetColor(pl.color)}
                  className={`px-2 py-1 rounded-xl text-[10px] font-extrabold border flex items-center gap-1 transition ${
                    selected
                      ? 'bg-amber-400 text-slate-950 border-yellow-100'
                      : 'bg-blue-950/80 text-white border-blue-400/30'
                  }`}
                >
                  <span className="w-4 h-4 rounded-full overflow-hidden inline-flex items-center justify-center shrink-0">
                    <AvatarDisplay avatar={pl.avatar} alt={pl.name} emojiClassName="text-xs" />
                  </span>
                  <span className="truncate max-w-[68px]">{pl.name}</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {GIFT_OPTIONS.map((g) => (
              <button
                key={g.emoji}
                type="button"
                onClick={() => {
                  onSendGift(effectiveGiftTarget, g.emoji, g.label);
                  setGiftPanelOpen(false);
                }}
                className="p-1.5 rounded-xl bg-blue-950/80 hover:bg-amber-400/25 border border-blue-400/30 hover:border-amber-300 flex flex-col items-center gap-0.5 transition hover:scale-110"
              >
                <span className="text-xl">{g.emoji}</span>
                <span className="text-[8px] font-bold text-blue-100 truncate w-full text-center">
                  {g.label}
                </span>
              </button>
            ))}
          </div>

          {onReportPlayer && effectiveGiftTarget && playerByColor[effectiveGiftTarget] && playerByColor[effectiveGiftTarget]!.playerId !== myPlayerId && !playerByColor[effectiveGiftTarget]!.isBot && (
            <button
              type="button"
              onClick={() => {
                const target = playerByColor[effectiveGiftTarget]!;
                onReportPlayer(target.playerId, target.name, 'In-game player report');
                setGiftPanelOpen(false);
              }}
              className="mt-2.5 w-full py-1.5 rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-400/40 text-red-200 text-[10px] font-bold"
            >
              Report {playerByColor[effectiveGiftTarget]!.name}
            </button>
          )}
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

      {/* Accidental Exit Guard Modal */}
      {leaveConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-sm rounded-3xl ${visuals.podFrameClass} p-5 border-2 border-amber-400/70 shadow-2xl space-y-3`}>
            <h3 className="font-display text-xl font-extrabold text-amber-300 text-center">
              Match Still Running!
            </h3>
            <p className="text-xs text-blue-100/90 text-center leading-relaxed">
              Galti se Home/Back dab gaya kya? Aap <strong>Continue</strong> kar sakte hain, ya Lobby jaakar baad mein apna <strong>purana match wapas join</strong> kar sakte hain.
            </p>
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => setLeaveConfirmOpen(false)}
                className="w-full py-3 rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-600 border-2 border-emerald-200 text-slate-950 font-extrabold text-sm shadow-lg hover:brightness-105"
              >
                Continue Playing
              </button>
              <button
                type="button"
                onClick={() => {
                  setLeaveConfirmOpen(false);
                  onExit('minimize');
                }}
                className="w-full py-2.5 rounded-2xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-300/60 text-sky-100 font-extrabold text-xs"
              >
                Go to Home (Rejoin Old Game Anytime)
              </button>
              <button
                type="button"
                onClick={() => {
                  setLeaveConfirmOpen(false);
                  onExit('leave');
                }}
                className="w-full py-2.5 rounded-2xl bg-red-600/25 hover:bg-red-600/40 border border-red-400/60 text-red-200 font-extrabold text-xs"
              >
                Leave Match Permanently
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Match Podium / Rematch Modal */}
      {room.status === 'finished' && (
        <PodiumModal
          rankings={room.rankings}
          players={room.players}
          onRematch={onRematch}
          onExit={() => onExit('leave')}
        />
      )}
    </div>
  );
};
