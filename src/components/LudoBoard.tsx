import React, { useMemo } from 'react';
import { Crown, Skull, Snowflake, Star } from 'lucide-react';
import {
  COLOR_META,
  OUTER_TRACK,
  STAR_TRACK_INDICES,
  START_TRACK_COLORS,
  YARD_SLOTS,
  getTokenGridPos,
} from '../../shared/ludoCore.js';
import type { PlayerColor, StepAnimationState } from '../types/game';
import { getArenaThemeVisuals } from '../utils/themeStyles';

interface LudoBoardProps {
  activeColors: PlayerColor[];
  tokens: Record<PlayerColor, number[]>;
  turnColor: PlayerColor;
  movableTokenIds: number[];
  canSelectToken: boolean;
  onSelectToken: (tokenIndex: number) => void;
  stepAnim: StepAnimationState | null;
  captureFlashCell?: { row: number; col: number; key: number } | null;
  themeId: string;
  rotationDeg?: 0 | 90 | 180 | 270;
}

function getCellType(r: number, c: number) {
  // Home yards
  if (r < 6 && c < 6) return { kind: 'yard', color: 'red' as PlayerColor };
  if (r < 6 && c > 8) return { kind: 'yard', color: 'green' as PlayerColor };
  if (r > 8 && c > 8) return { kind: 'yard', color: 'yellow' as PlayerColor };
  if (r > 8 && c < 6) return { kind: 'yard', color: 'blue' as PlayerColor };

  // Center 3x3
  if (r >= 6 && r <= 8 && c >= 6 && c <= 8) return { kind: 'center' };

  // Home stretches
  if (r === 7 && c >= 1 && c <= 5) return { kind: 'stretch', color: 'red' as PlayerColor };
  if (c === 7 && r >= 1 && r <= 5) return { kind: 'stretch', color: 'green' as PlayerColor };
  if (r === 7 && c >= 9 && c <= 13) return { kind: 'stretch', color: 'yellow' as PlayerColor };
  if (c === 7 && r >= 9 && r <= 13) return { kind: 'stretch', color: 'blue' as PlayerColor };

  // Check outer track index for starts & stars
  const trackIdx = OUTER_TRACK.findIndex(([tr, tc]) => tr === r && tc === c);
  if (trackIdx !== -1) {
    if (START_TRACK_COLORS[trackIdx as keyof typeof START_TRACK_COLORS]) {
      return {
        kind: 'start',
        color: START_TRACK_COLORS[trackIdx as keyof typeof START_TRACK_COLORS] as PlayerColor,
      };
    }
    if (STAR_TRACK_INDICES.has(trackIdx)) {
      return { kind: 'star' };
    }
  }

  // Entry arrows into home stretch
  if (r === 7 && c === 0) return { kind: 'entry', arrow: '→', color: 'red' as PlayerColor };
  if (r === 0 && c === 7) return { kind: 'entry', arrow: '↓', color: 'green' as PlayerColor };
  if (r === 7 && c === 14) return { kind: 'entry', arrow: '←', color: 'yellow' as PlayerColor };
  if (r === 14 && c === 7) return { kind: 'entry', arrow: '↑', color: 'blue' as PlayerColor };

  return { kind: 'track' };
}

const START_ARROWS: Record<PlayerColor, string> = {
  red: '→',
  green: '↓',
  yellow: '←',
  blue: '↑',
};

const MULTI_OFFSETS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-0.19, -0.08], [0.19, 0.08]],
  3: [[-0.2, -0.16], [0.2, -0.16], [0, 0.2]],
  4: [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]],
};

