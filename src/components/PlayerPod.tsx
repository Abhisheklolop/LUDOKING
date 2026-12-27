import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Bot, Video } from 'lucide-react';
import type { GiftEvent, PlayerColor, PlayerInfo } from '../types/game';
import { Dice3D } from './Dice3D';
import { AvatarDisplay } from './AvatarDisplay';
import { getArenaThemeVisuals } from '../utils/themeStyles';

interface PlayerPodProps {
  player?: PlayerInfo;
  color: PlayerColor;
  side: 'left' | 'right';
  isTurn: boolean;
  turnDeadline?: number | null;
  turnDurationMs?: number;
  clockOffsetMs?: number;
  diceValue: number | null;
  isRolling: boolean;
  canRoll: boolean;
  onRoll: () => void;
  latestBubble?: string | null;
  activeGift?: GiftEvent | null;
  rankBadge?: number | null;
  videoStream?: MediaStream | null;
  cameraActive?: boolean;
  isSelf?: boolean;
  themeId?: string;
  themeConfig?: { customBackdrop?: string; borderColor?: string; frameColor?: string } | null;
  compact?: boolean;
  challengeMode?: boolean;
}

function useTurnTimerValues(
  isTurn: boolean,
  turnDeadline?: number | null,
  turnDurationMs = 15000,
  clockOffsetMs = 0
) {
  const [nowMs, setNowMs] = useState(() => Date.now() + clockOffsetMs);

  useEffect(() => {
    if (!isTurn || !turnDeadline) return;
    setNowMs(Date.now() + clockOffsetMs);
    const id = window.setInterval(() => {
      setNowMs(Date.now() + clockOffsetMs);
    }, 250);
    return () => window.clearInterval(id);
  }, [isTurn, turnDeadline, clockOffsetMs]);

  if (!isTurn || !turnDeadline) {
    return { sec: Math.ceil(turnDurationMs / 1000), pct: 1, urgent: false };
  }
  const remMs = Math.max(0, turnDeadline - nowMs);
  const sec = remMs / 1000;
  return {
    sec,
    pct: remMs / Math.max(1, turnDurationMs),
    urgent: sec <= 4,
  };
}

const TurnTimerRing: React.FC<{
  turnDeadline?: number | null;
  turnDurationMs: number;
  clockOffsetMs: number;
}> = ({ turnDeadline, turnDurationMs, clockOffsetMs }) => {
  const { pct, urgent } = useTurnTimerValues(true, turnDeadline, turnDurationMs, clockOffsetMs);
  const circumference = 2 * Math.PI * 22;
  const strokeDashoffset = circumference * (1 - Math.max(0, Math.min(1, pct)));
  const ringColor = urgent ? '#ef4444' : '#fde047';

  return (
    <circle
      cx="25"
      cy="25"
      r="22"
      fill="none"
      stroke={ringColor}
      strokeWidth="4"
      strokeLinecap="round"
      strokeDasharray={circumference}
      strokeDashoffset={strokeDashoffset}
      className="transition-[stroke-dashoffset] duration-200 ease-linear"
    />
  );
};

const TurnTimerBadge: React.FC<{
  turnDeadline?: number | null;
  turnDurationMs: number;
  clockOffsetMs: number;
}> = ({ turnDeadline, turnDurationMs, clockOffsetMs }) => {
  const { sec, urgent } = useTurnTimerValues(true, turnDeadline, turnDurationMs, clockOffsetMs);
  return (
    <span
      className={`mt-1 px-1.5 py-0.5 rounded text-[10px] font-extrabold leading-none ${
        urgent ? 'bg-red-500 text-white animate-pulse' : 'bg-amber-400 text-slate-950'
      }`}
    >
      {Math.ceil(sec)}s
    </span>
  );
};

const COLOR_ACCENT: Record<PlayerColor, string> = {
  red: '#ef4444',
  green: '#22c55e',
  yellow: '#eab308',
  blue: '#3b82f6',
  purple: '#9333ea',
  orange: '#f97316',
  pink: '#ec4899',
  cyan: '#06b6d4',
};

const FLAG_MAP: Record<string, string> = {
  IN: '🇮🇳',
  US: '🇺🇸',
  GB: '🇬🇧',
  AE: '🇦🇪',
  CA: '🇨🇦',
};

