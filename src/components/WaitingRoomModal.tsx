import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Link2, Lock, Mic, MicOff, Play, Sparkles, Users, Video, VideoOff, LogOut } from 'lucide-react';
import { COLOR_META } from '../../shared/ludoCore.js';
import { createDefaultThemeCatalog, getThemeCatalogItem } from '../../shared/themeCatalog.js';
import type { RoomState } from '../types/game';
import { AvatarDisplay } from './AvatarDisplay';
import { getArenaThemeVisuals } from '../utils/themeStyles';

interface WaitingRoomModalProps {
  room: RoomState;
  isHost: boolean;
  myPlayerId?: string;
  myCoins?: number;
  isMicOn: boolean;
  isCameraOn?: boolean;
  micError?: string | null;
  cameraError?: string | null;
  localVideoStream?: MediaStream | null;
  onToggleMic: () => void;
  onToggleCamera?: () => void;
  onUpdateStake?: (stakeCoins: number) => void;
  isStarting?: boolean;
  startingLabel?: string | null;
  onStartMatch: (fillWithBots: boolean) => void;
  onLeave: () => void;
}

export const WaitingRoomModal: React.FC<WaitingRoomModalProps> = ({
  room,
  isHost,
  myPlayerId,
  myCoins = 0,
  isMicOn,
  isCameraOn = false,
  micError,
  cameraError,
  localVideoStream,
  onToggleMic,
  onToggleCamera,
  onUpdateStake,
  isStarting = false,
  startingLabel = null,
  onStartMatch,
  onLeave,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const mySeat = room.players.find((p) => p.playerId === myPlayerId);
  const [stakeDraft, setStakeDraft] = useState<string>(String(mySeat?.stakeCoins ?? 1000));
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = localVideoStream || null;
    }
  }, [localVideoStream]);

  const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${room.code}`;
  const themeId = room.themeId || 'classic';
  const themeInfo =
    room.themeConfig || getThemeCatalogItem(createDefaultThemeCatalog(), themeId);
  const visuals = getArenaThemeVisuals(themeId, room.themeConfig || null);

  const copyCode = () => {
    navigator.clipboard?.writeText(room.code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const copyLink = () => {
    navigator.clipboard?.writeText(inviteUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  return (
    <div className={`relative min-h-screen w-full ${visuals.arenaBgClass} flex items-center justify-center p-4 overflow-hidden`}>
      {visuals.backdropUrl && (
        <>
          <img
            src={visuals.backdropUrl}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none z-0"
          />
          <div className="absolute inset-0 bg-slate-950/25 pointer-events-none z-0" />
        </>
      )}
      <div className={`w-full max-w-lg rounded-3xl ${visuals.podFrameClass} p-6 relative z-10`}>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            {room.roomType === 'video' ? (
              <Video className="w-6 h-6 text-sky-300" />
            ) : (
              <Users className="w-6 h-6 text-amber-300" />
            )}
            <div>
              <h2 className="font-display text-2xl font-extrabold text-white">
                {room.roomType === 'video'
                  ? 'Video Call Room'
                  : room.mode === 'online'
                    ? 'Online Matchmaking'
                    : 'Friends Room Lobby'}
              </h2>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                <span className="text-[11px] font-extrabold text-sky-200 bg-blue-950/80 border border-sky-400/35 px-2 py-0.5 rounded-full">
                  {room.gameType === 'snakes' ? '🐍 Snakes & Ladders' : '👑 Classic Ludo'} • {room.maxPlayers}P
                </span>
                {room.roomType === 'video' && (
                  <span className="text-[11px] font-bold text-amber-300 flex items-center gap-1">
                    <Lock className="w-3 h-3" /> Passkey Protected
                  </span>
                )}
                {themeId !== 'classic' && room.gameType !== 'snakes' && (
                  <span className="text-[11px] font-extrabold text-amber-200 bg-black/35 border border-amber-300/40 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-amber-300" />
                    {themeInfo.emblem} {themeInfo.name} Arena
                  </span>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onLeave}
            className="px-3 py-1.5 rounded-xl bg-red-500/80 hover:bg-red-500 text-white text-xs font-bold flex items-center gap-1"
          >
            <LogOut className="w-3.5 h-3.5" /> Leave
          </button>
        </div>

        {/* Room Code & Share Invite */}
        <div className="rounded-2xl bg-blue-950/80 border border-amber-400/40 p-4 mb-5 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-blue-200 font-bold">
              Room Code (Share with Friends)
            </div>
            <div className="font-display text-3xl font-extrabold tracking-[0.2em] text-amber-300 mt-0.5">
              {room.code}
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={copyCode}
              className="px-3 py-2 rounded-xl bg-blue-800 hover:bg-blue-700 border border-blue-400/40 text-xs font-bold flex items-center gap-1.5"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedCode ? 'Copied' : 'Copy Code'}
            </button>
            <button
              type="button"
              onClick={copyLink}
              className="px-3 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold flex items-center gap-1.5"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
              {copiedLink ? 'Link Copied' : 'Invite Link'}
            </button>
          </div>
        </div>

        {/* Friends Coin Challenge Pot & Custom Stake */}
        {room.challengeMode && (
          <div className="rounded-2xl bg-amber-400/15 border border-amber-300/50 p-3.5 mb-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-amber-300">
                ⚔️ Friends Stake Challenge (Winner Takes All!)
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-extrabold text-xs">
                Total Pot: 🪙 {(room.totalPot || 0).toLocaleString()}
              </span>
            </div>
            {onUpdateStake && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={myCoins}
                  value={stakeDraft}
                  onChange={(e) => setStakeDraft(e.target.value)}
                  className="w-28 px-2.5 py-1.5 rounded-xl bg-slate-950 border border-amber-300/50 text-white font-extrabold text-xs"
                />
                {[1000, 4000, 5000].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    disabled={myCoins < amt}
                    onClick={() => {
                      setStakeDraft(String(amt));
                      onUpdateStake(amt);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-blue-950 border border-amber-300/40 text-[11px] font-bold text-amber-200 disabled:opacity-40"
                  >
                    {amt.toLocaleString()}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => onUpdateStake(Math.max(0, Math.min(myCoins, Number(stakeDraft) || 0)))}
                  className="px-3 py-1.5 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-xs"
                >
                  Set My Stake
                </button>
              </div>
            )}
          </div>
        )}

        {/* Seats Grid */}
        <div className={`grid ${room.maxPlayers > 4 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2'} gap-2.5 mb-5`}>
          {room.activeColors.map((color, idx) => {
            const p = room.players[idx];
            const meta = COLOR_META[color];
            return (
              <div
                key={color}
                className="rounded-2xl p-2.5 border-2 bg-blue-950/60 flex items-center gap-2.5"
                style={{ borderColor: p ? meta.hex : 'rgba(148,163,184,0.25)' }}
              >
                <div
                  className="w-9 h-9 rounded-full flex items-center justify-center overflow-hidden border-2 shrink-0"
                  style={{ borderColor: meta.hex, backgroundColor: '#0b2a6b' }}
                >
                  {p ? <AvatarDisplay avatar={p.avatar} alt={p.name} emojiClassName="text-lg" /> : <span className="text-lg">⏳</span>}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs sm:text-sm font-extrabold text-white truncate">
                    {p ? p.name : 'Waiting for friend...'}
                  </div>
                  <div className="text-[10px] font-bold flex flex-wrap items-center gap-1" style={{ color: meta.lightHex }}>
                    <span>{meta.name}</span>
                    {p?.isHost && <span className="text-amber-300">• Host</span>}
                    {p?.isMicOn && <span className="text-emerald-300">• 🎙️</span>}
                    {room.challengeMode && p && (
                      <span className="text-amber-200">• ⚔️ 🪙{(p.stakeCoins || 0).toLocaleString()}</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Live Local Camera Preview for Video Call Rooms */}
        {room.roomType === 'video' && localVideoStream && isCameraOn && (
          <div className="mb-4 rounded-2xl overflow-hidden border-2 border-sky-400/60 bg-slate-950 h-36 relative flex items-center justify-center">
            <video
              ref={previewVideoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover scale-x-[-1]"
            />
            <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-slate-950/75 text-[10px] font-bold text-sky-300">
              Your Camera Preview
            </span>
          </div>
        )}

        {/* Mic / Camera Permission Warning */}
        {(micError || cameraError) && (
          <div className="mb-3 px-3 py-2 rounded-xl bg-red-500/20 border border-red-400/50 text-xs font-bold text-red-200">
            {micError || cameraError}
          </div>
        )}

        {/* Mic & Camera Pre-Check + Start Actions */}
        <div className="flex flex-col sm:flex-row gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={onToggleMic}
            className={`px-4 py-3 rounded-2xl font-extrabold text-sm flex items-center justify-center gap-2 border-2 transition ${
              isMicOn
                ? 'bg-emerald-500 border-emerald-300 text-slate-950'
                : 'bg-blue-950 border-blue-400/40 text-white hover:border-amber-300'
            }`}
          >
            {isMicOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            {isMicOn ? 'Mic Ready' : 'Test Mic'}
          </button>

          {room.roomType === 'video' && onToggleCamera && (
            <button
              type="button"
              onClick={onToggleCamera}
              className={`px-4 py-3 rounded-2xl font-extrabold text-sm flex items-center justify-center gap-2 border-2 transition ${
                isCameraOn
                  ? 'bg-sky-400 border-sky-200 text-slate-950'
                  : 'bg-blue-950 border-blue-400/40 text-white hover:border-sky-300'
              }`}
            >
              {isCameraOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
              {isCameraOn ? 'Cam ON' : 'Cam OFF'}
            </button>
          )}

          {isHost || room.mode === 'online' ? (
            <div className="flex-1 flex flex-col sm:flex-row gap-2">
              {room.players.length >= 2 && (
                <button
                  type="button"
                  disabled={isStarting}
                  onClick={() => onStartMatch(false)}
                  className="flex-1 py-3 px-4 rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 disabled:opacity-65 border-2 border-yellow-100 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-1.5 shadow-lg hover:brightness-105"
                >
                  <Play className="w-4 h-4 fill-current" />
                  {isStarting
                    ? startingLabel || 'Starting...'
                    : `Start Match (${room.players.length} Friends)`}
                </button>
              )}
              {room.players.length < room.maxPlayers && !room.challengeMode && (
                <button
                  type="button"
                  disabled={isStarting}
                  onClick={() => onStartMatch(true)}
                  className={`${
                    room.players.length >= 2 ? 'sm:w-auto px-3.5 bg-blue-950 border-emerald-400/50 text-emerald-200' : 'flex-1 bg-gradient-to-b from-emerald-400 to-emerald-600 border-amber-300 text-slate-950'
                  } py-3 px-4 rounded-2xl disabled:opacity-65 border-2 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-lg hover:brightness-105`}
                >
                  <Play className="w-4 h-4 fill-current" />
                  {isStarting
                    ? startingLabel || 'Starting...'
                    : room.players.length >= 2
                      ? 'Add Bots & Start'
                      : 'Play Solo + Bots'}
                </button>
              )}
            </div>
          ) : (
            <div className="flex-1 py-3 px-4 rounded-2xl bg-blue-950/60 border border-blue-400/20 text-center text-xs font-bold text-blue-200 flex items-center justify-center">
              Waiting for host to start the match...
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
