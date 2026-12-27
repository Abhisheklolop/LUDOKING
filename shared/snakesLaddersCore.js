/**
 * Shared Snakes & Ladders (Saap Sidi) Game Engine for Ludo King Royale.
 * Standard 10x10 numbered 1..100 zig-zag board, supporting 2/3/4/6/8 players.
 */
import { getNextTurnColor } from './ludoCore.js';

export const SNAKES_LADDERS_LADDERS = {
  4: 14,
  9: 31,
  20: 38,
  28: 84,
  40: 59,
  51: 67,
  63: 81,
  71: 91,
};

export const SNAKES_LADDERS_SNAKES = {
  17: 7,
  54: 34,
  62: 19,
  64: 60,
  87: 24,
  93: 73,
  95: 75,
  99: 78,
};

/**
 * Converts square number (1..100) to 0..9 [row, col] on the 10x10 board (row 0 = top, row 9 = bottom).
 */
export function getSnakeCellCoords(square) {
  if (!square || square <= 0) {
    return { row: 9.55, col: -0.35 };
  }
  const clamped = Math.max(1, Math.min(100, square));
  const zeroBased = clamped - 1;
  const rowFromBottom = Math.floor(zeroBased / 10);
  const row = 9 - rowFromBottom;
  const offsetInRow = zeroBased % 10;
  const col = rowFromBottom % 2 === 0 ? offsetInRow : 9 - offsetInRow;
  return { row, col };
}

export function createInitialSnakeTokens(activeColors) {
  const tokens = {};
  for (const c of activeColors) {
    tokens[c] = [0]; // single pawn per player starting off-board at 0
  }
  return tokens;
}

export function getSnakeStepPath(fromSquare, landedSquare, finalSquare) {
  const steps = [];
  for (let s = fromSquare + 1; s <= landedSquare; s += 1) {
    steps.push(s);
  }
  if (finalSquare !== landedSquare) {
    steps.push(finalSquare);
  }
  return steps;
}

export function canSnakePlayerMove(colorTokens, diceValue) {
  const raw = Array.isArray(colorTokens) ? colorTokens[0] : colorTokens;
  const pos = Number(raw ?? 0);
  return pos < 100 && pos + diceValue <= 100;
}

/**
 * @param {{ activeColors: any[]; tokens: Record<string, number[]>; color: string; diceValue: number; consecutiveSixes?: number; rankings?: any[] }} params
 */
export function resolveSnakeMove({
  activeColors,
  tokens,
  color,
  diceValue,
  consecutiveSixes = 0,
  rankings = [],
}) {
  const nextTokens = {};
  for (const c of Object.keys(tokens)) {
    nextTokens[c] = [...tokens[c]];
  }

  const fromSquare = Number(nextTokens[color]?.[0] ?? 0);
  const landedSquare = fromSquare + diceValue;

  if (landedSquare > 100) {
    const nextTurnColor = getNextTurnColor(activeColors, color, rankings);
    return {
      tokens: nextTokens,
      fromProgress: fromSquare,
      landedSquare: fromSquare,
      toProgress: fromSquare,
      stepPath: [],
      jumpType: null,
      jumpFrom: null,
      jumpTo: null,
      reachedHome: false,
      rankings: [...rankings],
      gameOver: false,
      grantsBonusTurn: false,
      nextTurnColor,
      nextConsecutiveSixes: 0,
    };
  }

  let finalSquare = landedSquare;
  let jumpType = null;
  let jumpFrom = null;
  let jumpTo = null;

  if (SNAKES_LADDERS_LADDERS[landedSquare]) {
    jumpType = 'ladder';
    jumpFrom = landedSquare;
    jumpTo = SNAKES_LADDERS_LADDERS[landedSquare];
    finalSquare = jumpTo;
  } else if (SNAKES_LADDERS_SNAKES[landedSquare]) {
    jumpType = 'snake';
    jumpFrom = landedSquare;
    jumpTo = SNAKES_LADDERS_SNAKES[landedSquare];
    finalSquare = jumpTo;
  }

  nextTokens[color] = [finalSquare];
  const stepPath = getSnakeStepPath(fromSquare, landedSquare, finalSquare);

  const reachedHome = finalSquare === 100;
  const nextRankings = [...rankings];
  if (reachedHome && !nextRankings.includes(color)) {
    nextRankings.push(color);
  }

  const remaining = activeColors.filter((c) => !nextRankings.includes(c));
  const gameOver = remaining.length <= 1;
  if (gameOver && remaining.length === 1) {
    nextRankings.push(remaining[0]);
  }

  const grantsBonusTurn = !reachedHome && !gameOver && (diceValue === 6 || jumpType === 'ladder');
  const nextTurnColor = grantsBonusTurn
    ? color
    : getNextTurnColor(activeColors, color, nextRankings);

  const nextConsecutiveSixes = grantsBonusTurn && diceValue === 6 ? consecutiveSixes : 0;

  return {
    tokens: nextTokens,
    fromProgress: fromSquare,
    landedSquare,
    toProgress: finalSquare,
    stepPath,
    jumpType,
    jumpFrom,
    jumpTo,
    reachedHome,
    rankings: nextRankings,
    gameOver,
    grantsBonusTurn,
    nextTurnColor,
    nextConsecutiveSixes,
  };
}

/**
 * @param {{ tokens: Record<string, number[]>; color: string; diceValue: number }} params
 */
export function chooseBestSnakeBotMove({ tokens, color, diceValue }) {
  return canSnakePlayerMove(tokens?.[color], diceValue) ? 0 : null;
}
