import React, { useEffect, useState } from 'react';
import { Crown, Sparkles, Wifi } from 'lucide-react';

interface LoadingSplashScreenProps {
  statusLabel: string;
  serverReady: boolean;
  onFinish: () => void;
}

export const LoadingSplashScreen: React.FC<LoadingSplashScreenProps> = ({
  statusLabel,
  serverReady,
  onFinish,
}) => {
  const [progress, setProgress] = useState(12);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - start;
      setElapsedMs(elapsed);
      setProgress((prev) => {
        if (serverReady && elapsed >= 1400) return 100;
        // Smooth easing up to 92% over ~12 seconds while waiting for Render cold start
        const target = serverReady ? 98 : Math.min(92, 14 + (elapsed / 12000) * 78);
        return Math.max(prev, Math.min(99, Math.round(target)));
      });
    }, 120);
    return () => window.clearInterval(timer);
  }, [serverReady]);

  useEffect(() => {
    if (serverReady && elapsedMs >= 1600) {
      const doneTimer = window.setTimeout(onFinish, 260);
      return () => window.clearTimeout(doneTimer);
    }
    if (elapsedMs >= 14000) {
      onFinish();
    }
  }, [serverReady, elapsedMs, onFinish]);

  return (
    <div className="min-h-screen w-full royal-felt-bg text-white flex flex-col items-center justify-center p-5 relative overflow-hidden">
      {/* Subtle royal ambient glow */}
      <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[360px] h-[360px] rounded-full bg-amber-400/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 left-1/2 -translate-x-1/2 w-[320px] h-[320px] rounded-full bg-sky-400/15 blur-3xl" />

      <div className="relative z-10 w-full max-w-sm rounded-3xl ludo-pod-frame p-7 text-center shadow-2xl border border-amber-300/35">
        {/* Royal Crest */}
        <div className="mx-auto w-20 h-20 rounded-3xl bg-gradient-to-br from-amber-300 via-amber-500 to-orange-600 p-0.5 shadow-xl shadow-amber-500/30 animate-pulse mb-4">
          <div className="w-full h-full rounded-[22px] bg-[#0B2265] flex items-center justify-center relative">
            <Crown className="w-10 h-10 text-amber-300 drop-shadow" />
            <Sparkles className="w-4 h-4 text-sky-300 absolute top-2 right-2 animate-bounce" />
          </div>
        </div>

        <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-amber-300 drop-shadow">
          LUDO KING ROYALE
        </h1>
        <p className="text-[11px] font-bold uppercase tracking-widest text-sky-200/80 mt-1">
          Ludo &amp; Snakes &bull; Friends &amp; Tournaments
        </p>

        {/* Animated Dice Preview Row */}
        <div className="my-5 flex items-center justify-center gap-3">
          {['#E52834', '#1F9D55', '#1B74E4', '#F4B400'].map((c, idx) => (
            <div
              key={c}
              className="w-4 h-4 rounded-full border-2 border-white/80 shadow-md animate-bounce"
              style={{
                backgroundColor: c,
                animationDelay: `${idx * 120}ms`,
              }}
            />
          ))}
        </div>

        {/* Progress Bar */}
        <div className="w-full h-3 rounded-full bg-slate-950/80 border border-sky-400/30 overflow-hidden p-0.5">
          <div
            className="h-full rounded-full bg-gradient-to-r from-amber-400 via-yellow-300 to-emerald-400 transition-all duration-200"
            style={{ width: `${progress}%` }}
          />
        </div>

        <div className="mt-3 flex items-center justify-between text-[11px] font-bold text-blue-100/85">
          <span className="flex items-center gap-1.5 truncate">
            <Wifi className={`w-3.5 h-3.5 ${serverReady ? 'text-emerald-300' : 'text-amber-300 animate-pulse'}`} />
            {statusLabel}
          </span>
          <span className="text-amber-300 font-extrabold">{progress}%</span>
        </div>

        <p className="mt-3 text-[10px] text-blue-200/65 leading-relaxed">
          Preparing multiplayer arena, audio &amp; live leaderboard (~10–15s max)...
        </p>

        {elapsedMs >= 4500 && !serverReady && (
          <button
            type="button"
            onClick={onFinish}
            className="mt-4 w-full py-2 rounded-xl bg-blue-950/90 hover:bg-blue-900 border border-sky-400/40 text-xs font-extrabold text-sky-200 transition-colors"
          >
            Continue Offline / Enter Lobby &rarr;
          </button>
        )}
      </div>
    </div>
  );
};
