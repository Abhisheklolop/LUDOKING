import React, { useMemo, useState } from 'react';
import { Check, Crown, Lock, ShoppingBag, Sparkles, Volume2, X } from 'lucide-react';
import { AVATAR_RARITY_META, STARTER_AVATARS } from '../../shared/avatarCatalog.js';
import {
  DEFAULT_SNAKES_THEME_ID,
  DEFAULT_THEME_ID,
  THEME_RARITY_META,
  isDefaultFreeTheme,
} from '../../shared/themeCatalog.js';
import {
  BOARD_THEMES,
  type AvatarCatalogItem,
  type PlayerProfile,
  type ThemeCatalogItem,
} from '../utils/retentionStore';
import { getArenaThemeVisuals } from '../utils/themeStyles';
import { soundEngine } from '../utils/soundEngine';
import { AvatarDisplay } from './AvatarDisplay';

export type StoreSectionTab = 'avatars' | 'ludo_themes' | 'snakes_themes';

interface StoreModalProps {
  initialTab?: StoreSectionTab;
  profile: PlayerProfile;
  avatars: AvatarCatalogItem[];
  themes: ThemeCatalogItem[];
  onBuyAvatar: (avatarId: string) => Promise<{ ok: boolean; error?: string }>;
  onEquipAvatar: (opts: { avatarId?: string; starterEmoji?: string }) => Promise<{ ok: boolean; error?: string }>;
  onBuyTheme: (themeId: string) => Promise<{ ok: boolean; error?: string }>;
  onEquipTheme: (themeId: string) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

type AvatarCategoryFilter = 'all' | 'basic' | 'rare' | 'epic' | 'legendary';

export const StoreModal: React.FC<StoreModalProps> = ({
  initialTab = 'avatars',
  profile,
  avatars,
  themes,
  onBuyAvatar,
  onEquipAvatar,
  onBuyTheme,
  onEquipTheme,
  onClose,
}) => {
  const [section, setSection] = useState<StoreSectionTab>(initialTab);
  const [avatarFilter, setAvatarFilter] = useState<AvatarCategoryFilter>('all');
  const [confirmAvatar, setConfirmAvatar] = useState<AvatarCatalogItem | null>(null);
  const [confirmThemeId, setConfirmThemeId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const ownedAvatarSet = useMemo(() => new Set(profile.ownedAvatars || []), [profile.ownedAvatars]);
  const enabledAvatars = useMemo(() => avatars.filter((a) => a.enabled), [avatars]);
  const filteredAvatars = useMemo(
    () => (avatarFilter === 'all' ? enabledAvatars : enabledAvatars.filter((a) => a.category === avatarFilter)),
    [avatarFilter, enabledAvatars]
  );
  const ownedPremiumAvatars = filteredAvatars.filter((a) => ownedAvatarSet.has(a.id));
  const storeUnownedAvatars = filteredAvatars.filter((a) => !ownedAvatarSet.has(a.id));

  const fullCatalog = themes && themes.length > 0 ? themes : BOARD_THEMES;
  const visibleThemes = useMemo(() => {
    const wantSnakes = section === 'snakes_themes';
    return fullCatalog.filter((t) =>
      wantSnakes
        ? t.gameType === 'snakes' || t.id.startsWith('snakes_')
        : t.gameType !== 'snakes' && !t.id.startsWith('snakes_')
    );
  }, [fullCatalog, section]);

  const previewThemeSound = (themeId: string) => {
    const prev = soundEngine.themeId;
    soundEngine.setTheme(themeId);
    soundEngine.playThemeEquip();
    window.setTimeout(() => {
      soundEngine.setTheme(prev);
    }, 350);
  };

  const handleConfirmAvatarPurchase = async () => {
    if (!confirmAvatar || busyId) return;
    setBusyId(confirmAvatar.id);
    setFeedback(null);
    const res = await onBuyAvatar(confirmAvatar.id);
    setBusyId(null);
    if (res.ok) {
      setFeedback({ ok: true, text: `Purchased & equipped ${confirmAvatar.name}!` });
      setConfirmAvatar(null);
    } else {
      setFeedback({ ok: false, text: res.error || 'Purchase failed.' });
      setConfirmAvatar(null);
    }
  };

  const handleEquipAvatarClick = async (opts: { avatarId?: string; starterEmoji?: string; label: string }) => {
    if (busyId) return;
    setBusyId(opts.avatarId || opts.starterEmoji || 'equip');
    setFeedback(null);
    const res = await onEquipAvatar({ avatarId: opts.avatarId, starterEmoji: opts.starterEmoji });
    setBusyId(null);
    if (res.ok) {
      setFeedback({ ok: true, text: `Equipped ${opts.label}!` });
    } else {
      setFeedback({ ok: false, text: res.error || 'Could not equip avatar.' });
    }
  };

  const handleBuyThemeClick = async (t: ThemeCatalogItem) => {
    if (busyId) return;
    if (profile.coins < t.price) {
      setFeedback({
        ok: false,
        text: `Not enough coins for ${t.name}! Need ${t.price.toLocaleString()} coins.`,
      });
      return;
    }
    if (confirmThemeId !== t.id) {
      setConfirmThemeId(t.id);
      setFeedback(null);
      return;
    }
    setBusyId(t.id);
    setFeedback(null);
    const res = await onBuyTheme(t.id);
    setBusyId(null);
    setConfirmThemeId(null);
    if (res.ok) {
      previewThemeSound(t.id);
      setFeedback({ ok: true, text: `Unlocked & equipped ${t.name}!` });
    } else {
      setFeedback({ ok: false, text: res.error || 'Could not purchase theme.' });
    }
  };

  const handleEquipThemeClick = async (t: ThemeCatalogItem) => {
    if (busyId) return;
    setBusyId(t.id);
    setConfirmThemeId(null);
    setFeedback(null);
    const res = await onEquipTheme(t.id);
    setBusyId(null);
    if (res.ok) {
      previewThemeSound(t.id);
      setFeedback({ ok: true, text: `${t.name} is now active!` });
    } else {
      setFeedback({ ok: false, text: res.error || 'Could not switch theme.' });
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-2xl rounded-3xl ludo-pod-frame p-4 sm:p-6 relative max-h-[92dvh] flex flex-col">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-blue-950 text-blue-200 hover:text-white flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pr-10 mb-3">
          <div>
            <h3 className="font-display text-xl sm:text-2xl font-extrabold text-amber-300 flex items-center gap-2">
              <ShoppingBag className="w-6 h-6" /> Royal Store
            </h3>
            <p className="text-[11px] text-blue-200/80">
              Switch between Avatars, Ludo Themes, and Snakes &amp; Ladders Themes
            </p>
          </div>
          <div className="px-3.5 py-1.5 rounded-2xl bg-blue-950/90 border border-amber-400/50 text-sm font-extrabold text-amber-300 flex items-center gap-1.5">
            <span>🪙</span>
            <span>{profile.coins.toLocaleString()}</span>
          </div>
        </div>

        {/* Store Section Tabs */}
        <div className="grid grid-cols-3 gap-2 mb-3">
          {(
            [
              { id: 'avatars', label: '👑 Avatars' },
              { id: 'ludo_themes', label: '🎲 Ludo Themes' },
              { id: 'snakes_themes', label: '🐍 Snakes Themes' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSection(item.id);
                setFeedback(null);
                setConfirmAvatar(null);
                setConfirmThemeId(null);
              }}
              className={`py-2 px-2 rounded-xl text-xs font-extrabold border-2 transition ${
                section === item.id
                  ? 'bg-amber-400 text-slate-950 border-yellow-100 shadow-lg'
                  : 'bg-blue-950/80 text-blue-100 border-blue-400/30 hover:border-amber-300/60'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {feedback && (
          <div
            className={`mb-3 px-3.5 py-2 rounded-xl text-xs font-extrabold border ${
              feedback.ok
                ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                : 'bg-red-500/20 border-red-400/60 text-red-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* AVATARS SECTION */}
        {section === 'avatars' ? (
          <div className="flex flex-col min-h-0 flex-1">
            {confirmAvatar && (
              <div className="mb-3 p-3.5 rounded-2xl bg-amber-400/15 border-2 border-amber-300 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full border-2 border-amber-300 bg-blue-950 flex items-center justify-center overflow-hidden shrink-0">
                    <AvatarDisplay avatar={confirmAvatar.image} alt={confirmAvatar.name} emojiClassName="text-2xl" />
                  </div>
                  <div>
                    <div className="text-xs font-extrabold text-amber-300 uppercase">Confirm Purchase</div>
                    <div className="text-sm font-extrabold text-white">
                      Unlock {confirmAvatar.name} for 🪙 {confirmAvatar.price.toLocaleString()}?
                    </div>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmAvatar(null)}
                    className="px-3 py-1.5 rounded-xl bg-blue-950 text-blue-200 text-xs font-bold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busyId === confirmAvatar.id}
                    onClick={handleConfirmAvatarPurchase}
                    className="px-4 py-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-extrabold shadow"
                  >
                    {busyId === confirmAvatar.id ? 'Buying...' : 'Confirm Buy'}
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5 mb-3">
              {(
                [
                  { id: 'all', label: 'All Tiers' },
                  { id: 'basic', label: 'Basic (1k–2k)' },
                  { id: 'rare', label: 'Rare (3k–4k)' },
                  { id: 'epic', label: 'Epic (5k–7k)' },
                  { id: 'legendary', label: 'Legendary (8k–10k)' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAvatarFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold border transition ${
                    avatarFilter === tab.id
                      ? 'bg-sky-400 text-slate-950 border-sky-100'
                      : 'bg-blue-950/70 text-blue-200 border-blue-400/25 hover:border-amber-300/60'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="overflow-y-auto space-y-5 pr-1 flex-1">
              <section>
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-300 mb-2 flex items-center gap-1.5">
                  <Check className="w-4 h-4" /> Your Owned Avatars ({ownedPremiumAvatars.length} Premium + Free Starters)
                </h4>

                {ownedPremiumAvatars.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 mb-3">
                    {ownedPremiumAvatars.map((av) => {
                      const isEquipped = profile.equippedAvatarId === av.id || profile.avatar === av.image;
                      const meta = AVATAR_RARITY_META[av.category] || AVATAR_RARITY_META.basic;
                      return (
                        <div
                          key={av.id}
                          className={`rounded-2xl p-3 border flex flex-col items-center text-center gap-2 ${
                            isEquipped
                              ? 'bg-emerald-500/15 border-emerald-300 shadow-lg'
                              : 'bg-blue-950/75 border-blue-400/30'
                          }`}
                        >
                          <div className="w-14 h-14 rounded-full border-2 border-amber-300 bg-blue-900 flex items-center justify-center overflow-hidden">
                            <AvatarDisplay avatar={av.image} alt={av.name} emojiClassName="text-3xl" />
                          </div>
                          <div>
                            <span
                              className="inline-block text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-full mb-1"
                              style={{ backgroundColor: meta.badgeBg, color: meta.badgeText }}
                            >
                              {meta.label}
                            </span>
                            <div className="text-xs font-extrabold text-white">{av.name}</div>
                          </div>
                          <button
                            type="button"
                            disabled={isEquipped || Boolean(busyId)}
                            onClick={() => handleEquipAvatarClick({ avatarId: av.id, label: av.name })}
                            className={`w-full py-1.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1 ${
                              isEquipped ? 'bg-emerald-500 text-slate-950' : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                            }`}
                          >
                            {isEquipped ? (
                              <>
                                <Check className="w-3.5 h-3.5" /> Equipped
                              </>
                            ) : (
                              'Equip'
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="rounded-2xl bg-blue-950/60 border border-blue-400/25 p-2.5">
                  <div className="text-[10px] font-bold uppercase text-blue-200/80 mb-1.5">
                    Free Starter Avatars (Switch Anytime)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {STARTER_AVATARS.map((em) => {
                      const isEquipped = !profile.equippedAvatarId && profile.avatar === em;
                      return (
                        <button
                          key={em}
                          type="button"
                          disabled={isEquipped || Boolean(busyId)}
                          onClick={() => handleEquipAvatarClick({ starterEmoji: em, label: em })}
                          className={`w-9 h-9 rounded-xl flex items-center justify-center text-xl border-2 transition ${
                            isEquipped
                              ? 'border-emerald-300 bg-emerald-500/25 scale-105'
                              : 'border-blue-400/30 bg-blue-950 hover:border-amber-300'
                          }`}
                        >
                          {em}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              <section>
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-amber-300 mb-2 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" /> Store Catalog ({storeUnownedAvatars.length} Available)
                </h4>
                {storeUnownedAvatars.length === 0 ? (
                  <div className="text-xs text-blue-200/80 bg-blue-950/60 rounded-2xl p-4 text-center">
                    You already own all avatars in this category! 👑
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {storeUnownedAvatars.map((av) => {
                      const canAfford = profile.coins >= av.price;
                      const meta = AVATAR_RARITY_META[av.category] || AVATAR_RARITY_META.basic;
                      return (
                        <div
                          key={av.id}
                          className="rounded-2xl p-3 bg-blue-950/80 border border-blue-400/30 flex flex-col items-center text-center gap-2"
                        >
                          <div className="w-14 h-14 rounded-full border-2 border-amber-300/70 bg-blue-900 flex items-center justify-center overflow-hidden">
                            <AvatarDisplay avatar={av.image} alt={av.name} emojiClassName="text-3xl" />
                          </div>
                          <div>
                            <span
                              className="inline-block text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-full mb-1"
                              style={{ backgroundColor: meta.badgeBg, color: meta.badgeText }}
                            >
                              {meta.label}
                            </span>
                            <div className="text-xs font-extrabold text-white">{av.name}</div>
                            <div className="text-xs font-black text-amber-300 mt-0.5">
                              🪙 {av.price.toLocaleString()}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={!canAfford || Boolean(busyId)}
                            onClick={() => {
                              setFeedback(null);
                              setConfirmAvatar(av);
                            }}
                            className={`w-full py-1.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1 transition ${
                              canAfford
                                ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-slate-950 hover:brightness-105 shadow'
                                : 'bg-slate-800/80 text-slate-400 border border-slate-600/40 cursor-not-allowed'
                            }`}
                          >
                            {canAfford ? (
                              'Buy'
                            ) : (
                              <>
                                <Lock className="w-3 h-3" /> Need {(av.price - profile.coins).toLocaleString()}
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </div>
        ) : (
          /* LUDO & SNAKES THEME SHOP SECTIONS */
          <div className="overflow-y-auto space-y-3 pr-1 flex-1">
            <p className="text-xs text-blue-100/80">
              {section === 'snakes_themes'
                ? 'Unlock realistic themed Snakes & Ladders boards (5 custom arenas inspired by Ludo Royal). Friends joining your match see your theme automatically!'
                : 'Classic Royal stays free for everyone. Unlock any custom Ludo arena theme — friends joining your room play inside your theme automatically!'}
            </p>
            {visibleThemes.map((t) => {
              const isSnakes = section === 'snakes_themes';
              const isFreeDefault = isDefaultFreeTheme(t.id) || t.price === 0;
              const unlocked = isFreeDefault || profile.unlockedThemes.includes(t.id);
              const activeTheme = isSnakes
                ? profile.snakesTheme || DEFAULT_SNAKES_THEME_ID
                : profile.boardTheme || DEFAULT_THEME_ID;
              const equipped = activeTheme === t.id;
              const canAfford = profile.coins >= t.price;
              const rarity =
                THEME_RARITY_META[t.category as keyof typeof THEME_RARITY_META] || THEME_RARITY_META.classic;
              const swatch =
                Array.isArray(t.swatch) && t.swatch.length >= 4
                  ? t.swatch
                  : ['#1344a6', '#f7c331', '#dc2626', '#16a34a'];
              const vis = getArenaThemeVisuals(t.id, t);
              const thumb = vis.boardArtUrl || vis.backdropUrl;

              return (
                <div
                  key={t.id}
                  className={`rounded-2xl p-3.5 border transition ${
                    equipped
                      ? 'bg-blue-900/75 border-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.22)]'
                      : 'bg-blue-950/75 border-blue-400/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      {thumb ? (
                        <div
                          className="w-16 h-16 shrink-0 rounded-xl border-2 shadow-lg relative overflow-hidden"
                          style={{ borderColor: t.frameColor || t.borderColor }}
                        >
                          <img src={thumb} alt={t.name} className="w-full h-full object-cover" />
                          <span className="absolute bottom-0.5 right-0.5 text-xs drop-shadow">{t.emblem}</span>
                        </div>
                      ) : (
                        <div
                          className="w-16 h-16 shrink-0 rounded-xl border-2 p-1 grid grid-cols-2 grid-rows-2 gap-0.5 shadow-inner relative overflow-hidden"
                          style={{ borderColor: t.borderColor, backgroundColor: swatch[0] }}
                        >
                          <span className="rounded-sm" style={{ backgroundColor: swatch[1] }} />
                          <span className="rounded-sm" style={{ backgroundColor: swatch[2] }} />
                          <span className="rounded-sm" style={{ backgroundColor: swatch[3] }} />
                          <span className="rounded-sm bg-slate-900/45 flex items-center justify-center text-xs">
                            {t.emblem || (isSnakes ? '🐍' : '👑')}
                          </span>
                        </div>
                      )}

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-extrabold text-sm text-white truncate">{t.name}</span>
                          <span
                            className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider"
                            style={{ backgroundColor: rarity.badgeBg, color: rarity.badgeText }}
                          >
                            {rarity.label}
                          </span>
                          {unlocked && !isFreeDefault && (
                            <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">
                              Owned
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-blue-200/80 mt-0.5 leading-snug">{t.accent}</div>
                        <button
                          type="button"
                          onClick={() => previewThemeSound(t.id)}
                          className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-bold text-amber-300/90 hover:text-amber-200"
                        >
                          <Volume2 className="w-3 h-3" /> Preview Theme SFX
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      {equipped ? (
                        <span className="px-3 py-1.5 rounded-xl bg-emerald-500 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1 shadow">
                          <Check className="w-3.5 h-3.5" /> Active
                        </span>
                      ) : unlocked ? (
                        <button
                          type="button"
                          disabled={busyId === t.id}
                          onClick={() => handleEquipThemeClick(t)}
                          className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-extrabold transition shadow"
                        >
                          {busyId === t.id ? '...' : 'Equip'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === t.id}
                          onClick={() => handleBuyThemeClick(t)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition shadow inline-flex items-center gap-1 ${
                            confirmThemeId === t.id
                              ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 animate-pulse'
                              : canAfford
                                ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                                : 'bg-slate-700 hover:bg-slate-600 text-slate-200'
                          }`}
                        >
                          {!canAfford && <Lock className="w-3 h-3" />}
                          {busyId === t.id
                            ? 'Buying...'
                            : confirmThemeId === t.id
                              ? `Confirm 🪙 ${t.price.toLocaleString()}`
                              : `Buy 🪙 ${t.price.toLocaleString()}`}
                        </button>
                      )}
                      {confirmThemeId === t.id && (
                        <button
                          type="button"
                          onClick={() => setConfirmThemeId(null)}
                          className="text-[10px] text-blue-200/75 hover:text-white underline"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
