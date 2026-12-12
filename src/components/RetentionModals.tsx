import React, { useEffect, useRef, useState } from 'react';
import { Award, Check, Crown, Flame, Lock, RotateCcw, Sparkles, Video, Volume2, VolumeX, X } from 'lucide-react';
import { COLOR_META } from '../../shared/ludoCore.js';
import type { PlayerColor, PlayerInfo } from '../types/game';
import {
  BOARD_THEMES,
  DAILY_REWARDS,
  formatCountdown,
  getRankFromXp,
  getSpinRemainingMs,
  getTodayKey,
  type PlayerProfile,
} from '../utils/retentionStore';
import { soundEngine } from '../utils/soundEngine';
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

/* ---------- BOARD THEME SHOP MODAL ---------- */
export const ThemeShopModal: React.FC<{
  profile: PlayerProfile;
  onUnlockOrEquip: (themeId: PlayerProfile['boardTheme'], price: number) => void;
  onClose: () => void;
}> = ({ profile, onUnlockOrEquip, onClose }) => (
  <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
    <div className="w-full max-w-md rounded-3xl ludo-pod-frame p-6 relative">
      <button
        type="button"
        onClick={onClose}
        className="absolute top-4 right-4 w-8 h-8 rounded-full bg-blue-950 text-blue-200 hover:text-white flex items-center justify-center"
      >
        <X className="w-4 h-4" />
      </button>
      <div className="flex items-center justify-between mb-4 pr-8">
        <h3 className="font-display text-2xl font-extrabold text-amber-300">Board Themes</h3>
        <span className="text-sm font-extrabold text-amber-300">🪙 {profile.coins.toLocaleString()}</span>
      </div>

      <div className="space-y-3">
        {BOARD_THEMES.map((t) => {
          const unlocked = profile.unlockedThemes.includes(t.id);
          const equipped = profile.boardTheme === t.id;
          const canAfford = profile.coins >= t.price;

          return (
            <div
              key={t.id}
              className="rounded-2xl p-3.5 bg-blue-950/70 border border-blue-400/30 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3">
                <div
                  className={`w-11 h-11 rounded-xl border-2 ${t.bgClass}`}
                  style={{ borderColor: t.borderColor }}
                />
                <div>
                  <div className="font-extrabold text-sm text-white">{t.name}</div>
                  <div className="text-[11px] text-blue-200/80">{t.accent}</div>
                </div>
              </div>

              <button
                type="button"
                disabled={equipped || (!unlocked && !canAfford)}
                onClick={() => onUnlockOrEquip(t.id, unlocked ? 0 : t.price)}
                className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition ${
                  equipped
                    ? 'bg-emerald-500 text-slate-950'
                    : unlocked
                      ? 'bg-blue-700 hover:bg-blue-600 text-white'
                      : canAfford
                        ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                        : 'bg-slate-700 text-slate-400 cursor-not-allowed'
                }`}
              >
                {equipped ? (
                  <span className="inline-flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" /> Active
                  </span>
                ) : unlocked ? (
                  'Equip'
                ) : (
                  `🪙 ${t.price}`
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  </div>
);

/* ---------- STATS & RANK MODAL ---------- */
export const StatsModal: React.FC<{
  profile: PlayerProfile;
  onClose: () => void;
}> = ({ profile, onClose }) => {
  const rank = getRankFromXp(profile.xp);
  const winRate = profile.matchesPlayed > 0 ? Math.round((profile.wins / profile.matchesPlayed) * 100) : 0;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl ludo-pod-frame p-6 relative">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-blue-950 text-blue-200 hover:text-white flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>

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
            { label: 'Sixes Rolled', value: profile.sixesRolled },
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
    </div>
  );
};

/* ---------- SETTINGS MODAL (Server-Verified Passkey Video Call Room) ---------- */
export const SettingsModal: React.FC<{
  profile: PlayerProfile;
  onUpdateProfile: (patch: Partial<PlayerProfile>) => void;
  onClose: () => void;
  inMatch?: boolean;
  verifiedVideoPasskey?: string | null;
  onVerifyVideoPasskey?: (passkey: string) => Promise<{ ok: boolean; error?: string }>;
  onLockVideoPasskey?: () => void;
  onCreateVideoRoom?: (passkey: string, playerCount: 2 | 3 | 4) => void;
  onJoinVideoRoom?: (code: string, passkey: string) => void;
}> = ({
  profile,
  onUpdateProfile,
  onClose,
  inMatch = false,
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
              <div className="flex items-center justify-between">
                <span className="font-display text-base font-extrabold text-amber-300 flex items-center gap-1.5">
                  <Lock className="w-4 h-4" />
                  Video Call Room (Private)
                </span>
                {verifiedVideoPasskey && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-[10px] font-extrabold text-emerald-300">
                    Unlocked
                  </span>
                )}
              </div>

              {!verifiedVideoPasskey ? (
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
                        onCreateVideoRoom(verifiedVideoPasskey, videoPlayers);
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
                          onJoinVideoRoom(roomCodeInput.trim(), verifiedVideoPasskey);
                          onClose();
                        }}
                        className="px-3.5 py-2 rounded-xl bg-emerald-400 disabled:opacity-40 text-slate-950 font-extrabold text-xs"
                      >
                        Join Video
                      </button>
                    </div>
                  )}

                  {onLockVideoPasskey && (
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
