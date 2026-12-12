import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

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
      videoRooms: true,
      voiceChat: true,
      gifts: true,
      chat: true,
    },
    rules: {
      tripleSixForfeit: true,
      autoMoveSingle: true,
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
      players: {},
      transactions: [],
      reports: [],
      loginHistory: [],
      auditLogs: [],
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

    await this.ensureSuperAdmin(superAdminUsername, superAdminPassword);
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
    const tmp = `${this.dataFilePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmp, this.dataFilePath);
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

  async upsertPlayer(playerId, patch = {}) {
    const now = Date.now();
    const prev = this.state.players[playerId];
    if (!prev) {
      this.state.players[playerId] = {
        playerId,
        name: patch.name || 'Royal Player',
        avatar: patch.avatar || '👑',
        country: patch.country || 'IN',
        coins: Number.isFinite(patch.coins) ? patch.coins : 2500,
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
        lastSpinAt: null,
        banned: false,
        banReason: '',
        suspendedUntil: null,
        muted: false,
        lastIp: patch.lastIp || '',
        lastSeenAt: now,
        createdAt: now,
      };
    } else {
      this.state.players[playerId] = {
        ...prev,
        ...patch,
        lastSeenAt: now,
      };
    }
    await this.saveKey('players');
    return this.state.players[playerId];
  }

  async addTransaction({ playerId, amount, reason, actor = 'system' }) {
    const entry = {
      id: `tx_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      playerId,
      amount: Number(amount),
      reason: String(reason || 'adjustment').slice(0, 100),
      actor,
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
}
