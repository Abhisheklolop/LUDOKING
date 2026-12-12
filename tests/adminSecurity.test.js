import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { io as createClient } from 'socket.io-client';

const TEST_PORT = 3209;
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

test('Admin Control Center RBAC, scrypt auth, server economy, live passkey, and login rate limiting', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ludo-admin-test-'));
  const dataFilePath = path.join(tmpDir, 'db.json');

  const proc = spawn(process.execPath, ['server/index.js'], {
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DATABASE_URL: '',
      DATA_FILE_PATH: dataFilePath,
      VIDEO_ROOM_PASSKEY: '2007',
      SUPER_ADMIN_USERNAME: 'owner',
      SUPER_ADMIN_PASSWORD: 'OwnerSecret!99',
      ALLOWED_ORIGINS: `http://localhost:${TEST_PORT}`,
    },
    stdio: 'ignore',
  });

  let sock;

  try {
    await waitForServer(SERVER_URL);

    // 1. Public config never leaks video passkey
    const pubRes = await (await fetch(`${SERVER_URL}/api/public-config`)).json();
    assert.equal(pubRes.ok, true);
    assert.equal(pubRes.config.videoPasskey, undefined);
    assert.equal(pubRes.config.turnDurationSec, 15);

    // 2. Unauthenticated admin access rejected
    const unauth = await fetch(`${SERVER_URL}/api/admin/dashboard`);
    assert.equal(unauth.status, 401);

    // 3. Super Admin login succeeds
    const ownerLogin = await (
      await fetch(`${SERVER_URL}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'owner', password: 'OwnerSecret!99' }),
      })
    ).json();
    assert.equal(ownerLogin.ok, true);
    assert.equal(ownerLogin.admin.role, 'super_admin');
    const ownerToken = ownerLogin.token;

    // 4. Register Player Identity & verify server-validated sync, daily claim, and 12h spin
    const needSync = await (
      await fetch(`${SERVER_URL}/api/player/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: 'p_unregistered', name: 'Royal Player' }),
      })
    ).json();
    assert.equal(needSync.ok, true);
    assert.equal(needSync.needsIdentity, true);

    const regRes = await (
      await fetch(`${SERVER_URL}/api/player/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Alice', avatar: '👑' }),
      })
    ).json();
    assert.equal(regRes.ok, true);
    const aliceId = regRes.player.playerId;
    assert.match(aliceId, /^P\d+$/);

    const syncRes = await (
      await fetch(`${SERVER_URL}/api/player/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: aliceId }),
      })
    ).json();
    assert.equal(syncRes.ok, true);
    assert.equal(syncRes.needsIdentity, false);
    assert.equal(syncRes.player.coins, 2500);

    const claimRes = await (
      await fetch(`${SERVER_URL}/api/player/daily-claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: aliceId }),
      })
    ).json();
    assert.equal(claimRes.ok, true);
    assert.equal(claimRes.player.coins, 2750);

    const spin1 = await (
      await fetch(`${SERVER_URL}/api/player/spin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: aliceId }),
      })
    ).json();
    assert.equal(spin1.ok, true);
    assert.ok(spin1.player.coins > 2750);

    const spin2 = await fetch(`${SERVER_URL}/api/player/spin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: aliceId }),
    });
    assert.equal(spin2.status, 400); // blocked during 12h cooldown

    // 5. Super Admin resets spin timer & adjusts coins
    const resetRes = await (
      await fetch(`${SERVER_URL}/api/admin/players/${aliceId}/reset-spin`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    ).json();
    assert.equal(resetRes.ok, true);
    assert.equal(resetRes.player.lastSpinAt, null);

    const coinsRes = await (
      await fetch(`${SERVER_URL}/api/admin/players/${aliceId}/coins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ delta: 500, reason: 'Tournament prize' }),
      })
    ).json();
    assert.equal(coinsRes.ok, true);
    assert.equal(coinsRes.player.coins, spin1.player.coins + 500);

    // 6. Super Admin updates video passkey live & Socket verifies new passkey
    const passUpd = await (
      await fetch(`${SERVER_URL}/api/admin/video-voice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ newPasskey: '9090' }),
      })
    ).json();
    assert.equal(passUpd.ok, true);

    sock = createClient(SERVER_URL, { transports: ['websocket'] });
    await new Promise((res) => sock.on('connect', res));

    const oldPassCheck = await new Promise((res) =>
      sock.emit('verify_video_passkey', { passkey: '2007' }, res)
    );
    assert.equal(oldPassCheck.ok, false);

    const newPassCheck = await new Promise((res) =>
      sock.emit('verify_video_passkey', { passkey: '9090' }, res)
    );
    assert.equal(newPassCheck.ok, true);

    // Create a room to test Moderator room management
    const roomCreate = await new Promise((res) =>
      sock.emit('create_room', { playerId: aliceId, name: 'Alice' }, res)
    );
    assert.equal(roomCreate.ok, true);
    const roomCode = roomCreate.room.code;

    // 7. Super Admin creates Moderator account
    const modCreate = await (
      await fetch(`${SERVER_URL}/api/admin/security/moderators`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ username: 'mod_raj', password: 'ModPassword!1' }),
      })
    ).json();
    assert.equal(modCreate.ok, true);

    // Moderator logs in
    const modLogin = await (
      await fetch(`${SERVER_URL}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'mod_raj', password: 'ModPassword!1' }),
      })
    ).json();
    assert.equal(modLogin.ok, true);
    assert.equal(modLogin.admin.role, 'moderator');
    const modToken = modLogin.token;

    // 8. Moderator CAN view rooms, mute player, close problematic room
    const modRooms = await (
      await fetch(`${SERVER_URL}/api/admin/rooms`, {
        headers: { Authorization: `Bearer ${modToken}` },
      })
    ).json();
    assert.equal(modRooms.ok, true);
    assert.equal(modRooms.rooms.length, 1);

    const modMute = await (
      await fetch(`${SERVER_URL}/api/admin/players/${aliceId}/mute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modToken}` },
        body: JSON.stringify({ muted: true }),
      })
    ).json();
    assert.equal(modMute.ok, true);

    const modClose = await (
      await fetch(`${SERVER_URL}/api/admin/rooms/${roomCode}/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modToken}` },
        body: JSON.stringify({ reason: 'Abuse reported' }),
      })
    ).json();
    assert.equal(modClose.ok, true);

    // 9. Moderator STRICTLY BLOCKED (403) from passkey, coins, permanent ban, settings, security logs
    const modPassTry = await fetch(`${SERVER_URL}/api/admin/video-voice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modToken}` },
      body: JSON.stringify({ newPasskey: '1234' }),
    });
    assert.equal(modPassTry.status, 403);

    const modCoinsTry = await fetch(`${SERVER_URL}/api/admin/players/p_alice/coins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modToken}` },
      body: JSON.stringify({ delta: 9999 }),
    });
    assert.equal(modCoinsTry.status, 403);

    const modBanTry = await fetch(`${SERVER_URL}/api/admin/players/p_alice/ban`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modToken}` },
      body: JSON.stringify({ banned: true }),
    });
    assert.equal(modBanTry.status, 403);

    const modSecTry = await fetch(`${SERVER_URL}/api/admin/security/logs`, {
      headers: { Authorization: `Bearer ${modToken}` },
    });
    assert.equal(modSecTry.status, 403);

    // 10. Super Admin sees audit logs & login history
    const secLogs = await (
      await fetch(`${SERVER_URL}/api/admin/security/logs`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    ).json();
    assert.equal(secLogs.ok, true);
    assert.ok(secLogs.auditLogs.length >= 5);
    assert.ok(secLogs.loginHistory.length >= 2);

    // 11. Login rate limiting blocks after 5 failed attempts
    let lockedOut = false;
    for (let i = 0; i < 7; i += 1) {
      const failRes = await fetch(`${SERVER_URL}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'owner', password: 'WrongPassword!' }),
      });
      if (failRes.status === 429) {
        lockedOut = true;
        break;
      }
    }
    assert.equal(lockedOut, true);
  } finally {
    sock?.disconnect();
    proc.kill();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
