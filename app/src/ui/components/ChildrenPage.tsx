import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Camera,
  ChevronRight,
  Link2Off,
  Loader2,
  Radio,
  Trash2,
  UserPlus,
  Check,
  Zap,
  X,
} from 'lucide-react';
import { ChildProfile } from '../../domain/entities/ChildProfile.js';
import type { HubNewBandScannedEvent } from '../../domain/entities/HubSetupContracts.js';
import { ageBracketLabel, formatBandUidShort } from '../../lib/bandDisplay.js';
import { decideBandLinkScan } from '../../lib/bandLinkScan.js';
import { ChildHeroAvatar } from './ChildHeroAvatar.js';
import { WeekendBossStrip } from './HeroProgressCard.js';
import { PhotoSourceModal } from './PhotoSourceModal.js';
import { getPetSpecies } from '../../domain/pets/PetCompanion.js';
import { useT } from '../../i18n/index.js';

interface ChildrenPageProps {
  childrenList: ChildProfile[];
  /** @deprecated unused — band link no longer shows hub id in UI */
  currentHubId?: string;
  lastScannedBand?: HubNewBandScannedEvent | null;
  /** Clear a consumed / rejected hub scan so listening does not loop on a stale UID. */
  onClearLastScannedBand?: () => void;
  onAddChild: () => void;
  onAvatarChange?: (childId: string, dataUrl: string) => void;
  onUnassignBand: (child: ChildProfile) => void;
  onAssignBandToChild: (child: ChildProfile, rawUid: string, color: string) => void;
  onRemoveChild: (child: ChildProfile) => void;
  onSimulateHubTap?: (mockUid?: string) => void;
  weekendBoss?: import('../../domain/entities/HeroProgression.js').WeekendBoss | null;
}

const BAND_COLORS = [
  { id: 'dragon_crimson', nameKey: 'bands.colorCrimson', swatch: 'bg-red-500' },
  { id: 'phoenix_gold', nameKey: 'bands.colorGold', swatch: 'bg-amber-400' },
  { id: 'emerald_forest', nameKey: 'bands.colorEmerald', swatch: 'bg-emerald-500' },
  { id: 'cyber_slate', nameKey: 'bands.colorSlate', swatch: 'bg-sky-500' },
];

function bandScanIdentity(event: HubNewBandScannedEvent | null | undefined): string | null {
  if (!event?.uid) return null;
  return `${event.uid}|${String(event.timestamp ?? '')}`;
}

/**
 * Parent manage surface for child profiles: list, detail, assign/unassign band, remove.
 */
