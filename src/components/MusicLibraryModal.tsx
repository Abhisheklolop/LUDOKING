import React, { useEffect, useMemo, useState } from 'react';
import {
  Disc3,
  ListMusic,
  Music,
  Pause,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  Search,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  soundEngine,
  type LibraryPlayerSnapshot,
  type LibraryTrack,
} from '../utils/soundEngine';

function formatAudioTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export const MusicLibraryModal: React.FC<{
  tracks: LibraryTrack[];
  loading: boolean;
  error: string | null;
  musicEnabled: boolean;
  musicDisabledByAdmin?: boolean;
  coins: number;
  ownedSongs: string[];
  selectedTrackId: string | null;
  onToggleMusicEnabled: () => void;
  onSelectTrack: (trackId: string | null) => void;
  onBuyTrack: (track: LibraryTrack) => Promise<{ ok: boolean; error?: string }>;
  onChangeVolume: (vol: number) => void;
  onRefresh: () => void;
  onClose: () => void;
}> = ({
  tracks,
  loading,
  error,
  musicEnabled,
  musicDisabledByAdmin = false,
  coins,
  ownedSongs,
  selectedTrackId,
  onToggleMusicEnabled,
  onSelectTrack,
  onBuyTrack,
  onChangeVolume,
  onRefresh,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');
  const [confirmTrack, setConfirmTrack] = useState<LibraryTrack | null>(null);
  const [buyBusyId, setBuyBusyId] = useState<string | null>(null);
  const [buyFeedback, setBuyFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [playerSnap, setPlayerSnap] = useState<LibraryPlayerSnapshot>(() =>
    soundEngine.getLibrarySnapshot()
  );

  const isTrackUnlocked = (t: LibraryTrack) => {
    const p = Math.max(0, Number(t.price || 0));
    return p === 0 || ownedSongs.includes(t.id);
  };

  useEffect(() => {
    return soundEngine.subscribeLibrary(setPlayerSnap);
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const t of tracks) {
      if (t.category) set.add(t.category);
    }
    return Array.from(set);
  }, [tracks]);

  const filteredTracks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tracks.filter((t) => {
      if (activeCategory !== 'All' && t.category !== activeCategory) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
      );
    });
  }, [activeCategory, search, tracks]);

  const activeTrack =
    tracks.find((t) => t.id === (playerSnap.currentTrackId || selectedTrackId)) || null;

  const progressPct =
    playerSnap.duration > 0
      ? Math.min(100, Math.max(0, (playerSnap.currentTime / playerSnap.duration) * 100))
      : 0;

  return (
    <div className="fixed inset-0 z-50 bg-[#04050c]/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-2xl rounded-3xl bg-gradient-to-b from-[#0d1024] via-[#080a18] to-[#05060f] border-2 border-purple-500/45 shadow-[0_0_50px_rgba(124,58,237,0.35)] overflow-hidden flex flex-col max-h-[92dvh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-purple-500/25 bg-gradient-to-r from-purple-900/35 via-blue-950/40 to-sky-900/25 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-purple-600 to-sky-500 flex items-center justify-center shadow-[0_0_18px_rgba(56,189,248,0.45)] shrink-0">
              <ListMusic className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-lg sm:text-xl font-extrabold bg-gradient-to-r from-purple-300 via-sky-300 to-amber-300 bg-clip-text text-transparent truncate">
                Royal Music Store
              </h3>
              <p className="text-[11px] text-sky-200/80 truncate">
                Pick a song — keeps playing seamlessly even during Ludo &amp; Snakes matches
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="px-2.5 py-1 rounded-xl bg-amber-500/15 border border-amber-400/40 text-xs font-extrabold text-amber-300">
              🪙 {coins.toLocaleString()}
            </span>
            <button
              type="button"
              disabled={musicDisabledByAdmin}
              onClick={onToggleMusicEnabled}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition disabled:opacity-50 ${
                musicEnabled && !musicDisabledByAdmin
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                  : 'bg-red-500/20 border-red-400/50 text-red-300'
              }`}
            >
              {musicDisabledByAdmin ? '🔇 Admin Disabled' : musicEnabled ? '🎵 Music ON' : '🔇 Music OFF'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Royal Music Store"
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Now Playing Deck */}
        <div className="p-4 sm:px-5 bg-gradient-to-r from-purple-950/50 via-[#0a0e22] to-sky-950/40 border-b border-purple-500/25 space-y-3">
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden bg-gradient-to-br from-purple-700/50 to-sky-700/40 border border-sky-400/40 flex items-center justify-center shrink-0 shadow-lg">
              {activeTrack?.coverImage ? (
                <img
                  src={activeTrack.coverImage}
                  alt={activeTrack.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Disc3
                  className={`w-8 h-8 text-sky-300 ${
                    playerSnap.isPlaying ? 'animate-spin' : ''
                  }`}
                  style={{ animationDuration: '4s' }}
                />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full bg-purple-500/25 border border-purple-400/40 text-purple-200 text-[10px] font-bold uppercase">
                  {activeTrack ? activeTrack.category : 'Built-in Audio'}
                </span>
                {playerSnap.isPlaying && (
                  <span className="text-[10px] font-extrabold text-sky-300 animate-pulse">
                    ● Playing Live
                  </span>
                )}
              </div>
              <div className="font-display text-base sm:text-lg font-extrabold text-white truncate mt-0.5">
                {activeTrack ? activeTrack.title : 'Default Royal Theme Song'}
              </div>
              <div className="text-xs text-slate-300 truncate">
                {activeTrack ? activeTrack.artist : 'Choose any uploaded song below'}
              </div>
            </div>

            {selectedTrackId && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.clearLibraryTrack();
                  onSelectTrack(null);
                }}
                title="Reset to default game theme music"
                className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/15 border border-white/15 text-[11px] font-bold text-slate-300 flex items-center gap-1 shrink-0"
              >
                <RotateCcw className="w-3 h-3" /> Default
              </button>
            )}
          </div>

          {/* Seek / Progress Slider */}
          <div className="space-y-1">
            <input
              type="range"
              min={0}
              max={playerSnap.duration || 100}
              step={0.5}
              disabled={!activeTrack || !playerSnap.duration}
              value={playerSnap.duration ? playerSnap.currentTime : 0}
              onChange={(e) => soundEngine.seekLibrary(Number(e.target.value))}
              className="w-full h-1.5 accent-sky-400 bg-purple-950 rounded-lg cursor-pointer disabled:opacity-40"
              style={{
                background: `linear-gradient(to right, #38bdf8 ${progressPct}%, rgba(88,28,135,0.45) ${progressPct}%)`,
              }}
            />
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
              <span>{formatAudioTime(playerSnap.currentTime)}</span>
              <span>{formatAudioTime(playerSnap.duration || activeTrack?.durationSec || 0)}</span>
            </div>
          </div>

          {/* Transport + Volume Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => {
                  soundEngine.prevLibraryTrack();
                  const nextId = soundEngine.getLibrarySnapshot().currentTrackId;
                  if (nextId) onSelectTrack(nextId);
                }}
                title="Previous Song"
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-purple-500/30 border border-purple-400/30 flex items-center justify-center text-white disabled:opacity-40"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => {
                  if (!activeTrack && tracks.length > 0) {
                    onSelectTrack(tracks[0].id);
                    soundEngine.playLibraryTrack(tracks[0].id, true);
                  } else {
                    soundEngine.toggleLibraryPlayPause();
                  }
                }}
                title={playerSnap.isPlaying ? 'Pause' : 'Play'}
                className="w-11 h-11 rounded-2xl bg-gradient-to-r from-purple-600 to-sky-500 hover:brightness-110 shadow-[0_0_20px_rgba(56,189,248,0.45)] flex items-center justify-center text-white disabled:opacity-40"
              >
                {playerSnap.isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
              </button>
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => {
                  soundEngine.nextLibraryTrack();
                  const nextId = soundEngine.getLibrarySnapshot().currentTrackId;
                  if (nextId) onSelectTrack(nextId);
                }}
                title="Next Song"
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-purple-500/30 border border-purple-400/30 flex items-center justify-center text-white disabled:opacity-40"
              >
                <SkipForward className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => soundEngine.toggleRepeatMode()}
                title={playerSnap.repeatMode === 'one' ? 'Repeat One Song' : 'Playlist Loop'}
                className={`w-9 h-9 rounded-xl border flex items-center justify-center text-xs ${
                  playerSnap.repeatMode === 'one'
                    ? 'bg-sky-500/25 border-sky-400/60 text-sky-300'
                    : 'bg-white/5 border-white/15 text-slate-300 hover:text-white'
                }`}
              >
                {playerSnap.repeatMode === 'one' ? (
                  <Repeat1 className="w-4 h-4" />
                ) : (
                  <Repeat className="w-4 h-4" />
                )}
              </button>
            </div>

            {/* Volume Control */}
            <div className="flex items-center gap-2 min-w-[140px]">
              <button
                type="button"
                onClick={() => {
                  const nextVol = playerSnap.volume > 0 ? 0 : 0.45;
                  soundEngine.setMusicVolume(nextVol);
                  onChangeVolume(nextVol);
                }}
                className="text-sky-300 hover:text-white"
              >
                {playerSnap.volume === 0 ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={playerSnap.volume}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  soundEngine.setMusicVolume(val);
                  onChangeVolume(val);
                }}
                className="w-28 h-1.5 accent-purple-400 cursor-pointer"
                aria-label="Music Volume"
              />
              <span className="text-[10px] font-mono text-slate-400 w-7 text-right">
                {Math.round(playerSnap.volume * 100)}%
              </span>
            </div>
          </div>

          {(error || playerSnap.errorMessage || buyFeedback) && (
            <div
              className={`px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                buyFeedback?.ok
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                  : 'bg-red-500/20 border-red-400/40 text-red-200'
              }`}
            >
              <span>{buyFeedback?.text || error || playerSnap.errorMessage}</span>
              {!buyFeedback && (
                <button type="button" onClick={onRefresh} className="underline font-bold shrink-0">
                  Retry
                </button>
              )}
            </div>
          )}

          {confirmTrack && (
            <div className="p-3 rounded-2xl bg-purple-950/70 border border-amber-400/50 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-200">
                Unlock <strong className="text-white">{confirmTrack.title}</strong> for{' '}
                <strong className="text-amber-300">🪙 {Number(confirmTrack.price || 0).toLocaleString()}</strong>?
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={Boolean(buyBusyId) || coins < Number(confirmTrack.price || 0)}
                  onClick={async () => {
                    setBuyBusyId(confirmTrack.id);
                    setBuyFeedback(null);
                    const res = await onBuyTrack(confirmTrack);
                    setBuyBusyId(null);
                    if (res.ok) {
                      setBuyFeedback({ ok: true, text: `Unlocked & playing "${confirmTrack.title}"!` });
                      onSelectTrack(confirmTrack.id);
                      soundEngine.playLibraryTrack(confirmTrack.id, true);
                      setConfirmTrack(null);
                    } else {
                      setBuyFeedback({ ok: false, text: res.error || 'Could not purchase song.' });
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-slate-950 font-extrabold text-xs"
                >
                  {buyBusyId === confirmTrack.id
                    ? 'Buying...'
                    : coins < Number(confirmTrack.price || 0)
                      ? 'Low Coins'
                      : 'Buy & Play'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmTrack(null)}
                  className="px-2.5 py-1.5 rounded-xl bg-white/10 text-slate-300 text-xs font-bold"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Search & Category Filter */}
        <div className="px-4 sm:px-5 pt-3 pb-2 space-y-2.5 border-b border-white/10">
          <div className="relative">
            <Search className="w-4 h-4 text-sky-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search song title or artist..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#05060f] border border-purple-500/35 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`px-3 py-1 rounded-full text-[11px] font-extrabold whitespace-nowrap border transition ${
                  activeCategory === cat
                    ? 'bg-gradient-to-r from-purple-600 to-sky-500 border-sky-300 text-white shadow'
                    : 'bg-white/5 border-white/15 text-slate-300 hover:border-purple-400/50'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Song Library List */}
        <div className="flex-1 overflow-y-auto p-4 sm:px-5 space-y-2">
          {loading ? (
            <div className="py-12 text-center text-xs text-sky-200 flex flex-col items-center gap-2">
              <Disc3 className="w-7 h-7 text-purple-400 animate-spin" />
              <span>Loading Royal Music Library...</span>
            </div>
          ) : filteredTracks.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Music className="w-9 h-9 text-purple-400/60 mx-auto" />
              <div className="text-sm font-bold text-slate-200">
                {tracks.length === 0
                  ? 'No custom songs uploaded yet'
                  : 'No songs match your search'}
              </div>
              <div className="text-xs text-slate-400">
                {tracks.length === 0
                  ? 'Admins can upload MP3/audio tracks from Admin Panel → Music Upload.'
                  : 'Try another search term or select "All" category.'}
              </div>
            </div>
          ) : (
            filteredTracks.map((track) => {
              const unlocked = isTrackUnlocked(track);
              const price = Math.max(0, Number(track.price || 0));
              const isSelected = (playerSnap.currentTrackId || selectedTrackId) === track.id;
              const isActivePlaying = isSelected && playerSnap.isPlaying;
              return (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => {
                    if (musicDisabledByAdmin) {
                      setBuyFeedback({ ok: false, text: 'Music is temporarily disabled by Admin.' });
                      return;
                    }
                    if (!unlocked) {
                      setConfirmTrack(track);
                      setBuyFeedback(null);
                      return;
                    }
                    onSelectTrack(track.id);
                    if (isSelected) {
                      soundEngine.toggleLibraryPlayPause();
                    } else {
                      soundEngine.playLibraryTrack(track.id, true);
                    }
                  }}
                  className={`w-full p-2.5 rounded-2xl border flex items-center gap-3 text-left transition ${
                    isSelected
                      ? 'bg-gradient-to-r from-purple-600/30 to-sky-500/20 border-sky-400/70 shadow-[0_0_18px_rgba(56,189,248,0.2)]'
                      : 'bg-white/5 hover:bg-white/10 border-white/10 hover:border-purple-400/40'
                  }`}
                >
                  <div className="w-11 h-11 rounded-xl overflow-hidden bg-gradient-to-br from-purple-800/60 to-blue-900/60 border border-purple-400/30 flex items-center justify-center shrink-0 relative">
                    {track.coverImage ? (
                      <img src={track.coverImage} alt={track.title} className="w-full h-full object-cover" />
                    ) : (
                      <Music className="w-5 h-5 text-sky-300" />
                    )}
                    {isSelected && (
                      <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                        {isActivePlaying ? (
                          <Pause className="w-4 h-4 text-sky-300" />
                        ) : (
                          <Play className="w-4 h-4 text-white" />
                        )}
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-extrabold text-white truncate">{track.title}</div>
                    <div className="text-[11px] text-slate-300 truncate">
                      {track.artist} • <span className="text-sky-300">{track.category}</span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    {!unlocked ? (
                      <span className="px-2.5 py-1 rounded-xl bg-amber-400/20 border border-amber-400/50 text-[11px] font-extrabold text-amber-300">
                        🔒 🪙 {price.toLocaleString()}
                      </span>
                    ) : isSelected ? (
                      <span className="px-2 py-0.5 rounded-full bg-sky-500/25 border border-sky-400/50 text-[10px] font-extrabold text-sky-200">
                        {isActivePlaying ? 'Playing' : 'Selected'}
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 rounded-xl bg-purple-600/30 border border-purple-400/35 text-[10px] font-bold text-purple-200">
                        {price === 0 ? 'Free • Play' : 'Owned • Play'}
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
