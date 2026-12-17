/**
 * Deterministic curriculum fallback — no LLM required.
 */

import type {
  ChildCapabilityProfile,
  GeneratedQuestDraft,
  QuestPackRequest,
  QuestPackResult,
  TraitId,
} from './types.js';
import { TRAIT_LABELS } from './types.js';

const GROWTH_TEMPLATES: Record<
  TraitId,
  Array<{ title: string; category: GeneratedQuestDraft['category']; minutes: number; points: number }>
> = {
  INITIATIVE: [
    { title: 'Micro-start: one item to the finish spot', category: 'RESPONSIBILITY', minutes: 5, points: 30 },
    { title: 'Beat the 2-minute start chime', category: 'CUSTOM', minutes: 5, points: 30 },
  ],
  CONSISTENCY: [
    { title: 'Same small job, same time tomorrow', category: 'RESPONSIBILITY', minutes: 6, points: 30 },
    { title: 'Three-day tiny streak card', category: 'CUSTOM', minutes: 5, points: 35 },
  ],
  FOCUS: [
    { title: 'Quiet island: 5 focused minutes', category: 'ACADEMIC', minutes: 8, points: 30 },
    { title: 'One-tray finish (no leave until done)', category: 'CUSTOM', minutes: 8, points: 35 },
  ],
  CARE: [
    { title: 'Soft hands: wipe one surface', category: 'HYGIENE', minutes: 6, points: 30 },
    { title: 'Care card: plant, pet, or stuffie', category: 'RESPONSIBILITY', minutes: 8, points: 35 },
  ],
  RESPONSIBILITY: [
    { title: 'Own the claim: done means done', category: 'CUSTOM', minutes: 5, points: 25 },
    { title: 'Bring it yourself: bag or band to spot', category: 'RESPONSIBILITY', minutes: 6, points: 30 },
  ],
  COURAGE: [
    { title: 'Try-the-new: one brave attempt', category: 'CUSTOM', minutes: 8, points: 40 },
    { title: 'Stretch step on a known chore', category: 'RESPONSIBILITY', minutes: 10, points: 40 },
  ],
  COOPERATION: [
    { title: 'Turn-taking helper (2 turns)', category: 'CUSTOM', minutes: 8, points: 30 },
    { title: 'Shared clear: your half / their half', category: 'RESPONSIBILITY', minutes: 10, points: 35 },
  ],
};

const STRENGTH_TEMPLATES: Record<
  TraitId,
  Array<{ title: string; category: GeneratedQuestDraft['category']; minutes: number; points: number }>
> = {
  INITIATIVE: [
    { title: 'Leader start: kick off family tidy', category: 'RESPONSIBILITY', minutes: 10, points: 45 },
  ],
  CONSISTENCY: [
    { title: 'Streak keeper: protect your streak tonight', category: 'CUSTOM', minutes: 6, points: 40 },
  ],
  FOCUS: [
    { title: 'Deep focus badge: longer quiet block', category: 'ACADEMIC', minutes: 12, points: 45 },
  ],
  CARE: [
    { title: 'Care spotlight: full care routine', category: 'HYGIENE', minutes: 10, points: 45 },
  ],
  RESPONSIBILITY: [
    { title: 'Trusted job: own a whole checklist', category: 'RESPONSIBILITY', minutes: 12, points: 45 },
  ],
  COURAGE: [
    { title: 'Boss-lite stretch: harder known quest', category: 'CUSTOM', minutes: 15, points: 50 },
  ],
  COOPERATION: [
    { title: 'Sidekick captain: help someone finish', category: 'CUSTOM', minutes: 10, points: 45 },
  ],
};

function heroLine(trait: TraitId, mode: 'GROWTH' | 'STRENGTH', heroSlug: string): string {
  const label = TRAIT_LABELS[trait].toLowerCase();
  const hero = heroSlug || 'hero';
  if (mode === 'GROWTH') {
    return `Today your ${hero} trains ${label} — start small, finish proud.`;
  }
  return `Your ${hero} shines at ${label}. Show that power again today!`;
}

function pickTraits(profile: ChildCapabilityProfile): {
  growth: TraitId[];
  strength: TraitId[];
} {
  const growth =
    profile.growthAreas.length > 0
      ? profile.growthAreas
      : (['INITIATIVE', 'CONSISTENCY'] as TraitId[]);
  const strength =
    profile.strengths.length > 0
      ? profile.strengths
      : (['CARE', 'FOCUS'] as TraitId[]);
  return { growth, strength };
}

export function planQuestPackRules(request: QuestPackRequest): QuestPackResult {
  const started = Date.now();
  const maxQuests = Math.max(1, Math.min(12, request.householdConstraints.maxQuests || 6));
  const dailyOnly = maxQuests === 1;
  const growthCount = dailyOnly
    ? 1
    : Math.max(1, Math.round(maxQuests * request.policy.growthShare));
  const strengthCount = dailyOnly ? 0 : Math.max(1, maxQuests - growthCount);
  const { growth, strength } = pickTraits(request.profile);

  const drafts: GeneratedQuestDraft[] = [];
  let draftIdx = 0;

  const push = (
    trait: TraitId,
    mode: 'GROWTH' | 'STRENGTH',
    scaffoldLevel: 1 | 2 | 3 | 4
  ) => {
    const templates = mode === 'GROWTH' ? GROWTH_TEMPLATES[trait] : STRENGTH_TEMPLATES[trait];
    const tpl = templates[draftIdx % templates.length];
    drafts.push({
      clientDraftId: `draft-${request.child.childId}-${draftIdx + 1}`,
      title: tpl.title,
      category: tpl.category,
      basePoints: tpl.points,
      estimateDurationMinutes: tpl.minutes,
      reminderTime: mode === 'GROWTH' ? '08:00' : '16:30',
      repeatWeekdays: dailyOnly ? [0, 1, 2, 3, 4, 5, 6] : [0, 1, 2, 3, 4],
      trainingGoal: { primaryTrait: trait, mode, scaffoldLevel },
      heroLine: heroLine(trait, mode, request.child.heroSlug),
      parentRationale:
        mode === 'GROWTH'
          ? `Scaffolds growth area: ${TRAIT_LABELS[trait]}.`
          : `Amplifies strength: ${TRAIT_LABELS[trait]}.`,
    });
    draftIdx += 1;
  };

  for (let i = 0; i < growthCount; i++) {
    push(growth[i % growth.length], 'GROWTH', (Math.min(4, i + 1) as 1 | 2 | 3 | 4));
  }
  for (let i = 0; i < strengthCount; i++) {
    push(strength[i % strength.length], 'STRENGTH', 2);
  }

  const growthLabels = growth.map((t) => TRAIT_LABELS[t]).join(', ');
  const strengthLabels = strength.map((t) => TRAIT_LABELS[t]).join(', ');

  return {
    schemaVersion: 1,
    requestId: `rules-${request.child.childId}-${started}`,
    drafts,
    weeklyNarrativeForParent: `This week we train ${growthLabels || 'starting skills'} and celebrate ${strengthLabels || 'known strengths'}. All lines stay encouraging — no shame language.`,
    providerMeta: {
      providerId: 'rules',
      modelId: 'RulesCurriculumPlanner',
      latencyMs: Math.max(1, Date.now() - started),
      requestId: `rules-${started}`,
    },
  };
}
