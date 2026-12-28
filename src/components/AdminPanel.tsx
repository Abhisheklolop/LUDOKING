import React, { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Ban,
  Bell,
  CheckCircle2,
  Coins,
  Crown,
  DoorClosed,
  Edit3,
  Eye,
  Flag,
  History,
  ImagePlus,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Mic,
  Music,
  Palette,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { getConfiguredBackendUrl, setConfiguredBackendUrl } from '../config/backend';
import { COLOR_META } from '../../shared/ludoCore.js';
import type { PlayerColor, StepAnimationState } from '../types/game';
import { soundEngine } from '../utils/soundEngine';
import { AvatarDisplay } from './AvatarDisplay';
import { LudoBoard } from './LudoBoard';
import { SnakesBoard } from './SnakesBoard';

const SPECTATOR_ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

const SpectatorVideoTile: React.FC<{ stream: MediaStream; name: string }> = ({ stream, name }) => {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.srcObject = stream;
      ref.current.play().catch(() => {});
    }
  }, [stream]);
  return (
    <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-sky-400/50 aspect-video">
      <video ref={ref} autoPlay playsInline muted className="w-full h-full object-cover" />
      <span className="absolute bottom-1 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-bold text-white">
        📹 {name}
      </span>
    </div>
  );
};

interface AdminUser {
  id: string;
  username: string;
  role: 'super_admin' | 'admin' | 'moderator';
  coinBudget?: number | null;
  coinSpent?: number;
  permissions: {
    viewRooms?: boolean;
    manageReports?: boolean;
    muteSuspend?: boolean;
    closeRooms?: boolean;
    renamePlayers?: boolean;
    adjustCoins?: boolean;
    resetProgress?: boolean;
    manageMusic?: boolean;
    manageAvatars?: boolean;
    manageEconomy?: boolean;
    manageAnnouncement?: boolean;
    manageFeatures?: boolean;
  };
}

type AdminTab =
  | 'dashboard'
  | 'players'
  | 'leaderboard'
  | 'avatars'
  | 'themes'
  | 'music'
  | 'rooms'
  | 'tournaments'
  | 'reports'
  | 'feedback'
  | 'staff_chat'
  | 'video'
  | 'economy'
  | 'settings'
  | 'security';

async function fileToResizedAvatarDataUrl(file: File): Promise<string> {
  const reader = new FileReader();
  const rawUrl: string = await new Promise((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image format.'));
    el.src = rawUrl;
  });
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawUrl;
  const minSide = Math.min(img.width, img.height);
  const sx = (img.width - minSide) / 2;
  const sy = (img.height - minSide) / 2;
  ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, 128, 128);
  return canvas.toDataURL('image/webp', 0.85);
}

