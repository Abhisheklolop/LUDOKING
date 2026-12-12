import React, { useEffect, useState } from 'react';
import {
  Crown,
  Gift,
  Globe,
  Palette,
  Settings,
  Sparkles,
  Trophy,
  Users,
  Bot,
  Smartphone,
  Flame,
  Lock,
  ShieldCheck,
  Video,
} from 'lucide-react';
import type { PlayerProfile } from '../utils/retentionStore';
import {
  formatCountdown,
  formatDaysCountdown,
  getRankFromXp,
  getSpinRemainingMs,
  USERNAME_COOLDOWN_MS,
  validateClientUsername,
} from '../utils/retentionStore';
import { AvatarDisplay } from './AvatarDisplay';

interface LobbyScreenProps {
  profile: PlayerProfile;
  serverOffsetMs: number;
  onUpdateProfile: (patch: Partial<PlayerProfile>) => void;
  onChangeUsername: (newUsername: string) => Promise<{ ok: boolean; error?: string }>;
  onEquipStarterAvatar: (emoji: string) => Promise<{ ok: boolean; error?: string }>;
  onOpenAvatarStore: () => void;
  onOpenAccountModal: () => void;
  onPlayOnline: (playerCount: 2 | 4) => void;
  onCreateFriendRoom: (playerCount: 2 | 3 | 4, roomType?: 'standard' | 'video', passkey?: string) => void;
  onJoinFriendRoom: (code: string, passkey?: string) => void;
  onStartComputer: (playerCount: 2 | 3 | 4) => void;
  onStartPassPlay: (playerCount: 2 | 3 | 4) => void;
  onOpenDailyModal: () => void;
  onOpenShopModal: () => void;
  onOpenStatsModal: () => void;
  onOpenSettingsModal: () => void;
  canClaimDaily: boolean;
  canSpinToday: boolean;
  connectionError?: string | null;
  announcement?: string;
  maintenanceMode?: boolean;
}

