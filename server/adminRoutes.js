import crypto from 'node:crypto';
import express from 'express';
import { AVATAR_RARITY_META, STARTER_AVATARS } from '../shared/avatarCatalog.js';
import {
  DEFAULT_SNAKES_THEME_ID,
  DEFAULT_THEME_ID,
  THEME_RARITY_META,
  isDefaultFreeTheme,
  sanitizeThemeId,
  sanitizeThemeImageUrl,
} from '../shared/themeCatalog.js';
import {
  advanceRoundIfReady,
  buildRoundMatches,
  createTournamentRecord,
  distributeTournamentRewards,
} from './tournaments.js';
import { hashPassword, verifyPassword } from './db.js';
import {
  getClientIp,
  sanitizeAvatar,
  sanitizeCountry,
  sanitizeName,
  sanitizePlayerId,
  validateUsername,
} from './security.js';

function decoratePlayerForClient(db, player) {
  if (!player) return null;
  const { recoveryCodeHash, loginActivity, lastIp, email, ...safe } = player;
  return {
    ...safe,
    nextUsernameChangeAt: db.getNextUsernameChangeAt(player),
    serverNow: Date.now(),
  };
}

function formatAdminProfile(admin) {
  const perms = { ...(admin.permissions || {}) };
  if (admin.role === 'admin') {
    perms.manageFeatures = perms.manageFeatures !== false;
    perms.manageMusic = perms.manageMusic !== false;
  }
  return {
    id: admin.id,
    username: admin.username,
    role: admin.role,
    permissions: perms,
    coinBudget: admin.role === 'admin' ? Number(admin.coinBudget ?? 10000) : null,
    coinSpent: admin.role === 'admin' ? Number(admin.coinSpent || 0) : 0,
  };
}

export function getPublicConfig(config) {
  return {
    videoEnabled: Boolean(config.videoEnabled),
    videoPasskeyRequired: config.videoPasskeyRequired !== false,
    videoEntryCoins: Math.max(0, Math.trunc(Number(config.videoEntryCoins || 0))),
    voiceEnabled: Boolean(config.voiceEnabled),
    callPermission: config.callPermission || 'everyone',
    turnDurationSec: Number(config.turnDurationSec || 15),
    dailyRewards: Array.isArray(config.dailyRewards) ? config.dailyRewards : [250, 400, 600, 850, 1200, 1600, 3000],
    spinPrizes: Array.isArray(config.spinPrizes) ? config.spinPrizes : [200, 500, 350, 1000, 250, 750],
    announcement: String(config.announcement || ''),
    maintenanceMode: Boolean(config.maintenanceMode),
    features: { ...config.features },
    rules: { ...config.rules },
    music: {
      home: config.music?.home || null,
      game: config.music?.game || null,
    },
  };
}

const MAX_MUSIC_BYTES = 8 * 1024 * 1024;
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/ogg',
  'audio/opus',
  'audio/mp4',
  'audio/aac',
  'audio/x-m4a',
  'audio/m4a',
  'audio/webm',
  'audio/flac',
]);

function toPublicMusicSlot(slot, entry) {
  if (!entry) return null;
  const isExternal = Boolean(entry.externalUrl);
  return {
    slot,
    fileName: String(entry.fileName || `${slot}-song`),
    mimeType: String(entry.mimeType || 'audio/mpeg'),
    sizeBytes: Number(entry.sizeBytes || 0),
    isExternal,
    url: isExternal ? entry.externalUrl : `/api/music/${slot}?v=${entry.updatedAt}`,
    updatedAt: entry.updatedAt || Date.now(),
    updatedBy: entry.updatedBy || 'Admin',
  };
}

function getMusicSummary(db) {
  const m = db.state.music || {};
  return {
    home: toPublicMusicSlot('home', m.home),
    game: toPublicMusicSlot('game', m.game),
  };
}

function toPublicLibraryTrack(track) {
  if (!track) return null;
  const isExternal = Boolean(track.externalUrl);
  return {
    id: track.id,
    title: String(track.title || 'Untitled Track'),
    artist: String(track.artist || 'Royal Artist'),
    category: String(track.category || 'Royal'),
    coverImage: track.coverImage || '',
    price: Math.max(0, Math.trunc(Number(track.price || 0))),
    audioUrl: isExternal
      ? track.externalUrl
      : `/api/music/track/${encodeURIComponent(track.id)}/audio?v=${track.updatedAt || track.createdAt || 1}`,
    isExternal,
    mimeType: String(track.mimeType || 'audio/mpeg'),
    sizeBytes: Number(track.sizeBytes || 0),
    durationSec: Number(track.durationSec || 0),
    enabled: track.enabled !== false,
    uploadedBy: track.uploadedBy || 'Admin',
    createdAt: track.createdAt || Date.now(),
    updatedAt: track.updatedAt || track.createdAt || Date.now(),
  };
}

function getPublicMusicLibrary(db, includeDisabled = false) {
  const list = Array.isArray(db.state.musicLibrary) ? db.state.musicLibrary : [];
  return list
    .filter((t) => includeDisabled || t.enabled !== false)
    .map(toPublicLibraryTrack)
    .filter(Boolean);
}

function sanitizeMusicCoverImage(raw) {
  const str = String(raw || '').trim();
  if (!str) return '';
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(str) && str.length <= 420000) {
    return str.replace(/\s+/g, '');
  }
  if (/^https:\/\/[^\s"'<>]{6,500}$/i.test(str)) {
    return str;
  }
  return '';
}

function streamAudioBuffer(req, res, entry) {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  if (entry.externalUrl) {
    return res.redirect(302, entry.externalUrl);
  }
  if (!entry.audioBase64) {
    return res.status(404).json({ ok: false, error: 'Audio data missing.' });
  }
  const buf = Buffer.from(entry.audioBase64, 'base64');
  const mime = entry.mimeType || 'audio/mpeg';
  const total = buf.length;
  res.setHeader('Content-Type', mime);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d+)-(\d*)$/.exec(String(range));
    if (m) {
      const start = Math.min(total - 1, Number(m[1]));
      const end = m[2] ? Math.min(total - 1, Number(m[2])) : total - 1;
      if (end >= start && start >= 0) {
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(end - start + 1));
        return res.end(buf.subarray(start, end + 1));
      }
    }
  }
  res.setHeader('Content-Length', String(total));
  return res.end(buf);
}

