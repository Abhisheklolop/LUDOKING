import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Ban,
  Coins,
  Crown,
  DoorClosed,
  Flag,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Mic,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Video,
  VolumeX,
  X,
} from 'lucide-react';
import { getConfiguredBackendUrl, setConfiguredBackendUrl } from '../config/backend';

interface AdminUser {
  id: string;
  username: string;
  role: 'super_admin' | 'moderator';
  permissions: {
    viewRooms?: boolean;
    manageReports?: boolean;
    muteSuspend?: boolean;
    closeRooms?: boolean;
  };
}

type AdminTab =
  | 'dashboard'
  | 'players'
  | 'rooms'
  | 'reports'
  | 'video'
  | 'economy'
  | 'settings'
  | 'security';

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

  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Data state
  const [stats, setStats] = useState<any>(null);
  const [config, setConfig] = useState<any>(null);
  const [players, setPlayers] = useState<any[]>([]);
  const [playerQuery, setPlayerQuery] = useState('');
  const [rooms, setRooms] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [securityData, setSecurityData] = useState<any>(null);

  // Forms state
  const [newPasskey, setNewPasskey] = useState('');
  const [dailyInput, setDailyInput] = useState('250,400,600,850,1200,1600,3000');
  const [spinInput, setSpinInput] = useState('200,500,350,1000,250,750');
  const [timerSec, setTimerSec] = useState(15);
  const [announcement, setAnnouncement] = useState('');
  const [modUsername, setModUsername] = useState('');
  const [modPassword, setModPassword] = useState('');
  const [modPerms, setModPerms] = useState({
    viewRooms: true,
    manageReports: true,
    muteSuspend: true,
    closeRooms: true,
  });
  const [credCurrentPw, setCredCurrentPw] = useState('');
  const [credNewUser, setCredNewUser] = useState('');
  const [credNewPw, setCredNewPw] = useState('');

  const apiBase = backendUrl.trim().replace(/\/+$/, '');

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

  const loadTabData = useCallback(async () => {
    if (!token || !admin) return;
    const isOwner = admin.role === 'super_admin';

    const dash = await apiFetch('/api/admin/dashboard');
    if (dash.ok) {
      setStats(dash.stats);
      setConfig(dash.config);
      setTimerSec(dash.config?.turnDurationSec || 15);
      setAnnouncement(dash.config?.announcement || '');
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
    } else if (activeTab === 'rooms') {
      const res = await apiFetch('/api/admin/rooms');
      if (res.ok) setRooms(res.rooms || []);
    } else if (activeTab === 'reports') {
      const res = await apiFetch('/api/admin/reports');
      if (res.ok) setReports(res.reports || []);
    } else if (activeTab === 'economy' && isOwner) {
      const res = await apiFetch('/api/admin/transactions');
      if (res.ok) setTransactions(res.transactions || []);
    } else if (activeTab === 'security' && isOwner) {
      const res = await apiFetch('/api/admin/security/logs');
      if (res.ok) setSecurityData(res);
    }
  }, [activeTab, admin, apiFetch, playerQuery, token]);

  useEffect(() => {
    loadTabData();
  }, [loadTabData]);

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
      setLoginError('Cannot connect to backend server. Verify the Render Backend URL.');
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
            {window.location.hostname.endsWith('github.io') && (
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Backend API URL (Render)
                </label>
                <input
                  type="url"
                  required
                  value={backendUrl}
                  onChange={(e) => setBackendUrl(e.target.value)}
                  placeholder="https://your-ludo-backend.onrender.com"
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

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ReactNode; ownerOnly?: boolean }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'players', label: 'Players', icon: <Users className="w-4 h-4" /> },
    { id: 'rooms', label: 'Active Rooms', icon: <Activity className="w-4 h-4" /> },
    { id: 'reports', label: 'Reports', icon: <Flag className="w-4 h-4" /> },
    { id: 'video', label: 'Video & Voice', icon: <Video className="w-4 h-4" />, ownerOnly: true },
    { id: 'economy', label: 'Game Economy', icon: <Coins className="w-4 h-4" />, ownerOnly: true },
    { id: 'settings', label: 'Game Settings', icon: <Settings className="w-4 h-4" />, ownerOnly: true },
    { id: 'security', label: 'Security & Logs', icon: <ShieldAlert className="w-4 h-4" />, ownerOnly: true },
  ];

  const visibleNav = navItems.filter((item) => !item.ownerOnly || isOwner);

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
                  {isOwner ? 'Super Admin (Owner)' : 'Moderator'}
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
            <button
              type="button"
              onClick={loadTabData}
              className="px-3 py-1.5 rounded-xl bg-purple-600/25 hover:bg-purple-600/40 border border-purple-400/40 text-xs font-bold text-purple-200 flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>
        </header>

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

          {/* ---------------- PLAYERS ---------------- */}
          {activeTab === 'players' && (
            <div className="space-y-4">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={playerQuery}
                    onChange={(e) => setPlayerQuery(e.target.value)}
                    placeholder="Search players by username or ID..."
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0c0e1a] border border-purple-500/30 text-sm text-white focus:outline-none focus:border-sky-400"
                  />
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
                {players.length === 0 && (
                  <div className="text-center text-sm text-slate-500 py-10">No registered players found yet.</div>
                )}
                {players.map((pl) => {
                  const isSuspended = Boolean(pl.suspendedUntil && pl.suspendedUntil > Date.now());
                  return (
                    <div
                      key={pl.playerId}
                      className="rounded-2xl bg-[#0c0e1a] border border-purple-500/25 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="flex items-start gap-3">
                        <div className="w-11 h-11 rounded-full bg-purple-950 border border-sky-400/50 flex items-center justify-center text-xl shrink-0">
                          {pl.avatar}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-extrabold text-sm text-white">{pl.name}</span>
                            <span className="text-[11px] font-mono text-sky-400">{pl.playerId}</span>
                            {pl.onlineRoom && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                                In Room {pl.onlineRoom}
                              </span>
                            )}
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
                          </div>
                          <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap gap-3">
                            <span>🪙 {pl.coins?.toLocaleString()}</span>
                            <span>Wins: {pl.wins || 0}/{pl.matchesPlayed || 0}</span>
                            <span>Cuts: {pl.captures || 0}</span>
                            <span>Last seen: {pl.lastSeenAt ? new Date(pl.lastSeenAt).toLocaleString() : '-'}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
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
                              showNotice(isSuspended ? `Unsuspended ${pl.name}` : `Suspended ${pl.name} (60m)`);
                              loadTabData();
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 border border-orange-400/40 text-orange-300 text-[11px] font-bold"
                        >
                          {isSuspended ? 'Lift Suspend' : 'Suspend 1h'}
                        </button>

                        {isOwner && (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                const r = await apiFetch(`/api/admin/players/${pl.playerId}/coins`, {
                                  method: 'POST',
                                  body: JSON.stringify({ delta: 1000, reason: 'Owner Bonus' }),
                                });
                                if (r.ok) {
                                  showNotice(`+1,000 coins to ${pl.name}`);
                                  loadTabData();
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 text-[11px] font-bold"
                            >
                              +1k 🪙
                            </button>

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
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/40 text-purple-200 text-[11px] font-bold"
                            >
                              -500 🪙
                            </button>

                            <button
                              type="button"
                              onClick={async () => {
                                const r = await apiFetch(`/api/admin/players/${pl.playerId}/reset-spin`, {
                                  method: 'POST',
                                });
                                if (r.ok) showNotice(`Reset 12h spin timer for ${pl.name}`);
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-300 text-[11px] font-bold flex items-center gap-1"
                            >
                              <RotateCcw className="w-3 h-3" /> Reset Spin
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
                })}
              </div>
            </div>
          )}

          {/* ---------------- ROOMS ---------------- */}
          {activeTab === 'rooms' && (
            <div className="space-y-4">
              <div className="flex justify-end">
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
              </div>

              {rooms.length === 0 && (
                <div className="text-center text-sm text-slate-500 py-10">No active rooms right now.</div>
              )}

              <div className="grid md:grid-cols-2 gap-4">
                {rooms.map((rm) => (
                  <div key={rm.code} className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="font-display text-lg font-extrabold text-sky-300 tracking-wider">
                          {rm.code}
                        </span>
                        <span className="ml-2 px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-200 text-[10px] font-bold uppercase">
                          {rm.mode} {rm.roomType === 'video' ? '• VIDEO 🔒' : ''}
                        </span>
                      </div>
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
                        <DoorClosed className="w-3.5 h-3.5" /> Close Room
                      </button>
                    </div>

                    <div className="text-xs text-slate-400">
                      Status: <span className="text-white font-bold uppercase">{rm.status}</span> • Max: {rm.maxPlayers}P
                    </div>

                    <div className="space-y-1">
                      {rm.players.map((p: any) => (
                        <div key={p.playerId} className="flex items-center justify-between text-xs bg-white/5 px-3 py-1.5 rounded-lg">
                          <span className="font-bold text-white">
                            {p.name} {p.isBot ? '🤖' : ''} {p.isHost ? '👑' : ''}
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
            </div>
          )}

          {/* ---------------- REPORTS ---------------- */}
          {activeTab === 'reports' && (
            <div className="space-y-3">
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
                    </div>
                  </div>
                  {rep.status === 'open' && (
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
                  )}
                </div>
              ))}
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

          {/* ---------------- ECONOMY (OWNER ONLY) ---------------- */}
          {activeTab === 'economy' && isOwner && (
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

              <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-5">
                <h3 className="font-display text-base font-extrabold text-sky-300 mb-3">
                  Coin Transaction History
                </h3>
                <div className="space-y-1.5 max-h-80 overflow-y-auto">
                  {transactions.length === 0 && (
                    <div className="text-xs text-slate-500">No coin transactions logged yet.</div>
                  )}
                  {transactions.map((tx) => (
                    <div key={tx.id} className="flex items-center justify-between text-xs bg-white/5 px-3 py-2 rounded-lg">
                      <div>
                        <span className="font-mono text-sky-300">{tx.playerId}</span>
                        <span className="text-slate-300 ml-2">{tx.reason}</span>
                        <span className="text-slate-500 ml-2">by {tx.actor}</span>
                      </div>
                      <span className={`font-extrabold ${tx.amount >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {tx.amount >= 0 ? `+${tx.amount}` : tx.amount} 🪙
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ---------------- GAME SETTINGS (OWNER ONLY) ---------------- */}
          {activeTab === 'settings' && isOwner && config && (
            <div className="grid md:grid-cols-2 gap-5">
              <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-5 space-y-4">
                <h3 className="font-display text-base font-extrabold text-sky-300">
                  Timer, Announcement & Maintenance
                </h3>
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

                <button
                  type="button"
                  onClick={async () => {
                    const r = await apiFetch('/api/admin/settings', {
                      method: 'POST',
                      body: JSON.stringify({ turnDurationSec: timerSec, announcement }),
                    });
                    if (r.ok) {
                      setConfig(r.config);
                      showNotice('Saved game settings');
                    }
                  }}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-sky-500 font-extrabold text-xs text-white"
                >
                  Save Timer & Announcement
                </button>
              </div>

              <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-5 space-y-2.5">
                <h3 className="font-display text-base font-extrabold text-purple-300 mb-2">
                  Feature & Rule Toggles
                </h3>
                {[
                  { key: 'onlineMode', label: 'Play Online Mode', group: 'features' },
                  { key: 'friendsMode', label: 'Play With Friends Mode', group: 'features' },
                  { key: 'videoRooms', label: 'Video Call Rooms', group: 'features' },
                  { key: 'voiceChat', label: 'Voice Chat', group: 'features' },
                  { key: 'gifts', label: 'Popping Emoji Gifts', group: 'features' },
                  { key: 'chat', label: 'Friends Chat', group: 'features' },
                  { key: 'tripleSixForfeit', label: 'Triple-6 Forfeits Turn', group: 'rules' },
                  { key: 'autoMoveSingle', label: 'Auto-Step Single Legal Cork', group: 'rules' },
                ].map((item) => {
                  const val = Boolean(config[item.group]?.[item.key]);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={async () => {
                        const r = await apiFetch('/api/admin/settings', {
                          method: 'POST',
                          body: JSON.stringify({ [item.group]: { [item.key]: !val } }),
                        });
                        if (r.ok) setConfig(r.config);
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

                {/* Create Moderator */}
                <div className="rounded-2xl bg-[#0c0e1a] border border-purple-500/30 p-5 space-y-3">
                  <h3 className="font-display text-base font-extrabold text-purple-300 flex items-center gap-2">
                    <UserPlus className="w-4 h-4" /> Add Moderator (Limited Access)
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={modUsername}
                      onChange={(e) => setModUsername(e.target.value)}
                      placeholder="Mod Username"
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
                  <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-300">
                    {(
                      [
                        ['viewRooms', 'View Rooms'],
                        ['manageReports', 'Handle Reports'],
                        ['muteSuspend', 'Mute / Suspend'],
                        ['closeRooms', 'Close Rooms'],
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
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await apiFetch('/api/admin/security/moderators', {
                        method: 'POST',
                        body: JSON.stringify({ username: modUsername, password: modPassword, permissions: modPerms }),
                      });
                      if (r.ok) {
                        setModUsername('');
                        setModPassword('');
                        showNotice('Moderator created');
                        loadTabData();
                      } else {
                        showNotice(r.error || 'Error creating moderator');
                      }
                    }}
                    className="w-full py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-extrabold text-xs"
                  >
                    Create Moderator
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
                          {a.role}
                        </span>
                        {!a.active && <span className="text-red-400 font-bold">DISABLED</span>}
                      </div>
                      {a.role === 'moderator' && (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/admin/security/moderators/${a.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ active: !a.active }),
                              });
                              loadTabData();
                            }}
                            className="px-2.5 py-1 rounded-lg bg-white/10 text-xs font-bold"
                          >
                            {a.active ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/admin/security/moderators/${a.id}`, { method: 'DELETE' });
                              loadTabData();
                            }}
                            className="px-2.5 py-1 rounded-lg bg-red-500/20 text-red-300 text-xs font-bold flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" /> Delete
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
