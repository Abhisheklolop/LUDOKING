import type { PlayerColor } from '../types/game';
import jungleBg from '../assets/themes/jungle-bg.jpg';
import frostBg from '../assets/themes/frost-bg.jpg';
import cryptBg from '../assets/themes/crypt-bg.jpg';
import spaceBg from '../assets/themes/space-bg.jpg';
import alpineBg from '../assets/themes/alpine-bg.jpg';
import jungleBoard from '../assets/themes/jungle-board.jpg';
import frostBoard from '../assets/themes/frost-board.jpg';
import cryptBoard from '../assets/themes/crypt-board.jpg';
import spaceBoard from '../assets/themes/space-board.jpg';
import alpineBoard from '../assets/themes/alpine-board.jpg';

export interface ArenaThemeVisuals {
  id: string;
  isClassic: boolean;
  isDarkTrack: boolean;
  backdropUrl?: string;
  boardArtUrl?: string;
  boardInset?: { top: number; right: number; bottom: number; left: number };
  yardSlots?: Record<'red' | 'green' | 'yellow' | 'blue', Array<[number, number]>>;
  arenaBgClass: string;
  boardFrameClass: string;
  boardBorderColor: string;
  boardBgClass: string;
  podFrameClass: string;
  podActiveClass: string;
  emptySeatClass: string;
  hudBtnClass: string;
  giftBtnClass: string;
  diceBadgeClass: string;
  trackLightBg: string;
  trackBorderColor: string;
  safeStarColor: string;
  safeMarkerKind: 'star' | 'frost' | 'skull' | 'cyber' | 'alpine';
  pawnStyle: 'classic' | 'tiki' | 'frost' | 'crypt' | 'space' | 'alpine';
  centerEmblem: 'classic' | 'aztec' | 'aztec-frost' | 'crypt-skull' | 'cyber-skull' | 'alpine-crest';
  yardColors: Record<'red' | 'green' | 'yellow' | 'blue', { bg: string; inner: string; pattern?: string; trackBg: string; accent: string }>;
}

const CLASSIC_YARDS: ArenaThemeVisuals['yardColors'] = {
  red: { bg: '#dc2626', inner: '#b91c1c', trackBg: '#ef4444', accent: '#fca5a5' },
  green: { bg: '#16a34a', inner: '#15803d', trackBg: '#22c55e', accent: '#86efac' },
  yellow: { bg: '#eab308', inner: '#ca8a04', trackBg: '#facc15', accent: '#fef08a' },
  blue: { bg: '#2563eb', inner: '#1d4ed8', trackBg: '#3b82f6', accent: '#93c5fd' },
};

