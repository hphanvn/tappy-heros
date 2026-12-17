/**
 * Rewards — curvy 3-destination road, running boy, pin detail popup + affiliate.
 * Multi-kid (max 4): local selection + ?child= deep link, per-kid milestones & points.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { MilestoneReward } from '../../domain/entities/MilestoneReward.js';
import { ChildProfile, MAX_HOUSEHOLD_CHILDREN } from '../../domain/entities/ChildProfile.js';
import {
  createCoachLlmProvider,
  isCoachLlmConfigured,
} from '../../domain/coach/createCoachPlanner.js';
import {
  refreshRewardAffiliate,
  suggestRewardItems,
  type RewardItemSuggestion,
} from '../../domain/coach/RewardSuggestService.js';
import { buildRoadFocusWindow } from '../../domain/coach/RewardRoadFocus.js';
import {
  loadMilestonesForChild,
  persistMilestones,
} from '../../domain/coach/MilestonePersistence.js';
import {
  resolveRewardChildId,
  rewardKidsRoster,
} from '../../domain/coach/rewardKidsRoster.js';
import { RewardRoadMap } from '../rewards/RewardRoadMap.js';
import { RewardDestinationPopup } from '../rewards/RewardDestinationPopup.js';
import { ChildHeroAvatar } from './ChildHeroAvatar.js';
import { ChildSelectChip } from './ChildSelectChip.js';
import { ChildAvatarStack } from './ChildAvatarStack.js';
import { confirmDangerousAction } from '../../lib/confirmDangerousAction.js';
import { useI18n } from '../../i18n/index.js';

interface MilestonesTabProps {
  childrenList: ChildProfile[];
  /** Per-kid quest-point balances (ledger cache). */
  pointsByChildId?: Record<string, number>;
  /** App-level selected child — used when URL has no ?child=. */
  preferredChildId?: string | null;
  /** After local persist — bump companion sync / keep App milestones in sync. */
  onMilestonesChanged?: (childId: string, milestones: MilestoneReward[]) => void;
}

