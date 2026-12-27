import React, { useEffect, useMemo, useState } from 'react';
import { Crown } from 'lucide-react';
import { COLOR_META } from '../../shared/ludoCore.js';
import {
  SNAKES_LADDERS_LADDERS,
  SNAKES_LADDERS_SNAKES,
  getSnakeCellCoords,
} from '../../shared/snakesLaddersCore.js';
import type { PlayerColor, StepAnimationState } from '../types/game';
import { getArenaThemeVisuals } from '../utils/themeStyles';

interface SnakesBoardProps {
  activeColors: PlayerColor[];
  tokens: Record<PlayerColor, number[]>;
  turnColor: PlayerColor;
  movableTokenIds: number[];
  canSelectToken: boolean;
  onSelectToken: (tokenIndex: number) => void;
  stepAnim: StepAnimationState | null;
  themeId?: string;
  themeConfig?: { customBackdrop?: string; borderColor?: string; frameColor?: string } | null;
  boardMaxWidth?: string;
}

interface SnakeThemeSkin {
  tilePalette: string[];
  tileTextColor: string;
  tileBorder: string;
  ladderRail: string;
  ladderRailHighlight: string;
  ladderRung: string;
  snakePalettes: Array<{ body: string; belly: string; scale: string; eyeGlow: string }>;
  finishBg: string;
  startBg: string;
  boardBg: string;
}

