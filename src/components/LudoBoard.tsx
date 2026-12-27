import React, { useMemo } from 'react';
import { Crown, Skull, Snowflake, Star } from 'lucide-react';
import {
  COLOR_META,
  OUTER_TRACK,
  STAR_TRACK_INDICES,
  START_TRACK_COLORS,
  YARD_SLOTS,
  getBoardMetrics,
  getTokenGridPos,
} from '../../shared/ludoCore.js';
import type { PlayerColor, StepAnimationState } from '../types/game';
import { getArenaThemeVisuals } from '../utils/themeStyles';

const ILLUSTRATED_YARD_SLOTS: Partial<Record<PlayerColor, Array<[number, number]>>> = {
  red: [
    [1.95, 1.95],
    [1.95, 4.05],
    [4.05, 1.95],
    [4.05, 4.05],
  ],
  green: [
    [1.95, 10.95],
    [1.95, 13.05],
    [4.05, 10.95],
    [4.05, 13.05],
  ],
  yellow: [
    [10.95, 10.95],
    [10.95, 13.05],
    [13.05, 10.95],
    [13.05, 13.05],
  ],
  blue: [
    [10.95, 1.95],
    [10.95, 4.05],
    [13.05, 1.95],
    [13.05, 4.05],
  ],
};

function renderThemedPawnSvg(
  pawnStyle: 'classic' | 'tiki' | 'frost' | 'crypt' | 'space' | 'alpine',
  color: PlayerColor
) {
  const meta = COLOR_META[color];

  if (pawnStyle === 'tiki' || pawnStyle === 'frost') {
    const frostHighlight = pawnStyle === 'frost';
    return (
      <svg
        viewBox="0 0 44 52"
        className="w-[112%] h-[112%] overflow-visible"
        style={{ transform: 'translateY(-18%)' }}
      >
        <ellipse cx="22" cy="46" rx="13" ry="4.5" fill="rgba(0,0,0,0.45)" />
        {/* Wooden / Colored Carved Tiki Idol */}
        <path
          d="M11 43 L13 18 C13 10 31 10 31 18 L33 43 C33 46 28 48 22 48 C16 48 11 46 11 43 Z"
          fill={meta.hex}
          stroke="#271206"
          strokeWidth="2.2"
        />
        {/* Tiki Crown Crest */}
        <path
          d="M13 15 L15 7 L19 11 L22 5 L25 11 L29 7 L31 15 Z"
          fill={frostHighlight ? '#e0f2fe' : '#facc15'}
          stroke="#271206"
          strokeWidth="1.6"
        />
        {/* Brow Ridge */}
        <rect x="13.5" y="16.5" width="17" height="4" rx="2" fill={meta.darkHex} />
        {/* Sculpted Glowing Tiki Eyes */}
        <polygon points="15,24 20.5,22.5 20,27.5 15.5,27" fill={frostHighlight ? '#bae6fd' : '#fef08a'} stroke="#271206" strokeWidth="1" />
        <polygon points="29,24 23.5,22.5 24,27.5 28.5,27" fill={frostHighlight ? '#bae6fd' : '#fef08a'} stroke="#271206" strokeWidth="1" />
        {/* Tiki Grimace */}
        <rect x="15" y="31" width="14" height="5.5" rx="2" fill="#fef3c7" stroke="#271206" strokeWidth="1.3" />
        <line x1="19" y1="31" x2="19" y2="36.5" stroke="#271206" strokeWidth="1.1" />
        <line x1="22" y1="31" x2="22" y2="36.5" stroke="#271206" strokeWidth="1.1" />
        <line x1="25" y1="31" x2="25" y2="36.5" stroke="#271206" strokeWidth="1.1" />
        {/* Gold Collar Ring */}
        <ellipse cx="22" cy="42.5" rx="11" ry="2.8" fill={frostHighlight ? '#bae6fd' : '#f59e0b'} stroke="#271206" strokeWidth="1.4" />
      </svg>
    );
  }

  if (pawnStyle === 'crypt') {
    return (
      <svg
        viewBox="0 0 44 52"
        className="w-[112%] h-[112%] overflow-visible"
        style={{ transform: 'translateY(-18%)' }}
      >
        <ellipse cx="22" cy="46" rx="13" ry="4.5" fill="rgba(0,0,0,0.55)" />
        {/* Crypt Pedestal & Mantle */}
        <path
          d="M10 43 L14 24 C14 14 30 14 30 24 L34 43 C34 46 29 48 22 48 C15 48 10 46 10 43 Z"
          fill={meta.hex}
          stroke="#111827"
          strokeWidth="2.2"
        />
        {/* Bone Skull Mask */}
        <path
          d="M14 19 C14 10 30 10 30 19 C30 24 27 27 26 29 L26 33 L18 33 L18 29 C17 27 14 24 14 19 Z"
          fill="#e7dfd0"
          stroke="#1c1917"
          strokeWidth="1.8"
        />
        <circle cx="19" cy="20" r="2.2" fill="#dc2626" />
        <circle cx="25" cy="20" r="2.2" fill="#dc2626" />
        <line x1="20" y1="29" x2="20" y2="33" stroke="#1c1917" strokeWidth="1.1" />
        <line x1="22" y1="29" x2="22" y2="33" stroke="#1c1917" strokeWidth="1.1" />
        <line x1="24" y1="29" x2="24" y2="33" stroke="#1c1917" strokeWidth="1.1" />
        <ellipse cx="22" cy="42.5" rx="11.5" ry="2.8" fill={meta.darkHex} stroke="#e7dfd0" strokeWidth="1.3" />
      </svg>
    );
  }

  if (pawnStyle === 'space' || pawnStyle === 'alpine') {
    const visorColor = pawnStyle === 'alpine' ? '#fde047' : '#38bdf8';
    return (
      <svg
        viewBox="0 0 46 54"
        className="w-[114%] h-[114%] overflow-visible"
        style={{ transform: 'translateY(-18%)' }}
      >
        <ellipse cx="23" cy="48" rx="14" ry="4.8" fill="rgba(0,0,0,0.55)" />
        {/* Circular Trooper Base */}
        <ellipse cx="23" cy="44.5" rx="13" ry="4.5" fill={meta.darkHex} stroke="#0f172a" strokeWidth="2" />
        {/* Armored Torso + Heavy Shoulder Pauldrons */}
        <path
          d="M9 28 C9 22 14 19 23 19 C32 19 37 22 37 28 L35 42 C35 44 30 46 23 46 C16 46 11 44 11 42 Z"
          fill={meta.hex}
          stroke="#0f172a"
          strokeWidth="2.2"
        />
        {/* Pauldron Armor Rim */}
        <path d="M10 26 C12 22 15 21 17 24" stroke="rgba(255,255,255,0.65)" strokeWidth="2" fill="none" strokeLinecap="round" />
        <path d="M36 26 C34 22 31 21 29 24" stroke="rgba(255,255,255,0.65)" strokeWidth="2" fill="none" strokeLinecap="round" />
        {/* Chest Plate */}
        <polygon points="18,27 28,27 26,37 20,37" fill="#1e293b" stroke={meta.lightHex} strokeWidth="1.2" />
        <circle cx="23" cy="31.5" r="2" fill={visorColor} />
        {/* Armored Trooper Helmet */}
        <circle cx="23" cy="14.5" r="8.2" fill={meta.hex} stroke="#0f172a" strokeWidth="2.2" />
        <rect x="17" y="12" width="12" height="4.2" rx="2" fill="#0f172a" stroke={visorColor} strokeWidth="1.2" />
        <rect x="18.5" y="13.2" width="9" height="1.8" rx="0.9" fill={visorColor} />
      </svg>
    );
  }

  // Original Classic Teardrop Pin Cork (unchanged!)
  return (
    <svg viewBox="0 0 40 48" className="w-[118%] h-[118%] -mt-[22%] overflow-visible">
      <path
        d="M20 46 C20 46 35 30 35 18 C35 9.7 28.3 3 20 3 C11.7 3 5 9.7 5 18 C5 30 20 46 20 46 Z"
        fill={meta.hex}
        stroke="#0f172a"
        strokeWidth="2.5"
      />
      <circle cx="20" cy="17.5" r="9.5" fill="#ffffff" stroke={meta.darkHex} strokeWidth="1.5" />
      <circle cx="20" cy="17.5" r="5" fill={meta.hex} />
      <ellipse cx="15" cy="11" rx="2.5" ry="1.4" fill="rgba(255,255,255,0.65)" transform="rotate(-25 15 11)" />
    </svg>
  );
}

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
  themeConfig?: { customBackdrop?: string; borderColor?: string; frameColor?: string } | null;
  rotationDeg?: number;
  boardMaxWidth?: string;
}