export const MilestonesTab: React.FC<MilestonesTabProps> = ({
  childrenList,
  pointsByChildId = {},
  preferredChildId = null,
  onMilestonesChanged,
}) => {
  const navigate = useNavigate();
  const { t, locale } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedChildId = searchParams.get('child') ?? '';

  const kids = useMemo(
    () => rewardKidsRoster(childrenList, MAX_HOUSEHOLD_CHILDREN),
    [childrenList]
  );

  const initialChildId = resolveRewardChildId(kids, requestedChildId, preferredChildId);
  const [childId, setChildId] = useState(initialChildId);

  const child = kids.find((c) => c.id === childId) ?? kids[0] ?? null;

  const [milestones, setMilestones] = useState<MilestoneReward[]>(() =>
    child ? loadMilestonesForChild(child.id) : []
  );
  const [popupId, setPopupId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [suggestions, setSuggestions] = useState<RewardItemSuggestion[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  const [savingLink, setSavingLink] = useState(false);
  const [claimFlash, setClaimFlash] = useState<string | null>(null);

  // Home / deep links can open Rewards for a specific kid via ?child=
  useEffect(() => {
    if (!requestedChildId) return;
    if (kids.some((c) => c.id === requestedChildId) && requestedChildId !== childId) {
      setChildId(requestedChildId);
    }
  }, [requestedChildId, kids, childId]);

  useEffect(() => {
    if (!kids.some((c) => c.id === childId) && kids[0]) {
      setChildId(kids[0].id);
    }
  }, [kids, childId]);

  // Reload that kid's road whenever the active child changes.
  useEffect(() => {
    if (!child) {
      setMilestones([]);
      return;
    }
    setMilestones(loadMilestonesForChild(child.id));
    setPopupId(null);
    setEditingId(null);
    setSuggestions([]);
  }, [child?.id]);

  const selectChild = useCallback(
    (id: string) => {
      setChildId(id);
      const next = new URLSearchParams(searchParams);
      next.set('child', id);
      setSearchParams(next, { replace: true });
      setPopupId(null);
      setEditingId(null);
      setSuggestions([]);
    },
    [searchParams, setSearchParams]
  );

  const balance = child ? (pointsByChildId[child.id] ?? 0) : 0;
  const focus = useMemo(
    () => buildRoadFocusWindow(milestones, balance),
    [milestones, balance]
  );

  const commitMilestones = useCallback(
    (next: MilestoneReward[]) => {
      if (!child) return;
      setMilestones(next);
      persistMilestones(child.id, next);
      onMilestonesChanged?.(child.id, next);
    },
    [child, onMilestonesChanged]
  );

  const popupMs =
    focus.focused.find((m) => m.milestoneId === popupId) ??
    milestones.find((m) => m.milestoneId === popupId) ??
    null;

  const openPin = (milestoneId: string) => {
    setPopupId(milestoneId);
    setEditingId(null);
    setSuggestions([]);
  };

  const openEditor = (ms: MilestoneReward) => {
    confirmDangerousAction(t('rewards.gateEditGift'), () => {
      setEditingId(ms.milestoneId);
      setDraftTitle(ms.physicalRewardTitle);
      setSuggestions([]);
      setPopupId(ms.milestoneId);
    });
  };

  const runSuggest = async (ms: MilestoneReward) => {
    if (!child) return;
    setSuggesting(true);
    try {
      const llm = isCoachLlmConfigured() ? createCoachLlmProvider() : null;
      const list = await suggestRewardItems({
        tier: ms.tier,
        ageBracket: child.ageBracket,
        childName: child.localNickname,
        pointThreshold: ms.pointThreshold,
        currentTitle: draftTitle || ms.physicalRewardTitle,
        llm,
        count: 4,
        locale,
      });
      setSuggestions(list);
    } finally {
      setSuggesting(false);
    }
  };

  const saveEdit = async (ms: MilestoneReward) => {
    if (!child) return;
    const title = draftTitle.trim();
    if (!title || savingLink) return;

    // Picked a loaded suggestion — use its link as-is.
    const match = suggestions.find((s) => s.title === title);
    if (match) {
      const next = milestones.map((m) => {
        if (m.milestoneId !== ms.milestoneId) return m;
        m.updateAffiliateTarget(
          title,
          match.affiliateAsin,
          match.affiliateUrl,
          match.budgetHintCents
        );
        return new MilestoneReward({
          milestoneId: m.milestoneId,
          childId: m.childId,
          pointThreshold: m.pointThreshold,
          tier: m.tier,
          virtualReward: m.virtualReward,
          physicalRewardTitle: m.physicalRewardTitle,
          affiliateAsin: m.affiliateAsin,
          affiliateUrl: m.affiliateUrl,
          targetPriceCents: m.targetPriceCents,
          isClaimed: m.isClaimed,
          claimedAt: m.claimedAt,
        });
      });
      commitMilestones(next);
      setEditingId(null);
      return;
    }

    // Title unchanged — keep the existing browse link.
    if (
      title === ms.physicalRewardTitle.trim() &&
      (ms.affiliateUrl || ms.affiliateAsin)
    ) {
      setEditingId(null);
      return;
    }

    // Renamed / custom gift — AI (or catalog/rules) refreshes the browse link.
    setSavingLink(true);
    try {
      const llm = isCoachLlmConfigured() ? createCoachLlmProvider() : null;
      const refreshed = await refreshRewardAffiliate({
        title,
        tier: ms.tier,
        ageBracket: child.ageBracket,
        childName: child.localNickname,
        pointThreshold: ms.pointThreshold,
        llm,
      });
      const next = milestones.map((m) => {
        if (m.milestoneId !== ms.milestoneId) return m;
        m.updateAffiliateTarget(
          title,
          refreshed.affiliateAsin,
          refreshed.affiliateUrl,
          refreshed.budgetHintCents ?? m.targetPriceCents
        );
        return new MilestoneReward({
          milestoneId: m.milestoneId,
          childId: m.childId,
          pointThreshold: m.pointThreshold,
          tier: m.tier,
          virtualReward: m.virtualReward,
          physicalRewardTitle: m.physicalRewardTitle,
          affiliateAsin: m.affiliateAsin,
          affiliateUrl: m.affiliateUrl,
          targetPriceCents: m.targetPriceCents,
          isClaimed: m.isClaimed,
          claimedAt: m.claimedAt,
        });
      });
      commitMilestones(next);
      setEditingId(null);
    } finally {
      setSavingLink(false);
    }
  };

  const handleClaim = (ms: MilestoneReward) => {
    confirmDangerousAction(t('rewards.gateMarkReached'), () => {
      const next = milestones.map((m) => {
        if (m.milestoneId !== ms.milestoneId) return m;
        m.claim();
        return new MilestoneReward({
          milestoneId: m.milestoneId,
          childId: m.childId,
          pointThreshold: m.pointThreshold,
          tier: m.tier,
          virtualReward: m.virtualReward,
          physicalRewardTitle: m.physicalRewardTitle,
          affiliateAsin: m.affiliateAsin,
          affiliateUrl: m.affiliateUrl,
          targetPriceCents: m.targetPriceCents,
          isClaimed: true,
          claimedAt: Date.now(),
        });
      });
      commitMilestones(next);
      setClaimFlash(ms.milestoneId);
      window.setTimeout(() => setClaimFlash(null), 2800);
    });
  };

  if (kids.length === 0) {
    return (
      <div className="space-y-4 animate-forge-rise rounded-4xl forge-featured p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-vibrant-mint">
          {t('rewards.title')}
        </p>
        <h2 className="text-[2.05rem] font-extrabold tracking-[-0.045em] text-cream-ink leading-none">
          {t('rewards.familyGifts')}
        </h2>
        <p className="text-sm text-cream-inkSoft pt-1">{t('rewards.emptyBody')}</p>
        <button
          type="button"
          onClick={() => navigate('/children')}
          className="forge-press forge-btn-solid inline-flex items-center gap-2 px-5 py-3 text-sm font-extrabold"
        >
          {t('rewards.addChild')}
        </button>
      </div>
    );
  }

  if (!child) return null;

  return (
    <div className="space-y-5 pb-10 forge-stagger">
      <header className="px-1 animate-forge-rise">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cream-inkSoft mb-1.5">
          {t('rewards.title')}
        </p>
        <h2 className="text-[2.15rem] font-extrabold tracking-[-0.045em] text-cream-ink leading-none">
          {t('rewards.familyGifts')}
        </h2>
        <div className="mt-3 flex items-center gap-3">
          <ChildHeroAvatar
            heroSlug={child.activeHeroSlug}
            avatarDataUrl={child.avatarDataUrl}
            stage={1}
            fallbackLetter={child.localNickname.charAt(0)}
            className="w-12 h-12 rounded-2xl shadow-forge"
          />
          <p className="text-sm text-cream-inkSoft leading-relaxed max-w-sm">
            {t('rewards.intro', { name: child.localNickname })}
          </p>
        </div>
        {kids.length > 1 ? (
          <div
            className="flex gap-2 overflow-x-auto pt-3 pb-0.5"
            role="tablist"
            aria-label={t('common.chooseChild')}
          >
            {kids.map((c) => (
              <ChildSelectChip
                key={c.id}
                child={c}
                selected={c.id === child.id}
                onClick={() => selectChild(c.id)}
              />
            ))}
          </div>
        ) : null}
      </header>

      <section className="animate-forge-rise rounded-4xl forge-featured p-5 space-y-3">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0 space-y-2">
            {kids.length > 1 ? (
              <div className="flex items-center gap-2.5 min-w-0">
                <ChildAvatarStack
                  childrenList={kids}
                  selectedId={child.id}
                  onSelect={selectChild}
                />
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-vibrant-mint truncate">
                  {t('rewards.cycleProgress')}
                </p>
              </div>
            ) : (
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-vibrant-mint">
                {t('rewards.cycleProgress')}
              </p>
            )}
            <p className="text-2xl font-extrabold text-cream-ink tabular-nums tracking-tight">
              {balance.toLocaleString()}
              <span className="text-sm font-bold text-cream-inkSoft"> {t('common.pts')}</span>
            </p>
          </div>
          <p className="text-xs font-semibold text-cream-inkSoft text-right max-w-[11rem] leading-snug">
            {focus.pointsToPrimary > 0
              ? t('rewards.toNextGift', { points: focus.pointsToPrimary.toLocaleString() })
              : t('rewards.destinationOpen')}
          </p>
        </div>
        <div className="forge-progress" aria-hidden>
          <span style={{ width: `${Math.min(100, Math.round((balance / 100000) * 100))}%` }} />
        </div>
      </section>

      <section className="animate-forge-rise rounded-4xl forge-surface px-3 pt-5 pb-4 space-y-1 overflow-hidden">
        <div className="px-2 flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-cream-inkSoft">
              {t('rewards.nearbyDestinations')}
            </p>
            <h3 className="text-lg font-extrabold text-cream-ink tracking-tight mt-0.5">
              {t('rewards.onTheRoad')}
            </h3>
          </div>
          <span className="text-xs font-bold uppercase tracking-[0.12em] text-cream-inkSoft rounded-xl bg-cream-lavender px-2.5 py-1.5">
            {t('rewards.trailClosest')}
          </span>
        </div>
        <RewardRoadMap
          focus={focus}
          balance={balance}
          childName={child.localNickname}
          avatarDataUrl={child.avatarDataUrl}
          heroSlug={child.activeHeroSlug}
          selectedId={popupId}
          onSelect={openPin}
        />
      </section>

      {popupMs && (
        <RewardDestinationPopup
          ms={popupMs}
          balance={balance}
          open={Boolean(popupId)}
          onClose={() => {
            setPopupId(null);
            setEditingId(null);
          }}
          isEditing={editingId === popupMs.milestoneId}
          draftTitle={draftTitle}
          suggestions={suggestions}
          suggesting={suggesting}
          claimFlash={claimFlash === popupMs.milestoneId}
          onDraftChange={setDraftTitle}
          onStartEdit={() => openEditor(popupMs)}
          onCancelEdit={() => setEditingId(null)}
          onSaveEdit={() => void saveEdit(popupMs)}
          onSuggest={() => void runSuggest(popupMs)}
          onPickSuggestion={(s) => setDraftTitle(s.title)}
          savingLink={savingLink}
          onApplyAffiliate={(patch) => {
            const next = milestones.map((m) => {
              if (m.milestoneId !== popupMs.milestoneId) return m;
              m.updateAffiliateTarget(
                patch.physicalRewardTitle,
                patch.affiliateAsin,
                patch.affiliateUrl,
                patch.targetPriceCents
              );
              return new MilestoneReward({
                milestoneId: m.milestoneId,
                childId: m.childId,
                pointThreshold: m.pointThreshold,
                tier: m.tier,
                virtualReward: m.virtualReward,
                physicalRewardTitle: m.physicalRewardTitle,
                affiliateAsin: m.affiliateAsin,
                affiliateUrl: m.affiliateUrl,
                targetPriceCents: m.targetPriceCents,
                isClaimed: m.isClaimed,
                claimedAt: m.claimedAt,
              });
            });
            commitMilestones(next);
            setDraftTitle(patch.physicalRewardTitle);
            setEditingId(null);
          }}
          onClaim={() => handleClaim(popupMs)}
        />
      )}
    </div>
  );
};