const SNAKES_SKINS: Record<string, SnakeThemeSkin> = {
  snakes_classic: {
    tilePalette: ['#fef3c7', '#dbeafe', '#dcfce7', '#fce7f3', '#ede9fe'],
    tileTextColor: '#334155',
    tileBorder: 'rgba(100,116,139,0.42)',
    ladderRail: '#78350f',
    ladderRailHighlight: '#b45309',
    ladderRung: '#d97706',
    snakePalettes: [
      { body: '#dc2626', belly: '#fca5a5', scale: '#fde047', eyeGlow: '#fef08a' },
      { body: '#7c3aed', belly: '#ddd6fe', scale: '#f472b6', eyeGlow: '#fde047' },
      { body: '#059669', belly: '#a7f3d0', scale: '#fef08a', eyeGlow: '#ffffff' },
      { body: '#ea580c', belly: '#fed7aa', scale: '#fef08a', eyeGlow: '#ffffff' },
      { body: '#0284c7', belly: '#bae6fd', scale: '#a7f3d0', eyeGlow: '#fef08a' },
      { body: '#be123c', belly: '#fecdd3', scale: '#fbbf24', eyeGlow: '#fef08a' },
    ],
    finishBg: '#fde047',
    startBg: '#bbf7d0',
    boardBg: '#fffbeb',
  },
  snakes_jungle: {
    tilePalette: ['#d9f99d', '#bbf7d0', '#fef08a', '#ecfccb', '#dcfce7'],
    tileTextColor: '#14532d',
    tileBorder: 'rgba(6,78,59,0.4)',
    ladderRail: '#5c3612',
    ladderRailHighlight: '#a16207',
    ladderRung: '#ca8a04',
    snakePalettes: [
      { body: '#15803d', belly: '#bbf7d0', scale: '#facc15', eyeGlow: '#fef08a' },
      { body: '#b45309', belly: '#fde68a', scale: '#ef4444', eyeGlow: '#fef08a' },
      { body: '#0f766e', belly: '#99f6e4', scale: '#fbbf24', eyeGlow: '#ffffff' },
      { body: '#991b1b', belly: '#fecaca', scale: '#f59e0b', eyeGlow: '#fef08a' },
      { body: '#4d7c0f', belly: '#ecfccb', scale: '#fde047', eyeGlow: '#ffffff' },
    ],
    finishBg: '#facc15',
    startBg: '#86efac',
    boardBg: '#14532d',
  },
  snakes_frost: {
    tilePalette: ['#e0f2fe', '#dbeafe', '#f0f9ff', '#cffafe', '#e2e8f0'],
    tileTextColor: '#0c4a6e',
    tileBorder: 'rgba(56,189,248,0.48)',
    ladderRail: '#0284c7',
    ladderRailHighlight: '#bae6fd',
    ladderRung: '#7dd3fc',
    snakePalettes: [
      { body: '#0369a1', belly: '#e0f2fe', scale: '#7dd3fc', eyeGlow: '#ffffff' },
      { body: '#4f46e5', belly: '#c7d2fe', scale: '#bae6fd', eyeGlow: '#fef08a' },
      { body: '#0e7490', belly: '#cffafe', scale: '#f8fafc', eyeGlow: '#bae6fd' },
      { body: '#be123c', belly: '#ffe4e6', scale: '#e0f2fe', eyeGlow: '#ffffff' },
      { body: '#1d4ed8', belly: '#dbeafe', scale: '#67e8f9', eyeGlow: '#ffffff' },
    ],
    finishBg: '#7dd3fc',
    startBg: '#bae6fd',
    boardBg: '#0c4a6e',
  },
  snakes_crypt: {
    tilePalette: ['#27272a', '#1f2937', '#2e1f1f', '#1c1917', '#262626'],
    tileTextColor: '#e2d7be',
    tileBorder: 'rgba(153,27,27,0.52)',
    ladderRail: '#57534e',
    ladderRailHighlight: '#a8a29e',
    ladderRung: '#d97706',
    snakePalettes: [
      { body: '#b91c1c', belly: '#fca5a5', scale: '#fbbf24', eyeGlow: '#ef4444' },
      { body: '#4d7c0f', belly: '#bef264', scale: '#fde047', eyeGlow: '#bef264' },
      { body: '#7e22ce', belly: '#e9d5ff', scale: '#f87171', eyeGlow: '#facc15' },
      { body: '#9a3412', belly: '#fdba74', scale: '#d6c6a5', eyeGlow: '#fde047' },
      { body: '#374151', belly: '#e5e7eb', scale: '#ef4444', eyeGlow: '#f87171' },
    ],
    finishBg: '#991b1b',
    startBg: '#365314',
    boardBg: '#0f0d0f',
  },
  snakes_space: {
    tilePalette: ['#0f172a', '#172554', '#1e1b4b', '#0c1f3a', '#162447'],
    tileTextColor: '#bae6fd',
    tileBorder: 'rgba(56,189,248,0.45)',
    ladderRail: '#0284c7',
    ladderRailHighlight: '#67e8f9',
    ladderRung: '#22d3ee',
    snakePalettes: [
      { body: '#db2777', belly: '#fbcfe8', scale: '#22d3ee', eyeGlow: '#67e8f9' },
      { body: '#9333ea', belly: '#e9d5ff', scale: '#facc15', eyeGlow: '#a5f3fc' },
      { body: '#0891b2', belly: '#cffafe', scale: '#f472b6', eyeGlow: '#fde047' },
      { body: '#ea580c', belly: '#fed7aa', scale: '#38bdf8', eyeGlow: '#ffffff' },
      { body: '#2563eb', belly: '#bfdbfe', scale: '#c084fc', eyeGlow: '#67e8f9' },
    ],
    finishBg: '#0284c7',
    startBg: '#065f46',
    boardBg: '#070f1d',
  },
  snakes_alpine: {
    tilePalette: ['#e2e8f0', '#cbd5e1', '#f1f5f9', '#dbeafe', '#e7e5e4'],
    tileTextColor: '#1e293b',
    tileBorder: 'rgba(71,85,105,0.45)',
    ladderRail: '#475569',
    ladderRailHighlight: '#cbd5e1',
    ladderRung: '#f59e0b',
    snakePalettes: [
      { body: '#b91c1c', belly: '#fecaca', scale: '#f8fafc', eyeGlow: '#fde047' },
      { body: '#0f766e', belly: '#99f6e4', scale: '#e2e8f0', eyeGlow: '#ffffff' },
      { body: '#1d4ed8', belly: '#bfdbfe', scale: '#fbbf24', eyeGlow: '#ffffff' },
      { body: '#9a3412', belly: '#fed7aa', scale: '#f8fafc', eyeGlow: '#fef08a' },
      { body: '#4338ca', belly: '#c7d2fe', scale: '#38bdf8', eyeGlow: '#ffffff' },
    ],
    finishBg: '#fbbf24',
    startBg: '#86efac',
    boardBg: '#1e293b',
  },
};

const STACK_OFFSETS: Record<number, Array<[number, number]>> = {
  1: [[0, 0]],
  2: [
    [-0.18, -0.08],
    [0.18, 0.1],
  ],
  3: [
    [0, -0.18],
    [-0.2, 0.16],
    [0.2, 0.16],
  ],
  4: [
    [-0.2, -0.18],
    [0.2, -0.18],
    [-0.2, 0.18],
    [0.2, 0.18],
  ],
};

