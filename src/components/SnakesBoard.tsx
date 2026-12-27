import React, { useMemo } from 'react';
import { Crown } from 'lucide-react';
import { COLOR_META } from '../../shared/ludoCore.js';
import {
  SNAKES_LADDERS_LADDERS,
  SNAKES_LADDERS_SNAKES,
  getSnakeCellCoords,
} from '../../shared/snakesLaddersCore.js';
import type { PlayerColor, StepAnimationState } from '../types/game';

interface SnakesBoardProps {
  activeColors: PlayerColor[];
  tokens: Record<PlayerColor, number[]>;
  turnColor: PlayerColor;
  movableTokenIds: number[];
  canSelectToken: boolean;
  onSelectToken: (tokenIndex: number) => void;
  stepAnim: StepAnimationState | null;
  boardMaxWidth?: string;
}

const TILE_PALETTE = [
  '#fef3c7', // soft cream-gold
  '#dbeafe', // sky tint
  '#dcfce7', // mint tint
  '#fce7f3', // rose tint
  '#ede9fe', // lavender tint
];

const SNAKE_COLORS = [
  { body: '#ef4444', stripe: '#fde047' },
  { body: '#9333ea', stripe: '#f472b6' },
  { body: '#059669', stripe: '#a7f3d0' },
  { body: '#ea580c', stripe: '#fef08a' },
  { body: '#0284c7', stripe: '#bae6fd' },
  { body: '#dc2626', stripe: '#fed7aa' },
];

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

const SnakesBoardComponent: React.FC<SnakesBoardProps> = ({
  activeColors,
  tokens,
  turnColor,
  movableTokenIds,
  canSelectToken,
  onSelectToken,
  stepAnim,
  boardMaxWidth,
}) => {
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
        const bg = TILE_PALETTE[(sq - 1 + row) % TILE_PALETTE.length];
        cells.push({ row, col, sq, bg });
      }
    }
    return cells;
  }, []);

  const ladderLines = useMemo(() => {
    return Object.entries(SNAKES_LADDERS_LADDERS).map(([fromStr, toNum]) => {
      const fromSq = Number(fromStr);
      const from = cellToPct(getSnakeCellCoords(fromSq).row, getSnakeCellCoords(fromSq).col);
      const to = cellToPct(getSnakeCellCoords(toNum).row, getSnakeCellCoords(toNum).col);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * 1.45;
      const ny = (dx / len) * 1.45;
      const rungCount = Math.max(3, Math.floor(len / 5.5));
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
      const amp = Math.min(9, Math.max(4.5, len * 0.16)) * (idx % 2 === 0 ? 1 : -1);
      const c1x = h.x + dx * 0.33 + nx * amp;
      const c1y = h.y + dy * 0.33 + ny * amp;
      const c2x = h.x + dx * 0.68 - nx * amp;
      const c2y = h.y + dy * 0.68 - ny * amp;
      const d = `M ${h.x} ${h.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${t.x} ${t.y}`;
      const palette = SNAKE_COLORS[idx % SNAKE_COLORS.length];
      return { headSq, tailNum, h, t, d, palette };
    });
  }, []);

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
      className="relative w-full aspect-square shrink-0 rounded-2xl p-1.5 sm:p-2 bg-gradient-to-br from-amber-500 via-yellow-300 to-amber-600 shadow-[0_18px_42px_rgba(0,0,0,0.68)] select-none"
      style={{
        maxWidth: boardMaxWidth || 'min(90vw, 440px, calc(100dvh - 265px))',
      }}
    >
      <div className="relative w-full h-full rounded-xl overflow-hidden border-2 border-amber-900/70 bg-amber-50">
        {/* 10x10 Board Squares */}
        <div className="w-full h-full grid grid-cols-10 grid-rows-10">
          {gridCells.map((cell) => {
            const ladderTo = (SNAKES_LADDERS_LADDERS as Record<number, number>)[cell.sq];
            const snakeTo = (SNAKES_LADDERS_SNAKES as Record<number, number>)[cell.sq];
            return (
              <div
                key={cell.sq}
                className="relative border-[0.5px] border-slate-400/45 flex flex-col items-start justify-start p-0.5 leading-none"
                style={{
                  backgroundColor:
                    cell.sq === 100
                      ? '#fde047'
                      : cell.sq === 1
                        ? '#bbf7d0'
                        : cell.bg,
                }}
              >
                <span
                  className={`text-[9px] sm:text-[11px] font-black ${
                    cell.sq === 100
                      ? 'text-amber-900'
                      : ladderTo
                        ? 'text-emerald-800'
                        : snakeTo
                          ? 'text-rose-800'
                          : 'text-slate-700'
                  }`}
                >
                  {cell.sq}
                </span>
                {cell.sq === 100 && (
                  <Crown className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-800 absolute bottom-0.5 right-0.5" />
                )}
                {cell.sq === 1 && (
                  <span className="text-[7px] font-extrabold text-emerald-800 absolute bottom-0.5 right-0.5">
                    START
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* SVG Ladders & Snakes Layer */}
        <svg
          viewBox="0 0 100 100"
          className="absolute inset-0 w-full h-full pointer-events-none z-10"
        >
          {/* Wooden Ladders */}
          {ladderLines.map((l) => (
            <g key={`lad-${l.fromSq}`} opacity="0.92">
              <line
                x1={l.from.x - l.nx}
                y1={l.from.y - l.ny}
                x2={l.to.x - l.nx}
                y2={l.to.y - l.ny}
                stroke="#78350f"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
              <line
                x1={l.from.x + l.nx}
                y1={l.from.y + l.ny}
                x2={l.to.x + l.nx}
                y2={l.to.y + l.ny}
                stroke="#78350f"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
              {l.rungs.map((r, i) => (
                <line
                  key={i}
                  x1={r.x1}
                  y1={r.y1}
                  x2={r.x2}
                  y2={r.y2}
                  stroke="#d97706"
                  strokeWidth="0.9"
                  strokeLinecap="round"
                />
              ))}
            </g>
          ))}

          {/* Colorful S-Curve Snakes */}
          {snakeCurves.map((s) => (
            <g key={`snk-${s.headSq}`} opacity="0.94">
              <path
                d={s.d}
                fill="none"
                stroke="rgba(0,0,0,0.28)"
                strokeWidth="2.9"
                strokeLinecap="round"
              />
              <path
                d={s.d}
                fill="none"
                stroke={s.palette.body}
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path
                d={s.d}
                fill="none"
                stroke={s.palette.stripe}
                strokeWidth="1.15"
                strokeDasharray="1.8 2.2"
                strokeLinecap="round"
              />
              {/* Snake Head & Eyes */}
              <circle cx={s.h.x} cy={s.h.y} r="2.2" fill={s.palette.body} stroke="#0f172a" strokeWidth="0.45" />
              <circle cx={s.h.x - 0.7} cy={s.h.y - 0.5} r="0.52" fill="#ffffff" />
              <circle cx={s.h.x + 0.7} cy={s.h.y - 0.5} r="0.52" fill="#ffffff" />
              <circle cx={s.h.x - 0.7} cy={s.h.y - 0.5} r="0.24" fill="#0f172a" />
              <circle cx={s.h.x + 0.7} cy={s.h.y - 0.5} r="0.24" fill="#0f172a" />
              {/* Tail tip */}
              <circle cx={s.t.x} cy={s.t.y} r="0.85" fill={s.palette.stripe} />
            </g>
          ))}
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
