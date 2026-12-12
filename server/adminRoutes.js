import crypto from 'node:crypto';
import express from 'express';
import { AVATAR_RARITY_META, STARTER_AVATARS } from '../shared/avatarCatalog.js';
import { hashPassword, verifyPassword } from './db.js';
import {
  generateBackupRecoveryCode,
  generateOtpCode,
  getAuthProviderStatus,
  getLastTestOtpForTests,
  hashOtp,
  maskEmail,
  parseDeviceLabel,
  sendOtpEmail,
  validateEmail,
  verifyGoogleIdToken,
  verifyOtpHash,
} from './emailAuth.js';
import {
  getClientIp,
  sanitizeAvatar,
  sanitizeCountry,
  sanitizeName,
  sanitizePlayerId,
  validateUsername,
} from './security.js';

function decoratePlayerForClient(db, player, { includeSelfEmail = false } = {}) {
  if (!player) return null;
  const { recoveryCodeHash, loginActivity, email, ...safe } = player;
  return {
    ...safe,
    email: includeSelfEmail ? email || null : email ? maskEmail(email) : null,
    maskedEmail: email ? maskEmail(email) : null,
    hasRecoveryCode: Boolean(recoveryCodeHash),
    nextUsernameChangeAt: db.getNextUsernameChangeAt(player),
    serverNow: Date.now(),
  };
}

function decoratePlayerForAdmin(db, player, onlineRoom = null) {
  const { recoveryCodeHash, email, loginActivity, ...safe } = player;
  const isSuspended = Boolean(player.suspendedUntil && player.suspendedUntil > Date.now());
  return {
    ...safe,
    email: undefined,
    maskedEmail: email ? maskEmail(email) : null,
    hasRecoveryCode: Boolean(recoveryCodeHash),
    accountStatus: player.banned ? 'banned' : isSuspended ? 'suspended' : 'active',
    onlineRoom,
    isOnline: Boolean(onlineRoom),
    activeSessionsCount: db.getPlayerSessions(player.playerId).length,
    loginActivityCount: Array.isArray(loginActivity) ? loginActivity.length : 0,
    nextUsernameChangeAt: db.getNextUsernameChangeAt(player),
    renameCount: (db.state.renameHistory || []).filter((h) => h.playerId === player.playerId).length,
  };
}