const THEME_MAP: Record<string, ArenaThemeVisuals> = {
  classic: {
    id: 'classic',
    isClassic: true,
    isDarkTrack: false,
    arenaBgClass: 'ludo-royal-bg ludo-royal-pattern',
    boardFrameClass: 'ludo-gold-frame',
    boardBorderColor: '#f7c331',
    boardBgClass: 'bg-white',
    podFrameClass: 'ludo-pod-frame',
    podActiveClass: 'ludo-pod-active scale-[1.02]',
    emptySeatClass: 'rounded-2xl border border-blue-400/20 bg-blue-950/35 text-blue-200/50',
    hudBtnClass: 'ludo-pod-frame text-amber-300',
    giftBtnClass: 'bg-gradient-to-b from-orange-400 to-red-600 hover:from-orange-300 hover:to-red-500 border-amber-300 text-white',
    diceBadgeClass: 'bg-slate-950/90 text-amber-300 border-amber-400/60',
    trackLightBg: '#ffffff',
    trackBorderColor: '#94a3b8',
    safeStarColor: '#94a3b8',
    safeMarkerKind: 'star',
    pawnStyle: 'classic',
    centerEmblem: 'classic',
    yardColors: CLASSIC_YARDS,
  },
  emerald: {
    id: 'emerald',
    isClassic: false,
    isDarkTrack: false,
    arenaBgClass: 'ludo-royal-bg ludo-royal-pattern',
    boardFrameClass: 'ludo-gold-frame',
    boardBorderColor: '#34d399',
    boardBgClass: 'bg-emerald-50',
    podFrameClass: 'ludo-pod-frame',
    podActiveClass: 'ludo-pod-active scale-[1.02]',
    emptySeatClass: 'rounded-2xl border border-emerald-400/25 bg-emerald-950/40 text-emerald-200/60',
    hudBtnClass: 'ludo-pod-frame text-emerald-200',
    giftBtnClass: 'bg-gradient-to-b from-orange-400 to-red-600 hover:from-orange-300 hover:to-red-500 border-amber-300 text-white',
    diceBadgeClass: 'bg-slate-950/90 text-amber-300 border-emerald-400/60',
    trackLightBg: '#ecfdf5',
    trackBorderColor: '#6ee7b7',
    safeStarColor: '#10b981',
    safeMarkerKind: 'star',
    pawnStyle: 'classic',
    centerEmblem: 'classic',
    yardColors: CLASSIC_YARDS,
  },
  midnight: {
    id: 'midnight',
    isClassic: false,
    isDarkTrack: true,
    arenaBgClass: 'ludo-royal-bg ludo-royal-pattern',
    boardFrameClass: 'ludo-gold-frame',
    boardBorderColor: '#38bdf8',
    boardBgClass: 'bg-slate-900',
    podFrameClass: 'ludo-pod-frame',
    podActiveClass: 'ludo-pod-active scale-[1.02]',
    emptySeatClass: 'rounded-2xl border border-sky-400/25 bg-slate-950/55 text-sky-200/60',
    hudBtnClass: 'ludo-pod-frame text-sky-300',
    giftBtnClass: 'bg-gradient-to-b from-cyan-500 to-blue-700 border-sky-300 text-white',
    diceBadgeClass: 'bg-slate-950/95 text-sky-300 border-sky-400/70',
    trackLightBg: '#1e293b',
    trackBorderColor: '#334155',
    safeStarColor: '#38bdf8',
    safeMarkerKind: 'star',
    pawnStyle: 'classic',
    centerEmblem: 'classic',
    yardColors: CLASSIC_YARDS,
  },
  gold: {
    id: 'gold',
    isClassic: false,
    isDarkTrack: false,
    arenaBgClass: 'ludo-royal-bg ludo-royal-pattern',
    boardFrameClass: 'ludo-gold-frame',
    boardBorderColor: '#fbbf24',
    boardBgClass: 'bg-amber-50',
    podFrameClass: 'ludo-pod-frame',
    podActiveClass: 'ludo-pod-active scale-[1.02]',
    emptySeatClass: 'rounded-2xl border border-amber-400/30 bg-amber-950/40 text-amber-200/60',
    hudBtnClass: 'ludo-pod-frame text-amber-300',
    giftBtnClass: 'bg-gradient-to-b from-amber-400 to-orange-600 border-yellow-200 text-white',
    diceBadgeClass: 'bg-slate-950/90 text-amber-300 border-amber-400/70',
    trackLightBg: '#fffbeb',
    trackBorderColor: '#fcd34d',
    safeStarColor: '#d97706',
    safeMarkerKind: 'star',
    pawnStyle: 'classic',
    centerEmblem: 'classic',
    yardColors: CLASSIC_YARDS,
  },

  /* ==================== THE 5 PREMIUM ILLUSTRATED FULL-MATCH THEMES ==================== */
  jungle: {
    id: 'jungle',
    isClassic: false,
    isDarkTrack: false,
    backdropUrl: jungleBg,
    boardArtUrl: jungleBoard,
    boardInset: { top: 3.4, right: 3.4, bottom: 3.2, left: 3.5 },
    yardSlots: {
      red: [
        [1.52, 1.52],
        [1.52, 3.48],
        [3.42, 1.52],
        [3.42, 3.48],
      ],
      green: [
        [1.52, 10.60],
        [1.52, 12.52],
        [3.42, 10.60],
        [3.42, 12.52],
      ],
      yellow: [
        [10.36, 10.60],
        [10.36, 12.55],
        [12.26, 10.60],
        [12.26, 12.55],
      ],
      blue: [
        [10.34, 1.55],
        [10.34, 3.50],
        [12.24, 1.55],
        [12.24, 3.50],
      ],
    },
    arenaBgClass: 'theme-arena-jungle',
    boardFrameClass: 'theme-board-frame-jungle',
    boardBorderColor: '#9c672e',
    boardBgClass: 'bg-[#2a1a0d]',
    podFrameClass: 'theme-pod-jungle',
    podActiveClass: 'theme-pod-active-jungle scale-[1.02]',
    emptySeatClass: 'theme-empty-jungle text-amber-100/90',
    hudBtnClass: 'theme-hud-jungle text-amber-200',
    giftBtnClass: 'bg-gradient-to-b from-amber-700 to-stone-900 hover:brightness-110 border-amber-400/90 text-amber-100',
    diceBadgeClass: 'bg-[#3b210e]/95 text-amber-300 border-amber-400/75',
    trackLightBg: '#e8dcc0',
    trackBorderColor: '#a69470',
    safeStarColor: '#7c5d32',
    safeMarkerKind: 'star',
    pawnStyle: 'tiki',
    centerEmblem: 'aztec',
    yardColors: {
      red: { bg: '#c64f36', inner: '#a13923', trackBg: '#c94a38', accent: '#fca5a5' },
      green: { bg: '#3e8438', inner: '#2a6225', trackBg: '#3c8c38', accent: '#bef264' },
      yellow: { bg: '#d99e26', inner: '#b57f14', pattern: 'leopard', trackBg: '#e2ab2d', accent: '#fef08a' },
      blue: { bg: '#28749e', inner: '#1c5678', pattern: 'ripples', trackBg: '#2980b0', accent: '#bae6fd' },
    },
  },
  frost: {
    id: 'frost',
    isClassic: false,
    isDarkTrack: false,
    backdropUrl: frostBg,
    boardArtUrl: frostBoard,
    boardInset: { top: 2.2, right: 2.0, bottom: 2.2, left: 1.8 },
    yardSlots: {
      red: [
        [1.70, 1.42],
        [1.70, 3.35],
        [3.48, 1.42],
        [3.48, 3.35],
      ],
      green: [
        [1.70, 10.68],
        [1.70, 12.60],
        [3.48, 10.68],
        [3.48, 12.60],
      ],
      yellow: [
        [10.64, 10.62],
        [10.64, 12.60],
        [12.60, 10.62],
        [12.60, 12.60],
      ],
      blue: [
        [10.58, 1.58],
        [10.58, 3.48],
        [12.54, 1.58],
        [12.54, 3.48],
      ],
    },
    arenaBgClass: 'theme-arena-frost',
    boardFrameClass: 'theme-board-frame-frost',
    boardBorderColor: '#9bd4f0',
    boardBgClass: 'bg-[#12334d]',
    podFrameClass: 'theme-pod-frost',
    podActiveClass: 'theme-pod-active-frost scale-[1.02]',
    emptySeatClass: 'theme-empty-frost text-sky-100/90',
    hudBtnClass: 'theme-hud-frost text-sky-100',
    giftBtnClass: 'bg-gradient-to-b from-sky-700 to-slate-900 hover:brightness-110 border-sky-200 text-sky-50',
    diceBadgeClass: 'bg-[#12334d]/95 text-sky-200 border-sky-300/80',
    trackLightBg: '#dfedf6',
    trackBorderColor: '#93b7cc',
    safeStarColor: '#4e7e9e',
    safeMarkerKind: 'frost',
    pawnStyle: 'frost',
    centerEmblem: 'aztec-frost',
    yardColors: {
      red: { bg: '#bf4638', inner: '#983227', trackBg: '#c74d3d', accent: '#fed7d7' },
      green: { bg: '#2d7a47', inner: '#1f5a33', trackBg: '#348c52', accent: '#bbf7d0' },
      yellow: { bg: '#d69d2c', inner: '#b17e1b', pattern: 'leopard', trackBg: '#e0aa36', accent: '#fef3c7' },
      blue: { bg: '#266f9e', inner: '#195278', pattern: 'ripples', trackBg: '#2e84b8', accent: '#e0f2fe' },
    },
  },
  crypt: {
    id: 'crypt',
    isClassic: false,
    isDarkTrack: false,
    backdropUrl: cryptBg,
    boardArtUrl: cryptBoard,
    boardInset: { top: 3.6, right: 4.3, bottom: 3.8, left: 4.2 },
    yardSlots: {
      red: [
        [1.68, 1.45],
        [1.68, 3.40],
        [3.48, 1.45],
        [3.48, 3.40],
      ],
      green: [
        [1.68, 10.65],
        [1.68, 12.65],
        [3.48, 10.65],
        [3.48, 12.65],
      ],
      yellow: [
        [10.60, 10.72],
        [10.60, 12.65],
        [12.56, 10.72],
        [12.56, 12.65],
      ],
      blue: [
        [10.60, 1.68],
        [10.60, 3.58],
        [12.56, 1.68],
        [12.56, 3.58],
      ],
    },
    arenaBgClass: 'theme-arena-crypt',
    boardFrameClass: 'theme-board-frame-crypt',
    boardBorderColor: '#8a2323',
    boardBgClass: 'bg-[#170c0c]',
    podFrameClass: 'theme-pod-crypt',
    podActiveClass: 'theme-pod-active-crypt scale-[1.02]',
    emptySeatClass: 'theme-empty-crypt text-red-100/85',
    hudBtnClass: 'theme-hud-crypt text-amber-200',
    giftBtnClass: 'bg-gradient-to-b from-red-900 to-stone-950 hover:brightness-110 border-red-400/80 text-amber-100',
    diceBadgeClass: 'bg-[#1b0b0b]/95 text-red-300 border-red-500/75',
    trackLightBg: '#d8ccb2',
    trackBorderColor: '#756651',
    safeStarColor: '#5c2828',
    safeMarkerKind: 'skull',
    pawnStyle: 'crypt',
    centerEmblem: 'crypt-skull',
    yardColors: {
      red: { bg: '#9b2c2c', inner: '#731a1a', pattern: 'cracks', trackBg: '#b83232', accent: '#fca5a5' },
      green: { bg: '#48662c', inner: '#31471d', pattern: 'moss', trackBg: '#517830', accent: '#bef264' },
      yellow: { bg: '#c9b382', inner: '#a58e5e', pattern: 'bones', trackBg: '#d49d2a', accent: '#fef3c7' },
      blue: { bg: '#1a384c', inner: '#102433', pattern: 'ghost', trackBg: '#246691', accent: '#bae6fd' },
    },
  },
  space: {
    id: 'space',
    isClassic: false,
    isDarkTrack: true,
    backdropUrl: spaceBg,
    boardArtUrl: spaceBoard,
    boardInset: { top: 3.2, right: 4.1, bottom: 3.8, left: 3.5 },
    yardSlots: {
      red: [
        [1.52, 1.42],
        [1.52, 3.35],
        [3.38, 1.42],
        [3.38, 3.35],
      ],
      green: [
        [1.52, 10.65],
        [1.52, 12.56],
        [3.38, 10.65],
        [3.38, 12.56],
      ],
      yellow: [
        [10.59, 10.65],
        [10.59, 12.56],
        [12.52, 10.65],
        [12.52, 12.56],
      ],
      blue: [
        [10.54, 1.42],
        [10.54, 3.35],
        [12.48, 1.42],
        [12.48, 3.35],
      ],
    },
    arenaBgClass: 'theme-arena-space',
    boardFrameClass: 'theme-board-frame-space',
    boardBorderColor: '#38bdf8',
    boardBgClass: 'bg-[#091220]',
    podFrameClass: 'theme-pod-space',
    podActiveClass: 'theme-pod-active-space scale-[1.02]',
    emptySeatClass: 'theme-empty-space text-cyan-200/90',
    hudBtnClass: 'theme-hud-space text-cyan-200',
    giftBtnClass: 'bg-gradient-to-b from-cyan-700 to-slate-900 hover:brightness-110 border-cyan-300 text-cyan-100',
    diceBadgeClass: 'bg-[#071324]/95 text-cyan-300 border-cyan-400/80',
    trackLightBg: '#64748b',
    trackBorderColor: '#334155',
    safeStarColor: '#facc15',
    safeMarkerKind: 'cyber',
    pawnStyle: 'space',
    centerEmblem: 'cyber-skull',
    yardColors: {
      red: { bg: '#8c2323', inner: '#621414', pattern: 'grid', trackBg: '#dc2626', accent: '#fca5a5' },
      green: { bg: '#165b36', inner: '#0f3d23', pattern: 'grid', trackBg: '#16a34a', accent: '#86efac' },
      yellow: { bg: '#a67617', inner: '#7a540d', pattern: 'grid', trackBg: '#eab308', accent: '#fef08a' },
      blue: { bg: '#16376b', inner: '#0d2247', pattern: 'grid', trackBg: '#2563eb', accent: '#93c5fd' },
    },
  },
  alpine: {
    id: 'alpine',
    isClassic: false,
    isDarkTrack: false,
    backdropUrl: alpineBg,
    boardArtUrl: alpineBoard,
    boardInset: { top: 2.7, right: 3.5, bottom: 3.5, left: 3.2 },
    yardSlots: {
      red: [
        [1.83, 1.45],
        [1.83, 3.40],
        [3.68, 1.45],
        [3.68, 3.40],
      ],
      green: [
        [1.83, 10.60],
        [1.83, 12.58],
        [3.68, 10.60],
        [3.68, 12.58],
      ],
      yellow: [
        [10.64, 10.60],
        [10.64, 12.58],
        [12.56, 10.60],
        [12.56, 12.58],
      ],
      blue: [
        [10.64, 1.48],
        [10.64, 3.40],
        [12.56, 1.48],
        [12.56, 3.40],
      ],
    },
    arenaBgClass: 'theme-arena-alpine',
    boardFrameClass: 'theme-board-frame-alpine',
    boardBorderColor: '#93b4cc',
    boardBgClass: 'bg-[#2a3846]',
    podFrameClass: 'theme-pod-alpine',
    podActiveClass: 'theme-pod-active-alpine scale-[1.02]',
    emptySeatClass: 'theme-empty-alpine text-cyan-100/90',
    hudBtnClass: 'theme-hud-alpine text-sky-100',
    giftBtnClass: 'bg-gradient-to-b from-slate-600 to-slate-900 hover:brightness-110 border-sky-200 text-amber-200',
    diceBadgeClass: 'bg-[#1a2838]/95 text-amber-200 border-sky-300/80',
    trackLightBg: '#dad1bf',
    trackBorderColor: '#7c7870',
    safeStarColor: '#475569',
    safeMarkerKind: 'alpine',
    pawnStyle: 'alpine',
    centerEmblem: 'alpine-crest',
    yardColors: {
      red: { bg: '#a33728', inner: '#7a2519', pattern: 'cracks', trackBg: '#c9412e', accent: '#fecaca' },
      green: { bg: '#2f6b39', inner: '#1f4b27', pattern: 'moss', trackBg: '#2e8544', accent: '#bbf7d0' },
      yellow: { bg: '#bd8a26', inner: '#916717', pattern: 'cracks', trackBg: '#e0a726', accent: '#fef08a' },
      blue: { bg: '#246696', inner: '#17486c', pattern: 'ripples', trackBg: '#2d7fb8', accent: '#e0f2fe' },
    },
  },
};

