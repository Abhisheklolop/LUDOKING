import React, { useEffect, useState } from 'react';
import {
  Crown,
  Download,
  Gift,
  Globe,
  MessageSquare,
  Music,
  Palette,
  Settings,
  Share,
  ShoppingBag,
  Sparkles,
  Trophy,
  Users,
  Bot,
  Smartphone,
  Flame,
  Lock,
  Moon,
  Sun,
  Video,
  X,
} from 'lucide-react';
import { usePwaInstall } from '../hooks/usePwaInstall';
import type { PlayerProfile, ThemeCatalogItem } from '../utils/retentionStore';
import {
  BOARD_THEMES,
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
  themes?: ThemeCatalogItem[];
  serverOffsetMs: number;
  onUpdateProfile: (patch: Partial<PlayerProfile>) => void;
  onChangeUsername: (newUsername: string) => Promise<{ ok: boolean; error?: string }>;
  onEquipStarterAvatar: (emoji: string) => Promise<{ ok: boolean; error?: string }>;
  onSelectTheme?: (themeId: string) => Promise<{ ok: boolean; error?: string }>;
  onOpenStoreModal?: (tab?: 'avatars' | 'ludo_themes' | 'snakes_themes') => void;
  onOpenShopModal?: () => void;
  onOpenAvatarStore?: () => void;
  onPlayOnline: (playerCount: 2 | 4 | 6 | 8, themeId?: string, gameType?: 'ludo' | 'snakes') => void;
  onCreateFriendRoom: (
    playerCount: 2 | 3 | 4 | 6 | 8,
    roomType?: 'standard' | 'video',
    passkey?: string,
    themeId?: string,
    gameType?: 'ludo' | 'snakes',
    challengeMode?: boolean,
    stakeCoins?: number
  ) => void;
  onJoinFriendRoom: (code: string, passkey?: string) => void;
  onStartComputer: (playerCount: 2 | 3 | 4 | 6 | 8, themeId?: string, gameType?: 'ludo' | 'snakes') => void;
  onStartPassPlay: (playerCount: 2 | 3 | 4 | 6 | 8, themeId?: string, gameType?: 'ludo' | 'snakes') => void;
  onOpenDailyModal: () => void;
  onOpenMusicModal?: () => void;
  onOpenTournamentsModal?: () => void;
  onOpenStatsModal: () => void;
  onOpenSettingsModal: () => void;
  onOpenFeedbackModal?: () => void;
  canClaimDaily: boolean;
  canSpinToday: boolean;
  connectionError?: string | null;
  onClearConnectionError?: () => void;
  pendingMatchLabel?: string | null;
  announcement?: string;
  maintenanceMode?: boolean;
  activeSavedMatch?: {
    summary: string;
    code?: string;
  } | null;
  onRejoinSavedMatch?: () => void;
  onAbandonSavedMatch?: () => void;
  features?: {
    onlineMode?: boolean;
    friendsMode?: boolean;
    snakesMode?: boolean;
    tournamentsMode?: boolean;
    musicStore?: boolean;
    videoRooms?: boolean;
    voiceChat?: boolean;
    gifts?: boolean;
    chat?: boolean;
  } | null;
  videoPasskeyRequired?: boolean;
  videoEntryCoins?: number;
}

