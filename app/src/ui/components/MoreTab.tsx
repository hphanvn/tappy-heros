import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Trophy,
  RotateCcw,
  Unlink2,
  QrCode,
  ChevronLeft,
  ChevronRight,
  Radio,
  ShieldCheck,
  GraduationCap,
  Sparkles,
  Sun,
  Moon,
  Sunrise,
  DownloadCloud,
  Settings2,
  LineChart,
  ScrollText,
  Trash2,
  Smartphone,
  Pencil,
  Info,
  RefreshCw,
  Users,
  UserPlus,
  UserMinus,
  ArrowRightLeft,
  LogOut,
  KeyRound,
  Link2,
} from 'lucide-react';
import { getPhoneName, setPhoneName } from '../../domain/entities/DeviceIdentity.js';
import type { HouseholdPresence } from '../../domain/ports/IHouseholdSessionPort.js';
import type { ThemeMode } from '../../domain/entities/ThemePreference.js';
import {
  formatFirmwareVersionLabel,
} from '../../domain/entities/HubFirmwareUpdate.js';
import {
  clearAppLog,
  getAppLogEntries,
  hydrateAppLogFromSecureStore,
  subscribeAppLog,
  type AppLogEntry,
} from '../../lib/appEventLog.js';
import { BUILD_NAME, APP_VERSION } from '../../lib/env.js';
import {
  DEV_MODE_TAP_THRESHOLD,
  isDevModeEnabled,
  setDevModeEnabled,
} from '../../lib/devMode.js';
import { useI18n, useT, type TranslateFn } from '../../i18n/index.js';
import { LanguagePicker } from './LanguagePicker.js';

interface MoreTabProps {
  onFactoryResetHub?: () => void;
  /** Wipe IndexedDB / localStorage on this phone (Safari cache clear does not). */
  onClearPhoneData?: () => void;
  onUnpairHub?: () => void;
  onShowPairQrOnHub?: () => void;
  onFirmwareUpdateHub?: () => void;
  /** Probe/request latest firmware from hub via live command/telemetry. */
  onProbeHubFirmware?: () => Promise<void> | void;
  /** Optional initial subpanel (used for tests/direct deep links). */
  initialPanel?: 'home' | 'info' | 'log';
  /** Highlight Update hub firmware when CDN has a newer build than the hub. */
  firmwareUpdateAvailable?: boolean;
  hubFirmwareVersion?: string;
  pendingApprovals: number;
  isHubPaired?: boolean;
  /** Paired + hub online — unlocks AI Coach / Progress / Rewards premium links. */
  hubReadyForPremium?: boolean;
  /** True when at least one child is added and every child has a linked Quest Band. */
  hasLinkedChild?: boolean;
  themeMode?: ThemeMode;
  onThemeModeChange?: (mode: ThemeMode) => void;
  /** Optional toast when developer mode unlocks (parent feedback). */
  onDevModeUnlocked?: () => void;
  onPhoneNameChanged?: (newName: string) => void;
  myParentSeat?: 0 | 1 | null;
  myParentId?: string;
  familyPresence?: HouseholdPresence | null;
  onInviteCoParent?: () => void;
  onRemoveCoParent?: () => void;
  onTransferPrimary?: () => void;
  onLeaveHousehold?: () => void;
  onOpenRecoveryCode?: () => void;
  onCreateSurfaceLink?: () => void;
}

function moreLinks(t: TranslateFn): Array<{
  to: string;
  label: string;
  subtitle: string;
  icon: React.ReactNode;
  requiresLinkedChild?: boolean;
  requiresHubReady?: boolean;
}> {
  return [
    {
      to: '/coach',
      label: t('more.linkCoach'),
      subtitle: t('more.linkCoachSub'),
      icon: <Sparkles className="w-5 h-5" />,
      requiresLinkedChild: true,
      requiresHubReady: true,
    },
    {
      to: '/rewards',
      label: t('more.linkRewards'),
      subtitle: t('more.linkRewardsSub'),
      icon: <Trophy className="w-5 h-5" />,
      requiresLinkedChild: true,
      requiresHubReady: true,
    },
    {
      to: '/review',
      label: t('more.linkReview'),
      subtitle: t('more.linkReviewSub'),
      icon: <ShieldCheck className="w-5 h-5" />,
      requiresLinkedChild: true,
    },
    {
      to: '/progress',
      label: t('more.linkProgress'),
      subtitle: t('more.linkProgressSub'),
      icon: <LineChart className="w-5 h-5" />,
      requiresLinkedChild: true,
      requiresHubReady: true,
    },
    {
      to: '/hub',
      label: t('more.linkHub'),
      subtitle: t('more.linkHubSub'),
      icon: <Radio className="w-5 h-5" />,
    },
    {
      to: '/age-guide',
      label: t('more.linkAge'),
      subtitle: t('more.linkAgeSub'),
      icon: <GraduationCap className="w-5 h-5" />,
    },
  ];
}

