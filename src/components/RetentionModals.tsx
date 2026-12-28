import React, { useEffect, useRef, useState } from 'react';
import { Award, Check, Crown, Flame, ImagePlus, Lock, MessageSquare, Moon, Music, RotateCcw, Send, Sparkles, Sun, Trophy, Video, Volume2, VolumeX, X } from 'lucide-react';
import { COLOR_META } from '../../shared/ludoCore.js';
import { THEME_RARITY_META } from '../../shared/themeCatalog.js';
import type { PlayerColor, PlayerInfo } from '../types/game';
import {
  BOARD_THEMES,
  DAILY_REWARDS,
  formatCountdown,
  getRankFromXp,
  getSpinRemainingMs,
  getTodayKey,
  type PlayerProfile,
  type ThemeCatalogItem,
} from '../utils/retentionStore';
import { soundEngine } from '../utils/soundEngine';
import { getArenaThemeVisuals } from '../utils/themeStyles';
import { AvatarDisplay } from './AvatarDisplay';

/* ---------- DAILY REWARD & LUCKY SPIN MODAL ---------- */
export const DailyRewardModal: React.FC<{
  profile: PlayerProfile;
  dailyRewardsOverride?: number[];
  spinPrizesOverride?: number[];
  onClaimDaily: (amount: number) => void | Promise<void>;
  onSpinReward: (amount: number) => void;
  onRequestServerSpin?: () => Promise<{ ok: boolean; prizeIndex?: number; reward?: number; error?: string }>;
  onClose: () => void;
}> = ({
  profile,
  dailyRewardsOverride,
  spinPrizesOverride,
  onClaimDaily,
  onSpinReward,
  onRequestServerSpin,
  onClose,
}) => {
  const today = getTodayKey();
  const canClaim = profile.lastDailyClaimDate !== today;

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [spinning, setSpinning] = useState(false);
  const [spinAngle, setSpinAngle] = useState(0);
  const [spinResult, setSpinResult] = useState<number | null>(null);
  const spinTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      window.clearInterval(id);
      if (spinTimerRef.current) window.clearTimeout(spinTimerRef.current);
    };
  }, []);

  const spinRemainingMs = getSpinRemainingMs(profile.lastSpinAt, nowMs);
  const canSpin = spinRemainingMs === 0;

  const dailyList =
    Array.isArray(dailyRewardsOverride) && dailyRewardsOverride.length === 7
      ? dailyRewardsOverride
      : DAILY_REWARDS;
  const prizes =
    Array.isArray(spinPrizesOverride) && spinPrizesOverride.length === 6
      ? spinPrizesOverride
      : [200, 500, 350, 1000, 250, 750];

  const handleSpin = async () => {
    if (!canSpin || spinning) return;
    setSpinning(true);
    setSpinResult(null);
    soundEngine.playDiceRoll();

    let prizeIdx = Math.floor(Math.random() * prizes.length);
    let reward = prizes[prizeIdx];
    let serverHandled = false;

    if (onRequestServerSpin) {
      const srv = await onRequestServerSpin();
      if (!srv.ok) {
        setSpinning(false);
        return;
      }
      if (typeof srv.prizeIndex === 'number' && typeof srv.reward === 'number') {
        prizeIdx = srv.prizeIndex % prizes.length;
        reward = srv.reward;
        serverHandled = true;
      }
    }

    const sliceCenterDeg = prizeIdx * 60 + 30;
    const targetMod = (360 - sliceCenterDeg) % 360;
    const currentMod = ((spinAngle % 360) + 360) % 360;
    const delta = ((targetMod - currentMod + 360) % 360) + 360 * 5;
    setSpinAngle((prev) => prev + delta);

    spinTimerRef.current = window.setTimeout(() => {
      setSpinning(false);
      setSpinResult(reward);
      soundEngine.playHomeReached();
      if (!serverHandled) {
        onSpinReward(reward);
      }
    }, 2400);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl ludo-pod-frame p-6 relative max-h-[92dvh] overflow-y-auto">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-blue-950 text-blue-200 hover:text-white flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center justify-between pr-8 mb-4">
          <h3 className="font-display text-2xl font-extrabold text-amber-300 flex items-center gap-2">
            <Sparkles className="w-6 h-6" /> Daily Rewards & Spin
          </h3>
          <span className="text-sm font-extrabold text-amber-300">🪙 {profile.coins.toLocaleString()}</span>
        </div>

        {/* 7-Day Streak Grid */}
        <div className="grid grid-cols-4 gap-2 mb-4">
          {dailyList.map((amt, idx) => {
            const claimed = idx < profile.dailyClaimDay;
            const isNext = idx === profile.dailyClaimDay && canClaim;
            return (
              <div
                key={idx}
                className={`rounded-xl p-2 text-center border ${
                  isNext
                    ? 'bg-amber-400 text-slate-950 border-yellow-100 ring-2 ring-amber-300'
                    : claimed
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                      : 'bg-blue-950/70 border-blue-400/25 text-blue-100'
                } ${idx === 6 ? 'col-span-2' : ''}`}
              >
                <div className="text-[10px] font-bold uppercase">Day {idx + 1}</div>
                <div className="font-extrabold text-sm mt-0.5">🪙 {amt}</div>
                {claimed && <div className="text-[10px] font-bold">✓ Claimed</div>}
              </div>
            );
          })}
        </div>

        <button
          type="button"
          disabled={!canClaim}
          onClick={() => {
            const amt = dailyList[profile.dailyClaimDay % dailyList.length];
            soundEngine.playHomeReached();
            onClaimDaily(amt);
          }}
          className="w-full py-2.5 rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-600 disabled:opacity-45 text-slate-950 font-extrabold text-sm mb-5 shadow"
        >
          {canClaim
            ? `Claim Day ${profile.dailyClaimDay + 1} Bonus (+${dailyList[profile.dailyClaimDay % dailyList.length]} 🪙)`
            : 'Daily Bonus Claimed Today ✓'}
        </button>

        {/* Lucky Wheel (12-Hour Cooldown) */}
        <div className="rounded-2xl bg-blue-950/80 border border-blue-400/30 p-4 flex items-center justify-between gap-4">
          <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
            <div className="absolute -top-2.5 z-20 text-amber-300 text-lg drop-shadow">▼</div>
            <div
              className="relative w-28 h-28 rounded-full border-4 border-amber-300 shadow-lg transition-transform duration-[2400ms] ease-out flex items-center justify-center overflow-hidden"
              style={{
                transform: `rotate(${spinAngle}deg)`,
                background:
                  'conic-gradient(#fde047 0deg 60deg, #fb7185 60deg 120deg, #34d399 120deg 180deg, #60a5fa 180deg 240deg, #f97316 240deg 300deg, #c084fc 300deg 360deg)',
              }}
            >
              {prizes.map((val, i) => (
                <span
                  key={val}
                  className="absolute text-[9px] font-black text-slate-950 pointer-events-none"
                  style={{
                    transform: `rotate(${i * 60 + 30}deg) translateY(-38px)`,
                  }}
                >
                  {val}
                </span>
              ))}
              <div className="w-8 h-8 rounded-full bg-white border-2 border-amber-500 flex items-center justify-center text-sm shadow z-10">
                🎲
              </div>
            </div>
          </div>

          <div className="flex-1 min-w-0">
            <div className="font-extrabold text-sm text-white">12-Hour Lucky Wheel</div>
            <p className="text-[11px] text-blue-200/80 mt-0.5 mb-2.5">
              Spin every 12 hours to win up to 1,000 coins!
            </p>
            {spinResult && (
              <div className="text-xs font-extrabold text-emerald-300 mb-1.5">
                Won +{spinResult} Coins! 🪙 Added!
              </div>
            )}
            {canSpin ? (
              <button
                type="button"
                disabled={spinning}
                onClick={handleSpin}
                className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-slate-950 font-extrabold text-xs shadow"
              >
                {spinning ? 'Spinning...' : 'Spin Free Now!'}
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-900/90 border border-amber-400/40 text-amber-300 font-extrabold text-xs">
                <span>⏱ Next Spin:</span>
                <span>{formatCountdown(spinRemainingMs)}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ---------- PREMIUM THEME STORE MODAL ---------- */
export const ThemeShopModal: React.FC<{
  profile: PlayerProfile;
  themes?: ThemeCatalogItem[];
  onBuyTheme: (themeId: string) => Promise<{ ok: boolean; error?: string }>;
  onEquipTheme: (themeId: string) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}> = ({ profile, themes, onBuyTheme, onEquipTheme, onClose }) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmBuyId, setConfirmBuyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const catalog = themes && themes.length > 0 ? themes : BOARD_THEMES;

  const previewThemeSound = (themeId: string) => {
    const prev = soundEngine.themeId;
    soundEngine.setTheme(themeId);
    soundEngine.playThemeEquip();
    setTimeout(() => {
      soundEngine.setTheme(prev);
    }, 350);
  };

  const handleBuy = async (t: ThemeCatalogItem) => {
    if (busyId) return;
    if (profile.coins < t.price) {
      setFeedback({
        ok: false,
        text: `Not enough coins for ${t.name}! Need ${t.price.toLocaleString()} coins (you have ${profile.coins.toLocaleString()}).`,
      });
      return;
    }
    if (confirmBuyId !== t.id) {
      setConfirmBuyId(t.id);
      setFeedback(null);
      return;
    }
    setBusyId(t.id);
    setFeedback(null);
    const res = await onBuyTheme(t.id);
    setBusyId(null);
    setConfirmBuyId(null);
    if (res.ok) {
      previewThemeSound(t.id);
      setFeedback({ ok: true, text: `Unlocked & equipped ${t.name}! Friends joining your room will see it too.` });
    } else {
      setFeedback({ ok: false, text: res.error || 'Could not purchase theme.' });
    }
  };

  const handleEquip = async (t: ThemeCatalogItem) => {
    if (busyId) return;
    setBusyId(t.id);
    setConfirmBuyId(null);
    setFeedback(null);
    const res = await onEquipTheme(t.id);
    setBusyId(null);
    if (res.ok) {
      previewThemeSound(t.id);
      setFeedback({ ok: true, text: `${t.name} is now your active Arena Theme!` });
    } else {
      setFeedback({ ok: false, text: res.error || 'Could not switch theme.' });
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-3xl ludo-pod-frame p-5 sm:p-6 relative">
        <button
          type="button"
          onClick={onClose}
          className="sticky float-right top-0 w-8 h-8 rounded-full bg-blue-950 text-blue-200 hover:text-white flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center justify-between gap-2 mb-1 pr-10">
          <h3 className="font-display text-2xl font-extrabold text-amber-300 flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-amber-300" />
            Theme Store
          </h3>
          <span className="px-3 py-1 rounded-full bg-blue-950/85 border border-amber-400/40 text-xs font-extrabold text-amber-300">
            🪙 {profile.coins.toLocaleString()}
          </span>
        </div>

        <p className="text-xs text-blue-100/80 mb-3">
          Classic Royal stays free for everyone. Purchase any of the 5 custom full-match themes to host &amp; start games in them — friends joining your room play inside your theme automatically!
        </p>

        {feedback && (
          <div
            className={`mb-3 px-3 py-2 rounded-xl border text-xs font-bold ${
              feedback.ok
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                : 'bg-red-500/20 border-red-400/50 text-red-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="space-y-3">
          {catalog.map((t) => {
            const isFreeDefault = t.id === 'classic' || t.price === 0;
            const unlocked = isFreeDefault || profile.unlockedThemes.includes(t.id);
            const equipped = (profile.boardTheme || 'classic') === t.id;
            const canAfford = profile.coins >= t.price;
            const rarity =
              THEME_RARITY_META[t.category as keyof typeof THEME_RARITY_META] || THEME_RARITY_META.classic;
            const swatch = Array.isArray(t.swatch) && t.swatch.length >= 4
              ? t.swatch
              : ['#1344a6', '#f7c331', '#dc2626', '#16a34a'];

            return (
              <div
                key={t.id}
                className={`rounded-2xl p-3.5 border transition ${
                  equipped
                    ? 'bg-blue-900/75 border-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.22)]'
                    : 'bg-blue-950/75 border-blue-400/30'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {/* Live Theme Board / Backdrop Thumbnail Preview */}
                    {(() => {
                      const vis = getArenaThemeVisuals(t.id, t);
                      const thumb = vis.boardArtUrl || vis.backdropUrl;
                      if (thumb) {
                        return (
                          <div
                            className="w-16 h-16 shrink-0 rounded-xl border-2 shadow-lg relative overflow-hidden"
                            style={{ borderColor: t.frameColor || t.borderColor }}
                          >
                            <img
                              src={thumb}
                              alt={t.name}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        );
                      }
                      return (
                        <div
                          className="w-16 h-16 shrink-0 rounded-xl border-2 p-1 grid grid-cols-2 grid-rows-2 gap-0.5 shadow-inner relative overflow-hidden"
                          style={{
                            borderColor: t.borderColor,
                            backgroundColor: swatch[0],
                          }}
                        >
                          <span className="rounded-sm" style={{ backgroundColor: swatch[1] }} />
                          <span className="rounded-sm" style={{ backgroundColor: swatch[2] }} />
                          <span className="rounded-sm" style={{ backgroundColor: swatch[3] }} />
                          <span className="rounded-sm bg-slate-900/45 flex items-center justify-center text-xs">
                            {t.emblem || '👑'}
                          </span>
                        </div>
                      );
                    })()}

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-extrabold text-sm text-white truncate">{t.name}</span>
                        <span
                          className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider"
                          style={{ backgroundColor: rarity.badgeBg, color: rarity.badgeText }}
                        >
                          {rarity.label}
                        </span>
                        {unlocked && !isFreeDefault && (
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">
                            Owned
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-blue-200/80 mt-0.5 leading-snug">{t.accent}</div>
                      <button
                        type="button"
                        onClick={() => previewThemeSound(t.id)}
                        className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-bold text-amber-300/90 hover:text-amber-200"
                      >
                        <Volume2 className="w-3 h-3" /> Preview Theme SFX
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    {equipped ? (
                      <span className="px-3 py-1.5 rounded-xl bg-emerald-500 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1 shadow">
                        <Check className="w-3.5 h-3.5" /> Active
                      </span>
                    ) : unlocked ? (
                      <button
                        type="button"
                        disabled={busyId === t.id}
                        onClick={() => handleEquip(t)}
                        className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-extrabold transition shadow"
                      >
                        {busyId === t.id ? '...' : 'Equip'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === t.id}
                        onClick={() => handleBuy(t)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition shadow inline-flex items-center gap-1 ${
                          confirmBuyId === t.id
                            ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 animate-pulse'
                            : canAfford
                              ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                              : 'bg-slate-700 hover:bg-slate-600 text-slate-200'
                        }`}
                      >
                        {!canAfford && <Lock className="w-3 h-3" />}
                        {busyId === t.id
                          ? 'Buying...'
                          : confirmBuyId === t.id
                            ? `Confirm 🪙 ${t.price.toLocaleString()}`
                            : `Buy 🪙 ${t.price.toLocaleString()}`}
                      </button>
                    )}

                    {confirmBuyId === t.id && (
                      <button
                        type="button"
                        onClick={() => setConfirmBuyId(null)}
                        className="text-[10px] text-blue-200/75 hover:text-white underline"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ---------- GLOBAL LEADERBOARD + PERSONAL STATS MODAL ---------- */
interface LeaderboardEntry {
  rank: number;
  playerId: string;
  name: string;
  avatar: string;
  country: string;
  wins: number;
  matchesPlayed: number;
  winRate: number;
  coins: number;
  trophies?: number;
  badges?: string[];
  tournamentWins?: number;
  xp: number;
}

export const StatsModal: React.FC<{
  profile: PlayerProfile;
  backendUrl?: string;
  onClose: () => void;
}> = ({ profile, backendUrl, onClose }) => {
  const rank = getRankFromXp(profile.xp);
  const winRate = profile.matchesPlayed > 0 ? Math.round((profile.wins / profile.matchesPlayed) * 100) : 0;

  const [tab, setTab] = useState<'leaderboard' | 'stats'>('leaderboard');
  const [sortBy, setSortBy] = useState<'wins' | 'coins' | 'tournament'>('wins');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [myRank, setMyRank] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (tab !== 'leaderboard' || !backendUrl) return;
    let cancelled = false;
    setLoading(true);
    const base = backendUrl.replace(/\/+$/, '');
    fetch(`${base}/api/leaderboard?sort=${sortBy}&playerId=${encodeURIComponent(profile.playerId)}`)
      .then((r) => r.json())
      .then((res) => {
        if (cancelled) return;
        if (res?.ok) {
          setEntries(Array.isArray(res.entries) ? res.entries : []);
          setMyRank(typeof res.myRank === 'number' ? res.myRank : null);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [backendUrl, profile.playerId, sortBy, tab]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-3xl ludo-pod-frame p-5 sm:p-6 relative max-h-[90dvh] flex flex-col">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-blue-950 text-blue-200 hover:text-white flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Tabs */}
        <div className="flex gap-2 pr-9 mb-4">
          <button
            type="button"
            onClick={() => setTab('leaderboard')}
            className={`flex-1 py-2 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 border transition ${
              tab === 'leaderboard'
                ? 'bg-amber-400 border-yellow-100 text-slate-950 shadow'
                : 'bg-blue-950/70 border-blue-400/30 text-blue-200 hover:text-white'
            }`}
          >
            <Trophy className="w-4 h-4" /> Top 10 Leaderboard
          </button>
          <button
            type="button"
            onClick={() => setTab('stats')}
            className={`flex-1 py-2 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 border transition ${
              tab === 'stats'
                ? 'bg-amber-400 border-yellow-100 text-slate-950 shadow'
                : 'bg-blue-950/70 border-blue-400/30 text-blue-200 hover:text-white'
            }`}
          >
            <Award className="w-4 h-4" /> My Stats
          </button>
        </div>

        {tab === 'leaderboard' ? (
          <div className="flex flex-col min-h-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1.5">
                {(
                  [
                    ['wins', '🏆 Most Wins'],
                    ['coins', '🪙 Top Coins'],
                    ['tournament', '👑 Tournament'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSortBy(k)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border ${
                      sortBy === k
                        ? 'bg-sky-500/30 border-sky-300 text-white'
                        : 'bg-blue-950/60 border-blue-400/25 text-blue-200/80 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {myRank && (
                <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-[11px] font-extrabold text-emerald-300">
                  Your Rank: #{myRank}
                </span>
              )}
            </div>

            <div className="overflow-y-auto space-y-2 pr-1 flex-1 min-h-[220px]">
              {!backendUrl ? (
                <div className="text-center text-xs text-blue-200/75 py-10">
                  Connect to the online game server to see live global player rankings.
                </div>
              ) : loading && entries.length === 0 ? (
                <div className="text-center text-xs text-blue-200/75 py-10">Loading rankings...</div>
              ) : entries.length === 0 ? (
                <div className="text-center text-xs text-blue-200/75 py-10">
                  No ranked players yet — play a match to claim #1!
                </div>
              ) : (
                entries.map((e) => {
                  const isMe = e.playerId === profile.playerId;
                  const medal =
                    e.rank === 1 ? '🥇' : e.rank === 2 ? '🥈' : e.rank === 3 ? '🥉' : `#${e.rank}`;
                  return (
                    <div
                      key={e.playerId}
                      className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-2xl border ${
                        isMe
                          ? 'bg-amber-400/15 border-amber-300'
                          : e.rank <= 3
                            ? 'bg-blue-900/55 border-amber-400/35'
                            : 'bg-blue-950/60 border-blue-400/20'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-7 text-center font-display text-sm font-extrabold text-amber-300 shrink-0">
                          {medal}
                        </span>
                        <div className="w-9 h-9 rounded-full bg-blue-950 border border-amber-400/60 flex items-center justify-center overflow-hidden shrink-0">
                          <AvatarDisplay avatar={e.avatar} alt={e.name} emojiClassName="text-lg" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-extrabold text-xs sm:text-sm text-white truncate">
                              {e.name}
                            </span>
                            {isMe && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[9px] font-black uppercase">
                                You
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-blue-200/75">
                            {e.playerId} • {e.wins}W / {e.matchesPlayed}M ({e.winRate}%)
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-xs font-extrabold text-amber-300">
                          {sortBy === 'coins'
                            ? `🪙 ${e.coins.toLocaleString()}`
                            : sortBy === 'tournament'
                              ? `🏅 ${e.trophies || 0} trophies`
                              : `🏆 ${e.wins} wins`}
                        </div>
                        <div className="text-[10px] text-blue-200/70">
                          {sortBy === 'coins'
                            ? `${e.wins} wins`
                            : sortBy === 'tournament'
                              ? (e.badges && e.badges[0]) || `${e.wins} wins`
                              : `🪙 ${e.coins.toLocaleString()}`}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div>
            <div className="flex items-center gap-3 mb-5">
              <div className="w-14 h-14 rounded-full bg-blue-950 border-2 border-amber-400 flex items-center justify-center overflow-hidden shrink-0">
                <AvatarDisplay avatar={profile.avatar} alt={profile.name} emojiClassName="text-3xl" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-display text-xl font-extrabold text-white">{profile.name}</h3>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-blue-950 text-sky-300 border border-sky-400/40">
                    {profile.playerId}
                  </span>
                </div>
                <div className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                  <Award className="w-4 h-4" />
                  Level {rank.level} • {rank.title} ({profile.xp} XP)
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {[
                { label: 'Matches Won', value: `${profile.wins} / ${profile.matchesPlayed}` },
                { label: 'Win Rate', value: `${winRate}%` },
                { label: 'Corks Cut', value: profile.captures },
                { label: 'Coin Balance', value: `🪙 ${profile.coins.toLocaleString()}` },
                { label: 'Current Streak', value: `${profile.winStreak} 🔥` },
                { label: 'Best Streak', value: `${profile.bestStreak} 👑` },
              ].map((stat) => (
                <div key={stat.label} className="rounded-2xl bg-blue-950/70 border border-blue-400/25 p-3">
                  <div className="text-[11px] text-blue-200/80 font-semibold">{stat.label}</div>
                  <div className="font-display text-lg font-extrabold text-amber-300 mt-0.5">{stat.value}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/* ---------- SETTINGS MODAL (Server-Verified Passkey Video Call Room) ---------- */
export const SettingsModal: React.FC<{
  profile: PlayerProfile;
  onUpdateProfile: (patch: Partial<PlayerProfile>) => void;
  onClose: () => void;
  onOpenFeedback?: () => void;
  inMatch?: boolean;
  videoPasskeyRequired?: boolean;
  videoEntryCoins?: number;
  verifiedVideoPasskey?: string | null;
  onVerifyVideoPasskey?: (passkey: string) => Promise<{ ok: boolean; error?: string }>;
  onLockVideoPasskey?: () => void;
  onCreateVideoRoom?: (passkey: string, playerCount: 2 | 3 | 4) => void;
  onJoinVideoRoom?: (code: string, passkey: string) => void;
}> = ({
  profile,
  onUpdateProfile,
  onClose,
  onOpenFeedback,
  inMatch = false,
  videoPasskeyRequired = true,
  videoEntryCoins = 0,
  verifiedVideoPasskey = null,
  onVerifyVideoPasskey,
  onLockVideoPasskey,
  onCreateVideoRoom,
  onJoinVideoRoom,
}) => {
  const [passkeyInput, setPasskeyInput] = useState('');
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [videoPlayers, setVideoPlayers] = useState<2 | 3 | 4>(4);

  const handleUnlockVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onVerifyVideoPasskey) return;
    const trimmed = passkeyInput.trim();
    if (!trimmed) return;
    setVerifying(true);
    setPasskeyError(null);
    const res = await onVerifyVideoPasskey(trimmed);
    setVerifying(false);
    if (!res.ok) {
      setPasskeyError(res.error || 'Incorrect passkey.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl ludo-pod-frame p-6 relative max-h-[90dvh] overflow-y-auto">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-blue-950 text-blue-200 hover:text-white flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>

        <h3 className="font-display text-2xl font-extrabold text-amber-300 mb-4">Game Settings</h3>

        <div className="space-y-3">
          <button
            type="button"
            onClick={() => onUpdateProfile({ nightMode: !profile.nightMode })}
            className="w-full p-3.5 rounded-2xl bg-blue-950/70 border border-amber-400/35 flex items-center justify-between"
          >
            <span className="font-bold text-sm flex items-center gap-2 text-left">
              {profile.nightMode ? (
                <Moon className="w-4 h-4 text-amber-300 shrink-0" />
              ) : (
                <Sun className="w-4 h-4 text-amber-300 shrink-0" />
              )}
              <span>
                <span className="block">Eye-Comfort Display Mode</span>
                <span className="block text-[11px] font-normal text-blue-200/80">
                  Reduces bright glare &amp; eye strain during night games
                </span>
              </span>
            </span>
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-extrabold shrink-0 ${
                profile.nightMode ? 'bg-amber-400 text-slate-950' : 'bg-sky-400 text-slate-950'
              }`}
            >
              {profile.nightMode ? '🌙 NIGHT' : '☀️ LIGHT'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateProfile({ soundEnabled: !profile.soundEnabled })}
            className="w-full p-3.5 rounded-2xl bg-blue-950/70 border border-blue-400/30 flex items-center justify-between"
          >
            <span className="font-bold text-sm flex items-center gap-2">
              {profile.soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-300" /> : <VolumeX className="w-4 h-4 text-red-400" />}
              Sound Effects
            </span>
            <span className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold ${profile.soundEnabled ? 'bg-emerald-400 text-slate-950' : 'bg-slate-700 text-slate-300'}`}>
              {profile.soundEnabled ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateProfile({ musicEnabled: !profile.musicEnabled })}
            className="w-full p-3.5 rounded-2xl bg-blue-950/70 border border-blue-400/30 flex items-center justify-between"
          >
            <span className="font-bold text-sm flex items-center gap-2">
              <Music className={`w-4 h-4 ${profile.musicEnabled ? 'text-emerald-300' : 'text-red-400'}`} />
              Background Songs (Home &amp; Match)
            </span>
            <span className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold ${profile.musicEnabled ? 'bg-emerald-400 text-slate-950' : 'bg-slate-700 text-slate-300'}`}>
              {profile.musicEnabled ? 'ON' : 'OFF'}
            </span>
          </button>

          {onOpenFeedback && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFeedback();
              }}
              className="w-full p-3.5 rounded-2xl bg-blue-950/70 hover:bg-blue-900/70 border border-amber-400/35 flex items-center justify-between"
            >
              <span className="font-bold text-sm text-amber-200 flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-amber-300" />
                Send Feedback / Report Problem
              </span>
              <span className="text-xs font-extrabold text-amber-300">Open →</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onUpdateProfile({ autoMoveSingle: !profile.autoMoveSingle })}
            className="w-full p-3.5 rounded-2xl bg-blue-950/70 border border-blue-400/30 flex items-center justify-between"
          >
            <span className="font-bold text-sm">Auto-step single legal cork</span>
            <span className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold ${profile.autoMoveSingle ? 'bg-emerald-400 text-slate-950' : 'bg-slate-700 text-slate-300'}`}>
              {profile.autoMoveSingle ? 'ON' : 'OFF'}
            </span>
          </button>

          {/* Passkey-Protected Separate Video Call Room Section (Lobby Only - hidden during active match) */}
          {!inMatch && (onCreateVideoRoom || onJoinVideoRoom) && (
            <div className="rounded-2xl p-4 bg-blue-950/85 border-2 border-amber-400/45 space-y-3 mt-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-base font-extrabold text-amber-300 flex items-center gap-1.5">
                  <Lock className="w-4 h-4" />
                  {videoPasskeyRequired ? 'Video Call Room (Private)' : 'Video Call Room (Direct Access)'}
                </span>
                <div className="flex items-center gap-1.5">
                  {videoEntryCoins > 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-[10px] font-extrabold text-amber-300">
                      🪙 {videoEntryCoins.toLocaleString()} Entry
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-[10px] font-extrabold text-emerald-300">
                      Free to Play
                    </span>
                  )}
                  {(verifiedVideoPasskey || !videoPasskeyRequired) && (
                    <span className="px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/50 text-[10px] font-extrabold text-sky-300">
                      {videoPasskeyRequired ? 'Unlocked' : 'No Passkey'}
                    </span>
                  )}
                </div>
              </div>

              {videoPasskeyRequired && !verifiedVideoPasskey ? (
                <form onSubmit={handleUnlockVideo} className="space-y-2">
                  <p className="text-[11px] text-blue-100/80">
                    Enter the secret passkey to create or join a live Video Call Ludo room.
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      maxLength={12}
                      value={passkeyInput}
                      onChange={(e) => setPasskeyInput(e.target.value)}
                      placeholder="Enter Passkey"
                      className="flex-1 px-3 py-2 rounded-xl bg-blue-900 border border-blue-400/40 text-sm font-bold text-white tracking-widest focus:outline-none focus:border-amber-300"
                    />
                    <button
                      type="submit"
                      disabled={verifying}
                      className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 font-extrabold text-xs"
                    >
                      {verifying ? '...' : 'Unlock'}
                    </button>
                  </div>
                  {passkeyError && (
                    <div className="text-[11px] font-bold text-red-300">{passkeyError}</div>
                  )}
                </form>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    {([2, 3, 4] as const).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setVideoPlayers(cnt)}
                        className={`py-1.5 rounded-xl text-xs font-extrabold border ${
                          videoPlayers === cnt
                            ? 'bg-amber-400 text-slate-950 border-yellow-100'
                            : 'bg-blue-900 text-white border-blue-400/30'
                        }`}
                      >
                        {cnt}P Video
                      </button>
                    ))}
                  </div>

                  {onCreateVideoRoom && (
                    <button
                      type="button"
                      onClick={() => {
                        onCreateVideoRoom(verifiedVideoPasskey || '', videoPlayers);
                        onClose();
                      }}
                      className="w-full py-2.5 rounded-xl bg-gradient-to-b from-sky-400 to-blue-600 border border-sky-200 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow"
                    >
                      <Video className="w-4 h-4" /> Create Video Call Room
                    </button>
                  )}

                  {onJoinVideoRoom && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        maxLength={8}
                        value={roomCodeInput}
                        onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                        placeholder="ROOM CODE"
                        className="flex-1 px-3 py-2 rounded-xl bg-blue-900 border border-blue-400/40 text-xs font-extrabold uppercase tracking-widest text-white focus:outline-none focus:border-amber-300"
                      />
                      <button
                        type="button"
                        disabled={roomCodeInput.trim().length < 4}
                        onClick={() => {
                          onJoinVideoRoom(roomCodeInput.trim(), verifiedVideoPasskey || '');
                          onClose();
                        }}
                        className="px-3.5 py-2 rounded-xl bg-emerald-400 disabled:opacity-40 text-slate-950 font-extrabold text-xs"
                      >
                        Join Video
                      </button>
                    </div>
                  )}

                  {videoPasskeyRequired && onLockVideoPasskey && (
                    <button
                      type="button"
                      onClick={() => {
                        setPasskeyInput('');
                        onLockVideoPasskey();
                      }}
                      className="text-[11px] text-blue-200/70 hover:text-white underline"
                    >
                      Lock Video Call access
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ---------- GAME OVER PODIUM MODAL ---------- */
export const PodiumModal: React.FC<{
  rankings: PlayerColor[];
  players: PlayerInfo[];
  onRematch: () => void;
  onExit: () => void;
}> = ({ rankings, players, onRematch, onExit }) => {
  const winnerColor = rankings[0];
  const winner = players.find((p) => p.color === winnerColor);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl ludo-pod-frame p-6 text-center">
        <Crown className="w-14 h-14 text-amber-300 fill-amber-300 mx-auto drop-shadow-[0_4px_12px_rgba(251,191,36,0.7)] mb-2" />
        <h2 className="font-display text-3xl font-extrabold text-amber-300">
          {winner?.name || 'Winner'} Wins!
        </h2>
        <p className="text-xs text-blue-200 mt-1 mb-5 flex items-center justify-center gap-1">
          <Flame className="w-3.5 h-3.5 text-orange-400" /> Match Complete — Ready for revenge?
        </p>

        <div className="space-y-2.5 mb-6 text-left">
          {rankings.map((color, idx) => {
            const p = players.find((pl) => pl.color === color);
            const medals = ['🥇 1st', '🥈 2nd', '🥉 3rd', '4th'];
            const coinPrize = idx === 0 ? '+500 🪙' : idx === 1 ? '+150 🪙' : '+50 🪙';
            return (
              <div
                key={color}
                className="rounded-2xl p-3 bg-blue-950/80 border border-blue-400/30 flex items-center justify-between"
              >
                <div className="flex items-center gap-2.5">
                  <span className="font-extrabold text-sm w-12 text-amber-300">{medals[idx]}</span>
                  <span className="w-7 h-7 rounded-full overflow-hidden inline-flex items-center justify-center bg-blue-900 border border-amber-300/40 shrink-0">
                    <AvatarDisplay avatar={p?.avatar || '🎮'} alt={p?.name} emojiClassName="text-xl" />
                  </span>
                  <div>
                    <div className="font-extrabold text-sm text-white">{p?.name || color}</div>
                    <div className="text-[10px] font-bold" style={{ color: COLOR_META[color].lightHex }}>
                      {COLOR_META[color].name}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-extrabold text-emerald-300">{coinPrize}</span>
              </div>
            );
          })}
        </div>

        <div className="flex gap-3">
          <button
            type="button"
            onClick={onExit}
            className="flex-1 py-3 rounded-2xl bg-blue-900 hover:bg-blue-800 border border-blue-400/40 font-extrabold text-sm text-white"
          >
            Lobby
          </button>
          <button
            type="button"
            onClick={onRematch}
            className="flex-1 py-3 rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 border-2 border-yellow-100 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-1.5 shadow-lg hover:brightness-105"
          >
            <RotateCcw className="w-4 h-4" />
            Play Rematch
          </button>
        </div>
      </div>
    </div>
  );
};

async function fileToResizedFeedbackDataUrl(file: File): Promise<string> {
  const reader = new FileReader();
  const rawUrl: string = await new Promise((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file.'));
    el.src = rawUrl;
  });
  const maxDim = 900;
  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const w = Math.max(64, Math.round((img.width || maxDim) * scale));
  const h = Math.max(64, Math.round((img.height || maxDim) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported.');
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.78);
}

/* ---------- PLAYER FEEDBACK MODAL ---------- */
export const FeedbackModal: React.FC<{
  profile: PlayerProfile;
  onSubmitFeedback: (payload: { category: string; message: string; image?: string }) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}> = ({ profile, onSubmitFeedback, onClose }) => {
  const [category, setCategory] = useState('Bug / Problem');
  const [message, setMessage] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState<string>('');
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = message.trim();
    if (clean.length < 5) {
      setStatus({ ok: false, text: 'Please write at least 5 characters so our team can help you.' });
      return;
    }
    setSending(true);
    setStatus(null);
    const res = await onSubmitFeedback({ category, message: clean, image: imageDataUrl || undefined });
    setSending(false);
    if (res.ok) {
      setMessage('');
      setImageDataUrl('');
      setStatus({ ok: true, text: 'Thank you! Your feedback has been sent to our Admin team.' });
    } else {
      setStatus({ ok: false, text: res.error || 'Could not send feedback. Please try again.' });
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl ludo-pod-frame p-6 relative">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-blue-950 text-blue-200 hover:text-white flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>

        <h3 className="font-display text-2xl font-extrabold text-amber-300 mb-1 flex items-center gap-2">
          <MessageSquare className="w-6 h-6" /> Player Feedback
        </h3>
        <p className="text-xs text-blue-100/80 mb-4">
          Sending as <strong className="text-white">{profile.name}</strong> ({profile.playerId}). All admins can review and solve your issue!
        </p>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-blue-200 mb-1">Topic / Issue Type</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-blue-950 border border-blue-400/40 text-sm font-bold text-white focus:outline-none focus:border-amber-300"
            >
              <option value="Bug / Problem">Bug / Problem</option>
              <option value="Coin / Reward Issue">Coin / Reward Issue</option>
              <option value="Theme / Avatar Idea">Theme / Avatar Idea</option>
              <option value="Audio / Video Issue">Audio / Video Issue</option>
              <option value="Other Feedback">Other Feedback</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-blue-200 mb-1">Describe your feedback or problem</label>
            <textarea
              rows={4}
              maxLength={600}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write what happened or what feature you want..."
              className="w-full px-3 py-2.5 rounded-xl bg-blue-950 border border-blue-400/40 text-sm text-white placeholder:text-blue-200/40 focus:outline-none focus:border-amber-300 resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-blue-200 mb-1">
              Attach Screenshot (Optional)
            </label>
            {imageDataUrl ? (
              <div className="relative inline-block rounded-xl overflow-hidden border-2 border-amber-300/60 bg-slate-950">
                <img
                  src={imageDataUrl}
                  alt="Feedback screenshot preview"
                  className="max-h-32 w-auto object-contain block"
                />
                <button
                  type="button"
                  onClick={() => setImageDataUrl('')}
                  title="Remove image"
                  className="absolute top-1 right-1 w-6 h-6 rounded-full bg-slate-950/90 text-white hover:bg-red-500 flex items-center justify-center"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-blue-950/75 hover:bg-blue-900 border border-dashed border-sky-400/50 text-xs font-bold text-sky-200 cursor-pointer transition">
                <ImagePlus className="w-4 h-4 text-amber-300" />
                <span>Upload Screenshot / Photo</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const resized = await fileToResizedFeedbackDataUrl(file);
                      setImageDataUrl(resized);
                      setStatus(null);
                    } catch {
                      setStatus({ ok: false, text: 'Could not read that image. Try a PNG/JPG screenshot.' });
                    }
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>

          {status && (
            <div
              className={`px-3 py-2 rounded-xl text-xs font-bold border ${
                status.ok
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                  : 'bg-red-500/20 border-red-400/40 text-red-200'
              }`}
            >
              {status.text}
            </div>
          )}

          <button
            type="submit"
            disabled={sending}
            className="w-full py-3 rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 border-2 border-yellow-100 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg hover:brightness-105 disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            {sending ? 'Sending...' : 'Send Feedback'}
          </button>
        </form>
      </div>
    </div>
  );
};
