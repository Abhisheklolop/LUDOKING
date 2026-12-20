/**
 * Shared Ludo Game Engine (used by both Node.js multiplayer server and React client).
 * Standard 15x15 Ludo King board layout:
 *   Top-Left = Red | Top-Right = Green | Bottom-Right = Yellow | Bottom-Left = Blue
 */

export const COLORS = ['blue', 'red', 'green', 'yellow'];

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
};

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
  return ['blue', 'red', 'green', 'yellow'];
}

export function toOuterTrackIndex(color, progress) {
  if (progress < 0 || progress > 50) return null;
  const start = COLOR_META[color].startTrackIndex;
  return (start + progress) % 52;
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

export function getMovableTokenIds(colorTokens, diceValue) {
  if (!colorTokens || !diceValue) return [];
  const movable = [];
  for (let i = 0; i < colorTokens.length; i += 1) {
    const p = colorTokens[i];
    if (p === -1) {
      if (diceValue === 6) movable.push(i);
    } else if (p < 56 && p + diceValue <= 56) {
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
  const nextTokens = {};
  for (const c of Object.keys(tokens)) {
    nextTokens[c] = [...tokens[c]];
  }

  const fromProgress = nextTokens[color][tokenIndex];
  const toProgress = fromProgress === -1 ? 0 : fromProgress + diceValue;
  const stepPath = getStepPath(fromProgress, toProgress);

  nextTokens[color][tokenIndex] = toProgress;

  const captures = [];
  if (toProgress >= 0 && toProgress <= 50) {
    const landingTrackIdx = toOuterTrackIndex(color, toProgress);
    if (!SAFE_TRACK_INDICES.has(landingTrackIdx)) {
      for (const oppColor of activeColors) {
        if (oppColor === color) continue;
        for (let i = 0; i < 4; i += 1) {
          const oppProg = nextTokens[oppColor][i];
          if (oppProg >= 0 && oppProg <= 50) {
            if (toOuterTrackIndex(oppColor, oppProg) === landingTrackIdx) {
              nextTokens[oppColor][i] = -1;
              captures.push({ color: oppColor, tokenIndex: i, trackIndex: landingTrackIdx });
            }
          }
        }
      }
    }
  }

  const reachedHome = toProgress === 56;
  const nextRankings = [...rankings];
  const playerFinishedAll = nextTokens[color].every((p) => p === 56);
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
 * Smart Bot AI that plays like a real strategic Ludo player.
 */
export function chooseBestBotMove({ activeColors, tokens, color, diceValue }) {
  const movable = getMovableTokenIds(tokens[color], diceValue);
  if (movable.length === 0) return null;
  if (movable.length === 1) return movable[0];

  let bestIndex = movable[0];
  let bestScore = -Infinity;

  for (const idx of movable) {
    const fromP = tokens[color][idx];
    const toP = fromP === -1 ? 0 : fromP + diceValue;
    let score = 0;

    // 1. Entering center home is top priority
    if (toP === 56) score += 140;
    // 2. Entering private home stretch safely
    else if (fromP <= 50 && toP >= 51) score += 65;

    // 3. Leaving yard on 6
    if (fromP === -1 && toP === 0) score += 75;

    // 4. Capturing an opponent
    if (toP >= 0 && toP <= 50) {
      const targetTrack = toOuterTrackIndex(color, toP);
      if (!SAFE_TRACK_INDICES.has(targetTrack)) {
        for (const opp of activeColors) {
          if (opp === color) continue;
          const oppTokens = tokens[opp] || [];
          for (const op of oppTokens) {
            if (op >= 0 && op <= 50 && toOuterTrackIndex(opp, op) === targetTrack) {
              score += 120 + op * 0.6; // capturing advanced opponent is even sweeter
            }
          }
        }
      } else {
        score += 36; // safe star / start cell
      }

      // Check if moving away from danger
      if (fromP >= 0 && fromP <= 50) {
        const fromTrack = toOuterTrackIndex(color, fromP);
        if (SAFE_TRACK_INDICES.has(fromTrack)) {
          score -= 18; // prefer keeping tokens on safe squares unless capturing/entering home
        } else {
          for (const opp of activeColors) {
            if (opp === color) continue;
            for (const op of tokens[opp] || []) {
              if (op >= 0 && op <= 50) {
                const oppTrack = toOuterTrackIndex(opp, op);
                const dist = (fromTrack - oppTrack + 52) % 52;
                if (dist >= 1 && dist <= 6) {
                  score += 30; // escape danger!
                }
              }
            }
          }
        }
      }
    }

    // 5. General progress incentive
    score += toP * 0.45 + Math.random() * 2;

    if (score > bestScore) {
      bestScore = score;
      bestIndex = idx;
    }
  }

  return bestIndex;
}

export function hasNoActiveCorkOnBoard(colorTokens) {
  if (!Array.isArray(colorTokens) || colorTokens.length === 0) return false;
  const hasYardToken = colorTokens.some((p) => p === -1);
  if (!hasYardToken) return false;
  return colorTokens.every((p) => p === -1 || p === 56);
}

/**
 * Guarantees a 6 arrives within 4-5 rolls whenever all unfinished corks for a player
 * remain inside the yard (no active cork out on the board), while preserving normal rules.
 */
export function rollDiceWithYardAssist({
  colorTokens,
  dryRolls = 0,
  consecutiveSixes = 0,
  randomIntFn = () => Math.floor(Math.random() * 6) + 1,
  randomFloatFn = () => Math.random(),
}) {
  const noActive = hasNoActiveCorkOnBoard(colorTokens);
  if (!noActive) {
    return { roll: randomIntFn(), nextDryRolls: 0 };
  }

  if (consecutiveSixes < 2) {
    if (dryRolls >= 4) {
      return { roll: 6, nextDryRolls: 0 };
    }
    if (dryRolls === 3 && randomFloatFn() < 0.55) {
      return { roll: 6, nextDryRolls: 0 };
    }
  }

  const roll = randomIntFn();
  return {
    roll,
    nextDryRolls: roll === 6 ? 0 : dryRolls + 1,
  };
}
