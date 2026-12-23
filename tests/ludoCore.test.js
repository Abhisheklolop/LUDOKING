import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TURN_DURATION_MS,
  createInitialTokens,
  getActiveColorsForCount,
  getMovableTokenIds,
  getStepPath,
  getTokenGridPos,
  resolveMove,
  rollDiceWithYardAssist,
  toOuterTrackIndex,
} from '../shared/ludoCore.js';

test('turn duration is 15 seconds (15000ms)', () => {
  assert.equal(TURN_DURATION_MS, 15000);
});

test('getStepPath produces box-by-box intermediate steps without direct jump', () => {
  assert.deepEqual(getStepPath(-1, 0), [0]);
  assert.deepEqual(getStepPath(4, 10), [5, 6, 7, 8, 9, 10]);
  assert.deepEqual(getStepPath(50, 56), [51, 52, 53, 54, 55, 56]);
});

test('spawning from yard requires rolling a 6', () => {
  const tokens = [-1, -1, -1, -1];
  assert.deepEqual(getMovableTokenIds(tokens, 5), []);
  assert.deepEqual(getMovableTokenIds(tokens, 6), [0, 1, 2, 3]);
});

test('exact roll is required to enter center home (progress 56)', () => {
  const tokens = [53, 55, 56, -1];
  assert.deepEqual(getMovableTokenIds(tokens, 3), [0]); // 53 + 3 = 56
  assert.deepEqual(getMovableTokenIds(tokens, 4), []); // overshoot blocked
  assert.deepEqual(getMovableTokenIds(tokens, 1), [0, 1]);
});

test('capture sends opponent back to yard and grants bonus turn', () => {
  const activeColors = getActiveColorsForCount(2); // ['blue', 'green']
  const tokens = createInitialTokens(activeColors);
  // Put green at trackIndex 41: green start=13, so progress 28 -> (13+28)%52 = 41 (not safe)
  // Blue start=39, so blue progress 0 -> 39; rolling 2 lands on 41!
  tokens.blue[0] = 0;
  tokens.green[0] = 28;
  assert.equal(toOuterTrackIndex('green', 28), 41);

  const res = resolveMove({
    activeColors,
    tokens,
    color: 'blue',
    tokenIndex: 0,
    diceValue: 2,
    consecutiveSixes: 0,
    rankings: [],
  });

  assert.equal(res.captures.length, 1);
  assert.equal(res.captures[0].color, 'green');
  assert.equal(res.tokens.green[0], -1);
  assert.equal(res.grantsBonusTurn, true);
  assert.equal(res.nextTurnColor, 'blue');
});

test('safe star squares protect opponent corks from capture', () => {
  const activeColors = getActiveColorsForCount(2); // ['blue', 'green']
  const tokens = createInitialTokens(activeColors);
  // Track index 47 is a star safe cell: blue progress 8 -> 47; green progress 34 -> (13+34)%52 = 47
  tokens.blue[0] = 3;
  tokens.green[0] = 34;

  const res = resolveMove({
    activeColors,
    tokens,
    color: 'blue',
    tokenIndex: 0,
    diceValue: 5,
    consecutiveSixes: 0,
    rankings: [],
  });

  assert.equal(res.captures.length, 0);
  assert.equal(res.tokens.green[0], 34);
  assert.equal(res.grantsBonusTurn, false);
  assert.equal(res.nextTurnColor, 'green');
});

test('home stretch coordinates lead cleanly toward center 3x3', () => {
  const redLast = getTokenGridPos('red', 0, 55);
  assert.deepEqual({ row: redLast.row, col: redLast.col }, { row: 7, col: 5 });
  const blueLast = getTokenGridPos('blue', 0, 55);
  assert.deepEqual({ row: blueLast.row, col: blueLast.col }, { row: 9, col: 7 });
});

test('rollDiceWithYardAssist stays natural for 10+ rolls then rescues unlucky players', () => {
  let dryRolls = 0;
  // First 10 rolls stay pure natural when randomFloatFn >= 0.3 and randomIntFn returns 3
  for (let i = 0; i < 10; i += 1) {
    const res = rollDiceWithYardAssist({
      colorTokens: [-1, -1, -1, -1],
      dryRolls,
      consecutiveSixes: 0,
      randomIntFn: () => 3,
      randomFloatFn: () => 0.9,
    });
    assert.equal(res.roll, 3);
    dryRolls = res.nextDryRolls;
  }
  assert.equal(dryRolls, 10);

  // 11th roll gentle assist triggers a 6 when randomFloatFn < 0.3
  const eleventhAssist = rollDiceWithYardAssist({
    colorTokens: [-1, -1, -1, -1],
    dryRolls: 10,
    consecutiveSixes: 0,
    randomIntFn: () => 1,
    randomFloatFn: () => 0.2,
  });
  assert.equal(eleventhAssist.roll, 6);
  assert.equal(eleventhAssist.nextDryRolls, 0);

  // 12th roll (dryRolls >= 11) rescues with a guaranteed 6 and resets dryRolls
  const twelfth = rollDiceWithYardAssist({
    colorTokens: [-1, -1, -1, -1],
    dryRolls: 11,
    consecutiveSixes: 0,
    randomIntFn: () => 2,
    randomFloatFn: () => 0.9,
  });
  assert.equal(twelfth.roll, 6);
  assert.equal(twelfth.nextDryRolls, 0);

  // Once a cork is active on board, rolls stay pure natural without forcing 6
  const withActiveCork = rollDiceWithYardAssist({
    colorTokens: [5, -1, -1, -1],
    dryRolls: 11,
    consecutiveSixes: 0,
    randomIntFn: () => 2,
  });
  assert.equal(withActiveCork.roll, 2);
  assert.equal(withActiveCork.nextDryRolls, 0);
});
