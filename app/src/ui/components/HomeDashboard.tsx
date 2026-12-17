import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, UserPlus, Radio, ChevronRight, ListPlus, DownloadCloud } from 'lucide-react';
import { ChildProfile } from '../../domain/entities/ChildProfile.js';
import { TaskDefinition, TaskExecution } from '../../domain/entities/ChoreTask.js';
import { PointLedger } from '../../domain/entities/PointLedger.js';
import { formatFirmwareVersionLabel } from '../../domain/entities/HubFirmwareUpdate.js';
import { todayProgressForChild } from '../../lib/taskProgress.js';
import { collectEvolutionInbox } from '../../domain/evolution/evolutionInbox.js';
import { ChildHeroAvatar } from './ChildHeroAvatar.js';
import { ExpandableDetail } from './ExpandableDetail.js';
import { PhotoSourceModal } from './PhotoSourceModal.js';
import { getPetSpecies } from '../../domain/pets/PetCompanion.js';
import { isHubReadyForPremium } from './hubPresence.js';
import { useT } from '../../i18n/index.js';

interface HomeDashboardProps {
  childrenList: ChildProfile[];
  tasks: TaskDefinition[];
  executions: TaskExecution[];
  onAddChild: () => void;
  onAvatarChange: (childId: string, dataUrl: string) => void;
  hubOnline?: boolean;
  /** True when this phone has exclusively claimed the hub. */
  isHubPaired?: boolean;
  /** Opens the hub pair modal (Wi‑Fi setup is on the hub SoftAP, not in-app). */
  onOpenHubSetup?: () => void;
  /** Opens the Adventure Art approval modal. */
  onOpenAdventureArt?: () => void;
  /** Authoritative child balances from PointLedger (preferred over summing executions). */
  pointsByChildId?: Record<string, number>;
  /** Soft remind when CDN firmware is newer than the hub. */
  firmwareUpdate?: {
    hubVersion: string;
    cdnVersion: string;
    onUpdate: () => void;
  } | null;
}

function pointsForChild(
  executions: TaskExecution[],
  childId: string,
  ledgerPoints?: number
): number {
  if (typeof ledgerPoints === 'number' && Number.isFinite(ledgerPoints)) {
    const capped = Math.max(0, Math.min(PointLedger.TOTAL_HOUSEHOLD_ECONOMY, Math.floor(ledgerPoints)));
    return capped >= PointLedger.TOTAL_HOUSEHOLD_ECONOMY ? 0 : capped;
  }
  const summed = executions
    .filter(
      (e) =>
        e.childId === childId &&
        (e.status === 'PENDING_APPROVAL' ||
          e.status === 'APPROVED' ||
          e.status === 'AUTO_APPROVED')
    )
    .reduce((sum, e) => sum + e.pointsAwarded, 0);
  const capped = Math.max(0, Math.min(PointLedger.TOTAL_HOUSEHOLD_ECONOMY, summed));
  return capped >= PointLedger.TOTAL_HOUSEHOLD_ECONOMY ? 0 : capped;
}

/**
 * Parent Today — Evolution-first home.
 * Adventure art Approve is first-class (arch §1.1); creature pickers are gone.
 */
