import React, { useCallback, useEffect, useState } from 'react';
import { Award, Crown, Flame, Lock, Play, RefreshCw, ShieldCheck, Trophy, Users, X } from 'lucide-react';
import type { PlayerProfile } from '../utils/retentionStore';

interface TournamentMatch {
  id: string;
  round: number;
  roundLabel: string;
  playerIds: string[];
  winnerId: string | null;
  status: 'pending' | 'playing' | 'completed';
  roomCode?: string | null;
}

interface TournamentItem {
  id: string;
  name: string;
  format: 'daily' | 'knockout' | 'weekly' | 'friends';
  gameType: 'ludo' | 'snakes';
  maxPlayers: 8 | 16 | 32 | 64;
  entryFee: number;
  winRule: 'winner' | 'most_cuts' | 'fastest_home' | 'highest_points';
  status: 'upcoming' | 'live' | 'paused' | 'completed' | 'cancelled';
  inviteCode?: string | null;
  hasInviteCode?: boolean;
  participants: Array<{
    playerId: string;
    name: string;
    avatar: string;
    disqualified?: boolean;
  }>;
  matches: TournamentMatch[];
  currentRound: number;
  prizes: {
    first: { coins: number; badge?: string; trophy?: number; titleDays?: number; goldenDice?: boolean };
    second: { coins: number; badge?: string; trophy?: number };
    third: { coins: number; badge?: string; trophy?: number };
  };
  winners?: { firstId?: string | null; secondId?: string | null; thirdId?: string | null } | null;
}

interface TournamentsModalProps {
  profile: PlayerProfile;
  backendUrl?: string;
  onCoinsUpdated: (coins: number) => void;
  onJoinMatch: (tournamentId: string, matchId: string) => void;
  onClose: () => void;
}

const WIN_RULE_LABEL: Record<string, string> = {
  winner: 'Match Winner Advances',
  most_cuts: 'Most Cork Cuts Wins',
  fastest_home: 'Fastest Home Finish',
  highest_points: 'Highest Points Score',
};

const FORMAT_BADGE: Record<string, string> = {
  daily: 'Daily Cup',
  knockout: 'Knockout',
  weekly: 'Weekly Championship',
  friends: 'Friends Private',
};

