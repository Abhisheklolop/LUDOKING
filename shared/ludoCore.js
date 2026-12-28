/**
 * Shared Ludo Game Engine (used by both Node.js multiplayer server and React client).
 * Standard 15x15 Ludo King board layout:
 *   Top-Left = Red | Top-Right = Green | Bottom-Right = Yellow | Bottom-Left = Blue
 */

export const COLORS = ['blue', 'red', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan'];

export const COLOR_META = {
  red: {
    name: 'Red',
    hex: '#ef233c',
    darkHex: '#b91c1c',
    lightHex: '#fecdd3',
    startTrackIndex: 0,
  },
  green: {
    name: 'Green',
    hex: '#16a34a',
    darkHex: '#15803d',
    lightHex: '#bbf7d0',
    startTrackIndex: 13,
  },
  yellow: {
    name: 'Yellow',
    hex: '#eab308',
    darkHex: '#ca8a04',
    lightHex: '#fef08a',
    startTrackIndex: 26,
  },
  blue: {
    name: 'Blue',
    hex: '#2563eb',
    darkHex: '#1d4ed8',
    lightHex: '#bfdbfe',
    startTrackIndex: 39,
  },
  purple: {
    name: 'Purple',
    hex: '#9333ea',
    darkHex: '#6b21a8',
    lightHex: '#e9d5ff',
    startTrackIndex: 26,
  },
  orange: {
    name: 'Orange',
    hex: '#f97316',
    darkHex: '#c2410c',
    lightHex: '#fed7aa',
    startTrackIndex: 65,
  },
  pink: {
    name: 'Pink',
    hex: '#ec4899',
    darkHex: '#9d174d',
    lightHex: '#fbcfe8',
    startTrackIndex: 52,
  },
  cyan: {
    name: 'Cyan',
    hex: '#06b6d4',
    darkHex: '#0e7490',
    lightHex: '#a5f3fc',
    startTrackIndex: 91,
  },
};

export const ARM_ORDER_6 = ['red', 'purple', 'green', 'yellow', 'orange', 'blue'];
export const ARM_ORDER_8 = ['red', 'purple', 'green', 'pink', 'yellow', 'orange', 'blue', 'cyan'];

export function getBoardMetrics(activeColors) {
  const list = Array.isArray(activeColors) ? activeColors : [];
  const is8 = list.length > 6 || list.includes('pink') || list.includes('cyan');
  const is6 = !is8 && (list.length > 4 || list.includes('purple') || list.includes('orange'));
  if (!is6 && !is8) {
    return {
      armCount: 4,
      armOrder: ['red', 'green', 'yellow', 'blue'],
      trackLength: 52,
      outerEnd: 50,
      stretchStart: 51,
      stretchEnd: 55,
      homeProgress: 56,
      safeTrackIndices: SAFE_TRACK_INDICES,
    };
  }
  const armCount = is8 ? 8 : 6;
  const armOrder = is8 ? ARM_ORDER_8 : ARM_ORDER_6;
  const trackLength = armCount * 13;
  const safeSet = new Set();
  for (let arm = 0; arm < armCount; arm += 1) {
    safeSet.add(arm * 13);
    safeSet.add(arm * 13 + 8);
  }
  return {
    armCount,
    armOrder,
    trackLength,
    outerEnd: trackLength - 2,
    stretchStart: trackLength - 1,
    stretchEnd: trackLength + 3,
    homeProgress: trackLength + 4,
    safeTrackIndices: safeSet,
  };
}

// 52 outer track cells [row, col] in 0..14 grid coordinates (clockwise from Red Start)
export const OUTER_TRACK = [
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5], // 0..4 (Red start = 0)
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6], // 5..10 (Star = 8)
  [0, 7], [0, 8], // 11..12
  [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], // 13..17 (Green start = 13)
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14], // 18..23 (Star = 21)
  [7, 14], [8, 14], // 24..25
  [8, 13], [8, 12], [8, 11], [8, 10], [8, 9], // 26..30 (Yellow start = 26)
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8], // 31..36 (Star = 34)
  [14, 7], [14, 6], // 37..38
  [13, 6], [12, 6], [11, 6], [10, 6], [9, 6], // 39..43 (Blue start = 39)
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0], // 44..49 (Star = 47)
  [7, 0], [6, 0], // 50..51
];

