import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { io as createClient } from 'socket.io-client';
import {
  createInitialTokens,
  getActiveColorsForCount,
  getBoardMetrics,
  getMovableTokenIds,
  resolveMove,
} from '../shared/ludoCore.js';
import {
  canSnakePlayerMove,
  createInitialSnakeTokens,
  resolveSnakeMove,
} from '../shared/snakesLaddersCore.js';

const TEST_PORT = 3227;
const SERVER_URL = `http://localhost:${TEST_PORT}`;

async function waitForServer(url, timeoutMs = 9000) {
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

function emitAck(socket, event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res) => resolve(res));
  });
}

test('6P & 8P Ludo Core supports radial boards and moves', () => {
  const colors6 = getActiveColorsForCount(6);
  assert.equal(colors6.length, 6);
  const m6 = getBoardMetrics(colors6);
  assert.equal(m6.armCount, 6);
  assert.equal(m6.trackLength, 78);
  assert.equal(m6.homeProgress, 82);

  const tokens6 = createInitialTokens(colors6);
  assert.equal(Object.keys(tokens6).length, 6);
  assert.deepEqual(getMovableTokenIds(tokens6.purple, 6), [0, 1, 2, 3]);

  const spawn6 = resolveMove({
    activeColors: colors6,
    tokens: tokens6,
    color: 'purple',
    tokenIndex: 0,
    diceValue: 6,
    consecutiveSixes: 1,
    rankings: [],
  });
  assert.equal(spawn6.toProgress, 0);
  assert.equal(spawn6.grantsBonusTurn, true);

  const colors8 = getActiveColorsForCount(8);
  assert.equal(colors8.length, 8);
  const m8 = getBoardMetrics(colors8);
  assert.equal(m8.armCount, 8);
  assert.equal(m8.trackLength, 104);
  assert.equal(m8.homeProgress, 108);
});

test('Snakes & Ladders Core handles ladders, snakes, exact 100 rule, and victory', () => {
  const colors = getActiveColorsForCount(4);
  const tokens = createInitialSnakeTokens(colors);
  assert.deepEqual(tokens.blue, [0]);

  // Roll 4 from 0 -> lands on 4 -> ladder to 14
  const lad = resolveSnakeMove({
    activeColors: colors,
    tokens,
    color: 'blue',
    diceValue: 4,
    rankings: [],
  });
  assert.equal(lad.landedSquare, 4);
  assert.equal(lad.toProgress, 14);
  assert.equal(lad.jumpType, 'ladder');

  // At 14 roll 3 -> lands on 17 -> snake to 7
  const snk = resolveSnakeMove({
    activeColors: colors,
    tokens: lad.tokens,
    color: 'blue',
    diceValue: 3,
    rankings: [],
  });
  assert.equal(snk.landedSquare, 17);
  assert.equal(snk.toProgress, 7);
  assert.equal(snk.jumpType, 'snake');

  // Near 100 exact finish check
  assert.equal(canSnakePlayerMove([98], 3), false);
  assert.equal(canSnakePlayerMove([98], 2), true);

  const win = resolveSnakeMove({
    activeColors: colors,
    tokens: { ...tokens, blue: [98] },
    color: 'blue',
    diceValue: 2,
    rankings: [],
  });
  assert.equal(win.toProgress, 100);
  assert.equal(win.reachedHome, true);
  assert.ok(win.rankings.includes('blue'));
});