export const TournamentsModal: React.FC<TournamentsModalProps> = ({
  profile,
  backendUrl,
  onCoinsUpdated,
  onJoinMatch,
  onClose,
}) => {
  const [tab, setTab] = useState<'live' | 'upcoming' | 'mine' | 'history' | 'leaderboard' | 'trophies'>('live');
  const [tournaments, setTournaments] = useState<TournamentItem[]>([]);
  const [leaderboard, setLeaderboard] = useState<
    Array<{
      rank: number;
      playerId: string;
      name: string;
      avatar: string;
      wins: number;
      trophies?: number;
      badges?: string[];
    }>
  >([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [inviteInputs, setInviteInputs] = useState<Record<string, string>>({});

  const fetchData = useCallback(async () => {
    if (!backendUrl) return;
    setLoading(true);
    try {
      const [tRes, lRes] = await Promise.all([
        fetch(`${backendUrl}/api/tournaments?playerId=${encodeURIComponent(profile.playerId)}`).then((r) => r.json()),
        fetch(`${backendUrl}/api/leaderboard`).then((r) => r.json()),
      ]);
      if (tRes?.ok && Array.isArray(tRes.tournaments)) {
        setTournaments(tRes.tournaments);
      }
      if (lRes?.ok && Array.isArray(lRes.leaderboard)) {
        setLeaderboard(lRes.leaderboard);
      }
    } catch {
      setMsg('Unable to load tournaments right now.');
    } finally {
      setLoading(false);
    }
  }, [backendUrl, profile.playerId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleJoinTournament = async (t: TournamentItem) => {
    if (!backendUrl) return;
    setMsg(null);
    try {
      const res = await fetch(`${backendUrl}/api/tournaments/${encodeURIComponent(t.id)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerId: profile.playerId,
          inviteCode: inviteInputs[t.id] || '',
        }),
      }).then((r) => r.json());
      if (!res?.ok) {
        setMsg(res?.error || 'Could not register.');
        return;
      }
      if (typeof res.coins === 'number') {
        onCoinsUpdated(res.coins);
      }
      setMsg(`Registered for ${t.name}!`);
      fetchData();
    } catch {
      setMsg('Network error while registering.');
    }
  };

  const isJoined = (t: TournamentItem) => t.participants.some((p) => p.playerId === profile.playerId);

  const filtered = tournaments.filter((t) => {
    if (tab === 'live') return t.status === 'live' || t.status === 'paused';
    if (tab === 'upcoming') return t.status === 'upcoming';
    if (tab === 'mine') return isJoined(t) && t.status !== 'cancelled';
    if (tab === 'history') return t.status === 'completed' || t.status === 'cancelled';
    return false;
  });

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-2xl max-h-[90vh] rounded-3xl ludo-pod-frame p-4 sm:p-6 relative flex flex-col">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-blue-950 text-blue-200 hover:text-white flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header */}
        <div className="flex items-center justify-between pr-10 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center shadow-lg">
              <Trophy className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-extrabold text-amber-300 leading-tight">
                Royal Tournaments
              </h2>
              <p className="text-[11px] text-blue-100/80">
                Win coins, Champion badges, Gold Dice &amp; Leaderboard glory
              </p>
            </div>
          </div>
          {backendUrl && (
            <button
              type="button"
              onClick={fetchData}
              className="px-2.5 py-1.5 rounded-xl bg-blue-950 border border-blue-400/30 text-xs font-bold text-sky-200 flex items-center gap-1 hover:border-amber-300"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          )}
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1.5 mb-3">
          {(
            [
              ['live', 'Live'],
              ['upcoming', 'Upcoming'],
              ['mine', 'My Cups'],
              ['history', 'History'],
              ['leaderboard', 'Leaderboard'],
              ['trophies', 'My Trophies'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition ${
                tab === id
                  ? 'bg-amber-400 text-slate-950 border-yellow-100 shadow'
                  : 'bg-blue-950/70 text-blue-100 border-blue-400/30 hover:border-amber-300/60'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {msg && (
          <div className="mb-3 px-3 py-2 rounded-xl bg-amber-400/20 border border-amber-300/50 text-xs font-bold text-amber-200">
            {msg}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto pr-1 space-y-3">
          {!backendUrl ? (
            <div className="rounded-2xl bg-blue-950/60 border border-blue-400/30 p-6 text-center text-xs text-blue-100/80">
              Tournaments require a live multiplayer server connection. Connect to the Render backend to enter cups!
            </div>
          ) : tab === 'trophies' ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div className="rounded-2xl bg-blue-950/75 border border-amber-400/40 p-3.5 text-center">
                  <Trophy className="w-6 h-6 text-amber-300 mx-auto mb-1" />
                  <div className="text-xl font-extrabold text-white">{profile.trophies || 0}</div>
                  <div className="text-[11px] font-bold text-blue-200">Trophy Points</div>
                </div>
                <div className="rounded-2xl bg-blue-950/75 border border-amber-400/40 p-3.5 text-center">
                  <Award className="w-6 h-6 text-emerald-300 mx-auto mb-1" />
                  <div className="text-xl font-extrabold text-white">{(profile.badges || []).length}</div>
                  <div className="text-[11px] font-bold text-blue-200">Earned Badges</div>
                </div>
                <div className="rounded-2xl bg-blue-950/75 border border-amber-400/40 p-3.5 text-center col-span-2 sm:col-span-1">
                  <Crown className="w-6 h-6 text-yellow-300 mx-auto mb-1" />
                  <div className="text-sm font-extrabold text-white mt-1">
                    {profile.goldenDiceUnlocked ? 'Golden Dice Unlocked' : 'Standard Dice'}
                  </div>
                  <div className="text-[10px] font-bold text-blue-200">Champion Reward</div>
                </div>
              </div>

              <div className="rounded-2xl bg-blue-950/60 border border-blue-400/30 p-4">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-300 mb-2">
                  My Collection Badges
                </h3>
                {(profile.badges || []).length === 0 ? (
                  <p className="text-xs text-blue-100/75">
                    Place in the Top 3 of any Royal Tournament to unlock Royal Champion, Silver Master, or Bronze Star badges!
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {(profile.badges || []).map((b, i) => (
                      <span
                        key={`${b}-${i}`}
                        className="px-3 py-1.5 rounded-full bg-amber-400/20 border border-amber-300 text-xs font-extrabold text-amber-200 flex items-center gap-1"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" /> {b}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : tab === 'leaderboard' ? (
            <div className="space-y-2">
              {leaderboard.length === 0 ? (
                <div className="rounded-2xl bg-blue-950/60 border border-blue-400/30 p-6 text-center text-xs text-blue-200">
                  No champions ranked yet. Be the first!
                </div>
              ) : (
                leaderboard.map((row) => (
                  <div
                    key={row.playerId}
                    className={`rounded-2xl px-3.5 py-2.5 border flex items-center justify-between ${
                      row.playerId === profile.playerId
                        ? 'bg-amber-400/15 border-amber-300'
                        : 'bg-blue-950/65 border-blue-400/25'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-7 h-7 rounded-full bg-slate-900 border border-amber-300/60 text-xs font-extrabold text-amber-300 flex items-center justify-center shrink-0">
                        #{row.rank}
                      </span>
                      <span className="text-xl">{row.avatar}</span>
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-white truncate">{row.name}</div>
                        <div className="text-[10px] text-blue-200 font-bold">
                          🏆 {row.wins} Wins • 🏅 {row.trophies || 0} Trophies
                        </div>
                      </div>
                    </div>
                    {row.badges && row.badges.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold shrink-0">
                        {row.badges[0]}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl bg-blue-950/60 border border-blue-400/30 p-6 text-center text-xs text-blue-100/80">
              No tournaments in this section yet. Admins launch new Daily &amp; Knockout cups regularly!
            </div>
          ) : (
            filtered.map((t) => {
              const joined = isJoined(t);
              const myMatch = t.matches.find(
                (m) => m.status !== 'completed' && m.playerIds.includes(profile.playerId)
              );
              return (
                <div key={t.id} className="rounded-2xl bg-blue-950/75 border border-sky-400/35 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <span className="px-2 py-0.5 rounded-full bg-indigo-500/40 border border-indigo-300/40 text-[10px] font-extrabold text-indigo-100">
                          {FORMAT_BADGE[t.format] || t.format}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-blue-900 border border-blue-400/40 text-[10px] font-extrabold text-sky-200">
                          {t.gameType === 'snakes' ? '🐍 Snakes' : '👑 Ludo'} • {t.maxPlayers}P
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-[10px] font-extrabold text-emerald-200">
                          {Number(t.entryFee || 0) <= 0 ? 'FREE ENTRY' : `🪙 ${t.entryFee.toLocaleString()}`}
                        </span>
                      </div>
                      <h3 className="font-display text-base sm:text-lg font-extrabold text-white">{t.name}</h3>
                      <p className="text-[11px] text-blue-200/85">
                        Rule: <strong className="text-amber-300">{WIN_RULE_LABEL[t.winRule] || t.winRule}</strong> •{' '}
                        <Users className="w-3 h-3 inline" /> {t.participants.length}/{t.maxPlayers}
                      </p>
                    </div>

                    <div className="text-right">
                      <div className="text-[11px] font-extrabold text-amber-300">
                        🥇 🪙 {t.prizes.first.coins.toLocaleString()}
                      </div>
                      <div className="text-[10px] text-slate-300">
                        🥈 {t.prizes.second.coins.toLocaleString()} • 🥉 {t.prizes.third.coins.toLocaleString()}
                      </div>
                      {t.prizes.first.badge && (
                        <div className="text-[10px] text-yellow-200 font-bold">+ {t.prizes.first.badge}</div>
                      )}
                    </div>
                  </div>

                  {/* Registration / Play Controls */}
                  {t.status === 'upcoming' && !joined && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {t.hasInviteCode && (
                        <input
                          type="text"
                          value={inviteInputs[t.id] || ''}
                          onChange={(e) =>
                            setInviteInputs((prev) => ({ ...prev, [t.id]: e.target.value.toUpperCase() }))
                          }
                          placeholder="INVITE CODE"
                          className="px-3 py-1.5 rounded-xl bg-slate-900 border border-blue-400/40 text-xs font-extrabold text-white uppercase tracking-wider w-36"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => handleJoinTournament(t)}
                        disabled={t.participants.length >= t.maxPlayers}
                        className="px-4 py-2 rounded-xl bg-gradient-to-b from-amber-300 to-amber-500 disabled:opacity-50 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 shadow"
                      >
                        {t.hasInviteCode && <Lock className="w-3.5 h-3.5" />}
                        Join Tournament
                      </button>
                    </div>
                  )}

                  {joined && t.status === 'upcoming' && (
                    <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                      <Flame className="w-4 h-4 text-amber-300" /> Registered! Waiting for tournament start ({t.participants.length}/{t.maxPlayers}).
                    </div>
                  )}

                  {t.status === 'live' && myMatch && (
                    <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/40 p-2.5 flex items-center justify-between gap-2">
                      <div className="text-xs font-bold text-emerald-100">
                        <span className="text-amber-300 font-extrabold">{myMatch.roundLabel}:</span>{' '}
                        {myMatch.playerIds
                          .map((pid) => t.participants.find((p) => p.playerId === pid)?.name || pid)
                          .join(' vs ')}
                      </div>
                      <button
                        type="button"
                        onClick={() => onJoinMatch(t.id, myMatch.id)}
                        className="px-3.5 py-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-extrabold text-xs flex items-center gap-1 shrink-0 shadow"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" /> Play Now
                      </button>
                    </div>
                  )}

                  {t.winners && (t.winners.firstId || t.winners.secondId) && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {t.winners.firstId && (
                        <span className="px-2.5 py-1 rounded-lg bg-amber-400/20 border border-amber-300/40 text-[11px] font-bold text-amber-200">
                          🥇 {t.participants.find((p) => p.playerId === t.winners?.firstId)?.name || t.winners.firstId} (+🪙 {t.prizes.first.coins.toLocaleString()})
                        </span>
                      )}
                      {t.winners.secondId && (
                        <span className="px-2.5 py-1 rounded-lg bg-slate-400/20 border border-slate-300/40 text-[11px] font-bold text-slate-200">
                          🥈 {t.participants.find((p) => p.playerId === t.winners?.secondId)?.name || t.winners.secondId} (+🪙 {t.prizes.second.coins.toLocaleString()})
                        </span>
                      )}
                      {t.winners.thirdId && (
                        <span className="px-2.5 py-1 rounded-lg bg-amber-700/25 border border-amber-600/40 text-[11px] font-bold text-amber-300">
                          🥉 {t.participants.find((p) => p.playerId === t.winners?.thirdId)?.name || t.winners.thirdId} (+🪙 {t.prizes.third.coins.toLocaleString()})
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
