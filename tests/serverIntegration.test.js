import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { io as createClient } from 'socket.io-client';

const TEST_PORT = 3199;
const SERVER_URL = `http://localhost:${TEST_PORT}`;

async function waitForServer(url, timeoutMs = 7000) {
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

test('Security, multiplayer rooms, reconnection auth, WebRTC isolation, and passkey rate limiting', async () => {
  const proc = spawn(process.execPath, ['server/index.js'], {
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      VIDEO_ROOM_PASSKEY: '2007',
      ALLOWED_ORIGINS: `http://localhost:${TEST_PORT}`,
    },
    stdio: 'ignore',
  });

  let c1;
  let c2;
  let outsider;

  try {
    const healthRes = await waitForServer(SERVER_URL);

    // Security headers check
    assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-powered-by'), null);

    c1 = createClient(SERVER_URL, { transports: ['websocket'] });
    c2 = createClient(SERVER_URL, { transports: ['websocket'] });
    outsider = createClient(SERVER_URL, { transports: ['websocket'] });

    await Promise.all([
      new Promise((res) => c1.on('connect', res)),
      new Promise((res) => c2.on('connect', res)),
      new Promise((res) => outsider.on('connect', res)),
    ]);

    // 1. Host creates Friends room & receives private seatToken
    const createRes = await new Promise((res) =>
      c1.emit('create_room', { playerId: 'player_one', name: 'Rohan', maxPlayers: 2 }, res)
    );
    assert.equal(createRes.ok, true);
    assert.ok(createRes.seatToken && createRes.seatToken.length >= 32);
    const code = createRes.room.code;
    assert.equal(code.length, 6);
    // Ensure seatToken is never leaked in serialized players
    assert.equal(createRes.room.players[0].seatToken, undefined);

    // 2. Friend joins room
    const joinRes = await new Promise((res) =>
      c2.emit('join_room', { code, playerId: 'player_two', name: 'Aravind' }, res)
    );
    assert.equal(joinRes.ok, true);
    assert.ok(joinRes.seatToken);
    assert.equal(joinRes.room.players.length, 2);

    // 3. Outsider impersonating player_two without seatToken is blocked
    const hijackRes = await new Promise((res) =>
      outsider.emit('join_room', { code, playerId: 'player_two', seatToken: 'wrong_token' }, res)
    );
    assert.equal(hijackRes.ok, false);

    // 4. Legitimate reconnection with valid seatToken succeeds
    const reconnRes = await new Promise((res) =>
      c2.emit('join_room', { code, playerId: 'player_two', seatToken: joinRes.seatToken }, res)
    );
    assert.equal(reconnRes.ok, true);

    // 5. Start match & verify 15s turnDeadline
    const statePromise = new Promise((res) => {
      c2.on('room_state', (st) => {
        if (st.status === 'playing') res(st);
      });
    });

    await new Promise((res) => c1.emit('start_match', { code, fillWithBots: false }, res));
    const playingState = await statePromise;
    assert.equal(playingState.status, 'playing');
    assert.equal(playingState.turnColor, 'blue');
    const remaining = playingState.turnDeadline - playingState.serverNow;
    assert.ok(remaining >= 14000 && remaining <= 15500, `Expected ~15000ms timer, got ${remaining}`);

    // 6. Outsider cannot trigger rematch or out-of-turn action
    const outsiderRematch = await new Promise((res) =>
      outsider.emit('request_rematch', { code }, res)
    );
    assert.equal(outsiderRematch.ok, false);

    // 7. Chat & Gift broadcast
    const chatPromise = new Promise((res) => c2.once('chat_message', res));
    c1.emit('send_chat', { code, text: 'Good luck friend!' });
    const chatMsg = await chatPromise;
    assert.equal(chatMsg.text, 'Good luck friend!');

    const giftPromise = new Promise((res) => c1.once('gift_popped', res));
    c2.emit('send_gift', { code, toColor: 'blue', emoji: '👑', label: 'King Crown' });
    const giftEvt = await giftPromise;
    assert.equal(giftEvt.emoji, '👑');

    // 8. Scoped WebRTC signaling: outsider cannot relay offer to c2, while c1 in same room can
    let outsiderDelivered = false;
    c2.once('webrtc_offer', () => {
      outsiderDelivered = true;
    });
    outsider.emit('webrtc_offer', { targetSocketId: c2.id, sdp: { type: 'offer', sdp: 'evil' }, code });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(outsiderDelivered, false);

    const validOfferPromise = new Promise((res) => c2.once('webrtc_offer', res));
    c1.emit('webrtc_offer', { targetSocketId: c2.id, sdp: { type: 'offer', sdp: 'v=0' }, code });
    const relayed = await validOfferPromise;
    assert.equal(relayed.fromSocketId, c1.id);

    // 9. Server-controlled dice roll (wrong player c2 cannot roll on blue's turn)
    let c2Rolled = false;
    c1.once('dice_rolled', (evt) => {
      if (evt.color === 'green') c2Rolled = true;
    });
    c2.emit('roll_dice', { code });
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(c2Rolled, false);

    const rollPromise = new Promise((res) => c2.once('dice_rolled', res));
    c1.emit('roll_dice', { code });
    const rollEvt = await rollPromise;
    assert.equal(rollEvt.color, 'blue');
    assert.ok(rollEvt.value >= 1 && rollEvt.value <= 6);

    // 10. Server-side verify_video_passkey & Video Call Room creation/join
    const badVerify = await new Promise((res) =>
      c1.emit('verify_video_passkey', { passkey: '1111' }, res)
    );
    assert.equal(badVerify.ok, false);

    const goodVerify = await new Promise((res) =>
      c1.emit('verify_video_passkey', { passkey: '2007' }, res)
    );
    assert.equal(goodVerify.ok, true);

    const goodVideoCreate = await new Promise((res) =>
      c1.emit('create_room', { playerId: 'vp_one', name: 'Host', roomType: 'video', passkey: '2007', maxPlayers: 2 }, res)
    );
    assert.equal(goodVideoCreate.ok, true);
    assert.equal(goodVideoCreate.room.roomType, 'video');
    const vCode = goodVideoCreate.room.code;
    assert.notEqual(vCode, code); // multiple simultaneous rooms have unique codes

    const noKeyJoin = await new Promise((res) =>
      c2.emit('join_room', { code: vCode, playerId: 'vp_two', name: 'Guest' }, res)
    );
    assert.equal(noKeyJoin.ok, false);
    assert.equal(noKeyJoin.requiresPasskey, true);

    const goodVideoJoin = await new Promise((res) =>
      c2.emit('join_room', { code: vCode, playerId: 'vp_two', name: 'Guest', passkey: '2007' }, res)
    );
    assert.equal(goodVideoJoin.ok, true);

    const camPromise = new Promise((res) => c2.once('peer_camera_update', res));
    c1.emit('camera_state', { code: vCode, isCameraOn: true });
    const camUpd = await camPromise;
    assert.equal(camUpd.isCameraOn, true);

    // 11. Brute-force passkey rate limiting check (after 8 failed attempts per 5 min, further attempts blocked)
    let lockedOut = false;
    for (let i = 0; i < 10; i += 1) {
      const attempt = await new Promise((res) =>
        outsider.emit('verify_video_passkey', { passkey: `000${i}` }, res)
      );
      if (attempt.error && attempt.error.includes('Too many')) {
        lockedOut = true;
        break;
      }
    }
    assert.equal(lockedOut, true);
  } finally {
    c1?.disconnect();
    c2?.disconnect();
    outsider?.disconnect();
    proc.kill();
  }
});
