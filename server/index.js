import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import helmet from 'helmet';
import { Server } from 'socket.io';
import cors from 'cors';
import {
  TURN_DURATION_MS,
  getActiveColorsForCount,
  createInitialTokens,
  getMovableTokenIds,
  getNextTurnColor,
  resolveMove,
  chooseBestBotMove,
  rollDiceWithYardAssist,
} from '../shared/ludoCore.js';
import {
  canSnakePlayerMove,
  createInitialSnakeTokens,
  resolveSnakeMove,
} from '../shared/snakesLaddersCore.js';
import { advanceRoundIfReady, evaluateTournamentWinner } from './tournaments.js';
import {
  SlidingRateLimiter,
  generateSeatToken,
  getClientIp,
  isOriginAllowed,
  loadEnvFile,
  parseAllowedOrigins,
  safeEqual,
  sanitizeAvatar,
  sanitizeChatText,
  sanitizeCountry,
  sanitizeGiftEmoji,
  sanitizeName,
  sanitizePlayerId,
  sanitizeRoomCode,
  secureRandomInt,
  validateUsername,
} from './security.js';
import {
  DEFAULT_SNAKES_THEME_ID,
  DEFAULT_THEME_ID,
  getThemeCatalogItem,
  isDefaultFreeTheme,
  playerOwnsTheme,
  sanitizeThemeId,
} from '../shared/themeCatalog.js';
import { DataStore } from './db.js';
import { createApiRouter, getPublicConfig } from './adminRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

loadEnvFile(path.join(ROOT_DIR, '.env'));

const PORT = Number(process.env.PORT || 3001);
const STEP_MS = 145;
const INITIAL_VIDEO_PASSKEY = String(process.env.VIDEO_ROOM_PASSKEY || '2007').trim();
const ALLOWED_ORIGINS = parseAllowedOrigins(process.env.ALLOWED_ORIGINS);
const ADMIN_SESSION_TTL_HOURS = Math.max(1, Number(process.env.ADMIN_SESSION_TTL_HOURS || 8));

const db = new DataStore({
  databaseUrl: process.env.DATABASE_URL || '',
  dataFilePath: process.env.DATA_FILE_PATH || path.join(ROOT_DIR, 'data', 'db.json'),
  initialVideoPasskey: INITIAL_VIDEO_PASSKEY,
});

await db.init({
  superAdminUsername: process.env.SUPER_ADMIN_USERNAME || 'owner',
  superAdminPassword: process.env.SUPER_ADMIN_PASSWORD || '',
});

