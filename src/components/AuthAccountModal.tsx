import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Laptop,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { getConfiguredBackendUrl } from '../config/backend';
import type { PlayerProfile } from '../utils/retentionStore';
import { GoogleSignInButton } from './GoogleSignInButton';

export interface AuthProvidersInfo {
  emailOtpEnabled?: boolean;
  googleEnabled?: boolean;
  googleClientId?: string;
}

export interface AuthSessionResult {
  player: any;
  sessionToken?: string;
  backupRecoveryCode?: string;
}

interface AuthAccountModalProps {
  mode: 'login' | 'link' | 'manage';
  profile?: PlayerProfile;
  authProviders?: AuthProvidersInfo;
  onAuthenticated: (result: AuthSessionResult) => void;
  onNewEmailVerified?: (info: { email: string; verifiedEmailToken: string; suggestedName?: string }) => void;
  onLogout?: () => Promise<void>;
  onClose: () => void;
}

export const AuthAccountModal: React.FC<AuthAccountModalProps> = ({
  mode,
  profile,
  authProviders,
  onAuthenticated,
  onNewEmailVerified,
  onLogout,
  onClose,
}) => {
  const base = getConfiguredBackendUrl();
  const isManage = mode === 'manage' && Boolean(profile?.emailVerified);

  const [tab, setTab] = useState<'otp' | 'recover' | 'sessions'>(isManage ? 'sessions' : 'otp');
  const [email, setEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [resendAt, setResendAt] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Recovery via Backup Code state
  const [recIdentifier, setRecIdentifier] = useState('');
  const [recBackupCode, setRecBackupCode] = useState('');
  const [recNewEmail, setRecNewEmail] = useState('');
  const [recOtpSent, setRecOtpSent] = useState(false);
  const [recOtpCode, setRecOtpCode] = useState('');

  // Manage sessions & recovery code state
  const [sessionsData, setSessionsData] = useState<{
    currentSessionId?: string;
    sessions: any[];
    loginActivity: any[];
  } | null>(null);
  const [revealedBackupCode, setRevealedBackupCode] = useState<string | null>(null);
  const [copiedBackup, setCopiedBackup] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const loadSessions = useCallback(async () => {
    if (!profile?.sessionToken) return;
    try {
      const res = await fetch(`${base}/api/auth/sessions`, {
        headers: { 'x-player-token': profile.sessionToken },
      }).then((r) => r.json());
      if (res?.ok) {
        setSessionsData({
          currentSessionId: res.currentSessionId,
          sessions: res.sessions || [],
          loginActivity: res.loginActivity || [],
        });
      }
    } catch {
      // ignore
    }
  }, [base, profile?.sessionToken]);

  useEffect(() => {
    if (isManage) {
      loadSessions();
    }
  }, [isManage, loadSessions]);

  const resendRemainingSec = resendAt ? Math.max(0, Math.ceil((resendAt - nowMs) / 1000)) : 0;
  const expiryRemainingSec = expiresAt ? Math.max(0, Math.ceil((expiresAt - nowMs) / 1000)) : 0;

  const formatSec = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  const handleSendOtp = async (purpose: 'login' | 'link' | 'change_email') => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await fetch(`${base}/api/auth/email/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          purpose,
          playerId: profile?.playerId,
        }),
      }).then((r) => r.json());
      if (!res?.ok) {
        setError(res?.error || 'Could not send OTP.');
        if (res?.resendAvailableAt) setResendAt(res.resendAvailableAt);
        return;
      }
      setOtpSent(true);
      setExpiresAt(res.expiresAt);
      setResendAt(res.resendAvailableAt);
      setNotice('6-digit OTP sent! Check your inbox (and Spam folder).');
    } catch {
      setError('Network error while sending OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent, purpose: 'login' | 'link' | 'change_email') => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (profile?.sessionToken) headers['x-player-token'] = profile.sessionToken;
      const res = await fetch(`${base}/api/auth/email/verify-otp`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email,
          code: otpCode,
          purpose,
          rememberMe,
          playerId: profile?.playerId,
        }),
      }).then((r) => r.json());
      if (!res?.ok) {
        setError(res?.error || 'Invalid or expired OTP.');
        return;
      }
      if (res.isNewAccount && res.verifiedEmailToken) {
        if (onNewEmailVerified) {
          onNewEmailVerified({ email: res.email, verifiedEmailToken: res.verifiedEmailToken });
          onClose();
        } else {
          setNotice('Email verified! Finish registration on the Identity Screen.');
        }
        return;
      }
      if (res.backupRecoveryCode) {
        setRevealedBackupCode(res.backupRecoveryCode);
      }
      onAuthenticated({
        player: res.player,
        sessionToken: res.sessionToken,
        backupRecoveryCode: res.backupRecoveryCode,
      });
      if (purpose === 'change_email') {
        setOtpSent(false);
        setOtpCode('');
        setEmail('');
        setNotice('Account email updated successfully!');
      } else if (!res.backupRecoveryCode) {
        onClose();
      }
    } catch {
      setError('Network error while verifying OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleCredential = async (credential: string) => {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`${base}/api/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          credential,
          rememberMe,
          linkPlayerId: mode === 'link' ? profile?.playerId : undefined,
        }),
      }).then((r) => r.json());
      if (!res?.ok) {
        setError(res?.error || 'Google Sign-In failed.');
        return;
      }
      if (res.isNewAccount && res.verifiedEmailToken && onNewEmailVerified) {
        onNewEmailVerified({
          email: res.email,
          verifiedEmailToken: res.verifiedEmailToken,
          suggestedName: res.suggestedName,
        });
        onClose();
        return;
      }
      if (res.backupRecoveryCode) {
        setRevealedBackupCode(res.backupRecoveryCode);
      }
      onAuthenticated({
        player: res.player,
        sessionToken: res.sessionToken,
        backupRecoveryCode: res.backupRecoveryCode,
      });
      if (!res.backupRecoveryCode) onClose();
    } catch {
      setError('Network error during Google Sign-In.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendRecoveryOtp = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`${base}/api/auth/email/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: recNewEmail, purpose: 'recover_new_email' }),
      }).then((r) => r.json());
      if (!res?.ok) {
        setError(res?.error || 'Could not send OTP to new email.');
        return;
      }
      setRecOtpSent(true);
      setNotice('OTP sent to your new email address.');
    } catch {
      setError('Network error.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteBackupRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`${base}/api/auth/recover-with-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: recIdentifier,
          backupCode: recBackupCode,
          newEmail: recNewEmail,
          otpCode: recOtpCode,
        }),
      }).then((r) => r.json());
      if (!res?.ok || !res.player) {
        setError(res?.error || 'Recovery failed.');
        return;
      }
      if (res.backupRecoveryCode) setRevealedBackupCode(res.backupRecoveryCode);
      onAuthenticated({
        player: res.player,
        sessionToken: res.sessionToken,
        backupRecoveryCode: res.backupRecoveryCode,
      });
      setNotice('Account recovered & restored!');
    } catch {
      setError('Network error during recovery.');
    } finally {
      setBusy(false);
    }
  };

  const otpPurpose: 'login' | 'link' | 'change_email' = isManage
    ? 'change_email'
    : mode === 'link'
      ? 'link'
      : 'login';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-md rounded-3xl ludo-pod-frame p-5 sm:p-6 relative max-h-[92dvh] overflow-y-auto space-y-4">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-blue-950 text-blue-200 hover:text-white flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="pr-8">
          <h3 className="font-display text-xl sm:text-2xl font-extrabold text-amber-300 flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-emerald-300" />
            {isManage
              ? 'Account & Sessions'
              : mode === 'link'
                ? 'Save & Sync Account'
                : 'Sign In / Restore Account'}
          </h3>
          <p className="text-[11px] text-blue-200/80 mt-0.5">
            {isManage
              ? `Player ID ${profile?.playerId} • ${profile?.email || profile?.maskedEmail}`
              : mode === 'link'
                ? `Link Email OTP or Google to save ${profile?.name} (${profile?.playerId}) across any device or URL.`
                : 'Restore your Player ID, username, coins, avatars, and wins across any device.'}
          </p>
        </div>

        {/* One-time Backup Recovery Code Alert */}
        {revealedBackupCode && (
          <div className="rounded-2xl bg-emerald-500/15 border-2 border-emerald-400 p-4 space-y-2">
            <div className="text-xs font-extrabold text-emerald-300 uppercase">
              Save Your Backup Recovery Code!
            </div>
            <p className="text-[11px] text-blue-100">
              If you ever lose access to your email inbox, use this 1-time code to recover your{' '}
              <strong>{profile?.playerId}</strong> account:
            </p>
            <div className="flex items-center justify-between gap-2 bg-blue-950 border border-emerald-400/50 rounded-xl px-3 py-2">
              <span className="font-mono font-extrabold text-amber-300 text-sm tracking-wider">
                {revealedBackupCode}
              </span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(revealedBackupCode);
                  setCopiedBackup(true);
                  setTimeout(() => setCopiedBackup(false), 1800);
                }}
                className="px-2.5 py-1 rounded-lg bg-emerald-400 text-slate-950 text-[11px] font-extrabold flex items-center gap-1"
              >
                {copiedBackup ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {copiedBackup ? 'Copied' : 'Copy'}
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-xs"
            >
              I Saved It — Continue
            </button>
          </div>
        )}

        {/* Mode Tabs */}
        <div className="flex gap-1.5">
          {isManage ? (
            <>
              <button
                type="button"
                onClick={() => setTab('sessions')}
                className={`flex-1 py-2 rounded-xl text-xs font-extrabold border ${
                  tab === 'sessions'
                    ? 'bg-amber-400 text-slate-950 border-yellow-100'
                    : 'bg-blue-950/70 text-blue-200 border-blue-400/30'
                }`}
              >
                Devices & Security
              </button>
              <button
                type="button"
                onClick={() => setTab('otp')}
                className={`flex-1 py-2 rounded-xl text-xs font-extrabold border ${
                  tab === 'otp'
                    ? 'bg-amber-400 text-slate-950 border-yellow-100'
                    : 'bg-blue-950/70 text-blue-200 border-blue-400/30'
                }`}
              >
                Change Email
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setTab('otp');
                  setError(null);
                }}
                className={`flex-1 py-2 rounded-xl text-xs font-extrabold border ${
                  tab === 'otp'
                    ? 'bg-amber-400 text-slate-950 border-yellow-100'
                    : 'bg-blue-950/70 text-blue-200 border-blue-400/30'
                }`}
              >
                Email OTP / Google
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('recover');
                  setError(null);
                }}
                className={`flex-1 py-2 rounded-xl text-xs font-extrabold border ${
                  tab === 'recover'
                    ? 'bg-amber-400 text-slate-950 border-yellow-100'
                    : 'bg-blue-950/70 text-blue-200 border-blue-400/30'
                }`}
              >
                Recover Lost Email
              </button>
            </>
          )}
        </div>

        {notice && (
          <div className="rounded-xl bg-emerald-500/20 border border-emerald-400/60 px-3 py-2 text-xs font-bold text-emerald-200">
            {notice}
          </div>
        )}
        {error && (
          <div className="rounded-xl bg-red-500/20 border border-red-400/60 px-3 py-2 text-xs font-bold text-red-200">
            {error}
          </div>
        )}

        {/* TAB 1: EMAIL OTP & GOOGLE */}
        {tab === 'otp' && (
          <div className="space-y-4">
            <form onSubmit={(e) => handleVerifyOtp(e, otpPurpose)} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-blue-200 mb-1">
                  {isManage ? 'New Email Address' : 'Email Address'}
                </label>
                <div className="flex gap-2">
                  <input
                    type="email"
                    required
                    disabled={otpSent}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@gmail.com"
                    className="flex-1 px-3.5 py-2.5 rounded-xl bg-blue-950 border border-blue-400/40 text-sm font-bold text-white disabled:opacity-65"
                  />
                  {otpSent && (
                    <button
                      type="button"
                      onClick={() => {
                        setOtpSent(false);
                        setOtpCode('');
                        setError(null);
                      }}
                      className="px-3 py-2 rounded-xl bg-blue-900 text-[11px] font-bold text-blue-200"
                    >
                      Edit
                    </button>
                  )}
                </div>
              </div>

              {!isManage && (
                <label className="flex items-center gap-2 text-xs text-blue-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                  />
                  <span>Remember Me on this device (30 days)</span>
                </label>
              )}

              {!otpSent ? (
                <button
                  type="button"
                  disabled={busy || !email.includes('@')}
                  onClick={() => handleSendOtp(otpPurpose)}
                  className="w-full py-3 rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 disabled:opacity-45 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow"
                >
                  <Mail className="w-4 h-4" /> {busy ? 'Sending OTP...' : 'Send 6-Digit Email OTP'}
                </button>
              ) : (
                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between text-[11px] font-bold text-amber-300 mb-1">
                      <span>Enter 6-Digit OTP</span>
                      <span>
                        {expiryRemainingSec > 0 ? `Expires in ${formatSec(expiryRemainingSec)}` : 'OTP Expired'}
                      </span>
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      autoFocus
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="••••••"
                      className="w-full px-4 py-3 rounded-xl bg-blue-950 border-2 border-amber-400 text-center font-mono text-xl font-black tracking-[0.4em] text-amber-300"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy || resendRemainingSec > 0}
                      onClick={() => handleSendOtp(otpPurpose)}
                      className="px-3.5 py-2.5 rounded-xl bg-blue-950 border border-blue-400/40 disabled:opacity-45 text-xs font-bold text-blue-200 flex items-center gap-1"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      {resendRemainingSec > 0 ? `Resend (${resendRemainingSec}s)` : 'Resend OTP'}
                    </button>
                    <button
                      type="submit"
                      disabled={busy || otpCode.length !== 6}
                      className="flex-1 py-2.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 disabled:opacity-45 text-slate-950 font-extrabold text-sm"
                    >
                      {busy ? 'Verifying...' : 'Verify OTP'}
                    </button>
                  </div>
                </div>
              )}
            </form>

            {!isManage && authProviders?.googleEnabled && authProviders.googleClientId && (
              <div className="pt-2 border-t border-blue-400/20 space-y-2.5">
                <div className="text-center text-[11px] font-bold uppercase text-blue-200/70">Or</div>
                <GoogleSignInButton
                  clientId={authProviders.googleClientId}
                  onCredential={handleGoogleCredential}
                />
              </div>
            )}
          </div>
        )}

        {/* TAB 2: RECOVER ACCOUNT VIA BACKUP CODE */}
        {tab === 'recover' && (
          <form onSubmit={handleCompleteBackupRecovery} className="space-y-3">
            <p className="text-[11px] text-blue-100/80">
              Lost access to your old email? Enter your <strong>Player ID</strong> (e.g. <code>P001</code>) or old email, your{' '}
              <strong>Backup Recovery Code</strong>, and verify a new email via OTP.
            </p>
            <input
              type="text"
              required
              value={recIdentifier}
              onChange={(e) => setRecIdentifier(e.target.value)}
              placeholder="Player ID (P001) or Old Email"
              className="w-full px-3.5 py-2.5 rounded-xl bg-blue-950 border border-blue-400/40 text-xs font-bold text-white"
            />
            <input
              type="text"
              required
              value={recBackupCode}
              onChange={(e) => setRecBackupCode(e.target.value.toUpperCase())}
              placeholder="Backup Code (e.g. LUDO-AB12-CD34)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-blue-950 border border-blue-400/40 text-xs font-mono font-bold text-amber-300"
            />
            <div className="flex gap-2">
              <input
                type="email"
                required
                value={recNewEmail}
                onChange={(e) => setRecNewEmail(e.target.value)}
                placeholder="Your New Email Address"
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-blue-950 border border-blue-400/40 text-xs font-bold text-white"
              />
              <button
                type="button"
                disabled={busy || !recNewEmail.includes('@')}
                onClick={handleSendRecoveryOtp}
                className="px-3 py-2 rounded-xl bg-amber-400 text-slate-950 text-xs font-extrabold whitespace-nowrap"
              >
                {recOtpSent ? 'Resend' : 'Send OTP'}
              </button>
            </div>
            {recOtpSent && (
              <>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={recOtpCode}
                  onChange={(e) => setRecOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-Digit OTP sent to New Email"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-blue-950 border border-amber-400 text-center font-mono text-base font-bold text-amber-300"
                />
                <button
                  type="submit"
                  disabled={busy || recOtpCode.length !== 6}
                  className="w-full py-3 rounded-2xl bg-emerald-400 text-slate-950 font-extrabold text-sm"
                >
                  Verify & Recover Account
                </button>
              </>
            )}
          </form>
        )}

        {/* TAB 3: MANAGE SESSIONS & BACKUP CODE */}
        {tab === 'sessions' && isManage && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-blue-950/75 border border-blue-400/30 p-3.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold text-white flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-amber-300" /> Backup Recovery Code
                </div>
                <div className="text-[11px] text-blue-200/80">
                  {profile?.hasRecoveryCode ? 'Backup code is active (hashed).' : 'Generate a code for lost-email recovery.'}
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  if (!profile?.sessionToken) return;
                  const res = await fetch(`${base}/api/auth/regenerate-recovery-code`, {
                    method: 'POST',
                    headers: { 'x-player-token': profile.sessionToken },
                  }).then((r) => r.json());
                  if (res?.ok && res.backupRecoveryCode) {
                    setRevealedBackupCode(res.backupRecoveryCode);
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-extrabold"
              >
                {profile?.hasRecoveryCode ? 'Rotate Code' : 'Generate Code'}
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                  Active Devices ({sessionsData?.sessions.length ?? 0})
                </span>
                {(sessionsData?.sessions.length || 0) > 1 && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (!profile?.sessionToken) return;
                      const res = await fetch(`${base}/api/auth/sessions/revoke`, {
                        method: 'POST',
                        headers: {
                          'Content-Type': 'application/json',
                          'x-player-token': profile.sessionToken,
                        },
                        body: JSON.stringify({ revokeOthers: true }),
                      }).then((r) => r.json());
                      if (res?.ok) {
                        setNotice('Logged out all other devices.');
                        loadSessions();
                      }
                    }}
                    className="text-[11px] font-extrabold text-red-300 hover:text-red-200 underline"
                  >
                    Revoke Other Devices
                  </button>
                )}
              </div>

              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {(sessionsData?.sessions || []).map((s) => {
                  const isCurrent = s.id === sessionsData?.currentSessionId;
                  return (
                    <div
                      key={s.id}
                      className="rounded-xl bg-blue-950/70 border border-blue-400/25 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {/Android|iOS/i.test(s.device) ? (
                          <Smartphone className="w-4 h-4 text-sky-300 shrink-0" />
                        ) : (
                          <Laptop className="w-4 h-4 text-sky-300 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate">
                            {s.device}{' '}
                            {isCurrent && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-300">
                                This Device
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-blue-200/70">
                            {s.method} • Expires {new Date(s.expiresAt).toLocaleDateString()}
                          </div>
                        </div>
                      </div>
                      {!isCurrent && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (!profile?.sessionToken) return;
                            await fetch(`${base}/api/auth/sessions/revoke`, {
                              method: 'POST',
                              headers: {
                                'Content-Type': 'application/json',
                                'x-player-token': profile.sessionToken,
                              },
                              body: JSON.stringify({ sessionId: s.id }),
                            });
                            loadSessions();
                          }}
                          className="px-2 py-1 rounded-lg bg-red-500/20 text-red-200 text-[10px] font-bold"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {onLogout && (
              <button
                type="button"
                onClick={async () => {
                  await onLogout();
                  onClose();
                }}
                className="w-full py-2.5 rounded-2xl bg-red-500/20 hover:bg-red-500/30 border border-red-400/50 text-red-200 font-extrabold text-xs flex items-center justify-center gap-1.5"
              >
                <LogOut className="w-4 h-4" /> Log Out of This Device
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
