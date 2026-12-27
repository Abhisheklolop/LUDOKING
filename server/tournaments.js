import crypto from 'node:crypto';

export const VALID_TOURNAMENT_SIZES = [8, 16, 32, 64];
export const VALID_TOURNAMENT_FORMATS = ['daily', 'knockout', 'weekly', 'friends'];
export const VALID_WIN_RULES = ['winner', 'most_cuts', 'fastest_home', 'highest_points'];

export function getRoundLabel(playerCountInRound) {
  if (playerCountInRound <= 2) return 'Final';
  if (playerCountInRound <= 4) return 'Semifinal';
  if (playerCountInRound <= 8) return 'Quarterfinal';
  if (playerCountInRound <= 16) return 'Round of 16';
  if (playerCountInRound <= 32) return 'Round of 32';
  return 'Round of 64';
}

export function buildDefaultPrizes(maxPlayers = 32) {
  const map = {
    8: { first: 500, second: 250, third: 100 },
    16: { first: 1500, second: 800, third: 400 },
    32: { first: 5000, second: 3000, third: 1500 },
    64: { first: 10000, second: 5000, third: 2500 },
  };
  const tier = map[maxPlayers] || map[32];
  return {
    first: {
      coins: tier.first,
      badge: 'Royal Champion',
      trophy: 3,
      goldenDice: true,
      titleDays: 30,
      exclusiveAvatarId: null,
    },
    second: {
      coins: tier.second,
      badge: 'Royal Master',
      trophy: 2,
    },
    third: {
      coins: tier.third,
      badge: 'Royal Star',
      trophy: 1,
    },
  };
}

export function generateTournamentInviteCode() {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = 'T-';
  for (let i = 0; i < 5; i += 1) {
    code += chars[crypto.randomInt(0, chars.length)];
  }
  return code;
}

export function buildRoundMatches(participantIds, roundNumber) {
  const list = [...participantIds];
  const matches = [];
  const label = getRoundLabel(list.length);
  for (let i = 0; i < list.length; i += 2) {
    const p1 = list[i];
    const p2 = list[i + 1] || null;
    matches.push({
      id: `tm_${roundNumber}_${Math.floor(i / 2) + 1}_${crypto.randomBytes(2).toString('hex')}`,
      round: roundNumber,
      roundLabel: label,
      playerIds: p2 ? [p1, p2] : [p1],
      roomCode: null,
      status: p2 ? 'pending' : 'completed',
      winnerId: p2 ? null : p1,
      loserIds: [],
      verifiedBy: p2 ? null : 'bye',
      finishedAt: p2 ? null : Date.now(),
    });
  }
  return matches;
}

export function evaluateTournamentWinner({ tournament, match, room }) {
  if (!room || !Array.isArray(room.players)) return null;
  const humans = room.players.filter((p) => !p.isBot && (!match?.playerIds || match.playerIds.includes(p.playerId)));
  if (humans.length === 0) return null;

  const rule = tournament?.winRule || 'winner';
  if (rule === 'most_cuts') {
    const sorted = [...humans].sort((a, b) => (b.cuts || 0) - (a.cuts || 0));
    if ((sorted[0]?.cuts || 0) > (sorted[1]?.cuts || 0)) {
      return sorted[0].playerId;
    }
  } else if (rule === 'highest_points') {
    const scoreOf = (p) => {
      const toks = room.tokens?.[p.color] || [];
      const tokSum = toks.reduce((acc, v) => acc + Math.max(0, Number(v || 0)), 0);
      return tokSum + (p.cuts || 0) * 15;
    };
    const sorted = [...humans].sort((a, b) => scoreOf(b) - scoreOf(a));
    if (scoreOf(sorted[0]) > scoreOf(sorted[1])) {
      return sorted[0].playerId;
    }
  }

  const firstRankColor = Array.isArray(room.rankings) ? room.rankings[0] : null;
  const rankWinner = humans.find((p) => p.color === firstRankColor);
  return rankWinner?.playerId || humans[0].playerId;
}

