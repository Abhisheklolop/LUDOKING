import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { createDefaultAvatarCatalog } from '../shared/avatarCatalog.js';
import {
  createDefaultThemeCatalog,
  DEFAULT_SNAKES_THEME_ID,
  DEFAULT_THEME_ID,
  sanitizeThemeId,
} from '../shared/themeCatalog.js';

export const USERNAME_CHANGE_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

const { Pool } = pg;

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

export function defaultServerConfig(initialPasskey = '2007') {
  return {
    videoPasskey: String(initialPasskey || '2007').trim() || '2007',
    videoPasskeyRequired: true,
    videoEntryCoins: 0,
    videoEnabled: true,
    voiceEnabled: true,
    callPermission: 'everyone', // 'everyone' | 'hosts_only' | 'disabled'
    turnDurationSec: 15,
    dailyRewards: [250, 400, 600, 850, 1200, 1600, 3000],
    spinPrizes: [200, 500, 350, 1000, 250, 750],
    announcement: '',
    maintenanceMode: false,
    features: {
      onlineMode: true,
      friendsMode: true,
      snakesMode: true,
      tournamentsMode: true,
      musicStore: true,
      videoRooms: true,
      voiceChat: true,
      gifts: true,
      chat: true,
    },
    rules: {
      tripleSixForfeit: true,
      autoMoveSingle: true,
    },
    music: {
      home: null,
      game: null,
    },
    totalGamesPlayed: 0,
  };
}

/**
 * Dual persistence layer:
 * - Uses PostgreSQL (Neon / Supabase / Render) when DATABASE_URL is configured.
 * - Falls back to local atomic JSON store (data/db.json) for local dev/tests.
 */
export class DataStore {
  constructor({ databaseUrl, dataFilePath, initialVideoPasskey }) {
    this.databaseUrl = String(databaseUrl || '').trim();
    this.dataFilePath = dataFilePath;
    this.pool = null;
    this.state = {
      admins: [],
      sessions: [],
      playerSessions: [],
      players: {},
      transactions: [],
      reports: [],
      feedbacks: [],
      staffMessages: [],
      loginHistory: [],
      auditLogs: [],
      renameHistory: [],
      completedMatches: [],
      tournaments: [],
      avatars: createDefaultAvatarCatalog(),
      themes: createDefaultThemeCatalog(),
      music: { home: null, game: null },
      musicLibrary: [],
      superAdminAlerts: [],
      superAdminNotify: { telegramBotToken: '', telegramChatId: '', enabled: true },
      meta: { nextPlayerSeq: 1 },
      config: defaultServerConfig(initialVideoPasskey),
    };
  }

  async init({ superAdminUsername, superAdminPassword }) {
    if (this.databaseUrl) {
      this.pool = new Pool({
        connectionString: this.databaseUrl,
        ssl: this.databaseUrl.includes('localhost') ? false : { rejectUnauthorized: false },
      });
      await this.initPostgresTables();
      await this.loadFromPostgres();
    } else {
      this.loadFromFile();
    }

    this.normalizeLoadedState();
    await this.ensureSuperAdmin(superAdminUsername, superAdminPassword);
  }

