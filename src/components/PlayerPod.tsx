import React, { useEffect, useRef } from 'react';
import { Gift, MessageCircle, Mic, MicOff, Bot, Video } from 'lucide-react';
import type { GiftEvent, PlayerColor, PlayerInfo } from '../types/game';
import { Dice3D } from './Dice3D';

interface PlayerPodProps {
  player?: PlayerInfo;
  color: PlayerColor;
  side: 'left' | 'right';
  isTurn: boolean;
  timeRemainingSec: number;
  timerPct: number;
  diceValue: number | null;
  isRolling: boolean;
  canRoll: boolean;
  onRoll: () => void;
  onOpenGiftMenu: (color: PlayerColor) => void;
  onOpenQuickChat?: () => void;
  isLocalHuman: boolean;
  latestBubble?: string | null;
  activeGift?: GiftEvent | null;
  rankBadge?: number | null;
  videoStream?: MediaStream | null;
  cameraActive?: boolean;
  isSelf?: boolean;
}

const COLOR_ACCENT: Record<PlayerColor, string> = {
  red: '#ef4444',
  green: '#22c55e',
  yellow: '#eab308',
  blue: '#3b82f6',
};

const FLAG_MAP: Record<string, string> = {
  IN: '🇮🇳',
  US: '🇺🇸',
  GB: '🇬🇧',
  AE: '🇦🇪',
  CA: '🇨🇦',
};

export const PlayerPod: React.FC<PlayerPodProps> = ({
  player,
  color,
  side,
  isTurn,
  timeRemainingSec,
  timerPct,
  diceValue,
  isRolling,
  canRoll,
  onRoll,
  onOpenGiftMenu,
  onOpenQuickChat,
  isLocalHuman,
  latestBubble,
  activeGift,
  rankBadge,
  videoStream,
  cameraActive = false,
  isSelf,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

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
      <div className="w-[162px] sm:w-[194px] h-[84px] rounded-2xl border border-blue-400/20 bg-blue-950/35 flex items-center justify-center text-xs text-blue-200/50 font-semibold">
        Empty Seat
      </div>
    );
  }

  const urgent = isTurn && timeRemainingSec <= 4;
  const ringColor = urgent ? '#ef4444' : isTurn ? '#fde047' : 'rgba(255,255,255,0.18)';
  const circumference = 2 * Math.PI * 22;
  const strokeDashoffset = circumference * (1 - Math.max(0, Math.min(1, timerPct)));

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
          cameraActive && videoStream ? 'w-[58px] h-[52px] sm:w-[80px] sm:h-[68px]' : 'w-11 h-11 sm:w-12 sm:h-12'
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
            player.avatar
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
    <div className="relative flex flex-col items-center justify-center">
      <Dice3D
        value={isTurn ? diceValue : null}
        rolling={isTurn && isRolling}
        canRoll={canRoll}
        isActive={isTurn}
        color={color}
        onRoll={onRoll}
      />
      {/* 15s Numeric Countdown Badge */}
      {isTurn && (
        <span
          className={`mt-1 px-1.5 py-0.5 rounded text-[10px] font-extrabold leading-none ${
            urgent ? 'bg-red-500 text-white animate-pulse' : 'bg-amber-400 text-slate-950'
          }`}
        >
          {Math.ceil(timeRemainingSec)}s
        </span>
      )}
    </div>
  );

  return (
    <div
      className={`relative w-[48.5%] max-w-[202px] rounded-2xl p-1.5 sm:p-2 ludo-pod-frame transition-all duration-200 ${
        isTurn ? 'ludo-pod-active scale-[1.02]' : 'opacity-95'
      }`}
    >
      {/* Top Info Strip: Country flag + Coins + Podium Rank */}
      <div className="flex items-center justify-between text-[10px] font-bold text-blue-100/90 mb-1 px-0.5">
        <span className="flex items-center gap-1 truncate max-w-[105px]">
          <span>{FLAG_MAP[player.country] || '🌍'}</span>
          <span className="truncate text-white">{player.name}</span>
        </span>
        {rankBadge ? (
          <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-extrabold">
            #{rankBadge} 🏆
          </span>
        ) : (
          <span className="text-amber-300 font-bold">🪙 {player.coins.toLocaleString()}</span>
        )}
      </div>

      {/* Main Row: Avatar + Dedicated Dice Box (mirrored based on left/right side like Image 2) */}
      <div className={`flex items-center justify-between gap-2 ${side === 'right' ? 'flex-row-reverse' : ''}`}>
        {avatarBlock}
        {diceBlock}
      </div>

      {/* Corner Gift Button (like Image 2 orange/red gift icon) + Quick Chat Trigger */}
      <div
        className={`absolute -bottom-2.5 ${
          side === 'left' ? 'right-2' : 'left-2'
        } flex items-center gap-1`}
      >
        {isLocalHuman && onOpenQuickChat && (
          <button
            type="button"
            onClick={onOpenQuickChat}
            title="Quick Chat"
            className="w-6 h-6 rounded-full bg-sky-500 hover:bg-sky-400 border-2 border-amber-300 text-white flex items-center justify-center shadow-md transition-transform hover:scale-110"
          >
            <MessageCircle className="w-3 h-3" />
          </button>
        )}
        <button
          type="button"
          onClick={() => onOpenGiftMenu(color)}
          title={`Send popping emoji gift to ${player.name}`}
          className="w-6 h-6 rounded-full bg-gradient-to-b from-orange-400 to-red-600 hover:from-orange-300 hover:to-red-500 border-2 border-amber-300 text-white flex items-center justify-center shadow-md transition-transform hover:scale-110"
        >
          <Gift className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};