function getRadialGeometry(armCount: number) {
  const rInner = armCount === 8 ? 17.5 : 15;
  const rOuter = 45.5;
  const stepDist = (rOuter - rInner) / 5.2;
  const laneW = armCount === 8 ? 3.2 : 4.0;
  const cellR = laneW * 0.48;

  const armUnit = (armIdx: number) => {
    const theta = (((armIdx * 360) / armCount - 90) * Math.PI) / 180;
    const ux = Math.cos(theta);
    const uy = Math.sin(theta);
    // clockwise perpendicular (right side when facing outward)
    const vx = -uy;
    const vy = ux;
    return { theta, ux, uy, vx, vy };
  };

  const armCellXY = (armIdx: number, step: number, colOffset: number) => {
    const { ux, uy, vx, vy } = armUnit(armIdx);
    const r = rInner + step * stepDist;
    const lat = colOffset * laneW;
    return {
      x: 50 + ux * r + vx * lat,
      y: 50 + uy * r + vy * lat,
    };
  };

  const trackCellXY = (trackIdx: number) => {
    const arm = Math.floor(trackIdx / 13) % armCount;
    const localIdx = trackIdx % 13;
    if (localIdx <= 4) {
      return armCellXY(arm, 4 - localIdx, 1);
    }
    const nextArm = (arm + 1) % armCount;
    if (localIdx <= 10) {
      return armCellXY(nextArm, localIdx - 5, -1);
    }
    if (localIdx === 11) {
      return armCellXY(nextArm, 5, 0);
    }
    return armCellXY(nextArm, 5, 1);
  };

  const yardCenterXY = (armIdx: number) => {
    const midAngle = (((((armIdx + 0.5) * 360) / armCount) - 90) * Math.PI) / 180;
    const dist = armCount === 8 ? 35.5 : 34.5;
    return {
      x: 50 + Math.cos(midAngle) * dist,
      y: 50 + Math.sin(midAngle) * dist,
    };
  };

  const yardSlotXY = (armIdx: number, slotIdx: number) => {
    const c = yardCenterXY(armIdx);
    const spread = armCount === 8 ? 2.1 : 2.6;
    const dx = slotIdx % 2 === 0 ? -spread : spread;
    const dy = slotIdx < 2 ? -spread : spread;
    return { x: c.x + dx, y: c.y + dy };
  };

  return {
    rInner,
    rOuter,
    laneW,
    cellR,
    armUnit,
    armCellXY,
    trackCellXY,
    yardCenterXY,
    yardSlotXY,
  };
}