const AVATARS = ['👑', '😎', '🦁', '🦊', '🐼', '🐯', '🚀', '💎', '🦋', '🔥'];

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  profile,
  serverOffsetMs,
  onChangeUsername,
  onEquipStarterAvatar,
  onOpenAvatarStore,
  onOpenAccountModal,
  onPlayOnline,
  onCreateFriendRoom,
  onJoinFriendRoom,
  onStartComputer,
  onStartPassPlay,
  onOpenDailyModal,
  onOpenShopModal,
  onOpenStatsModal,
  onOpenSettingsModal,
  canClaimDaily,
  canSpinToday,
  connectionError,
  announcement,
  maintenanceMode,
}) => {
  const [activeSheet, setActiveSheet] = useState<'none' | 'online' | 'friends' | 'computer' | 'passplay'>('none');
  const [playerCount, setPlayerCount] = useState<2 | 3 | 4>(4);
  const [joinCode, setJoinCode] = useState('');
  const [roomType, setRoomType] = useState<'standard' | 'video'>('standard');
  const [videoPasskey, setVideoPasskey] = useState('');
  const [editingProfile, setEditingProfile] = useState(false);
  const [renameInput, setRenameInput] = useState(profile.name);
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameFeedback, setRenameFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setRenameInput(profile.name);
  }, [profile.name]);

  const effectiveServerNow = nowMs + serverOffsetMs;
  const nextRenameAt =
    profile.nextUsernameChangeAt ??
    ((profile.lastUsernameChangeAt || profile.identityRegisteredAt)
      ? (profile.lastUsernameChangeAt || profile.identityRegisteredAt || 0) + USERNAME_COOLDOWN_MS
      : null);
  const renameRemainingMs = nextRenameAt ? Math.max(0, nextRenameAt - effectiveServerNow) : 0;
  const canRenameNow = renameRemainingMs === 0;

  const handleUsernameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRenameNow || renameBusy) return;
    setRenameFeedback(null);
    const check = validateClientUsername(renameInput);
    if (!check.ok || !check.name) {
      setRenameFeedback({ ok: false, text: check.error || 'Invalid username.' });
      return;
    }
    setRenameBusy(true);
    const res = await onChangeUsername(check.name);
    setRenameBusy(false);
    if (res.ok) {
      setRenameFeedback({ ok: true, text: 'Username updated! Next change unlocks in 7 days.' });
    } else {
      setRenameFeedback({ ok: false, text: res.error || 'Could not change username.' });
    }
  };

  const spinRemainingMs = getSpinRemainingMs(profile.lastSpinAt, nowMs);
  const spinReady = spinRemainingMs === 0;
  const rank = getRankFromXp(profile.xp);

  return (
    <div className="min-h-screen w-full ludo-royal-bg ludo-royal-pattern flex flex-col justify-between overflow-x-hidden">
      {/* Floating Decorative 3D-style Dice (inspired by Image 1) */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-6 left-[28%] w-20 h-20 rounded-2xl bg-gradient-to-br from-amber-300 to-amber-500 rotate-12 opacity-30 blur-[1px] animate-float-slow" />
        <div className="absolute bottom-6 left-8 w-24 h-24 rounded-2xl bg-gradient-to-br from-amber-300 to-orange-500 -rotate-12 opacity-25 animate-float-slow" />
        <div className="absolute -bottom-8 right-10 w-24 h-24 rounded-2xl bg-gradient-to-br from-yellow-300 to-amber-500 rotate-45 opacity-25 animate-float-slow" />
      </div>

      {/* Top Profile & Currency Bar */}
      <header className="relative z-10 max-w-6xl w-full mx-auto px-4 pt-4 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setEditingProfile((v) => !v)}
          className="flex items-center gap-3 px-3.5 py-2 rounded-2xl ludo-pod-frame hover:brightness-110 transition text-left"
        >
          <div className="w-11 h-11 rounded-full bg-blue-950 border-2 border-amber-400 flex items-center justify-center overflow-hidden shadow shrink-0">
            <AvatarDisplay avatar={profile.avatar} alt={profile.name} emojiClassName="text-2xl" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-sm sm:text-base text-white">{profile.name}</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-sky-400/25 border border-sky-300/40 text-sky-200 font-mono font-bold">
                {profile.playerId}
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-extrabold">
                Lv.{rank.level}
              </span>
            </div>
            <div className="text-[11px] text-amber-200/90 font-semibold flex items-center gap-2">
              <span>{rank.title}</span>
              {profile.winStreak > 0 && (
                <span className="inline-flex items-center gap-0.5 text-orange-300">
                  <Flame className="w-3 h-3" /> {profile.winStreak} streak
                </span>
              )}
            </div>
          </div>
        </button>

        {/* Currency + Daily Reward Alert */}
        <div className="flex items-center gap-2.5">
          <div className="px-3.5 py-2 rounded-2xl ludo-pod-frame flex items-center gap-2 text-sm font-extrabold">
            <span>🪙</span>
            <span className="text-amber-300">{profile.coins.toLocaleString()}</span>
          </div>
          <button
            type="button"
            onClick={onOpenDailyModal}
            className="relative px-3.5 py-1.5 rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-600 border-2 border-amber-300 text-slate-950 font-extrabold text-xs sm:text-sm flex flex-col items-center leading-tight shadow-lg hover:scale-105 transition"
          >
            <span className="flex items-center gap-1.5">
              <Gift className="w-4 h-4" />
              <span>Daily Spin</span>
            </span>
            <span className="text-[10px] font-black tracking-wide text-slate-900/90">
              {spinReady ? 'READY NOW!' : `⏱ ${formatCountdown(spinRemainingMs)}`}
            </span>
            {(canClaimDaily || spinReady) && (
              <span className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-red-500 border-2 border-white animate-ping" />
            )}
          </button>
        </div>
      </header>

      {/* Inline Profile & 7-Day Username Manager */}
      {editingProfile && (
        <div className="relative z-20 max-w-md w-[92%] mx-auto mt-3 p-4 rounded-2xl ludo-pod-frame space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <span className="font-bold text-sm text-amber-300">Player Identity Card</span>
              <span className="ml-2 text-[10px] font-mono px-2 py-0.5 rounded-full bg-blue-950 text-sky-300 border border-sky-400/40">
                ID: {profile.playerId}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setEditingProfile(false)}
              className="text-xs text-blue-200 hover:text-white font-bold"
            >
              Done ✕
            </button>
          </div>

          <form onSubmit={handleUsernameSubmit} className="space-y-2">
            <label className="block text-[11px] font-bold text-blue-200/90">
              Change Username (1 change per 7 days)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={18}
                disabled={!canRenameNow || renameBusy}
                value={renameInput}
                onChange={(e) => setRenameInput(e.target.value)}
                placeholder="New username (3–18 chars)"
                className="flex-1 px-3 py-2 rounded-xl bg-blue-950/90 border border-amber-400/50 disabled:opacity-60 text-white text-sm font-bold focus:outline-none focus:border-amber-300"
              />
              <button
                type="submit"
                disabled={!canRenameNow || renameBusy || renameInput.trim() === profile.name}
                className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-slate-950 text-xs font-extrabold whitespace-nowrap"
              >
                {renameBusy ? 'Saving...' : 'Change'}
              </button>
            </div>
            {nextRenameAt && !canRenameNow ? (
              <div className="text-[11px] font-bold text-amber-200 bg-blue-950/80 border border-amber-400/30 rounded-xl px-3 py-1.5 flex flex-wrap items-center justify-between gap-1">
                <span>⏱ Next change: {new Date(nextRenameAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                <span className="text-amber-300 font-mono">{formatDaysCountdown(renameRemainingMs)} left</span>
              </div>
            ) : (
              <div className="text-[11px] font-bold text-emerald-300">
                ✓ Username change is available now!
              </div>
            )}
            {renameFeedback && (
              <div className={`text-[11px] font-bold ${renameFeedback.ok ? 'text-emerald-300' : 'text-red-300'}`}>
                {renameFeedback.text}
              </div>
            )}
          </form>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-bold text-blue-200/90">Quick Starter Avatars</span>
              <button
                type="button"
                onClick={() => {
                  setEditingProfile(false);
                  onOpenAvatarStore();
                }}
                className="text-[11px] font-extrabold text-amber-300 hover:text-amber-200 underline"
              >
                Open Avatar Store 👑
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {AVATARS.map((av) => (
                <button
                  key={av}
                  type="button"
                  onClick={() => onEquipStarterAvatar(av)}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center text-xl border-2 transition ${
                    !profile.equippedAvatarId && profile.avatar === av
                      ? 'border-amber-300 bg-amber-400/20 scale-110'
                      : 'border-blue-500/30 bg-blue-950/60 hover:border-amber-400/60'
                  }`}
                >
                  {av}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-blue-400/25">
            <div className="text-[11px] font-bold">
              {profile.emailVerified ? (
                <span className="text-emerald-300">✓ Synced ({profile.email || profile.authMethod})</span>
              ) : (
                <span className="text-amber-200/80">Guest ID — save progress across devices</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingProfile(false);
                onOpenAccountModal();
              }}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold flex items-center gap-1 ${
                profile.emailVerified
                  ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200'
                  : 'bg-sky-500 text-slate-950'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {profile.emailVerified ? 'Account & Devices' : 'Save / Sync Account'}
            </button>
          </div>
        </div>
      )}

      {connectionError && (
        <div className="relative z-20 max-w-lg mx-auto mt-3 px-4 py-2 rounded-xl bg-red-600/90 border border-red-300 text-xs sm:text-sm font-bold text-center shadow-lg">
          {connectionError}
          <div className="flex items-center justify-between pt-2 border-t border-blue-400/25">
            <div className="text-[11px] font-bold">
              {profile.emailVerified ? (
                <span className="text-emerald-300">✓ Synced ({profile.email || profile.authMethod})</span>
              ) : (
                <span className="text-amber-200/80">Guest ID — save progress across devices</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingProfile(false);
                onOpenAccountModal();
              }}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold flex items-center gap-1 ${
                profile.emailVerified
                  ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200'
                  : 'bg-sky-500 text-slate-950'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {profile.emailVerified ? 'Account & Devices' : 'Save / Sync Account'}
            </button>
          </div>
        </div>
      )}

      {(maintenanceMode || announcement) && (
        <div
          className={`relative z-20 max-w-xl w-[92%] mx-auto mt-2.5 px-4 py-2 rounded-xl text-xs font-extrabold text-center shadow-lg border ${
            maintenanceMode
              ? 'bg-amber-500/90 border-yellow-200 text-slate-950'
              : 'bg-blue-950/85 border-amber-400/50 text-amber-200'
          }`}
        >
          {maintenanceMode ? '🛠️ Server Maintenance Mode is active — online rooms paused briefly.' : `📢 ${announcement}`}
          <div className="flex items-center justify-between pt-2 border-t border-blue-400/25">
            <div className="text-[11px] font-bold">
              {profile.emailVerified ? (
                <span className="text-emerald-300">✓ Synced ({profile.email || profile.authMethod})</span>
              ) : (
                <span className="text-amber-200/80">Guest ID — save progress across devices</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingProfile(false);
                onOpenAccountModal();
              }}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold flex items-center gap-1 ${
                profile.emailVerified
                  ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200'
                  : 'bg-sky-500 text-slate-950'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {profile.emailVerified ? 'Account & Devices' : 'Save / Sync Account'}
            </button>
          </div>
        </div>
      )}

      {/* Main Hero Area: Left Crowned Logo + Pawns | Right 2x2 Gold-Bordered Mode Tiles (matching Image 1) */}
      <main className="relative z-10 max-w-6xl w-full mx-auto px-4 py-6 flex flex-col lg:flex-row items-center justify-center gap-8 lg:gap-14">
        {/* Left Logo Showcase */}
        <div className="flex flex-col items-center text-center max-w-xs sm:max-w-sm">
          <div className="relative rounded-3xl p-1.5 ludo-gold-frame bg-blue-950/60 shadow-2xl">
            <img
              src="./logo.jpg"
              alt="Ludo King Royale"
              className="w-56 h-56 sm:w-72 sm:h-72 object-cover rounded-2xl block"
            />
            <div className="absolute -bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap px-3 py-1 rounded-full bg-amber-400 text-slate-950 text-[11px] font-extrabold shadow-lg border border-yellow-100">
              🎙️ Voice + Video + 15s Timer
            </div>
          </div>
        </div>

        {/* Right 2x2 Glossy Gold Mode Grid (exact match to Image 1) */}
        <div className="w-full max-w-md">
          <div className="grid grid-cols-2 gap-4 sm:gap-5">
            <button
              type="button"
              onClick={() => setActiveSheet('online')}
              className="ludo-gold-btn rounded-3xl p-4 sm:p-5 flex flex-col items-center justify-center gap-2.5 min-h-[132px]"
            >
              <div className="w-14 h-14 rounded-2xl bg-blue-950/60 border border-amber-300/40 flex items-center justify-center">
                <Globe className="w-8 h-8 text-amber-300" />
              </div>
              <span className="font-display text-sm sm:text-base font-extrabold tracking-wide text-white drop-shadow">
                PLAY ONLINE
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSheet('friends')}
              className="ludo-gold-btn rounded-3xl p-4 sm:p-5 flex flex-col items-center justify-center gap-2.5 min-h-[132px]"
            >
              <div className="w-14 h-14 rounded-2xl bg-blue-950/60 border border-amber-300/40 flex items-center justify-center">
                <Users className="w-8 h-8 text-rose-400" />
              </div>
              <span className="font-display text-sm sm:text-base font-extrabold tracking-wide text-white drop-shadow">
                PLAY WITH FRIENDS
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSheet('computer')}
              className="ludo-gold-btn rounded-3xl p-4 sm:p-5 flex flex-col items-center justify-center gap-2.5 min-h-[132px]"
            >
              <div className="w-14 h-14 rounded-2xl bg-blue-950/60 border border-amber-300/40 flex items-center justify-center">
                <Bot className="w-8 h-8 text-sky-300" />
              </div>
              <span className="font-display text-sm sm:text-base font-extrabold tracking-wide text-white drop-shadow">
                COMPUTER
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSheet('passplay')}
              className="ludo-gold-btn rounded-3xl p-4 sm:p-5 flex flex-col items-center justify-center gap-2.5 min-h-[132px]"
            >
              <div className="w-14 h-14 rounded-2xl bg-blue-950/60 border border-amber-300/40 flex items-center justify-center">
                <Smartphone className="w-8 h-8 text-amber-300" />
              </div>
              <span className="font-display text-sm sm:text-base font-extrabold tracking-wide text-white drop-shadow">
                PASS N PLAY
              </span>
            </button>
          </div>
        </div>
      </main>

      {/* Bottom Utility Buttons (matching Image 1 bottom icons) */}
      <footer className="relative z-10 pb-6 pt-2 flex items-center justify-center gap-5">
        <button
          type="button"
          onClick={onOpenStatsModal}
          className="ludo-gold-btn w-14 h-14 rounded-2xl flex items-center justify-center"
          title="Stats & Ranks"
        >
          <Trophy className="w-7 h-7 text-amber-300" />
        </button>
        <button
          type="button"
          onClick={onOpenAvatarStore}
          className="ludo-gold-btn w-14 h-14 rounded-2xl flex items-center justify-center"
          title="Premium Avatar Store"
        >
          <Crown className="w-7 h-7 text-amber-300" />
        </button>
        <button
          type="button"
          onClick={onOpenShopModal}
          className="ludo-gold-btn w-14 h-14 rounded-2xl flex items-center justify-center"
          title="Board Themes & Skins"
        >
          <Palette className="w-7 h-7 text-emerald-300" />
        </button>
        <button
          type="button"
          onClick={onOpenSettingsModal}
          className="ludo-gold-btn w-14 h-14 rounded-2xl flex items-center justify-center"
          title="Settings"
        >
          <Settings className="w-7 h-7 text-amber-200" />
        </button>
      </footer>

      {/* Mode Selection Modal */}
      {activeSheet !== 'none' && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl ludo-pod-frame p-6 relative">
            <button
              type="button"
              onClick={() => setActiveSheet('none')}
              className="absolute top-4 right-4 w-8 h-8 rounded-full bg-blue-950 text-blue-200 hover:text-white font-bold"
            >
              ✕
            </button>

            <h2 className="font-display text-2xl font-extrabold text-amber-300 mb-1 flex items-center gap-2">
              <Sparkles className="w-5 h-5" />
              {activeSheet === 'online' && 'Play Online'}
              {activeSheet === 'friends' && 'Play With Friends'}
              {activeSheet === 'computer' && 'VS Computer'}
              {activeSheet === 'passplay' && 'Pass N Play'}
            </h2>
            <p className="text-xs text-blue-100/80 mb-5">
              15s turn timer • Box-by-box cork steps • Popping emoji gifts • Friends chat & live mic
            </p>

            {/* Player Count Selector */}
            <div className="mb-5">
              <label className="block text-xs font-bold uppercase tracking-wider text-blue-200 mb-2">
                Select Players
              </label>
              <div className="grid grid-cols-3 gap-2.5">
                {(activeSheet === 'online' ? ([2, 4] as const) : ([2, 3, 4] as const)).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setPlayerCount(cnt)}
                    className={`py-2.5 rounded-xl font-extrabold text-sm border-2 transition ${
                      playerCount === cnt
                        ? 'bg-amber-400 text-slate-950 border-yellow-200 shadow-lg'
                        : 'bg-blue-950/70 text-white border-blue-400/30 hover:border-amber-300/60'
                    }`}
                  >
                    {cnt} Players
                  </button>
                ))}
              </div>
            </div>

            {activeSheet === 'friends' ? (
              <div className="space-y-4">
                {/* Standard vs Passkey Video Call Room Toggle */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRoomType('standard')}
                    className={`py-2 px-3 rounded-xl text-xs font-extrabold border-2 flex items-center justify-center gap-1.5 ${
                      roomType === 'standard'
                        ? 'bg-amber-400 text-slate-950 border-yellow-100'
                        : 'bg-blue-950/70 text-white border-blue-400/30'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" /> Voice Only
                  </button>
                  <button
                    type="button"
                    onClick={() => setRoomType('video')}
                    className={`py-2 px-3 rounded-xl text-xs font-extrabold border-2 flex items-center justify-center gap-1.5 ${
                      roomType === 'video'
                        ? 'bg-sky-400 text-slate-950 border-sky-100'
                        : 'bg-blue-950/70 text-white border-blue-400/30'
                    }`}
                  >
                    <Video className="w-3.5 h-3.5" /> Video Call 🔒
                  </button>
                </div>

                {roomType === 'video' && (
                  <div className="p-3 rounded-2xl bg-blue-950/80 border border-sky-400/40">
                    <label className="block text-[11px] font-bold text-sky-200 mb-1.5 flex items-center gap-1">
                      <Lock className="w-3 h-3" /> Video Room Passkey Required
                    </label>
                    <input
                      type="password"
                      maxLength={12}
                      value={videoPasskey}
                      onChange={(e) => setVideoPasskey(e.target.value)}
                      placeholder="Enter Passkey"
                      className="w-full px-3 py-2 rounded-xl bg-blue-900 border border-blue-400/40 text-white font-bold text-sm tracking-widest focus:outline-none focus:border-sky-300"
                    />
                  </div>
                )}

                <button
                  type="button"
                  disabled={roomType === 'video' && videoPasskey.trim().length === 0}
                  onClick={() => {
                    onCreateFriendRoom(playerCount, roomType, videoPasskey.trim());
                    setActiveSheet('none');
                  }}
                  className="w-full py-3.5 rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-600 disabled:opacity-45 border-2 border-amber-300 text-slate-950 font-extrabold text-base shadow-lg hover:brightness-105 transition"
                >
                  {roomType === 'video' ? 'Create Video Call Room' : 'Create Private Room'}
                </button>

                <div className="relative flex items-center justify-center my-1">
                  <span className="h-px bg-blue-400/30 flex-1" />
                  <span className="px-3 text-[11px] font-bold text-blue-200 uppercase">Or Join Room</span>
                  <span className="h-px bg-blue-400/30 flex-1" />
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={8}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="ENTER ROOM CODE"
                    className="flex-1 px-3.5 py-2.5 rounded-xl bg-blue-950 border-2 border-blue-400/40 text-white font-extrabold tracking-widest text-sm uppercase focus:outline-none focus:border-amber-300"
                  />
                  <button
                    type="button"
                    disabled={joinCode.trim().length < 4}
                    onClick={() => {
                      onJoinFriendRoom(joinCode.trim(), videoPasskey.trim() || undefined);
                      setActiveSheet('none');
                    }}
                    className="px-5 py-2.5 rounded-xl bg-amber-400 disabled:opacity-40 text-slate-950 font-extrabold text-sm hover:bg-amber-300 transition"
                  >
                    Join
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (activeSheet === 'online') onPlayOnline(playerCount === 3 ? 4 : playerCount);
                  if (activeSheet === 'computer') onStartComputer(playerCount);
                  if (activeSheet === 'passplay') onStartPassPlay(playerCount);
                  setActiveSheet('none');
                }}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 border-2 border-yellow-100 text-slate-950 font-extrabold text-base shadow-lg hover:brightness-105 transition"
              >
                Start Match Now
              </button>
            )}
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-blue-400/25">
            <div className="text-[11px] font-bold">
              {profile.emailVerified ? (
                <span className="text-emerald-300">✓ Synced ({profile.email || profile.authMethod})</span>
              ) : (
                <span className="text-amber-200/80">Guest ID — save progress across devices</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingProfile(false);
                onOpenAccountModal();
              }}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold flex items-center gap-1 ${
                profile.emailVerified
                  ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200'
                  : 'bg-sky-500 text-slate-950'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {profile.emailVerified ? 'Account & Devices' : 'Save / Sync Account'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
