import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { io as createClient } from 'socket.io-client';

const TEST_PORT = 3229;
const SERVER_URL = `http://localhost:${TEST_PORT}`;

async function waitForServer(url, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return res;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('Server failed to start in time');
}

test('Email 6-digit OTP auth, guest P001 linking, cross-device restore, session revoke, recovery code, and Admin masked view', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ludo-email-auth-test-'));
  const dataFilePath = path.join(tmpDir, 'db.json');

  const proc = spawn(process.execPath, ['server/index.js'], {
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      NODE_ENV: 'test',
      OTP_TEST_MODE: 'true',
      DATABASE_URL: '',
      DATA_FILE_PATH: dataFilePath,
      VIDEO_ROOM_PASSKEY: '2007',
      SUPER_ADMIN_USERNAME: 'owner',
      SUPER_ADMIN_PASSWORD: 'OwnerSecret!99',
      ALLOWED_ORIGINS: `http://localhost:${TEST_PORT}`,
    },
    stdio: 'ignore',
  });

  try {
    await waitForServer(SERVER_URL);

    // 1. Auth providers reports emailOtpEnabled in test mode
    const prov = await (await fetch(`${SERVER_URL}/api/auth/providers`)).json();
    assert.equal(prov.ok, true);
    assert.equal(prov.emailOtpEnabled, true);

    // 2. Quick P001 registration works cleanly (Preserving Option C)
    const regGuest = await (
      await fetch(`${SERVER_URL}/api/player/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'AkashGuest', avatar: '👑' }),
      })
    ).json();
    assert.equal(regGuest.ok, true);
    assert.equal(regGuest.player.playerId, 'P001');
    assert.equal(regGuest.player.emailVerified, false);

    // 3. Link email via 6-digit OTP to P001
    const sendLink = await (
      await fetch(`${SERVER_URL}/api/auth/email/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'Akash@Example.com', purpose: 'link', playerId: 'P001' }),
      })
    ).json();
    assert.equal(sendLink.ok, true);
    assert.ok(sendLink.expiresAt > Date.now());

    // Resend cooldown prevents immediate spam within 45s
    const spamResend = await fetch(`${SERVER_URL}/api/auth/email/send-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'akash@example.com', purpose: 'link', playerId: 'P001' }),
    });
    assert.equal(spamResend.status, 429);

    const lastOtp = (await (await fetch(`${SERVER_URL}/api/auth/test-last-otp`)).json()).lastOtp;
    assert.equal(lastOtp.to, 'akash@example.com');
    assert.match(lastOtp.code, /^\d{6}$/);

    // Verify wrong OTP fails without logging in
    const badVerify = await fetch(`${SERVER_URL}/api/auth/email/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'akash@example.com', code: '000000', purpose: 'link', playerId: 'P001' }),
    });
    assert.equal(badVerify.status, 400);

    // Verify valid OTP links email, issues sessionToken & backupRecoveryCode
    const linkOk = await (
      await fetch(`${SERVER_URL}/api/auth/email/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'akash@example.com', code: lastOtp.code, purpose: 'link', playerId: 'P001' }),
      })
    ).json();
    assert.equal(linkOk.ok, true);
    assert.equal(linkOk.player.playerId, 'P001');
    assert.equal(linkOk.player.emailVerified, true);
    assert.ok(linkOk.sessionToken && linkOk.sessionToken.startsWith('ps_'));
    assert.match(linkOk.backupRecoveryCode, /^LUDO-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    const device1Token = linkOk.sessionToken;
    const backupCode = linkOk.backupRecoveryCode;

    // 4. Protected P001 sync/buy WITHOUT sessionToken requires re-auth
    const unauthSync = await (
      await fetch(`${SERVER_URL}/api/player/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: 'P001' }),
      })
    ).json();
    assert.equal(unauthSync.needsReauth, true);
    assert.equal(unauthSync.player, null);

    const unauthBuy = await fetch(`${SERVER_URL}/api/player/avatars/buy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: 'P001', avatarId: 'av_basic_knight' }),
    });
    assert.equal(unauthBuy.status, 401);

    // Buy avatar WITH valid sessionToken succeeds
    const authBuy = await (
      await fetch(`${SERVER_URL}/api/player/avatars/buy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-player-token': device1Token },
        body: JSON.stringify({ playerId: 'P001', avatarId: 'av_basic_knight' }),
      })
    ).json();
    assert.equal(authBuy.ok, true);
    assert.equal(authBuy.player.coins, 1500);

    // 5. Log in from a brand-new device with Email OTP -> restores exact P001, username, 1500 coins, owned avatar!
    await fetch(`${SERVER_URL}/api/auth/email/send-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'akash@example.com', purpose: 'login' }),
    });
    const loginOtp = (await (await fetch(`${SERVER_URL}/api/auth/test-last-otp`)).json()).lastOtp;
    const restoreRes = await (
      await fetch(`${SERVER_URL}/api/auth/email/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'akash@example.com', code: loginOtp.code, purpose: 'login', rememberMe: true }),
      })
    ).json();
    assert.equal(restoreRes.ok, true);
    assert.equal(restoreRes.isNewAccount, false);
    assert.equal(restoreRes.player.playerId, 'P001');
    assert.equal(restoreRes.player.name, 'AkashGuest');
    assert.equal(restoreRes.player.coins, 1500);
    assert.ok(restoreRes.player.ownedAvatars.includes('av_basic_knight'));
    const device2Token = restoreRes.sessionToken;

    // Sessions list shows 2 devices; Device 2 revokes Device 1
    const sessBefore = await (
      await fetch(`${SERVER_URL}/api/auth/sessions`, { headers: { 'x-player-token': device2Token } })
    ).json();
    assert.equal(sessBefore.sessions.length, 2);

    const revOthers = await (
      await fetch(`${SERVER_URL}/api/auth/sessions/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-player-token': device2Token },
        body: JSON.stringify({ revokeOthers: true }),
      })
    ).json();
    assert.equal(revOthers.sessions.length, 1);

    // 6. Lost email recovery using Backup Code + New Email OTP
    await fetch(`${SERVER_URL}/api/auth/email/send-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'newakash@example.com', purpose: 'recover_new_email' }),
    });
    const recOtp = (await (await fetch(`${SERVER_URL}/api/auth/test-last-otp`)).json()).lastOtp;
    const recOk = await (
      await fetch(`${SERVER_URL}/api/auth/recover-with-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'P001',
          backupCode,
          newEmail: 'newakash@example.com',
          otpCode: recOtp.code,
        }),
      })
    ).json();
    assert.equal(recOk.ok, true);
    assert.equal(recOk.player.playerId, 'P001');
    assert.equal(recOk.player.email, 'newakash@example.com');
    assert.ok(recOk.backupRecoveryCode && recOk.backupRecoveryCode !== backupCode);

    // 7. Admin Panel Account view shows masked email only (no raw email, no recoveryCodeHash, no OTPs)
    const ownerLogin = await (
      await fetch(`${SERVER_URL}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'owner', password: 'OwnerSecret!99' }),
      })
    ).json();
    const accRes = await (
      await fetch(`${SERVER_URL}/api/admin/players/P001/account`, {
        headers: { Authorization: `Bearer ${ownerLogin.token}` },
      })
    ).json();
    assert.equal(accRes.ok, true);
    assert.equal(accRes.player.email, undefined);
    assert.equal(accRes.player.recoveryCodeHash, undefined);
    assert.match(accRes.player.maskedEmail, /^ne\*\*\*+@example\.com$/);
    assert.ok(accRes.loginActivity.length >= 3);

    // 8. Socket.IO impersonation of email-protected P001 without sessionToken is blocked
    const sock = createClient(SERVER_URL, { transports: ['websocket'] });
    try {
      await new Promise((res) => sock.on('connect', res));
      const hijackRoom = await new Promise((res) =>
        sock.emit('create_room', { playerId: 'P001', name: 'Hacker' }, res)
      );
      assert.equal(hijackRoom.ok, false);
      assert.equal(hijackRoom.requiresReauth, true);

      const legitRoom = await new Promise((res) =>
        sock.emit('create_room', { playerId: 'P001', sessionToken: recOk.sessionToken }, res)
      );
      assert.equal(legitRoom.ok, true);
      assert.equal(legitRoom.room.players[0].name, 'AkashGuest');
    } finally {
      sock.disconnect();
    }
  } finally {
    proc.kill();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
