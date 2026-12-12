import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { io as createClient } from 'socket.io-client';

const TEST_PORT = 3219;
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

test('Player Identity, 7-day username cooldown, live Admin force-rename, and Coin Avatar Store', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ludo-identity-test-'));
  const dataFilePath = path.join(tmpDir, 'db.json');

  // Seed one legacy >7-day player so we can verify both cooldown block and post-7-day allow
  const eightDaysAgo = Date.now() - 8 * 24 * 60 * 60 * 1000;
  fs.writeFileSync(
    dataFilePath,
    JSON.stringify({
      players: {
        P001: {
          playerId: 'P001',
          name: 'VeteranKing',
          identitySet: true,
          identityRegisteredAt: eightDaysAgo,
          lastUsernameChangeAt: null,
          avatar: '👑',
          equippedAvatarId: null,
          ownedAvatars: [],
          country: 'IN',
          coins: 5000,
          wins: 0,
          matchesPlayed: 0,
          createdAt: eightDaysAgo,
          lastSeenAt: eightDaysAgo,
        },
      },
      meta: { nextPlayerSeq: 2 },
    }),
    'utf8'
  );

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

  let sock1;
  let sock2;

  try {
    await waitForServer(SERVER_URL);

    // 1. Register two distinct players & enforce unique non-reserved usernames
    const badReg = await fetch(`${SERVER_URL}/api/player/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Royal Player', avatar: '👑' }),
    });
    assert.equal(badReg.status, 400);

    const regA = await (
      await fetch(`${SERVER_URL}/api/player/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Abhishek', avatar: '😎' }),
      })
    ).json();
    assert.equal(regA.ok, true);
    assert.equal(regA.player.playerId, 'P002');
    assert.equal(regA.player.name, 'Abhishek');

    // Duplicate username blocked case-insensitively
    const dupReg = await fetch(`${SERVER_URL}/api/player/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'abhishek', avatar: '🦊' }),
    });
    assert.equal(dupReg.status, 409);

    const regB = await (
      await fetch(`${SERVER_URL}/api/player/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Rahul', avatar: '🦁' }),
      })
    ).json();
    assert.equal(regB.ok, true);
    assert.equal(regB.player.playerId, 'P003');

    // 2. First-time registration did NOT log a rename, and 7-day cooldown blocks immediate change
    const earlyChange = await fetch(`${SERVER_URL}/api/player/change-username`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: 'P002', newUsername: 'AbhishekPro' }),
    });
    assert.equal(earlyChange.status, 400);

    // Veteran P001 (>7 days) CAN change username once, then immediately enters a new 7-day cooldown
    const vetChange = await (
      await fetch(`${SERVER_URL}/api/player/change-username`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: 'P001', newUsername: 'AmanChamp' }),
      })
    ).json();
    assert.equal(vetChange.ok, true);
    assert.equal(vetChange.player.name, 'AmanChamp');

    const vetSecondChange = await fetch(`${SERVER_URL}/api/player/change-username`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: 'P001', newUsername: 'AmanTwo' }),
    });
    assert.equal(vetSecondChange.status, 400);

    // 3. Socket rooms preserve unique names (even if client tampers payload.name) and sync admin renames live
    sock1 = createClient(SERVER_URL, { transports: ['websocket'] });
    sock2 = createClient(SERVER_URL, { transports: ['websocket'] });
    await Promise.all([
      new Promise((res) => sock1.on('connect', res)),
      new Promise((res) => sock2.on('connect', res)),
    ]);

    const createRes = await new Promise((res) =>
      sock1.emit('create_room', { playerId: 'P002', name: 'SpoofedName', maxPlayers: 2 }, res)
    );
    assert.equal(createRes.ok, true);
    assert.equal(createRes.room.players[0].name, 'Abhishek'); // server authoritative!
    const roomCode = createRes.room.code;

    const joinRes = await new Promise((res) =>
      sock2.emit('join_room', { code: roomCode, playerId: 'P003', name: 'OtherSpoof' }, res)
    );
    assert.equal(joinRes.ok, true);
    assert.equal(joinRes.room.players[1].name, 'Rahul');

    // Login Super Admin & force rename P002 while in active room
    const ownerLogin = await (
      await fetch(`${SERVER_URL}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'owner', password: 'OwnerSecret!99' }),
      })
    ).json();
    const ownerToken = ownerLogin.token;

    const liveRoomPromise = new Promise((res) => {
      sock2.on('room_state', (st) => {
        if (st.players.some((p) => p.playerId === 'P002' && p.name === 'KingAbhishek')) res(st);
      });
    });
    const identitySyncPromise = new Promise((res) => {
      sock1.on('player_identity_sync', (evt) => {
        if (evt?.player?.name === 'KingAbhishek') res(evt);
      });
    });

    const forceRename = await (
      await fetch(`${SERVER_URL}/api/admin/players/P002/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ newUsername: 'KingAbhishek' }),
      })
    ).json();
    assert.equal(forceRename.ok, true);
    assert.equal(forceRename.player.playerId, 'P002');

    const [updatedRoom, syncedPlayer] = await Promise.all([liveRoomPromise, identitySyncPromise]);
    assert.equal(updatedRoom.players[0].name, 'KingAbhishek');
    assert.equal(syncedPlayer.reason, 'admin_rename');

    // Rename history recorded
    const histRes = await (
      await fetch(`${SERVER_URL}/api/admin/players/P002/history`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    ).json();
    assert.equal(histRes.ok, true);
    assert.equal(histRes.history.length, 1);
    assert.equal(histRes.history[0].oldName, 'Abhishek');
    assert.equal(histRes.history[0].newName, 'KingAbhishek');
    assert.equal(histRes.history[0].changeType, 'admin');

    // Moderator without renamePlayers cannot force-rename, CAN report username
    await fetch(`${SERVER_URL}/api/admin/security/moderators`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ username: 'mod_team', password: 'ModPassword!1' }),
    });
    const modLogin = await (
      await fetch(`${SERVER_URL}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'mod_team', password: 'ModPassword!1' }),
      })
    ).json();
    const modToken = modLogin.token;

    const modRenameBlocked = await fetch(`${SERVER_URL}/api/admin/players/P002/rename`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modToken}` },
      body: JSON.stringify({ newUsername: 'ModChanged' }),
    });
    assert.equal(modRenameBlocked.status, 403);

    const modReport = await (
      await fetch(`${SERVER_URL}/api/admin/players/P002/report-username`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modToken}` },
        body: JSON.stringify({ reason: 'Check username policy' }),
      })
    ).json();
    assert.equal(modReport.ok, true);

    // 4. Premium Avatar Store: catalog, server balance check, duplicate prevention, equip, admin management
    const avCatalog = await (await fetch(`${SERVER_URL}/api/avatars`)).json();
    assert.equal(avCatalog.ok, true);
    assert.ok(avCatalog.avatars.length >= 12);

    // P002 starts with 2500 coins: cannot afford 3000-coin Rare avatar, CAN afford 1500-coin Basic avatar
    const tooCostly = await fetch(`${SERVER_URL}/api/player/avatars/buy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: 'P002', avatarId: 'av_rare_cyber' }),
    });
    assert.equal(tooCostly.status, 400);

    const buyOk = await (
      await fetch(`${SERVER_URL}/api/player/avatars/buy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: 'P002', avatarId: 'av_basic_ranger' }),
      })
    ).json();
    assert.equal(buyOk.ok, true);
    assert.equal(buyOk.player.coins, 1000);
    assert.ok(buyOk.player.ownedAvatars.includes('av_basic_ranger'));
    assert.equal(buyOk.player.equippedAvatarId, 'av_basic_ranger');

    // Duplicate purchase prevented
    const dupBuy = await fetch(`${SERVER_URL}/api/player/avatars/buy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: 'P002', avatarId: 'av_basic_ranger' }),
    });
    assert.equal(dupBuy.status, 400);

    // Switch between starter emoji & owned avatar for free
    const equipStarter = await (
      await fetch(`${SERVER_URL}/api/player/avatars/equip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: 'P002', starterEmoji: '🦁' }),
      })
    ).json();
    assert.equal(equipStarter.ok, true);
    assert.equal(equipStarter.player.coins, 1000);
    assert.equal(equipStarter.player.avatar, '🦁');

    const equipOwned = await (
      await fetch(`${SERVER_URL}/api/player/avatars/equip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: 'P002', avatarId: 'av_basic_ranger' }),
      })
    ).json();
    assert.equal(equipOwned.ok, true);
    assert.equal(equipOwned.player.equippedAvatarId, 'av_basic_ranger');

    // Admin Avatar Management: add custom avatar + view owners
    const addAv = await (
      await fetch(`${SERVER_URL}/api/admin/avatars`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ name: 'Diamond Tiger', category: 'epic', price: 6500, image: '🐯' }),
      })
    ).json();
    assert.equal(addAv.ok, true);

    const adminAvList = await (
      await fetch(`${SERVER_URL}/api/admin/avatars`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    ).json();
    assert.equal(adminAvList.ok, true);
    const rangerAdmin = adminAvList.avatars.find((a) => a.id === 'av_basic_ranger');
    assert.equal(rangerAdmin.purchaseCount, 1);
    assert.equal(rangerAdmin.owners[0].playerId, 'P002');
  } finally {
    if (sock1) sock1.disconnect();
    if (sock2) sock2.disconnect();
    proc.kill();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