async function fileToResizedThemeDataUrl(file: File): Promise<string> {
  const reader = new FileReader();
  const rawUrl: string = await new Promise((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image format.'));
    el.src = rawUrl;
  });
  const maxDim = 760;
  const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
  const w = Math.max(120, Math.round((img.width || maxDim) * scale));
  const h = Math.max(120, Math.round((img.height || maxDim) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawUrl;
  ctx.drawImage(img, 0, 0, w, h);
  let out = canvas.toDataURL('image/webp', 0.82);
  if (out.length > 380_000) {
    out = canvas.toDataURL('image/jpeg', 0.72);
  }
  return out;
}

const ADMIN_TOKEN_KEY = 'ludo_admin_session_token_v1';

export const AdminPanel: React.FC<{ onExitToGame: () => void }> = ({ onExitToGame }) => {
  const [backendUrl, setBackendUrl] = useState(() => getConfiguredBackendUrl());
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem(ADMIN_TOKEN_KEY));
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [serverHealth, setServerHealth] = useState<'checking' | 'online' | 'offline'>('checking');

  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Data state
  const [stats, setStats] = useState<any>(null);
  const [config, setConfig] = useState<any>(null);
  const [players, setPlayers] = useState<any[]>([]);
  const [playerQuery, setPlayerQuery] = useState('');
  const [playerStatusFilter, setPlayerStatusFilter] = useState<'all' | 'online' | 'offline'>('all');
  const [renameTarget, setRenameTarget] = useState<any | null>(null);
  const [renameNewName, setRenameNewName] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [historyModal, setHistoryModal] = useState<{ player: any; history: any[] } | null>(null);

  const [avatarAdminData, setAvatarAdminData] = useState<{ avatars: any[]; stats: any } | null>(null);
  const [newAvName, setNewAvName] = useState('');
  const [newAvCategory, setNewAvCategory] = useState<'basic' | 'rare' | 'epic' | 'legendary'>('basic');
  const [newAvPrice, setNewAvPrice] = useState(1500);
  const [newAvImage, setNewAvImage] = useState('⚔️');
  const [editAvTarget, setEditAvTarget] = useState<any | null>(null);
  const [ownersModalAv, setOwnersModalAv] = useState<any | null>(null);

  const [themeAdminData, setThemeAdminData] = useState<{ themes: any[]; playerOwnership: any[]; stats: any } | null>(null);
  const [themePriceDrafts, setThemePriceDrafts] = useState<Record<string, number>>({});
  const [themeOwnersModal, setThemeOwnersModal] = useState<any | null>(null);
  const [themePlayerSearch, setThemePlayerSearch] = useState('');
  const [newThemeName, setNewThemeName] = useState('');
  const [newThemeGameType, setNewThemeGameType] = useState<'ludo' | 'snakes'>('ludo');
  const [themeGameFilter, setThemeGameFilter] = useState<'all' | 'ludo' | 'snakes'>('all');
  const [newThemeCategory, setNewThemeCategory] = useState<'rare' | 'epic' | 'legendary'>('epic');
  const [newThemePrice, setNewThemePrice] = useState(5000);
  const [newThemeFrame, setNewThemeFrame] = useState('#f7c331');
  const [newThemeImage, setNewThemeImage] = useState('');
  const [newThemeDesc, setNewThemeDesc] = useState('');

  const [rooms, setRooms] = useState<any[]>([]);
  const [roomsSubView, setRoomsSubView] = useState<'live' | 'completed'>('live');
  const [roomsFilter, setRoomsFilter] = useState<'all' | 'video' | 'online' | 'friends'>('all');
  const [completedMatches, setCompletedMatches] = useState<any[]>([]);
  const [tournaments, setTournaments] = useState<any[]>([]);
  const [tForm, setTForm] = useState({
    name: '',
    format: 'daily',
    gameType: 'ludo',
    maxPlayers: 16,
    entryType: 'free',
    entryFee: 500,
    winRule: 'winner',
    inviteCode: '',
    firstCoins: 3000,
    secondCoins: 1500,
    thirdCoins: 750,
    firstBadge: 'Royal Champion',
    goldenDice: true,
  });
  const [tReasonById, setTReasonById] = useState<Record<string, string>>({});
  const [spectateCode, setSpectateCode] = useState<string | null>(null);
  const [spectateRoom, setSpectateRoom] = useState<any | null>(null);
  const [spectateStatus, setSpectateStatus] = useState<string | null>(null);
  const [spectateStepAnim, setSpectateStepAnim] = useState<StepAnimationState | null>(null);
  const [spectateNowMs, setSpectateNowMs] = useState(() => Date.now());
  const [spectateSoundOn, setSpectateSoundOn] = useState(true);
  const [spectateVoiceOn, setSpectateVoiceOn] = useState(true);
  const [spectateVideoStreams, setSpectateVideoStreams] = useState<Record<string, MediaStream>>({});
  const [completedDetailMatch, setCompletedDetailMatch] = useState<any | null>(null);
  const spectateSocketRef = useRef<Socket | null>(null);
  const spectateStepRef = useRef<number | null>(null);
  const spectateSoundRef = useRef(spectateSoundOn);
  spectateSoundRef.current = spectateSoundOn;
  const spectateVoiceRef = useRef(spectateVoiceOn);
  spectateVoiceRef.current = spectateVoiceOn;
  const spectatePeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const spectateAudioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const spectatePendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const [reports, setReports] = useState<any[]>([]);
  const [feedbacks, setFeedbacks] = useState<any[]>([]);
  const [feedbackFilter, setFeedbackFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [feedbackNotes, setFeedbackNotes] = useState<Record<string, string>>({});
  const [feedbackPreviewImg, setFeedbackPreviewImg] = useState<string | null>(null);
  const [musicState, setMusicState] = useState<{ home: any | null; game: any | null }>({ home: null, game: null });
  const [musicUploading, setMusicUploading] = useState<{ home?: boolean; game?: boolean }>({});
  const [musicUrlDraft, setMusicUrlDraft] = useState<{ home: string; game: string }>({ home: '', game: '' });
  const [libraryTracks, setLibraryTracks] = useState<any[]>([]);
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [trackTitle, setTrackTitle] = useState('');
  const [trackArtist, setTrackArtist] = useState('');
  const [trackCategory, setTrackCategory] = useState('Royal');
  const [trackPrice, setTrackPrice] = useState<number>(0);
  const [trackCover, setTrackCover] = useState('');
  const [trackExternalUrl, setTrackExternalUrl] = useState('');
  const [trackAudioDataUrl, setTrackAudioDataUrl] = useState('');
  const [trackAudioFileName, setTrackAudioFileName] = useState('');
  const [trackUploadProgress, setTrackUploadProgress] = useState<number | null>(null);
  const [trackBusy, setTrackBusy] = useState(false);
  const [staffMessages, setStaffMessages] = useState<any[]>([]);
  const [staffChatText, setStaffChatText] = useState('');
  const [staffChatImage, setStaffChatImage] = useState('');
  const [staffChatSending, setStaffChatSending] = useState(false);
  const [lbSort, setLbSort] = useState<'wins' | 'coins' | 'tournament'>('wins');
  const [lbData, setLbData] = useState<{ top10: any[]; hiddenPlayers: any[]; totalVisible: number } | null>(null);
  const [coinAmountByPlayer, setCoinAmountByPlayer] = useState<Record<string, string>>({});
  const [transactions, setTransactions] = useState<any[]>([]);
  const [adminBudgets, setAdminBudgets] = useState<any[]>([]);
  const [budgetDraftByAdmin, setBudgetDraftByAdmin] = useState<Record<string, string>>({});
  const [txViewFilter, setTxViewFilter] = useState<'all' | 'admin_only'>('all');
  const [txAdminFilter, setTxAdminFilter] = useState('all');
  const [newAdminBudget, setNewAdminBudget] = useState(10000);
  const [securityData, setSecurityData] = useState<any>(null);

  // Forms state
  const [newPasskey, setNewPasskey] = useState('');
  const [videoEntryCoinsInput, setVideoEntryCoinsInput] = useState<number>(0);
  const [dailyInput, setDailyInput] = useState('250,400,600,850,1200,1600,3000');
  const [spinInput, setSpinInput] = useState('200,500,350,1000,250,750');
  const [timerSec, setTimerSec] = useState(15);
  const [announcement, setAnnouncement] = useState('');
  const [staffRole, setStaffRole] = useState<'admin' | 'moderator'>('admin');
  const [modUsername, setModUsername] = useState('');
  const [modPassword, setModPassword] = useState('');
  const [modPerms, setModPerms] = useState({
    viewRooms: true,
    manageReports: true,
    muteSuspend: true,
    closeRooms: true,
    renamePlayers: false,
    manageMusic: false,
  });
  const [credCurrentPw, setCredCurrentPw] = useState('');
  const [credNewUser, setCredNewUser] = useState('');
  const [credNewPw, setCredNewPw] = useState('');

  // Super Admin ONLY: Online player notifications & Telegram phone message alerts
  const [superAlerts, setSuperAlerts] = useState<any[]>([]);
  const [unreadAlertsCount, setUnreadAlertsCount] = useState(0);
  const [alertsDrawerOpen, setAlertsDrawerOpen] = useState(false);
  const [liveAlertToast, setLiveAlertToast] = useState<any | null>(null);
  const [telegramInfo, setTelegramInfo] = useState<{
    configured: boolean;
    enabled: boolean;
    fromEnv: boolean;
    chatId: string;
    botTokenMasked: string;
  }>({ configured: false, enabled: true, fromEnv: false, chatId: '', botTokenMasked: '' });
  const [tgBotTokenInput, setTgBotTokenInput] = useState('');
  const [tgChatIdInput, setTgChatIdInput] = useState('');
  const [tgSaving, setTgSaving] = useState(false);
  const [tgTesting, setTgTesting] = useState(false);
  const [browserNotifPerm, setBrowserNotifPerm] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  const apiBase = backendUrl.trim().replace(/\/+$/, '');

  const checkServerHealth = useCallback(async (targetBase = apiBase) => {
    setServerHealth('checking');
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(`${targetBase}/api/health`, { signal: controller.signal });
      const json = await res.json().catch(() => null);
      setServerHealth(res.ok && json?.ok ? 'online' : 'offline');
    } catch {
      setServerHealth('offline');
    } finally {
      window.clearTimeout(timer);
    }
  }, [apiBase]);

  useEffect(() => {
    if (!admin) {
      checkServerHealth();
    }
  }, [admin, checkServerHealth]);

  const showNotice = (msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg((c) => (c === msg ? null : c)), 3200);
  };

  const apiFetch = useCallback(
    async (path: string, options: RequestInit = {}) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...((options.headers as Record<string, string>) || {}),
      };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(`${apiBase}${path}`, {
        ...options,
        headers,
      });
      const json = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
      if (res.status === 401 && path !== '/api/admin/login') {
        sessionStorage.removeItem(ADMIN_TOKEN_KEY);
        setToken(null);
        setAdmin(null);
      }
      return { status: res.status, ...json };
    },
    [apiBase, token]
  );

  // Verify existing session token on load
  useEffect(() => {
    if (!token) return;
    apiFetch('/api/admin/me').then((res) => {
      if (res.ok && res.admin) {
        setAdmin(res.admin);
        setExpiresAt(res.expiresAt);
      } else {
        sessionStorage.removeItem(ADMIN_TOKEN_KEY);
        setToken(null);
        setAdmin(null);
      }
    });
  }, [apiFetch, token]);

  // Super Admin ONLY: Subscribe to real-time "player came online" alerts
  useEffect(() => {
    if (!token || !admin || admin.role !== 'super_admin') {
      setSuperAlerts([]);
      setUnreadAlertsCount(0);
      setAlertsDrawerOpen(false);
      return;
    }

    let cancelled = false;
    apiFetch('/api/admin/superadmin-alerts').then((res) => {
      if (cancelled || !res.ok) return;
      setSuperAlerts(res.alerts || []);
      setUnreadAlertsCount(Number(res.unreadCount || 0));
      if (res.telegram) {
        setTelegramInfo(res.telegram);
        if (res.telegram.chatId) {
          setTgChatIdInput((prev) => prev || res.telegram.chatId);
        }
      }
    });

    const sock = io(apiBase || undefined, {
      transports: ['websocket', 'polling'],
      timeout: 20000,
    });

    sock.on('connect', () => {
      if (!cancelled) {
        sock.emit('admin_subscribe_alerts', { token });
      }
    });

    sock.on('superadmin_player_online', ({ alert }: { alert: any }) => {
      if (cancelled || !alert) return;
      setSuperAlerts((prev) => [alert, ...prev.filter((a) => a.id !== alert.id)].slice(0, 100));
      setUnreadAlertsCount((c) => c + 1);
      setLiveAlertToast(alert);
      window.setTimeout(() => {
        setLiveAlertToast((curr: any) => (curr?.id === alert.id ? null : curr));
      }, 6500);
      try {
        soundEngine.enabled = true;
        soundEngine.playChatPing();
      } catch {
        // ignore audio lock before user gesture
      }
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification('LUDO KING ROYALE — Player Online', {
            body: `${alert.playerName} (${alert.playerId}) is now online`,
            tag: `sa-online-${alert.playerId}`,
          });
        } catch {
          // ignore notification restriction
        }
      }
    });

    return () => {
      cancelled = true;
      sock.emit('admin_unsubscribe_alerts');
      sock.disconnect();
    };
  }, [admin, apiBase, apiFetch, token]);

  const markAllAlertsRead = async () => {
    const res = await apiFetch('/api/admin/superadmin-alerts/read', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    if (res.ok) {
      setSuperAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
      setUnreadAlertsCount(0);
    }
  };

  const clearAllAlerts = async () => {
    const res = await apiFetch('/api/admin/superadmin-alerts', { method: 'DELETE' });
    if (res.ok) {
      setSuperAlerts([]);
      setUnreadAlertsCount(0);
      showNotice('Online alert inbox cleared.');
    }
  };

  const requestBrowserNotifPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showNotice('Browser notifications not supported here — use Telegram Phone Alerts below.');
      return;
    }
    const perm = await Notification.requestPermission();
    setBrowserNotifPerm(perm);
    showNotice(perm === 'granted' ? 'Browser/Phone popup alerts enabled!' : `Notification status: ${perm}`);
  };

  const saveTelegramConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setTgSaving(true);
    try {
      const payload: any = {
        telegramChatId: tgChatIdInput.trim(),
        enabled: true,
      };
      if (tgBotTokenInput.trim()) {
        payload.telegramBotToken = tgBotTokenInput.trim();
      }
      const res = await apiFetch('/api/admin/superadmin-alerts/telegram', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        if (res.telegram) setTelegramInfo(res.telegram);
        setTgBotTokenInput('');
        showNotice('Telegram phone alert settings saved!');
      } else {
        showNotice(res.error || 'Could not save Telegram settings.');
      }
    } finally {
      setTgSaving(false);
    }
  };

  const toggleTelegramPaused = async () => {
    const nextEnabled = !telegramInfo.enabled;
    const res = await apiFetch('/api/admin/superadmin-alerts/telegram', {
      method: 'POST',
      body: JSON.stringify({ enabled: nextEnabled }),
    });
    if (res.ok && res.telegram) {
      setTelegramInfo(res.telegram);
      showNotice(nextEnabled ? 'Phone alerts resumed.' : 'Phone alerts paused.');
    }
  };

  const sendTestPhoneAlert = async () => {
    setTgTesting(true);
    try {
      const res = await apiFetch('/api/admin/superadmin-alerts/test', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (res.ok) {
        const tg = res.telegramResult;
        if (tg?.ok) {
          showNotice('Test message sent to your phone (Telegram) & inbox!');
        } else if (tg?.skipped) {
          showNotice('Test alert added to Account Inbox. Add Telegram Bot Token + Chat ID below for phone messages.');
        } else {
          showNotice(`Inbox updated, Telegram error: ${tg?.error || 'Check Bot Token & Chat ID'}`);
        }
      } else {
        showNotice(res.error || 'Test alert failed.');
      }
    } finally {
      setTgTesting(false);
    }
  };

  const loadTabData = useCallback(async () => {
    if (!token || !admin) return;
    const isOwner = admin.role === 'super_admin';

    const dash = await apiFetch('/api/admin/dashboard');
    if (dash.ok) {
      setStats(dash.stats);
      setConfig(dash.config);
      setTimerSec(dash.config?.turnDurationSec || 15);
      setAnnouncement(dash.config?.announcement || '');
      setVideoEntryCoinsInput(Number(dash.config?.videoEntryCoins || 0));
      if (Array.isArray(dash.config?.dailyRewards)) {
        setDailyInput(dash.config.dailyRewards.join(','));
      }
      if (Array.isArray(dash.config?.spinPrizes)) {
        setSpinInput(dash.config.spinPrizes.join(','));
      }
    }

    if (activeTab === 'players') {
      const res = await apiFetch(`/api/admin/players?q=${encodeURIComponent(playerQuery)}`);
      if (res.ok) setPlayers(res.players || []);
    } else if (activeTab === 'avatars' && (isOwner || admin.role === 'admin' || admin.permissions?.manageAvatars)) {
      const res = await apiFetch('/api/admin/avatars');
      if (res.ok) setAvatarAdminData({ avatars: res.avatars || [], stats: res.stats || {} });
    } else if (activeTab === 'themes') {
      const res = await apiFetch('/api/admin/themes');
      if (res.ok) {
        setThemeAdminData({
          themes: res.themes || [],
          playerOwnership: res.playerOwnership || [],
          stats: res.stats || {},
        });
        const drafts: Record<string, number> = {};
        for (const t of res.themes || []) {
          drafts[t.id] = Number(t.price || 0);
        }
        setThemePriceDrafts(drafts);
      }
    } else if (activeTab === 'rooms') {
      const res = await apiFetch('/api/admin/rooms');
      if (res.ok) setRooms(res.rooms || []);
      if (isOwner || admin.role === 'admin') {
        const mRes = await apiFetch('/api/admin/matches');
        if (mRes.ok) setCompletedMatches(mRes.matches || []);
      }
    } else if (activeTab === 'tournaments' && (isOwner || admin.role === 'admin')) {
      const res = await apiFetch('/api/admin/tournaments');
      if (res.ok) setTournaments(res.tournaments || []);
    } else if (activeTab === 'reports') {
      const res = await apiFetch('/api/admin/reports');
      if (res.ok) setReports(res.reports || []);
    } else if (activeTab === 'feedback') {
      const res = await apiFetch('/api/admin/feedback');
      if (res.ok) setFeedbacks(res.feedbacks || []);
    } else if (activeTab === 'staff_chat') {
      const res = await apiFetch('/api/admin/staff-chat');
      if (res.ok) setStaffMessages(res.messages || []);
    } else if (activeTab === 'leaderboard' && (isOwner || admin.role === 'admin')) {
      const res = await apiFetch(`/api/admin/leaderboard?sort=${lbSort}`);
      if (res.ok) {
        setLbData({
          top10: res.top10 || [],
          hiddenPlayers: res.hiddenPlayers || [],
          totalVisible: Number(res.totalVisible || 0),
        });
      }
    } else if (activeTab === 'music') {
      const res = await apiFetch('/api/admin/music');
      if (res.ok) {
        if (res.music) setMusicState(res.music);
        if (Array.isArray(res.tracks)) setLibraryTracks(res.tracks);
      }
    } else if (activeTab === 'economy' && (isOwner || admin.role === 'admin' || admin.permissions?.manageEconomy)) {
      const res = await apiFetch('/api/admin/transactions');
      if (res.ok) {
        setTransactions(res.transactions || []);
        const budgets = res.adminBudgets || [];
        setAdminBudgets(budgets);
        const drafts: Record<string, string> = {};
        for (const b of budgets) {
          drafts[b.id] = String(b.coinBudget ?? 0);
        }
        setBudgetDraftByAdmin(drafts);
      }
    } else if (activeTab === 'security' && isOwner) {
      const res = await apiFetch('/api/admin/security/logs');
      if (res.ok) setSecurityData(res);
    }
  }, [activeTab, admin, apiFetch, lbSort, playerQuery, token]);

  useEffect(() => {
    loadTabData();
  }, [loadTabData]);

  // Auto-refresh active rooms while Super Admin / Staff views the Rooms tab
  useEffect(() => {
    if (!token || !admin || activeTab !== 'rooms') return;
    const id = window.setInterval(() => {
      apiFetch('/api/admin/rooms').then((res) => {
        if (res.ok) setRooms(res.rooms || []);
      });
    }, 4500);
    return () => window.clearInterval(id);
  }, [activeTab, admin, apiFetch, token]);

  // Sync mute toggle across Super Admin spectator voice <audio> elements
  useEffect(() => {
    spectateAudioElsRef.current.forEach((el) => {
      el.muted = !spectateVoiceOn;
      if (spectateVoiceOn) el.play().catch(() => {});
    });
  }, [spectateVoiceOn]);

  // Super Admin ONLY: Silent/Invisible Socket.IO + WebRTC recvonly spectator stream (Online, Friends, Video Call)
  useEffect(() => {
    const cleanupSpectateMedia = () => {
      spectatePeersRef.current.forEach((pc) => pc.close());
      spectatePeersRef.current.clear();
      spectatePendingIceRef.current.clear();
      spectateAudioElsRef.current.forEach((el) => {
        el.srcObject = null;
        el.remove();
      });
      spectateAudioElsRef.current.clear();
      setSpectateVideoStreams({});
    };

    if (!spectateCode || !token || admin?.role !== 'super_admin') {
      if (spectateSocketRef.current) {
        spectateSocketRef.current.disconnect();
        spectateSocketRef.current = null;
      }
      if (spectateStepRef.current) {
        window.clearInterval(spectateStepRef.current);
        spectateStepRef.current = null;
      }
      cleanupSpectateMedia();
      setSpectateRoom(null);
      setSpectateStatus(null);
      setSpectateStepAnim(null);
      return;
    }

    let cancelled = false;
    setSpectateStatus('Connecting silently to live match...');
    apiFetch(`/api/admin/rooms/${encodeURIComponent(spectateCode)}/live`).then((res) => {
      if (!cancelled && res.ok && res.room) {
        setSpectateRoom(res.room);
      }
    });

    const sock = io(apiBase || undefined, {
      transports: ['websocket', 'polling'],
      timeout: 20000,
    });
    spectateSocketRef.current = sock;

    const cleanupPeer = (targetSocketId: string) => {
      const pc = spectatePeersRef.current.get(targetSocketId);
      if (pc) {
        pc.close();
        spectatePeersRef.current.delete(targetSocketId);
      }
      spectatePendingIceRef.current.delete(targetSocketId);
      const audioEl = spectateAudioElsRef.current.get(targetSocketId);
      if (audioEl) {
        audioEl.srcObject = null;
        audioEl.remove();
        spectateAudioElsRef.current.delete(targetSocketId);
      }
      setSpectateVideoStreams((prev) => {
        if (!prev[targetSocketId]) return prev;
        const next = { ...prev };
        delete next[targetSocketId];
        return next;
      });
    };

    const ensureRecvPeerForPlayer = async (targetSocketId: string) => {
      if (cancelled || !targetSocketId || spectatePeersRef.current.has(targetSocketId)) return;
      if (typeof RTCPeerConnection === 'undefined') return;
      try {
        const pc = new RTCPeerConnection(SPECTATOR_ICE_SERVERS);
        spectatePeersRef.current.set(targetSocketId, pc);
        pc.addTransceiver('audio', { direction: 'recvonly' });
        pc.addTransceiver('video', { direction: 'recvonly' });

        pc.onicecandidate = (e) => {
          if (e.candidate && !cancelled) {
            const candidate =
              typeof e.candidate.toJSON === 'function'
                ? e.candidate.toJSON()
                : {
                    candidate: e.candidate.candidate,
                    sdpMid: e.candidate.sdpMid,
                    sdpMLineIndex: e.candidate.sdpMLineIndex,
                  };
            sock.emit('admin_webrtc_ice', {
              token,
              targetSocketId,
              candidate,
              code: spectateCode,
            });
          }
        };

        pc.ontrack = (e) => {
          const track = e.track;
          if (track.kind === 'audio') {
            let audioEl = spectateAudioElsRef.current.get(targetSocketId);
            if (!audioEl) {
              audioEl = document.createElement('audio');
              audioEl.autoplay = true;
              audioEl.setAttribute('playsinline', 'true');
              document.body.appendChild(audioEl);
              spectateAudioElsRef.current.set(targetSocketId, audioEl);
            }
            audioEl.srcObject = new MediaStream([track]);
            audioEl.muted = !spectateVoiceRef.current;
            audioEl.play().catch(() => {});
            track.onunmute = () => {
              if (audioEl) {
                audioEl.srcObject = new MediaStream([track]);
                audioEl.muted = !spectateVoiceRef.current;
                audioEl.play().catch(() => {});
              }
            };
          } else if (track.kind === 'video') {
            const applyVideo = () => {
              const stream =
                e.streams && e.streams[0] && e.streams[0].getVideoTracks().length > 0
                  ? e.streams[0]
                  : new MediaStream([track]);
              setSpectateVideoStreams((prev) => ({
                ...prev,
                [targetSocketId]: stream,
              }));
            };
            applyVideo();
            track.onunmute = applyVideo;
            track.onended = () => {
              setSpectateVideoStreams((prev) => {
                const next = { ...prev };
                delete next[targetSocketId];
                return next;
              });
            };
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
            cleanupPeer(targetSocketId);
          }
        };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        if (pc.localDescription && !cancelled) {
          sock.emit('admin_webrtc_offer', {
            token,
            targetSocketId,
            sdp: { type: pc.localDescription.type, sdp: pc.localDescription.sdp },
            code: spectateCode,
          });
        }
      } catch {
        // ignore transient WebRTC setup errors
      }
    };

    const syncMediaPeersFromRoom = (rm: any) => {
      if (!rm || !Array.isArray(rm.players)) return;
      const activeIds = new Set(
        rm.players
          .filter((p: any) => !p.isBot && p.connected && p.socketId)
          .map((p: any) => String(p.socketId))
      );
      Array.from(spectatePeersRef.current.keys()).forEach((id) => {
        if (!activeIds.has(id)) cleanupPeer(id);
      });
      rm.players.forEach((p: any) => {
        if (!p.isBot && p.connected && p.socketId && (p.isCameraOn || p.isMicOn || rm.roomType === 'video')) {
          ensureRecvPeerForPlayer(String(p.socketId));
        }
      });
    };

    const subscribeSpectate = () => {
      sock.emit('admin_spectate_room', { token, code: spectateCode }, (ack: { ok: boolean; room?: any; error?: string }) => {
        if (cancelled) return;
        if (ack?.ok && ack.room) {
          setSpectateRoom(ack.room);
          setSpectateStatus(null);
          syncMediaPeersFromRoom(ack.room);
        } else {
          setSpectateStatus(ack?.error || 'Room unavailable or already finished.');
        }
      });
    };

    sock.on('connect', subscribeSpectate);
    sock.on('room_state', (rm: any) => {
      if (!cancelled && rm?.code === spectateCode) {
        soundEngine.setTheme(rm.themeId || 'classic');
        setSpectateRoom((prev: any) => {
          if (prev?.status !== 'finished' && rm.status === 'finished' && spectateSoundRef.current) {
            soundEngine.enabled = true;
            soundEngine.playWinFanfare();
          }
          return rm;
        });
        setSpectateStatus(null);
        syncMediaPeersFromRoom(rm);
      }
    });
    sock.on('dice_rolled', () => {
      if (!cancelled && spectateSoundRef.current) {
        soundEngine.enabled = true;
        soundEngine.playDiceRoll();
      }
    });
    sock.on('turn_timed_out', () => {
      if (!cancelled && spectateSoundRef.current) {
        soundEngine.enabled = true;
        soundEngine.playTimeout();
      }
    });
    sock.on('gift_popped', () => {
      if (!cancelled && spectateSoundRef.current) {
        soundEngine.enabled = true;
        soundEngine.playGiftPop();
      }
    });
    sock.on('token_moved', (evt: { color: PlayerColor; tokenIndex: number; stepPath: number[]; captures?: any[]; reachedHome?: boolean }) => {
      if (cancelled || !evt?.stepPath?.length) return;
      if (spectateStepRef.current) {
        window.clearInterval(spectateStepRef.current);
        spectateStepRef.current = null;
      }
      let idx = 0;
      if (spectateSoundRef.current) {
        soundEngine.enabled = true;
        soundEngine.playStepHop(0);
      }
      setSpectateStepAnim({ color: evt.color, tokenIndex: evt.tokenIndex, stepPath: evt.stepPath, currentStepIdx: 0 });
      spectateStepRef.current = window.setInterval(() => {
        idx += 1;
        if (idx >= evt.stepPath.length) {
          if (spectateStepRef.current) {
            window.clearInterval(spectateStepRef.current);
            spectateStepRef.current = null;
          }
          setSpectateStepAnim(null);
          if (spectateSoundRef.current) {
            soundEngine.enabled = true;
            if (evt.captures && evt.captures.length > 0) soundEngine.playCapture();
            else if (evt.reachedHome) soundEngine.playHomeReached();
          }
          return;
        }
        if (spectateSoundRef.current) {
          soundEngine.enabled = true;
          soundEngine.playStepHop(idx);
        }
        setSpectateStepAnim({ color: evt.color, tokenIndex: evt.tokenIndex, stepPath: evt.stepPath, currentStepIdx: idx });
      }, 145);
    });
    sock.on('chat_message', (msg: any) => {
      if (cancelled) return;
      if (!msg?.system && spectateSoundRef.current) {
        soundEngine.enabled = true;
        soundEngine.playChatPing();
      }
      setSpectateRoom((curr: any) => {
        if (!curr) return curr;
        if ((curr.chatHistory || []).some((m: any) => m.id === msg.id)) return curr;
        return { ...curr, chatHistory: [...(curr.chatHistory || []).slice(-39), msg] };
      });
    });
    sock.on('peer_mic_update', (upd: { playerId: string; socketId?: string; isMicOn: boolean; isSpeaking: boolean }) => {
      if (cancelled) return;
      if (upd.isMicOn && upd.socketId) {
        ensureRecvPeerForPlayer(upd.socketId);
      }
      setSpectateRoom((curr: any) =>
        curr
          ? {
              ...curr,
              players: (curr.players || []).map((p: any) =>
                p.playerId === upd.playerId ? { ...p, isMicOn: upd.isMicOn, isSpeaking: upd.isSpeaking } : p
              ),
            }
          : curr
      );
    });
    sock.on('peer_camera_update', (upd: { playerId: string; socketId?: string; isCameraOn: boolean }) => {
      if (cancelled) return;
      if (upd.isCameraOn && upd.socketId) {
        ensureRecvPeerForPlayer(upd.socketId);
      }
      setSpectateRoom((curr: any) =>
        curr
          ? {
              ...curr,
              players: (curr.players || []).map((p: any) =>
                p.playerId === upd.playerId ? { ...p, isCameraOn: upd.isCameraOn } : p
              ),
            }
          : curr
      );
    });
    sock.on('webrtc_offer', async ({ fromSocketId, sdp }: { fromSocketId: string; sdp: RTCSessionDescriptionInit }) => {
      if (cancelled || !fromSocketId || !sdp) return;
      try {
        let pc = spectatePeersRef.current.get(fromSocketId);
        if (!pc) {
          await ensureRecvPeerForPlayer(fromSocketId);
          pc = spectatePeersRef.current.get(fromSocketId);
        }
        if (!pc) return;
        if (pc.signalingState !== 'stable') {
          await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
        }
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        const queued = spectatePendingIceRef.current.get(fromSocketId) || [];
        spectatePendingIceRef.current.delete(fromSocketId);
        for (const c of queued) {
          await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (pc.localDescription) {
          sock.emit('admin_webrtc_answer', {
            token,
            targetSocketId: fromSocketId,
            sdp: { type: pc.localDescription.type, sdp: pc.localDescription.sdp },
            code: spectateCode,
          });
        }
      } catch {
        // ignore renegotiation failure
      }
    });
    sock.on('webrtc_answer', async ({ fromSocketId, sdp }: { fromSocketId: string; sdp: RTCSessionDescriptionInit }) => {
      if (cancelled || !fromSocketId || !sdp) return;
      try {
        const pc = spectatePeersRef.current.get(fromSocketId);
        if (pc && pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          const queued = spectatePendingIceRef.current.get(fromSocketId) || [];
          spectatePendingIceRef.current.delete(fromSocketId);
          for (const c of queued) {
            await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
        }
      } catch {
        // ignore
      }
    });
    sock.on('webrtc_ice', async ({ fromSocketId, candidate }: { fromSocketId: string; candidate: RTCIceCandidateInit }) => {
      if (cancelled || !fromSocketId || !candidate?.candidate) return;
      try {
        const pc = spectatePeersRef.current.get(fromSocketId);
        if (pc && pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } else {
          const list = spectatePendingIceRef.current.get(fromSocketId) || [];
          list.push(candidate);
          spectatePendingIceRef.current.set(fromSocketId, list);
        }
      } catch {
        // ignore
      }
    });
    sock.on('room_closed_by_admin', () => {
      if (!cancelled) setSpectateStatus('Room was closed.');
    });

    const tickId = window.setInterval(() => setSpectateNowMs(Date.now()), 500);

    return () => {
      cancelled = true;
      window.clearInterval(tickId);
      if (spectateStepRef.current) {
        window.clearInterval(spectateStepRef.current);
        spectateStepRef.current = null;
      }
      cleanupSpectateMedia();
      sock.emit('admin_unspectate_room', { code: spectateCode });
      sock.disconnect();
      spectateSocketRef.current = null;
    };
  }, [admin?.role, apiBase, apiFetch, spectateCode, token]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    setConfiguredBackendUrl(backendUrl);
    try {
      const res = await apiFetch('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      if (res.ok && res.token) {
        sessionStorage.setItem(ADMIN_TOKEN_KEY, res.token);
        setToken(res.token);
        setAdmin(res.admin);
        setExpiresAt(res.expiresAt);
        setPassword('');
      } else {
        setLoginError(res.error || 'Login failed. Check your credentials and Backend URL.');
      }
    } catch {
      setLoginError(
        apiBase.includes('onrender.com')
          ? 'Cannot reach Render server from this network. Try switching SIM/VPN (1.1.1.1 WARP) if your ISP blocks onrender.com, or enter another Backend URL / http://localhost:3001.'
          : 'Cannot connect to backend server. Verify the Backend URL is running and accessible.'
      );
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await apiFetch('/api/admin/logout', { method: 'POST' }).catch(() => {});
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    setToken(null);
    setAdmin(null);
  };

  const isOwner = admin?.role === 'super_admin';
  const isNormalAdmin = admin?.role === 'admin';

  /* ---------------- SEPARATE ADMIN LOGIN PAGE ---------------- */
  if (!admin) {
    return (
      <div className="min-h-screen bg-[#05050b] text-slate-100 flex flex-col items-center justify-center p-4 relative overflow-hidden">
        {/* Subtle Purple & Electric-Blue Gaming Glow */}
        <div className="pointer-events-none fixed inset-0">
          <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-purple-600/20 blur-3xl" />
          <div className="absolute -bottom-24 -right-24 w-96 h-96 rounded-full bg-sky-500/20 blur-3xl" />
        </div>

        <div className="relative z-10 w-full max-w-md rounded-3xl bg-[#0b0d18]/95 border border-purple-500/35 shadow-[0_0_50px_rgba(124,58,237,0.2)] p-6 sm:p-8">
          <button
            type="button"
            onClick={onExitToGame}
            className="mb-5 text-xs font-bold text-sky-400 hover:text-sky-300 flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Ludo Game
          </button>

          <div className="flex items-center gap-3 mb-6">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-purple-600 to-sky-500 flex items-center justify-center shadow-[0_0_20px_rgba(56,189,248,0.4)]">
              <Shield className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="font-display text-xl font-extrabold tracking-wide bg-gradient-to-r from-purple-300 via-white to-sky-300 bg-clip-text text-transparent">
                LUDO KING ROYALE
              </h1>
              <p className="text-[11px] font-bold uppercase tracking-widest text-sky-400">
                Admin Control Center
              </p>
            </div>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="rounded-xl bg-[#06070f] border border-purple-500/25 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 font-bold">
                <span
                  className={`w-2 h-2 rounded-full ${
                    serverHealth === 'online'
                      ? 'bg-emerald-400'
                      : serverHealth === 'checking'
                        ? 'bg-amber-400 animate-pulse'
                        : 'bg-red-400'
                  }`}
                />
                <span
                  className={
                    serverHealth === 'online'
                      ? 'text-emerald-300'
                      : serverHealth === 'checking'
                        ? 'text-amber-300'
                        : 'text-red-300'
                  }
                >
                  {serverHealth === 'online'
                    ? 'Backend Connected'
                    : serverHealth === 'checking'
                      ? 'Checking backend server...'
                      : 'Backend Unreachable from this network'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => checkServerHealth()}
                className="text-sky-400 hover:text-sky-300 font-extrabold flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" /> Check
              </button>
            </div>

            {serverHealth === 'offline' && apiBase.includes('onrender.com') && (
              <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-400/35 text-[11px] text-amber-200 leading-relaxed">
                <strong>Network Tip:</strong> Some Indian Wi-Fi/SIMs (Airtel/Jio) block or time out <code className="text-white">*.onrender.com</code>. If login fails here, switch to mobile data / VPN (1.1.1.1 WARP), or run/open <code className="text-white">http://localhost:3001/admin</code>.
              </div>
            )}

            {window.location.hostname.endsWith('github.io') && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Backend API URL (Render / Custom)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBackendUrl('https://ludo-king-royale-backend.onrender.com')}
                      className="px-2 py-0.5 rounded bg-purple-500/20 text-[10px] font-bold text-purple-200 hover:bg-purple-500/35"
                    >
                      Render
                    </button>
                    <button
                      type="button"
                      onClick={() => setBackendUrl('http://localhost:3001')}
                      className="px-2 py-0.5 rounded bg-sky-500/20 text-[10px] font-bold text-sky-200 hover:bg-sky-500/35"
                    >
                      Local PC
                    </button>
                  </div>
                </div>
                <input
                  type="url"
                  required
                  value={backendUrl}
                  onChange={(e) => setBackendUrl(e.target.value)}
                  placeholder="https://ludo-king-royale-backend.onrender.com"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs font-semibold text-sky-300 focus:outline-none focus:border-sky-400"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Admin / Moderator Username
              </label>
              <input
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Username"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#06070f] border border-purple-500/30 text-sm font-semibold text-white focus:outline-none focus:border-purple-400"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Password
              </label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#06070f] border border-purple-500/30 text-sm font-semibold text-white focus:outline-none focus:border-purple-400"
              />
            </div>

            {loginError && (
              <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/40 text-xs font-semibold text-red-300">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-purple-600 to-sky-500 hover:brightness-110 disabled:opacity-50 font-extrabold text-sm text-white shadow-[0_0_24px_rgba(124,58,237,0.4)] transition"
            >
              {loggingIn ? 'Authenticating...' : 'Sign In to Control Center'}
            </button>
          </form>

          <p className="mt-5 text-[11px] text-slate-500 text-center">
            Server-side scrypt auth • Role-based access • Rate limited & audited
          </p>
        </div>
      </div>
    );
  }

  const canRenamePlayers = isOwner || Boolean(admin.permissions?.renamePlayers);
  const canAdjustCoins = isOwner || Boolean(admin.permissions?.adjustCoins);
  const canMuteSuspend = isOwner || Boolean(admin.permissions?.muteSuspend);
  const canResetProgress = isOwner || Boolean(admin.permissions?.resetProgress);
  const canViewRooms = isOwner || Boolean(admin.permissions?.viewRooms);
  const canManageReports = isOwner || Boolean(admin.permissions?.manageReports);
  const canManageMusic =
    isOwner ||
    (isNormalAdmin ? admin.permissions?.manageMusic !== false : Boolean(admin.permissions?.manageMusic));
  const canManageAvatars = isOwner || isNormalAdmin || Boolean(admin.permissions?.manageAvatars);
  const canManageEconomy = isOwner || isNormalAdmin || Boolean(admin.permissions?.manageEconomy);
  const canManageAnnouncement = isOwner || isNormalAdmin || Boolean(admin.permissions?.manageAnnouncement);
  const canManageFeatures =
    isOwner ||
    (isNormalAdmin ? admin.permissions?.manageFeatures !== false : Boolean(admin.permissions?.manageFeatures));

  const navItems: Array<{
    id: AdminTab;
    label: string;
    icon: React.ReactNode;
    ownerOnly?: boolean;
    visible?: boolean;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'players', label: 'Player Management', icon: <Users className="w-4 h-4" /> },
    { id: 'leaderboard', label: 'Top 10 Players', icon: <Trophy className="w-4 h-4" />, visible: isOwner || isNormalAdmin },
    { id: 'staff_chat', label: 'Staff Chat', icon: <Send className="w-4 h-4" /> },
    { id: 'feedback', label: 'Feedback', icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'music', label: 'Music Upload', icon: <Music className="w-4 h-4" />, visible: canManageMusic },
    { id: 'reports', label: 'Reports', icon: <Flag className="w-4 h-4" />, visible: canManageReports },
    { id: 'avatars', label: 'Avatar Management', icon: <Sparkles className="w-4 h-4" />, visible: canManageAvatars },
    { id: 'themes', label: 'Theme Management', icon: <Palette className="w-4 h-4" /> },
    { id: 'rooms', label: 'Active Rooms', icon: <Activity className="w-4 h-4" />, visible: canViewRooms },
    { id: 'tournaments', label: 'Tournaments', icon: <Crown className="w-4 h-4" />, visible: isOwner || isNormalAdmin },
    { id: 'video', label: 'Video & Voice', icon: <Video className="w-4 h-4" />, ownerOnly: true },
    { id: 'economy', label: 'Game Economy', icon: <Coins className="w-4 h-4" />, visible: canManageEconomy },
    { id: 'settings', label: 'Game Settings', icon: <Settings className="w-4 h-4" />, visible: isOwner || canManageAnnouncement || canManageFeatures },
    { id: 'security', label: 'Security & Logs', icon: <ShieldAlert className="w-4 h-4" />, ownerOnly: true },
  ];

  const visibleNav = navItems.filter(
    (item) => (!item.ownerOnly || isOwner) && (item.visible === undefined || item.visible)
  );

  return (
    <div className="min-h-screen bg-[#05050b] text-slate-100 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-[#0a0c16] border-r border-purple-500/25 flex flex-col justify-between p-4 transition-transform lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div>
          <div className="flex items-center justify-between mb-6 px-1">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-purple-600 to-sky-500 flex items-center justify-center">
                <Crown className="w-5 h-5 text-white" />
              </div>
              <div>
                <div className="font-display text-sm font-extrabold text-white leading-tight">
                  LUDO ROYALE
                </div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
                  {isOwner ? 'Super Admin (Owner)' : isNormalAdmin ? 'Admin' : 'Moderator'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden text-slate-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav className="space-y-1">
            {visibleNav.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2.5 transition ${
                    active
                      ? 'bg-gradient-to-r from-purple-600/80 to-sky-500/40 border border-sky-400/50 text-white shadow-[0_0_16px_rgba(56,189,248,0.2)]'
                      : 'text-slate-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {item.id === 'reports' && stats?.openReports > 0 && (
                    <span className="ml-auto px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px]">
                      {stats.openReports}
                    </span>
                  )}
                  {item.id === 'feedback' && stats?.openFeedbacks > 0 && (
                    <span className="ml-auto px-1.5 py-0.5 rounded-full bg-sky-500 text-slate-950 font-black text-[10px]">
                      {stats.openFeedbacks}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 pt-4 border-t border-purple-500/20">
          <div className="px-2 text-[11px] text-slate-400">
            Signed in as <span className="text-sky-300 font-bold">{admin.username}</span>
            {expiresAt && (
              <div className="text-[10px] text-slate-500">
                Session ends {new Date(expiresAt).toLocaleTimeString()}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onExitToGame}
            className="w-full px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-slate-200 flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" /> Open Ludo Game
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full px-3 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-xs font-bold text-red-300 flex items-center gap-2"
          >
            <LogOut className="w-4 h-4" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="px-4 sm:px-6 py-3.5 border-b border-purple-500/20 bg-[#080a12]/90 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-purple-600/20 border border-purple-500/30 text-white"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h2 className="font-display text-lg font-extrabold text-white">
              {visibleNav.find((n) => n.id === activeTab)?.label}
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            {statusMsg && (
              <span className="px-3 py-1 rounded-full bg-sky-500/20 border border-sky-400/50 text-xs font-bold text-sky-300">
                {statusMsg}
              </span>
            )}
            {isOwner && (
              <button
                type="button"
                onClick={() => {
                  const next = !alertsDrawerOpen;
                  setAlertsDrawerOpen(next);
                  if (next && unreadAlertsCount > 0) {
                    markAllAlertsRead();
                  }
                }}
                className="relative px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/45 text-xs font-bold text-amber-200 flex items-center gap-1.5"
                title="Super Admin Online Player Notifications & Phone Alerts"
              >
                <Bell className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Alerts</span>
                {unreadAlertsCount > 0 && (
                  <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-red-500 text-white text-[10px] font-black">
                    {unreadAlertsCount > 99 ? '99+' : unreadAlertsCount}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={loadTabData}
              className="px-3 py-1.5 rounded-xl bg-purple-600/25 hover:bg-purple-600/40 border border-purple-400/40 text-xs font-bold text-purple-200 flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>
        </header>

        {/* Super Admin ONLY: Live Toast & Online Alerts / Phone Message Drawer */}
        {isOwner && liveAlertToast && (
          <div className="fixed top-16 right-4 z-50 max-w-xs rounded-2xl bg-[#111528] border border-emerald-400/60 shadow-2xl p-3 flex items-center gap-3 animate-bounce">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-lg">
              {liveAlertToast.avatar || '👑'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-300">
                Player Came Online
              </div>
              <div className="text-xs font-extrabold text-white truncate">
                {liveAlertToast.playerName} ({liveAlertToast.playerId})
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLiveAlertToast(null)}
              className="text-slate-400 hover:text-white p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {isOwner && alertsDrawerOpen && (
          <div className="mx-4 sm:mx-6 mt-4 rounded-2xl bg-[#0c0e1a] border border-amber-400/40 shadow-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <h3 className="font-display text-sm sm:text-base font-extrabold text-amber-300 flex items-center gap-2">
                  <Bell className="w-4 h-4" /> Super Admin Alerts — Player Online Notifications
                </h3>
                <p className="text-[11px] text-slate-400">
                  Private to your Super Admin account only. Hidden from Normal Admins & Moderators.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {browserNotifPerm !== 'granted' && browserNotifPerm !== 'unsupported' && (
                  <button
                    type="button"
                    onClick={requestBrowserNotifPermission}
                    className="px-2.5 py-1.5 rounded-lg bg-sky-600/30 hover:bg-sky-600/45 border border-sky-400/40 text-[11px] font-bold text-sky-200"
                  >
                    Enable Browser Popups
                  </button>
                )}
                <button
                  type="button"
                  onClick={markAllAlertsRead}
                  className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] font-bold text-slate-200"
                >
                  Mark Read
                </button>
                <button
                  type="button"
                  onClick={clearAllAlerts}
                  className="px-2.5 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-[11px] font-bold text-red-300"
                >
                  Clear All
                </button>
                <button
                  type="button"
                  onClick={() => setAlertsDrawerOpen(false)}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Phone Message (Telegram) Setup */}
            <div className="rounded-xl bg-black/35 border border-purple-500/30 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-extrabold text-white flex items-center gap-2">
                    📱 Direct Phone Message Alerts (Telegram — 100% Free)
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                        telegramInfo.configured && telegramInfo.enabled
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                          : 'bg-slate-700/60 text-slate-300'
                      }`}
                    >
                      {telegramInfo.configured
                        ? telegramInfo.enabled
                          ? 'Active on Phone'
                          : 'Paused'
                        : 'Not Connected Yet'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Get an instant message on your phone even when Admin Panel is closed: in Telegram, message{' '}
                    <span className="text-sky-300 font-bold">@BotFather</span> (<code className="text-amber-300">/newbot</code>) for Bot Token, message{' '}
                    <span className="text-sky-300 font-bold">@userinfobot</span> for your Chat ID, then send <code className="text-amber-300">/start</code> to your new bot.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {telegramInfo.configured && !telegramInfo.fromEnv && (
                    <button
                      type="button"
                      onClick={toggleTelegramPaused}
                      className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] font-bold text-slate-200"
                    >
                      {telegramInfo.enabled ? 'Pause Phone Alerts' : 'Resume Phone Alerts'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={tgTesting}
                    onClick={sendTestPhoneAlert}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600/30 hover:bg-emerald-600/45 border border-emerald-400/50 text-[11px] font-extrabold text-emerald-200 disabled:opacity-50"
                  >
                    {tgTesting ? 'Sending...' : 'Send Test Phone Message'}
                  </button>
                </div>
              </div>

              {telegramInfo.fromEnv ? (
                <div className="text-[11px] text-emerald-300 font-bold">
                  Configured securely via server environment variables (Chat ID: {telegramInfo.chatId}).
                </div>
              ) : (
                <form onSubmit={saveTelegramConfig} className="grid sm:grid-cols-3 gap-2">
                  <input
                    type="password"
                    value={tgBotTokenInput}
                    onChange={(e) => setTgBotTokenInput(e.target.value)}
                    placeholder={
                      telegramInfo.botTokenMasked
                        ? `Bot Token saved (${telegramInfo.botTokenMasked})`
                        : 'Telegram Bot Token (from @BotFather)'
                    }
                    className="px-3 py-2 rounded-lg bg-[#080a12] border border-purple-500/30 text-xs text-white placeholder:text-slate-500"
                  />
                  <input
                    type="text"
                    value={tgChatIdInput}
                    onChange={(e) => setTgChatIdInput(e.target.value)}
                    placeholder="Your Telegram Chat ID (e.g. 123456789)"
                    className="px-3 py-2 rounded-lg bg-[#080a12] border border-purple-500/30 text-xs text-white placeholder:text-slate-500"
                  />
                  <button
                    type="submit"
                    disabled={tgSaving}
                    className="px-3 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-xs font-extrabold text-white disabled:opacity-50"
                  >
                    {tgSaving ? 'Saving...' : 'Save Phone Alert Config'}
                  </button>
                </form>
              )}
            </div>

            {/* Online Player Alert History */}
            <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
              {superAlerts.length === 0 ? (
                <div className="text-xs text-slate-400 py-4 text-center">
                  No player online notifications yet. Whenever a registered player opens the game, it will appear here in real time.
                </div>
              ) : (
                superAlerts.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-base">{a.avatar || '👑'}</span>
                      <div className="min-w-0">
                        <div className="font-extrabold text-white truncate">
                          🟢 {a.playerName}{' '}
                          <span className="text-sky-300 font-bold">({a.playerId})</span> came online
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Country: {a.country || 'IN'} • Via: {a.source || 'online'}
                        </div>
                      </div>
                    </div>
                    <div className="text-[10px] text-slate-400 whitespace-nowrap">
                      {new Date(a.createdAt).toLocaleString()}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        <main className="p-4 sm:p-6 space-y-6 max-w-6xl w-full mx-auto">
          {/* ---------------- DASHBOARD ---------------- */}
          {activeTab === 'dashboard' && stats && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
                {[
                  { label: 'Registered Players', value: stats.totalRegisteredPlayers, accent: 'border-purple-500/40 text-purple-300' },
                  { label: 'Active Players', value: stats.activePlayers, accent: 'border-sky-500/40 text-sky-300' },
                  { label: 'Online Players', value: stats.onlinePlayers, accent: 'border-emerald-500/40 text-emerald-300' },
                  { label: 'Active Rooms', value: stats.activeRooms, accent: 'border-amber-500/40 text-amber-300' },
                  { label: 'Total Games Played', value: stats.totalGamesPlayed, accent: 'border-pink-500/40 text-pink-300' },
                ].map((c) => (
                  <div
                    key={c.label}
                    className={`rounded-2xl bg-[#0c0e1a] border p-4 shadow-lg ${c.accent}`}
                  >
                    <div className="text-[11px] font-bold text-slate-400 uppercase">{c.label}</div>
                    <div className="font-display text-2xl sm:text-3xl font-extrabold mt-1">
                      {c.value ?? 0}
                    </div>
                  </div>
                ))}
              </div>

              {config && (
                <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-5 grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <div className="text-[11px] text-slate-400 font-bold">Video Calling</div>
                    <div className={`text-sm font-extrabold mt-0.5 ${config.videoEnabled ? 'text-emerald-400' : 'text-red-400'}`}>
                      {config.videoEnabled ? 'Enabled' : 'Disabled'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400 font-bold">Voice Mic</div>
                    <div className={`text-sm font-extrabold mt-0.5 ${config.voiceEnabled ? 'text-emerald-400' : 'text-red-400'}`}>
                      {config.voiceEnabled ? 'Enabled' : 'Disabled'} ({config.callPermission})
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400 font-bold">Turn Timer</div>
                    <div className="text-sm font-extrabold text-sky-300 mt-0.5">{config.turnDurationSec} seconds</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400 font-bold">Maintenance Mode</div>
                    <div className={`text-sm font-extrabold mt-0.5 ${config.maintenanceMode ? 'text-red-400' : 'text-emerald-400'}`}>
                      {config.maintenanceMode ? 'ACTIVE' : 'Normal Live'}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ---------------- PLAYER MANAGEMENT ---------------- */}
          {activeTab === 'players' && (
            <div className="space-y-4">
              {isNormalAdmin && admin.coinBudget !== null && admin.coinBudget !== undefined && (
                <div className="rounded-2xl bg-[#0c0e1a] border border-emerald-400/35 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-bold text-slate-200 flex items-center gap-2">
                    <Coins className="w-4 h-4 text-amber-300" />
                    Your Coin Transfer Budget (Set by Super Admin):
                  </div>
                  <div className="flex flex-wrap items-center gap-3 font-extrabold">
                    <span className="text-sky-300">Spent: {Number(admin.coinSpent || 0).toLocaleString()} 🪙</span>
                    <span className="text-amber-300">Limit: {Number(admin.coinBudget || 0).toLocaleString()} 🪙</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300">
                      Remaining: {Math.max(0, Number(admin.coinBudget || 0) - Number(admin.coinSpent || 0)).toLocaleString()} 🪙
                    </span>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={playerQuery}
                    onChange={(e) => setPlayerQuery(e.target.value)}
                    placeholder="Search players by username or Player ID (e.g. P001)..."
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0c0e1a] border border-purple-500/30 text-sm text-white focus:outline-none focus:border-sky-400"
                  />
                </div>
                <div className="flex rounded-xl overflow-hidden border border-purple-500/30 bg-[#0c0e1a]">
                  {(['all', 'online', 'offline'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setPlayerStatusFilter(st)}
                      className={`px-3 py-2 text-xs font-extrabold capitalize ${
                        playerStatusFilter === st ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={loadTabData}
                  className="px-4 py-2.5 rounded-xl bg-sky-500 text-slate-950 font-extrabold text-xs"
                >
                  Search
                </button>
              </div>

              <div className="space-y-3">
                {(() => {
                  const visiblePlayers = players.filter((pl) => {
                    if (playerStatusFilter === 'online') return Boolean(pl.isOnline);
                    if (playerStatusFilter === 'offline') return !pl.isOnline;
                    return true;
                  });
                  if (visiblePlayers.length === 0) {
                    return (
                      <div className="text-center text-sm text-slate-500 py-10">
                        No matching players found.
                      </div>
                    );
                  }
                  return visiblePlayers.map((pl) => {
                    const isSuspended = Boolean(pl.suspendedUntil && pl.suspendedUntil > Date.now());
                    return (
                      <div
                        key={pl.playerId}
                        className="rounded-2xl bg-[#0c0e1a] border border-purple-500/25 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-11 h-11 rounded-full bg-purple-950 border border-sky-400/50 flex items-center justify-center overflow-hidden shrink-0">
                            <AvatarDisplay avatar={pl.avatar} alt={pl.name} emojiClassName="text-xl" />
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-extrabold text-sm text-white">{pl.name}</span>
                              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-300">
                                {pl.playerId}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  pl.isOnline
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-slate-700/50 text-slate-400'
                                }`}
                              >
                                {pl.isOnline ? `Online • Room ${pl.onlineRoom}` : 'Offline'}
                              </span>
                              {pl.muted && (
                                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                                  Muted
                                </span>
                              )}
                              {isSuspended && (
                                <span className="px-2 py-0.5 rounded-full bg-orange-500/20 text-orange-300 text-[10px] font-bold">
                                  Suspended
                                </span>
                              )}
                              {pl.banned && (
                                <span className="px-2 py-0.5 rounded-full bg-red-500/20 text-red-300 text-[10px] font-bold">
                                  BANNED
                                </span>
                              )}
                              {pl.hideFromLeaderboard && (
                                <span className="px-2 py-0.5 rounded-full bg-slate-600/40 border border-slate-400/40 text-slate-200 text-[10px] font-bold">
                                  Hidden Top 10
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap gap-x-3 gap-y-1">
                              <span>🪙 {pl.coins?.toLocaleString()}</span>
                              <span>Wins: {pl.wins || 0}/{pl.matchesPlayed || 0}</span>
                              <span>Cuts: {pl.captures || 0}</span>
                              <span>Avatars: {(pl.ownedAvatars || []).length}</span>
                              <span>
                                Themes:{' '}
                                {Array.isArray(pl.unlockedThemes)
                                  ? pl.unlockedThemes.filter((id: string) => id !== 'classic').length
                                  : 0}{' '}
                                bought
                              </span>
                              <span>
                                Last rename:{' '}
                                {pl.lastUsernameChangeAt ? new Date(pl.lastUsernameChangeAt).toLocaleDateString() : 'Never'}
                              </span>
                              <span>
                                Next eligible:{' '}
                                {pl.nextUsernameChangeAt ? new Date(pl.nextUsernameChangeAt).toLocaleDateString() : '-'}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {canRenamePlayers && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenameTarget(pl);
                                  setRenameNewName(pl.name);
                                  setRenameError(null);
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-sky-200 text-[11px] font-bold flex items-center gap-1"
                              >
                                <Edit3 className="w-3.5 h-3.5" /> Edit / Rename
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const r = await apiFetch(`/api/admin/players/${pl.playerId}/rename`, {
                                    method: 'POST',
                                    body: JSON.stringify({ reset: true }),
                                  });
                                  if (r.ok) {
                                    showNotice(`Reset username to ${r.player.name}`);
                                    loadTabData();
                                  } else {
                                    showNotice(r.error || 'Reset failed');
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 text-[11px] font-bold"
                              >
                                Reset Name
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            onClick={async () => {
                              const r = await apiFetch(`/api/admin/players/${pl.playerId}/history`);
                              if (r.ok) {
                                setHistoryModal({ player: r.player || pl, history: r.history || [] });
                              }
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-slate-200 text-[11px] font-bold flex items-center gap-1"
                          >
                            <History className="w-3.5 h-3.5" /> History ({pl.renameCount || 0})
                          </button>

                          <button
                            type="button"
                            onClick={async () => {
                              const r = await apiFetch(`/api/admin/players/${pl.playerId}/report-username`, {
                                method: 'POST',
                                body: JSON.stringify({ reason: `Inappropriate username flagged: ${pl.name}` }),
                              });
                              if (r.ok) showNotice(`Reported username for ${pl.playerId}`);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/40 text-rose-200 text-[11px] font-bold flex items-center gap-1"
                          >
                            <Flag className="w-3 h-3" /> Report Name
                          </button>

                          {canMuteSuspend && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  const r = await apiFetch(`/api/admin/players/${pl.playerId}/mute`, {
                                    method: 'POST',
                                    body: JSON.stringify({ muted: !pl.muted }),
                                  });
                                  if (r.ok) {
                                    showNotice(pl.muted ? `Unmuted ${pl.name}` : `Muted ${pl.name}`);
                                    loadTabData();
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-300 text-[11px] font-bold flex items-center gap-1"
                              >
                                <VolumeX className="w-3.5 h-3.5" /> {pl.muted ? 'Unmute' : 'Mute'}
                              </button>

                              <button
                                type="button"
                                onClick={async () => {
                                  const r = await apiFetch(`/api/admin/players/${pl.playerId}/suspend`, {
                                    method: 'POST',
                                    body: JSON.stringify({ minutes: isSuspended ? 0 : 60 }),
                                  });
                                  if (r.ok) {
                                    showNotice(isSuspended ? `Unsuspended ${pl.name}` : `Suspended ${pl.name} (1 hr)`);
                                    loadTabData();
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 border border-orange-400/40 text-orange-300 text-[11px] font-bold"
                              >
                                {isSuspended ? 'Lift Suspend' : 'Suspend 1h'}
                              </button>
                            </>
                          )}

                          {canAdjustCoins && (
                            <>
                              <div className="flex items-center gap-1 bg-white/5 border border-emerald-400/30 rounded-lg px-1.5 py-0.5">
                                <input
                                  type="number"
                                  min={1}
                                  max={1000000}
                                  value={coinAmountByPlayer[pl.playerId] ?? '1000'}
                                  onChange={(e) =>
                                    setCoinAmountByPlayer((prev) => ({ ...prev, [pl.playerId]: e.target.value }))
                                  }
                                  aria-label={`Coins to transfer to ${pl.name}`}
                                  className="w-16 bg-transparent text-[11px] font-bold text-white focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const amt = Math.round(Number(coinAmountByPlayer[pl.playerId] ?? 1000));
                                    if (!amt || amt <= 0) {
                                      showNotice('Enter a positive coin amount to transfer');
                                      return;
                                    }
                                    const r = await apiFetch(`/api/admin/players/${pl.playerId}/coins`, {
                                      method: 'POST',
                                      body: JSON.stringify({ delta: amt, reason: 'Admin Coin Transfer' }),
                                    });
                                    if (r.ok) {
                                      if (typeof r.coinSpent === 'number') {
                                        setAdmin((curr) =>
                                          curr
                                            ? { ...curr, coinSpent: r.coinSpent, coinBudget: r.coinBudget ?? curr.coinBudget }
                                            : curr
                                        );
                                      }
                                      showNotice(`Transferred +${amt.toLocaleString()} coins to ${pl.name}`);
                                      loadTabData();
                                    } else {
                                      showNotice(r.error || 'Coin transfer failed');
                                    }
                                  }}
                                  className="px-2 py-1 rounded bg-emerald-500/25 hover:bg-emerald-500/40 text-emerald-300 text-[10px] font-extrabold"
                                >
                                  Transfer +🪙
                                </button>
                              </div>

                              <button
                                type="button"
                                onClick={async () => {
                                  const r = await apiFetch(`/api/admin/players/${pl.playerId}/coins`, {
                                    method: 'POST',
                                    body: JSON.stringify({ delta: -500, reason: 'Admin Adjustment' }),
                                  });
                                  if (r.ok) {
                                    showNotice(`-500 coins from ${pl.name}`);
                                    loadTabData();
                                  } else {
                                    showNotice(r.error || 'Failed to remove coins');
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/40 text-purple-200 text-[11px] font-bold"
                              >
                                -500 🪙
                              </button>
                            </>
                          )}

                          {canResetProgress && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  const r = await apiFetch(`/api/admin/players/${pl.playerId}/reset-daily`, {
                                    method: 'POST',
                                  });
                                  if (r.ok) {
                                    showNotice(`Reset daily login progress for ${pl.name}`);
                                    loadTabData();
                                  } else {
                                    showNotice(r.error || 'Reset daily login failed');
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-[11px] font-bold flex items-center gap-1"
                              >
                                <RotateCcw className="w-3 h-3" /> Reset Daily Login
                              </button>

                              <button
                                type="button"
                                onClick={async () => {
                                  const r = await apiFetch(`/api/admin/players/${pl.playerId}/reset-spin`, {
                                    method: 'POST',
                                  });
                                  if (r.ok) {
                                    showNotice(`Reset 12h spin progress for ${pl.name}`);
                                    loadTabData();
                                  } else {
                                    showNotice(r.error || 'Reset spin failed');
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-300 text-[11px] font-bold flex items-center gap-1"
                              >
                                <RotateCcw className="w-3 h-3" /> Reset Spin
                              </button>
                            </>
                          )}

                          {isOwner && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  const r = await apiFetch(
                                    `/api/admin/players/${pl.playerId}/leaderboard-visibility`,
                                    {
                                      method: 'POST',
                                      body: JSON.stringify({ hideFromLeaderboard: !pl.hideFromLeaderboard }),
                                    }
                                  );
                                  if (r.ok) {
                                    showNotice(
                                      pl.hideFromLeaderboard
                                        ? `${pl.name} shown in Top 10 Leaderboard`
                                        : `${pl.name} hidden from Top 10 Leaderboard`
                                    );
                                    loadTabData();
                                  }
                                }}
                                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 ${
                                  pl.hideFromLeaderboard
                                    ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/40 text-emerald-300'
                                    : 'bg-slate-600/25 hover:bg-slate-600/40 border-slate-400/40 text-slate-200'
                                }`}
                              >
                                <Eye className="w-3 h-3" />{' '}
                                {pl.hideFromLeaderboard ? 'Show in Top 10' : 'Hide Top 10'}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const r = await apiFetch(`/api/admin/players/${pl.playerId}/ban`, {
                                    method: 'POST',
                                    body: JSON.stringify({ banned: !pl.banned, reason: 'Policy violation' }),
                                  });
                                  if (r.ok) {
                                    showNotice(pl.banned ? `Unbanned ${pl.name}` : `Banned ${pl.name}`);
                                    loadTabData();
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-400/40 text-red-300 text-[11px] font-bold flex items-center gap-1"
                              >
                                <Ban className="w-3 h-3" /> {pl.banned ? 'Unban' : 'Ban'}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>

              {/* Force Rename Modal */}
              {renameTarget && (
                <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setRenameError(null);
                      const r = await apiFetch(`/api/admin/players/${renameTarget.playerId}/rename`, {
                        method: 'POST',
                        body: JSON.stringify({ newUsername: renameNewName }),
                      });
                      if (r.ok) {
                        showNotice(`Renamed ${renameTarget.playerId} to ${r.player.name}`);
                        setRenameTarget(null);
                        loadTabData();
                      } else {
                        setRenameError(r.error || 'Could not rename player.');
                      }
                    }}
                    className="w-full max-w-md rounded-2xl bg-[#0c0e1a] border border-sky-400/50 p-5 space-y-4 shadow-2xl"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-base font-extrabold text-sky-300">
                        Force Rename Player ({renameTarget.playerId})
                      </h3>
                      <button
                        type="button"
                        onClick={() => setRenameTarget(null)}
                        className="text-slate-400 hover:text-white"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="text-xs text-slate-400">
                      Current username: <span className="text-white font-bold">{renameTarget.name}</span>. Overrides 7-day cooldown and syncs live to rooms & boards.
                    </div>
                    <input
                      type="text"
                      autoFocus
                      maxLength={18}
                      value={renameNewName}
                      onChange={(e) => setRenameNewName(e.target.value)}
                      placeholder="Enter new username (3–18 chars)"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#06070f] border border-purple-500/40 text-sm font-bold text-white"
                    />
                    {renameError && (
                      <div className="text-xs font-bold text-red-400">{renameError}</div>
                    )}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setRenameTarget(null)}
                        className="px-4 py-2 rounded-xl bg-white/10 text-xs font-bold text-slate-200"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold"
                      >
                        Confirm & Sync Live
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Rename History Modal */}
              {historyModal && (
                <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
                  <div className="w-full max-w-lg rounded-2xl bg-[#0c0e1a] border border-purple-500/40 p-5 space-y-3 shadow-2xl">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-base font-extrabold text-purple-300">
                        Username Change History — {historyModal.player?.name} ({historyModal.player?.playerId})
                      </h3>
                      <button
                        type="button"
                        onClick={() => setHistoryModal(null)}
                        className="text-slate-400 hover:text-white"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="max-h-72 overflow-y-auto space-y-2 text-xs">
                      {historyModal.history.length === 0 ? (
                        <div className="text-slate-500 py-6 text-center">No username changes recorded yet.</div>
                      ) : (
                        historyModal.history.map((h) => (
                          <div key={h.id} className="rounded-xl bg-white/5 px-3 py-2.5 flex flex-wrap justify-between gap-2">
                            <div>
                              <span className="text-slate-400 line-through">{h.oldName}</span>
                              <span className="mx-2 text-sky-400">→</span>
                              <span className="text-white font-extrabold">{h.newName}</span>
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                Type:{' '}
                                <span className={h.changeType === 'admin' ? 'text-amber-300 font-bold' : 'text-emerald-300 font-bold'}>
                                  {h.changeType === 'admin' ? `Admin (${h.adminUsername || h.adminId})` : 'Player'}
                                </span>
                              </div>
                            </div>
                            <span className="text-[10px] text-slate-400">
                              {new Date(h.createdAt).toLocaleString()}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ---------------- AVATAR MANAGEMENT (OWNER + ADMIN UPLOAD) ---------------- */}
          {activeTab === 'avatars' && canManageAvatars && avatarAdminData && (
            <div className="space-y-6">
              {/* Stats Row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Total Avatars', value: avatarAdminData.stats?.totalAvatars ?? 0, cls: 'text-purple-300 border-purple-500/40' },
                  { label: 'Enabled in Store', value: avatarAdminData.stats?.enabledAvatars ?? 0, cls: 'text-emerald-300 border-emerald-500/40' },
                  { label: 'Total Purchases', value: avatarAdminData.stats?.totalPurchases ?? 0, cls: 'text-sky-300 border-sky-500/40' },
                  { label: 'Coins Spent', value: (avatarAdminData.stats?.totalRevenue ?? 0).toLocaleString(), cls: 'text-amber-300 border-amber-500/40' },
                ].map((c) => (
                  <div key={c.label} className={`rounded-2xl bg-[#0c0e1a] border p-4 ${c.cls}`}>
                    <div className="text-[11px] text-slate-400 font-bold uppercase">{c.label}</div>
                    <div className="font-display text-2xl font-extrabold mt-1">{c.value}</div>
                  </div>
                ))}
              </div>

              {/* Create New Avatar Form */}
              <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-5 space-y-4">
                <h3 className="font-display text-base font-extrabold text-sky-300 flex items-center gap-2">
                  <ImagePlus className="w-4 h-4" /> Add New Premium Avatar
                </h3>
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input
                    type="text"
                    value={newAvName}
                    onChange={(e) => setNewAvName(e.target.value)}
                    placeholder="Avatar Name (e.g. Cyber King)"
                    className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                  />
                  <select
                    value={newAvCategory}
                    onChange={(e) => {
                      const cat = e.target.value as any;
                      setNewAvCategory(cat);
                      const defaults: Record<string, number> = { basic: 1500, rare: 3500, epic: 6000, legendary: 9000 };
                      setNewAvPrice(defaults[cat] || 1500);
                    }}
                    className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                  >
                    <option value="basic">Basic (1,000–2,000)</option>
                    <option value="rare">Rare (3,000–4,000)</option>
                    <option value="epic">Epic (5,000–7,000)</option>
                    <option value="legendary">Legendary (8,000–10,000)</option>
                  </select>
                  {isOwner ? (
                    <input
                      type="number"
                      min={1000}
                      max={10000}
                      step={100}
                      value={newAvPrice}
                      onChange={(e) => setNewAvPrice(Number(e.target.value))}
                      placeholder="Price (1,000 - 10,000)"
                      className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-amber-300 font-bold"
                    />
                  ) : (
                    <div className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/20 text-[11px] text-amber-300 font-bold flex items-center justify-between">
                      <span>🪙 {newAvPrice.toLocaleString()}</span>
                      <span className="text-[10px] text-slate-400">Super Admin sets custom price</span>
                    </div>
                  )}
                  <input
                    type="text"
                    value={newAvImage}
                    onChange={(e) => setNewAvImage(e.target.value)}
                    placeholder="Emoji or https:// image URL"
                    className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-full border-2 border-amber-400 bg-blue-950 flex items-center justify-center overflow-hidden">
                      <AvatarDisplay avatar={newAvImage} alt="Preview" emojiClassName="text-2xl" />
                    </div>
                    <label className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-slate-200 cursor-pointer">
                      Upload Image File
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          try {
                            const url = await fileToResizedAvatarDataUrl(f);
                            setNewAvImage(url);
                          } catch {
                            showNotice('Could not read uploaded image');
                          }
                        }}
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const payload: any = {
                        name: newAvName,
                        category: newAvCategory,
                        image: newAvImage,
                        enabled: true,
                      };
                      if (isOwner) payload.price = newAvPrice;
                      const r = await apiFetch('/api/admin/avatars', {
                        method: 'POST',
                        body: JSON.stringify(payload),
                      });
                      if (r.ok) {
                        setNewAvName('');
                        showNotice(`Added avatar: ${r.avatar.name}`);
                        loadTabData();
                      } else {
                        showNotice(r.error || 'Failed to add avatar');
                      }
                    }}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-sky-500 text-white font-extrabold text-xs"
                  >
                    Create Avatar
                  </button>
                </div>
              </div>

              {/* Avatar List */}
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {avatarAdminData.avatars.map((av) => (
                  <div key={av.id} className="rounded-2xl bg-[#0c0e1a] border border-purple-500/25 p-4 space-y-3">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-full border-2 border-amber-400/70 bg-blue-950 flex items-center justify-center overflow-hidden shrink-0">
                        <AvatarDisplay avatar={av.image} alt={av.name} emojiClassName="text-2xl" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-extrabold text-sm text-white truncate">{av.name}</div>
                        <div className="text-[11px] flex items-center gap-2 mt-0.5">
                          <span className="uppercase font-bold text-purple-300">{av.category}</span>
                          <span className="text-amber-300 font-extrabold">🪙 {av.price.toLocaleString()}</span>
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Bought by {av.purchaseCount} player{av.purchaseCount === 1 ? '' : 's'}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditAvTarget({ ...av })}
                        className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 border border-sky-400/40 text-sky-300 text-[11px] font-bold flex items-center gap-1"
                      >
                        <Edit3 className="w-3 h-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const r = await apiFetch(`/api/admin/avatars/${av.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ enabled: !av.enabled }),
                          });
                          if (r.ok) {
                            showNotice(`${av.name} ${r.avatar.enabled ? 'enabled' : 'disabled'}`);
                            loadTabData();
                          }
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border ${
                          av.enabled
                            ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                            : 'bg-red-500/20 border-red-400/40 text-red-300'
                        }`}
                      >
                        {av.enabled ? 'Enabled' : 'Disabled'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setOwnersModalAv(av)}
                        className="px-2.5 py-1.5 rounded-lg bg-white/10 text-slate-200 text-[11px] font-bold flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" /> Owners ({av.purchaseCount})
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Edit Avatar Modal */}
              {editAvTarget && (
                <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const patchBody: any = {
                        name: editAvTarget.name,
                        category: editAvTarget.category,
                        image: editAvTarget.image,
                        enabled: editAvTarget.enabled,
                      };
                      if (isOwner) patchBody.price = editAvTarget.price;
                      const r = await apiFetch(`/api/admin/avatars/${editAvTarget.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify(patchBody),
                      });
                      if (r.ok) {
                        showNotice(`Updated ${r.avatar.name}`);
                        setEditAvTarget(null);
                        loadTabData();
                      } else {
                        showNotice(r.error || 'Update failed');
                      }
                    }}
                    className="w-full max-w-md rounded-2xl bg-[#0c0e1a] border border-sky-400/50 p-5 space-y-3 shadow-2xl"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-base font-extrabold text-sky-300">Edit Avatar</h3>
                      <button type="button" onClick={() => setEditAvTarget(null)} className="text-slate-400 hover:text-white">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={editAvTarget.name}
                      onChange={(e) => setEditAvTarget((p: any) => ({ ...p, name: e.target.value }))}
                      placeholder="Avatar Name"
                      className="w-full px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={editAvTarget.category}
                        onChange={(e) => setEditAvTarget((p: any) => ({ ...p, category: e.target.value }))}
                        className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                      >
                        <option value="basic">Basic</option>
                        <option value="rare">Rare</option>
                        <option value="epic">Epic</option>
                        <option value="legendary">Legendary</option>
                      </select>
                      {isOwner ? (
                        <input
                          type="number"
                          min={1000}
                          max={10000}
                          value={editAvTarget.price}
                          onChange={(e) => setEditAvTarget((p: any) => ({ ...p, price: Number(e.target.value) }))}
                          className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-amber-300 font-bold"
                        />
                      ) : (
                        <div className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/20 text-[11px] text-amber-300 font-bold flex items-center justify-between">
                          <span>🪙 {Number(editAvTarget.price || 0).toLocaleString()}</span>
                          <span className="text-[10px] text-slate-400">Owner only</span>
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-full border-2 border-amber-400 bg-blue-950 flex items-center justify-center overflow-hidden shrink-0">
                        <AvatarDisplay avatar={editAvTarget.image} alt={editAvTarget.name} emojiClassName="text-2xl" />
                      </div>
                      <label className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-slate-200 cursor-pointer">
                        Upload New Image
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            try {
                              const url = await fileToResizedAvatarDataUrl(f);
                              setEditAvTarget((p: any) => ({ ...p, image: url }));
                            } catch {
                              showNotice('Invalid image file');
                            }
                          }}
                        />
                      </label>
                    </div>
                    <input
                      type="text"
                      value={editAvTarget.image}
                      onChange={(e) => setEditAvTarget((p: any) => ({ ...p, image: e.target.value }))}
                      placeholder="Emoji, Data URI, or https:// URL"
                      className="w-full px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                    />
                    <div className="flex justify-end gap-2 pt-2">
                      <button type="button" onClick={() => setEditAvTarget(null)} className="px-4 py-2 rounded-xl bg-white/10 text-xs font-bold">
                        Cancel
                      </button>
                      <button type="submit" className="px-4 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-extrabold">
                        Save Avatar
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Owners List Modal */}
              {ownersModalAv && (
                <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
                  <div className="w-full max-w-md rounded-2xl bg-[#0c0e1a] border border-purple-500/40 p-5 space-y-3 shadow-2xl">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-base font-extrabold text-amber-300">
                        Owners of {ownersModalAv.name}
                      </h3>
                      <button type="button" onClick={() => setOwnersModalAv(null)} className="text-slate-400 hover:text-white">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="max-h-64 overflow-y-auto space-y-1.5 text-xs">
                      {(ownersModalAv.owners || []).length === 0 ? (
                        <div className="text-slate-500 py-5 text-center">No players have purchased this avatar yet.</div>
                      ) : (
                        ownersModalAv.owners.map((o: any) => (
                          <div key={o.playerId} className="bg-white/5 px-3 py-2 rounded-xl flex justify-between">
                            <span className="font-bold text-white">{o.name}</span>
                            <span className="font-mono text-sky-300">{o.playerId}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ---------------- THEME MANAGEMENT ---------------- */}
          {activeTab === 'themes' && themeAdminData && (
            <div className="space-y-6">
              {/* Stats Row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Total Themes', value: themeAdminData.stats?.totalThemes ?? 0, cls: 'text-purple-300 border-purple-500/40' },
                  { label: 'Enabled in Store', value: themeAdminData.stats?.enabledThemes ?? 0, cls: 'text-emerald-300 border-emerald-500/40' },
                  { label: 'Premium Purchases', value: themeAdminData.stats?.totalPurchases ?? 0, cls: 'text-sky-300 border-sky-500/40' },
                  { label: 'Theme Coins Spent', value: (themeAdminData.stats?.totalRevenue ?? 0).toLocaleString(), cls: 'text-amber-300 border-amber-500/40' },
                ].map((c) => (
                  <div key={c.label} className={`rounded-2xl bg-[#0c0e1a] border p-4 ${c.cls}`}>
                    <div className="text-[11px] text-slate-400 font-bold uppercase">{c.label}</div>
                    <div className="font-display text-2xl font-extrabold mt-1">{c.value}</div>
                  </div>
                ))}
              </div>

              {/* Add Theme From Uploaded Image (Super Admin Only) */}
              {isOwner && (
                <div className="rounded-2xl bg-[#0c0e1a] border border-amber-400/35 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-sm sm:text-base font-extrabold text-amber-300 flex items-center gap-2">
                      <ImagePlus className="w-4 h-4" /> Create New Theme From Image
                    </h3>
                    <span className="text-[11px] text-slate-400">
                      Classic centered corks & all game modes stay preserved — your image becomes the live arena theme!
                    </span>
                  </div>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <input
                      type="text"
                      value={newThemeName}
                      onChange={(e) => setNewThemeName(e.target.value)}
                      placeholder="Theme Name (e.g. Golden Temple)"
                      className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/35 text-xs text-white"
                    />
                    <select
                      value={newThemeGameType}
                      onChange={(e) => setNewThemeGameType(e.target.value as 'ludo' | 'snakes')}
                      className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/35 text-xs text-white"
                    >
                      <option value="ludo">👑 Ludo Theme</option>
                      <option value="snakes">🐍 Snakes &amp; Ladders Theme</option>
                    </select>
                    <select
                      value={newThemeCategory}
                      onChange={(e) => setNewThemeCategory(e.target.value as 'rare' | 'epic' | 'legendary')}
                      className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/35 text-xs text-white"
                    >
                      <option value="rare">Rare</option>
                      <option value="epic">Epic</option>
                      <option value="legendary">Legendary</option>
                    </select>
                    <input
                      type="number"
                      min={100}
                      max={50000}
                      step={100}
                      value={newThemePrice}
                      onChange={(e) => setNewThemePrice(Number(e.target.value))}
                      placeholder="Price (coins)"
                      className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/35 text-xs text-white"
                    />
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] text-slate-400 font-bold shrink-0">Frame:</label>
                      <input
                        type="color"
                        value={newThemeFrame}
                        onChange={(e) => setNewThemeFrame(e.target.value)}
                        className="w-9 h-8 rounded bg-transparent cursor-pointer border border-white/15"
                      />
                      <label className="flex-1 px-2.5 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-[11px] font-bold text-center cursor-pointer truncate">
                        Upload Image
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            try {
                              const url = await fileToResizedThemeDataUrl(f);
                              setNewThemeImage(url);
                              showNotice('Theme image loaded — click Create Theme to publish');
                            } catch (err: any) {
                              showNotice(err?.message || 'Image load failed');
                            }
                          }}
                        />
                      </label>
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-center">
                    <input
                      type="text"
                      value={newThemeDesc}
                      onChange={(e) => setNewThemeDesc(e.target.value)}
                      placeholder="Short description / subtitle (optional)"
                      className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/35 text-xs text-white"
                    />
                    <input
                      type="text"
                      value={newThemeImage.startsWith('data:') ? 'Uploaded Image Ready' : newThemeImage}
                      onChange={(e) => setNewThemeImage(e.target.value)}
                      placeholder="...or paste HTTPS image URL"
                      className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/35 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await apiFetch('/api/admin/themes', {
                          method: 'POST',
                          body: JSON.stringify({
                            name: newThemeName,
                            gameType: newThemeGameType,
                            category: newThemeCategory,
                            price: newThemePrice,
                            frameColor: newThemeFrame,
                            customBackdrop: newThemeImage,
                            accent: newThemeDesc || 'Custom Arena Image Theme • Classic Centered Corks',
                          }),
                        });
                        if (r.ok) {
                          setNewThemeName('');
                          setNewThemeImage('');
                          setNewThemeDesc('');
                          showNotice(`Published theme "${r.theme?.name}" to Theme Shop!`);
                          loadTabData();
                        } else {
                          showNotice(r.error || 'Failed to create theme');
                        }
                      }}
                      className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 font-extrabold text-xs shadow hover:brightness-110"
                    >
                      Create Theme
                    </button>
                  </div>
                  {newThemeImage && (
                    <div className="flex items-center gap-3 pt-1">
                      <img
                        src={newThemeImage}
                        alt="Theme preview"
                        className="w-16 h-16 rounded-xl object-cover border-2"
                        style={{ borderColor: newThemeFrame }}
                      />
                      <div className="text-[11px] text-slate-300">
                        Live preview — friends joining your hosted match will automatically play inside this arena backdrop with centered classic corks.
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Theme Catalog + Super Admin Price & Status Controls */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-base font-extrabold text-amber-300">
                    Arena Themes Catalog {isOwner ? '(Super Admin Can Edit Ludo & Snakes Prices)' : '(Admin View)'}
                  </h3>
                  <div className="flex gap-1.5">
                    {(
                      [
                        ['all', 'All Themes'],
                        ['ludo', '👑 Ludo'],
                        ['snakes', '🐍 Snakes & Ladders'],
                      ] as const
                    ).map(([gk, glabel]) => (
                      <button
                        key={gk}
                        type="button"
                        onClick={() => setThemeGameFilter(gk)}
                        className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold border ${
                          themeGameFilter === gk
                            ? 'bg-amber-400 text-slate-950 border-yellow-100'
                            : 'bg-[#06070f] text-slate-300 border-purple-500/30'
                        }`}
                      >
                        {glabel}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-3">
                  {themeAdminData.themes
                    .filter((t) => {
                      const isSnk = t.gameType === 'snakes' || String(t.id || '').startsWith('snakes_');
                      if (themeGameFilter === 'snakes') return isSnk;
                      if (themeGameFilter === 'ludo') return !isSnk;
                      return true;
                    })
                    .map((t) => {
                    const isDefault = t.id === 'classic' || t.id === 'snakes_classic';
                    const isSnkTheme = t.gameType === 'snakes' || String(t.id || '').startsWith('snakes_');
                    const draftPrice = themePriceDrafts[t.id] ?? t.price;
                    return (
                      <div
                        key={t.id}
                        className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3">
                            <div
                              className="w-12 h-12 rounded-xl border-2 flex items-center justify-center text-xl shrink-0 overflow-hidden"
                              style={{
                                borderColor: t.borderColor || '#f7c331',
                                backgroundColor: Array.isArray(t.swatch) && t.swatch[0] ? t.swatch[0] : '#1344a6',
                              }}
                            >
                              {t.customBackdrop ? (
                                <img src={t.customBackdrop} alt={t.name} className="w-full h-full object-cover" />
                              ) : (
                                t.emblem || '👑'
                              )}
                            </div>
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-extrabold text-sm text-white">{t.name}</span>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-sky-500/20 text-sky-200">
                                  {isSnkTheme ? '🐍 Snakes' : '👑 Ludo'}
                                </span>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-purple-500/20 text-purple-200">
                                  {t.category || 'theme'}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                    t.enabled !== false ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'
                                  }`}
                                >
                                  {t.enabled !== false ? 'Enabled' : 'Disabled'}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400 mt-0.5">{t.accent}</div>
                              <div className="text-xs font-extrabold text-amber-300 mt-1">
                                {isDefault ? 'Free for all players' : `Current Price: 🪙 ${Number(t.price || 0).toLocaleString()} coins`}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => setThemeOwnersModal(t)}
                            className="px-2.5 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-300 text-[11px] font-bold shrink-0"
                          >
                            {t.ownerCount ?? (t.owners || []).length} Owners
                          </button>
                        </div>

                        {isOwner && !isDefault && (
                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                            <div className="flex items-center gap-1.5 flex-1 min-w-[180px]">
                              <span className="text-[11px] text-slate-400 font-bold">Price:</span>
                              <input
                                type="number"
                                min={100}
                                max={50000}
                                step={100}
                                value={draftPrice}
                                onChange={(e) =>
                                  setThemePriceDrafts((prev) => ({
                                    ...prev,
                                    [t.id]: Number(e.target.value),
                                  }))
                                }
                                className="w-28 px-2.5 py-1.5 rounded-xl bg-[#06070f] border border-purple-500/35 text-xs text-amber-300 font-extrabold"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  const r = await apiFetch(`/api/admin/themes/${t.id}`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ price: draftPrice }),
                                  });
                                  if (r.ok) {
                                    showNotice(`Updated ${t.name} price to ${Number(draftPrice).toLocaleString()} coins`);
                                    loadTabData();
                                  } else {
                                    showNotice(r.error || 'Could not update theme price');
                                  }
                                }}
                                className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-extrabold"
                              >
                                Save Price
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={async () => {
                                const nextEnabled = t.enabled === false;
                                const r = await apiFetch(`/api/admin/themes/${t.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ enabled: nextEnabled }),
                                });
                                if (r.ok) {
                                  showNotice(`${t.name} ${nextEnabled ? 'enabled' : 'disabled'} in Theme Store`);
                                  loadTabData();
                                } else {
                                  showNotice(r.error || 'Failed to toggle theme');
                                }
                              }}
                              className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold ${
                                t.enabled !== false
                                  ? 'bg-red-500/20 hover:bg-red-500/30 text-red-200 border border-red-400/30'
                                  : 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/30'
                              }`}
                            >
                              {t.enabled !== false ? 'Disable' : 'Enable'}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Player Theme Ownership Breakdown Table */}
              <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-extrabold text-sky-300">
                      Player Theme Ownership ({themeAdminData.playerOwnership.length} Players)
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      See total purchased themes and exact unlocked themes for every registered player.
                    </p>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={themePlayerSearch}
                      onChange={(e) => setThemePlayerSearch(e.target.value)}
                      placeholder="Filter by username or P001..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                    />
                  </div>
                </div>

                <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                  {themeAdminData.playerOwnership
                    .filter((po) => {
                      const q = themePlayerSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        String(po.playerId || '').toLowerCase().includes(q) ||
                        String(po.name || '').toLowerCase().includes(q)
                      );
                    })
                    .map((po) => {
                      const themeMap = new Map(themeAdminData.themes.map((t: any) => [t.id, t]));
                      const activeThemeInfo = themeMap.get(po.boardTheme) || themeMap.get('classic');
                      return (
                        <div
                          key={po.playerId}
                          className="rounded-xl bg-[#070913] border border-white/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-full bg-blue-950 border border-amber-400/50 flex items-center justify-center overflow-hidden shrink-0">
                              <AvatarDisplay avatar={po.avatar || '👑'} alt={po.name} emojiClassName="text-lg" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-extrabold text-sm text-white truncate">{po.name}</span>
                                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300">
                                  {po.playerId}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400 flex flex-wrap gap-x-3 mt-0.5">
                                <span>🪙 {Number(po.coins || 0).toLocaleString()}</span>
                                <span>
                                  Equipped:{' '}
                                  <strong className="text-amber-300">
                                    {activeThemeInfo ? `${activeThemeInfo.emblem} ${activeThemeInfo.name}` : po.boardTheme}
                                  </strong>
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-col sm:items-end gap-1.5">
                            <div className="flex items-center gap-1.5 text-[11px] font-extrabold">
                              <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/30">
                                {po.purchasedThemeCount} Purchased ({po.totalOwnedCount} Total Owned)
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1 sm:justify-end">
                              {(po.purchasedThemes || []).length === 0 ? (
                                <span className="text-[10px] text-slate-500">Classic Royal only (Free)</span>
                              ) : (
                                po.purchasedThemes.map((tid: string) => {
                                  const info = themeMap.get(tid);
                                  return (
                                    <span
                                      key={tid}
                                      className="px-2 py-0.5 rounded-lg bg-purple-500/20 border border-purple-400/35 text-purple-100 text-[10px] font-bold"
                                    >
                                      {info ? `${info.emblem} ${info.name}` : tid}
                                    </span>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>

              {/* Theme Owners List Modal */}
              {themeOwnersModal && (
                <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
                  <div className="w-full max-w-md rounded-2xl bg-[#0c0e1a] border border-purple-500/40 p-5 space-y-3 shadow-2xl">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-base font-extrabold text-amber-300">
                        {themeOwnersModal.emblem} Owners of {themeOwnersModal.name}
                      </h3>
                      <button type="button" onClick={() => setThemeOwnersModal(null)} className="text-slate-400 hover:text-white">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="max-h-64 overflow-y-auto space-y-1.5 text-xs">
                      {(themeOwnersModal.owners || []).length === 0 ? (
                        <div className="text-slate-500 py-5 text-center">No players have purchased this theme yet.</div>
                      ) : (
                        themeOwnersModal.owners.map((o: any) => (
                          <div key={o.playerId} className="bg-white/5 px-3 py-2 rounded-xl flex items-center justify-between">
                            <div>
                              <span className="font-bold text-white">{o.name}</span>
                              {o.equipped && (
                                <span className="ml-2 px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                                  Active
                                </span>
                              )}
                            </div>
                            <span className="font-mono text-sky-300">{o.playerId}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

              {/* ---------------- FEEDBACK (ALL ADMINS) ---------------- */}
          {activeTab === 'feedback' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-400">
                  Player feedback & bug reports submitted from the game appear here for all admin users.
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(isOwner || isNormalAdmin) && feedbacks.some((fb) => fb.status !== 'open') && (
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await apiFetch('/api/admin/feedback/solved/all', { method: 'DELETE' });
                        if (r.ok) {
                          showNotice(`Deleted ${r.removed} resolved feedback items`);
                          loadTabData();
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-400/40 text-red-200 text-xs font-bold flex items-center gap-1 mr-2"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete All Resolved
                    </button>
                  )}
                  {(['all', 'open', 'resolved'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFeedbackFilter(f)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize border ${
                        feedbackFilter === f
                          ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                          : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              {(() => {
                const shown = feedbacks.filter((fb) =>
                  feedbackFilter === 'all' ? true : fb.status === feedbackFilter
                );
                if (shown.length === 0) {
                  return (
                    <div className="text-center text-sm text-slate-500 py-10">
                      No player feedback in this view yet.
                    </div>
                  );
                }
                return shown.map((fb) => (
                  <div
                    key={fb.id}
                    className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-extrabold text-sm text-white">{fb.playerName}</span>
                          <span className="text-xs font-mono text-sky-400">{fb.playerId}</span>
                          <span className="px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-200 text-[10px] font-bold uppercase">
                            {fb.category}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              fb.status === 'open'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {fb.status}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-200 mt-2 whitespace-pre-wrap">
                          {fb.message}
                        </p>
                        {fb.image && (
                          <div className="mt-2.5">
                            <button
                              type="button"
                              onClick={() => setFeedbackPreviewImg(fb.image)}
                              className="group relative inline-block rounded-xl overflow-hidden border border-sky-400/40 bg-black/50 hover:border-amber-300 transition"
                              title="Click to inspect full screenshot"
                            >
                              <img
                                src={fb.image}
                                alt={`Feedback from ${fb.playerName}`}
                                className="max-h-40 w-auto object-contain block"
                              />
                              <span className="block px-2 py-1 text-[10px] font-bold text-sky-300 bg-slate-950/90 text-left">
                                🔍 Click to zoom screenshot
                              </span>
                            </button>
                          </div>
                        )}
                        <div className="text-[10px] text-slate-500 mt-1.5">
                          Submitted {new Date(fb.createdAt).toLocaleString()}
                          {fb.roomCode ? ` • Room ${fb.roomCode}` : ''}
                          {fb.resolvedBy ? ` • Resolved by ${fb.resolvedBy}` : ''}
                        </div>
                        {fb.resolutionNote && (
                          <div className="mt-2 px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30 text-xs text-emerald-200">
                            Resolution: {fb.resolutionNote}
                          </div>
                        )}
                      </div>

                      {fb.status === 'open' && canManageReports && (
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                          <input
                            type="text"
                            value={feedbackNotes[fb.id] ?? ''}
                            onChange={(e) =>
                              setFeedbackNotes((prev) => ({ ...prev, [fb.id]: e.target.value }))
                            }
                            placeholder="Resolution note (optional)"
                            className="px-3 py-1.5 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const r = await apiFetch(`/api/admin/feedback/${fb.id}/resolve`, {
                                method: 'POST',
                                body: JSON.stringify({
                                  status: 'resolved',
                                  resolutionNote: feedbackNotes[fb.id] || 'Resolved by admin',
                                }),
                              });
                              if (r.ok) {
                                showNotice(`Resolved feedback from ${fb.playerName}`);
                                loadTabData();
                              } else {
                                showNotice(r.error || 'Failed to resolve feedback');
                              }
                            }}
                            className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 text-xs font-bold flex items-center justify-center gap-1 shrink-0"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Resolve Problem
                          </button>
                        </div>
                      )}
                      {fb.status !== 'open' && (isOwner || isNormalAdmin) && (
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await apiFetch(`/api/admin/feedback/${fb.id}`, { method: 'DELETE' });
                            if (r.ok) {
                              showNotice('Deleted resolved feedback');
                              loadTabData();
                            } else {
                              showNotice(r.error || 'Delete failed');
                            }
                          }}
                          className="px-3 py-1.5 rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-400/40 text-red-200 text-xs font-bold flex items-center gap-1 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete Solved
                        </button>
                      )}
                    </div>
                  </div>
                ));
              })()}
              {feedbackPreviewImg && (
                <div
                  className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4"
                  onClick={() => setFeedbackPreviewImg(null)}
                >
                  <div
                    className="relative max-w-3xl max-h-[90vh] rounded-2xl overflow-hidden border-2 border-amber-300/60 bg-slate-900 shadow-2xl"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => setFeedbackPreviewImg(null)}
                      className="absolute top-3 right-3 w-8 h-8 rounded-full bg-slate-950/85 text-white hover:bg-red-500 flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                    <img
                      src={feedbackPreviewImg}
                      alt="Feedback screenshot full view"
                      className="max-h-[86vh] w-auto object-contain block"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ---------------- STAFF CHAT & IMAGE BOARD (SUPER ADMIN + ADMIN + MODERATOR) ---------------- */}
          {activeTab === 'staff_chat' && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#0c0e1a] border border-sky-400/30 p-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                <span>
                  Private internal team board for <strong className="text-amber-300">Super Admin</strong>, <strong className="text-sky-300">Normal Admins</strong>, and <strong className="text-purple-300">Moderators</strong> to chat, post announcements, and share sample screenshots.
                </span>
                <button
                  type="button"
                  onClick={loadTabData}
                  className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Sync Chat
                </button>
              </div>

              <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-4 space-y-3 max-h-[55vh] overflow-y-auto">
                {staffMessages.length === 0 ? (
                  <div className="text-center text-sm text-slate-500 py-10">
                    No team messages yet. Say hello or share an image below!
                  </div>
                ) : (
                  staffMessages.map((msg) => {
                    const roleColor =
                      msg.senderRole === 'super_admin'
                        ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                        : msg.senderRole === 'admin'
                        ? 'bg-sky-500/20 text-sky-300 border-sky-400/40'
                        : 'bg-purple-500/20 text-purple-300 border-purple-400/40';
                    const roleLabel =
                      msg.senderRole === 'super_admin'
                        ? 'Super Admin'
                        : msg.senderRole === 'admin'
                        ? 'Admin'
                        : 'Moderator';
                    const canDeleteMsg = isOwner || msg.senderId === admin.id;
                    return (
                      <div
                        key={msg.id}
                        className="rounded-2xl bg-white/5 border border-white/10 p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-extrabold text-sm text-white">{msg.senderName}</span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${roleColor}`}>
                              {roleLabel}
                            </span>
                            <span className="text-[10px] text-slate-500">
                              {new Date(msg.createdAt).toLocaleString()}
                            </span>
                          </div>
                          {canDeleteMsg && (
                            <button
                              type="button"
                              onClick={async () => {
                                const r = await apiFetch(`/api/admin/staff-chat/${msg.id}`, { method: 'DELETE' });
                                if (r.ok) {
                                  showNotice('Deleted staff message');
                                  loadTabData();
                                }
                              }}
                              className="px-2 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 text-[10px] font-bold flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3" /> Delete
                            </button>
                          )}
                        </div>
                        {msg.text && (
                          <p className="text-xs sm:text-sm text-slate-200 whitespace-pre-wrap">{msg.text}</p>
                        )}
                        {msg.imageUrl && (
                          <a
                            href={msg.imageUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-block"
                          >
                            <img
                              src={msg.imageUrl}
                              alt="Staff attachment"
                              className="max-h-64 rounded-xl border border-purple-500/35 object-contain bg-black/40"
                            />
                          </a>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!staffChatText.trim() && !staffChatImage.trim()) {
                    showNotice('Write a message or attach an image first');
                    return;
                  }
                  setStaffChatSending(true);
                  const r = await apiFetch('/api/admin/staff-chat', {
                    method: 'POST',
                    body: JSON.stringify({
                      text: staffChatText.trim(),
                      imageUrl: staffChatImage.trim() || undefined,
                    }),
                  });
                  setStaffChatSending(false);
                  if (r.ok) {
                    setStaffChatText('');
                    setStaffChatImage('');
                    loadTabData();
                  } else {
                    showNotice(r.error || 'Could not post message');
                  }
                }}
                className="rounded-2xl bg-[#0c0e1a] border border-purple-500/35 p-4 space-y-3"
              >
                <textarea
                  rows={2}
                  maxLength={800}
                  value={staffChatText}
                  onChange={(e) => setStaffChatText(e.target.value)}
                  placeholder="Write an announcement, update, or message for Super Admin / Admins / Moderators..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#06070f] border border-purple-500/30 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400 resize-none"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <label className="px-3.5 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer">
                    <ImagePlus className="w-4 h-4" /> Attach Image
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        try {
                          const url = await fileToResizedThemeDataUrl(file);
                          setStaffChatImage(url);
                          showNotice('Image attached — click Send Post');
                        } catch (err: any) {
                          showNotice(err?.message || 'Could not read image');
                        }
                      }}
                    />
                  </label>
                  <input
                    type="text"
                    value={staffChatImage.startsWith('data:') ? 'Image attached (ready to send)' : staffChatImage}
                    onChange={(e) => setStaffChatImage(e.target.value)}
                    placeholder="...or paste https:// image URL"
                    className="flex-1 min-w-[180px] px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                  />
                  {staffChatImage && (
                    <button
                      type="button"
                      onClick={() => setStaffChatImage('')}
                      className="px-2.5 py-2 rounded-xl bg-white/10 text-xs font-bold text-slate-300"
                    >
                      Clear Image
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={staffChatSending}
                    className="px-5 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-sky-500 hover:brightness-110 disabled:opacity-50 text-white font-extrabold text-xs flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" /> {staffChatSending ? 'Sending...' : 'Send Post'}
                  </button>
                </div>
                {staffChatImage && (
                  <img
                    src={staffChatImage}
                    alt="Attachment preview"
                    className="max-h-36 rounded-xl border border-sky-400/40 object-contain bg-black/40"
                  />
                )}
              </form>
            </div>
          )}

          {/* ---------------- ROYAL MUSIC LIBRARY & SLOT UPLOAD (ADMIN + SUPER ADMIN) ---------------- */}
          {activeTab === 'music' && canManageMusic && (
            <div className="space-y-6">
              {isOwner && config && (
                <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/35 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-extrabold text-white">
                      Global Game Music Control (Super Admin Choice)
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Turn off ALL music &amp; Royal Music Store across the game or re-enable anytime.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const nextOn = config.features?.musicStore === false;
                      const r = await apiFetch('/api/admin/settings', {
                        method: 'POST',
                        body: JSON.stringify({ features: { musicStore: nextOn } }),
                      });
                      if (r.ok) {
                        setConfig(r.config);
                        showNotice(`Game Music & Store ${nextOn ? 'ENABLED' : 'DISABLED'} globally`);
                      }
                    }}
                    className={`px-4 py-2 rounded-xl font-extrabold text-xs border ${
                      config.features?.musicStore === false
                        ? 'bg-red-500/20 border-red-400/50 text-red-300'
                        : 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                    }`}
                  >
                    {config.features?.musicStore === false ? '🔇 Music DISABLED (Click to Enable)' : '🎵 Music ENABLED (Click to Disable)'}
                  </button>
                </div>
              )}

              {/* Multi-Track Royal Music Library Uploader / Editor */}
              <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/35 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base sm:text-lg font-extrabold text-amber-300 flex items-center gap-2">
                      <Music className="w-4 h-4 text-sky-400" />
                      {editingTrackId ? 'Edit Song in Royal Music Store' : 'Add Song to Royal Music Store'}
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Players can browse, search, play &amp; control these songs from Home / Profile and listen continuously during Ludo &amp; Snakes!
                    </p>
                  </div>
                  {editingTrackId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTrackId(null);
                        setTrackTitle('');
                        setTrackArtist('');
                        setTrackCategory('Royal');
                        setTrackPrice(0);
                        setTrackCover('');
                        setTrackExternalUrl('');
                        setTrackAudioDataUrl('');
                        setTrackAudioFileName('');
                      }}
                      className="px-3 py-1 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-slate-200"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>

                <div className="grid sm:grid-cols-4 gap-3">
                  <input
                    type="text"
                    maxLength={64}
                    value={trackTitle}
                    onChange={(e) => setTrackTitle(e.target.value)}
                    placeholder="Song Title (e.g. Royal Victory Beat)"
                    className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                  />
                  <input
                    type="text"
                    maxLength={48}
                    value={trackArtist}
                    onChange={(e) => setTrackArtist(e.target.value)}
                    placeholder="Artist Name (e.g. DJ Royale)"
                    className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                  />
                  <select
                    value={trackCategory}
                    onChange={(e) => setTrackCategory(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                  >
                    {['Royal', 'Action', 'Chill', 'Party', 'Lo-Fi', 'Devotional', 'Classic'].map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#06070f] border border-amber-400/35">
                    <span className="text-xs">🪙</span>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      step={50}
                      value={trackPrice}
                      onChange={(e) => setTrackPrice(Math.max(0, Math.min(100000, Number(e.target.value) || 0)))}
                      placeholder="Price (0=Free)"
                      className="w-full bg-transparent text-xs font-extrabold text-amber-300 focus:outline-none"
                      title="Custom Coin Price (0 = Free)"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  {/* Cover Image Upload or URL */}
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="url"
                        value={trackCover}
                        onChange={(e) => setTrackCover(e.target.value)}
                        placeholder="Cover Image URL (https://...) or Upload →"
                        className="flex-1 px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                      />
                      <label className="px-3 py-2 rounded-xl bg-purple-600/30 hover:bg-purple-600/45 border border-purple-400/40 text-purple-200 text-xs font-bold cursor-pointer flex items-center gap-1 shrink-0">
                        <ImagePlus className="w-3.5 h-3.5" /> Cover
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            const img = new Image();
                            const objUrl = URL.createObjectURL(file);
                            img.onload = () => {
                              const canvas = document.createElement('canvas');
                              canvas.width = 256;
                              canvas.height = 256;
                              const ctx = canvas.getContext('2d');
                              if (ctx) {
                                const side = Math.min(img.width, img.height);
                                const sx = (img.width - side) / 2;
                                const sy = (img.height - side) / 2;
                                ctx.drawImage(img, sx, sy, side, side, 0, 0, 256, 256);
                                setTrackCover(canvas.toDataURL('image/jpeg', 0.82));
                              }
                              URL.revokeObjectURL(objUrl);
                            };
                            img.onerror = () => {
                              URL.revokeObjectURL(objUrl);
                              showNotice('Could not read cover image.');
                            };
                            img.src = objUrl;
                          }}
                        />
                      </label>
                    </div>
                    {trackCover && (
                      <div className="flex items-center gap-2 text-[11px] text-slate-300">
                        <img src={trackCover} alt="Cover" className="w-10 h-10 rounded-lg object-cover border border-sky-400/40" />
                        <span>Cover image ready</span>
                        <button type="button" onClick={() => setTrackCover('')} className="text-red-300 underline ml-auto">
                          Clear
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Audio Upload or Cloud URL */}
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="url"
                        value={trackExternalUrl}
                        onChange={(e) => {
                          setTrackExternalUrl(e.target.value);
                          if (e.target.value.trim()) {
                            setTrackAudioDataUrl('');
                            setTrackAudioFileName('');
                          }
                        }}
                        placeholder="Cloud Audio URL (https://...) or Upload MP3 →"
                        className="flex-1 px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                      />
                      <label className="px-3 py-2 rounded-xl bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/45 text-sky-200 text-xs font-bold cursor-pointer flex items-center gap-1 shrink-0">
                        <Upload className="w-3.5 h-3.5" /> MP3
                        <input
                          type="file"
                          accept="audio/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            if (file.size > 8 * 1024 * 1024) {
                              showNotice('Audio file must be 8 MB or smaller.');
                              return;
                            }
                            const reader = new FileReader();
                            reader.onload = () => {
                              setTrackAudioDataUrl(String(reader.result || ''));
                              setTrackAudioFileName(file.name);
                              setTrackExternalUrl('');
                              if (!trackTitle.trim()) {
                                setTrackTitle(file.name.replace(/\.[^.]+$/, '').slice(0, 60));
                              }
                            };
                            reader.onerror = () => showNotice('Failed to read selected audio file.');
                            reader.readAsDataURL(file);
                          }}
                        />
                      </label>
                    </div>
                    {trackAudioFileName && (
                      <div className="text-[11px] text-emerald-300 font-bold truncate">
                        ✓ File staged: {trackAudioFileName}
                      </div>
                    )}
                  </div>
                </div>

                {trackUploadProgress !== null && (
                  <div className="space-y-1">
                    <div className="h-2 rounded-full bg-slate-900 overflow-hidden border border-sky-400/30">
                      <div
                        className="h-full bg-gradient-to-r from-purple-500 to-sky-400 transition-all"
                        style={{ width: `${trackUploadProgress}%` }}
                      />
                    </div>
                    <div className="text-[11px] text-sky-300 font-bold">
                      Uploading... {trackUploadProgress}%
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  disabled={trackBusy}
                  onClick={async () => {
                    if (trackTitle.trim().length < 2) {
                      showNotice('Please enter a song title (min 2 chars).');
                      return;
                    }
                    if (!editingTrackId && !trackAudioDataUrl && !trackExternalUrl.trim()) {
                      showNotice('Please select an MP3/audio file or paste an https:// audio URL.');
                      return;
                    }
                    setTrackBusy(true);
                    setTrackUploadProgress(trackAudioDataUrl ? 5 : null);
                    try {
                      const payload: any = {
                        title: trackTitle.trim(),
                        artist: trackArtist.trim() || 'Royal Artist',
                        category: trackCategory,
                        price: Math.max(0, Math.trunc(Number(trackPrice || 0))),
                        coverImage: trackCover.trim(),
                      };
                      if (trackAudioDataUrl) payload.dataUrl = trackAudioDataUrl;
                      if (trackExternalUrl.trim()) payload.externalUrl = trackExternalUrl.trim();

                      const path = editingTrackId
                        ? `/api/admin/music/library/${encodeURIComponent(editingTrackId)}`
                        : '/api/admin/music/library';
                      const method = editingTrackId ? 'PATCH' : 'POST';

                      const res: any = await new Promise((resolve, reject) => {
                        const xhr = new XMLHttpRequest();
                        xhr.open(method, `${apiBase}${path}`);
                        xhr.setRequestHeader('Content-Type', 'application/json');
                        if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
                        xhr.upload.onprogress = (ev) => {
                          if (ev.lengthComputable) {
                            setTrackUploadProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
                          }
                        };
                        xhr.onload = () => {
                          try {
                            resolve(JSON.parse(xhr.responseText || '{}'));
                          } catch {
                            reject(new Error('Invalid server response.'));
                          }
                        };
                        xhr.onerror = () => reject(new Error('Network error while uploading song.'));
                        xhr.send(JSON.stringify(payload));
                      });

                      if (res?.ok) {
                        setLibraryTracks(res.tracks || []);
                        showNotice(editingTrackId ? 'Song updated!' : `Added "${payload.title}" to Royal Music Store!`);
                        setEditingTrackId(null);
                        setTrackTitle('');
                        setTrackArtist('');
                        setTrackCategory('Royal');
                        setTrackPrice(0);
                        setTrackCover('');
                        setTrackExternalUrl('');
                        setTrackAudioDataUrl('');
                        setTrackAudioFileName('');
                      } else {
                        showNotice(res?.error || 'Could not save song.');
                      }
                    } catch (err: any) {
                      showNotice(err?.message || 'Upload failed.');
                    } finally {
                      setTrackBusy(false);
                      setTrackUploadProgress(null);
                    }
                  }}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-sky-500 hover:brightness-110 disabled:opacity-50 text-white font-extrabold text-xs flex items-center gap-2"
                >
                  <Upload className="w-4 h-4" />
                  {trackBusy
                    ? 'Saving Song...'
                    : editingTrackId
                      ? 'Save Song Changes'
                      : 'Publish Song to Royal Music Store'}
                </button>

                {/* Existing Songs Catalog */}
                <div className="pt-3 border-t border-white/10 space-y-2.5">
                  <div className="text-xs font-extrabold text-sky-300">
                    Uploaded Library Songs ({libraryTracks.length})
                  </div>
                  {libraryTracks.length === 0 ? (
                    <div className="text-xs text-slate-400">
                      No library songs uploaded yet. Add your first song above!
                    </div>
                  ) : (
                    <div className="grid md:grid-cols-2 gap-3">
                      {libraryTracks.map((trk) => {
                        const src = trk.audioUrl?.startsWith('/')
                          ? `${apiBase}${trk.audioUrl}`
                          : trk.audioUrl;
                        return (
                          <div
                            key={trk.id}
                            className="rounded-xl bg-[#070913] border border-purple-500/25 p-3 space-y-2"
                          >
                            <div className="flex items-center gap-3">
                              <div className="w-11 h-11 rounded-lg bg-purple-950/60 border border-purple-400/30 overflow-hidden flex items-center justify-center shrink-0">
                                {trk.coverImage ? (
                                  <img src={trk.coverImage} alt={trk.title} className="w-full h-full object-cover" />
                                ) : (
                                  <Music className="w-5 h-5 text-sky-300" />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-extrabold text-white truncate">{trk.title}</div>
                                <div className="text-[11px] text-slate-400 truncate">
                                  {trk.artist} • <span className="text-sky-300">{trk.category}</span> •{' '}
                                  <span className="text-amber-300 font-bold">
                                    {Number(trk.price || 0) > 0
                                      ? `🪙 ${Number(trk.price).toLocaleString()}`
                                      : '🆓 Free'}
                                  </span>
                                </div>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  trk.enabled !== false
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-red-500/20 text-red-300'
                                }`}
                              >
                                {trk.enabled !== false ? 'Active' : 'Hidden'}
                              </span>
                            </div>

                            {src && <audio controls src={src} className="w-full h-8" />}

                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTrackId(trk.id);
                                  setTrackTitle(trk.title || '');
                                  setTrackArtist(trk.artist || '');
                                  setTrackCategory(trk.category || 'Royal');
                                  setTrackPrice(Number(trk.price || 0));
                                  setTrackCover(trk.coverImage || '');
                                  setTrackExternalUrl(trk.isExternal ? trk.audioUrl : '');
                                  setTrackAudioDataUrl('');
                                  setTrackAudioFileName('');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 text-[11px] font-bold flex items-center gap-1"
                              >
                                <Edit3 className="w-3 h-3" /> Edit
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const r = await apiFetch(`/api/admin/music/library/${encodeURIComponent(trk.id)}`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ enabled: trk.enabled === false }),
                                  });
                                  if (r.ok) {
                                    setLibraryTracks(r.tracks || []);
                                    showNotice(trk.enabled === false ? `Enabled "${trk.title}"` : `Hidden "${trk.title}"`);
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 text-[11px] font-bold"
                              >
                                {trk.enabled === false ? 'Enable' : 'Hide'}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const r = await apiFetch(`/api/admin/music/library/${encodeURIComponent(trk.id)}`, {
                                    method: 'DELETE',
                                  });
                                  if (r.ok) {
                                    setLibraryTracks(r.tracks || []);
                                    showNotice(`Deleted "${trk.title}"`);
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-300 text-[11px] font-bold flex items-center gap-1 ml-auto"
                              >
                                <Trash2 className="w-3 h-3" /> Delete
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-2xl bg-[#0c0e1a] border border-sky-400/30 p-4 text-xs text-slate-300">
                <strong>Default Background Slots:</strong> Used automatically when a player hasn&apos;t picked a specific song from Royal Music Store.
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                {(
                  [
                    {
                      slot: 'home' as const,
                      title: 'Home Screen Music',
                      subtitle: 'Plays in the Lobby and Waiting Room',
                    },
                    {
                      slot: 'game' as const,
                      title: 'In-Game Match Music',
                      subtitle: 'Loops while playing Ludo matches',
                    },
                  ] as const
                ).map(({ slot, title, subtitle }) => {
                  const info = musicState[slot];
                  const playbackSrc = info?.url
                    ? info.url.startsWith('/')
                      ? `${apiBase}${info.url}`
                      : info.url
                    : null;
                  const busy = Boolean(musicUploading[slot]);
                  return (
                    <div
                      key={slot}
                      className="rounded-2xl bg-[#0c0e1a] border border-purple-500/35 p-5 space-y-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-display text-base font-extrabold text-amber-300 flex items-center gap-2">
                            <Music className="w-4 h-4 text-sky-400" /> {title}
                          </h3>
                          <p className="text-[11px] text-slate-400 mt-0.5">{subtitle}</p>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                            info
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                              : 'bg-white/10 text-slate-300'
                          }`}
                        >
                          {info ? 'Custom Song Active' : 'Built-in Default'}
                        </span>
                      </div>

                      {info && playbackSrc && (
                        <div className="rounded-xl bg-black/35 border border-purple-500/25 p-3 space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-white truncate">{info.fileName}</span>
                            <span className="text-[10px] text-slate-400 shrink-0 ml-2">
                              {info.sizeBytes ? `${(info.sizeBytes / 1024).toFixed(0)} KB` : 'URL'} • by {info.updatedBy}
                            </span>
                          </div>
                          <audio key={playbackSrc} controls src={playbackSrc} className="w-full h-9" />
                        </div>
                      )}

                      <div className="space-y-2">
                        <label className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-purple-600 to-sky-500 hover:brightness-110 text-white font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer">
                          <Upload className="w-4 h-4" />
                          {busy ? 'Uploading Song...' : 'Choose Downloaded Song (MP3 / WAV / OGG / M4A)'}
                          <input
                            type="file"
                            accept="audio/*"
                            disabled={busy}
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file) return;
                              if (file.size > 8 * 1024 * 1024) {
                                showNotice('Song file must be 8 MB or smaller.');
                                return;
                              }
                              setMusicUploading((p) => ({ ...p, [slot]: true }));
                              try {
                                const dataUrl: string = await new Promise((resolve, reject) => {
                                  const reader = new FileReader();
                                  reader.onload = () => resolve(String(reader.result || ''));
                                  reader.onerror = () => reject(new Error('Failed to read audio file.'));
                                  reader.readAsDataURL(file);
                                });
                                const r = await apiFetch(`/api/admin/music/${slot}`, {
                                  method: 'POST',
                                  body: JSON.stringify({ dataUrl, fileName: file.name }),
                                });
                                if (r.ok) {
                                  setMusicState(r.music || {});
                                  showNotice(`Uploaded "${file.name}" for ${title}!`);
                                } else {
                                  showNotice(r.error || 'Failed to upload song.');
                                }
                              } catch (err: any) {
                                showNotice(err?.message || 'Audio read failed.');
                              } finally {
                                setMusicUploading((p) => ({ ...p, [slot]: false }));
                              }
                            }}
                          />
                        </label>

                        <div className="flex gap-2">
                          <input
                            type="url"
                            value={musicUrlDraft[slot]}
                            onChange={(e) =>
                              setMusicUrlDraft((p) => ({ ...p, [slot]: e.target.value }))
                            }
                            placeholder="...or paste https:// audio song URL"
                            className="flex-1 px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                          />
                          <button
                            type="button"
                            disabled={busy || !musicUrlDraft[slot].trim()}
                            onClick={async () => {
                              setMusicUploading((p) => ({ ...p, [slot]: true }));
                              const cleanUrl = musicUrlDraft[slot].trim();
                              const fileName = cleanUrl.split('/').pop()?.split('?')[0] || `${slot}-song.mp3`;
                              const r = await apiFetch(`/api/admin/music/${slot}`, {
                                method: 'POST',
                                body: JSON.stringify({ externalUrl: cleanUrl, fileName }),
                              });
                              setMusicUploading((p) => ({ ...p, [slot]: false }));
                              if (r.ok) {
                                setMusicState(r.music || {});
                                setMusicUrlDraft((p) => ({ ...p, [slot]: '' }));
                                showNotice(`Saved song URL for ${title}!`);
                              } else {
                                showNotice(r.error || 'Invalid song URL.');
                              }
                            }}
                            className="px-3 py-2 rounded-xl bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/40 text-sky-200 text-xs font-extrabold disabled:opacity-40"
                          >
                            Save URL
                          </button>
                        </div>

                        {info && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              const r = await apiFetch(`/api/admin/music/${slot}`, { method: 'DELETE' });
                              if (r.ok) {
                                setMusicState(r.music || {});
                                showNotice(`Reset ${title} back to default built-in song.`);
                              }
                            }}
                            className="w-full py-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-400/35 text-red-200 text-xs font-bold flex items-center justify-center gap-1.5"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Remove &amp; Reset to Built-in Song
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ---------------- ROOMS & SUPER ADMIN LIVE SPECTATOR ---------------- */}
          {activeTab === 'rooms' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {(isOwner || isNormalAdmin) && (
                    <div className="flex rounded-xl overflow-hidden border border-purple-500/35 bg-[#0c0e1a]">
                      <button
                        type="button"
                        onClick={() => setRoomsSubView('live')}
                        className={`px-3.5 py-2 text-xs font-extrabold flex items-center gap-1.5 ${
                          roomsSubView === 'live' ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5" /> Live Games ({rooms.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setRoomsSubView('completed')}
                        className={`px-3.5 py-2 text-xs font-extrabold flex items-center gap-1.5 ${
                          roomsSubView === 'completed' ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <History className="w-3.5 h-3.5" /> Completed Matches ({completedMatches.length})
                      </button>
                    </div>
                  )}

                  <div className="flex rounded-xl overflow-hidden border border-purple-500/25 bg-[#0c0e1a]">
                    {(['all', 'video', 'online', 'friends'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setRoomsFilter(f)}
                        className={`px-2.5 py-1.5 text-[11px] font-bold capitalize ${
                          roomsFilter === f ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {f === 'video' ? 'Video Call 🔒' : f}
                      </button>
                    ))}
                  </div>
                </div>

                {roomsSubView === 'live' && (
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await apiFetch('/api/admin/rooms/cleanup-inactive', { method: 'POST' });
                      if (r.ok) {
                        showNotice(`Cleaned ${r.removed} inactive/finished rooms`);
                        loadTabData();
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-xs font-extrabold text-white"
                  >
                    Remove Inactive / Finished Rooms
                  </button>
                )}
              </div>

              {isOwner && roomsSubView === 'live' && (
                <div className="rounded-xl bg-sky-500/10 border border-sky-400/30 px-3.5 py-2 text-[11px] text-sky-200 flex items-center gap-2">
                  <Eye className="w-4 h-4 text-sky-300 shrink-0" />
                  <span>
                    <strong>Super Admin Stealth Spectate:</strong> Click <strong>Watch Live</strong> on any Online, Friends, or Video Call room to watch the board, dice, turns, chat, and mic/camera activity in real time without players ever knowing.
                  </span>
                </div>
              )}

              {roomsSubView === 'live' && (() => {
                const filteredRooms = rooms.filter((rm) => {
                  if (roomsFilter === 'video') return rm.roomType === 'video';
                  if (roomsFilter === 'online' || roomsFilter === 'friends') return rm.mode === roomsFilter;
                  return true;
                });

                if (filteredRooms.length === 0) {
                  return (
                    <div className="text-center text-sm text-slate-500 py-10">
                      No active rooms matching this filter right now.
                    </div>
                  );
                }

                return (
                  <div className="grid md:grid-cols-2 gap-4">
                    {filteredRooms.map((rm) => (
                      <div key={rm.code} className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-display text-lg font-extrabold text-sky-300 tracking-wider">
                              {rm.code}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-200 text-[10px] font-bold uppercase">
                              {rm.mode}
                            </span>
                            {rm.roomType === 'video' && (
                              <span className="px-2 py-0.5 rounded-full bg-sky-500/25 border border-sky-400/40 text-sky-200 text-[10px] font-extrabold uppercase">
                                VIDEO CALL 🔒
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            {isOwner && (
                              <button
                                type="button"
                                onClick={() => setSpectateCode(rm.code)}
                                className="px-3 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/45 text-sky-200 text-xs font-extrabold flex items-center gap-1"
                              >
                                <Eye className="w-3.5 h-3.5" /> Watch Live
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                const r = await apiFetch(`/api/admin/rooms/${rm.code}/close`, {
                                  method: 'POST',
                                  body: JSON.stringify({ reason: 'Closed by Admin Control Center' }),
                                });
                                if (r.ok) {
                                  showNotice(`Closed room ${rm.code}`);
                                  loadTabData();
                                }
                              }}
                              className="px-3 py-1.5 rounded-xl bg-red-500/20 hover:bg-red-500/35 border border-red-400/40 text-red-300 text-xs font-bold flex items-center gap-1"
                            >
                              <DoorClosed className="w-3.5 h-3.5" /> Close
                            </button>
                          </div>
                        </div>

                        <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
                          <span>
                            Status: <span className="text-white font-bold uppercase">{rm.status}</span>
                          </span>
                          <span>• {rm.maxPlayers}P</span>
                          {rm.status === 'playing' && (
                            <span>
                              • Turn:{' '}
                              <span className="font-bold uppercase text-amber-300">{rm.turnColor}</span>
                              {rm.diceValue ? ` (🎲 ${rm.diceValue})` : ''}
                            </span>
                          )}
                        </div>

                        <div className="space-y-1">
                          {rm.players.map((p: any) => (
                            <div key={p.playerId} className="flex items-center justify-between text-xs bg-white/5 px-3 py-1.5 rounded-lg">
                              <span className="font-bold text-white flex items-center gap-1.5">
                                {p.avatar && (
                                  <span className="w-5 h-5 rounded-full overflow-hidden inline-flex items-center justify-center shrink-0">
                                    <AvatarDisplay avatar={p.avatar} alt={p.name} emojiClassName="text-xs" />
                                  </span>
                                )}
                                <span>
                                  {p.name} {p.isBot ? '🤖' : ''} {p.isHost ? '👑' : ''}
                                </span>
                              </span>
                              <span className="text-[11px] text-slate-400">
                                {p.color} • {p.connected ? 'Online' : 'Offline'} {p.isMicOn ? '🎙️' : ''} {p.isCameraOn ? '📹' : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}

              {/* ADMIN & SUPER ADMIN: Completed Match History with Delete Controls */}
              {(isOwner || isNormalAdmin) && roomsSubView === 'completed' && (() => {
                const filteredMatches = completedMatches.filter((m) => {
                  if (roomsFilter === 'video') return m.roomType === 'video';
                  if (roomsFilter === 'online' || roomsFilter === 'friends') return m.mode === roomsFilter;
                  return true;
                });

                if (filteredMatches.length === 0) {
                  return (
                    <div className="text-center text-sm text-slate-500 py-10">
                      No completed matches recorded yet. Completed Online, Friends, and Video Call matches will appear here automatically.
                    </div>
                  );
                }

                return (
                  <div className="space-y-3">
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={async () => {
                          if (!window.confirm('Delete ALL completed match history records?')) return;
                          const res = await apiFetch('/api/admin/matches', { method: 'DELETE' });
                          if (res.ok) {
                            showNotice(`Deleted ${res.removed || 0} match records`);
                            loadTabData();
                          }
                        }}
                        className="px-3.5 py-2 rounded-xl bg-red-600/80 hover:bg-red-500 text-white text-xs font-extrabold flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete All Match History
                      </button>
                    </div>
                    <div className="grid md:grid-cols-2 gap-4">
                      {filteredMatches.map((m) => {
                        const winner = (m.players || []).find((p: any) => p.rank === 1) || m.players?.[0];
                        const mins = Math.floor((m.durationMs || 0) / 60000);
                        const secs = Math.floor(((m.durationMs || 0) % 60000) / 1000);
                        return (
                          <div key={m.id} className="rounded-2xl bg-[#0c0e1a] border border-amber-400/25 p-4 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-display text-base font-extrabold text-amber-300 tracking-wider">
                                  {m.roomCode}
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-200 text-[10px] font-bold uppercase">
                                  {m.mode} • {m.gameType === 'snakes' ? 'Snakes' : 'Ludo'}
                                </span>
                                {m.roomType === 'video' && (
                                  <span className="px-2 py-0.5 rounded-full bg-sky-500/25 border border-sky-400/40 text-sky-200 text-[10px] font-extrabold uppercase">
                                    VIDEO CALL 📹
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setCompletedDetailMatch(m)}
                                  className="px-2.5 py-1.5 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-300/40 text-amber-200 text-xs font-extrabold flex items-center gap-1"
                                >
                                  <Eye className="w-3.5 h-3.5" /> Details
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const r = await apiFetch(`/api/admin/matches/${encodeURIComponent(m.id)}`, {
                                      method: 'DELETE',
                                    });
                                    if (r.ok) {
                                      showNotice(`Deleted match ${m.roomCode}`);
                                      loadTabData();
                                    }
                                  }}
                                  className="p-1.5 rounded-xl bg-red-500/20 hover:bg-red-500/35 border border-red-400/40 text-red-300"
                                  title="Delete this match history record"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                          <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-2">
                            <span>Finished: {new Date(m.finishedAt).toLocaleString()}</span>
                            <span>• Duration: {mins}m {secs}s</span>
                            {winner && (
                              <span className="text-amber-300 font-bold">
                                • Winner: 👑 {winner.name}
                              </span>
                            )}
                          </div>

                          <div className="space-y-1">
                            {(m.players || []).map((p: any, idx: number) => (
                              <div
                                key={`${m.id}-${p.playerId}-${idx}`}
                                className="flex items-center justify-between text-xs bg-white/5 px-3 py-1.5 rounded-lg"
                              >
                                <span className="font-bold text-white flex items-center gap-1.5">
                                  <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-extrabold text-amber-300">
                                    {p.rank ? `#${p.rank}` : '—'}
                                  </span>
                                  <span>{p.name} {p.isBot ? '🤖' : ''}</span>
                                </span>
                                <span className="text-[11px] text-slate-300">
                                  {p.color} {p.coinGain ? `• +${p.coinGain} 🪙` : ''}
                                </span>
                              </div>
                            ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* SUPER ADMIN INVISIBLE LIVE SPECTATOR MODAL */}
              {isOwner && spectateCode && (
                <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
                  <div className="w-full max-w-4xl rounded-3xl bg-[#0c0e1a] border border-sky-400/45 shadow-[0_0_50px_rgba(56,189,248,0.22)] p-4 sm:p-5 space-y-4 my-auto">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[11px] font-extrabold flex items-center gap-1.5">
                            <Eye className="w-3.5 h-3.5" /> INVISIBLE SUPER ADMIN VIEW
                          </span>
                          <span className="font-display text-lg font-extrabold text-sky-300">
                            Room {spectateCode}
                          </span>
                          {spectateRoom?.roomType === 'video' && (
                            <span className="px-2 py-0.5 rounded-full bg-sky-500/25 border border-sky-400/40 text-sky-200 text-[10px] font-extrabold">
                              VIDEO CALL 🔒
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-1">
                          Players cannot detect your presence. Board, corks, dice, turns, chat, and mic/cam status update live.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSpectateSoundOn((v) => !v)}
                          className={`px-3 py-1.5 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 ${
                            spectateSoundOn
                              ? 'bg-amber-400/20 border-amber-300/50 text-amber-200'
                              : 'bg-white/5 border-white/15 text-slate-400'
                          }`}
                        >
                          {spectateSoundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                          {spectateSoundOn ? 'Game Sound ON' : 'Game Sound OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSpectateVoiceOn((v) => !v)}
                          className={`px-3 py-1.5 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 ${
                            spectateVoiceOn
                              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                              : 'bg-white/5 border-white/15 text-slate-400'
                          }`}
                        >
                          <Mic className="w-3.5 h-3.5" />
                          {spectateVoiceOn ? 'Voice Audio ON' : 'Voice Muted'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSpectateCode(null)}
                          className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-extrabold flex items-center gap-1"
                        >
                          <X className="w-4 h-4" /> Close View
                        </button>
                      </div>
                    </div>

                    {/* Multi-room live switcher when multiple matches run at the same time */}
                    {rooms.length > 1 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                        <span className="text-[10px] font-extrabold uppercase text-slate-400 shrink-0 mr-1">
                          Switch Live Room:
                        </span>
                        {rooms.map((rm) => (
                          <button
                            key={`sw-${rm.code}`}
                            type="button"
                            onClick={() => setSpectateCode(rm.code)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border shrink-0 transition ${
                              rm.code === spectateCode
                                ? 'bg-sky-500 text-slate-950 border-sky-200'
                                : 'bg-white/5 text-slate-300 border-white/10 hover:border-sky-400/40'
                            }`}
                          >
                            {rm.code} {rm.roomType === 'video' ? '📹' : ''} ({rm.players?.length || 0}P)
                          </button>
                        ))}
                      </div>
                    )}

                    {spectateStatus && (
                      <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/15 border border-amber-400/40 text-xs font-bold text-amber-200">
                        {spectateStatus}
                      </div>
                    )}

                    {spectateRoom && (
                      <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
                        {/* Live Ludo Board Preview */}
                        <div className="flex flex-col items-center justify-center bg-[#06070f] rounded-2xl border border-purple-500/25 p-3">
                          <div className="w-full flex items-center justify-between text-xs mb-2 px-1">
                            <span className="font-bold text-slate-300 uppercase">
                              {spectateRoom.mode} • {spectateRoom.status}
                              {spectateRoom.status === 'playing' ? ` • ${spectateRoom.phase}` : ''}
                            </span>
                            {spectateRoom.status === 'playing' && (
                              <span className="font-extrabold text-amber-300 flex items-center gap-1.5">
                                <span>Turn: {String(spectateRoom.turnColor || '').toUpperCase()}</span>
                                {spectateRoom.diceValue ? <span>• 🎲 {spectateRoom.diceValue}</span> : null}
                                {spectateRoom.turnDeadline ? (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px]">
                                    {Math.max(0, Math.ceil((spectateRoom.turnDeadline - spectateNowMs) / 1000))}s
                                  </span>
                                ) : null}
                              </span>
                            )}
                          </div>

                          {spectateRoom.gameType === 'snakes' ? (
                            <SnakesBoard
                              activeColors={(spectateRoom.activeColors || ['red', 'green', 'yellow', 'blue']) as PlayerColor[]}
                              tokens={spectateRoom.tokens || { red: [0], green: [0], yellow: [0], blue: [0] }}
                              turnColor={(spectateRoom.turnColor || 'blue') as PlayerColor}
                              movableTokenIds={[]}
                              canSelectToken={false}
                              onSelectToken={() => {}}
                              stepAnim={spectateStepAnim}
                              themeId={spectateRoom.themeId || 'snakes_classic'}
                              themeConfig={spectateRoom.themeConfig || null}
                            />
                          ) : (
                            <LudoBoard
                              activeColors={(spectateRoom.activeColors || ['red', 'green', 'yellow', 'blue']) as PlayerColor[]}
                              tokens={spectateRoom.tokens || { red: [-1, -1, -1, -1], green: [-1, -1, -1, -1], yellow: [-1, -1, -1, -1], blue: [-1, -1, -1, -1] }}
                              turnColor={(spectateRoom.turnColor || 'blue') as PlayerColor}
                              movableTokenIds={[]}
                              canSelectToken={false}
                              onSelectToken={() => {}}
                              stepAnim={spectateStepAnim}
                              captureFlashCell={null}
                              themeId={spectateRoom.themeId || 'classic'}
                              themeConfig={spectateRoom.themeConfig || null}
                              rotationDeg={0}
                            />
                          )}
                        </div>

                        {/* Players & Live Chat Panel */}
                        <div className="space-y-3">
                          <div className="rounded-2xl bg-[#06070f] border border-purple-500/25 p-3 space-y-2">
                            <div className="text-xs font-extrabold text-purple-300 uppercase">
                              Players ({(spectateRoom.players || []).length}/{spectateRoom.maxPlayers})
                            </div>
                            {(spectateRoom.roomType === 'video' ||
                              (spectateRoom.players || []).some(
                                (p: any) => p.isCameraOn || (p.socketId && spectateVideoStreams[p.socketId])
                              )) && (
                              <div className="grid grid-cols-2 gap-2 pb-1">
                                {(spectateRoom.players || []).map((p: any) => {
                                  const vidStream = p.socketId ? spectateVideoStreams[p.socketId] : null;
                                  if (!p.isCameraOn && !vidStream) return null;
                                  if (!vidStream) {
                                    return (
                                      <div
                                        key={`vid-wait-${p.playerId}`}
                                        className="rounded-xl bg-slate-900 border border-sky-400/35 aspect-video flex flex-col items-center justify-center text-[10px] text-sky-200 font-bold p-2 text-center"
                                      >
                                        <Video className="w-4 h-4 mb-1 animate-pulse text-sky-400" />
                                        Connecting {p.name}&apos;s camera...
                                      </div>
                                    );
                                  }
                                  return (
                                    <SpectatorVideoTile
                                      key={`vid-${p.playerId}`}
                                      stream={vidStream}
                                      name={p.name}
                                    />
                                  );
                                })}
                              </div>
                            )}
                            {(spectateRoom.players || []).map((p: any) => {
                              const colorMeta = COLOR_META[p.color as PlayerColor] || COLOR_META.blue;
                              const isTurn = spectateRoom.status === 'playing' && spectateRoom.turnColor === p.color;
                              const rankIdx = (spectateRoom.rankings || []).indexOf(p.color);
                              return (
                                <div
                                  key={p.playerId}
                                  className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                                    isTurn
                                      ? 'bg-amber-500/10 border-amber-300/60'
                                      : 'bg-white/5 border-white/10'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className="w-3 h-3 rounded-full shrink-0 border border-white/40"
                                      style={{ backgroundColor: colorMeta.hex }}
                                    />
                                    <span className="w-7 h-7 rounded-full overflow-hidden inline-flex items-center justify-center shrink-0 bg-blue-950">
                                      <AvatarDisplay avatar={p.avatar || '👑'} alt={p.name} emojiClassName="text-sm" />
                                    </span>
                                    <div className="min-w-0">
                                      <div className="font-extrabold text-white truncate">
                                        {p.name} {p.isBot ? '🤖' : ''} {p.isHost ? '👑' : ''}
                                      </div>
                                      <div className="text-[10px] text-slate-400">
                                        {p.playerId} • 🪙 {(p.coins ?? 0).toLocaleString()}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0 text-[11px]">
                                    {rankIdx !== -1 && (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-extrabold text-[10px]">
                                        #{rankIdx + 1}
                                      </span>
                                    )}
                                    <span className={p.connected ? 'text-emerald-400' : 'text-red-400'}>
                                      {p.connected ? '●' : '○'}
                                    </span>
                                    {p.isMicOn && <span title="Mic Active">{p.isSpeaking ? '🔊' : '🎙️'}</span>}
                                    {p.isCameraOn && <span title="Camera ON">📹</span>}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          <div className="rounded-2xl bg-[#06070f] border border-purple-500/25 p-3">
                            <div className="text-xs font-extrabold text-sky-300 uppercase mb-2">
                              Live Match Chat
                            </div>
                            <div className="space-y-1.5 max-h-52 overflow-y-auto text-[11px]">
                              {(spectateRoom.chatHistory || []).length === 0 ? (
                                <div className="text-slate-500 py-4 text-center">No chat messages yet.</div>
                              ) : (
                                (spectateRoom.chatHistory || []).map((msg: any) => (
                                  <div key={msg.id} className="bg-white/5 px-2.5 py-1.5 rounded-lg">
                                    {msg.system ? (
                                      <span className="text-slate-400 italic">{msg.text}</span>
                                    ) : (
                                      <>
                                        <span className="font-bold text-amber-300">{msg.senderName}: </span>
                                        <span className="text-slate-200">{msg.text}</span>
                                      </>
                                    )}
                                  </div>
                                ))
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* SUPER ADMIN COMPLETED MATCH SNAPSHOT MODAL */}
              {(isOwner || isNormalAdmin) && completedDetailMatch && (
                <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
                  <div className="w-full max-w-3xl rounded-3xl bg-[#0c0e1a] border border-amber-400/45 p-4 sm:p-5 space-y-4 my-auto">
                    <div className="flex items-center justify-between pb-3 border-b border-white/10">
                      <div>
                        <h4 className="font-display text-lg font-extrabold text-amber-300">
                          Completed Match • Room {completedDetailMatch.roomCode}
                        </h4>
                        <div className="text-xs text-slate-400">
                          {completedDetailMatch.mode?.toUpperCase()}
                          {completedDetailMatch.roomType === 'video' ? ' • VIDEO CALL 📹' : ''}
                          {' • Finished '}
                          {new Date(completedDetailMatch.finishedAt).toLocaleString()}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCompletedDetailMatch(null)}
                        className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-extrabold flex items-center gap-1"
                      >
                        <X className="w-4 h-4" /> Close
                      </button>
                    </div>

                    <div className="grid md:grid-cols-[minmax(0,1fr)_270px] gap-4 items-start">
                      <div className="flex justify-center bg-[#06070f] rounded-2xl border border-purple-500/25 p-3">
                        {completedDetailMatch.gameType === 'snakes' ? (
                          <SnakesBoard
                            activeColors={(completedDetailMatch.activeColors || ['red', 'green', 'yellow', 'blue']) as PlayerColor[]}
                            tokens={completedDetailMatch.finalTokens || { red: [0], green: [0], yellow: [0], blue: [0] }}
                            turnColor={(completedDetailMatch.rankings?.[0] || 'blue') as PlayerColor}
                            movableTokenIds={[]}
                            canSelectToken={false}
                            onSelectToken={() => {}}
                            stepAnim={null}
                            themeId={completedDetailMatch.themeId || 'snakes_classic'}
                          />
                        ) : (
                          <LudoBoard
                            activeColors={(completedDetailMatch.activeColors || ['red', 'green', 'yellow', 'blue']) as PlayerColor[]}
                            tokens={completedDetailMatch.finalTokens || { red: [-1, -1, -1, -1], green: [-1, -1, -1, -1], yellow: [-1, -1, -1, -1], blue: [-1, -1, -1, -1] }}
                            turnColor={(completedDetailMatch.rankings?.[0] || 'blue') as PlayerColor}
                            movableTokenIds={[]}
                            canSelectToken={false}
                            onSelectToken={() => {}}
                            stepAnim={null}
                            themeId={completedDetailMatch.themeId || 'classic'}
                            rotationDeg={0}
                          />
                        )}
                      </div>

                      <div className="space-y-3">
                        <div className="rounded-2xl bg-[#06070f] border border-purple-500/25 p-3 space-y-2">
                          <div className="text-xs font-extrabold text-amber-300 uppercase">Final Podium</div>
                          {(completedDetailMatch.players || []).map((p: any, idx: number) => (
                            <div
                              key={`fin-${idx}`}
                              className="flex items-center justify-between text-xs bg-white/5 px-2.5 py-2 rounded-xl"
                            >
                              <span className="font-bold text-white">
                                {p.rank ? `#${p.rank}` : '—'} {p.name}
                              </span>
                              <span className="text-amber-300 font-bold">
                                {p.coinGain ? `+${p.coinGain} 🪙` : p.color}
                              </span>
                            </div>
                          ))}
                        </div>

                        <div className="rounded-2xl bg-[#06070f] border border-purple-500/25 p-3">
                          <div className="text-xs font-extrabold text-sky-300 uppercase mb-1.5">
                            Match Chat Log
                          </div>
                          <div className="space-y-1 max-h-40 overflow-y-auto text-[11px]">
                            {(completedDetailMatch.chatHistory || []).length === 0 ? (
                              <div className="text-slate-500 py-2 text-center">No chat messages</div>
                            ) : (
                              (completedDetailMatch.chatHistory || []).map((msg: any) => (
                                <div key={msg.id} className="bg-white/5 px-2 py-1 rounded">
                                  {msg.system ? (
                                    <span className="text-slate-400 italic">{msg.text}</span>
                                  ) : (
                                    <>
                                      <span className="font-bold text-amber-300">{msg.senderName}: </span>
                                      <span className="text-slate-200">{msg.text}</span>
                                    </>
                                  )}
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ---------------- TOURNAMENTS CONTROL CENTER ---------------- */}
          {activeTab === 'tournaments' && (isOwner || isNormalAdmin) && (
            <div className="space-y-5">
              {/* Create Tournament Card */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await apiFetch('/api/admin/tournaments', {
                    method: 'POST',
                    body: JSON.stringify({
                      name: tForm.name,
                      format: tForm.format,
                      gameType: tForm.gameType,
                      maxPlayers: Number(tForm.maxPlayers),
                      entryFee: tForm.entryType === 'free' ? 0 : Number(tForm.entryFee),
                      winRule: tForm.winRule,
                      inviteCode: tForm.inviteCode.trim() || null,
                      firstCoins: Number(tForm.firstCoins),
                      secondCoins: Number(tForm.secondCoins),
                      thirdCoins: Number(tForm.thirdCoins),
                      firstBadge: tForm.firstBadge || 'Royal Champion',
                      goldenDice: Boolean(tForm.goldenDice),
                    }),
                  });
                  if (res.ok) {
                    showNotice(`Created tournament: ${res.tournament?.name}`);
                    setTForm((prev) => ({ ...prev, name: '', inviteCode: '' }));
                    loadTabData();
                  } else {
                    showNotice(res.error || 'Failed to create tournament');
                  }
                }}
                className="rounded-2xl bg-[#0c0e1a] border border-purple-500/35 p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-lg font-extrabold text-amber-300 flex items-center gap-2">
                    <Crown className="w-5 h-5" /> Create Tournament
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    Prizes &amp; win rules lock once registration starts
                  </span>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                  <input
                    required
                    value={tForm.name}
                    onChange={(e) => setTForm({ ...tForm, name: e.target.value })}
                    placeholder="Tournament Name (e.g. Sunday Royal Cup)"
                    className="sm:col-span-2 px-3 py-2 rounded-xl bg-slate-950 border border-purple-500/35 text-white font-bold"
                  />
                  <select
                    value={tForm.format}
                    onChange={(e) => setTForm({ ...tForm, format: e.target.value })}
                    className="px-3 py-2 rounded-xl bg-slate-950 border border-purple-500/35 text-white font-bold"
                  >
                    <option value="daily">Daily Tournament</option>
                    <option value="knockout">Knockout Cup</option>
                    <option value="weekly">Weekly Championship</option>
                    <option value="friends">Friends Private Cup</option>
                  </select>
                  <select
                    value={tForm.gameType}
                    onChange={(e) => setTForm({ ...tForm, gameType: e.target.value })}
                    className="px-3 py-2 rounded-xl bg-slate-950 border border-purple-500/35 text-white font-bold"
                  >
                    <option value="ludo">Classic Ludo</option>
                    <option value="snakes">Snakes &amp; Ladders</option>
                  </select>
                  <select
                    value={tForm.maxPlayers}
                    onChange={(e) => setTForm({ ...tForm, maxPlayers: Number(e.target.value) })}
                    className="px-3 py-2 rounded-xl bg-slate-950 border border-purple-500/35 text-white font-bold"
                  >
                    {[8, 16, 32, 64].map((sz) => (
                      <option key={sz} value={sz}>{sz} Players</option>
                    ))}
                  </select>
                  <select
                    value={tForm.entryType}
                    onChange={(e) => setTForm({ ...tForm, entryType: e.target.value })}
                    className="px-3 py-2 rounded-xl bg-slate-950 border border-purple-500/35 text-white font-bold"
                  >
                    <option value="free">Free Entry</option>
                    <option value="coins">Coins Entry Fee</option>
                  </select>
                  {tForm.entryType === 'coins' && (
                    <input
                      type="number"
                      min={100}
                      value={tForm.entryFee}
                      onChange={(e) => setTForm({ ...tForm, entryFee: Number(e.target.value) })}
                      placeholder="Entry Coins"
                      className="px-3 py-2 rounded-xl bg-slate-950 border border-purple-500/35 text-white font-bold"
                    />
                  )}
                  <select
                    value={tForm.winRule}
                    onChange={(e) => setTForm({ ...tForm, winRule: e.target.value })}
                    className="px-3 py-2 rounded-xl bg-slate-950 border border-purple-500/35 text-white font-bold"
                  >
                    <option value="winner">Match Winner Advances</option>
                    <option value="most_cuts">Highest Cork Cuts Wins</option>
                    <option value="fastest_home">Fastest Home Finish</option>
                    <option value="highest_points">Highest Points</option>
                  </select>
                  {tForm.format === 'friends' && (
                    <input
                      value={tForm.inviteCode}
                      onChange={(e) => setTForm({ ...tForm, inviteCode: e.target.value.toUpperCase() })}
                      placeholder="Invite Code (Optional)"
                      className="px-3 py-2 rounded-xl bg-slate-950 border border-purple-500/35 text-white font-bold uppercase"
                    />
                  )}
                </div>

                <div className="grid sm:grid-cols-4 gap-2.5 text-xs pt-1">
                  <label className="space-y-1">
                    <span className="text-[11px] text-amber-300 font-bold">1st Place Coins</span>
                    <input
                      type="number"
                      value={tForm.firstCoins}
                      onChange={(e) => setTForm({ ...tForm, firstCoins: Number(e.target.value) })}
                      className="w-full px-3 py-1.5 rounded-xl bg-slate-950 border border-amber-400/40 text-white font-bold"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-300 font-bold">2nd Place Coins</span>
                    <input
                      type="number"
                      value={tForm.secondCoins}
                      onChange={(e) => setTForm({ ...tForm, secondCoins: Number(e.target.value) })}
                      className="w-full px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-600 text-white font-bold"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-amber-600 font-bold">3rd Place Coins</span>
                    <input
                      type="number"
                      value={tForm.thirdCoins}
                      onChange={(e) => setTForm({ ...tForm, thirdCoins: Number(e.target.value) })}
                      className="w-full px-3 py-1.5 rounded-xl bg-slate-950 border border-amber-700/60 text-white font-bold"
                    />
                  </label>
                  <div className="flex items-end">
                    <button
                      type="submit"
                      className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs shadow"
                    >
                      Launch Tournament
                    </button>
                  </div>
                </div>
              </form>

              {/* Tournaments List & Controls */}
              <div className="space-y-3">
                {tournaments.length === 0 ? (
                  <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/25 p-8 text-center text-sm text-slate-400">
                    No tournaments created yet. Create a Daily, Knockout, or Snakes Cup above!
                  </div>
                ) : (
                  tournaments.map((t) => (
                    <div key={t.id} className="rounded-2xl bg-[#0c0e1a] border border-purple-500/35 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-display text-base font-extrabold text-amber-300">{t.name}</span>
                            <span className="px-2 py-0.5 rounded-full bg-purple-500/25 text-purple-200 text-[10px] font-bold uppercase">
                              {t.format} • {t.gameType} • {t.maxPlayers}P
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-200 text-[10px] font-extrabold uppercase">
                              {t.status}
                            </span>
                            {t.inviteCode && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-200 text-[10px] font-bold">
                                Code: {t.inviteCode}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Players: {t.participants?.length || 0}/{t.maxPlayers} • Rule: {t.winRule} • Entry:{' '}
                            {t.entryType === 'free' ? 'Free' : `🪙 ${t.entryFee}`}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {(t.status === 'upcoming' || t.status === 'paused') && (
                            <button
                              type="button"
                              onClick={async () => {
                                const r = await apiFetch(`/api/admin/tournaments/${encodeURIComponent(t.id)}/action`, {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    action: t.status === 'paused' ? 'resume' : 'start',
                                    reason: tReasonById[t.id] || 'Started by admin',
                                  }),
                                });
                                if (r.ok) {
                                  showNotice(`${t.name} started!`);
                                  loadTabData();
                                } else {
                                  showNotice(r.error || 'Cannot start');
                                }
                              }}
                              className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs"
                            >
                              {t.status === 'paused' ? 'Resume' : 'Start Now'}
                            </button>
                          )}
                          {t.status === 'live' && (
                            <button
                              type="button"
                              onClick={async () => {
                                const r = await apiFetch(`/api/admin/tournaments/${encodeURIComponent(t.id)}/action`, {
                                  method: 'POST',
                                  body: JSON.stringify({ action: 'pause', reason: tReasonById[t.id] || 'Paused by admin' }),
                                });
                                if (r.ok) {
                                  showNotice(`${t.name} paused`);
                                  loadTabData();
                                }
                              }}
                              className="px-3 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-extrabold text-xs"
                            >
                              Pause
                            </button>
                          )}
                          {t.status === 'completed' && !t.rewardsDistributed && (
                            <button
                              type="button"
                              onClick={async () => {
                                const r = await apiFetch(`/api/admin/tournaments/${encodeURIComponent(t.id)}/action`, {
                                  method: 'POST',
                                  body: JSON.stringify({ action: 'distribute_rewards' }),
                                });
                                if (r.ok) {
                                  showNotice('Rewards distributed!');
                                  loadTabData();
                                }
                              }}
                              className="px-3 py-1.5 rounded-xl bg-yellow-400 text-slate-950 font-extrabold text-xs"
                            >
                              Approve &amp; Distribute Rewards
                            </button>
                          )}
                          {t.status !== 'cancelled' && t.status !== 'completed' && (
                            <button
                              type="button"
                              onClick={async () => {
                                const r = await apiFetch(`/api/admin/tournaments/${encodeURIComponent(t.id)}/action`, {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    action: 'cancel',
                                    reason: tReasonById[t.id] || 'Cancelled by admin',
                                  }),
                                });
                                if (r.ok) {
                                  showNotice(`${t.name} cancelled & refunded`);
                                  loadTabData();
                                }
                              }}
                              className="px-3 py-1.5 rounded-xl bg-rose-600/80 text-white font-bold text-xs"
                            >
                              Cancel
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              const r = await apiFetch(`/api/admin/tournaments/${encodeURIComponent(t.id)}`, {
                                method: 'DELETE',
                              });
                              if (r.ok) {
                                showNotice('Tournament deleted');
                                loadTabData();
                              }
                            }}
                            className="p-1.5 rounded-xl bg-red-500/20 text-red-300 border border-red-400/30"
                            title="Delete tournament record"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Recorded Admin Reason Input */}
                      <input
                        value={tReasonById[t.id] || ''}
                        onChange={(e) => setTReasonById((prev) => ({ ...prev, [t.id]: e.target.value }))}
                        placeholder="Optional recorded audit reason for DQ / Resolve / Cancel..."
                        className="w-full px-3 py-1.5 rounded-xl bg-slate-950 border border-purple-500/25 text-xs text-slate-200"
                      />

                      {/* Live Matches & Result Verification */}
                      {t.matches && t.matches.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-bold uppercase text-sky-300">Bracket Matches</div>
                          <div className="grid sm:grid-cols-2 gap-2">
                            {t.matches.map((m: any) => (
                              <div
                                key={m.id}
                                className="rounded-xl bg-slate-950/90 border border-purple-500/25 p-2.5 text-xs space-y-1.5"
                              >
                                <div className="flex items-center justify-between">
                                  <span className="font-extrabold text-amber-300">{m.roundLabel}</span>
                                  <span className="text-[10px] uppercase font-bold text-slate-400">{m.status}</span>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {m.playerIds.map((pid: string) => {
                                    const pName =
                                      (t.participants || []).find((p: any) => p.playerId === pid)?.name || pid;
                                    return (
                                      <button
                                        key={pid}
                                        type="button"
                                        disabled={m.status === 'completed'}
                                        onClick={async () => {
                                          if (m.status === 'completed') return;
                                          const reason = tReasonById[t.id] || 'Verified by admin';
                                          const r = await apiFetch(
                                            `/api/admin/tournaments/${encodeURIComponent(t.id)}/action`,
                                            {
                                              method: 'POST',
                                              body: JSON.stringify({
                                                action: 'resolve_match',
                                                matchId: m.id,
                                                winnerId: pid,
                                                reason,
                                              }),
                                            }
                                          );
                                          if (r.ok) {
                                            showNotice(`Resolved winner: ${pName}`);
                                            loadTabData();
                                          }
                                        }}
                                        className={`px-2 py-1 rounded-lg border text-[11px] font-bold ${
                                          m.winnerId === pid
                                            ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                                            : 'bg-white/5 border-white/10 text-slate-200 hover:border-amber-300'
                                        }`}
                                        title={m.status === 'completed' ? 'Completed' : 'Click to mark as verified winner'}
                                      >
                                        {pName} {m.winnerId === pid ? '👑' : ''}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ---------------- REPORTS ---------------- */}
          {activeTab === 'reports' && (
            <div className="space-y-3">
              {(isOwner || isNormalAdmin) && reports.some((r) => r.status !== 'open') && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await apiFetch('/api/admin/reports/solved/all', { method: 'DELETE' });
                      if (r.ok) {
                        showNotice(`Deleted ${r.removed} solved report${r.removed === 1 ? '' : 's'}`);
                        loadTabData();
                      } else {
                        showNotice(r.error || 'Could not clear solved reports');
                      }
                    }}
                    className="px-3.5 py-2 rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-400/40 text-red-200 text-xs font-extrabold flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete All Solved Reports
                  </button>
                </div>
              )}
              {reports.length === 0 && (
                <div className="text-center text-sm text-slate-500 py-10">No player reports submitted.</div>
              )}
              {reports.map((rep) => (
                <div key={rep.id} className="rounded-2xl bg-[#0c0e1a] border border-purple-500/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-sm text-white">{rep.targetName}</span>
                      <span className="text-xs font-mono text-sky-400">{rep.targetPlayerId}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        rep.status === 'open' ? 'bg-red-500/20 text-red-300' : 'bg-emerald-500/20 text-emerald-300'
                      }`}>
                        {rep.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 mt-1">{rep.reason}</p>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      Room: {rep.roomCode || 'N/A'} • By: {rep.reporterId} • {new Date(rep.createdAt).toLocaleString()}
                      {rep.resolvedBy ? ` • Solved by: ${rep.resolvedBy}` : ''}
                    </div>
                  </div>
                  {rep.status === 'open' ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/reports/${rep.id}/resolve`, {
                            method: 'POST',
                            body: JSON.stringify({ status: 'resolved' }),
                          });
                          loadTabData();
                        }}
                        className="px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-bold"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/reports/${rep.id}/resolve`, {
                            method: 'POST',
                            body: JSON.stringify({ status: 'dismissed' }),
                          });
                          loadTabData();
                        }}
                        className="px-3 py-1.5 rounded-xl bg-white/10 text-slate-300 text-xs font-bold"
                      >
                        Dismiss
                      </button>
                    </div>
                  ) : (
                    (isOwner || isNormalAdmin) && (
                      <button
                        type="button"
                        onClick={async () => {
                          const r = await apiFetch(`/api/admin/reports/${rep.id}`, { method: 'DELETE' });
                          if (r.ok) {
                            showNotice('Deleted solved report');
                            loadTabData();
                          } else {
                            showNotice(r.error || 'Could not delete report');
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-400/40 text-red-200 text-xs font-bold flex items-center gap-1 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete Solved
                      </button>
                    )
                  )}
                </div>
              ))}
            </div>
          )}

          {/* ---------------- TOP 10 LEADERBOARD PANEL (SUPER ADMIN + ADMIN) ---------------- */}
          {activeTab === 'leaderboard' && (isOwner || isNormalAdmin) && (
            <div className="space-y-5">
              <div className="rounded-2xl bg-[#0c0e1a] border border-amber-400/35 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-extrabold text-amber-300 flex items-center gap-2">
                    <Trophy className="w-4 h-4" /> Live Top 10 Players
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {isOwner
                      ? `Showing the current Top 10 out of ${lbData?.totalVisible ?? 0} visible players. Super Admin can hide or restore players anytime.`
                      : `Viewing the live Top 10 out of ${lbData?.totalVisible ?? 0} visible players (Only Super Admin can hide players).`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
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
                      onClick={() => setLbSort(k)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border ${
                        lbSort === k
                          ? 'bg-amber-400 border-yellow-100 text-slate-950'
                          : 'bg-white/5 border-white/10 text-slate-300 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-4 space-y-2.5">
                {!lbData ? (
                  <div className="text-center text-sm text-slate-500 py-8">Loading Top 10 players...</div>
                ) : lbData.top10.length === 0 ? (
                  <div className="text-center text-sm text-slate-500 py-8">No visible players in Top 10 yet.</div>
                ) : (
                  lbData.top10.map((p) => {
                    const medal =
                      p.rank === 1 ? '🥇' : p.rank === 2 ? '🥈' : p.rank === 3 ? '🥉' : `#${p.rank}`;
                    return (
                      <div
                        key={p.playerId}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/5 border border-white/10 px-3.5 py-2.5"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-8 text-center font-display text-base font-extrabold text-amber-300 shrink-0">
                            {medal}
                          </span>
                          <div className="w-10 h-10 rounded-full bg-purple-950 border border-amber-400/60 flex items-center justify-center overflow-hidden shrink-0">
                            <AvatarDisplay avatar={p.avatar} alt={p.name} emojiClassName="text-xl" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-extrabold text-sm text-white truncate">{p.name}</span>
                              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-300">
                                {p.playerId}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap gap-x-3">
                              <span>🏆 Wins: {p.wins}/{p.matchesPlayed} ({p.winRate}%)</span>
                              <span>🪙 Coins: {Number(p.coins || 0).toLocaleString()}</span>
                              <span>🏅 Trophies: {p.trophies || 0}</span>
                            </div>
                          </div>
                        </div>

                        {isOwner && (
                          <button
                            type="button"
                            onClick={async () => {
                              const r = await apiFetch(
                                `/api/admin/players/${p.playerId}/leaderboard-visibility`,
                                {
                                  method: 'POST',
                                  body: JSON.stringify({ hideFromLeaderboard: true }),
                                }
                              );
                              if (r.ok) {
                                showNotice(`Hidden ${p.name} from Top 10 Leaderboard`);
                                loadTabData();
                              }
                            }}
                            className="px-3 py-1.5 rounded-xl bg-slate-600/30 hover:bg-slate-600/50 border border-slate-400/40 text-slate-200 text-xs font-bold flex items-center gap-1.5 shrink-0"
                          >
                            <Eye className="w-3.5 h-3.5" /> Hide from Top 10
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {lbData && lbData.hiddenPlayers.length > 0 && (
                <div className="rounded-2xl bg-[#0c0e1a] border border-red-500/30 p-4 space-y-2.5">
                  <h4 className="font-display text-sm font-extrabold text-red-300">
                    Hidden from Top 10 ({lbData.hiddenPlayers.length})
                  </h4>
                  {lbData.hiddenPlayers.map((p) => (
                    <div
                      key={p.playerId}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/5 border border-white/10 px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-purple-950 border border-slate-500/50 flex items-center justify-center overflow-hidden shrink-0">
                          <AvatarDisplay avatar={p.avatar} alt={p.name} emojiClassName="text-lg" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-white">{p.name}</span>
                            <span className="text-[11px] font-mono text-sky-300">{p.playerId}</span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            Wins: {p.wins} • Coins: {Number(p.coins || 0).toLocaleString()} • Trophies: {p.trophies || 0}
                          </div>
                        </div>
                      </div>
                      {isOwner && (
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await apiFetch(
                              `/api/admin/players/${p.playerId}/leaderboard-visibility`,
                              {
                                method: 'POST',
                                body: JSON.stringify({ hideFromLeaderboard: false }),
                              }
                            );
                            if (r.ok) {
                              showNotice(`Restored ${p.name} to Top 10 Leaderboard`);
                              loadTabData();
                            }
                          }}
                          className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 text-xs font-bold flex items-center gap-1.5"
                        >
                          <Eye className="w-3.5 h-3.5" /> Restore to Top 10
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ---------------- VIDEO & VOICE (OWNER ONLY) ---------------- */}
          {activeTab === 'video' && isOwner && config && (
            <div className="grid md:grid-cols-2 gap-5">
              <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-5 space-y-4">
                <h3 className="font-display text-base font-extrabold text-sky-300 flex items-center gap-2">
                  <KeyRound className="w-4 h-4" /> Video Call Room Passkey
                </h3>
                <p className="text-xs text-slate-400">
                  Update the secret passkey required to create or join Video Call Rooms (stored on server only).
                </p>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={newPasskey}
                    onChange={(e) => setNewPasskey(e.target.value)}
                    placeholder="New passkey (min 4 chars)"
                    className="flex-1 px-3.5 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-sm text-white"
                  />
                  <button
                    type="button"
                    disabled={newPasskey.trim().length < 4}
                    onClick={async () => {
                      const r = await apiFetch('/api/admin/video-voice', {
                        method: 'POST',
                        body: JSON.stringify({ newPasskey: newPasskey.trim() }),
                      });
                      if (r.ok) {
                        setNewPasskey('');
                        showNotice('Updated video passkey on server');
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-sky-500 disabled:opacity-40 text-slate-950 font-extrabold text-xs"
                  >
                    Save Passkey
                  </button>
                </div>

                {/* Super Admin Passkey Requirement & Free-to-Play vs Pay-to-Play Control */}
                <div className="pt-3 border-t border-white/10 space-y-3">
                  <button
                    type="button"
                    onClick={async () => {
                      const nextReq = config.videoPasskeyRequired === false;
                      const r = await apiFetch('/api/admin/video-voice', {
                        method: 'POST',
                        body: JSON.stringify({ videoPasskeyRequired: nextReq }),
                      });
                      if (r.ok) {
                        setConfig(r.config);
                        showNotice(
                          nextReq
                            ? 'Video Calls now REQUIRE Passkey 🔒'
                            : 'Video Calls are now DIRECT START (No Passkey Needed) 🔓'
                        );
                      }
                    }}
                    className="w-full p-3 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-between text-xs font-bold"
                  >
                    <span>Require Passkey for Video Call Rooms</span>
                    <span className={config.videoPasskeyRequired !== false ? 'text-amber-300' : 'text-emerald-400'}>
                      {config.videoPasskeyRequired !== false ? '🔒 REQUIRED' : '🔓 OFF (Direct Start)'}
                    </span>
                  </button>

                  <div className="space-y-2 p-3 rounded-xl bg-white/5">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span>Video Call Entry Mode</span>
                      <span className={Number(config.videoEntryCoins || 0) > 0 ? 'text-amber-300' : 'text-emerald-400'}>
                        {Number(config.videoEntryCoins || 0) > 0
                          ? `🪙 Pay ${Number(config.videoEntryCoins).toLocaleString()} Coins`
                          : '🆓 Free to Play'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          setVideoEntryCoinsInput(0);
                          const r = await apiFetch('/api/admin/video-voice', {
                            method: 'POST',
                            body: JSON.stringify({ videoEntryCoins: 0 }),
                          });
                          if (r.ok) {
                            setConfig(r.config);
                            showNotice('Video Calls set to FREE to Play!');
                          }
                        }}
                        className={`py-2 rounded-xl text-xs font-extrabold border ${
                          Number(config.videoEntryCoins || 0) === 0
                            ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                            : 'bg-white/5 border-white/10 text-slate-300'
                        }`}
                      >
                        🆓 Free to Play
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const amt = Math.max(100, videoEntryCoinsInput || 500);
                          setVideoEntryCoinsInput(amt);
                          const r = await apiFetch('/api/admin/video-voice', {
                            method: 'POST',
                            body: JSON.stringify({ videoEntryCoins: amt }),
                          });
                          if (r.ok) {
                            setConfig(r.config);
                            showNotice(`Video Calls set to Pay ${amt.toLocaleString()} Coins!`);
                          }
                        }}
                        className={`py-2 rounded-xl text-xs font-extrabold border ${
                          Number(config.videoEntryCoins || 0) > 0
                            ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                            : 'bg-white/5 border-white/10 text-slate-300'
                        }`}
                      >
                        🪙 Pay to Play
                      </button>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min={0}
                        max={100000}
                        step={50}
                        value={videoEntryCoinsInput}
                        onChange={(e) => setVideoEntryCoinsInput(Math.max(0, Math.min(100000, Number(e.target.value) || 0)))}
                        placeholder="Entry Coins (0 = Free)"
                        className="flex-1 px-3 py-1.5 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs font-bold text-amber-300"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const r = await apiFetch('/api/admin/video-voice', {
                            method: 'POST',
                            body: JSON.stringify({ videoEntryCoins: videoEntryCoinsInput }),
                          });
                          if (r.ok) {
                            setConfig(r.config);
                            showNotice(
                              videoEntryCoinsInput > 0
                                ? `Video entry set to ${videoEntryCoinsInput.toLocaleString()} coins`
                                : 'Video Calls set to Free to Play'
                            );
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-extrabold"
                      >
                        Apply Fee
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-5 space-y-3">
                <h3 className="font-display text-base font-extrabold text-purple-300 flex items-center gap-2">
                  <Mic className="w-4 h-4" /> Call & Media Controls
                </h3>
                <button
                  type="button"
                  onClick={async () => {
                    const r = await apiFetch('/api/admin/video-voice', {
                      method: 'POST',
                      body: JSON.stringify({ videoEnabled: !config.videoEnabled }),
                    });
                    if (r.ok) {
                      setConfig(r.config);
                      showNotice(`Video calls ${r.config.videoEnabled ? 'enabled' : 'disabled'}`);
                    }
                  }}
                  className="w-full p-3 rounded-xl bg-white/5 flex items-center justify-between text-xs font-bold"
                >
                  <span>Enable Video Calling</span>
                  <span className={config.videoEnabled ? 'text-emerald-400' : 'text-red-400'}>
                    {config.videoEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    const r = await apiFetch('/api/admin/video-voice', {
                      method: 'POST',
                      body: JSON.stringify({ voiceEnabled: !config.voiceEnabled }),
                    });
                    if (r.ok) {
                      setConfig(r.config);
                      showNotice(`Voice chat ${r.config.voiceEnabled ? 'enabled' : 'disabled'}`);
                    }
                  }}
                  className="w-full p-3 rounded-xl bg-white/5 flex items-center justify-between text-xs font-bold"
                >
                  <span>Enable Voice Chat</span>
                  <span className={config.voiceEnabled ? 'text-emerald-400' : 'text-red-400'}>
                    {config.voiceEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>

                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1.5">
                    Who Can Start Calls
                  </label>
                  <select
                    value={config.callPermission}
                    onChange={async (e) => {
                      const r = await apiFetch('/api/admin/video-voice', {
                        method: 'POST',
                        body: JSON.stringify({ callPermission: e.target.value }),
                      });
                      if (r.ok) {
                        setConfig(r.config);
                        showNotice('Updated call permissions');
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs font-bold text-white"
                  >
                    <option value="everyone">Everyone in Room</option>
                    <option value="hosts_only">Room Hosts Only</option>
                    <option value="disabled">Calls Disabled</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* ---------------- ECONOMY (OWNER + ADMIN) ---------------- */}
          {activeTab === 'economy' && canManageEconomy && (
            <div className="space-y-5">
              <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-5 space-y-4">
                <h3 className="font-display text-base font-extrabold text-amber-300">
                  Daily Rewards (7 Days) & Lucky Spin Prizes (6 Slices)
                </h3>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      7-Day Daily Rewards (comma-separated coins)
                    </label>
                    <input
                      type="text"
                      value={dailyInput}
                      onChange={(e) => setDailyInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      6-Slice Spin Wheel Prizes (comma-separated coins)
                    </label>
                    <input
                      type="text"
                      value={spinInput}
                      onChange={(e) => setSpinInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs font-mono text-white"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const dailyRewards = dailyInput.split(',').map((s) => Number(s.trim()));
                    const spinPrizes = spinInput.split(',').map((s) => Number(s.trim()));
                    const r = await apiFetch('/api/admin/economy/rewards', {
                      method: 'POST',
                      body: JSON.stringify({ dailyRewards, spinPrizes }),
                    });
                    if (r.ok) showNotice('Updated reward tables');
                  }}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-sky-500 text-white font-extrabold text-xs"
                >
                  Save Reward Schedule
                </button>
              </div>

              {/* Admin Coin Budgets (Super Admin sets budget per Normal Admin; Normal Admin sees remaining) */}
              <div className="rounded-2xl bg-[#0c0e1a] border border-emerald-400/35 p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-base font-extrabold text-emerald-300 flex items-center gap-2">
                    <Coins className="w-4 h-4 text-amber-300" />
                    {isOwner ? 'Normal Admin Coin Budgets (Super Admin Control)' : 'Your Coin Transfer Budget'}
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    Controls how many +coins a Normal Admin can send to players
                  </span>
                </div>

                {adminBudgets.length === 0 ? (
                  <div className="text-xs text-slate-500">
                    No Normal Admin accounts yet. Create one in Security &amp; Logs to assign a coin budget.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {adminBudgets.map((b) => (
                      <div
                        key={b.id}
                        className="flex flex-wrap items-center justify-between gap-3 bg-white/5 border border-white/10 px-3.5 py-2.5 rounded-xl text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-extrabold text-white">{b.username}</span>
                          {!b.active && <span className="text-[10px] font-bold text-red-400">DISABLED</span>}
                          <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 font-bold">
                            Spent: {Number(b.coinSpent || 0).toLocaleString()} 🪙
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 font-bold">
                            Budget: {Number(b.coinBudget || 0).toLocaleString()} 🪙
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-extrabold">
                            Remaining: {Number(b.remaining || 0).toLocaleString()} 🪙
                          </span>
                        </div>

                        {isOwner && (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="number"
                              min={0}
                              max={100000000}
                              step={500}
                              value={budgetDraftByAdmin[b.id] ?? String(b.coinBudget ?? 0)}
                              onChange={(e) =>
                                setBudgetDraftByAdmin((prev) => ({ ...prev, [b.id]: e.target.value }))
                              }
                              className="w-28 px-2.5 py-1.5 rounded-lg bg-[#06070f] border border-purple-500/35 text-xs font-bold text-amber-300"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                const val = Math.trunc(Number(budgetDraftByAdmin[b.id] ?? b.coinBudget));
                                const r = await apiFetch(`/api/admin/economy/admin-budget/${b.id}`, {
                                  method: 'POST',
                                  body: JSON.stringify({ coinBudget: val }),
                                });
                                if (r.ok) {
                                  showNotice(`Set ${b.username}'s budget to ${val.toLocaleString()} coins`);
                                  loadTabData();
                                } else {
                                  showNotice(r.error || 'Could not update budget');
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-extrabold text-[11px]"
                            >
                              Set Budget
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const r = await apiFetch(`/api/admin/economy/admin-budget/${b.id}`, {
                                  method: 'POST',
                                  body: JSON.stringify({ resetSpent: true }),
                                });
                                if (r.ok) {
                                  showNotice(`Reset spent counter for ${b.username}`);
                                  loadTabData();
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-300 font-bold text-[11px]"
                            >
                              Reset Spent
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-base font-extrabold text-sky-300">
                    Admin Coin Spend &amp; Transfer History
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex rounded-xl overflow-hidden border border-purple-500/30 bg-[#06070f]">
                      <button
                        type="button"
                        onClick={() => setTxViewFilter('all')}
                        className={`px-3 py-1.5 text-[11px] font-bold ${
                          txViewFilter === 'all' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        All Coins
                      </button>
                      <button
                        type="button"
                        onClick={() => setTxViewFilter('admin_only')}
                        className={`px-3 py-1.5 text-[11px] font-bold ${
                          txViewFilter === 'admin_only' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Admin Transfers Only
                      </button>
                    </div>
                    <select
                      value={txAdminFilter}
                      onChange={(e) => setTxAdminFilter(e.target.value)}
                      className="px-2.5 py-1.5 rounded-xl bg-[#06070f] border border-purple-500/30 text-[11px] font-bold text-white"
                    >
                      <option value="all">All Actors</option>
                      {Array.from(
                        new Set(
                          transactions
                            .filter((t) => t.actor && t.actor !== 'system')
                            .map((t) => String(t.actor))
                        )
                      ).map((actorName) => (
                        <option key={actorName} value={actorName}>
                          Admin: {actorName}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5 max-h-80 overflow-y-auto">
                  {(() => {
                    const filteredTx = transactions.filter((tx) => {
                      if (txViewFilter === 'admin_only' && (!tx.actor || tx.actor === 'system')) return false;
                      if (txAdminFilter !== 'all' && tx.actor !== txAdminFilter) return false;
                      return true;
                    });
                    if (filteredTx.length === 0) {
                      return <div className="text-xs text-slate-500">No matching coin transactions logged yet.</div>;
                    }
                    return filteredTx.map((tx) => (
                      <div
                        key={tx.id}
                        className="flex flex-wrap items-center justify-between gap-2 text-xs bg-white/5 px-3 py-2 rounded-lg"
                      >
                        <div>
                          <span className="font-bold text-amber-300">
                            {tx.actor === 'system' ? 'System' : `Admin: ${tx.actor}`}
                          </span>
                          {tx.actorRole && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-200 text-[9px] uppercase font-bold">
                              {tx.actorRole === 'super_admin' ? 'Owner' : tx.actorRole}
                            </span>
                          )}
                          <span className="text-slate-400 mx-1.5">→</span>
                          <span className="font-bold text-white">
                            {tx.playerName ? `${tx.playerName} (${tx.playerId})` : tx.playerId}
                          </span>
                          <span className="text-slate-300 ml-2">• {tx.reason}</span>
                          <span className="text-slate-500 ml-2 text-[10px]">
                            {tx.createdAt ? new Date(tx.createdAt).toLocaleString() : ''}
                          </span>
                        </div>
                        <span className={`font-extrabold ${tx.amount >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                          {tx.amount >= 0 ? `+${Number(tx.amount).toLocaleString()}` : Number(tx.amount).toLocaleString()} 🪙
                        </span>
                      </div>
                    ));
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* ---------------- GAME SETTINGS (ANNOUNCEMENT & FEATURES FOR ADMIN + ALL SETTINGS FOR OWNER) ---------------- */}
          {activeTab === 'settings' && (isOwner || canManageAnnouncement || canManageFeatures) && config && (
            <div className={isOwner || canManageFeatures ? 'grid md:grid-cols-2 gap-5' : 'max-w-xl'}>
              <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-5 space-y-4">
                <h3 className="font-display text-base font-extrabold text-sky-300">
                  {isOwner ? 'Timer, Announcement & Maintenance' : 'Live Server Announcement Banner'}
                </h3>
                {isOwner && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      Turn Timer (seconds: 5–60)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={60}
                      value={timerSec}
                      onChange={(e) => setTimerSec(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-sm font-bold text-white"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    Live Announcement Banner (shown in Lobby)
                  </label>
                  <input
                    type="text"
                    maxLength={220}
                    value={announcement}
                    onChange={(e) => setAnnouncement(e.target.value)}
                    placeholder="e.g. Weekend Double Coins Live!"
                    className="w-full px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                  />
                </div>
                {isOwner && (
                  <div className="flex items-center justify-between p-3 rounded-xl bg-red-500/10 border border-red-500/30">
                    <span className="text-xs font-bold text-red-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4" /> Maintenance Mode
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await apiFetch('/api/admin/settings', {
                          method: 'POST',
                          body: JSON.stringify({ maintenanceMode: !config.maintenanceMode }),
                        });
                        if (r.ok) {
                          setConfig(r.config);
                          showNotice(`Maintenance Mode ${r.config.maintenanceMode ? 'ENABLED' : 'DISABLED'}`);
                        }
                      }}
                      className={`px-3 py-1 rounded-lg text-xs font-extrabold ${
                        config.maintenanceMode ? 'bg-red-500 text-white' : 'bg-white/10 text-slate-300'
                      }`}
                    >
                      {config.maintenanceMode ? 'ON' : 'OFF'}
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={async () => {
                    const r = await apiFetch('/api/admin/settings', {
                      method: 'POST',
                      body: JSON.stringify(isOwner ? { turnDurationSec: timerSec, announcement } : { announcement }),
                    });
                    if (r.ok) {
                      setConfig(r.config);
                      showNotice(isOwner ? 'Saved game settings' : 'Updated live announcement banner');
                    } else {
                      showNotice(r.error || 'Failed to save settings');
                    }
                  }}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-sky-500 font-extrabold text-xs text-white"
                >
                  {isOwner ? 'Save Timer & Announcement' : 'Publish Live Announcement'}
                </button>
              </div>

              {(isOwner || canManageFeatures) && (
                <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-5 space-y-2.5">
                  <h3 className="font-display text-base font-extrabold text-purple-300 mb-2">
                    {isOwner ? 'Feature & Rule Toggles' : 'Feature Toggles (Admin Control)'}
                  </h3>
                  {[
                    { key: 'onlineMode', label: 'Play Online Mode', group: 'features' },
                    { key: 'friendsMode', label: 'Play With Friends Mode', group: 'features' },
                    { key: 'snakesMode', label: 'Snakes & Ladders Mode', group: 'features' },
                    { key: 'tournamentsMode', label: 'Royal Tournaments', group: 'features' },
                    { key: 'musicStore', label: 'Music & Royal Music Store', group: 'features' },
                    { key: 'videoRooms', label: 'Video Call Rooms', group: 'features' },
                    { key: 'voiceChat', label: 'Voice Chat', group: 'features' },
                    { key: 'gifts', label: 'Popping Emoji Gifts', group: 'features' },
                    { key: 'chat', label: 'Friends Chat', group: 'features' },
                    ...(isOwner
                      ? [
                          { key: 'tripleSixForfeit', label: 'Triple-6 Forfeits Turn', group: 'rules' },
                          { key: 'autoMoveSingle', label: 'Auto-Step Single Legal Cork', group: 'rules' },
                        ]
                      : []),
                  ].map((item) => {
                    const val = config[item.group]?.[item.key] !== false;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={async () => {
                          const r = await apiFetch('/api/admin/settings', {
                            method: 'POST',
                            body: JSON.stringify({ [item.group]: { [item.key]: !val } }),
                          });
                          if (r.ok) {
                            setConfig(r.config);
                            showNotice(`${item.label} ${!val ? 'ENABLED' : 'DISABLED'}`);
                          } else {
                            showNotice(r.error || 'Could not toggle feature');
                          }
                        }}
                        className="w-full p-2.5 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-between text-xs font-bold"
                      >
                        <span>{item.label}</span>
                        <span className={val ? 'text-emerald-400' : 'text-red-400'}>
                          {val ? 'ENABLED' : 'DISABLED'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ---------------- SECURITY & LOGS (OWNER ONLY) ---------------- */}
          {activeTab === 'security' && isOwner && securityData && (
            <div className="space-y-6">
              <div className="grid md:grid-cols-2 gap-5">
                {/* Change Owner Credentials */}
                <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-5 space-y-3">
                  <h3 className="font-display text-base font-extrabold text-sky-300 flex items-center gap-2">
                    <Lock className="w-4 h-4" /> Change Owner Credentials
                  </h3>
                  <input
                    type="password"
                    value={credCurrentPw}
                    onChange={(e) => setCredCurrentPw(e.target.value)}
                    placeholder="Current Password"
                    className="w-full px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={credNewUser}
                    onChange={(e) => setCredNewUser(e.target.value)}
                    placeholder="New Username (optional)"
                    className="w-full px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                  />
                  <input
                    type="password"
                    value={credNewPw}
                    onChange={(e) => setCredNewPw(e.target.value)}
                    placeholder="New Password (min 6 chars)"
                    className="w-full px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await apiFetch('/api/admin/security/credentials', {
                          method: 'POST',
                          body: JSON.stringify({
                            currentPassword: credCurrentPw,
                            newUsername: credNewUser || undefined,
                            newPassword: credNewPw || undefined,
                          }),
                        });
                        if (r.ok) {
                          setCredCurrentPw('');
                          setCredNewPw('');
                          showNotice('Owner credentials updated');
                          loadTabData();
                        } else {
                          showNotice(r.error || 'Failed to update credentials');
                        }
                      }}
                      className="flex-1 py-2 rounded-xl bg-sky-500 text-slate-950 font-extrabold text-xs"
                    >
                      Update Credentials
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await apiFetch('/api/admin/security/force-logout', {
                          method: 'POST',
                          body: JSON.stringify({ keepCurrent: true }),
                        });
                        if (r.ok) {
                          showNotice('Forced logout on all other admin/mod sessions');
                          loadTabData();
                        }
                      }}
                      className="px-3 py-2 rounded-xl bg-red-500/20 border border-red-400/40 text-red-300 font-bold text-xs"
                    >
                      Force Logout Others
                    </button>
                  </div>
                </div>

                {/* Create Normal Admin or Moderator (Super Admin Only) */}
                <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-5 space-y-3">
                  <h3 className="font-display text-base font-extrabold text-purple-300 flex items-center gap-2">
                    <UserPlus className="w-4 h-4" /> Add Staff Account (Normal Admin / Moderator)
                  </h3>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setStaffRole('admin')}
                      className={`flex-1 py-1.5 rounded-xl text-xs font-extrabold border ${
                        staffRole === 'admin'
                          ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                          : 'bg-white/5 border-white/10 text-slate-400'
                      }`}
                    >
                      Normal Admin
                    </button>
                    <button
                      type="button"
                      onClick={() => setStaffRole('moderator')}
                      className={`flex-1 py-1.5 rounded-xl text-xs font-extrabold border ${
                        staffRole === 'moderator'
                          ? 'bg-purple-500/25 border-purple-400 text-purple-200'
                          : 'bg-white/5 border-white/10 text-slate-400'
                      }`}
                    >
                      Moderator
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={modUsername}
                      onChange={(e) => setModUsername(e.target.value)}
                      placeholder={staffRole === 'admin' ? 'Admin Username' : 'Mod Username'}
                      className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                    />
                    <input
                      type="password"
                      value={modPassword}
                      onChange={(e) => setModPassword(e.target.value)}
                      placeholder="Password (6+ chars)"
                      className="px-3 py-2 rounded-xl bg-[#06070f] border border-purple-500/30 text-xs text-white"
                    />
                  </div>
                  {staffRole === 'admin' ? (
                    <div className="space-y-2">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-400 mb-1">
                          Coin Transfer Budget for this Admin (coins)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100000000}
                          step={500}
                          value={newAdminBudget}
                          onChange={(e) => setNewAdminBudget(Number(e.target.value))}
                          className="w-full px-3 py-2 rounded-xl bg-[#06070f] border border-emerald-400/35 text-xs font-bold text-amber-300"
                        />
                      </div>
                      <div className="rounded-xl bg-sky-950/35 border border-sky-500/30 p-2.5 text-[11px] text-sky-200 leading-relaxed">
                        <strong>Normal Admin fixed permissions:</strong> Rename player • Transfer coins (within budget set above) &amp; Remove -500 coins • Suspend 1 hr • Reset Daily Login &amp; 12h Spin progress • View &amp; Resolve feedback • Upload Home &amp; In-Game music • Upload Avatars (Basic/Rare/Epic/Legendary — only Super Admin sets Avatar/Theme prices) • Game Economy &amp; Transactions • Live Announcements &amp; Feature Toggles (toggleable per Admin below). Timer, Maintenance, Bans, Rooms, Security &amp; Staff stay locked to Super Admin.
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-300">
                      {(
                        [
                          ['viewRooms', 'View Rooms'],
                          ['manageReports', 'Handle Reports'],
                          ['muteSuspend', 'Mute / Suspend'],
                          ['closeRooms', 'Close Rooms'],
                          ['renamePlayers', 'Force Rename Players'],
                          ['manageMusic', 'Music Library'],
                        ] as const
                      ).map(([k, label]) => (
                        <label key={k} className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={modPerms[k]}
                            onChange={(e) => setModPerms((p) => ({ ...p, [k]: e.target.checked }))}
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await apiFetch('/api/admin/security/moderators', {
                        method: 'POST',
                        body: JSON.stringify({
                          username: modUsername,
                          password: modPassword,
                          role: staffRole,
                          permissions: modPerms,
                          ...(staffRole === 'admin' ? { coinBudget: newAdminBudget } : {}),
                        }),
                      });
                      if (r.ok) {
                        setModUsername('');
                        setModPassword('');
                        showNotice(staffRole === 'admin' ? 'Normal Admin created' : 'Moderator created');
                        loadTabData();
                      } else {
                        showNotice(r.error || 'Error creating staff account');
                      }
                    }}
                    className="w-full py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-extrabold text-xs"
                  >
                    {staffRole === 'admin' ? 'Create Normal Admin' : 'Create Moderator'}
                  </button>
                </div>
              </div>

              {/* Existing Moderators & Admins */}
              <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-5">
                <h3 className="font-display text-base font-extrabold text-white mb-3">
                  Admin & Moderator Accounts
                </h3>
                <div className="space-y-2">
                  {(securityData.admins || []).map((a: any) => (
                    <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 bg-white/5 px-3 py-2 rounded-xl text-xs">
                      <div className="flex items-center gap-2">
                        <UserCheck className="w-4 h-4 text-sky-400" />
                        <span className="font-bold text-white">{a.username}</span>
                        <span className="px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-200 text-[10px] uppercase">
                          {a.role === 'admin' ? 'Normal Admin' : a.role}
                        </span>
                        {a.role === 'admin' && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[10px] font-bold">
                            Budget: {Number(a.coinSpent || 0).toLocaleString()} / {Number(a.coinBudget ?? 0).toLocaleString()} 🪙
                          </span>
                        )}
                        {!a.active && <span className="text-red-400 font-bold">DISABLED</span>}
                      </div>
                      {a.role !== 'super_admin' && (
                        <div className="flex flex-wrap gap-2">
                          {a.role === 'admin' && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  const currentOn = a.permissions?.manageFeatures !== false;
                                  await apiFetch(`/api/admin/security/moderators/${a.id}`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({
                                      permissions: { ...a.permissions, manageFeatures: !currentOn },
                                    }),
                                  });
                                  loadTabData();
                                }}
                                className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                                  a.permissions?.manageFeatures !== false
                                    ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                                    : 'bg-white/5 border-white/15 text-slate-400'
                                }`}
                              >
                                {a.permissions?.manageFeatures !== false ? 'Features: ON' : 'Features: OFF'}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const currentOn = a.permissions?.manageMusic !== false;
                                  await apiFetch(`/api/admin/security/moderators/${a.id}`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({
                                      permissions: { ...a.permissions, manageMusic: !currentOn },
                                    }),
                                  });
                                  loadTabData();
                                }}
                                className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                                  a.permissions?.manageMusic !== false
                                    ? 'bg-purple-500/25 border-purple-400/45 text-purple-200'
                                    : 'bg-white/5 border-white/15 text-slate-400'
                                }`}
                              >
                                {a.permissions?.manageMusic !== false ? 'Music: ON' : 'Music: OFF'}
                              </button>
                            </>
                          )}
                          {a.role === 'moderator' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/api/admin/security/moderators/${a.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({
                                    permissions: { ...a.permissions, renamePlayers: !a.permissions?.renamePlayers },
                                  }),
                                });
                                loadTabData();
                              }}
                              className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                                a.permissions?.renamePlayers
                                  ? 'bg-sky-500/20 border-sky-400/40 text-sky-300'
                                  : 'bg-white/5 border-white/15 text-slate-400'
                              }`}
                            >
                              {a.permissions?.renamePlayers ? 'Rename: ON' : 'Rename: OFF'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              const r = await apiFetch(`/api/admin/security/moderators/${a.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ active: !a.active }),
                              });
                              if (r.ok) {
                                showNotice(a.active ? `Disabled access for ${a.username}` : `Enabled access for ${a.username}`);
                                loadTabData();
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold"
                          >
                            {a.active ? 'Disable Access' : 'Enable Access'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const r = await apiFetch(`/api/admin/security/moderators/${a.id}`, { method: 'DELETE' });
                              if (r.ok) {
                                showNotice(`Deleted access for ${a.username}`);
                                loadTabData();
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-400/30 text-red-300 text-xs font-bold flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" /> Delete Access
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Audit Logs & Login History */}
              <div className="grid md:grid-cols-2 gap-5">
                <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-4">
                  <h4 className="font-display text-sm font-extrabold text-sky-300 mb-2">Admin Activity Logs</h4>
                  <div className="space-y-1.5 max-h-64 overflow-y-auto text-[11px]">
                    {(securityData.auditLogs || []).map((l: any) => (
                      <div key={l.id} className="bg-white/5 px-2.5 py-1.5 rounded-lg">
                        <span className="font-bold text-purple-300">{l.actorUsername}</span>{' '}
                        <span className="text-white font-semibold">{l.action}</span>{' '}
                        <span className="text-sky-300">{l.target}</span>
                        <div className="text-slate-500">
                          {l.details} • {new Date(l.createdAt).toLocaleString()}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-4">
                  <h4 className="font-display text-sm font-extrabold text-purple-300 mb-2">Login History</h4>
                  <div className="space-y-1.5 max-h-64 overflow-y-auto text-[11px]">
                    {(securityData.loginHistory || []).map((h: any) => (
                      <div key={h.id} className="bg-white/5 px-2.5 py-1.5 rounded-lg flex items-center justify-between">
                        <div>
                          <span className="font-bold text-white">{h.username}</span> ({h.role})
                          <div className="text-slate-500">
                            IP: {h.ip} • {new Date(h.createdAt).toLocaleString()}
                          </div>
                        </div>
                        <span className={h.success ? 'text-emerald-400 font-bold' : 'text-red-400 font-bold'}>
                          {h.success ? 'OK' : 'FAIL'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
