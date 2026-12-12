import crypto from 'node:crypto';
import express from 'express';
import { hashPassword, verifyPassword } from './db.js';
import { getClientIp, sanitizeAvatar, sanitizeCountry, sanitizeName, sanitizePlayerId } from './security.js';

export function getPublicConfig(config) {
  return {
    videoEnabled: Boolean(config.videoEnabled),
    voiceEnabled: Boolean(config.voiceEnabled),
    callPermission: config.callPermission || 'everyone',
    turnDurationSec: Number(config.turnDurationSec || 15),
    dailyRewards: Array.isArray(config.dailyRewards) ? config.dailyRewards : [250, 400, 600, 850, 1200, 1600, 3000],
    spinPrizes: Array.isArray(config.spinPrizes) ? config.spinPrizes : [200, 500, 350, 1000, 250, 750],
    announcement: String(config.announcement || ''),
    maintenanceMode: Boolean(config.maintenanceMode),
    features: { ...config.features },
    rules: { ...config.rules },
  };
}

export function getTodayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function createApiRouter({ db, rooms, io, rateLimiter, sessionTtlHours = 8, onConfigUpdated }) {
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

  /* ---------------- PUBLIC CONFIG & SERVER-VALIDATED PLAYER ECONOMY ---------------- */
  router.get('/public-config', (_req, res) => {
    res.json({ ok: true, config: getPublicConfig(db.getConfig()) });
  });

  router.post('/player/sync', async (req, res) => {
    const playerId = sanitizePlayerId(req.body?.playerId, '');
    if (!playerId) {
      return res.status(400).json({ ok: false, error: 'Valid playerId required.' });
    }
    const existing = db.getPlayer(playerId);
    const player = await db.upsertPlayer(playerId, {
      name: sanitizeName(req.body?.name, existing?.name || 'Royal Player'),
      avatar: sanitizeAvatar(req.body?.avatar, existing?.avatar || '👑'),
      country: sanitizeCountry(req.body?.country || existing?.country),
      lastIp: getClientIp(req),
    });
    res.json({ ok: true, player, config: getPublicConfig(db.getConfig()) });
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
    if (rateLimiter.isLimited(`admin_login_fail:${ip}`, 5, 15 * 60 * 1000)) {
      return res.status(429).json({ ok: false, error: 'Too many failed login attempts. Try again in 15 minutes.' });
    }

    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    const admin = db.state.admins.find((a) => a.username === username);

    if (!admin || !admin.active || !verifyPassword(password, admin.passwordHash)) {
      rateLimiter.recordFailure(`admin_login_fail:${ip}`, 15 * 60 * 1000);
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
      admin: {
        id: admin.id,
        username: admin.username,
        role: admin.role,
        permissions: admin.permissions,
      },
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
      admin: {
        id: req.admin.id,
        username: req.admin.username,
        role: req.admin.role,
        permissions: req.admin.permissions,
      },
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
    res.json({
      ok: true,
      stats: {
        totalRegisteredPlayers: allPlayers.length,
        activePlayers,
        onlinePlayers: onlineHumanPlayers,
        activeRooms: rooms.size,
        totalGamesPlayed: db.getConfig().totalGamesPlayed || 0,
        openReports,
      },
      config: getPublicConfig(db.getConfig()),
    });
  });

  router.get('/admin/rooms', requireAdminAuth, requirePerm('viewRooms'), (_req, res) => {
    const list = Array.from(rooms.values()).map((r) => ({
      code: r.code,
      mode: r.mode,
      roomType: r.roomType || 'standard',
      status: r.status,
      maxPlayers: r.maxPlayers,
      turnColor: r.turnColor,
      createdAt: r.createdAt || null,
      players: r.players.map((p) => ({
        playerId: p.playerId,
        name: p.name,
        color: p.color,
        isBot: Boolean(p.isBot),
        isHost: Boolean(p.isHost),
        connected: Boolean(p.connected),
        isMicOn: Boolean(p.isMicOn),
        isCameraOn: Boolean(p.isCameraOn),
      })),
    }));
    res.json({ ok: true, rooms: list });
  });

  router.post('/admin/rooms/:code/close', requireAdminAuth, requirePerm('closeRooms'), async (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return res.status(404).json({ ok: false, error: 'Room not found.' });

    if (room.turnTimer) clearTimeout(room.turnTimer);
    if (room.botTimer) clearTimeout(room.botTimer);
    if (room.animTimer) clearTimeout(room.animTimer);

    io.to(code).emit('room_closed_by_admin', {
      code,
      reason: String(req.body?.reason || 'Closed by moderator/admin.'),
    });
    io.in(code).socketsLeave(code);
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

    let list = db.getAllPlayers().map((p) => ({
      ...p,
      onlineRoom: onlineSeatMap.get(p.playerId) || null,
    }));

    if (q) {
      list = list.filter(
        (p) =>
          p.playerId.toLowerCase().includes(q) ||
          String(p.name || '').toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0));
    res.json({ ok: true, players: list.slice(0, 150) });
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

    const minutes = Math.max(0, Math.min(43200, Number(req.body?.minutes || 60)));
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

  /* ---------------- SUPER ADMIN ONLY: VIDEO & VOICE CONTROL ---------------- */
  router.post('/admin/video-voice', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const patch = {};
    if (typeof req.body?.newPasskey === 'string' && req.body.newPasskey.trim().length >= 4) {
      patch.videoPasskey = req.body.newPasskey.trim().slice(0, 16);
    }
    if (typeof req.body?.videoEnabled === 'boolean') patch.videoEnabled = req.body.videoEnabled;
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
      `video=${updated.videoEnabled}, voice=${updated.voiceEnabled}, perm=${updated.callPermission}${patch.videoPasskey ? ', passkey=CHANGED' : ''}`
    );
    res.json({ ok: true, config: getPublicConfig(updated) });
  });

  /* ---------------- SUPER ADMIN ONLY: GAME ECONOMY ---------------- */
  router.post('/admin/players/:playerId/coins', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const playerId = sanitizePlayerId(req.params.playerId, '');
    const player = db.getPlayer(playerId);
    if (!player) return res.status(404).json({ ok: false, error: 'Player not found.' });

    const delta = Math.trunc(Number(req.body?.delta));
    if (!Number.isFinite(delta) || delta === 0) {
      return res.status(400).json({ ok: false, error: 'Non-zero integer coin delta required.' });
    }
    const nextCoins = Math.max(0, player.coins + delta);
    const updated = await db.upsertPlayer(playerId, { coins: nextCoins });
    const reason = String(req.body?.reason || (delta > 0 ? 'Admin Coin Grant' : 'Admin Coin Deduction')).slice(0, 100);
    await db.addTransaction({ playerId, amount: delta, reason, actor: req.admin.username });

    for (const room of rooms.values()) {
      const seat = room.players.find((p) => p.playerId === playerId);
      if (seat && seat.socketId) {
        seat.coins = nextCoins;
        io.to(seat.socketId).emit('player_economy_sync', { coins: nextCoins });
      }
    }

    await audit(req, 'ADJUST_COINS', playerId, `${delta > 0 ? '+' : ''}${delta} (${reason})`);
    res.json({ ok: true, player: updated });
  });

  router.post('/admin/players/:playerId/reset-spin', requireAdminAuth, requireSuperAdmin, async (req, res) => {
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

  router.post('/admin/economy/rewards', requireAdminAuth, requireSuperAdmin, async (req, res) => {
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

  router.get('/admin/transactions', requireAdminAuth, requireSuperAdmin, (_req, res) => {
    res.json({ ok: true, transactions: db.state.transactions });
  });

  /* ---------------- SUPER ADMIN ONLY: GAME SETTINGS ---------------- */
  router.post('/admin/settings', requireAdminAuth, requireSuperAdmin, async (req, res) => {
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
    if (!username || password.length < 6) {
      return res.status(400).json({ ok: false, error: 'Username and password (min 6 chars) required.' });
    }
    if (db.state.admins.some((a) => a.username === username)) {
      return res.status(400).json({ ok: false, error: 'Username already exists.' });
    }
    const mod = {
      id: `mod_${crypto.randomBytes(6).toString('hex')}`,
      username,
      passwordHash: hashPassword(password),
      role: 'moderator',
      active: true,
      permissions: {
        viewRooms: req.body?.permissions?.viewRooms !== false,
        manageReports: req.body?.permissions?.manageReports !== false,
        muteSuspend: req.body?.permissions?.muteSuspend !== false,
        closeRooms: req.body?.permissions?.closeRooms !== false,
      },
      createdAt: Date.now(),
    };
    db.state.admins.push(mod);
    await db.saveKey('admins');
    await audit(req, 'CREATE_MODERATOR', mod.username, JSON.stringify(mod.permissions));
    res.json({ ok: true, moderator: { id: mod.id, username: mod.username, role: mod.role, active: mod.active, permissions: mod.permissions } });
  });

  router.patch('/admin/security/moderators/:id', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const mod = db.state.admins.find((a) => a.id === req.params.id && a.role === 'moderator');
    if (!mod) return res.status(404).json({ ok: false, error: 'Moderator not found.' });
    if (typeof req.body?.active === 'boolean') mod.active = req.body.active;
    if (req.body?.permissions && typeof req.body.permissions === 'object') {
      mod.permissions = {
        viewRooms: Boolean(req.body.permissions.viewRooms),
        manageReports: Boolean(req.body.permissions.manageReports),
        muteSuspend: Boolean(req.body.permissions.muteSuspend),
        closeRooms: Boolean(req.body.permissions.closeRooms),
      };
    }
    await db.saveKey('admins');
    await audit(req, 'UPDATE_MODERATOR', mod.username, `active=${mod.active}`);
    res.json({ ok: true });
  });

  router.delete('/admin/security/moderators/:id', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const idx = db.state.admins.findIndex((a) => a.id === req.params.id && a.role === 'moderator');
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Moderator not found.' });
    const [removed] = db.state.admins.splice(idx, 1);
    db.state.sessions = db.state.sessions.filter((s) => s.adminId !== removed.id);
    await db.saveKey('admins');
    await db.saveKey('sessions');
    await audit(req, 'DELETE_MODERATOR', removed.username);
    res.json({ ok: true });
  });

  router.post('/admin/security/force-logout', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const keepCurrent = req.body?.keepCurrent !== false;
    await db.revokeAllSessions(keepCurrent ? req.adminSession.token : null);
    await audit(req, 'FORCE_LOGOUT_ALL', keepCurrent ? 'all_other_sessions' : 'all_sessions');
    res.json({ ok: true });
  });

  return router;
}