// Colored home stretch cells (progress 51..55) for each color
export const HOME_STRETCH = {
  red: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  green: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  yellow: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
  blue: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
};

// Center finished triangle anchors (progress === 56)
export const HOME_FINISH_POS = {
  red: [7, 6.18],
  green: [6.18, 7],
  yellow: [7, 7.82],
  blue: [7.82, 7],
};

// Home yard circle centers (progress === -1) in 0..14 cell-index coordinates
export const YARD_SLOTS = {
  red: [
    [1.55, 1.55],
    [1.55, 3.45],
    [3.45, 1.55],
    [3.45, 3.45],
  ],
  green: [
    [1.55, 10.55],
    [1.55, 12.45],
    [3.45, 10.55],
    [3.45, 12.45],
  ],
  yellow: [
    [10.55, 10.55],
    [10.55, 12.45],
    [12.45, 10.55],
    [12.45, 12.45],
  ],
  blue: [
    [10.55, 1.55],
    [10.55, 3.45],
    [12.45, 1.55],
    [12.45, 3.45],
  ],
};

// 8 safe squares on the 52-cell outer track (4 colored starts + 4 stars)
export const SAFE_TRACK_INDICES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
export const STAR_TRACK_INDICES = new Set([8, 21, 34, 47]);
export const START_TRACK_COLORS = {
  0: 'red',
  13: 'green',
  26: 'yellow',
  39: 'blue',
};

export const TURN_DURATION_MS = 15000; // 15 seconds per player turn

export function getActiveColorsForCount(playerCount) {
  if (playerCount === 2) return ['blue', 'green'];
  if (playerCount === 3) return ['blue', 'red', 'green'];
  if (playerCount === 6) return ['blue', 'red', 'purple', 'green', 'yellow', 'orange'];
  if (playerCount === 8) return ['blue', 'red', 'purple', 'green', 'pink', 'yellow', 'orange', 'cyan'];
  return ['blue', 'red', 'green', 'yellow'];
}

export function toOuterTrackIndex(color, progress, activeColors) {
  const metrics = getBoardMetrics(activeColors);
  if (progress < 0 || progress > metrics.outerEnd) return null;
  const start =
    metrics.armCount === 4
      ? COLOR_META[color]?.startTrackIndex ?? 0
      : Math.max(0, metrics.armOrder.indexOf(color)) * 13;
  return (start + progress) % metrics.trackLength;
}

export function getTokenGridPos(color, tokenIndex, progress) {
  if (progress === -1) {
    const [row, col] = YARD_SLOTS[color][tokenIndex];
    return { row, col, zone: 'yard' };
  }
  if (progress >= 0 && progress <= 50) {
    const idx = toOuterTrackIndex(color, progress);
    const [row, col] = OUTER_TRACK[idx];
    return { row, col, zone: 'track', trackIndex: idx };
  }
  if (progress >= 51 && progress <= 55) {
    const [row, col] = HOME_STRETCH[color][progress - 51];
    return { row, col, zone: 'stretch' };
  }
  const [row, col] = HOME_FINISH_POS[color];
  return { row, col, zone: 'home' };
}

/**
 * Returns the ordered sequence of progress values for step-by-step box-by-box animation.
 * No direct jump!
 */
export function getStepPath(fromProgress, toProgress) {
  if (fromProgress === -1 && toProgress === 0) {
    return [0];
  }
  if (toProgress <= fromProgress) return [];
  const steps = [];
  for (let p = fromProgress + 1; p <= toProgress; p += 1) {
    steps.push(p);
  }
  return steps;
}

export function createInitialTokens(activeColors) {
  const tokens = {};
  for (const color of activeColors) {
    tokens[color] = [-1, -1, -1, -1];
  }
  return tokens;
}

