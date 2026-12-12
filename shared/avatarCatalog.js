/**
 * Shared avatar catalog & pricing constants used by both frontend UI and backend server validation.
 */

export const STARTER_AVATARS = ['👑', '😎', '🦁', '🦊', '🐼', '🐯', '🚀', '💎', '🦋', '🔥'];

export const AVATAR_RARITY_META = {
  basic: { label: 'Basic', minPrice: 1000, maxPrice: 2000, badgeBg: '#334155', badgeText: '#e2e8f0' },
  rare: { label: 'Rare', minPrice: 3000, maxPrice: 4000, badgeBg: '#0369a1', badgeText: '#bae6fd' },
  epic: { label: 'Epic', minPrice: 5000, maxPrice: 7000, badgeBg: '#7e22ce', badgeText: '#f3e8ff' },
  legendary: { label: 'Legendary', minPrice: 8000, maxPrice: 10000, badgeBg: '#b45309', badgeText: '#fef3c7' },
};

function makeCrestSvg({ bg1, bg2, ring, symbol, glow }) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
    <defs>
      <radialGradient id="g" cx="50%" cy="35%" r="70%">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </radialGradient>
    </defs>
    <rect width="128" height="128" rx="64" fill="url(#g)"/>
    <circle cx="64" cy="64" r="56" fill="none" stroke="${ring}" stroke-width="6"/>
    <circle cx="64" cy="64" r="46" fill="${glow}" fill-opacity="0.16" stroke="${ring}" stroke-opacity="0.45" stroke-width="2"/>
    <text x="64" y="80" text-anchor="middle" font-size="54" font-family="Segoe UI Emoji, Apple Color Emoji, Noto Color Emoji, sans-serif">${symbol}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function createDefaultAvatarCatalog() {
  return [
    // BASIC (1,000 - 2,000 coins)
    {
      id: 'av_basic_knight',
      name: 'Royal Knight',
      category: 'basic',
      price: 1000,
      image: makeCrestSvg({ bg1: '#1e3a8a', bg2: '#0f172a', ring: '#94a3b8', symbol: '🛡️', glow: '#60a5fa' }),
      enabled: true,
      createdAt: 1700000001000,
    },
    {
      id: 'av_basic_ranger',
      name: 'Emerald Ranger',
      category: 'basic',
      price: 1500,
      image: makeCrestSvg({ bg1: '#065f46', bg2: '#022c22', ring: '#34d399', symbol: '🏹', glow: '#6ee7b7' }),
      enabled: true,
      createdAt: 1700000002000,
    },
    {
      id: 'av_basic_striker',
      name: 'Neon Striker',
      category: 'basic',
      price: 2000,
      image: makeCrestSvg({ bg1: '#1d4ed8', bg2: '#172554', ring: '#38bdf8', symbol: '⚡', glow: '#7dd3fc' }),
      enabled: true,
      createdAt: 1700000003000,
    },

    // RARE (3,000 - 4,000 coins)
    {
      id: 'av_rare_cyber',
      name: 'Cyber Fox',
      category: 'rare',
      price: 3000,
      image: makeCrestSvg({ bg1: '#0e7490', bg2: '#082f49', ring: '#22d3ee', symbol: '🦊', glow: '#67e8f9' }),
      enabled: true,
      createdAt: 1700000004000,
    },
    {
      id: 'av_rare_ronin',
      name: 'Shadow Ronin',
      category: 'rare',
      price: 3500,
      image: makeCrestSvg({ bg1: '#312e81', bg2: '#090d24', ring: '#818cf8', symbol: '⚔️', glow: '#a5b4fc' }),
      enabled: true,
      createdAt: 1700000005000,
    },
    {
      id: 'av_rare_mystic',
      name: 'Arcane Mystic',
      category: 'rare',
      price: 4000,
      image: makeCrestSvg({ bg1: '#0369a1', bg2: '#0c1938', ring: '#38bdf8', symbol: '🔮', glow: '#bae6fd' }),
      enabled: true,
      createdAt: 1700000006000,
    },

    // EPIC (5,000 - 7,000 coins)
    {
      id: 'av_epic_valkyrie',
      name: 'Storm Valkyrie',
      category: 'epic',
      price: 5000,
      image: makeCrestSvg({ bg1: '#6d28d9', bg2: '#2e1065', ring: '#c084fc', symbol: '🦅', glow: '#e9d5ff' }),
      enabled: true,
      createdAt: 1700000007000,
    },
    {
      id: 'av_epic_wyrm',
      name: 'Crimson Dragon',
      category: 'epic',
      price: 6000,
      image: makeCrestSvg({ bg1: '#9f1239', bg2: '#3b0764', ring: '#f472b6', symbol: '🐉', glow: '#fbcfe8' }),
      enabled: true,
      createdAt: 1700000008000,
    },
    {
      id: 'av_epic_phantom',
      name: 'Phantom Ace',
      category: 'epic',
      price: 7000,
      image: makeCrestSvg({ bg1: '#7e22ce', bg2: '#0f172a', ring: '#e879f9', symbol: '🎭', glow: '#f5d0fe' }),
      enabled: true,
      createdAt: 1700000009000,
    },

    // LEGENDARY (8,000 - 10,000 coins)
    {
      id: 'av_leg_maharaja',
      name: 'Maharaja Crown',
      category: 'legendary',
      price: 8000,
      image: makeCrestSvg({ bg1: '#b45309', bg2: '#451a03', ring: '#fde047', symbol: '👑', glow: '#fef08a' }),
      enabled: true,
      createdAt: 1700000010000,
    },
    {
      id: 'av_leg_phoenix',
      name: 'Solar Phoenix',
      category: 'legendary',
      price: 9000,
      image: makeCrestSvg({ bg1: '#c2410c', bg2: '#431407', ring: '#fbbf24', symbol: '🐦‍🔥', glow: '#fed7aa' }),
      enabled: true,
      createdAt: 1700000011000,
    },
    {
      id: 'av_leg_sovereign',
      name: 'Celestial Sovereign',
      category: 'legendary',
      price: 10000,
      image: makeCrestSvg({ bg1: '#92400e', bg2: '#1e1b4b', ring: '#facc15', symbol: '⚜️', glow: '#fef9c3' }),
      enabled: true,
      createdAt: 1700000012000,
    },
  ];
}