export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  childrenList,
  tasks,
  executions,
  onAddChild,
  onAvatarChange,
  hubOnline = false,
  isHubPaired = false,
  onOpenHubSetup,
  onOpenAdventureArt,
  pointsByChildId,
  firmwareUpdate = null,
}) => {
  const navigate = useNavigate();
  const t = useT();
  const [photoChild, setPhotoChild] = useState<ChildProfile | null>(null);
  const firmwareBanner =
    firmwareUpdate && firmwareUpdate.cdnVersion
      ? {
          cdn: formatFirmwareVersionLabel(firmwareUpdate.cdnVersion) || firmwareUpdate.cdnVersion,
          hub:
            formatFirmwareVersionLabel(firmwareUpdate.hubVersion) ||
            firmwareUpdate.hubVersion ||
            t('firmware.unknownVersion'),
          onUpdate: firmwareUpdate.onUpdate,
        }
      : null;

  const hubReady = isHubReadyForPremium(isHubPaired, hubOnline ? 'online' : 'offline');
  const openHubSetup = () => {
    if (onOpenHubSetup) onOpenHubSetup();
    else navigate('/hub');
  };

  const livingIds = useMemo(() => childrenList.map((c) => c.id), [childrenList]);
  const evoInbox = useMemo(
    () => collectEvolutionInbox(tasks, livingIds),
    [tasks, livingIds]
  );

  if (childrenList.length === 0) {
    const hubDone = hubReady;
    const kidUnlocked = hubDone;
    const steps: Array<{
      n: number;
      title: string;
      subtitle: string;
      done: boolean;
      locked: boolean;
      action: { label: string; onClick: () => void } | null;
    }> = [
      {
        n: 1,
        title: t('home.step1Title'),
        subtitle: hubDone ? t('home.step1Done') : t('home.step1Sub'),
        done: hubDone,
        locked: false,
        action: hubDone ? null : { label: t('home.connect'), onClick: openHubSetup },
      },
      {
        n: 2,
        title: t('home.step2Title'),
        subtitle: kidUnlocked ? t('home.step2Sub') : t('home.step2Locked'),
        done: false,
        locked: !kidUnlocked,
        action: kidUnlocked ? { label: t('home.addChild'), onClick: onAddChild } : null,
      },
      {
        n: 3,
        title: t('home.step3Title'),
        subtitle: t('home.step3Sub'),
        done: false,
        locked: true,
        action: null,
      },
    ];

    return (
      <div className="space-y-5 py-2">
        <header className="px-1 animate-forge-rise space-y-1">
          <h2 className="ui-large-title">{t('home.welcome')}</h2>
          <p className="text-sm text-cream-inkSoft">
            {t('home.welcomeBody')}
          </p>
        </header>

        <ol className="space-y-2.5 forge-stagger">
          {steps.map((step) => (
            <li
              key={step.n}
              aria-disabled={step.locked || undefined}
              className={`animate-forge-rise rounded-4xl forge-surface p-4 flex items-center gap-3.5 transition-opacity ${
                step.locked
                  ? 'opacity-45 pointer-events-none select-none'
                  : step.done
                    ? 'opacity-80'
                    : ''
              }`}
            >
              <span
                className={`w-10 h-10 rounded-2xl text-sm font-extrabold flex items-center justify-center shrink-0 ${
                  step.done
                    ? 'bg-cream-mint text-vibrant-mint'
                    : step.locked
                      ? 'bg-cream-lavender text-cream-inkSoft'
                      : 'forge-btn-mint text-white'
                }`}
              >
                {step.done ? '✓' : step.n}
              </span>
              <div className="min-w-0 flex-1">
                <p className="ui-headline truncate">{step.title}</p>
                <p className="text-xs text-cream-inkSoft mt-0.5 leading-snug">{step.subtitle}</p>
              </div>
              {step.action ? (
                <button
                  type="button"
                  onClick={step.action.onClick}
                  className="forge-press forge-btn-mint shrink-0 px-3.5 py-2 text-xs font-extrabold rounded-full"
                >
                  {step.action.label}
                </button>
              ) : null}
            </li>
          ))}
        </ol>

        <ExpandableDetail label={t('home.howItWorks')}>
          <p>{t('home.howItWorks1')}</p>
          <p>{t('home.howItWorks2')}</p>
        </ExpandableDetail>
      </div>
    );
  }

  const firstUnlinkedChild = childrenList.find((c) => !c.questBandUid) ?? null;
  const kidsMissingBand = childrenList.filter((c) => !c.questBandUid).length;
  const goToLinkBand = () =>
    navigate(
      firstUnlinkedChild
        ? `/children?focus=${encodeURIComponent(firstUnlinkedChild.id)}`
        : '/children'
    );
  const totalChildPoints = childrenList.reduce(
    (sum, c) => sum + pointsForChild(executions, c.id, pointsByChildId?.[c.id]),
    0
  );
  const parentRemaining = Math.max(
    0,
    childrenList.length * PointLedger.TOTAL_HOUSEHOLD_ECONOMY - totalChildPoints
  );
  const householdToday = childrenList.reduce(
    (acc, c) => {
      const p = todayProgressForChild(tasks, executions, c.id);
      return { completed: acc.completed + p.completed, total: acc.total + p.total };
    },
    { completed: 0, total: 0 }
  );
  const pendingReviewAll = executions.filter((e) => e.status === 'PENDING_APPROVAL').length;
  const awaitingArtAll = evoInbox.filter((i) => i.status === 'awaiting_approval').length;
  const noQuestsYet = tasks.length === 0;

  return (
    <div className="space-y-5">
      <header className="px-1 flex items-end justify-between gap-3 animate-forge-rise">
        <div>
          <h2 className="ui-large-title">{t('home.title')}</h2>
          <p className="text-xs font-semibold text-cream-inkSoft mt-0.5">
            {t('home.subtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => (kidsMissingBand > 0 ? goToLinkBand() : navigate('/rewards'))}
          title={
            kidsMissingBand > 0
              ? t('home.poolTitleLink')
              : t('home.poolTitle')
          }
          className="forge-press text-right rounded-2xl forge-tile-mint px-3.5 py-2"
        >
          <p className="text-base font-extrabold text-cream-ink tabular-nums leading-tight">
            {t('rewards.pointsValue', { points: parentRemaining.toLocaleString() })}
          </p>
          <p className="ui-footnote text-vibrant-mint">{t('home.pointsPool')}</p>
        </button>
      </header>

      {firmwareBanner ? (
        <button
          type="button"
          onClick={firmwareBanner.onUpdate}
          className="animate-forge-rise w-full rounded-4xl forge-surface forge-surface-interactive p-4 flex items-center gap-3.5 text-left ring-1 ring-vibrant-mint/30"
        >
          <span className="w-11 h-11 rounded-2xl bg-cream-mint text-vibrant-mint flex items-center justify-center shrink-0 shadow-forge">
            <DownloadCloud className="w-5 h-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-bold uppercase tracking-[0.14em] text-vibrant-mint">
              {t('firmware.homeBannerTitle')}
            </span>
            <span className="block text-sm font-extrabold text-cream-ink mt-0.5 leading-snug">
              {t('firmware.homeBannerBody', {
                version: firmwareBanner.cdn,
                hubVersion: firmwareBanner.hub,
              })}
            </span>
          </span>
          <span className="shrink-0 inline-flex items-center gap-1 rounded-2xl bg-vibrant-mint text-white px-3 py-2 text-xs font-extrabold">
            {t('firmware.homeBannerCta')}
            <ChevronRight className="w-3.5 h-3.5" aria-hidden />
          </span>
        </button>
      ) : null}

      <section
        className={`animate-forge-rise rounded-4xl forge-surface p-3.5 grid grid-cols-3 gap-2 ${
          kidsMissingBand > 0 ? 'opacity-50' : ''
        }`}
      >
        <button
          type="button"
          onClick={() => (kidsMissingBand > 0 ? goToLinkBand() : navigate('/quests'))}
          className="forge-press rounded-2xl bg-cream-lavender/70 hover:bg-cream-lavender px-2.5 py-3 text-center transition-colors"
        >
          <p className="text-lg font-extrabold text-cream-ink tabular-nums leading-none">
            {householdToday.completed}/{householdToday.total || '0'}
          </p>
          <p className="text-xs font-semibold text-cream-inkSoft mt-1">{t('home.questsDone')}</p>
        </button>
        <button
          type="button"
          onClick={() => (kidsMissingBand > 0 ? goToLinkBand() : navigate('/review'))}
          className={`forge-press rounded-2xl px-2.5 py-3 text-center transition-colors ${
            pendingReviewAll > 0
              ? 'bg-cream-peach ring-1 ring-vibrant-coral/30 text-vibrant-coral'
              : 'bg-cream-lavender/70 hover:bg-cream-lavender text-cream-ink'
          }`}
        >
          <p className="text-lg font-extrabold tabular-nums leading-none">
            {pendingReviewAll}
          </p>
          <p className={`text-xs font-semibold mt-1 ${pendingReviewAll > 0 ? 'text-vibrant-coral' : 'text-cream-inkSoft'}`}>
            {t('home.toReview')}
          </p>
        </button>
        <button
          type="button"
          onClick={() => {
            if (kidsMissingBand > 0) {
              goToLinkBand();
              return;
            }
            if (awaitingArtAll > 0 && onOpenAdventureArt) {
              onOpenAdventureArt();
            } else {
              navigate('/quests');
            }
          }}
          className={`forge-press rounded-2xl px-2.5 py-3 text-center transition-colors ${
            awaitingArtAll > 0
              ? 'bg-cream-mint ring-1 ring-vibrant-mint/35 text-vibrant-mint'
              : 'bg-cream-lavender/70 hover:bg-cream-lavender text-cream-ink'
          }`}
        >
          <p className="text-lg font-extrabold tabular-nums leading-none">
            {awaitingArtAll}
          </p>
          <p className={`text-xs font-semibold mt-1 ${awaitingArtAll > 0 ? 'text-vibrant-mint' : 'text-cream-inkSoft'}`}>
            {t('home.newLooks')}
          </p>
        </button>
      </section>

      {kidsMissingBand > 0 && (
        <button
          type="button"
          onClick={goToLinkBand}
          className="animate-forge-rise w-full text-left rounded-4xl forge-tile-butter forge-surface-interactive px-4 py-3.5 flex items-center justify-between ring-2 ring-vibrant-sun/40"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-cream-card/80 text-vibrant-sun shadow-forge shrink-0">
              <Radio className="w-5 h-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="ui-headline truncate">
                {kidsMissingBand === 1 && firstUnlinkedChild
                  ? t('home.linkOneBand', { name: firstUnlinkedChild.localNickname })
                  : t('home.linkManyBands', { count: kidsMissingBand })}
              </p>
              <p className="text-xs text-cream-inkSoft truncate">
                {t('home.linkRequired')}
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-cream-inkSoft shrink-0" aria-hidden />
        </button>
      )}

      {noQuestsYet && kidsMissingBand === 0 ? (
        <button
          type="button"
          onClick={() => navigate('/quests')}
          className="animate-forge-rise w-full text-left rounded-4xl forge-featured forge-surface-interactive px-4 py-4 flex items-center gap-3"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-cream-card/90 text-vibrant-mint shadow-forge shrink-0">
            <ListPlus className="w-5 h-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="ui-headline">{t('home.firstQuestTitle')}</p>
            <p className="text-xs text-cream-inkSoft mt-0.5">
              {t('home.firstQuestSub')}
            </p>
          </div>
          <ChevronRight className="w-5 h-5 text-cream-inkSoft shrink-0" aria-hidden />
        </button>
      ) : null}

      <div className="space-y-3.5 forge-stagger">
        {childrenList.map((child) => {
          const { completed, total } = todayProgressForChild(tasks, executions, child.id);
          const childPts = pointsForChild(executions, child.id, pointsByChildId?.[child.id]);
          const childPet = child.petCompanion ? getPetSpecies(child.petCompanion.speciesId) : null;
          const childEvo = evoInbox.filter((i) => i.childId === child.id);
          const awaiting = childEvo.filter((i) => i.status === 'awaiting_approval').length;
          const pendingReview = executions.filter(
            (e) => e.childId === child.id && e.status === 'PENDING_APPROVAL'
          ).length;
          const progressPct =
            total > 0 ? Math.max(0, Math.min(100, Math.round((completed / total) * 100))) : 0;

          const statusLine = !child.questBandUid
            ? t('home.statusLinkBand')
            : pendingReview > 0
              ? t(pendingReview === 1 ? 'home.statusReviewOne' : 'home.statusReviewOther', {
                  count: pendingReview,
                })
              : awaiting > 0
                ? t(awaiting === 1 ? 'home.statusLooksOne' : 'home.statusLooksOther', {
                    count: awaiting,
                  })
                : total === 0
                  ? t('home.statusNoQuests')
                  : completed === total
                    ? t('home.statusAllDone', { total })
                    : t('home.statusSomeDone', { completed, total });

          const handleCardPrimaryClick = () => {
            if (!child.questBandUid) {
              navigate(`/children?focus=${encodeURIComponent(child.id)}`);
              return;
            }
            if (kidsMissingBand > 0) {
              goToLinkBand();
              return;
            }
            if (pendingReview > 0) {
              navigate(`/review/${encodeURIComponent(child.id)}`);
              return;
            }
            if (awaiting > 0 && onOpenAdventureArt) {
              onOpenAdventureArt();
              return;
            }
            if (total === 0) {
              navigate('/quests');
              return;
            }
            navigate(`/progress?child=${encodeURIComponent(child.id)}`);
          };

          return (
            <div
              key={child.id}
              className="animate-forge-rise w-full flex items-center gap-4 rounded-4xl forge-surface forge-surface-interactive px-4 py-4"
            >
              <div className="relative shrink-0 flex flex-col items-center">
                <button
                  type="button"
                  onClick={() => setPhotoChild(child)}
                  className="forge-press relative"
                  title={
                    child.avatarDataUrl
                      ? t('home.changePhotoFor', { name: child.localNickname })
                      : t('home.addPhotoFor', { name: child.localNickname })
                  }
                  aria-label={t('home.changePhotoFor', { name: child.localNickname })}
                >
                  <ChildHeroAvatar
                    heroSlug={child.activeHeroSlug}
                    avatarDataUrl={child.avatarDataUrl}
                    stage={1}
                    fallbackLetter={child.localNickname.charAt(0)}
                  />
                  <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full forge-btn-solid flex items-center justify-center ring-2 ring-cream-card">
                    <Camera className="w-3.5 h-3.5" />
                  </span>
                </button>
                {!child.avatarDataUrl ? (
                  <button
                    type="button"
                    onClick={() => setPhotoChild(child)}
                    className="mt-1.5 text-[10px] font-bold text-vibrant-mint leading-none"
                  >
                    {t('kids.addPhotoChip')}
                  </button>
                ) : null}
              </div>

              <button
                type="button"
                onClick={handleCardPrimaryClick}
                className="min-w-0 flex-1 text-left"
                aria-label={t('home.openDetailsFor', { name: child.localNickname })}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <p className="ui-headline truncate">
                    <span>{child.localNickname}</span>{' '}
                    {childPet ? (
                      <span title={childPet.title} className="text-sm">
                        {childPet.emoji}
                      </span>
                    ) : null}
                  </p>
                  <span className="ui-footnote text-vibrant-mint shrink-0 tabular-nums">
                    {t('rewards.pointsValue', { points: childPts.toLocaleString() })}
                  </span>
                </div>
                <p
                  className={`text-xs font-semibold mt-0.5 ${
                    !child.questBandUid
                      ? 'text-vibrant-sun'
                      : pendingReview > 0
                        ? 'text-vibrant-coral'
                        : awaiting > 0
                          ? 'text-vibrant-mint'
                          : 'text-cream-inkSoft'
                  }`}
                >
                  {statusLine}
                </p>
                {total > 0 ? (
                  <div className="forge-progress mt-2.5" aria-hidden>
                    <span style={{ width: `${progressPct}%` }} />
                  </div>
                ) : null}
              </button>

              <button
                type="button"
                onClick={handleCardPrimaryClick}
                className="shrink-0 p-2 rounded-2xl text-cream-inkSoft hover:bg-cream-lavender/80 transition-colors"
                aria-label={t('home.openDetailsFor', { name: child.localNickname })}
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        disabled={kidsMissingBand > 0}
        onClick={() => (kidsMissingBand > 0 ? goToLinkBand() : onAddChild())}
        title={
          kidsMissingBand > 0
            ? t('home.linkBeforeAddTitle')
            : undefined
        }
        className="animate-forge-rise w-full flex items-center justify-center gap-2 p-4 rounded-4xl forge-surface forge-surface-interactive text-cream-ink font-extrabold text-sm tracking-tight disabled:opacity-45 disabled:pointer-events-none"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-cream-mint text-vibrant-mint">
          <UserPlus className="w-4 h-4" aria-hidden />
        </span>
        {kidsMissingBand > 0 && firstUnlinkedChild
          ? t('home.linkBeforeAdd', { name: firstUnlinkedChild.localNickname })
          : t('home.addAnotherChild')}
      </button>

      {photoChild && (
        <PhotoSourceModal
          isOpen={Boolean(photoChild)}
          childName={photoChild.localNickname}
          onClose={() => setPhotoChild(null)}
          onPhotoSelected={(dataUrl) => {
            onAvatarChange(photoChild.id, dataUrl);
            setPhotoChild(null);
          }}
          onRemovePhoto={photoChild.avatarDataUrl ? () => {
            onAvatarChange(photoChild.id, '');
            setPhotoChild(null);
          } : undefined}
        />
      )}
    </div>
  );
};