export function getMovableTokenIds(colorTokens, diceValue, activeColors) {
  if (!colorTokens || !diceValue) return [];
  const { homeProgress } = getBoardMetrics(activeColors);
  const movable = [];
  for (let i = 0; i < colorTokens.length; i += 1) {
    const p = colorTokens[i];
    if (p === -1) {
      if (diceValue === 6) movable.push(i);
    } else if (p < homeProgress && p + diceValue <= homeProgress) {
      movable.push(i);
    }
  }
  return movable;
}

export function getNextTurnColor(activeColors, currentColor, rankings) {
  const finishedSet = new Set(rankings);
  const idx = activeColors.indexOf(currentColor);
  for (let offset = 1; offset <= activeColors.length; offset += 1) {
    const candidate = activeColors[(idx + offset) % activeColors.length];
    if (!finishedSet.has(candidate)) {
      return candidate;
    }
  }
  return currentColor;
}

/**
 * Applies a token move and returns a pure transition descriptor for both server & client.
 */
export function resolveMove({
  activeColors,
  tokens,
  color,
  tokenIndex,
  diceValue,
  consecutiveSixes,
  rankings,
}) {
  const metrics = getBoardMetrics(activeColors);
  const nextTokens = {};
  for (const c of Object.keys(tokens)) {
    nextTokens[c] = [...tokens[c]];
  }

  const fromProgress = nextTokens[color][tokenIndex];
  const toProgress = fromProgress === -1 ? 0 : fromProgress + diceValue;
  const stepPath = getStepPath(fromProgress, toProgress);

  nextTokens[color][tokenIndex] = toProgress;

  const captures = [];
  if (toProgress >= 0 && toProgress <= metrics.outerEnd) {
    const landingTrackIdx = toOuterTrackIndex(color, toProgress, activeColors);
    if (!metrics.safeTrackIndices.has(landingTrackIdx)) {
      for (const oppColor of activeColors) {
        if (oppColor === color) continue;
        for (let i = 0; i < 4; i += 1) {
          const oppProg = nextTokens[oppColor][i];
          if (oppProg >= 0 && oppProg <= metrics.outerEnd) {
            if (toOuterTrackIndex(oppColor, oppProg, activeColors) === landingTrackIdx) {
              nextTokens[oppColor][i] = -1;
              captures.push({ color: oppColor, tokenIndex: i, trackIndex: landingTrackIdx });
            }
          }
        }
      }
    }
  }

  const reachedHome = toProgress === metrics.homeProgress;
  const nextRankings = [...rankings];
  const playerFinishedAll = nextTokens[color].every((p) => p === metrics.homeProgress);
  if (playerFinishedAll && !nextRankings.includes(color)) {
    nextRankings.push(color);
  }

  const remainingPlayers = activeColors.filter((c) => !nextRankings.includes(c));
  const gameOver = remainingPlayers.length <= 1;
  if (gameOver && remainingPlayers.length === 1) {
    nextRankings.push(remainingPlayers[0]);
  }

  const grantsBonusTurn =
    !playerFinishedAll &&
    !gameOver &&
    (diceValue === 6 || captures.length > 0 || reachedHome);

  const nextTurnColor = grantsBonusTurn
    ? color
    : getNextTurnColor(activeColors, color, nextRankings);

  const nextConsecutiveSixes = grantsBonusTurn && diceValue === 6 ? consecutiveSixes : 0;

  return {
    tokens: nextTokens,
    fromProgress,
    toProgress,
    stepPath,
    captures,
    reachedHome,
    playerFinishedAll,
    rankings: nextRankings,
    gameOver,
    grantsBonusTurn,
    nextTurnColor,
    nextConsecutiveSixes,
  };
}

/**
 * Smart Bot AI that plays like a real strategic Ludo player (supports 2/3/4/6/8P).
 */