export function getPublicConfig(config) {
  const providers = getAuthProviderStatus();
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
    authProviders: {
      emailOtpEnabled: providers.emailOtpEnabled,
      googleEnabled: providers.googleEnabled,
      googleClientId: providers.googleClientId,
    },
  };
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

  const extractPlayerToken = (req) => {
    const hdr = String(req.headers['x-player-token'] || '').trim();
    if (hdr) return hdr;
    const bodyTok = String(req.body?.sessionToken || '').trim();
    return bodyTok;
  };

  const resolvePlayerAccess = (req, requestedPlayerId) => {
    const tok = extractPlayerToken(req);
    if (tok) {
      const found = db.getPlayerSession(tok);
      if (found) {
        if (!requestedPlayerId || found.player.playerId === requestedPlayerId) {
          return { ok: true, player: found.player, session: found.session, rawToken: tok };
        }
      }
    }
    if (!requestedPlayerId) return { ok: false, status: 400, error: 'Valid playerId required.' };
    const pl = db.getPlayer(requestedPlayerId);
    if (!pl) return { ok: false, status: 404, error: 'Player not found.' };
    if (pl.emailVerified) {
      return {
        ok: false,
        status: 401,
        needsReauth: true,
        error: 'Session expired. Please sign in again with Email OTP or Google.',
      };
    }
    return { ok: true, player: pl, session: null, rawToken: null };
  };

  const pendingOtps = new Map();
  const verifiedEmailGrants = new Map();

  /* ---------------- PUBLIC CONFIG & SERVER-VALIDATED PLAYER IDENTITY / AUTH / AVATARS ---------------- */
  router.get('/public-config', (_req, res) => {
    res.json({ ok: true, config: getPublicConfig(db.getConfig()) });
  });

  router.get('/auth/providers', (_req, res) => {
    const providers = getAuthProviderStatus();
    res.json({
      ok: true,
      emailOtpEnabled: providers.emailOtpEnabled,
      googleEnabled: providers.googleEnabled,
      googleClientId: providers.googleClientId,
    });
  });

  if (process.env.OTP_TEST_MODE === 'true' && process.env.NODE_ENV !== 'production') {
    router.get('/auth/test-last-otp', (_req, res) => {
      res.json({ ok: true, lastOtp: getLastTestOtpForTests() });
    });
  }

  router.post('/auth/email/send-otp', async (req, res) => {
    const ip = getClientIp(req);
    if (!rateLimiter.allow(`otp_send_ip:${ip}`, 8, 15 * 60 * 1000)) {
      return res.status(429).json({ ok: false, error: 'Too many OTP requests from this IP. Wait a few minutes.' });
    }

    const emailCheck = validateEmail(req.body?.email);
    if (!emailCheck.ok) return res.status(400).json({ ok: false, error: emailCheck.error });
    const email = emailCheck.email;

    if (!rateLimiter.allow(`otp_send_em:${email}`, 4, 5 * 60 * 1000)) {
      return res.status(429).json({ ok: false, error: 'Too many OTP emails sent to this address. Please wait.' });
    }

    const purpose = ['login', 'link', 'change_email', 'recover', 'recover_new_email'].includes(req.body?.purpose)
      ? req.body.purpose
      : 'login';

    const key = `${purpose}:${email}`;
    const existingOtp = pendingOtps.get(key);
    const now = Date.now();
    if (existingOtp && now < existingOtp.resendAvailableAt) {
      const waitSec = Math.ceil((existingOtp.resendAvailableAt - now) / 1000);
      return res.status(429).json({
        ok: false,
        error: `Please wait ${waitSec}s before requesting another OTP.`,
        resendAvailableAt: existingOtp.resendAvailableAt,
        serverNow: now,
      });
    }

    if (purpose === 'link' || purpose === 'change_email' || purpose === 'recover_new_email') {
      const targetPlayerId = sanitizePlayerId(req.body?.playerId, '');
      const owner = db.findPlayerByEmail(email);
      if (owner && owner.playerId !== targetPlayerId) {
        return res.status(409).json({ ok: false, error: 'This email is already linked to another Ludo King Royale account.' });
      }
    }

    const code = generateOtpCode();
    const salt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashOtp(email, code, salt);

    try {
      const purposeLabel =
        purpose === 'link'
          ? 'Link Your Ludo Account'
          : purpose === 'change_email'
            ? 'Change Account Email'
            : purpose === 'recover_new_email'
              ? 'Account Email Recovery'
              : 'Ludo King Royale Sign In';
      const sent = await sendOtpEmail({ to: email, code, purpose: purposeLabel });
      if (!sent.ok) {
        return res.status(503).json({ ok: false, error: sent.error, notConfigured: Boolean(sent.notConfigured) });
      }
    } catch (err) {
      return res.status(502).json({ ok: false, error: `Could not send OTP email: ${err.message}` });
    }

    const expiresAt = now + 5 * 60 * 1000;
    const resendAvailableAt = now + 45 * 1000;
    pendingOtps.set(key, {
      otpHash,
      salt,
      expiresAt,
      resendAvailableAt,
      attempts: 0,
      email,
      purpose,
    });

    res.json({
      ok: true,
      expiresAt,
      resendAvailableAt,
      serverNow: now,
    });
  });

  router.post('/auth/email/verify-otp', async (req, res) => {
    const ip = getClientIp(req);
    if (!rateLimiter.allow(`otp_ver_ip:${ip}`, 20, 15 * 60 * 1000)) {
      return res.status(429).json({ ok: false, error: 'Too many verification attempts. Wait 15 minutes.' });
    }

    const emailCheck = validateEmail(req.body?.email);
    if (!emailCheck.ok) return res.status(400).json({ ok: false, error: emailCheck.error });
    const email = emailCheck.email;
    const code = String(req.body?.code || '').trim();
    const purpose = ['login', 'link', 'change_email', 'recover'].includes(req.body?.purpose)
      ? req.body.purpose
      : 'login';
    const rememberMe = req.body?.rememberMe !== false;

    const key = `${purpose}:${email}`;
    const challenge = pendingOtps.get(key);
    const now = Date.now();
    if (!challenge) {
      return res.status(400).json({ ok: false, error: 'No active OTP found. Please request a new code.' });
    }
    if (now > challenge.expiresAt) {
      pendingOtps.delete(key);
      return res.status(400).json({ ok: false, error: 'OTP has expired. Request a new 6-digit code.' });
    }

    if (!verifyOtpHash(email, code, challenge.salt, challenge.otpHash)) {
      challenge.attempts += 1;
      if (challenge.attempts >= 5) {
        pendingOtps.delete(key);
        return res.status(429).json({ ok: false, error: 'Too many wrong attempts. Request a new OTP code.' });
      }
      return res.status(400).json({
        ok: false,
        error: `Invalid OTP code (${5 - challenge.attempts} attempts left).`,
      });
    }

    pendingOtps.delete(key);
    const device = parseDeviceLabel(req.headers['user-agent']);

    if (purpose === 'link') {
      const playerId = sanitizePlayerId(req.body?.playerId, '');
      const player = playerId ? db.getPlayer(playerId) : null;
      if (!player || !player.identitySet) {
        return res.status(404).json({ ok: false, error: 'Create your Player Identity first.' });
      }
      const owner = db.findPlayerByEmail(email);
      if (owner && owner.playerId !== playerId) {
        return res.status(409).json({ ok: false, error: 'This email is already linked to another account.' });
      }
      const backupCode = generateBackupRecoveryCode();
      const updated = await db.upsertPlayer(playerId, {
        email,
        emailVerified: true,
        authMethod: 'email_otp',
        recoveryCodeHash: hashPassword(backupCode),
        lastIp: ip,
      });
      await db.recordPlayerLogin(playerId, { method: 'email_link', ip, device });
      const { rawToken, session } = await db.createPlayerSession({
        playerId,
        device,
        ip,
        method: 'email_otp',
        rememberMe,
      });
      return res.json({
        ok: true,
        isNewAccount: false,
        player: decoratePlayerForClient(db, updated, { includeSelfEmail: true }),
        sessionToken: rawToken,
        sessionId: session.id,
        backupRecoveryCode: backupCode,
        avatars: (db.state.avatars || []).filter((a) => a.enabled),
        config: getPublicConfig(db.getConfig()),
      });
    }

    if (purpose === 'change_email') {
      const rawTok = extractPlayerToken(req);
      const sessFound = db.getPlayerSession(rawTok);
      if (!sessFound) {
        return res.status(401).json({ ok: false, error: 'Sign in first before changing your email.' });
      }
      const owner = db.findPlayerByEmail(email);
      if (owner && owner.playerId !== sessFound.player.playerId) {
        return res.status(409).json({ ok: false, error: 'That email belongs to another account.' });
      }
      const updated = await db.upsertPlayer(sessFound.player.playerId, {
        email,
        emailVerified: true,
        authMethod: 'email_otp',
        lastIp: ip,
      });
      await db.recordPlayerLogin(sessFound.player.playerId, { method: 'email_change', ip, device });
      return res.json({
        ok: true,
        player: decoratePlayerForClient(db, updated, { includeSelfEmail: true }),
      });
    }

    // login or recover
    const existing = db.findPlayerByEmail(email);
    if (existing) {
      if (existing.banned) {
        return res.status(403).json({ ok: false, error: existing.banReason || 'Account banned.' });
      }
      if (existing.suspendedUntil && existing.suspendedUntil > now) {
        return res.status(403).json({ ok: false, error: 'Account temporarily suspended.' });
      }
      await db.recordPlayerLogin(existing.playerId, { method: purpose === 'recover' ? 'email_recover' : 'email_otp', ip, device });
      const { rawToken, session } = await db.createPlayerSession({
        playerId: existing.playerId,
        device,
        ip,
        method: 'email_otp',
        rememberMe,
      });
      const refreshed = db.getPlayer(existing.playerId);
      const renameHistory = (db.state.renameHistory || []).filter((h) => h.playerId === existing.playerId);
      return res.json({
        ok: true,
        isNewAccount: false,
        player: decoratePlayerForClient(db, refreshed, { includeSelfEmail: true }),
        sessionToken: rawToken,
        sessionId: session.id,
        renameHistory,
        avatars: (db.state.avatars || []).filter((a) => a.enabled),
        config: getPublicConfig(db.getConfig()),
      });
    }

    if (purpose === 'recover') {
      return res.status(404).json({ ok: false, error: 'No account is registered with that email address.' });
    }

    // Brand new email verified -> issue 15-min grant to finish registration username step
    const grantToken = `veg_${crypto.randomBytes(24).toString('hex')}`;
    verifiedEmailGrants.set(grantToken, {
      email,
      googleSub: null,
      authMethod: 'email_otp',
      rememberMe,
      expiresAt: now + 15 * 60 * 1000,
    });
    res.json({
      ok: true,
      isNewAccount: true,
      email,
      verifiedEmailToken: grantToken,
    });
  });

  router.post('/auth/google', async (req, res) => {
    const ip = getClientIp(req);
    if (!rateLimiter.allow(`google_auth:${ip}`, 15, 15 * 60 * 1000)) {
      return res.status(429).json({ ok: false, error: 'Too many sign-in attempts. Wait a moment.' });
    }
    const providers = getAuthProviderStatus();
    if (!providers.googleEnabled) {
      return res.status(503).json({ ok: false, error: 'Google Sign-In is not configured on this server yet.' });
    }

    const g = await verifyGoogleIdToken(req.body?.credential, providers.googleClientId);
    if (!g.ok) return res.status(401).json({ ok: false, error: g.error });

    const rememberMe = req.body?.rememberMe !== false;
    const device = parseDeviceLabel(req.headers['user-agent']);
    const now = Date.now();
    const linkPlayerId = sanitizePlayerId(req.body?.linkPlayerId, '');

    let existing = db.findPlayerByGoogleSub(g.sub) || db.findPlayerByEmail(g.email);
    if (linkPlayerId && !existing) {
      const guest = db.getPlayer(linkPlayerId);
      if (guest && guest.identitySet) {
        const backupCode = guest.recoveryCodeHash ? null : generateBackupRecoveryCode();
        const updated = await db.upsertPlayer(guest.playerId, {
          email: g.email,
          emailVerified: true,
          googleSub: g.sub,
          authMethod: 'google',
          ...(backupCode ? { recoveryCodeHash: hashPassword(backupCode) } : {}),
          lastIp: ip,
        });
        await db.recordPlayerLogin(updated.playerId, { method: 'google_link', ip, device });
        const { rawToken, session } = await db.createPlayerSession({
          playerId: updated.playerId,
          device,
          ip,
          method: 'google',
          rememberMe,
        });
        return res.json({
          ok: true,
          isNewAccount: false,
          player: decoratePlayerForClient(db, updated, { includeSelfEmail: true }),
          sessionToken: rawToken,
          sessionId: session.id,
          ...(backupCode ? { backupRecoveryCode: backupCode } : {}),
          avatars: (db.state.avatars || []).filter((a) => a.enabled),
          config: getPublicConfig(db.getConfig()),
        });
      }
    }

    if (existing) {
      if (existing.banned) {
        return res.status(403).json({ ok: false, error: existing.banReason || 'Account banned.' });
      }
      if (existing.suspendedUntil && existing.suspendedUntil > now) {
        return res.status(403).json({ ok: false, error: 'Account temporarily suspended.' });
      }
      if (!existing.googleSub) {
        await db.upsertPlayer(existing.playerId, { googleSub: g.sub, emailVerified: true });
      }
      await db.recordPlayerLogin(existing.playerId, { method: 'google', ip, device });
      const { rawToken, session } = await db.createPlayerSession({
        playerId: existing.playerId,
        device,
        ip,
        method: 'google',
        rememberMe,
      });
      const refreshed = db.getPlayer(existing.playerId);
      const renameHistory = (db.state.renameHistory || []).filter((h) => h.playerId === existing.playerId);
      return res.json({
        ok: true,
        isNewAccount: false,
        player: decoratePlayerForClient(db, refreshed, { includeSelfEmail: true }),
        sessionToken: rawToken,
        sessionId: session.id,
        renameHistory,
        avatars: (db.state.avatars || []).filter((a) => a.enabled),
        config: getPublicConfig(db.getConfig()),
      });
    }

    const grantToken = `veg_${crypto.randomBytes(24).toString('hex')}`;
    verifiedEmailGrants.set(grantToken, {
      email: g.email,
      googleSub: g.sub,
      authMethod: 'google',
      rememberMe,
      expiresAt: now + 15 * 60 * 1000,
    });
    res.json({
      ok: true,
      isNewAccount: true,
      email: g.email,
      suggestedName: g.name,
      verifiedEmailToken: grantToken,
    });
  });

  router.post('/auth/recover-with-code', async (req, res) => {
    const ip = getClientIp(req);
    if (!rateLimiter.allow(`recover_code:${ip}`, 6, 15 * 60 * 1000)) {
      return res.status(429).json({ ok: false, error: 'Too many recovery attempts. Wait 15 minutes.' });
    }
    const identifier = String(req.body?.identifier || '').trim();
    const backupCode = String(req.body?.backupCode || '').trim().toUpperCase();
    const emailCheck = validateEmail(req.body?.newEmail);
    const otpCode = String(req.body?.otpCode || '').trim();
    if (!identifier || !backupCode || !emailCheck.ok || !otpCode) {
      return res.status(400).json({ ok: false, error: 'Account ID/Old Email, Backup Code, New Email, and OTP are required.' });
    }

    const newEmail = emailCheck.email;
    const challengeKey = `recover_new_email:${newEmail}`;
    const challenge = pendingOtps.get(challengeKey);
    const now = Date.now();
    if (!challenge || now > challenge.expiresAt || !verifyOtpHash(newEmail, otpCode, challenge.salt, challenge.otpHash)) {
      return res.status(400).json({ ok: false, error: 'Invalid or expired OTP for the new email address.' });
    }

    const target = /^P\d+$/i.test(identifier)
      ? db.getPlayer(identifier.toUpperCase())
      : db.findPlayerByEmail(identifier);

    if (!target || !target.recoveryCodeHash || !verifyPassword(backupCode, target.recoveryCodeHash)) {
      return res.status(401).json({ ok: false, error: 'Invalid Account ID/Email or Backup Recovery Code.' });
    }

    const conflict = db.findPlayerByEmail(newEmail);
    if (conflict && conflict.playerId !== target.playerId) {
      return res.status(409).json({ ok: false, error: 'New email is already registered to another account.' });
    }

    pendingOtps.delete(challengeKey);
    const nextBackup = generateBackupRecoveryCode();
    await db.revokeAllPlayerSessions(target.playerId);
    const updated = await db.upsertPlayer(target.playerId, {
      email: newEmail,
      emailVerified: true,
      authMethod: 'email_otp',
      recoveryCodeHash: hashPassword(nextBackup),
      lastIp: ip,
    });
    const device = parseDeviceLabel(req.headers['user-agent']);
    await db.recordPlayerLogin(target.playerId, { method: 'backup_code_recover', ip, device });
    const { rawToken, session } = await db.createPlayerSession({
      playerId: target.playerId,
      device,
      ip,
      method: 'recovery',
      rememberMe: true,
    });

    res.json({
      ok: true,
      player: decoratePlayerForClient(db, updated, { includeSelfEmail: true }),
      sessionToken: rawToken,
      sessionId: session.id,
      backupRecoveryCode: nextBackup,
      avatars: (db.state.avatars || []).filter((a) => a.enabled),
      config: getPublicConfig(db.getConfig()),
    });
  });

  router.get('/auth/sessions', (req, res) => {
    const rawTok = extractPlayerToken(req);
    const found = db.getPlayerSession(rawTok);
    if (!found) {
      return res.status(401).json({ ok: false, error: 'Sign in with Email OTP or Google to manage sessions.' });
    }
    const pid = found.player.playerId;
    const maskIp = (ipStr) => {
      const s = String(ipStr || '');
      if (!s || s === 'unknown') return 'hidden';
      const parts = s.split('.');
      return parts.length === 4 ? `${parts[0]}.${parts[1]}.*.*` : `${s.slice(0, 8)}***`;
    };
    res.json({
      ok: true,
      currentSessionId: found.session.id,
      sessions: db.getPlayerSessions(pid).map((s) => ({ ...s, ip: maskIp(s.ip) })),
      loginActivity: (found.player.loginActivity || []).map((a) => ({ ...a, ip: maskIp(a.ip) })),
      renameHistory: (db.state.renameHistory || []).filter((h) => h.playerId === pid),
    });
  });

  router.post('/auth/logout', async (req, res) => {
    const rawTok = extractPlayerToken(req);
    if (rawTok) await db.deletePlayerSession(rawTok);
    res.json({ ok: true });
  });

  router.post('/auth/sessions/revoke', async (req, res) => {
    const rawTok = extractPlayerToken(req);
    const found = db.getPlayerSession(rawTok);
    if (!found) return res.status(401).json({ ok: false, error: 'Unauthorized session.' });
    if (req.body?.revokeOthers) {
      await db.revokeOtherPlayerSessions(found.player.playerId, found.session.id);
    } else if (req.body?.sessionId) {
      await db.deletePlayerSessionById(found.player.playerId, String(req.body.sessionId));
    }
    res.json({
      ok: true,
      sessions: db.getPlayerSessions(found.player.playerId),
    });
  });

  router.post('/auth/regenerate-recovery-code', async (req, res) => {
    const rawTok = extractPlayerToken(req);
    const found = db.getPlayerSession(rawTok);
    if (!found) return res.status(401).json({ ok: false, error: 'Sign in first.' });
    const nextBackup = generateBackupRecoveryCode();
    await db.upsertPlayer(found.player.playerId, { recoveryCodeHash: hashPassword(nextBackup) });
    res.json({ ok: true, backupRecoveryCode: nextBackup });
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
    const verifiedToken = String(req.body?.verifiedEmailToken || '').trim();
    const emailGrant = verifiedToken ? verifiedEmailGrants.get(verifiedToken) : null;
    if (verifiedToken && (!emailGrant || emailGrant.expiresAt < now)) {
      return res.status(400).json({ ok: false, error: 'Email verification expired. Please verify your email again.' });
    }
    if (emailGrant) {
      const emailOwner = db.findPlayerByEmail(emailGrant.email);
      if (emailOwner) {
        return res.status(409).json({ ok: false, error: 'That email already belongs to an existing account.' });
      }
    }

    const newPlayerId = existing && /^P\d+$/.test(existing.playerId)
      ? existing.playerId
      : await db.allocatePlayerId();

    const backupCode = emailGrant ? generateBackupRecoveryCode() : null;

    const migrated = await db.upsertPlayer(newPlayerId, {
      name: val.name,
      identitySet: true,
      identityRegisteredAt: now,
      lastUsernameChangeAt: null,
      avatar: chosenStarter,
      equippedAvatarId: null,
      ownedAvatars: Array.isArray(existing?.ownedAvatars) ? existing.ownedAvatars : [],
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
      email: emailGrant ? emailGrant.email : existing?.email ?? null,
      emailVerified: Boolean(emailGrant || existing?.emailVerified),
      googleSub: emailGrant ? emailGrant.googleSub : existing?.googleSub ?? null,
      authMethod: emailGrant ? emailGrant.authMethod : existing?.authMethod || 'guest',
      recoveryCodeHash: backupCode ? hashPassword(backupCode) : existing?.recoveryCodeHash ?? null,
      lastIp: ip,
      createdAt: existing?.createdAt || now,
    });

    if (existing && existing.playerId !== newPlayerId) {
      await db.deletePlayer(existing.playerId);
    }

    let sessionData = null;
    if (emailGrant) {
      verifiedEmailGrants.delete(verifiedToken);
      const device = parseDeviceLabel(req.headers['user-agent']);
      await db.recordPlayerLogin(migrated.playerId, { method: emailGrant.authMethod, ip, device });
      sessionData = await db.createPlayerSession({
        playerId: migrated.playerId,
        device,
        ip,
        method: emailGrant.authMethod,
        rememberMe: emailGrant.rememberMe,
      });
    }

    res.json({
      ok: true,
      player: decoratePlayerForClient(db, db.getPlayer(migrated.playerId), { includeSelfEmail: Boolean(emailGrant) }),
      ...(sessionData ? { sessionToken: sessionData.rawToken, sessionId: sessionData.session.id } : {}),
      ...(backupCode ? { backupRecoveryCode: backupCode } : {}),
      config: getPublicConfig(db.getConfig()),
      avatars: (db.state.avatars || []).filter((a) => a.enabled),
      serverNow: now,
    });
  });

  router.post('/player/sync', async (req, res) => {
    const rawTok = extractPlayerToken(req);
    const tokSession = rawTok ? db.getPlayerSession(rawTok) : null;
    const playerId = tokSession?.player?.playerId || sanitizePlayerId(req.body?.playerId, '');
    const avatars = (db.state.avatars || []).filter((a) => a.enabled);
    if (!playerId) {
      return res.json({
        ok: true,
        needsIdentity: true,
        player: null,
        config: getPublicConfig(db.getConfig()),
        avatars,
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
        serverNow: Date.now(),
      });
    }

    // If account is protected by Email/Google auth, require a valid session token
    if (existing.emailVerified && !tokSession) {
      return res.json({
        ok: true,
        needsIdentity: true,
        needsReauth: true,
        player: null,
        config: getPublicConfig(db.getConfig()),
        avatars,
        serverNow: Date.now(),
      });
    }

    if (tokSession) {
      tokSession.session.lastActiveAt = Date.now();
    }

    // Never trust client-sent name, coins, or ownedAvatars on sync; keep server authoritative
    const player = await db.upsertPlayer(playerId, {
      country: sanitizeCountry(req.body?.country || existing.country),
      lastIp: getClientIp(req),
    });
    res.json({
      ok: true,
      needsIdentity: false,
      player: decoratePlayerForClient(db, player, { includeSelfEmail: Boolean(tokSession) }),
      renameHistory: (db.state.renameHistory || []).filter((h) => h.playerId === playerId),
      config: getPublicConfig(db.getConfig()),
      avatars,
      serverNow: Date.now(),
    });
  });

  router.post('/player/change-username', async (req, res) => {
    const ip = getClientIp(req);
    const requestedId = sanitizePlayerId(req.body?.playerId, '');
    const access = resolvePlayerAccess(req, requestedId);
    if (!access.ok) {
      return res.status(access.status).json({ ok: false, error: access.error, needsReauth: access.needsReauth });
    }
    const player = access.player;
    const playerId = player.playerId;
    if (!rateLimiter.allow(`rename_ip:${ip}`, 10, 60000) || !rateLimiter.allow(`rename_pid:${playerId}`, 6, 3600000)) {
      return res.status(429).json({ ok: false, error: 'Too many username change attempts. Please wait.' });
    }
    if (!player.identitySet) {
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
    const requestedId = sanitizePlayerId(req.body?.playerId, '');
    const avatarId = String(req.body?.avatarId || '').trim();
    if (!requestedId || !avatarId) {
      return res.status(400).json({ ok: false, error: 'playerId and avatarId required.' });
    }

    const access = resolvePlayerAccess(req, requestedId);
    if (!access.ok) {
      return res.status(access.status).json({ ok: false, error: access.error, needsReauth: access.needsReauth });
    }
    const player = access.player;
    const playerId = player.playerId;
    if (!player.identitySet) {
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
    const requestedId = sanitizePlayerId(req.body?.playerId, '');
    const access = resolvePlayerAccess(req, requestedId);
    if (!access.ok) {
      return res.status(access.status).json({ ok: false, error: access.error, needsReauth: access.needsReauth });
    }
    const player = access.player;
    const playerId = player.playerId;
    if (!player.identitySet) {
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

  router.post('/player/daily-claim', async (req, res) => {
    const requestedId = sanitizePlayerId(req.body?.playerId, '');
    const access = resolvePlayerAccess(req, requestedId);
    if (!access.ok) {
      return res.status(access.status).json({ ok: false, error: access.error, needsReauth: access.needsReauth });
    }
    const playerId = access.player.playerId;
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
    res.json({ ok: true, reward: amt, player: decoratePlayerForClient(db, updated) });
  });

  router.post('/player/spin', async (req, res) => {
    const requestedId = sanitizePlayerId(req.body?.playerId, '');
    const access = resolvePlayerAccess(req, requestedId);
    if (!access.ok) {
      return res.status(access.status).json({ ok: false, error: access.error, needsReauth: access.needsReauth });
    }
    const playerId = access.player.playerId;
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
    res.json({ ok: true, prizeIndex, reward, player: decoratePlayerForClient(db, updated) });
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

    let list = db.getAllPlayers().map((p) => {
      const onlineRoom = onlineSeatMap.get(p.playerId) || null;
      return decoratePlayerForAdmin(db, p, onlineRoom);
    });

    if (q) {
      list = list.filter(
        (p) =>
          p.playerId.toLowerCase().includes(q) ||
          String(p.name || '').toLowerCase().includes(q) ||
          String(p.maskedEmail || '').toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => Number(b.isOnline) - Number(a.isOnline) || (b.lastSeenAt || 0) - (a.lastSeenAt || 0));
    res.json({ ok: true, players: list.slice(0, 200), serverNow: Date.now() });
  });

  router.get('/admin/players/:playerId/account', requireAdminAuth, (req, res) => {
    const playerId = sanitizePlayerId(req.params.playerId, '');
    const player = db.getPlayer(playerId);
    if (!player) return res.status(404).json({ ok: false, error: 'Player not found.' });
    res.json({
      ok: true,
      player: decoratePlayerForAdmin(db, player),
      sessions: db.getPlayerSessions(playerId),
      loginActivity: Array.isArray(player.loginActivity) ? player.loginActivity : [],
      renameHistory: (db.state.renameHistory || []).filter((h) => h.playerId === playerId),
    });
  });

  router.post('/admin/players/:playerId/revoke-sessions', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const playerId = sanitizePlayerId(req.params.playerId, '');
    const player = db.getPlayer(playerId);
    if (!player) return res.status(404).json({ ok: false, error: 'Player not found.' });
    await db.revokeAllPlayerSessions(playerId);
    await audit(req, 'REVOKE_PLAYER_SESSIONS', playerId, 'Cleared all active sessions');
    res.json({ ok: true });
  });

  router.post('/admin/players/:playerId/assist-recovery', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const playerId = sanitizePlayerId(req.params.playerId, '');
    const player = db.getPlayer(playerId);
    if (!player) return res.status(404).json({ ok: false, error: 'Player not found.' });

    const newEmailRaw = req.body?.newEmail ? String(req.body.newEmail).trim() : '';
    const generateCode = Boolean(req.body?.generateBackupCode);
    const patch = {};
    let newRecoveryCode = null;

    if (newEmailRaw) {
      const check = validateEmail(newEmailRaw);
      if (!check.ok) return res.status(400).json({ ok: false, error: check.error });
      const owner = db.findPlayerByEmail(check.email);
      if (owner && owner.playerId !== playerId) {
        return res.status(409).json({ ok: false, error: 'That email belongs to another player.' });
      }
      patch.email = check.email;
      patch.emailVerified = true;
      patch.authMethod = 'email_otp';
    }

    if (generateCode || !player.recoveryCodeHash) {
      newRecoveryCode = generateBackupRecoveryCode();
      patch.recoveryCodeHash = hashPassword(newRecoveryCode);
    }

    await db.revokeAllPlayerSessions(playerId);
    const updated = await db.upsertPlayer(playerId, patch);
    await audit(
      req,
      'ASSIST_ACCOUNT_RECOVERY',
      playerId,
      `${newEmailRaw ? 'Updated email ' : ''}${newRecoveryCode ? 'Generated new backup recovery code' : ''}`
    );

    res.json({
      ok: true,
      player: decoratePlayerForAdmin(db, updated),
      ...(newRecoveryCode ? { backupRecoveryCode: newRecoveryCode } : {}),
    });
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
        renamePlayers: Boolean(req.body?.permissions?.renamePlayers),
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
        renamePlayers: Boolean(req.body.permissions.renamePlayers),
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

  /* ---------------- SUPER ADMIN ONLY: AVATAR STORE MANAGEMENT ---------------- */
  router.get('/admin/avatars', requireAdminAuth, requireSuperAdmin, (_req, res) => {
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

  router.post('/admin/avatars', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 32);
    const category = ['basic', 'rare', 'epic', 'legendary'].includes(req.body?.category)
      ? req.body.category
      : 'basic';
    const rawPrice = Math.trunc(Number(req.body?.price || 0));
    const price = Math.max(1000, Math.min(10000, rawPrice));
    const image = sanitizeAvatar(req.body?.image, '🎭');
    const enabled = req.body?.enabled !== false;

    if (!name || name.length < 2) {
      return res.status(400).json({ ok: false, error: 'Avatar name (2–32 chars) is required.' });
    }
    if (!Number.isFinite(rawPrice) || rawPrice < 1000 || rawPrice > 10000) {
      return res.status(400).json({ ok: false, error: 'Avatar price must be between 1,000 and 10,000 coins.' });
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

  router.patch('/admin/avatars/:id', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const avatar = (db.state.avatars || []).find((a) => a.id === req.params.id);
    if (!avatar) return res.status(404).json({ ok: false, error: 'Avatar not found.' });

    if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
      avatar.name = req.body.name.trim().slice(0, 32);
    }
    if (['basic', 'rare', 'epic', 'legendary'].includes(req.body?.category)) {
      avatar.category = req.body.category;
    }
    if (req.body?.price !== undefined) {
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

  router.post('/admin/security/force-logout', requireAdminAuth, requireSuperAdmin, async (req, res) => {
    const keepCurrent = req.body?.keepCurrent !== false;
    await db.revokeAllSessions(keepCurrent ? req.adminSession.token : null);
    await audit(req, 'FORCE_LOGOUT_ALL', keepCurrent ? 'all_other_sessions' : 'all_sessions');
    res.json({ ok: true });
  });

  return router;
}
