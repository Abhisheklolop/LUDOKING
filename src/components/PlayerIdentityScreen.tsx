import React, { useState } from 'react';
import { Crown, ShieldCheck, Sparkles, UserCheck } from 'lucide-react';
import { STARTER_AVATARS } from '../../shared/avatarCatalog.js';
import { validateClientUsername } from '../utils/retentionStore';

interface PlayerIdentityScreenProps {
  initialAvatar?: string;
  onComplete: (username: string, starterAvatar: string) => Promise<{ ok: boolean; error?: string }>;
}

export const PlayerIdentityScreen: React.FC<PlayerIdentityScreenProps> = ({
  initialAvatar = '👑',
  onComplete,
}) => {
  const [username, setUsername] = useState('');
  const [avatar, setAvatar] = useState(
    STARTER_AVATARS.includes(initialAvatar) ? initialAvatar : '👑'
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const check = validateClientUsername(username);
    if (!check.ok || !check.name) {
      setError(check.error || 'Please enter a valid username.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await onComplete(check.name, avatar);
      if (!res.ok) {
        setError(res.error || 'Could not save your Player Identity. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full ludo-royal-bg ludo-royal-pattern flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-md rounded-3xl ludo-pod-frame p-6 sm:p-7 relative shadow-2xl">
        <div className="flex flex-col items-center text-center mb-5">
          <div className="w-20 h-20 rounded-2xl p-1 ludo-gold-frame bg-blue-950/70 shadow-xl mb-3">
            <img
              src="./logo.jpg"
              alt="Ludo King Royale"
              className="w-full h-full object-cover rounded-xl"
            />
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-300/50 text-amber-300 text-[11px] font-extrabold uppercase tracking-wider mb-2">
            <Crown className="w-3.5 h-3.5" /> Ludo King Royale
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
            Create Player Identity
          </h1>
          <p className="text-xs text-blue-100/80 mt-1">
            Choose your unique username & starter avatar so friends recognize you on every board.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-extrabold uppercase tracking-wider text-amber-300 mb-1.5">
              Preferred Username
            </label>
            <input
              type="text"
              autoFocus
              maxLength={18}
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. Abhishek_King"
              className="w-full px-4 py-3 rounded-2xl bg-blue-950/90 border-2 border-amber-400/50 text-white font-extrabold text-sm sm:text-base placeholder:text-blue-300/40 focus:outline-none focus:border-amber-300"
            />
            <div className="text-[11px] text-blue-200/75 mt-1.5 flex items-center justify-between">
              <span>3–18 chars • Letters, numbers, spaces, _ or -</span>
              <span className="font-bold text-amber-300">{username.trim().length}/18</span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-extrabold uppercase tracking-wider text-amber-300 mb-2">
              Starter Avatar (Free)
            </label>
            <div className="grid grid-cols-5 gap-2">
              {STARTER_AVATARS.map((av) => (
                <button
                  key={av}
                  type="button"
                  onClick={() => setAvatar(av)}
                  className={`h-11 rounded-2xl flex items-center justify-center text-2xl border-2 transition ${
                    avatar === av
                      ? 'border-amber-300 bg-amber-400/25 scale-105 shadow-lg'
                      : 'border-blue-400/30 bg-blue-950/70 hover:border-amber-400/60'
                  }`}
                >
                  {av}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl bg-blue-950/75 border border-blue-400/30 p-3 text-[11px] text-blue-100/90 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
            <span>
              First-time setup assigns your permanent Player ID (<strong className="text-sky-300">P001+</strong>). Usernames can be changed once every{' '}
              <strong className="text-amber-300">7 days</strong>. Unlock Premium Avatars later with coins!
            </span>
          </div>

          {error && (
            <div className="rounded-xl bg-red-500/20 border border-red-400/60 px-3.5 py-2.5 text-xs font-bold text-red-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || username.trim().length < 3}
            className="w-full py-3.5 rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 disabled:opacity-50 border-2 border-yellow-100 text-slate-950 font-extrabold text-base shadow-xl hover:brightness-105 transition flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <Sparkles className="w-5 h-5 animate-spin" /> Saving Identity...
              </>
            ) : (
              <>
                <UserCheck className="w-5 h-5" /> Continue to Game
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
