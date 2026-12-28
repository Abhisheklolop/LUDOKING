import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { io as createClient } from 'socket.io-client';

const TEST_PORT = 3213;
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

// Minimal valid 1x1 PNG data URL for theme upload testing
const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('Normal Admin strict RBAC, Player Feedback workflow, and Super Admin Image Theme Creator', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ludo-feedback-admin-test-'));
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

  let hostSock;
  let guestSock;
  let spectateSock;

  try {
    await waitForServer(SERVER_URL);

    // 1. Super Admin login
    const ownerLogin = await (
      await fetch(`${SERVER_URL}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'owner', password: 'OwnerSecret!99' }),
      })
    ).json();
    assert.equal(ownerLogin.ok, true);
    const ownerToken = ownerLogin.token;

    // 2. Register two players
    const rahulReg = await (
      await fetch(`${SERVER_URL}/api/player/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Rahul', avatar: '🦁' }),
      })
    ).json();
    assert.equal(rahulReg.ok, true);
    const rahulId = rahulReg.player.playerId;

    const friendReg = await (
      await fetch(`${SERVER_URL}/api/player/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Meera', avatar: '🦊' }),
      })
    ).json();
    assert.equal(friendReg.ok, true);
    const friendId = friendReg.player.playerId;

    // 3. Player submits feedback (too short rejected, valid accepted)
    const badFb = await fetch(`${SERVER_URL}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: rahulId, category: 'Bug / Problem', message: 'hi' }),
    });
    assert.equal(badFb.status, 400);

    const goodFb = await (
      await fetch(`${SERVER_URL}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerId: rahulId,
          category: 'Coin / Reward Issue',
          message: 'Please reset my daily login and transfer 1000 bonus coins.',
        }),
      })
    ).json();
    assert.equal(goodFb.ok, true);
    assert.equal(goodFb.feedback.status, 'open');
    const feedbackId = goodFb.feedback.id;

    // 4. Super Admin creates Normal Admin & Moderator (only Super Admin can create them & set coin budget)
    const createNormalAdmin = await (
      await fetch(`${SERVER_URL}/api/admin/security/moderators`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({
          username: 'staffadmin',
          password: 'AdminUser!123',
          role: 'admin',
          coinBudget: 2500,
        }),
      })
    ).json();
    assert.equal(createNormalAdmin.ok, true);
    assert.equal(createNormalAdmin.moderator.role, 'admin');
    assert.equal(createNormalAdmin.moderator.coinBudget, 2500);

    const adminLogin = await (
      await fetch(`${SERVER_URL}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'staffadmin', password: 'AdminUser!123' }),
      })
    ).json();
    assert.equal(adminLogin.ok, true);
    assert.equal(adminLogin.admin.role, 'admin');
    assert.equal(adminLogin.admin.coinBudget, 2500);
    assert.equal(adminLogin.admin.coinSpent, 0);
    const adminToken = adminLogin.token;

    // 5. Normal Admin CAN view feedback & resolve player problems
    const fbList = await (
      await fetch(`${SERVER_URL}/api/admin/feedback`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).json();
    assert.equal(fbList.ok, true);
    assert.ok(fbList.feedbacks.some((f) => f.id === feedbackId && f.status === 'open'));

    const resolvedFb = await (
      await fetch(`${SERVER_URL}/api/admin/feedback/${feedbackId}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'resolved', resolutionNote: 'Handled by staffadmin' }),
      })
    ).json();
    assert.equal(resolvedFb.ok, true);
    assert.equal(resolvedFb.feedback.status, 'resolved');
    assert.equal(resolvedFb.feedback.resolvedBy, 'staffadmin');

    // 6. Normal Admin CAN rename, transfer coins (within budget), remove -500 coins, suspend 1h, reset daily login & spin
    const renameRes = await (
      await fetch(`${SERVER_URL}/api/admin/players/${rahulId}/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ newUsername: 'RahulPro' }),
      })
    ).json();
    assert.equal(renameRes.ok, true);
    assert.equal(renameRes.player.name, 'RahulPro');

    const startCoins = rahulReg.player.coins;
    const addCoinsRes = await (
      await fetch(`${SERVER_URL}/api/admin/players/${rahulId}/coins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ delta: 2000, reason: 'Admin Coin Transfer' }),
      })
    ).json();
    assert.equal(addCoinsRes.ok, true);
    assert.equal(addCoinsRes.player.coins, startCoins + 2000);
    assert.equal(addCoinsRes.coinSpent, 2000);

    // Next +1000 exceeds 2500 budget (remaining = 500) -> 403
    const overBudget = await fetch(`${SERVER_URL}/api/admin/players/${rahulId}/coins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ delta: 1000, reason: 'Too Big' }),
    });
    assert.equal(overBudget.status, 403);

    // Normal Admin cannot raise their own budget -> 403
    const selfRaiseBudget = await fetch(
      `${SERVER_URL}/api/admin/economy/admin-budget/${createNormalAdmin.moderator.id}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ coinBudget: 999999 }),
      }
    );
    assert.equal(selfRaiseBudget.status, 403);

    // Super Admin CAN raise budget to 5000; Normal Admin transfer works again
    const ownerSetBudget = await (
      await fetch(`${SERVER_URL}/api/admin/economy/admin-budget/${createNormalAdmin.moderator.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ coinBudget: 5000 }),
      })
    ).json();
    assert.equal(ownerSetBudget.ok, true);
    assert.equal(ownerSetBudget.adminBudget.coinBudget, 5000);
    assert.equal(ownerSetBudget.adminBudget.remaining, 3000);

    const subCoinsRes = await (
      await fetch(`${SERVER_URL}/api/admin/players/${rahulId}/coins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ delta: -500, reason: 'Admin Adjustment' }),
      })
    ).json();
    assert.equal(subCoinsRes.ok, true);
    assert.equal(subCoinsRes.player.coins, startCoins + 1500);

    // History records which admin spent/sent coins to which player
    const ownerTx = await (
      await fetch(`${SERVER_URL}/api/admin/transactions`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    ).json();
    assert.equal(ownerTx.ok, true);
    assert.ok(
      ownerTx.transactions.some(
        (t) => t.actor === 'staffadmin' && t.actorRole === 'admin' && t.playerId === rahulId && t.playerName === 'RahulPro' && t.amount === 2000
      )
    );
    assert.ok(ownerTx.adminBudgets.some((b) => b.username === 'staffadmin' && b.coinSpent === 2000 && b.coinBudget === 5000));

    const suspRes = await (
      await fetch(`${SERVER_URL}/api/admin/players/${rahulId}/suspend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ minutes: 60 }),
      })
    ).json();
    assert.equal(suspRes.ok, true);
    assert.ok(suspRes.player.suspendedUntil > Date.now());

    // Unsuspend so Rahul can test daily/spin/match
    await fetch(`${SERVER_URL}/api/admin/players/${rahulId}/suspend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ minutes: 0 }),
    });

    // Claim daily & spin, then verify Normal Admin resets both
    const claim1 = await (
      await fetch(`${SERVER_URL}/api/player/daily-claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: rahulId }),
      })
    ).json();
    assert.equal(claim1.ok, true);

    const spin1 = await (
      await fetch(`${SERVER_URL}/api/player/spin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: rahulId }),
      })
    ).json();
    assert.equal(spin1.ok, true);

    const resetDailyRes = await (
      await fetch(`${SERVER_URL}/api/admin/players/${rahulId}/reset-daily`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).json();
    assert.equal(resetDailyRes.ok, true);
    assert.equal(resetDailyRes.player.dailyClaimDay, 0);
    assert.equal(resetDailyRes.player.lastDailyClaimDate, null);

    const resetSpinRes = await (
      await fetch(`${SERVER_URL}/api/admin/players/${rahulId}/reset-spin`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).json();
    assert.equal(resetSpinRes.ok, true);
    assert.equal(resetSpinRes.player.lastSpinAt, null);

    // Claim again succeeds after admin reset!
    const claim2 = await (
      await fetch(`${SERVER_URL}/api/player/daily-claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: rahulId }),
      })
    ).json();
    assert.equal(claim2.ok, true);

    // 6b. Normal Admin CAN upload Avatars by category (auto default price), access Economy, & post Announcement
    const adminAvUpload = await (
      await fetch(`${SERVER_URL}/api/admin/avatars`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ name: 'Storm Ninja', category: 'epic', image: '🥷' }),
      })
    ).json();
    assert.equal(adminAvUpload.ok, true);
    assert.equal(adminAvUpload.avatar.category, 'epic');
    assert.equal(adminAvUpload.avatar.price, 6000);

    // Normal Admin CANNOT set custom price on new avatar or change price of existing avatar
    const adminCustomAvPrice = await fetch(`${SERVER_URL}/api/admin/avatars`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'Cheat Av', category: 'epic', price: 5100, image: '🥷' }),
    });
    assert.equal(adminCustomAvPrice.status, 403);

    const adminPatchAvPrice = await fetch(`${SERVER_URL}/api/admin/avatars/${adminAvUpload.avatar.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ price: 9900 }),
    });
    assert.equal(adminPatchAvPrice.status, 403);

    // Normal Admin CAN access Game Economy (transactions & rewards) and ONLY Announcement in Game Settings
    const adminTxRes = await (
      await fetch(`${SERVER_URL}/api/admin/transactions`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).json();
    assert.equal(adminTxRes.ok, true);

    const adminRewardsRes = await (
      await fetch(`${SERVER_URL}/api/admin/economy/rewards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ spinPrizes: [300, 600, 450, 1200, 350, 850] }),
      })
    ).json();
    assert.equal(adminRewardsRes.ok, true);

    const adminAnnounceRes = await (
      await fetch(`${SERVER_URL}/api/admin/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ announcement: 'Weekend Tournament Live!' }),
      })
    ).json();
    assert.equal(adminAnnounceRes.ok, true);
    assert.equal(adminAnnounceRes.config.announcement, 'Weekend Tournament Live!');

    // 7. Normal Admin BLOCKED from everything else (403)
    const blockedChecks = [
      fetch(`${SERVER_URL}/api/admin/players/${rahulId}/ban`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ banned: true }),
      }),
      fetch(`${SERVER_URL}/api/admin/themes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ name: 'Hacker', customBackdrop: SAMPLE_PNG_DATA_URL, price: 1000 }),
      }),
      fetch(`${SERVER_URL}/api/admin/themes/jungle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ price: 9999 }),
      }),
      fetch(`${SERVER_URL}/api/admin/video-voice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ newPasskey: '9999' }),
      }),
      fetch(`${SERVER_URL}/api/admin/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ maintenanceMode: true }),
      }),
      fetch(`${SERVER_URL}/api/admin/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ turnDurationSec: 25 }),
      }),
      fetch(`${SERVER_URL}/api/admin/security/moderators`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ username: 'sneakymod', password: 'Password123', role: 'moderator' }),
      }),
      fetch(`${SERVER_URL}/api/admin/security/logs`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      fetch(`${SERVER_URL}/api/admin/rooms`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
    ];
    for (const reqPromise of blockedChecks) {
      const r = await reqPromise;
      assert.equal(r.status, 403);
    }

    // 8. Super Admin creates a custom image theme via /api/admin/themes
    const createThemeRes = await (
      await fetch(`${SERVER_URL}/api/admin/themes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({
          name: 'Golden Temple',
          category: 'premium',
          price: 1500,
          frameColor: '#d97706',
          customBackdrop: SAMPLE_PNG_DATA_URL,
          accent: 'Temple glow with centered classic corks',
        }),
      })
    ).json();
    assert.equal(createThemeRes.ok, true);
    const customThemeId = createThemeRes.theme.id;
    assert.match(customThemeId, /^thm_/);
    assert.equal(createThemeRes.theme.customBackdrop, SAMPLE_PNG_DATA_URL);

    // Public catalog includes the custom image theme
    const pubThemes = await (await fetch(`${SERVER_URL}/api/themes`)).json();
    assert.equal(pubThemes.ok, true);
    assert.ok(pubThemes.themes.some((t) => t.id === customThemeId && t.customBackdrop === SAMPLE_PNG_DATA_URL));

    // Rahul buys & equips the custom image theme and creates a room; Meera joins and sees themeConfig
    const buyTheme = await (
      await fetch(`${SERVER_URL}/api/player/themes/buy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: rahulId, themeId: customThemeId }),
      })
    ).json();
    assert.equal(buyTheme.ok, true);

    hostSock = createClient(SERVER_URL, { transports: ['websocket'] });
    guestSock = createClient(SERVER_URL, { transports: ['websocket'] });
    await Promise.all([
      new Promise((res) => hostSock.on('connect', res)),
      new Promise((res) => guestSock.on('connect', res)),
    ]);

    const roomCreated = await new Promise((res) => {
      hostSock.emit(
        'create_room',
        {
          mode: 'friends',
          maxPlayers: 2,
          playerId: rahulId,
          playerName: 'RahulPro',
          avatar: '🦁',
          themeId: customThemeId,
        },
        res
      );
    });
    assert.equal(roomCreated.ok, true, roomCreated.error);
    assert.equal(roomCreated.room.themeId, customThemeId);
    assert.equal(roomCreated.room.themeConfig?.customBackdrop, SAMPLE_PNG_DATA_URL);

    const roomJoined = await new Promise((res) => {
      guestSock.emit(
        'join_room',
        {
          code: roomCreated.room.code,
          playerId: friendId,
          playerName: 'Meera',
          avatar: '🦊',
        },
        res
      );
    });
    assert.equal(roomJoined.ok, true, roomJoined.error);
    assert.equal(roomJoined.room.themeId, customThemeId);
    assert.equal(roomJoined.room.themeConfig?.customBackdrop, SAMPLE_PNG_DATA_URL);

    // 9. Admin & Super Admin custom music upload (home + game) + public audio streaming + Moderator blocked
    const fakeWavBytes = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(200, 1)]);
    const sampleAudioDataUrl = `data:audio/wav;base64,${fakeWavBytes.toString('base64')}`;

    const uploadHomeRes = await (
      await fetch(`${SERVER_URL}/api/admin/music/home`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ dataUrl: sampleAudioDataUrl, fileName: 'my-home-song.wav' }),
      })
    ).json();
    assert.equal(uploadHomeRes.ok, true);
    assert.equal(uploadHomeRes.music.home.fileName, 'my-home-song.wav');

    const uploadGameRes = await (
      await fetch(`${SERVER_URL}/api/admin/music/game`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ dataUrl: sampleAudioDataUrl, fileName: 'battle-beat.wav' }),
      })
    ).json();
    assert.equal(uploadGameRes.ok, true);
    assert.equal(uploadGameRes.music.game.fileName, 'battle-beat.wav');

    const pubCfgAfterMusic = await (await fetch(`${SERVER_URL}/api/public-config`)).json();
    assert.equal(pubCfgAfterMusic.ok, true);
    assert.ok(pubCfgAfterMusic.config.music.home.url.startsWith('/api/music/home?v='));
    assert.ok(pubCfgAfterMusic.config.music.game.url.startsWith('/api/music/game?v='));

    const streamHome = await fetch(`${SERVER_URL}${pubCfgAfterMusic.config.music.home.url}`);
    assert.equal(streamHome.status, 200);
    assert.equal(streamHome.headers.get('cross-origin-resource-policy'), 'cross-origin');
    const streamedBuf = Buffer.from(await streamHome.arrayBuffer());
    assert.equal(streamedBuf.length, fakeWavBytes.length);

    // Moderator blocked from uploading/deleting music
    const modCreate = await (
      await fetch(`${SERVER_URL}/api/admin/security/moderators`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ username: 'moduser', password: 'ModPassword!1', role: 'moderator' }),
      })
    ).json();
    assert.equal(modCreate.ok, true);
    const modLogin = await (
      await fetch(`${SERVER_URL}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'moduser', password: 'ModPassword!1' }),
      })
    ).json();
    assert.equal(modLogin.ok, true);
    const modMusicAttempt = await fetch(`${SERVER_URL}/api/admin/music/home`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modLogin.token}` },
      body: JSON.stringify({ dataUrl: sampleAudioDataUrl, fileName: 'denied.wav' }),
    });
    assert.equal(modMusicAttempt.status, 403);

    // Reset home music clears it
    const clearHome = await (
      await fetch(`${SERVER_URL}/api/admin/music/home`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).json();
    assert.equal(clearHome.ok, true);
    assert.equal(clearHome.music.home, null);

    // 9b. Staff Chat: Super Admin, Normal Admin & Moderator can all chat & post images
    const staffPostOwner = await (
      await fetch(`${SERVER_URL}/api/admin/staff-chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ text: 'Team rule update', imageUrl: SAMPLE_PNG_DATA_URL }),
      })
    ).json();
    assert.equal(staffPostOwner.ok, true);
    assert.equal(staffPostOwner.message.senderRole, 'super_admin');
    assert.equal(staffPostOwner.message.imageUrl, SAMPLE_PNG_DATA_URL);

    const staffPostAdmin = await (
      await fetch(`${SERVER_URL}/api/admin/staff-chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ text: 'Got it boss!' }),
      })
    ).json();
    assert.equal(staffPostAdmin.ok, true);

    const staffPostMod = await (
      await fetch(`${SERVER_URL}/api/admin/staff-chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modLogin.token}` },
        body: JSON.stringify({ imageUrl: SAMPLE_PNG_DATA_URL }),
      })
    ).json();
    assert.equal(staffPostMod.ok, true);
    assert.equal(staffPostMod.message.senderRole, 'moderator');

    const staffList = await (
      await fetch(`${SERVER_URL}/api/admin/staff-chat`, {
        headers: { Authorization: `Bearer ${modLogin.token}` },
      })
    ).json();
    assert.equal(staffList.ok, true);
    assert.equal(staffList.messages.length, 3);

    // 9c. Solved Report & Feedback deletion: open cannot be deleted, Moderator blocked (403), Admin & Super Admin CAN delete after solving
    const reportSubmit = await (
      await fetch(`${SERVER_URL}/api/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reporterId: friendId,
          targetPlayerId: rahulId,
          targetName: 'RahulPro',
          roomCode: roomCreated.room.code,
          reason: 'Spam test report',
        }),
      })
    ).json();
    assert.equal(reportSubmit.ok, true);
    const reportId = reportSubmit.reportId;

    // Open report cannot be deleted yet (400)
    const delOpenReport = await fetch(`${SERVER_URL}/api/admin/reports/${reportId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delOpenReport.status, 400);

    // Solve report first
    const solveRep = await (
      await fetch(`${SERVER_URL}/api/admin/reports/${reportId}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: 'resolved' }),
      })
    ).json();
    assert.equal(solveRep.ok, true);

    // Moderator CANNOT delete solved report (403)
    const modDelRep = await fetch(`${SERVER_URL}/api/admin/reports/${reportId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${modLogin.token}` },
    });
    assert.equal(modDelRep.status, 403);

    // Normal Admin CAN delete solved report
    const adminDelRep = await (
      await fetch(`${SERVER_URL}/api/admin/reports/${reportId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).json();
    assert.equal(adminDelRep.ok, true);

    // Resolved feedback can also be deleted by Normal Admin / Super Admin (and blocked for Moderator)
    const modDelFb = await fetch(`${SERVER_URL}/api/admin/feedback/${feedbackId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${modLogin.token}` },
    });
    assert.equal(modDelFb.status, 403);

    const ownerDelFb = await (
      await fetch(`${SERVER_URL}/api/admin/feedback/${feedbackId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    ).json();
    assert.equal(ownerDelFb.ok, true);

    // 9d. Public Global Leaderboard returns only Top 10, Super Admin can hide players from Top 10
    // Register 10 extra players (total 12) so Top 10 cap is proven
    for (let i = 1; i <= 10; i += 1) {
      await fetch(`${SERVER_URL}/api/player/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `PlayerExtra${i}`, avatar: '👑' }),
      });
    }
    const lbRes = await (
      await fetch(`${SERVER_URL}/api/leaderboard?sort=coins&playerId=${rahulId}`)
    ).json();
    assert.equal(lbRes.ok, true);
    assert.equal(lbRes.entries.length, 10);
    assert.equal(lbRes.totalPlayers, undefined);
    assert.ok(lbRes.entries.some((e) => e.playerId === rahulId));
    assert.ok(lbRes.myRank >= 1);

    // Normal Admin CANNOT hide players from Top 10 (Super Admin only -> 403)
    const adminHideAttempt = await fetch(`${SERVER_URL}/api/admin/players/${rahulId}/leaderboard-visibility`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ hideFromLeaderboard: true }),
    });
    assert.equal(adminHideAttempt.status, 403);

    // Super Admin hides Rahul from Top 10 Leaderboard
    const hideRes = await (
      await fetch(`${SERVER_URL}/api/admin/players/${rahulId}/leaderboard-visibility`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ hideFromLeaderboard: true }),
      })
    ).json();
    assert.equal(hideRes.ok, true);
    assert.equal(hideRes.player.hideFromLeaderboard, true);

    const lbAfterHide = await (
      await fetch(`${SERVER_URL}/api/leaderboard?sort=coins&playerId=${rahulId}`)
    ).json();
    assert.equal(lbAfterHide.ok, true);
    assert.equal(lbAfterHide.entries.length, 10);
    assert.equal(lbAfterHide.entries.some((e) => e.playerId === rahulId), false);
    assert.equal(lbAfterHide.myRank, null);

    // Admin & Super Admin Top 10 panel API returns live Top 10 + hidden players; Moderator blocked (403)
    const adminLbPanel = await (
      await fetch(`${SERVER_URL}/api/admin/leaderboard?sort=coins`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).json();
    assert.equal(adminLbPanel.ok, true);
    assert.equal(adminLbPanel.top10.length, 10);
    assert.ok(adminLbPanel.hiddenPlayers.some((p) => p.playerId === rahulId));

    const modLbPanel = await fetch(`${SERVER_URL}/api/admin/leaderboard`, {
      headers: { Authorization: `Bearer ${modLogin.token}` },
    });
    assert.equal(modLbPanel.status, 403);

    // 9e. Super Admin ONLY invisible live room spectate & completed matches RBAC
    const adminLiveAttempt = await fetch(`${SERVER_URL}/api/admin/rooms/${roomCreated.room.code}/live`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminLiveAttempt.status, 403);

    const modLiveAttempt = await fetch(`${SERVER_URL}/api/admin/rooms/${roomCreated.room.code}/live`, {
      headers: { Authorization: `Bearer ${modLogin.token}` },
    });
    assert.equal(modLiveAttempt.status, 403);

    const modMatchesAttempt = await fetch(`${SERVER_URL}/api/admin/matches`, {
      headers: { Authorization: `Bearer ${modLogin.token}` },
    });
    assert.equal(modMatchesAttempt.status, 403);

    const adminMatchesAttempt = await fetch(`${SERVER_URL}/api/admin/matches`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminMatchesAttempt.status, 200);

    const ownerLiveSnap = await (
      await fetch(`${SERVER_URL}/api/admin/rooms/${roomCreated.room.code}/live`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    ).json();
    assert.equal(ownerLiveSnap.ok, true);
    assert.equal(ownerLiveSnap.room.code, roomCreated.room.code);
    assert.equal(ownerLiveSnap.room.players.length, 2);

    const ownerMatchesRes = await (
      await fetch(`${SERVER_URL}/api/admin/matches`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    ).json();
    assert.equal(ownerMatchesRes.ok, true);
    assert.ok(Array.isArray(ownerMatchesRes.matches));

    spectateSock = createClient(SERVER_URL, { transports: ['websocket'] });
    await new Promise((r) => spectateSock.on('connect', r));

    // Normal Admin cannot spectate via Socket.IO
    const adminSockSpec = await new Promise((res) => {
      spectateSock.emit('admin_spectate_room', { token: adminToken, code: roomCreated.room.code }, res);
    });
    assert.equal(adminSockSpec.ok, false);

    // Super Admin CAN spectate invisibly and receives live updates when match starts
    const ownerSockSpec = await new Promise((res) => {
      spectateSock.emit('admin_spectate_room', { token: ownerToken, code: roomCreated.room.code }, res);
    });
    assert.equal(ownerSockSpec.ok, true);
    assert.equal(ownerSockSpec.room.players.length, 2);

    const liveUpdatePromise = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Did not receive live spectate update')), 4000);
      spectateSock.on('room_state', (rm) => {
        if (rm.code === roomCreated.room.code && rm.status === 'playing') {
          clearTimeout(t);
          resolve(rm);
        }
      });
    });

    await new Promise((res) => {
      hostSock.emit('start_match', { code: roomCreated.room.code, fillWithBots: false }, res);
    });

    const spectatedPlaying = await liveUpdatePromise;
    assert.equal(spectatedPlaying.status, 'playing');
    assert.equal(spectatedPlaying.players.length, 2); // Invisible: Super Admin NOT in room.players

    // Silent Super Admin WebRTC media relay check (Normal Admin blocked, Super Admin passes silently)
    const adminOfferBlocked = await new Promise((res) => {
      spectateSock.emit(
        'admin_webrtc_offer',
        {
          token: adminToken,
          targetSocketId: hostSock.id,
          sdp: { type: 'offer', sdp: 'v=0' },
          code: roomCreated.room.code,
        },
        res
      );
    });
    assert.equal(adminOfferBlocked.ok, false);

    const playerGotSpecOffer = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Host did not receive silent spectator WebRTC offer')), 3000);
      hostSock.once('webrtc_offer', (evt) => {
        clearTimeout(t);
        resolve(evt);
      });
    });

    const ownerOfferOk = await new Promise((res) => {
      spectateSock.emit(
        'admin_webrtc_offer',
        {
          token: ownerToken,
          targetSocketId: hostSock.id,
          sdp: { type: 'offer', sdp: 'v=0' },
          code: roomCreated.room.code,
        },
        res
      );
    });
    assert.equal(ownerOfferOk.ok, true);
    const forwardedOffer = await playerGotSpecOffer;
    assert.equal(forwardedOffer.isSpectator, true);
    assert.equal(forwardedOffer.fromSocketId, spectateSock.id);

    // 9b. Super Admin-only "Player Came Online" Alerts & Telegram Config RBAC
    const adminAlertsBlocked = await fetch(`${SERVER_URL}/api/admin/superadmin-alerts`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminAlertsBlocked.status, 403);

    const modAlertsBlocked = await fetch(`${SERVER_URL}/api/admin/superadmin-alerts`, {
      headers: { Authorization: `Bearer ${modLogin.token}` },
    });
    assert.equal(modAlertsBlocked.status, 403);

    const adminSubBlocked = await new Promise((res) => {
      spectateSock.emit('admin_subscribe_alerts', { token: adminToken }, res);
    });
    assert.equal(adminSubBlocked.ok, false);

    const ownerSubOk = await new Promise((res) => {
      spectateSock.emit('admin_subscribe_alerts', { token: ownerToken }, res);
    });
    assert.equal(ownerSubOk.ok, true);

    const saveTgRes = await (
      await fetch(`${SERVER_URL}/api/admin/superadmin-alerts/telegram`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          telegramBotToken: '123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ7890',
          telegramChatId: '987654321',
          enabled: false, // paused during offline unit test so no external HTTP call fires
        }),
      })
    ).json();
    assert.equal(saveTgRes.ok, true);
    assert.equal(saveTgRes.telegram.configured, true);
    assert.equal(saveTgRes.telegram.enabled, false);
    assert.equal(saveTgRes.telegram.botTokenMasked, '***7890');
    assert.equal(JSON.stringify(saveTgRes).includes('ABCDEFGHIJKLMNOPQRSTUVWXYZ'), false);

    const alertPushPromise = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Super Admin did not receive live player online alert')), 3000);
      spectateSock.on('superadmin_player_online', (evt) => {
        if (evt?.alert?.playerId === 'TEST00') {
          clearTimeout(t);
          resolve(evt.alert);
        }
      });
    });

    // Repeat sync for rahulId within 2 min cooldown should NOT duplicate alert
    const beforeCountRes = await (
      await fetch(`${SERVER_URL}/api/admin/superadmin-alerts`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    ).json();
    const rahulBeforeCount = (beforeCountRes.alerts || []).filter((a) => a.playerId === rahulId).length;
    assert.equal(rahulBeforeCount, 1);

    const syncRes = await (
      await fetch(`${SERVER_URL}/api/player/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: rahulId, country: 'IN' }),
      })
    ).json();
    assert.equal(syncRes.ok, true);

    const testPushRes = await (
      await fetch(`${SERVER_URL}/api/admin/superadmin-alerts/test`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({}),
      })
    ).json();
    assert.equal(testPushRes.ok, true);
    assert.equal(testPushRes.telegramResult.skipped, true);

    const pushedAlert = await alertPushPromise;
    assert.equal(pushedAlert.playerId, 'TEST00');

    const ownerAlertsList = await (
      await fetch(`${SERVER_URL}/api/admin/superadmin-alerts`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    ).json();
    assert.equal(ownerAlertsList.ok, true);
    assert.equal(ownerAlertsList.alerts.filter((a) => a.playerId === rahulId).length, 1);
    assert.ok(ownerAlertsList.alerts.some((a) => a.playerId === 'TEST00'));
    assert.ok(ownerAlertsList.unreadCount >= 1);

    const markReadRes = await (
      await fetch(`${SERVER_URL}/api/admin/superadmin-alerts/read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({}),
      })
    ).json();
    assert.equal(markReadRes.ok, true);
    assert.equal(markReadRes.unreadCount, 0);

    const clearAlertsRes = await (
      await fetch(`${SERVER_URL}/api/admin/superadmin-alerts`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    ).json();
    assert.equal(clearAlertsRes.ok, true);

    // 10. Super Admin can delete access of BOTH Normal Admin and Moderator immediately
    const delAdmin = await (
      await fetch(`${SERVER_URL}/api/admin/security/moderators/${createNormalAdmin.moderator.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    ).json();
    assert.equal(delAdmin.ok, true);

    const adminAfterDelete = await fetch(`${SERVER_URL}/api/admin/dashboard`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminAfterDelete.status, 401);

    const delMod = await (
      await fetch(`${SERVER_URL}/api/admin/security/moderators/${modCreate.moderator.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    ).json();
    assert.equal(delMod.ok, true);

    const modAfterDelete = await fetch(`${SERVER_URL}/api/admin/dashboard`, {
      headers: { Authorization: `Bearer ${modLogin.token}` },
    });
    assert.equal(modAfterDelete.status, 401);
  } finally {
    spectateSock?.disconnect();
    hostSock?.disconnect();
    guestSock?.disconnect();
    proc.kill();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
