import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { io as createClient } from 'socket.io-client';

const TEST_PORT = 3223;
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

test('Theme Store: classic free, 5 custom themes purchase-gated, host syncs theme to joining friends', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ludo-theme-test-'));
  const dataFilePath = path.join(tmpDir, 'db.json');

  const proc = spawn(process.execPath, ['server/index.js'], {
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DATABASE_URL: '',
      DATA_FILE_PATH: dataFilePath,
      VIDEO_ROOM_PASSKEY: '8294',
      SUPER_ADMIN_USERNAME: 'owner',
      SUPER_ADMIN_PASSWORD: 'OwnerSecret!99',
      ALLOWED_ORIGINS: `http://localhost:${TEST_PORT}`,
    },
    stdio: 'ignore',
  });

  let sockHost;
  let sockFriend;

  try {
    await waitForServer(SERVER_URL);

    // 1. Public theme catalog lists classic + all 5 custom themes
    const catRes = await (await fetch(`${SERVER_URL}/api/themes`)).json();
    assert.equal(catRes.ok, true);
    const ids = catRes.themes.map((t) => t.id);
    for (const expectedId of ['classic', 'jungle', 'frost', 'crypt', 'space', 'alpine']) {
      assert.equal(ids.includes(expectedId), true, `Missing theme ${expectedId}`);
    }
    assert.equal(catRes.themes.find((t) => t.id === 'classic').price, 0);

    // 2. Register Host (P001) & Friend (P002)
    const regHost = await (
      await fetch(`${SERVER_URL}/api/player/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'ThemeHost', avatar: '👑' }),
      })
    ).json();
    assert.equal(regHost.ok, true);
    assert.deepEqual(regHost.player.unlockedThemes, ['classic']);
    assert.equal(regHost.player.boardTheme, 'classic');

    const regFriend = await (
      await fetch(`${SERVER_URL}/api/player/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'ThemeFriend', avatar: '😎' }),
      })
    ).json();
    assert.equal(regFriend.ok, true);

    // 3. Connect sockets
    sockHost = createClient(SERVER_URL, { transports: ['websocket'] });
    sockFriend = createClient(SERVER_URL, { transports: ['websocket'] });
    await Promise.all([
      new Promise((res) => sockHost.on('connect', res)),
      new Promise((res) => sockFriend.on('connect', res)),
    ]);

    // 4. Unpurchased custom theme CANNOT be used to create or queue a match
    const blockedCreate = await new Promise((res) =>
      sockHost.emit('create_room', { playerId: regHost.player.playerId, themeId: 'jungle', maxPlayers: 2 }, res)
    );
    assert.equal(blockedCreate.ok, false);

    const blockedOnline = await new Promise((res) =>
      sockHost.emit('find_online_match', { playerId: regHost.player.playerId, themeId: 'space', maxPlayers: 2 }, res)
    );
    assert.equal(blockedOnline.ok, false);

    // 5. Cannot equip unowned theme or buy theme without sufficient coins
    const unownedEquip = await fetch(`${SERVER_URL}/api/player/themes/equip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: regHost.player.playerId, themeId: 'jungle' }),
    });
    assert.equal(unownedEquip.status, 403);

    const tooExpensive = await fetch(`${SERVER_URL}/api/player/themes/buy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: regHost.player.playerId, themeId: 'alpine' }),
    });
    assert.equal(tooExpensive.status, 400);

    // 6. Purchase Jungle Safari (2,000 coins from 2,500 -> 500)
    const buyJungle = await (
      await fetch(`${SERVER_URL}/api/player/themes/buy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: regHost.player.playerId, themeId: 'jungle' }),
      })
    ).json();
    assert.equal(buyJungle.ok, true);
    assert.equal(buyJungle.player.coins, 500);
    assert.equal(buyJungle.player.boardTheme, 'jungle');
    assert.equal(buyJungle.player.unlockedThemes.includes('jungle'), true);

    // Duplicate purchase prevented
    const dupBuy = await fetch(`${SERVER_URL}/api/player/themes/buy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: regHost.player.playerId, themeId: 'jungle' }),
    });
    assert.equal(dupBuy.status, 400);

    // 7. Host creates a room with 'jungle' -> Friend (owning only 'classic') joins & receives 'jungle'
    const hostRoomRes = await new Promise((res) =>
      sockHost.emit('create_room', { playerId: regHost.player.playerId, themeId: 'jungle', maxPlayers: 2 }, res)
    );
    assert.equal(hostRoomRes.ok, true);
    assert.equal(hostRoomRes.room.themeId, 'jungle');

    const friendJoinRes = await new Promise((res) =>
      sockFriend.emit('join_room', { code: hostRoomRes.room.code, playerId: regFriend.player.playerId }, res)
    );
    assert.equal(friendJoinRes.ok, true);
    assert.equal(friendJoinRes.room.themeId, 'jungle');

    // 8. Friend still CANNOT create their own room in 'jungle' without purchasing it
    const friendCreateBlocked = await new Promise((res) =>
      sockFriend.emit('create_room', { playerId: regFriend.player.playerId, themeId: 'jungle', maxPlayers: 2 }, res)
    );
    assert.equal(friendCreateBlocked.ok, false);

    // Friend CAN create a normal 'classic' room anytime for free
    const friendClassicOk = await new Promise((res) =>
      sockFriend.emit('create_room', { playerId: regFriend.player.playerId, themeId: 'classic', maxPlayers: 2 }, res)
    );
    assert.equal(friendClassicOk.ok, true);
    assert.equal(friendClassicOk.room.themeId, 'classic');

    // 9. Super Admin Theme Management: inspect playerOwnership & update theme price
    const ownerLogin = await (
      await fetch(`${SERVER_URL}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'owner', password: 'OwnerSecret!99' }),
      })
    ).json();
    assert.equal(ownerLogin.ok, true);
    const ownerToken = ownerLogin.token;

    // Create a moderator to verify RBAC on theme pricing
    await fetch(`${SERVER_URL}/api/admin/security/moderators`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ username: 'moduser', password: 'ModPassword!1' }),
    });
    const modLogin = await (
      await fetch(`${SERVER_URL}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'moduser', password: 'ModPassword!1' }),
      })
    ).json();
    const modToken = modLogin.token;

    const adminThemes = await (
      await fetch(`${SERVER_URL}/api/admin/themes`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    ).json();
    assert.equal(adminThemes.ok, true);
    assert.equal(adminThemes.stats.totalPurchases, 1);
    assert.equal(adminThemes.stats.totalRevenue, 2000);

    const hostOwnership = adminThemes.playerOwnership.find((p) => p.playerId === regHost.player.playerId);
    const friendOwnership = adminThemes.playerOwnership.find((p) => p.playerId === regFriend.player.playerId);
    assert.equal(hostOwnership.purchasedThemeCount, 1);
    assert.deepEqual(hostOwnership.purchasedThemes, ['jungle']);
    assert.equal(friendOwnership.purchasedThemeCount, 0);
    assert.deepEqual(friendOwnership.purchasedThemes, []);

    // Moderator CANNOT change theme prices
    const modPatch = await fetch(`${SERVER_URL}/api/admin/themes/frost`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modToken}` },
      body: JSON.stringify({ price: 1200 }),
    });
    assert.equal(modPatch.status, 403);

    // Super Admin CAN change theme price & player buys at updated price
    const ownerPatch = await (
      await fetch(`${SERVER_URL}/api/admin/themes/frost`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ price: 1200 }),
      })
    ).json();
    assert.equal(ownerPatch.ok, true);
    assert.equal(ownerPatch.theme.price, 1200);

    const buyFrostFriend = await (
      await fetch(`${SERVER_URL}/api/player/themes/buy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: regFriend.player.playerId, themeId: 'frost' }),
      })
    ).json();
    assert.equal(buyFrostFriend.ok, true);
    assert.equal(buyFrostFriend.player.coins, 1300); // 2500 - 1200
  } finally {
    if (sockHost) sockHost.close();
    if (sockFriend) sockFriend.close();
    proc.kill('SIGTERM');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