  normalizeLoadedState() {
    if (!Array.isArray(this.state.renameHistory)) this.state.renameHistory = [];
    if (!Array.isArray(this.state.completedMatches)) this.state.completedMatches = [];
    if (!Array.isArray(this.state.tournaments)) this.state.tournaments = [];
    if (!Array.isArray(this.state.playerSessions)) this.state.playerSessions = [];
    if (!Array.isArray(this.state.feedbacks)) this.state.feedbacks = [];
    if (!Array.isArray(this.state.staffMessages)) this.state.staffMessages = [];
    if (!this.state.music || typeof this.state.music !== 'object') {
      this.state.music = { home: null, game: null };
    }
    if (!Array.isArray(this.state.musicLibrary)) {
      this.state.musicLibrary = [];
    }
    if (!Array.isArray(this.state.superAdminAlerts)) {
      this.state.superAdminAlerts = [];
    }
    if (!this.state.superAdminNotify || typeof this.state.superAdminNotify !== 'object') {
      this.state.superAdminNotify = { telegramBotToken: '', telegramChatId: '', enabled: true };
    } else {
      this.state.superAdminNotify = {
        telegramBotToken: String(this.state.superAdminNotify.telegramBotToken || '').trim(),
        telegramChatId: String(this.state.superAdminNotify.telegramChatId || '').trim(),
        enabled: this.state.superAdminNotify.enabled !== false,
      };
    }
    if (!this.state.config || typeof this.state.config !== 'object') {
      this.state.config = defaultServerConfig();
    }
    if (!this.state.config.music || typeof this.state.config.music !== 'object') {
      this.state.config.music = { home: null, game: null };
    }
    if (this.state.config.videoPasskeyRequired === undefined) {
      this.state.config.videoPasskeyRequired = true;
    }
    for (const adm of this.state.admins || []) {
      if (adm && adm.role === 'super_admin') {
        adm.permissions = {
          ...(adm.permissions || {}),
          manageMusic: true,
          manageAvatars: true,
          manageEconomy: true,
          manageAnnouncement: true,
          manageFeatures: true,
        };
      } else if (adm && adm.role === 'admin') {
        adm.permissions = {
          ...(adm.permissions || {}),
          manageMusic: adm.permissions?.manageMusic !== false,
          manageAvatars: true,
          manageEconomy: true,
          manageAnnouncement: true,
          manageFeatures: adm.permissions?.manageFeatures !== false,
        };
        if (!Number.isFinite(Number(adm.coinBudget))) {
          adm.coinBudget = 10000;
        }
        if (!Number.isFinite(Number(adm.coinSpent))) {
          adm.coinSpent = 0;
        }
      }
    }
    if (!Array.isArray(this.state.avatars) || this.state.avatars.length === 0) {
      this.state.avatars = createDefaultAvatarCatalog();
    }
    const defaultThemes = createDefaultThemeCatalog();
    if (!Array.isArray(this.state.themes) || this.state.themes.length === 0) {
      this.state.themes = defaultThemes;
    } else {
      const byId = new Map(this.state.themes.map((t) => [t.id, t]));
      for (const dt of defaultThemes) {
        if (!byId.has(dt.id)) {
          this.state.themes.push(dt);
        }
      }
    }
    if (!this.state.meta || typeof this.state.meta !== 'object') {
      this.state.meta = { nextPlayerSeq: 1 };
    }
    let maxSeq = Number(this.state.meta.nextPlayerSeq || 1) - 1;
    for (const [pid, pl] of Object.entries(this.state.players || {})) {
      const m = /^P(\d+)$/.exec(pid);
      if (m) {
        maxSeq = Math.max(maxSeq, Number(m[1]));
      }
      if (!Array.isArray(pl.ownedAvatars)) pl.ownedAvatars = [];
      if (!Array.isArray(pl.ownedSongs)) pl.ownedSongs = [];
      if (pl.equippedAvatarId === undefined) pl.equippedAvatarId = null;
      if (!Array.isArray(pl.unlockedThemes) || !pl.unlockedThemes.includes(DEFAULT_THEME_ID)) {
        pl.unlockedThemes = Array.from(
          new Set([DEFAULT_THEME_ID, ...(Array.isArray(pl.unlockedThemes) ? pl.unlockedThemes : [])])
        );
      }
      pl.boardTheme = sanitizeThemeId(pl.boardTheme || DEFAULT_THEME_ID);
      pl.snakesTheme = sanitizeThemeId(pl.snakesTheme || DEFAULT_SNAKES_THEME_ID, 'snakes');
      if (pl.identitySet === undefined) {
        pl.identitySet = Boolean(pl.name && pl.name !== 'Royal Player');
      }
      if (pl.identityRegisteredAt === undefined) {
        pl.identityRegisteredAt = pl.createdAt || Date.now();
      }
      if (pl.lastUsernameChangeAt === undefined) pl.lastUsernameChangeAt = null;
      if (pl.email === undefined) pl.email = null;
      if (pl.emailVerified === undefined) pl.emailVerified = Boolean(pl.email);
      if (pl.googleSub === undefined) pl.googleSub = null;
      if (pl.authMethod === undefined) pl.authMethod = pl.email ? 'email_otp' : 'guest';
      if (pl.recoveryCodeHash === undefined) pl.recoveryCodeHash = null;
      if (!Array.isArray(pl.loginActivity)) pl.loginActivity = [];
    }
    this.state.meta.nextPlayerSeq = Math.max(1, maxSeq + 1);
  }