const AVATARS = ['👑', '😎', '🦁', '🦊', '🐼', '🐯', '🚀', '💎', '🦋', '🔥'];

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  profile,
  themes,
  serverOffsetMs,
  onUpdateProfile,
  onChangeUsername,
  onEquipStarterAvatar,
  onSelectTheme,
  onOpenStoreModal,
  onOpenAvatarStore,
  onPlayOnline,
  onCreateFriendRoom,
  onJoinFriendRoom,
  onStartComputer,
  onStartPassPlay,
  onOpenDailyModal,
  onOpenMusicModal,
  onOpenTournamentsModal,
  onOpenShopModal,
  onOpenStatsModal,
  onOpenSettingsModal,
  onOpenFeedbackModal,
  canClaimDaily,
  canSpinToday,
  connectionError,
  onClearConnectionError,
  pendingMatchLabel,
  announcement,
  maintenanceMode,
  activeSavedMatch,
  onRejoinSavedMatch,
  onAbandonSavedMatch,
  features,
  videoPasskeyRequired = true,
  videoEntryCoins = 0,
}) => {
  const [activeSheet, setActiveSheet] = useState<'none' | 'online' | 'friends' | 'computer' | 'passplay'>('none');
  const [playerCount, setPlayerCount] = useState<2 | 3 | 4 | 6 | 8>(4);
  const [gameType, setGameType] = useState<'ludo' | 'snakes'>('ludo');
  const [disabledToast, setDisabledToast] = useState<string | null>(null);
  const [challengeMode, setChallengeMode] = useState(false);
  const [stakeCoins, setStakeCoins] = useState<string>('1000');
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

  const onlineDisabled = features?.onlineMode === false;
  const friendsDisabled = features?.friendsMode === false;
  const snakesDisabled = features?.snakesMode === false;
  const tournamentsDisabled = features?.tournamentsMode === false;
  const musicDisabled = features?.musicStore === false;
  const videoRoomsDisabled = features?.videoRooms === false;

  useEffect(() => {
    if (snakesDisabled && gameType === 'snakes') {
      setGameType('ludo');
    }
  }, [snakesDisabled, gameType]);

  useEffect(() => {
    if (videoRoomsDisabled && roomType === 'video') {
      setRoomType('standard');
    }
  }, [videoRoomsDisabled, roomType]);

  const notifyDisabled = (msg: string) => {
    setDisabledToast(msg);
    window.setTimeout(() => setDisabledToast((cur) => (cur === msg ? null : cur)), 2800);
  };

  const spinRemainingMs = getSpinRemainingMs(profile.lastSpinAt, nowMs);
  const spinReady = spinRemainingMs === 0;
  const rank = getRankFromXp(profile.xp);
  const pwa = usePwaInstall();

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

        {/* Currency + Music + Install App + Daily Reward Alert */}
        <div className="flex items-center gap-2">
          {!pwa.isStandalone && (
            <button
              type="button"
              onClick={pwa.triggerInstall}
              title="Install Game on Phone Home Screen"
              className="px-2.5 h-10 rounded-2xl ludo-pod-frame border border-amber-300/60 flex items-center gap-1.5 text-[11px] font-extrabold text-amber-200 hover:brightness-110"
            >
              <Download className="w-3.5 h-3.5 text-amber-300" />
              <span className="hidden sm:inline">Install App</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onUpdateProfile({ nightMode: !profile.nightMode })}
            title={profile.nightMode ? 'Switch to Light Mode' : 'Switch to Night Mode (Eye Comfort)'}
            aria-label={profile.nightMode ? 'Switch to Light Mode' : 'Switch to Night Mode'}
            className={`px-2.5 h-10 rounded-2xl ludo-pod-frame flex items-center gap-1.5 text-xs font-extrabold hover:brightness-110 transition ${
              profile.nightMode ? 'border-amber-300 text-amber-200' : 'text-sky-200'
            }`}
          >
            {profile.nightMode ? (
              <>
                <Sun className="w-4 h-4 text-amber-300" />
                <span className="hidden sm:inline">Light</span>
              </>
            ) : (
              <>
                <Moon className="w-4 h-4 text-sky-300" />
                <span className="hidden sm:inline">Night</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              if (musicDisabled) {
                notifyDisabled('Music & Royal Music Store is temporarily disabled by Admin.');
                return;
              }
              if (onOpenMusicModal) onOpenMusicModal();
              else onUpdateProfile({ musicEnabled: !profile.musicEnabled });
            }}
            title={musicDisabled ? 'Music disabled by Admin' : 'Royal Music Store — Choose & Play Songs'}
            className={`w-10 h-10 rounded-2xl ludo-pod-frame flex items-center justify-center hover:brightness-110 relative ${
              musicDisabled ? 'opacity-50' : ''
            }`}
          >
            <Music
              className={`w-4 h-4 ${
                musicDisabled
                  ? 'text-red-400'
                  : profile.musicEnabled
                    ? 'text-emerald-300'
                    : 'text-slate-400 opacity-60'
              }`}
            />
          </button>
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
                  if (onOpenStoreModal) onOpenStoreModal('avatars');
                  else onOpenAvatarStore?.();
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
            {onOpenMusicModal && !musicDisabled && (
              <button
                type="button"
                onClick={() => {
                  setEditingProfile(false);
                  onOpenMusicModal();
                }}
                className="w-full mt-2 py-2 rounded-xl bg-gradient-to-r from-purple-600/80 to-sky-500/80 hover:brightness-110 border border-purple-400/50 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
              >
                <Music className="w-3.5 h-3.5" /> Open Royal Music Store
              </button>
            )}
          </div>
        </div>
      )}

      {(connectionError || disabledToast) && (
        <div className="relative z-20 max-w-lg mx-auto mt-3 px-4 py-2 rounded-xl bg-red-600/90 border border-red-300 text-xs sm:text-sm font-bold text-center shadow-lg">
          {disabledToast || connectionError}
        </div>
      )}

      {activeSavedMatch && onRejoinSavedMatch && (
        <div className="relative z-20 max-w-xl w-[92%] mx-auto mt-2.5 px-3.5 py-2.5 rounded-2xl bg-emerald-950/90 border-2 border-emerald-400/80 shadow-xl flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-extrabold text-emerald-300 flex items-center gap-1.5">
              <span>🎮 Active Match in Progress</span>
              {activeSavedMatch.code && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-400/20 text-emerald-200 text-[10px] font-mono">
                  {activeSavedMatch.code}
                </span>
              )}
            </div>
            <div className="text-[11px] text-emerald-100/90 truncate">{activeSavedMatch.summary}</div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRejoinSavedMatch}
              className="px-3.5 py-1.5 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 border border-yellow-200 text-slate-950 font-extrabold text-xs shadow hover:brightness-105"
            >
              Rejoin Old Game →
            </button>
            {onAbandonSavedMatch && (
              <button
                type="button"
                onClick={onAbandonSavedMatch}
                className="px-2.5 py-1.5 rounded-xl bg-red-600/25 hover:bg-red-600/40 border border-red-400/50 text-red-200 font-bold text-[11px]"
              >
                Leave
              </button>
            )}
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
        </div>
      )}

      {/* Phone Home Screen Install Banner ("Install Game App" — works without Play Store) */}
      {pwa.showBanner && (
        <div className="relative z-20 max-w-xl w-[92%] mx-auto mt-2.5 px-3.5 py-2.5 rounded-2xl ludo-pod-frame border border-amber-300/70 shadow-xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="./icon-192.png"
              alt="Ludo King Royale"
              className="w-10 h-10 rounded-xl border border-amber-300/70 shrink-0 object-cover"
            />
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-extrabold text-white truncate flex items-center gap-1.5">
                Install Game App
                <span className="px-1.5 py-0.5 rounded bg-emerald-400/20 text-emerald-300 text-[9px] font-black uppercase">
                  Free
                </span>
              </div>
              <div className="text-[10px] sm:text-[11px] text-blue-100/85 truncate">
                Save icon to your phone Home Screen — 1-tap play!
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={pwa.triggerInstall}
              className="px-3 py-1.5 rounded-xl bg-gradient-to-b from-amber-300 to-amber-500 border border-yellow-100 text-slate-950 font-extrabold text-xs flex items-center gap-1 shadow hover:brightness-105"
            >
              <Download className="w-3.5 h-3.5" /> Add
            </button>
            <button
              type="button"
              onClick={pwa.dismissBanner}
              aria-label="Dismiss install banner"
              className="w-7 h-7 rounded-full bg-blue-950/80 text-blue-200 hover:text-white flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" />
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
              onClick={() => {
                if (onlineDisabled) {
                  notifyDisabled('Play Online is temporarily disabled by Admin.');
                  return;
                }
                onClearConnectionError?.();
                setActiveSheet('online');
              }}
              className={`ludo-gold-btn rounded-3xl p-4 sm:p-5 flex flex-col items-center justify-center gap-2.5 min-h-[132px] relative ${
                onlineDisabled ? 'opacity-60' : ''
              }`}
            >
              {onlineDisabled && (
                <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-red-600 text-[9px] font-black text-white uppercase">
                  Disabled
                </span>
              )}
              <div className="w-14 h-14 rounded-2xl bg-blue-950/60 border border-amber-300/40 flex items-center justify-center">
                <Globe className="w-8 h-8 text-amber-300" />
              </div>
              <span className="font-display text-sm sm:text-base font-extrabold tracking-wide text-white drop-shadow">
                PLAY ONLINE
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (friendsDisabled) {
                  notifyDisabled('Play With Friends is temporarily disabled by Admin.');
                  return;
                }
                onClearConnectionError?.();
                setPlayerCount(2);
                setActiveSheet('friends');
              }}
              className={`ludo-gold-btn rounded-3xl p-4 sm:p-5 flex flex-col items-center justify-center gap-2.5 min-h-[132px] relative ${
                friendsDisabled ? 'opacity-60' : ''
              }`}
            >
              {friendsDisabled && (
                <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-red-600 text-[9px] font-black text-white uppercase">
                  Disabled
                </span>
              )}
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

      {/* Bottom Utility Buttons */}
      <footer className="relative z-10 pb-6 pt-2 flex flex-wrap items-center justify-center gap-2.5 sm:gap-4">
        {onOpenTournamentsModal && !tournamentsDisabled && (
          <button
            type="button"
            onClick={onOpenTournamentsModal}
            className="ludo-gold-btn px-2.5 h-10 sm:h-11 rounded-xl flex items-center justify-center gap-1 relative border-amber-300"
            title="Royal Tournaments"
          >
            <Crown className="w-4 h-4 text-yellow-300" />
            <span className="font-display text-[10px] sm:text-[11px] font-extrabold text-white">
              Tournaments
            </span>
          </button>
        )}
        <button
          type="button"
          onClick={onOpenStatsModal}
          className="ludo-gold-btn px-3 h-12 sm:h-14 rounded-2xl flex items-center justify-center gap-1.5 relative"
          title="Top 10 Leaderboard & My Stats"
        >
          <Trophy className="w-5 h-5 sm:w-6 sm:h-6 text-amber-300" />
          <span className="font-display text-[11px] sm:text-xs font-extrabold text-white hidden sm:inline">
            Ranks
          </span>
        </button>
        <button
          type="button"
          onClick={() => (onOpenStoreModal ? onOpenStoreModal('avatars') : onOpenAvatarStore?.())}
          className="ludo-gold-btn px-3.5 h-12 sm:h-14 rounded-2xl flex items-center justify-center gap-1.5"
          title="Store (Avatars, Ludo Themes & Snakes Themes)"
        >
          <ShoppingBag className="w-5 h-5 sm:w-6 sm:h-6 text-emerald-300" />
          <span className="font-display text-[11px] sm:text-xs font-extrabold text-white">
            Store
          </span>
        </button>
        {onOpenFeedbackModal && (
          <button
            type="button"
            onClick={onOpenFeedbackModal}
            className="ludo-gold-btn w-12 h-12 sm:w-14 sm:h-14 rounded-2xl flex items-center justify-center"
            title="Send Feedback"
          >
            <MessageSquare className="w-6 h-6 sm:w-7 sm:h-7 text-sky-300" />
          </button>
        )}
        <button
          type="button"
          onClick={onOpenSettingsModal}
          className="ludo-gold-btn w-12 h-12 sm:w-14 sm:h-14 rounded-2xl flex items-center justify-center"
          title="Settings"
        >
          <Settings className="w-6 h-6 sm:w-7 sm:h-7 text-amber-200" />
        </button>
      </footer>

      {/* Mode Selection Modal */}
      {activeSheet !== 'none' && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl ludo-pod-frame p-6 relative">
            <button
              type="button"
              disabled={Boolean(pendingMatchLabel)}
              onClick={() => setActiveSheet('none')}
              className="absolute top-4 right-4 w-8 h-8 rounded-full bg-blue-950 text-blue-200 hover:text-white disabled:opacity-40 font-bold"
            >
              ✕
            </button>

            <h2 className="font-display text-2xl font-extrabold text-amber-300 mb-3 flex items-center gap-2">
              <Sparkles className="w-5 h-5" />
              {activeSheet === 'online' && 'Play Online'}
              {activeSheet === 'friends' && 'Play With Friends'}
              {activeSheet === 'computer' && 'VS Computer'}
              {activeSheet === 'passplay' && 'Pass N Play'}
            </h2>

            {/* Game Selector: Ludo vs Snakes & Ladders */}
            <div className="mb-4">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-blue-200 mb-1.5">
                Game
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setGameType('ludo')}
                  className={`py-2 rounded-xl text-xs font-extrabold border-2 transition ${
                    gameType === 'ludo'
                      ? 'bg-amber-400 text-slate-950 border-yellow-100 shadow'
                      : 'bg-blue-950/70 text-white border-blue-400/30'
                  }`}
                >
                  👑 Classic Ludo
                </button>
                <button
                  type="button"
                  disabled={snakesDisabled}
                  onClick={() => {
                    if (snakesDisabled) {
                      notifyDisabled('Snakes & Ladders is temporarily disabled by Admin.');
                      return;
                    }
                    setGameType('snakes');
                    setPlayerCount((prev) => (prev > 4 ? 4 : prev));
                  }}
                  className={`py-2 rounded-xl text-xs font-extrabold border-2 transition disabled:opacity-45 ${
                    gameType === 'snakes'
                      ? 'bg-emerald-400 text-slate-950 border-emerald-100 shadow'
                      : 'bg-blue-950/70 text-white border-blue-400/30'
                  }`}
                >
                  {snakesDisabled ? '🐍 Disabled' : '🐍 Snakes & Ladders'}
                </button>
              </div>
            </div>

            {/* Player Count Selector (Snakes: 2/3/4 Players only; Classic Ludo: 2/3/4/6/8 Players) */}
            {(() => {
              const countChoices =
                gameType === 'snakes'
                  ? activeSheet === 'online'
                    ? ([2, 4] as const)
                    : ([2, 3, 4] as const)
                  : activeSheet === 'online'
                    ? ([2, 4, 6, 8] as const)
                    : ([2, 3, 4, 6, 8] as const);
              const colsCls =
                countChoices.length === 2
                  ? 'grid-cols-2'
                  : countChoices.length === 3
                    ? 'grid-cols-3'
                    : 'grid-cols-4 sm:grid-cols-5';
              return (
                <div className="mb-4">
                  <div className={`grid ${colsCls} gap-2`}>
                    {countChoices.map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setPlayerCount(cnt)}
                        className={`py-2 rounded-xl font-extrabold text-xs sm:text-sm border-2 transition ${
                          playerCount === cnt
                            ? 'bg-amber-400 text-slate-950 border-yellow-200 shadow-lg'
                            : 'bg-blue-950/70 text-white border-blue-400/30 hover:border-amber-300/60'
                        }`}
                      >
                        {cnt}P
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Arena Theme Selector (Ludo or Snakes & Ladders themes separately!) */}
            {(() => {
              const allCatalog = themes && themes.length > 0 ? themes : BOARD_THEMES;
              const isSnakesMode = gameType === 'snakes';
              const filteredThemes = allCatalog.filter((t) =>
                isSnakesMode
                  ? t.gameType === 'snakes' || t.id.startsWith('snakes_')
                  : t.gameType !== 'snakes' && !t.id.startsWith('snakes_')
              );
              const activeThemeForGame = isSnakesMode
                ? profile.snakesTheme || 'snakes_classic'
                : profile.boardTheme || 'classic';
              return (
                <div className="mb-4">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold uppercase tracking-wider text-blue-200">
                      {isSnakesMode ? 'Snakes Theme' : 'Arena Theme'}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSheet('none');
                        if (onOpenStoreModal) {
                          onOpenStoreModal(isSnakesMode ? 'snakes_themes' : 'ludo_themes');
                        } else {
                          onOpenShopModal?.();
                        }
                      }}
                      className="text-[11px] font-extrabold text-amber-300 hover:text-amber-200 underline"
                    >
                      Open Store &rarr;
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 max-h-[120px] overflow-y-auto pr-0.5">
                    {filteredThemes.map((t) => {
                      const unlocked =
                        t.id === 'classic' ||
                        t.id === 'snakes_classic' ||
                        profile.unlockedThemes.includes(t.id);
                      const selected = activeThemeForGame === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            if (unlocked) {
                              onSelectTheme?.(t.id);
                            } else {
                              setActiveSheet('none');
                              if (onOpenStoreModal) {
                                onOpenStoreModal(isSnakesMode ? 'snakes_themes' : 'ludo_themes');
                              } else {
                                onOpenShopModal?.();
                              }
                            }
                          }}
                          className={`px-2 py-1.5 rounded-xl border text-left transition flex flex-col gap-0.5 ${
                            selected
                              ? 'bg-amber-400/20 border-amber-300 text-white shadow'
                              : unlocked
                                ? 'bg-blue-950/75 border-blue-400/30 text-blue-100 hover:border-amber-300/60'
                                : 'bg-slate-900/70 border-slate-600/40 text-slate-300 hover:border-amber-400/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 text-xs font-extrabold truncate">
                            <span>{t.emblem || (isSnakesMode ? '🐍' : '👑')}</span>
                            {!unlocked && <Lock className="w-3 h-3 text-amber-300 shrink-0" />}
                          </div>
                          <span className="text-[10px] font-bold truncate">{t.name}</span>
                          {!unlocked && (
                            <span className="text-[9px] text-amber-300 font-extrabold">🪙 {t.price.toLocaleString()}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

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
                    disabled={videoRoomsDisabled}
                    onClick={() => setRoomType('video')}
                    className={`py-2 px-3 rounded-xl text-xs font-extrabold border-2 flex items-center justify-center gap-1.5 disabled:opacity-45 ${
                      roomType === 'video'
                        ? 'bg-sky-400 text-slate-950 border-sky-100'
                        : 'bg-blue-950/70 text-white border-blue-400/30'
                    }`}
                  >
                    <Video className="w-3.5 h-3.5" />
                    {videoRoomsDisabled
                      ? 'Video Off'
                      : videoEntryCoins > 0
                        ? `Video (🪙 ${videoEntryCoins})`
                        : 'Video Call'}
                  </button>
                </div>

                {roomType === 'video' &&
                  (videoPasskeyRequired ? (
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
                  ) : (
                    <div className="p-3 rounded-2xl bg-emerald-950/75 border border-emerald-400/50 text-xs font-extrabold text-emerald-200 flex items-center justify-between gap-2">
                      <span>🔓 No Passkey Needed — Start Video Call Directly!</span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-200 text-[10px] shrink-0">
                        {videoEntryCoins > 0 ? `🪙 ${videoEntryCoins} Entry` : 'Free to Play'}
                      </span>
                    </div>
                  ))}

                {/* Friends Coin Stake Challenge Option */}
                <div className="p-3 rounded-2xl bg-blue-950/70 border border-amber-400/35 space-y-2">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-xs font-extrabold text-amber-300">
                      ⚔️ Coin Stake Challenge (Winner Wins All)
                    </span>
                    <input
                      type="checkbox"
                      checked={challengeMode}
                      onChange={(e) => setChallengeMode(e.target.checked)}
                      className="w-4 h-4 accent-amber-400"
                    />
                  </label>
                  {challengeMode && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <input
                        type="number"
                        min={100}
                        max={profile.coins}
                        value={stakeCoins}
                        onChange={(e) => setStakeCoins(e.target.value)}
                        placeholder="Stake"
                        className="w-24 px-2.5 py-1.5 rounded-xl bg-slate-950 border border-amber-300/50 text-white text-xs font-extrabold"
                      />
                      {[1000, 4000, 5000].map((v) => (
                        <button
                          key={v}
                          type="button"
                          disabled={profile.coins < v}
                          onClick={() => setStakeCoins(String(v))}
                          className="px-2 py-1 rounded-lg bg-blue-900 text-[11px] font-bold text-amber-200 border border-amber-400/30 disabled:opacity-40"
                        >
                          🪙 {v.toLocaleString()}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={
                    Boolean(pendingMatchLabel) ||
                    (roomType === 'video' && videoPasskeyRequired && videoPasskey.trim().length === 0)
                  }
                  onClick={() => {
                    onCreateFriendRoom(
                      playerCount,
                      roomType,
                      videoPasskey.trim(),
                      gameType === 'snakes'
                        ? profile.snakesTheme || 'snakes_classic'
                        : profile.boardTheme || 'classic',
                      gameType,
                      challengeMode,
                      challengeMode ? Math.max(0, Math.min(profile.coins, Number(stakeCoins) || 0)) : 0
                    );
                  }}
                  className="w-full py-3.5 rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-600 disabled:opacity-60 border-2 border-amber-300 text-slate-950 font-extrabold text-base shadow-lg hover:brightness-105 transition"
                >
                  {pendingMatchLabel
                    ? pendingMatchLabel
                    : roomType === 'video'
                      ? 'Create Video Call Room'
                      : challengeMode
                        ? 'Create Stake Challenge Room'
                        : 'Create Private Room'}
                </button>

                <div className="flex gap-2 pt-1">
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
                    disabled={Boolean(pendingMatchLabel) || joinCode.trim().length < 4}
                    onClick={() => {
                      onJoinFriendRoom(joinCode.trim(), videoPasskey.trim() || undefined);
                    }}
                    className="px-5 py-2.5 rounded-xl bg-amber-400 disabled:opacity-50 text-slate-950 font-extrabold text-sm hover:bg-amber-300 transition"
                  >
                    {pendingMatchLabel ? '...' : 'Join'}
                  </button>
                </div>
                {connectionError && (
                  <div className="px-3 py-2 rounded-xl bg-red-500/20 border border-red-400/50 text-xs font-bold text-red-200 text-center">
                    {connectionError}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={Boolean(pendingMatchLabel)}
                  onClick={() => {
                    const chosenTheme =
                      gameType === 'snakes'
                        ? profile.snakesTheme || 'snakes_classic'
                        : profile.boardTheme || 'classic';
                    if (activeSheet === 'online') {
                      const onlineCnt = (playerCount === 3 ? 4 : playerCount) as 2 | 4 | 6 | 8;
                      onPlayOnline(onlineCnt, chosenTheme, gameType);
                      return;
                    }
                    if (activeSheet === 'computer') onStartComputer(playerCount, chosenTheme, gameType);
                    if (activeSheet === 'passplay') onStartPassPlay(playerCount, chosenTheme, gameType);
                    setActiveSheet('none');
                  }}
                  className="w-full py-3.5 rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 disabled:opacity-70 border-2 border-yellow-100 text-slate-950 font-extrabold text-base shadow-lg hover:brightness-105 transition"
                >
                  {pendingMatchLabel || 'Start Match Now'}
                </button>
                {activeSheet === 'online' && connectionError && (
                  <div className="px-3 py-2 rounded-xl bg-red-500/20 border border-red-400/50 text-xs font-bold text-red-200 text-center">
                    {connectionError}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {/* Manual Add-to-Home-Screen Guide Modal (for iPhone Safari / browsers without native prompt) */}
      {pwa.manualGuideMode !== 'none' && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl ludo-pod-frame p-6 relative space-y-4">
            <button
              type="button"
              onClick={pwa.closeManualGuide}
              className="absolute top-4 right-4 w-8 h-8 rounded-full bg-blue-950 text-blue-200 hover:text-white flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-3">
              <img
                src="./icon-192.png"
                alt="Ludo King Royale"
                className="w-12 h-12 rounded-2xl border-2 border-amber-300 shrink-0"
              />
              <div>
                <h3 className="font-display text-lg font-extrabold text-amber-300">
                  Add to Home Screen
                </h3>
                <p className="text-[11px] text-blue-100/80">
                  Save our app icon right next to WhatsApp &amp; Instagram!
                </p>
              </div>
            </div>

            {pwa.manualGuideMode === 'ios' ? (
              <ol className="space-y-2.5 text-xs text-blue-100 bg-blue-950/60 border border-blue-400/30 rounded-2xl p-4">
                <li className="flex items-start gap-2">
                  <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-black">1</span>
                  <span>
                    Tap the <strong className="text-white inline-flex items-center gap-1"><Share className="w-3.5 h-3.5 text-sky-300" /> Share</strong> button at the bottom of Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-black">2</span>
                  <span>
                    Scroll down and tap <strong className="text-amber-300">&quot;Add to Home Screen&quot;</strong>, then tap <strong className="text-white">Add</strong>.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-xs text-blue-100 bg-blue-950/60 border border-blue-400/30 rounded-2xl p-4">
                <li className="flex items-start gap-2">
                  <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-black">1</span>
                  <span>
                    Tap the browser menu (<strong className="text-white">⋮</strong> or <strong className="text-white">⋯</strong>) in the top-right corner of Chrome.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-black">2</span>
                  <span>
                    Tap <strong className="text-amber-300">&quot;Add to Home screen&quot;</strong> or <strong className="text-amber-300">&quot;Install app&quot;</strong>.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={pwa.closeManualGuide}
              className="w-full py-2.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm"
            >
              Got It!
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
