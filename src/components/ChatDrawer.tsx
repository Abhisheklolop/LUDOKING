import React, { useEffect, useRef, useState } from 'react';
import { Send, X, Mic, MicOff, Volume2, VolumeX } from 'lucide-react';
import { COLOR_META } from '../../shared/ludoCore.js';
import type { ChatMessage } from '../types/game';
import { QUICK_CHATS } from '../types/game';
import { AvatarDisplay } from './AvatarDisplay';

interface ChatDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  onSendMessage: (text: string, quickChat?: boolean) => void;
  isMicOn: boolean;
  isSpeakerMuted: boolean;
  onToggleMic: () => void;
  onToggleSpeaker: () => void;
  micError: string | null;
  voiceSupported: boolean;
}

export const ChatDrawer: React.FC<ChatDrawerProps> = ({
  isOpen,
  onClose,
  messages,
  onSendMessage,
  isMicOn,
  isSpeakerMuted,
  onToggleMic,
  onToggleSpeaker,
  micError,
  voiceSupported,
}) => {
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isOpen, messages.length]);

  if (!isOpen) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    onSendMessage(clean, false);
    setDraft('');
  };

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full max-w-sm bg-[#072158]/95 backdrop-blur-md border-l-2 border-amber-400 shadow-2xl flex flex-col">
      {/* Header */}
      <div className="px-4 py-3 border-b border-blue-400/25 flex items-center justify-between bg-blue-950/60">
        <div>
          <h3 className="font-display text-lg font-extrabold text-amber-300">Friends Chat & Voice</h3>
          <p className="text-[11px] text-blue-200/80">Talk or text live while playing</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-8 h-8 rounded-full bg-blue-900 hover:bg-blue-800 flex items-center justify-center text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Live Voice Control Strip */}
      <div className="px-4 py-2.5 bg-blue-950/80 border-b border-blue-400/20 flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={!voiceSupported}
          onClick={onToggleMic}
          className={`flex-1 py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 border transition ${
            !voiceSupported
              ? 'bg-slate-800/60 border-slate-600 text-slate-400 cursor-not-allowed'
              : isMicOn
                ? 'bg-emerald-500 border-emerald-300 text-slate-950 shadow-lg'
                : 'bg-blue-900 border-amber-400/50 text-white hover:bg-blue-800'
          }`}
        >
          {isMicOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
          {voiceSupported ? (isMicOn ? 'Mic ON (Live)' : 'Turn Mic ON') : 'Online Mode Only'}
        </button>

        <button
          type="button"
          disabled={!voiceSupported}
          onClick={onToggleSpeaker}
          title={isSpeakerMuted ? 'Unmute friends audio' : 'Mute friends audio'}
          className={`p-2 rounded-xl border transition ${
            isSpeakerMuted
              ? 'bg-red-500/80 border-red-300 text-white'
              : 'bg-blue-900 border-blue-400/40 text-amber-300 hover:bg-blue-800'
          }`}
        >
          {isSpeakerMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
      </div>

      {micError && (
        <div className="mx-3 mt-2 px-3 py-1.5 rounded-lg bg-red-500/20 border border-red-400/50 text-[11px] text-red-200 font-semibold">
          {micError}
        </div>
      )}

      {/* Quick Chat Chips */}
      <div className="px-3 py-2 border-b border-blue-400/20 flex gap-1.5 overflow-x-auto">
        {QUICK_CHATS.map((qc) => (
          <button
            key={qc}
            type="button"
            onClick={() => onSendMessage(qc, true)}
            className="shrink-0 px-2.5 py-1 rounded-full bg-blue-900/90 hover:bg-amber-400 hover:text-slate-950 border border-blue-400/30 text-[11px] font-bold text-blue-100 transition"
          >
            {qc}
          </button>
        ))}
      </div>

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {messages.length === 0 && (
          <div className="text-center text-xs text-blue-200/60 mt-10">
            No messages yet. Say hi to your friends!
          </div>
        )}
        {messages.map((m) =>
          m.system ? (
            <div key={m.id} className="text-center">
              <span className="inline-block px-3 py-1 rounded-full bg-blue-950/80 border border-blue-400/20 text-[11px] text-blue-200 font-semibold">
                {m.text}
              </span>
            </div>
          ) : (
            <div key={m.id} className="flex items-start gap-2">
              <div
                className="w-7 h-7 rounded-full flex items-center justify-center overflow-hidden shrink-0 border"
                style={{
                  backgroundColor: '#0c2d73',
                  borderColor: m.color ? COLOR_META[m.color].hex : '#fbbf24',
                }}
              >
                <AvatarDisplay avatar={m.avatar || '😎'} alt={m.senderName} emojiClassName="text-sm" />
              </div>
              <div className="flex-1 bg-blue-900/70 border border-blue-400/20 rounded-2xl rounded-tl-none px-3 py-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-[11px] font-extrabold"
                    style={{ color: m.color ? COLOR_META[m.color].lightHex : '#fde047' }}
                  >
                    {m.senderName}
                  </span>
                  <span className="text-[9px] text-blue-300/60">
                    {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-white font-medium break-words mt-0.5">{m.text}</p>
              </div>
            </div>
          )
        )}
        <div ref={endRef} />
      </div>

      {/* Input Bar */}
      <form onSubmit={submit} className="p-3 border-t border-blue-400/25 bg-blue-950/80 flex gap-2">
        <input
          type="text"
          maxLength={180}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Message friends..."
          className="flex-1 px-3.5 py-2.5 rounded-xl bg-blue-900/80 border border-blue-400/40 text-sm text-white placeholder-blue-300/50 focus:outline-none focus:border-amber-300"
        />
        <button
          type="submit"
          className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold flex items-center justify-center transition"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