const PlayerPodComponent: React.FC<PlayerPodProps> = ({
  player,
  color,
  side,
  isTurn,
  turnDeadline = null,
  turnDurationMs = 15000,
  clockOffsetMs = 0,
  diceValue,
  isRolling,
  canRoll,
  onRoll,
  latestBubble,
  activeGift,
  rankBadge,
  videoStream,
  cameraActive = false,
  isSelf,
  themeId = 'classic',
  themeConfig = null,
  compact = false,
  challengeMode = false,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const visuals = getArenaThemeVisuals(themeId, themeConfig);
  const [urgent, setUrgent] = useState(false);

  useEffect(() => {
    if (!isTurn || !turnDeadline) {
      setUrgent(false);
      return;
    }
    const remMs = turnDeadline - (Date.now() + clockOffsetMs);
    if (remMs <= 4000) {
      setUrgent(true);
      return;
    }
    setUrgent(false);
    const id = window.setTimeout(() => setUrgent(true), remMs - 4000);
    return () => window.clearTimeout(id);
  }, [isTurn, turnDeadline, clockOffsetMs]);

  useEffect(() => {
    const el = videoRef.current;
    if (el) {
      el.srcObject = videoStream || null;
      if (videoStream) {
        el.play().catch(() => {});
      }
    }
  }, [videoStream, cameraActive]);

  if (!player) {
    return (
      <div
        className={`${
          compact
            ? 'flex-1 min-w-[78px] max-w-[140px] h-[64px] sm:h-[70px] text-[10px]'
            : 'w-[48.5%] max-w-[202px] h-[90px] sm:h-[94px] text-xs'
        } flex items-center justify-center font-semibold ${visuals.emptySeatClass}`}
      >
        Empty Seat
      </div>
    );
  }

  const avatarBlock = (
    <div className="relative flex flex-col items-center">
      {/* Speech Bubble Popup */}
      {latestBubble && (
        <div className="absolute -top-11 left-1/2 -translate-x-1/2 z-30 max-w-[150px] bg-white text-slate-900 text-[11px] font-bold px-2.5 py-1 rounded-xl shadow-lg border border-slate-200 whitespace-nowrap truncate speech-bubble-tail animate-bounce">
          {latestBubble}
        </div>
      )}

      {/* Popping Gift / Emoji Reaction */}
      {activeGift && (
        <div
          key={activeGift.id}
          className="absolute -top-6 left-1/2 -translate-x-1/2 z-40 pointer-events-none flex flex-col items-center animate-pop-gift"
        >
          <span className="text-4xl drop-shadow-[0_4px_10px_rgba(0,0,0,0.5)]">{activeGift.emoji}</span>
          <span className="text-[10px] font-extrabold bg-amber-400 text-slate-950 px-1.5 py-0.5 rounded-full shadow -mt-1">
            {activeGift.label}
          </span>
        </div>
      )}

      {/* Avatar or Live Face Video + 15s SVG Timer Ring */}
      <div
        className={`relative flex items-center justify-center ${
          cameraActive && videoStream
            ? compact
              ? 'w-[42px] h-[38px]'
              : 'w-[58px] h-[52px] sm:w-[80px] sm:h-[68px]'
            : compact
              ? 'w-9 h-9'
              : 'w-11 h-11 sm:w-12 sm:h-12'
        }`}
      >
        {player.isSpeaking && (
          <span
            className={`absolute inset-0 ring-2 ring-emerald-400 animate-pulse-ring ${
              cameraActive && videoStream ? 'rounded-xl' : 'rounded-full'
            }`}
          />
        )}
        {!(cameraActive && videoStream) && (
          <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 50 50">
            <circle
              cx="25"
              cy="25"
              r="22"
              fill="none"
              stroke="rgba(255,255,255,0.15)"
              strokeWidth="3.5"
            />
            {isTurn && (
              <TurnTimerRing
                turnDeadline={turnDeadline}
                turnDurationMs={turnDurationMs}
                clockOffsetMs={clockOffsetMs}
              />
            )}
          </svg>
        )}

        <div
          className={`${
            cameraActive && videoStream
              ? `w-full h-full rounded-xl ${isTurn ? 'ring-2 ring-amber-300 shadow-[0_0_12px_rgba(253,224,71,0.7)]' : ''}`
              : 'w-9 h-9 rounded-full'
          } flex items-center justify-center text-xl shadow-inner border-2 overflow-hidden relative`}
          style={{
            backgroundColor: '#0c2d73',
            borderColor: urgent ? '#ef4444' : COLOR_ACCENT[color],
          }}
        >
          {cameraActive && videoStream ? (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted={Boolean(isSelf)}
                className={`w-full h-full object-cover ${isSelf ? 'scale-x-[-1]' : ''}`}
              />
              {isSelf && (
                <span className="absolute bottom-0.5 left-0.5 px-1 rounded bg-slate-950/75 text-[8px] font-extrabold text-sky-300">
                  YOU
                </span>
              )}
            </>
          ) : (
            <AvatarDisplay avatar={player.avatar} alt={player.name} emojiClassName="text-lg sm:text-2xl" />
          )}
        </div>

        {/* Camera active pill */}
        {cameraActive && !player.isBot && (
          <span
            title="Camera ON"
            className="absolute -top-1 -left-1 w-4 h-4 rounded-full bg-sky-400 text-slate-950 flex items-center justify-center border border-slate-900 shadow"
          >
            <Video className="w-2.5 h-2.5" />
          </span>
        )}

        {/* Mic status pill */}
        {!player.isBot && (
          <span
            title={player.isMicOn ? 'Mic live' : 'Mic muted'}
            className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full flex items-center justify-center border border-slate-900 shadow ${
              player.isSpeaking
                ? 'bg-emerald-400 text-slate-950 animate-pulse'
                : player.isMicOn
                  ? 'bg-emerald-500 text-white'
                  : 'bg-slate-700 text-slate-300'
            }`}
          >
            {player.isMicOn ? <Mic className="w-2.5 h-2.5" /> : <MicOff className="w-2.5 h-2.5" />}
          </span>
        )}

        {player.isBot && (
          <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-indigo-500 text-white flex items-center justify-center border border-slate-900">
            <Bot className="w-2.5 h-2.5" />
          </span>
        )}
      </div>
    </div>
  );

  const diceBlock = (
    <div className={`relative flex flex-col items-center justify-center ${compact ? 'scale-[0.82] origin-center' : ''}`}>
      <Dice3D
        value={isTurn ? diceValue : null}
        rolling={isTurn && isRolling}
        canRoll={canRoll}
        isActive={isTurn}
        color={color}
        onRoll={onRoll}
      />
      {/* Fixed-height timer slot so board/pod height NEVER jumps when timer toggles */}
      <div className="h-[18px] flex items-center justify-center">
        {isTurn && (
          <TurnTimerBadge
            turnDeadline={turnDeadline}
            turnDurationMs={turnDurationMs}
            clockOffsetMs={clockOffsetMs}
          />
        )}
      </div>
    </div>
  );

  return (
    <div
      className={`relative ${
        compact
          ? 'flex-1 min-w-[78px] max-w-[140px] h-[64px] sm:h-[70px] rounded-xl p-1'
          : 'w-[48.5%] max-w-[202px] h-[90px] sm:h-[94px] rounded-2xl p-1.5 sm:p-2'
      } ${visuals.podFrameClass} transition-transform duration-200 ${
        isTurn ? `${visuals.podActiveClass} scale-[1.03] z-20` : 'opacity-95'
      }`}
    >
      {visuals.backdropUrl && (
        <div className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none" aria-hidden="true">
          <div
            className="w-full h-full opacity-30 bg-cover bg-center"
            style={{ backgroundImage: `url(${visuals.backdropUrl})` }}
          />
        </div>
      )}
      {/* Top Info Strip: Country flag + Coins/Stake + Podium Rank */}
      <div className="relative z-10 flex items-center justify-between text-[10px] font-bold text-blue-100/90 mb-0.5 px-0.5">
        <span className={`flex items-center gap-1 truncate ${compact ? 'max-w-[54px]' : 'max-w-[100px]'}`}>
          {!compact && <span>{FLAG_MAP[player.country] || '🌍'}</span>}
          <span className="truncate text-white drop-shadow">{player.name}</span>
        </span>
        {rankBadge ? (
          <span className="px-1 py-0.5 rounded bg-amber-400 text-slate-950 font-extrabold text-[9px]">
            #{rankBadge} 🏆
          </span>
        ) : challengeMode && player.stakeCoins ? (
          <span className="text-amber-300 font-extrabold drop-shadow text-[9px]">
            ⚔️ {player.stakeCoins.toLocaleString()}
          </span>
        ) : (
          <span className="text-amber-300 font-bold drop-shadow text-[9px]">
            🪙 {player.coins.toLocaleString()}
          </span>
        )}
      </div>

      {/* Main Row: Avatar + Dedicated Dice Box */}
      <div className={`relative z-10 flex items-center justify-between gap-1.5 ${side === 'right' ? 'flex-row-reverse' : ''}`}>
        {avatarBlock}
        {diceBlock}
      </div>
    </div>
  );
};

export const PlayerPod = React.memo(PlayerPodComponent);