export async function createTournamentRecord(db, payload, actorName) {
  const maxPlayers = VALID_TOURNAMENT_SIZES.includes(Number(payload?.maxPlayers))
    ? Number(payload.maxPlayers)
    : 16;
  const format = VALID_TOURNAMENT_FORMATS.includes(String(payload?.format))
    ? String(payload.format)
    : 'knockout';
  const gameType = payload?.gameType === 'snakes' ? 'snakes' : 'ludo';
  const winRule = VALID_WIN_RULES.includes(String(payload?.winRule))
    ? String(payload.winRule)
    : 'winner';
  const entryFee = Math.max(0, Math.min(50000, Math.trunc(Number(payload?.entryFee || 0))));
  const name = String(payload?.name || `${format.toUpperCase()} Cup`).trim().slice(0, 60) || 'Royal Cup';
  const defaults = buildDefaultPrizes(maxPlayers);

  const firstCoins = Math.max(100, Math.trunc(Number(payload?.firstCoins ?? defaults.first.coins)));
  const secondCoins = Math.max(0, Math.trunc(Number(payload?.secondCoins ?? defaults.second.coins)));
  const thirdCoins = Math.max(0, Math.trunc(Number(payload?.thirdCoins ?? defaults.third.coins)));

  const tournament = {
    id: `tour_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    name,
    gameType,
    format,
    maxPlayers,
    entryFee,
    winRule,
    inviteCode: format === 'friends' ? generateTournamentInviteCode() : null,
    status: 'upcoming', // 'upcoming' | 'live' | 'paused' | 'completed' | 'cancelled'
    locked: false, // becomes locked as soon as first participant registers
    rewardsDistributed: false,
    createdBy: actorName || 'Admin',
    createdAt: Date.now(),
    startsAt: Number(payload?.startsAt || Date.now() + 10 * 60 * 1000),
    participants: [], // [{ playerId, name, avatar, joinedAt, disqualified, paidFee }]
    currentRound: 0,
    matches: [], // bracket matches across rounds
    winners: null, // { firstId, secondId, thirdId }
    notes: [],
  };
  tournament.prizes = {
    first: {
      coins: firstCoins,
      badge: String(payload?.firstBadge || defaults.first.badge).slice(0, 32),
      trophy: 3,
      goldenDice: payload?.goldenDice !== false,
      titleDays: Number(payload?.titleDays ?? 30),
      exclusiveAvatarId: payload?.exclusiveAvatarId ? String(payload.exclusiveAvatarId) : null,
    },
    second: {
      coins: secondCoins,
      badge: String(payload?.secondBadge || defaults.second.badge).slice(0, 32),
      trophy: 2,
    },
    third: {
      coins: thirdCoins,
      badge: String(payload?.thirdBadge || defaults.third.badge).slice(0, 32),
      trophy: 1,
    },
  };

  db.state.tournaments.unshift(tournament);
  if (db.state.tournaments.length > 80) {
    db.state.tournaments = db.state.tournaments.slice(0, 80);
  }
  await db.saveKey('tournaments');
  return tournament;
}

export async function advanceRoundIfReady(db, tournament) {
  if (!tournament || tournament.status !== 'live') return false;
  const roundMatches = (tournament.matches || []).filter((m) => m.round === tournament.currentRound);
  if (roundMatches.length === 0 || roundMatches.some((m) => m.status !== 'completed')) {
    return false;
  }

  const winners = roundMatches.map((m) => m.winnerId).filter(Boolean);
  if (winners.length <= 1) {
    const championId = winners[0] || null;
    const finalMatch = roundMatches[0];
    const runnerUpId =
      finalMatch?.playerIds?.find((id) => id !== championId) || null;
    const semiMatches = (tournament.matches || []).filter((m) => m.round === tournament.currentRound - 1);
    const semiLosers = semiMatches
      .flatMap((m) => (m.playerIds || []).filter((id) => id !== m.winnerId))
      .filter((id) => id !== championId && id !== runnerUpId);

    tournament.status = 'completed';
    tournament.completedAt = Date.now();
    tournament.winners = {
      firstId: championId,
      secondId: runnerUpId,
      thirdId: semiLosers[0] || null,
    };
    await distributeTournamentRewards(db, tournament);
    return true;
  }

  tournament.currentRound += 1;
  const nextMatches = buildRoundMatches(winners, tournament.currentRound);
  tournament.matches.push(...nextMatches);
  await db.saveKey('tournaments');
  return true;
}

export async function distributeTournamentRewards(db, tournament) {
  if (!tournament || tournament.rewardsDistributed || !tournament.winners) return false;
  const { firstId, secondId, thirdId } = tournament.winners;
  const placements = [
    { pid: firstId, tier: tournament.prizes?.first, rank: 1 },
    { pid: secondId, tier: tournament.prizes?.second, rank: 2 },
    { pid: thirdId, tier: tournament.prizes?.third, rank: 3 },
  ];

  for (const item of placements) {
    if (!item.pid || !item.tier) continue;
    const pl = db.getPlayer(item.pid);
    if (!pl) continue;
    const coinGain = Math.max(0, Number(item.tier.coins || 0));
    const badges = Array.isArray(pl.badges) ? [...pl.badges] : [];
    if (item.tier.badge && !badges.includes(item.tier.badge)) {
      badges.push(item.tier.badge);
    }
    const ownedAvatars = Array.isArray(pl.ownedAvatars) ? [...pl.ownedAvatars] : [];
    if (item.rank === 1 && item.tier.exclusiveAvatarId && !ownedAvatars.includes(item.tier.exclusiveAvatarId)) {
      ownedAvatars.push(item.tier.exclusiveAvatarId);
    }
    const titleUntil =
      item.rank === 1 && item.tier.titleDays
        ? Math.max(Number(pl.championTitleUntil || 0), Date.now()) + Number(item.tier.titleDays) * 86400000
        : pl.championTitleUntil ?? null;

    await db.upsertPlayer(item.pid, {
      coins: (pl.coins || 0) + coinGain,
      trophies: (pl.trophies || 0) + Number(item.tier.trophy || 1),
      badges,
      ownedAvatars,
      goldenDiceUnlocked: Boolean(pl.goldenDiceUnlocked || (item.rank === 1 && item.tier.goldenDice)),
      championTitleUntil: titleUntil,
    });
    if (coinGain > 0) {
      await db.addTransaction({
        playerId: item.pid,
        amount: coinGain,
        reason: `Tournament #${item.rank} Prize (${tournament.name})`,
        actor: 'system',
      });
    }
  }

  tournament.rewardsDistributed = true;
  await db.saveKey('tournaments');
  return true;
}