type ClassicColor = 'red' | 'green' | 'yellow' | 'blue';

function getCellType(r: number, c: number) {
  // Home yards
  if (r < 6 && c < 6) return { kind: 'yard', color: 'red' as ClassicColor };
  if (r < 6 && c > 8) return { kind: 'yard', color: 'green' as ClassicColor };
  if (r > 8 && c > 8) return { kind: 'yard', color: 'yellow' as ClassicColor };
  if (r > 8 && c < 6) return { kind: 'yard', color: 'blue' as ClassicColor };

  // Center 3x3
  if (r >= 6 && r <= 8 && c >= 6 && c <= 8) return { kind: 'center' };

  // Home stretches
  if (r === 7 && c >= 1 && c <= 5) return { kind: 'stretch', color: 'red' as ClassicColor };
  if (c === 7 && r >= 1 && r <= 5) return { kind: 'stretch', color: 'green' as ClassicColor };
  if (r === 7 && c >= 9 && c <= 13) return { kind: 'stretch', color: 'yellow' as ClassicColor };
  if (c === 7 && r >= 9 && r <= 13) return { kind: 'stretch', color: 'blue' as ClassicColor };

  // Check outer track index for starts & stars
  const trackIdx = OUTER_TRACK.findIndex(([tr, tc]) => tr === r && tc === c);
  if (trackIdx !== -1) {
    if (START_TRACK_COLORS[trackIdx as keyof typeof START_TRACK_COLORS]) {
      return {
        kind: 'start',
        color: START_TRACK_COLORS[trackIdx as keyof typeof START_TRACK_COLORS] as ClassicColor,
      };
    }
    if (STAR_TRACK_INDICES.has(trackIdx)) {
      return { kind: 'star' };
    }
  }

  // Entry arrows into home stretch
  if (r === 7 && c === 0) return { kind: 'entry', arrow: '→', color: 'red' as ClassicColor };
  if (r === 0 && c === 7) return { kind: 'entry', arrow: '↓', color: 'green' as ClassicColor };
  if (r === 7 && c === 14) return { kind: 'entry', arrow: '←', color: 'yellow' as ClassicColor };
  if (r === 14 && c === 7) return { kind: 'entry', arrow: '↑', color: 'blue' as ClassicColor };

  return { kind: 'track' };
}