  async initPostgresTables() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS ludo_kv_store (
        key TEXT PRIMARY KEY,
        value JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  }

  async loadFromPostgres() {
    const res = await this.pool.query('SELECT key, value FROM ludo_kv_store');
    for (const row of res.rows) {
      if (row.key in this.state && row.value !== null) {
        this.state[row.key] = row.value;
      }
    }
  }

  async saveKey(key) {
    if (this.pool) {
      await this.pool.query(
        `INSERT INTO ludo_kv_store (key, value, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [key, JSON.stringify(this.state[key])]
      );
      return;
    }
    this.saveToFile();
  }

  loadFromFile() {
    try {
      if (fs.existsSync(this.dataFilePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.dataFilePath, 'utf8'));
        this.state = {
          ...this.state,
          ...parsed,
          config: {
            ...this.state.config,
            ...(parsed.config || {}),
            features: { ...this.state.config.features, ...(parsed.config?.features || {}) },
            rules: { ...this.state.config.rules, ...(parsed.config?.rules || {}) },
          },
        };
      }
    } catch {
      // start fresh if unreadable
    }
  }

  saveToFile() {
    const dir = path.dirname(this.dataFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const payload = JSON.stringify(this.state, null, 2);
    const tmp = `${this.dataFilePath}.tmp`;
    try {
      fs.writeFileSync(tmp, payload, 'utf8');
      fs.renameSync(tmp, this.dataFilePath);
    } catch (err) {
      // Windows / OneDrive sync can hold brief locks that fail renameSync with EPERM/EBUSY
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {
        // ignore temp cleanup error
      }
      if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES')) {
        fs.writeFileSync(this.dataFilePath, payload, 'utf8');
      } else {
        throw err;
      }
    }
  }

  async ensureSuperAdmin(username, password) {
    const existingOwner = this.state.admins.find((a) => a.role === 'super_admin');
    if (existingOwner) return;
    if (!username || !password) {
      console.warn('[ADMIN] SUPER_ADMIN_USERNAME or SUPER_ADMIN_PASSWORD not set; no owner account seeded.');
      return;
    }
    this.state.admins.push({
      id: `adm_${crypto.randomBytes(6).toString('hex')}`,
      username: String(username).trim(),
      passwordHash: hashPassword(password),
      role: 'super_admin',
      active: true,
      permissions: {
        viewRooms: true,
        manageReports: true,
        muteSuspend: true,
        closeRooms: true,
        renamePlayers: true,
      },
      createdAt: Date.now(),
    });
    await this.saveKey('admins');
  }

  getConfig() {
    return this.state.config;
  }

  async updateConfig(patch) {
    this.state.config = {
      ...this.state.config,
      ...patch,
      features: { ...this.state.config.features, ...(patch.features || {}) },
      rules: { ...this.state.config.rules, ...(patch.rules || {}) },
    };
    await this.saveKey('config');
    return this.state.config;
  }

  getPlayer(playerId) {
    return this.state.players[playerId] || null;
  }

  getAllPlayers() {
    return Object.values(this.state.players);
  }

  findPlayerByEmail(email) {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean) return null;
    return (
      Object.values(this.state.players).find(
        (p) => p.email && String(p.email).trim().toLowerCase() === clean
      ) || null
    );
  }

  findPlayerByGoogleSub(sub) {
    const clean = String(sub || '').trim();
    if (!clean) return null;
    return Object.values(this.state.players).find((p) => p.googleSub === clean) || null;
  }

  async allocatePlayerId() {
    if (!this.state.meta) this.state.meta = { nextPlayerSeq: 1 };
    let seq = Math.max(1, Number(this.state.meta.nextPlayerSeq || 1));
    let candidate = `P${String(seq).padStart(3, '0')}`;
    while (this.state.players[candidate]) {
      seq += 1;
      candidate = `P${String(seq).padStart(3, '0')}`;
    }
    this.state.meta.nextPlayerSeq = seq + 1;
    await this.saveKey('meta');
    return candidate;
  }

  isUsernameTaken(name, excludePlayerId = null) {
    const target = String(name || '').trim().toLowerCase();
    if (!target) return false;
    return Object.values(this.state.players).some(
      (p) =>
        p.playerId !== excludePlayerId &&
        p.identitySet !== false &&
        String(p.name || '').trim().toLowerCase() === target
    );
  }

  getNextUsernameChangeAt(player) {
    if (!player) return null;
    const anchor = Number(player.lastUsernameChangeAt || player.identityRegisteredAt || player.createdAt || 0);
    if (!anchor) return null;
    return anchor + USERNAME_CHANGE_COOLDOWN_MS;
  }

  async deletePlayer(playerId) {
    if (this.state.players[playerId]) {
      delete this.state.players[playerId];
      await this.saveKey('players');
    }
  }

  async upsertPlayer(playerId, patch = {}) {
    const now = Date.now();
    const prev = this.state.players[playerId];
    if (!prev) {
      this.state.players[playerId] = {
        playerId,
        name: patch.name || 'Royal Player',
        identitySet: Boolean(patch.identitySet),
        identityRegisteredAt: patch.identityRegisteredAt || now,
        lastUsernameChangeAt: patch.lastUsernameChangeAt ?? null,
        avatar: patch.avatar || '👑',
        equippedAvatarId: patch.equippedAvatarId ?? null,
        ownedAvatars: Array.isArray(patch.ownedAvatars) ? patch.ownedAvatars : [],
        boardTheme: sanitizeThemeId(patch.boardTheme || DEFAULT_THEME_ID),
        unlockedThemes: Array.from(
          new Set([DEFAULT_THEME_ID, ...(Array.isArray(patch.unlockedThemes) ? patch.unlockedThemes : [])])
        ),
        country: patch.country || 'IN',
        coins: Number.isFinite(patch.coins) ? patch.coins : 2500,
        gems: Number.isFinite(patch.gems) ? patch.gems : 50,
        xp: Number.isFinite(patch.xp) ? patch.xp : 120,
        wins: Number.isFinite(patch.wins) ? patch.wins : 0,
        matchesPlayed: Number.isFinite(patch.matchesPlayed) ? patch.matchesPlayed : 0,
        captures: Number.isFinite(patch.captures) ? patch.captures : 0,
        sixesRolled: Number.isFinite(patch.sixesRolled) ? patch.sixesRolled : 0,
        winStreak: Number.isFinite(patch.winStreak) ? patch.winStreak : 0,
        bestStreak: Number.isFinite(patch.bestStreak) ? patch.bestStreak : 0,
        trophies: Number.isFinite(patch.trophies) ? patch.trophies : 0,
        badges: Array.isArray(patch.badges) ? patch.badges : [],
        championTitleUntil: patch.championTitleUntil ?? null,
        goldenDiceUnlocked: Boolean(patch.goldenDiceUnlocked),
        dailyClaimDay: Number.isFinite(patch.dailyClaimDay) ? patch.dailyClaimDay : 0,
        lastDailyClaimDate: patch.lastDailyClaimDate ?? null,
        lastSpinAt: patch.lastSpinAt ?? null,
        banned: Boolean(patch.banned),
        banReason: patch.banReason || '',
        hideFromLeaderboard: Boolean(patch.hideFromLeaderboard),
        suspendedUntil: patch.suspendedUntil ?? null,
        muted: Boolean(patch.muted),
        email: patch.email ?? null,
        emailVerified: Boolean(patch.emailVerified),
        googleSub: patch.googleSub ?? null,
        authMethod: patch.authMethod || (patch.email ? 'email_otp' : 'guest'),
        recoveryCodeHash: patch.recoveryCodeHash ?? null,
        loginActivity: Array.isArray(patch.loginActivity) ? patch.loginActivity : [],
        lastIp: patch.lastIp || '',
        lastSeenAt: now,
        createdAt: patch.createdAt || now,
      };
    } else {
      this.state.players[playerId] = {
        ...prev,
        ...patch,
        ownedAvatars: Array.isArray(patch.ownedAvatars)
          ? patch.ownedAvatars
          : Array.isArray(prev.ownedAvatars)
            ? prev.ownedAvatars
            : [],
        unlockedThemes: Array.isArray(patch.unlockedThemes)
          ? Array.from(new Set([DEFAULT_THEME_ID, ...patch.unlockedThemes]))
          : Array.isArray(prev.unlockedThemes)
            ? Array.from(new Set([DEFAULT_THEME_ID, ...prev.unlockedThemes]))
            : [DEFAULT_THEME_ID],
        boardTheme: sanitizeThemeId(patch.boardTheme !== undefined ? patch.boardTheme : prev.boardTheme),
        loginActivity: Array.isArray(patch.loginActivity)
          ? patch.loginActivity
          : Array.isArray(prev.loginActivity)
            ? prev.loginActivity
            : [],
        lastSeenAt: now,
      };
    }
    await this.saveKey('players');
    return this.state.players[playerId];
  }

  async addRenameHistory({ playerId, oldName, newName, changeType = 'player', adminId = null, adminUsername = null }) {
    const entry = {
      id: `ren_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      playerId,
      oldName: String(oldName || ''),
      newName: String(newName || ''),
      changeType,
      adminId,
      adminUsername,
      createdAt: Date.now(),
    };
    this.state.renameHistory.unshift(entry);
    if (this.state.renameHistory.length > 1000) {
      this.state.renameHistory = this.state.renameHistory.slice(0, 1000);
    }
    await this.saveKey('renameHistory');
    return entry;
  }

  async addTransaction({ playerId, playerName = '', amount, reason, actor = 'system', actorId = null, actorRole = null }) {
    const resolvedPlayerName = String(playerName || this.state.players?.[playerId]?.name || '').slice(0, 32);
    const entry = {
      id: `tx_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      playerId,
      playerName: resolvedPlayerName,
      amount: Number(amount),
      reason: String(reason || 'adjustment').slice(0, 100),
      actor,
      actorId,
      actorRole,
      createdAt: Date.now(),
    };
    this.state.transactions.unshift(entry);
    if (this.state.transactions.length > 500) {
      this.state.transactions = this.state.transactions.slice(0, 500);
    }
    await this.saveKey('transactions');
    return entry;
  }

  async addLoginHistory({ username, role, ip, success, reason = '' }) {
    const entry = {
      id: `log_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      username: String(username || '').slice(0, 40),
      role: role || 'unknown',
      ip: String(ip || 'unknown'),
      success: Boolean(success),
      reason: String(reason || '').slice(0, 120),
      createdAt: Date.now(),
    };
    this.state.loginHistory.unshift(entry);
    if (this.state.loginHistory.length > 300) {
      this.state.loginHistory = this.state.loginHistory.slice(0, 300);
    }
    await this.saveKey('loginHistory');
    return entry;
  }

  async addAuditLog({ actorId, actorUsername, actorRole, action, target = '', details = '', ip = '' }) {
    const entry = {
      id: `aud_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      actorId,
      actorUsername,
      actorRole,
      action,
      target: String(target || '').slice(0, 80),
      details: String(details || '').slice(0, 240),
      ip,
      createdAt: Date.now(),
    };
    this.state.auditLogs.unshift(entry);
    if (this.state.auditLogs.length > 500) {
      this.state.auditLogs = this.state.auditLogs.slice(0, 500);
    }
    await this.saveKey('auditLogs');
    return entry;
  }

  async addReport({ reporterId, targetPlayerId, targetName, roomCode, reason }) {
    const entry = {
      id: `rep_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      reporterId,
      targetPlayerId,
      targetName: String(targetName || 'Player').slice(0, 24),
      roomCode: String(roomCode || '').slice(0, 10),
      reason: String(reason || 'Inappropriate behavior').slice(0, 200),
      status: 'open',
      resolvedBy: null,
      createdAt: Date.now(),
    };
    this.state.reports.unshift(entry);
    if (this.state.reports.length > 300) {
      this.state.reports = this.state.reports.slice(0, 300);
    }
    await this.saveKey('reports');
    return entry;
  }

  async addCompletedMatch({
    roomCode,
    mode,
    gameType = 'ludo',
    roomType,
    themeId,
    maxPlayers,
    activeColors,
    startedAt,
    finishedAt,
    rankings,
    players,
    finalTokens,
    chatHistory,
    totalPot = 0,
    tournamentId = null,
  }) {
    const entry = {
      id: `mat_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      roomCode: String(roomCode || ''),
      mode: String(mode || 'online'),
      gameType: gameType === 'snakes' ? 'snakes' : 'ludo',
      roomType: String(roomType || 'standard'),
      themeId: String(themeId || DEFAULT_THEME_ID),
      maxPlayers: Number(maxPlayers || 4),
      activeColors: Array.isArray(activeColors) ? activeColors : [],
      startedAt: startedAt || finishedAt || Date.now(),
      finishedAt: finishedAt || Date.now(),
      durationMs: Math.max(0, (finishedAt || Date.now()) - (startedAt || finishedAt || Date.now())),
      rankings: Array.isArray(rankings) ? rankings : [],
      players: Array.isArray(players) ? players : [],
      finalTokens: finalTokens || {},
      chatHistory: Array.isArray(chatHistory) ? chatHistory.slice(-25) : [],
      totalPot: Number(totalPot || 0),
      tournamentId: tournamentId || null,
    };
    this.state.completedMatches.unshift(entry);
    if (this.state.completedMatches.length > 150) {
      this.state.completedMatches = this.state.completedMatches.slice(0, 150);
    }
    await this.saveKey('completedMatches');
    return entry;
  }

  async deleteCompletedMatch(matchId) {
    const before = (this.state.completedMatches || []).length;
    this.state.completedMatches = (this.state.completedMatches || []).filter((m) => m.id !== matchId);
    if (this.state.completedMatches.length === before) return false;
    await this.saveKey('completedMatches');
    return true;
  }

  async clearCompletedMatches() {
    const count = (this.state.completedMatches || []).length;
    this.state.completedMatches = [];
    await this.saveKey('completedMatches');
    return count;
  }

  async addFeedback({ playerId, playerName, category, message, image = null }) {
    const entry = {
      id: `fb_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      playerId: String(playerId || 'guest').slice(0, 24),
      playerName: String(playerName || 'Player').slice(0, 24),
      category: String(category || 'General').slice(0, 40),
      message: String(message || '').slice(0, 600),
      image: typeof image === 'string' && image ? image : null,
      status: 'open',
      resolvedBy: null,
      resolutionNote: '',
      resolvedAt: null,
      createdAt: Date.now(),
    };
    this.state.feedbacks.unshift(entry);
    if (this.state.feedbacks.length > 500) {
      this.state.feedbacks = this.state.feedbacks.slice(0, 500);
    }
    await this.saveKey('feedbacks');
    return entry;
  }

  async addStaffMessage({ senderId, senderName, senderRole, text = '', imageUrl = null }) {
    const entry = {
      id: `stf_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      senderId: String(senderId || ''),
      senderName: String(senderName || 'Staff').slice(0, 32),
      senderRole: String(senderRole || 'moderator'),
      text: String(text || '').slice(0, 800),
      imageUrl: imageUrl || null,
      createdAt: Date.now(),
    };
    this.state.staffMessages.push(entry);
    if (this.state.staffMessages.length > 200) {
      this.state.staffMessages = this.state.staffMessages.slice(-200);
    }
    await this.saveKey('staffMessages');
    return entry;
  }

  async createSession({ admin, ip, ttlHours = 8 }) {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    this.state.sessions = this.state.sessions.filter((s) => s.expiresAt > now);
    const session = {
      token,
      adminId: admin.id,
      username: admin.username,
      role: admin.role,
      ip,
      createdAt: now,
      expiresAt: now + ttlHours * 60 * 60 * 1000,
    };
    this.state.sessions.push(session);
    await this.saveKey('sessions');
    return session;
  }

  getSession(token) {
    if (!token) return null;
    const now = Date.now();
    const sess = this.state.sessions.find((s) => s.token === token && s.expiresAt > now);
    if (!sess) return null;
    const admin = this.state.admins.find((a) => a.id === sess.adminId && a.active);
    if (!admin) return null;
    return { session: sess, admin };
  }

  async deleteSession(token) {
    this.state.sessions = this.state.sessions.filter((s) => s.token !== token);
    await this.saveKey('sessions');
  }

  async revokeAllSessions(exceptToken = null) {
    this.state.sessions = exceptToken
      ? this.state.sessions.filter((s) => s.token === exceptToken)
      : [];
    await this.saveKey('sessions');
  }

  /* ---------------- PLAYER AUTH SESSIONS & LOGIN ACTIVITY ---------------- */
  hashPlayerToken(rawToken) {
    return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
  }

  async createPlayerSession({ playerId, device = 'Browser', ip = '', method = 'email_otp', rememberMe = true }) {
    const rawToken = `ps_${crypto.randomBytes(32).toString('hex')}`;
    const now = Date.now();
    const ttlMs = (rememberMe ? 30 * 24 : 24) * 60 * 60 * 1000;
    this.state.playerSessions = (this.state.playerSessions || []).filter((s) => s.expiresAt > now);
    const session = {
      id: `sess_${crypto.randomBytes(6).toString('hex')}`,
      tokenHash: this.hashPlayerToken(rawToken),
      playerId,
      device: String(device || 'Device').slice(0, 80),
      ip: String(ip || 'unknown').slice(0, 64),
      method,
      rememberMe: Boolean(rememberMe),
      createdAt: now,
      lastActiveAt: now,
      expiresAt: now + ttlMs,
    };
    this.state.playerSessions.push(session);
    if (this.state.playerSessions.length > 2000) {
      this.state.playerSessions = this.state.playerSessions.slice(-2000);
    }
    await this.saveKey('playerSessions');
    return { rawToken, session };
  }

  getPlayerSession(rawToken) {
    if (!rawToken) return null;
    const now = Date.now();
    const tokenHash = this.hashPlayerToken(rawToken);
    const sess = (this.state.playerSessions || []).find(
      (s) => s.tokenHash === tokenHash && s.expiresAt > now
    );
    if (!sess) return null;
    const player = this.state.players[sess.playerId];
    if (!player) return null;
    return { session: sess, player };
  }

  getPlayerSessions(playerId) {
    const now = Date.now();
    return (this.state.playerSessions || [])
      .filter((s) => s.playerId === playerId && s.expiresAt > now)
      .map((s) => ({
        id: s.id,
        device: s.device,
        ip: s.ip,
        method: s.method,
        rememberMe: s.rememberMe,
        createdAt: s.createdAt,
        lastActiveAt: s.lastActiveAt,
        expiresAt: s.expiresAt,
      }));
  }

  async deletePlayerSession(rawToken) {
    if (!rawToken) return;
    const tokenHash = this.hashPlayerToken(rawToken);
    this.state.playerSessions = (this.state.playerSessions || []).filter(
      (s) => s.tokenHash !== tokenHash
    );
    await this.saveKey('playerSessions');
  }

  async deletePlayerSessionById(playerId, sessionId) {
    const before = (this.state.playerSessions || []).length;
    this.state.playerSessions = (this.state.playerSessions || []).filter(
      (s) => !(s.playerId === playerId && s.id === sessionId)
    );
    if (this.state.playerSessions.length !== before) {
      await this.saveKey('playerSessions');
    }
  }

  async revokeOtherPlayerSessions(playerId, keepSessionId) {
    this.state.playerSessions = (this.state.playerSessions || []).filter(
      (s) => s.playerId !== playerId || s.id === keepSessionId
    );
    await this.saveKey('playerSessions');
  }

  async revokeAllPlayerSessions(playerId) {
    this.state.playerSessions = (this.state.playerSessions || []).filter(
      (s) => s.playerId !== playerId
    );
    await this.saveKey('playerSessions');
  }

  async recordPlayerLogin(playerId, { method, ip, device }) {
    const pl = this.getPlayer(playerId);
    if (!pl) return;
    const entry = {
      at: Date.now(),
      method: String(method || 'otp'),
      ip: String(ip || 'unknown').slice(0, 64),
      device: String(device || 'Device').slice(0, 80),
    };
    const nextList = [entry, ...(Array.isArray(pl.loginActivity) ? pl.loginActivity : [])].slice(0, 20);
    await this.upsertPlayer(playerId, { loginActivity: nextList, lastIp: entry.ip });
  }

  async addSuperAdminAlert({ playerId, playerName, avatar = '👑', country = 'IN', source = 'online' }) {
    const entry = {
      id: `sa_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      playerId: String(playerId || '').slice(0, 24),
      playerName: String(playerName || 'Player').slice(0, 24),
      avatar: String(avatar || '👑').slice(0, 16),
      country: String(country || 'IN').slice(0, 8),
      source: String(source || 'online').slice(0, 24),
      read: false,
      createdAt: Date.now(),
    };
    this.state.superAdminAlerts = [entry, ...(this.state.superAdminAlerts || [])].slice(0, 100);
    await this.saveKey('superAdminAlerts');
    return entry;
  }

  async markSuperAdminAlertsRead(alertId = null) {
    const list = this.state.superAdminAlerts || [];
    let changed = false;
    for (const item of list) {
      if (!alertId || item.id === alertId) {
        if (!item.read) {
          item.read = true;
          changed = true;
        }
      }
    }
    if (changed) {
      await this.saveKey('superAdminAlerts');
    }
    return list;
  }

  async clearSuperAdminAlerts() {
    this.state.superAdminAlerts = [];
    await this.saveKey('superAdminAlerts');
  }

  async setSuperAdminNotify(patch = {}) {
    const cur = this.state.superAdminNotify || { telegramBotToken: '', telegramChatId: '', enabled: true };
    const next = {
      telegramBotToken:
        patch.clearToken === true
          ? ''
          : typeof patch.telegramBotToken === 'string' && patch.telegramBotToken.trim()
            ? patch.telegramBotToken.trim()
            : cur.telegramBotToken || '',
      telegramChatId:
        typeof patch.telegramChatId === 'string'
          ? patch.telegramChatId.trim()
          : cur.telegramChatId || '',
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : cur.enabled !== false,
    };
    this.state.superAdminNotify = next;
    await this.saveKey('superAdminNotify');
    return next;
  }
}
