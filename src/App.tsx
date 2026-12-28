import React, { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { P2PRoomClient } from './utils/p2pRoomClient';
import { getConfiguredBackendUrl, hasBackendServer } from './config/backend';
import { AdminPanel } from './components/AdminPanel';
import {
  TURN_DURATION_MS,
  chooseBestBotMove,
  createInitialTokens,
  getActiveColorsForCount,
  getMovableTokenIds,
  getNextTurnColor,
  getTokenGridPos,
  resolveMove,
  rollDiceWithYardAssist,
} from '../shared/ludoCore.js';
import {
  canSnakePlayerMove,
  chooseBestSnakeBotMove,
  createInitialSnakeTokens,
  resolveSnakeMove,
} from '../shared/snakesLaddersCore.js';
import type {
  ChatMessage,
  GameType,
  GiftEvent,
  PlayerColor,
  RoomState,
  StepAnimationState,
} from './types/game';
import {
  getSpinRemainingMs,
  getTodayKey,
  loadProfile,
  saveProfile,
  type AvatarCatalogItem,
  type PlayerProfile,
  type ThemeCatalogItem,
} from './utils/retentionStore';
import { createDefaultAvatarCatalog } from '../shared/avatarCatalog.js';
import {
  createDefaultThemeCatalog,
  DEFAULT_SNAKES_THEME_ID,
  DEFAULT_THEME_ID,
  isDefaultFreeTheme,
} from '../shared/themeCatalog.js';
import { soundEngine, type LibraryTrack } from './utils/soundEngine';
import { useVoiceChat } from './hooks/useVoiceChat';
import { LobbyScreen } from './components/LobbyScreen';
import { PlayerIdentityScreen } from './components/PlayerIdentityScreen';
import { StoreModal, type StoreSectionTab } from './components/StoreModal';
import { MusicLibraryModal } from './components/MusicLibraryModal';
import { WaitingRoomModal } from './components/WaitingRoomModal';
import { GameArena } from './components/GameArena';
import { TournamentsModal } from './components/TournamentsModal';
import {
  DailyRewardModal,
  FeedbackModal,
  SettingsModal,
  StatsModal,
} from './components/RetentionModals';

const STEP_MS = 145;
const SEAT_TOKENS_KEY = 'ludo_seat_tokens_v1';
const ACTIVE_MATCH_KEY = 'ludo_active_match_v1';

interface SavedActiveMatch {
  type: 'online' | 'local';
  code?: string;
  playerId: string;
  minimized: boolean;
  summary: string;
  savedAt: number;
  room?: RoomState;
}

function getAllStoredSeatTokens(): Record<string, string> {
  try {
    const localRaw = localStorage.getItem(SEAT_TOKENS_KEY);
    const sessRaw = sessionStorage.getItem(SEAT_TOKENS_KEY);
    return {
      ...(sessRaw ? JSON.parse(sessRaw) : {}),
      ...(localRaw ? JSON.parse(localRaw) : {}),
    };
  } catch {
    return {};
  }
}

function getStoredSeatToken(code: string): string | undefined {
  return getAllStoredSeatTokens()[code.toUpperCase()];
}

function storeSeatToken(code: string, seatToken?: string) {
  if (!seatToken) return;
  try {
    const map = getAllStoredSeatTokens();
    map[code.toUpperCase()] = seatToken;
    const raw = JSON.stringify(map);
    localStorage.setItem(SEAT_TOKENS_KEY, raw);
    sessionStorage.setItem(SEAT_TOKENS_KEY, raw);
  } catch {
    // ignore storage errors
  }
}

function removeStoredSeatToken(code?: string) {
  if (!code) return;
  try {
    const map = getAllStoredSeatTokens();
    delete map[code.toUpperCase()];
    const raw = JSON.stringify(map);
    localStorage.setItem(SEAT_TOKENS_KEY, raw);
    sessionStorage.setItem(SEAT_TOKENS_KEY, raw);
  } catch {
    // ignore
  }
}

function loadSavedActiveMatch(playerId?: string): SavedActiveMatch | null {
  try {
    const raw = localStorage.getItem(ACTIVE_MATCH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedActiveMatch;
    if (!parsed || !parsed.type) return null;
    if (playerId && parsed.playerId && parsed.playerId !== playerId) return null;
    // Online room grace expiry / stale local save guard (2 hours max)
    if (Date.now() - Number(parsed.savedAt || 0) > 2 * 60 * 60 * 1000) {
      localStorage.removeItem(ACTIVE_MATCH_KEY);
      return null;
    }
    if (parsed.type === 'local' && (!parsed.room || parsed.room.status !== 'playing')) {
      localStorage.removeItem(ACTIVE_MATCH_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeSavedActiveMatch(entry: SavedActiveMatch | null) {
  try {
    if (!entry) {
      localStorage.removeItem(ACTIVE_MATCH_KEY);
    } else {
      localStorage.setItem(ACTIVE_MATCH_KEY, JSON.stringify(entry));
    }
  } catch {
    // ignore quota errors
  }
}

export function App() {
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const p = window.location.pathname.toLowerCase();
    const h = window.location.hash.toLowerCase();
    const q = new URLSearchParams(window.location.search);
    return p === '/admin' || p.endsWith('/admin') || h.startsWith('#/admin') || q.get('admin') === '1';
  });
  const [serverConfig, setServerConfig] = useState<{
    dailyRewards?: number[];
    spinPrizes?: number[];
    announcement?: string;
    maintenanceMode?: boolean;
    turnDurationSec?: number;
    videoPasskeyRequired?: boolean;
    videoEntryCoins?: number;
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
    };
    music?: {
      home?: { url?: string; fileName?: string; updatedAt?: number } | null;
      game?: { url?: string; fileName?: string; updatedAt?: number } | null;
    };
  } | null>(null);
  const [profile, setProfile] = useState<PlayerProfile>(() => loadProfile());
  const [avatarCatalog, setAvatarCatalog] = useState<AvatarCatalogItem[]>(
    () => createDefaultAvatarCatalog() as AvatarCatalogItem[]
  );
  const [themeCatalog, setThemeCatalog] = useState<ThemeCatalogItem[]>(
    () => createDefaultThemeCatalog() as ThemeCatalogItem[]
  );
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [isRolling, setIsRolling] = useState(false);
  const [stepAnim, setStepAnim] = useState<StepAnimationState | null>(null);
  const [activeGifts, setActiveGifts] = useState<Partial<Record<PlayerColor, GiftEvent | null>>>({});
  const [speechBubbles, setSpeechBubbles] = useState<Partial<Record<PlayerColor, string | null>>>({});
  const [bannerToast, setBannerToast] = useState<string | null>(null);
  const [captureFlashCell, setCaptureFlashCell] = useState<{ row: number; col: number; key: number } | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [pendingMatchLabel, setPendingMatchLabel] = useState<string | null>(null);
  const [savedMatch, setSavedMatch] = useState<SavedActiveMatch | null>(() => loadSavedActiveMatch(profile.playerId));
  const [leaveSignal, setLeaveSignal] = useState(0);

  const [modal, setModal] = useState<
    'none' | 'daily' | 'store' | 'music' | 'stats' | 'settings' | 'feedback' | 'tournaments'
  >('none');
  const [musicLibrary, setMusicLibrary] = useState<LibraryTrack[]>([]);
  const [musicLibraryLoading, setMusicLibraryLoading] = useState(false);
  const [musicLibraryError, setMusicLibraryError] = useState<string | null>(null);
  const [storeTab, setStoreTab] = useState<StoreSectionTab>('avatars');
  const [verifiedVideoPasskey, setVerifiedVideoPasskey] = useState<string | null>(null);
  const [passkeyPrompt, setPasskeyPrompt] = useState<{ code: string; error?: string } | null>(null);
  const [passkeyModalInput, setPasskeyModalInput] = useState('');

  const socketRef = useRef<ReturnType<typeof io> | P2PRoomClient | null>(null);
  const pendingTimerRef = useRef<number | null>(null);
  const localTurnTimerRef = useRef<number | null>(null);
  const localBotTimerRef = useRef<number | null>(null);
  const localRollTimerRef = useRef<number | null>(null);
  const localYardDryRollsRef = useRef<Record<string, number>>({});
  const stepIntervalRef = useRef<number | null>(null);
  const stepTimeoutRef = useRef<number | null>(null);
  const stepAnimRef = useRef<boolean>(false);
  const diceRollTimerRef = useRef<number | null>(null);
  const roomRef = useRef<RoomState | null>(null);
  const matchRewardRecordedRef = useRef(false);
  const hasAutoJoinedRef = useRef(false);
  const hasAttemptedRejoinRef = useRef(false);

  roomRef.current = room;

  useEffect(() => {
    soundEngine.enabled = profile.soundEnabled;
  }, [profile.soundEnabled]);

  const isMusicDisabledByAdmin = serverConfig?.features?.musicStore === false;

  useEffect(() => {
    soundEngine.setMusicEnabled(profile.musicEnabled && !isMusicDisabledByAdmin);
  }, [profile.musicEnabled, isMusicDisabledByAdmin]);

  useEffect(() => {
    soundEngine.setMusicVolume(profile.musicVolume ?? 0.45);
  }, [profile.musicVolume]);

  const selectedTrackIdRef = useRef<string | null>(profile.selectedTrackId ?? null);
  selectedTrackIdRef.current = profile.selectedTrackId ?? null;

  const fetchMusicLibrary = useCallback(async () => {
    if (!hasBackendServer()) return;
    setMusicLibraryLoading(true);
    setMusicLibraryError(null);
    const base = getConfiguredBackendUrl().replace(/\/+$/, '');
    try {
      const res = await fetch(`${base}/api/music/library`).then((r) => r.json());
      if (res?.ok && Array.isArray(res.tracks)) {
        const resolved: LibraryTrack[] = res.tracks.map((t: any) => ({
          ...t,
          audioUrl: String(t.audioUrl || '').startsWith('/') ? `${base}${t.audioUrl}` : String(t.audioUrl || ''),
        }));
        setMusicLibrary(resolved);
        soundEngine.setLibraryTracks(resolved, selectedTrackIdRef.current);
      } else {
        setMusicLibraryError(res?.error || 'Could not load music catalog.');
      }
    } catch {
      setMusicLibraryError('Cannot reach music library right now.');
    } finally {
      setMusicLibraryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdminRoute) return;
    fetchMusicLibrary();
  }, [fetchMusicLibrary, isAdminRoute]);

  useEffect(() => {
    const base = getConfiguredBackendUrl().replace(/\/+$/, '');
    const resolveMusicUrl = (raw?: string | null) => {
      if (!raw) return null;
      return raw.startsWith('/') ? `${base}${raw}` : raw;
    };
    soundEngine.setCustomMusicUrls({
      home: resolveMusicUrl(serverConfig?.music?.home?.url),
      game: resolveMusicUrl(serverConfig?.music?.game?.url),
    });
  }, [serverConfig?.music]);

  useEffect(() => {
    soundEngine.setTheme(room?.themeId || profile.boardTheme);
  }, [profile.boardTheme, room?.themeId]);

  useEffect(() => {
    if (isAdminRoute || isMusicDisabledByAdmin) {
      soundEngine.stopMusic();
      return;
    }
    soundEngine.startMusic(room && room.status !== 'waiting' ? 'game' : 'home');
  }, [isAdminRoute, isMusicDisabledByAdmin, room?.code, room?.status, profile.musicEnabled]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (!isAdminRoute && profile.nightMode) {
      root.classList.add('night-mode');
    } else {
      root.classList.remove('night-mode');
    }
    return () => {
      root.classList.remove('night-mode');
    };
  }, [isAdminRoute, profile.nightMode]);

  useEffect(() => {
    const syncRoute = () => {
      const p = window.location.pathname.toLowerCase();
      const h = window.location.hash.toLowerCase();
      const q = new URLSearchParams(window.location.search);
      setIsAdminRoute(p === '/admin' || p.endsWith('/admin') || h.startsWith('#/admin') || q.get('admin') === '1');
    };
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  // Sync player profile, identity, avatars & live config with backend server in background (no startup wait)
  useEffect(() => {
    if (isAdminRoute || !hasBackendServer()) return;
    const base = getConfiguredBackendUrl();
    fetch(`${base}/api/public-config`)
      .then((r) => r.json())
      .then((pub) => {
        if (pub?.ok && pub.config) setServerConfig(pub.config);
      })
      .catch(() => {});
    fetch(`${base}/api/player/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        playerId: profile.playerId,
        country: profile.country,
      }),
    })
      .then((r) => r.json())
      .then((res) => {
        if (typeof res?.serverNow === 'number') {
          setServerOffsetMs(res.serverNow - Date.now());
        }
        if (Array.isArray(res?.avatars)) {
          setAvatarCatalog(res.avatars);
        }
        if (Array.isArray(res?.themes)) {
          setThemeCatalog(res.themes);
        }
        if (res?.ok && res.needsIdentity) {
          setProfile((prev) => {
            const next: PlayerProfile = { ...prev, identitySet: false };
            saveProfile(next);
            return next;
          });
        } else if (res?.ok && res.player) {
          setProfile((prev) => {
            const next: PlayerProfile = {
              ...prev,
              playerId: res.player.playerId || prev.playerId,
              name: res.player.name || prev.name,
              identitySet: res.player.identitySet !== false,
              identityRegisteredAt: res.player.identityRegisteredAt ?? prev.identityRegisteredAt,
              lastUsernameChangeAt: res.player.lastUsernameChangeAt ?? null,
              nextUsernameChangeAt: res.player.nextUsernameChangeAt ?? prev.nextUsernameChangeAt,
              avatar: res.player.avatar || prev.avatar,
              equippedAvatarId: res.player.equippedAvatarId ?? null,
              ownedAvatars: Array.isArray(res.player.ownedAvatars) ? res.player.ownedAvatars : prev.ownedAvatars,
              ownedSongs: Array.isArray(res.player.ownedSongs) ? res.player.ownedSongs : prev.ownedSongs || [],
              boardTheme: res.player.boardTheme || prev.boardTheme || DEFAULT_THEME_ID,
              snakesTheme: res.player.snakesTheme || prev.snakesTheme || DEFAULT_SNAKES_THEME_ID,
              unlockedThemes: Array.isArray(res.player.unlockedThemes) ? res.player.unlockedThemes : prev.unlockedThemes,
              coins: Number.isFinite(res.player.coins) ? res.player.coins : prev.coins,
              xp: Number.isFinite(res.player.xp) ? res.player.xp : prev.xp,
              wins: Number.isFinite(res.player.wins) ? res.player.wins : prev.wins,
              matchesPlayed: Number.isFinite(res.player.matchesPlayed) ? res.player.matchesPlayed : prev.matchesPlayed,
              trophies: Number.isFinite(res.player.trophies) ? res.player.trophies : prev.trophies || 0,
              badges: Array.isArray(res.player.badges) ? res.player.badges : prev.badges || [],
              championTitleUntil: res.player.championTitleUntil ?? prev.championTitleUntil ?? null,
              goldenDiceUnlocked: Boolean(res.player.goldenDiceUnlocked ?? prev.goldenDiceUnlocked),
              dailyClaimDay: Number.isFinite(res.player.dailyClaimDay) ? res.player.dailyClaimDay : prev.dailyClaimDay,
              lastDailyClaimDate: res.player.lastDailyClaimDate ?? prev.lastDailyClaimDate,
              lastSpinAt: res.player.lastSpinAt ?? prev.lastSpinAt,
            };
            saveProfile(next);
            return next;
          });
        }
        if (res?.config) {
          setServerConfig(res.config);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdminRoute]);

  const updateProfile = useCallback((patch: Partial<PlayerProfile> | ((prev: PlayerProfile) => PlayerProfile)) => {
    setProfile((prev) => {
      const next = typeof patch === 'function' ? patch(prev) : { ...prev, ...patch };
      saveProfile(next);
      return next;
    });
  }, []);

  const showToast = useCallback((msg: string, duration = 2200) => {
    setBannerToast(msg);
    window.setTimeout(() => {
      setBannerToast((curr) => (curr === msg ? null : curr));
    }, duration);
  }, []);

  const captureTimerRef = useRef<number | null>(null);
  const triggerCaptureFlash = useCallback((row: number, col: number) => {
    if (captureTimerRef.current) {
      window.clearTimeout(captureTimerRef.current);
      captureTimerRef.current = null;
    }
    const key = Date.now();
    setCaptureFlashCell({ row, col, key });
    captureTimerRef.current = window.setTimeout(() => {
      captureTimerRef.current = null;
      setCaptureFlashCell((curr) => (curr?.key === key ? null : curr));
    }, 5000);
  }, []);

  const triggerGiftPop = useCallback((gift: GiftEvent) => {
    soundEngine.playGiftPop();
    setActiveGifts((prev) => ({ ...prev, [gift.toColor]: gift }));
    window.setTimeout(() => {
      setActiveGifts((prev) =>
        prev[gift.toColor]?.id === gift.id ? { ...prev, [gift.toColor]: null } : prev
      );
    }, 2150);
  }, []);

  const triggerSpeechBubble = useCallback((color: PlayerColor | undefined, text: string) => {
    if (!color) return;
    setSpeechBubbles((prev) => ({ ...prev, [color]: text }));
    window.setTimeout(() => {
      setSpeechBubbles((prev) => (prev[color] === text ? { ...prev, [color]: null } : prev));
    }, 3400);
  }, []);

  // Step-by-step box-by-box cork animator
  const runStepAnimation = useCallback(
    (
      color: PlayerColor,
      tokenIndex: number,
      stepPath: number[],
      onComplete?: () => void
    ) => {
      if (stepIntervalRef.current) {
        window.clearInterval(stepIntervalRef.current);
        stepIntervalRef.current = null;
      }
      if (stepTimeoutRef.current) {
        window.clearTimeout(stepTimeoutRef.current);
        stepTimeoutRef.current = null;
      }
      if (!stepPath || stepPath.length === 0) {
        stepAnimRef.current = false;
        onComplete?.();
        return;
      }

      let idx = 0;
      stepAnimRef.current = true;
      setStepAnim({ color, tokenIndex, stepPath, currentStepIdx: 0 });
      soundEngine.playStepHop(0);

      if (stepPath.length === 1) {
        stepTimeoutRef.current = window.setTimeout(() => {
          stepTimeoutRef.current = null;
          stepAnimRef.current = false;
          onComplete?.();
          setStepAnim(null);
        }, Math.max(185, STEP_MS));
        return;
      }

      stepIntervalRef.current = window.setInterval(() => {
        idx += 1;
        if (idx >= stepPath.length) {
          if (stepIntervalRef.current) {
            window.clearInterval(stepIntervalRef.current);
            stepIntervalRef.current = null;
          }
          stepAnimRef.current = false;
          onComplete?.();
          setStepAnim(null);
          return;
        }
        soundEngine.playStepHop(idx);
        setStepAnim({ color, tokenIndex, stepPath, currentStepIdx: idx });
      }, STEP_MS);
    },
    []
  );

  // Socket.IO (when Node backend is configured) or PeerJS P2P (on static GitHub Pages without backend URL)
  const ensureSocket = useCallback(() => {
    if (socketRef.current) return socketRef.current;

    const useBackend = hasBackendServer();
    const backendUrl = getConfiguredBackendUrl();

    const socket = useBackend
      ? io(backendUrl || undefined, {
          transports: ['websocket', 'polling'],
          timeout: 20000,
        })
      : new P2PRoomClient();
    socketRef.current = socket;

    socket.on('connect_error', () => {
      if (pendingTimerRef.current) {
        window.clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
      setPendingMatchLabel(null);
      setConnectionError(
        !useBackend
          ? 'Peer connection interrupted. Check your internet connection or ask the host to recreate the room.'
          : backendUrl.includes('onrender.com')
            ? 'Unable to reach Render server from this network. If your Wi-Fi/SIM blocks onrender.com, switch network/VPN or wait 30s if server is waking up.'
            : 'Unable to reach multiplayer server. Start server or check Backend URL.'
      );
    });

    socket.on('connect', () => {
      setConnectionError(null);
      const latest = loadProfile();
      if (latest.identitySet && latest.playerId) {
        socket.emit('register_socket_identity', { playerId: latest.playerId });
      }
    });

    socket.on('room_state', (serverRoom: RoomState) => {
      if (pendingTimerRef.current) {
        window.clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
      setPendingMatchLabel(null);
      setRoom((curr) => {
        if (
          curr &&
          serverRoom &&
          curr.code === serverRoom.code &&
          (stepAnimRef.current || serverRoom.phase === 'ANIMATING')
        ) {
          return { ...serverRoom, tokens: curr.tokens };
        }
        return serverRoom;
      });
    });

    socket.on(
      'player_economy_sync',
      (data: { coins?: number; trophies?: number; badges?: string[]; goldenDiceUnlocked?: boolean }) => {
        updateProfile((prev) => ({
          ...prev,
          ...(typeof data.coins === 'number' && Number.isFinite(data.coins) ? { coins: data.coins } : {}),
          ...(typeof data.trophies === 'number' && Number.isFinite(data.trophies) ? { trophies: data.trophies } : {}),
          ...(Array.isArray(data.badges) ? { badges: data.badges } : {}),
          ...(typeof data.goldenDiceUnlocked === 'boolean' ? { goldenDiceUnlocked: data.goldenDiceUnlocked } : {}),
        }));
      }
    );

    socket.on('dice_rolled', () => {
      if (diceRollTimerRef.current) {
        window.clearTimeout(diceRollTimerRef.current);
      }
      setIsRolling(true);
      soundEngine.playDiceRoll();
      diceRollTimerRef.current = window.setTimeout(() => {
        diceRollTimerRef.current = null;
        setIsRolling(false);
      }, 360);
    });

    socket.on(
      'token_moved',
      (evt: {
        gameType?: GameType;
        color: PlayerColor;
        tokenIndex: number;
        stepPath: number[];
        captures: Array<{ color: PlayerColor; tokenIndex: number; trackIndex: number }>;
        jumpType?: 'ladder' | 'snake' | null;
        jumpFrom?: number | null;
        jumpTo?: number | null;
        reachedHome: boolean;
        toProgress: number;
      }) => {
        runStepAnimation(evt.color, evt.tokenIndex, evt.stepPath, () => {
          // Atomically lock destination progress into local room state so clearing stepAnim never snaps back
          setRoom((curr) => {
            if (!curr) return curr;
            const nextTokens: Record<PlayerColor, number[]> = { ...curr.tokens };
            const defaultArr = curr.gameType === 'snakes' ? [1] : [-1, -1, -1, -1];
            const actorArr = [...(nextTokens[evt.color] || defaultArr)];
            actorArr[evt.tokenIndex] = evt.toProgress;
            nextTokens[evt.color] = actorArr;
            if (evt.captures && evt.captures.length > 0) {
              for (const cap of evt.captures) {
                const capArr = [...(nextTokens[cap.color] || [-1, -1, -1, -1])];
                capArr[cap.tokenIndex] = -1;
                nextTokens[cap.color] = capArr;
              }
            }
            return { ...curr, tokens: nextTokens };
          });

          if (evt.jumpType === 'ladder') {
            soundEngine.playLadderClimb();
            showToast(`🪜 Ladder Boost! ${evt.jumpFrom} → ${evt.jumpTo}`, 2200);
          } else if (evt.jumpType === 'snake') {
            soundEngine.playSnakeSlide();
            showToast(`🐍 Oops! Snake Bite ${evt.jumpFrom} → ${evt.jumpTo}`, 2200);
          } else if (evt.captures && evt.captures.length > 0) {
            soundEngine.playCapture();
            if (evt.gameType !== 'snakes') {
              const pos = getTokenGridPos(evt.color, evt.tokenIndex, evt.toProgress);
              triggerCaptureFlash(pos.row, pos.col);
            }
            showToast('CUT! Bonus Roll! 💥');
          } else if (evt.reachedHome) {
            soundEngine.playHomeReached();
            showToast(evt.gameType === 'snakes' ? '🏆 100! Victory!' : 'HOME! Bonus Roll! 👑');
          }
        });
      }
    );

    socket.on('turn_timed_out', (evt: { timedOutName: string; nextName: string }) => {
      soundEngine.playTimeout();
      showToast(`⏱️ Time's up for ${evt.timedOutName}! Turn passed to ${evt.nextName}`, 2600);
    });

    socket.on('chat_message', (msg: ChatMessage) => {
      if (!msg.system) {
        soundEngine.playChatPing();
        triggerSpeechBubble(msg.color, msg.text);
      }
      setRoom((curr) => {
        if (!curr) return curr;
        if (curr.chatHistory.some((m) => m.id === msg.id)) return curr;
        return { ...curr, chatHistory: [...curr.chatHistory.slice(-79), msg] };
      });
    });

    socket.on('gift_popped', (gift: GiftEvent) => {
      triggerGiftPop(gift);
    });

    socket.on(
      'peer_mic_update',
      (upd: { playerId: string; isMicOn: boolean; isSpeaking: boolean }) => {
        setRoom((curr) => {
          if (!curr) return curr;
          return {
            ...curr,
            players: curr.players.map((p) =>
              p.playerId === upd.playerId
                ? { ...p, isMicOn: upd.isMicOn, isSpeaking: upd.isSpeaking }
                : p
            ),
          };
        });
      }
    );

    socket.on(
      'peer_camera_update',
      (upd: { playerId: string; isCameraOn: boolean }) => {
        setRoom((curr) => {
          if (!curr) return curr;
          return {
            ...curr,
            players: curr.players.map((p) =>
              p.playerId === upd.playerId ? { ...p, isCameraOn: upd.isCameraOn } : p
            ),
          };
        });
      }
    );

    socket.on('server_config_update', (cfg: any) => {
      if (cfg) setServerConfig(cfg);
    });

    socket.on('music_library_update', (data: { tracks?: LibraryTrack[] }) => {
      if (Array.isArray(data?.tracks)) {
        const base = getConfiguredBackendUrl().replace(/\/+$/, '');
        const resolved = data.tracks.map((t) => ({
          ...t,
          audioUrl: String(t.audioUrl || '').startsWith('/') ? `${base}${t.audioUrl}` : String(t.audioUrl || ''),
        }));
        setMusicLibrary(resolved);
        soundEngine.setLibraryTracks(resolved);
      }
    });

    socket.on(
      'player_economy_sync',
      (upd: {
        coins?: number;
        lastSpinAt?: number | null;
        lastSpinDate?: string | null;
        dailyClaimDay?: number;
        lastDailyClaimDate?: string | null;
      }) => {
        updateProfile((prev) => ({
          ...prev,
          coins: typeof upd.coins === 'number' ? upd.coins : prev.coins,
          lastSpinAt: upd.lastSpinAt !== undefined ? upd.lastSpinAt : prev.lastSpinAt,
          lastSpinDate: upd.lastSpinDate !== undefined ? upd.lastSpinDate : prev.lastSpinDate,
          dailyClaimDay: typeof upd.dailyClaimDay === 'number' ? upd.dailyClaimDay : prev.dailyClaimDay,
          lastDailyClaimDate:
            upd.lastDailyClaimDate !== undefined ? upd.lastDailyClaimDate : prev.lastDailyClaimDate,
        }));
      }
    );

    socket.on('player_identity_sync', (payload: { player?: any; reason?: string }) => {
      const srvPl = payload?.player;
      if (!srvPl) return;
      if (typeof srvPl.serverNow === 'number') {
        setServerOffsetMs(srvPl.serverNow - Date.now());
      }
      updateProfile((prev) => ({
        ...prev,
        playerId: srvPl.playerId || prev.playerId,
        name: srvPl.name || prev.name,
        identitySet: srvPl.identitySet !== false,
        identityRegisteredAt: srvPl.identityRegisteredAt ?? prev.identityRegisteredAt,
        lastUsernameChangeAt: srvPl.lastUsernameChangeAt ?? prev.lastUsernameChangeAt,
        nextUsernameChangeAt: srvPl.nextUsernameChangeAt ?? prev.nextUsernameChangeAt,
        avatar: srvPl.avatar || prev.avatar,
        equippedAvatarId: srvPl.equippedAvatarId ?? null,
        ownedAvatars: Array.isArray(srvPl.ownedAvatars) ? srvPl.ownedAvatars : prev.ownedAvatars,
        boardTheme: srvPl.boardTheme || prev.boardTheme || DEFAULT_THEME_ID,
        unlockedThemes: Array.isArray(srvPl.unlockedThemes) ? srvPl.unlockedThemes : prev.unlockedThemes,
        coins: Number.isFinite(srvPl.coins) ? srvPl.coins : prev.coins,
      }));
      if (payload?.reason === 'admin_rename' || payload?.reason === 'admin_reset') {
        showToast(`Admin updated your username to ${srvPl.name}`, 3200);
      }
    });

    socket.on('player_moderation', (mod: { kicked?: boolean; message?: string }) => {
      if (mod?.message) {
        showToast(mod.message, 3500);
        setConnectionError(mod.message);
      }
      if (mod?.kicked) {
        writeSavedActiveMatch(null);
        setSavedMatch(null);
        setRoom(null);
      }
    });

    socket.on('room_closed_by_admin', (info: { reason?: string }) => {
      writeSavedActiveMatch(null);
      setSavedMatch(null);
      setRoom(null);
      setConnectionError(info?.reason || 'Room was closed by an administrator.');
    });

    return socket;
  }, [runStepAnimation, showToast, triggerCaptureFlash, triggerGiftPop, triggerSpeechBubble, updateProfile]);

  // Auto-join room from ?room=CODE invite URL once identity is set
  useEffect(() => {
    if (hasAutoJoinedRef.current || !profile.identitySet) return;
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('room');
    if (inviteCode) {
      hasAutoJoinedRef.current = true;
      const s = ensureSocket();
      s.emit(
        'join_room',
        {
          code: inviteCode,
          playerId: profile.playerId,
          seatToken: getStoredSeatToken(inviteCode),
          name: profile.name,
          avatar: profile.avatar,
          country: profile.country,
          coins: profile.coins,
        },
        (res: { ok: boolean; room?: RoomState; seatToken?: string; error?: string; requiresPasskey?: boolean }) => {
          if (res?.ok && res.room) {
            storeSeatToken(res.room.code, res.seatToken);
            setRoom(res.room);
          } else if (res?.requiresPasskey) {
            setPasskeyPrompt({ code: inviteCode.toUpperCase(), error: res.error });
          } else if (res?.error) {
            setConnectionError(res.error);
          }
        }
      );
    }
  }, [ensureSocket, profile.avatar, profile.coins, profile.country, profile.identitySet, profile.name, profile.playerId]);

  const isOnlineRoom = Boolean(room && (room.mode === 'online' || room.mode === 'friends'));
  const isVideoRoom = Boolean(room && room.roomType === 'video');

  const voice = useVoiceChat({
    socket: socketRef.current,
    roomCode: room?.code || null,
    players: room?.players || [],
    myPlayerId: profile.playerId,
    enabledMode: isOnlineRoom,
    videoRoomEnabled: isVideoRoom,
  });

  // Auto-start camera in Video Call Rooms if enabled in Settings
  const autoCamStartedRoomRef = useRef<string | null>(null);
  const startCameraRef = useRef(voice.startCamera);
  startCameraRef.current = voice.startCamera;
  useEffect(() => {
    if (isVideoRoom && room?.code && profile.cameraPreferredOn && autoCamStartedRoomRef.current !== room.code) {
      autoCamStartedRoomRef.current = room.code;
      startCameraRef.current();
    }
    if (!isVideoRoom) {
      autoCamStartedRoomRef.current = null;
    }
  }, [isVideoRoom, profile.cameraPreferredOn, room?.code]);

  // Record XP/Coins/Win streak once when a match finishes
  useEffect(() => {
    if (room?.status === 'finished' && !matchRewardRecordedRef.current) {
      matchRewardRecordedRef.current = true;
      soundEngine.playWinFanfare();
      const mySeat = room.players.find((p) => p.playerId === profile.playerId);
      const myRank = mySeat ? room.rankings.indexOf(mySeat.color) : -1;
      const won = myRank === 0;
      const coinGain = won ? 500 : myRank === 1 ? 150 : 50;
      const nextStreak = won ? profile.winStreak + 1 : 0;
      updateProfile({
        coins: profile.coins + coinGain,
        xp: profile.xp + (won ? 120 : 45),
        matchesPlayed: profile.matchesPlayed + 1,
        wins: profile.wins + (won ? 1 : 0),
        winStreak: nextStreak,
        bestStreak: Math.max(profile.bestStreak, nextStreak),
      });
    } else if (room?.status === 'playing') {
      matchRewardRecordedRef.current = false;
    }
  }, [
    profile.bestStreak,
    profile.coins,
    profile.matchesPlayed,
    profile.playerId,
    profile.winStreak,
    profile.wins,
    profile.xp,
    room,
    updateProfile,
  ]);

  /* ---------------- LOCAL ENGINE (VS Computer & Pass N Play) ---------------- */
  const clearLocalTimers = useCallback(() => {
    if (localTurnTimerRef.current) {
      window.clearTimeout(localTurnTimerRef.current);
      localTurnTimerRef.current = null;
    }
    if (localBotTimerRef.current) {
      window.clearTimeout(localBotTimerRef.current);
      localBotTimerRef.current = null;
    }
    if (localRollTimerRef.current) {
      window.clearTimeout(localRollTimerRef.current);
      localRollTimerRef.current = null;
    }
  }, []);

  const startLocalTurnTimer = useCallback(
    (nextRoom: RoomState) => {
      clearLocalTimers();
      if (nextRoom.status !== 'playing') return;

      // 15-second turn timer for local modes too!
      localTurnTimerRef.current = window.setTimeout(() => {
        const curr = roomRef.current;
        if (!curr || curr.status !== 'playing' || curr.phase === 'ANIMATING') return;
        const timedOutPlayer = curr.players.find((p) => p.color === curr.turnColor);
        const nextColor = getNextTurnColor(curr.activeColors, curr.turnColor, curr.rankings);
        const nextPlayer = curr.players.find((p) => p.color === nextColor);

        soundEngine.playTimeout();
        showToast(
          `⏱️ Time's up for ${timedOutPlayer?.name || curr.turnColor}! Chance moved to ${nextPlayer?.name || nextColor}`,
          2500
        );

        const updated: RoomState = {
          ...curr,
          turnColor: nextColor,
          phase: 'ROLL',
          diceValue: null,
          consecutiveSixes: 0,
          turnDeadline: Date.now() + TURN_DURATION_MS,
          serverNow: Date.now(),
        };
        setRoom(updated);
        startLocalTurnTimer(updated);
      }, TURN_DURATION_MS);

      const activeP = nextRoom.players.find((p) => p.color === nextRoom.turnColor);
      if (activeP?.isBot) {
        localBotTimerRef.current = window.setTimeout(() => {
          const curr = roomRef.current;
          if (!curr || curr.status !== 'playing' || curr.turnColor !== activeP.color) return;
          if (curr.phase === 'ROLL') {
            handleLocalRoll();
          } else if (curr.phase === 'MOVE' && curr.diceValue) {
            const best =
              curr.gameType === 'snakes'
                ? chooseBestSnakeBotMove({ tokens: curr.tokens, color: activeP.color, diceValue: curr.diceValue })
                : chooseBestBotMove({
                    activeColors: curr.activeColors,
                    tokens: curr.tokens,
                    color: activeP.color,
                    diceValue: curr.diceValue,
                  });
            if (best !== null) handleLocalMove(best);
          }
        }, 780);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clearLocalTimers, showToast]
  );

  const handleLocalMove = useCallback(
    (tokenIndex: number) => {
      const curr = roomRef.current;
      if (!curr || curr.status !== 'playing' || curr.phase !== 'MOVE' || !curr.diceValue) return;
      const isSnakes = curr.gameType === 'snakes';
      const movable = isSnakes
        ? canSnakePlayerMove(curr.tokens[curr.turnColor], curr.diceValue)
          ? [0]
          : []
        : getMovableTokenIds(curr.tokens[curr.turnColor], curr.diceValue);
      if (!movable.includes(tokenIndex)) return;

      clearLocalTimers();

      const transition: any = isSnakes
        ? resolveSnakeMove({
            activeColors: curr.activeColors,
            tokens: curr.tokens,
            color: curr.turnColor,
            diceValue: curr.diceValue,
            rankings: curr.rankings,
          })
        : resolveMove({
            activeColors: curr.activeColors,
            tokens: curr.tokens,
            color: curr.turnColor,
            tokenIndex,
            diceValue: curr.diceValue,
            consecutiveSixes: curr.consecutiveSixes,
            rankings: curr.rankings,
          });

      const animatingState: RoomState = {
        ...curr,
        phase: 'ANIMATING',
      };
      setRoom(animatingState);

      runStepAnimation(curr.turnColor, isSnakes ? 0 : tokenIndex, transition.stepPath, () => {
        if (transition.jumpType === 'ladder') {
          soundEngine.playLadderClimb();
          showToast(`🪜 Ladder Boost! ${transition.jumpFrom} → ${transition.jumpTo}`, 2200);
        } else if (transition.jumpType === 'snake') {
          soundEngine.playSnakeSlide();
          showToast(`🐍 Snake Bite! ${transition.jumpFrom} → ${transition.jumpTo}`, 2200);
        } else if (transition.captures && transition.captures.length > 0) {
          soundEngine.playCapture();
          if (!isSnakes) {
            const pos = getTokenGridPos(curr.turnColor, tokenIndex, transition.toProgress);
            triggerCaptureFlash(pos.row, pos.col);
          }
          showToast('CUT! Bonus Roll! 💥');
          if (curr.players.find((p) => p.color === curr.turnColor)?.playerId === profile.playerId) {
            updateProfile({ captures: loadProfile().captures + transition.captures.length });
          }
        } else if (transition.reachedHome) {
          soundEngine.playHomeReached();
          showToast(isSnakes ? '🏆 Reached 100!' : 'HOME! Bonus Roll! 👑');
        }

        const nextState: RoomState = {
          ...curr,
          tokens: transition.tokens as unknown as Record<PlayerColor, number[]>,
          rankings: transition.rankings,
          status: transition.gameOver ? 'finished' : 'playing',
          turnColor: transition.nextTurnColor,
          phase: 'ROLL',
          diceValue: null,
          consecutiveSixes: transition.nextConsecutiveSixes,
          turnDeadline: transition.gameOver ? null : Date.now() + TURN_DURATION_MS,
          serverNow: Date.now(),
        };
        setRoom(nextState);
        if (!transition.gameOver) {
          startLocalTurnTimer(nextState);
        }
      });
    },
    [clearLocalTimers, profile.playerId, runStepAnimation, showToast, startLocalTurnTimer, updateProfile]
  );

  const handleLocalRoll = useCallback(() => {
    const curr = roomRef.current;
    if (!curr || curr.status !== 'playing' || curr.phase !== 'ROLL') return;

    clearLocalTimers();
    setIsRolling(true);
    soundEngine.playDiceRoll();

    const isSnakes = curr.gameType === 'snakes';
    const { roll, nextDryRolls } = rollDiceWithYardAssist({
      colorTokens: curr.tokens[curr.turnColor],
      activeColors: curr.activeColors,
      dryRolls: localYardDryRollsRef.current[curr.turnColor] || 0,
      consecutiveSixes: curr.consecutiveSixes,
    });
    localYardDryRollsRef.current[curr.turnColor] = nextDryRolls;
    const nextSixes = !isSnakes && roll === 6 ? curr.consecutiveSixes + 1 : 0;

    localRollTimerRef.current = window.setTimeout(() => {
      setIsRolling(false);
      const latest = roomRef.current;
      if (!latest || latest.status !== 'playing') return;

      if (!isSnakes && nextSixes >= 3) {
        showToast('Triple 6! Turn forfeited 😅', 1800);
        const nextColor = getNextTurnColor(latest.activeColors, latest.turnColor, latest.rankings);
        const after: RoomState = {
          ...latest,
          diceValue: roll,
          consecutiveSixes: 0,
          turnColor: nextColor,
          phase: 'ROLL',
          turnDeadline: Date.now() + TURN_DURATION_MS,
          serverNow: Date.now(),
        };
        setRoom(after);
        startLocalTurnTimer(after);
        return;
      }

      const movable = isSnakes
        ? canSnakePlayerMove(latest.tokens[latest.turnColor], roll)
          ? [0]
          : []
        : getMovableTokenIds(latest.tokens[latest.turnColor], roll);
      if (movable.length === 0) {
        const nextColor = getNextTurnColor(latest.activeColors, latest.turnColor, latest.rankings);
        const after: RoomState = {
          ...latest,
          diceValue: roll,
          phase: 'ANIMATING',
        };
        setRoom(after);
        localRollTimerRef.current = window.setTimeout(() => {
          const current = roomRef.current;
          if (!current || current.status !== 'playing') return;
          const nextState: RoomState = {
            ...after,
            turnColor: nextColor,
            phase: 'ROLL',
            diceValue: null,
            consecutiveSixes: 0,
            turnDeadline: Date.now() + TURN_DURATION_MS,
            serverNow: Date.now(),
          };
          setRoom(nextState);
          startLocalTurnTimer(nextState);
        }, 700);
        return;
      }

      const moveState: RoomState = {
        ...latest,
        diceValue: roll,
        consecutiveSixes: nextSixes,
        phase: 'MOVE',
        turnDeadline: Date.now() + TURN_DURATION_MS,
        serverNow: Date.now(),
      };
      setRoom(moveState);

      const activeP = latest.players.find((p) => p.color === latest.turnColor);
      if (movable.length === 1 && (profile.autoMoveSingle || activeP?.isBot)) {
        localBotTimerRef.current = window.setTimeout(() => handleLocalMove(movable[0]), 380);
      } else {
        startLocalTurnTimer(moveState);
      }
    }, 380);
  }, [clearLocalTimers, handleLocalMove, profile.autoMoveSingle, showToast, startLocalTurnTimer, updateProfile]);

  /* ---------------- MODE LAUNCHERS ---------------- */
  const startLocalMode = (
    mode: 'computer' | 'passplay',
    rawCount: 2 | 3 | 4 | 6 | 8,
    requestedThemeId?: string,
    gameType: GameType = 'ludo'
  ) => {
    const count = (gameType === 'snakes' && rawCount > 4 ? 4 : rawCount) as 2 | 3 | 4 | 6 | 8;
    clearLocalTimers();
    localYardDryRollsRef.current = {};
    const defaultForGame = gameType === 'snakes' ? DEFAULT_SNAKES_THEME_ID : DEFAULT_THEME_ID;
    const candidateTheme =
      requestedThemeId ||
      (gameType === 'snakes' ? profile.snakesTheme : profile.boardTheme) ||
      defaultForGame;
    const activeTheme =
      isDefaultFreeTheme(candidateTheme) || profile.unlockedThemes.includes(candidateTheme)
        ? candidateTheme
        : defaultForGame;
    const activeColors = getActiveColorsForCount(count) as PlayerColor[];
    const botNames = ['Arjun Bot', 'Priya Bot', 'Kabir Bot', 'Maya Bot', 'Rohan Bot', 'Zoya Bot', 'Vikram Bot'];
    const botAvatars = ['🦁', '🦊', '🐼', '🐯', '🦅', '🐺', '🐲'];

    const players = activeColors.map((color, idx) => {
      if (idx === 0) {
        return {
          playerId: profile.playerId,
          socketId: null,
          name: profile.name,
          avatar: profile.avatar,
          country: profile.country,
          coins: profile.coins,
          color,
          isBot: false,
          isHost: true,
          connected: true,
          isMicOn: false,
          isSpeaking: false,
        };
      }
      const isBot = mode === 'computer';
      return {
        playerId: `local_${idx}`,
        socketId: null,
        name: isBot ? botNames[(idx - 1) % botNames.length] : `Friend ${idx + 1}`,
        avatar: isBot ? botAvatars[(idx - 1) % botAvatars.length] : ['😄', '😎', '🌟', '🎮', '🔥', '👑', '⚡'][idx % 7],
        country: 'IN',
        coins: 2400 + idx * 800,
        color,
        isBot,
        isHost: false,
        connected: true,
        isMicOn: false,
        isSpeaking: false,
      };
    });

    const newRoom: RoomState = {
      code: mode === 'computer' ? 'VS-BOT' : 'PASSPLAY',
      mode,
      gameType,
      themeId: activeTheme,
      themeConfig: themeCatalog.find((t) => t.id === activeTheme) || null,
      maxPlayers: count,
      status: 'playing',
      activeColors,
      players,
      tokens: (
        gameType === 'snakes'
          ? createInitialSnakeTokens(activeColors)
          : createInitialTokens(activeColors)
      ) as unknown as Record<PlayerColor, number[]>,
      turnColor: activeColors[0],
      phase: 'ROLL',
      diceValue: null,
      consecutiveSixes: 0,
      rankings: [],
      turnDeadline: Date.now() + TURN_DURATION_MS,
      serverNow: Date.now(),
      chatHistory: [
        {
          id: 'sys_welcome',
          system: true,
          text:
            mode === 'computer'
              ? `${gameType === 'snakes' ? 'Snakes & Ladders' : 'Ludo'} (${count}P) vs Bots started!`
              : `Pass N Play ${gameType === 'snakes' ? 'Snakes & Ladders' : 'Ludo'} (${count}P) started!`,
          timestamp: Date.now(),
        },
      ],
    };

    setRoom(newRoom);
    startLocalTurnTimer(newRoom);
  };

  const beginPendingMatch = useCallback((label: string) => {
    if (pendingTimerRef.current) {
      window.clearTimeout(pendingTimerRef.current);
    }
    setPendingMatchLabel(label);
    pendingTimerRef.current = window.setTimeout(() => {
      pendingTimerRef.current = null;
      setPendingMatchLabel(null);
    }, 15000);
  }, []);

  const clearPendingMatch = useCallback(() => {
    if (pendingTimerRef.current) {
      window.clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    setPendingMatchLabel(null);
  }, []);

  // Pre-warm Socket.IO connection on mount so clicking Play Online / Friends joins without cold-start delay
  useEffect(() => {
    if (isAdminRoute || !profile.identitySet || !hasBackendServer()) return;
    ensureSocket();
  }, [ensureSocket, isAdminRoute, profile.identitySet]);

  const handlePlayOnline = (rawPlayerCount: 2 | 4 | 6 | 8, themeId?: string, gameType: GameType = 'ludo') => {
    const playerCount = (gameType === 'snakes' && rawPlayerCount > 4 ? 4 : rawPlayerCount) as 2 | 4 | 6 | 8;
    const s = ensureSocket();
    setConnectionError(null);
    beginPendingMatch(`Joining ${playerCount}P ${gameType === 'snakes' ? 'Snakes & Ladders' : 'Ludo'} match...`);
    s.emit(
      'find_online_match',
      {
        playerId: profile.playerId,
        name: profile.name,
        avatar: profile.avatar,
        country: profile.country,
        coins: profile.coins,
        maxPlayers: playerCount,
        gameType,
        themeId: themeId || profile.boardTheme || DEFAULT_THEME_ID,
      },
      (res: { ok: boolean; room?: RoomState; seatToken?: string; error?: string }) => {
        clearPendingMatch();
        if (res?.ok && res.room) {
          storeSeatToken(res.room.code, res.seatToken);
          setRoom(res.room);
        } else if (res?.error) setConnectionError(res.error);
      }
    );
  };

  const handleCreateFriendRoom = (
    rawPlayerCount: 2 | 3 | 4 | 6 | 8,
    roomType: 'standard' | 'video' = 'standard',
    passkey?: string,
    themeId?: string,
    gameType: GameType = 'ludo',
    challengeMode = false,
    stakeCoins = 0
  ) => {
    const playerCount = (gameType === 'snakes' && rawPlayerCount > 4 ? 4 : rawPlayerCount) as 2 | 3 | 4 | 6 | 8;
    const s = ensureSocket();
    setConnectionError(null);
    beginPendingMatch(roomType === 'video' ? 'Creating video room...' : 'Creating private room...');
    s.emit(
      'create_room',
      {
        playerId: profile.playerId,
        name: profile.name,
        avatar: profile.avatar,
        country: profile.country,
        coins: profile.coins,
        maxPlayers: playerCount,
        mode: 'friends',
        gameType,
        roomType,
        passkey,
        challengeMode,
        stakeCoins,
        themeId: themeId || profile.boardTheme || DEFAULT_THEME_ID,
      },
      (res: { ok: boolean; room?: RoomState; seatToken?: string; error?: string }) => {
        clearPendingMatch();
        if (res?.ok && res.room) {
          storeSeatToken(res.room.code, res.seatToken);
          setRoom(res.room);
        } else if (res?.error) setConnectionError(res.error);
      }
    );
  };

  const handleUpdateStake = (code: string, stakeCoins: number) => {
    socketRef.current?.emit(
      'update_stake',
      { code, stakeCoins },
      (res?: { ok: boolean; error?: string }) => {
        if (res && !res.ok && res.error) {
          showToast(res.error, 2600);
        } else {
          showToast(`Stake updated to 🪙 ${stakeCoins.toLocaleString()}!`, 1800);
        }
      }
    );
  };

  const handleJoinTournamentMatch = (tournamentId: string, matchId: string) => {
    const s = ensureSocket();
    setConnectionError(null);
    beginPendingMatch('Joining tournament table...');
    s.emit(
      'join_tournament_match',
      { tournamentId, matchId, playerId: profile.playerId },
      (res: { ok: boolean; room?: RoomState; seatToken?: string; error?: string }) => {
        clearPendingMatch();
        if (res?.ok && res.room) {
          storeSeatToken(res.room.code, res.seatToken);
          setModal('none');
          setRoom(res.room);
        } else if (res?.error) {
          showToast(res.error, 2600);
        }
      }
    );
  };

  const handleJoinFriendRoom = (code: string, passkey?: string) => {
    const s = ensureSocket();
    setConnectionError(null);
    beginPendingMatch(`Joining room ${code.toUpperCase()}...`);
    s.emit(
      'join_room',
      {
        code,
        playerId: profile.playerId,
        seatToken: getStoredSeatToken(code),
        name: profile.name,
        avatar: profile.avatar,
        country: profile.country,
        coins: profile.coins,
        passkey,
      },
      (res: { ok: boolean; room?: RoomState; seatToken?: string; error?: string; requiresPasskey?: boolean }) => {
        clearPendingMatch();
        if (res?.ok && res.room) {
          storeSeatToken(res.room.code, res.seatToken);
          setPasskeyPrompt(null);
          setPasskeyModalInput('');
          setRoom(res.room);
        } else if (res?.requiresPasskey) {
          setPasskeyPrompt({ code: code.toUpperCase(), error: res.error });
        } else if (res?.error) {
          setConnectionError(res.error);
        }
      }
    );
  };

  const handleVerifyVideoPasskey = (passkey: string) =>
    new Promise<{ ok: boolean; error?: string }>((resolve) => {
      const s = ensureSocket();
      s.emit('verify_video_passkey', { passkey }, (res: { ok: boolean; error?: string }) => {
        if (res?.ok) {
          setVerifiedVideoPasskey(passkey);
          resolve({ ok: true });
        } else {
          resolve({ ok: false, error: res?.error || 'Incorrect passkey.' });
        }
      });
    });

  // Persist active match so accidental phone Back / Home / refresh never loses the game
  useEffect(() => {
    if (!room) return;
    if (room.status === 'finished') {
      writeSavedActiveMatch(null);
      setSavedMatch(null);
      return;
    }
    const label = `${room.gameType === 'snakes' ? 'Snakes & Ladders' : 'Classic Ludo'} • ${room.maxPlayers}P`;
    const isOnline = room.mode === 'online' || room.mode === 'friends';
    const nextSaved: SavedActiveMatch = isOnline
      ? {
          type: 'online',
          code: room.code,
          playerId: profile.playerId,
          minimized: false,
          summary: `${label} (${room.mode === 'friends' ? 'Friends' : 'Online'})`,
          savedAt: Date.now(),
        }
      : {
          type: 'local',
          playerId: profile.playerId,
          minimized: false,
          summary: `${label} (${room.mode === 'computer' ? 'VS Computer' : 'Pass N Play'})`,
          savedAt: Date.now(),
          room,
        };
    writeSavedActiveMatch(nextSaved);
    setSavedMatch(nextSaved);
  }, [profile.playerId, room]);

  // Hardware / Phone Back Button Guard: prevents accidental exit during a match
  useEffect(() => {
    if (isAdminRoute || !room || (room.status !== 'playing' && room.status !== 'waiting')) return;
    try {
      if (window.history.state?.ludoInMatch !== room.code) {
        window.history.pushState({ ludoInMatch: room.code }, '');
      }
    } catch {
      // ignore history errors
    }

    const onPopState = () => {
      const current = roomRef.current;
      if (!current || (current.status !== 'playing' && current.status !== 'waiting')) return;
      try {
        window.history.pushState({ ludoInMatch: current.code }, '');
      } catch {
        // ignore
      }
      if (current.status === 'playing') {
        setLeaveSignal((n) => n + 1);
      } else {
        showToast('Press Leave Room button to exit the waiting room.', 2200);
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, [isAdminRoute, room?.code, room?.status, showToast]);

  // Auto-rejoin active match after accidental close / phone Back / page reload
  useEffect(() => {
    if (isAdminRoute || hasAttemptedRejoinRef.current || !profile.identitySet || room) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('room')) return;

    hasAttemptedRejoinRef.current = true;
    const saved = loadSavedActiveMatch(profile.playerId);
    if (saved && saved.minimized) return;

    if (saved?.type === 'local' && saved.room && saved.room.status === 'playing') {
      setRoom(saved.room);
      startLocalTurnTimer(saved.room);
      showToast('🔄 Restored your running match!', 2200);
      return;
    }

    if (hasBackendServer() && (saved?.type === 'online' || Object.keys(getAllStoredSeatTokens()).length > 0)) {
      const s = ensureSocket();
      s.emit(
        'rejoin_room',
        {
          code: saved?.code,
          playerId: profile.playerId,
          seatToken: saved?.code ? getStoredSeatToken(saved.code) : undefined,
          seatTokens: getAllStoredSeatTokens(),
        },
        (res: { ok: boolean; room?: RoomState; seatToken?: string; notFound?: boolean }) => {
          if (res?.ok && res.room) {
            storeSeatToken(res.room.code, res.seatToken);
            setRoom(res.room);
            showToast('🔄 Rejoined your running match!', 2200);
          } else if (res?.notFound && saved?.type === 'online') {
            writeSavedActiveMatch(null);
            setSavedMatch(null);
          }
        }
      );
    }
  }, [ensureSocket, isAdminRoute, profile.identitySet, profile.playerId, room, showToast]);

  const handleLeaveRoom = (exitMode: 'minimize' | 'leave' = 'leave') => {
    clearPendingMatch();
    clearLocalTimers();
    if (stepIntervalRef.current) {
      window.clearInterval(stepIntervalRef.current);
      stepIntervalRef.current = null;
    }
    if (stepTimeoutRef.current) {
      window.clearTimeout(stepTimeoutRef.current);
      stepTimeoutRef.current = null;
    }
    if (diceRollTimerRef.current) {
      window.clearTimeout(diceRollTimerRef.current);
      diceRollTimerRef.current = null;
    }
    if (captureTimerRef.current) {
      window.clearTimeout(captureTimerRef.current);
      captureTimerRef.current = null;
    }
    setCaptureFlashCell(null);
    setIsRolling(false);
    setStepAnim(null);
    voice.stopMic();

    const active = roomRef.current;
    const permanent = exitMode !== 'minimize' || !active || active.status !== 'playing';
    if (active && !permanent) {
      const label = `${active.gameType === 'snakes' ? 'Snakes & Ladders' : 'Classic Ludo'} • ${active.maxPlayers}P`;
      const isOnline = active.mode === 'online' || active.mode === 'friends';
      const minimizedSave: SavedActiveMatch = isOnline
        ? {
            type: 'online',
            code: active.code,
            playerId: profile.playerId,
            minimized: true,
            summary: `${label} (${active.mode === 'friends' ? 'Friends' : 'Online'})`,
            savedAt: Date.now(),
          }
        : {
            type: 'local',
            playerId: profile.playerId,
            minimized: true,
            summary: `${label} (${active.mode === 'computer' ? 'VS Computer' : 'Pass N Play'})`,
            savedAt: Date.now(),
            room: active,
          };
      writeSavedActiveMatch(minimizedSave);
      setSavedMatch(minimizedSave);
      if (isOnline && socketRef.current) {
        socketRef.current.emit('leave_room', { code: active.code, permanent: false });
      }
      showToast('Match paused in background — tap Rejoin anytime!', 2400);
    } else {
      writeSavedActiveMatch(null);
      setSavedMatch(null);
      if (active?.code) removeStoredSeatToken(active.code);
      if (isOnlineRoom && active && socketRef.current) {
        socketRef.current.emit('leave_room', { code: active.code, permanent: true });
      }
    }
    setRoom(null);
  };

  const handleRejoinSavedMatch = () => {
    const saved = loadSavedActiveMatch(profile.playerId) || savedMatch;
    if (!saved) {
      setSavedMatch(null);
      return;
    }
    if (saved.type === 'local' && saved.room) {
      const resumed = { ...saved.room, turnDeadline: Date.now() + TURN_DURATION_MS, serverNow: Date.now() };
      writeSavedActiveMatch({ ...saved, minimized: false, savedAt: Date.now() });
      setRoom(resumed);
      startLocalTurnTimer(resumed);
      return;
    }
    if (saved.type === 'online' && saved.code) {
      const s = ensureSocket();
      beginPendingMatch(`Rejoining ${saved.code}...`);
      s.emit(
        'rejoin_room',
        {
          code: saved.code,
          playerId: profile.playerId,
          seatToken: getStoredSeatToken(saved.code),
          seatTokens: getAllStoredSeatTokens(),
        },
        (res: { ok: boolean; room?: RoomState; seatToken?: string; error?: string; notFound?: boolean }) => {
          clearPendingMatch();
          if (res?.ok && res.room) {
            storeSeatToken(res.room.code, res.seatToken);
            setRoom(res.room);
          } else {
            if (res?.notFound) {
              writeSavedActiveMatch(null);
              removeStoredSeatToken(saved.code);
              setSavedMatch(null);
            }
            setConnectionError(res?.error || 'Could not rejoin that match (it may have ended).');
          }
        }
      );
    }
  };

  const handleAbandonSavedMatch = () => {
    const saved = loadSavedActiveMatch(profile.playerId) || savedMatch;
    if (saved?.type === 'online' && saved.code) {
      if (hasBackendServer() && socketRef.current) {
        socketRef.current.emit('leave_room', { code: saved.code, permanent: true });
      }
      removeStoredSeatToken(saved.code);
    }
    writeSavedActiveMatch(null);
    setSavedMatch(null);
  };

  const handleRegisterIdentity = async (
    username: string,
    starterAvatar: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (hasBackendServer()) {
      try {
        const res = await fetch(`${getConfiguredBackendUrl()}/api/player/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: username,
            avatar: starterAvatar,
            legacyPlayerId: profile.playerId,
            country: profile.country,
          }),
        }).then((r) => r.json());

        if (!res?.ok || !res.player) {
          return { ok: false, error: res?.error || 'Could not register Player Identity.' };
        }

        if (typeof res.serverNow === 'number') {
          setServerOffsetMs(res.serverNow - Date.now());
        }
        if (Array.isArray(res.avatars)) {
          setAvatarCatalog(res.avatars);
        }
        if (Array.isArray(res.themes)) {
          setThemeCatalog(res.themes);
        }

        updateProfile((prev) => ({
          ...prev,
          playerId: res.player.playerId,
          name: res.player.name,
          avatar: res.player.avatar,
          equippedAvatarId: res.player.equippedAvatarId ?? null,
          ownedAvatars: Array.isArray(res.player.ownedAvatars) ? res.player.ownedAvatars : prev.ownedAvatars,
          boardTheme: res.player.boardTheme || prev.boardTheme || DEFAULT_THEME_ID,
          unlockedThemes: Array.isArray(res.player.unlockedThemes) ? res.player.unlockedThemes : prev.unlockedThemes,
          identitySet: true,
          identityRegisteredAt: res.player.identityRegisteredAt,
          lastUsernameChangeAt: res.player.lastUsernameChangeAt ?? null,
          nextUsernameChangeAt: res.player.nextUsernameChangeAt ?? null,
          coins: Number.isFinite(res.player.coins) ? res.player.coins : prev.coins,
        }));

        if (socketRef.current) {
          socketRef.current.emit('register_socket_identity', { playerId: res.player.playerId });
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'Unable to reach server. Please try again.' };
      }
    }

    const now = Date.now();
    updateProfile((prev) => ({
      ...prev,
      name: username,
      avatar: starterAvatar,
      identitySet: true,
      identityRegisteredAt: now,
      nextUsernameChangeAt: now + 7 * 24 * 60 * 60 * 1000,
    }));
    return { ok: true };
  };

  const handleChangeUsername = async (newUsername: string): Promise<{ ok: boolean; error?: string }> => {
    if (!hasBackendServer()) {
      return { ok: false, error: 'Connect to server to change username.' };
    }
    try {
      const res = await fetch(`${getConfiguredBackendUrl()}/api/player/change-username`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: profile.playerId, newUsername }),
      }).then((r) => r.json());

      if (typeof res?.serverNow === 'number') {
        setServerOffsetMs(res.serverNow - Date.now());
      }
      if (!res?.ok || !res.player) {
        if (res?.nextUsernameChangeAt) {
          updateProfile({ nextUsernameChangeAt: res.nextUsernameChangeAt });
        }
        return { ok: false, error: res?.error || 'Could not change username.' };
      }

      updateProfile((prev) => ({
        ...prev,
        name: res.player.name,
        lastUsernameChangeAt: res.player.lastUsernameChangeAt ?? prev.lastUsernameChangeAt,
        nextUsernameChangeAt: res.player.nextUsernameChangeAt ?? prev.nextUsernameChangeAt,
      }));
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error while changing username.' };
    }
  };

  const handleBuyAvatar = async (avatarId: string): Promise<{ ok: boolean; error?: string }> => {
    if (!hasBackendServer()) {
      const item = avatarCatalog.find((a) => a.id === avatarId);
      if (!item || !item.enabled) return { ok: false, error: 'Avatar not found.' };
      if (profile.ownedAvatars.includes(avatarId)) return { ok: false, error: 'Already owned.' };
      if (profile.coins < item.price) return { ok: false, error: 'Insufficient coins!' };
      updateProfile((prev) => ({
        ...prev,
        coins: prev.coins - item.price,
        ownedAvatars: [...prev.ownedAvatars, avatarId],
        equippedAvatarId: avatarId,
        avatar: item.image,
      }));
      return { ok: true };
    }
    try {
      const res = await fetch(`${getConfiguredBackendUrl()}/api/player/avatars/buy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: profile.playerId, avatarId }),
      }).then((r) => r.json());
      if (!res?.ok || !res.player) {
        return { ok: false, error: res?.error || 'Purchase failed.' };
      }
      updateProfile((prev) => ({
        ...prev,
        coins: res.player.coins,
        ownedAvatars: Array.isArray(res.player.ownedAvatars) ? res.player.ownedAvatars : prev.ownedAvatars,
        equippedAvatarId: res.player.equippedAvatarId ?? avatarId,
        avatar: res.player.avatar || prev.avatar,
      }));
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error while buying avatar.' };
    }
  };

  const handleEquipAvatar = async (opts: { avatarId?: string; starterEmoji?: string }): Promise<{ ok: boolean; error?: string }> => {
    if (!hasBackendServer()) {
      if (opts.avatarId) {
        const item = avatarCatalog.find((a) => a.id === opts.avatarId);
        if (!item) return { ok: false, error: 'Avatar not found.' };
        updateProfile({ equippedAvatarId: opts.avatarId, avatar: item.image });
      } else if (opts.starterEmoji) {
        updateProfile({ equippedAvatarId: null, avatar: opts.starterEmoji });
      }
      return { ok: true };
    }
    try {
      const res = await fetch(`${getConfiguredBackendUrl()}/api/player/avatars/equip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: profile.playerId, ...opts }),
      }).then((r) => r.json());
      if (!res?.ok || !res.player) {
        return { ok: false, error: res?.error || 'Failed to equip avatar.' };
      }
      updateProfile((prev) => ({
        ...prev,
        equippedAvatarId: res.player.equippedAvatarId ?? null,
        avatar: res.player.avatar || prev.avatar,
      }));
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error while equipping avatar.' };
    }
  };

  const handleBuyTrack = async (track: LibraryTrack): Promise<{ ok: boolean; error?: string }> => {
    const price = Math.max(0, Number(track.price || 0));
    if (!hasBackendServer()) {
      const owned = profile.ownedSongs || [];
      if (price === 0 || owned.includes(track.id)) return { ok: true };
      if (profile.coins < price) return { ok: false, error: 'Insufficient coins!' };
      updateProfile((prev) => ({
        ...prev,
        coins: prev.coins - price,
        ownedSongs: [...(prev.ownedSongs || []), track.id],
      }));
      return { ok: true };
    }
    try {
      const res = await fetch(`${getConfiguredBackendUrl()}/api/player/music/buy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: profile.playerId, trackId: track.id }),
      }).then((r) => r.json());
      if (!res?.ok || !res.player) {
        return { ok: false, error: res?.error || 'Could not purchase song.' };
      }
      updateProfile((prev) => ({
        ...prev,
        coins: res.player.coins,
        ownedSongs: Array.isArray(res.player.ownedSongs) ? res.player.ownedSongs : prev.ownedSongs || [],
      }));
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error while purchasing song.' };
    }
  };

  const handleBuyTheme = async (themeId: string): Promise<{ ok: boolean; error?: string }> => {
    if (!hasBackendServer()) {
      const item = themeCatalog.find((t) => t.id === themeId);
      if (!item || !item.enabled) return { ok: false, error: 'Theme not found.' };
      if (isDefaultFreeTheme(themeId) || profile.unlockedThemes.includes(themeId)) {
        return { ok: false, error: 'Already owned.' };
      }
      if (profile.coins < item.price) return { ok: false, error: 'Insufficient coins!' };
      const isSnakesT = item.gameType === 'snakes' || themeId.startsWith('snakes_');
      updateProfile((prev) => ({
        ...prev,
        coins: prev.coins - item.price,
        unlockedThemes: [...prev.unlockedThemes, themeId],
        ...(isSnakesT ? { snakesTheme: themeId } : { boardTheme: themeId }),
      }));
      return { ok: true };
    }
    try {
      const res = await fetch(`${getConfiguredBackendUrl()}/api/player/themes/buy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: profile.playerId, themeId }),
      }).then((r) => r.json());
      if (!res?.ok || !res.player) {
        return { ok: false, error: res?.error || 'Theme purchase failed.' };
      }
      updateProfile((prev) => ({
        ...prev,
        coins: res.player.coins,
        unlockedThemes: Array.isArray(res.player.unlockedThemes) ? res.player.unlockedThemes : prev.unlockedThemes,
        boardTheme: res.player.boardTheme || prev.boardTheme,
        snakesTheme: res.player.snakesTheme || prev.snakesTheme,
      }));
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error while purchasing theme.' };
    }
  };

  const handleEquipTheme = async (themeId: string): Promise<{ ok: boolean; error?: string }> => {
    const isSnakesT =
      themeCatalog.find((t) => t.id === themeId)?.gameType === 'snakes' || themeId.startsWith('snakes_');
    if (!hasBackendServer()) {
      if (!isDefaultFreeTheme(themeId) && !profile.unlockedThemes.includes(themeId)) {
        return { ok: false, error: 'Purchase this theme first!' };
      }
      updateProfile(isSnakesT ? { snakesTheme: themeId } : { boardTheme: themeId });
      return { ok: true };
    }
    try {
      const res = await fetch(`${getConfiguredBackendUrl()}/api/player/themes/equip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: profile.playerId, themeId }),
      }).then((r) => r.json());
      if (!res?.ok || !res.player) {
        return { ok: false, error: res?.error || 'Failed to equip theme.' };
      }
      updateProfile((prev) => ({
        ...prev,
        unlockedThemes: Array.isArray(res.player.unlockedThemes) ? res.player.unlockedThemes : prev.unlockedThemes,
        boardTheme: res.player.boardTheme || prev.boardTheme,
        snakesTheme: res.player.snakesTheme || prev.snakesTheme,
      }));
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error while switching theme.' };
    }
  };

  const handleSubmitFeedback = async (payload: {
    category: string;
    message: string;
    image?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!hasBackendServer()) {
      return { ok: false, error: 'Feedback requires the online server connection.' };
    }
    try {
      const res = await fetch(`${getConfiguredBackendUrl()}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerId: profile.playerId,
          playerName: profile.name,
          category: payload.category,
          message: payload.message,
          image: payload.image || undefined,
        }),
      }).then((r) => r.json());
      if (!res?.ok) {
        return { ok: false, error: res?.error || 'Could not submit feedback.' };
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error while sending feedback.' };
    }
  };

  const today = getTodayKey();
  const canClaimDaily = profile.lastDailyClaimDate !== today;
  const canSpinToday = getSpinRemainingMs(profile.lastSpinAt) === 0;

  if (isAdminRoute) {
    return (
      <AdminPanel
        onExitToGame={() => {
          if (window.location.pathname.endsWith('/admin')) {
            window.history.pushState({}, '', '/');
          } else {
            window.location.hash = '';
          }
          setIsAdminRoute(false);
        }}
      />
    );
  }

  if (!profile.identitySet) {
    return (
      <PlayerIdentityScreen
        initialAvatar={profile.avatar}
        onComplete={handleRegisterIdentity}
      />
    );
  }

  // Render Waiting Lobby for Online / Play With Friends
  if (room && room.status === 'waiting') {
    const me = room.players.find((p) => p.playerId === profile.playerId);
    return (
      <WaitingRoomModal
        room={room}
        isHost={Boolean(me?.isHost)}
        myPlayerId={profile.playerId}
        myCoins={profile.coins}
        isMicOn={voice.isMicOn}
        isCameraOn={voice.isCameraOn}
        micError={voice.micError}
        cameraError={voice.cameraError}
        localVideoStream={voice.localVideoStream}
        onToggleMic={voice.toggleMic}
        onToggleCamera={voice.toggleCamera}
        onUpdateStake={(stakeCoins) => handleUpdateStake(room.code, stakeCoins)}
        isStarting={Boolean(pendingMatchLabel)}
        startingLabel={pendingMatchLabel}
        onStartMatch={(fillWithBots) => {
          beginPendingMatch('Starting match...');
          socketRef.current?.emit(
            'start_match',
            { code: room.code, fillWithBots },
            (res?: { ok: boolean; error?: string }) => {
              clearPendingMatch();
              if (res && !res.ok && res.error) setConnectionError(res.error);
            }
          );
        }}
        onLeave={() => handleLeaveRoom('leave')}
      />
    );
  }

  // Render Active Game Arena
  if (room) {
    return (
      <>
        <GameArena
          room={room}
          myPlayerId={profile.playerId}
          profile={profile}
          isRolling={isRolling}
          stepAnim={stepAnim}
          activeGifts={activeGifts}
          speechBubbles={speechBubbles}
          bannerToast={bannerToast}
          captureFlashCell={captureFlashCell}
          onRollDice={() => {
            if (isOnlineRoom) {
              socketRef.current?.emit('roll_dice', { code: room.code });
            } else {
              handleLocalRoll();
            }
          }}
          onSelectToken={(tokenIndex) => {
            if (isOnlineRoom) {
              socketRef.current?.emit('move_token', { code: room.code, tokenIndex });
            } else {
              handleLocalMove(tokenIndex);
            }
          }}
          onSendChat={(text, quickChat) => {
            if (isOnlineRoom) {
              socketRef.current?.emit('send_chat', { code: room.code, text, quickChat });
            } else {
              const sender =
                room.mode === 'passplay'
                  ? room.players.find((p) => p.color === room.turnColor)
                  : room.players[0];
              const msg: ChatMessage = {
                id: `local_${Date.now()}`,
                senderId: sender?.playerId,
                senderName: sender?.name || profile.name,
                color: sender?.color || 'blue',
                avatar: sender?.avatar || profile.avatar,
                text,
                quickChat,
                timestamp: Date.now(),
              };
              soundEngine.playChatPing();
              triggerSpeechBubble(msg.color, text);
              setRoom((curr) =>
                curr ? { ...curr, chatHistory: [...curr.chatHistory, msg] } : curr
              );
            }
          }}
          onSendGift={(toColor, emoji, label) => {
            if (isOnlineRoom) {
              socketRef.current?.emit('send_gift', { code: room.code, toColor, emoji, label });
            } else {
              triggerGiftPop({
                id: `gift_${Date.now()}`,
                fromColor: room.turnColor,
                fromName: profile.name,
                toColor,
                emoji,
                label,
                timestamp: Date.now(),
              });
            }
          }}
          onRematch={() => {
            if (isOnlineRoom) {
              socketRef.current?.emit('request_rematch', { code: room.code });
            } else {
              startLocalMode(
                room.mode === 'computer' ? 'computer' : 'passplay',
                room.maxPlayers as 2 | 3 | 4 | 6 | 8,
                room.themeId,
                room.gameType || 'ludo'
              );
            }
          }}
          onExit={(m) => handleLeaveRoom(m || 'leave')}
          externalLeaveSignal={leaveSignal}
          isMicOn={voice.isMicOn}
          isCameraOn={voice.isCameraOn}
          isSpeakerMuted={voice.isSpeakerMuted}
          onToggleMic={voice.toggleMic}
          onToggleCamera={voice.toggleCamera}
          onToggleSpeaker={() => voice.setIsSpeakerMuted((m) => !m)}
          micError={voice.micError}
          cameraError={voice.cameraError}
          localVideoStream={voice.localVideoStream}
          remoteVideoStreams={voice.remoteVideoStreams}
          voiceSupported={isOnlineRoom}
          soundEnabled={profile.soundEnabled}
          onToggleSound={() => updateProfile({ soundEnabled: !profile.soundEnabled })}
          musicEnabled={profile.musicEnabled && !isMusicDisabledByAdmin}
          onToggleMusic={() => {
            if (isMusicDisabledByAdmin) {
              showToast('Music is temporarily disabled by Admin.', 2200);
              return;
            }
            updateProfile({ musicEnabled: !profile.musicEnabled });
          }}
          nightMode={Boolean(profile.nightMode)}
          onToggleNightMode={() => updateProfile({ nightMode: !profile.nightMode })}
          themeCatalog={themeCatalog}
          onOpenSettings={() => setModal('settings')}
          onReportPlayer={
            hasBackendServer()
              ? (targetPlayerId, targetName, reason) => {
                  const base = getConfiguredBackendUrl();
                  fetch(`${base}/api/report`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      reporterId: profile.playerId,
                      targetPlayerId,
                      targetName,
                      roomCode: room.code,
                      reason,
                    }),
                  })
                    .then(() => showToast(`Reported ${targetName} to moderators.`))
                    .catch(() => {});
                }
              : undefined
          }
        />

        {modal === 'settings' && (
          <SettingsModal
            profile={profile}
            onUpdateProfile={updateProfile}
            onOpenFeedback={() => setModal('feedback')}
            inMatch
            onClose={() => setModal('none')}
          />
        )}

        {modal === 'feedback' && (
          <FeedbackModal
            profile={profile}
            onSubmitFeedback={handleSubmitFeedback}
            onClose={() => setModal('none')}
          />
        )}
      </>
    );
  }

  return (
    <>
      <LobbyScreen
        profile={profile}
        themes={themeCatalog}
        serverOffsetMs={serverOffsetMs}
        onUpdateProfile={updateProfile}
        onChangeUsername={handleChangeUsername}
        onEquipStarterAvatar={(emoji) => handleEquipAvatar({ starterEmoji: emoji })}
        onSelectTheme={handleEquipTheme}
        onOpenStoreModal={(tab = 'avatars') => {
          setStoreTab(tab);
          if (hasBackendServer()) {
            fetch(`${getConfiguredBackendUrl()}/api/avatars`)
              .then((r) => r.json())
              .then((res) => {
                if (res?.ok && Array.isArray(res.avatars)) setAvatarCatalog(res.avatars);
              })
              .catch(() => {});
            fetch(`${getConfiguredBackendUrl()}/api/themes`)
              .then((r) => r.json())
              .then((res) => {
                if (res?.ok && Array.isArray(res.themes)) setThemeCatalog(res.themes);
              })
              .catch(() => {});
          }
          setModal('store');
        }}
        onPlayOnline={handlePlayOnline}
        onCreateFriendRoom={handleCreateFriendRoom}
        onJoinFriendRoom={handleJoinFriendRoom}
        onStartComputer={(cnt, tId, gType) => startLocalMode('computer', cnt, tId, gType)}
        onStartPassPlay={(cnt, tId, gType) => startLocalMode('passplay', cnt, tId, gType)}
        onOpenDailyModal={() => setModal('daily')}
        onOpenMusicModal={() => {
          fetchMusicLibrary();
          setModal('music');
        }}
        onOpenTournamentsModal={() => setModal('tournaments')}
        onOpenStatsModal={() => setModal('stats')}
        onOpenSettingsModal={() => setModal('settings')}
        onOpenFeedbackModal={() => setModal('feedback')}
        canClaimDaily={canClaimDaily}
        canSpinToday={canSpinToday}
        connectionError={connectionError}
        onClearConnectionError={() => setConnectionError(null)}
        pendingMatchLabel={pendingMatchLabel}
        announcement={serverConfig?.announcement}
        maintenanceMode={serverConfig?.maintenanceMode}
        activeSavedMatch={savedMatch ? { summary: savedMatch.summary, code: savedMatch.code } : null}
        onRejoinSavedMatch={handleRejoinSavedMatch}
        onAbandonSavedMatch={handleAbandonSavedMatch}
        features={serverConfig?.features}
        videoPasskeyRequired={serverConfig?.videoPasskeyRequired !== false}
        videoEntryCoins={serverConfig?.videoEntryCoins || 0}
      />

      {modal === 'daily' && (
        <DailyRewardModal
          profile={profile}
          dailyRewardsOverride={serverConfig?.dailyRewards}
          spinPrizesOverride={serverConfig?.spinPrizes}
          onClaimDaily={async (amt) => {
            if (hasBackendServer()) {
              try {
                const res = await fetch(`${getConfiguredBackendUrl()}/api/player/daily-claim`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ playerId: profile.playerId }),
                }).then((r) => r.json());
                if (res?.ok && res.player) {
                  updateProfile((prev) => ({
                    ...prev,
                    coins: res.player.coins,
                    dailyClaimDay: res.player.dailyClaimDay,
                    lastDailyClaimDate: res.player.lastDailyClaimDate,
                  }));
                  return;
                }
              } catch {
                // fallback offline
              }
            }
            updateProfile((prev) => ({
              ...prev,
              coins: prev.coins + amt,
              dailyClaimDay: (prev.dailyClaimDay + 1) % 7,
              lastDailyClaimDate: today,
            }));
          }}
          onRequestServerSpin={
            hasBackendServer()
              ? async () => {
                  try {
                    const res = await fetch(`${getConfiguredBackendUrl()}/api/player/spin`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ playerId: profile.playerId }),
                    }).then((r) => r.json());
                    if (res?.ok && res.player) {
                      window.setTimeout(() => {
                        updateProfile((prev) => ({
                          ...prev,
                          coins: res.player.coins,
                          lastSpinDate: res.player.lastSpinDate,
                          lastSpinAt: res.player.lastSpinAt,
                        }));
                      }, 2400);
                      return { ok: true, prizeIndex: res.prizeIndex, reward: res.reward };
                    }
                    return { ok: false, error: res?.error };
                  } catch {
                    return { ok: false, error: 'Network error' };
                  }
                }
              : undefined
          }
          onSpinReward={(amt) =>
            updateProfile((prev) => ({
              ...prev,
              coins: prev.coins + amt,
              lastSpinDate: today,
              lastSpinAt: Date.now(),
            }))
          }
          onClose={() => setModal('none')}
        />
      )}

      {modal === 'store' && (
        <StoreModal
          initialTab={storeTab}
          profile={profile}
          avatars={avatarCatalog}
          themes={themeCatalog}
          onBuyAvatar={handleBuyAvatar}
          onEquipAvatar={handleEquipAvatar}
          onBuyTheme={handleBuyTheme}
          onEquipTheme={handleEquipTheme}
          onClose={() => setModal('none')}
        />
      )}

      {modal === 'music' && (
        <MusicLibraryModal
          tracks={musicLibrary}
          loading={musicLibraryLoading}
          error={musicLibraryError}
          musicEnabled={profile.musicEnabled}
          musicDisabledByAdmin={isMusicDisabledByAdmin}
          coins={profile.coins}
          ownedSongs={profile.ownedSongs || []}
          selectedTrackId={profile.selectedTrackId ?? null}
          onToggleMusicEnabled={() => updateProfile({ musicEnabled: !profile.musicEnabled })}
          onSelectTrack={(trackId) => updateProfile({ selectedTrackId: trackId })}
          onBuyTrack={handleBuyTrack}
          onChangeVolume={(vol) => updateProfile({ musicVolume: vol })}
          onRefresh={fetchMusicLibrary}
          onClose={() => setModal('none')}
        />
      )}

      {modal === 'stats' && (
        <StatsModal
          profile={profile}
          backendUrl={hasBackendServer() ? getConfiguredBackendUrl() : undefined}
          onClose={() => setModal('none')}
        />
      )}

      {modal === 'settings' && (
        <SettingsModal
          profile={profile}
          onUpdateProfile={updateProfile}
          onOpenFeedback={() => setModal('feedback')}
          videoPasskeyRequired={serverConfig?.videoPasskeyRequired !== false}
          videoEntryCoins={serverConfig?.videoEntryCoins || 0}
          verifiedVideoPasskey={verifiedVideoPasskey}
          onVerifyVideoPasskey={handleVerifyVideoPasskey}
          onLockVideoPasskey={() => setVerifiedVideoPasskey(null)}
          onCreateVideoRoom={(passkey, cnt) => handleCreateFriendRoom(cnt, 'video', passkey)}
          onJoinVideoRoom={(code, passkey) => handleJoinFriendRoom(code, passkey)}
          onClose={() => setModal('none')}
        />
      )}

      {modal === 'feedback' && (
        <FeedbackModal
          profile={profile}
          onSubmitFeedback={handleSubmitFeedback}
          onClose={() => setModal('none')}
        />
      )}

      {modal === 'tournaments' && (
        <TournamentsModal
          profile={profile}
          backendUrl={hasBackendServer() ? getConfiguredBackendUrl() : undefined}
          onCoinsUpdated={(coins) => updateProfile({ coins })}
          onJoinMatch={handleJoinTournamentMatch}
          onClose={() => setModal('none')}
        />
      )}

      {/* Passkey Prompt when joining a Video Call Room via Room Code or Invite Link */}
      {passkeyPrompt && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleJoinFriendRoom(passkeyPrompt.code, passkeyModalInput.trim());
            }}
            className="w-full max-w-xs rounded-3xl ludo-pod-frame p-6 relative space-y-3"
          >
            <button
              type="button"
              onClick={() => {
                setPasskeyPrompt(null);
                setPasskeyModalInput('');
              }}
              className="absolute top-4 right-4 w-7 h-7 rounded-full bg-blue-950 text-blue-200 hover:text-white font-bold text-xs"
            >
              ✕
            </button>
            <h3 className="font-display text-xl font-extrabold text-amber-300">
              🔒 Video Room Passkey
            </h3>
            <p className="text-xs text-blue-100/80">
              Room <span className="font-extrabold text-white">{passkeyPrompt.code}</span> has live video enabled. Enter the passkey to join:
            </p>
            <input
              type="password"
              autoFocus
              maxLength={12}
              value={passkeyModalInput}
              onChange={(e) => setPasskeyModalInput(e.target.value)}
              placeholder="Enter Passkey"
              className="w-full px-3.5 py-2.5 rounded-xl bg-blue-950 border-2 border-sky-400/50 text-white font-extrabold tracking-widest text-sm focus:outline-none focus:border-amber-300"
            />
            {passkeyPrompt.error && (
              <div className="text-xs font-bold text-red-300">{passkeyPrompt.error}</div>
            )}
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm"
            >
              Join Video Call Room
            </button>
          </form>
        </div>
      )}
    </>
  );
}

export default App;