export const LudoBoard: React.FC<LudoBoardProps> = ({
  activeColors,
  tokens,
  turnColor,
  movableTokenIds,
  canSelectToken,
  onSelectToken,
  stepAnim,
  captureFlashCell,
  themeId,
  rotationDeg = 0,
}) => {
  const visuals = getArenaThemeVisuals(themeId);
  const isDarkTheme = visuals.isDarkTrack;

  // Compute displayed token positions (applying active step-by-step animation!)
  const positionedTokens = useMemo(() => {
    const items: Array<{
      color: PlayerColor;
      tokenIndex: number;
      progress: number;
      row: number;
      col: number;
      zone: string;
      isAnimating: boolean;
      animStepKey: number;
      isMovable: boolean;
    }> = [];

    for (const color of activeColors) {
      const arr = tokens[color] || [-1, -1, -1, -1];
      for (let i = 0; i < arr.length; i += 1) {
        const isAnimating =
          Boolean(stepAnim && stepAnim.color === color && stepAnim.tokenIndex === i);
        const displayProgress = isAnimating
          ? stepAnim!.stepPath[stepAnim!.currentStepIdx]
          : arr[i];

        const pos = getTokenGridPos(color, i, displayProgress);
        const isMovable = canSelectToken && color === turnColor && movableTokenIds.includes(i);

        items.push({
          color,
          tokenIndex: i,
          progress: displayProgress,
          row: pos.row,
          col: pos.col,
          zone: pos.zone,
          isAnimating,
          animStepKey: isAnimating ? stepAnim!.currentStepIdx : 0,
          isMovable,
        });
      }
    }

    // Group overlapping tokens on shared track/home cells (not yard)
    const groups = new Map<string, typeof items>();
    for (const item of items) {
      if (item.zone === 'yard') continue;
      const key = `${item.row.toFixed(2)}_${item.col.toFixed(2)}`;
      const list = groups.get(key) || [];
      list.push(item);
      groups.set(key, list);
    }

    return items.map((item) => {
      if (item.zone === 'yard') {
        return { ...item, offsetRow: 0, offsetCol: 0, scale: 1 };
      }
      const key = `${item.row.toFixed(2)}_${item.col.toFixed(2)}`;
      const group = groups.get(key) || [item];
      if (group.length === 1) {
        return { ...item, offsetRow: 0, offsetCol: 0, scale: 1 };
      }
      const idx = group.indexOf(item);
      const presets = MULTI_OFFSETS[Math.min(4, group.length)];
      const [dc, dr] = presets[idx % presets.length];
      return {
        ...item,
        offsetRow: dr,
        offsetCol: dc,
        scale: group.length >= 3 ? 0.72 : 0.82,
      };
    });
  }, [activeColors, canSelectToken, movableTokenIds, stepAnim, tokens, turnColor]);

  return (
    <div
      className={`relative w-full aspect-square rounded-2xl p-1 sm:p-2 select-none ${visuals.boardFrameClass} ${visuals.boardBgClass}`}
      style={{
        borderColor: visuals.boardBorderColor,
        maxWidth: 'min(90vw, 440px, calc(100dvh - 265px))',
      }}
    >
      <div
        className="relative w-full h-full rounded-xl overflow-hidden border-2 border-slate-800/80 transition-transform duration-300"
        style={{ transform: `rotate(${rotationDeg}deg)` }}
      >
        {/* 15x15 Track & Home Stretch Grid */}
        <div className="grid grid-cols-15 grid-rows-15 w-full h-full" style={{ gridTemplateColumns: 'repeat(15, minmax(0, 1fr))', gridTemplateRows: 'repeat(15, minmax(0, 1fr))' }}>
          {Array.from({ length: 225 }).map((_, idx) => {
            const r = Math.floor(idx / 15);
            const c = idx % 15;
            const cell = getCellType(r, c);

            if (cell.kind === 'yard' || cell.kind === 'center') {
              return <div key={idx} className="pointer-events-none" />;
            }

            let bg = visuals.trackLightBg;
            let textColor = isDarkTheme ? '#cbd5e1' : '#64748b';
            if (cell.kind === 'stretch' || cell.kind === 'start') {
              bg = visuals.isClassic
                ? COLOR_META[cell.color!].hex
                : visuals.yardColors[cell.color!].trackBg;
              textColor = '#ffffff';
            }

            return (
              <div
                key={idx}
                className="border-[0.5px] flex items-center justify-center relative"
                style={{ backgroundColor: bg, color: textColor, borderColor: visuals.trackBorderColor }}
              >
                {cell.kind === 'star' && visuals.safeMarkerKind === 'star' && (
                  <Star
                    className="w-[62%] h-[62%] stroke-[1.75]"
                    style={{
                      color: visuals.safeStarColor,
                      fill: visuals.isClassic ? 'rgba(226,232,240,0.7)' : 'rgba(255,255,255,0.28)',
                    }}
                  />
                )}
                {cell.kind === 'star' && visuals.safeMarkerKind === 'frost' && (
                  <Snowflake className="w-[62%] h-[62%] stroke-[2]" style={{ color: visuals.safeStarColor }} />
                )}
                {cell.kind === 'star' && visuals.safeMarkerKind === 'skull' && (
                  <Skull className="w-[58%] h-[58%] stroke-[2]" style={{ color: '#451a1a', fill: '#f5ead6' }} />
                )}
                {cell.kind === 'star' && visuals.safeMarkerKind === 'cyber' && (
                  <Star className="w-[62%] h-[62%] stroke-[1.8]" style={{ color: '#facc15', fill: 'rgba(250,204,21,0.3)' }} />
                )}
                {cell.kind === 'star' && visuals.safeMarkerKind === 'alpine' && (
                  <Star className="w-[60%] h-[60%] stroke-[1.8]" style={{ color: '#475569', fill: 'rgba(148,163,184,0.45)' }} />
                )}
                {cell.kind === 'start' && (
                  <span className="text-[10px] sm:text-xs font-black leading-none drop-shadow">
                    {START_ARROWS[cell.color!]}
                  </span>
                )}
                {cell.kind === 'entry' && (
                  <span
                    className="text-[10px] sm:text-xs font-black leading-none"
                    style={{
                      color: visuals.isClassic
                        ? COLOR_META[cell.color!].hex
                        : visuals.yardColors[cell.color!].trackBg,
                    }}
                  >
                    {cell.arrow}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* 4 Colored 6x6 Home Yards Overlay */}
        {(
          [
            { color: 'red' as PlayerColor, style: { top: 0, left: 0 } },
            { color: 'green' as PlayerColor, style: { top: 0, right: 0 } },
            { color: 'yellow' as PlayerColor, style: { bottom: 0, right: 0 } },
            { color: 'blue' as PlayerColor, style: { bottom: 0, left: 0 } },
          ] as const
        ).map(({ color, style }) => {
          const meta = COLOR_META[color];
          const yardTheme = visuals.yardColors[color];
          const isTurn = turnColor === color;

          if (visuals.isClassic || ['emerald', 'midnight', 'gold'].includes(visuals.id)) {
            return (
              <div
                key={color}
                className="absolute w-[40%] h-[40%] p-[6.666%] border border-slate-800/70 transition-all duration-300"
                style={{
                  ...style,
                  backgroundColor: meta.hex,
                  boxShadow: isTurn ? `inset 0 0 22px rgba(255,255,255,0.45)` : undefined,
                }}
              >
                <div
                  className={`w-full h-full rounded-xl ${
                    isDarkTheme ? 'bg-slate-900' : 'bg-white'
                  } shadow-[inset_0_2px_6px_rgba(0,0,0,0.2)] border border-slate-800/30`}
                />
              </div>
            );
          }

          return (
            <div
              key={color}
              className="absolute w-[40%] h-[40%] p-[6.666%] border border-slate-950/70 transition-all duration-300 overflow-hidden"
              style={{
                ...style,
                backgroundColor: yardTheme.bg,
                backgroundImage:
                  yardTheme.pattern === 'leopard'
                    ? 'radial-gradient(circle at 22% 24%, rgba(120,53,15,0.38) 4px, transparent 5px), radial-gradient(circle at 78% 20%, rgba(120,53,15,0.34) 5px, transparent 6px), radial-gradient(circle at 18% 76%, rgba(120,53,15,0.36) 5px, transparent 6px), radial-gradient(circle at 82% 80%, rgba(120,53,15,0.35) 4px, transparent 5px)'
                    : yardTheme.pattern === 'ripples'
                      ? 'radial-gradient(ellipse 70% 45% at 50% 50%, rgba(186,230,253,0.22), transparent 70%)'
                      : yardTheme.pattern === 'grid'
                        ? 'linear-gradient(90deg, rgba(255,255,255,0.08) 1px, transparent 1px), linear-gradient(0deg, rgba(255,255,255,0.08) 1px, transparent 1px)'
                        : yardTheme.pattern === 'ghost'
                          ? 'radial-gradient(circle at 30% 35%, rgba(125,211,252,0.24), transparent 45%), radial-gradient(circle at 72% 68%, rgba(186,230,253,0.2), transparent 45%)'
                          : 'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.12), transparent 72%)',
                backgroundSize: yardTheme.pattern === 'grid' ? '16px 16px' : undefined,
                boxShadow: isTurn ? `inset 0 0 24px rgba(253,224,71,0.55)` : 'inset 0 2px 10px rgba(0,0,0,0.45)',
              }}
            >
              {/* Frosted snow corner cap on Frost / Alpine yards */}
              {(visuals.id === 'frost' || visuals.id === 'alpine') && (
                <div
                  className="absolute inset-x-0 top-0 h-[10%] pointer-events-none"
                  style={{
                    background: 'linear-gradient(180deg, rgba(240,249,255,0.85) 0%, rgba(186,230,253,0) 100%)',
                  }}
                />
              )}
              <div
                className="w-full h-full rounded-xl shadow-[inset_0_3px_10px_rgba(0,0,0,0.48)] border border-black/35 relative"
                style={{ backgroundColor: yardTheme.inner }}
              />
            </div>
          );
        })}

        {/* Yard Circle Pads positioned at exact YARD_SLOTS centers */}
        {(['red', 'green', 'yellow', 'blue'] as PlayerColor[]).map((color) =>
          YARD_SLOTS[color].map(([r, c], slotIdx) => (
            <div
              key={`pad-${color}-${slotIdx}`}
              className="absolute w-[7.8%] h-[7.8%] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 pointer-events-none shadow-inner"
              style={{
                top: `${((r + 0.5) / 15) * 100}%`,
                left: `${((c + 0.5) / 15) * 100}%`,
                backgroundColor: visuals.isClassic
                  ? COLOR_META[color].hex
                  : 'rgba(15, 23, 42, 0.35)',
                borderColor: visuals.isClassic
                  ? 'rgba(15,23,42,0.25)'
                  : visuals.yardColors[color].accent,
                opacity: activeColors.includes(color) ? 1 : 0.4,
              }}
            />
          ))
        )}

        {/* 3x3 Center Home Triangle */}
        <div
          className="absolute border border-slate-800/80 overflow-hidden"
          style={{ top: '40%', left: '40%', width: '20%', height: '20%' }}
        >
          <svg viewBox="0 0 100 100" className="w-full h-full block">
            <polygon
              points="0,0 100,0 50,50"
              fill={visuals.isClassic ? COLOR_META.green.hex : visuals.yardColors.green.trackBg}
              stroke="#1e293b"
              strokeWidth="1.5"
            />
            <polygon
              points="100,0 100,100 50,50"
              fill={visuals.isClassic ? COLOR_META.yellow.hex : visuals.yardColors.yellow.trackBg}
              stroke="#1e293b"
              strokeWidth="1.5"
            />
            <polygon
              points="100,100 0,100 50,50"
              fill={visuals.isClassic ? COLOR_META.blue.hex : visuals.yardColors.blue.trackBg}
              stroke="#1e293b"
              strokeWidth="1.5"
            />
            <polygon
              points="0,100 0,0 50,50"
              fill={visuals.isClassic ? COLOR_META.red.hex : visuals.yardColors.red.trackBg}
              stroke="#1e293b"
              strokeWidth="1.5"
            />

            {visuals.centerEmblem === 'classic' && (
              <circle cx="50" cy="50" r="16" fill="#fef08a" stroke="#b45309" strokeWidth="2.5" />
            )}

            {(visuals.centerEmblem === 'aztec' || visuals.centerEmblem === 'aztec-frost') && (
              <g>
                <circle cx="50" cy="50" r="24" fill="#b89f72" stroke="#5c4223" strokeWidth="2.5" />
                <circle cx="50" cy="50" r="18" fill="none" stroke="#6f512c" strokeWidth="2" strokeDasharray="4 2" />
                <circle cx="50" cy="50" r="13" fill="#e6cfa0" stroke="#78350f" strokeWidth="1.8" />
                {visuals.centerEmblem === 'aztec-frost' && (
                  <path d="M31 36 Q50 24 69 36 L64 42 Q50 35 36 42 Z" fill="#e0f2fe" opacity="0.92" />
                )}
              </g>
            )}

            {visuals.centerEmblem === 'crypt-skull' && (
              <g>
                <line x1="12" y1="12" x2="88" y2="88" stroke="#475569" strokeWidth="5" strokeDasharray="5 3" />
                <line x1="88" y1="12" x2="12" y2="88" stroke="#475569" strokeWidth="5" strokeDasharray="5 3" />
                <circle cx="50" cy="50" r="24" fill="#291a19" stroke="#991b1b" strokeWidth="3" />
                <circle cx="50" cy="50" r="17" fill="#171213" stroke="#d6c6a5" strokeWidth="1.8" />
              </g>
            )}

            {visuals.centerEmblem === 'cyber-skull' && (
              <g>
                <polygon points="8,44 35,36 35,62 12,56" fill="#94a3b8" stroke="#0f172a" strokeWidth="1.8" />
                <polygon points="92,44 65,36 65,62 88,56" fill="#94a3b8" stroke="#0f172a" strokeWidth="1.8" />
                <circle cx="50" cy="50" r="21" fill="#1e293b" stroke="#38bdf8" strokeWidth="2.5" />
                <circle cx="50" cy="50" r="14" fill="#0f172a" stroke="#ef4444" strokeWidth="1.8" />
              </g>
            )}

            {visuals.centerEmblem === 'alpine-crest' && (
              <g>
                <line x1="22" y1="22" x2="78" y2="78" stroke="#cbd5e1" strokeWidth="4.5" strokeLinecap="round" />
                <line x1="78" y1="22" x2="22" y2="78" stroke="#cbd5e1" strokeWidth="4.5" strokeLinecap="round" />
                <circle cx="50" cy="50" r="20" fill="#334155" stroke="#e2e8f0" strokeWidth="2.5" />
                <circle cx="50" cy="50" r="13" fill="#1e293b" stroke="#fbbf24" strokeWidth="1.8" />
              </g>
            )}
          </svg>

          {(visuals.centerEmblem === 'classic' ||
            visuals.centerEmblem === 'aztec' ||
            visuals.centerEmblem === 'aztec-frost') && (
            <Crown
              className="w-4 h-4 sm:w-5 sm:h-5 text-amber-700 absolute top-1/2 left-1/2 pointer-events-none"
              style={{ transform: `translate(-50%, -50%) rotate(${-rotationDeg}deg)` }}
            />
          )}
          {(visuals.centerEmblem === 'crypt-skull' ||
            visuals.centerEmblem === 'cyber-skull' ||
            visuals.centerEmblem === 'alpine-crest') && (
            <Skull
              className={`w-4 h-4 sm:w-5 sm:h-5 absolute top-1/2 left-1/2 pointer-events-none ${
                visuals.centerEmblem === 'crypt-skull'
                  ? 'text-red-400'
                  : visuals.centerEmblem === 'cyber-skull'
                    ? 'text-cyan-300'
                    : 'text-amber-200'
              }`}
              style={{ transform: `translate(-50%, -50%) rotate(${-rotationDeg}deg)` }}
            />
          )}
        </div>

        {/* Capture Impact Burst */}
        {captureFlashCell && (
          <div
            key={captureFlashCell.key}
            className="absolute z-40 pointer-events-none -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
            style={{
              top: `${((captureFlashCell.row + 0.5) / 15) * 100}%`,
              left: `${((captureFlashCell.col + 0.5) / 15) * 100}%`,
            }}
          >
            <span className="text-2xl sm:text-3xl animate-ping">💥</span>
          </div>
        )}

        {/* All Corks / Tokens */}
        {positionedTokens.map((t) => {
          const topPct = ((t.row + t.offsetRow + 0.5) / 15) * 100;
          const leftPct = ((t.col + t.offsetCol + 0.5) / 15) * 100;
          const meta = COLOR_META[t.color];

          return (
            <button
              key={`${t.color}-${t.tokenIndex}`}
              type="button"
              disabled={!t.isMovable}
              onClick={() => {
                if (t.isMovable) onSelectToken(t.tokenIndex);
              }}
              aria-label={`${t.color} cork ${t.tokenIndex + 1}`}
              style={{
                top: `${topPct}%`,
                left: `${leftPct}%`,
                transition: 'top 125ms linear, left 125ms linear, transform 120ms ease',
              }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 w-[6.6%] h-[6.6%] flex items-center justify-center focus:outline-none ${
                t.isAnimating
                  ? 'z-40'
                  : t.isMovable
                    ? 'z-30 cursor-pointer hover:scale-125'
                    : 'z-20 cursor-default'
              }`}
            >
              {/* Movable Halo Ring */}
              {t.isMovable && (
                <span className="absolute -inset-1.5 rounded-full border-2 border-amber-300 bg-amber-300/30 animate-ping pointer-events-none" />
              )}

              {/* Hop Animation Wrapper keyed by step index for box-by-box bounce */}
              <div
                key={t.isAnimating ? `step-${t.animStepKey}` : 'idle'}
                className={`w-full h-full flex items-center justify-center ${
                  t.isAnimating ? 'scale-125 -translate-y-1.5' : ''
                }`}
                style={{
                  transform: `scale(${t.scale}) rotate(${-rotationDeg}deg)`,
                  filter: t.isAnimating
                    ? 'drop-shadow(0 8px 6px rgba(0,0,0,0.48))'
                    : 'drop-shadow(0 3px 3px rgba(0,0,0,0.42))',
                }}
              >
                {/* 3D Teardrop Pin Cork (themed emblem for custom arenas, exact original pin for classic) */}
                <svg viewBox="0 0 40 48" className="w-[118%] h-[118%] -mt-[22%] overflow-visible">
                  <path
                    d="M20 46 C20 46 35 30 35 18 C35 9.7 28.3 3 20 3 C11.7 3 5 9.7 5 18 C5 30 20 46 20 46 Z"
                    fill={meta.hex}
                    stroke={visuals.pawnStyle === 'space' || visuals.pawnStyle === 'alpine' ? '#e2e8f0' : '#0f172a'}
                    strokeWidth="2.5"
                  />
                  {visuals.pawnStyle === 'classic' ? (
                    <>
                      <circle cx="20" cy="17.5" r="9.5" fill="#ffffff" stroke={meta.darkHex} strokeWidth="1.5" />
                      <circle cx="20" cy="17.5" r="5" fill={meta.hex} />
                    </>
                  ) : visuals.pawnStyle === 'tiki' || visuals.pawnStyle === 'frost' ? (
                    <>
                      <polygon
                        points="12,13 15,7 20,11 25,7 28,13"
                        fill={visuals.pawnStyle === 'frost' ? '#e0f2fe' : '#fde047'}
                        stroke="#451a03"
                        strokeWidth="1.2"
                      />
                      <circle cx="20" cy="19" r="8.5" fill="#fef3c7" stroke={meta.darkHex} strokeWidth="1.5" />
                      <circle cx="20" cy="19" r="4.3" fill={meta.hex} />
                    </>
                  ) : visuals.pawnStyle === 'crypt' ? (
                    <>
                      <circle cx="20" cy="18" r="9.2" fill="#1c1917" stroke="#e7e5e4" strokeWidth="1.5" />
                      <circle cx="17" cy="16.5" r="1.8" fill="#ef4444" />
                      <circle cx="23" cy="16.5" r="1.8" fill="#ef4444" />
                      <rect x="17" y="21" width="6" height="2" rx="1" fill="#e7e5e4" />
                    </>
                  ) : (
                    <>
                      <circle cx="20" cy="18" r="9.2" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.5" />
                      <rect x="14" y="14.5" width="12" height="4.2" rx="2" fill="#38bdf8" />
                      <circle cx="20" cy="22" r="2.2" fill="#facc15" />
                    </>
                  )}
                  <ellipse cx="15" cy="11" rx="2.5" ry="1.4" fill="rgba(255,255,255,0.65)" transform="rotate(-25 15 11)" />
                </svg>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