export const ChildrenPage: React.FC<ChildrenPageProps> = ({
  childrenList,
  lastScannedBand,
  onClearLastScannedBand,
  onAddChild,
  onAvatarChange,
  onUnassignBand,
  onAssignBandToChild,
  onRemoveChild,
  onSimulateHubTap,
  weekendBoss = null,
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const t = useT();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const unlinkedChild = childrenList.find((c) => !c.questBandUid) ?? null;
  // Do NOT fall back to unlinkedChild when selectedId is null — that made Cancel &
  // remove unable to dismiss the sheet (setSelectedId(null) immediately reopened it).
  const selected = childrenList.find((c) => c.id === selectedId) ?? null;

  useEffect(() => {
    if (selectedId && !childrenList.some((c) => c.id === selectedId)) {
      setSelectedId(null);
    }
  }, [childrenList, selectedId]);

  // Deep-link after Add Kid / route guards — open that profile so parent can link a band.
  // Intentionally no silent fallback to unlinkedChild when selectedId is null: that made
  // Cancel & remove unable to dismiss the Step 2 sheet while delete/PIN was in flight.
  useEffect(() => {
    const focus = searchParams.get('focus');
    if (!focus) return;
    if (!childrenList.some((c) => c.id === focus)) return;
    setSelectedId(focus);
    const next = new URLSearchParams(searchParams);
    next.delete('focus');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, childrenList]);

  return (
    <div className="space-y-5">
      <header className="px-1 flex items-end justify-between gap-3">
        <h2 className="ui-large-title">{t('kids.title')}</h2>
        {childrenList.length > 0 && (
          <button
            type="button"
            disabled={Boolean(unlinkedChild)}
            onClick={onAddChild}
            title={
              unlinkedChild
                ? t('kids.linkBeforeAdd', { name: unlinkedChild.localNickname })
                : t('kids.addChild')
            }
            className="forge-press forge-btn-mint inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-base font-bold shadow-forge disabled:opacity-40 disabled:pointer-events-none"
          >
            <UserPlus className="w-4 h-4" />
            {t('common.add')}
          </button>
        )}
      </header>

      {unlinkedChild && (
        <div className="animate-forge-rise rounded-3xl forge-tile-butter px-4 py-3.5 flex items-center justify-between gap-3 ring-2 ring-vibrant-sun/40">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-cream-card/85 text-vibrant-sun shrink-0">
              <Radio className="w-5 h-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-cream-ink truncate">
                {t('kids.linkBandOf', { name: unlinkedChild.localNickname })}
              </p>
              <p className="text-xs text-cream-inkSoft">
                {t('kids.linkRequired')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSelectedId(unlinkedChild.id)}
            className="forge-press shrink-0 px-3.5 py-2 rounded-xl bg-vibrant-mint text-white text-xs font-extrabold"
          >
            {t('kids.linkNow')}
          </button>
        </div>
      )}

      {weekendBoss && !unlinkedChild && <WeekendBossStrip boss={weekendBoss} />}

      {childrenList.length === 0 ? (
        <div className="animate-forge-rise rounded-4xl forge-surface p-10 text-center space-y-4">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-cream-mint flex items-center justify-center text-vibrant-mint">
            <UserPlus className="w-7 h-7" aria-hidden />
          </div>
          <p className="text-lg font-extrabold text-cream-ink tracking-tight">{t('kids.addFirstHero')}</p>
          <button
            type="button"
            onClick={onAddChild}
            className="forge-press forge-btn-solid inline-flex items-center gap-2 px-5 py-3 rounded-2xl text-sm font-extrabold"
          >
            <UserPlus className="w-4 h-4" />
            {t('common.add')}
          </button>
        </div>
      ) : (
        <div className="space-y-2 forge-stagger">
          {childrenList.map((child) => {
            const bandUid = child.questBandUid;
            return (
              <button
                key={child.id}
                type="button"
                onClick={() => setSelectedId(child.id)}
                className="animate-forge-rise w-full flex items-center gap-3 rounded-4xl forge-surface forge-surface-interactive p-4 text-left"
              >
                <ChildHeroAvatar
                  heroSlug={child.activeHeroSlug}
                  avatarDataUrl={child.avatarDataUrl}
                  stage={1}
                  fallbackLetter={child.localNickname.charAt(0)}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="text-lg font-extrabold text-cream-ink truncate inline-flex items-center gap-1.5">
                      <span>{child.localNickname}</span>
                      <span aria-hidden="true">{child.petCompanion ? getPetSpecies(child.petCompanion.speciesId).emoji : '🥚'}</span>
                    </p>
                    <span className="text-xs font-bold text-cream-inkSoft shrink-0">
                      {ageBracketLabel(child.ageBracket)}
                    </span>
                  </div>
                  {bandUid ? (
                    <span className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded-lg bg-cream-mint text-vibrant-mint text-xs font-mono font-bold">
                      <Radio className="w-3 h-3" />
                      {formatBandUidShort(bandUid)}
                    </span>
                  ) : (
                    <span className="inline-flex items-center mt-1.5 px-2 py-0.5 rounded-lg bg-cream-butter text-vibrant-sun text-xs font-bold ring-1 ring-amber-200/60">
                      {t('kids.needsBand')}
                    </span>
                  )}
                </div>
                <ChevronRight className="w-5 h-5 text-cream-inkSoft shrink-0" />
              </button>
            );
          })}
        </div>
      )}

      {selected && (
        <ChildDetailSheet
          child={selected}
          childrenList={childrenList}
          lastScannedBand={lastScannedBand}
          onClearLastScannedBand={onClearLastScannedBand}
          onClose={(opts) => {
            if (!selected.questBandUid && !opts?.force) return;
            setSelectedId(null);
          }}
          onAvatarChange={(dataUrl) => onAvatarChange?.(selected.id, dataUrl)}
          onUnassignBand={() => onUnassignBand(selected)}
          onAssignBand={(uid, color) => onAssignBandToChild(selected, uid, color)}
          onRemoveChild={() => {
            // Close first so Cancel & remove is not trapped under a re-opened sheet
            // while confirm / hub sync runs.
            setSelectedId(null);
            onRemoveChild(selected);
          }}
          onSimulateHubTap={onSimulateHubTap}
        />
      )}
    </div>
  );
};

interface ChildDetailSheetProps {
  child: ChildProfile;
  childrenList: ChildProfile[];
  lastScannedBand?: HubNewBandScannedEvent | null;
  onClearLastScannedBand?: () => void;
  onClose: (opts?: { force?: boolean }) => void;
  onAvatarChange?: (dataUrl: string) => void;
  onUnassignBand: () => void;
  onAssignBand: (rawUid: string, color: string) => void;
  onRemoveChild: () => void;
  onSimulateHubTap?: (mockUid?: string) => void;
}

const ChildDetailSheet: React.FC<ChildDetailSheetProps> = ({
  child,
  childrenList,
  lastScannedBand,
  onClearLastScannedBand,
  onClose,
  onAvatarChange,
  onUnassignBand,
  onAssignBand,
  onRemoveChild,
  onSimulateHubTap,
}) => {
  const navigate = useNavigate();
  const t = useT();
  const needsBand = !child.questBandUid;
  const siblingCount = childrenList.length;
  const [mode, setMode] = useState<'idle' | 'listening' | 'confirmUnassign' | 'confirmRemove'>(
    () => (child.questBandUid ? 'idle' : 'listening')
  );
  const [pendingUid, setPendingUid] = useState('');
  const [bandColor, setBandColor] = useState('dragon_crimson');
  const [isSaving, setIsSaving] = useState(false);
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [closeBlockedNotice, setCloseBlockedNotice] = useState(false);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  /** Scan already present when listen started — ignore until a newer hub event arrives. */
  const ignoredScanKeyRef = useRef<string | null>(null);

  useEffect(() => {
    setMode(child.questBandUid ? 'idle' : 'listening');
    setPendingUid('');
    setBandColor('dragon_crimson');
    setIsSaving(false);
    setPhotoModalOpen(false);
    setCloseBlockedNotice(false);
    setScanNotice(null);
    if (!child.questBandUid) {
      ignoredScanKeyRef.current = bandScanIdentity(lastScannedBand);
    } else {
      ignoredScanKeyRef.current = null;
    }
    // Only reset ignore key when the child / link state changes — not on every scan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [child.id, child.questBandUid]);

  useEffect(() => {
    if (mode !== 'listening' || !lastScannedBand?.uid) return;

    const key = bandScanIdentity(lastScannedBand);
    if (key && ignoredScanKeyRef.current && key === ignoredScanKeyRef.current) {
      // Stale scan from a prior kid / earlier tap — drop it so a real new tap can land.
      ignoredScanKeyRef.current = null;
      onClearLastScannedBand?.();
      return;
    }

    const decision = decideBandLinkScan({
      scannedUid: lastScannedBand.uid,
      listeningChildId: child.id,
      children: childrenList,
    });
    if (!decision.ok) {
      if (decision.reason === 'already_linked') {
        setScanNotice(
          t('kids.bandAlreadyLinked', {
            owner: decision.ownerName ?? t('kids.yourChild'),
            name: child.localNickname,
          })
        );
      }
      onClearLastScannedBand?.();
      return;
    }
    setScanNotice(null);
    setPendingUid(decision.uid);
    setMode('idle');
    onClearLastScannedBand?.();
  }, [mode, lastScannedBand, child.id, child.localNickname, childrenList, onClearLastScannedBand, t]);

  const handleAttemptClose = () => {
    if (needsBand) {
      setCloseBlockedNotice(true);
      return;
    }
    onClose();
  };

  const handleConfirmAssign = () => {
    if (!pendingUid || child.questBandUid) return;
    setIsSaving(true);
    try {
      onAssignBand(pendingUid, bandColor);
      setPendingUid('');
      setCloseBlockedNotice(false);
      setScanNotice(null);
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmRemove = () => {
    onRemoveChild();
    onClose({ force: true });
  };

  return createPortal(
    <div className="fixed inset-0 z-[55] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <button
        type="button"
        className="absolute inset-0 cursor-default"
        aria-label={t('common.close')}
        onClick={handleAttemptClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('kids.profileAria', { name: child.localNickname })}
        className="relative z-10 w-full max-w-lg rounded-3xl bg-cream-card ring-1 ring-black/5 shadow-xl p-5 pb-6 space-y-5 max-h-[min(92dvh,calc(100dvh-2rem))] overflow-y-auto animate-in fade-in zoom-in-95"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setPhotoModalOpen(true)}
                className="forge-press relative block"
                title={child.avatarDataUrl ? t('kids.changePhotoFull') : t('kids.addPhotoFull')}
                aria-label={t('photo.title', { name: child.localNickname })}
              >
                <ChildHeroAvatar
                  heroSlug={child.activeHeroSlug}
                  avatarDataUrl={child.avatarDataUrl}
                  stage={1}
                  fallbackLetter={child.localNickname.charAt(0)}
                />
                <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full forge-btn-solid flex items-center justify-center ring-2 ring-cream-card shadow-sm">
                  <Camera className="w-3 h-3" />
                </span>
              </button>
            </div>
            <div className="min-w-0">
              <h3 className="text-xl font-extrabold tracking-tight text-cream-ink truncate">
                {child.localNickname}
              </h3>
              <div className="flex items-center gap-2 mt-0.5">
                <p className="text-sm text-cream-inkSoft">
                  {t('kids.ageValue', { range: ageBracketLabel(child.ageBracket) })}
                </p>
                <span className="text-cream-inkSoft/40">·</span>
                <button
                  type="button"
                  onClick={() => setPhotoModalOpen(true)}
                  className="text-xs font-bold text-vibrant-mint hover:underline"
                >
                  {child.avatarDataUrl ? t('kids.changePhotoFull') : t('kids.addPhotoChip')}
                </button>
              </div>
            </div>
          </div>
          {!needsBand ? (
            <button
              type="button"
              onClick={handleAttemptClose}
              className="p-2 rounded-xl text-cream-inkSoft hover:bg-cream transition-colors"
              aria-label={t('common.close')}
            >
              <X className="w-5 h-5" />
            </button>
          ) : (
            <span className="px-2.5 py-1 rounded-full bg-cream-butter text-vibrant-sun text-[11px] font-extrabold ring-1 ring-amber-200/70 shrink-0">
              {t('kids.step2of2')}
            </span>
          )}
        </div>

        {needsBand && (
          <div
            className={`rounded-2xl p-3.5 text-xs font-semibold leading-relaxed ${
              closeBlockedNotice
                ? 'bg-cream-peach text-vibrant-coral ring-1 ring-vibrant-coral/30'
                : 'bg-cream-butter/85 text-cream-ink ring-1 ring-amber-200/70'
            }`}
            role={closeBlockedNotice ? 'alert' : undefined}
          >
            {closeBlockedNotice
              ? t('kids.closeBlocked', { name: child.localNickname })
              : t('kids.finishSetup', { name: child.localNickname })}
          </div>
        )}

        {!needsBand && (
          <button
            type="button"
            onClick={() => {
              onClose();
              navigate(`/review/${child.id}`);
            }}
            className="w-full flex items-center justify-between gap-3 rounded-2xl bg-cream ring-1 ring-black/5 px-4 py-3 text-left active:scale-[0.99] transition-transform"
          >
            <span className="text-sm font-bold text-cream-ink">{t('kids.questActivity')}</span>
            <span className="inline-flex items-center gap-1 text-xs font-bold text-cream-inkSoft">
              {t('kids.review')}
              <ChevronRight className="w-4 h-4" />
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            onClose();
            navigate(`/pets?childId=${child.id}`);
          }}
          className="w-full flex items-center justify-between gap-3 rounded-2xl bg-cream ring-1 ring-black/5 px-4 py-3 text-left active:scale-[0.99] transition-transform"
        >
          <span className="inline-flex items-center gap-2.5 text-sm font-bold text-cream-ink">
            <span className="text-base leading-none">
              {child.petCompanion ? getPetSpecies(child.petCompanion.speciesId).emoji : '🐾'}
            </span>
            <span>{t('kids.myPets')}</span>
          </span>
          <span className="inline-flex items-center gap-1 text-xs font-bold text-cream-inkSoft">
            <span>
              {child.petCompanion
                ? getPetSpecies(child.petCompanion.speciesId).name
                : t('kids.eggWaiting')}
            </span>
            <ChevronRight className="w-4 h-4" />
          </span>
        </button>

        <section className="space-y-3">
          <p className="text-xs font-bold uppercase tracking-wider text-cream-inkSoft">{t('kids.questBand')}</p>

          {child.questBandUid ? (
            <div className="rounded-2xl bg-cream ring-1 ring-black/5 p-4 space-y-3">
              <div className="flex items-start gap-2">
                <Check className="w-4 h-4 text-vibrant-mint mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-vibrant-mint">{t('kids.linked')}</p>
                  <p className="font-mono text-sm text-cream-ink break-all mt-0.5">{child.questBandUid}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate('/quests');
                }}
                className="w-full py-2.5 rounded-xl bg-vibrant-mint text-white text-sm font-extrabold active:scale-[0.98] transition-transform"
              >
                {t('kids.manageQuests')}
              </button>
              {mode === 'confirmUnassign' ? (
                <div className="space-y-2 pt-1">
                  <p className="text-xs text-cream-inkSoft">
                    {t('kids.confirmUnlink', { name: child.localNickname })}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setMode('idle')}
                      className="flex-1 py-2.5 rounded-xl bg-cream-card ring-1 ring-black/5 text-sm font-bold text-cream-ink"
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUnassignBand();
                        setMode('listening');
                      }}
                      className="flex-1 py-2.5 rounded-xl forge-btn-solid text-sm font-bold"
                    >
                      {t('kids.unlink')}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setMode('confirmUnassign')}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-cream-card ring-1 ring-black/5 text-sm font-bold text-cream-ink active:scale-[0.98] transition-transform"
                >
                  <Link2Off className="w-4 h-4" />
                  {t('bands.unassign')}
                </button>
              )}
            </div>
          ) : pendingUid ? (
            <div className="rounded-2xl bg-cream ring-1 ring-black/5 p-4 space-y-3">
              <div className="flex items-start gap-2">
                <Check className="w-4 h-4 text-vibrant-mint mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-vibrant-mint">{t('kids.bandDetected')}</p>
                  <p className="font-mono text-sm text-cream-ink break-all mt-0.5">{pendingUid}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingUid('');
                      setScanNotice(null);
                      onClearLastScannedBand?.();
                      setMode('listening');
                    }}
                    className="text-xs text-cream-inkSoft hover:text-cream-ink mt-1"
                  >
                    {t('kids.scanDifferent')}
                  </button>
                </div>
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-cream-inkSoft mb-1.5">{t('bands.bandColor')}</p>
                <div className="grid grid-cols-4 gap-2">
                  {BAND_COLORS.map((col) => (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => setBandColor(col.id)}
                      className={`py-1.5 rounded-lg text-xs font-bold text-white ${col.swatch} ${
                        bandColor === col.id ? 'ring-2 ring-cream-ink ring-offset-1' : ''
                      }`}
                    >
                      {t(col.nameKey)}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleConfirmAssign}
                className="w-full py-3 rounded-xl bg-vibrant-mint text-white text-sm font-extrabold disabled:opacity-50 inline-flex items-center justify-center gap-2 shadow-forge"
              >
                {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                {t('kids.linkBandTo', { name: child.localNickname })}
              </button>
            </div>
          ) : mode === 'listening' ? (
            <div className="rounded-2xl bg-cream ring-1 ring-black/5 p-5 text-center space-y-2.5">
              <div className="relative w-11 h-11 mx-auto flex items-center justify-center">
                <div className="absolute inset-0 rounded-full bg-vibrant-mint/20 animate-ping opacity-75" />
                <Radio className="w-5 h-5 text-vibrant-mint relative z-10" />
              </div>
              <p className="text-sm font-extrabold text-cream-ink">
                {t('kids.tapWristband', { name: child.localNickname })}
              </p>
              <p className="text-xs text-cream-inkSoft">
                {t('kids.listeningNfc')}
              </p>
              {siblingCount > 1 && (
                <p className="text-xs text-cream-inkSoft leading-relaxed px-1">
                  {t('kids.ownBandHint', { name: child.localNickname })}
                </p>
              )}
              {scanNotice && (
                <p
                  role="alert"
                  className="text-xs font-semibold text-vibrant-coral bg-cream-peach/80 rounded-xl px-3 py-2 leading-relaxed"
                >
                  {scanNotice}
                </p>
              )}
              {onSimulateHubTap && (
                <button
                  type="button"
                  onClick={() => {
                    // Unique 7-byte UID each tap so second-kid listen is not stuck on a
                    // previously assigned simulate UID.
                    const suffix = crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
                    onSimulateHubTap(`04${suffix}`);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-cream-card ring-1 ring-black/5 text-xs text-cream-inkSoft"
                >
                  <Zap className="w-3 h-3 text-amber-500" />
                  {t('kids.simulateHubTap')}
                </button>
              )}
            </div>
          ) : (
            <div className="rounded-2xl bg-cream ring-1 ring-black/5 p-4">
              <button
                type="button"
                onClick={() => setMode('listening')}
                className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-vibrant-mint text-white text-sm font-extrabold active:scale-[0.98] transition-transform"
              >
                <Radio className="w-4 h-4" />
                {t('bands.linkBand')}
              </button>
            </div>
          )}
        </section>

        <section className="pt-1 border-t border-cream-border space-y-2">
          {mode === 'confirmRemove' ? (
            <div className="space-y-2">
              <p className="text-xs text-cream-inkSoft">
                {t('kids.confirmRemove', { name: child.localNickname })}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setMode(needsBand ? 'listening' : 'idle')}
                  className="flex-1 py-2.5 rounded-xl bg-cream ring-1 ring-black/5 text-sm font-bold text-cream-ink"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmRemove}
                  className="flex-1 py-2.5 rounded-xl bg-vibrant-coral text-white text-sm font-bold"
                >
                  {t('kids.remove')}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setMode('confirmRemove')}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl text-vibrant-coral text-sm font-bold hover:bg-red-50 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              {needsBand
                ? t('kids.cancelAndRemove', { name: child.localNickname })
                : t('kids.removeChild')}
            </button>
          )}
        </section>

        <PhotoSourceModal
          isOpen={photoModalOpen}
          childName={child.localNickname}
          onClose={() => setPhotoModalOpen(false)}
          onPhotoSelected={(dataUrl) => onAvatarChange?.(dataUrl)}
          onRemovePhoto={child.avatarDataUrl ? () => onAvatarChange?.('') : undefined}
        />
      </div>
    </div>,
    document.body,
  );
};
