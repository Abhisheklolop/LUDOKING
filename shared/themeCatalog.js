/**
 * Shared Theme Store catalog & helpers used by both frontend UI and backend server validation.
 * Classic Royal ('classic') stays 100% free and unchanged for everyone.
 * The 5 custom full-match themes must be purchased with coins to create/start a match;
 * friends joining a host's room automatically render the host's active room theme.
 */

export const DEFAULT_THEME_ID = 'classic';
export const DEFAULT_SNAKES_THEME_ID = 'snakes_classic';

export function isDefaultFreeTheme(themeId) {
  const clean = String(themeId || '').trim().toLowerCase();
  return clean === DEFAULT_THEME_ID || clean === DEFAULT_SNAKES_THEME_ID;
}

export const THEME_RARITY_META = {
  classic: { label: 'Default', badgeBg: '#1e3a8a', badgeText: '#fef08a' },
  rare: { label: 'Rare Arena', badgeBg: '#0369a1', badgeText: '#bae6fd' },
  epic: { label: 'Epic Arena', badgeBg: '#7e22ce', badgeText: '#f3e8ff' },
  legendary: { label: 'Legendary Arena', badgeBg: '#b45309', badgeText: '#fef3c7' },
};

export function createDefaultThemeCatalog() {
  return [
    {
      id: 'classic',
      gameType: 'ludo',
      name: 'Classic Royal',
      category: 'classic',
      price: 0,
      isDefault: true,
      enabled: true,
      emblem: '👑',
      accent: 'Original LUDO KING ROYALE board & arena (Free for all players)',
      bgClass: 'bg-white',
      borderColor: '#f7c331',
      swatch: ['#1344a6', '#f7c331', '#dc2626', '#16a34a'],
      createdAt: 1700000000000,
    },
    {
      id: 'jungle',
      gameType: 'ludo',
      name: 'Jungle Safari',
      category: 'rare',
      price: 2000,
      isDefault: false,
      enabled: true,
      emblem: '🌴',
      accent: 'Lush rainforest canopy, bamboo board & Aztec sun temple',
      bgClass: 'theme-board-jungle',
      borderColor: '#8d5b28',
      swatch: ['#1f4b2c', '#8d5b28', '#c65037', '#e0a92d'],
      createdAt: 1700000010000,
    },
    {
      id: 'frost',
      gameType: 'ludo',
      name: 'Frost Jungle',
      category: 'rare',
      price: 3500,
      isDefault: false,
      enabled: true,
      emblem: '❄️',
      accent: 'Snowy sunlit forest, hanging icicles & frozen stone tiles',
      bgClass: 'theme-board-frost',
      borderColor: '#78b6d9',
      swatch: ['#1e4868', '#a8d8f0', '#b74233', '#2d7b8c'],
      createdAt: 1700000020000,
    },
    {
      id: 'crypt',
      gameType: 'ludo',
      name: 'Haunted Crypt',
      category: 'epic',
      price: 5000,
      isDefault: false,
      enabled: true,
      emblem: '💀',
      accent: 'Torchlit dungeon chains, iron barbed frame & bone safe zones',
      bgClass: 'theme-board-crypt',
      borderColor: '#6b1d1d',
      swatch: ['#1a1718', '#7f1d1d', '#4d6b2d', '#d6c6a5'],
      createdAt: 1700000030000,
    },
    {
      id: 'space',
      gameType: 'ludo',
      name: 'Galactic Command',
      category: 'epic',
      price: 6500,
      isDefault: false,
      enabled: true,
      emblem: '🛸',
      accent: 'Starship bridge vista, cyber-HUD panels & winged skull core',
      bgClass: 'theme-board-space',
      borderColor: '#38bdf8',
      swatch: ['#0d1829', '#38bdf8', '#991b1b', '#ca8a04'],
      createdAt: 1700000040000,
    },
    {
      id: 'alpine',
      gameType: 'ludo',
      name: 'Alpine Outpost',
      category: 'legendary',
      price: 8000,
      isDefault: false,
      enabled: true,
      emblem: '🏔️',
      accent: 'Snowy peak lookout deck, riveted timber-steel & terrain yards',
      bgClass: 'theme-board-alpine',
      borderColor: '#8ea3b8',
      swatch: ['#2b3e50', '#94a3b8', '#b4432a', '#2e6f9e'],
      createdAt: 1700000050000,
    },
    // Snakes & Ladders Themes (1 Free Default + 5 Custom Themes inspired by Ludo Arenas)
    {
      id: 'snakes_classic',
      gameType: 'snakes',
      name: 'Classic Temple',
      category: 'classic',
      price: 0,
      isDefault: true,
      enabled: true,
      emblem: '🐍',
      accent: 'Classic 10x10 royal Snakes & Ladders board (Free for all players)',
      bgClass: 'bg-amber-50',
      borderColor: '#d97706',
      swatch: ['#fef3c7', '#16a34a', '#ef4444', '#d97706'],
      createdAt: 1700000060000,
    },
    {
      id: 'snakes_jungle',
      gameType: 'snakes',
      name: 'Jungle Python',
      category: 'rare',
      price: 2000,
      isDefault: false,
      enabled: true,
      emblem: '🌴',
      accent: 'Rainforest canopy backdrop, bamboo ladders & golden pythons',
      bgClass: 'theme-board-jungle',
      borderColor: '#8d5b28',
      swatch: ['#1f4b2c', '#8d5b28', '#22c55e', '#facc15'],
      createdAt: 1700000070000,
    },
    {
      id: 'snakes_frost',
      gameType: 'snakes',
      name: 'Frost Viper',
      category: 'rare',
      price: 3500,
      isDefault: false,
      enabled: true,
      emblem: '❄️',
      accent: 'Glacier frost valley, crystal ice ladders & Arctic frost vipers',
      bgClass: 'theme-board-frost',
      borderColor: '#78b6d9',
      swatch: ['#1e4868', '#bae6fd', '#38bdf8', '#e0f2fe'],
      createdAt: 1700000080000,
    },
    {
      id: 'snakes_crypt',
      gameType: 'snakes',
      name: 'Crypt Cobra',
      category: 'epic',
      price: 5000,
      isDefault: false,
      enabled: true,
      emblem: '💀',
      accent: 'Torchlit dungeon chains, iron-chain ladders & shadow cobras',
      bgClass: 'theme-board-crypt',
      borderColor: '#991b1b',
      swatch: ['#1a1718', '#991b1b', '#d97706', '#d6c6a5'],
      createdAt: 1700000090000,
    },
    {
      id: 'snakes_space',
      gameType: 'snakes',
      name: 'Galactic Serpent',
      category: 'epic',
      price: 6500,
      isDefault: false,
      enabled: true,
      emblem: '🛸',
      accent: 'Starship bridge vista, laser-link ladders & plasma neon serpents',
      bgClass: 'theme-board-space',
      borderColor: '#38bdf8',
      swatch: ['#0d1829', '#38bdf8', '#a855f7', '#22d3ee'],
      createdAt: 1700000100000,
    },
    {
      id: 'snakes_alpine',
      gameType: 'snakes',
      name: 'Alpine Adder',
      category: 'legendary',
      price: 8000,
      isDefault: false,
      enabled: true,
      emblem: '🏔️',
      accent: 'Snowy summit outpost, riveted steel ladders & crimson adders',
      bgClass: 'theme-board-alpine',
      borderColor: '#93b4cc',
      swatch: ['#2b3e50', '#cbd5e1', '#f97316', '#38bdf8'],
      createdAt: 1700000110000,
    },
  ];
}

