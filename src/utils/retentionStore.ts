export interface PlayerProfile {
  playerId: string;
  name: string;
  avatar: string;
  country: string;
  coins: number;
  gems: number;
  xp: number;
  wins: number;
  matchesPlayed: number;
  captures: number;
  sixesRolled: number;
  winStreak: number;
  bestStreak: number;
  dailyClaimDay: number;
  lastDailyClaimDate: string | null;
  lastSpinDate: string | null;
  lastSpinAt: number | null;
  boardTheme: 'classic' | 'emerald' | 'midnight' | 'gold';
  unlockedThemes: string[];
  soundEnabled: boolean;
  autoMoveSingle: boolean;
  cameraPreferredOn: boolean;
}

const STORAGE_KEY = 'ludo_king_royale_profile_v1';

export const BOARD_THEMES = [
  {
    id: 'classic' as const,
    name: 'Classic Royal',
    price: 0,
    bgClass: 'bg-white',
    borderColor: '#f7c331',
    accent: 'Original 1990s Ludo King feel',
  },
  {
    id: 'emerald' as const,
    name: 'Emerald Velvet',
    price: 600,
    bgClass: 'bg-emerald-50',
    borderColor: '#34d399',
    accent: 'Tournament felt & jade trim',
  },
  {
    id: 'midnight' as const,
    name: 'Midnight Neon',
    price: 1200,
    bgClass: 'bg-slate-900',
    borderColor: '#38bdf8',
    accent: 'Crisp high-contrast night mode',
  },
  {
    id: 'gold' as const,
    name: 'Maharaja Gold',
    price: 2500,
    bgClass: 'bg-amber-50',
    borderColor: '#fbbf24',
    accent: 'Royal ivory & gilded tiles',
  },
];

export const DAILY_REWARDS = [250, 400, 600, 850, 1200, 1600, 3000];
export const SPIN_COOLDOWN_MS = 12 * 60 * 60 * 1000; // 12 hours

export function getSpinRemainingMs(lastSpinAt: number | null, now = Date.now()): number {
  if (!lastSpinAt || !Number.isFinite(lastSpinAt)) return 0;
  return Math.max(0, lastSpinAt + SPIN_COOLDOWN_MS - now);
}

export function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getRankFromXp(xp: number): { level: number; title: string; nextLevelXp: number } {
  const level = Math.floor(xp / 250) + 1;
  const titles = ['Rookie', 'Challenger', 'Strategist', 'Baron', 'Knight', 'Duke', 'Grandmaster', 'Ludo King'];
  const title = titles[Math.min(titles.length - 1, Math.floor((level - 1) / 2))];
  return { level, title, nextLevelXp: level * 250 };
}

export function getTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function loadProfile(): PlayerProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        playerId: parsed.playerId || `p_${Math.random().toString(36).slice(2, 10)}`,
        name: parsed.name || 'You',
        avatar: parsed.avatar || '👑',
        country: parsed.country || 'IN',
        coins: Number.isFinite(parsed.coins) ? parsed.coins : 2500,
        gems: Number.isFinite(parsed.gems) ? parsed.gems : 50,
        xp: Number.isFinite(parsed.xp) ? parsed.xp : 120,
        wins: parsed.wins || 0,
        matchesPlayed: parsed.matchesPlayed || 0,
        captures: parsed.captures || 0,
        sixesRolled: parsed.sixesRolled || 0,
        winStreak: parsed.winStreak || 0,
        bestStreak: parsed.bestStreak || 0,
        dailyClaimDay: parsed.dailyClaimDay || 0,
        lastDailyClaimDate: parsed.lastDailyClaimDate || null,
        lastSpinDate: parsed.lastSpinDate || null,
        lastSpinAt: typeof parsed.lastSpinAt === 'number' && Number.isFinite(parsed.lastSpinAt) ? parsed.lastSpinAt : null,
        boardTheme: parsed.boardTheme || 'classic',
        unlockedThemes: Array.isArray(parsed.unlockedThemes) ? parsed.unlockedThemes : ['classic'],
        soundEnabled: parsed.soundEnabled !== false,
        autoMoveSingle: parsed.autoMoveSingle !== false,
        cameraPreferredOn: parsed.cameraPreferredOn !== false,
      };
    }
  } catch {
    // ignore storage parse failure
  }

  const fresh: PlayerProfile = {
    playerId: `p_${Math.random().toString(36).slice(2, 10)}`,
    name: 'Royal Player',
    avatar: '👑',
    country: 'IN',
    coins: 2500,
    gems: 50,
    xp: 120,
    wins: 0,
    matchesPlayed: 0,
    captures: 0,
    sixesRolled: 0,
    winStreak: 0,
    bestStreak: 0,
    dailyClaimDay: 0,
    lastDailyClaimDate: null,
    lastSpinDate: null,
    lastSpinAt: null,
    boardTheme: 'classic',
    unlockedThemes: ['classic'],
    soundEnabled: true,
    autoMoveSingle: true,
    cameraPreferredOn: true,
  };
  saveProfile(fresh);
  return fresh;
}

export function saveProfile(profile: PlayerProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore quota errors
  }
}
