import React, { useEffect, useState } from 'react';
import type { PlayerColor } from '../types/game';

interface Dice3DProps {
  value: number | null;
  rolling: boolean;
  canRoll: boolean;
  isActive: boolean;
  color: PlayerColor;
  onRoll: () => void;
}

const PIP_LAYOUTS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

const TUMBLE_FACES = [2, 5, 3, 4, 1, 6];

const COLOR_DOT_HEX: Record<PlayerColor, string> = {
  red: '#dc2626',
  green: '#16a34a',
  yellow: '#ca8a04',
  blue: '#1d4ed8',
  purple: '#9333ea',
  orange: '#ea580c',
  pink: '#db2777',
  cyan: '#0891b2',
};

export const Dice3D: React.FC<Dice3DProps> = ({
  value,
  rolling,
  canRoll,
  isActive,
  color,
  onRoll,
}) => {
  const [tumbleIdx, setTumbleIdx] = useState(0);

  useEffect(() => {
    if (!rolling) return;
    const id = window.setInterval(() => {
      setTumbleIdx((i) => (i + 1) % TUMBLE_FACES.length);
    }, 65);
    return () => window.clearInterval(id);
  }, [rolling]);

  const displayVal = rolling ? TUMBLE_FACES[tumbleIdx] : (value ?? 1);
  const pips = PIP_LAYOUTS[displayVal] || PIP_LAYOUTS[1];

  return (
    <button
      type="button"
      onClick={() => {
        if (canRoll) onRoll();
      }}
      disabled={!canRoll}
      aria-label={canRoll ? 'Roll dice' : 'Dice'}
      className={`relative w-10 h-10 sm:w-13 sm:h-13 rounded-xl flex items-center justify-center transition-all duration-150 ${
        isActive
          ? canRoll
            ? 'bg-gradient-to-b from-amber-300 to-amber-500 ring-2 ring-yellow-200 shadow-[0_0_18px_rgba(250,204,21,0.75)] cursor-pointer hover:scale-105 active:scale-95'
            : 'bg-gradient-to-b from-blue-600 to-blue-900 ring-2 ring-amber-300/80'
          : 'bg-blue-950/60 border border-blue-400/25 opacity-60 cursor-default'
      }`}
    >
      {/* Inner 3D White Die */}
      <div
        className={`w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-gradient-to-br from-white via-slate-50 to-slate-200 border border-slate-300 shadow-[inset_0_-2px_4px_rgba(0,0,0,0.18),0_3px_5px_rgba(0,0,0,0.35)] p-1.5 grid grid-cols-3 grid-rows-3 gap-0.5 ${
          rolling ? 'animate-dice-roll' : ''
        }`}
      >
        {Array.from({ length: 9 }).map((_, idx) => {
          const hasPip = pips.includes(idx);
          return (
            <span key={idx} className="flex items-center justify-center">
              {hasPip && (
                <span
                  className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shadow-inner"
                  style={{
                    backgroundColor: displayVal === 6 || displayVal === 1 ? COLOR_DOT_HEX[color] : '#1e293b',
                  }}
                />
              )}
            </span>
          );
        })}
      </div>

      {/* Tap prompt indicator when it's your turn to roll */}
      {canRoll && !rolling && (
        <span className="absolute -bottom-2 px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[9px] font-extrabold tracking-wide uppercase shadow">
          ROLL
        </span>
      )}
    </button>
  );
};
