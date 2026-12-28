import {
  createDefaultThemeCatalog,
  DEFAULT_SNAKES_THEME_ID,
  DEFAULT_THEME_ID,
} from '../../shared/themeCatalog.js';

export interface PlayerProfile {
  playerId: string;
  name: string;
  identitySet: boolean;
  identityRegisteredAt: number | null;
  lastUsernameChangeAt: number | null;
  nextUsernameChangeAt: number | null;
  avatar: string;
  equippedAvatarId: string | null;
  ownedAvatars: string[];
  ownedSongs?: string[];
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
  trophies?: number;
  badges?: string[];
  championTitleUntil?: number | null;
  goldenDiceUnlocked?: boolean;
  dailyClaimDay: number;
  lastDailyClaimDate: string | null;
  lastSpinDate: string | null;
  lastSpinAt: number | null;
  boardTheme: string;
  snakesTheme?: string;
  unlockedThemes: string[];
  soundEnabled: boolean;
  musicEnabled: boolean;
  autoMoveSingle: boolean;
  cameraPreferredOn: boolean;
  nightMode?: boolean;
  selectedTrackId?: string | null;
  musicVolume?: number;
}

export interface ThemeCatalogItem {
  id: string;
  gameType?: 'ludo' | 'snakes';
  name: string;
  category: 'classic' | 'rare' | 'epic' | 'legendary';
  price: number;
  isDefault?: boolean;
  enabled: boolean;
  emblem: string;
  accent: string;
  bgClass: string;
  borderColor: string;
  swatch: string[];
  customBackdrop?: string;
  frameColor?: string;
}

export interface AvatarCatalogItem {
  id: string;
  name: string;
  category: 'basic' | 'rare' | 'epic' | 'legendary';
  price: number;
  image: string;
  enabled: boolean;
  createdAt?: number;
}

const STORAGE_KEY = 'ludo_king_royale_profile_v1';

export const BOARD_THEMES: ThemeCatalogItem[] = createDefaultThemeCatalog() as ThemeCatalogItem[];

export const DAILY_REWARDS = [250, 400, 600, 850, 1200, 1600, 3000];
export const SPIN_COOLDOWN_MS = 12 * 60 * 60 * 1000; // 12 hours
export const USERNAME_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const RESERVED_NAMES = new Set([
  'royal player',
  'player',
  'you',
  'admin',
  'superadmin',
  'super admin',
  'moderator',
  'owner',
  'system',
  'bot',
]);

export function validateClientUsername(raw: string): { ok: boolean; name?: string; error?: string } {
  const clean = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length < 3 || clean.length > 18) {
    return { ok: false, error: 'Username must be 3 to 18 characters.' };
  }
  if (!/^[a-zA-Z0-9 _-]+$/.test(clean)) {
    return { ok: false, error: 'Only letters, numbers, spaces, _ and - are allowed.' };
  }
  if (RESERVED_NAMES.has(clean.toLowerCase())) {
    return { ok: false, error: 'That username is reserved. Choose another.' };
  }
  return { ok: true, name: clean };
}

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

export function formatDaysCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) {
    return `${days}d ${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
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
      const parsedName = typeof parsed.name === 'string' ? parsed.name.trim() : '';
      const hasValidCustomIdentity =
        Boolean(parsed.identitySet) && Boolean(parsedName) && parsedName !== 'Royal Player' && parsedName !== 'You';
      return {
        playerId: parsed.playerId || `p_${Math.random().toString(36).slice(2, 10)}`,
        name: parsedName || 'Royal Player',
        identitySet: hasValidCustomIdentity,
        identityRegisteredAt:
          typeof parsed.identityRegisteredAt === 'number' && Number.isFinite(parsed.identityRegisteredAt)
            ? parsed.identityRegisteredAt
            : null,
        lastUsernameChangeAt:
          typeof parsed.lastUsernameChangeAt === 'number' && Number.isFinite(parsed.lastUsernameChangeAt)
            ? parsed.lastUsernameChangeAt
            : null,
        nextUsernameChangeAt:
          typeof parsed.nextUsernameChangeAt === 'number' && Number.isFinite(parsed.nextUsernameChangeAt)
            ? parsed.nextUsernameChangeAt
            : null,
        avatar: parsed.avatar || '👑',
        equippedAvatarId: parsed.equippedAvatarId || null,
        ownedAvatars: Array.isArray(parsed.ownedAvatars) ? parsed.ownedAvatars : [],
        ownedSongs: Array.isArray(parsed.ownedSongs) ? parsed.ownedSongs : [],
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
        trophies: parsed.trophies || 0,
        badges: Array.isArray(parsed.badges) ? parsed.badges : [],
        championTitleUntil: typeof parsed.championTitleUntil === 'number' ? parsed.championTitleUntil : null,
        goldenDiceUnlocked: Boolean(parsed.goldenDiceUnlocked),
        dailyClaimDay: parsed.dailyClaimDay || 0,
        lastDailyClaimDate: parsed.lastDailyClaimDate || null,
        lastSpinDate: parsed.lastSpinDate || null,
        lastSpinAt: typeof parsed.lastSpinAt === 'number' && Number.isFinite(parsed.lastSpinAt) ? parsed.lastSpinAt : null,
        boardTheme: parsed.boardTheme || DEFAULT_THEME_ID,
        snakesTheme: parsed.snakesTheme || DEFAULT_SNAKES_THEME_ID,
        unlockedThemes: Array.from(
          new Set([
            DEFAULT_THEME_ID,
            ...(Array.isArray(parsed.unlockedThemes) ? parsed.unlockedThemes : []),
          ])
        ),
        soundEnabled: parsed.soundEnabled !== false,
        musicEnabled: parsed.musicEnabled !== false,
        autoMoveSingle: parsed.autoMoveSingle !== false,
        cameraPreferredOn: parsed.cameraPreferredOn !== false,
        nightMode: Boolean(parsed.nightMode),
        selectedTrackId: typeof parsed.selectedTrackId === 'string' ? parsed.selectedTrackId : null,
        musicVolume:
          typeof parsed.musicVolume === 'number' && Number.isFinite(parsed.musicVolume)
            ? Math.max(0, Math.min(1, parsed.musicVolume))
            : 0.45,
      };
    }
  } catch {
    // ignore storage parse failure
  }

  const fresh: PlayerProfile = {
    playerId: `p_${Math.random().toString(36).slice(2, 10)}`,
    name: 'Royal Player',
    identitySet: false,
    identityRegisteredAt: null,
    lastUsernameChangeAt: null,
    nextUsernameChangeAt: null,
    avatar: '👑',
    equippedAvatarId: null,
    ownedAvatars: [],
    ownedSongs: [],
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
    trophies: 0,
    badges: [],
    championTitleUntil: null,
    goldenDiceUnlocked: false,
    dailyClaimDay: 0,
    lastDailyClaimDate: null,
    lastSpinDate: null,
    lastSpinAt: null,
    boardTheme: 'classic',
    snakesTheme: DEFAULT_SNAKES_THEME_ID,
    unlockedThemes: ['classic'],
    soundEnabled: true,
    musicEnabled: true,
    autoMoveSingle: true,
    cameraPreferredOn: true,
    nightMode: false,
    selectedTrackId: null,
    musicVolume: 0.45,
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