const rateLimiter = new SlidingRateLimiter();

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(
  helmet({
    crossOriginEmbedderPolicy: false,
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        mediaSrc: ["'self'", 'data:', 'blob:', 'mediastream:', 'https:'],
        connectSrc: ["'self'", 'ws:', 'wss:', 'https:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  })
);

app.use(
  cors((req, callback) => {
    const origin = req.headers.origin;
    const allowed = isOriginAllowed(origin, req.headers.host, ALLOWED_ORIGINS);
    callback(allowed ? null : new Error('Origin not allowed by CORS'), allowed);
  })
);

app.use('/api/admin/music', express.json({ limit: '14mb' }));
app.use('/api/admin', express.json({ limit: '450kb' }));
app.use(express.json({ limit: '32kb' }));

app.use('/api', (req, res, next) => {
  const ip = getClientIp(req);
  if (!rateLimiter.allow(`http:${ip}`, 120, 60000)) {
    return res.status(429).json({ ok: false, error: 'Too many requests. Please slow down.' });
  }
  return next();
});

const server = http.createServer(app);
const io = new Server(server, {
  allowRequest: (req, callback) => {
    const origin = req.headers.origin;
    const allowed = isOriginAllowed(origin, req.headers.host, ALLOWED_ORIGINS);
    callback(null, allowed);
  },
  maxHttpBufferSize: 32 * 1024,
});

// In-memory active rooms & matchmaking store
const rooms = new Map();
const onlineQueues = new Map();
function getOnlineQueue(gameType, count) {
  const key = `${gameType}:${count}`;
  let q = onlineQueues.get(key);
  if (!q) {
    q = [];
    onlineQueues.set(key, q);
  }
  return q;
}
const playerSockets = new Map();

function bindSocketIdentity(socket, playerId) {
  if (!playerId) return;
  if (socket.data.playerId && socket.data.playerId !== playerId) {
    playerSockets.get(socket.data.playerId)?.delete(socket);
  }
  socket.data.playerId = playerId;
  let set = playerSockets.get(playerId);
  if (!set) {
    set = new Set();
    playerSockets.set(playerId, set);
  }
  set.add(socket);
}

function unbindSocketIdentity(socket) {
  const pid = socket.data?.playerId;
  if (!pid) return;
  const set = playerSockets.get(pid);
  if (set) {
    set.delete(socket);
    if (set.size === 0) playerSockets.delete(pid);
  }
}

function sanitizePlayerForSocket(player) {
  if (!player) return null;
  const { recoveryCodeHash, loginActivity, lastIp, email, ...safe } = player;
  return {
    ...safe,
    nextUsernameChangeAt: db.getNextUsernameChangeAt(player),
    serverNow: Date.now(),
  };
}

function syncPlayerIdentityAcrossRooms(player, reason = 'sync') {
  if (!player?.playerId) return;
  for (const room of rooms.values()) {
    let changed = false;
    for (const seat of room.players) {
      if (!seat.isBot && seat.playerId === player.playerId) {
        seat.name = player.name;
        seat.avatar = player.avatar;
        seat.coins = player.coins;
        changed = true;
      }
    }
    if (changed) {
      if (reason === 'admin_rename' || reason === 'admin_reset') {
        const msg = {
          id: `sys_${Date.now()}_${secureRandomInt(1000, 9999)}`,
          system: true,
          text: `Admin updated a player's username to ${player.name}.`,
          timestamp: Date.now(),
        };
        room.chatHistory.push(msg);
        if (room.chatHistory.length > 80) room.chatHistory.shift();
        io.to(room.code).emit('chat_message', msg);
      }
      broadcastRoom(room);
    }
  }

  const sockets = playerSockets.get(player.playerId);
  if (sockets && sockets.size > 0) {
    const decorated = sanitizePlayerForSocket(player);
    for (const s of sockets) {
      s.emit('player_identity_sync', { player: decorated, reason });
    }
  }
}

const recentOnlineAlerts = new Map();
const ONLINE_ALERT_COOLDOWN_MS = 2 * 60 * 1000;

function resolveTelegramConfig() {
  const envToken = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const envChatId = String(process.env.TELEGRAM_CHAT_ID || '').trim();
  const stored = db.state.superAdminNotify || {};
  const botToken = envToken || String(stored.telegramBotToken || '').trim();
  const chatId = envChatId || String(stored.telegramChatId || '').trim();
  const enabled = envToken && envChatId ? true : stored.enabled !== false;
  return {
    botToken,
    chatId,
    enabled,
    configured: Boolean(botToken && chatId),
    fromEnv: Boolean(envToken && envChatId),
  };
}

function getTelegramPublicStatus() {
  const cfg = resolveTelegramConfig();
  return {
    configured: cfg.configured,
    enabled: cfg.enabled,
    fromEnv: cfg.fromEnv,
    chatId: cfg.chatId || '',
    botTokenMasked: cfg.botToken ? `***${cfg.botToken.slice(-4)}` : '',
  };
}

async function sendTelegramSuperAdminMessage(text) {
  const cfg = resolveTelegramConfig();
  if (!cfg.configured || !cfg.enabled) {
    return { ok: false, skipped: true, reason: cfg.configured ? 'Phone alerts paused.' : 'Telegram not configured.' };
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${cfg.botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: cfg.chatId,
        text: String(text || '').slice(0, 1000),
      }),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      return { ok: false, error: data.description || `Telegram HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || 'Telegram network request failed.' };
  }
}

async function notifySuperAdminPlayerOnline(player, source = 'online', { force = false } = {}) {
  if (!player || !player.playerId || !player.identitySet || player.isBot) return null;
  const now = Date.now();
  if (!force) {
    const lastAt = recentOnlineAlerts.get(player.playerId) || 0;
    if (now - lastAt < ONLINE_ALERT_COOLDOWN_MS) return null;
    recentOnlineAlerts.set(player.playerId, now);
    if (recentOnlineAlerts.size > 2000) {
      for (const [pid, ts] of recentOnlineAlerts.entries()) {
        if (now - ts >= ONLINE_ALERT_COOLDOWN_MS) recentOnlineAlerts.delete(pid);
      }
    }
  }
  const alert = await db.addSuperAdminAlert({
    playerId: player.playerId,
    playerName: player.name || 'Player',
    avatar: player.avatar || '👑',
    country: player.country || 'IN',
    source,
  });
  io.to('superadmin_alerts').emit('superadmin_player_online', { alert });
  const timeStr = new Date(alert.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  const msgText =
    `👑 LUDO KING ROYALE\n` +
    `🟢 Player Came Online: ${alert.playerName} (${alert.playerId})\n` +
    `📍 Country: ${alert.country} • Via: ${source}\n` +
    `🕒 ${timeStr}`;
  const telegramResult = await sendTelegramSuperAdminMessage(msgText);
  return { alert, telegramResult };
}

async function sendSuperAdminTestAlert(adminUsername = 'Owner') {
  const result = await notifySuperAdminPlayerOnline(
    {
      playerId: 'TEST00',
      name: `Test Alert (${adminUsername})`,
      avatar: '🔔',
      country: 'IN',
      identitySet: true,
    },
    'test_ping',
    { force: true }
  );
  return result;
}

async function resolveAuthorizedIdentity(socket, payload, clientIp) {
  const candidateId = sanitizePlayerId(payload?.playerId, '');
  const existing = candidateId ? db.getPlayer(candidateId) : null;
  if (existing && existing.identitySet) {
    bindSocketIdentity(socket, existing.playerId);
    const updated = await db.upsertPlayer(existing.playerId, {
      country: sanitizeCountry(payload?.country || existing.country),
      lastIp: clientIp,
    });
    notifySuperAdminPlayerOnline(updated, 'room_join').catch(() => {});
    return { ok: true, playerId: updated.playerId, storedPlayer: updated };
  }

  const val = validateUsername(payload?.name);
  if (!val.ok) {
    return {
      ok: false,
      requiresIdentity: true,
      error: 'Please set a valid username on the Player Identity Screen first.',
    };
  }

  const finalId = candidateId || (await db.allocatePlayerId());
  if (db.isUsernameTaken(val.name, finalId)) {
    return { ok: false, error: 'Username is already taken. Choose another one.' };
  }
  const storedPlayer = await db.upsertPlayer(finalId, {
    name: val.name,
    identitySet: true,
    identityRegisteredAt: Date.now(),
    avatar: sanitizeAvatar(payload?.avatar, '👑'),
    country: sanitizeCountry(payload?.country),
    lastIp: clientIp,
  });
  bindSocketIdentity(socket, finalId);
  return { ok: true, playerId: finalId, storedPlayer };
}

app.use(
  '/api',
  createApiRouter({
    db,
    rooms,
    io,
    rateLimiter,
    sessionTtlHours: ADMIN_SESSION_TTL_HOURS,
    onConfigUpdated: (updatedConfig) => {
      io.emit('server_config_update', getPublicConfig(updatedConfig));
    },
    syncPlayerIdentityAcrossRooms,
    serializeRoom: (room) => serializeRoom(room),
    emitToRoom: (roomCode, event, payload) => emitToRoom(roomCode, event, payload),
    refundChallengeStakes,
    onPlayerOnline: (player, source) => notifySuperAdminPlayerOnline(player, source).catch(() => {}),
    getTelegramStatus: getTelegramPublicStatus,
    sendSuperAdminTestAlert,
  })
);

function generateRoomCode() {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += chars[secureRandomInt(0, chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function sanitizePlayer(p) {
  return {
    playerId: p.playerId,
    socketId: p.socketId,
    name: p.name,
    avatar: p.avatar,
    country: p.country || 'IN',
    coins: p.coins ?? 2500,
    color: p.color,
    isBot: Boolean(p.isBot),
    isHost: Boolean(p.isHost),
    connected: Boolean(p.connected),
    isMicOn: Boolean(p.isMicOn),
    isSpeaking: Boolean(p.isSpeaking),
    isCameraOn: Boolean(p.isCameraOn),
    missedTurns: p.missedTurns || 0,
    stakeCoins: Number(p.stakeCoins || 0),
    cuts: Number(p.cuts || 0),
  };
}

function getCurrentTurnDurationMs() {
  const sec = Number(db.getConfig().turnDurationSec || 15);
  return Math.max(5000, Math.min(60000, sec * 1000)) || TURN_DURATION_MS;
}

function validateRoomThemeForHost(storedPlayer, requestedRaw, gameType = 'ludo') {
  const fallbackDefault = gameType === 'snakes' ? DEFAULT_SNAKES_THEME_ID : DEFAULT_THEME_ID;
  const preferred = gameType === 'snakes' ? storedPlayer?.snakesTheme : storedPlayer?.boardTheme;
  const hasExplicit = requestedRaw !== undefined && requestedRaw !== null && String(requestedRaw).trim() !== '';
  const themeId = hasExplicit
    ? sanitizeThemeId(requestedRaw, gameType)
    : playerOwnsTheme(storedPlayer?.unlockedThemes, preferred)
      ? sanitizeThemeId(preferred, gameType)
      : fallbackDefault;
  if (isDefaultFreeTheme(themeId)) {
    return {
      ok: true,
      themeId: gameType === 'snakes' ? DEFAULT_SNAKES_THEME_ID : DEFAULT_THEME_ID,
      themeName: gameType === 'snakes' ? 'Classic Temple' : 'Classic Royal',
    };
  }
  const themeItem = getThemeCatalogItem(db.state.themes, themeId);
  if (!themeItem || themeItem.id !== themeId || themeItem.enabled === false) {
    return { ok: false, error: 'Selected theme is currently unavailable.' };
  }
  if (!playerOwnsTheme(storedPlayer?.unlockedThemes, themeId)) {
    return {
      ok: false,
      error: `Purchase "${themeItem.name}" in the Store before creating a match with it!`,
    };
  }
  return { ok: true, themeId, themeName: themeItem.name, themeConfig: themeItem };
}

function serializeRoom(room) {
  return {
    code: room.code,
    mode: room.mode,
    gameType: room.gameType || 'ludo',
    roomType: room.roomType || 'standard',
    challengeMode: Boolean(room.challengeMode),
    totalPot: Number(room.totalPot || 0),
    stakes: room.stakes || {},
    tournamentId: room.tournamentId || null,
    tournamentMatchId: room.tournamentMatchId || null,
    winRule: room.winRule || null,
    themeId: room.themeId || DEFAULT_THEME_ID,
    themeConfig: room.themeConfig || null,
    maxPlayers: room.maxPlayers,
    status: room.status,
    activeColors: room.activeColors,
    players: room.players.map(sanitizePlayer),
    tokens: room.phase === 'ANIMATING' && room.preAnimTokens ? room.preAnimTokens : room.tokens,
    turnColor: room.turnColor,
    phase: room.phase,
    diceValue: room.diceValue,
    consecutiveSixes: room.consecutiveSixes,
    rankings: room.rankings,
    turnDeadline: room.turnDeadline,
    turnDurationMs: getCurrentTurnDurationMs(),
    serverNow: Date.now(),
    lastEvent: room.lastEvent,
    chatHistory: room.chatHistory.slice(-40),
  };
}

function clearEmptyGraceTimer(room) {
  if (room?.emptyGraceTimer) {
    clearTimeout(room.emptyGraceTimer);
    room.emptyGraceTimer = null;
  }
}

function scheduleEmptyRoomCleanup(room, reason = 'All players disconnected') {
  clearEmptyGraceTimer(room);
  // Keep an in-progress match alive for 2 minutes so players who hit Home/Back or refreshed can rejoin!
  room.emptyGraceTimer = setTimeout(async () => {
    room.emptyGraceTimer = null;
    if (!rooms.has(room.code)) return;
    const activeHumans = room.players.filter((p) => !p.isBot && p.connected);
    if (activeHumans.length > 0) return;
    if (room.status !== 'finished') {
      await refundChallengeStakes(room, reason);
    }
    clearRoomTimers(room);
    rooms.delete(room.code);
  }, 2 * 60 * 1000);
}

function clearRoomTimers(room) {
  if (room.turnTimer) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }
  if (room.animTimer) {
    clearTimeout(room.animTimer);
    room.animTimer = null;
  }
}

function emitToRoom(roomCode, event, payload) {
  io.to(roomCode).emit(event, payload);
  io.to(`admin_watch:${roomCode}`).emit(event, payload);
}

function broadcastRoom(room) {
  emitToRoom(room.code, 'room_state', serializeRoom(room));
}

function isPasskeyValid(entered) {
  const currentPasskey = String(db.getConfig().videoPasskey || '').trim();
  if (!currentPasskey) return false;
  return safeEqual(String(entered || '').trim(), currentPasskey);
}

function checkPlayerRestriction(playerId) {
  const rec = db.getPlayer(playerId);
  if (!rec) return null;
  if (rec.banned) {
    return rec.banReason ? `Banned: ${rec.banReason}` : 'Your account has been banned.';
  }
  if (rec.suspendedUntil && rec.suspendedUntil > Date.now()) {
    const minsLeft = Math.ceil((rec.suspendedUntil - Date.now()) / 60000);
    return `Account temporarily suspended (${minsLeft} min remaining).`;
  }
  return null;
}

function scheduleTurnLifecycle(room) {
  clearRoomTimers(room);
  if (room.status !== 'playing') return;

  const activePlayer = room.players.find((p) => p.color === room.turnColor);
  if (!activePlayer) return;

  const turnMs = getCurrentTurnDurationMs();
  room.turnDeadline = Date.now() + turnMs;
  broadcastRoom(room);

  room.turnTimer = setTimeout(() => {
    if (room.status !== 'playing') return;
    if (room.phase === 'ANIMATING') return;

    const currentPlayer = room.players.find((p) => p.color === room.turnColor);
    if (currentPlayer) {
      currentPlayer.missedTurns = (currentPlayer.missedTurns || 0) + 1;
    }

    const nextColor = getNextTurnColor(room.activeColors, room.turnColor, room.rankings);
    const nextPlayer = room.players.find((p) => p.color === nextColor);

    room.lastEvent = {
      type: 'TURN_TIMEOUT',
      timedOutColor: room.turnColor,
      timedOutName: currentPlayer?.name || room.turnColor,
      nextColor,
      nextName: nextPlayer?.name || nextColor,
      at: Date.now(),
    };

    room.turnColor = nextColor;
    room.phase = 'ROLL';
    room.diceValue = null;
    room.consecutiveSixes = 0;

    emitToRoom(room.code, 'turn_timed_out', room.lastEvent);
    scheduleTurnLifecycle(room);
  }, turnMs);

  if (activePlayer.isBot) {
    room.botTimer = setTimeout(() => {
      if (room.status !== 'playing' || room.turnColor !== activePlayer.color) return;
      if (room.phase === 'ROLL') {
        handleRoll(room, activePlayer);
      } else if (room.phase === 'MOVE') {
        if (room.gameType === 'snakes') {
          handleMove(room, activePlayer, 0);
        } else {
          const bestIdx = chooseBestBotMove({
            activeColors: room.activeColors,
            tokens: room.tokens,
            color: activePlayer.color,
            diceValue: room.diceValue,
          });
          if (bestIdx !== null) {
            handleMove(room, activePlayer, bestIdx);
          }
        }
      }
    }, 850);
  }
}

function handleRoll(room, player) {
  if (room.status !== 'playing' || room.phase !== 'ROLL') return;
  if (room.turnColor !== player.color) return;

  clearRoomTimers(room);

  const { roll, nextDryRolls } = rollDiceWithYardAssist({
    colorTokens: room.tokens[player.color],
    activeColors: room.activeColors,
    dryRolls: room.yardDryRolls?.[player.color] || 0,
    consecutiveSixes: room.consecutiveSixes,
    randomIntFn: () => secureRandomInt(1, 7),
  });
  if (!room.yardDryRolls) room.yardDryRolls = {};
  room.yardDryRolls[player.color] = nextDryRolls;

  const tripleSixRule = db.getConfig().rules?.tripleSixForfeit !== false;
  const nextSixes = roll === 6 ? room.consecutiveSixes + 1 : 0;

  room.diceValue = roll;
  room.consecutiveSixes = nextSixes;

  emitToRoom(room.code, 'dice_rolled', {
    color: player.color,
    value: roll,
    consecutiveSixes: nextSixes,
  });

  if (tripleSixRule && nextSixes >= 3) {
    room.lastEvent = {
      type: 'TRIPLE_SIX',
      color: player.color,
      name: player.name,
      at: Date.now(),
    };
    room.phase = 'ANIMATING';
    broadcastRoom(room);
    room.animTimer = setTimeout(() => {
      room.turnColor = getNextTurnColor(room.activeColors, player.color, room.rankings);
      room.phase = 'ROLL';
      room.diceValue = null;
      room.consecutiveSixes = 0;
      scheduleTurnLifecycle(room);
    }, 1050);
    return;
  }

  const movable =
    room.gameType === 'snakes'
      ? canSnakePlayerMove(room.tokens[player.color], roll)
        ? [0]
        : []
      : getMovableTokenIds(room.tokens[player.color], roll, room.activeColors);

  if (movable.length === 0) {
    room.lastEvent = {
      type: 'NO_MOVES',
      color: player.color,
      diceValue: roll,
      at: Date.now(),
    };
    room.phase = 'ANIMATING';
    broadcastRoom(room);
    room.animTimer = setTimeout(() => {
      room.turnColor = getNextTurnColor(room.activeColors, player.color, room.rankings);
      room.phase = 'ROLL';
      room.diceValue = null;
      room.consecutiveSixes = 0;
      scheduleTurnLifecycle(room);
    }, 900);
    return;
  }

  room.phase = 'MOVE';
  room.lastEvent = {
    type: 'ROLLED',
    color: player.color,
    diceValue: roll,
    movable,
    at: Date.now(),
  };

  if (
    room.gameType === 'snakes' ||
    (movable.length === 1 && db.getConfig().rules?.autoMoveSingle !== false)
  ) {
    broadcastRoom(room);
    room.animTimer = setTimeout(() => {
      if (room.status === 'playing' && room.turnColor === player.color && room.phase === 'MOVE') {
        handleMove(room, player, movable[0]);
      }
    }, 460);
    return;
  }

  scheduleTurnLifecycle(room);
}

async function refundChallengeStakes(room, reason = 'Match cancelled before completion') {
  if (!room?.challengeMode || !room.stakesEscrowed || room.stakesSettled) return;
  room.stakesSettled = true;
  for (const p of room.players) {
    if (p.isBot) continue;
    const stake = Number(room.stakes?.[p.playerId] || 0);
    if (stake <= 0) continue;
    const rec = db.getPlayer(p.playerId);
    if (rec) {
      const nextCoins = (rec.coins || 0) + stake;
      await db.upsertPlayer(p.playerId, { coins: nextCoins });
      await db.addTransaction({
        playerId: p.playerId,
        amount: stake,
        reason: `Challenge Stake Refund (${room.code}): ${reason}`,
        actor: 'system',
      });
      if (p.socketId) {
        io.to(p.socketId).emit('player_economy_sync', { coins: nextCoins });
      }
    }
  }
}

async function recordMatchCompletion(room) {
  try {
    const cfg = db.getConfig();
    await db.updateConfig({ totalGamesPlayed: (cfg.totalGamesPlayed || 0) + 1 });
    const matchPlayers = [];
    let challengeWinnerId = null;
    if (room.challengeMode && room.stakesEscrowed && !room.stakesSettled && room.totalPot > 0) {
      const firstColor = room.rankings?.[0];
      const winnerSeat = room.players.find((p) => p.color === firstColor && !p.isBot);
      challengeWinnerId = winnerSeat?.playerId || null;
      room.stakesSettled = true;
    }

    for (const p of room.players) {
      const rank = room.rankings.indexOf(p.color);
      const won = rank === 0;
      const baseGain = p.isBot ? 0 : won ? 500 : rank === 1 ? 150 : 50;
      const potBonus = p.playerId === challengeWinnerId ? Number(room.totalPot || 0) : 0;
      const coinGain = baseGain + potBonus;
      matchPlayers.push({
        playerId: p.playerId,
        name: p.name,
        avatar: p.avatar,
        color: p.color,
        isBot: Boolean(p.isBot),
        rank: rank === -1 ? null : rank + 1,
        coinGain,
        stakeCoins: Number(p.stakeCoins || 0),
        cuts: Number(p.cuts || 0),
      });
      if (p.isBot) continue;
      const rec = db.getPlayer(p.playerId);
      if (!rec) continue;
      const nextStreak = won ? (rec.winStreak || 0) + 1 : 0;
      const nextCoins = (rec.coins || 0) + coinGain;
      await db.upsertPlayer(p.playerId, {
        coins: nextCoins,
        xp: (rec.xp || 0) + (won ? 120 : 45),
        matchesPlayed: (rec.matchesPlayed || 0) + 1,
        wins: (rec.wins || 0) + (won ? 1 : 0),
        winStreak: nextStreak,
        bestStreak: Math.max(rec.bestStreak || 0, nextStreak),
      });
      await db.addTransaction({
        playerId: p.playerId,
        amount: coinGain,
        reason:
          potBonus > 0
            ? `Challenge Pot Win! (+${potBonus} pot + ${baseGain} reward in ${room.code})`
            : won
              ? `Match Victory (#1 in ${room.code})`
              : `Match Reward (#${rank + 1} in ${room.code})`,
        actor: 'system',
      });
      p.coins = nextCoins;
      if (p.socketId) {
        io.to(p.socketId).emit('player_economy_sync', { coins: nextCoins });
      }
    }

    if (room.tournamentId && room.tournamentMatchId) {
      const tour = (db.state.tournaments || []).find((t) => t.id === room.tournamentId);
      const tMatch = tour?.matches?.find((m) => m.id === room.tournamentMatchId);
      if (tour && tMatch && tMatch.status !== 'completed') {
        const winnerId = evaluateTournamentWinner({ tournament: tour, match: tMatch, room });
        if (winnerId) {
          tMatch.status = 'completed';
          tMatch.winnerId = winnerId;
          tMatch.verifiedBy = `auto:${tour.winRule || 'winner'}`;
          tMatch.finishedAt = Date.now();
          await db.saveKey('tournaments');
          await advanceRoundIfReady(db, tour);
        }
      }
    }

    await db.addCompletedMatch({
      roomCode: room.code,
      mode: room.mode,
      gameType: room.gameType || 'ludo',
      roomType: room.roomType || 'standard',
      themeId: room.themeId || DEFAULT_THEME_ID,
      maxPlayers: room.maxPlayers,
      activeColors: room.activeColors,
      startedAt: room.startedAt || room.createdAt || Date.now(),
      finishedAt: Date.now(),
      rankings: room.rankings,
      players: matchPlayers,
      finalTokens: JSON.parse(JSON.stringify(room.tokens || {})),
      chatHistory: room.chatHistory,
      totalPot: Number(room.totalPot || 0),
      tournamentId: room.tournamentId || null,
    });
  } catch {
    // non-fatal stats persistence error
  }
}

function handleMove(room, player, tokenIndex) {
  if (room.status !== 'playing' || room.phase !== 'MOVE') return;
  if (room.turnColor !== player.color) return;

  let transition;
  if (room.gameType === 'snakes') {
    if (!canSnakePlayerMove(room.tokens[player.color], room.diceValue)) return;
    clearRoomTimers(room);
    transition = resolveSnakeMove({
      activeColors: room.activeColors,
      tokens: room.tokens,
      color: player.color,
      diceValue: room.diceValue,
      consecutiveSixes: room.consecutiveSixes,
      rankings: room.rankings,
    });
    tokenIndex = 0;
  } else {
    if (!Number.isInteger(tokenIndex) || tokenIndex < 0 || tokenIndex > 3) return;
    const movable = getMovableTokenIds(room.tokens[player.color], room.diceValue, room.activeColors);
    if (!movable.includes(tokenIndex)) return;
    clearRoomTimers(room);
    transition = resolveMove({
      activeColors: room.activeColors,
      tokens: room.tokens,
      color: player.color,
      tokenIndex,
      diceValue: room.diceValue,
      consecutiveSixes: room.consecutiveSixes,
      rankings: room.rankings,
    });
  }

  const capCount = Array.isArray(transition.captures) ? transition.captures.length : 0;
  if (capCount > 0) {
    player.cuts = (player.cuts || 0) + capCount;
    if (!player.isBot) {
      const rec = db.getPlayer(player.playerId);
      if (rec) {
        db.upsertPlayer(player.playerId, { captures: (rec.captures || 0) + capCount }).catch(() => {});
      }
    }
  }

  const preAnimTokens = JSON.parse(JSON.stringify(room.tokens || {}));
  room.preAnimTokens = preAnimTokens;
  room.tokens = transition.tokens;
  room.rankings = transition.rankings;
  room.phase = 'ANIMATING';
  room.lastEvent = {
    type: 'TOKEN_MOVED',
    color: player.color,
    tokenIndex,
    fromProgress: transition.fromProgress,
    toProgress: transition.toProgress,
    stepPath: transition.stepPath,
    captures: transition.captures || [],
    jumpType: transition.jumpType || null,
    jumpFrom: transition.jumpFrom || null,
    jumpTo: transition.jumpTo || null,
    reachedHome: transition.reachedHome,
    grantsBonusTurn: transition.grantsBonusTurn,
    diceValue: room.diceValue,
    at: Date.now(),
  };

  // Emit ONLY token_moved at t=0 so clients never overwrite destination backwards during animation
  emitToRoom(room.code, 'token_moved', room.lastEvent);

  const animDuration =
    Math.max(1, transition.stepPath.length) * STEP_MS +
    (capCount > 0 || transition.jumpType ? 450 : 180) +
    (transition.reachedHome ? 320 : 0);

  room.animTimer = setTimeout(async () => {
    room.preAnimTokens = null;
    if (transition.gameOver) {
      room.status = 'finished';
      room.phase = 'ROLL';
      room.diceValue = null;
      room.turnDeadline = null;
      await recordMatchCompletion(room);
      broadcastRoom(room);
      return;
    }

    room.turnColor = transition.nextTurnColor;
    room.phase = 'ROLL';
    room.diceValue = null;
    room.consecutiveSixes = transition.nextConsecutiveSixes;
    scheduleTurnLifecycle(room);
  }, animDuration);
}

async function startRoomMatch(room, fillWithBots = true) {
  if (room.status === 'playing') return { ok: false, error: 'Already started.' };

  const allowedCounts = room.gameType === 'snakes' ? [2, 3, 4] : [2, 3, 4, 6, 8];
  const targetCount = allowedCounts.includes(Number(room.maxPlayers)) ? Number(room.maxPlayers) : 4;

  // Escrow Friend Challenge coin stakes atomically before match starts
  if (room.challengeMode && !room.stakesEscrowed) {
    const stakes = {};
    let totalPot = 0;
    for (const p of room.players) {
      if (p.isBot) continue;
      const stake = Math.max(0, Math.trunc(Number(p.stakeCoins || 0)));
      const rec = db.getPlayer(p.playerId);
      if (!rec || (rec.coins || 0) < stake) {
        return {
          ok: false,
          error: `${p.name} does not have ${stake.toLocaleString()} coins for this challenge!`,
        };
      }
      stakes[p.playerId] = stake;
      totalPot += stake;
    }
    if (totalPot <= 0) {
      return { ok: false, error: 'At least one player must submit a coin stake (> 0) for Coin Challenge.' };
    }
    for (const p of room.players) {
      if (p.isBot) continue;
      const stake = stakes[p.playerId] || 0;
      if (stake > 0) {
        const rec = db.getPlayer(p.playerId);
        const nextCoins = (rec.coins || 0) - stake;
        await db.upsertPlayer(p.playerId, { coins: nextCoins });
        await db.addTransaction({
          playerId: p.playerId,
          amount: -stake,
          reason: `Coin Challenge Stake (${room.code})`,
          actor: 'system',
        });
        p.coins = nextCoins;
        if (p.socketId) {
          io.to(p.socketId).emit('player_economy_sync', { coins: nextCoins });
        }
      }
    }
    room.stakes = stakes;
    room.totalPot = totalPot;
    room.stakesEscrowed = true;
    room.stakesSettled = false;
  }

  const activeColors = getActiveColorsForCount(targetCount);
  room.activeColors = activeColors;

  room.players.forEach((p, idx) => {
    p.color = activeColors[idx];
  });

  if (fillWithBots) {
    const botNames = ['Aarav Bot', 'Maya Bot', 'Kabir Bot', 'Zoya Bot', 'Rohan Bot', 'Ananya Bot', 'Vikram Bot', 'Neha Bot'];
    const botAvatars = ['🦁', '🦊', '🐼', '🐯', '🦅', '🦄', '🐺', '🐲'];
    let bIdx = 0;
    while (room.players.length < targetCount) {
      const seatIdx = room.players.length;
      room.players.push({
        playerId: `bot_${room.code}_${seatIdx}`,
        seatToken: null,
        socketId: null,
        name: botNames[bIdx % botNames.length],
        avatar: botAvatars[bIdx % botAvatars.length],
        country: 'IN',
        coins: 2500 + bIdx * 1100,
        color: activeColors[seatIdx],
        isBot: true,
        isHost: false,
        connected: true,
        isMicOn: false,
        isSpeaking: false,
        isCameraOn: false,
        missedTurns: 0,
        stakeCoins: 0,
        cuts: 0,
      });
      bIdx += 1;
    }
  } else if (room.players.length < 2) {
    return { ok: false, error: 'Need at least 2 players to start.' };
  } else {
    const humanColors = getActiveColorsForCount(room.players.length);
    room.activeColors = humanColors;
    room.players.forEach((p, idx) => {
      p.color = humanColors[idx];
    });
  }

  room.tokens =
    room.gameType === 'snakes'
      ? createInitialSnakeTokens(room.activeColors)
      : createInitialTokens(room.activeColors);
  room.status = 'playing';
  room.startedAt = Date.now();
  room.turnColor = room.activeColors[0];
  room.phase = 'ROLL';
  room.diceValue = null;
  room.consecutiveSixes = 0;
  room.yardDryRolls = {};
  room.rankings = [];
  room.lastEvent = { type: 'MATCH_STARTED', at: Date.now() };

  scheduleTurnLifecycle(room);
  return { ok: true };
}

function findRoomBySocket(socketId) {
  for (const room of rooms.values()) {
    const player = room.players.find((p) => p.socketId === socketId);
    if (player) return { room, player };
  }
  return null;
}

io.on('connection', (socket) => {
  const clientIp = getClientIp(socket);
  socket.emit('server_config_update', getPublicConfig(db.getConfig()));

  socket.on('register_socket_identity', ({ playerId } = {}) => {
    if (!rateLimiter.allow(`sock_id:${clientIp}`, 30, 60000)) return;
    const cleanId = sanitizePlayerId(playerId, '');
    const pl = cleanId ? db.getPlayer(cleanId) : null;
    if (!pl || !pl.identitySet) return;
    bindSocketIdentity(socket, cleanId);
    notifySuperAdminPlayerOnline(pl, 'socket_connect').catch(() => {});
    socket.emit('player_identity_sync', {
      player: sanitizePlayerForSocket(pl),
      reason: 'connect',
    });
  });

  socket.on('verify_video_passkey', (payload = {}, ack) => {
    const cfg = db.getConfig();
    if (!cfg.videoEnabled || !cfg.features?.videoRooms || cfg.callPermission === 'disabled') {
      if (ack) ack({ ok: false, error: 'Video calling is currently disabled by Admin.' });
      return;
    }
    if (cfg.videoPasskeyRequired === false) {
      if (ack) ack({ ok: true, freeAccess: true });
      return;
    }
    if (rateLimiter.isLimited(`passkey_fail:${clientIp}`, 8, 300000)) {
      if (ack) ack({ ok: false, error: 'Too many passkey attempts. Please wait a few minutes.' });
      return;
    }
    const ok = isPasskeyValid(payload?.passkey);
    if (!ok) {
      rateLimiter.recordFailure(`passkey_fail:${clientIp}`, 300000);
    }
    if (ack) {
      ack(ok ? { ok: true } : { ok: false, error: 'Incorrect passkey. Ask the room host for the code.' });
    }
  });

  socket.on('create_room', async (payload = {}, ack) => {
    if (!rateLimiter.allow(`room_op:${clientIp}`, 15, 60000)) {
      if (ack) ack({ ok: false, error: 'Too many room requests. Please wait a moment.' });
      return;
    }

    const cfg = db.getConfig();
    if (cfg.maintenanceMode) {
      if (ack) ack({ ok: false, error: 'Server is in Maintenance Mode. Please try again later.' });
      return;
    }

    const mode = payload?.mode === 'online' ? 'online' : 'friends';
    if (mode === 'online' && cfg.features?.onlineMode === false) {
      if (ack) ack({ ok: false, error: 'Play Online is temporarily disabled by Admin.' });
      return;
    }
    if (mode === 'friends' && cfg.features?.friendsMode === false) {
      if (ack) ack({ ok: false, error: 'Play With Friends is temporarily disabled by Admin.' });
      return;
    }

    const roomType = payload?.roomType === 'video' ? 'video' : 'standard';
    if (roomType === 'video') {
      if (!cfg.videoEnabled || cfg.features?.videoRooms === false || cfg.callPermission === 'disabled') {
        if (ack) ack({ ok: false, error: 'Video Call Rooms are currently disabled by Admin.' });
        return;
      }
      if (cfg.videoPasskeyRequired !== false) {
        if (rateLimiter.isLimited(`passkey_fail:${clientIp}`, 8, 300000)) {
          if (ack) ack({ ok: false, requiresPasskey: true, error: 'Too many passkey attempts. Please wait.' });
          return;
        }
        if (!isPasskeyValid(payload?.passkey)) {
          rateLimiter.recordFailure(`passkey_fail:${clientIp}`, 300000);
          if (ack) ack({ ok: false, requiresPasskey: true, error: 'Invalid passkey for Video Call Room.' });
          return;
        }
      }
    }

    const candidateId = sanitizePlayerId(payload?.playerId, '');
    if (candidateId) {
      const restriction = checkPlayerRestriction(candidateId);
      if (restriction) {
        if (ack) ack({ ok: false, error: restriction });
        return;
      }
    }

    const resolved = await resolveAuthorizedIdentity(socket, payload, clientIp);
    if (!resolved.ok) {
      if (ack) {
        ack({
          ok: false,
          requiresIdentity: resolved.requiresIdentity,
          requiresReauth: resolved.requiresReauth,
          error: resolved.error,
        });
      }
      return;
    }
    const { playerId, storedPlayer } = resolved;

    const videoEntryFee =
      roomType === 'video' ? Math.max(0, Math.trunc(Number(cfg.videoEntryCoins || 0))) : 0;
    if (videoEntryFee > 0 && (storedPlayer.coins || 0) < videoEntryFee) {
      if (ack) {
        ack({
          ok: false,
          error: `Insufficient coins! Video Call entry costs ${videoEntryFee.toLocaleString()} coins.`,
        });
      }
      return;
    }
    let hostPlayerRecord = storedPlayer;
    if (videoEntryFee > 0) {
      const nextCoins = Math.max(0, (storedPlayer.coins || 0) - videoEntryFee);
      hostPlayerRecord = await db.upsertPlayer(playerId, { coins: nextCoins });
      await db.addTransaction({
        playerId,
        amount: -videoEntryFee,
        reason: 'Video Call Room Entry Fee',
        actor: 'video_entry',
      });
      socket.emit('player_economy_sync', { coins: nextCoins });
    }

    const gameType = payload?.gameType === 'snakes' ? 'snakes' : 'ludo';
    if (gameType === 'snakes' && cfg.features?.snakesMode === false) {
      if (ack) ack({ ok: false, error: 'Snakes & Ladders is temporarily disabled by Admin.' });
      return;
    }
    const themeCheck = validateRoomThemeForHost(storedPlayer, payload?.themeId, gameType);
    if (!themeCheck.ok) {
      if (ack) ack({ ok: false, error: themeCheck.error });
      return;
    }

    const code = generateRoomCode();
    const validRoomCounts = gameType === 'snakes' ? [2, 3, 4] : [2, 3, 4, 6, 8];
    const clampedPlayers = validRoomCounts.includes(Number(payload?.maxPlayers)) ? Number(payload.maxPlayers) : 4;
    const challengeMode = mode === 'friends' && Boolean(payload?.challengeMode);
    const hostStake = challengeMode ? Math.max(0, Math.min(1000000, Math.trunc(Number(payload?.stakeCoins || 0)))) : 0;
    if (challengeMode && (storedPlayer.coins || 0) < hostStake) {
      if (ack) ack({ ok: false, error: `Insufficient coins for ${hostStake.toLocaleString()} coin stake.` });
      return;
    }
    const activeColors = getActiveColorsForCount(clampedPlayers);
    const seatToken = generateSeatToken();

    const room = {
      code,
      mode,
      gameType,
      roomType,
      challengeMode,
      stakes: challengeMode ? { [playerId]: hostStake } : {},
      totalPot: hostStake,
      stakesEscrowed: false,
      stakesSettled: false,
      themeId: themeCheck.themeId,
      themeConfig: themeCheck.themeConfig || null,
      maxPlayers: clampedPlayers,
      status: 'waiting',
      createdAt: Date.now(),
      activeColors,
      players: [
        {
          playerId,
          seatToken,
          socketId: socket.id,
          name: hostPlayerRecord.name,
          avatar: hostPlayerRecord.avatar,
          country: hostPlayerRecord.country,
          coins: hostPlayerRecord.coins,
          color: activeColors[0],
          isBot: false,
          isHost: true,
          connected: true,
          isMicOn: false,
          isSpeaking: false,
          isCameraOn: false,
          missedTurns: 0,
          stakeCoins: hostStake,
          cuts: 0,
        },
      ],
      tokens: gameType === 'snakes' ? createInitialSnakeTokens(activeColors) : createInitialTokens(activeColors),
      turnColor: activeColors[0],
      phase: 'ROLL',
      diceValue: null,
      consecutiveSixes: 0,
      rankings: [],
      turnDeadline: null,
      lastEvent: null,
      chatHistory: [
        {
          id: `sys_${Date.now()}`,
          system: true,
          text:
            roomType === 'video'
              ? cfg.videoPasskeyRequired !== false
                ? `Video Call Room ${code} created! Friends need passkey to join.`
                : `Free Video Call Room ${code} created! Share code with friends.`
              : `Room ${code} created! Share the code with your friends.`,
          timestamp: Date.now(),
        },
      ],
      turnTimer: null,
      botTimer: null,
      animTimer: null,
    };

    rooms.set(code, room);
    socket.join(code);
    broadcastRoom(room);
    if (ack) ack({ ok: true, room: serializeRoom(room), seatToken });
  });

  socket.on('join_room', async (payload = {}, ack) => {
    if (!rateLimiter.allow(`room_op:${clientIp}`, 20, 60000)) {
      if (ack) ack({ ok: false, error: 'Too many join attempts. Please wait a moment.' });
      return;
    }

    const code = sanitizeRoomCode(payload?.code);
    const room = rooms.get(code);
    if (!room) {
      if (ack) ack({ ok: false, error: `Room "${code}" not found.` });
      return;
    }

    const playerId = sanitizePlayerId(payload?.playerId, '');
    if (playerId) {
      const restriction = checkPlayerRestriction(playerId);
      if (restriction) {
        if (ack) ack({ ok: false, error: restriction });
        return;
      }
    }

    const providedSeatToken = String(payload?.seatToken || '');

    const existing = playerId ? room.players.find((p) => p.playerId === playerId && !p.isBot) : null;
    if (existing) {
      if (existing.leftPermanently) {
        if (ack) ack({ ok: false, notFound: true, error: 'You already left this match.' });
        return;
      }
      if (!existing.seatToken || !safeEqual(providedSeatToken, existing.seatToken)) {
        if (ack) ack({ ok: false, error: 'Unauthorized reconnection: invalid seat token.' });
        return;
      }
      clearEmptyGraceTimer(room);
      existing.socketId = socket.id;
      existing.connected = true;
      bindSocketIdentity(socket, playerId);
      const stored = await db.upsertPlayer(playerId, { lastIp: clientIp });
      existing.name = stored.name;
      existing.avatar = stored.avatar;
      existing.coins = stored.coins;
      socket.join(code);
      broadcastRoom(room);
      if (ack) ack({ ok: true, room: serializeRoom(room), seatToken: existing.seatToken });
      return;
    }

    const cfg = db.getConfig();
    if (cfg.maintenanceMode) {
      if (ack) ack({ ok: false, error: 'Server is in Maintenance Mode.' });
      return;
    }

    if (room.roomType === 'video' && cfg.videoPasskeyRequired !== false) {
      const entered = String(payload?.passkey || '').trim();
      if (!entered) {
        if (ack) ack({ ok: false, requiresPasskey: true, error: 'This Video Call Room is passkey protected.' });
        return;
      }
      if (rateLimiter.isLimited(`passkey_fail:${clientIp}`, 8, 300000)) {
        if (ack) ack({ ok: false, requiresPasskey: true, error: 'Too many passkey attempts. Please wait.' });
        return;
      }
      if (!isPasskeyValid(entered)) {
        rateLimiter.recordFailure(`passkey_fail:${clientIp}`, 300000);
        if (ack) ack({ ok: false, requiresPasskey: true, error: 'Incorrect passkey for Video Call Room.' });
        return;
      }
    }

    if (room.status !== 'waiting') {
      if (ack) ack({ ok: false, error: 'Match already started in this room.' });
      return;
    }

    if (room.players.length >= room.maxPlayers) {
      if (ack) ack({ ok: false, error: 'Room is already full.' });
      return;
    }

    const resolved = await resolveAuthorizedIdentity(socket, payload, clientIp);
    if (!resolved.ok) {
      if (ack) {
        ack({
          ok: false,
          requiresIdentity: resolved.requiresIdentity,
          requiresReauth: resolved.requiresReauth,
          error: resolved.error,
        });
      }
      return;
    }
    const { playerId: finalPlayerId, storedPlayer } = resolved;

    const videoJoinFee =
      room.roomType === 'video' ? Math.max(0, Math.trunc(Number(cfg.videoEntryCoins || 0))) : 0;
    if (videoJoinFee > 0 && (storedPlayer.coins || 0) < videoJoinFee) {
      if (ack) {
        ack({
          ok: false,
          error: `Insufficient coins! Video Call entry costs ${videoJoinFee.toLocaleString()} coins.`,
        });
      }
      return;
    }
    let joinPlayerRecord = storedPlayer;
    if (videoJoinFee > 0) {
      const nextCoins = Math.max(0, (storedPlayer.coins || 0) - videoJoinFee);
      joinPlayerRecord = await db.upsertPlayer(finalPlayerId, { coins: nextCoins });
      await db.addTransaction({
        playerId: finalPlayerId,
        amount: -videoJoinFee,
        reason: `Video Call Room Entry Fee (${room.code})`,
        actor: 'video_entry',
      });
      socket.emit('player_economy_sync', { coins: nextCoins });
    }

    const seatColor = room.activeColors[room.players.length];
    const newSeatToken = generateSeatToken();
    const joinStake = room.challengeMode
      ? Math.max(0, Math.min(1000000, Math.trunc(Number(payload?.stakeCoins || 0))))
      : 0;
    if (room.challengeMode && (storedPlayer.coins || 0) < joinStake) {
      if (ack) ack({ ok: false, error: `Insufficient coins for ${joinStake.toLocaleString()} coin stake.` });
      return;
    }

    room.players.push({
      playerId: finalPlayerId,
      seatToken: newSeatToken,
      socketId: socket.id,
      name: joinPlayerRecord.name,
      avatar: joinPlayerRecord.avatar,
      country: joinPlayerRecord.country,
      coins: joinPlayerRecord.coins,
      color: seatColor,
      isBot: false,
      isHost: false,
      connected: true,
      isMicOn: false,
      isSpeaking: false,
      isCameraOn: false,
      missedTurns: 0,
      stakeCoins: joinStake,
      cuts: 0,
    });
    if (room.challengeMode) {
      room.stakes[finalPlayerId] = joinStake;
      room.totalPot = Object.values(room.stakes).reduce((acc, v) => acc + Number(v || 0), 0);
    }

    room.chatHistory.push({
      id: `sys_${Date.now()}_${secureRandomInt(1000, 9999)}`,
      system: true,
      text: `${storedPlayer.name} joined the table!`,
      timestamp: Date.now(),
    });

    socket.join(code);
    broadcastRoom(room);
    if (ack) ack({ ok: true, room: serializeRoom(room), seatToken: newSeatToken });
  });

  socket.on('find_online_match', async (payload = {}, ack) => {
    if (!rateLimiter.allow(`room_op:${clientIp}`, 15, 60000)) {
      if (ack) ack({ ok: false, error: 'Too many matchmaking requests. Please wait.' });
      return;
    }

    const cfg = db.getConfig();
    if (cfg.maintenanceMode) {
      if (ack) ack({ ok: false, error: 'Server is in Maintenance Mode.' });
      return;
    }
    if (cfg.features?.onlineMode === false) {
      if (ack) ack({ ok: false, error: 'Play Online is temporarily disabled by Admin.' });
      return;
    }

    const candidateId = sanitizePlayerId(payload?.playerId, '');
    if (candidateId) {
      const restriction = checkPlayerRestriction(candidateId);
      if (restriction) {
        if (ack) ack({ ok: false, error: restriction });
        return;
      }
    }

    const resolved = await resolveAuthorizedIdentity(socket, payload, clientIp);
    if (!resolved.ok) {
      if (ack) {
        ack({
          ok: false,
          requiresIdentity: resolved.requiresIdentity,
          requiresReauth: resolved.requiresReauth,
          error: resolved.error,
        });
      }
      return;
    }
    const { playerId: cleanPlayerId, storedPlayer } = resolved;

    const rawCount = Number(payload?.maxPlayers);
    const gameType = payload?.gameType === 'snakes' ? 'snakes' : 'ludo';
    if (gameType === 'snakes' && cfg.features?.snakesMode === false) {
      if (ack) ack({ ok: false, error: 'Snakes & Ladders is temporarily disabled by Admin.' });
      return;
    }
    const validOnlineCounts = gameType === 'snakes' ? [2, 4] : [2, 4, 6, 8];
    const playerCount = validOnlineCounts.includes(rawCount) ? rawCount : 4;
    const themeCheck = validateRoomThemeForHost(storedPlayer, payload?.themeId, gameType);
    if (!themeCheck.ok) {
      if (ack) ack({ ok: false, error: themeCheck.error });
      return;
    }
    const queue = getOnlineQueue(gameType, playerCount);

    let targetRoom = null;
    for (const code of queue) {
      const candidate = rooms.get(code);
      const matchesRequestedTheme =
        isDefaultFreeTheme(themeCheck.themeId) || candidate?.themeId === themeCheck.themeId;
      if (
        candidate &&
        candidate.status === 'waiting' &&
        candidate.gameType === gameType &&
        candidate.players.length < candidate.maxPlayers &&
        matchesRequestedTheme
      ) {
        targetRoom = candidate;
        break;
      }
    }

    if (!targetRoom) {
      const code = generateRoomCode();
      const activeColors = getActiveColorsForCount(playerCount);
      const seatToken = generateSeatToken();

      targetRoom = {
        code,
        mode: 'online',
        gameType,
        roomType: 'standard',
        themeId: themeCheck.themeId,
        themeConfig: themeCheck.themeConfig || null,
        maxPlayers: playerCount,
        status: 'waiting',
        createdAt: Date.now(),
        activeColors,
        players: [
          {
            playerId: cleanPlayerId,
            seatToken,
            socketId: socket.id,
            name: storedPlayer.name,
            avatar: storedPlayer.avatar,
            country: storedPlayer.country,
            coins: storedPlayer.coins,
            color: activeColors[0],
            isBot: false,
            isHost: true,
            connected: true,
            isMicOn: false,
            isSpeaking: false,
            isCameraOn: false,
            missedTurns: 0,
            stakeCoins: 0,
            cuts: 0,
          },
        ],
        tokens: gameType === 'snakes' ? createInitialSnakeTokens(activeColors) : createInitialTokens(activeColors),
        turnColor: activeColors[0],
        phase: 'ROLL',
        diceValue: null,
        consecutiveSixes: 0,
        rankings: [],
        turnDeadline: null,
        lastEvent: null,
        chatHistory: [
          {
            id: `sys_${Date.now()}`,
            system: true,
            text: 'Matching with online players...',
            timestamp: Date.now(),
          },
        ],
        turnTimer: null,
        botTimer: null,
        animTimer: null,
      };
      rooms.set(code, targetRoom);
      queue.push(code);
      socket.join(code);
      broadcastRoom(targetRoom);
      if (ack) ack({ ok: true, room: serializeRoom(targetRoom), seatToken });
      return;
    }

    let seatToken;
    const existing = targetRoom.players.find((p) => p.playerId === cleanPlayerId);
    if (existing) {
      if (existing.leftPermanently) {
        if (ack) ack({ ok: false, error: 'You already left this match.' });
        return;
      }
      if (!safeEqual(String(payload?.seatToken || ''), existing.seatToken)) {
        if (ack) ack({ ok: false, error: 'Unauthorized seat access.' });
        return;
      }
      clearEmptyGraceTimer(targetRoom);
      existing.socketId = socket.id;
      existing.connected = true;
      seatToken = existing.seatToken;
    } else {
      seatToken = generateSeatToken();
      const seatColor = targetRoom.activeColors[targetRoom.players.length];
      targetRoom.players.push({
        playerId: cleanPlayerId,
        seatToken,
        socketId: socket.id,
        name: storedPlayer.name,
        avatar: storedPlayer.avatar,
        country: storedPlayer.country,
        coins: storedPlayer.coins,
        color: seatColor,
        isBot: false,
        isHost: false,
        connected: true,
        isMicOn: false,
        isSpeaking: false,
        isCameraOn: false,
        missedTurns: 0,
      });
    }
    socket.join(targetRoom.code);

    if (targetRoom.players.length >= targetRoom.maxPlayers) {
      await startRoomMatch(targetRoom, false);
    } else {
      broadcastRoom(targetRoom);
    }

    if (ack) ack({ ok: true, room: serializeRoom(targetRoom), seatToken });
  });

  socket.on('update_stake', async ({ code, stakeCoins } = {}, ack) => {
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room || room.status !== 'waiting' || !room.challengeMode) {
      if (ack) ack({ ok: false, error: 'Cannot change stake right now.' });
      return;
    }
    const player = room.players.find((p) => p.socketId === socket.id);
    if (!player) {
      if (ack) ack({ ok: false, error: 'Not in room.' });
      return;
    }
    const cleanStake = Math.max(0, Math.min(1000000, Math.trunc(Number(stakeCoins || 0))));
    const rec = db.getPlayer(player.playerId);
    if (!rec || (rec.coins || 0) < cleanStake) {
      if (ack) ack({ ok: false, error: `Insufficient coins! Balance: ${(rec?.coins || 0).toLocaleString()}` });
      return;
    }
    player.stakeCoins = cleanStake;
    room.stakes[player.playerId] = cleanStake;
    room.totalPot = Object.values(room.stakes).reduce((acc, v) => acc + Number(v || 0), 0);
    broadcastRoom(room);
    if (ack) ack({ ok: true, totalPot: room.totalPot });
  });

  socket.on('join_tournament_match', async ({ tournamentId, matchId, playerId } = {}, ack) => {
    const tour = (db.state.tournaments || []).find((t) => t.id === tournamentId);
    if (!tour || tour.status !== 'live') {
      if (ack) ack({ ok: false, error: 'Tournament is not live right now.' });
      return;
    }
    const tMatch = (tour.matches || []).find((m) => m.id === matchId);
    if (!tMatch || tMatch.status === 'completed') {
      if (ack) ack({ ok: false, error: 'Tournament match not found or already completed.' });
      return;
    }
    const cleanId = sanitizePlayerId(playerId, '');
    if (!cleanId || !tMatch.playerIds.includes(cleanId)) {
      if (ack) ack({ ok: false, error: 'You are not assigned to this tournament match.' });
      return;
    }
    const rec = db.getPlayer(cleanId);
    if (!rec) {
      if (ack) ack({ ok: false, error: 'Player record not found.' });
      return;
    }

    let room = tMatch.roomCode ? rooms.get(tMatch.roomCode) : null;
    if (!room) {
      const code = generateRoomCode();
      const activeColors = getActiveColorsForCount(2);
      const seatToken = generateSeatToken();
      room = {
        code,
        mode: 'friends',
        gameType: tour.gameType || 'ludo',
        roomType: 'standard',
        tournamentId: tour.id,
        tournamentMatchId: tMatch.id,
        winRule: tour.winRule,
        themeId: DEFAULT_THEME_ID,
        themeConfig: null,
        maxPlayers: 2,
        status: 'waiting',
        createdAt: Date.now(),
        activeColors,
        players: [
          {
            playerId: cleanId,
            seatToken,
            socketId: socket.id,
            name: rec.name,
            avatar: rec.avatar,
            country: rec.country,
            coins: rec.coins,
            color: activeColors[0],
            isBot: false,
            isHost: true,
            connected: true,
            isMicOn: false,
            isSpeaking: false,
            isCameraOn: false,
            missedTurns: 0,
            stakeCoins: 0,
            cuts: 0,
          },
        ],
        tokens: tour.gameType === 'snakes' ? createInitialSnakeTokens(activeColors) : createInitialTokens(activeColors),
        turnColor: activeColors[0],
        phase: 'ROLL',
        diceValue: null,
        consecutiveSixes: 0,
        rankings: [],
        turnDeadline: null,
        lastEvent: null,
        chatHistory: [
          {
            id: `sys_${Date.now()}`,
            system: true,
            text: `🏆 ${tour.name} — ${tMatch.roundLabel} match ready!`,
            timestamp: Date.now(),
          },
        ],
        turnTimer: null,
        botTimer: null,
        animTimer: null,
      };
      tMatch.roomCode = code;
      tMatch.status = 'playing';
      await db.saveKey('tournaments');
      rooms.set(code, room);
      socket.join(code);
      broadcastRoom(room);
      if (ack) ack({ ok: true, room: serializeRoom(room), seatToken });
      return;
    }

    let seat = room.players.find((p) => p.playerId === cleanId);
    let seatToken;
    if (seat) {
      seat.socketId = socket.id;
      seat.connected = true;
      seatToken = seat.seatToken;
    } else {
      seatToken = generateSeatToken();
      room.players.push({
        playerId: cleanId,
        seatToken,
        socketId: socket.id,
        name: rec.name,
        avatar: rec.avatar,
        country: rec.country,
        coins: rec.coins,
        color: room.activeColors[room.players.length],
        isBot: false,
        isHost: false,
        connected: true,
        isMicOn: false,
        isSpeaking: false,
        isCameraOn: false,
        missedTurns: 0,
        stakeCoins: 0,
        cuts: 0,
      });
    }
    socket.join(room.code);
    if (room.players.length >= 2 && room.status === 'waiting') {
      await startRoomMatch(room, false);
    } else {
      broadcastRoom(room);
    }
    if (ack) ack({ ok: true, room: serializeRoom(room), seatToken });
  });

  socket.on('start_match', async ({ code, fillWithBots = true } = {}, ack) => {
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room) {
      if (ack) ack({ ok: false, error: 'Room not found' });
      return;
    }
    const requester = room.players.find((p) => p.socketId === socket.id);
    if (!requester || (!requester.isHost && room.mode !== 'online')) {
      if (ack) ack({ ok: false, error: 'Only the room host can start.' });
      return;
    }
    const res = await startRoomMatch(room, Boolean(fillWithBots));
    if (ack) ack(res || { ok: true });
  });

  socket.on('roll_dice', ({ code } = {}) => {
    if (!rateLimiter.allow(`act:${socket.id}`, 10, 5000)) return;
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room) return;
    const player = room.players.find((p) => p.socketId === socket.id && p.connected);
    if (!player) return;
    handleRoll(room, player);
  });

  socket.on('move_token', ({ code, tokenIndex } = {}) => {
    if (!rateLimiter.allow(`act:${socket.id}`, 10, 5000)) return;
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room) return;
    const player = room.players.find((p) => p.socketId === socket.id && p.connected);
    if (!player) return;
    handleMove(room, player, Number(tokenIndex));
  });

  socket.on('send_chat', ({ code, text, quickChat = false } = {}) => {
    if (!rateLimiter.allow(`chat:${socket.id}`, 12, 10000)) return;
    if (db.getConfig().features?.chat === false) return;
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room) return;
    const player = room.players.find((p) => p.socketId === socket.id && p.connected);
    if (!player) return;
    if (db.getPlayer(player.playerId)?.muted) {
      io.to(socket.id).emit('player_moderation', { muted: true, message: 'You are muted by a moderator.' });
      return;
    }
    const cleanText = sanitizeChatText(text);
    if (!cleanText) return;

    const msg = {
      id: `msg_${Date.now()}_${secureRandomInt(1000, 9999)}`,
      senderId: player.playerId,
      senderName: player.name,
      color: player.color,
      avatar: player.avatar,
      text: cleanText,
      quickChat: Boolean(quickChat),
      timestamp: Date.now(),
    };
    room.chatHistory.push(msg);
    if (room.chatHistory.length > 80) {
      room.chatHistory = room.chatHistory.slice(-80);
    }
    emitToRoom(room.code, 'chat_message', msg);
  });

  socket.on('send_gift', ({ code, toColor, emoji, label } = {}) => {
    if (!rateLimiter.allow(`chat:${socket.id}`, 12, 10000)) return;
    if (db.getConfig().features?.gifts === false) return;
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room) return;
    const player = room.players.find((p) => p.socketId === socket.id && p.connected);
    if (!player) return;

    const validToColor = room.activeColors.includes(toColor) ? toColor : player.color;
    const giftEvent = {
      id: `gift_${Date.now()}_${secureRandomInt(1000, 9999)}`,
      fromColor: player.color,
      fromName: player.name,
      toColor: validToColor,
      emoji: sanitizeGiftEmoji(emoji),
      label: sanitizeName(label, 'Gift').slice(0, 24),
      timestamp: Date.now(),
    };
    emitToRoom(room.code, 'gift_popped', giftEvent);
  });

  socket.on('mic_state', ({ code, isMicOn, isSpeaking } = {}) => {
    if (!rateLimiter.allow(`media:${socket.id}`, 25, 10000)) return;
    const cfg = db.getConfig();
    if (!cfg.voiceEnabled || cfg.features?.voiceChat === false || cfg.callPermission === 'disabled') return;
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room) return;
    const player = room.players.find((p) => p.socketId === socket.id && p.connected);
    if (!player) return;

    if (isMicOn && db.getPlayer(player.playerId)?.muted) {
      io.to(socket.id).emit('player_moderation', { muted: true, message: 'Your mic is muted by a moderator.' });
      return;
    }
    if (isMicOn && cfg.callPermission === 'hosts_only' && !player.isHost) {
      io.to(socket.id).emit('player_moderation', { message: 'Only room hosts can start calls right now.' });
      return;
    }

    if (typeof isMicOn === 'boolean') player.isMicOn = isMicOn;
    if (typeof isSpeaking === 'boolean') player.isSpeaking = isSpeaking;

    emitToRoom(room.code, 'peer_mic_update', {
      playerId: player.playerId,
      socketId: socket.id,
      color: player.color,
      isMicOn: player.isMicOn,
      isSpeaking: player.isSpeaking,
    });
  });

  socket.on('camera_state', ({ code, isCameraOn } = {}) => {
    if (!rateLimiter.allow(`media:${socket.id}`, 20, 10000)) return;
    const cfg = db.getConfig();
    if (!cfg.videoEnabled || cfg.features?.videoRooms === false || cfg.callPermission === 'disabled') return;
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room || room.roomType !== 'video') return;
    const player = room.players.find((p) => p.socketId === socket.id && p.connected);
    if (!player) return;
    if (isCameraOn && cfg.callPermission === 'hosts_only' && !player.isHost) return;

    player.isCameraOn = Boolean(isCameraOn);
    emitToRoom(room.code, 'peer_camera_update', {
      playerId: player.playerId,
      socketId: socket.id,
      color: player.color,
      isCameraOn: player.isCameraOn,
    });
  });

  socket.on('webrtc_offer', ({ targetSocketId, sdp, code } = {}) => {
    if (!rateLimiter.allow(`rtc_sig:${socket.id}`, 32, 10000)) return;
    if (!targetSocketId || !sdp) return;
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room) return;
    const sender = room.players.find((p) => p.socketId === socket.id && p.connected);
    const targetPlayer = room.players.find((p) => p.socketId === targetSocketId && !p.isBot && p.connected);
    const isTargetSpectator = Boolean(room.spectatorIds && room.spectatorIds.has(targetSocketId));
    if (!sender || (!targetPlayer && !isTargetSpectator) || sender.socketId === targetSocketId) return;

    io.to(targetSocketId).emit('webrtc_offer', {
      fromSocketId: socket.id,
      sdp,
      code: room.code,
    });
  });

  socket.on('webrtc_answer', ({ targetSocketId, sdp, code } = {}) => {
    if (!rateLimiter.allow(`rtc_sig:${socket.id}`, 32, 10000)) return;
    if (!targetSocketId || !sdp) return;
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room) return;
    const sender = room.players.find((p) => p.socketId === socket.id && p.connected);
    const targetPlayer = room.players.find((p) => p.socketId === targetSocketId && !p.isBot && p.connected);
    const isTargetSpectator = Boolean(room.spectatorIds && room.spectatorIds.has(targetSocketId));
    if (!sender || (!targetPlayer && !isTargetSpectator) || sender.socketId === targetSocketId) return;

    io.to(targetSocketId).emit('webrtc_answer', {
      fromSocketId: socket.id,
      sdp,
      code: room.code,
    });
  });

  socket.on('webrtc_ice', ({ targetSocketId, candidate, code } = {}) => {
    if (!rateLimiter.allow(`rtc_ice:${socket.id}`, 160, 10000)) return;
    if (!targetSocketId || !candidate) return;
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room) return;
    const sender = room.players.find((p) => p.socketId === socket.id && p.connected);
    const targetPlayer = room.players.find((p) => p.socketId === targetSocketId && !p.isBot && p.connected);
    const isTargetSpectator = Boolean(room.spectatorIds && room.spectatorIds.has(targetSocketId));
    if (!sender || (!targetPlayer && !isTargetSpectator) || sender.socketId === targetSocketId) return;

    io.to(targetSocketId).emit('webrtc_ice', {
      fromSocketId: socket.id,
      candidate,
      code: room.code,
    });
  });

  // Super Admin ONLY: silent recvonly WebRTC signaling to watch Video Call & hear Voice Chat invisibly
  socket.on('admin_webrtc_offer', ({ token, targetSocketId, sdp, code } = {}, ack) => {
    const found = db.getSession(String(token || '').trim());
    if (!found || found.admin?.role !== 'super_admin') {
      if (ack) ack({ ok: false, error: 'Forbidden' });
      return;
    }
    const cleanCode = sanitizeRoomCode(code);
    const room = rooms.get(cleanCode);
    if (!room || !room.spectatorIds || !room.spectatorIds.has(socket.id)) {
      if (ack) ack({ ok: false, error: 'Not spectating room' });
      return;
    }
    const target = room.players.find((p) => p.socketId === targetSocketId && !p.isBot && p.connected);
    if (!target || !sdp) {
      if (ack) ack({ ok: false, error: 'Target unavailable' });
      return;
    }
    io.to(target.socketId).emit('webrtc_offer', {
      fromSocketId: socket.id,
      sdp,
      code: room.code,
      isSpectator: true,
    });
    if (ack) ack({ ok: true });
  });

  socket.on('admin_webrtc_answer', ({ token, targetSocketId, sdp, code } = {}, ack) => {
    const found = db.getSession(String(token || '').trim());
    if (!found || found.admin?.role !== 'super_admin') {
      if (ack) ack({ ok: false, error: 'Forbidden' });
      return;
    }
    const cleanCode = sanitizeRoomCode(code);
    const room = rooms.get(cleanCode);
    if (!room || !room.spectatorIds || !room.spectatorIds.has(socket.id)) return;
    const target = room.players.find((p) => p.socketId === targetSocketId && !p.isBot && p.connected);
    if (!target || !sdp) return;
    io.to(target.socketId).emit('webrtc_answer', {
      fromSocketId: socket.id,
      sdp,
      code: room.code,
    });
    if (ack) ack({ ok: true });
  });

  socket.on('admin_webrtc_ice', ({ token, targetSocketId, candidate, code } = {}) => {
    const found = db.getSession(String(token || '').trim());
    if (!found || found.admin?.role !== 'super_admin') return;
    const cleanCode = sanitizeRoomCode(code);
    const room = rooms.get(cleanCode);
    if (!room || !room.spectatorIds || !room.spectatorIds.has(socket.id)) return;
    const target = room.players.find((p) => p.socketId === targetSocketId && !p.isBot && p.connected);
    if (!target || !candidate) return;
    io.to(target.socketId).emit('webrtc_ice', {
      fromSocketId: socket.id,
      candidate,
      code: room.code,
    });
  });

  socket.on('request_rematch', ({ code } = {}, ack) => {
    if (!rateLimiter.allow(`act:${socket.id}`, 6, 10000)) return;
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room) {
      if (ack) ack({ ok: false, error: 'Room not found' });
      return;
    }
    const requester = room.players.find((p) => p.socketId === socket.id && p.connected);
    if (!requester) {
      if (ack) ack({ ok: false, error: 'Unauthorized rematch request.' });
      return;
    }
    if (room.status !== 'finished') {
      if (ack) ack({ ok: false, error: 'Match is still in progress.' });
      return;
    }

    clearRoomTimers(room);
    room.preAnimTokens = null;
    room.tokens =
      room.gameType === 'snakes'
        ? createInitialSnakeTokens(room.activeColors)
        : createInitialTokens(room.activeColors);
    room.status = 'playing';
    room.startedAt = Date.now();
    room.turnColor = room.activeColors[0];
    room.phase = 'ROLL';
    room.diceValue = null;
    room.consecutiveSixes = 0;
    room.rankings = [];
    room.players.forEach((p) => {
      p.missedTurns = 0;
    });
    room.lastEvent = { type: 'REMATCH_STARTED', at: Date.now() };
    scheduleTurnLifecycle(room);
    if (ack) ack({ ok: true });
  });

  socket.on('admin_subscribe_alerts', ({ token } = {}, ack) => {
    const found = db.getSession(String(token || '').trim());
    if (!found || found.admin?.role !== 'super_admin') {
      if (ack) ack({ ok: false, error: 'Forbidden: Super Admin access required.' });
      return;
    }
    socket.join('superadmin_alerts');
    if (ack) ack({ ok: true });
  });

  socket.on('admin_unsubscribe_alerts', () => {
    socket.leave('superadmin_alerts');
  });

  socket.on('admin_spectate_room', ({ token, code } = {}, ack) => {
    const found = db.getSession(String(token || '').trim());
    if (!found || found.admin?.role !== 'super_admin') {
      if (ack) ack({ ok: false, error: 'Forbidden: Super Admin access required.' });
      return;
    }
    const cleanCode = sanitizeRoomCode(code);
    const room = rooms.get(cleanCode);
    if (!room) {
      if (ack) ack({ ok: false, error: 'Room not found or already closed.' });
      return;
    }
    for (const r of rooms.values()) {
      if (r.spectatorIds && r.spectatorIds.has(socket.id) && r.code !== cleanCode) {
        r.spectatorIds.delete(socket.id);
        io.to(r.code).emit('admin_media_stop', { spectatorSocketId: socket.id });
      }
    }
    for (const joined of socket.rooms) {
      if (typeof joined === 'string' && joined.startsWith('admin_watch:')) {
        socket.leave(joined);
      }
    }
    if (!room.spectatorIds) room.spectatorIds = new Set();
    room.spectatorIds.add(socket.id);
    socket.join(`admin_watch:${cleanCode}`);
    if (ack) ack({ ok: true, room: serializeRoom(room) });
  });

  socket.on('admin_unspectate_room', ({ code } = {}) => {
    if (code) {
      const cleanCode = sanitizeRoomCode(code);
      const rm = rooms.get(cleanCode);
      if (rm?.spectatorIds?.has(socket.id)) {
        rm.spectatorIds.delete(socket.id);
        io.to(rm.code).emit('admin_media_stop', { spectatorSocketId: socket.id });
      }
      socket.leave(`admin_watch:${cleanCode}`);
      return;
    }
    for (const rm of rooms.values()) {
      if (rm.spectatorIds?.has(socket.id)) {
        rm.spectatorIds.delete(socket.id);
        io.to(rm.code).emit('admin_media_stop', { spectatorSocketId: socket.id });
      }
    }
    for (const joined of socket.rooms) {
      if (typeof joined === 'string' && joined.startsWith('admin_watch:')) {
        socket.leave(joined);
      }
    }
  });

  socket.on('rejoin_room', async (payload = {}, ack) => {
    const playerId = sanitizePlayerId(payload?.playerId, '');
    if (!playerId) {
      if (ack) ack({ ok: false, notFound: true, error: 'Player ID required.' });
      return;
    }
    const requestedCode = sanitizeRoomCode(payload?.code || '');
    const tokenMap = payload?.seatTokens && typeof payload.seatTokens === 'object' ? payload.seatTokens : {};

    let targetRoom = requestedCode ? rooms.get(requestedCode) : null;
    let existing = targetRoom
      ? targetRoom.players.find((p) => p.playerId === playerId && !p.isBot && !p.leftPermanently)
      : null;

    if (!targetRoom || !existing) {
      for (const candidate of rooms.values()) {
        if (candidate.status === 'finished') continue;
        const found = candidate.players.find((p) => p.playerId === playerId && !p.isBot && !p.leftPermanently);
        if (found) {
          targetRoom = candidate;
          existing = found;
          break;
        }
      }
    }

    if (!targetRoom || !existing || targetRoom.status === 'finished') {
      if (ack) ack({ ok: false, notFound: true, error: 'No active match found to rejoin.' });
      return;
    }

    const providedToken = String(payload?.seatToken || tokenMap[targetRoom.code] || '');
    if (!existing.seatToken || !safeEqual(providedToken, existing.seatToken)) {
      if (ack) ack({ ok: false, error: 'Unauthorized seat token for rejoin.' });
      return;
    }

    const restriction = checkPlayerRestriction(playerId);
    if (restriction) {
      if (ack) ack({ ok: false, error: restriction });
      return;
    }

    clearEmptyGraceTimer(targetRoom);
    existing.socketId = socket.id;
    existing.connected = true;
    bindSocketIdentity(socket, playerId);
    const stored = await db.upsertPlayer(playerId, { lastIp: clientIp });
    existing.name = stored.name;
    existing.avatar = stored.avatar;
    existing.coins = stored.coins;
    socket.join(targetRoom.code);
    broadcastRoom(targetRoom);
    if (ack) ack({ ok: true, room: serializeRoom(targetRoom), seatToken: existing.seatToken });
  });

  socket.on('leave_room', async ({ code, permanent = true } = {}) => {
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room) return;
    socket.leave(room.code);
    const idx = room.players.findIndex((p) => p.socketId === socket.id);
    if (idx !== -1) {
      const leaving = room.players[idx];
      if (room.status === 'waiting') {
        if (permanent) {
          room.players.splice(idx, 1);
          if (leaving.isHost && room.players.length > 0) {
            room.players[0].isHost = true;
          }
        } else {
          leaving.connected = false;
        }
      } else {
        leaving.connected = false;
        leaving.isMicOn = false;
        leaving.isSpeaking = false;
        leaving.isCameraOn = false;
        if (permanent) {
          leaving.leftPermanently = true;
          leaving.seatToken = null;
        }
      }

      const activeHumans = room.players.filter((p) => !p.isBot && p.connected);
      const anyRecoverableHumans = room.players.some((p) => !p.isBot && !p.leftPermanently);

      if (activeHumans.length === 0) {
        if (room.status === 'playing' && anyRecoverableHumans) {
          scheduleEmptyRoomCleanup(room, 'Match timed out after all players left');
          broadcastRoom(room);
        } else {
          clearEmptyGraceTimer(room);
          if (room.status !== 'finished') {
            await refundChallengeStakes(room, 'All players left the match');
          }
          clearRoomTimers(room);
          rooms.delete(room.code);
        }
      } else {
        broadcastRoom(room);
      }
    }
  });

  socket.on('disconnect', async () => {
    for (const rm of rooms.values()) {
      if (rm.spectatorIds?.has(socket.id)) {
        rm.spectatorIds.delete(socket.id);
        io.to(rm.code).emit('admin_media_stop', { spectatorSocketId: socket.id });
      }
    }
    unbindSocketIdentity(socket);
    const found = findRoomBySocket(socket.id);
    if (!found) return;
    const { room, player } = found;
    player.connected = false;
    player.isMicOn = false;
    player.isSpeaking = false;
    player.isCameraOn = false;

    if (room.status === 'waiting') {
      room.players = room.players.filter((p) => p.socketId !== socket.id);
      if (room.players.length > 0 && !room.players.some((p) => p.isHost)) {
        room.players[0].isHost = true;
      }
    }

    const activeHumans = room.players.filter((p) => !p.isBot && p.connected);
    if (activeHumans.length === 0) {
      if (room.status === 'playing') {
        scheduleEmptyRoomCleanup(room, 'All players disconnected');
        broadcastRoom(room);
      } else {
        clearEmptyGraceTimer(room);
        if (room.status !== 'finished') {
          await refundChallengeStakes(room, 'All players disconnected');
        }
        clearRoomTimers(room);
        rooms.delete(room.code);
      }
    } else {
      broadcastRoom(room);
    }
  });
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, activeRooms: rooms.size, uptime: process.uptime() });
});

// Serve built production frontend ONLY (never expose server/, shared/, tests/, data/, or .env)
const distDir = path.join(ROOT_DIR, 'dist');
app.use(express.static(distDir, { dotfiles: 'ignore' }));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
    return next();
  }
  res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) {
      res.status(200).send('Ludo King Royale API Server running.');
    }
  });
});

server.listen(PORT, () => {
  console.log(`Ludo King Royale multiplayer server listening on http://localhost:${PORT}`);
});