export function getArenaThemeVisuals(
  themeId?: string,
  customTheme?: { customBackdrop?: string; borderColor?: string; frameColor?: string } | null
): ArenaThemeVisuals {
  const clean = String(themeId || 'classic').trim().toLowerCase();
  const builtIn = THEME_MAP[clean];
  if (builtIn) return builtIn;

  // Snakes & Ladders theme presets inspired by the 5 Ludo arenas (use backdrop without 4P Ludo board image)
  if (clean.startsWith('snakes_')) {
    const baseKey = clean.replace('snakes_', '');
    const source = THEME_MAP[baseKey] || THEME_MAP.classic;
    return {
      ...source,
      id: clean,
      boardArtUrl: undefined,
      isClassic: baseKey === 'classic',
      backdropUrl: customTheme?.customBackdrop || source.backdropUrl,
      boardBorderColor: customTheme?.frameColor || customTheme?.borderColor || source.boardBorderColor,
    };
  }

  if (customTheme?.customBackdrop) {
    const border = customTheme.frameColor || customTheme.borderColor || '#f7c331';
    return {
      ...THEME_MAP.classic,
      id: clean,
      isClassic: false,
      backdropUrl: customTheme.customBackdrop,
      boardBorderColor: border,
      boardBgClass: 'bg-white/95',
      pawnStyle: 'classic',
      centerEmblem: 'classic',
      arenaBgClass: 'bg-slate-950 relative',
    };
  }

  return THEME_MAP.classic;
}