function themeOptions(t: TranslateFn): Array<{
  mode: ThemeMode;
  label: string;
  icon: React.ReactNode;
}> {
  return [
    { mode: 'auto', label: t('more.themeAuto'), icon: <Sunrise className="w-3.5 h-3.5" /> },
    { mode: 'day', label: t('more.themeDay'), icon: <Sun className="w-3.5 h-3.5" /> },
    { mode: 'night', label: t('more.themeNight'), icon: <Moon className="w-3.5 h-3.5" /> },
  ];
}

const LINK_TILE = [
  'bg-cream-mint text-vibrant-mint',
  'bg-cream-sky text-vibrant-sky',
  'bg-cream-butter text-vibrant-sun',
  'bg-cream-peach text-vibrant-coral',
] as const;

type MorePanel = 'home' | 'settings' | 'log' | 'info';

function formatLogTime(at: number, locale: string): string {
  try {
    return new Date(at).toLocaleTimeString(locale === 'vi' ? 'vi-VN' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

export const MoreTab: React.FC<MoreTabProps> = ({
  onFactoryResetHub,
  onClearPhoneData,
  onUnpairHub,
  onShowPairQrOnHub,
  onFirmwareUpdateHub,
  onProbeHubFirmware,
  initialPanel,
  firmwareUpdateAvailable = false,
  hubFirmwareVersion = '',
  pendingApprovals,
  isHubPaired = false,
  hubReadyForPremium = true,
  hasLinkedChild = true,
  themeMode = 'auto',
  onThemeModeChange,
  onDevModeUnlocked,
  onPhoneNameChanged,
  myParentSeat = null,
  myParentId = '',
  familyPresence = null,
  onInviteCoParent,
  onRemoveCoParent,
  onTransferPrimary,
  onLeaveHousehold,
  onOpenRecoveryCode,
  onCreateSurfaceLink,
}) => {
  const navigate = useNavigate();
  const t = useT();
  const { locale } = useI18n();
  const [panel, setPanel] = useState<MorePanel>(initialPanel || 'home');
  const [phoneName, setPhoneNameState] = useState(() => getPhoneName());
  const [isEditingPhone, setIsEditingPhone] = useState(false);
  const [editName, setEditName] = useState(phoneName);
  const [devMode, setDevMode] = useState(() => isDevModeEnabled());
  const [devTapCount, setDevTapCount] = useState(0);
  const [logEntries, setLogEntries] = useState<readonly AppLogEntry[]>(() => getAppLogEntries());
  const [isQueryingHubFirmware, setIsQueryingHubFirmware] = useState(false);

  const handleQueryHubFirmware = useCallback(async () => {
    if (isQueryingHubFirmware) return;
    setIsQueryingHubFirmware(true);
    try {
      if (onProbeHubFirmware) {
        await onProbeHubFirmware();
      }
    } finally {
      setTimeout(() => setIsQueryingHubFirmware(false), 2000);
    }
  }, [onProbeHubFirmware, isQueryingHubFirmware]);

  const handleOpenInfo = useCallback(() => {
    setPanel('info');
    void handleQueryHubFirmware();
  }, [handleQueryHubFirmware]);
  const visibleLinks = moreLinks(t);
  const themeOpts = themeOptions(t);
  const themeLabel =
    themeMode === 'day'
      ? t('more.themeDay')
      : themeMode === 'night'
        ? t('more.themeNight')
        : t('more.themeAuto');
  const localeChip = locale === 'vi' ? t('language.vi') : t('language.en');

  useEffect(() => subscribeAppLog(() => setLogEntries(getAppLogEntries())), []);

  // Decrypt phone-persisted audit lines only while developer mode Log is open.
  useEffect(() => {
    if (panel !== 'log' || !devMode) return;
    void hydrateAppLogFromSecureStore().then(() => setLogEntries(getAppLogEntries()));
  }, [panel, devMode]);

  const handleBuildLineTap = () => {
    if (devMode) return;
    const next = devTapCount + 1;
    if (next >= DEV_MODE_TAP_THRESHOLD) {
      setDevModeEnabled(true);
      setDevMode(true);
      setDevTapCount(0);
      onDevModeUnlocked?.();
      return;
    }
    setDevTapCount(next);
  };

  const isPrimarySeat = myParentSeat === null || myParentSeat === undefined || myParentSeat === 0;
  const familySeats =
    familyPresence && familyPresence.seats.length > 0
      ? familyPresence.seats
      : isHubPaired
        ? [
            {
              seat: 0 as const,
              parentId: myParentId || 'self',
              displayName: phoneName,
              role: 'primary' as const,
              hubSynced: true,
              online: true,
              editing: false,
              sessionCount: 1,
              presenceOwnerSessionId: null,
            },
          ]
        : [];
  const hasCoParent = familySeats.some((s) => s.seat === 1);

  const hasHubTools =
    isPrimarySeat &&
    (Boolean(onShowPairQrOnHub && isHubPaired) ||
      Boolean(onUnpairHub && isHubPaired) ||
      Boolean(onOpenRecoveryCode && isHubPaired));

  if (panel === 'log') {
    return (
      <div className="space-y-5 forge-stagger pb-2">
        <header className="px-1 animate-forge-rise space-y-3">
          <button
            type="button"
            onClick={() => setPanel('home')}
            className="forge-press inline-flex items-center gap-1 text-sm font-bold text-vibrant-mint -ml-1 px-1 py-1 rounded-xl"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden />
            {t('more.title')}
          </button>
          <div className="flex items-start justify-between gap-3">
            <h2 className="ui-large-title">{t('more.log')}</h2>
            {logEntries.length > 0 ? (
              <button
                type="button"
                onClick={() => clearAppLog()}
                className="forge-press shrink-0 inline-flex items-center gap-1.5 rounded-2xl bg-cream-lavender px-3 py-2 text-xs font-bold text-cream-inkSoft"
                aria-label={t('more.clearLog')}
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden />
                {t('more.clear')}
              </button>
            ) : null}
          </div>
        </header>

        {logEntries.length === 0 ? (
          <p className="animate-forge-rise px-1 text-sm text-cream-inkSoft">{t('more.noEntries')}</p>
        ) : (
          <ul className="animate-forge-rise space-y-2">
            {logEntries.map((entry) => (
              <li
                key={entry.id}
                className={`rounded-3xl forge-surface px-4 py-3 ${
                  entry.level === 'error'
                    ? 'ring-1 ring-vibrant-coral/25'
                    : entry.level === 'warn'
                      ? 'ring-1 ring-vibrant-sun/30'
                      : ''
                }`}
              >
                <div className="flex items-baseline justify-between gap-2 mb-1">
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className={`text-[10px] font-bold uppercase tracking-[0.14em] px-1.5 py-0.5 rounded-md ${
                        entry.source === 'hub'
                          ? 'bg-cream-sky text-vibrant-sky'
                          : 'bg-cream-lavender text-cream-inkSoft'
                      }`}
                    >
                      {t(`more.logSource.${entry.source}`)}
                    </span>
                    <span className="text-xs font-bold uppercase tracking-[0.12em] text-cream-inkSoft">
                      {t(`more.logLevel.${entry.level}`)}
                    </span>
                  </span>
                  <time className="text-xs font-mono text-cream-inkSoft tabular-nums shrink-0">
                    {formatLogTime(entry.at, locale)}
                  </time>
                </div>
                <p className="text-sm font-semibold text-cream-ink leading-snug whitespace-pre-wrap break-words">
                  {entry.message}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  if (panel === 'info') {
    const appVersionDisplay = formatFirmwareVersionLabel(APP_VERSION) || APP_VERSION;
    const hubVersionDisplay = hubFirmwareVersion
      ? formatFirmwareVersionLabel(hubFirmwareVersion) || hubFirmwareVersion
      : isHubPaired
        ? (isQueryingHubFirmware ? 'Querying hub...' : 'N/A')
        : '—';

    return (
      <div className="space-y-5 forge-stagger pb-2">
        <header className="px-1 animate-forge-rise space-y-3">
          <button
            type="button"
            onClick={() => setPanel('home')}
            className="forge-press inline-flex items-center gap-1 text-sm font-bold text-vibrant-mint -ml-1 px-1 py-1 rounded-xl"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden />
            {t('more.title')}
          </button>
          <h2 className="ui-large-title">{t('more.info')}</h2>
        </header>

        {/* Companion App Section */}
        <section className="animate-forge-rise space-y-2.5">
          <p className="px-1 text-xs font-semibold uppercase tracking-[0.14em] text-cream-inkSoft">
            {t('more.appSection')}
          </p>
          <div className="forge-surface w-full rounded-4xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <span className="ui-headline block">Tappy Heroes PWA</span>
                <span className="text-xs text-cream-inkSoft block mt-0.5">
                  {BUILD_NAME} {devMode ? `· ${t('more.developerOn')}` : ''}
                </span>
              </div>
              <span className="w-10 h-10 rounded-2xl bg-cream-sky text-vibrant-sky flex items-center justify-center shrink-0 shadow-forge">
                <Smartphone className="w-5 h-5" aria-hidden />
              </span>
            </div>

            <div className="pt-2 border-t border-cream-border/60 flex items-center justify-between gap-3 text-xs text-cream-inkSoft">
              <span>{t('more.appVersion')}</span>
              <span className="font-mono text-xs font-semibold text-cream-ink break-all text-right">
                {appVersionDisplay}
              </span>
            </div>
          </div>
        </section>

        {/* Hero Hub Section */}
        <section className="animate-forge-rise space-y-2.5">
          <p className="px-1 text-xs font-semibold uppercase tracking-[0.14em] text-cream-inkSoft">
            {t('more.hubSection')}
          </p>
          <div className="forge-surface w-full rounded-4xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <span className="ui-headline block">Hero Hub</span>
                <span className="text-xs text-cream-inkSoft block mt-0.5">
                  {isHubPaired ? t('more.hubPaired') : t('more.unpaired')}
                </span>
              </div>
              <span
                className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 shadow-forge ${
                  isHubPaired
                    ? 'bg-cream-mint text-vibrant-mint'
                    : 'bg-cream-lavender text-cream-inkSoft'
                }`}
              >
                <Radio className="w-5 h-5" aria-hidden />
              </span>
            </div>

            <div className="pt-2 border-t border-cream-border/60 flex items-center justify-between gap-3 text-xs text-cream-inkSoft">
              <span className="flex items-center gap-1.5">
                <span>{t('more.hubFirmware')}</span>
                {isQueryingHubFirmware && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-vibrant-mint">
                    <span className="w-1.5 h-1.5 rounded-full bg-vibrant-mint animate-ping" />
                    <span>Querying hub...</span>
                  </span>
                )}
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-semibold text-cream-ink break-all text-right">
                  {hubVersionDisplay}
                </span>
                {isHubPaired && onProbeHubFirmware && (
                  <button
                    type="button"
                    onClick={handleQueryHubFirmware}
                    className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 active:scale-95 transition-all text-cream-inkSoft"
                    title="Request latest firmware from hub"
                    aria-label="Request latest firmware from hub"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isQueryingHubFirmware ? 'animate-spin text-vibrant-mint' : ''}`} />
                  </button>
                )}
              </div>
            </div>
          </div>

          {onFirmwareUpdateHub && isHubPaired ? (
            <button
              type="button"
              onClick={onFirmwareUpdateHub}
              className="forge-surface forge-surface-interactive w-full flex items-center gap-3.5 rounded-4xl p-4 text-left"
            >
              <span
                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 shadow-forge ${
                  firmwareUpdateAvailable
                    ? 'bg-cream-mint text-vibrant-mint'
                    : 'bg-cream-lavender text-cream-inkSoft'
                }`}
              >
                <DownloadCloud className="w-5 h-5" aria-hidden />
              </span>
              <span className="flex-1 min-w-0">
                <span className="ui-headline block">
                  {firmwareUpdateAvailable
                    ? t('more.updateFirmware')
                    : t('more.checkFirmware')}
                </span>
                <span className="text-xs text-cream-inkSoft block mt-0.5">
                  {firmwareUpdateAvailable
                    ? t('firmware.promptTitle')
                    : hubVersionDisplay}
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-cream-inkSoft shrink-0" aria-hidden />
            </button>
          ) : null}
        </section>

        <button
          type="button"
          onClick={handleBuildLineTap}
          className="animate-forge-rise w-full px-1 text-left text-xs text-cream-inkSoft/80 select-none"
          aria-label={t('more.build', { name: BUILD_NAME })}
        >
          {t('more.build', { name: BUILD_NAME })}: {APP_VERSION}
          {devMode ? ` · ${t('more.developerOn')}` : ''}
        </button>
      </div>
    );
  }

  if (panel === 'settings') {
    return (
      <div className="space-y-5 forge-stagger pb-2">
        <header className="px-1 animate-forge-rise space-y-3">
          <button
            type="button"
            onClick={() => setPanel('home')}
            className="forge-press inline-flex items-center gap-1 text-sm font-bold text-vibrant-mint -ml-1 px-1 py-1 rounded-xl"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden />
            {t('more.title')}
          </button>
          <h2 className="ui-large-title">{t('more.settings')}</h2>
        </header>

        <LanguagePicker />

        {onThemeModeChange ? (
          <section className="animate-forge-rise rounded-4xl forge-surface p-5 space-y-3">
            <p className="ui-headline">{t('more.appearance')}</p>
            <div className="grid grid-cols-3 gap-2">
              {themeOpts.map((opt) => {
                const active = themeMode === opt.mode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    onClick={() => onThemeModeChange(opt.mode)}
                    className={`forge-press flex flex-col items-center gap-1.5 rounded-2xl px-2 py-3 text-xs font-bold transition-colors duration-200 ease-soft ${
                      active
                        ? 'bg-cream-mint text-vibrant-mint ring-1 ring-vibrant-mint/45 shadow-forge'
                        : 'bg-cream-lavender text-cream-inkSoft ring-1 ring-cream-border'
                    }`}
                  >
                    {opt.icon}
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}

        <section className="animate-forge-rise space-y-2.5">
          <p className="px-1 text-xs font-semibold uppercase tracking-[0.14em] text-cream-inkSoft">
            {t('more.phoneAndHub')}
          </p>
          <div className="forge-surface w-full rounded-4xl p-4 space-y-3">
            <div className="flex items-center gap-3.5">
              <span className="w-11 h-11 rounded-2xl bg-cream-mint text-vibrant-mint flex items-center justify-center shrink-0 shadow-forge">
                <Smartphone className="w-5 h-5" aria-hidden />
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="ui-headline block">{t('more.phoneName')}</span>
                  {!isEditingPhone ? (
                    <button
                      type="button"
                      onClick={() => {
                        setEditName(phoneName);
                        setIsEditingPhone(true);
                      }}
                      className="text-xs text-vibrant-mint font-semibold hover:underline flex items-center gap-1"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden />
                      {t('more.edit')}
                    </button>
                  ) : null}
                </div>
                {!isEditingPhone ? (
                  <span className="text-xs text-cream-ink font-semibold block mt-0.5 truncate">
                    {phoneName}
                  </span>
                ) : null}
              </div>
            </div>

            {isEditingPhone ? (
              <div className="pt-2 border-t border-cream-border/60 flex items-center gap-2">
                <input
                  type="text"
                  value={editName}
                  maxLength={32}
                  onChange={(e) => setEditName(e.target.value)}
                  className="flex-1 px-3 py-1.5 text-xs bg-cream-bg rounded-xl border border-cream-border text-cream-ink focus:outline-none focus:ring-1 focus:ring-vibrant-mint"
                  placeholder="e.g. Jessica's iPhone"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => {
                    const trimmed = editName.trim() || phoneName;
                    setPhoneName(trimmed);
                    setPhoneNameState(trimmed);
                    setIsEditingPhone(false);
                    onPhoneNameChanged?.(trimmed);
                  }}
                  className="px-3 py-1.5 bg-vibrant-mint text-white rounded-xl text-xs font-bold active:scale-95 transition-transform"
                >
                  {t('more.save')}
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditingPhone(false)}
                  className="px-2.5 py-1.5 text-xs text-cream-inkSoft hover:text-cream-ink"
                >
                  {t('common.cancel')}
                </button>
              </div>
            ) : (
              <div className="text-[11px] text-cream-inkSoft/80 pt-1">
                {isHubPaired
                  ? t('more.phoneNameHubHintPaired', { name: phoneName })
                  : t('more.phoneNameHubHintUnpaired')}
              </div>
            )}
          </div>
        </section>

        {isHubPaired ? (
          <section className="animate-forge-rise space-y-2.5" data-testid="family-parents-section">
            <p className="px-1 text-xs font-semibold uppercase tracking-[0.14em] text-cream-inkSoft">
              {t('family.heading', { count: familySeats.length })}
            </p>
            <div className="forge-surface w-full rounded-4xl p-4 space-y-3">
              {familySeats.map((s) => {
                const isSelf = myParentId ? s.parentId === myParentId : s.seat === 0;
                const statusLabel = !s.hubSynced
                  ? t('family.pendingHubSync')
                  : s.editing
                    ? t('family.statusEditing')
                    : s.online
                      ? t('family.statusOnline')
                      : t('family.statusOffline');
                const badgeClass = s.editing || !s.hubSynced
                  ? 'bg-cream-butter text-vibrant-sun'
                  : s.online
                    ? 'bg-cream-mint text-vibrant-mint'
                    : 'bg-cream-lavender text-cream-inkSoft';
                return (
                  <div
                    key={s.parentId || s.seat}
                    data-testid={`family-seat-${s.seat}`}
                    className="flex items-center justify-between gap-3 py-1.5 border-b last:border-b-0 border-cream-border/50"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-xl bg-cream-lavender text-cream-ink flex items-center justify-center shrink-0">
                        <Users className="w-4 h-4" aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-bold text-cream-ink truncate">
                            {s.displayName}
                          </span>
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-cream text-cream-inkSoft">
                            {s.seat === 0 ? t('family.primaryRole') : t('family.coparentRole')}
                          </span>
                          {isSelf ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-cream-sky text-vibrant-sky">
                              {t('family.youBadge')}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${badgeClass}`}>
                      {statusLabel}
                    </span>
                  </div>
                );
              })}
            </div>

            {isPrimarySeat && !hasCoParent && onInviteCoParent ? (
              <button
                type="button"
                data-testid="invite-coparent-btn"
                onClick={onInviteCoParent}
                className="forge-surface forge-surface-interactive w-full flex items-center gap-3.5 rounded-4xl p-4 text-left"
              >
                <span className="w-11 h-11 rounded-2xl bg-cream-mint text-vibrant-mint flex items-center justify-center shrink-0 shadow-forge">
                  <UserPlus className="w-5 h-5" aria-hidden />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="ui-headline block">{t('family.inviteBtn')}</span>
                  <span className="text-xs text-cream-inkSoft block mt-0.5">
                    {t('family.inviteSub')}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-cream-inkSoft shrink-0" aria-hidden />
              </button>
            ) : null}

            {isPrimarySeat && hasCoParent && onRemoveCoParent ? (
              <button
                type="button"
                data-testid="remove-coparent-btn"
                onClick={onRemoveCoParent}
                className="forge-surface forge-surface-interactive w-full flex items-center gap-3.5 rounded-4xl p-4 text-left"
              >
                <span className="w-11 h-11 rounded-2xl bg-cream-peach text-vibrant-coral flex items-center justify-center shrink-0">
                  <UserMinus className="w-5 h-5" aria-hidden />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="ui-headline text-vibrant-coral block">{t('family.removeBtn')}</span>
                  <span className="text-xs text-cream-inkSoft block mt-0.5">
                    {t('family.removeSub')}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-vibrant-coral/70 shrink-0" aria-hidden />
              </button>
            ) : null}

            {isPrimarySeat && hasCoParent && onTransferPrimary ? (
              <button
                type="button"
                data-testid="transfer-primary-btn"
                onClick={onTransferPrimary}
                className="forge-surface forge-surface-interactive w-full flex items-center gap-3.5 rounded-4xl p-4 text-left"
              >
                <span className="w-11 h-11 rounded-2xl bg-cream-butter text-vibrant-sun flex items-center justify-center shrink-0">
                  <ArrowRightLeft className="w-5 h-5" aria-hidden />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="ui-headline block">{t('family.transferBtn')}</span>
                  <span className="text-xs text-cream-inkSoft block mt-0.5">
                    {t('family.transferSub')}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-cream-inkSoft shrink-0" aria-hidden />
              </button>
            ) : null}

            {!isPrimarySeat && onLeaveHousehold ? (
              <button
                type="button"
                data-testid="leave-household-btn"
                onClick={onLeaveHousehold}
                className="forge-surface forge-surface-interactive w-full flex items-center gap-3.5 rounded-4xl p-4 text-left"
              >
                <span className="w-11 h-11 rounded-2xl bg-cream-peach text-vibrant-coral flex items-center justify-center shrink-0">
                  <LogOut className="w-5 h-5" aria-hidden />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="ui-headline text-vibrant-coral block">{t('family.leaveBtn')}</span>
                  <span className="text-xs text-cream-inkSoft block mt-0.5">
                    {t('family.leaveSub')}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-vibrant-coral/70 shrink-0" aria-hidden />
              </button>
            ) : null}

            {onCreateSurfaceLink ? (
              <button
                type="button"
                data-testid="create-surface-link-btn"
                onClick={onCreateSurfaceLink}
                className="forge-surface forge-surface-interactive w-full flex items-center gap-3.5 rounded-4xl p-4 text-left"
              >
                <span className="w-11 h-11 rounded-2xl bg-cream-sky text-vibrant-sky flex items-center justify-center shrink-0 shadow-forge">
                  <Link2 className="w-5 h-5" aria-hidden />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="ui-headline block">{t('more.surfaceLink')}</span>
                  <span className="text-xs text-cream-inkSoft block mt-0.5">
                    {t('more.surfaceLinkSub')}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-cream-inkSoft shrink-0" aria-hidden />
              </button>
            ) : null}
          </section>
        ) : null}

        {hasHubTools ? (
          <section className="animate-forge-rise space-y-2.5">
            <p className="px-1 text-xs font-semibold uppercase tracking-[0.14em] text-cream-inkSoft">
              {t('more.hubControls')}
            </p>

            {onOpenRecoveryCode && isHubPaired ? (
              <button
                type="button"
                data-testid="open-recovery-code-btn"
                onClick={onOpenRecoveryCode}
                className="forge-surface forge-surface-interactive w-full flex items-center gap-3.5 rounded-4xl p-4 text-left"
              >
                <span className="w-11 h-11 rounded-2xl bg-cream-butter text-vibrant-sun flex items-center justify-center shrink-0 shadow-forge">
                  <KeyRound className="w-5 h-5" aria-hidden />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="ui-headline block">{t('more.recoveryCode')}</span>
                  <span className="text-xs text-cream-inkSoft block mt-0.5">
                    {t('more.recoveryCodeSub')}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-cream-inkSoft shrink-0" aria-hidden />
              </button>
            ) : null}

            {onShowPairQrOnHub && isHubPaired ? (
              <button
                type="button"
                onClick={onShowPairQrOnHub}
                className="forge-surface forge-surface-interactive w-full flex items-center gap-3.5 rounded-4xl p-4 text-left"
              >
                <span className="w-11 h-11 rounded-2xl bg-cream-sky text-vibrant-sky flex items-center justify-center shrink-0 shadow-forge">
                  <QrCode className="w-5 h-5" aria-hidden />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="ui-headline block">{t('more.showPairQr')}</span>
                  <span className="text-xs text-cream-inkSoft block mt-0.5">
                    {t('more.showPairQrSub')}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-cream-inkSoft shrink-0" aria-hidden />
              </button>
            ) : null}

            {onUnpairHub && isHubPaired ? (
              <button
                type="button"
                onClick={onUnpairHub}
                className="forge-surface forge-surface-interactive w-full flex items-center gap-3.5 rounded-4xl p-4 text-left"
              >
                <span className="w-11 h-11 rounded-2xl bg-cream-lavender text-cream-inkSoft flex items-center justify-center shrink-0 shadow-forge">
                  <Unlink2 className="w-5 h-5" aria-hidden />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="ui-headline block">{t('more.unpair')}</span>
                  <span className="text-xs text-cream-inkSoft block mt-0.5">
                    {t('more.unpairSub')}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-cream-inkSoft shrink-0" aria-hidden />
              </button>
            ) : null}
          </section>
        ) : null}

        {onClearPhoneData || (onFactoryResetHub && isHubPaired && isPrimarySeat) ? (
          <section className="animate-forge-rise space-y-2.5">
            <p className="ui-section px-1">{t('more.reset')}</p>
            {onClearPhoneData ? (
              <button
                type="button"
                onClick={onClearPhoneData}
                className="forge-surface forge-surface-interactive w-full flex items-center gap-3.5 rounded-4xl p-4 text-left"
              >
                <span className="w-11 h-11 rounded-2xl bg-cream-peach text-vibrant-coral flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" aria-hidden />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="ui-headline text-vibrant-coral block">{t('more.clearPhoneData')}</span>
                  <span className="text-xs text-cream-inkSoft block mt-0.5">
                    {t('more.clearPhoneDataSub')}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-vibrant-coral/70 shrink-0" aria-hidden />
              </button>
            ) : null}
            {onFactoryResetHub && isHubPaired && isPrimarySeat ? (
              <button
                type="button"
                onClick={onFactoryResetHub}
                className="forge-surface forge-surface-interactive w-full flex items-center gap-3.5 rounded-4xl p-4 text-left"
              >
                <span className="w-11 h-11 rounded-2xl bg-cream-peach text-vibrant-coral flex items-center justify-center shrink-0">
                  <RotateCcw className="w-5 h-5" aria-hidden />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="ui-headline text-vibrant-coral block">{t('more.factoryReset')}</span>
                  <span className="text-xs text-cream-inkSoft block mt-0.5">
                    {t('more.factoryResetSub')}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-vibrant-coral/70 shrink-0" aria-hidden />
              </button>
            ) : null}
          </section>
        ) : null}

        <button
          type="button"
          onClick={handleBuildLineTap}
          className="animate-forge-rise w-full px-1 text-left text-xs text-cream-inkSoft/80 select-none"
          aria-label={t('more.build', { name: BUILD_NAME })}
        >
          {t('more.build', { name: BUILD_NAME })}
          {devMode ? ` · ${t('more.developerOn')}` : ''}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5 forge-stagger pb-2">
      <header className="px-1 animate-forge-rise">
        <h2 className="ui-large-title">{t('more.title')}</h2>
      </header>

      {pendingApprovals > 0 && hasLinkedChild && (
        <button
          type="button"
          onClick={() => navigate('/review')}
          className="animate-forge-rise forge-surface-interactive w-full text-left rounded-4xl bg-cream-peach ring-1 ring-vibrant-coral/25 p-4 flex items-center justify-between shadow-forge"
        >
          <p className="ui-headline text-vibrant-coral">
            {t(
              pendingApprovals === 1 ? 'more.pendingReview' : 'more.pendingReviewPlural',
              { count: pendingApprovals }
            )}
          </p>
          <ChevronRight className="w-5 h-5 text-vibrant-coral" />
        </button>
      )}

      <section className="animate-forge-rise space-y-2.5">
        {visibleLinks.map((link, idx) => {
          const missingHub = Boolean(link.requiresHubReady && !hubReadyForPremium);
          const missingChild = Boolean(link.requiresLinkedChild && !hasLinkedChild);
          const locked = missingHub || missingChild;
          const subtitle = missingChild
            ? t('more.needChild')
            : missingHub
              ? t('more.needHub')
              : link.subtitle;
          return (
            <button
              key={link.to}
              type="button"
              onClick={() => {
                if (missingChild) {
                  navigate('/children');
                  return;
                }
                if (missingHub) {
                  navigate('/hub');
                  return;
                }
                navigate(link.to);
              }}
              className={`forge-surface forge-surface-interactive w-full flex items-center gap-3.5 rounded-4xl px-4 py-3.5 text-left ${
                locked ? 'opacity-70' : ''
              }`}
            >
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 shadow-forge ${
                  LINK_TILE[idx % LINK_TILE.length]
                }`}
              >
                {link.icon}
              </div>
              <div className="flex-1 min-w-0">
                <p className="ui-headline">{link.label}</p>
                <p className="text-xs text-cream-inkSoft mt-0.5 truncate">{subtitle}</p>
              </div>
              <ChevronRight className="w-4 h-4 text-cream-inkSoft shrink-0" />
            </button>
          );
        })}
      </section>

      <section className="animate-forge-rise space-y-2.5">
        <button
          type="button"
          onClick={() => setPanel('settings')}
          className="forge-surface forge-surface-interactive w-full flex items-center gap-3.5 rounded-4xl px-4 py-3.5 text-left"
        >
          <div className="w-11 h-11 rounded-2xl bg-cream-lavender text-cream-ink flex items-center justify-center shrink-0 shadow-forge">
            <Settings2 className="w-5 h-5" aria-hidden />
          </div>
          <div className="flex-1 min-w-0">
            <p className="ui-headline">{t('more.openSettings')}</p>
            <p className="text-xs text-cream-inkSoft mt-0.5 truncate">{t('more.openSettingsSub')}</p>
          </div>
          <span className="ui-footnote shrink-0 max-w-[7.5rem] truncate text-right">
            {themeLabel} · {localeChip}
          </span>
          <ChevronRight className="w-4 h-4 text-cream-inkSoft shrink-0" aria-hidden />
        </button>

        <button
          type="button"
          onClick={handleOpenInfo}
          className="forge-surface forge-surface-interactive w-full flex items-center gap-3.5 rounded-4xl px-4 py-3.5 text-left"
        >
          <div className="w-11 h-11 rounded-2xl bg-cream-sky text-vibrant-sky flex items-center justify-center shrink-0 shadow-forge">
            <Info className="w-5 h-5" aria-hidden />
          </div>
          <div className="flex-1 min-w-0">
            <p className="ui-headline">{t('more.info')}</p>
            <p className="text-xs text-cream-inkSoft mt-0.5 truncate">{t('more.infoSub')}</p>
          </div>
          <ChevronRight className="w-4 h-4 text-cream-inkSoft shrink-0" aria-hidden />
        </button>
        {devMode ? (
          <button
            type="button"
            onClick={() => setPanel('log')}
            className="forge-surface forge-surface-interactive w-full flex items-center gap-3.5 rounded-4xl px-4 py-3.5 text-left"
          >
            <div className="w-11 h-11 rounded-2xl bg-cream-sky text-vibrant-sky flex items-center justify-center shrink-0 shadow-forge">
              <ScrollText className="w-5 h-5" aria-hidden />
            </div>
            <p className="ui-headline flex-1 min-w-0">{t('more.log')}</p>
            <ChevronRight className="w-4 h-4 text-cream-inkSoft shrink-0" aria-hidden />
          </button>
        ) : null}
      </section>
    </div>
  );
};