export const ALL_THEME_IDS = new Set([
  'classic',
  'jungle',
  'frost',
  'crypt',
  'space',
  'alpine',
  'emerald',
  'midnight',
  'gold',
  'snakes_classic',
  'snakes_jungle',
  'snakes_frost',
  'snakes_crypt',
  'snakes_space',
  'snakes_alpine',
]);

export function sanitizeThemeId(rawThemeId, gameType = 'ludo') {
  const fallback = gameType === 'snakes' ? DEFAULT_SNAKES_THEME_ID : DEFAULT_THEME_ID;
  const id = String(rawThemeId || fallback).trim().toLowerCase();
  if (ALL_THEME_IDS.has(id)) return id;
  if (/^thm_[a-z0-9_]{3,36}$/.test(id)) return id;
  return fallback;
}

export function sanitizeThemeImageUrl(raw, maxLen = 420000) {
  const val = String(raw || '').trim();
  if (!val || val.length > maxLen) return '';
  if (/^https:\/\//i.test(val) || /^http:\/\/localhost[:/]/i.test(val)) return val;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[a-zA-Z0-9+/=]+$/i.test(val)) return val;
  return '';
}

export function getThemeCatalogItem(catalog, themeId) {
  const list = Array.isArray(catalog) && catalog.length ? catalog : createDefaultThemeCatalog();
  const id = sanitizeThemeId(themeId, String(themeId || '').startsWith('snakes') ? 'snakes' : 'ludo');
  return list.find((t) => t.id === id) || list[0];
}

export function playerOwnsTheme(unlockedThemes, themeId) {
  const id = sanitizeThemeId(themeId, String(themeId || '').startsWith('snakes') ? 'snakes' : 'ludo');
  if (isDefaultFreeTheme(id)) return true;
  if (!Array.isArray(unlockedThemes)) return false;
  return unlockedThemes.includes(id);
}