const START_ARROWS: Partial<Record<PlayerColor, string>> = {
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

const BOARD_CELLS = Array.from({ length: 225 }, (_, idx) => {
  const r = Math.floor(idx / 15);
  const c = idx % 15;
  return { idx, r, c, cell: getCellType(r, c) };
});

const LudoBoardComponent: React.FC<LudoBoardProps> = ({
  activeColors,
  tokens,
  turnColor,
  movableTokenIds,
  canSelectToken,
  onSelectToken,
  stepAnim,
  captureFlashCell,
  themeId,
  themeConfig,
  rotationDeg = 0,
  boardMaxWidth,
}) => {
  const visuals = useMemo(() => getArenaThemeVisuals(themeId, themeConfig), [themeId, themeConfig]);
  const isDarkTheme = visuals.isDarkTrack;
  const boardMetrics = useMemo(() => getBoardMetrics(activeColors), [activeColors]);
  const isRadialMulti = boardMetrics.armCount > 4;

  const classicGridLayer = useMemo(() => {
    if (visuals.boardArtUrl) return null;
    return (
      <div
        className="grid grid-cols-15 grid-rows-15 w-full h-full"
        style={{ gridTemplateColumns: 'repeat(15, minmax(0, 1fr))', gridTemplateRows: 'repeat(15, minmax(0, 1fr))' }}
      >
        {BOARD_CELLS.map(({ idx, cell }) => {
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
    );
  }, [isDarkTheme, visuals]);

  // Compute displayed token positions (applying active step-by-step animation!) for 4P boards
  const positionedTokens = useMemo(() => {
    if (isRadialMulti) return [];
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

        const basePos = getTokenGridPos(color, i, displayProgress);
        const yardCoords = visuals.yardSlots || ILLUSTRATED_YARD_SLOTS;
        const customYardPt = (yardCoords as Partial<Record<PlayerColor, Array<[number, number]>>>)[color]?.[i];
        const pos =
          visuals.boardArtUrl && basePos.zone === 'yard' && customYardPt
            ? {
                ...basePos,
                row: customYardPt[0],
                col: customYardPt[1],
              }
            : basePos;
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
  }, [activeColors, canSelectToken, isRadialMulti, movableTokenIds, stepAnim, tokens, turnColor, visuals.boardArtUrl, visuals.yardSlots]);

  const resolvedMaxWidth = boardMaxWidth || 'min(90vw, 440px, calc(100dvh - 265px))';

  // Radial 6-Player & 8-Player Ludo Star Board
  if (isRadialMulti) {
    const { armCount, armOrder, trackLength, outerEnd, stretchStart, homeProgress, safeTrackIndices } =
      boardMetrics;
    const geom = getRadialGeometry(armCount);
    const armAngleDeg = 360 / armCount;

    const radialPawns: Array<{
      color: PlayerColor;
      tokenIndex: number;
      x: number;
      y: number;
      isAnimating: boolean;
      isMovable: boolean;
    }> = [];

    for (const color of activeColors) {
      const armIdx = Math.max(0, armOrder.indexOf(color as any));
      const arr = tokens[color] || [-1, -1, -1, -1];
      for (let i = 0; i < arr.length; i += 1) {
        const isAnimating = Boolean(stepAnim && stepAnim.color === color && stepAnim.tokenIndex === i);
        const prog = isAnimating ? stepAnim!.stepPath[stepAnim!.currentStepIdx] : arr[i];
        let pt = { x: 50, y: 50 };
        if (prog < 0) {
          pt = geom.yardSlotXY(armIdx, i);
        } else if (prog <= outerEnd) {
          const trackIdx = (armIdx * 13 + prog) % trackLength;
          pt = geom.trackCellXY(trackIdx);
        } else if (prog < homeProgress) {
          const stepIn = 4 - (prog - stretchStart);
          pt = geom.armCellXY(armIdx, Math.max(0, Math.min(4, stepIn)), 0);
        } else {
          const { ux, uy } = geom.armUnit(armIdx);
          pt = {
            x: 50 + ux * (geom.rInner * 0.56),
            y: 50 + uy * (geom.rInner * 0.56),
          };
        }
        const isMovable = canSelectToken && color === turnColor && movableTokenIds.includes(i);
        radialPawns.push({ color, tokenIndex: i, x: pt.x, y: pt.y, isAnimating, isMovable });
      }
    }

    const polygonPoints = armOrder
      .map((_, idx) => {
        const ang = (((idx + 0.5) * armAngleDeg - 90) * Math.PI) / 180;
        return `${50 + Math.cos(ang) * geom.rInner},${50 + Math.sin(ang) * geom.rInner}`;
      })
      .join(' ');

    return (
      <div
        className={`arena-board-surface relative w-full aspect-square shrink-0 rounded-2xl p-1.5 sm:p-2 ${visuals.boardBgClass} shadow-[0_18px_42px_rgba(0,0,0,0.68)] select-none`}
        style={{ maxWidth: resolvedMaxWidth }}
      >
        <div
          className="relative w-full h-full rounded-xl overflow-hidden border-2 border-slate-800/80 bg-slate-900 transition-transform duration-300"
          style={{ transform: `rotate(${rotationDeg}deg)` }}
        >
          <svg viewBox="0 0 100 100" className="w-full h-full block">
            {/* Colored Corner Yards */}
            {armOrder.map((c, armIdx) => {
              const color = c as PlayerColor;
              const meta = COLOR_META[color];
              const yc = geom.yardCenterXY(armIdx);
              const isTurn = turnColor === color;
              return (
                <g key={`ry-${color}`}>
                  <circle
                    cx={yc.x}
                    cy={yc.y}
                    r={armCount === 8 ? 7.2 : 8.8}
                    fill={meta.hex}
                    stroke={isTurn ? '#fde047' : '#0f172a'}
                    strokeWidth={isTurn ? '1.3' : '0.7'}
                  />
                  {[0, 1, 2, 3].map((slotIdx) => {
                    const sp = geom.yardSlotXY(armIdx, slotIdx);
                    return (
                      <circle
                        key={`ry-s-${slotIdx}`}
                        cx={sp.x}
                        cy={sp.y}
                        r={armCount === 8 ? 1.6 : 1.9}
                        fill="#ffffff"
                        stroke={meta.darkHex}
                        strokeWidth="0.45"
                      />
                    );
                  })}
                </g>
              );
            })}

            {/* Outer Track Squares */}
            {Array.from({ length: trackLength }, (_, tIdx) => {
              const pt = geom.trackCellXY(tIdx);
              const arm = Math.floor(tIdx / 13) % armCount;
              const isStart = tIdx % 13 === 0;
              const isStar = safeTrackIndices.has(tIdx) && !isStart;
              const startColor = COLOR_META[armOrder[arm] as PlayerColor];
              return (
                <g key={`rt-${tIdx}`}>
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={geom.cellR}
                    fill={isStart ? startColor.hex : isDarkTheme ? '#1e293b' : '#f8fafc'}
                    stroke="#334155"
                    strokeWidth="0.38"
                  />
                  {isStar && (
                    <text
                      x={pt.x}
                      y={pt.y + 0.9}
                      textAnchor="middle"
                      fontSize="2.7"
                      fill="#f59e0b"
                      fontWeight="bold"
                    >
                      ★
                    </text>
                  )}
                </g>
              );
            })}

            {/* Colored Home Stretches */}
            {armOrder.map((c, armIdx) => {
              const color = c as PlayerColor;
              const meta = COLOR_META[color];
              return [0, 1, 2, 3, 4].map((step) => {
                const pt = geom.armCellXY(armIdx, step, 0);
                return (
                  <circle
                    key={`rh-${color}-${step}`}
                    cx={pt.x}
                    cy={pt.y}
                    r={geom.cellR}
                    fill={meta.hex}
                    stroke="#0f172a"
                    strokeWidth="0.38"
                  />
                );
              });
            })}

            {/* Center Goal Polygon + Sector Wedges */}
            <polygon points={polygonPoints} fill="#0f172a" stroke="#fbbf24" strokeWidth="0.9" />
            {armOrder.map((c, idx) => {
              const color = c as PlayerColor;
              const a1 = (((idx - 0.5) * armAngleDeg - 90) * Math.PI) / 180;
              const a2 = (((idx + 0.5) * armAngleDeg - 90) * Math.PI) / 180;
              const p1 = `${50 + Math.cos(a1) * (geom.rInner - 0.6)},${50 + Math.sin(a1) * (geom.rInner - 0.6)}`;
              const p2 = `${50 + Math.cos(a2) * (geom.rInner - 0.6)},${50 + Math.sin(a2) * (geom.rInner - 0.6)}`;
              return (
                <polygon
                  key={`rw-${color}`}
                  points={`50,50 ${p1} ${p2}`}
                  fill={COLOR_META[color].hex}
                  opacity="0.88"
                  stroke="#0f172a"
                  strokeWidth="0.45"
                />
              );
            })}
            <circle cx="50" cy="50" r="6.2" fill="#fef08a" stroke="#b45309" strokeWidth="0.9" />
          </svg>

          {/* Consistent Upright Center Crown */}
          <Crown
            className="w-5 h-5 text-amber-800 absolute top-1/2 left-1/2 pointer-events-none"
            style={{ transform: `translate(-50%, -50%) rotate(${-rotationDeg}deg)` }}
          />

          {/* Pawns */}
          {radialPawns.map((p) => (
            <button
              key={`rp-${p.color}-${p.tokenIndex}`}
              type="button"
              disabled={!p.isMovable}
              onClick={() => {
                if (p.isMovable) onSelectToken(p.tokenIndex);
              }}
              aria-label={`${p.color} cork ${p.tokenIndex + 1}`}
              style={{
                top: `${p.y}%`,
                left: `${p.x}%`,
                width: armCount === 8 ? '5.4%' : '6.1%',
                height: armCount === 8 ? '5.4%' : '6.1%',
                transform: `translate(-50%, -50%) rotate(${-rotationDeg}deg) scale(${p.isAnimating ? 1.24 : 1})`,
                transition: 'top 120ms linear, left 120ms linear, transform 120ms ease',
              }}
              className={`absolute flex items-center justify-center focus:outline-none ${
                p.isAnimating ? 'z-40' : p.isMovable ? 'z-30 cursor-pointer' : 'z-20 cursor-default'
              }`}
            >
              {p.isMovable && (
                <span className="absolute -inset-1 rounded-full border-2 border-amber-300 bg-amber-300/35 animate-ping pointer-events-none" />
              )}
              {renderThemedPawnSvg(visuals.pawnStyle, p.color)}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const inset = visuals.boardInset || { top: 0, right: 0, bottom: 0, left: 0 };

  if (visuals.boardArtUrl) {
    return (
      <div
        className={`arena-board-surface relative w-full aspect-square shrink-0 rounded-2xl overflow-hidden select-none shadow-[0_18px_42px_rgba(0,0,0,0.72)] ${visuals.boardBgClass}`}
        style={{
          maxWidth: resolvedMaxWidth,
        }}
      >
        <div
          className="relative w-full h-full transition-transform duration-300"
          style={{ transform: `rotate(${rotationDeg}deg)` }}
        >
          <img
            src={visuals.boardArtUrl}
            alt={`${themeId} board`}
            decoding="async"
            className="w-full h-full object-fill block select-none pointer-events-none"
            draggable={false}
          />

          {/* Exact 15x15 Playable Coordinate Overlay matching generated board interior */}
          <div
            className="absolute"
            style={{
              top: `${inset.top}%`,
              right: `${inset.right}%`,
              bottom: `${inset.bottom}%`,
              left: `${inset.left}%`,
            }}
          >
            {/* Subtle active-turn highlight on current player's corner yard */}
            {(
              [
                { color: 'red' as PlayerColor, style: { top: 0, left: 0 } },
                { color: 'green' as PlayerColor, style: { top: 0, right: 0 } },
                { color: 'yellow' as PlayerColor, style: { bottom: 0, right: 0 } },
                { color: 'blue' as PlayerColor, style: { bottom: 0, left: 0 } },
              ] as const
            ).map(({ color, style }) =>
              turnColor === color ? (
                <div
                  key={`turn-${color}`}
                  className="absolute w-[40%] h-[40%] rounded-lg pointer-events-none transition-opacity duration-300"
                  style={{
                    ...style,
                    boxShadow: 'inset 0 0 24px rgba(253,224,71,0.58), 0 0 0 2px rgba(253,224,71,0.45)',
                  }}
                />
              ) : null
            )}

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

            {/* Consistent Upright Center Crown Seal (same across all players!) */}
          <div
            className="absolute top-1/2 left-1/2 w-[11%] h-[11%] rounded-full bg-amber-300/95 border-2 border-amber-800 shadow-lg flex items-center justify-center pointer-events-none z-20"
            style={{ transform: `translate(-50%, -50%) rotate(${-rotationDeg}deg)` }}
          >
            <Crown className="w-4 h-4 sm:w-5 sm:h-5 text-amber-900" />
          </div>

          {/* All Themed Corks / Tokens (GPU-composited translate3d for zero-jank movement) */}
            {positionedTokens.map((t) => {
              const xPct = (t.col + t.offsetCol) * 100;
              const yPct = (t.row + t.offsetRow) * 100;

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
                    top: 0,
                    left: 0,
                    width: '6.6667%',
                    height: '6.6667%',
                    transform: `translate3d(${xPct}%, ${yPct}%, 0)`,
                    transition: 'transform 125ms linear',
                    willChange: t.isAnimating ? 'transform' : undefined,
                  }}
                  className={`group absolute flex items-center justify-center focus:outline-none ${
                    t.isAnimating
                      ? 'z-40'
                      : t.isMovable
                        ? 'z-30 cursor-pointer'
                        : 'z-20 cursor-default'
                  }`}
                >
                  {t.isMovable && (
                    <span className="absolute -inset-1.5 rounded-full border-2 border-amber-300 bg-amber-300/35 animate-ping pointer-events-none" />
                  )}

                  <div
                    className="w-full h-full flex items-center justify-center transition-transform duration-150"
                    style={{
                      transform: `scale(${
                        t.isAnimating ? t.scale * 1.2 : t.scale
                      }) translateY(${t.isAnimating ? '-10%' : '0%'}) rotate(${-rotationDeg}deg)`,
                      filter: t.isAnimating
                        ? 'drop-shadow(0 6px 4px rgba(0,0,0,0.55))'
                        : 'drop-shadow(0 2px 2px rgba(0,0,0,0.42))',
                    }}
                  >
                    {renderThemedPawnSvg(visuals.pawnStyle, t.color)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`arena-board-surface relative w-full aspect-square shrink-0 rounded-2xl p-1 sm:p-2 select-none ${visuals.boardFrameClass} ${visuals.boardBgClass}`}
      style={{
        borderColor: visuals.boardBorderColor,
        maxWidth: resolvedMaxWidth,
      }}
    >
      <div
        className="relative w-full h-full rounded-xl overflow-hidden border-2 border-slate-800/80 transition-transform duration-300"
        style={{ transform: `rotate(${rotationDeg}deg)` }}
      >
        {/* 15x15 Track & Home Stretch Grid (memoized static layer) */}
        {classicGridLayer}

        {/* 4 Colored 6x6 Home Yards Overlay */}
        {(
          [
            { color: 'red' as ClassicColor, style: { top: 0, left: 0 } },
            { color: 'green' as ClassicColor, style: { top: 0, right: 0 } },
            { color: 'yellow' as ClassicColor, style: { bottom: 0, right: 0 } },
            { color: 'blue' as ClassicColor, style: { bottom: 0, left: 0 } },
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
        {(['red', 'green', 'yellow', 'blue'] as const).map((color) =>
          YARD_SLOTS[color].map(([r, c]: number[], slotIdx: number) => (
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

          {/* Consistent Upright Center Crown Emblem (never shifts between players/themes!) */}
          <div
            className="absolute top-1/2 left-1/2 w-[54%] h-[54%] rounded-full bg-gradient-to-br from-amber-200 via-amber-300 to-amber-500 border-2 border-amber-800 shadow-md flex items-center justify-center pointer-events-none"
            style={{ transform: `translate(-50%, -50%) rotate(${-rotationDeg}deg)` }}
          >
            <Crown className="w-4 h-4 sm:w-5 sm:h-5 text-amber-900" />
          </div>
          {/* Upright HOME seal facing viewer */}
          <span
            className="absolute left-1/2 bottom-[2%] text-[7px] font-black tracking-widest uppercase text-white drop-shadow pointer-events-none"
            style={{ transform: `translateX(-50%) rotate(${-rotationDeg}deg)` }}
          >
            HOME
          </span>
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

        {/* All Corks / Tokens (GPU-composited translate3d for zero-jank movement) */}
        {positionedTokens.map((t) => {
          const xPct = (t.col + t.offsetCol) * 100;
          const yPct = (t.row + t.offsetRow) * 100;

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
                top: 0,
                left: 0,
                width: '6.6667%',
                height: '6.6667%',
                transform: `translate3d(${xPct}%, ${yPct}%, 0)`,
                transition: 'transform 125ms linear',
                willChange: t.isAnimating ? 'transform' : undefined,
              }}
              className={`group absolute flex items-center justify-center focus:outline-none ${
                t.isAnimating
                  ? 'z-40'
                  : t.isMovable
                    ? 'z-30 cursor-pointer'
                    : 'z-20 cursor-default'
              }`}
            >
              {/* Movable Halo Ring */}
              {t.isMovable && (
                <span className="absolute -inset-1.5 rounded-full border-2 border-amber-300 bg-amber-300/30 animate-ping pointer-events-none" />
              )}

              {/* Hop Animation Wrapper (kept mounted smoothly to prevent SVG flicker) */}
              <div
                className="w-full h-full flex items-center justify-center transition-transform duration-150"
                style={{
                  transform: `scale(${
                    t.isAnimating ? t.scale * 1.2 : t.scale
                  }) translateY(${t.isAnimating ? '-10%' : '0%'}) rotate(${-rotationDeg}deg)`,
                  filter: t.isAnimating
                    ? 'drop-shadow(0 6px 4px rgba(0,0,0,0.45))'
                    : 'drop-shadow(0 2px 2px rgba(0,0,0,0.38))',
                }}
              >
                {renderThemedPawnSvg(visuals.pawnStyle, t.color)}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const LudoBoard = React.memo(LudoBoardComponent);
