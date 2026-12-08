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
} from '../shared/ludoCore.js';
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
  sanitizeCoins,
  sanitizeCountry,
  sanitizeGiftEmoji,
  sanitizeName,
  sanitizePlayerId,
  sanitizeRoomCode,
  secureRandomInt,
} from './security.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

loadEnvFile(path.join(ROOT_DIR, '.env'));

const PORT = Number(process.env.PORT || 3001);
const STEP_MS = 145;
const VIDEO_ROOM_PASSKEY = String(process.env.VIDEO_ROOM_PASSKEY || '').trim();
const ALLOWED_ORIGINS = parseAllowedOrigins(process.env.ALLOWED_ORIGINS);

if (!VIDEO_ROOM_PASSKEY) {
  console.warn('[SECURITY] VIDEO_ROOM_PASSKEY is not set in environment; Video Call Rooms will reject all passkeys.');
}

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
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:', 'mediastream:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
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

app.use(express.json({ limit: '16kb' }));

// Rate limit API endpoints
app.use('/api', (req, res, next) => {
  const ip = getClientIp(req);
  if (!rateLimiter.allow(`http:${ip}`, 60, 60000)) {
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

// In-memory room & matchmaking store
const rooms = new Map();
const onlineQueues = {
  2: [],
  4: [],
};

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
  };
}

function serializeRoom(room) {
  return {
    code: room.code,
    mode: room.mode,
    roomType: room.roomType || 'standard',
    maxPlayers: room.maxPlayers,
    status: room.status,
    activeColors: room.activeColors,
    players: room.players.map(sanitizePlayer),
    tokens: room.tokens,
    turnColor: room.turnColor,
    phase: room.phase,
    diceValue: room.diceValue,
    consecutiveSixes: room.consecutiveSixes,
    rankings: room.rankings,
    turnDeadline: room.turnDeadline,
    serverNow: Date.now(),
    lastEvent: room.lastEvent,
    chatHistory: room.chatHistory.slice(-40),
  };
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

function broadcastRoom(room) {
  io.to(room.code).emit('room_state', serializeRoom(room));
}

function isPasskeyValid(entered) {
  if (!VIDEO_ROOM_PASSKEY) return false;
  return safeEqual(String(entered || '').trim(), VIDEO_ROOM_PASSKEY);
}

function scheduleTurnLifecycle(room) {
  clearRoomTimers(room);
  if (room.status !== 'playing') return;

  const activePlayer = room.players.find((p) => p.color === room.turnColor);
  if (!activePlayer) return;

  room.turnDeadline = Date.now() + TURN_DURATION_MS;
  broadcastRoom(room);

  // 15-second turn timeout -> pass turn to next player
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

    io.to(room.code).emit('turn_timed_out', room.lastEvent);
    scheduleTurnLifecycle(room);
  }, TURN_DURATION_MS);

  if (activePlayer.isBot) {
    room.botTimer = setTimeout(() => {
      if (room.status !== 'playing' || room.turnColor !== activePlayer.color) return;
      if (room.phase === 'ROLL') {
        handleRoll(room, activePlayer);
      } else if (room.phase === 'MOVE') {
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
    }, 850);
  }
}

function handleRoll(room, player) {
  if (room.status !== 'playing' || room.phase !== 'ROLL') return;
  if (room.turnColor !== player.color) return;

  clearRoomTimers(room);

  // Cryptographically strong RNG for server-authoritative dice roll
  const roll = secureRandomInt(1, 7);
  const nextSixes = roll === 6 ? room.consecutiveSixes + 1 : 0;

  room.diceValue = roll;
  room.consecutiveSixes = nextSixes;

  io.to(room.code).emit('dice_rolled', {
    color: player.color,
    value: roll,
    consecutiveSixes: nextSixes,
  });

  if (nextSixes >= 3) {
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

  const movable = getMovableTokenIds(room.tokens[player.color], roll);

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

  if (movable.length === 1) {
    broadcastRoom(room);
    room.animTimer = setTimeout(() => {
      if (room.status === 'playing' && room.turnColor === player.color && room.phase === 'MOVE') {
        handleMove(room, player, movable[0]);
      }
    }, 520);
    return;
  }

  scheduleTurnLifecycle(room);
}

function handleMove(room, player, tokenIndex) {
  if (room.status !== 'playing' || room.phase !== 'MOVE') return;
  if (room.turnColor !== player.color) return;
  if (!Number.isInteger(tokenIndex) || tokenIndex < 0 || tokenIndex > 3) return;

  const movable = getMovableTokenIds(room.tokens[player.color], room.diceValue);
  if (!movable.includes(tokenIndex)) return;

  clearRoomTimers(room);

  const transition = resolveMove({
    activeColors: room.activeColors,
    tokens: room.tokens,
    color: player.color,
    tokenIndex,
    diceValue: room.diceValue,
    consecutiveSixes: room.consecutiveSixes,
    rankings: room.rankings,
  });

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
    captures: transition.captures,
    reachedHome: transition.reachedHome,
    grantsBonusTurn: transition.grantsBonusTurn,
    diceValue: room.diceValue,
    at: Date.now(),
  };

  io.to(room.code).emit('token_moved', room.lastEvent);
  broadcastRoom(room);

  const animDuration =
    Math.max(1, transition.stepPath.length) * STEP_MS +
    (transition.captures.length > 0 ? 450 : 180) +
    (transition.reachedHome ? 320 : 0);

  room.animTimer = setTimeout(() => {
    if (transition.gameOver) {
      room.status = 'finished';
      room.phase = 'ROLL';
      room.diceValue = null;
      room.turnDeadline = null;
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

function startRoomMatch(room, fillWithBots = true) {
  if (room.status === 'playing') return;

  const targetCount = Math.max(2, Math.min(4, room.maxPlayers));
  const activeColors = getActiveColorsForCount(targetCount);
  room.activeColors = activeColors;

  room.players.forEach((p, idx) => {
    p.color = activeColors[idx];
  });

  if (fillWithBots) {
    const botNames = ['Aarav Bot', 'Maya Bot', 'Kabir Bot', 'Zoya Bot'];
    const botAvatars = ['🦁', '🦊', '🐼', '🐯'];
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
      });
      bIdx += 1;
    }
  } else if (room.players.length < 2) {
    return;
  } else {
    const humanColors = getActiveColorsForCount(room.players.length);
    room.activeColors = humanColors;
    room.players.forEach((p, idx) => {
      p.color = humanColors[idx];
    });
  }

  room.tokens = createInitialTokens(room.activeColors);
  room.status = 'playing';
  room.turnColor = room.activeColors[0];
  room.phase = 'ROLL';
  room.diceValue = null;
  room.consecutiveSixes = 0;
  room.rankings = [];
  room.lastEvent = { type: 'MATCH_STARTED', at: Date.now() };

  scheduleTurnLifecycle(room);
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

  // Server-only passkey check for unlocking Lobby Settings Video Call section
  socket.on('verify_video_passkey', (payload = {}, ack) => {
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

  socket.on('create_room', (payload = {}, ack) => {
    if (!rateLimiter.allow(`room_op:${clientIp}`, 15, 60000)) {
      if (ack) ack({ ok: false, error: 'Too many room requests. Please wait a moment.' });
      return;
    }

    const roomType = payload?.roomType === 'video' ? 'video' : 'standard';
    if (roomType === 'video') {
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

    const code = generateRoomCode();
    const clampedPlayers = [2, 3, 4].includes(Number(payload?.maxPlayers)) ? Number(payload.maxPlayers) : 4;
    const activeColors = getActiveColorsForCount(clampedPlayers);
    const seatToken = generateSeatToken();

    const room = {
      code,
      mode: payload?.mode === 'online' ? 'online' : 'friends',
      roomType,
      maxPlayers: clampedPlayers,
      status: 'waiting',
      activeColors,
      players: [
        {
          playerId: sanitizePlayerId(payload?.playerId, socket.id),
          seatToken,
          socketId: socket.id,
          name: sanitizeName(payload?.name, 'Player 1'),
          avatar: sanitizeAvatar(payload?.avatar, '😎'),
          country: sanitizeCountry(payload?.country),
          coins: sanitizeCoins(payload?.coins),
          color: activeColors[0],
          isBot: false,
          isHost: true,
          connected: true,
          isMicOn: false,
          isSpeaking: false,
          isCameraOn: false,
          missedTurns: 0,
        },
      ],
      tokens: createInitialTokens(activeColors),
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
              ? `Video Call Room ${code} created! Friends need passkey to join.`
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

  socket.on('join_room', (payload = {}, ack) => {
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
    const providedSeatToken = String(payload?.seatToken || '');

    // Authenticated reconnection check
    const existing = playerId ? room.players.find((p) => p.playerId === playerId && !p.isBot) : null;
    if (existing) {
      if (!existing.seatToken || !safeEqual(providedSeatToken, existing.seatToken)) {
        if (ack) ack({ ok: false, error: 'Unauthorized reconnection: invalid seat token.' });
        return;
      }
      if (room.roomType === 'video' && !isPasskeyValid(payload?.passkey)) {
        // Already authenticated seat with valid seatToken can rejoin without re-entering passkey
      }
      existing.socketId = socket.id;
      existing.connected = true;
      existing.name = sanitizeName(payload?.name, existing.name);
      existing.avatar = sanitizeAvatar(payload?.avatar, existing.avatar);
      socket.join(code);
      broadcastRoom(room);
      if (ack) ack({ ok: true, room: serializeRoom(room), seatToken: existing.seatToken });
      return;
    }

    if (room.roomType === 'video') {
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

    const seatColor = room.activeColors[room.players.length];
    const newSeatToken = generateSeatToken();
    const cleanName = sanitizeName(payload?.name, `Player ${room.players.length + 1}`);

    room.players.push({
      playerId: sanitizePlayerId(payload?.playerId, socket.id),
      seatToken: newSeatToken,
      socketId: socket.id,
      name: cleanName,
      avatar: sanitizeAvatar(payload?.avatar, '😄'),
      country: sanitizeCountry(payload?.country),
      coins: sanitizeCoins(payload?.coins),
      color: seatColor,
      isBot: false,
      isHost: false,
      connected: true,
      isMicOn: false,
      isSpeaking: false,
      isCameraOn: false,
      missedTurns: 0,
    });

    room.chatHistory.push({
      id: `sys_${Date.now()}_${secureRandomInt(1000, 9999)}`,
      system: true,
      text: `${cleanName} joined the table!`,
      timestamp: Date.now(),
    });

    socket.join(code);
    broadcastRoom(room);
    if (ack) ack({ ok: true, room: serializeRoom(room), seatToken: newSeatToken });
  });

  socket.on('find_online_match', (payload = {}, ack) => {
    if (!rateLimiter.allow(`room_op:${clientIp}`, 15, 60000)) {
      if (ack) ack({ ok: false, error: 'Too many matchmaking requests. Please wait.' });
      return;
    }

    const playerCount = Number(payload?.maxPlayers) === 2 ? 2 : 4;
    const queue = onlineQueues[playerCount];

    let targetRoom = null;
    for (const code of queue) {
      const candidate = rooms.get(code);
      if (candidate && candidate.status === 'waiting' && candidate.players.length < candidate.maxPlayers) {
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
        roomType: 'standard',
        maxPlayers: playerCount,
        status: 'waiting',
        activeColors,
        players: [
          {
            playerId: sanitizePlayerId(payload?.playerId, socket.id),
            seatToken,
            socketId: socket.id,
            name: sanitizeName(payload?.name, 'Player'),
            avatar: sanitizeAvatar(payload?.avatar, '😎'),
            country: sanitizeCountry(payload?.country),
            coins: sanitizeCoins(payload?.coins),
            color: activeColors[0],
            isBot: false,
            isHost: true,
            connected: true,
            isMicOn: false,
            isSpeaking: false,
            isCameraOn: false,
            missedTurns: 0,
          },
        ],
        tokens: createInitialTokens(activeColors),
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

    const cleanPlayerId = sanitizePlayerId(payload?.playerId, socket.id);
    let seatToken;
    const existing = targetRoom.players.find((p) => p.playerId === cleanPlayerId);
    if (existing) {
      if (!safeEqual(String(payload?.seatToken || ''), existing.seatToken)) {
        if (ack) ack({ ok: false, error: 'Unauthorized seat access.' });
        return;
      }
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
        name: sanitizeName(payload?.name, 'Online Player'),
        avatar: sanitizeAvatar(payload?.avatar, '🌟'),
        country: sanitizeCountry(payload?.country),
        coins: sanitizeCoins(payload?.coins),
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
      startRoomMatch(targetRoom, false);
    } else {
      broadcastRoom(targetRoom);
    }

    if (ack) ack({ ok: true, room: serializeRoom(targetRoom), seatToken });
  });

  socket.on('start_match', ({ code, fillWithBots = true } = {}, ack) => {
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
    startRoomMatch(room, Boolean(fillWithBots));
    if (ack) ack({ ok: true });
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
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room) return;
    const player = room.players.find((p) => p.socketId === socket.id && p.connected);
    if (!player) return;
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
    io.to(room.code).emit('chat_message', msg);
  });

  socket.on('send_gift', ({ code, toColor, emoji, label } = {}) => {
    if (!rateLimiter.allow(`chat:${socket.id}`, 12, 10000)) return;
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
    io.to(room.code).emit('gift_popped', giftEvent);
  });

  socket.on('mic_state', ({ code, isMicOn, isSpeaking } = {}) => {
    if (!rateLimiter.allow(`media:${socket.id}`, 25, 10000)) return;
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room) return;
    const player = room.players.find((p) => p.socketId === socket.id && p.connected);
    if (!player) return;

    if (typeof isMicOn === 'boolean') player.isMicOn = isMicOn;
    if (typeof isSpeaking === 'boolean') player.isSpeaking = isSpeaking;

    io.to(room.code).emit('peer_mic_update', {
      playerId: player.playerId,
      socketId: socket.id,
      color: player.color,
      isMicOn: player.isMicOn,
      isSpeaking: player.isSpeaking,
    });
  });

  socket.on('camera_state', ({ code, isCameraOn } = {}) => {
    if (!rateLimiter.allow(`media:${socket.id}`, 20, 10000)) return;
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room || room.roomType !== 'video') return;
    const player = room.players.find((p) => p.socketId === socket.id && p.connected);
    if (!player) return;

    player.isCameraOn = Boolean(isCameraOn);
    io.to(room.code).emit('peer_camera_update', {
      playerId: player.playerId,
      socketId: socket.id,
      color: player.color,
      isCameraOn: player.isCameraOn,
    });
  });

  // Scoped WebRTC signaling: only relay between verified peers inside the same room
  socket.on('webrtc_offer', ({ targetSocketId, sdp, code } = {}) => {
    if (!rateLimiter.allow(`rtc_sig:${socket.id}`, 24, 10000)) return;
    if (!targetSocketId || !sdp) return;
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room) return;
    const sender = room.players.find((p) => p.socketId === socket.id && p.connected);
    const target = room.players.find((p) => p.socketId === targetSocketId && !p.isBot && p.connected);
    if (!sender || !target || sender.socketId === target.socketId) return;

    io.to(target.socketId).emit('webrtc_offer', {
      fromSocketId: socket.id,
      sdp,
      code: room.code,
    });
  });

  socket.on('webrtc_answer', ({ targetSocketId, sdp, code } = {}) => {
    if (!rateLimiter.allow(`rtc_sig:${socket.id}`, 24, 10000)) return;
    if (!targetSocketId || !sdp) return;
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room) return;
    const sender = room.players.find((p) => p.socketId === socket.id && p.connected);
    const target = room.players.find((p) => p.socketId === targetSocketId && !p.isBot && p.connected);
    if (!sender || !target || sender.socketId === target.socketId) return;

    io.to(target.socketId).emit('webrtc_answer', {
      fromSocketId: socket.id,
      sdp,
      code: room.code,
    });
  });

  socket.on('webrtc_ice', ({ targetSocketId, candidate, code } = {}) => {
    // High burst allowance for ICE candidates during 4-player video setup
    if (!rateLimiter.allow(`rtc_ice:${socket.id}`, 120, 10000)) return;
    if (!targetSocketId || !candidate) return;
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room) return;
    const sender = room.players.find((p) => p.socketId === socket.id && p.connected);
    const target = room.players.find((p) => p.socketId === targetSocketId && !p.isBot && p.connected);
    if (!sender || !target || sender.socketId === target.socketId) return;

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
    room.tokens = createInitialTokens(room.activeColors);
    room.status = 'playing';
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

  socket.on('leave_room', ({ code } = {}) => {
    const room = rooms.get(sanitizeRoomCode(code));
    if (!room) return;
    socket.leave(room.code);
    const idx = room.players.findIndex((p) => p.socketId === socket.id);
    if (idx !== -1) {
      const leaving = room.players[idx];
      if (room.status === 'waiting') {
        room.players.splice(idx, 1);
        if (leaving.isHost && room.players.length > 0) {
          room.players[0].isHost = true;
        }
      } else {
        leaving.connected = false;
        leaving.isMicOn = false;
        leaving.isSpeaking = false;
        leaving.isCameraOn = false;
      }
      if (room.players.filter((p) => !p.isBot && p.connected).length === 0) {
        clearRoomTimers(room);
        rooms.delete(room.code);
      } else {
        broadcastRoom(room);
      }
    }
  });

  socket.on('disconnect', () => {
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
      clearRoomTimers(room);
      rooms.delete(room.code);
    } else {
      broadcastRoom(room);
    }
  });
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, activeRooms: rooms.size, uptime: process.uptime() });
});

// Serve built production frontend ONLY (never expose server/, shared/, tests/, or .env)
const distDir = path.join(ROOT_DIR, 'dist');
app.use(express.static(distDir, { dotfiles: 'ignore' }));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
    return next();
  }
  res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) {
      res.status(200).send('Ludo King Royale API Server running. Run `npm run build` or `npm run dev`.');
    }
  });
});

server.listen(PORT, () => {
  console.log(`Ludo King Royale multiplayer server listening on http://localhost:${PORT}`);
});