function cellToPct(row: number, col: number) {
  return {
    x: (col + 0.5) * 10,
    y: (row + 0.5) * 10,
  };
}

const SNAKE_HEAD_NUMS = Object.keys(SNAKES_LADDERS_SNAKES).map(Number);

const SnakesBoardComponent: React.FC<SnakesBoardProps> = ({
  activeColors,
  tokens,
  turnColor,
  movableTokenIds,
  canSelectToken,
  onSelectToken,
  stepAnim,
  themeId = 'snakes_classic',
  themeConfig = null,
  boardMaxWidth,
}) => {
  const skinKey = SNAKES_SKINS[themeId] ? themeId : 'snakes_classic';
  const skin = SNAKES_SKINS[skinKey];
  const visuals = useMemo(() => getArenaThemeVisuals(themeId, themeConfig), [themeId, themeConfig]);

  // Live random snake movement surge across different snakes on the board
  const [roamingSnakeHead, setRoamingSnakeHead] = useState<number>(() => SNAKE_HEAD_NUMS[0]);
  useEffect(() => {
    const pickNext = () => {
      const idx = Math.floor(Math.random() * SNAKE_HEAD_NUMS.length);
      setRoamingSnakeHead(SNAKE_HEAD_NUMS[idx]);
    };
    const timer = window.setInterval(pickNext, 3200);
    return () => window.clearInterval(timer);
  }, []);

  // Also surge the snake being slid down during active step animation
  const animCurSq = stepAnim ? stepAnim.stepPath[stepAnim.currentStepIdx] : null;
  const animPrevSq = stepAnim && stepAnim.currentStepIdx > 0 ? stepAnim.stepPath[stepAnim.currentStepIdx - 1] : null;
  const bittenSnakeHead =
    animPrevSq && (SNAKES_LADDERS_SNAKES as Record<number, number>)[animPrevSq] === animCurSq ? animPrevSq : null;

  // Build 100 cells in row-major CSS Grid order (row 0..9, col 0..9)
  const gridCells = useMemo(() => {
    const map = new Map<string, number>();
    for (let sq = 1; sq <= 100; sq += 1) {
      const { row, col } = getSnakeCellCoords(sq);
      map.set(`${row},${col}`, sq);
    }
    const cells: Array<{ row: number; col: number; sq: number; bg: string }> = [];
    for (let row = 0; row < 10; row += 1) {
      for (let col = 0; col < 10; col += 1) {
        const sq = map.get(`${row},${col}`) || 1;
        const bg = skin.tilePalette[(sq - 1 + row) % skin.tilePalette.length];
        cells.push({ row, col, sq, bg });
      }
    }
    return cells;
  }, [skin.tilePalette]);

  const ladderLines = useMemo(() => {
    return Object.entries(SNAKES_LADDERS_LADDERS).map(([fromStr, toNum]) => {
      const fromSq = Number(fromStr);
      const from = cellToPct(getSnakeCellCoords(fromSq).row, getSnakeCellCoords(fromSq).col);
      const to = cellToPct(getSnakeCellCoords(toNum).row, getSnakeCellCoords(toNum).col);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * 1.55;
      const ny = (dx / len) * 1.55;
      const rungCount = Math.max(3, Math.floor(len / 5.2));
      const rungs: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
      for (let i = 1; i < rungCount; i += 1) {
        const t = i / rungCount;
        const cx = from.x + dx * t;
        const cy = from.y + dy * t;
        rungs.push({
          x1: cx - nx,
          y1: cy - ny,
          x2: cx + nx,
          y2: cy + ny,
        });
      }
      return { fromSq, toNum, from, to, nx, ny, rungs };
    });
  }, []);

  const snakeCurves = useMemo(() => {
    return Object.entries(SNAKES_LADDERS_SNAKES).map(([headStr, tailNum], idx) => {
      const headSq = Number(headStr);
      const h = cellToPct(getSnakeCellCoords(headSq).row, getSnakeCellCoords(headSq).col);
      const t = cellToPct(getSnakeCellCoords(tailNum).row, getSnakeCellCoords(tailNum).col);
      const dx = t.x - h.x;
      const dy = t.y - h.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const amp = Math.min(10.5, Math.max(5.2, len * 0.2)) * (idx % 2 === 0 ? 1 : -1);
      const c1x = h.x + dx * 0.31 + nx * amp;
      const c1y = h.y + dy * 0.31 + ny * amp;
      const c2x = h.x + dx * 0.69 - nx * amp;
      const c2y = h.y + dy * 0.69 - ny * amp;
      const d = `M ${h.x} ${h.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${t.x} ${t.y}`;
      // Head orientation pointing slightly opposite to outgoing curve tangent
      const headAngleDeg = (Math.atan2(h.y - c1y, h.x - c1x) * 180) / Math.PI + 90;
      const palette = skin.snakePalettes[idx % skin.snakePalettes.length];
      return {
        headSq,
        tailNum,
        h,
        t,
        d,
        headAngleDeg,
        palette,
        animDelaySec: -((idx * 0.85) % 4.4),
        animDurSec: 3.7 + (idx % 3) * 0.65,
      };
    });
  }, [skin.snakePalettes]);

  const positionedPawns = useMemo(() => {
    const raw = activeColors.map((color, idx) => {
      const isAnimating = Boolean(stepAnim && stepAnim.color === color && stepAnim.tokenIndex === 0);
      const sq = isAnimating
        ? stepAnim!.stepPath[stepAnim!.currentStepIdx]
        : Number(tokens[color]?.[0] ?? 0);
      const coords =
        sq <= 0
          ? { row: 9.2, col: Math.min(0.65, 0.15 + idx * 0.08) }
          : getSnakeCellCoords(sq);
      const isMovable = canSelectToken && color === turnColor && movableTokenIds.includes(0);
      return {
        color,
        sq,
        row: coords.row,
        col: coords.col,
        isAnimating,
        isMovable,
      };
    });

    const groups = new Map<number, typeof raw>();
    for (const p of raw) {
      const list = groups.get(p.sq) || [];
      list.push(p);
      groups.set(p.sq, list);
    }

    return raw.map((item) => {
      const group = groups.get(item.sq) || [item];
      if (group.length <= 1 || item.sq <= 0) {
        return { ...item, offsetX: 0, offsetY: 0, scale: 1 };
      }
      const idx = group.indexOf(item);
      const presets = STACK_OFFSETS[Math.min(4, group.length)] || STACK_OFFSETS[4];
      const [ox, oy] = presets[idx % presets.length];
      return {
        ...item,
        offsetX: ox,
        offsetY: oy,
        scale: group.length >= 3 ? 0.72 : 0.84,
      };
    });
  }, [activeColors, canSelectToken, movableTokenIds, stepAnim, tokens, turnColor]);

  return (
    <div
      className={`relative w-full aspect-square shrink-0 rounded-2xl p-1.5 sm:p-2 shadow-[0_18px_42px_rgba(0,0,0,0.7)] select-none ${
        visuals.isClassic ? 'bg-gradient-to-br from-amber-500 via-yellow-300 to-amber-600' : visuals.boardFrameClass
      }`}
      style={{
        borderColor: visuals.boardBorderColor,
        maxWidth: boardMaxWidth || 'min(90vw, 440px, calc(100dvh - 265px))',
      }}
    >
      <div
        className="relative w-full h-full rounded-xl overflow-hidden border-2"
        style={{ borderColor: visuals.boardBorderColor, backgroundColor: skin.boardBg }}
      >
        {/* 10x10 Board Squares */}
        <div className="w-full h-full grid grid-cols-10 grid-rows-10">
          {gridCells.map((cell) => {
            const ladderTo = (SNAKES_LADDERS_LADDERS as Record<number, number>)[cell.sq];
            const snakeTo = (SNAKES_LADDERS_SNAKES as Record<number, number>)[cell.sq];
            const isFinish = cell.sq === 100;
            const isStart = cell.sq === 1;
            const cellBg = isFinish ? skin.finishBg : isStart ? skin.startBg : cell.bg;
            return (
              <div
                key={cell.sq}
                className="relative flex flex-col items-start justify-start p-0.5 leading-none"
                style={{
                  backgroundColor: cellBg,
                  border: `0.5px solid ${skin.tileBorder}`,
                }}
              >
                <span
                  className="text-[9px] sm:text-[11px] font-black"
                  style={{
                    color: isFinish
                      ? '#1e293b'
                      : ladderTo
                        ? '#15803d'
                        : snakeTo
                          ? '#dc2626'
                          : skin.tileTextColor,
                  }}
                >
                  {cell.sq}
                </span>
                {isFinish && (
                  <Crown className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-900 absolute bottom-0.5 right-0.5" />
                )}
                {isStart && (
                  <span className="text-[7px] font-extrabold text-emerald-900 absolute bottom-0.5 right-0.5">
                    START
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* SVG Realistic 3D Ladders & Living Slithering Snakes */}
        <svg
          viewBox="0 0 100 100"
          className="absolute inset-0 w-full h-full pointer-events-none z-10 overflow-visible"
        >
          {/* Realistic Shaded Ladders */}
          {ladderLines.map((l) => (
            <g key={`lad-${l.fromSq}`} opacity="0.95">
              {/* Drop Shadow */}
              <line
                x1={l.from.x - l.nx + 0.5}
                y1={l.from.y - l.ny + 0.6}
                x2={l.to.x - l.nx + 0.5}
                y2={l.to.y - l.ny + 0.6}
                stroke="rgba(0,0,0,0.35)"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              <line
                x1={l.from.x + l.nx + 0.5}
                y1={l.from.y + l.ny + 0.6}
                x2={l.to.x + l.nx + 0.5}
                y2={l.to.y + l.ny + 0.6}
                stroke="rgba(0,0,0,0.35)"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              {/* Main Rails */}
              <line
                x1={l.from.x - l.nx}
                y1={l.from.y - l.ny}
                x2={l.to.x - l.nx}
                y2={l.to.y - l.ny}
                stroke={skin.ladderRail}
                strokeWidth="1.35"
                strokeLinecap="round"
              />
              <line
                x1={l.from.x + l.nx}
                y1={l.from.y + l.ny}
                x2={l.to.x + l.nx}
                y2={l.to.y + l.ny}
                stroke={skin.ladderRail}
                strokeWidth="1.35"
                strokeLinecap="round"
              />
              {/* Highlight Rails */}
              <line
                x1={l.from.x - l.nx}
                y1={l.from.y - l.ny}
                x2={l.to.x - l.nx}
                y2={l.to.y - l.ny}
                stroke={skin.ladderRailHighlight}
                strokeWidth="0.45"
                strokeLinecap="round"
              />
              <line
                x1={l.from.x + l.nx}
                y1={l.from.y + l.ny}
                x2={l.to.x + l.nx}
                y2={l.to.y + l.ny}
                stroke={skin.ladderRailHighlight}
                strokeWidth="0.45"
                strokeLinecap="round"
              />
              {/* Rungs */}
              {l.rungs.map((r, i) => (
                <g key={i}>
                  <line
                    x1={r.x1}
                    y1={r.y1 + 0.35}
                    x2={r.x2}
                    y2={r.y2 + 0.35}
                    stroke="rgba(0,0,0,0.3)"
                    strokeWidth="1.05"
                    strokeLinecap="round"
                  />
                  <line
                    x1={r.x1}
                    y1={r.y1}
                    x2={r.x2}
                    y2={r.y2}
                    stroke={skin.ladderRung}
                    strokeWidth="0.95"
                    strokeLinecap="round"
                  />
                </g>
              ))}
            </g>
          ))}

          {/* Realistic Multi-Layered Animated Snakes */}
          {snakeCurves.map((s) => {
            const isSurging = bittenSnakeHead === s.headSq || roamingSnakeHead === s.headSq;
            return (
              <g
                key={`snk-${s.headSq}`}
                className={isSurging ? 'animate-snake-surge' : 'animate-snake-slither'}
                style={{
                  animationDelay: isSurging ? '0s' : `${s.animDelaySec}s`,
                  animationDuration: isSurging ? '1.1s' : `${s.animDurSec}s`,
                }}
              >
                {/* Ground Shadow */}
                <path
                  d={s.d}
                  fill="none"
                  stroke="rgba(0,0,0,0.38)"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  transform="translate(0.55, 0.7)"
                />
                {/* Outer Dark Outline */}
                <path
                  d={s.d}
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth="3.1"
                  strokeLinecap="round"
                />
                {/* Main Muscular Serpent Body */}
                <path
                  d={s.d}
                  fill="none"
                  stroke={s.palette.body}
                  strokeWidth="2.45"
                  strokeLinecap="round"
                />
                {/* Dorsal Scale Diamonds / Rings */}
                <path
                  d={s.d}
                  fill="none"
                  stroke={s.palette.scale}
                  strokeWidth="1.45"
                  strokeDasharray="1.4 2.1"
                  strokeLinecap="round"
                />
                {/* Belly Sheen Highlight */}
                <path
                  d={s.d}
                  fill="none"
                  stroke={s.palette.belly}
                  strokeWidth="0.55"
                  strokeDasharray="2.5 1.8"
                  strokeLinecap="round"
                  opacity="0.72"
                />

                {/* Tapered Tail Tip */}
                <circle cx={s.t.x} cy={s.t.y} r="0.9" fill={s.palette.belly} stroke="#0f172a" strokeWidth="0.35" />

                {/* Sculpted Teardrop Snake Head + Glowing Eyes + Flicking Forked Tongue */}
                <g transform={`translate(${s.h.x}, ${s.h.y}) rotate(${s.headAngleDeg})`}>
                  {/* Flicking Forked Red Tongue */}
                  <path
                    d="M 0 -2.4 L 0 -4.1 M 0 -3.8 L -0.75 -4.8 M 0 -3.8 L 0.75 -4.8"
                    stroke="#ef4444"
                    strokeWidth="0.48"
                    strokeLinecap="round"
                    fill="none"
                    className="animate-snake-tongue"
                  />
                  {/* Viper/Cobra Head Shape */}
                  <path
                    d="M 0 -2.9 C 1.8 -2.5 2.5 -0.8 2.1 1.1 C 1.7 2.2 -1.7 2.2 -2.1 1.1 C -2.5 -0.8 -1.8 -2.5 0 -2.9 Z"
                    fill={s.palette.body}
                    stroke="#0f172a"
                    strokeWidth="0.5"
                  />
                  {/* Snout Crest */}
                  <ellipse cx="0" cy="-0.4" rx="1.15" ry="1.35" fill={s.palette.scale} opacity="0.55" />
                  {/* Glossy Eyes with Slit Pupils */}
                  <circle cx="-0.95" cy="-1.0" r="0.62" fill={s.palette.eyeGlow} stroke="#0f172a" strokeWidth="0.2" />
                  <circle cx="0.95" cy="-1.0" r="0.62" fill={s.palette.eyeGlow} stroke="#0f172a" strokeWidth="0.2" />
                  <ellipse cx="-0.95" cy="-1.0" rx="0.18" ry="0.45" fill="#0f172a" />
                  <ellipse cx="0.95" cy="-1.0" rx="0.18" ry="0.45" fill="#0f172a" />
                </g>
              </g>
            );
          })}
        </svg>

        {/* Animated Player Pawns */}
        {positionedPawns.map((p) => {
          const meta = COLOR_META[p.color] || COLOR_META.blue;
          const xPct = (p.col + p.offsetX) * 100;
          const yPct = (p.row + p.offsetY) * 100;
          return (
            <button
              key={`snk-pawn-${p.color}`}
              type="button"
              disabled={!p.isMovable}
              onClick={() => {
                if (p.isMovable) onSelectToken(0);
              }}
              aria-label={`${p.color} pawn at square ${p.sq}`}
              style={{
                top: 0,
                left: 0,
                width: '10%',
                height: '10%',
                transform: `translate3d(${xPct}%, ${yPct}%, 0)`,
                transition: 'transform 130ms linear',
              }}
              className={`absolute flex items-center justify-center focus:outline-none ${
                p.isAnimating ? 'z-40' : p.isMovable ? 'z-30 cursor-pointer' : 'z-20 cursor-default'
              }`}
            >
              {p.isMovable && (
                <span className="absolute -inset-1 rounded-full border-2 border-amber-400 bg-amber-300/35 animate-ping pointer-events-none" />
              )}
              <div
                className="w-[74%] h-[74%] rounded-full border-2 border-white shadow-lg flex items-center justify-center"
                style={{
                  backgroundColor: meta.hex,
                  boxShadow: `0 3px 6px rgba(0,0,0,0.45), inset 0 2px 3px ${meta.lightHex}`,
                  transform: `scale(${p.isAnimating ? p.scale * 1.18 : p.scale})`,
                }}
              >
                <span className="w-2 h-2 rounded-full bg-white/80" />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const SnakesBoard = React.memo(SnakesBoardComponent);