test('Friends Coin Challenge Escrow/Refund, Admin Match History Delete, & Full Tournament Lifecycle RBAC', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ludo-tourney-test-'));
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

  let sockA;
  let sockB;

  try {
    await waitForServer(SERVER_URL);

    // 1. Login Super Admin & create a Normal Admin
    const ownerLogin = await (
      await fetch(`${SERVER_URL}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'owner', password: 'OwnerSecret!99' }),
      })
    ).json();
    assert.equal(ownerLogin.ok, true);
    const ownerToken = ownerLogin.token;

    const createAdminRes = await (
      await fetch(`${SERVER_URL}/api/admin/security/moderators`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          username: 'tourney_admin',
          password: 'AdminPass#123',
          role: 'admin',
          coinBudget: 5000,
        }),
      })
    ).json();
    assert.equal(createAdminRes.ok, true);

    const normalLogin = await (
      await fetch(`${SERVER_URL}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'tourney_admin', password: 'AdminPass#123' }),
      })
    ).json();
    assert.equal(normalLogin.ok, true);
    const normalToken = normalLogin.token;

    // 2. Register 8 players with enough coins
    const playerIds = [];
    for (let i = 1; i <= 8; i += 1) {
      const reg = await (
        await fetch(`${SERVER_URL}/api/player/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: `ChampPlayer${i}`, avatar: '👑', country: 'IN' }),
        })
      ).json();
      assert.equal(reg.ok, true);
      playerIds.push(reg.player.playerId);

      // Give players extra coins via owner so player 1 & 2 can stake 5000 vs 4000
      if (i <= 2) {
        await fetch(`${SERVER_URL}/api/admin/players/${encodeURIComponent(reg.player.playerId)}/coins`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ownerToken}`,
          },
          body: JSON.stringify({ delta: 5000, reason: 'Test setup' }),
        });
      }
    }

    // 3. Test Friends Coin Stake Challenge (5,000 vs 4,000 -> total pot 9,000; cancelled -> refunded)
    sockA = createClient(SERVER_URL, { transports: ['websocket'] });
    sockB = createClient(SERVER_URL, { transports: ['websocket'] });
    await Promise.all([
      new Promise((r) => sockA.on('connect', r)),
      new Promise((r) => sockB.on('connect', r)),
    ]);

    const createRoomRes = await emitAck(sockA, 'create_room', {
      playerId: playerIds[0],
      name: 'ChampPlayer1',
      avatar: '👑',
      country: 'IN',
      maxPlayers: 2,
      mode: 'friends',
      gameType: 'snakes',
      challengeMode: true,
      stakeCoins: 5000,
    });
    assert.equal(createRoomRes.ok, true);
    assert.equal(createRoomRes.room.gameType, 'snakes');
    assert.equal(createRoomRes.room.challengeMode, true);
    assert.equal(createRoomRes.room.totalPot, 5000);
    const roomCode = createRoomRes.room.code;

    const joinRes = await emitAck(sockB, 'join_room', {
      code: roomCode,
      playerId: playerIds[1],
      name: 'ChampPlayer2',
      avatar: '😎',
      country: 'IN',
      stakeCoins: 4000,
    });
    assert.equal(joinRes.ok, true);
    assert.equal(joinRes.room.totalPot, 9000);

    // Start match -> escrows 5000 and 4000 from server balances (7500 -> 2500 & 3500)
    const startRes = await emitAck(sockA, 'start_match', { code: roomCode, fillWithBots: false });
    assert.equal(startRes.ok, true);

    const p1During = await (
      await fetch(`${SERVER_URL}/api/player/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: playerIds[0] }),
      })
    ).json();
    assert.equal(p1During.player.coins, 2500);

    // Verify Normal Admin is FORBIDDEN from live spectate (/live)
    const normalLiveRes = await fetch(`${SERVER_URL}/api/admin/rooms/${roomCode}/live`, {
      headers: { Authorization: `Bearer ${normalToken}` },
    });
    assert.equal(normalLiveRes.status, 403);

    // Super Admin CAN view live spectate (/live)
    const ownerLiveRes = await fetch(`${SERVER_URL}/api/admin/rooms/${roomCode}/live`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(ownerLiveRes.status, 200);

    // Super Admin closes room -> escrowed stakes MUST be refunded automatically!
    const closeRes = await (
      await fetch(`${SERVER_URL}/api/admin/rooms/${roomCode}/close`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({ reason: 'Test refund on close' }),
      })
    ).json();
    assert.equal(closeRes.ok, true);

    const p1AfterRefund = await (
      await fetch(`${SERVER_URL}/api/player/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: playerIds[0] }),
      })
    ).json();
    assert.equal(p1AfterRefund.player.coins, 7500);

    // 4. Normal Admin creates an 8-player Snakes Knockout Tournament
    const createTourneyRes = await (
      await fetch(`${SERVER_URL}/api/admin/tournaments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${normalToken}`,
        },
        body: JSON.stringify({
          name: 'Grand Snakes Knockout',
          format: 'knockout',
          gameType: 'snakes',
          maxPlayers: 8,
          entryFee: 0,
          winRule: 'winner',
          firstCoins: 5000,
          secondCoins: 3000,
          thirdCoins: 1500,
          firstBadge: 'Royal Champion',
          goldenDice: true,
        }),
      })
    ).json();
    assert.equal(createTourneyRes.ok, true);
    const tid = createTourneyRes.tournament.id;

    // Register all 8 players
    for (const pid of playerIds) {
      const jr = await (
        await fetch(`${SERVER_URL}/api/tournaments/${tid}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ playerId: pid }),
        })
      ).json();
      assert.equal(jr.ok, true);
    }

    // Normal Admin starts tournament -> generates 4 Quarterfinal 1v1 matches
    const startTourney = await (
      await fetch(`${SERVER_URL}/api/admin/tournaments/${tid}/action`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${normalToken}`,
        },
        body: JSON.stringify({ action: 'start' }),
      })
    ).json();
    assert.equal(startTourney.ok, true);
    assert.equal(startTourney.tournament.status, 'live');
    assert.equal(startTourney.tournament.matches.length, 4);

    // Resolve Quarterfinals (Round 1) & Semifinals (Round 2) until Final remains
    let curT = startTourney.tournament;
    while (curT.status === 'live') {
      const pending = curT.matches.filter((m) => m.status !== 'completed');
      assert.ok(pending.length >= 1);
      for (const m of pending) {
        const r = await (
          await fetch(`${SERVER_URL}/api/admin/tournaments/${tid}/action`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${normalToken}`,
            },
            body: JSON.stringify({
              action: 'resolve_match',
              matchId: m.id,
              winnerId: m.playerIds[0],
              reason: 'Verified match result',
            }),
          })
        ).json();
        assert.equal(r.ok, true);
        curT = r.tournament;
      }
    }
    assert.equal(curT.status, 'completed');
    assert.equal(curT.rewardsDistributed, true);

    const champSync = await (
      await fetch(`${SERVER_URL}/api/player/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: curT.winners.firstId }),
      })
    ).json();
    assert.ok(champSync.player.badges.includes('Royal Champion'));
    assert.equal(champSync.player.goldenDiceUnlocked, true);
    assert.ok(champSync.player.trophies >= 3);

    // 5. Normal Admin can delete match history cleanly
    const delAllRes = await (
      await fetch(`${SERVER_URL}/api/admin/matches`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${normalToken}` },
      })
    ).json();
    assert.equal(delAllRes.ok, true);

    // 6. Snakes & Ladders 5 Custom Themes Store + Super Admin RBAC + Top 10 Tournament Leaderboard
    const themesCat = await (await fetch(`${SERVER_URL}/api/themes`)).json();
    assert.equal(themesCat.ok, true);
    const snakesThemes = themesCat.themes.filter((t) => t.gameType === 'snakes');
    assert.ok(snakesThemes.length >= 6); // snakes_classic + 5 custom themes
    for (const sId of ['snakes_classic', 'snakes_jungle', 'snakes_frost', 'snakes_crypt', 'snakes_space', 'snakes_alpine']) {
      assert.ok(snakesThemes.some((t) => t.id === sId), `Missing Snakes theme ${sId}`);
    }

    // Cannot create Snakes match with unowned Snakes theme
    const unownedSnkRoom = await emitAck(sockA, 'create_room', {
      playerId: playerIds[0],
      gameType: 'snakes',
      themeId: 'snakes_frost',
      maxPlayers: 2,
    });
    assert.equal(unownedSnkRoom.ok, false);

    // Normal Admin cannot edit Snakes theme price (Super Admin only), Super Admin CAN
    const adminSnkPatch = await fetch(`${SERVER_URL}/api/admin/themes/snakes_jungle`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${normalToken}` },
      body: JSON.stringify({ price: 1500 }),
    });
    assert.equal(adminSnkPatch.status, 403);

    const ownerSnkPatch = await (
      await fetch(`${SERVER_URL}/api/admin/themes/snakes_jungle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ price: 1500 }),
      })
    ).json();
    assert.equal(ownerSnkPatch.ok, true);
    assert.equal(ownerSnkPatch.theme.price, 1500);

    // Player buys Snakes Jungle Python theme -> sets snakesTheme cleanly without overwriting boardTheme
    const buySnkRes = await (
      await fetch(`${SERVER_URL}/api/player/themes/buy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: playerIds[0], themeId: 'snakes_jungle' }),
      })
    ).json();
    assert.equal(buySnkRes.ok, true);
    assert.equal(buySnkRes.player.snakesTheme, 'snakes_jungle');
    assert.equal(buySnkRes.player.boardTheme, 'classic');

    // Top 10 Leaderboard sort=tournament ranks champion #1 by trophies
    const tourLb = await (await fetch(`${SERVER_URL}/api/leaderboard?sort=tournament`)).json();
    assert.equal(tourLb.ok, true);
    assert.equal(tourLb.sort, 'tournament');
    assert.equal(tourLb.entries[0].playerId, curT.winners.firstId);
    assert.ok(tourLb.entries[0].trophies >= 3);

    // Feedback image upload & admin visibility
    const sampleImg =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const fbImgRes = await (
      await fetch(`${SERVER_URL}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerId: playerIds[0],
          playerName: 'ChampPlayer1',
          category: 'Bug / Problem',
          message: 'Attaching screenshot of UI issue',
          image: sampleImg,
        }),
      })
    ).json();
    assert.equal(fbImgRes.ok, true);
    assert.equal(fbImgRes.feedback.image, sampleImg);
  } finally {
    sockA?.disconnect();
    sockB?.disconnect();
    proc.kill();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});
