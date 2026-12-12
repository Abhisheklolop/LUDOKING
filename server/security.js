import crypto from 'node:crypto';
import fs from 'node:fs';

/**
 * Loads key=value pairs from .env into process.env without overriding
 * already-set host environment variables.
 */
export function loadEnvFile(envPath) {
  try {
    if (!fs.existsSync(envPath)) return;
    const content = fs.readFileSync(envPath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx === -1) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore unreadable .env; rely on host env vars
  }
}

export function safeEqual(a, b) {
  const strA = String(a ?? '');
  const strB = String(b ?? '');
  if (!strA || !strB) return false;
  const hashA = crypto.createHash('sha256').update(strA).digest();
  const hashB = crypto.createHash('sha256').update(strB).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function generateSeatToken() {
  return crypto.randomBytes(24).toString('hex');
}

export function secureRandomInt(min, maxExclusive) {
  return crypto.randomInt(min, maxExclusive);
}

export class SlidingRateLimiter {
  constructor() {
    this.buckets = new Map();
    this.lastSweep = Date.now();
  }

  allow(key, maxHits, windowMs) {
    const now = Date.now();
    if (now - this.lastSweep > 60000) {
      this.sweep(now, windowMs);
    }

    const hits = this.buckets.get(key) || [];
    const cutoff = now - windowMs;
    const recent = hits.filter((ts) => ts > cutoff);
    if (recent.length >= maxHits) {
      this.buckets.set(key, recent);
      return false;
    }
    recent.push(now);
    this.buckets.set(key, recent);
    return true;
  }

  isLimited(key, maxHits, windowMs) {
    const now = Date.now();
    const hits = this.buckets.get(key) || [];
    const recent = hits.filter((ts) => ts > now - windowMs);
    this.buckets.set(key, recent);
    return recent.length >= maxHits;
  }

  recordFailure(key, windowMs) {
    const now = Date.now();
    const hits = this.buckets.get(key) || [];
    const recent = hits.filter((ts) => ts > now - windowMs);
    recent.push(now);
    this.buckets.set(key, recent);
  }

  sweep(now, maxWindowMs = 300000) {
    this.lastSweep = now;
    const cutoff = now - maxWindowMs;
    for (const [key, hits] of this.buckets.entries()) {
      const active = hits.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        this.buckets.delete(key);
      } else {
        this.buckets.set(key, active);
      }
    }
  }
}

export function parseAllowedOrigins(raw = '') {
  const defaults = [
    'http://localhost:3001',
    'http://localhost:5173',
    'http://127.0.0.1:3001',
    'http://127.0.0.1:5173',
  ];
  const configured = String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return new Set(configured.length > 0 ? configured : defaults);
}

export function isOriginAllowed(origin, hostHeader, allowedOrigins) {
  if (!origin) return true; // Same-origin/non-CORS or native client
  if (allowedOrigins.has(origin)) return true;
  if (hostHeader) {
    if (origin === `https://${hostHeader}` || origin === `http://${hostHeader}`) {
      return true;
    }
  }
  return false;
}

export function getClientIp(socketOrReq) {
  const headers = socketOrReq?.handshake?.headers || socketOrReq?.headers || {};
  const forwarded = headers['x-forwarded-for'];
  const raw =
    typeof forwarded === 'string' && forwarded.length > 0
      ? forwarded.split(',')[0].trim()
      : socketOrReq?.handshake?.address ||
        socketOrReq?.ip ||
        socketOrReq?.socket?.remoteAddress ||
        'unknown';
  if (raw === '::1' || raw === '::ffff:127.0.0.1') return '127.0.0.1';
  return raw.startsWith('::ffff:') ? raw.slice(7) : raw;
}

export function sanitizeRoomCode(code) {
  return String(code || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

export function sanitizePlayerId(playerId, fallback) {
  const clean = String(playerId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 64);
  return clean.length >= 4 ? clean : fallback;
}

const RESERVED_USERNAMES = new Set([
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

export function sanitizeName(name, fallback = 'Player') {
  const clean = String(name || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18);
  return clean || fallback;
}

export function validateUsername(rawName) {
  const clean = String(rawName || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (clean.length < 3 || clean.length > 18) {
    return { ok: false, error: 'Username must be between 3 and 18 characters.' };
  }
  if (!/^[a-zA-Z0-9 _-]+$/.test(clean)) {
    return { ok: false, error: 'Use only letters, numbers, spaces, _ or - in username.' };
  }
  const lower = clean.toLowerCase();
  if (RESERVED_USERNAMES.has(lower)) {
    return { ok: false, error: 'That username is reserved. Please pick another name.' };
  }
  return { ok: true, name: clean };
}

export function sanitizeAvatar(avatar, fallback = '😎') {
  const raw = String(avatar || '').trim();
  if (!raw) return fallback;
  if (/^data:image\/(png|jpeg|jpg|webp|svg\+xml);/i.test(raw) && raw.length <= 64000) {
    if (/<script|on\w+\s*=|javascript:/i.test(raw)) return fallback;
    return raw;
  }
  if (/^https:\/\/[^\s<>"']{6,500}$/i.test(raw)) {
    return raw;
  }
  const cleanEmoji = raw.replace(/[<>]/g, '').slice(0, 16);
  return cleanEmoji || fallback;
}

export function sanitizeCountry(country) {
  const clean = String(country || 'IN')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 2);
  return clean.length === 2 ? clean : 'IN';
}

export function sanitizeCoins(coins) {
  const n = Number(coins);
  if (!Number.isFinite(n) || n < 0) return 2500;
  return Math.min(Math.floor(n), 10000000);
}

export function sanitizeChatText(text) {
  return String(text || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 180);
}

const ALLOWED_GIFT_EMOJIS = new Set(['👑', '🌹', '🔥', '😂', '👏', '❤️', '🍅', '💣', '😎', '🚀', '🎁']);

export function sanitizeGiftEmoji(emoji) {
  const clean = String(emoji || '').trim();
  return ALLOWED_GIFT_EMOJIS.has(clean) ? clean : '🎁';
}
