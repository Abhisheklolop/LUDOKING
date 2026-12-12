import React, { useMemo, useState } from 'react';
import { Check, Crown, Lock, Sparkles, X } from 'lucide-react';
import { AVATAR_RARITY_META, STARTER_AVATARS } from '../../shared/avatarCatalog.js';
import type { AvatarCatalogItem, PlayerProfile } from '../utils/retentionStore';
import { AvatarDisplay } from './AvatarDisplay';

interface AvatarStoreModalProps {
  profile: PlayerProfile;
  avatars: AvatarCatalogItem[];
  onBuyAvatar: (avatarId: string) => Promise<{ ok: boolean; error?: string }>;
  onEquipAvatar: (opts: { avatarId?: string; starterEmoji?: string }) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

type CategoryFilter = 'all' | 'basic' | 'rare' | 'epic' | 'legendary';

export const AvatarStoreModal: React.FC<AvatarStoreModalProps> = ({
  profile,
  avatars,
  onBuyAvatar,
  onEquipAvatar,
  onClose,
}) => {
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [confirmItem, setConfirmItem] = useState<AvatarCatalogItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const ownedSet = useMemo(() => new Set(profile.ownedAvatars || []), [profile.ownedAvatars]);
  const enabledAvatars = useMemo(() => avatars.filter((a) => a.enabled), [avatars]);

  const filtered = useMemo(
    () => (filter === 'all' ? enabledAvatars : enabledAvatars.filter((a) => a.category === filter)),
    [enabledAvatars, filter]
  );

  const ownedPremium = filtered.filter((a) => ownedSet.has(a.id));
  const storeUnowned = filtered.filter((a) => !ownedSet.has(a.id));

  const handleConfirmPurchase = async () => {
    if (!confirmItem || busyId) return;
    setBusyId(confirmItem.id);
    setFeedback(null);
    const res = await onBuyAvatar(confirmItem.id);
    setBusyId(null);
    if (res.ok) {
      setFeedback({ ok: true, text: `Purchased & equipped ${confirmItem.name}!` });
      setConfirmItem(null);
    } else {
      setFeedback({ ok: false, text: res.error || 'Purchase failed.' });
      setConfirmItem(null);
    }
  };

  const handleEquip = async (opts: { avatarId?: string; starterEmoji?: string; label: string }) => {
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

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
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
              <Crown className="w-6 h-6" /> Premium Avatar Store
            </h3>
            <p className="text-[11px] text-blue-200/80">
              Buy once with coins & switch anytime across rooms and leaderboards.
            </p>
          </div>
          <div className="px-3.5 py-1.5 rounded-2xl bg-blue-950/90 border border-amber-400/50 text-sm font-extrabold text-amber-300 flex items-center gap-1.5">
            <span>🪙</span>
            <span>{profile.coins.toLocaleString()}</span>
          </div>
        </div>

        {/* Feedback Banner */}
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

        {/* Purchase Confirmation Banner */}
        {confirmItem && (
          <div className="mb-3 p-3.5 rounded-2xl bg-amber-400/15 border-2 border-amber-300 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full border-2 border-amber-300 bg-blue-950 flex items-center justify-center overflow-hidden shrink-0">
                <AvatarDisplay avatar={confirmItem.image} alt={confirmItem.name} emojiClassName="text-2xl" />
              </div>
              <div>
                <div className="text-xs font-extrabold text-amber-300 uppercase">Confirm Purchase</div>
                <div className="text-sm font-extrabold text-white">
                  Unlock {confirmItem.name} for 🪙 {confirmItem.price.toLocaleString()}?
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmItem(null)}
                className="px-3 py-1.5 rounded-xl bg-blue-950 text-blue-200 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === confirmItem.id}
                onClick={handleConfirmPurchase}
                className="px-4 py-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-extrabold shadow"
              >
                {busyId === confirmItem.id ? 'Buying...' : 'Confirm Buy'}
              </button>
            </div>
          </div>
        )}

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap gap-1.5 mb-3">
          {([
            { id: 'all', label: 'All Tiers' },
            { id: 'basic', label: 'Basic (1k–2k)' },
            { id: 'rare', label: 'Rare (3k–4k)' },
            { id: 'epic', label: 'Epic (5k–7k)' },
            { id: 'legendary', label: 'Legendary (8k–10k)' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition ${
                filter === tab.id
                  ? 'bg-amber-400 text-slate-950 border-yellow-100'
                  : 'bg-blue-950/70 text-blue-200 border-blue-400/25 hover:border-amber-300/60'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Scrollable Store Body */}
        <div className="overflow-y-auto space-y-5 pr-1">
          {/* OWNED SECTION (Premium + Starter Free) */}
          <section>
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-300 mb-2 flex items-center gap-1.5">
              <Check className="w-4 h-4" /> Your Owned Avatars ({ownedPremium.length} Premium + Free Starters)
            </h4>

            {ownedPremium.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 mb-3">
                {ownedPremium.map((av) => {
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
                        onClick={() => handleEquip({ avatarId: av.id, label: av.name })}
                        className={`w-full py-1.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1 ${
                          isEquipped
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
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

            {/* Free Starter Avatars Row */}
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
                      onClick={() => handleEquip({ starterEmoji: em, label: em })}
                      className={`w-9 h-9 rounded-xl flex items-center justify-center text-xl border-2 transition ${
                        isEquipped
                          ? 'border-emerald-300 bg-emerald-500/25 scale-105'
                          : 'border-blue-400/30 bg-blue-950 hover:border-amber-300'
                      }`}
                      title={isEquipped ? 'Equipped' : `Equip ${em}`}
                    >
                      {em}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* UNOWNED / SHOP SECTION */}
          <section>
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-amber-300 mb-2 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" /> Store Catalog ({storeUnowned.length} Available)
            </h4>
            {storeUnowned.length === 0 ? (
              <div className="text-xs text-blue-200/80 bg-blue-950/60 rounded-2xl p-4 text-center">
                You already own all avatars in this category! 👑
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {storeUnowned.map((av) => {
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
                          setConfirmItem(av);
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
    </div>
  );
};