export function chooseBestBotMove({ activeColors, tokens, color, diceValue }) {
  const movable = getMovableTokenIds(tokens[color], diceValue, activeColors);
  if (movable.length === 0) return null;
  if (movable.length === 1) return movable[0];

  const metrics = getBoardMetrics(activeColors);
  let bestIndex = movable[0];
  let bestScore = -Infinity;

  for (const idx of movable) {
    const fromP = tokens[color][idx];
    const toP = fromP === -1 ? 0 : fromP + diceValue;
    let score = 0;

    if (toP === metrics.homeProgress) score += 140;
    else if (fromP <= metrics.outerEnd && toP >= metrics.stretchStart) score += 65;

    if (fromP === -1 && toP === 0) score += 75;

    if (toP >= 0 && toP <= metrics.outerEnd) {
      const targetTrack = toOuterTrackIndex(color, toP, activeColors);
      if (!metrics.safeTrackIndices.has(targetTrack)) {
        for (const opp of activeColors) {
          if (opp === color) continue;
          const oppTokens = tokens[opp] || [];
          for (const op of oppTokens) {
            if (
              op >= 0 &&
              op <= metrics.outerEnd &&
              toOuterTrackIndex(opp, op, activeColors) === targetTrack
            ) {
              score += 120 + op * 0.6;
            }
          }
        }
      } else {
        score += 36;
      }

      if (fromP >= 0 && fromP <= metrics.outerEnd) {
        const fromTrack = toOuterTrackIndex(color, fromP, activeColors);
        if (metrics.safeTrackIndices.has(fromTrack)) {
          score -= 18;
        } else {
          for (const opp of activeColors) {
            if (opp === color) continue;
            for (const op of tokens[opp] || []) {
              if (op >= 0 && op <= metrics.outerEnd) {
                const oppTrack = toOuterTrackIndex(opp, op, activeColors);
                const dist = (fromTrack - oppTrack + metrics.trackLength) % metrics.trackLength;
                if (dist >= 1 && dist <= 6) {
                  score += 30;
                }
              }
            }
          }
        }
      }
    }

    score += toP * 0.45 + Math.random() * 2;

    if (score > bestScore) {
      bestScore = score;
      bestIndex = idx;
    }
  }

  return bestIndex;
}

export function hasNoActiveCorkOnBoard(colorTokens, activeColors) {
  if (!Array.isArray(colorTokens) || colorTokens.length === 0) return false;
  const { homeProgress } = getBoardMetrics(activeColors);
  const hasYardToken = colorTokens.some((p) => p === -1);
  if (!hasYardToken) return false;
  return colorTokens.every((p) => p === -1 || p >= homeProgress);
}

/**
 * Fair, unbiased 1-6 dice roll for everyone (human & bot equally):
 * - 100% pure random 1-6 whenever at least 1 cork is active on the board, or for the first 6 rolls.
 * - If ALL un-finished corks remain trapped in the yard with no 6 for 6+ consecutive rolls,
 *   gently increases the 6 probability and guarantees a 6 by the 9th roll (dryRolls >= 8)
 *   so no player gets permanently stuck at 0 corks while opponents bring all 4 out.
 * @param {{ colorTokens?: number[], activeColors?: string[], dryRolls?: number, consecutiveSixes?: number, randomIntFn?: () => number }} [opts]
 */
export function rollDiceWithYardAssist({
  colorTokens,
  activeColors,
  dryRolls = 0,
  consecutiveSixes = 0,
  randomIntFn = () => Math.floor(Math.random() * 6) + 1,
} = {}) {
  let roll = randomIntFn();
  const trappedInYard = hasNoActiveCorkOnBoard(colorTokens, activeColors);

  if (!trappedInYard) {
    return { roll, nextDryRolls: 0 };
  }

  if (roll !== 6 && consecutiveSixes < 2) {
    if (dryRolls >= 8) {
      roll = 6;
    } else if (dryRolls === 7 && randomIntFn() <= 3) {
      roll = 6;
    } else if (dryRolls === 6 && randomIntFn() <= 2) {
      roll = 6;
    }
  }

  return {
    roll,
    nextDryRolls: roll === 6 ? 0 : dryRolls + 1,
  };
}