export function getTodayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function createApiRouter({
  db,
  rooms,
  io,
  rateLimiter,
  sessionTtlHours = 8,
  onConfigUpdated,
  syncPlayerIdentityAcrossRooms,
  serializeRoom,
  emitToRoom,
  refundChallengeStakes,
  onPlayerOnline,
  getTelegramStatus,
  sendSuperAdminTestAlert,
}) {
  const router = express.Router();

  const extractToken = (req) => {
    const auth = String(req.headers.authorization || '');
    if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
    return String(req.headers['x-admin-token'] || '').trim();
  };

  const requireAdminAuth = (req, res, next) => {
    const token = extractToken(req);
    const found = db.getSession(token);
    if (!found) {
      return res.status(401).json({ ok: false, error: 'Unauthorized: please sign in.' });
    }
    req.adminSession = found.session;
    req.admin = found.admin;
    return next();
  };

  const requireSuperAdmin = (req, res, next) => {
    if (!req.admin || req.admin.role !== 'super_admin') {
      return res.status(403).json({ ok: false, error: 'Forbidden: Super Admin (Owner) access required.' });
    }
    return next();
  };

  const requireAdminOrOwner = (req, res, next) => {
    if (!req.admin || (req.admin.role !== 'super_admin' && req.admin.role !== 'admin')) {
      return res.status(403).json({
        ok: false,
        error: 'Forbidden: Only Admin or Super Admin can delete solved reports.',
      });
    }
    return next();
  };

  const requirePerm = (permKey) => (req, res, next) => {
    if (!req.admin) return res.status(401).json({ ok: false, error: 'Unauthorized' });
    if (req.admin.role === 'super_admin') return next();
    if (req.admin.permissions && req.admin.permissions[permKey]) return next();
    return res.status(403).json({ ok: false, error: `Forbidden: missing permission (${permKey}).` });
  };

  const audit = async (req, action, target = '', details = '') => {
    await db.addAuditLog({
      actorId: req.admin.id,
      actorUsername: req.admin.username,
      actorRole: req.admin.role,
      action,
      target,
      details,
      ip: getClientIp(req),
    });
  };

  /* ---------------- PUBLIC CONFIG & SERVER-VALIDATED PLAYER IDENTITY / ECONOMY / AVATARS ---------------- */
  router.get('/public-config', (_req, res) => {
    res.json({ ok: true, config: getPublicConfig(db.getConfig()) });
  });

  function buildRankedPlayers(sortBy = 'wins', includeHidden = false) {
    return db
      .getAllPlayers()
      .filter((p) => !p.banned && (includeHidden ? Boolean(p.hideFromLeaderboard) : !p.hideFromLeaderboard))
      .map((p) => {
        const wins = Number(p.wins || 0);
        const matchesPlayed = Number(p.matchesPlayed || 0);
        const coins = Number(p.coins || 0);
        const trophies = Number(p.trophies || 0);
        const badges = Array.isArray(p.badges) ? p.badges : [];
        return {
          playerId: p.playerId,
          name: p.name || 'Player',
          avatar: p.avatar || '👑',
          country: p.country || 'IN',
          wins,
          matchesPlayed,
          winRate: matchesPlayed > 0 ? Math.round((wins / matchesPlayed) * 100) : 0,
          coins,
          trophies,
          badges,
          tournamentWins: badges.length,
          xp: Number(p.xp || 0),
          hideFromLeaderboard: Boolean(p.hideFromLeaderboard),
        };
      })
      .sort((a, b) => {
        if (sortBy === 'coins') {
          return b.coins - a.coins || b.wins - a.wins || b.xp - a.xp;
        }
        if (sortBy === 'tournament') {
          return b.trophies - a.trophies || b.tournamentWins - a.tournamentWins || b.wins - a.wins;
        }
        return b.wins - a.wins || b.coins - a.coins || b.matchesPlayed - a.matchesPlayed;
      });
  }

  router.get('/leaderboard', (req, res) => {
    const sortBy = ['wins', 'coins', 'tournament'].includes(String(req.query.sort || ''))
      ? String(req.query.sort)
      : 'wins';
    const myPlayerId = sanitizePlayerId(req.query.playerId, '');

    const ranked = buildRankedPlayers(sortBy, false);
    const myIndex = myPlayerId ? ranked.findIndex((r) => r.playerId === myPlayerId) : -1;
    res.json({
      ok: true,
      sort: sortBy,
      entries: ranked.slice(0, 10).map((entry, idx) => ({ rank: idx + 1, ...entry })),
      myRank: myIndex >= 0 ? myIndex + 1 : null,
      myEntry: myIndex >= 0 ? { rank: myIndex + 1, ...ranked[myIndex] } : null,
    });
  });

  router.get('/admin/leaderboard', requireAdminAuth, requireAdminOrOwner, (req, res) => {
    const sortBy = ['wins', 'coins', 'tournament'].includes(String(req.query.sort || ''))
      ? String(req.query.sort)
      : 'wins';
    const visible = buildRankedPlayers(sortBy, false);
    const hiddenPlayers = buildRankedPlayers(sortBy, true);
    res.json({
      ok: true,
      sort: sortBy,
      totalVisible: visible.length,
      top10: visible.slice(0, 10).map((entry, idx) => ({ rank: idx + 1, ...entry })),
      hiddenPlayers,
    });
  });

  router.get('/music/library', (_req, res) => {
    res.json({
      ok: true,
      tracks: getPublicMusicLibrary(db, false),
    });
  });

  router.get('/music/track/:id/audio', (req, res) => {
    if (db.getConfig().features?.musicStore === false) {
      return res.status(403).json({ ok: false, error: 'Music is temporarily disabled by Admin.' });
    }
    const id = String(req.params.id || '').trim();
    const track = (db.state.musicLibrary || []).find((t) => t.id === id);
    if (!track || track.enabled === false) {
      return res.status(404).json({ ok: false, error: 'Track not found or disabled.' });
    }
    return streamAudioBuffer(req, res, track);
  });

  router.get('/music/:slot', (req, res) => {
    if (db.getConfig().features?.musicStore === false) {
      return res.status(403).json({ ok: false, error: 'Music is temporarily disabled by Admin.' });
    }
    const slot = req.params.slot === 'home' ? 'home' : req.params.slot === 'game' ? 'game' : null;
    if (!slot) return res.status(404).json({ ok: false, error: 'Invalid music slot.' });
    const entry = db.state.music?.[slot];
    if (!entry) return res.status(404).json({ ok: false, error: 'No custom song uploaded for this slot.' });
    return streamAudioBuffer(req, res, entry);
  });

  router.get('/avatars', (_req, res) => {
    const avatars = (db.state.avatars || []).filter((a) => a.enabled);
    res.json({
      ok: true,
      avatars,
      starterAvatars: STARTER_AVATARS,
      rarityMeta: AVATAR_RARITY_META,
    });
  });

  router.get('/themes', (_req, res) => {
    const themes = (db.state.themes || []).filter((t) => t.enabled !== false);
    res.json({
      ok: true,
      themes,
      rarityMeta: THEME_RARITY_META,
    });
  });

  router.post('/player/register', async (req, res) => {
    const ip = getClientIp(req);
    if (!rateLimiter.allow(`player_reg:${ip}`, 12, 60000)) {
      return res.status(429).json({ ok: false, error: 'Too many registration requests. Please wait.' });
    }

    const legacyId = sanitizePlayerId(req.body?.legacyPlayerId || req.body?.playerId, '');
    const existing = legacyId ? db.getPlayer(legacyId) : null;
    if (existing && existing.identitySet) {
      return res.json({
        ok: true,
        player: decoratePlayerForClient(db, existing),
        config: getPublicConfig(db.getConfig()),
        avatars: (db.state.avatars || []).filter((a) => a.enabled),
        themes: (db.state.themes || []).filter((t) => t.enabled !== false),
      });
    }

    const val = validateUsername(req.body?.name);
    if (!val.ok) {
      return res.status(400).json({ ok: false, error: val.error });
    }

    if (db.isUsernameTaken(val.name, existing?.playerId || null)) {
      return res.status(409).json({ ok: false, error: 'Username is already taken. Choose another one.' });
    }

    const chosenStarter = STARTER_AVATARS.includes(String(req.body?.avatar || '').trim())
      ? String(req.body.avatar).trim()
      : '👑';

    const now = Date.now();
    const newPlayerId = existing && /^P\d+$/.test(existing.playerId)
      ? existing.playerId
      : await db.allocatePlayerId();

    const migrated = await db.upsertPlayer(newPlayerId, {
      name: val.name,
      identitySet: true,
      identityRegisteredAt: now,
      lastUsernameChangeAt: null,
      avatar: chosenStarter,
      equippedAvatarId: null,
      ownedAvatars: Array.isArray(existing?.ownedAvatars) ? existing.ownedAvatars : [],
      ownedSongs: Array.isArray(existing?.ownedSongs) ? existing.ownedSongs : [],
      boardTheme: sanitizeThemeId(existing?.boardTheme || DEFAULT_THEME_ID),
      unlockedThemes: Array.isArray(existing?.unlockedThemes) ? existing.unlockedThemes : [DEFAULT_THEME_ID],
      country: sanitizeCountry(req.body?.country || existing?.country),
      coins: Number.isFinite(existing?.coins) ? existing.coins : 2500,
      gems: Number.isFinite(existing?.gems) ? existing.gems : 50,
      xp: Number.isFinite(existing?.xp) ? existing.xp : 120,
      wins: Number.isFinite(existing?.wins) ? existing.wins : 0,
      matchesPlayed: Number.isFinite(existing?.matchesPlayed) ? existing.matchesPlayed : 0,
      captures: Number.isFinite(existing?.captures) ? existing.captures : 0,
      sixesRolled: Number.isFinite(existing?.sixesRolled) ? existing.sixesRolled : 0,
      winStreak: Number.isFinite(existing?.winStreak) ? existing.winStreak : 0,
      bestStreak: Number.isFinite(existing?.bestStreak) ? existing.bestStreak : 0,
      dailyClaimDay: Number.isFinite(existing?.dailyClaimDay) ? existing.dailyClaimDay : 0,
      lastDailyClaimDate: existing?.lastDailyClaimDate ?? null,
      lastSpinAt: existing?.lastSpinAt ?? null,
      banned: Boolean(existing?.banned),
      banReason: existing?.banReason || '',
      suspendedUntil: existing?.suspendedUntil ?? null,
      muted: Boolean(existing?.muted),
      lastIp: ip,
      createdAt: existing?.createdAt || now,
    });

    if (existing && existing.playerId !== newPlayerId) {
      await db.deletePlayer(existing.playerId);
    }

    if (onPlayerOnline) {
      onPlayerOnline(migrated, 'register');
    }

    res.json({
      ok: true,
      player: decoratePlayerForClient(db, migrated),
      config: getPublicConfig(db.getConfig()),
      avatars: (db.state.avatars || []).filter((a) => a.enabled),
      themes: (db.state.themes || []).filter((t) => t.enabled !== false),
      serverNow: now,
    });
  });

  router.post('/player/sync', async (req, res) => {
    const playerId = sanitizePlayerId(req.body?.playerId, '');
    const avatars = (db.state.avatars || []).filter((a) => a.enabled);
    const themes = (db.state.themes || []).filter((t) => t.enabled !== false);
    if (!playerId) {
      return res.json({
        ok: true,
        needsIdentity: true,
        player: null,
        config: getPublicConfig(db.getConfig()),
        avatars,
        themes,
        serverNow: Date.now(),
      });
    }

    const existing = db.getPlayer(playerId);
    if (!existing || !existing.identitySet) {
      return res.json({
        ok: true,
        needsIdentity: true,
        player: existing ? decoratePlayerForClient(db, existing) : null,
        config: getPublicConfig(db.getConfig()),
        avatars,
        themes,
        serverNow: Date.now(),
      });
    }

    // Never trust client-sent name, coins, unlockedThemes, or ownedAvatars on sync; keep server authoritative
    const player = await db.upsertPlayer(playerId, {
      country: sanitizeCountry(req.body?.country || existing.country),
      lastIp: getClientIp(req),
    });
    if (onPlayerOnline) {
      onPlayerOnline(player, 'sync');
    }
    res.json({
      ok: true,
      needsIdentity: false,
      player: decoratePlayerForClient(db, player),
      config: getPublicConfig(db.getConfig()),
      avatars,
      themes,
      serverNow: Date.now(),
    });
  });

  router.post('/player/change-username', async (req, res) => {
    const ip = getClientIp(req);
    const playerId = sanitizePlayerId(req.body?.playerId, '');
    if (!playerId) return res.status(400).json({ ok: false, error: 'Valid playerId required.' });
    if (!rateLimiter.allow(`rename_ip:${ip}`, 10, 60000) || !rateLimiter.allow(`rename_pid:${playerId}`, 6, 3600000)) {
      return res.status(429).json({ ok: false, error: 'Too many username change attempts. Please wait.' });
    }

    const player = db.getPlayer(playerId);
    if (!player || !player.identitySet) {
      return res.status(404).json({ ok: false, error: 'Player identity not registered yet.' });
    }
    if (player.banned) {
      return res.status(403).json({ ok: false, error: 'Banned accounts cannot change username.' });
    }
    if (player.suspendedUntil && player.suspendedUntil > Date.now()) {
      return res.status(403).json({ ok: false, error: 'Suspended accounts cannot change username.' });
    }

    const val = validateUsername(req.body?.newUsername);
    if (!val.ok) {
      return res.status(400).json({ ok: false, error: val.error });
    }
    if (val.name.toLowerCase() === String(player.name || '').trim().toLowerCase()) {
      return res.status(400).json({ ok: false, error: 'New username must be different from your current username.' });
    }
    if (db.isUsernameTaken(val.name, playerId)) {
      return res.status(409).json({ ok: false, error: 'Username is already taken. Choose another one.' });
    }

    const now = Date.now();
    const nextAllowedAt = db.getNextUsernameChangeAt(player);
    if (nextAllowedAt && now < nextAllowedAt) {
      return res.status(400).json({
        ok: false,
        error: 'Username can only be changed once every 7 days.',
        nextUsernameChangeAt: nextAllowedAt,
        serverNow: now,
      });
    }

    const oldName = player.name;
    const updated = await db.upsertPlayer(playerId, {
      name: val.name,
      lastUsernameChangeAt: now,
      lastIp: ip,
    });
    await db.addRenameHistory({
      playerId,
      oldName,
      newName: val.name,
      changeType: 'player',
    });
    syncPlayerIdentityAcrossRooms?.(updated, 'player_rename');

    res.json({
      ok: true,
      player: decoratePlayerForClient(db, updated),
      serverNow: now,
    });
  });

  router.post('/player/avatars/buy', async (req, res) => {
    const ip = getClientIp(req);
    if (!rateLimiter.allow(`avatar_buy:${ip}`, 15, 60000)) {
      return res.status(429).json({ ok: false, error: 'Too many requests. Please wait.' });
    }
    const playerId = sanitizePlayerId(req.body?.playerId, '');
    const avatarId = String(req.body?.avatarId || '').trim();
    if (!playerId || !avatarId) {
      return res.status(400).json({ ok: false, error: 'playerId and avatarId required.' });
    }

    const player = db.getPlayer(playerId);
    if (!player || !player.identitySet) {
      return res.status(404).json({ ok: false, error: 'Register your Player Identity first.' });
    }
    if (player.banned) {
      return res.status(403).json({ ok: false, error: 'Account banned.' });
    }

    const avatarItem = (db.state.avatars || []).find((a) => a.id === avatarId);
    if (!avatarItem || !avatarItem.enabled) {
      return res.status(404).json({ ok: false, error: 'Avatar not found or currently unavailable.' });
    }

    const owned = Array.isArray(player.ownedAvatars) ? player.ownedAvatars : [];
    if (owned.includes(avatarId)) {
      return res.status(400).json({ ok: false, error: 'You already own this avatar.' });
    }

    const price = Math.max(0, Math.trunc(Number(avatarItem.price || 0)));
    if (player.coins < price) {
      return res.status(400).json({
        ok: false,
        error: `Insufficient coins! Need ${price.toLocaleString()} coins (you have ${player.coins.toLocaleString()}).`,
      });
    }

    const nextCoins = Math.max(0, player.coins - price);
    const updated = await db.upsertPlayer(playerId, {
      coins: nextCoins,
      ownedAvatars: [...owned, avatarId],
      equippedAvatarId: avatarId,
      avatar: avatarItem.image,
      lastIp: ip,
    });

    await db.addTransaction({
      playerId,
      amount: -price,
      reason: `Avatar Store: ${avatarItem.name} (${avatarItem.category})`,
      actor: 'avatar_store',
    });

    syncPlayerIdentityAcrossRooms?.(updated, 'avatar_purchase');
    res.json({
      ok: true,
      avatar: avatarItem,
      player: decoratePlayerForClient(db, updated),
    });
  });

  router.post('/player/avatars/equip', async (req, res) => {
    const playerId = sanitizePlayerId(req.body?.playerId, '');
    if (!playerId) return res.status(400).json({ ok: false, error: 'Valid playerId required.' });
    const player = db.getPlayer(playerId);
    if (!player || !player.identitySet) {
      return res.status(404).json({ ok: false, error: 'Register your Player Identity first.' });
    }

    const avatarId = req.body?.avatarId ? String(req.body.avatarId).trim() : null;
    const starterEmoji = req.body?.starterEmoji ? String(req.body.starterEmoji).trim() : null;

    let nextAvatarValue = player.avatar;
    let nextEquippedId = null;

    if (avatarId) {
      const owned = Array.isArray(player.ownedAvatars) ? player.ownedAvatars : [];
      if (!owned.includes(avatarId)) {
        return res.status(403).json({ ok: false, error: 'You must buy this avatar before equipping it.' });
      }
      const avatarItem = (db.state.avatars || []).find((a) => a.id === avatarId);
      if (!avatarItem) {
        return res.status(404).json({ ok: false, error: 'Avatar no longer exists.' });
      }
      nextAvatarValue = avatarItem.image;
      nextEquippedId = avatarId;
    } else if (starterEmoji && STARTER_AVATARS.includes(starterEmoji)) {
      nextAvatarValue = starterEmoji;
      nextEquippedId = null;
    } else {
      return res.status(400).json({ ok: false, error: 'Select a valid owned or starter avatar.' });
    }

    const updated = await db.upsertPlayer(playerId, {
      avatar: nextAvatarValue,
      equippedAvatarId: nextEquippedId,
      lastIp: getClientIp(req),
    });
    syncPlayerIdentityAcrossRooms?.(updated, 'avatar_equip');

    res.json({
      ok: true,
      player: decoratePlayerForClient(db, updated),
    });
  });

  router.post('/player/music/buy', async (req, res) => {
    const ip = getClientIp(req);
    if (!rateLimiter.allow(`buy_song:${ip}`, 25, 60000)) {
      return res.status(429).json({ ok: false, error: 'Too many requests. Please slow down.' });
    }
    if (db.getConfig().features?.musicStore === false) {
      return res.status(403).json({ ok: false, error: 'Royal Music Store is currently disabled by Admin.' });
    }
    const playerId = sanitizePlayerId(req.body?.playerId, '');
    const trackId = String(req.body?.trackId || '').trim();
    if (!playerId || !trackId) {
      return res.status(400).json({ ok: false, error: 'Valid playerId and trackId required.' });
    }
    const player = db.getPlayer(playerId);
    if (!player || !player.identitySet) {
      return res.status(404).json({ ok: false, error: 'Register your Player Identity first.' });
    }
    if (player.banned) {
      return res.status(403).json({ ok: false, error: 'Banned players cannot make purchases.' });
    }
    const track = (db.state.musicLibrary || []).find((t) => t.id === trackId && t.enabled !== false);
    if (!track) {
      return res.status(404).json({ ok: false, error: 'Song is unavailable or disabled.' });
    }

    const ownedSongs = Array.isArray(player.ownedSongs) ? player.ownedSongs : [];
    const price = Math.max(0, Math.trunc(Number(track.price || 0)));
    if (price === 0 || ownedSongs.includes(trackId)) {
      return res.json({
        ok: true,
        alreadyOwned: true,
        track: toPublicLibraryTrack(track),
        player: decoratePlayerForClient(db, player),
      });
    }

    if ((player.coins || 0) < price) {
      return res.status(400).json({
        ok: false,
        error: `Insufficient coins! Need ${price.toLocaleString()} coins (you have ${(player.coins || 0).toLocaleString()}).`,
      });
    }

    const nextCoins = Math.max(0, (player.coins || 0) - price);
    const updated = await db.upsertPlayer(playerId, {
      coins: nextCoins,
      ownedSongs: [...ownedSongs, trackId],
      lastIp: ip,
    });

    await db.addTransaction({
      playerId,
      amount: -price,
      reason: `Music Store: ${track.title} — ${track.artist}`,
      actor: 'music_store',
    });

    syncPlayerIdentityAcrossRooms?.(updated, 'music_purchase');
    res.json({
      ok: true,
      track: toPublicLibraryTrack(track),
      player: decoratePlayerForClient(db, updated),
    });
  });

  router.post('/player/themes/buy', async (req, res) => {
    const ip = getClientIp(req);
    if (!rateLimiter.allow(`theme_buy:${ip}`, 15, 60000)) {
      return res.status(429).json({ ok: false, error: 'Too many requests. Please wait.' });
    }
    const playerId = sanitizePlayerId(req.body?.playerId, '');
    const themeId = sanitizeThemeId(req.body?.themeId);
    if (!playerId || !req.body?.themeId) {
      return res.status(400).json({ ok: false, error: 'playerId and themeId required.' });
    }

    const player = db.getPlayer(playerId);
    if (!player || !player.identitySet) {
      return res.status(404).json({ ok: false, error: 'Register your Player Identity first.' });
    }
    if (player.banned) {
      return res.status(403).json({ ok: false, error: 'Account banned.' });
    }

    const themeItem = (db.state.themes || []).find((t) => t.id === themeId);
    if (!themeItem || themeItem.enabled === false) {
      return res.status(404).json({ ok: false, error: 'Theme not found or currently unavailable.' });
    }

    const owned = Array.isArray(player.unlockedThemes) ? player.unlockedThemes : [DEFAULT_THEME_ID];
    if (isDefaultFreeTheme(themeId) || owned.includes(themeId)) {
      return res.status(400).json({ ok: false, error: 'You already own this theme.' });
    }

    const price = Math.max(0, Math.trunc(Number(themeItem.price || 0)));
    if (player.coins < price) {
      return res.status(400).json({
        ok: false,
        error: `Insufficient coins! Need ${price.toLocaleString()} coins (you have ${player.coins.toLocaleString()}).`,
      });
    }

    const nextCoins = Math.max(0, player.coins - price);
    const patch = {
      coins: nextCoins,
      unlockedThemes: [...owned, themeId],
      lastIp: ip,
    };
    if (themeItem.gameType === 'snakes') {
      patch.snakesTheme = themeId;
    } else {
      patch.boardTheme = themeId;
    }
    const updated = await db.upsertPlayer(playerId, patch);

    await db.addTransaction({
      playerId,
      amount: -price,
      reason: `Theme Store: ${themeItem.name} (${themeItem.category || 'premium'})`,
      actor: 'theme_store',
    });

    syncPlayerIdentityAcrossRooms?.(updated, 'theme_purchase');
    res.json({
      ok: true,
      theme: themeItem,
      player: decoratePlayerForClient(db, updated),
    });
  });

  router.post('/player/themes/equip', async (req, res) => {
    const playerId = sanitizePlayerId(req.body?.playerId, '');
    if (!playerId) return res.status(400).json({ ok: false, error: 'Valid playerId required.' });
    const player = db.getPlayer(playerId);
    if (!player || !player.identitySet) {
      return res.status(404).json({ ok: false, error: 'Register your Player Identity first.' });
    }

    const themeId = sanitizeThemeId(
      req.body?.themeId,
      String(req.body?.themeId || '').startsWith('snakes') ? 'snakes' : 'ludo'
    );
    const owned = Array.isArray(player.unlockedThemes) ? player.unlockedThemes : [DEFAULT_THEME_ID];
    if (!isDefaultFreeTheme(themeId) && !owned.includes(themeId)) {
      return res.status(403).json({ ok: false, error: 'Purchase this theme in the Store before using it!' });
    }

    const themeItem = (db.state.themes || []).find((t) => t.id === themeId);
    if (!isDefaultFreeTheme(themeId) && (!themeItem || themeItem.enabled === false)) {
      return res.status(404).json({ ok: false, error: 'Theme not available.' });
    }

    const isSnakesTheme = themeItem?.gameType === 'snakes' || themeId === DEFAULT_SNAKES_THEME_ID;
    const updated = await db.upsertPlayer(
      playerId,
      isSnakesTheme
        ? { snakesTheme: themeId, lastIp: getClientIp(req) }
        : { boardTheme: themeId, lastIp: getClientIp(req) }
    );
    syncPlayerIdentityAcrossRooms?.(updated, 'theme_equip');

    res.json({
      ok: true,
      player: decoratePlayerForClient(db, updated),
    });
  });

  router.post('/player/music/buy', async (req, res) => {
    const ip = getClientIp(req);
    if (!rateLimiter.allow(`buy_song:${ip}`, 25, 60000)) {
      return res.status(429).json({ ok: false, error: 'Too many requests. Please slow down.' });
    }
    if (db.getConfig().features?.musicStore === false) {
      return res.status(403).json({ ok: false, error: 'Royal Music Store is currently disabled by Admin.' });
    }
    const playerId = sanitizePlayerId(req.body?.playerId, '');
    const trackId = String(req.body?.trackId || '').trim();
    if (!playerId || !trackId) {
      return res.status(400).json({ ok: false, error: 'Valid playerId and trackId required.' });
    }
    const player = db.getPlayer(playerId);
    if (!player || !player.identitySet) {
      return res.status(404).json({ ok: false, error: 'Register your Player Identity first.' });
    }
    if (player.banned) {
      return res.status(403).json({ ok: false, error: 'Banned players cannot make purchases.' });
    }
    const track = (db.state.musicLibrary || []).find((t) => t.id === trackId && t.enabled !== false);
    if (!track) {
      return res.status(404).json({ ok: false, error: 'Song is unavailable or disabled.' });
    }

    const ownedSongs = Array.isArray(player.ownedSongs) ? player.ownedSongs : [];
    const price = Math.max(0, Math.trunc(Number(track.price || 0)));
    if (price === 0 || ownedSongs.includes(trackId)) {
      return res.json({
        ok: true,
        alreadyOwned: true,
        track: toPublicLibraryTrack(track),
        player: decoratePlayerForClient(db, player),
      });
    }

    if ((player.coins || 0) < price) {
      return res.status(400).json({
        ok: false,
        error: `Insufficient coins! Need ${price.toLocaleString()} coins (you have ${(player.coins || 0).toLocaleString()}).`,
      });
    }

    const nextCoins = Math.max(0, (player.coins || 0) - price);
    const updated = await db.upsertPlayer(playerId, {
      coins: nextCoins,
      ownedSongs: [...ownedSongs, trackId],
      lastIp: ip,
    });

    await db.addTransaction({
      playerId,
      amount: -price,
      reason: `Music Store: ${track.title} — ${track.artist}`,
      actor: 'music_store',
    });

    syncPlayerIdentityAcrossRooms?.(updated, 'music_purchase');
    res.json({
      ok: true,
      track: toPublicLibraryTrack(track),
      player: decoratePlayerForClient(db, updated),
    });
  });

  router.post('/player/daily-claim', async (req, res) => {
    const playerId = sanitizePlayerId(req.body?.playerId, '');
    if (!playerId) return res.status(400).json({ ok: false, error: 'Valid playerId required.' });
    const player = await db.upsertPlayer(playerId, { lastIp: getClientIp(req) });
    if (player.banned) return res.status(403).json({ ok: false, error: 'Account banned.' });

    const today = getTodayKey();
    if (player.lastDailyClaimDate === today) {
      return res.status(400).json({ ok: false, error: 'Daily bonus already claimed today.' });
    }
    const rewards = db.getConfig().dailyRewards || [250, 400, 600, 850, 1200, 1600, 3000];
    const amt = Number(rewards[player.dailyClaimDay % rewards.length] || 250);
    const updated = await db.upsertPlayer(playerId, {
      coins: player.coins + amt,
      dailyClaimDay: (player.dailyClaimDay + 1) % 7,
      lastDailyClaimDate: today,
    });
    await db.addTransaction({ playerId, amount: amt, reason: `Daily Reward Day ${player.dailyClaimDay + 1}`, actor: 'system' });
    res.json({ ok: true, reward: amt, player: updated });
  });

  router.post('/player/spin', async (req, res) => {
    const playerId = sanitizePlayerId(req.body?.playerId, '');
    if (!playerId) return res.status(400).json({ ok: false, error: 'Valid playerId required.' });
    const player = await db.upsertPlayer(playerId, { lastIp: getClientIp(req) });
    if (player.banned) return res.status(403).json({ ok: false, error: 'Account banned.' });

    const now = Date.now();
    const cooldownMs = 12 * 60 * 60 * 1000;
    if (player.lastSpinAt && now < player.lastSpinAt + cooldownMs) {
      return res.status(400).json({ ok: false, error: 'Spin cooldown active.', nextSpinAt: player.lastSpinAt + cooldownMs });
    }

    const prizes = db.getConfig().spinPrizes || [200, 500, 350, 1000, 250, 750];
    const prizeIndex = crypto.randomInt(0, prizes.length);
    const reward = Number(prizes[prizeIndex] || 200);
    const updated = await db.upsertPlayer(playerId, {
      coins: player.coins + reward,
      lastSpinAt: now,
      lastSpinDate: getTodayKey(),
    });
    await db.addTransaction({ playerId, amount: reward, reason: '12-Hour Lucky Wheel Spin', actor: 'system' });
    res.json({ ok: true, prizeIndex, reward, player: updated });
  });

  router.post('/report', async (req, res) => {
    const ip = getClientIp(req);
    if (!rateLimiter.allow(`report:${ip}`, 10, 60000)) {
      return res.status(429).json({ ok: false, error: 'Too many reports. Please wait.' });
    }
    const reporterId = sanitizePlayerId(req.body?.reporterId, 'anon');
    const targetPlayerId = sanitizePlayerId(req.body?.targetPlayerId, '');
    if (!targetPlayerId) return res.status(400).json({ ok: false, error: 'Target player ID required.' });
    const report = await db.addReport({
      reporterId,
      targetPlayerId,
      targetName: sanitizeName(req.body?.targetName, 'Player'),
      roomCode: String(req.body?.roomCode || '').toUpperCase(),
      reason: String(req.body?.reason || 'Abuse / cheating report'),
    });
    res.json({ ok: true, reportId: report.id });
  });

  /* ---------------- ADMIN AUTHENTICATION ---------------- */
  router.post('/admin/login', async (req, res) => {
    const ip = getClientIp(req);
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');

    if (
      rateLimiter.isLimited(`admin_login_fail:${ip}`, 5, 15 * 60 * 1000) ||
      (username && rateLimiter.isLimited(`admin_login_fail_user:${username}`, 5, 15 * 60 * 1000))
    ) {
      return res.status(429).json({ ok: false, error: 'Too many failed login attempts. Try again in 15 minutes.' });
    }

    const admin = db.state.admins.find((a) => a.username === username);

    if (!admin || !admin.active || !verifyPassword(password, admin.passwordHash)) {
      rateLimiter.recordFailure(`admin_login_fail:${ip}`, 15 * 60 * 1000);
      if (username) rateLimiter.recordFailure(`admin_login_fail_user:${username}`, 15 * 60 * 1000);
      await db.addLoginHistory({
        username,
        role: admin?.role || 'unknown',
        ip,
        success: false,
        reason: !admin ? 'Invalid username' : !admin.active ? 'Account disabled' : 'Wrong password',
      });
      return res.status(401).json({ ok: false, error: 'Invalid credentials.' });
    }

    const session = await db.createSession({ admin, ip, ttlHours: sessionTtlHours });
    await db.addLoginHistory({ username: admin.username, role: admin.role, ip, success: true });
    await db.addAuditLog({
      actorId: admin.id,
      actorUsername: admin.username,
      actorRole: admin.role,
      action: 'LOGIN',
      ip,
    });

    return res.json({
      ok: true,
      token: session.token,
      expiresAt: session.expiresAt,
      admin: formatAdminProfile(admin),
    });
  });

  router.post('/admin/logout', requireAdminAuth, async (req, res) => {
    await db.deleteSession(req.adminSession.token);
    res.json({ ok: true });
  });

  router.get('/admin/me', requireAdminAuth, (req, res) => {
    res.json({
      ok: true,
      expiresAt: req.adminSession.expiresAt,
      admin: formatAdminProfile(req.admin),
    });
  });

  /* ---------------- DASHBOARD & ROOM MANAGEMENT ---------------- */
  router.get('/admin/dashboard', requireAdminAuth, (_req, res) => {
    const allPlayers = db.getAllPlayers();
    let activePlayers = 0;
    let onlineHumanPlayers = 0;
    for (const room of rooms.values()) {
      for (const p of room.players) {
        if (!p.isBot && p.connected) {
          activePlayers += 1;
          if (room.mode === 'online' || room.mode === 'friends') {
            onlineHumanPlayers += 1;
          }
        }
      }
    }

    const openReports = db.state.reports.filter((r) => r.status === 'open').length;
    const openFeedbacks = (db.state.feedbacks || []).filter((f) => f.status === 'open').length;
    res.json({
      ok: true,
      stats: {
        totalRegisteredPlayers: allPlayers.length,
        activePlayers,
        onlinePlayers: onlineHumanPlayers,
        activeRooms: rooms.size,
        totalGamesPlayed: db.getConfig().totalGamesPlayed || 0,
        openReports,
        openFeedbacks,
      },
      config: getPublicConfig(db.getConfig()),
    });
  });

  router.get('/admin/rooms', requireAdminAuth, requirePerm('viewRooms'), (_req, res) => {
    const list = Array.from(rooms.values()).map((r) => ({
      code: r.code,
      mode: r.mode,
      roomType: r.roomType || 'standard',
      themeId: r.themeId || DEFAULT_THEME_ID,
      status: r.status,
      phase: r.phase || 'ROLL',
      diceValue: r.diceValue ?? null,
      maxPlayers: r.maxPlayers,
      turnColor: r.turnColor,
      startedAt: r.startedAt || null,
      createdAt: r.createdAt || null,
      players: r.players.map((p) => ({
        playerId: p.playerId,
        name: p.name,
        avatar: p.avatar,
        color: p.color,
        isBot: Boolean(p.isBot),
        isHost: Boolean(p.isHost),
        connected: Boolean(p.connected),
        isMicOn: Boolean(p.isMicOn),
        isSpeaking: Boolean(p.isSpeaking),
        isCameraOn: Boolean(p.isCameraOn),
      })),
    }));
    res.json({ ok: true, rooms: list });
  });

  // Super Admin ONLY: invisible live room snapshot + completed match history
  router.get('/admin/rooms/:code/live', requireAdminAuth, requireSuperAdmin, (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return res.status(404).json({ ok: false, error: 'Room not found or already closed.' });
    const payload = serializeRoom
      ? serializeRoom(room)
      : {
          code: room.code,
          mode: room.mode,
          roomType: room.roomType || 'standard',
          themeId: room.themeId || DEFAULT_THEME_ID,
          themeConfig: room.themeConfig || null,
          maxPlayers: room.maxPlayers,
          status: room.status,
          activeColors: room.activeColors,
          players: room.players,
          tokens: room.tokens,
          turnColor: room.turnColor,
          phase: room.phase,
          diceValue: room.diceValue,
          rankings: room.rankings,
          turnDeadline: room.turnDeadline,
          serverNow: Date.now(),
          chatHistory: (room.chatHistory || []).slice(-40),
        };
    res.json({ ok: true, room: payload });
  });

  router.get('/admin/matches', requireAdminAuth, requireAdminOrOwner, (req, res) => {
    const typeFilter = String(req.query?.type || 'all').trim().toLowerCase();
    let list = Array.isArray(db.state.completedMatches) ? db.state.completedMatches : [];
    if (typeFilter === 'video') {
      list = list.filter((m) => m.roomType === 'video');
    } else if (typeFilter === 'snakes') {
      list = list.filter((m) => m.gameType === 'snakes');
    } else if (typeFilter === 'online' || typeFilter === 'friends') {
      list = list.filter((m) => m.mode === typeFilter);
    }
    res.json({ ok: true, matches: list });
  });

  router.delete('/admin/matches/:id', requireAdminAuth, requireAdminOrOwner, async (req, res) => {
    const ok = await db.deleteCompletedMatch(String(req.params.id || ''));
    if (!ok) return res.status(404).json({ ok: false, error: 'Match record not found.' });
    await audit(req, 'DELETE_MATCH_HISTORY', req.params.id, 'Deleted completed match record');
    res.json({ ok: true });
  });

  router.delete('/admin/matches', requireAdminAuth, requireAdminOrOwner, async (req, res) => {
    const removed = await db.clearCompletedMatches();
    await audit(req, 'CLEAR_MATCH_HISTORY', 'completedMatches', `Removed ${removed} completed match records`);
    res.json({ ok: true, removed });
  });

  router.post('/admin/rooms/:code/close', requireAdminAuth, requirePerm('closeRooms'), async (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return res.status(404).json({ ok: false, error: 'Room not found.' });

    if (room.status !== 'finished') {
      await refundChallengeStakes?.(room, 'Closed by moderator/admin');
    }

    if (room.turnTimer) clearTimeout(room.turnTimer);
    if (room.botTimer) clearTimeout(room.botTimer);
    if (room.animTimer) clearTimeout(room.animTimer);

    const payload = {
      code,
      reason: String(req.body?.reason || 'Closed by moderator/admin.'),
    };
    if (emitToRoom) {
      emitToRoom(code, 'room_closed_by_admin', payload);
    } else {
      io.to(code).emit('room_closed_by_admin', payload);
      io.to(`admin_watch:${code}`).emit('room_closed_by_admin', payload);
    }
    io.in(code).socketsLeave(code);
    io.in(`admin_watch:${code}`).socketsLeave(`admin_watch:${code}`);
    rooms.delete(code);

    await audit(req, 'CLOSE_ROOM', code, String(req.body?.reason || 'Closed problematic room'));
    res.json({ ok: true });
  });

  router.post('/admin/rooms/cleanup-inactive', requireAdminAuth, requirePerm('closeRooms'), async (req, res) => {
    let removed = 0;
    for (const [code, room] of rooms.entries()) {
      const connectedHumans = room.players.filter((p) => !p.isBot && p.connected).length;
      if (connectedHumans === 0 || room.status === 'finished') {
        if (room.turnTimer) clearTimeout(room.turnTimer);
        if (room.botTimer) clearTimeout(room.botTimer);
        if (room.animTimer) clearTimeout(room.animTimer);
        io.in(code).socketsLeave(code);
        rooms.delete(code);
        removed += 1;
      }
    }
    await audit(req, 'CLEANUP_INACTIVE_ROOMS', `${removed} rooms`, 'Cleaned inactive/finished rooms');
    res.json({ ok: true, removed });
  });

  /* ---------------- PLAYER MANAGEMENT & REPORTS ---------------- */
  router.get('/admin/players', requireAdminAuth, (req, res) => {
    const q = String(req.query?.q || '').trim().toLowerCase();
    const onlineSeatMap = new Map();
    for (const room of rooms.values()) {
      for (const p of room.players) {
        if (!p.isBot && p.connected) {
          onlineSeatMap.set(p.playerId, room.code);
        }
      }
    }

    let list = db.getAllPlayers().map((p) => {
      const onlineRoom = onlineSeatMap.get(p.playerId) || null;
      return {
        ...p,
        onlineRoom,
        isOnline: Boolean(onlineRoom),
        nextUsernameChangeAt: db.getNextUsernameChangeAt(p),
        renameCount: (db.state.renameHistory || []).filter((h) => h.playerId === p.playerId).length,
      };
    });

    if (q) {
      list = list.filter(
        (p) =>
          p.playerId.toLowerCase().includes(q) ||
          String(p.name || '').toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => Number(b.isOnline) - Number(a.isOnline) || (b.lastSeenAt || 0) - (a.lastSeenAt || 0));
    res.json({ ok: true, players: list.slice(0, 200), serverNow: Date.now() });
  });

  router.get('/admin/players/:playerId/history', requireAdminAuth, (req, res) => {
    const playerId = sanitizePlayerId(req.params.playerId, '');
    const player = db.getPlayer(playerId);
    if (!player) return res.status(404).json({ ok: false, error: 'Player not found.' });
    const history = (db.state.renameHistory || []).filter((h) => h.playerId === playerId);
    res.json({
      ok: true,
      player: decoratePlayerForClient(db, player),
      history,
    });
  });

  router.post('/admin/players/:playerId/rename', requireAdminAuth, requirePerm('renamePlayers'), async (req, res) => {
    const playerId = sanitizePlayerId(req.params.playerId, '');
    const player = db.getPlayer(playerId);
    if (!player) return res.status(404).json({ ok: false, error: 'Player not found.' });

    const isReset = Boolean(req.body?.reset);
    let nextName = '';
    if (isReset) {
      nextName = `Player_${playerId}`.slice(0, 18);
    } else {
      const val = validateUsername(req.body?.newUsername);
      if (!val.ok) {
        return res.status(400).json({ ok: false, error: val.error });
      }
      if (db.isUsernameTaken(val.name, playerId)) {
        return res.status(409).json({ ok: false, error: 'Username is already taken by another player.' });
      }
      nextName = val.name;
    }

    const oldName = player.name;
    if (oldName === nextName) {
      return res.json({ ok: true, player: decoratePlayerForClient(db, player) });
    }

    const updated = await db.upsertPlayer(playerId, {
      name: nextName,
      identitySet: true,
    });
    await db.addRenameHistory({
      playerId,
      oldName,
      newName: nextName,
      changeType: 'admin',
      adminId: req.admin.id,
      adminUsername: req.admin.username,
    });
    syncPlayerIdentityAcrossRooms?.(updated, isReset ? 'admin_reset' : 'admin_rename');
    await audit(
      req,
      isReset ? 'RESET_USERNAME' : 'FORCE_RENAME_PLAYER',
      playerId,
      `${oldName} -> ${nextName}`
    );
    res.json({ ok: true, player: decoratePlayerForClient(db, updated) });
  });

  router.post('/admin/players/:playerId/report-username', requireAdminAuth, requirePerm('manageReports'), async (req, res) => {
    const playerId = sanitizePlayerId(req.params.playerId, '');
    const player = db.getPlayer(playerId);
    if (!player) return res.status(404).json({ ok: false, error: 'Player not found.' });

    const reason = String(req.body?.reason || `Inappropriate username: ${player.name}`).slice(0, 200);
    const report = await db.addReport({
      reporterId: `staff:${req.admin.username}`,
      targetPlayerId: playerId,
      targetName: player.name,
      roomCode: '-',
      reason,
    });
    await audit(req, 'REPORT_USERNAME', playerId, reason);
    res.json({ ok: true, report });
  });

  router.post('/admin/players/:playerId/mute', requireAdminAuth, requirePerm('muteSuspend'), async (req, res) => {
    const playerId = sanitizePlayerId(req.params.playerId, '');
    const player = db.getPlayer(playerId);
    if (!player) return res.status(404).json({ ok: false, error: 'Player not found.' });

    const muted = Boolean(req.body?.muted);
    const updated = await db.upsertPlayer(playerId, { muted });

    // Apply immediately to any active room socket
    for (const room of rooms.values()) {
      const seat = room.players.find((p) => p.playerId === playerId);
      if (seat && muted) {
        seat.isMicOn = false;
        seat.isSpeaking = false;
        if (seat.socketId) {
          io.to(seat.socketId).emit('player_moderation', { muted: true, message: 'You were muted by a moderator.' });
        }
        io.to(room.code).emit('peer_mic_update', {
          playerId: seat.playerId,
          socketId: seat.socketId,
          color: seat.color,
          isMicOn: false,
          isSpeaking: false,
        });
      }
    }

    await audit(req, muted ? 'MUTE_PLAYER' : 'UNMUTE_PLAYER', playerId, updated.name);
    res.json({ ok: true, player: updated });
  });

  router.post('/admin/players/:playerId/suspend', requireAdminAuth, requirePerm('muteSuspend'), async (req, res) => {
    const playerId = sanitizePlayerId(req.params.playerId, '');
    const player = db.getPlayer(playerId);
    if (!player) return res.status(404).json({ ok: false, error: 'Player not found.' });

    const rawMin = req.body?.minutes === undefined ? 60 : Number(req.body.minutes);
    const minutes = Number.isFinite(rawMin) ? Math.max(0, Math.min(43200, rawMin)) : 60;
    const suspendedUntil = minutes > 0 ? Date.now() + minutes * 60 * 1000 : null;
    const updated = await db.upsertPlayer(playerId, { suspendedUntil });

    if (suspendedUntil) {
      for (const room of rooms.values()) {
        const seat = room.players.find((p) => p.playerId === playerId);
        if (seat && seat.socketId) {
          io.to(seat.socketId).emit('player_moderation', {
            kicked: true,
            message: `Temporarily suspended for ${minutes} minutes.`,
          });
          io.sockets.sockets.get(seat.socketId)?.leave(room.code);
          seat.connected = false;
          seat.isMicOn = false;
          seat.isCameraOn = false;
        }
      }
    }

    await audit(req, minutes > 0 ? 'SUSPEND_PLAYER' : 'UNSUSPEND_PLAYER', playerId, `${minutes} min`);
    res.json({ ok: true, player: updated });
  });

  router.post('/admin/players/:playerId/ban', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const playerId = sanitizePlayerId(req.params.playerId, '');
    const player = db.getPlayer(playerId);
    if (!player) return res.status(404).json({ ok: false, error: 'Player not found.' });

    const banned = Boolean(req.body?.banned);
    const banReason = String(req.body?.reason || '').slice(0, 120);
    const updated = await db.upsertPlayer(playerId, { banned, banReason });

    if (banned) {
      for (const room of rooms.values()) {
        const seat = room.players.find((p) => p.playerId === playerId);
        if (seat && seat.socketId) {
          io.to(seat.socketId).emit('player_moderation', {
            kicked: true,
            banned: true,
            message: banReason || 'Your account has been banned.',
          });
          io.sockets.sockets.get(seat.socketId)?.leave(room.code);
          seat.connected = false;
          seat.isMicOn = false;
          seat.isCameraOn = false;
        }
      }
    }

    await audit(req, banned ? 'BAN_PLAYER' : 'UNBAN_PLAYER', playerId, banReason || updated.name);
    res.json({ ok: true, player: updated });
  });

  router.post(
    '/admin/players/:playerId/leaderboard-visibility',
    requireAdminAuth,
    requireSuperAdmin,
    async (req, res) => {
      const playerId = sanitizePlayerId(req.params.playerId, '');
      const player = db.getPlayer(playerId);
      if (!player) return res.status(404).json({ ok: false, error: 'Player not found.' });

      const hideFromLeaderboard = Boolean(req.body?.hideFromLeaderboard);
      const updated = await db.upsertPlayer(playerId, { hideFromLeaderboard });
      await audit(
        req,
        hideFromLeaderboard ? 'HIDE_LEADERBOARD_PLAYER' : 'SHOW_LEADERBOARD_PLAYER',
        playerId,
        updated.name
      );
      res.json({ ok: true, player: updated });
    }
  );

  router.post('/feedback', async (req, res) => {
    const ip = getClientIp(req);
    if (!rateLimiter.allow(`feedback:${ip}`, 8, 60000)) {
      return res.status(429).json({ ok: false, error: 'Too many feedback submissions. Please wait a minute.' });
    }
    const playerId = sanitizePlayerId(req.body?.playerId, 'guest');
    const existing = playerId !== 'guest' ? db.getPlayer(playerId) : null;
    const playerName = existing?.name || sanitizeName(req.body?.playerName, 'Player');
    const category = String(req.body?.category || 'General').trim().slice(0, 40) || 'General';
    const message = String(req.body?.message || '').trim().slice(0, 600);
    if (message.length < 5) {
      return res.status(400).json({ ok: false, error: 'Feedback message must be at least 5 characters.' });
    }
    const rawImage = typeof req.body?.image === 'string' ? req.body.image.trim() : '';
    let image = null;
    if (rawImage) {
      if (
        rawImage.length <= 450000 &&
        /^data:image\/(png|jpeg|jpg|webp);base64,[a-zA-Z0-9+/=]+$/i.test(rawImage)
      ) {
        image = rawImage;
      } else {
        return res.status(400).json({
          ok: false,
          error: 'Screenshot must be a PNG, JPEG, or WebP image under ~400KB.',
        });
      }
    }
    const entry = await db.addFeedback({ playerId, playerName, category, message, image });
    res.json({ ok: true, feedback: entry });
  });

  router.get('/admin/feedback', requireAdminAuth, (_req, res) => {
    res.json({ ok: true, feedbacks: db.state.feedbacks || [] });
  });

  router.post('/admin/feedback/:id/resolve', requireAdminAuth, requirePerm('manageReports'), async (req, res) => {
    const entry = (db.state.feedbacks || []).find((f) => f.id === req.params.id);
    if (!entry) return res.status(404).json({ ok: false, error: 'Feedback not found.' });
    entry.status = req.body?.status === 'open' ? 'open' : 'resolved';
    entry.resolvedBy = entry.status === 'resolved' ? req.admin.username : null;
    entry.resolutionNote = String(req.body?.resolutionNote || '').trim().slice(0, 240);
    entry.resolvedAt = entry.status === 'resolved' ? Date.now() : null;
    await db.saveKey('feedbacks');
    await audit(req, 'RESOLVE_FEEDBACK', entry.id, `${entry.status} (${entry.playerId})`);
    res.json({ ok: true, feedback: entry });
  });

  router.delete('/admin/feedback/solved/all', requireAdminAuth, requireAdminOrOwner, async (req, res) => {
    const before = (db.state.feedbacks || []).length;
    db.state.feedbacks = (db.state.feedbacks || []).filter((f) => f.status === 'open');
    const removed = before - db.state.feedbacks.length;
    await db.saveKey('feedbacks');
    await audit(req, 'CLEAR_SOLVED_FEEDBACK', 'feedbacks', `Removed ${removed} resolved feedback items`);
    res.json({ ok: true, removed });
  });

  router.delete('/admin/feedback/:id', requireAdminAuth, requireAdminOrOwner, async (req, res) => {
    const idx = (db.state.feedbacks || []).findIndex((f) => f.id === req.params.id);
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Feedback not found.' });
    if (db.state.feedbacks[idx].status === 'open') {
      return res.status(400).json({ ok: false, error: 'Resolve this feedback before deleting it.' });
    }
    const [removed] = db.state.feedbacks.splice(idx, 1);
    await db.saveKey('feedbacks');
    await audit(req, 'DELETE_SOLVED_FEEDBACK', removed.id, `Player ${removed.playerId}`);
    res.json({ ok: true });
  });

  router.get('/admin/reports', requireAdminAuth, requirePerm('manageReports'), (_req, res) => {
    res.json({ ok: true, reports: db.state.reports });
  });

  router.post('/admin/reports/:id/resolve', requireAdminAuth, requirePerm('manageReports'), async (req, res) => {
    const report = db.state.reports.find((r) => r.id === req.params.id);
    if (!report) return res.status(404).json({ ok: false, error: 'Report not found.' });
    report.status = req.body?.status === 'dismissed' ? 'dismissed' : 'resolved';
    report.resolvedBy = req.admin.username;
    await db.saveKey('reports');
    await audit(req, 'RESOLVE_REPORT', report.id, `${report.status} (${report.targetPlayerId})`);
    res.json({ ok: true, report });
  });

  router.delete('/admin/reports/solved/all', requireAdminAuth, requireAdminOrOwner, async (req, res) => {
    const before = (db.state.reports || []).length;
    db.state.reports = (db.state.reports || []).filter((r) => r.status === 'open');
    const removed = before - db.state.reports.length;
    await db.saveKey('reports');
    await audit(req, 'CLEAR_SOLVED_REPORTS', 'reports', `Removed ${removed} solved reports`);
    res.json({ ok: true, removed });
  });

  router.delete('/admin/reports/:id', requireAdminAuth, requireAdminOrOwner, async (req, res) => {
    const idx = (db.state.reports || []).findIndex((r) => r.id === req.params.id);
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Report not found.' });
    if (db.state.reports[idx].status === 'open') {
      return res.status(400).json({ ok: false, error: 'Solve or dismiss this report before deleting it.' });
    }
    const [removed] = db.state.reports.splice(idx, 1);
    await db.saveKey('reports');
    await audit(req, 'DELETE_SOLVED_REPORT', removed.id, `Target ${removed.targetPlayerId}`);
    res.json({ ok: true });
  });

  /* ---------------- STAFF CHAT & ANNOUNCEMENTS (SUPER ADMIN + ADMIN + MODERATOR) ---------------- */
  router.get('/admin/staff-chat', requireAdminAuth, (_req, res) => {
    res.json({ ok: true, messages: db.state.staffMessages || [] });
  });

  router.post('/admin/staff-chat', requireAdminAuth, async (req, res) => {
    const text = String(req.body?.text || '').trim().slice(0, 800);
    const rawImg = req.body?.imageUrl;
    let imageUrl = null;
    if (rawImg !== undefined && rawImg !== null && String(rawImg).trim() !== '') {
      imageUrl = sanitizeThemeImageUrl(rawImg);
      if (!imageUrl) {
        return res.status(400).json({
          ok: false,
          error: 'Invalid image. Upload PNG/JPEG/WebP under ~400KB or paste a valid https:// image link.',
        });
      }
    }
    if (!text && !imageUrl) {
      return res.status(400).json({ ok: false, error: 'Write a message or attach an image to post.' });
    }
    const entry = await db.addStaffMessage({
      senderId: req.admin.id,
      senderName: req.admin.username,
      senderRole: req.admin.role,
      text,
      imageUrl,
    });
    await audit(req, 'STAFF_CHAT_POST', entry.id, `${req.admin.username}${imageUrl ? ' [with image]' : ''}`);
    res.json({ ok: true, message: entry });
  });

  router.delete('/admin/staff-chat/:id', requireAdminAuth, async (req, res) => {
    const idx = (db.state.staffMessages || []).findIndex((m) => m.id === req.params.id);
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Message not found.' });
    const msg = db.state.staffMessages[idx];
    if (req.admin.role !== 'super_admin' && msg.senderId !== req.admin.id) {
      return res.status(403).json({ ok: false, error: 'Forbidden: Only Super Admin or the sender can delete this post.' });
    }
    db.state.staffMessages.splice(idx, 1);
    await db.saveKey('staffMessages');
    res.json({ ok: true });
  });

  /* ---------------- SUPER ADMIN ONLY: VIDEO & VOICE CONTROL ---------------- */
  router.post('/admin/video-voice', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const patch = {};
    if (typeof req.body?.newPasskey === 'string' && req.body.newPasskey.trim().length >= 4) {
      patch.videoPasskey = req.body.newPasskey.trim().slice(0, 16);
    }
    if (typeof req.body?.videoEnabled === 'boolean') patch.videoEnabled = req.body.videoEnabled;
    if (typeof req.body?.videoPasskeyRequired === 'boolean') {
      patch.videoPasskeyRequired = req.body.videoPasskeyRequired;
    }
    if (req.body?.videoEntryCoins !== undefined) {
      patch.videoEntryCoins = Math.max(0, Math.min(100000, Math.trunc(Number(req.body.videoEntryCoins) || 0)));
    }
    if (typeof req.body?.voiceEnabled === 'boolean') patch.voiceEnabled = req.body.voiceEnabled;
    if (['everyone', 'hosts_only', 'disabled'].includes(req.body?.callPermission)) {
      patch.callPermission = req.body.callPermission;
    }

    const updated = await db.updateConfig(patch);
    onConfigUpdated?.(updated);
    await audit(
      req,
      'UPDATE_VIDEO_VOICE',
      'server_config',
      `video=${updated.videoEnabled}, passkeyRequired=${updated.videoPasskeyRequired !== false}, entryCoins=${updated.videoEntryCoins || 0}, voice=${updated.voiceEnabled}, perm=${updated.callPermission}${patch.videoPasskey ? ', passkey=CHANGED' : ''}`
    );
    res.json({ ok: true, config: getPublicConfig(updated) });
  });

  /* ---------------- ADMIN & SUPER ADMIN: COIN TRANSFER / PROGRESS RESET ---------------- */
  router.post('/admin/players/:playerId/coins', requireAdminAuth, requirePerm('adjustCoins'), async (req, res) => {
    const playerId = sanitizePlayerId(req.params.playerId, '');
    const player = db.getPlayer(playerId);
    if (!player) return res.status(404).json({ ok: false, error: 'Player not found.' });

    const delta = Math.trunc(Number(req.body?.delta));
    if (!Number.isFinite(delta) || delta === 0) {
      return res.status(400).json({ ok: false, error: 'Non-zero integer coin delta required.' });
    }

    const isOwner = req.admin.role === 'super_admin';
    if (!isOwner && delta > 0) {
      const budget = Math.max(0, Number(req.admin.coinBudget ?? 0));
      const spent = Math.max(0, Number(req.admin.coinSpent || 0));
      const remaining = Math.max(0, budget - spent);
      if (spent + delta > budget) {
        return res.status(403).json({
          ok: false,
          error: `Coin transfer exceeds your budget set by Super Admin. Remaining budget: ${remaining.toLocaleString()} coins.`,
        });
      }
      req.admin.coinSpent = spent + delta;
      await db.saveKey('admins');
    }

    const nextCoins = Math.max(0, player.coins + delta);
    const updated = await db.upsertPlayer(playerId, { coins: nextCoins });
    const reason = String(req.body?.reason || (delta > 0 ? 'Admin Coin Transfer' : 'Admin Coin Removal')).slice(0, 100);
    await db.addTransaction({
      playerId,
      playerName: player.name,
      amount: delta,
      reason,
      actor: req.admin.username,
      actorId: req.admin.id,
      actorRole: req.admin.role,
    });

    for (const room of rooms.values()) {
      const seat = room.players.find((p) => p.playerId === playerId);
      if (seat && seat.socketId) {
        seat.coins = nextCoins;
        io.to(seat.socketId).emit('player_economy_sync', { coins: nextCoins });
      }
    }

    await audit(req, 'ADJUST_COINS', playerId, `${delta > 0 ? '+' : ''}${delta} to ${player.name} (${reason})`);
    res.json({
      ok: true,
      player: updated,
      coinBudget: isOwner ? null : Number(req.admin.coinBudget ?? 0),
      coinSpent: isOwner ? 0 : Number(req.admin.coinSpent || 0),
    });
  });

  router.post('/admin/players/:playerId/reset-spin', requireAdminAuth, requirePerm('resetProgress'), async (req, res) => {
    const playerId = sanitizePlayerId(req.params.playerId, '');
    const player = db.getPlayer(playerId);
    if (!player) return res.status(404).json({ ok: false, error: 'Player not found.' });

    const updated = await db.upsertPlayer(playerId, { lastSpinAt: null, lastSpinDate: null });
    for (const room of rooms.values()) {
      const seat = room.players.find((p) => p.playerId === playerId);
      if (seat && seat.socketId) {
        io.to(seat.socketId).emit('player_economy_sync', { lastSpinAt: null });
      }
    }
    await audit(req, 'RESET_SPIN_TIMER', playerId, updated.name);
    res.json({ ok: true, player: updated });
  });

  router.post('/admin/players/:playerId/reset-daily', requireAdminAuth, requirePerm('resetProgress'), async (req, res) => {
    const playerId = sanitizePlayerId(req.params.playerId, '');
    const player = db.getPlayer(playerId);
    if (!player) return res.status(404).json({ ok: false, error: 'Player not found.' });

    const updated = await db.upsertPlayer(playerId, {
      dailyClaimDay: 0,
      lastDailyClaimDate: null,
    });
    for (const room of rooms.values()) {
      const seat = room.players.find((p) => p.playerId === playerId);
      if (seat && seat.socketId) {
        io.to(seat.socketId).emit('player_economy_sync', {
          dailyClaimDay: 0,
          lastDailyClaimDate: null,
        });
      }
    }
    await audit(req, 'RESET_DAILY_PROGRESS', playerId, updated.name);
    res.json({ ok: true, player: updated });
  });

  router.post('/admin/economy/rewards', requireAdminAuth, requirePerm('manageEconomy'), async (req, res) => {
    const patch = {};
    if (Array.isArray(req.body?.dailyRewards) && req.body.dailyRewards.length === 7) {
      patch.dailyRewards = req.body.dailyRewards.map((n) => Math.max(0, Math.min(1000000, Math.trunc(Number(n) || 0))));
    }
    if (Array.isArray(req.body?.spinPrizes) && req.body.spinPrizes.length === 6) {
      patch.spinPrizes = req.body.spinPrizes.map((n) => Math.max(0, Math.min(1000000, Math.trunc(Number(n) || 0))));
    }
    const updated = await db.updateConfig(patch);
    onConfigUpdated?.(updated);
    await audit(req, 'UPDATE_REWARDS', 'economy', 'Updated dailyRewards / spinPrizes');
    res.json({ ok: true, config: getPublicConfig(updated) });
  });

  router.get('/admin/transactions', requireAdminAuth, requirePerm('manageEconomy'), (req, res) => {
    const isOwner = req.admin.role === 'super_admin';
    const adminBudgets = (db.state.admins || [])
      .filter((a) => a.role === 'admin' && (isOwner || a.id === req.admin.id))
      .map((a) => {
        const coinBudget = Math.max(0, Number(a.coinBudget ?? 10000));
        const coinSpent = Math.max(0, Number(a.coinSpent || 0));
        return {
          id: a.id,
          username: a.username,
          active: a.active,
          coinBudget,
          coinSpent,
          remaining: Math.max(0, coinBudget - coinSpent),
        };
      });
    res.json({
      ok: true,
      transactions: db.state.transactions,
      adminBudgets,
    });
  });

  router.post('/admin/economy/admin-budget/:id', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const account = db.state.admins.find((a) => a.id === req.params.id && a.role === 'admin');
    if (!account) return res.status(404).json({ ok: false, error: 'Normal Admin account not found.' });

    if (req.body?.coinBudget !== undefined) {
      const raw = Math.trunc(Number(req.body.coinBudget));
      if (!Number.isFinite(raw) || raw < 0 || raw > 100000000) {
        return res.status(400).json({ ok: false, error: 'Coin budget must be between 0 and 100,000,000.' });
      }
      account.coinBudget = raw;
    }
    if (req.body?.resetSpent) {
      account.coinSpent = 0;
    }
    await db.saveKey('admins');
    await audit(
      req,
      'SET_ADMIN_BUDGET',
      account.username,
      `budget=${account.coinBudget}, spent=${account.coinSpent || 0}`
    );
    const coinBudget = Math.max(0, Number(account.coinBudget ?? 0));
    const coinSpent = Math.max(0, Number(account.coinSpent || 0));
    res.json({
      ok: true,
      adminBudget: {
        id: account.id,
        username: account.username,
        active: account.active,
        coinBudget,
        coinSpent,
        remaining: Math.max(0, coinBudget - coinSpent),
      },
    });
  });

  /* ---------------- GAME SETTINGS (ANNOUNCEMENT + FEATURES FOR ADMIN; ALL FOR SUPER ADMIN) ---------------- */
  router.post('/admin/settings', requireAdminAuth, requirePerm('manageAnnouncement'), async (req, res) => {
    const isOwner = req.admin.role === 'super_admin';
    const canManageFeatures =
      isOwner ||
      (req.admin.role === 'admin'
        ? req.admin.permissions?.manageFeatures !== false
        : Boolean(req.admin.permissions?.manageFeatures));

    if (!isOwner) {
      const triesOwnerOnly =
        req.body?.turnDurationSec !== undefined ||
        req.body?.maintenanceMode !== undefined ||
        req.body?.rules !== undefined;
      if (triesOwnerOnly) {
        return res.status(403).json({
          ok: false,
          error: 'Forbidden: Timer, Maintenance & Game Rules can only be changed by Super Admin.',
        });
      }
      if (req.body?.features !== undefined && !canManageFeatures) {
        return res.status(403).json({
          ok: false,
          error: 'Forbidden: Super Admin has disabled feature-toggle access for your account.',
        });
      }
      const patch = {};
      if (typeof req.body?.announcement === 'string') {
        patch.announcement = req.body.announcement.trim().slice(0, 220);
      }
      if (canManageFeatures && req.body?.features && typeof req.body.features === 'object') {
        patch.features = req.body.features;
      }
      const updated = await db.updateConfig(patch);
      onConfigUpdated?.(updated);
      await audit(req, 'UPDATE_ADMIN_SETTINGS', 'server_config', JSON.stringify(patch).slice(0, 200));
      return res.json({ ok: true, config: getPublicConfig(updated) });
    }

    const patch = {};
    if (req.body?.turnDurationSec !== undefined) {
      const sec = Math.max(5, Math.min(60, Math.trunc(Number(req.body.turnDurationSec) || 15)));
      patch.turnDurationSec = sec;
    }
    if (typeof req.body?.announcement === 'string') {
      patch.announcement = req.body.announcement.trim().slice(0, 220);
    }
    if (typeof req.body?.maintenanceMode === 'boolean') {
      patch.maintenanceMode = req.body.maintenanceMode;
    }
    if (req.body?.features && typeof req.body.features === 'object') {
      patch.features = req.body.features;
    }
    if (req.body?.rules && typeof req.body.rules === 'object') {
      patch.rules = req.body.rules;
    }

    const updated = await db.updateConfig(patch);
    onConfigUpdated?.(updated);
    await audit(req, 'UPDATE_GAME_SETTINGS', 'server_config', JSON.stringify(patch).slice(0, 200));
    res.json({ ok: true, config: getPublicConfig(updated) });
  });

  /* ---------------- SUPER ADMIN ONLY: SECURITY, CREDENTIALS & MODERATORS ---------------- */
  router.get('/admin/security/logs', requireAdminAuth, requireSuperAdmin, (_req, res) => {
    const admins = db.state.admins.map((a) => ({
      id: a.id,
      username: a.username,
      role: a.role,
      active: a.active,
      permissions: a.permissions,
      coinBudget: a.role === 'admin' ? Number(a.coinBudget ?? 10000) : null,
      coinSpent: a.role === 'admin' ? Number(a.coinSpent || 0) : 0,
      createdAt: a.createdAt,
    }));
    const now = Date.now();
    const activeSessions = db.state.sessions
      .filter((s) => s.expiresAt > now)
      .map((s) => ({ username: s.username, role: s.role, ip: s.ip, createdAt: s.createdAt, expiresAt: s.expiresAt }));

    res.json({
      ok: true,
      loginHistory: db.state.loginHistory,
      auditLogs: db.state.auditLogs,
      admins,
      activeSessions,
    });
  });

  router.post('/admin/security/credentials', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const currentPassword = String(req.body?.currentPassword || '');
    if (!verifyPassword(currentPassword, req.admin.passwordHash)) {
      return res.status(401).json({ ok: false, error: 'Current password is incorrect.' });
    }
    const newUsername = String(req.body?.newUsername || req.admin.username).trim().slice(0, 32);
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword && newPassword.length < 6) {
      return res.status(400).json({ ok: false, error: 'New password must be at least 6 characters.' });
    }
    if (newUsername && newUsername !== req.admin.username) {
      const clash = db.state.admins.find((a) => a.username === newUsername && a.id !== req.admin.id);
      if (clash) return res.status(400).json({ ok: false, error: 'Username already exists.' });
      req.admin.username = newUsername;
    }
    if (newPassword) {
      req.admin.passwordHash = hashPassword(newPassword);
    }
    await db.saveKey('admins');
    await audit(req, 'CHANGE_ADMIN_CREDENTIALS', req.admin.username, 'Updated owner credentials');
    res.json({ ok: true, username: req.admin.username });
  });

  router.post('/admin/security/moderators', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const username = String(req.body?.username || '').trim().slice(0, 32);
    const password = String(req.body?.password || '');
    const requestedRole = req.body?.role === 'admin' ? 'admin' : 'moderator';
    if (!username || password.length < 6) {
      return res.status(400).json({ ok: false, error: 'Username and password (min 6 chars) required.' });
    }
    if (db.state.admins.some((a) => a.username === username)) {
      return res.status(400).json({ ok: false, error: 'Username already exists.' });
    }
    const isNormalAdmin = requestedRole === 'admin';
    const permissions = isNormalAdmin
      ? {
          viewRooms: false,
          manageReports: true,
          muteSuspend: true,
          closeRooms: false,
          renamePlayers: true,
          adjustCoins: true,
          resetProgress: true,
          manageMusic: true,
          manageAvatars: true,
          manageEconomy: true,
          manageAnnouncement: true,
          manageFeatures: req.body?.permissions?.manageFeatures !== false,
          manageMusic: req.body?.permissions?.manageMusic !== false,
        }
      : {
          viewRooms: req.body?.permissions?.viewRooms !== false,
          manageReports: req.body?.permissions?.manageReports !== false,
          muteSuspend: req.body?.permissions?.muteSuspend !== false,
          closeRooms: req.body?.permissions?.closeRooms !== false,
          renamePlayers: Boolean(req.body?.permissions?.renamePlayers),
          adjustCoins: false,
          resetProgress: false,
          manageMusic: Boolean(req.body?.permissions?.manageMusic),
          manageAvatars: false,
          manageEconomy: false,
          manageAnnouncement: false,
          manageFeatures: false,
        };
    const initialBudget = isNormalAdmin
      ? Math.max(0, Math.min(100000000, Math.trunc(Number(req.body?.coinBudget ?? 10000) || 0)))
      : null;
    const account = {
      id: `${isNormalAdmin ? 'adm' : 'mod'}_${crypto.randomBytes(6).toString('hex')}`,
      username,
      passwordHash: hashPassword(password),
      role: requestedRole,
      active: true,
      permissions,
      ...(isNormalAdmin ? { coinBudget: initialBudget, coinSpent: 0 } : {}),
      createdAt: Date.now(),
    };
    db.state.admins.push(account);
    await db.saveKey('admins');
    await audit(
      req,
      isNormalAdmin ? 'CREATE_NORMAL_ADMIN' : 'CREATE_MODERATOR',
      account.username,
      `${JSON.stringify(account.permissions)}${isNormalAdmin ? ` budget=${initialBudget}` : ''}`
    );
    res.json({
      ok: true,
      moderator: {
        id: account.id,
        username: account.username,
        role: account.role,
        active: account.active,
        permissions: account.permissions,
        ...(isNormalAdmin ? { coinBudget: initialBudget, coinSpent: 0 } : {}),
      },
    });
  });

  router.patch('/admin/security/moderators/:id', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const account = db.state.admins.find(
      (a) => a.id === req.params.id && (a.role === 'moderator' || a.role === 'admin')
    );
    if (!account) return res.status(404).json({ ok: false, error: 'Staff account not found.' });
    if (typeof req.body?.active === 'boolean') {
      account.active = req.body.active;
      if (!account.active) {
        db.state.sessions = db.state.sessions.filter((s) => s.adminId !== account.id);
        await db.saveKey('sessions');
      }
    }
    if (account.role === 'admin' && req.body?.permissions && typeof req.body.permissions === 'object') {
      account.permissions = {
        ...account.permissions,
        manageFeatures:
          req.body.permissions.manageFeatures !== undefined
            ? Boolean(req.body.permissions.manageFeatures)
            : account.permissions?.manageFeatures !== false,
        manageMusic:
          req.body.permissions.manageMusic !== undefined
            ? Boolean(req.body.permissions.manageMusic)
            : account.permissions?.manageMusic !== false,
      };
    }
    if (account.role === 'moderator' && req.body?.permissions && typeof req.body.permissions === 'object') {
      account.permissions = {
        viewRooms: Boolean(req.body.permissions.viewRooms),
        manageReports: Boolean(req.body.permissions.manageReports),
        muteSuspend: Boolean(req.body.permissions.muteSuspend),
        closeRooms: Boolean(req.body.permissions.closeRooms),
        renamePlayers: Boolean(req.body.permissions.renamePlayers),
        adjustCoins: false,
        resetProgress: false,
        manageMusic: Boolean(req.body.permissions.manageMusic),
        manageAvatars: false,
        manageEconomy: false,
        manageAnnouncement: false,
        manageFeatures: false,
      };
    }
    await db.saveKey('admins');
    await audit(req, 'UPDATE_STAFF_ACCOUNT', account.username, `role=${account.role}, active=${account.active}`);
    res.json({ ok: true });
  });

  router.delete('/admin/security/moderators/:id', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const idx = db.state.admins.findIndex(
      (a) => a.id === req.params.id && (a.role === 'moderator' || a.role === 'admin')
    );
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Staff account not found.' });
    const [removed] = db.state.admins.splice(idx, 1);
    db.state.sessions = db.state.sessions.filter((s) => s.adminId !== removed.id);
    await db.saveKey('admins');
    await db.saveKey('sessions');
    await audit(req, 'DELETE_STAFF_ACCOUNT', removed.username);
    res.json({ ok: true });
  });

  /* ---------------- AVATAR STORE MANAGEMENT (ADMIN UPLOAD + SUPER ADMIN PRICING) ---------------- */
  const DEFAULT_AVATAR_PRICE_BY_CATEGORY = {
    basic: 1500,
    rare: 3500,
    epic: 6000,
    legendary: 9000,
  };

  router.get('/admin/avatars', requireAdminAuth, requirePerm('manageAvatars'), (_req, res) => {
    const allPlayers = db.getAllPlayers();
    const avatars = (db.state.avatars || []).map((av) => {
      const owners = allPlayers
        .filter((p) => Array.isArray(p.ownedAvatars) && p.ownedAvatars.includes(av.id))
        .map((p) => ({ playerId: p.playerId, name: p.name }));
      return {
        ...av,
        purchaseCount: owners.length,
        owners,
      };
    });
    const totalPurchases = avatars.reduce((acc, a) => acc + a.purchaseCount, 0);
    const totalRevenue = db.state.transactions
      .filter((t) => String(t.reason || '').startsWith('Avatar Store:'))
      .reduce((acc, t) => acc + Math.abs(Number(t.amount || 0)), 0);

    res.json({
      ok: true,
      avatars,
      stats: {
        totalAvatars: avatars.length,
        enabledAvatars: avatars.filter((a) => a.enabled).length,
        totalPurchases,
        totalRevenue,
      },
    });
  });

  router.post('/admin/avatars', requireAdminAuth, requirePerm('manageAvatars'), async (req, res) => {
    const isOwner = req.admin.role === 'super_admin';
    const name = String(req.body?.name || '').trim().slice(0, 32);
    const category = ['basic', 'rare', 'epic', 'legendary'].includes(req.body?.category)
      ? req.body.category
      : 'basic';
    const defaultCatPrice = DEFAULT_AVATAR_PRICE_BY_CATEGORY[category] || 1500;
    const image = sanitizeAvatar(req.body?.image, '🎭');
    const enabled = req.body?.enabled !== false;

    if (!name || name.length < 2) {
      return res.status(400).json({ ok: false, error: 'Avatar name (2–32 chars) is required.' });
    }

    let price = defaultCatPrice;
    if (isOwner) {
      const rawPrice = Math.trunc(Number(req.body?.price || 0));
      if (!Number.isFinite(rawPrice) || rawPrice < 1000 || rawPrice > 10000) {
        return res.status(400).json({ ok: false, error: 'Avatar price must be between 1,000 and 10,000 coins.' });
      }
      price = Math.max(1000, Math.min(10000, rawPrice));
    } else if (req.body?.price !== undefined && Math.trunc(Number(req.body.price)) !== defaultCatPrice) {
      return res.status(403).json({
        ok: false,
        error: 'Forbidden: Only Super Admin can set avatar prices. Select category (Basic/Rare/Epic/Legendary) only.',
      });
    }

    const avatar = {
      id: `av_${category}_${crypto.randomBytes(4).toString('hex')}`,
      name,
      category,
      price,
      image,
      enabled,
      createdAt: Date.now(),
    };
    db.state.avatars.push(avatar);
    await db.saveKey('avatars');
    await audit(req, 'CREATE_AVATAR', avatar.id, `${avatar.name} (${avatar.category}, ${avatar.price} coins)`);
    res.json({ ok: true, avatar });
  });

  router.patch('/admin/avatars/:id', requireAdminAuth, requirePerm('manageAvatars'), async (req, res) => {
    const isOwner = req.admin.role === 'super_admin';
    const avatar = (db.state.avatars || []).find((a) => a.id === req.params.id);
    if (!avatar) return res.status(404).json({ ok: false, error: 'Avatar not found.' });

    if (!isOwner && req.body?.price !== undefined && Math.trunc(Number(req.body.price)) !== avatar.price) {
      return res.status(403).json({
        ok: false,
        error: 'Forbidden: Only Super Admin can set or change avatar prices.',
      });
    }

    if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
      avatar.name = req.body.name.trim().slice(0, 32);
    }
    if (['basic', 'rare', 'epic', 'legendary'].includes(req.body?.category)) {
      avatar.category = req.body.category;
    }
    if (isOwner && req.body?.price !== undefined) {
      const rawPrice = Math.trunc(Number(req.body.price));
      if (!Number.isFinite(rawPrice) || rawPrice < 1000 || rawPrice > 10000) {
        return res.status(400).json({ ok: false, error: 'Avatar price must be between 1,000 and 10,000 coins.' });
      }
      avatar.price = rawPrice;
    }
    let imageChanged = false;
    if (typeof req.body?.image === 'string' && req.body.image.trim().length > 0) {
      const nextImg = sanitizeAvatar(req.body.image, avatar.image);
      if (nextImg !== avatar.image) {
        avatar.image = nextImg;
        imageChanged = true;
      }
    }
    if (typeof req.body?.enabled === 'boolean') {
      avatar.enabled = req.body.enabled;
    }

    await db.saveKey('avatars');

    if (imageChanged) {
      for (const pl of db.getAllPlayers()) {
        if (pl.equippedAvatarId === avatar.id) {
          const updated = await db.upsertPlayer(pl.playerId, { avatar: avatar.image });
          syncPlayerIdentityAcrossRooms?.(updated, 'avatar_updated');
        }
      }
    }

    await audit(req, 'UPDATE_AVATAR', avatar.id, `${avatar.name} (${avatar.category}, ${avatar.price} coins, enabled=${avatar.enabled})`);
    res.json({ ok: true, avatar });
  });

  /* ---------------- ADMIN & SUPER ADMIN: THEME MANAGEMENT ---------------- */
  router.get('/admin/themes', requireAdminAuth, (_req, res) => {
    const players = db.getAllPlayers();
    const themeList = db.state.themes || [];
    const themeById = new Map(themeList.map((t) => [t.id, t]));

    const themes = themeList.map((t) => {
      const owners = players
        .filter((p) => isDefaultFreeTheme(t.id) || (Array.isArray(p.unlockedThemes) && p.unlockedThemes.includes(t.id)))
        .map((p) => ({
          playerId: p.playerId,
          name: p.name,
          equipped:
            t.gameType === 'snakes'
              ? (p.snakesTheme || DEFAULT_SNAKES_THEME_ID) === t.id
              : (p.boardTheme || DEFAULT_THEME_ID) === t.id,
        }));
      return {
        ...t,
        ownerCount: owners.length,
        owners,
      };
    });

    const playerOwnership = players
      .map((p) => {
        const rawUnlocked = Array.isArray(p.unlockedThemes) ? p.unlockedThemes : [DEFAULT_THEME_ID];
        const unlockedThemes = Array.from(new Set([DEFAULT_THEME_ID, ...rawUnlocked]));
        const purchasedThemes = unlockedThemes.filter((id) => !isDefaultFreeTheme(id) && themeById.has(id));
        return {
          playerId: p.playerId,
          name: p.name,
          avatar: p.avatar,
          coins: p.coins,
          boardTheme: p.boardTheme || DEFAULT_THEME_ID,
          snakesTheme: p.snakesTheme || DEFAULT_SNAKES_THEME_ID,
          purchasedThemeCount: purchasedThemes.length,
          totalOwnedCount: unlockedThemes.length,
          purchasedThemes,
          unlockedThemes,
          lastSeenAt: p.lastSeenAt || p.createdAt || 0,
        };
      })
      .sort((a, b) => b.purchasedThemeCount - a.purchasedThemeCount || b.lastSeenAt - a.lastSeenAt);

    const totalPurchases = playerOwnership.reduce((acc, p) => acc + p.purchasedThemeCount, 0);
    const totalRevenue = (db.state.transactions || [])
      .filter((t) => String(t.reason || '').startsWith('Theme Store:'))
      .reduce((acc, t) => acc + Math.abs(Number(t.amount || 0)), 0);

    res.json({
      ok: true,
      themes,
      playerOwnership,
      stats: {
        totalThemes: themes.length,
        premiumThemes: themes.filter((t) => !isDefaultFreeTheme(t.id)).length,
        enabledThemes: themes.filter((t) => t.enabled !== false).length,
        totalPurchases,
        totalRevenue,
      },
    });
  });

  router.post('/admin/themes', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 36);
    const gameType = req.body?.gameType === 'snakes' ? 'snakes' : 'ludo';
    const category = ['rare', 'epic', 'legendary'].includes(req.body?.category) ? req.body.category : 'epic';
    const rawPrice = Math.trunc(Number(req.body?.price || 0));
    const customBackdrop = sanitizeThemeImageUrl(req.body?.customBackdrop);
    const frameColor = /^#[0-9a-f]{6}$/i.test(String(req.body?.frameColor || '').trim())
      ? String(req.body.frameColor).trim()
      : '#f7c331';
    const emblem = String(req.body?.emblem || '🖼️').trim().slice(0, 4) || '🖼️';
    const accent =
      String(req.body?.accent || '').trim().slice(0, 120) ||
      'Custom arena backdrop with classic centered corks & all game modes';

    if (!name || name.length < 2) {
      return res.status(400).json({ ok: false, error: 'Theme name (2–36 chars) is required.' });
    }
    if (!Number.isFinite(rawPrice) || rawPrice < 100 || rawPrice > 50000) {
      return res.status(400).json({ ok: false, error: 'Theme price must be between 100 and 50,000 coins.' });
    }
    if (!customBackdrop) {
      return res.status(400).json({
        ok: false,
        error: 'Upload a valid theme image (PNG/JPEG/WebP under ~400KB) or https:// image URL.',
      });
    }

    const theme = {
      id: `thm_${crypto.randomBytes(4).toString('hex')}`,
      gameType,
      name,
      category,
      price: rawPrice,
      isDefault: false,
      enabled: true,
      emblem,
      accent,
      bgClass: 'bg-white/95',
      borderColor: frameColor,
      frameColor,
      customBackdrop,
      swatch: [frameColor, '#1344a6', '#dc2626', '#16a34a'],
      createdAt: Date.now(),
    };
    db.state.themes.push(theme);
    await db.saveKey('themes');
    await audit(req, 'CREATE_THEME', theme.id, `${theme.name} (${theme.price} coins)`);
    res.json({ ok: true, theme });
  });

  router.patch('/admin/themes/:id', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const theme = (db.state.themes || []).find((t) => t.id === req.params.id);
    if (!theme) return res.status(404).json({ ok: false, error: 'Theme not found.' });
    if (isDefaultFreeTheme(theme.id)) {
      return res.status(400).json({ ok: false, error: 'Default free theme stays free and enabled for everyone.' });
    }
    if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
      theme.name = req.body.name.trim().slice(0, 36);
    }
    if (req.body?.price !== undefined) {
      const p = Math.trunc(Number(req.body.price));
      if (!Number.isFinite(p) || p < 100 || p > 50000) {
        return res.status(400).json({ ok: false, error: 'Theme price must be between 100 and 50,000 coins.' });
      }
      theme.price = p;
    }
    if (typeof req.body?.enabled === 'boolean') {
      theme.enabled = req.body.enabled;
    }
    await db.saveKey('themes');
    await audit(req, 'UPDATE_THEME', theme.id, `${theme.name} (${theme.price} coins, enabled=${theme.enabled})`);
    res.json({ ok: true, theme });
  });

  /* ---------------- ADMIN & SUPER ADMIN: ROYAL MUSIC LIBRARY + SLOT MUSIC ---------------- */
  router.get('/admin/music', requireAdminAuth, requirePerm('manageMusic'), (_req, res) => {
    res.json({
      ok: true,
      music: getMusicSummary(db),
      tracks: getPublicMusicLibrary(db, true),
    });
  });

  router.post('/admin/music/library', requireAdminAuth, requirePerm('manageMusic'), async (req, res) => {
    const title = String(req.body?.title || '').trim().slice(0, 64);
    const artist = String(req.body?.artist || 'Royal Artist').trim().slice(0, 48) || 'Royal Artist';
    const category = String(req.body?.category || 'Royal').trim().slice(0, 28) || 'Royal';
    const coverImage = sanitizeMusicCoverImage(req.body?.coverImage);
    const price = Math.max(0, Math.min(100000, Math.trunc(Number(req.body?.price || 0) || 0)));
    const durationSec = Math.max(0, Math.min(3600, Math.round(Number(req.body?.durationSec || 0))));
    const rawDataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
    const rawExternalUrl = typeof req.body?.externalUrl === 'string' ? req.body.externalUrl.trim() : '';

    if (title.length < 2) {
      return res.status(400).json({ ok: false, error: 'Song title (min 2 characters) is required.' });
    }

    const now = Date.now();
    const id = `trk_${crypto.randomBytes(6).toString('hex')}`;
    let record;

    if (rawDataUrl) {
      const m = /^data:([^;,]+);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(rawDataUrl);
      if (!m) {
        return res.status(400).json({ ok: false, error: 'Invalid audio file data. Use MP3, WAV, OGG, M4A, or WebM.' });
      }
      const mimeType = m[1].toLowerCase().trim();
      if (!ALLOWED_AUDIO_MIMES.has(mimeType)) {
        return res.status(400).json({ ok: false, error: `Unsupported audio format (${mimeType}).` });
      }
      const cleanBase64 = m[2].replace(/\s+/g, '');
      const buf = Buffer.from(cleanBase64, 'base64');
      if (buf.length < 128) {
        return res.status(400).json({ ok: false, error: 'Uploaded audio file is empty or too small.' });
      }
      if (buf.length > MAX_MUSIC_BYTES) {
        return res.status(400).json({ ok: false, error: 'Audio file must be 8 MB or smaller.' });
      }
      record = {
        id,
        title,
        artist,
        category,
        coverImage,
        price,
        mimeType,
        sizeBytes: buf.length,
        durationSec,
        audioBase64: cleanBase64,
        externalUrl: null,
        enabled: req.body?.enabled !== false,
        uploadedBy: req.admin.username,
        createdAt: now,
        updatedAt: now,
      };
    } else if (rawExternalUrl) {
      if (!/^https:\/\/[^\s"'<>]{6,500}$/i.test(rawExternalUrl)) {
        return res.status(400).json({ ok: false, error: 'Audio URL must start with https://' });
      }
      record = {
        id,
        title,
        artist,
        category,
        coverImage,
        price,
        mimeType: 'audio/mpeg',
        sizeBytes: 0,
        durationSec,
        audioBase64: null,
        externalUrl: rawExternalUrl,
        enabled: req.body?.enabled !== false,
        uploadedBy: req.admin.username,
        createdAt: now,
        updatedAt: now,
      };
    } else {
      return res.status(400).json({ ok: false, error: 'Please select an audio file or provide an https:// URL.' });
    }

    if (!Array.isArray(db.state.musicLibrary)) db.state.musicLibrary = [];
    db.state.musicLibrary.unshift(record);
    await db.saveKey('musicLibrary');
    io?.emit('music_library_update', { tracks: getPublicMusicLibrary(db, false) });
    await audit(req, 'ADD_MUSIC_TRACK', id, `${title} — ${artist} [${category}]`);
    res.json({ ok: true, track: toPublicLibraryTrack(record), tracks: getPublicMusicLibrary(db, true) });
  });

  router.patch('/admin/music/library/:id', requireAdminAuth, requirePerm('manageMusic'), async (req, res) => {
    const id = String(req.params.id || '').trim();
    const track = (db.state.musicLibrary || []).find((t) => t.id === id);
    if (!track) return res.status(404).json({ ok: false, error: 'Song not found.' });

    if (typeof req.body?.title === 'string') {
      const cleanTitle = req.body.title.trim().slice(0, 64);
      if (cleanTitle.length < 2) return res.status(400).json({ ok: false, error: 'Title must be at least 2 characters.' });
      track.title = cleanTitle;
    }
    if (typeof req.body?.artist === 'string') {
      track.artist = req.body.artist.trim().slice(0, 48) || 'Royal Artist';
    }
    if (typeof req.body?.category === 'string') {
      track.category = req.body.category.trim().slice(0, 28) || 'Royal';
    }
    if (req.body?.coverImage !== undefined) {
      track.coverImage = sanitizeMusicCoverImage(req.body.coverImage);
    }
    if (req.body?.price !== undefined) {
      const p = Math.trunc(Number(req.body.price));
      if (!Number.isFinite(p) || p < 0 || p > 100000) {
        return res.status(400).json({ ok: false, error: 'Song price must be between 0 (Free) and 100,000 coins.' });
      }
      track.price = p;
    }
    if (typeof req.body?.enabled === 'boolean') {
      track.enabled = req.body.enabled;
    }
    if (typeof req.body?.externalUrl === 'string' && req.body.externalUrl.trim()) {
      const cleanUrl = req.body.externalUrl.trim();
      if (!/^https:\/\/[^\s"'<>]{6,500}$/i.test(cleanUrl)) {
        return res.status(400).json({ ok: false, error: 'Audio URL must start with https://' });
      }
      track.externalUrl = cleanUrl;
      track.audioBase64 = null;
      track.sizeBytes = 0;
    } else if (typeof req.body?.dataUrl === 'string' && req.body.dataUrl.trim()) {
      const m = /^data:([^;,]+);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(req.body.dataUrl.trim());
      if (!m) return res.status(400).json({ ok: false, error: 'Invalid audio file data.' });
      const mimeType = m[1].toLowerCase().trim();
      if (!ALLOWED_AUDIO_MIMES.has(mimeType)) {
        return res.status(400).json({ ok: false, error: `Unsupported audio format (${mimeType}).` });
      }
      const cleanBase64 = m[2].replace(/\s+/g, '');
      const buf = Buffer.from(cleanBase64, 'base64');
      if (buf.length < 128 || buf.length > MAX_MUSIC_BYTES) {
        return res.status(400).json({ ok: false, error: 'Audio file must be between 128B and 8 MB.' });
      }
      track.audioBase64 = cleanBase64;
      track.mimeType = mimeType;
      track.sizeBytes = buf.length;
      track.externalUrl = null;
    }
    track.updatedAt = Date.now();
    await db.saveKey('musicLibrary');
    io?.emit('music_library_update', { tracks: getPublicMusicLibrary(db, false) });
    await audit(req, 'EDIT_MUSIC_TRACK', id, `${track.title} — ${track.artist} (enabled=${track.enabled !== false})`);
    res.json({ ok: true, track: toPublicLibraryTrack(track), tracks: getPublicMusicLibrary(db, true) });
  });

  router.delete('/admin/music/library/:id', requireAdminAuth, requirePerm('manageMusic'), async (req, res) => {
    const id = String(req.params.id || '').trim();
    const list = db.state.musicLibrary || [];
    const idx = list.findIndex((t) => t.id === id);
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Song not found.' });
    const [removed] = list.splice(idx, 1);
    await db.saveKey('musicLibrary');
    io?.emit('music_library_update', { tracks: getPublicMusicLibrary(db, false) });
    await audit(req, 'DELETE_MUSIC_TRACK', id, removed.title);
    res.json({ ok: true, tracks: getPublicMusicLibrary(db, true) });
  });

  router.post('/admin/music/:slot', requireAdminAuth, requirePerm('manageMusic'), async (req, res) => {
    const slot = req.params.slot === 'home' ? 'home' : req.params.slot === 'game' ? 'game' : null;
    if (!slot) return res.status(400).json({ ok: false, error: 'Slot must be "home" or "game".' });

    const fileName = String(req.body?.fileName || `${slot}-music`).trim().slice(0, 80) || `${slot}-music`;
    const rawDataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
    const rawExternalUrl = typeof req.body?.externalUrl === 'string' ? req.body.externalUrl.trim() : '';

    if (rawDataUrl) {
      const m = /^data:([^;,]+);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(rawDataUrl);
      if (!m) {
        return res.status(400).json({ ok: false, error: 'Invalid audio file data. Please upload MP3, WAV, OGG, M4A, or WebM.' });
      }
      const mimeType = m[1].toLowerCase().trim();
      if (!ALLOWED_AUDIO_MIMES.has(mimeType)) {
        return res.status(400).json({ ok: false, error: `Unsupported audio format (${mimeType}). Use MP3, WAV, OGG, M4A, AAC, or WebM.` });
      }
      const cleanBase64 = m[2].replace(/\s+/g, '');
      const buf = Buffer.from(cleanBase64, 'base64');
      if (buf.length < 128) {
        return res.status(400).json({ ok: false, error: 'Uploaded audio file is empty or too small.' });
      }
      if (buf.length > MAX_MUSIC_BYTES) {
        return res.status(400).json({ ok: false, error: 'Audio file must be 8 MB or smaller.' });
      }
      db.state.music[slot] = {
        fileName,
        mimeType,
        sizeBytes: buf.length,
        audioBase64: cleanBase64,
        externalUrl: null,
        updatedAt: Date.now(),
        updatedBy: req.admin.username,
      };
    } else if (rawExternalUrl) {
      if (!/^https:\/\/[^\s"'<>]{6,500}$/i.test(rawExternalUrl)) {
        return res.status(400).json({ ok: false, error: 'Song URL must be a valid https:// audio link.' });
      }
      db.state.music[slot] = {
        fileName,
        mimeType: 'audio/mpeg',
        sizeBytes: 0,
        audioBase64: null,
        externalUrl: rawExternalUrl,
        updatedAt: Date.now(),
        updatedBy: req.admin.username,
      };
    } else {
      return res.status(400).json({ ok: false, error: 'Please select a downloaded audio file or provide an https:// audio URL.' });
    }

    await db.saveKey('music');
    const summary = getMusicSummary(db);
    const updatedCfg = await db.updateConfig({ music: summary });
    onConfigUpdated?.(updatedCfg);
    await audit(req, 'UPLOAD_MUSIC', slot, `${fileName} (${db.state.music[slot].sizeBytes} bytes)`);
    res.json({ ok: true, music: summary, config: getPublicConfig(updatedCfg) });
  });

  router.delete('/admin/music/:slot', requireAdminAuth, requirePerm('manageMusic'), async (req, res) => {
    const slot = req.params.slot === 'home' ? 'home' : req.params.slot === 'game' ? 'game' : null;
    if (!slot) return res.status(400).json({ ok: false, error: 'Slot must be "home" or "game".' });
    db.state.music[slot] = null;
    await db.saveKey('music');
    const summary = getMusicSummary(db);
    const updatedCfg = await db.updateConfig({ music: summary });
    onConfigUpdated?.(updatedCfg);
    await audit(req, 'CLEAR_MUSIC', slot, 'Reset to default built-in song');
    res.json({ ok: true, music: summary, config: getPublicConfig(updatedCfg) });
  });

  router.post('/admin/security/force-logout', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const keepCurrent = req.body?.keepCurrent !== false;
    await db.revokeAllSessions(keepCurrent ? req.adminSession.token : null);
    await audit(req, 'FORCE_LOGOUT_ALL', keepCurrent ? 'all_other_sessions' : 'all_sessions');
    res.json({ ok: true });
  });

  /* ---------------- COMPETITIVE TOURNAMENTS (PLAYER HUB + ADMIN / SUPER ADMIN CONTROL) ---------------- */
  router.get('/tournaments', (req, res) => {
    const playerId = sanitizePlayerId(req.query?.playerId, '');
    const list = Array.isArray(db.state.tournaments) ? db.state.tournaments : [];
    const safeList = list.map((t) => ({
      ...t,
      inviteCode: t.format === 'friends' ? undefined : null,
      hasInviteCode: t.format === 'friends',
    }));
    const player = playerId ? db.getPlayer(playerId) : null;
    res.json({
      ok: true,
      tournaments: safeList,
      live: safeList.filter((t) => t.status === 'live' || t.status === 'paused'),
      upcoming: safeList.filter((t) => t.status === 'upcoming'),
      myTournaments: playerId
        ? safeList.filter((t) => (t.participants || []).some((p) => p.playerId === playerId))
        : [],
      history: safeList.filter((t) => t.status === 'completed' || t.status === 'cancelled'),
      myTrophies: player
        ? {
            trophies: Number(player.trophies || 0),
            badges: Array.isArray(player.badges) ? player.badges : [],
            goldenDiceUnlocked: Boolean(player.goldenDiceUnlocked),
            championTitleUntil: player.championTitleUntil ?? null,
          }
        : null,
    });
  });

  router.post('/tournaments/:id/join', async (req, res) => {
    const ip = getClientIp(req);
    if (!rateLimiter.allow(`tour_join:${ip}`, 15, 60000)) {
      return res.status(429).json({ ok: false, error: 'Too many requests. Please wait.' });
    }
    const playerId = sanitizePlayerId(req.body?.playerId, '');
    const player = playerId ? db.getPlayer(playerId) : null;
    if (!player || !player.identitySet) {
      return res.status(400).json({ ok: false, error: 'Set your Player Identity before joining a tournament.' });
    }
    if (player.banned) {
      return res.status(403).json({ ok: false, error: 'Banned players cannot enter tournaments.' });
    }
    const t = (db.state.tournaments || []).find((item) => item.id === req.params.id);
    if (!t) return res.status(404).json({ ok: false, error: 'Tournament not found.' });
    if (t.status !== 'upcoming') {
      return res.status(400).json({ ok: false, error: 'Registration is closed for this tournament.' });
    }
    if ((t.participants || []).some((p) => p.playerId === playerId)) {
      return res.json({ ok: true, tournament: t, player: decoratePlayerForClient(db, player) });
    }
    if ((t.participants || []).length >= t.maxPlayers) {
      return res.status(400).json({ ok: false, error: 'Tournament is full.' });
    }
    if (t.format === 'friends' && t.inviteCode) {
      const entered = String(req.body?.inviteCode || '').trim().toUpperCase();
      if (entered !== String(t.inviteCode).toUpperCase()) {
        return res.status(403).json({ ok: false, error: 'Valid Friends Tournament invite code required.' });
      }
    }
    const fee = Math.max(0, Number(t.entryFee || 0));
    if (fee > 0 && (player.coins || 0) < fee) {
      return res.status(400).json({ ok: false, error: `Insufficient coins! Need ${fee.toLocaleString()} coins to enter.` });
    }

    let updatedPlayer = player;
    if (fee > 0) {
      updatedPlayer = await db.upsertPlayer(playerId, { coins: (player.coins || 0) - fee });
      await db.addTransaction({
        playerId,
        amount: -fee,
        reason: `Tournament Entry (${t.name})`,
        actor: 'system',
      });
    }

    t.participants.push({
      playerId,
      name: updatedPlayer.name,
      avatar: updatedPlayer.avatar,
      joinedAt: Date.now(),
      disqualified: false,
      paidFee: fee,
    });
    t.locked = true; // Lock rules & prizes once registration begins
    await db.saveKey('tournaments');
    res.json({ ok: true, tournament: t, coins: updatedPlayer.coins, player: decoratePlayerForClient(db, updatedPlayer) });
  });

  router.get('/admin/tournaments', requireAdminAuth, requireAdminOrOwner, (_req, res) => {
    res.json({ ok: true, tournaments: db.state.tournaments || [] });
  });

  router.post('/admin/tournaments', requireAdminAuth, requireAdminOrOwner, async (req, res) => {
    const tournament = await createTournamentRecord(db, req.body || {}, req.admin.username);
    await audit(req, 'CREATE_TOURNAMENT', tournament.id, `${tournament.name} (${tournament.maxPlayers}P, ${tournament.gameType})`);
    res.json({ ok: true, tournament });
  });

  router.post('/admin/tournaments/:id/action', requireAdminAuth, requireAdminOrOwner, async (req, res) => {
    const t = (db.state.tournaments || []).find((item) => item.id === req.params.id);
    if (!t) return res.status(404).json({ ok: false, error: 'Tournament not found.' });
    const action = String(req.body?.action || '').trim();

    if (action === 'start' || action === 'resume') {
      if (t.status !== 'upcoming' && t.status !== 'paused') {
        return res.status(400).json({ ok: false, error: 'Tournament cannot be started from its current state.' });
      }
      if (t.status === 'upcoming') {
        const activeIds = (t.participants || []).filter((p) => !p.disqualified).map((p) => p.playerId);
        if (activeIds.length < 2) {
          return res.status(400).json({ ok: false, error: 'Need at least 2 registered players to start the bracket.' });
        }
        t.locked = true;
        t.currentRound = 1;
        t.matches = buildRoundMatches(activeIds, 1);
      }
      t.status = 'live';
      t.startedAt = t.startedAt || Date.now();
      await db.saveKey('tournaments');
      await advanceRoundIfReady(db, t);
      await audit(req, 'START_TOURNAMENT', t.id, t.name);
      return res.json({ ok: true, tournament: t });
    }

    if (action === 'pause') {
      if (t.status !== 'live') return res.status(400).json({ ok: false, error: 'Only live tournaments can be paused.' });
      t.status = 'paused';
      await db.saveKey('tournaments');
      await audit(req, 'PAUSE_TOURNAMENT', t.id, t.name);
      return res.json({ ok: true, tournament: t });
    }

    if (action === 'cancel') {
      if (t.status === 'completed') return res.status(400).json({ ok: false, error: 'Already completed.' });
      for (const p of t.participants || []) {
        if (p.paidFee > 0 && !p.refunded) {
          const rec = db.getPlayer(p.playerId);
          if (rec) {
            await db.upsertPlayer(p.playerId, { coins: (rec.coins || 0) + p.paidFee });
            await db.addTransaction({
              playerId: p.playerId,
              amount: p.paidFee,
              reason: `Tournament Cancelled Refund (${t.name})`,
              actor: req.admin.username,
            });
          }
          p.refunded = true;
        }
      }
      t.status = 'cancelled';
      t.notes.push({ at: Date.now(), actor: req.admin.username, note: String(req.body?.reason || 'Cancelled by admin') });
      await db.saveKey('tournaments');
      await audit(req, 'CANCEL_TOURNAMENT', t.id, String(req.body?.reason || t.name));
      return res.json({ ok: true, tournament: t });
    }

    if (action === 'disqualify_player') {
      const targetId = sanitizePlayerId(req.body?.playerId, '');
      const reason = String(req.body?.reason || 'Rule violation / cheating').slice(0, 120);
      const part = (t.participants || []).find((p) => p.playerId === targetId);
      if (!part) return res.status(404).json({ ok: false, error: 'Participant not found.' });
      part.disqualified = true;
      for (const m of t.matches || []) {
        if (m.status !== 'completed' && m.playerIds.includes(targetId)) {
          const opp = m.playerIds.find((id) => id !== targetId) || null;
          m.status = 'completed';
          m.winnerId = opp;
          m.verifiedBy = `${req.admin.username} (DQ: ${reason})`;
          m.finishedAt = Date.now();
        }
      }
      t.notes.push({ at: Date.now(), actor: req.admin.username, note: `Disqualified ${part.name}: ${reason}` });
      await db.saveKey('tournaments');
      await advanceRoundIfReady(db, t);
      await audit(req, 'DISQUALIFY_TOURNAMENT_PLAYER', `${t.id}:${targetId}`, reason);
      return res.json({ ok: true, tournament: t });
    }

    if (action === 'resolve_match') {
      const matchId = String(req.body?.matchId || '');
      const winnerId = sanitizePlayerId(req.body?.winnerId, '');
      const reason = String(req.body?.reason || '').trim().slice(0, 160);
      if (!reason) {
        return res.status(400).json({ ok: false, error: 'A recorded reason is required to manually verify/resolve a match.' });
      }
      const m = (t.matches || []).find((item) => item.id === matchId);
      if (!m || !m.playerIds.includes(winnerId)) {
        return res.status(404).json({ ok: false, error: 'Match or participant not found.' });
      }
      m.status = 'completed';
      m.winnerId = winnerId;
      m.verifiedBy = `${req.admin.username}: ${reason}`;
      m.finishedAt = Date.now();
      t.notes.push({ at: Date.now(), actor: req.admin.username, note: `Match ${matchId} resolved -> ${winnerId} (${reason})` });
      await db.saveKey('tournaments');
      await advanceRoundIfReady(db, t);
      await audit(req, 'RESOLVE_TOURNAMENT_MATCH', matchId, `${winnerId} (${reason})`);
      return res.json({ ok: true, tournament: t });
    }

    if (action === 'distribute_rewards') {
      if (t.status !== 'completed') {
        return res.status(400).json({ ok: false, error: 'Tournament must be completed before distributing rewards.' });
      }
      await distributeTournamentRewards(db, t);
      await audit(req, 'DISTRIBUTE_TOURNAMENT_REWARDS', t.id, t.name);
      return res.json({ ok: true, tournament: t });
    }

    return res.status(400).json({ ok: false, error: 'Unknown tournament action.' });
  });

  router.delete('/admin/tournaments/:id', requireAdminAuth, requireAdminOrOwner, async (req, res) => {
    const idx = (db.state.tournaments || []).findIndex((t) => t.id === req.params.id);
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Tournament not found.' });
    const [removed] = db.state.tournaments.splice(idx, 1);
    await db.saveKey('tournaments');
    await audit(req, 'DELETE_TOURNAMENT', removed.id, removed.name);
    res.json({ ok: true });
  });

  // Super Admin ONLY: Online player notifications & Telegram phone message alerts
  router.get('/admin/superadmin-alerts', requireAdminAuth, requireSuperAdmin, (_req, res) => {
    const alerts = Array.isArray(db.state.superAdminAlerts) ? db.state.superAdminAlerts : [];
    const unreadCount = alerts.filter((a) => !a.read).length;
    res.json({
      ok: true,
      alerts,
      unreadCount,
      telegram: getTelegramStatus
        ? getTelegramStatus()
        : { configured: false, enabled: true, fromEnv: false, chatId: '', botTokenMasked: '' },
    });
  });

  router.post('/admin/superadmin-alerts/read', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const list = await db.markSuperAdminAlertsRead(req.body?.id || null);
    res.json({
      ok: true,
      unreadCount: list.filter((a) => !a.read).length,
    });
  });

  router.delete('/admin/superadmin-alerts', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    await db.clearSuperAdminAlerts();
    await audit(req, 'CLEAR_SUPERADMIN_ALERTS', 'alerts', 'Cleared online player alerts');
    res.json({ ok: true });
  });

  router.post('/admin/superadmin-alerts/telegram', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const botToken = typeof req.body?.telegramBotToken === 'string' ? req.body.telegramBotToken.trim() : undefined;
    const chatId = typeof req.body?.telegramChatId === 'string' ? req.body.telegramChatId.trim() : undefined;
    const clearToken = req.body?.clearToken === true;
    const enabled = typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined;

    if (botToken && !/^\d{6,}:[A-Za-z0-9_-]{20,}$/.test(botToken)) {
      return res.status(400).json({ ok: false, error: 'Invalid Telegram Bot Token format.' });
    }
    if (chatId && !/^-?\d{4,20}$/.test(chatId)) {
      return res.status(400).json({ ok: false, error: 'Invalid Telegram Chat ID (expected numeric ID).' });
    }

    await db.setSuperAdminNotify({
      telegramBotToken: botToken,
      telegramChatId: chatId,
      clearToken,
      enabled,
    });
    await audit(req, 'UPDATE_TELEGRAM_ALERTS', 'telegram', enabled === false ? 'Paused' : 'Updated');
    res.json({
      ok: true,
      telegram: getTelegramStatus
        ? getTelegramStatus()
        : { configured: false, enabled: true, fromEnv: false, chatId: '', botTokenMasked: '' },
    });
  });

  router.post('/admin/superadmin-alerts/test', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const result = sendSuperAdminTestAlert
      ? await sendSuperAdminTestAlert(req.admin?.username || 'Owner')
      : null;
    res.json({
      ok: true,
      alert: result?.alert || null,
      telegramResult: result?.telegramResult || { ok: false, skipped: true, reason: 'Unavailable' },
    });
  });

  return router;
}
