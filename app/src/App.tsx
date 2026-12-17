import { useState, useEffect, useCallback, useRef, useMemo, lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AppLayout } from './ui/components/AppLayout.js';
import {
  hubBusyReasonGraceMs,
  hubOfflineTimerDelayMs,
  isHubReadyForPremium,
  parseHubTransportBusy,
  presenceOnBrokerReconnect,
  presenceOnForegroundResume,
  shouldArmHubOfflineTimer,
  shouldCountHubPresence,
  shouldHandleForegroundResume,
  type HubPresence,
} from './ui/components/hubPresence.js';
import { HomeDashboard } from './ui/components/HomeDashboard.js';
import { AdventureArtModal } from './ui/components/AdventureArtModal.js';
import { QuestsPage } from './ui/components/QuestsPage.js';
import { QuestBandsTab } from './ui/components/QuestBandsTab.js';
import { ReviewPage } from './ui/components/ReviewPage.js';
import { MilestonesTab } from './ui/components/MilestonesTab.js';
import { CurriculumTab } from './ui/components/CurriculumTab.js';
import { MoreTab } from './ui/components/MoreTab.js';
import { CoachTab } from './ui/coach/CoachTab.js';
import { ProgressTab } from './ui/progress/ProgressTab.js';
import { ChildrenPage } from './ui/components/ChildrenPage.js';
const PetArenaPage = lazy(() =>
  import('./ui/components/PetArenaPage.js').then((m) => ({
    default: m.PetArenaPage,
  }))
);
import { VoiceRecordPage } from './ui/components/VoiceRecordPage.js';
import { ToastStack, AppToast, ToastTone, ToastAction } from './ui/components/ToastStack.js';
import { pushAppLog, pushAppLogBatch } from './lib/appEventLog.js';
import { isDevModeEnabled } from './lib/devMode.js';
import { InstallBanner } from './ui/components/InstallBanner.js';
import { HoldUntilHouseholdReady } from './ui/components/HoldUntilHouseholdReady.js';
import { PremiumHubGate } from './ui/components/PremiumHubGate.js';
import { ClearHouseholdReportModal } from './ui/components/ClearHouseholdReportModal.js';
import { confirmDangerousAction } from './lib/confirmDangerousAction.js';
import { useI18n, type TranslateFn } from './i18n/index.js';
import { UnpairCodeModal } from './ui/components/UnpairCodeModal.js';
import { UnpairConfirmModal } from './ui/components/UnpairConfirmModal.js';
import { RecoveryCodeModal } from './ui/components/RecoveryCodeModal.js';
import { HardwareOnboardingModal } from './ui/components/HardwareOnboardingModal.js';
import { EditLockBanner } from './ui/components/EditLockBanner.js';
import { CoParentInviteModal } from './ui/components/CoParentInviteModal.js';
import { useEditLock } from './ui/hooks/useEditLock.js';
import { DoHouseholdSessionAdapter } from './adapters/household/DoHouseholdSessionAdapter.js';
import type { DoCredentials, HouseholdPresence } from './domain/ports/IHouseholdSessionPort.js';
import {
  applyDeltaToEntityMap,
  buildHouseholdSnapshot,
  diffEntityMapsToOps,
  entityMapToHouseholdState,
  rowsToEntityMap,
  snapshotToEntityMap,
  writeCoachLocalStates,
  type HouseholdEntityMap,
  type HydratedHouseholdState,
} from './domain/services/HouseholdSnapshotCodec.js';
import {
  executeCleanRoomWipe,
  registerClosableIndexedDb,
} from './domain/services/PwaCleanRoomWipe.js';
import {
  computeHubAttestation,
  computeSeatHash,
  deriveHubCmdKey,
} from './domain/entities/PairingCrypto.js';
import { getPhoneName } from './domain/entities/DeviceIdentity.js';
import {
  clearPairingHandoff,
  restoreDefaultManifestLink,
} from './adapters/pwa/pairingHandoff.js';
import { FirmwareUpdatePromptModal } from './ui/components/FirmwareUpdatePromptModal.js';
import { AddChildModal, type CreateChildRequest } from './ui/components/AddChildModal.js';
import { stockBuddySlug, genderFromHeroSlug } from './domain/heroes/HeroCatalog.js';
import { PushNotificationManager } from './adapters/pwa/PushNotificationManager.js';
import {
  isMidnightAutoApproveEnabled,
  setMidnightAutoApproveEnabled,
} from './domain/entities/MidnightAutoApprove.js';
import {
  type ThemeMode,
  readThemeMode,
  writeThemeMode,
  resolveTheme,
  applyResolvedTheme,
  syncThemeFromPreference,
  msUntilNextThemeBoundary,
} from './domain/entities/ThemePreference.js';

import { ChildProfile, MAX_HOUSEHOLD_CHILDREN } from './domain/entities/ChildProfile.js';
import { isDuplicateChildNickname } from './domain/entities/childNicknames.js';
import { PointLedger } from './domain/entities/PointLedger.js';
import {
  TaskDefinition,
  TaskExecution,
  livingAssignedChildIds,
  normalizeTaskDefinition,
  scrubChildFromTasks,
} from './domain/entities/ChoreTask.js';
import { coachDraftsAlreadyOnChild } from './domain/entities/questTitles.js';
import { tasksForChild } from './lib/taskProgress.js';

function titleForTaskId(taskId: string, tasks: TaskDefinition[]): string | undefined {
  const title = tasks.find((t) => t.id === taskId)?.title?.trim();
  return title || undefined;
}
import {
  collectEvolutionInbox,
  countAwaitingEvolutionApproval,
  countGeneratingEvolution,
  createEvolutionService,
  isPersistedPreviewUrl,
  listDueDailyOutfitJobs,
  mergeEvolutionByChildId,
  nextDailyOutfitFireMs,
  rehydrateEvolutionPreview,
  upsertTaskDefinition,
  usedClassLabelsForChild,
  allClassLabelsHistoryForChild,
  type EvolutionService,
  type TaskEvolutionState,
} from './domain/evolution/index.js';
import { mergeTaskExecutions } from './domain/entities/TaskExecutionMerge.js';
import { type WeekendBoss } from './domain/entities/HeroProgression.js';
import {
  applyGameplayAfterQuestComplete,
  ensureWeekendBoss,
  mintAiQuestPetFromEvolution,
} from './domain/services/GameplayService.js';
import {
  loadWeekendBoss,
  persistWeekendBoss,
} from './adapters/persistence/GameplayLocalStore.js';
import { QuestBand } from './domain/entities/QuestBand.js';
import { QuestBandManager } from './domain/services/QuestBandManager.js';
import { MilestoneReward } from './domain/entities/MilestoneReward.js';
import {
  loadMilestonesForChild,
  milestonesToPersistRows,
  saveMilestoneOverlays,
} from './domain/coach/MilestonePersistence.js';
import { ParentalAuditService } from './domain/services/ParentalAuditService.js';
import { IndexedDbOfflineCacheAdapter } from './adapters/persistence/IndexedDbOfflineCacheAdapter.js';
import { IndexedDbCoachStore } from './adapters/persistence/IndexedDbCoachStore.js';
import { LocalBillingGate } from './adapters/billing/LocalBillingGate.js';
import { rebuildProfileFromExecutions } from './domain/coach/CoachOutcomeService.js';
import { buildMirrorWeekATasks } from './domain/coach/probeToTask.js';
import { coachDraftToTask } from './domain/coach/coachDraftToTask.js';
import { canStartMirrorWeek } from './domain/coach/mirrorWeek.js';
import type { GeneratedQuestDraft } from './domain/coach/types.js';
import { MqttWebSocketAdapter } from './adapters/mqtt/MqttWebSocketAdapter.js';
import { uploadVoiceNoteToCdn } from './adapters/cdn/uploadVoiceNote.js';
import {
  HubNewBandScannedEvent,
  buildHubSetupTopic,
  parseHubNewBandScannedEvent,
  serializeBandAssignedPayload
} from './domain/entities/HubSetupContracts.js';
import {
  SYNC_ACTIONS,
  buildQuestOutcomeAck,
  buildSyncHandshakeRequest,
  hubIdFromHouseholdTopic,
  parseSyncHandshakeResponse,
  parseSyncRequest,
} from './domain/entities/SyncContracts.js';
import {
  buildArmCoparentInviteEnvelope,
  buildDiagSubscribeEnvelope,
  buildHubCmdTopic,
  buildParentPresenceSummaryEnvelope,
  buildParentPresenceTopic,
  buildRegisterCoparentEnvelope,
  parseDiagLogEvent,
  readHfmpHubId,
} from './domain/entities/HfmpContracts.js';
import {
  DEFAULT_OTA_MANIFEST_URL,
  HUB_PAIRING_ACTIONS,
  buildHubAdminTopic,
  buildHubClaimPayload,
  buildHubReleasePayload,
  buildV2DirectReleasePayload,
  buildV2SyncSeatsPayload,
  buildV2RevocationTombstone,
  buildHubRevocationTopic,
  signV2CommandFields,
  isPairEpochRevoked,
  getLocalPairEpoch,
  setLocalPairEpoch,
  buildFirmwareUpdatePayload,
  clearDoSession,
  clearPendingClaimNonce,
  getOrCreateDeviceClientId,
  getPairedHubId,
  parseHubPairingAck,
  parseOtaProgressEvent,
  parseHubSetupDeepLink,
  readDoSession,
  readPendingClaimNonce,
  rememberPendingClaimNonce,
  setDeviceClientId,
  setPairedHubId,
  reloadForPendingLocalPwaWipe,
  scheduleLocalPwaWipeForNextBoot,
  parseHubPairingStatus,
  shouldRevokeLocalPairing,
  writeDoSession,
} from './domain/entities/HubPairingContracts.js';
import {
  clearOtaSnooze,
  dismissOtaVersion,
  estimateOtaDownloadPercent,
  estimateOtaWatchdogMs,
  fetchOtaManifest,
  formatFirmwareVersionLabel,
  isFirmwareFromExpectedHub,
  isFirmwareNewer,
  isPhoneFullyPairedForOta,
  parseHubTelemetryFirmwareVersion,
  rememberHubFirmwareVersion,
  shouldAutoRemindFirmwareUpdate,
  shouldOfferFirmwareUpdate,
  snoozeOtaPrompt,
} from './domain/entities/HubFirmwareUpdate.js';
import { SyncOrchestrator } from './domain/services/SyncOrchestrator.js';
import {
  buildHouseholdStateSyncBody,
  countAssignableHubQuestSlots,
  countWiredHubQuests,
} from './domain/services/HouseholdQuestSync.js';
import {
  hubOutcomeEventId,
  hubOutcomeIdempotencyKey,
  InboundOutcomeDedupe,
  legacyHubOutcomeKeys,
} from './domain/services/InboundOutcomeDedupe.js';
import {
  buildClearHouseholdReport,
  type ClearHouseholdReport,
} from './domain/services/ClearHouseholdReport.js';
import {
  buildCompanionStateTopic,
  writeLocalCompanionWipedAt,
  type CompanionStateSnapshot,
} from './domain/services/CompanionCrossSync.js';
import { IndexedDbSyncOutboxAdapter } from './adapters/persistence/IndexedDbSyncOutboxAdapter.js';
import { IndexedDbConfigRevisionStore } from './adapters/persistence/IndexedDbConfigRevisionStore.js';
import type * as THREE from 'three';
import { generatePet25dPortrait } from './domain/pets/PetPortraitService.js';
import {
  getPetSpecies,
  isAiQuestPet,
  type PetAccessoryId,
  type PetCompanionState,
  type PetSpeciesId,
} from './domain/pets/PetCompanion.js';
import {
  loadPet3dCatalog,
  resolveCatalogEntryForSpecies,
} from './domain/pets/Pet3dCatalog.js';
import {
  GatewayModel3dAdapter,
  model3dConfigFromEnv,
} from './adapters/ai/model3d/GatewayModel3dAdapter.js';
import { httpCdnObjectStoreFromEnv } from './adapters/ai/storage/HttpCdnObjectStore.js';
import {
  craftPet3dAndHubPlate,
  syncLive3dSnapshotToHub,
} from './domain/pets/Pet3dService.js';

const HOUSEHOLD_ID = 'hh-1';
/** Unset until Pair QR / claim — never ship a real device id as the default. */
const DEFAULT_HUB_ID = '';
const HUB_ID_STORAGE_KEY = 'tappyheroes.hubId';
/** Hub telemetry heartbeats every ~25s — mark offline after ~3 missed beats. */
const HUB_OFFLINE_AFTER_MS = 90 * 1000;
/**
 * After FIRMWARE_UPDATE starts, the hub pauses MQTTS for the HTTPS download.
 * Suppress offline/connecting flapping for this long so A2HS / Chrome do not look
 * "broken" while magic is pouring in (binary OTA often exceeds 90s).
 * Prefer hub `transport.busy_reason` when present; this remains a phone-local floor.
 */
const HUB_OTA_PRESENCE_GRACE_MS = 5 * 60 * 1000;
/**
 * Pair QR can appear while hub MQTT is still pending (Wi‑Fi up, TLS not yet).
 * Auto-claim waits for this hub's telemetry; if it never arrives, surface Retry
 * instead of spinning forever on "waiting for hub online".
 *
 * Must exceed the hub's steady telemetry interval (~25s). Older builds used 45s and
 * failed when the glass already said "Hub online" but the next QoS0 beat was still
 * far away. Hub Pair QR now also pulses telemetry ~5s; 120s is belt-and-suspenders.
 */
const PAIR_WAIT_HUB_ONLINE_MS = 120 * 1000;
const IS_DEV = import.meta.env.DEV;

/** Capture Pair QR deep link before React Router redirects /setup → /home (drops query). */
function readLaunchSetupDeepLink() {
  if (typeof window === 'undefined') return null;
  return parseHubSetupDeepLink(window.location.search, window.location.hash);
}

let launchSetupDeepLink: ReturnType<typeof readLaunchSetupDeepLink> = readLaunchSetupDeepLink();

function clearLaunchSetupDeepLink(): void {
  launchSetupDeepLink = null;
}


/** Local calendar day key for completion dedupe (hub NFC + parent review). */
function localDayKey(ms: number = Date.now()): string {
  const d = new Date(ms);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/** Stable per-child/day completion key for hub NFC inbound (and parent complete paths). */
function completionIdempotencyKey(childId: string, taskId: string, atMs: number = Date.now()): string {
  return `complete_${childId}_${taskId}_${localDayKey(atMs)}`;
}

function isSameLocalDay(aMs: number, bMs: number = Date.now()): boolean {
  return localDayKey(aMs) === localDayKey(bMs);
}

/**
 * Normalize hub QUEST_OUTCOME timestamps for Review.
 * Hub RTC before NTP (or mild skew across local midnight) must not bury NFC taps
 * as "yesterday" — midnight catch-up would AUTO_APPROVE them before a parent looks.
 */
export function normalizeHubCompletedAt(hubTimeMs: number, nowMs: number = Date.now()): number {
  if (!Number.isFinite(hubTimeMs) || hubTimeMs <= 0) return nowMs;
  if (Math.abs(nowMs - hubTimeMs) > 12 * 3600 * 1000) return nowMs;
  if (localDayKey(hubTimeMs) !== localDayKey(nowMs)) return nowMs;
  return hubTimeMs;
}

/** True when a pending Review row is old enough for midnight catch-up (prior day + ≥12h). */
export function isStalePendingForMidnightCatchUp(
  completedAt: number,
  nowMs: number = Date.now()
): boolean {
  if (!Number.isFinite(completedAt) || completedAt <= 0) return false;
  if (localDayKey(completedAt) === localDayKey(nowMs)) return false;
  return nowMs - completedAt > 12 * 3600 * 1000;
}

/**
 * Dedup hub QUEST_OUTCOME / handshake rows for Review.
 *
 * - Exact event / idempotency match → skip (incl. already APPROVED retries)
 * - Same child+task+local-day still PENDING_APPROVAL → skip (one Waiting row)
 * - Same day already APPROVED/AUTO_APPROVED with a *new* event_id → allow
 *   a fresh PENDING row. Stale outbox catch-up normalized onto "today" (#207)
 *   must not block the real same-day NFC from appearing in Review.
 */
export function isDuplicateInboundCompletion(
  prior: TaskExecution[],
  opts: {
    childId: string;
    taskId: string;
    completedAt: number;
    idempotencyKey: string;
    executionId?: string;
    /** Keys earlier app versions stored for the same hub record. */
    alternateKeys?: readonly string[];
  }
): boolean {
  return prior.some((ex) => {
    if (ex.idempotencyKey === opts.idempotencyKey) return true;
    if (ex.idempotencyKey && opts.alternateKeys?.includes(ex.idempotencyKey)) return true;
    if (opts.executionId && ex.executionId === opts.executionId) return true;
    return (
      ex.childId === opts.childId &&
      ex.taskId === opts.taskId &&
      ex.status === 'PENDING_APPROVAL' &&
      isSameLocalDay(ex.completedAt, opts.completedAt)
    );
  });
}


const LEGACY_SEED_TASK_IDS = new Set([
  'task-101',
  'task-102',
  'task-103',
  'task-104',
]);


/** Keep Pair QR query when /setup is redirected into the SPA home route. */
const PAIRING_REASON_KEYS: Record<string, string> = {
  already_paired: 'alreadyPaired',
  busy: 'alreadyPaired',
  household_full: 'householdFull',
  invalid_nonce: 'invalidNonce',
  invite_expired: 'invalidNonce',
  invalid_invite: 'invalidNonce',
  not_paired: 'notPaired',
  not_owner: 'notOwner',
  mismatch: 'notOwner',
  awaiting_code: 'awaitingCode',
  wrong_code: 'wrongCode',
  ota_unavailable: 'otaUnavailable',
  ota_busy: 'otaBusy',
  manifest_not_published: 'manifestNotPublished',
  manifest_forbidden: 'manifestForbidden',
  bad_url: 'downloadFailed',
  manifest_failed: 'downloadFailed',
  download_failed: 'downloadFailed',
  code_expired: 'codeExpired',
  unpair_timeout: 'codeExpired',
  cancelled: 'cancelled',
  bad_request: 'badRequest',
  missing_client_id: 'badRequest',
};

function pairingReasonMessage(reason: string | undefined, t: TranslateFn): string {
  if (typeof reason === 'string' && reason.startsWith('Manifest HTTP error')) {
    return t('app.pairing.downloadFailed');
  }
  const key = reason ? PAIRING_REASON_KEYS[reason] : undefined;
  if (key) return t(`app.pairing.${key}`);
  return reason ? t('app.pairing.failedReason', { reason }) : t('app.pairing.failed');
}

/** Soft failures while the hub is still coming online — keep retrying within PAIR_WAIT. */
function isRetryableAutoClaimError(err: unknown, t: TranslateFn): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  if (!msg) return true;
  return (
    msg === t('app.pairingTimeout') ||
    msg === t('app.pairingSuperseded') ||
    msg === t('app.brokerNotPaired') ||
    msg === t('app.brokerUnreachable') ||
    msg.startsWith('Hub is offline') ||
    msg.startsWith('Cloud broker disconnected')
  );
}

/** Localize sync/broker errors raised below the UI; already-localized messages pass through. */
function syncErrorMessage(e: unknown, fallback: string, t: TranslateFn): string {
  const raw = e instanceof Error ? e.message : '';
  if (!raw) return fallback;
  if (raw.startsWith('Hub rejected sync')) return t('app.syncRejected');
  if (raw.startsWith('Hub did not acknowledge sync')) return t('app.syncNoAck');
  if (
    raw.startsWith('Hub is offline') ||
    raw.startsWith('Cloud broker disconnected')
  ) {
    return t('app.syncQueuedOffline');
  }
  if (raw.startsWith('Household sync payload too large')) return t('app.syncPayloadTooLarge');
  if (raw.startsWith('MQTT connect timed out') || raw.includes('MQTT client is not connected')) {
    return t('app.brokerUnreachable');
  }
  return raw;
}

const IMAGE_WARNING_KEYS: Array<[string, string]> = [
  ['Gemini image quota is used up', 'app.imageQuota'],
  ['AI image gateway is not configured correctly', 'app.imageGatewayConfig'],
  ['AI could not create a photo look', 'app.imagePlaceholder'],
];

function imageWarningMessage(warning: string, t: TranslateFn): string {
  const hit = IMAGE_WARNING_KEYS.find(([prefix]) => warning.startsWith(prefix));
  return hit ? t(hit[1]) : warning;
}

function RedirectSetupToHome() {
  const { search, hash } = useLocation();
  return <Navigate to={`/home${search}${hash}`} replace />;
}

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const { t: translate } = useI18n();
  const translateRef = useRef(translate);
  translateRef.current = translate;
  /** Stable across renders so long-lived callbacks/effects always read the current locale. */
  const t = useCallback<TranslateFn>((path, vars) => translateRef.current(path, vars), []);
  const [childrenList, setChildrenList] = useState<ChildProfile[]>([]);
  const [selectedChild, setSelectedChild] = useState<ChildProfile | null>(null);
  const [weekendBoss, setWeekendBoss] = useState<WeekendBoss | null>(() => loadWeekendBoss());
  const weekendBossRef = useRef<WeekendBoss | null>(weekendBoss);
  weekendBossRef.current = weekendBoss;
  const executionsRef = useRef<TaskExecution[]>([]);
  const childrenListRef = useRef<ChildProfile[]>([]);
  const tasksRef = useRef<TaskDefinition[]>([]);
  /** Gameplay deferred until IndexedDB children hydrate (MQTT outbox can beat IDB). */
  const inboundOutcomeDedupeRef = useRef(new InboundOutcomeDedupe());
  const pendingGameplayRef = useRef<
    Array<{
      childId: string;
      questId: string;
      completedAtMs: number;
      executions: TaskExecution[];
    }>
  >([]);
  const PENDING_GAMEPLAY_KEY = 'tappyheroes.pendingGameplay';
  const persistPendingGameplay = () => {
    try {
      sessionStorage.setItem(
        PENDING_GAMEPLAY_KEY,
        JSON.stringify(
          pendingGameplayRef.current.map(({ childId, questId, completedAtMs }) => ({
            childId,
            questId,
            completedAtMs,
          }))
        )
      );
    } catch {
      /* ignore quota / private mode */
    }
  };
  const loadPendingGameplay = (): Array<{
    childId: string;
    questId: string;
    completedAtMs: number;
  }> => {
    try {
      const raw = sessionStorage.getItem(PENDING_GAMEPLAY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (row): row is { childId: string; questId: string; completedAtMs: number } =>
          Boolean(row) &&
          typeof row === 'object' &&
          typeof (row as { childId?: unknown }).childId === 'string' &&
          typeof (row as { questId?: unknown }).questId === 'string' &&
          typeof (row as { completedAtMs?: unknown }).completedAtMs === 'number'
      );
    } catch {
      return [];
    }
  };
  const clearPersistedPendingGameplay = () => {
    try {
      sessionStorage.removeItem(PENDING_GAMEPLAY_KEY);
    } catch {
      /* ignore */
    }
  };
  const [isAddChildModalOpen, setIsAddChildModalOpen] = useState(false);
  const [adventureArtModalOpen, setAdventureArtModalOpen] = useState(false);
  const adventureArtAwaitingPrevRef = useRef(0);
  // Companion PWA is parent-only — kid play is hub + Quest Band.
  const [midnightAutoApprove, setMidnightAutoApprove] = useState(() =>
    isMidnightAutoApproveEnabled()
  );
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => readThemeMode());
  const [toasts, setToasts] = useState<AppToast[]>([]);
  const toastIdRef = useRef(0);

  const pushToast = useCallback(
    (
      message: string,
      tone: ToastTone = 'info',
      opts?: { action?: ToastAction; durationMs?: number }
    ) => {
      toastIdRef.current += 1;
      const id = toastIdRef.current;
      setToasts((prev) => [
        ...prev,
        { id, message, tone, ...(opts?.action ? { action: opts.action } : {}), ...(opts?.durationMs ? { durationMs: opts.durationMs } : {}) },
      ]);
    },
    []
  );

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Ledger state: 100k closed economy per child. Child starts at 0 pts, parent holds the full 100k pool.
  const [ledger, setLedger] = useState(() => new PointLedger('', HOUSEHOLD_ID, 0, 100000, 1));
  /** In-memory per-child ledgers so sibling completions do not clobber the selected child's balance. */
  const ledgersByChildRef = useRef<Map<string, PointLedger>>(new Map());
  const questAutoPushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runGameplayAfterCompleteRef = useRef<
    | ((
        childId: string,
        questId: string,
        completedAtMs: number,
        executionsSnapshot?: TaskExecution[]
      ) => void)
    | null
  >(null);
  const [tasks, setTasks] = useState<TaskDefinition[]>([]);
  tasksRef.current = tasks;
  const [bandManager] = useState(() => new QuestBandManager([]));
  const [bands, setBands] = useState<QuestBand[]>([]);
  const [milestones, setMilestones] = useState<MilestoneReward[]>([]);

  // Task Executions & Audit Queue — empty until real hub events arrive
  const [executions, setExecutions] = useState<TaskExecution[]>([]);
  executionsRef.current = executions;
  childrenListRef.current = childrenList;

  // Adapters
  const [db] = useState(() => new IndexedDbOfflineCacheAdapter());
  const [coachStore] = useState(() => new IndexedDbCoachStore());
  const [billingGate] = useState(() => new LocalBillingGate());
  const [mqttClient] = useState(() => new MqttWebSocketAdapter());
  const [syncOutbox] = useState(() => new IndexedDbSyncOutboxAdapter());
  const [configRevisions] = useState(() => new IndexedDbConfigRevisionStore());
  const [doAdapter] = useState(() => new DoHouseholdSessionAdapter());
  /** Hero Evolution — Muse-primary (`evo-face-25d`); Class Kit via kill-switch / fallback. */
  const [evolutionService] = useState<EvolutionService>(() => createEvolutionService());
  const model3dConfig = useMemo(() => model3dConfigFromEnv(), []);
  const model3dProvider = useMemo(
    () => new GatewayModel3dAdapter(model3dConfig),
    [model3dConfig]
  );
  const canCraft3d = Boolean(model3dConfig);

  const [pendingPairEpoch, setPendingPairEpoch] = useState<string>(() => launchSetupDeepLink?.pairEpoch || '');
  const [pendingPairSecret, setPendingPairSecret] = useState<string>(() => launchSetupDeepLink?.pairSecret || '');
  const [pendingRecoveryCode, setPendingRecoveryCode] = useState<string>('');
  const pendingRecoveryCodeRef = useRef(pendingRecoveryCode);
  pendingRecoveryCodeRef.current = pendingRecoveryCode;
  const [revokedNotice, setRevokedNotice] = useState(false);
  const [unpairConfirmModal, setUnpairConfirmModal] = useState<{
    open: boolean;
    busy: boolean;
    error: string | null;
    defaultTransferPrimary: boolean;
  }>({ open: false, busy: false, error: null, defaultTransferPrimary: false });
  const [recoveryCodeModal, setRecoveryCodeModal] = useState<{
    open: boolean;
    mode: 'view' | 'enter';
    code: string;
    busy: boolean;
    error: string | null;
  }>({ open: false, mode: 'view', code: '', busy: false, error: null });
  const isCleanRoomWipingRef = useRef<boolean>(false);

  // Register IndexedDB adapters so Clean-Room Wipe closes live connections before deleteDatabase.
  useEffect(() => {
    const unsubs = [
      registerClosableIndexedDb(() => db.close()),
      registerClosableIndexedDb(() => coachStore.close()),
      registerClosableIndexedDb(() => syncOutbox.close()),
      registerClosableIndexedDb(() => configRevisions.close()),
    ];
    return () => {
      for (const u of unsubs) u();
    };
  }, [db, coachStore, syncOutbox, configRevisions]);

  // Dual-parent Cloudflare Free SQLite Durable Object state
  const [doSession, setDoSession] = useState<DoCredentials | null>(() => readDoSession());
  const [doConnected, setDoConnected] = useState(false);
  const [doPresence, setDoPresence] = useState<HouseholdPresence | null>(null);
  const doSessionRef = useRef(doSession);
  doSessionRef.current = doSession;
  const doSessionActiveRef = useRef<boolean>(Boolean(doSession));
  doSessionActiveRef.current = Boolean(doSession);
  const doConnectedRef = useRef<boolean>(false);
  doConnectedRef.current = doConnected;
  const applyingDoPatchRef = useRef<boolean>(false);
  const lastSyncedDoEntitiesRef = useRef<HouseholdEntityMap>(new Map());
  const flushDoCommitRef = useRef<(() => Promise<void>) | null>(null);
  const doCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const doCommitInFlightRef = useRef<boolean>(false);
  const doCommitPendingRef = useRef<boolean>(false);
  const activeEditHoldersRef = useRef<Set<string>>(new Set());
  const pendingOutcomeFailoverRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const unpairTransferPrimaryRef = useRef<boolean>(false);
  const lastRegisteredSeat1Ref = useRef<string>('');
  const lastConfiguredWillTopicRef = useRef<string>('');
  const [questForceCollapseVersion, setQuestForceCollapseVersion] = useState(0);
  const [onboardingPairMode, setOnboardingPairMode] = useState<'primary' | 'coparent'>(() =>
    launchSetupDeepLink?.mode === 'coparent' ? 'coparent' : 'primary'
  );
  const [onboardingHouseholdGen, setOnboardingHouseholdGen] = useState<number>(
    () => launchSetupDeepLink?.householdGen || 0
  );
  const [coParentInviteModal, setCoParentInviteModal] = useState<{
    open: boolean;
    busy: boolean;
    error: string | null;
    inviteNonce: string;
    expiresAt: number | null;
    householdGen: number;
  }>({
    open: false,
    busy: false,
    error: null,
    inviteNonce: '',
    expiresAt: null,
    householdGen: 1,
  });

  const editLock = useEditLock({
    adapter: doAdapter,
    sessionActive: Boolean(doSession),
    connected: doConnected,
    presence: doPresence,
    onPeerTakeover: (byName) => {
      activeEditHoldersRef.current.clear();
      setIsAddChildModalOpen(false);
      setQuestForceCollapseVersion((v) => v + 1);
      pushToast(t('editLock.peerTookOver', { name: byName }), 'info');
    },
  });

  /**
   * Eager task commit — ref first, then React state. Callers that sync in the same
   * turn must use the returned list (never re-read after a deferred setState).
   */
  const commitTasks = useCallback(
    (next: TaskDefinition[], persist?: TaskDefinition | TaskDefinition[]) => {
      tasksRef.current = next;
      setTasks(next);
      if (persist) {
        const list = Array.isArray(persist) ? persist : [persist];
        for (const task of list) void db.saveTaskDefinition(task);
      }
      return next;
    },
    [db]
  );

  const patchEvolutionChild = useCallback(
    (taskId: string, childId: string, state: TaskEvolutionState) => {
      // In the new pet companion gameplay, auto-promote generated pets with manifest to ready
      // so the hub immediately receives the pet without blocking the child's quest tap.
      let effectiveState = state;
      if (
        effectiveState.status === 'awaiting_approval' &&
        effectiveState.manifest &&
        !effectiveState.error
      ) {
        effectiveState = {
          ...effectiveState,
          status: 'ready',
          manifest: { ...effectiveState.manifest, status: 'ready' },
        };
      }

      if (effectiveState.status === 'awaiting_approval' && effectiveState.imageWarning) {
        pushToast(imageWarningMessage(effectiveState.imageWarning, t), 'error');
      }
      if (
        effectiveState.status === 'ready' &&
        typeof effectiveState.error === 'string' &&
        effectiveState.imageDebug?.startsWith('DAILY_OUTFIT_FAILED')
      ) {
        pushAppLog(
          `Adventure outfit refresh failed: ${effectiveState.error.slice(0, 160)}`,
          'warn'
        );
      }
      const prev = tasksRef.current;
      const idx = prev.findIndex((t) => t.id === taskId);
      if (idx === -1) return;
      const current = prev[idx]!;
      const nextTask = normalizeTaskDefinition({
        ...current,
        evolutionByChildId: mergeEvolutionByChildId(current.evolutionByChildId, {
          [childId]: effectiveState,
        }),
      });
      const copy = [...prev];
      copy[idx] = nextTask;
      commitTasks(copy, nextTask);
      // Push state so hub receives updated points and inCollection status
      if (effectiveState.manifest && !effectiveState.error) {
        queueMicrotask(() => {
          void handleSyncTasksToHubRef.current?.({
            tasksOverride: tasksRef.current,
            silent: true,
          });
        });
      }
    },
    [commitTasks, pushToast]
  );

  const persistLedger = useCallback((next: PointLedger) => {
    if (!next.childId) return;
    ledgersByChildRef.current.set(next.childId, next);
    void db.saveLedgerBalance({
      childId: next.childId,
      householdId: next.householdId,
      childBalance: next.childBalance,
      parentBalance: next.parentBalance,
      cycleIndex: next.cycleIndex,
      updatedAt: Date.now(),
    });
  }, [db]);

  const loadLedgerForChild = useCallback(async (childId: string) => {
    if (!childId) return;
    const cached = ledgersByChildRef.current.get(childId);
    if (cached) {
      setLedger(cached.clone());
      return;
    }
    try {
      const stored = await db.getLedgerBalance(childId);
      if (stored && typeof stored.childBalance === 'number' && typeof stored.parentBalance === 'number') {
        const restored = new PointLedger(
          childId,
          stored.householdId || HOUSEHOLD_ID,
          stored.childBalance,
          stored.parentBalance,
          stored.cycleIndex || 1
        );
        // Re-bind day's completion keys from executions so remounts stay idempotent.
        // (executions may still be hydrating — also re-run when executions load)
        ledgersByChildRef.current.set(childId, restored);
        setLedger(restored);
        // Constructor auto-settles exhausted pools (parent 0 → 100k, kid → 0).
        // Persist so a stale DB row never reloads as parent=0.
        if (
          restored.parentBalance !== stored.parentBalance ||
          restored.childBalance !== stored.childBalance ||
          restored.cycleIndex !== (stored.cycleIndex || 1)
        ) {
          persistLedger(restored);
        }
        return;
      }
    } catch (e) {
      console.warn('[Ledger] Failed to load persisted balance', e);
    }
    const fresh = new PointLedger(childId, HOUSEHOLD_ID, 0, 100000, 1);
    ledgersByChildRef.current.set(childId, fresh);
    setLedger(fresh);
    void db.saveLedgerBalance({
      childId,
      householdId: HOUSEHOLD_ID,
      childBalance: 0,
      parentBalance: 100000,
      cycleIndex: 1,
      updatedAt: Date.now(),
    });
  }, [db, persistLedger]);

  const [hubId, setHubIdState] = useState(() => {
    if (launchSetupDeepLink?.hubId) return launchSetupDeepLink.hubId;
    try {
      return localStorage.getItem(HUB_ID_STORAGE_KEY) || DEFAULT_HUB_ID;
    } catch {
      return DEFAULT_HUB_ID;
    }
  });
  const hubIdRef = useRef(hubId);
  hubIdRef.current = hubId;

  const syncOrchestratorRef = useRef<SyncOrchestrator | null>(null);
  if (!syncOrchestratorRef.current) {
    syncOrchestratorRef.current = new SyncOrchestrator({
      householdId: HOUSEHOLD_ID,
      getHubId: () => hubIdRef.current,
      mqtt: mqttClient,
      outbox: syncOutbox,
      revisions: configRevisions,
      getClientId: () => getOrCreateDeviceClientId(),
      getLockEpoch: () => doAdapter.getLockEpoch() || undefined,
      getPhoneName: () => getPhoneName(),
    });
  }
  const syncOrchestrator = syncOrchestratorRef.current;
  /**
   * Waits for HUB_CLAIM_ACK / HUB_RELEASE_ACK / FIRMWARE_UPDATE_ACK on inbound.
   * Keyed by request_id so OTA's long follow-up waiter cannot clobber Unpair/Claim
   * (that produced "Superseded by another pairing request").
   */
  const pendingPairingByRequestIdRef = useRef(
    new Map<
      string,
      {
        resolve: (ack: {
          ok: boolean;
          reason?: string;
          pair_epoch?: string;
          attestation?: string;
          seat_rev?: number;
        }) => void;
        reject: (err: Error) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    >()
  );
  /** Tracks target hub ID while claimHubExclusive is awaiting confirmation. */
  const inFlightClaimTargetHubIdRef = useRef<string | null>(null);
  /** Dedup hub diag_log batches published on both /evt and legacy inbound. */
  const recentDiagLogIdsRef = useRef<Set<string>>(new Set());
  /** Dedup hub events published on both /evt and legacy inbound. */
  const recentInboundEventIdsRef = useRef<Set<string>>(new Set());
  const [isHubPaired, setIsHubPaired] = useState(() => {
    const paired = getPairedHubId();
    if (!paired) return false;
    try {
      const stored = localStorage.getItem(HUB_ID_STORAGE_KEY) || DEFAULT_HUB_ID;
      return Boolean(stored && paired.trim().toLowerCase() === stored.trim().toLowerCase());
    } catch {
      return false;
    }
  });
  const isHubPairedRef = useRef(isHubPaired);
  isHubPairedRef.current = isHubPaired;
  /** Live verified firmware version reported by the currently connected hub (not stale localStorage). */
  const [liveHubFirmwareVersion, setLiveHubFirmwareVersion] = useState<string>(() => {
    rememberHubFirmwareVersion('');
    return '';
  });
  const liveHubFirmwareVersionRef = useRef<string>('');
  const [cdnFirmwareVersion, setCdnFirmwareVersion] = useState<string>('');
  const [otaReleaseNotes, setOtaReleaseNotes] = useState<string>('');
  const [isOtaPromptOpen, setIsOtaPromptOpen] = useState(false);
  const [otaPromptBusy, setOtaPromptBusy] = useState(false);
  /** Real-time OTA progress and status reported by the hub. */
  const [isOtaUpdating, setIsOtaUpdating] = useState(false);
  const isOtaUpdatingRef = useRef(false);
  const otaInitialVersionRef = useRef<string>('');
  const otaTargetVersionRef = useRef<string>('');
  const [otaProgressPercent, setOtaProgressPercent] = useState<number | null>(null);
  const [otaProgressStatus, setOtaProgressStatus] = useState<string>('');
  const [otaProgressStage, setOtaProgressStage] = useState<string>('downloading');
  /** True once a live OTA_PROGRESS event arrived from the hub (not local sim). */
  const [otaProgressLive, setOtaProgressLive] = useState(false);
  const otaProgressLiveRef = useRef(false);
  /** Last time a live OTA_PROGRESS tick arrived — used to resume ETA when MQTT goes dark. */
  const otaLastLiveProgressAtRef = useRef(0);
  const otaLastLivePercentRef = useRef(0);
  const otaProgressSimTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  /** True while hub is expected to be dark on MQTT during an accepted firmware flash. */
  const [hubOtaInFlight, setHubOtaInFlight] = useState(false);
  const otaPromptedRef = useRef<string>('');
  const hubOtaUntilRef = useRef(0);
  /** Wall-clock until which hub `transport.busy_reason` suppresses Offline (CDN/OTA lease). */
  const hubBusyUntilRef = useRef(0);
  /** Only auto-ask after a live telemetry firmware_version (not stale localStorage). */
  const hubFirmwareLiveRef = useRef(false);
  /** Live pair-gate snapshot so CDN fetch cannot open OTA mid Pair/reclaim. */
  const otaPairGateRef = useRef({
    isHubPaired: false,
    pairFlowOpen: false,
    pendingClaimNonce: '',
    autoClaimStatus: 'idle' as 'idle' | 'pairing' | 'success' | 'error',
  });

  const handleSyncTasksToHubRef = useRef<
    ((opts?: {
      silent?: boolean;
      requestId?: string;
      childrenOverride?: ChildProfile[];
      executionsOverride?: TaskExecution[];
      tasksOverride?: TaskDefinition[];
      expectAck?: boolean;
      configVersion?: number;
      force?: boolean;
      throwOnError?: boolean;
      skipCompanionChannels?: boolean;
      allowEmptyHousehold?: boolean;
    }) => Promise<void | { configVersion: number }>) | null
  >(null);
  const handleSyncBandsToHubRef = useRef<
    ((opts?: {
      childrenOverride?: ChildProfile[];
      silent?: boolean;
      expectAck?: boolean;
      configVersion?: number;
    }) => Promise<void>) | null
  >(null);

  const setHubId = useCallback((next: string) => {
    setHubIdState(next);
    try {
      localStorage.setItem(HUB_ID_STORAGE_KEY, next);
    } catch {
      /* ignore quota / private mode */
    }
    const paired = getPairedHubId();
    setIsHubPaired(Boolean(paired && next && paired.trim().toLowerCase() === next.trim().toLowerCase()));
  }, []);
  // Physical hub presence (not just PWA↔broker). Start as connecting; offline only after
  // HUB_OFFLINE_AFTER_MS with no hub message / heartbeat.
  const [hubPresence, setHubPresence] = useState<HubPresence>('connecting');
  const hubPresenceRef = useRef<HubPresence>(hubPresence);
  hubPresenceRef.current = hubPresence;
  const [unpairCodeModal, setUnpairCodeModal] = useState<{
    open: boolean;
    busy: boolean;
    error: string | null;
  }>({ open: false, busy: false, error: null });
  const isHubConnected = hubPresence === 'online';
  const hubReadyForPremium = isHubReadyForPremium(isHubPaired, hubPresence);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isOnboardingModalOpen, setIsOnboardingModalOpen] = useState(false);
  const companionHydratedFromIdbRef = useRef(false);
  /** React-visible twin of companionHydratedFromIdbRef — drives route redirect gating. */
  const [householdHydrated, setHouseholdHydrated] = useState(false);
  const publishCompanionSnapshotRef = useRef<(() => Promise<void>) | null>(null);

  const openPairFlow = useCallback(() => {
    setIsOnboardingModalOpen(true);
  }, []);

  const performCleanRoomWipeAndReload = useCallback(
    async (opts?: { redirectTo?: string; broadcast?: boolean; markRevoked?: boolean }) => {
      if (isCleanRoomWipingRef.current) return;
      isCleanRoomWipingRef.current = true;
      try {
        try {
          restoreDefaultManifestLink();
        } catch {
          /* ignore */
        }
        try {
          doAdapter.disconnect();
        } catch {
          /* ignore */
        }
        clearDoSession();
        setLocalPairEpoch(null);
        doSessionRef.current = null;
        doSessionActiveRef.current = false;
        doConnectedRef.current = false;
        setDoSession(null);
        setDoPresence(null);
        setDoConnected(false);
        setPairedHubId(null);
        setIsHubPaired(false);
        setPendingClaimNonce('');
        setPendingPairEpoch('');
        setPendingPairSecret('');
        setPendingRecoveryCode('');
        lastSyncedDoEntitiesRef.current = new Map();
        await syncOrchestratorRef.current?.clearOutbox().catch(() => {});
        const wipeRes = await executeCleanRoomWipe({ broadcast: opts?.broadcast ?? true });
        if (!wipeRes.allIndexedDbsDeleted) {
          await scheduleLocalPwaWipeForNextBoot();
        }
        if (opts?.markRevoked) {
          try {
            sessionStorage.setItem('tappyheroes.revokedNotice', '1');
          } catch {
            /* ignore */
          }
        }
      } finally {
        if (typeof window !== 'undefined') {
          const target = opts?.redirectTo || '/home';
          if (window.location.pathname !== target || window.location.search || window.location.hash) {
            window.location.replace(target);
          } else {
            window.location.reload();
          }
        }
      }
    },
    [doAdapter]
  );
  const performCleanRoomWipeAndReloadRef = useRef(performCleanRoomWipeAndReload);
  performCleanRoomWipeAndReloadRef.current = performCleanRoomWipeAndReload;
  const [pendingClaimNonce, setPendingClaimNonce] = useState(() => {
    // If this device is already paired, do not initialize with a stale claim nonce
    const paired = getPairedHubId();
    if (paired) {
      clearPendingClaimNonce();
      return '';
    }
    if (launchSetupDeepLink?.nonce) {
      rememberPendingClaimNonce(launchSetupDeepLink.nonce);
      return launchSetupDeepLink.nonce;
    }
    return typeof window !== 'undefined' ? readPendingClaimNonce() : '';
  });
  const [isMqttConnected, setIsMqttConnected] = useState(false);
  /** Tracks developer-mode unlock so hub diag subscribe can start without reload. */
  const [devModeOn, setDevModeOn] = useState(() => isDevModeEnabled());
  const [mqttConnectError, setMqttConnectError] = useState<string | null>(null);
  const [autoClaimStatus, setAutoClaimStatus] = useState<'idle' | 'pairing' | 'success' | 'error'>('idle');
  const [autoClaimError, setAutoClaimError] = useState<string | null>(null);
  /** Bumps on Retry so the auto-claim effect restarts without depending on status flips. */
  const [autoClaimEpoch, setAutoClaimEpoch] = useState(0);
  const autoClaimInFlightRef = useRef(false);
  const autoClaimStatusRef = useRef(autoClaimStatus);
  autoClaimStatusRef.current = autoClaimStatus;
  const [lastScannedBand, setLastScannedBand] = useState<HubNewBandScannedEvent | null>(null);
  // Hub heartbeat: use a ref so we can safely mutate the timer id without triggering re-renders
  const hubHeartbeatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Wall-clock of last attributed hub message — survives OS timer freezes. */
  const lastHubSeenAtRef = useRef(0);

  const armHubOfflineTimer = useCallback(() => {
    if (hubHeartbeatTimerRef.current) clearTimeout(hubHeartbeatTimerRef.current);
    hubHeartbeatTimerRef.current = null;
    // Homescreen PWAs suspend JS while backgrounded — do not arm a silence timer
    // that will fire as a stale "Hub offline" the moment the OS resumes the page.
    if (
      typeof document !== 'undefined' &&
      !shouldArmHubOfflineTimer(document.visibilityState === 'hidden')
    ) {
      return;
    }
    const otaRemaining = Math.max(0, hubOtaUntilRef.current - Date.now());
    const busyRemaining = Math.max(0, hubBusyUntilRef.current - Date.now());
    const delay = hubOfflineTimerDelayMs({
      baseOfflineMs: HUB_OFFLINE_AFTER_MS,
      otaRemainingMs: otaRemaining,
      busyRemainingMs: busyRemaining,
    });
    hubHeartbeatTimerRef.current = setTimeout(() => {
      if (
        typeof document !== 'undefined' &&
        !shouldArmHubOfflineTimer(document.visibilityState === 'hidden')
      ) {
        return;
      }
      // Still inside an accepted OTA / HTTPS-lease window — stay "connecting", not offline.
      if (Date.now() < hubOtaUntilRef.current || Date.now() < hubBusyUntilRef.current) {
        setHubPresence('connecting');
        armHubOfflineTimer();
        return;
      }
      setHubOtaInFlight(false);
      setHubPresence('offline');
      liveHubFirmwareVersionRef.current = '';
      setLiveHubFirmwareVersion('');
      hubFirmwareLiveRef.current = false;
    }, delay);
  }, []);

  const isOtaUpgradeApplied = useCallback((currentVer?: string | null) => {
    if (!currentVer) return false;
    const cleanVer = currentVer.trim();
    const target = otaTargetVersionRef.current.trim();
    const initial = otaInitialVersionRef.current.trim();
    if (target && cleanVer === target) return true;
    if (initial && isFirmwareNewer(cleanVer, initial)) return true;
    return false;
  }, []);

  const completeOtaSuccess = useCallback(
    (fwVersion?: string, force: boolean = false) => {
      if (!isOtaUpdatingRef.current) return;
      if (!force && fwVersion && !isOtaUpgradeApplied(fwVersion)) {
        return;
      }
      isOtaUpdatingRef.current = false;
      otaProgressLiveRef.current = false;
      otaLastLiveProgressAtRef.current = 0;
      otaLastLivePercentRef.current = 0;
      otaInitialVersionRef.current = '';
      otaTargetVersionRef.current = '';
      if (otaProgressSimTimerRef.current) {
        clearInterval(otaProgressSimTimerRef.current);
        otaProgressSimTimerRef.current = null;
      }
      hubOtaUntilRef.current = 0;
      setHubOtaInFlight(false);
      setOtaProgressPercent(100);
      setOtaProgressStatus(t('firmware.updateSuccess'));
      setOtaProgressStage('restarting');
      setOtaProgressLive(false);
      pushToast(t('firmware.updateSuccess'), 'success');
      pushAppLog(`OTA complete — hub running ${fwVersion || 'latest firmware'}`, 'info', 'hub');

      setTimeout(() => {
        setIsOtaUpdating(false);
        setIsOtaPromptOpen(false);
        setCdnFirmwareVersion('');
        setOtaReleaseNotes('');
      }, 2500);
    },
    [t, pushToast, isOtaUpgradeApplied]
  );

  const markHubPresent = useCallback(() => {
    lastHubSeenAtRef.current = Date.now();
    if (isOtaUpdatingRef.current && isOtaUpgradeApplied(liveHubFirmwareVersionRef.current)) {
      completeOtaSuccess(liveHubFirmwareVersionRef.current);
    }
    setHubPresence('online');
    armHubOfflineTimer();
  }, [armHubOfflineTimer, completeOtaSuccess, isOtaUpgradeApplied]);

  /** Only the paired/selected hub may flip the Online chip (shared hh-1 tenancy). */
  const noteHubPresent = useCallback(
    (topic: string, payloadHubId?: string | null) => {
      const fromTopic = hubIdFromHouseholdTopic(topic);
      const messageHubId = (payloadHubId || fromTopic || '').trim();
      const expected = hubIdRef.current || getPairedHubId() || '';
      if (
        !shouldCountHubPresence({
          expectedHubId: expected,
          messageHubId: messageHubId || null,
        })
      ) {
        return false;
      }
      markHubPresent();
      return true;
    },
    [markHubPresent]
  );

  /**
   * Nudge MQTT + ask the paired hub for a handshake so presence can leave
   * "Connecting" without waiting for the next 60s telemetry beat.
   */
  const probeHubPresence = useCallback(async () => {
    try {
      mqttClient.ensureConnected?.();
    } catch {
      /* ignore */
    }
    if (!mqttClient.isConnected()) return;
    if (!getPairedHubId()) return;
    const targetHub = hubIdRef.current || getPairedHubId();
    if (!targetHub) return;
    try {
      const localVer = await syncOrchestrator.getConfigVersion();
      const handshakePayload = buildSyncHandshakeRequest({
        pwaConfigVersion: localVer,
        householdId: HOUSEHOLD_ID,
        clientId: getOrCreateDeviceClientId(),
      });
      const topic = buildHubCmdTopic(HOUSEHOLD_ID, targetHub);
      await mqttClient.publish(
        topic,
        new TextEncoder().encode(JSON.stringify(handshakePayload)),
        1
      );
      console.info('[Sync] Handshake requested (presence probe)', { targetHub, localVer });
    } catch (err) {
      console.warn('[Sync] Presence probe handshake failed', err);
    }
  }, [mqttClient, syncOrchestrator]);
  const probeHubPresenceRef = useRef(probeHubPresence);
  probeHubPresenceRef.current = probeHubPresence;

  // Only adopt a discovered hubId if it already matches the explicitly expected hubId.
  // Passive wildcard MQTT chatter must never hijack an unpaired or paired device.
  const adoptDiscoveredHubId = useCallback((incomingHubId: string) => {
    const incoming = incomingHubId.trim();
    const expected = (hubIdRef.current || getPairedHubId() || '').trim();
    if (!incoming || !expected) return false;
    if (incoming.toLowerCase() !== expected.toLowerCase()) {
      return false;
    }
    return true;
  }, []);

  // From app start, wait for the first heartbeat before showing Offline (same window).
  useEffect(() => {
    armHubOfflineTimer();
    return () => {
      if (hubHeartbeatTimerRef.current) clearTimeout(hubHeartbeatTimerRef.current);
    };
  }, [armHubOfflineTimer]);

  // Surface a notice banner inside Onboarding if the phone was auto-wiped after revocation/reset.
  useEffect(() => {
    try {
      if (sessionStorage.getItem('tappyheroes.revokedNotice') === '1') {
        sessionStorage.removeItem('tappyheroes.revokedNotice');
        setRevokedNotice(true);
        openPairFlow();
      }
    } catch {
      /* ignore */
    }
  }, [openPairFlow]);

  // Parse Pair QR fragments (/pair#h=&e=&s=, /join#h=&e=&i=) and legacy /setup?hub_id=&nonce= deep links.
  useEffect(() => {
    try {
      const liveLink = parseHubSetupDeepLink(
        location.search || window.location.search,
        location.hash || window.location.hash
      );
      const adoptedClientId = liveLink?.clientId || launchSetupDeepLink?.clientId || '';
      if (adoptedClientId) {
        setDeviceClientId(adoptedClientId);
      }
      const currentPaired = (hubIdRef.current || getPairedHubId() || '').trim();
      const deepLink = liveLink?.hubId
        ? liveLink
        : launchSetupDeepLink?.hubId
          ? launchSetupDeepLink
          : null;

      const scrubAddressBar = () => {
        if (typeof window === 'undefined' || !window.history?.replaceState) return;
        try {
          const url = new URL(window.location.href);
          if (
            url.hash ||
            url.searchParams.has('hub_id') ||
            url.searchParams.has('hubId') ||
            url.searchParams.has('nonce') ||
            url.searchParams.has('token') ||
            url.searchParams.has('setup') ||
            url.searchParams.has('mode') ||
            url.searchParams.has('hh_gen') ||
            url.searchParams.has('v')
          ) {
            url.searchParams.delete('hub_id');
            url.searchParams.delete('hubId');
            url.searchParams.delete('nonce');
            url.searchParams.delete('token');
            url.searchParams.delete('setup');
            url.searchParams.delete('mode');
            url.searchParams.delete('hh_gen');
            url.searchParams.delete('v');
            window.history.replaceState({}, '', url.pathname + url.search);
          }
        } catch {
          /* ignore */
        }
      };

      // If already paired to the same hub+epoch and no new QR secret/nonce was scanned, just tidy URL.
      const localEp = getLocalPairEpoch() || doSessionRef.current?.pairEpoch || '';
      const hasNewV2Claim = Boolean(deepLink?.pairEpoch && deepLink?.pairSecret);
      const sameHubAndEpoch =
        isHubPaired &&
        currentPaired &&
        deepLink?.hubId &&
        currentPaired.toLowerCase() === deepLink.hubId.toLowerCase() &&
        (!deepLink.pairEpoch || !localEp || localEp === deepLink.pairEpoch);

      if (sameHubAndEpoch && !liveLink?.nonce && !hasNewV2Claim) {
        clearPendingClaimNonce();
        clearPairingHandoff();
        clearLaunchSetupDeepLink();
        setPendingClaimNonce('');
        scrubAddressBar();
        return;
      }

      const params = new URLSearchParams(location.search || window.location.search);
      const isExplicitSetupPath =
        params.get('setup') === 'true' ||
        location.pathname.endsWith('/setup') ||
        window.location.pathname.endsWith('/setup') ||
        location.pathname.endsWith('/pair') ||
        window.location.pathname.endsWith('/pair') ||
        location.pathname.endsWith('/join') ||
        window.location.pathname.endsWith('/join');

      if (deepLink?.hubId) {
        // v2 fragment (#h=&e=&s=) arriving while paired to a different hub or old epoch:
        // clean-room wipe prior household first, then proceed immediately with claim in state.
        if (
          isHubPaired &&
          currentPaired &&
          (currentPaired.toLowerCase() !== deepLink.hubId.toLowerCase() ||
            (deepLink.pairEpoch && localEp && localEp !== deepLink.pairEpoch))
        ) {
          void (async () => {
            try {
              doAdapter.disconnect();
            } catch {
              /* ignore */
            }
            clearDoSession();
            setLocalPairEpoch(null);
            doSessionRef.current = null;
            doSessionActiveRef.current = false;
            setDoSession(null);
            setDoPresence(null);
            setPairedHubId(null);
            setIsHubPaired(false);
            setChildrenList([]);
            childrenListRef.current = [];
            setTasks([]);
            bandManager.hydrate([]);
            setBands([]);
            setExecutions([]);
            lastSyncedDoEntitiesRef.current = new Map();
            await executeCleanRoomWipe({ broadcast: false });
            setHubId(deepLink.hubId);
            if (deepLink.mode === 'coparent') {
              setOnboardingPairMode('coparent');
              setOnboardingHouseholdGen(deepLink.householdGen || 0);
              setPendingClaimNonce(deepLink.nonce || '');
              setPendingPairEpoch(deepLink.pairEpoch || '');
              setPendingPairSecret('');
            } else {
              setOnboardingPairMode('primary');
              setOnboardingHouseholdGen(0);
              setPendingPairEpoch(deepLink.pairEpoch || '');
              setPendingPairSecret(deepLink.pairSecret || '');
              setPendingClaimNonce(deepLink.nonce || '');
            }
            setAutoClaimStatus('idle');
            setAutoClaimError(null);
            setAutoClaimEpoch((n) => n + 1);
            openPairFlow();
          })();
          clearLaunchSetupDeepLink();
          scrubAddressBar();
          return;
        }

        setHubId(deepLink.hubId);
        if (deepLink.mode === 'coparent') {
          setOnboardingPairMode('coparent');
          setOnboardingHouseholdGen(deepLink.householdGen || 0);
          setPendingClaimNonce(deepLink.nonce || '');
          setPendingPairEpoch(deepLink.pairEpoch || '');
          setPendingPairSecret('');
          setAutoClaimStatus('idle');
          setAutoClaimError(null);
          clearLaunchSetupDeepLink();
          scrubAddressBar();
          openPairFlow();
          return;
        }
        setOnboardingPairMode('primary');
        setOnboardingHouseholdGen(0);
        if (deepLink.pairEpoch && deepLink.pairSecret) {
          setPendingPairEpoch(deepLink.pairEpoch);
          setPendingPairSecret(deepLink.pairSecret);
          setPendingClaimNonce('');
          clearPendingClaimNonce();
          clearLaunchSetupDeepLink();
          scrubAddressBar();
          if (autoClaimStatusRef.current === 'error') {
            setAutoClaimStatus('idle');
            setAutoClaimError(null);
            setAutoClaimEpoch((n) => n + 1);
          }
          openPairFlow();
          return;
        }
        if (deepLink.nonce) {
          rememberPendingClaimNonce(deepLink.nonce);
          setPendingClaimNonce(deepLink.nonce);
          if (autoClaimStatusRef.current === 'error') {
            setAutoClaimStatus('idle');
            setAutoClaimError(null);
            setAutoClaimEpoch((n) => n + 1);
          }
        }
        if (
          !isHubPaired ||
          !currentPaired ||
          currentPaired.toLowerCase() !== deepLink.hubId.toLowerCase() ||
          isExplicitSetupPath
        ) {
          openPairFlow();
        }
        clearLaunchSetupDeepLink();
        scrubAddressBar();
        return;
      }

      const requestedHubId = params.get('hub_id');
      if (requestedHubId) {
        setHubId(requestedHubId);
      }
      if (isExplicitSetupPath) {
        openPairFlow();
      }
    } catch (e) {
      console.warn('[URL params parse error]', e);
    }
  }, [setHubId, openPairFlow, location.search, location.hash, location.pathname, isHubPaired, doAdapter, bandManager]);

  // Restore static manifest on mount (retires dynamic blob: manifest rewriting).
  useEffect(() => {
    restoreDefaultManifestLink();
  }, []);

  // Load children + bands + tasks from IndexedDB (future: same port, D1 adapter).
  useEffect(() => {
    const rehydrateIdempotency = (ledgers: Map<string, PointLedger>, execs: TaskExecution[]) => {
      const today = localDayKey();
      for (const ex of execs) {
        const led = ledgers.get(ex.childId);
        if (!led) continue;
        if (ex.status === 'REVOKED') {
          led.rememberIdempotencyKey(`audit_revoke_${ex.executionId}`);
          continue;
        }
        if (localDayKey(ex.completedAt) !== today) continue;
        led.rememberIdempotencyKey(completionIdempotencyKey(ex.childId, ex.taskId, ex.completedAt));
      }
    };

    const storedBoss = loadWeekendBoss();
    setWeekendBoss(storedBoss);

    void (async () => {
      try {
        const [rawChildren, rawBalances, rawExecs, rawBands, rawTasks] = await Promise.all([
          db.getAllChildren(),
          db.getAllLedgerBalances(),
          db.getAllExecutions(),
          db.getAllBands(),
          db.getAllTaskDefinitions(),
        ]);

        const ledgerMap = new Map<string, PointLedger>();
        for (const stored of rawBalances || []) {
          if (!stored?.childId) continue;
          try {
            const restored = new PointLedger(
              stored.childId,
              stored.householdId || HOUSEHOLD_ID,
              stored.childBalance,
              stored.parentBalance,
              stored.cycleIndex || 1
            );
            ledgerMap.set(stored.childId, restored);
            if (
              restored.parentBalance !== stored.parentBalance ||
              restored.childBalance !== stored.childBalance ||
              restored.cycleIndex !== (stored.cycleIndex || 1)
            ) {
              persistLedger(restored);
            }
          } catch (e) {
            console.warn('[Ledger] Skip corrupt balance row', stored.childId, e);
          }
        }

        if (rawExecs) {
          // MQTT outbox drain can land completions while this hydrate is in flight —
          // merge so Review is not wiped by a stale IDB snapshot.
          const merged = mergeTaskExecutions(rawExecs, executionsRef.current);
          executionsRef.current = merged;
          setExecutions(merged);
          rehydrateIdempotency(ledgerMap, merged);
        } else if (executionsRef.current.length > 0) {
          // Hydrate returned nothing but memory already has inbound rows — keep them.
          rehydrateIdempotency(ledgerMap, executionsRef.current);
        }

        for (const [id, led] of ledgerMap) {
          ledgersByChildRef.current.set(id, led);
        }

        if (rawChildren && rawChildren.length > 0) {
          const restored = rawChildren.map((r) => new ChildProfile(r));
          // Ensure every child has a ledger entry (fresh households).
          for (const c of restored) {
            if (!ledgersByChildRef.current.has(c.id)) {
              const fresh = new PointLedger(c.id, HOUSEHOLD_ID, 0, 100000, 1);
              ledgersByChildRef.current.set(c.id, fresh);
              persistLedger(fresh);
            }
          }
          setChildrenList(restored);
          setSelectedChild((prev) => prev ?? restored[0]);
          const initial = restored[0];
          if (initial) {
            const led = ledgersByChildRef.current.get(initial.id);
            if (led) setLedger(led.clone());
            else void loadLedgerForChild(initial.id);
            setMilestones(loadMilestonesForChild(initial.id));
          }
        }

        if (rawBands && rawBands.length > 0) {
          try {
            const restored = rawBands.map(
              (r) => new QuestBand(r as ConstructorParameters<typeof QuestBand>[0])
            );
            bandManager.hydrate(restored);
            setBands(bandManager.getAllBands());
          } catch (e) {
            console.warn('[Load Bands Error]', e);
          }
        }

        if (!rawTasks || rawTasks.length === 0) {
          setTasks([]);
        } else {
          // Drop legacy bundled starter quests — parents define their own first quest.
          const kept: TaskDefinition[] = [];
          for (const raw of rawTasks) {
            if (LEGACY_SEED_TASK_IDS.has(raw.id)) {
              void db.deleteTaskDefinition(raw.id);
              continue;
            }
            kept.push(normalizeTaskDefinition(raw));
          }
          setTasks(kept);
        }
      } catch (e) {
        console.warn('[Load Household IDB Error]', e);
      } finally {
        companionHydratedFromIdbRef.current = true;
        setHouseholdHydrated(true);
      }
    })();
  }, [db, bandManager, persistLedger, loadLedgerForChild]);

  // Retired in v2: household data is synced strictly via Cloudflare DO + Multi-Surface Link
  // (never published in plaintext to MQTT companion/state). Keep no-op ref + retained purge on wipe.
  const publishCompanionSnapshot = useCallback(async () => {}, []);
  publishCompanionSnapshotRef.current = publishCompanionSnapshot;

  const broadcastCompanionWipe = useCallback(async () => {
    const wipedAt = Date.now();
    writeLocalCompanionWipedAt(wipedAt);
    if (mqttClient.isConnected()) {
      try {
        await mqttClient.publish(buildCompanionStateTopic(HOUSEHOLD_ID), '', 1, true);
      } catch {
        /* best-effort clear of any legacy retained snapshot */
      }
    }
  }, [mqttClient]);

  // Debounced companion MQTT snapshot publish retired in v2 (Cloudflare DO is authoritative).

  // --- Cloudflare Free SQLite Durable Object Sync & Single-Writer Lock ---
  const buildFullDoSnapshot = useCallback(async () => {
    const currentChildren = childrenListRef.current;
    const ledgers: CompanionStateSnapshot['ledgers'] = [];
    const seenChildIds = new Set<string>();

    const buildLedgerEntry = (childId: string, led: PointLedger | undefined) => {
      const childBalance = led ? led.childBalance : 0;
      const parentBalance = led ? led.parentBalance : 100000;
      const cycleIndex = led ? led.cycleIndex : 1;
      const prevRow = lastSyncedDoEntitiesRef.current.get(`ledger\u0000${childId}`)?.payload as
        | {
            childBalance?: number;
            parentBalance?: number;
            cycleIndex?: number;
            seenIdempotencyKeys?: string[];
            updatedAt?: number;
          }
        | undefined;
      const sameBalances =
        prevRow &&
        prevRow.childBalance === childBalance &&
        prevRow.parentBalance === parentBalance &&
        (prevRow.cycleIndex || 1) === cycleIndex;
      if (sameBalances && prevRow) {
        return {
          childId,
          householdId: HOUSEHOLD_ID,
          childBalance,
          parentBalance,
          cycleIndex,
          ...(Array.isArray(prevRow.seenIdempotencyKeys)
            ? { seenIdempotencyKeys: prevRow.seenIdempotencyKeys }
            : {}),
          updatedAt: typeof prevRow.updatedAt === 'number' ? prevRow.updatedAt : 0,
        };
      }
      return {
        childId,
        householdId: HOUSEHOLD_ID,
        childBalance,
        parentBalance,
        cycleIndex,
        ...(Array.isArray(prevRow?.seenIdempotencyKeys)
          ? { seenIdempotencyKeys: prevRow.seenIdempotencyKeys }
          : {}),
        updatedAt: Date.now(),
      };
    };

    for (const child of currentChildren) {
      seenChildIds.add(child.id);
      ledgers.push(buildLedgerEntry(child.id, ledgersByChildRef.current.get(child.id)));
    }
    for (const [childId, led] of ledgersByChildRef.current.entries()) {
      if (seenChildIds.has(childId) || !childId) continue;
      ledgers.push(buildLedgerEntry(childId, led));
    }

    const milestonesByChildId: Record<string, ReturnType<typeof milestonesToPersistRows>> = {};
    for (const child of currentChildren) {
      const list =
        selectedChild?.id === child.id && milestones.length > 0
          ? milestones
          : loadMilestonesForChild(child.id);
      milestonesByChildId[child.id] = milestonesToPersistRows(list);
    }

    let coachProfiles: Awaited<ReturnType<typeof coachStore.listProfiles>> = [];
    let coachPacks: Awaited<ReturnType<typeof coachStore.listPacks>> = [];
    try {
      coachProfiles = await coachStore.listProfiles(HOUSEHOLD_ID);
      const packLists = await Promise.all(currentChildren.map((c) => coachStore.listPacks(c.id)));
      coachPacks = packLists.flat();
    } catch {
      /* ignore coach store read issues */
    }

    return buildHouseholdSnapshot({
      children: currentChildren,
      tasks: tasksRef.current,
      bands: bandManager.getAllBands().map((b) => b.toJSON()),
      executions: executionsRef.current,
      ledgers,
      milestonesByChildId,
      weekendBoss: weekendBossRef.current,
      coachProfiles,
      coachPacks,
      midnightAutoApprove,
    });
  }, [bandManager, coachStore, midnightAutoApprove, milestones, selectedChild]);

  const applyHydratedDoState = useCallback(
    async (hydrated: HydratedHouseholdState) => {
      applyingDoPatchRef.current = true;
      try {
        // 1. Reconcile Ledgers
        const nextLedgerMap = new Map<string, PointLedger>();
        const incomingLedgerIds = new Set<string>();
        const today = localDayKey();
        for (const row of hydrated.ledgers) {
          if (!row?.childId) continue;
          incomingLedgerIds.add(row.childId);
          const restored = new PointLedger(
            row.childId,
            row.householdId || HOUSEHOLD_ID,
            row.childBalance,
            row.parentBalance,
            row.cycleIndex || 1
          );
          const extraSeen = (row as { seenIdempotencyKeys?: unknown }).seenIdempotencyKeys;
          if (Array.isArray(extraSeen)) {
            for (const k of extraSeen) {
              if (typeof k === 'string') restored.rememberIdempotencyKey(k);
            }
          }
          nextLedgerMap.set(row.childId, restored);
          await db.saveLedgerBalance({
            childId: restored.childId,
            householdId: restored.householdId,
            childBalance: restored.childBalance,
            parentBalance: restored.parentBalance,
            cycleIndex: restored.cycleIndex,
            updatedAt: row.updatedAt || Date.now(),
          });
        }
        for (const ex of hydrated.executions) {
          const led = nextLedgerMap.get(ex.childId);
          if (!led) continue;
          if (ex.status === 'REVOKED') {
            led.rememberIdempotencyKey(`audit_revoke_${ex.executionId}`);
          } else if (localDayKey(ex.completedAt) === today) {
            if (ex.idempotencyKey) led.rememberIdempotencyKey(ex.idempotencyKey);
            led.rememberIdempotencyKey(completionIdempotencyKey(ex.childId, ex.taskId, ex.completedAt));
          }
        }
        const existingLedgers = await db.getAllLedgerBalances();
        for (const old of existingLedgers) {
          if (old?.childId && !incomingLedgerIds.has(old.childId)) {
            await db.deleteLedgerBalance(old.childId);
          }
        }
        ledgersByChildRef.current = nextLedgerMap;

        // 2. Reconcile Children
        const incomingChildIds = new Set<string>();
        for (const child of hydrated.children) {
          incomingChildIds.add(child.id);
          await db.saveChildProfile(child.toJSON());
          if (!ledgersByChildRef.current.has(child.id)) {
            const fresh = new PointLedger(child.id, HOUSEHOLD_ID, 0, 100000, 1);
            ledgersByChildRef.current.set(child.id, fresh);
            persistLedger(fresh);
          }
        }
        const existingChildren = await db.getAllChildren();
        for (const old of existingChildren) {
          if (old?.id && !incomingChildIds.has(old.id)) {
            await db.deleteChildProfile(old.id);
          }
        }
        childrenListRef.current = hydrated.children;
        setChildrenList(hydrated.children);

        // 3. Reconcile Milestones
        for (const [childId, rows] of Object.entries(hydrated.milestonesByChildId)) {
          try {
            if (Array.isArray(rows)) {
              saveMilestoneOverlays(childId, rows);
            }
          } catch {
            /* skip malformed milestone */
          }
        }

        // Update selected child + active ledger + milestones
        setSelectedChild((prev) => {
          const nextSelected =
            (prev && hydrated.children.find((c) => c.id === prev.id)) ||
            hydrated.children[0] ||
            null;
          if (nextSelected) {
            const activeLed = ledgersByChildRef.current.get(nextSelected.id);
            if (activeLed) setLedger(activeLed.clone());
            setMilestones(loadMilestonesForChild(nextSelected.id));
          } else {
            setMilestones([]);
          }
          return nextSelected;
        });

        // 4. Reconcile Tasks (preserve local previewDataUrl stripped over wire)
        const localTasksById = new Map(tasksRef.current.map((t) => [t.id, t] as const));
        const incomingTaskIds = new Set<string>();
        const restoredTasks: TaskDefinition[] = [];
        for (const rawTask of hydrated.tasks) {
          if (!rawTask?.id || LEGACY_SEED_TASK_IDS.has(rawTask.id)) continue;
          const norm = normalizeTaskDefinition(rawTask);
          const local = localTasksById.get(norm.id);
          const mergedEvo = mergeEvolutionByChildId(local?.evolutionByChildId, norm.evolutionByChildId);
          const withEvo = normalizeTaskDefinition({
            ...norm,
            ...(mergedEvo ? { evolutionByChildId: mergedEvo } : {}),
          });
          incomingTaskIds.add(withEvo.id);
          restoredTasks.push(withEvo);
          await db.saveTaskDefinition(withEvo);
        }
        const existingTasks = await db.getAllTaskDefinitions();
        for (const old of existingTasks) {
          if (old?.id && !incomingTaskIds.has(old.id)) {
            await db.deleteTaskDefinition(old.id);
          }
        }
        tasksRef.current = restoredTasks;
        setTasks(restoredTasks);

        // 5. Reconcile Bands
        const incomingBandUids = new Set<string>();
        const restoredBands: QuestBand[] = [];
        for (const rawBand of hydrated.bands) {
          if (!rawBand?.uid) continue;
          const band = new QuestBand(rawBand);
          incomingBandUids.add(band.uid);
          restoredBands.push(band);
          await db.saveBand(band.toJSON());
        }
        const existingBands = await db.getAllBands();
        for (const old of existingBands) {
          if (old?.uid && !incomingBandUids.has(old.uid)) {
            await db.deleteBand(old.uid);
          }
        }
        bandManager.hydrate(restoredBands);
        setBands(bandManager.getAllBands());

        // 6. Reconcile Executions
        const incomingExecIds = new Set(hydrated.executions.map((e) => e.executionId));
        for (const ex of hydrated.executions) {
          await db.saveExecution(ex);
        }
        const existingExecs = await db.getAllExecutions();
        for (const old of existingExecs) {
          if (old?.executionId && !incomingExecIds.has(old.executionId)) {
            await db.deleteExecution(old.executionId);
          }
        }
        executionsRef.current = hydrated.executions;
        setExecutions(hydrated.executions);

        // 7. Weekend Boss, Coach & Settings
        weekendBossRef.current = hydrated.weekendBoss;
        setWeekendBoss(hydrated.weekendBoss);
        persistWeekendBoss(hydrated.weekendBoss);

        for (const cp of hydrated.coachProfiles) {
          await coachStore.saveProfile(cp);
        }
        for (const pk of hydrated.coachPacks) {
          await coachStore.savePack(pk);
        }
        writeCoachLocalStates(hydrated.coachFocusByChildId, hydrated.coachInsightByChildId);

        setMidnightAutoApprove(hydrated.midnightAutoApprove);
        setMidnightAutoApproveEnabled(hydrated.midnightAutoApprove);
      } catch (err) {
        console.warn('[DO] Error applying hydrated state', err);
      } finally {
        setTimeout(() => {
          applyingDoPatchRef.current = false;
        }, 80);
      }
    },
    [bandManager, coachStore, db, persistLedger]
  );

  // Subscribe to DoHouseholdSessionAdapter WebSocket lifecycle & real-time patches
  useEffect(() => {
    const unsubConn = doAdapter.onConnectionChange((connected) => {
      doConnectedRef.current = connected;
      setDoConnected(connected);
    });

    const unsubPresence = doAdapter.onPresence((presence) => {
      setDoPresence(presence);
    });

    const unsubSnapshot = doAdapter.onSnapshot((snap) => {
      const map = rowsToEntityMap(snap.entities);
      lastSyncedDoEntitiesRef.current = map;
      const cur = doSessionRef.current;
      if (cur && (snap.seat === 0 || snap.seat === 1) && cur.seat !== snap.seat) {
        const promoted: DoCredentials = { ...cur, seat: snap.seat };
        writeDoSession(promoted);
        setDoSession(promoted);
      }
      // Apply empty DO snapshots too so parent-side deletes / resets clear local state cleanly.
      void applyHydratedDoState(entityMapToHouseholdState(map));
    });

    const unsubPatch = doAdapter.onPatch((patch) => {
      const nextMap = applyDeltaToEntityMap(lastSyncedDoEntitiesRef.current, patch.delta);
      lastSyncedDoEntitiesRef.current = nextMap;

      for (const up of patch.delta.upserts) {
        if (up.entityType !== 'execution') continue;
        const p = up.payload as { executionId?: string; idempotencyKey?: string } | undefined;
        for (const key of [up.entityId, p?.executionId, p?.idempotencyKey]) {
          if (!key) continue;
          const timer = pendingOutcomeFailoverRef.current.get(key);
          if (timer) {
            clearTimeout(timer);
            pendingOutcomeFailoverRef.current.delete(key);
          }
        }
      }

      void applyHydratedDoState(entityMapToHouseholdState(nextMap));

      if (
        doAdapter.isBridgeLeader() &&
        patch.delta.upserts.length + patch.delta.deletes.length > 0 &&
        childrenListRef.current.length > 0
      ) {
        if (questAutoPushTimerRef.current) clearTimeout(questAutoPushTimerRef.current);
        questAutoPushTimerRef.current = setTimeout(() => {
          void handleSyncTasksToHubRef.current?.({ silent: true, expectAck: true });
        }, 400);
      }
    });

    const unsubRevoked = doAdapter.onSeatRevoked((_reason) => {
      pushToast(t('app.hubUnpaired'), 'info');
      void performCleanRoomWipeAndReloadRef.current({ redirectTo: '/home', markRevoked: true });
    });

    return () => {
      unsubConn();
      unsubPresence();
      unsubSnapshot();
      unsubPatch();
      unsubRevoked();
    };
  }, [applyHydratedDoState, doAdapter, pushToast, t]);

  // Self-heal check on reconnect / online / tab foreground:
  // If Hub was factory-reset or unpaired while this phone was offline, DO webhook has already
  // revoked this phone's session — wipe cleanly instead of operating as a ghost device.
  useEffect(() => {
    if (!isHubPaired || !doSession?.authToken) return;
    let cancelled = false;
    const verifySession = async () => {
      if (cancelled || !isHubPairedRef.current || inFlightClaimTargetHubIdRef.current) return;
      const cur = doSessionRef.current;
      if (!cur?.authToken) return;
      const status = await doAdapter.checkSessionStatus({
        hubId: cur.hubId,
        authToken: cur.authToken,
        pairEpoch: getLocalPairEpoch() || cur.pairEpoch || '',
      });
      if (cancelled) return;
      if (status.ok && !status.valid) {
        console.warn('[Session] Revoked on server:', status.reason);
        void performCleanRoomWipeAndReloadRef.current({ redirectTo: '/home', markRevoked: true });
      } else if (status.ok && status.valid && status.pairEpoch) {
        const localEp = getLocalPairEpoch() || cur.pairEpoch || '';
        if (localEp && localEp !== status.pairEpoch) {
          console.warn('[Session] Pair epoch mismatch on server:', { localEp, serverEp: status.pairEpoch });
          void performCleanRoomWipeAndReloadRef.current({ redirectTo: '/home', markRevoked: true });
        } else if (!localEp) {
          setLocalPairEpoch(status.pairEpoch);
          const updated: DoCredentials = {
            ...cur,
            pairEpoch: status.pairEpoch,
            ...(status.hubCmdKey ? { hubCmdKey: status.hubCmdKey } : {}),
          };
          writeDoSession(updated);
          setDoSession(updated);
        }
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void verifySession();
    };
    const onOnline = () => void verifySession();
    if (isMqttConnected) {
      void verifySession();
    }
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [doAdapter, doSession?.authToken, doSession?.hubId, isHubPaired, isMqttConnected]);

  const bootstrapDoPrimarySession = useCallback(
    async (
      targetHubId: string,
      opts: {
        reclaim: boolean;
        resetEntities: boolean;
        verifiedClaim: boolean;
        pairEpoch?: string;
        hubCmdKey?: string;
        recoveryCode?: string;
      }
    ) => {
      try {
        const hasLocal =
          childrenListRef.current.length > 0 ||
          tasksRef.current.length > 0 ||
          bandManager.getAllBands().length > 0 ||
          executionsRef.current.length > 0;
        const initialSnapshot =
          !opts.resetEntities && hasLocal ? await buildFullDoSnapshot() : null;
        const res = await doAdapter.bootstrapPrimary({
          hubId: targetHubId,
          householdId: HOUSEHOLD_ID,
          parentId: getOrCreateDeviceClientId(),
          displayName: getPhoneName(),
          initialSnapshot,
          reclaim: opts.reclaim,
          resetEntities: opts.resetEntities,
          verifiedClaim: opts.verifiedClaim,
          pairEpoch: opts.pairEpoch,
          hubCmdKey: opts.hubCmdKey,
          recoveryCode: opts.recoveryCode,
        });
        if (!res.ok || !res.authToken) {
          if (res.reason === 'invalid_recovery_code') {
            pushToast(t('recovery.enterTitle') + ': ' + (res.reason || 'invalid'), 'error');
          }
          return null;
        }
        const creds: DoCredentials = {
          hubId: targetHubId.trim().toUpperCase(),
          householdId: HOUSEHOLD_ID,
          parentId: res.parentId || getOrCreateDeviceClientId(),
          seat: (res.seat ?? 0) as 0 | 1,
          authToken: res.authToken,
          householdGen: res.householdGen ?? 1,
          displayName: res.displayName || getPhoneName(),
          pairEpoch: res.pairEpoch || opts.pairEpoch,
          hubCmdKey: res.hubCmdKey || opts.hubCmdKey,
        };
        if (creds.pairEpoch) {
          setLocalPairEpoch(creds.pairEpoch);
        }
        writeDoSession(creds);
        doSessionRef.current = creds;
        doSessionActiveRef.current = true;
        setDoSession(creds);
        if (res.snapshot) {
          const map = rowsToEntityMap(res.snapshot.entities);
          lastSyncedDoEntitiesRef.current = map;
          if (opts.resetEntities || (res.snapshot.entities.length > 0 && !hasLocal)) {
            await applyHydratedDoState(entityMapToHouseholdState(map));
          }
        }
        await doAdapter.connect(creds);
        return creds;
      } catch (err) {
        console.warn('[DO] Bootstrap primary session failed (continuing offline/local)', err);
        return null;
      }
    },
    [applyHydratedDoState, bandManager, buildFullDoSnapshot, doAdapter, pushToast, t]
  );

  // Reconnect persisted DO session after IDB hydrate
  const doBootConnectTriedRef = useRef(false);
  useEffect(() => {
    if (!householdHydrated || !doSession || doBootConnectTriedRef.current) return;
    if (doAdapter.isConnected()) {
      doBootConnectTriedRef.current = true;
      return;
    }
    doBootConnectTriedRef.current = true;
    void doAdapter.connect(doSession).catch((err) => {
      console.warn('[DO] Boot connect deferred', err);
    });
  }, [householdHydrated, doSession, doAdapter]);

  const editLockRef = useRef(editLock);
  editLockRef.current = editLock;

  const assertCanMutateHousehold = useCallback((): boolean => {
    if (!doSessionActiveRef.current) return true;
    if (!doConnectedRef.current) {
      pushToast(t('editLock.offlineReadOnly'), 'error');
      return false;
    }
    if (editLockRef.current.isPeerEditing) {
      pushToast(
        t('editLock.peerEditing', {
          name: editLockRef.current.holderDisplayName || t('family.coparentFallback'),
        }),
        'info'
      );
      return false;
    }
    return true;
  }, [pushToast, t]);

  const flushDoCommit = useCallback(async () => {
    if (!doSessionActiveRef.current || !doConnectedRef.current || applyingDoPatchRef.current) {
      return;
    }
    if (doCommitInFlightRef.current) {
      doCommitPendingRef.current = true;
      return;
    }
    const creds = doAdapter.getSession();
    if (!creds) return;
    doCommitInFlightRef.current = true;
    doCommitPendingRef.current = false;
    try {
      const nextSnap = await buildFullDoSnapshot();
      const nextMap = snapshotToEntityMap(nextSnap);
      const ops = diffEntityMapsToOps(lastSyncedDoEntitiesRef.current, nextMap);
      if (ops.length === 0) return;

      const p = doAdapter.getPresence();
      const holdsLock = Boolean(
        p?.lock?.locked &&
          p.lock.holderParentId === creds.parentId &&
          p.lock.holderSessionId === doAdapter.getSessionId()
      );
      let acquiredEphemeral = false;
      if (!holdsLock) {
        const acq = await doAdapter.acquireLock('auto_commit');
        if (!acq.ok) {
          await applyHydratedDoState(entityMapToHouseholdState(lastSyncedDoEntitiesRef.current));
          pushToast(
            t('editLock.peerEditing', {
              name: acq.holderDisplayName || t('family.coparentFallback'),
            }),
            'info'
          );
          return;
        }
        acquiredEphemeral = true;
      }

      const op = ops.length === 1 ? ops[0]! : { type: 'BATCH' as const, ops };
      const res = await doAdapter.commitOp(op, doAdapter.getStateRev(), doAdapter.getLockEpoch());
      if (res.ok) {
        lastSyncedDoEntitiesRef.current = nextMap;
        if (acquiredEphemeral && activeEditHoldersRef.current.size === 0) {
          void doAdapter.releaseLock();
        }
      } else if (
        res.reason === 'not_lock_holder' ||
        res.reason === 'lock_held_by_peer' ||
        res.reason === 'lock_not_held' ||
        res.reason === 'locked_by_peer' ||
        res.reason === 'stale_lock_epoch'
      ) {
        await applyHydratedDoState(entityMapToHouseholdState(lastSyncedDoEntitiesRef.current));
        pushToast(
          t('editLock.peerEditing', {
            name: p?.lock?.holderDisplayName || t('family.coparentFallback'),
          }),
          'info'
        );
      }
    } catch (err) {
      console.warn('[DO] Commit diff failed', err);
    } finally {
      doCommitInFlightRef.current = false;
      if (doCommitPendingRef.current) {
        doCommitPendingRef.current = false;
        queueMicrotask(() => {
          void flushDoCommitRef.current?.();
        });
      }
    }
  }, [applyHydratedDoState, buildFullDoSnapshot, doAdapter, pushToast, t]);
  flushDoCommitRef.current = flushDoCommit;

  const setEditHolder = useCallback(
    (key: string, active: boolean) => {
      if (!doSessionActiveRef.current || !doConnectedRef.current) return;
      if (active) {
        activeEditHoldersRef.current.add(key);
        if (editLockRef.current.status !== 'self') {
          void doAdapter.acquireLock(key).then((res) => {
            if (!res.ok && (res.reason === 'lock_held_by_peer' || res.reason === 'locked_by_peer')) {
              activeEditHoldersRef.current.delete(key);
              pushToast(
                t('editLock.peerEditing', {
                  name: res.holderDisplayName || t('family.coparentFallback'),
                }),
                'info'
              );
            }
          });
        }
      } else {
        const wasHeld = activeEditHoldersRef.current.delete(key);
        if (!wasHeld) return;
        void (async () => {
          await flushDoCommitRef.current?.();
          if (activeEditHoldersRef.current.size === 0 && editLockRef.current.status === 'self') {
            await doAdapter.releaseLock();
          }
        })();
      }
    },
    [doAdapter, pushToast, t]
  );

  // Auto-diff & commit local household changes to DO (single writer enforced)
  useEffect(() => {
    if (
      !householdHydrated ||
      !doSessionActiveRef.current ||
      !doConnectedRef.current ||
      applyingDoPatchRef.current
    ) {
      return;
    }
    if (doCommitTimerRef.current) clearTimeout(doCommitTimerRef.current);
    doCommitTimerRef.current = setTimeout(() => {
      void flushDoCommitRef.current?.();
    }, 80);
    return () => {
      if (doCommitTimerRef.current) {
        clearTimeout(doCommitTimerRef.current);
        doCommitTimerRef.current = null;
      }
    };
  }, [
    householdHydrated,
    doSession,
    doConnected,
    childrenList,
    tasks,
    bands,
    executions,
    ledger,
    milestones,
    weekendBoss,
    midnightAutoApprove,
  ]);

  useEffect(() => {
    setEditHolder('add_child', isAddChildModalOpen);
  }, [isAddChildModalOpen, setEditHolder]);

  // Backfill Review titles when tasks hydrate after a hub completion beat IDB.
  useEffect(() => {
    if (tasks.length === 0) return;
    const prev = executionsRef.current;
    if (prev.length === 0) return;
    let changed = false;
    const stamped: TaskExecution[] = [];
    const next = prev.map((ex) => {
      if (ex.taskTitle?.trim()) return ex;
      const title = titleForTaskId(ex.taskId, tasks);
      if (!title) return ex;
      changed = true;
      const updated = { ...ex, taskTitle: title };
      stamped.push(updated);
      return updated;
    });
    if (!changed) return;
    executionsRef.current = next;
    setExecutions(next);
    for (const ex of stamped) void db.saveExecution(ex);
  }, [tasks, db]);

  // Combo-quest boss: spawn only when a ≥5000pt quest with 2+ kids exists this weekend.
  useEffect(() => {
    const livingIds = childrenList.map((c) => c.id);
    const boss = ensureWeekendBoss(weekendBossRef.current ?? loadWeekendBoss(), {
      tasks,
      livingChildIds: livingIds,
    });
    const prevId = weekendBossRef.current?.id ?? null;
    const prevHp = weekendBossRef.current?.hp ?? null;
    const nextId = boss?.id ?? null;
    const nextHp = boss?.hp ?? null;
    if (prevId !== nextId || prevHp !== nextHp || Boolean(weekendBossRef.current) !== Boolean(boss)) {
      setWeekendBoss(boss);
      persistWeekendBoss(boss);
      if (questAutoPushTimerRef.current) clearTimeout(questAutoPushTimerRef.current);
      questAutoPushTimerRef.current = setTimeout(() => {
        void handleSyncTasksToHubRef.current?.({ silent: true, expectAck: true });
      }, 1500);
    }
  }, [tasks, childrenList]);

  // Prune deleted-child IDs from quest assignee lists once household kids are known.
  useEffect(() => {
    const livingIds = new Set(childrenList.map((c) => c.id));
    setTasks((prev) => {
      let changed = false;
      const next = prev.map((task) => {
        if (task.assignedChildIds.length === 0) return task;
        const living = livingAssignedChildIds(task, livingIds);
        if (
          living.length === task.assignedChildIds.length &&
          living.every((id, i) => id === task.assignedChildIds[i])
        ) {
          return task;
        }
        changed = true;
        const normalized = normalizeTaskDefinition({
          ...task,
          assignedChildIds: living,
        });
        void db.saveTaskDefinition(normalized);
        return normalized;
      });
      return changed ? next : prev;
    });
  }, [childrenList, db]);

  // One-shot L1 migration: when the household first gains kids, fill legacy empty
  // assignee lists once. Do not re-expand after a parent intentionally unassigns
  // (empty = off hub / quest-disappear contract).
  useEffect(() => {
    if (childrenList.length === 0) return;
    const key = 'th_l1_assignee_backfill_v1';
    try {
      if (localStorage.getItem(key) === '1') return;
    } catch {
      /* private mode — still attempt a single fill this mount */
    }
    const livingIds = childrenList.map((c) => c.id);
    setTasks((prev) => {
      const hadEmpty = prev.some((task) => task.assignedChildIds.length === 0);
      const next = hadEmpty
        ? prev.map((task) => {
            if (task.assignedChildIds.length > 0) return task;
            const filled = normalizeTaskDefinition({ ...task, assignedChildIds: livingIds });
            void db.saveTaskDefinition(filled);
            return filled;
          })
        : prev;
      try {
        localStorage.setItem(key, '1');
      } catch {
        /* ignore */
      }
      if (hadEmpty) {
        queueMicrotask(() => scheduleAutoPushDesiredState());
        return next;
      }
      return prev;
    });
  }, [childrenList, db]);

  // Flush capsule/nest gameplay that arrived via MQTT before IndexedDB children hydrated.
  useEffect(() => {
    if (childrenList.length === 0) return;
    const fromMemory = pendingGameplayRef.current;
    const fromSession = loadPendingGameplay();
    pendingGameplayRef.current = [];
    clearPersistedPendingGameplay();
    const seen = new Set<string>();
    const queue = [
      ...fromMemory,
      ...fromSession.map((item) => ({
        ...item,
        executions: executionsRef.current,
      })),
    ];
    for (const item of queue) {
      const key = `${item.childId}:${item.questId}:${item.completedAtMs}`;
      if (seen.has(key)) continue;
      seen.add(key);
      runGameplayAfterCompleteRef.current?.(
        item.childId,
        item.questId,
        item.completedAtMs,
        item.executions
      );
    }
  }, [childrenList]);

  /** More → Clear phone data: show phone + hub wipe status before local erase + reload. */
  const [clearHouseholdReport, setClearHouseholdReport] = useState<ClearHouseholdReport | null>(
    null
  );

  // Switch active child
  const handleSelectChild = useCallback((child: ChildProfile) => {
    setSelectedChild(child);
    setMilestones(loadMilestonesForChild(child.id));
    void loadLedgerForChild(child.id);
  }, [loadLedgerForChild]);

  const requestAddChild = useCallback(() => {
    if (!assertCanMutateHousehold()) return;
    if (childrenListRef.current.length >= MAX_HOUSEHOLD_CHILDREN) {
      pushToast(t('app.maxKids', { max: MAX_HOUSEHOLD_CHILDREN }), 'info');
      return;
    }
    const existingUnlinked = childrenListRef.current.find((c) => !c.questBandUid);
    if (existingUnlinked) {
      pushToast(t('app.linkBandBeforeAdd', { name: existingUnlinked.localNickname }), 'info');
      navigate(`/children?focus=${encodeURIComponent(existingUnlinked.id)}`);
      return;
    }
    if (!hubReadyForPremium && childrenListRef.current.length === 0) {
      openPairFlow();
      return;
    }
    setIsAddChildModalOpen(true);
  }, [hubReadyForPremium, navigate, openPairFlow, pushToast]);

  // Creates a child profile locally and asynchronously pushes HOUSEHOLD_STATE_SYNC
  // to the hub so the child profile appears on the hub glass immediately ("Assign Quest Band in the app").
  const handleCreateChild = async (request: CreateChildRequest): Promise<void> => {
    if (!assertCanMutateHousehold()) {
      setIsAddChildModalOpen(false);
      return;
    }
    if (childrenListRef.current.length >= MAX_HOUSEHOLD_CHILDREN) {
      pushToast(t('app.householdFull', { max: MAX_HOUSEHOLD_CHILDREN }), 'info');
      setIsAddChildModalOpen(false);
      return;
    }
    const existingUnlinked = childrenListRef.current.find((c) => !c.questBandUid);
    if (existingUnlinked) {
      setIsAddChildModalOpen(false);
      pushToast(t('app.linkBandBeforeAdd', { name: existingUnlinked.localNickname }), 'info');
      navigate(`/children?focus=${encodeURIComponent(existingUnlinked.id)}`);
      return;
    }
    // Hub glass shows localNickname as the kid name — identical nicknames look like
    // twin slots. Block here (PWA is roster SSOT); hub also skips dup names as defense.
    if (isDuplicateChildNickname(childrenListRef.current, request.nickname)) {
      throw new Error(t('kids.errNicknameDuplicate'));
    }
    const childId = crypto.randomUUID();
    const child = new ChildProfile({
      id: childId,
      householdId: HOUSEHOLD_ID,
      localNickname: request.nickname,
      ageBracket: request.ageBracket,
      // Nest buddy from boy/girl + look + age; Adventure Art still owns quest looks.
      activeHeroSlug: stockBuddySlug(request.gender, request.ageBracket, request.look),
      activeCostumeId: 0,
      avatarDataUrl: request.avatarDataUrl,
      currentCycleIndex: 1,
      createdAt: Date.now(),
    });

    const nextChildren = [...childrenListRef.current, child];
    childrenListRef.current = nextChildren;
    setChildrenList(nextChildren);
    setSelectedChild(child);
    setMilestones(loadMilestonesForChild(child.id));
    // Seed a zero ledger immediately so hub sync never publishes a sibling's balance.
    const freshLedger = new PointLedger(child.id, HOUSEHOLD_ID, 0, 100000, 1);
    persistLedger(freshLedger);
    setLedger(freshLedger.clone());
    void db.saveChildProfile(child.toJSON());

    // Close immediately — do not await hub ACK here (that made Add feel stuck on Saving).
    setIsAddChildModalOpen(false);
    pushToast(t('app.childSavedLinkNext', { name: child.localNickname }), 'success');
    navigate(`/children?focus=${encodeURIComponent(child.id)}`);

    // Proactively push the updated household state to the hub in the background.
    queueMicrotask(() => {
      void handleSyncTasksToHubRef.current?.({
        childrenOverride: nextChildren,
        silent: true,
      }).catch((e) => console.warn('[Add Child] Hub sync failed', e));
    });
  };

  // Connect to MQTT broker and subscribe to Hub topics.
  // Note: broker connection ≠ hub device presence. hubPresence goes online only when
  // an actual message arrives from the physical hub on its topics.
  // Await subscriptions BEFORE marking MQTT ready — auto-claim must not race ahead of
  // the inbound ACK subscription or Pair QR pairing will time out.
  useEffect(() => {
    let cancelled = false;

    const onInboundMessage = (topic: string, payload: Uint8Array) => {
      try {
        const text = new TextDecoder().decode(payload);
        const event = JSON.parse(text);
        const payloadHubId =
          typeof event.hub_id === 'string' && event.hub_id.trim()
            ? event.hub_id.trim()
            : typeof event.device_id === 'string' && event.device_id.trim()
              ? event.device_id.trim()
              : null;

        // Hub Serial tee → More → Log (developer mode). Deduplicate dual /evt+/inbound.
        const diagLog = parseDiagLogEvent(event);
        if (diagLog) {
          const diagId = typeof event.id === 'string' ? event.id : '';
          if (diagId) {
            if (recentDiagLogIdsRef.current.has(diagId)) return;
            recentDiagLogIdsRef.current.add(diagId);
            if (recentDiagLogIdsRef.current.size > 48) {
              const oldest = recentDiagLogIdsRef.current.values().next().value;
              if (oldest) recentDiagLogIdsRef.current.delete(oldest);
            }
          }
          noteHubPresent(topic, payloadHubId);
          if (isDevModeEnabled()) {
            pushAppLogBatch(diagLog.lines, 'debug', 'hub');
          }
          return;
        }

        // Deduplicate events arriving on both preferred /evt and legacy tasks/inbound
        const dedupeId =
          (typeof event.id === 'string' && event.id) ||
          (typeof event.request_id === 'string' && event.request_id) ||
          (typeof event.req_id === 'string' && event.req_id) ||
          (event.action === 'SYNC_REQUEST' ? `sync_req_${event.applied_config_version}_${Math.floor(Date.now() / 4000)}` : null);
        if (dedupeId) {
          if (recentInboundEventIdsRef.current.has(dedupeId)) return;
          recentInboundEventIdsRef.current.add(dedupeId);
          if (recentInboundEventIdsRef.current.size > 64) {
            const oldest = recentInboundEventIdsRef.current.values().next().value;
            if (oldest) recentInboundEventIdsRef.current.delete(oldest);
          }
        }

        // Feed ACKs into the sync orchestrator (outbox drain / structural waits).
        // Ownership ACKs still resolve waiters even if presence is scoped away.
        syncOrchestrator.onInboundMessage(event);

        // Extract and record firmware version from any inbound hub message (ACK, SYNC_REQUEST, handshake)
        const inboundFw = parseHubTelemetryFirmwareVersion(event);
        if (inboundFw) {
          const msgHubId = (
            payloadHubId ||
            readHfmpHubId(event as Record<string, unknown>) ||
            hubIdFromHouseholdTopic(topic) ||
            ''
          ).trim();
          const expected = hubIdRef.current || getPairedHubId() || '';
          if (isFirmwareFromExpectedHub({ expectedHubId: expected, messageHubId: msgHubId })) {
            hubFirmwareLiveRef.current = true;
            liveHubFirmwareVersionRef.current = inboundFw;
            setLiveHubFirmwareVersion(inboundFw);
            rememberHubFirmwareVersion(inboundFw);

            // If an OTA update was in progress and the hub reports live telemetry (or updated version)
            if (isOtaUpdatingRef.current && isOtaUpgradeApplied(inboundFw)) {
              completeOtaSuccess(inboundFw);
            }
          }
        }

        const pairingAck = parseHubPairingAck(event);
        if (pairingAck) {
          const ackHubId = (payloadHubId || pairingAck.hub_id || '').trim();
          const currentPairedId = (hubIdRef.current || getPairedHubId() || '').trim();

          // Hub broadcasted unpair (e.g. from glass or remote challenge)
          if (
            pairingAck.action === HUB_PAIRING_ACTIONS.HUB_RELEASE_ACK &&
            pairingAck.ok &&
            (pairingAck.reason === 'released' || pairingAck.reason === 'already_unpaired') &&
            isHubPairedRef.current &&
            !inFlightClaimTargetHubIdRef.current
          ) {
            if (!currentPairedId || !ackHubId || ackHubId.toLowerCase() === currentPairedId.toLowerCase()) {
              console.info('[Pair] Hub released. Clean-room wiping local pairing.');
              pushToast(t('app.hubUnpaired'), 'info');
              void performCleanRoomWipeAndReloadRef.current({ redirectTo: '/home', markRevoked: true });
            }
          }

          noteHubPresent(topic, payloadHubId || pairingAck.hub_id);
          const ackReqId = pairingAck.request_id;
          let matchedKey: string | undefined = undefined;
          let pending = pendingPairingByRequestIdRef.current.get(ackReqId);
          if (pending) {
            matchedKey = ackReqId;
          } else if (ackReqId.startsWith('ack_')) {
            const stripped = ackReqId.slice(4);
            pending = pendingPairingByRequestIdRef.current.get(stripped);
            if (pending) matchedKey = stripped;
          } else if (ackReqId) {
            const prefixed = `ack_${ackReqId}`;
            pending = pendingPairingByRequestIdRef.current.get(prefixed);
            if (pending) matchedKey = prefixed;
          }

          // Fallback: If only one pairing operation is pending in flight, match it directly
          // (protects against older firmware / gateway variations in request_id / corr format).
          if (!pending && pendingPairingByRequestIdRef.current.size === 1) {
            const firstEntry = pendingPairingByRequestIdRef.current.entries().next().value;
            if (firstEntry) {
              const [soleKey, solePending] = firstEntry;
              console.info(
                `[Pair] Matching sole in-flight pairing waiter '${soleKey}' with inbound ACK '${ackReqId}'`
              );
              pending = solePending;
              matchedKey = soleKey;
            }
          }

          if (pending && matchedKey) {
            clearTimeout(pending.timer);
            pendingPairingByRequestIdRef.current.delete(matchedKey);
            pending.resolve({
              ok: pairingAck.ok,
              reason: pairingAck.reason,
              pair_epoch: pairingAck.pair_epoch,
              attestation: pairingAck.attestation,
              seat_rev: pairingAck.seat_rev,
            });
          }
          return;
        }

        // Live real-time OTA progress reported by the hub
        const otaProg = parseOtaProgressEvent(event);
        if (otaProg) {
          noteHubPresent(topic, payloadHubId || otaProg.hub_id);
          isOtaUpdatingRef.current = true;
          otaProgressLiveRef.current = true;
          otaLastLiveProgressAtRef.current = Date.now();
          otaLastLivePercentRef.current = Math.max(
            otaLastLivePercentRef.current,
            otaProg.percent
          );
          setOtaProgressLive(true);
          setIsOtaUpdating(true);
          setIsOtaPromptOpen(true);
          setOtaPromptBusy(false);
          // Prefer hub-reported percent — never let the local sim timer invent higher values.
          setOtaProgressPercent((prev) =>
            Math.max(prev ?? 0, otaProg.percent, otaLastLivePercentRef.current)
          );
          if (otaProg.status) {
            setOtaProgressStatus(otaProg.status);
          }
          if (otaProg.stage) {
            setOtaProgressStage(otaProg.stage);
          }
          if (otaProg.stage === 'failed') {
            if (otaProgressSimTimerRef.current) {
              clearInterval(otaProgressSimTimerRef.current);
              otaProgressSimTimerRef.current = null;
            }
            isOtaUpdatingRef.current = false;
            hubOtaUntilRef.current = 0;
            setHubOtaInFlight(false);
            setIsOtaUpdating(false);
            setOtaPromptBusy(false);
            pushToast(
              pairingReasonMessage(otaProg.status || 'download_failed', t),
              'error'
            );
            pushAppLog(
              `OTA failed (live): ${otaProg.status || 'download_failed'}`,
              'error',
              'hub'
            );
            return;
          }
          if (otaProg.percent >= 100 || otaProg.stage === 'restarting') {
            setOtaProgressPercent(100);
            setOtaProgressStage('restarting');
            setOtaProgressStatus(otaProg.status || t('firmware.restartingHub'));
            if (liveHubFirmwareVersionRef.current && isOtaUpgradeApplied(liveHubFirmwareVersionRef.current)) {
              completeOtaSuccess(liveHubFirmwareVersionRef.current);
            }
          }
          return;
        }

        if (
          event.ok === true &&
          (event.action === 'SYNC_SEATS_ACK' ||
            event.action === 'REGISTER_COPARENT_ACK' ||
            (event.action === 'INVITE_ACK' &&
              (event.kind === 'register_coparent' || event.kind === 'coparent_registered')))
        ) {
          noteHubPresent(topic, payloadHubId);
          void doAdapter.markSeat1HubSynced(
            typeof event.seat_rev === 'number' ? event.seat_rev : undefined
          );
          return;
        }

        // Hub is asking the companion app to push the latest household/quest snapshot.
        const syncRequest = parseSyncRequest(event);
        if (syncRequest) {
          const reqHubId = payloadHubId || syncRequest.hub_id;
          if (!noteHubPresent(topic, reqHubId)) {
            return;
          }

          // Fallback: If a pairing claim is currently in flight for this hub, an incoming
          // SYNC_REQUEST proves the hub has accepted ownership and transitioned to Loading!
          const inFlightTarget = inFlightClaimTargetHubIdRef.current;
          if (inFlightTarget && (!reqHubId || reqHubId === inFlightTarget)) {
            console.info(
              `[Pair] Hub ${reqHubId || inFlightTarget} sent SYNC_REQUEST — resolving in-flight claim as paired`
            );
            for (const [key, waiter] of pendingPairingByRequestIdRef.current.entries()) {
              clearTimeout(waiter.timer);
              waiter.resolve({ ok: true, reason: 'claimed' });
              pendingPairingByRequestIdRef.current.delete(key);
            }
          }

          // Day-1 empty household: never push / toast — Add Child owns the first snapshot.
          if (childrenListRef.current.length === 0) {
            console.info('[Sync] SYNC_REQUEST — no children yet (day-1)');
            return;
          }
          if (
            doSessionActiveRef.current &&
            doConnectedRef.current &&
            Boolean(doAdapter.getPresence()?.hubRelaySessionId) &&
            !doAdapter.isBridgeLeader()
          ) {
            console.info('[Sync] SYNC_REQUEST — deferred to DO Bridge Leader');
            return;
          }
          void syncOrchestrator
            .handleSyncRequest(syncRequest, async ({ expectAck, configVersion, force }) => {
              try {
                // Household push already companion-pushes bands at the same revision.
                await syncTasksToHubRef.current({
                  silent: true,
                  expectAck,
                  configVersion,
                  force,
                  throwOnError: true,
                });
              } catch (err) {
                const raw = err instanceof Error ? err.message : '';
                // Outbox already holds the snapshot — mqtt.js blips must not flash
                // "hub offline" while the Hub chip is still green.
                if (
                  raw.startsWith('Hub is offline') ||
                  raw.startsWith('Cloud broker disconnected')
                ) {
                  console.warn('[Sync] SYNC_REQUEST push queued for reconnect', err);
                  void syncOrchestrator.drainOutbox();
                  return;
                }
                console.warn('[Sync] Desired-state push on SYNC_REQUEST failed', err);
                pushToast(syncErrorMessage(err, t('app.syncQuestsFailedRetry'), t), 'error');
              }
            })
            .then((pushed) => {
              if (!pushed) {
                console.info(
                  '[Sync] SYNC_REQUEST skipped — hub already at local config_version; refreshing clock via handshake'
                );
                void probeHubPresenceRef.current?.();
              } else if (syncRequest.needs_snapshot) {
                console.info('[Sync] SYNC_REQUEST forced snapshot push (hub needs_snapshot)');
              }
            });
          return;
        }

        if (
          event.action === SYNC_ACTIONS.HOUSEHOLD_STATE_SYNC_ACK ||
          event.action === 'BAND_REGISTRY_SYNC_ACK' ||
          event.action === 'CHILD_PROFILE_SYNC_ACK'
        ) {
          if (
            event.ok === false &&
            (event.reason === 'not_owner' ||
              event.reason === 'not_paired' ||
              event.reason === 'already_paired')
          ) {
            const incomingHubId =
              typeof event.hub_id === 'string' && event.hub_id.trim()
                ? event.hub_id.trim()
                : '';
            const currentPairedId = (hubIdRef.current || getPairedHubId() || '').trim();
            const curDo = doSessionRef.current;
            const seat1Unsynced =
              curDo?.seat === 1 &&
              !doAdapter.getPresence()?.seats.find((s) => s.seat === 1)?.hubSynced;
            if (event.reason === 'not_owner' && seat1Unsynced) {
              return;
            }
            if (
              isHubPairedRef.current &&
              !inFlightClaimTargetHubIdRef.current &&
              (!currentPairedId ||
                !incomingHubId ||
                incomingHubId.toLowerCase() === currentPairedId.toLowerCase())
            ) {
              console.warn(
                '[Sync] Hub rejected sync (not owner or not paired). Clean-room wiping local pairing.',
                { incomingHubId, currentPairedId, reason: event.reason }
              );
              pushToast(t('app.hubUnpaired'), 'info');
              void performCleanRoomWipeAndReloadRef.current({ redirectTo: '/home', markRevoked: true });
            }
            return;
          }
          // Create no longer blocks on this ACK (band link publishes household).
          noteHubPresent(topic, payloadHubId);
          return;
        }

        const handshake = parseSyncHandshakeResponse(event);
        if (handshake) {
          // If the hub tells us we are NOT the owner or hub is unpaired:
          if (
            handshake.paired === false ||
            handshake.ok === false ||
            handshake.reason === 'not_owner' ||
            handshake.reason === 'not_paired' ||
            handshake.reason === 'already_paired'
          ) {
            const incomingHubId =
              typeof handshake.hub_id === 'string' && handshake.hub_id.trim()
                ? handshake.hub_id.trim()
                : '';
            const currentPairedId = (hubIdRef.current || getPairedHubId() || '').trim();
            const curDo = doSessionRef.current;
            const seat1Unsynced =
              curDo?.seat === 1 &&
              handshake.paired !== false &&
              !doAdapter.getPresence()?.seats.find((s) => s.seat === 1)?.hubSynced;
            if (handshake.reason === 'not_owner' && seat1Unsynced) {
              return;
            }
            if (
              isHubPairedRef.current &&
              !inFlightClaimTargetHubIdRef.current &&
              (!currentPairedId ||
                !incomingHubId ||
                incomingHubId.toLowerCase() === currentPairedId.toLowerCase())
            ) {
              console.warn(
                '[Handshake] Hub rejected handshake (not owner or not paired). Clean-room wiping local pairing.',
                { incomingHubId, currentPairedId, reason: handshake.reason }
              );
              pushToast(t('app.hubUnpaired'), 'info');
              void performCleanRoomWipeAndReloadRef.current({ redirectTo: '/home', markRevoked: true });
            }
            return;
          }

          if (!noteHubPresent(topic, payloadHubId || handshake.hub_id)) {
            return;
          }
          void (async () => {
            try {
              // Discover hub id for topics only — ownership requires HUB_CLAIM_ACK.
              // Never steal hubId from a foreign device on the shared household.
              const incomingHubId = typeof handshake.hub_id === 'string' && handshake.hub_id.trim() ? handshake.hub_id.trim() : '';
              if (incomingHubId) {
                adoptDiscoveredHubId(incomingHubId);
              }

              // Ingest pending outbox records — persist (+ ledger/gameplay) before ACK,
              // matching the live QUEST_OUTCOME path so Review is never empty forever.
              for (const rec of handshake.pending_records) {
                const targetHub = incomingHubId || hubIdRef.current;
                const recId = rec.record_id;
                const hubMs = rec.timestamp > 0 ? rec.timestamp * 1000 : Date.now();
                const completedAt = normalizeHubCompletedAt(hubMs);
                const stableKey = completionIdempotencyKey(rec.child_id, rec.task_id, completedAt);
                const eventId = hubOutcomeEventId({ eventId: rec.event_id, recordId: recId });
                const idempotencyKey = eventId
                  ? hubOutcomeIdempotencyKey(eventId)
                  : `inbound_rec_${recId}`;
                const legacyKeys = legacyHubOutcomeKeys(recId);

                const ackHandshakeOutcome = () => {
                  const ackPayload = buildQuestOutcomeAck({
                    recordId: recId,
                    eventId: rec.event_id,
                    clientId: getOrCreateDeviceClientId(),
                  });
                  const ackEncoded = new TextEncoder().encode(JSON.stringify(ackPayload));
                  const ackTopic = buildHubCmdTopic(HOUSEHOLD_ID, targetHub);
                  const legacyOutbound = `households/${HOUSEHOLD_ID}/hubs/${targetHub}/tasks/outbound`;
                  void mqttClient
                    .publish(ackTopic, ackEncoded, 1)
                    .catch((err) =>
                      console.warn('[Handshake] QUEST_OUTCOME_ACK publish failed', err)
                    );
                  void mqttClient
                    .publish(legacyOutbound, ackEncoded, 1)
                    .catch(() => {});
                };

                if (doSessionActiveRef.current && doConnectedRef.current) {
                  const outcomeKey = eventId || idempotencyKey || `rec_${recId}`;
                  const outcomePayload = {
                    eventId: outcomeKey,
                    recordId: recId,
                    hubId: targetHub,
                    childId: rec.child_id,
                    taskId: rec.task_id,
                    pointsAwarded: rec.points_awarded || 50,
                    timestamp: completedAt,
                    outcome: rec.outcome,
                    status: rec.status,
                  };
                  const hasLeader = Boolean(doAdapter.getPresence()?.hubRelaySessionId);
                  if (!hasLeader || doAdapter.isBridgeLeader()) {
                    const res = await doAdapter.ingestHubOutcome(outcomePayload);
                    if (res.ok && res.ackHub) {
                      if (res.delta && !res.duplicate && !res.timedOut) {
                        const nextMap = applyDeltaToEntityMap(
                          lastSyncedDoEntitiesRef.current,
                          res.delta
                        );
                        lastSyncedDoEntitiesRef.current = nextMap;
                        await applyHydratedDoState(entityMapToHouseholdState(nextMap));
                        scheduleAutoPushDesiredState();
                      }
                      ackHandshakeOutcome();
                    }
                  } else if (rec.outcome !== 'timeout' && rec.status !== 'UNDONE') {
                    if (!pendingOutcomeFailoverRef.current.has(outcomeKey)) {
                      const timer = setTimeout(() => {
                        pendingOutcomeFailoverRef.current.delete(outcomeKey);
                        if (!doSessionActiveRef.current || !doConnectedRef.current) return;
                        void doAdapter.ingestHubOutcome(outcomePayload).then((res) => {
                          if (res.ok && res.ackHub) ackHandshakeOutcome();
                        });
                      }, 2500);
                      pendingOutcomeFailoverRef.current.set(outcomeKey, timer);
                    }
                  }
                  continue;
                }

                if (rec.outcome === 'timeout' || rec.status === 'UNDONE') {
                  ackHandshakeOutcome();
                  continue;
                }

                // The live publish of this record may be mid-ingest; it will ACK.
                if (!inboundOutcomeDedupeRef.current.tryBegin(eventId)) continue;

                const priorExecs = executionsRef.current;
                const already = isDuplicateInboundCompletion(priorExecs, {
                  childId: rec.child_id,
                  taskId: rec.task_id,
                  completedAt,
                  idempotencyKey,
                  alternateKeys: legacyKeys,
                });

                let executionsForGameplay = priorExecs;
                let rowToPersist: TaskExecution | null = null;
                if (!already) {
                  const snapTitle = titleForTaskId(rec.task_id, tasksRef.current);
                  const newExec: TaskExecution = {
                    executionId: `inbound_${recId}_${Date.now()}`,
                    taskId: rec.task_id,
                    childId: rec.child_id,
                    hubId: targetHub,
                    status: 'PENDING_APPROVAL',
                    pointsAwarded: rec.points_awarded || 50,
                    completedAt,
                    idempotencyKey,
                    ...(snapTitle ? { taskTitle: snapTitle } : {}),
                  };
                  executionsForGameplay = [newExec, ...priorExecs];
                  executionsRef.current = executionsForGameplay;
                  setExecutions(executionsForGameplay);
                  rowToPersist = newExec;
                } else {
                  rowToPersist =
                    priorExecs.find(
                      (ex) =>
                        ex.idempotencyKey === idempotencyKey ||
                        (ex.idempotencyKey !== undefined && legacyKeys.includes(ex.idempotencyKey)) ||
                        (ex.childId === rec.child_id &&
                          ex.taskId === rec.task_id &&
                          ex.status === 'PENDING_APPROVAL' &&
                          isSameLocalDay(ex.completedAt, completedAt))
                    ) ?? null;
                }

                if (rowToPersist) {
                  try {
                    await db.saveExecution(rowToPersist);
                  } catch (e) {
                    console.warn(
                      '[Handshake] QUEST_OUTCOME persist failed — not ACKing so hub can retry',
                      e
                    );
                    inboundOutcomeDedupeRef.current.release(eventId);
                    continue;
                  }
                }

                if (!already) {
                  setLedger((prev) => {
                    const targetChildId = rec.child_id;
                    const cached = ledgersByChildRef.current.get(targetChildId);
                    const base =
                      cached?.clone() ||
                      (prev.childId === targetChildId ? prev.clone() : null) ||
                      new PointLedger(targetChildId, HOUSEHOLD_ID, 0, 100000, 1);
                    if (
                      base.hasAppliedIdempotencyKey(stableKey) ||
                      base.hasAppliedIdempotencyKey(idempotencyKey) ||
                      legacyKeys.some((k) => base.hasAppliedIdempotencyKey(k))
                    ) {
                      queueMicrotask(() => {
                        runGameplayAfterCompleteRef.current?.(
                          targetChildId,
                          rec.task_id,
                          completedAt,
                          executionsForGameplay
                        );
                      });
                      return prev;
                    }
                    const credited = base.applyChoreReward(
                      rec.task_id,
                      rec.points_awarded || 50,
                      stableKey
                    );
                    if (!credited) {
                      queueMicrotask(() => {
                        runGameplayAfterCompleteRef.current?.(
                          targetChildId,
                          rec.task_id,
                          completedAt,
                          executionsForGameplay
                        );
                      });
                      return prev;
                    }
                    base.rememberIdempotencyKey(idempotencyKey);
                    persistLedger(base);
                    queueMicrotask(() => {
                      runGameplayAfterCompleteRef.current?.(
                        targetChildId,
                        rec.task_id,
                        completedAt,
                        executionsForGameplay
                      );
                    });
                    if (prev.childId && prev.childId !== targetChildId) return prev;
                    return base;
                  });
                }

                ackHandshakeOutcome();
              }

              // The hub had more unsynced records than fit in one reply — fetch the next page.
              const nextAfter = handshake.next_after_record_id ?? 0;
              const pageHub = incomingHubId || hubIdRef.current;
              if (handshake.more && nextAfter > 0 && pageHub) {
                const nextPage = buildSyncHandshakeRequest({
                  pwaConfigVersion: await syncOrchestrator.getConfigVersion(),
                  householdId: HOUSEHOLD_ID,
                  clientId: getOrCreateDeviceClientId(),
                  afterRecordId: nextAfter,
                });
                void mqttClient
                  .publish(
                    buildHubCmdTopic(HOUSEHOLD_ID, pageHub),
                    new TextEncoder().encode(JSON.stringify(nextPage)),
                    1
                  )
                  .catch((err) => console.warn('[Handshake] Next page request failed', err));
              }

              // Reconcile config versions — PWA is SSOT for roster/quests.
              // When the phone is behind hub applied (reinstall / wiped revision store),
              // jump past hub and push current desired state so empty quests clear the glass.
              const localVer = await syncOrchestrator.getConfigVersion();
              const applied = handshake.applied_config_version ?? 0;
              syncOrchestrator.noteHubAppliedVersion(applied);
              if (localVer > applied) {
                console.info('[Handshake] Hub config behind (hub=%d, pwa=%d) - syncing...', applied, localVer);
                await syncTasksToHubRef.current({
                  silent: true,
                  expectAck: true,
                  configVersion: localVer,
                });
              } else if (localVer < applied) {
                const next = await syncOrchestrator.ensurePublishableConfigVersion(applied);
                console.info(
                  '[Handshake] Phone behind hub (hub=%d, pwa=%d) — pushing SSOT at config_version=%d',
                  applied,
                  localVer,
                  next
                );
                await syncTasksToHubRef.current({
                  silent: true,
                  expectAck: true,
                  configVersion: next,
                  throwOnError: true,
                });
              }
            } catch (err) {
              console.warn('[Handshake] Error processing handshake response', err);
            }
          })();
          return;
        }

        if (event.task_id && event.child_id) {
          // Durable ingest before ACK — never clear the hub outbox until IDB has the row.
          void (async () => {
            try {
              if (!noteHubPresent(topic, payloadHubId)) {
                return;
              }

              // Discover hub id for topics only — do not mark paired without HUB_CLAIM.
              const incomingHubId = typeof event.hub_id === 'string' && event.hub_id.trim() ? event.hub_id.trim() : '';
              if (incomingHubId) {
                adoptDiscoveredHubId(incomingHubId);
              }

              const recordId =
                typeof event.record_id === 'number'
                  ? event.record_id
                  : typeof event.record_id === 'string'
                    ? Number(event.record_id)
                    : NaN;
              const ackQuestOutcome = () => {
                if (!Number.isFinite(recordId) || recordId <= 0) return;
                const targetHub = incomingHubId || hubIdRef.current;
                const topic = buildHubCmdTopic(HOUSEHOLD_ID, targetHub);
                const legacyOutbound = `households/${HOUSEHOLD_ID}/hubs/${targetHub}/tasks/outbound`;
                const payload = buildQuestOutcomeAck({
                  recordId,
                  eventId: typeof event.event_id === 'string' ? event.event_id : undefined,
                  clientId: getOrCreateDeviceClientId(),
                });
                const encoded = new TextEncoder().encode(JSON.stringify(payload));
                void mqttClient
                  .publish(topic, encoded, 1)
                  .catch((err) => console.warn('[Hub] QUEST_OUTCOME_ACK publish failed', err));
                void mqttClient
                  .publish(legacyOutbound, encoded, 1)
                  .catch(() => {});
              };

              const serverOrNow = Date.now();
              const hubTimeMs =
                typeof event.timestamp === 'number' && event.timestamp > 0
                  ? event.timestamp * 1000
                  : serverOrNow;
              const completedAt = normalizeHubCompletedAt(hubTimeMs, serverOrNow);
              const stableKey = completionIdempotencyKey(event.child_id, event.task_id, completedAt);
              // Prefer hub event_id when present, but always also bind the day-stable key so
              // NFC inbound cannot double-credit the same quest/day.
              const eventId = hubOutcomeEventId({ eventId: event.event_id, recordId });
              const idempotencyKey = eventId ? hubOutcomeIdempotencyKey(eventId) : stableKey;
              const legacyKeys = legacyHubOutcomeKeys(recordId);

              if (doSessionActiveRef.current && doConnectedRef.current) {
                const targetHub = incomingHubId || hubIdRef.current;
                const outcomeKey = eventId || idempotencyKey || `rec_${recordId}`;
                const outcomePayload = {
                  eventId: outcomeKey,
                  recordId: Number.isFinite(recordId) ? recordId : undefined,
                  hubId: targetHub,
                  childId: String(event.child_id),
                  taskId: String(event.task_id),
                  pointsAwarded: event.points_awarded || 50,
                  timestamp: completedAt,
                  outcome: typeof event.outcome === 'string' ? event.outcome : undefined,
                  status: typeof event.status === 'string' ? event.status : undefined,
                };
                const hasLeader = Boolean(doAdapter.getPresence()?.hubRelaySessionId);
                if (!hasLeader || doAdapter.isBridgeLeader()) {
                  if (!inboundOutcomeDedupeRef.current.tryBegin(eventId)) return;
                  const res = await doAdapter.ingestHubOutcome(outcomePayload);
                  if (res.ok && res.ackHub) {
                    if (res.delta && !res.duplicate && !res.timedOut) {
                      const nextMap = applyDeltaToEntityMap(
                        lastSyncedDoEntitiesRef.current,
                        res.delta
                      );
                      lastSyncedDoEntitiesRef.current = nextMap;
                      await applyHydratedDoState(entityMapToHouseholdState(nextMap));
                      scheduleAutoPushDesiredState();
                    }
                    ackQuestOutcome();
                  } else {
                    inboundOutcomeDedupeRef.current.release(eventId);
                  }
                } else if (event.outcome !== 'timeout' && event.status !== 'UNDONE') {
                  if (!pendingOutcomeFailoverRef.current.has(outcomeKey)) {
                    const timer = setTimeout(() => {
                      pendingOutcomeFailoverRef.current.delete(outcomeKey);
                      if (!doSessionActiveRef.current || !doConnectedRef.current) return;
                      void doAdapter.ingestHubOutcome(outcomePayload).then((res) => {
                        if (res.ok && res.ackHub) ackQuestOutcome();
                      });
                    }, 2500);
                    pendingOutcomeFailoverRef.current.set(outcomeKey, timer);
                  }
                }
                return;
              }

              // Hub countdown expired without a tap — quest stays undone (no completion row).
              // Still ACK so the hub can clear its durable outbox.
              if (event.outcome === 'timeout' || event.status === 'UNDONE') {
                console.info('[Hub] Quest timed out (undone)', event.task_id, event.child_id);
                ackQuestOutcome();
                return;
              }

              // The same outcome arrives on `/evt` and legacy `tasks/inbound`; the first copy ACKs.
              if (!inboundOutcomeDedupeRef.current.tryBegin(eventId)) return;

              const priorExecs = executionsRef.current;
              const executionId =
                typeof event.event_id === 'string' && event.event_id
                  ? event.event_id
                  : undefined;
              const already = isDuplicateInboundCompletion(priorExecs, {
                childId: event.child_id,
                taskId: event.task_id,
                completedAt,
                idempotencyKey,
                executionId,
                alternateKeys: legacyKeys,
              });
              let executionsForGameplay = priorExecs;
              let rowToPersist: TaskExecution | null = null;
              if (!already) {
                const snapTitle = titleForTaskId(event.task_id, tasksRef.current);
                const newExec: TaskExecution = {
                  executionId: executionId || crypto.randomUUID(),
                  taskId: event.task_id,
                  childId: event.child_id,
                  hubId: event.hub_id || hubId,
                  status: 'PENDING_APPROVAL',
                  pointsAwarded: event.points_awarded || 50,
                  completedAt,
                  idempotencyKey,
                  ...(snapTitle ? { taskTitle: snapTitle } : {}),
                };
                executionsForGameplay = [newExec, ...priorExecs];
                // Keep ref fresh before React flushes so gameplay + hub push see the completion.
                executionsRef.current = executionsForGameplay;
                setExecutions(executionsForGameplay);
                rowToPersist = newExec;
              } else {
                console.info(
                  '[Hub] Skipping duplicate inbound completion',
                  event.task_id,
                  event.child_id
                );
                rowToPersist =
                  priorExecs.find(
                    (ex) =>
                      ex.idempotencyKey === idempotencyKey ||
                      (executionId && ex.executionId === executionId) ||
                      (ex.childId === event.child_id &&
                        ex.taskId === event.task_id &&
                        ex.status === 'PENDING_APPROVAL' &&
                        isSameLocalDay(ex.completedAt, completedAt))
                  ) ?? null;
              }

              // Persist BEFORE ACK. If we ACK first and then lose the row (hydrate race /
              // IDB failure), the hub outbox is cleared and Review stays empty forever.
              if (rowToPersist) {
                try {
                  await db.saveExecution(rowToPersist);
                } catch (persistErr) {
                  console.warn(
                    '[Hub] QUEST_OUTCOME persist failed — not ACKing so hub can retry',
                    persistErr
                  );
                  inboundOutcomeDedupeRef.current.release(eventId);
                  return;
                }
              }

              // Award points in ledger optimistically (day-stable key prevents NFC double credit)
              setLedger((prev) => {
                const targetChildId = event.child_id as string;
                const cached = ledgersByChildRef.current.get(targetChildId);
                const base =
                  cached?.clone() ||
                  (prev.childId === targetChildId ? prev.clone() : null) ||
                  new PointLedger(targetChildId, HOUSEHOLD_ID, 0, 100000, 1);
                if (
                  base.hasAppliedIdempotencyKey(stableKey) ||
                  base.hasAppliedIdempotencyKey(idempotencyKey) ||
                  legacyKeys.some((k) => base.hasAppliedIdempotencyKey(k))
                ) {
                  // Still run gameplay when points were already credited (e.g. prior attempt)
                  // but capsule/nest sync may not have landed — idempotent award keys protect us.
                  if (!already) {
                    queueMicrotask(() => {
                      runGameplayAfterCompleteRef.current?.(
                        targetChildId,
                        event.task_id as string,
                        completedAt,
                        executionsForGameplay
                      );
                    });
                  }
                  return prev;
                }
                const credited = base.applyChoreReward(
                  event.task_id,
                  event.points_awarded || 50,
                  stableKey
                );
                if (!credited) {
                  if (!already) {
                    queueMicrotask(() => {
                      runGameplayAfterCompleteRef.current?.(
                        targetChildId,
                        event.task_id as string,
                        completedAt,
                        executionsForGameplay
                      );
                    });
                  }
                  return prev;
                }
                base.rememberIdempotencyKey(idempotencyKey);
                persistLedger(base);
                const settled = credited.entryType === 'CYCLE_SETTLEMENT_RESET';
                // Gameplay side-effects after points land in the ledger ref.
                queueMicrotask(() => {
                  if (settled) {
                    setChildrenList((kids) => {
                      const next = kids.map((c) =>
                        c.id === targetChildId
                          ? new ChildProfile({ ...c.toJSON(), heroStage: 1 })
                          : c
                      );
                      childrenListRef.current = next;
                      return next;
                    });
                    pushToast(t('app.poolRefilled'), 'success');
                  }
                  // Keep Hub in sync with latest points and inCollection completions
                  scheduleAutoPushDesiredState();
                  runGameplayAfterCompleteRef.current?.(
                    targetChildId,
                    event.task_id as string,
                    completedAt,
                    executionsForGameplay
                  );
                });
                if (prev.childId && prev.childId !== targetChildId) return prev;
                return base;
              });

              // ACK only after durable persist (or confirmed duplicate already in memory/IDB).
              ackQuestOutcome();
            } catch (ingestErr) {
              inboundOutcomeDedupeRef.current.release(
                hubOutcomeEventId({ eventId: event.event_id, recordId: event.record_id })
              );
              console.warn(
                '[Hub] QUEST_OUTCOME ingest failed — not ACKing so hub can retry',
                ingestErr
              );
            }
          })();
        }
      } catch (e) {
        console.warn('[MQTT Inbound Parsing Error]', e);
      }
    };

    void (async () => {
      // SoftAP / flaky Wi‑Fi: retry connect until effect cleans up.
      let attempt = 0;
      while (!cancelled) {
        try {
          await mqttClient.connect();
          if (cancelled) return;
          setMqttConnectError(null);

          // Always listen to household wildcard topics so that inbound quest completions,
          // setup band scans, and telemetry heartbeats are received even before pairing or on re-discovery.
          // HFMP Phase 3: prefer `/evt`; keep legacy inbound as alias until fleet cutover.
          const wildcardEvtTopic = `households/${HOUSEHOLD_ID}/hubs/+/evt`;
          await mqttClient.subscribe(wildcardEvtTopic, onInboundMessage);
          const wildcardInboundTopic = `households/${HOUSEHOLD_ID}/hubs/+/tasks/inbound`;
          await mqttClient.subscribe(wildcardInboundTopic, onInboundMessage);
          const wildcardAdminTopic = `households/${HOUSEHOLD_ID}/hubs/+/admin`;
          await mqttClient.subscribe(wildcardAdminTopic, onInboundMessage);

          const wildcardSetupTopic = `households/${HOUSEHOLD_ID}/hubs/+/setup`;
          await mqttClient.subscribe(wildcardSetupTopic, (topic, payload) => {
            try {
              const event = parseHubNewBandScannedEvent(payload);
              if (event) {
                if (!noteHubPresent(topic, event.hub_id)) return;
                if (event.hub_id) {
                  adoptDiscoveredHubId(event.hub_id.trim());
                }
                setLastScannedBand(event);
              }
            } catch (e) {
              console.warn('[MQTT Setup Inbound Error]', e);
            }
          });

          const wildcardTelemetryTopic = `households/${HOUSEHOLD_ID}/hubs/+/telemetry`;
          await mqttClient.subscribe(wildcardTelemetryTopic, (topic, payload) => {
            if (!payload || payload.byteLength === 0) return;
            try {
              const body = JSON.parse(new TextDecoder().decode(payload));
              const deviceId =
                typeof body.device_id === 'string' && body.device_id.trim()
                  ? body.device_id.trim()
                  : null;
              const effectiveHubId = (deviceId || hubIdFromHouseholdTopic(topic) || '').trim();
              const transport = parseHubTransportBusy(body);
              if (transport?.busyReason) {
                const grace = hubBusyReasonGraceMs(transport.busyReason);
                if (grace > 0) {
                  hubBusyUntilRef.current = Math.max(
                    hubBusyUntilRef.current,
                    Date.now() + grace
                  );
                }
                if (
                  transport.busyReason === 'ota_binary' ||
                  transport.busyReason === 'ota_manifest'
                ) {
                  setHubOtaInFlight(true);
                  hubOtaUntilRef.current = Math.max(
                    hubOtaUntilRef.current,
                    Date.now() + Math.max(grace, HUB_OTA_PRESENCE_GRACE_MS)
                  );
                }
              } else {
                // Normal / non-busy live beat — HTTPS lease is over (or never started).
                hubBusyUntilRef.current = 0;
                if (
                  hubOtaUntilRef.current !== 0 &&
                  Date.now() < hubOtaUntilRef.current + 30_000
                ) {
                  hubOtaUntilRef.current = 0;
                  setHubOtaInFlight(false);
                }
              }
              if (!noteHubPresent(topic, effectiveHubId || null)) return;
              const fw = parseHubTelemetryFirmwareVersion(body);
              if (fw) {
                const expected = hubIdRef.current || getPairedHubId() || '';
                if (isFirmwareFromExpectedHub({ expectedHubId: expected, messageHubId: effectiveHubId })) {
                  hubFirmwareLiveRef.current = true;
                  liveHubFirmwareVersionRef.current = fw;
                  setLiveHubFirmwareVersion(fw);
                  rememberHubFirmwareVersion(fw);
                  if (isOtaUpdatingRef.current && isOtaUpgradeApplied(fw)) {
                    completeOtaSuccess(fw);
                  }
                }
              }
              if (effectiveHubId) {
                adoptDiscoveredHubId(effectiveHubId);
              }
            } catch {
              // Telemetry without a parseable body is still a valid heartbeat for this topic.
              noteHubPresent(topic, null);
            }
          });

          const wildcardPairingTopic = `households/${HOUSEHOLD_ID}/hubs/+/pairing`;
          await mqttClient.subscribe(wildcardPairingTopic, (topic, payload) => {
            try {
              if (!payload || payload.byteLength === 0) return;
              const body = JSON.parse(new TextDecoder().decode(payload));
              const status = parseHubPairingStatus(body);
              const incomingHubId = status?.hubId || hubIdFromHouseholdTopic(topic);
              const currentPairedId = (hubIdRef.current || getPairedHubId() || '').trim();
              if (!currentPairedId || !incomingHubId) return;
              if (incomingHubId.toLowerCase() !== currentPairedId.toLowerCase()) return;
              if (!isHubPairedRef.current || inFlightClaimTargetHubIdRef.current) return;

              const myClientId = getOrCreateDeviceClientId();
              const isPaired = status ? status.paired : (typeof body.paired === 'boolean' ? body.paired : false);
              const curDo = doSessionRef.current;
              const doPresenceNow = doAdapter.getPresence();
              const seat1Summary = doPresenceNow?.seats.find((s) => s.seat === 1);

              // v2 zero-PII PAIRING_STATE path (carries pair_epoch + seat0_hash + seat_rev)
              if (status?.pairEpoch) {
                const localEp = getLocalPairEpoch() || curDo?.pairEpoch || '';
                if (
                  !isPaired ||
                  isPairEpochRevoked({
                    localPairEpoch: localEp,
                    hubPairEpoch: status.pairEpoch,
                    hubPaired: isPaired,
                  })
                ) {
                  console.warn('[Pairing v2] Hub unpaired or pair_epoch rotated. Clean-room wiping phone.', {
                    incomingHubId,
                    isPaired,
                    localEp,
                    hubPairEpoch: status.pairEpoch,
                  });
                  pushToast(t('app.hubUnpaired'), 'info');
                  void performCleanRoomWipeAndReloadRef.current({ redirectTo: '/home', markRevoked: true });
                  return;
                }
                if (isPaired && !localEp && status.seat0Hash && status.seat0Hash === computeSeatHash(myClientId)) {
                  setLocalPairEpoch(status.pairEpoch);
                }
                if (
                  isPaired &&
                  typeof status.seatRev === 'number' &&
                  status.seatRev > 0 &&
                  doPresenceNow?.hubSeatsSynced === false
                ) {
                  void doAdapter.markSeat1HubSynced(status.seatRev);
                }
                if (
                  isPaired &&
                  seat1Summary &&
                  !seat1Summary.hubSynced &&
                  typeof status.seatRev === 'number' &&
                  status.seatRev > 0
                ) {
                  void doAdapter.markSeat1HubSynced(status.seatRev);
                }
                setIsHubPaired(true);
                clearPendingClaimNonce();
                clearPairingHandoff();
                clearLaunchSetupDeepLink();
                return;
              }

              // Legacy v1 HUB_PAIRING_STATUS path (no pair_epoch)
              const ownerClientId = status?.ownerClientId || (typeof body.owner_client_id === 'string' ? body.owner_client_id.trim() : '');
              const coParentClientId =
                status?.coParentClientId ||
                (typeof body.coparent_client_id === 'string' ? body.coparent_client_id.trim() : '');

              if (curDo?.seat === 0 && isPaired && coParentClientId && seat1Summary && !seat1Summary.hubSynced && seat1Summary.parentId === coParentClientId) {
                void doAdapter.markSeat1HubSynced();
              }

              const waitingDeferredHubRegister = Boolean(
                curDo?.seat === 1 && isPaired && !seat1Summary?.hubSynced
              );

              if (
                !waitingDeferredHubRegister &&
                shouldRevokeLocalPairing({
                  currentPairedHubId: currentPairedId,
                  incomingHubId,
                  ownerClientId,
                  coParentClientId,
                  paired: isPaired,
                  myClientId,
                })
              ) {
                console.warn('[Pairing] Retained status: hub is no longer paired to this device.', {
                  incomingHubId,
                  ownerClientId,
                  coParentClientId,
                  myClientId,
                  isPaired,
                });
                pushToast(t('app.hubUnpaired'), 'info');
                void performCleanRoomWipeAndReloadRef.current({ redirectTo: '/home', markRevoked: true });
              } else if (
                isPaired &&
                myClientId &&
                (ownerClientId === myClientId || coParentClientId === myClientId)
              ) {
                if (curDo?.seat === 1 && coParentClientId === myClientId && seat1Summary && !seat1Summary.hubSynced) {
                  void doAdapter.markSeat1HubSynced();
                }
                if (incomingHubId && incomingHubId.toLowerCase() === currentPairedId.toLowerCase()) {
                  setIsHubPaired(true);
                  clearPendingClaimNonce();
                  clearPairingHandoff();
                  clearLaunchSetupDeepLink();
                }
              }
            } catch (e) {
              console.warn('[MQTT Pairing Topic Error]', e);
            }
          });

          // Companion cross-sync MQTT subscriptions retired in v2 (replaced by Cloudflare DO + Multi-Surface Link).
          // Outbox + handshake only after exclusive claim (avoids not_paired chatter).
          if (cancelled) return;
          setIsMqttConnected(true);

          // Outbox + handshake only after exclusive claim (avoids not_paired chatter).
          if (getPairedHubId()) {
            void syncOrchestrator.drainOutbox().then((n) => {
              if (n > 0) console.info(`[Sync] Drained ${n} outbox message(s)`);
            });

            const handshakeHub = hubIdRef.current || getPairedHubId();
            if (handshakeHub) {
              void (async () => {
                try {
                  const localVer = await syncOrchestrator.getConfigVersion();
                  const handshakePayload = buildSyncHandshakeRequest({
                    pwaConfigVersion: localVer,
                    householdId: HOUSEHOLD_ID,
                    clientId: getOrCreateDeviceClientId(),
                  });
                  const topic = buildHubCmdTopic(HOUSEHOLD_ID, handshakeHub);
                  await mqttClient.publish(topic, new TextEncoder().encode(JSON.stringify(handshakePayload)), 1);
                  console.info('[Sync] Handshake requested on connect', { handshakeHub, localVer });
                } catch (err) {
                  console.warn('[Sync] Handshake request on connect failed', err);
                }
              })();
            }
          }
          return;
        } catch (err) {
          console.warn('[MQTT] Connect/subscribe failed', err);
          if (!cancelled) {
            setIsMqttConnected(false);
            setMqttConnectError(
              syncErrorMessage(err, t('app.brokerUnreachable'), t)
            );
            // Unstick Pair UI if a prior claim was mid-flight when the socket died.
            if (autoClaimInFlightRef.current || autoClaimStatusRef.current === 'pairing') {
              autoClaimInFlightRef.current = false;
              setAutoClaimStatus('error');
              setAutoClaimError(
                syncErrorMessage(err, t('app.brokerUnreachable'), t)
              );
            }
          }
          attempt += 1;
          const delayMs = Math.min(30_000, 2000 * attempt);
          await new Promise((r) => setTimeout(r, delayMs));
        }
      }
    })();

    // SoftAP → home Wi‑Fi: mqtt.js reconnects under the hood — keep React in sync.
    const unsubConn = mqttClient.onConnectionChange((up) => {
      if (cancelled) return;
      setIsMqttConnected(up);
      if (up) {
        setMqttConnectError(null);
        // After WSS death (common on homescreen resume), clear a stale offline chip
        // until the next attributed hub heartbeat arrives.
        setHubPresence((prev) => presenceOnBrokerReconnect(prev));
        armHubOfflineTimer();
        // Mid-session reconnect must drain queued desired-state (initial connect
        // already drains; close/reconnect used to skip and leave edits stranded).
        if (getPairedHubId()) {
          void syncOrchestrator.drainOutbox().then((n) => {
            if (n > 0) console.info(`[Sync] Drained ${n} outbox message(s) on reconnect`);
          });
        }
        // Resume often finds the socket down and skips handshake — probe as soon as
        // the broker is back so we do not wait up to 60s for the next telemetry.
        void probeHubPresenceRef.current?.();
        return;
      }
      // Broker drop mid-claim left the Pair button disabled forever (status=pairing).
      if (autoClaimInFlightRef.current || autoClaimStatusRef.current === 'pairing') {
        autoClaimInFlightRef.current = false;
        setAutoClaimStatus('error');
        setAutoClaimError(t('app.brokerUnreachable'));
      }
    });

    return () => {
      cancelled = true;
      unsubConn();
      mqttClient.clearHandlers();
      void mqttClient.disconnect();
      setIsMqttConnected(false);
    };
    // hubId intentionally omitted — changing it must not tear down the socket mid-claim.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mqttClient, noteHubPresent, adoptDiscoveredHubId, db, armHubOfflineTimer]);

  // Developer mode: ask the paired hub to tee TH_LOG* onto /evt as diag_log batches.
  useEffect(() => {
    if (!isMqttConnected || !isHubPaired || !devModeOn) return;
    const targetHub = hubIdRef.current || getPairedHubId();
    if (!targetHub) return;

    let cancelled = false;
    const publishSubscribe = async (enabled: boolean) => {
      try {
        const requestId = `diag_${Date.now().toString(36)}`;
        const payload = buildDiagSubscribeEnvelope({
          requestId,
          householdId: HOUSEHOLD_ID,
          hubId: targetHub,
          clientId: getOrCreateDeviceClientId(),
          enabled,
          ttlSec: 300,
        });
        await mqttClient.publish(
          buildHubCmdTopic(HOUSEHOLD_ID, targetHub),
          new TextEncoder().encode(JSON.stringify(payload)),
          0
        );
        if (!cancelled && enabled) {
          pushAppLog('Hub debug stream requested (Serial → this Log)', 'info', 'pwa');
        }
      } catch (err) {
        console.warn('[diag] subscribe publish failed', err);
      }
    };

    void publishSubscribe(true);
    // Refresh TTL while the phone stays in developer mode.
    const timer = window.setInterval(() => {
      if (!cancelled) void publishSubscribe(true);
    }, 120_000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      void publishSubscribe(false);
    };
  }, [isMqttConnected, isHubPaired, devModeOn, mqttClient]);

  // Anti-Entropy Handshake & Companion Sync on Tab / App Resume.
  // Homescreen shortcuts freeze JS + kill WSS while backgrounded; pause the
  // offline timer while hidden and re-probe on the first foreground after
  // suspend (ignore noisy window focus while already visible unless disconnected).
  const hubResumePendingRef = useRef(document.visibilityState === 'hidden');
  useEffect(() => {
    const onHidden = () => {
      hubResumePendingRef.current = true;
      if (hubHeartbeatTimerRef.current) {
        clearTimeout(hubHeartbeatTimerRef.current);
        hubHeartbeatTimerRef.current = null;
      }
    };
    const onForeground = () => {
      if (document.visibilityState === 'hidden') return;
      const shouldFullResume = shouldHandleForegroundResume({
        resumePending: hubResumePendingRef.current,
        visibilityState: document.visibilityState,
      });
      if (!shouldFullResume) {
        // Even without a prior visibilitychange(hidden) event (common on iOS standalone
        // PWAs or network transitions), always nudge & probe if not currently online.
        if (!mqttClient.isConnected() || hubPresenceRef.current !== 'online') {
          void probeHubPresence();
        }
        return;
      }
      hubResumePendingRef.current = false;

      const silentMs =
        lastHubSeenAtRef.current > 0
          ? Date.now() - lastHubSeenAtRef.current
          : HUB_OFFLINE_AFTER_MS;
      setHubPresence((prev) =>
        presenceOnForegroundResume(prev, silentMs, HUB_OFFLINE_AFTER_MS)
      );
      armHubOfflineTimer();
      // Nudge a wedged WSS first; handshake runs now if up, or via onConnectionChange.
      void probeHubPresence();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') onHidden();
      else onForeground();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onForeground);
    window.addEventListener('pageshow', onForeground);
    window.addEventListener('online', onForeground);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onForeground);
      window.removeEventListener('pageshow', onForeground);
      window.removeEventListener('online', onForeground);
    };
  }, [armHubOfflineTimer, probeHubPresence, mqttClient]);

  // Continuous self-healing presence recovery:
  // As long as the PWA is paired, never stay stuck on "Connecting..." or "Offline".
  // - While hubPresence !== 'online', probe every 10s. Hub silence alone is NOT proof
  //   the phone socket is wedged — only recycle after a long unanswered stretch
  //   (~2 min) to break mobile OS zombie sockets without thrashing mid-OTA/CDN.
  // - While hubPresence === 'online', proactively send a lightweight handshake if
  //   no hub packet has arrived in 60s so the session stays continuously verified.
  useEffect(() => {
    if (!isHubPaired) return;
    if (hubPresence !== 'online') {
      let unansweredConnectedProbes = 0;
      const timer = window.setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          return;
        }
        if (mqttClient.isConnected()) {
          unansweredConnectedProbes += 1;
          // 12 × 10s = 2 min — was 4 (~40s) and thrashed WSS whenever the hub
          // was intentionally quiet (HTTPS lease) or briefly unreachable.
          if (unansweredConnectedProbes >= 12) {
            unansweredConnectedProbes = 0;
            console.info(
              '[MQTT] 12 unanswered presence probes on active socket — forcing clean reconnect'
            );
            void mqttClient.forceReconnect?.();
            return;
          }
        } else {
          unansweredConnectedProbes = 0;
          mqttClient.ensureConnected?.();
        }
        void probeHubPresenceRef.current?.();
      }, 10000);
      return () => window.clearInterval(timer);
    }

    const keepFreshTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      const silentMs =
        lastHubSeenAtRef.current > 0 ? Date.now() - lastHubSeenAtRef.current : 0;
      if (!mqttClient.isConnected() || silentMs >= 60_000) {
        void probeHubPresenceRef.current?.();
      }
    }, 30_000);
    return () => window.clearInterval(keepFreshTimer);
  }, [isHubPaired, hubPresence, mqttClient]);

  // When paired and connected, if the hub firmware version is unverified (N/A),
  // probe the hub and retry after a short delay until verified.
  useEffect(() => {
    if (!isHubPaired || hubPresence !== 'online' || liveHubFirmwareVersion) {
      return;
    }
    // Probe immediately upon becoming online/unverified
    void probeHubPresenceRef.current?.();

    let retryCount = 0;
    const maxRetries = 5;
    const retryIntervalMs = 4000;

    const timer = window.setInterval(() => {
      if (liveHubFirmwareVersionRef.current) {
        window.clearInterval(timer);
        return;
      }
      retryCount += 1;
      if (retryCount <= maxRetries) {
        console.info(`[Firmware] Hub firmware unverified (N/A); retrying probe (${retryCount}/${maxRetries})...`);
        void probeHubPresenceRef.current?.();
      } else {
        // Back off to every 20s if still unverified
        void probeHubPresenceRef.current?.();
      }
    }, retryIntervalMs);

    return () => window.clearInterval(timer);
  }, [isHubPaired, hubPresence, liveHubFirmwareVersion]);

  // Dual-parent MQTT presence relay (Bridge Leader summary + per-seat LWT + deferred Seat 1 Hub sync)
  useEffect(() => {
    if (!isHubPaired || !isMqttConnected || !doSession || !doPresence) return;
    const targetHub = hubIdRef.current || doSession.hubId;
    if (!targetHub) return;

    const publishPresenceNow = () => {
      if (!mqttClient.isConnected()) return;
      const latestPresence = doAdapter.getPresence() || doPresence;
      if (doAdapter.isBridgeLeader()) {
        const summary = buildParentPresenceSummaryEnvelope({
          requestId: `pres_${Date.now().toString(36)}`,
          householdId: HOUSEHOLD_ID,
          hubId: targetHub,
          clientId: getOrCreateDeviceClientId(),
          seats: latestPresence.seats.map((s) => ({
            s: s.seat,
            n: s.displayName,
            on: s.online,
            ed: s.editing,
          })),
        });
        void mqttClient
          .publish(buildHubCmdTopic(HOUSEHOLD_ID, targetHub), JSON.stringify(summary), 1, false)
          .catch(() => {});
      }

      if (doAdapter.isSeatPresenceOwner()) {
        const mine = latestPresence.seats.find((s) => s.parentId === doSession.parentId);
        const pTopic = buildParentPresenceTopic(HOUSEHOLD_ID, targetHub, doSession.seat);
        const seatName = mine?.displayName || getPhoneName();
        if (lastConfiguredWillTopicRef.current !== pTopic) {
          lastConfiguredWillTopicRef.current = pTopic;
          mqttClient.setWill({
            topic: pTopic,
            payload: JSON.stringify({ online: false, editing: false, name: seatName }),
            qos: 1,
            retain: true,
          });
        }
        void mqttClient
          .publish(
            pTopic,
            JSON.stringify({
              online: Boolean(mine?.online ?? true),
              editing: Boolean(mine?.editing),
              name: seatName,
              ts: Math.floor(Date.now() / 1000),
            }),
            1,
            true
          )
          .catch(() => {});
      }
    };

    publishPresenceNow();

    if (doSession.seat === 0 && hubPresence === 'online') {
      const seat1 = doPresence.seats.find((s) => s.seat === 1);
      const seat0 = doPresence.seats.find((s) => s.seat === 0);
      const needsV2Sync =
        Boolean(doSession.pairEpoch && doSession.hubCmdKey) &&
        (doPresence.hubSeatsSynced === false || Boolean(seat1 && !seat1.hubSynced));
      const syncKey = `${doPresence.seatRev ?? 0}:${seat1?.parentId ?? ''}:${seat0?.displayName ?? ''}`;

      if (needsV2Sync && doAdapter.isBridgeLeader()) {
        if (lastRegisteredSeat1Ref.current !== syncKey) {
          lastRegisteredSeat1Ref.current = syncKey;
          const syncPayload = buildV2SyncSeatsPayload({
            hubId: targetHub,
            householdId: HOUSEHOLD_ID,
            clientId: getOrCreateDeviceClientId(),
            pairEpoch: doSession.pairEpoch,
            hubCmdKey: doSession.hubCmdKey,
            seatRev: doPresence.seatRev ?? 1,
            seat0Name: seat0?.displayName || getPhoneName(),
            seat1ClientId: seat1?.parentId || '',
            seat1Name: seat1?.displayName || '',
          });
          void mqttClient
            .publish(
              buildHubCmdTopic(HOUSEHOLD_ID, targetHub),
              JSON.stringify(syncPayload),
              1,
              false
            )
            .catch(() => {
              lastRegisteredSeat1Ref.current = '';
            });
        }
      } else if (!seat1 || seat1.hubSynced) {
        lastRegisteredSeat1Ref.current = '';
      } else if (lastRegisteredSeat1Ref.current !== seat1.parentId) {
        lastRegisteredSeat1Ref.current = seat1.parentId;
        const regPayload = buildRegisterCoparentEnvelope({
          requestId: `regcp_${Date.now().toString(36)}`,
          householdId: HOUSEHOLD_ID,
          hubId: targetHub,
          clientId: getOrCreateDeviceClientId(),
          coParentClientId: seat1.parentId,
          coParentName: seat1.displayName,
        });
        void mqttClient
          .publish(
            buildHubCmdTopic(HOUSEHOLD_ID, targetHub),
            JSON.stringify(regPayload),
            1,
            false
          )
          .catch(() => {
            lastRegisteredSeat1Ref.current = '';
          });
      }
    }

    const interval = window.setInterval(publishPresenceNow, 30_000);
    return () => window.clearInterval(interval);
  }, [doAdapter, doPresence, doSession, isHubPaired, isMqttConnected, hubPresence, hubId, mqttClient]);

  // Quests handlers
  const scheduleAutoPushDesiredState = (opts?: {
    childrenOverride?: ChildProfile[];
    executionsOverride?: TaskExecution[];
    tasksOverride?: TaskDefinition[];
  }) => {
    if (questAutoPushTimerRef.current) clearTimeout(questAutoPushTimerRef.current);
    questAutoPushTimerRef.current = setTimeout(() => {
      void handleSyncTasksToHubRef.current?.({
        silent: true,
        expectAck: true,
        childrenOverride: opts?.childrenOverride,
        executionsOverride: opts?.executionsOverride,
        tasksOverride: opts?.tasksOverride,
      });
    }, 1500);
  };

  /** Stage / loot / boss after a successful quest complete (hub NFC or parent path). */
  const runGameplayAfterComplete = useCallback(
    (
      childId: string,
      questId: string,
      completedAtMs: number,
      executionsSnapshot?: TaskExecution[]
    ) => {
      const kids = childrenListRef.current;
      if (kids.length === 0) {
        // MQTT outbox can drain before IndexedDB children hydrate — defer capsule award.
        pendingGameplayRef.current.push({
          childId,
          questId,
          completedAtMs,
          executions: executionsSnapshot ?? executionsRef.current,
        });
        persistPendingGameplay();
        console.info('[Gameplay] Deferred until children hydrate', childId, questId);
        return;
      }

      const led = ledgersByChildRef.current.get(childId);
      const pointsAfterAward = led?.childBalance ?? 0;
      const executionsForGameplay = executionsSnapshot ?? executionsRef.current;
      let result = applyGameplayAfterQuestComplete({
        children: kids,
        childId,
        questId,
        pointsAfterAward,
        executions: executionsForGameplay,
        weekendBoss: weekendBossRef.current,
        completedAtMs,
        completionId: completionIdempotencyKey(childId, questId, completedAtMs),
      });
      const progressEvent = result.alreadyApplied ? undefined : result.petEvent;

      // Arena membership = ready AI CDN plate for this completed quest (never SVG chibi).
      const targetTask = tasksRef.current.find((t) => t.id === questId);
      const evo = targetTask?.evolutionByChildId?.[childId];
      const l1Asset = evo?.manifest?.assets?.l1;
      const l1Url = l1Asset?.url;
      const gearedUrl = evo?.manifest?.assets?.geared?.url;
      let adoptedEvent: typeof result.petEvent;
      if (!result.alreadyApplied && evo?.status === 'ready' && l1Url) {
        const minted = mintAiQuestPetFromEvolution({
          children: result.children,
          childId,
          questId,
          l1Url,
          l1Sha256: l1Asset?.sha256,
          l1Bytes: l1Asset?.bytes,
          gearedUrl,
          previewDataUrl: evo.previewDataUrl,
          classLabel: evo.classLabel || evo.manifest?.classLabel,
          preferredSpeciesId: result.children.find((c) => c.id === childId)?.petCompanion
            ?.speciesId,
          nowMs: completedAtMs,
        });
        result = { ...result, children: minted.children };
        adoptedEvent = minted.petEvent;
      }

      const savedChild = result.alreadyApplied
        ? undefined
        : result.children.find((c) => c.id === childId);
      const childSaved = savedChild
        ? db.saveChildProfile(savedChild.toJSON())
        : Promise.resolve();
      // Keep refs fresh before the hub push so silent sync cannot read a stale closure.
      childrenListRef.current = result.children;
      setChildrenList(result.children);

      if (result.weekendBoss !== weekendBossRef.current) {
        setWeekendBoss(result.weekendBoss);
        persistWeekendBoss(result.weekendBoss);
      } else if (result.weekendBoss) {
        setWeekendBoss(result.weekendBoss);
        persistWeekendBoss(result.weekendBoss);
      }
      if (progressEvent) pushToast(progressEvent.headline, 'success');
      if (adoptedEvent) pushToast(adoptedEvent.headline, 'success');
      if (result.bossJustDefeated) {
        const team = (result.weekendBoss?.assigneeIds ?? [])
          .map((id) => result.children.find((c) => c.id === id)?.localNickname)
          .filter((n): n is string => Boolean(n));
        const teamLabel =
          team.length >= 2
            ? `${team.slice(0, -1).join(', ')} + ${team[team.length - 1]}`
            : team[0] ?? t('app.theTeam');
        pushToast(t('app.bossBanished', { team: teamLabel }), 'success');
      }
      const updated = result.children.find((c) => c.id === childId);
      if (updated && selectedChild?.id === childId) {
        setSelectedChild(updated);
      }

      const nextTasksForSync: TaskDefinition[] = tasksRef.current;

      // Pet progress must be durable before the hub is told about it.
      void childSaved
        .catch((err) => console.warn('[Gameplay] Pet progress save failed', err))
        .then(() =>
          handleSyncTasksToHubRef.current?.({
            silent: true,
            expectAck: true,
            childrenOverride: result.children,
            tasksOverride: nextTasksForSync,
            executionsOverride: executionsForGameplay,
            throwOnError: true,
          })
        )
        .catch((err) => {
          console.warn('[Sync] Post-complete hub push failed', err);
          pushToast(syncErrorMessage(err, t('app.syncFailedRetry'), t), 'error');
        });
    },
    [db, pushToast, selectedChild?.id]
  );
  runGameplayAfterCompleteRef.current = runGameplayAfterComplete;

  /** Upsert one quest and return the committed list (safe to sync immediately). */
  const handleUpsertTask = (task: TaskDefinition): TaskDefinition[] => {
    if (!assertCanMutateHousehold()) return tasksRef.current;
    const { tasks: next, saved } = upsertTaskDefinition(tasksRef.current, task);
    // Hub sync happens when the parent collapses the quest card (QuestsPage),
    // not on every keystroke while editing.
    return commitTasks(next, saved);
  };

  /**
   * Quest card collapsed → kick per-child evolution jobs (2.5D cute pet / Rules) then sync.
   * Assets reach the hub only after parent Approve (ready status).
   */
  const beginAdventureArtForTask = useCallback(
    (taskId: string, opts?: { openModal?: boolean; sync?: boolean }) => {
      const task = tasksRef.current.find((t) => t.id === taskId);
      let tasksForSync = tasksRef.current;
      if (!task) {
        if (opts?.sync !== false) {
          void handleSyncTasksToHubRef.current?.({ tasksOverride: tasksForSync });
        }
        return;
      }
      const livingIds = livingAssignedChildIds(
        task,
        childrenListRef.current.map((c) => c.id)
      );
      if (livingIds.length > 0) {
        // One adventure-art job per assigned kid (each generates a random 2.5D cute pet companion).
        // Skip pet labels already used for that kid on any quest (rolls over when all 125 have been picked).
        const excludeClassLabelsByChild: Record<string, string[]> = {};
        const usedLabelsHistoryByChild: Record<string, string[]> = {};
        for (const id of livingIds) {
          excludeClassLabelsByChild[id] = usedClassLabelsForChild(
            tasksRef.current,
            id
          );
          usedLabelsHistoryByChild[id] = allClassLabelsHistoryForChild(
            tasksRef.current,
            id
          );
        }
        const begun = evolutionService.beginForTask(task, patchEvolutionChild, {
          livingChildIds: livingIds,
          resolveChildName: (id) =>
            childrenListRef.current.find((c) => c.id === id)?.localNickname,
          excludeClassLabelsByChild,
          usedLabelsHistoryByChild,
          // Kit-fallback SVG only — must not force Arena pet into class assignment.
          resolvePetSpecies: (id) =>
            childrenListRef.current.find((c) => c.id === id)?.petCompanion?.speciesId || 'cyber_pup',
        });
        // Heal legacy duplicates (e.g. every quest labeled Sunny from Arena force).
        let household = tasksRef.current.map((t) => (t.id === begun.id ? begun : t));
        for (const id of livingIds) {
          household = evolutionService.ensureUniqueActiveQuestPets(
            household,
            id,
            patchEvolutionChild,
            {
              petSpeciesId:
                childrenListRef.current.find((c) => c.id === id)?.petCompanion?.speciesId ||
                'cyber_pup',
            }
          );
        }
        tasksForSync = commitTasks(household, household);
        if (opts?.openModal !== false) setAdventureArtModalOpen(true);
      }
      if (opts?.sync !== false) {
        // Sync refreshes roster; quests without ready art are omitted (I2). Stay silent
        // while the Adventure Art modal is the primary parent feedback after collapse/create.
        void handleSyncTasksToHubRef.current?.({
          tasksOverride: tasksForSync,
          silent: livingIds.length > 0,
        });
      }
    },
    [commitTasks, evolutionService, patchEvolutionChild]
  );

  const handleQuestCollapsed = useCallback(
    (_taskId: string) => {
      // Hub sync on collapse; Adventure Art starts on Save when assignees still lack a look.
      void handleSyncTasksToHubRef.current?.();
    },
    []
  );

  const handleQuestCreated = useCallback(
    (_taskId: string) => {
      // Art starts on Save (incl. unchanged template titles) via onEnsureAdventureArt.
    },
    []
  );

  const handleApproveEvolution = useCallback(
    (taskId: string, childId: string) => {
      if (!assertCanMutateHousehold()) return;
      const task = tasksRef.current.find((t) => t.id === taskId);
      if (!task) return;
      const approved = evolutionService.approve(task, childId, patchEvolutionChild);
      const tasksForSync = handleUpsertTask(approved);

      // If this kid already tapped/completed the quest, mint Arena pet now so
      // Hub Collection matches as soon as Approve lands (real CDN only).
      const evo = approved.evolutionByChildId?.[childId];
      const l1Asset = evo?.manifest?.assets?.l1;
      const l1Url = l1Asset?.url;
      const gearedUrl = evo?.manifest?.assets?.geared?.url;
      const hasCompleted = executionsRef.current.some(
        (e) => e.taskId === taskId && e.childId === childId && e.status !== 'REVOKED'
      );
      let childrenForSync = childrenListRef.current;
      let childSaved: Promise<void> = Promise.resolve();
      if (hasCompleted && evo?.status === 'ready' && l1Url) {
        const minted = mintAiQuestPetFromEvolution({
          children: childrenForSync,
          childId,
          questId: taskId,
          l1Url,
          l1Sha256: l1Asset?.sha256,
          l1Bytes: l1Asset?.bytes,
          gearedUrl,
          previewDataUrl: evo.previewDataUrl,
          classLabel: evo.classLabel || evo.manifest?.classLabel,
          preferredSpeciesId: childrenForSync.find((c) => c.id === childId)?.petCompanion
            ?.speciesId,
        });
        childrenForSync = minted.children;
        childrenListRef.current = childrenForSync;
        setChildrenList(childrenForSync);
        const mintedChild = childrenForSync.find((c) => c.id === childId);
        if (mintedChild) childSaved = db.saveChildProfile(mintedChild.toJSON());
        if (minted.petEvent) {
          pushToast(minted.petEvent.headline, 'success');
        }
      }

      void childSaved
        .catch((err) => console.warn('[Gameplay] Pet save after Approve failed', err))
        .then(() =>
          handleSyncTasksToHubRef.current?.({
            tasksOverride: tasksForSync,
            childrenOverride: childrenForSync,
          })
        );
      pushToast(
        approved.repeatWeekdays.length > 0
          ? t('app.lookApprovedDaily')
          : t('app.lookApprovedSync'),
        'success'
      );
    },
    [db, evolutionService, patchEvolutionChild, pushToast]
  );

  /**
   * Recurring quests: at T−1h before the next start, ask AI for a fresh outfit/gear
   * variation of the first approved seed plate, then auto-sync ready art to the hub.
   * Status goes to the dev-only Log — not parent toasts (shared-quest task churn
   * used to re-arm this and stack identical banners).
   */
  const startedDailyOutfitKeysRef = useRef(new Set<string>());
  const runDueDailyOutfitJobs = useCallback(() => {
    const livingIds = childrenListRef.current.map((c) => c.id);
    const due = listDueDailyOutfitJobs(tasksRef.current, livingIds, Date.now());
    if (due.length === 0) return;
    let nextTasks = tasksRef.current;
    let started = 0;
    for (const job of due) {
      const dedupeKey = `${job.taskId}:${job.childId}:${job.forStartAt}`;
      if (startedDailyOutfitKeysRef.current.has(dedupeKey)) continue;
      const task = nextTasks.find((t) => t.id === job.taskId);
      if (!task) continue;
      const before = task.evolutionByChildId?.[job.childId];
      if (typeof before?.dailyOutfitPendingStartAt === 'number') {
        startedDailyOutfitKeysRef.current.add(dedupeKey);
        continue;
      }
      const begun = evolutionService.beginDailyOutfitVariation(
        task,
        job.childId,
        patchEvolutionChild,
        { forStartAt: job.forStartAt }
      );
      const after = begun.evolutionByChildId?.[job.childId];
      if (
        typeof after?.dailyOutfitPendingStartAt === 'number' &&
        after.dailyOutfitPendingStartAt === job.forStartAt
      ) {
        startedDailyOutfitKeysRef.current.add(dedupeKey);
        started += 1;
        // Merge onto latest ref — patchChild may have committed sibling kids already.
        nextTasks = tasksRef.current.map((t) =>
          t.id === begun.id
            ? normalizeTaskDefinition({
                ...t,
                evolutionByChildId: mergeEvolutionByChildId(t.evolutionByChildId, {
                  [job.childId]: after,
                }),
              })
            : t
        );
        tasksRef.current = nextTasks;
      }
    }
    if (started > 0) {
      commitTasks(
        nextTasks,
        nextTasks.filter((t) => due.some((d) => d.taskId === t.id))
      );
      pushAppLog(
        started === 1
          ? 'Refreshing tomorrow’s adventure outfit…'
          : `Refreshing ${started} adventure outfits…`,
        'info'
      );
    }
  }, [commitTasks, evolutionService, patchEvolutionChild]);

  const handleRegenerateEvolution = useCallback(
    (taskId: string, childId: string, opts?: { parentPrompt?: string }) => {
      if (!assertCanMutateHousehold()) return;
      const task = tasksRef.current.find((t) => t.id === taskId);
      if (!task) return;
      const parentPrompt = opts?.parentPrompt?.trim();
      const next = evolutionService.regenerate(task, childId, patchEvolutionChild, {
        parentPrompt: parentPrompt || undefined,
        // "Try another" must not repeat a pet this kid already had (rolls over when all 125 have been picked).
        excludeClassLabels: usedClassLabelsForChild(tasksRef.current, childId),
        usedLabelsHistory: allClassLabelsHistoryForChild(tasksRef.current, childId),
      });
      handleUpsertTask(next);
      setAdventureArtModalOpen(true);
      pushToast(
        parentPrompt
          ? t('app.creatingCustomLook')
          : t('app.creatingAnotherLook'),
        'info'
      );
    },
    [evolutionService, patchEvolutionChild, pushToast]
  );

  // Homescreen / companion: MQTT strips oversized data: previews. Rebuild from
  // Cloudflare (preview.jpg or geared.bin → PNG) so Quests shows the real look.
  const evoPreviewHydrateInFlightRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      for (const task of tasks) {
        const evoMap = task.evolutionByChildId;
        if (!evoMap) continue;
        for (const [childId, evo] of Object.entries(evoMap)) {
          if (!evo) continue;
          if (evo.status !== 'awaiting_approval' && evo.status !== 'ready') continue;
          if (isPersistedPreviewUrl(evo.previewDataUrl)) continue;
          const gearedUrl = evo.manifest?.assets?.geared?.url;
          if (!gearedUrl || !/^https?:\/\//i.test(gearedUrl)) continue;
          const key = `${task.id}:${childId}:${gearedUrl}`;
          if (evoPreviewHydrateInFlightRef.current.has(key)) continue;
          evoPreviewHydrateInFlightRef.current.add(key);
          try {
            const preview = await rehydrateEvolutionPreview({
              gearedUrl,
              classId: evo.classId ?? evo.manifest?.classId,
            });
            if (cancelled || !preview) continue;
            patchEvolutionChild(task.id, childId, {
              ...evo,
              previewDataUrl: preview,
              updatedAt: Math.max(evo.updatedAt ?? 0, Date.now()),
            });
          } finally {
            evoPreviewHydrateInFlightRef.current.delete(key);
          }
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [tasks, patchEvolutionChild]);

  const handleApplyCoachPack = async (childId: string, drafts: GeneratedQuestDraft[]) => {
    if (!assertCanMutateHousehold()) {
      throw new Error(t('editLock.peerEditing', { name: editLock.holderDisplayName || t('family.coparentFallback') }));
    }
    const child = childrenList.find((c) => c.id === childId);
    if (!child) throw new Error(t('app.childNotFound'));
    let next = tasksRef.current;
    if (coachDraftsAlreadyOnChild(tasksForChild(next, childId), drafts)) {
      throw new Error(t('coach.alreadyInQuestsBody', { name: child.localNickname }));
    }
    const saved: TaskDefinition[] = [];
    for (const draft of drafts) {
      if (coachDraftsAlreadyOnChild(tasksForChild(next, childId), [draft])) {
        continue;
      }
      const task = coachDraftToTask(draft, {
        id: crypto.randomUUID(),
        householdId: HOUSEHOLD_ID,
        childId,
      });
      const result = upsertTaskDefinition(next, task);
      next = result.tasks;
      saved.push(result.saved);
    }
    if (saved.length === 0) {
      throw new Error(t('coach.alreadyInQuestsBody', { name: child.localNickname }));
    }
    commitTasks(next, saved);
    scheduleAutoPushDesiredState({ tasksOverride: next });

    // Automatically generate character looks matching the AI quest topics,
    // and open the confirmation modal so parents can confirm or re-roll the look.
    for (const savedTask of saved) {
      beginAdventureArtForTask(savedTask.id, { openModal: false, sync: false });
    }
    if (saved.length > 0) {
      setAdventureArtModalOpen(true);
    }

    pushToast(
      t(saved.length === 1 ? 'app.coachQuestsAddedOne' : 'app.coachQuestsAddedOther', {
        count: saved.length,
        name: child.localNickname,
      }),
      'success'
    );
  };

  const handleStartMirrorWeek = async (childId: string) => {
    if (!assertCanMutateHousehold()) {
      throw new Error(t('editLock.peerEditing', { name: editLock.holderDisplayName || t('family.coparentFallback') }));
    }
    const child = childrenList.find((c) => c.id === childId);
    if (!child) throw new Error(t('app.childNotFound'));
    if (!canStartMirrorWeek(childId, tasksRef.current, executionsRef.current)) {
      throw new Error(t('coach.mirror.alreadyRunning', { name: child.localNickname }));
    }
    let next = tasksRef.current;
    const saved: TaskDefinition[] = [];
    for (const task of buildMirrorWeekATasks({
      householdId: HOUSEHOLD_ID,
      childId,
      ageBracket: child.ageBracket,
    })) {
      const result = upsertTaskDefinition(next, task);
      next = result.tasks;
      saved.push(result.saved);
    }
    commitTasks(next, saved);
    scheduleAutoPushDesiredState({ tasksOverride: next });
    for (const savedTask of saved) {
      beginAdventureArtForTask(savedTask.id, { openModal: false, sync: false });
    }
  };

  const handleDeleteTasks = (taskIds: string[]) => {
    if (!assertCanMutateHousehold()) return;
    const idSet = new Set(taskIds);
    const removed = tasksRef.current.filter((t) => idSet.has(t.id));
    if (removed.length === 0) return;

    const next = tasksRef.current.filter((t) => !idSet.has(t.id));
    commitTasks(next);
    for (const r of removed) {
      void db.deleteTaskDefinition(r.id);
    }
    scheduleAutoPushDesiredState({ tasksOverride: next });

    const message =
      removed.length === 1
        ? t('quests.deletedOneToast', { title: removed[0]!.title })
        : t('quests.deletedManyToast', { count: removed.length });

    pushToast(message, 'info', {
      durationMs: 6500,
      action: {
        label: t('quests.undo'),
        onClick: () => {
          if (!assertCanMutateHousehold()) return;
          let restoredList = tasksRef.current;
          const savedRows: TaskDefinition[] = [];
          for (const task of removed) {
            const res = upsertTaskDefinition(restoredList, task);
            restoredList = res.tasks;
            savedRows.push(res.saved);
          }
          commitTasks(restoredList, savedRows);
          scheduleAutoPushDesiredState({ tasksOverride: restoredList });
          pushToast(t('quests.restoredToast'), 'success');
        },
      },
    });
  };

  const handleDeleteTask = (taskId: string) => {
    handleDeleteTasks([taskId]);
  };


  const handleSyncTasksToHub = useCallback(async (opts?: {
    silent?: boolean;
    requestId?: string;
    childrenOverride?: ChildProfile[];
    executionsOverride?: TaskExecution[];
    tasksOverride?: TaskDefinition[];
    /** Default true — wait for hub ACK before success toast / resolving. */
    expectAck?: boolean;
    /** Reuse an existing revision (SYNC_REQUEST catch-up). Otherwise bump. */
    configVersion?: number;
    /** Force publish even if content hash matches last ACK (e.g. hub rebooted / needs_snapshot). */
    force?: boolean;
    /** When true, publish failures reject the promise (Remove Child / Add Child need this). */
    throwOnError?: boolean;
    /** When true, do not also push bands (avoid recursion from band sync). */
    skipCompanionChannels?: boolean;
    /**
     * Intentional empty roster (Clear phone data). Bypasses the anti-wipe guard that
     * blocks accidental children:[] publishes before IndexedDB hydrate.
     */
    allowEmptyHousehold?: boolean;
  }): Promise<{ configVersion: number } | void> => {
    const hasLeader = Boolean(doAdapter.getPresence()?.hubRelaySessionId);
    if (
      doSessionActiveRef.current &&
      doConnectedRef.current &&
      hasLeader &&
      !doAdapter.isBridgeLeader() &&
      opts?.silent !== false &&
      !opts?.force &&
      !opts?.allowEmptyHousehold
    ) {
      return;
    }
    setIsSyncing(true);
    try {
      // Prefer explicit overrides, then live refs — never a stale useCallback closure.
      const childrenForSync = opts?.childrenOverride ?? childrenListRef.current;
      const executionsForSync = opts?.executionsOverride ?? executionsRef.current;
      const tasksForSync = opts?.tasksOverride ?? tasksRef.current;

      // Never publish an empty household snapshot — MQTT outbox drain / early auto-push
      // before IndexedDB hydrate would wipe hub AppState (quests + nest).
      // Exception: Clear phone data force-wipes with allowEmptyHousehold.
      if (childrenForSync.length === 0 && !opts?.allowEmptyHousehold) {
        console.warn('[Sync] Skipping HOUSEHOLD_STATE_SYNC — children not loaded yet');
        if (opts?.requestId || opts?.throwOnError) {
          throw new Error(t('app.childrenNotLoaded'));
        }
        return;
      }

      const pointsForChild = (childId: string): number => {
        // Always read the live ref — React `ledger` can lag after NFC/complete or child switch.
        return ledgersByChildRef.current.get(childId)?.childBalance ?? 0;
      };

      // schema_version 3: child-centric quest sync — see HouseholdQuestSync + quest-system-architecture.md
      const expectAck = opts?.expectAck !== false;
      // Always land strictly ahead of hub applied — bump alone can still be stale when
      // local revision lagged (empty wipe / delete would otherwise never clear the glass).
      const configVersion = await syncOrchestrator.ensurePublishableConfigVersion(
        opts?.configVersion ?? (await syncOrchestrator.bumpRevision())
      );

      const body = buildHouseholdStateSyncBody({
        children: childrenForSync,
        tasks: tasksForSync,
        executions: executionsForSync,
        pointsForChild,
        weekendBoss: opts?.allowEmptyHousehold ? null : weekendBossRef.current,
        requestId: opts?.requestId,
      });
      const assignableSlots = countAssignableHubQuestSlots({
        children: childrenForSync,
        tasks: tasksForSync,
        executions: executionsForSync,
      });
      const wiredQuests = countWiredHubQuests(body);
      // I2: ready adventure art required — ACK can succeed with quests:[] while the glass
      // still has nothing to run. Surface that on explicit Sync so Online ≠ "quests synced".
      const omittedForArt = assignableSlots > 0 && wiredQuests === 0;

      // Phase 2 HFMP: one desired message with household + bands sections (same rev).
      if (!opts?.skipCompanionChannels) {
        const registry = bandManager.generateHubSyncPayload(childrenForSync);
        await syncOrchestrator.publishUnifiedDesired({
          sections: {
            household: body,
            bands: {
              version: registry.version,
              bands: registry.bands,
            },
          },
          expectAck,
          configVersion,
          force: opts?.force ?? !opts?.silent,
        });
      } else {
        await syncOrchestrator.publishDesired({
          channel: 'household',
          body,
          expectAck,
          configVersion,
        });
      }
      // Toast only after hub ACK (publishDesired waits when expectAck).
      if (!opts?.silent) {
        if (omittedForArt) {
          pushToast(t('app.syncQuestsNeedApprove'), 'info');
        } else {
          pushToast(t('app.questsSynced'), 'success');
        }
      } else if (omittedForArt) {
        console.info(
          '[Sync] HOUSEHOLD_STATE_SYNC ACK ok but zero quest rows — approve Adventure Art to publish chores',
          { configVersion, assignableSlots }
        );
      } else {
        console.info('[Sync] HOUSEHOLD_STATE_SYNC confirmed by hub', {
          configVersion,
          wiredQuests,
        });
      }
      return { configVersion };
    } catch (e) {
      console.warn('[Tasks Sync Error]', e);
      if (!opts?.silent) {
        pushToast(syncErrorMessage(e, t('app.syncQuestsFailed'), t), 'error');
      }
      // Add Child / Remove Child / SYNC_REQUEST wait on this promise — rethrow so callers can surface failure.
      if (opts?.requestId || opts?.throwOnError) {
        throw e instanceof Error ? e : new Error(t('app.syncQuestsFailedHub'));
      }
    } finally {
      setTimeout(() => setIsSyncing(false), 600);
    }
  }, [
    hubId,
    mqttClient,
    selectedChild,
    ledger.childBalance,
    pushToast,
    syncOrchestrator,
    bandManager,
    t,
  ]);

  // Keep a stable ref so MQTT handlers can sync without re-subscribing every render.
  const syncTasksToHubRef = useRef(handleSyncTasksToHub);
  syncTasksToHubRef.current = handleSyncTasksToHub;
  handleSyncTasksToHubRef.current = handleSyncTasksToHub;

  // When companion finishes hydrating from IndexedDB, if paired and connected,
  // push household state to hub in the background so hub never stays stuck on
  // "Add a child in the app" if it rebooted or missed previous syncs.
  const initialHouseholdSyncAttemptedRef = useRef(false);
  useEffect(() => {
    if (!householdHydrated || !isHubPaired || childrenList.length === 0) return;
    if (!isMqttConnected) return;
    if (initialHouseholdSyncAttemptedRef.current) return;
    initialHouseholdSyncAttemptedRef.current = true;
    void handleSyncTasksToHubRef.current?.({ silent: true }).catch((err) => {
      console.warn('[Sync] Initial household hydration sync to hub deferred', err);
    });
  }, [householdHydrated, isHubPaired, isMqttConnected, childrenList.length]);

  const publishAudioPrompt = useCallback(
    async (opts: {
      voiceNoteId: string;
      childId?: string;
      questId?: string;
      autoPlay?: boolean;
      /** HTTPS CDN URL only — never base64 / data:audio on MQTT. */
      wavCdnUrl?: string;
    }) => {
      if (!mqttClient || !mqttClient.isConnected()) return;
      const topic = `households/${HOUSEHOLD_ID}/hubs/${hubId}/audio/prompt`;
      // Hard rule: MQTT carries metadata only. Blob stays in IndexedDB until CDN upload.
      if (opts.wavCdnUrl && (opts.wavCdnUrl.startsWith('data:') || opts.wavCdnUrl.length > 2048)) {
        console.warn('[AudioPrompt] Refusing to put audio bytes on MQTT — provide HTTPS CDN URL');
        opts = { ...opts, wavCdnUrl: undefined };
      }
      const payload = JSON.stringify({
        client_id: getOrCreateDeviceClientId(),
        prompt_id: opts.voiceNoteId,
        voice_note_id: opts.voiceNoteId,
        child_id: opts.childId ?? selectedChild?.id ?? '',
        quest_id: opts.questId ?? '',
        // Optional until R2/CDN upload is wired; hub plays WELCOME cue when absent.
        wav_cdn_url: opts.wavCdnUrl ?? '',
        wav_byte_size: 0,
        sample_rate: 16000,
        bits_per_sample: 16,
        channels: 1,
        auto_play: opts.autoPlay !== false,
        expires_at: Math.floor(Date.now() / 1000) + 86400,
      });
      await mqttClient.publish(topic, payload);
      console.info('[AudioPrompt] Published metadata to hub', {
        voiceNoteId: opts.voiceNoteId,
        hasCdn: Boolean(opts.wavCdnUrl),
      });
    },
    [mqttClient, hubId, selectedChild]
  );

  const handleSaveVoiceNote = async (
    taskId: string,
    noteId: string,
    dataUrl: string,
    heroScript?: string
  ) => {
    // Keep blob local (IndexedDB). Never publish data:audio over MQTT.
    await db.saveVoiceNote({ id: noteId, taskId, dataUrl, createdAt: Date.now() });

    // Upload to R2 when VITE_VOICE_CDN_UPLOAD_URL is set; MQTT gets HTTPS URL only.
    let wavCdnUrl: string | undefined;
    try {
      const uploaded = await uploadVoiceNoteToCdn(noteId, dataUrl, HOUSEHOLD_ID);
      if (uploaded) wavCdnUrl = uploaded;
    } catch (e) {
      console.warn('[VoiceCDN] Upload failed — hub will use WELCOME cue', e);
    }

    const current = tasks.find((t) => t.id === taskId);
    if (current) {
      handleUpsertTask({
        ...current,
        hasVoiceNote: true,
        voiceNoteId: noteId,
        ...(wavCdnUrl ? { voiceCdnUrl: wavCdnUrl } : {}),
        ...(heroScript?.trim() ? { voiceHeroScript: heroScript.trim() } : {}),
      });
    }

    try {
      await publishAudioPrompt({
        voiceNoteId: noteId,
        questId: taskId,
        childId: selectedChild?.id,
        // Hub plays at T−3min before start or when the kid taps the quest on Dashboard —
        // never immediately on save/sync.
        autoPlay: false,
        wavCdnUrl,
      });
    } catch (e) {
      console.warn('[AudioPrompt] Hub notify failed (note still saved locally)', e);
    }

    // Push has_voice_note + voice_cdn_url into household desired state so hub
    // can play after reboot (not only from the last audio/prompt).
    scheduleAutoPushDesiredState();

    if (wavCdnUrl) {
      pushToast(t('app.voiceUploaded'), 'success');
    } else {
      pushToast(t('app.voiceLocalOnly'), 'error');
    }
  };

  const handleAvatarChange = (childId: string, dataUrl: string) => {
    if (!assertCanMutateHousehold()) return;
    setChildrenList((prev) =>
      prev.map((c) => {
        if (c.id !== childId) return c;
        const next = new ChildProfile({ ...c.toJSON(), avatarDataUrl: dataUrl || undefined });
        void db.saveChildProfile(next.toJSON());
        if (selectedChild?.id === childId) setSelectedChild(next);
        return next;
      })
    );
  };

  // Quest Bands Tab Handlers
  const handleAssignBand = (rawUid: string, child: ChildProfile, color: string, serialCode?: string) => {
    if (!assertCanMutateHousehold()) return;
    const normalized = QuestBand.normalizeUid(rawUid);

    const newBand = bandManager.tapToAssign(rawUid, child, color, serialCode);
    setBands(bandManager.getAllBands());
    void db.saveBand(newBand.toJSON());

    try {
      child.assignQuestBand(rawUid);
    } catch (e) {
      console.warn('[Band Assign] Could not set questBandUid on child', e);
    }

    const nextChildren = childrenList.map((c) => {
      if (c.id === child.id) {
        void db.saveChildProfile(child.toJSON());
        return child;
      }
      if (c.questBandUid && QuestBand.normalizeUid(c.questBandUid) === normalized) {
        const cleared = new ChildProfile({ ...c.toJSON(), questBandUid: undefined });
        void db.saveChildProfile(cleared.toJSON());
        return cleared;
      }
      return c;
    });
    setChildrenList(nextChildren);
    childrenListRef.current = nextChildren;
    if (selectedChild?.id === child.id) setSelectedChild(child);

    try {
      const setupTopic = buildHubSetupTopic(HOUSEHOLD_ID, hubId);
      const payload = serializeBandAssignedPayload({
        hubId,
        householdId: HOUSEHOLD_ID,
        uid: rawUid,
        childId: child.id,
        nickname: child.localNickname,
        color
      });
      mqttClient.publish(setupTopic, payload);
    } catch (e) {
      console.warn('[Band Assigned Publish Error]', e);
    }

    if (
      lastScannedBand?.uid &&
      QuestBand.normalizeUid(lastScannedBand.uid) === normalized
    ) {
      setLastScannedBand(null);
    }
    // First hub push for a newly created kid is here (create no longer waits on ACK).
    // BAND_REGISTRY_SYNC + household so the hub binds the UID (same as reassign).
    void handleSyncBandsToHub({ childrenOverride: nextChildren, silent: true }).catch((e) =>
      console.warn('[Band Assign] Hub sync failed', e)
    );
    pushToast(t('app.bandLinked', { name: child.localNickname }), 'success');
  };

  const handleSimulateHubTap = (mockUid: string = '04A1B2C3D4E5F6') => {
    if (!IS_DEV) return;
    const setupTopic = buildHubSetupTopic(HOUSEHOLD_ID, hubId);
    const simulatedPayload = JSON.stringify({
      action: 'new_band_scanned',
      hub_id: hubId,
      household_id: HOUSEHOLD_ID,
      uid: mockUid,
      tag_type: 'NTAG213',
      timestamp: new Date().toISOString(),
      rssi_dbm: -42
    });
    mqttClient.simulateIncomingMessage(setupTopic, simulatedPayload);
  };

  const handleReassignBand = (rawUid: string, newChild: ChildProfile) => {
    if (!assertCanMutateHousehold()) return;
    confirmDangerousAction(t('app.gateReassignBand', { uid: rawUid, name: newChild.localNickname }), () => {
      const normalized = QuestBand.normalizeUid(rawUid);
      const previous = bandManager.getBand(normalized);
      const previousChildId = previous?.childId;

      const band = bandManager.reassignBand(rawUid, newChild);
      setBands(bandManager.getAllBands());
      void db.saveBand(band.toJSON());

      setChildrenList((prev) =>
        prev.map((c) => {
          if (c.id === previousChildId && c.questBandUid) {
            const cleared = new ChildProfile({ ...c.toJSON(), questBandUid: undefined });
            void db.saveChildProfile(cleared.toJSON());
            if (selectedChild?.id === cleared.id) setSelectedChild(cleared);
            return cleared;
          }
          if (c.id === newChild.id) {
            const linked = new ChildProfile({ ...c.toJSON() });
            linked.assignQuestBand(rawUid);
            void db.saveChildProfile(linked.toJSON());
            if (selectedChild?.id === linked.id) setSelectedChild(linked);
            return linked;
          }
          return c;
        })
      );

      try {
        const setupTopic = buildHubSetupTopic(HOUSEHOLD_ID, hubId);
        const payload = serializeBandAssignedPayload({
          hubId,
          householdId: HOUSEHOLD_ID,
          uid: rawUid,
          childId: newChild.id,
          nickname: newChild.localNickname,
          color: band.color,
          clientId: getOrCreateDeviceClientId()
        });
        mqttClient.publish(setupTopic, payload);
      } catch (e) {
        console.warn('[Band Reassign Publish Error]', e);
      }

      void handleSyncBandsToHub();
      pushToast(t('app.bandMoved', { name: newChild.localNickname }), 'success');
    });
  };

  const handleUnassignBand = (rawUid: string) => {
    if (!assertCanMutateHousehold()) return;
    confirmDangerousAction(t('app.gateUnassignBand', { uid: rawUid }), () => {
      void (async () => {
        const normalizedUid = QuestBand.normalizeUid(rawUid);
        const band = bandManager.getBand(rawUid);
        const linkedChildId = band?.childId;
        const updated = bandManager.unassignBand(rawUid);
        setBands(bandManager.getAllBands());
        await db.saveBand(updated.toJSON());

        // Build the cleared snapshot BEFORE sync — passing stale childrenList re-bound
        // quest_band_uid on the hub via the companion household push.
        const clearedChildren = childrenList.map((c) => {
          const pointsAtUid =
            Boolean(c.questBandUid) &&
            QuestBand.normalizeUid(c.questBandUid!) === normalizedUid;
          const pointsAtChild = linkedChildId != null && c.id === linkedChildId;
          if (!pointsAtUid && !pointsAtChild) return c;
          const cleared = new ChildProfile({ ...c.toJSON(), questBandUid: undefined });
          void db.saveChildProfile(cleared.toJSON());
          if (selectedChild?.id === c.id) setSelectedChild(cleared);
          return cleared;
        });
        setChildrenList(clearedChildren);
        childrenListRef.current = clearedChildren;

        // Push authoritative band registry (unassigned UIDs omitted → hub drops the binding).
        await handleSyncBandsToHub({ childrenOverride: clearedChildren, silent: true });
        pushToast(t('app.bandUnlinked'), 'success');
      })();
    });
  };

  const handleUnassignBandFromChild = (child: ChildProfile) => {
    const uid = child.questBandUid;
    if (!uid) {
      pushToast(t('app.noBandLinked'), 'info');
      return;
    }
    handleUnassignBand(uid);
  };

  const handleRemoveChild = (child: ChildProfile) => {
    if (!assertCanMutateHousehold()) return;
    // Incomplete setup (no band yet): allow Cancel & remove without PIN so parents are
    // not trapped on Step 2/2 when NFC tap fails or they are not ready.
    const runRemove = () => {
      void (async () => {
        // Prefer live ref — React state can lag; also drop from ref BEFORE hub sync so a
        // mid-delete SYNC_REQUEST cannot re-push the deleted kid onto the glass.
        const remaining = childrenListRef.current.filter((c) => c.id !== child.id);
        childrenListRef.current = remaining;
        setChildrenList(remaining);
        if (selectedChild?.id === child.id) {
          const fallback = remaining[0] ?? null;
          setSelectedChild(fallback);
          if (fallback) {
            setMilestones(loadMilestonesForChild(fallback.id));
          } else {
            setMilestones([]);
          }
        }

        // Persist profile deletion immediately so subsequent navigation / reload never resurrects a ghost
        try {
          await db.deleteChildProfile(child.id);
        } catch (e) {
          console.warn('[Remove Child] Child IndexedDB delete failed', e);
        }

        // Drop the removed child from quest assignee lists so counts stay honest.
        const beforeTasks = tasksRef.current;
        const scrubbedTasks = scrubChildFromTasks(beforeTasks, child.id);
        tasksRef.current = scrubbedTasks;
        setTasks(scrubbedTasks);
        for (const task of scrubbedTasks) {
          if (task.assignedChildIds.includes(child.id)) continue;
          const before = beforeTasks.find((t) => t.id === task.id);
          if (!before || before.assignedChildIds.join() === task.assignedChildIds.join()) continue;
          void db.saveTaskDefinition(task);
        }

        // Collect every band UID tied to this child (manager + profile field).
        const removedBandUids = new Set<string>(
          bandManager.getBandsForChild(child.id).map((b) => b.uid)
        );
        if (child.questBandUid) {
          removedBandUids.add(QuestBand.normalizeUid(child.questBandUid));
        }

        // Soft-unlink first so BAND_REGISTRY_SYNC can publish is_active:false tombstones.
        // (Merge-only hub firmware needs that; clear+replace hubs also accept it.)
        for (const uid of removedBandUids) {
          try {
            if (bandManager.getBand(uid)) {
              const updated = bandManager.unassignBand(uid);
              updated.deactivate();
              await db.saveBand(updated.toJSON());
            }
          } catch (e) {
            console.warn('[Remove Child] Soft-unlink failed for', uid, e);
          }
        }
        setBands(bandManager.getAllBands());

        // Push tombstones + household snapshot without the deleted child.
        // Last kid: force empty roster (allowEmptyHousehold) so the glass drops the ghost.
        let hubSynced = true;
        try {
          if (remaining.length > 0) {
            await handleSyncBandsToHub({
              childrenOverride: remaining,
              silent: true,
              expectAck: true,
            });
            await syncTasksToHubRef.current({
              silent: true,
              childrenOverride: remaining,
              tasksOverride: scrubbedTasks,
              throwOnError: true,
            });
          } else {
            await syncTasksToHubRef.current({
              silent: true,
              childrenOverride: [],
              tasksOverride: scrubbedTasks,
              executionsOverride: executionsRef.current.filter((e) => e.childId !== child.id),
              allowEmptyHousehold: true,
              expectAck: true,
              throwOnError: true,
            });
          }
        } catch {
          hubSynced = false;
        }

        // Hard-delete locally after hub has been told to drop the binding.
        for (const uid of removedBandUids) {
          bandManager.removeBand(uid);
          try {
            await db.deleteBand(uid);
          } catch (e) {
            console.warn('[Remove Child] Band IndexedDB delete failed', uid, e);
          }
        }
        try {
          await db.deleteChildProfile(child.id);
        } catch (e) {
          console.warn('[Remove Child] Child IndexedDB delete failed', e);
          pushToast(t('app.deleteProfileFailed'), 'error');
          return;
        }

        setBands(bandManager.getAllBands());

        // Final authoritative band sync (remaining actives only → hub clear+replace drops ghosts).
        // Empty remaining: skip — household empty force-sync already ran (avoid anti-wipe skip).
        if (remaining.length > 0) {
          try {
            await handleSyncBandsToHub({
              childrenOverride: remaining,
              silent: true,
              expectAck: true,
            });
          } catch {
            hubSynced = false;
          }
        }

        if (hubSynced) {
          pushToast(t('app.childRemoved', { name: child.localNickname }), 'success');
        } else {
          pushToast(t('app.childRemovedLocal', { name: child.localNickname }), 'error');
        }
      })();
    };

    if (!child.questBandUid) {
      runRemove();
      return;
    }
    confirmDangerousAction(t('app.gateRemoveChild', { name: child.localNickname }), runRemove);
  };

  const handleSyncBandsToHub = async (opts?: {
    childrenOverride?: ChildProfile[];
    silent?: boolean;
    /** Default true — wait for hub ACK before success toast / resolving. */
    expectAck?: boolean;
    /** Reuse an existing revision (SYNC_REQUEST catch-up). Otherwise bump. */
    configVersion?: number;
  }) => {
    const hasLeader = Boolean(doAdapter.getPresence()?.hubRelaySessionId);
    if (
      doSessionActiveRef.current &&
      doConnectedRef.current &&
      hasLeader &&
      !doAdapter.isBridgeLeader() &&
      opts?.silent !== false
    ) {
      return;
    }
    setIsSyncing(true);
    try {
      const expectAck = opts?.expectAck !== false;
      const configVersion =
        opts?.configVersion ?? (await syncOrchestrator.bumpRevision());
      const registry = bandManager.generateHubSyncPayload(
        opts?.childrenOverride ?? childrenList
      );
      await syncOrchestrator.publishDesired({
        channel: 'bands',
        body: {
          ...registry,
          schema_version: 1,
        },
        expectAck,
        configVersion,
      });
      // Keep household channel on the same revision when this was a fresh bump.
      if (opts?.configVersion === undefined && handleSyncTasksToHubRef.current) {
        try {
          await handleSyncTasksToHubRef.current({
            silent: true,
            expectAck,
            configVersion,
            skipCompanionChannels: true,
            childrenOverride: opts?.childrenOverride,
          });
        } catch (taskErr) {
          console.warn('[Sync] Companion household push after bands failed', taskErr);
        }
      }
      // Toast only after hub ACK.
      if (!opts?.silent) {
        pushToast(t('app.bandsSynced'), 'success');
      } else {
        console.info('[Sync] BAND_REGISTRY_SYNC confirmed by hub', { configVersion });
      }
    } catch (e) {
      console.warn('[Bands Sync Error]', e);
      if (!opts?.silent) {
        pushToast(syncErrorMessage(e, t('app.syncBandsFailed'), t), 'error');
      }
      throw e instanceof Error ? e : new Error(t('app.syncBandsFailedHub'));
    } finally {
      setTimeout(() => setIsSyncing(false), 600);
    }
  };
  handleSyncBandsToHubRef.current = handleSyncBandsToHub;

  const refreshCoachProfileForChild = useCallback(
    (childId: string, nextExecutions: TaskExecution[]) => {
      const child = childrenList.find((c) => c.id === childId);
      if (!child) return;
      const hasAssessment = nextExecutions.some((ex) => {
        if (ex.childId !== childId) return false;
        const task = tasks.find((t) => t.id === ex.taskId);
        return Boolean(task?.assessment?.probeId);
      });
      if (!hasAssessment) return;
      void coachStore.getProfile(childId).then((existing) => {
        const profile = rebuildProfileFromExecutions({
          childId,
          householdId: HOUSEHOLD_ID,
          ageBracket: child.ageBracket,
          executions: nextExecutions,
          tasks,
          parentPriors: existing?.parentPriors,
        });
        void coachStore.saveProfile(profile);
      });
    },
    [childrenList, tasks, coachStore]
  );

  /**
   * Eager execution commit — same contract as commitTasks (ref first, then state).
   * Pass `sync: false` only when the caller schedules hub push itself.
   */
  const commitExecutions = (
    next: TaskExecution[],
    opts?: { persist?: TaskExecution | TaskExecution[]; sync?: boolean }
  ) => {
    executionsRef.current = next;
    setExecutions(next);
    if (opts?.persist) {
      const list = Array.isArray(opts.persist) ? opts.persist : [opts.persist];
      for (const ex of list) void db.saveExecution(ex);
    }
    if (opts?.sync !== false) {
      scheduleAutoPushDesiredState({ executionsOverride: next });
    }
    return next;
  };

  // Audit Tab Handlers
  const handleApproveTask = (
    executionId: string,
    checklistAnswers?: Record<string, boolean>
  ) => {
    if (!assertCanMutateHousehold()) return;
    const prev = executionsRef.current;
    const current = prev.find((ex) => ex.executionId === executionId);
    // Idempotent — double-tap / StrictMode must not throw on already-approved rows.
    if (!current || current.status !== 'PENDING_APPROVAL') return;

    const withAnswers: TaskExecution = checklistAnswers
      ? { ...current, checklistAnswers }
      : current;
    const updated = ParentalAuditService.approveTask(withAnswers);
    const merged: TaskExecution = checklistAnswers
      ? { ...updated, checklistAnswers }
      : updated;
    const next = prev.map((ex) => (ex.executionId === executionId ? merged : ex));
    commitExecutions(next, { persist: merged });
    refreshCoachProfileForChild(merged.childId, next);
    const task = tasksRef.current.find((t) => t.id === merged.taskId);
    if (task) {
      pushToast(
        task.repeatWeekdays.length === 0
          ? t('app.questApprovedOnce')
          : t('app.questApprovedToday'),
        'success'
      );
    }
  };

  const handleRevokeTask = (executionId: string, reason: string) => {
    if (!assertCanMutateHousehold()) return;
    confirmDangerousAction(t('app.gateRevoke'), () => {
      const prev = executionsRef.current;
      const target = prev.find((ex) => ex.executionId === executionId);
      if (!target) return;
      // Idempotent — already revoked rows must not run side effects twice.
      if (target.status === 'REVOKED') return;

      const childId = target.childId;
      const cached =
        ledgersByChildRef.current.get(childId) ||
        (ledger.childId === childId ? ledger : null) ||
        new PointLedger(childId, HOUSEHOLD_ID, 0, 100000, 1);
      const working = cached.clone({ childId });
      const { updatedExecution } = ParentalAuditService.revokeTask(target, reason, working);
      const next = prev.map((ex) => (ex.executionId === executionId ? updatedExecution : ex));
      commitExecutions(next, { persist: updatedExecution });
      persistLedger(working);
      if (selectedChild?.id === childId) {
        setLedger(working.clone());
      }
      refreshCoachProfileForChild(childId, next);
    });
  };

  const handleAutoApproveAll = () => {
    if (!assertCanMutateHousehold()) return;
    const prev = executionsRef.current;
    const next = ParentalAuditService.autoApprovePending(prev);
    if (next === prev) return;
    const flipped = next.filter((ex, i) => ex !== prev[i]);
    commitExecutions(next, { persist: flipped });
    const touched = new Set(flipped.map((ex) => ex.childId));
    for (const childId of touched) {
      refreshCoachProfileForChild(childId, next);
    }
  };

  const handleToggleMidnightAutoApprove = (enabled: boolean) => {
    if (!assertCanMutateHousehold()) return;
    setMidnightAutoApproveEnabled(enabled);
    setMidnightAutoApprove(enabled);
    pushToast(
      enabled
        ? t('app.midnightOn')
        : t('app.midnightOff'),
      'info'
    );
  };

  const handleThemeModeChange = useCallback(
    (mode: ThemeMode) => {
      writeThemeMode(mode);
      setThemeMode(mode);
      const resolved = resolveTheme(mode);
      applyResolvedTheme(resolved);
      const label =
        mode === 'auto'
          ? t(resolved === 'night' ? 'app.appearanceAutoNight' : 'app.appearanceAutoDay')
          : mode === 'night'
            ? t('app.appearanceNight')
            : t('app.appearanceDay');
      pushToast(label, 'info');
    },
    [pushToast]
  );

  // Auto day/night from phone local clock; re-check at 7 AM / 7 PM and when the tab wakes.
  useEffect(() => {
    const refresh = () => {
      syncThemeFromPreference();
      setThemeMode(readThemeMode());
    };

    refresh();
    let timer = window.setTimeout(function tick() {
      refresh();
      timer = window.setTimeout(tick, msUntilNextThemeBoundary());
    }, msUntilNextThemeBoundary());

    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [themeMode]);

  // Catch up stale PENDING_APPROVAL rows after IDB hydrate (and when new rows land).
  // Only prior-day ≥12h rows — never wipe today's hub NFC taps from Review.
  useEffect(() => {
    if (!isMidnightAutoApproveEnabled()) return;
    const prev = executionsRef.current;
    const now = Date.now();
    let changed = false;
    const next = prev.map((ex) => {
      if (
        ex.status === 'PENDING_APPROVAL' &&
        isStalePendingForMidnightCatchUp(ex.completedAt, now)
      ) {
        changed = true;
        return { ...ex, status: 'AUTO_APPROVED' as const, verifiedAt: now };
      }
      return ex;
    });
    if (!changed) return;
    const flipped = next.filter((ex, i) => ex !== prev[i]);
    commitExecutions(next, { persist: flipped });
    queueMicrotask(() => {
      const message = t(
        flipped.length === 1 ? 'app.autoApprovedOne' : 'app.autoApprovedOther',
        { count: flipped.length }
      );
      pushToast(message, 'info');
      void PushNotificationManager.getInstance().dispatchLocalNotification({
        title: t('app.reviewSettled'),
        body: message,
        tag: 'midnight-auto-approve',
      });
    });
  }, [executions, pushToast]);

  // Exact local midnight: settle every remaining pending tap.
  useEffect(() => {
    const settleAllAtMidnight = () => {
      if (!isMidnightAutoApproveEnabled()) return;
      const prev = executionsRef.current;
      const next = ParentalAuditService.autoApprovePending(prev);
      if (next === prev) return;
      const flipped = next.filter((ex, i) => ex !== prev[i]);
      commitExecutions(next, { persist: flipped });
      queueMicrotask(() => {
        const message = t(
          flipped.length === 1 ? 'app.autoApprovedOne' : 'app.autoApprovedOther',
          { count: flipped.length }
        );
        pushToast(message, 'info');
        void PushNotificationManager.getInstance().dispatchLocalNotification({
          title: t('app.reviewSettled'),
          body: message,
          tag: 'midnight-auto-approve',
        });
      });
    };

    const msUntilLocalMidnight = () => {
      const now = new Date();
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      return midnight.getTime() - now.getTime();
    };

    let timer = window.setTimeout(function tick() {
      settleAllAtMidnight();
      timer = window.setTimeout(tick, msUntilLocalMidnight());
    }, msUntilLocalMidnight());

    return () => window.clearTimeout(timer);
  }, [pushToast]);

  // Recurring adventure art: fire daily outfit/gear regen exactly 1h before next start.
  // Catch up when the tab wakes if the exact timer was missed while asleep.
  useEffect(() => {
    const livingIds = () => childrenListRef.current.map((c) => c.id);

    const arm = () => {
      runDueDailyOutfitJobs();
      const fireMs = nextDailyOutfitFireMs(tasksRef.current, livingIds(), Date.now());
      if (fireMs == null) return null;
      const delay = Math.max(250, Math.min(fireMs - Date.now(), 24 * 60 * 60 * 1000));
      return window.setTimeout(() => {
        runDueDailyOutfitJobs();
        // Re-arm for the following day after this fire.
        queueMicrotask(armAndStore);
      }, delay);
    };

    let timer: number | null = null;
    const armAndStore = () => {
      if (timer != null) window.clearTimeout(timer);
      timer = arm();
    };

    armAndStore();

    const onVisible = () => {
      if (document.visibilityState === 'visible') armAndStore();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      if (timer != null) window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [tasks, childrenList, runDueDailyOutfitJobs]);


  const handleDispatchSilentReconcile = async (
    revocations: Array<{ taskId: string; deductPoints: number; reason: string }>,
    ledgerOverride?: PointLedger
  ) => {
    setIsSyncing(true);
    try {
      const topic = `households/${HOUSEHOLD_ID}/hubs/${hubId}/points/reconcile`;
      const source = ledgerOverride ?? ledger;
      const payload = JSON.stringify(
        ParentalAuditService.buildReconcilePayload(revocations, source, getOrCreateDeviceClientId())
      );
      await mqttClient.publish(topic, payload);
      // Also push full desired state so every child's current_points stays authoritative.
      scheduleAutoPushDesiredState();
    } catch (e) {
      console.warn('[Reconcile Error]', e);
    } finally {
      setTimeout(() => setIsSyncing(false), 600);
    }
  };

  // Factory Reset Hub Handler

  const waitForPairingAck = (requestId: string, timeoutMs = 15000) =>
    new Promise<{
      ok: boolean;
      reason?: string;
      pair_epoch?: string;
      attestation?: string;
      seat_rev?: number;
    }>((resolve, reject) => {
      const waiters = pendingPairingByRequestIdRef.current;
      // Same request_id retried (e.g. OTA start then failure follow-up) — replace only that slot.
      const prior = waiters.get(requestId);
      if (prior) {
        clearTimeout(prior.timer);
        prior.reject(new Error(t('app.pairingSuperseded')));
        waiters.delete(requestId);
      }
      const timer = setTimeout(() => {
        const cur = waiters.get(requestId);
        if (cur && cur.timer === timer) {
          waiters.delete(requestId);
          reject(new Error(t('app.pairingTimeout')));
        }
      }, timeoutMs);
      waiters.set(requestId, { resolve, reject, timer });
    });

  const claimHubExclusive = async (
    targetHubId: string,
    nonce?: string,
    ackTimeoutMs = 15000,
    v2Opts?: { pairEpoch?: string; pairSecret?: string; recoveryCode?: string }
  ) => {
    if (!mqttClient.isConnected()) {
      throw new Error(t('app.brokerNotPaired'));
    }
    const clientId = getOrCreateDeviceClientId();
    const claimNonce = (nonce ?? readPendingClaimNonce()).trim();
    const pairEpoch = (v2Opts?.pairEpoch || '').trim();
    const pairSecret = (v2Opts?.pairSecret || '').trim();
    const recoveryCode = (v2Opts?.recoveryCode || pendingRecoveryCodeRef.current || '').trim();
    const payload = buildHubClaimPayload({
      hubId: targetHubId,
      householdId: HOUSEHOLD_ID,
      clientId,
      nonce: claimNonce || undefined,
      pairEpoch: pairEpoch || undefined,
      pairSecret: pairSecret || undefined,
    });
    const requestId = String(payload.request_id);
    const inFlightTarget = targetHubId;
    inFlightClaimTargetHubIdRef.current = inFlightTarget;
    try {
      // Post-scan auto-claim uses a shorter ACK window so soft timeouts can retry
      // quickly while the hub finishes MQTTS (glass may still say "connecting…").
      const ackPromise = waitForPairingAck(requestId, ackTimeoutMs);
      const jsonPayload = JSON.stringify(payload);
      // Dual-publish to /cmd (preferred) and /admin (legacy fallback for older hub builds).
      const cmdTopic = buildHubCmdTopic(HOUSEHOLD_ID, targetHubId);
      const adminTopic = buildHubAdminTopic(HOUSEHOLD_ID, targetHubId);
      await Promise.allSettled([
        mqttClient.publish(cmdTopic, jsonPayload),
        mqttClient.publish(adminTopic, jsonPayload),
      ]);
      const ack = await ackPromise;
      if (!ack.ok) {
        throw new Error(pairingReasonMessage(ack.reason, t));
      }

      const effectivePairEpoch = (ack.pair_epoch || pairEpoch).trim();
      let derivedCmdKey: string | undefined = undefined;
      if (effectivePairEpoch && pairSecret) {
        derivedCmdKey = deriveHubCmdKey(pairSecret, targetHubId, effectivePairEpoch);
        if (ack.attestation) {
          const expectedAttest = computeHubAttestation(
            derivedCmdKey,
            targetHubId,
            effectivePairEpoch,
            clientId,
            requestId
          );
          if (ack.attestation.toLowerCase() !== expectedAttest.toLowerCase()) {
            throw new Error(pairingReasonMessage('bad_attestation', t));
          }
        }
      }
      if (effectivePairEpoch) {
        setLocalPairEpoch(effectivePairEpoch);
      }

      setOnboardingPairMode('primary');
      setOnboardingHouseholdGen(0);
      setRevokedNotice(false);
      setHubId(targetHubId);
      setPairedHubId(targetHubId);
      setIsHubPaired(true);
      // Claim ACK proves this hub is on the broker — don't wait for the next 60s heartbeat.
      markHubPresent();
      await bootstrapDoPrimarySession(targetHubId, {
        reclaim: true,
        resetEntities:
          ack.reason === 'claimed' || (Boolean(pairSecret) && !recoveryCode),
        verifiedClaim: true,
        pairEpoch: effectivePairEpoch || undefined,
        hubCmdKey: derivedCmdKey,
        recoveryCode: recoveryCode || undefined,
      });
      clearPendingClaimNonce();
      clearPairingHandoff();
      clearLaunchSetupDeepLink();
      restoreDefaultManifestLink();
      setPendingClaimNonce('');
      setPendingPairEpoch('');
      setPendingPairSecret('');
      setPendingRecoveryCode('');
      // Safe to drop Pair params from the address bar now that ownership is durable.
      try {
        if (window.history.replaceState) {
          const url = new URL(window.location.href);
          url.searchParams.delete('hub_id');
          url.searchParams.delete('hubId');
          url.searchParams.delete('nonce');
          url.searchParams.delete('token');
          url.searchParams.delete('setup');
          url.searchParams.delete('mode');
          url.searchParams.delete('hh_gen');
          url.searchParams.delete('v');
          window.history.replaceState({}, '', url.pathname + url.search);
        }
      } catch {
        /* ignore */
      }
      pushToast(t('app.phonePaired'), 'success');
      // Catch up any durable outbox now that we are the exclusive owner.
      void syncOrchestrator.drainOutbox().then((n) => {
        if (n > 0) console.info(`[Pair] Drained ${n} outbox message(s) after claim`);
      });
      // Immediately push a handshake with the phone's wall clock + timezone so the hub clock matches.
      void probeHubPresenceRef.current?.();
      // Day-1 empty household: skip forced sync (Add Child pushes the first snapshot).
      if (childrenListRef.current.length === 0) {
        console.info('[Pair] Claimed with no children yet — deferring household sync');
        return;
      }
      // Do not rely solely on hub QoS0 SYNC_REQUEST — force household+bands after claim/reclaim
      // so Loading leaves "getting quests..." even if the poll is dropped.
      // mqtt.js often blips right after claim; SyncOrchestrator waits briefly for reconnect.
      // Always call sync so desired state is enqueued even if the socket is mid-reconnect.
      try {
        await syncTasksToHubRef.current({
          silent: true,
          expectAck: true,
          throwOnError: true,
        });
      } catch (err) {
        const raw = err instanceof Error ? err.message : '';
        // Queued in outbox already — do not contradict the green "paired" toast with "hub offline".
        if (
          raw.startsWith('Hub is offline') ||
          raw.startsWith('Cloud broker disconnected')
        ) {
          console.warn('[Pair] Post-claim sync queued for reconnect', err);
          void syncOrchestrator.drainOutbox();
          return;
        }
        console.warn('[Pair] Post-claim household sync failed', err);
        pushToast(
          syncErrorMessage(err, t('app.pairedSyncFailed'), t),
          'error'
        );
      }
    } finally {
      if (inFlightClaimTargetHubIdRef.current === inFlightTarget) {
        inFlightClaimTargetHubIdRef.current = null;
      }
    }
  };

  // Deep-link auto-claim once the phone broker is up and a Pair QR nonce is pending.
  // Do NOT wait forever for telemetry before the first HUB_CLAIM — glass can show
  // Pair QR while MQTTS is still connecting, and a heartbeat-only gate left parents
  // stuck on "waiting for hub online". Instead: attempt claim with a short ACK
  // window, soft-retry until PAIR_WAIT, hard-fail on already_paired / bad nonce.
  // Still runs when local pairedHubId is set (reinstall reclaim).
  //
  // Status flips (idle↔pairing) must NOT restart this effect mid-claim — use
  // autoClaimEpoch (Retry) + refs for terminal success/error instead.
  useEffect(() => {
    if (onboardingPairMode === 'coparent') return;
    const hasV2 = Boolean(pendingPairEpoch && pendingPairSecret);
    if (!isMqttConnected || (!pendingClaimNonce && !hasV2)) return;
    if (autoClaimStatusRef.current === 'success' || autoClaimStatusRef.current === 'error') {
      return;
    }
    const targetHubId = hubId;
    if (!targetHubId) return;

    // Guard: If this hub (+ epoch in v2) is already paired to this device, do not re-claim.
    const currentPaired = (getPairedHubId() || '').trim();
    const localEp = getLocalPairEpoch() || doSessionRef.current?.pairEpoch || '';
    const sameEpoch = !pendingPairEpoch || !localEp || localEp === pendingPairEpoch;
    if (
      isHubPaired &&
      currentPaired &&
      currentPaired.toLowerCase() === targetHubId.toLowerCase() &&
      sameEpoch
    ) {
      clearPendingClaimNonce();
      clearPairingHandoff();
      clearLaunchSetupDeepLink();
      setPendingClaimNonce('');
      setPendingPairEpoch('');
      setPendingPairSecret('');
      if (childrenListRef.current.length > 0) {
        setIsOnboardingModalOpen(false);
      }
      return;
    }

    let cancelled = false;
    const startedAt = Date.now();
    setIsOnboardingModalOpen(true);
    pushAppLog(
      `Pair: cloud up — claiming hub ${targetHubId} (retry until online or timeout)`,
      'info',
      'pwa'
    );

    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    void (async () => {
      while (!cancelled && Date.now() - startedAt < PAIR_WAIT_HUB_ONLINE_MS) {
        if (autoClaimInFlightRef.current) {
          await sleep(400);
          continue;
        }
        if (!mqttClient.isConnected()) {
          await sleep(1000);
          continue;
        }

        autoClaimInFlightRef.current = true;
        setAutoClaimStatus('pairing');
        setAutoClaimError(null);
        pushAppLog(`Pair: sending HUB_CLAIM → ${targetHubId}`, 'info', 'pwa');

        try {
          // 15s ACK: long enough for a live hub to process claim and MQTTS scene switch,
          // short enough to retry while glass flips from "connecting…" → "Hub online".
          await claimHubExclusive(targetHubId, pendingClaimNonce, 15_000, hasV2
            ? {
                pairEpoch: pendingPairEpoch,
                pairSecret: pendingPairSecret,
                recoveryCode: pendingRecoveryCodeRef.current || undefined,
              }
            : undefined);
          if (!cancelled) {
            setAutoClaimStatus('success');
            // If children already exist in the household, auto-dismiss the modal
            if (childrenListRef.current.length > 0) {
              setIsOnboardingModalOpen(false);
            }
          }
          return;
        } catch (err) {
          if (cancelled) return;
          if (!isRetryableAutoClaimError(err, t)) {
            setAutoClaimStatus('error');
            setAutoClaimError(syncErrorMessage(err, t('app.pairing.failed'), t));
            return;
          }
          // Soft miss — hub likely still connecting. Keep UI on "looking for hub"
          // when we have not seen telemetry yet (status idle + !hubOnline).
          setAutoClaimStatus('idle');
          autoClaimInFlightRef.current = false;
          const remaining = PAIR_WAIT_HUB_ONLINE_MS - (Date.now() - startedAt);
          if (remaining <= 0) break;
          await sleep(Math.min(2500, remaining));
        } finally {
          autoClaimInFlightRef.current = false;
        }
      }

      if (cancelled) return;
      pushAppLog(
        `Pair: hub ${targetHubId} still unreachable after ${Math.round(PAIR_WAIT_HUB_ONLINE_MS / 1000)}s`,
        'warn',
        'pwa'
      );
      setAutoClaimStatus('error');
      setAutoClaimError(t('pairing.hubStillOffline'));
      setIsOnboardingModalOpen(true);
    })();

    return () => {
      cancelled = true;
    };
    // claimHubExclusive closes over mqtt + toast; keyed on connection/nonce/epoch/hub.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMqttConnected, pendingClaimNonce, pendingPairEpoch, pendingPairSecret, hubId, autoClaimEpoch, onboardingPairMode, t]);

  // If the hub is confirmed paired and children already exist, never leave the onboarding modal stuck open
  useEffect(() => {
    if (isHubPaired && childrenList.length > 0 && autoClaimStatus === 'success' && isOnboardingModalOpen) {
      setIsOnboardingModalOpen(false);
    }
  }, [isHubPaired, childrenList.length, autoClaimStatus, isOnboardingModalOpen]);

  const executeUnpair = async ({ transferPrimary }: { transferPrimary: boolean }) => {
    setUnpairConfirmModal((prev) => ({ ...prev, busy: true, error: null }));
    try {
      const targetHubId = (hubIdRef.current || hubId || getPairedHubId() || '').trim();
      const curDo = doSessionRef.current;
      const localEp = (getLocalPairEpoch() || curDo?.pairEpoch || '').trim();
      const hubCmdKey = (curDo?.hubCmdKey || '').trim();
      const clientId = getOrCreateDeviceClientId();
      const isPrimary = !curDo || curDo.seat === 0;

      // 1. Update Durable Object authority first so no ghost edits happen while unpairing.
      if (isPrimary && !transferPrimary) {
        await doAdapter.unpairAll().catch(() => {});
      } else {
        await doAdapter
          .leaveOrRemoveSeat({ targetSeat: curDo?.seat ?? 0, transferPrimary })
          .catch(() => {});
      }

      // 2. If broker is online, issue direct release + retained signed revocation tombstone.
      if (mqttClient.isConnected() && targetHubId) {
        const cmdTopic = buildHubCmdTopic(HOUSEHOLD_ID, targetHubId);
        const adminTopic = buildHubAdminTopic(HOUSEHOLD_ID, targetHubId);
        const directPayload = buildV2DirectReleasePayload({
          hubId: targetHubId,
          householdId: HOUSEHOLD_ID,
          clientId,
          pairEpoch: localEp || undefined,
          hubCmdKey: hubCmdKey || undefined,
          targetSeat: isPrimary ? (transferPrimary ? 0 : undefined) : (curDo?.seat ?? 1),
          transferPrimary,
        });
        const reqId = String(directPayload.request_id);
        const ackPromise = waitForPairingAck(
          reqId,
          hubPresenceRef.current === 'online' ? 3500 : 1200
        ).catch(() => null);
        const json = JSON.stringify(directPayload);
        await Promise.allSettled([
          mqttClient.publish(cmdTopic, json),
          mqttClient.publish(adminTopic, json),
        ]);
        const ack = await ackPromise;
        // Fallback only for pre-v2 firmware that explicitly rejects direct release with awaiting_code:
        if (ack && !ack.ok && ack.reason === 'awaiting_code') {
          unpairTransferPrimaryRef.current = transferPrimary;
          setUnpairConfirmModal({
            open: false,
            busy: false,
            error: null,
            defaultTransferPrimary: false,
          });
          setUnpairCodeModal({ open: true, busy: false, error: null });
          return;
        }
        if (isPrimary && !transferPrimary && localEp && hubCmdKey) {
          const tombstone = buildV2RevocationTombstone({
            hubId: targetHubId,
            revokedPairEpoch: localEp,
            hubCmdKey,
          });
          await mqttClient
            .publish(
              buildHubRevocationTopic(HOUSEHOLD_ID, targetHubId),
              JSON.stringify(tombstone),
              1,
              true
            )
            .catch(() => {});
        }
      }

      await broadcastCompanionWipe();
      setUnpairConfirmModal({
        open: false,
        busy: false,
        error: null,
        defaultTransferPrimary: false,
      });
      pushToast(t('app.hubUnpaired'), 'success');
      await performCleanRoomWipeAndReload({ redirectTo: '/home' });
    } catch (e) {
      console.warn('[Unpair v2 Error]', e);
      const detail = syncErrorMessage(e, String(e), t);
      setUnpairConfirmModal((prev) => ({ ...prev, busy: false, error: detail }));
    }
  };

  const handleUnpairHub = () => {
    setUnpairConfirmModal({
      open: true,
      busy: false,
      error: null,
      defaultTransferPrimary: false,
    });
  };

  const submitUnpairCode = async (confirmCode: string) => {
    if (!mqttClient.isConnected()) {
      setUnpairCodeModal({ open: false, busy: false, error: null });
      pushToast(t('app.brokerNotUnpaired'), 'error');
      return;
    }
    setUnpairCodeModal((prev) => ({ ...prev, busy: true, error: null }));
    try {
      const clientId = getOrCreateDeviceClientId();
      const cmdTopic = buildHubCmdTopic(HOUSEHOLD_ID, hubId);
      const adminTopic = buildHubAdminTopic(HOUSEHOLD_ID, hubId);
      const confirm = buildHubReleasePayload({
        hubId,
        householdId: HOUSEHOLD_ID,
        clientId,
        confirmCode,
        transferPrimary: unpairTransferPrimaryRef.current,
      });
      const confirmId = String(confirm.request_id);
      const confirmAckPromise = waitForPairingAck(confirmId, 20000);
      const confirmJson = JSON.stringify(confirm);
      await Promise.allSettled([
        mqttClient.publish(cmdTopic, confirmJson),
        mqttClient.publish(adminTopic, confirmJson),
      ]);
      const confirmAck = await confirmAckPromise;
      if (!confirmAck.ok) {
        setUnpairCodeModal((prev) => ({
          ...prev,
          busy: false,
          error: pairingReasonMessage(confirmAck.reason, t),
        }));
        return;
      }
      const isTransfer = unpairTransferPrimaryRef.current;
      unpairTransferPrimaryRef.current = false;
      await doAdapter
        .leaveOrRemoveSeat({ targetSeat: 0, transferPrimary: isTransfer })
        .catch(() => {});
      doAdapter.disconnect();
      clearDoSession();
      doSessionActiveRef.current = false;
      setDoSession(null);
      setDoPresence(null);
      setUnpairCodeModal({ open: false, busy: false, error: null });
      setPairedHubId(null);
      setIsHubPaired(false);
      pushToast(t('app.hubUnpaired'), 'success');
      if (!isTransfer) {
        await broadcastCompanionWipe();
      }
      await scheduleLocalPwaWipeForNextBoot();
      reloadForPendingLocalPwaWipe();
    } catch (e) {
      console.warn('[Unpair Confirm Error]', e);
      const detail = syncErrorMessage(e, String(e), t);
      setUnpairCodeModal((prev) => ({ ...prev, busy: false, error: detail }));
    }
  };

  const cancelUnpairChallenge = async () => {
    unpairTransferPrimaryRef.current = false;
    setUnpairCodeModal({ open: false, busy: false, error: null });
    if (!mqttClient.isConnected()) {
      pushToast(t('app.unpairCancelledOffline'), 'info');
      return;
    }
    try {
      const clientId = getOrCreateDeviceClientId();
      const cmdTopic = buildHubCmdTopic(HOUSEHOLD_ID, hubId);
      const adminTopic = buildHubAdminTopic(HOUSEHOLD_ID, hubId);
      const cancelPayload = buildHubReleasePayload({
        hubId,
        householdId: HOUSEHOLD_ID,
        clientId,
        cancel: true,
      });
      const cancelId = String(cancelPayload.request_id);
      const cancelAckPromise = waitForPairingAck(cancelId, 10000);
      const cancelJson = JSON.stringify(cancelPayload);
      await Promise.allSettled([
        mqttClient.publish(cmdTopic, cancelJson),
        mqttClient.publish(adminTopic, cancelJson),
      ]);
      await cancelAckPromise;
      pushToast(t('app.unpairCancelled'), 'info');
    } catch (e) {
      console.warn('[Unpair Cancel]', e);
      pushToast(t('app.unpairCancelledExpire'), 'info');
    }
  };

  const handleClearPhoneData = () => {
    confirmDangerousAction(t('app.confirmClearPhoneData'), async () => {
      const kidNames = childrenListRef.current.map((c) => c.localNickname);
      const questCount = tasksRef.current.length;
      const bandCount = bandManager.getAllBands().length;
      const wasPaired = Boolean(getPairedHubId() || isHubPaired);
      let hubStatus: ClearHouseholdReport['hub'] = {
        status: wasPaired ? 'skipped_offline' : 'skipped_unpaired',
      };

      pushToast(t('app.clearingPhoneAndHub'), 'info');

      // Force-sync empty household + empty bands only when this phone is Seat 0 Primary
      // (a Co-Parent clearing local phone cache must never wipe Primary's physical hub).
      const isPrimaryDevice = !doSessionRef.current || doSessionRef.current.seat === 0;
      if (wasPaired && isPrimaryDevice && mqttClient.isConnected()) {
        try {
          bandManager.hydrate([]);
          setBands([]);
          const synced = await handleSyncTasksToHub({
            silent: true,
            childrenOverride: [],
            tasksOverride: [],
            executionsOverride: [],
            allowEmptyHousehold: true,
            expectAck: true,
            throwOnError: true,
          });
          hubStatus = {
            status: 'cleared',
            configVersion: synced?.configVersion,
          };
        } catch (e) {
          console.warn('[Clear Phone Data] Hub empty force-sync failed', e);
          hubStatus = {
            status: 'failed',
            detail: syncErrorMessage(e, String(e), t),
          };
        }
      } else if (wasPaired) {
        hubStatus = { status: isPrimaryDevice ? 'skipped_offline' : 'skipped_unpaired' };
      }

      const report = buildClearHouseholdReport({
        kidNames,
        questCount,
        bandCount,
        wasPaired,
        hub: hubStatus,
      });

      // Tombstone peer Browser ↔ Home Screen while MQTT may still be up.
      try {
        await broadcastCompanionWipe();
      } catch (e) {
        console.warn('[Clear Phone Data] Companion wipe failed', e);
      }

      // Empty in-memory UI before the status sheet (IDB wipe waits for Continue).
      if (doSessionActiveRef.current && doConnectedRef.current && doSessionRef.current?.seat === 0) {
        try {
          let acq = await doAdapter.acquireLock('clear_phone_data');
          if (!acq.ok) {
            acq = await doAdapter.takeoverLock('clear_phone_data');
          }
          if (acq.ok) {
            await doAdapter.commitOp(
              {
                type: 'REPLACE_SNAPSHOT',
                snapshot: buildHouseholdSnapshot({
                  children: [],
                  tasks: [],
                  bands: [],
                  executions: [],
                  ledgers: [],
                  milestonesByChildId: {},
                  weekendBoss: null,
                  coachProfiles: [],
                  coachPacks: [],
                  midnightAutoApprove: true,
                }),
              },
              doAdapter.getStateRev(),
              doAdapter.getLockEpoch()
            );
            await doAdapter.releaseLock();
          }
        } catch (err) {
          console.warn('[Clear Phone Data] DO empty wipe failed', err);
        }
      }
      lastSyncedDoEntitiesRef.current = new Map();
      doAdapter.disconnect();
      clearDoSession();
      doSessionActiveRef.current = false;
      setDoSession(null);
      setDoPresence(null);
      setChildrenList([]);
      childrenListRef.current = [];
      setTasks([]);
      setExecutions([]);
      setSelectedChild(null);
      setPairedHubId(null);
      setIsHubPaired(false);
      setClearHouseholdReport(report);
    });
  };

  const finishClearPhoneData = async () => {
    await performCleanRoomWipeAndReload({ redirectTo: '/home' });
  };

  const handleFactoryResetHub = () => {
    if (doSessionRef.current && doSessionRef.current.seat !== 0) {
      pushToast(pairingReasonMessage('not_owner', t), 'error');
      return;
    }
    confirmDangerousAction(t('app.confirmFactoryReset'), async () => {
      if (!mqttClient.isConnected()) {
        pushToast(t('app.brokerNotReset'), 'error');
        return;
      }
      try {
        const targetHubId = (hubIdRef.current || hubId || getPairedHubId() || '').trim();
        const curDo = doSessionRef.current;
        const localEp = (getLocalPairEpoch() || curDo?.pairEpoch || '').trim();
        const hubCmdKey = (curDo?.hubCmdKey || '').trim();
        const clientId = getOrCreateDeviceClientId();
        const requestId = `freset_${Date.now().toString(36)}`;
        const cmdTopic = buildHubCmdTopic(HOUSEHOLD_ID, targetHubId);
        const adminTopic = buildHubAdminTopic(HOUSEHOLD_ID, targetHubId);
        const v2Sig = signV2CommandFields({
          hubId: targetHubId,
          pairEpoch: localEp || undefined,
          hubCmdKey: hubCmdKey || undefined,
          action: 'factory_reset',
          requestId,
          clientId,
        });
        const payload = JSON.stringify({
          schema: 'hfmp/1',
          mode: 'pair',
          kind: 'factory_reset',
          action: 'factory_reset',
          request_id: requestId,
          hub_id: targetHubId,
          household_id: HOUSEHOLD_ID,
          timestamp: Math.floor(Date.now() / 1000),
          initiated_by: 'pwa_parent',
          client_id: clientId,
          ...v2Sig,
        });
        await Promise.allSettled([
          mqttClient.publish(cmdTopic, payload),
          mqttClient.publish(adminTopic, payload),
        ]);
        await doAdapter.unpairAll().catch(() => {});
        if (localEp && hubCmdKey && targetHubId) {
          const tombstone = buildV2RevocationTombstone({
            hubId: targetHubId,
            revokedPairEpoch: localEp,
            hubCmdKey,
          });
          await mqttClient
            .publish(
              buildHubRevocationTopic(HOUSEHOLD_ID, targetHubId),
              JSON.stringify(tombstone),
              1,
              true
            )
            .catch(() => {});
        }
        await new Promise((r) => setTimeout(r, 600));
        pushToast(t('app.factoryResetSent'), 'success');
        await broadcastCompanionWipe();
        await performCleanRoomWipeAndReload({ redirectTo: '/home' });
      } catch (e) {
        console.warn('[Factory Reset Error]', e);
        const detail = syncErrorMessage(e, String(e), t);
        pushToast(t('app.factoryResetFailed', { detail }), 'error');
      }
    });
  };

  const handleShowPairQrOnHub = () => {
    confirmDangerousAction(t('app.gateShowPairQr'), async () => {
      if (!mqttClient.isConnected()) {
        pushToast(t('app.brokerNoQr'), 'error');
        return;
      }
      try {
        const cmdTopic = buildHubCmdTopic(HOUSEHOLD_ID, hubId);
        const adminTopic = buildHubAdminTopic(HOUSEHOLD_ID, hubId);
        const payload = JSON.stringify({
          schema: 'hfmp/1',
          mode: 'pair',
          kind: 'show_qr',
          action: 'SHOW_PAIR_QR',
          hub_id: hubId,
          household_id: HOUSEHOLD_ID,
          client_id: getOrCreateDeviceClientId(),
          timestamp: Math.floor(Date.now() / 1000),
        });
        await Promise.allSettled([
          mqttClient.publish(cmdTopic, payload),
          mqttClient.publish(adminTopic, payload),
        ]);
        pushToast(t('app.lookAtHubQr'), 'success');
      } catch (e) {
        console.warn('[Show Pair QR Error]', e);
        const detail = syncErrorMessage(e, String(e), t);
        pushToast(t('app.showQrFailed', { detail }), 'error');
      }
    });
  };

  const handleInviteCoParent = useCallback(async () => {
    const targetHubId = (hubIdRef.current || hubId || getPairedHubId() || '').trim();
    if (!targetHubId) {
      pushToast(t('app.noHubIdError'), 'error');
      return;
    }
    setCoParentInviteModal((prev) => ({
      ...prev,
      open: true,
      busy: true,
      error: null,
    }));
    try {
      if (!doAdapter.getSession()) {
        await bootstrapDoPrimarySession(targetHubId, {
          reclaim: true,
          resetEntities: false,
          verifiedClaim: false,
        });
      }
      const inv = await doAdapter.createInvite(600_000);
      if (!inv.ok || !inv.inviteNonce) {
        setCoParentInviteModal((prev) => ({
          ...prev,
          busy: false,
          error: pairingReasonMessage(inv.reason, t),
        }));
        return;
      }
      setCoParentInviteModal({
        open: true,
        busy: false,
        error: null,
        inviteNonce: inv.inviteNonce,
        expiresAt: inv.expiresAt ?? Date.now() + 600_000,
        householdGen: inv.householdGen ?? doSessionRef.current?.householdGen ?? 1,
      });
      if (mqttClient.isConnected()) {
        const arm = buildArmCoparentInviteEnvelope({
          requestId: `armcp_${Date.now().toString(36)}`,
          householdId: HOUSEHOLD_ID,
          hubId: targetHubId,
          clientId: getOrCreateDeviceClientId(),
          inviteNonce: inv.inviteNonce,
          ttlSec: 600,
        });
        void mqttClient
          .publish(buildHubCmdTopic(HOUSEHOLD_ID, targetHubId), JSON.stringify(arm), 1, false)
          .catch(() => {});
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCoParentInviteModal((prev) => ({ ...prev, busy: false, error: msg }));
    }
  }, [bootstrapDoPrimarySession, doAdapter, hubId, mqttClient, pushToast, t]);

  const handleShowCoParentQrOnHub = useCallback(async () => {
    const targetHubId = (hubIdRef.current || hubId || getPairedHubId() || '').trim();
    if (!targetHubId || !mqttClient.isConnected()) {
      pushToast(t('app.brokerNoQr'), 'error');
      return;
    }
    const cmdTopic = buildHubCmdTopic(HOUSEHOLD_ID, targetHubId);
    const adminTopic = buildHubAdminTopic(HOUSEHOLD_ID, targetHubId);
    const payload = JSON.stringify({
      schema: 'hfmp/1',
      mode: 'pair',
      kind: 'show_qr',
      action: 'SHOW_PAIR_QR',
      qr_mode: 'coparent',
      invite_nonce: coParentInviteModal.inviteNonce,
      household_gen: coParentInviteModal.householdGen,
      hub_id: targetHubId,
      household_id: HOUSEHOLD_ID,
      client_id: getOrCreateDeviceClientId(),
      timestamp: Math.floor(Date.now() / 1000),
    });
    await Promise.allSettled([
      mqttClient.publish(cmdTopic, payload),
      mqttClient.publish(adminTopic, payload),
    ]);
  }, [coParentInviteModal.householdGen, coParentInviteModal.inviteNonce, hubId, mqttClient, pushToast, t]);

  const handleJoinCoParent = useCallback(
    async (targetHubIdRaw: string, inviteNonce: string, hhGen?: number) => {
      const targetHubId = targetHubIdRaw.trim().toUpperCase();
      const clientId = getOrCreateDeviceClientId();
      const res = await doAdapter.joinCoParent({
        hubId: targetHubId,
        householdId: HOUSEHOLD_ID,
        inviteNonce: inviteNonce.trim(),
        parentId: clientId,
        displayName: getPhoneName(),
        householdGen: hhGen ?? onboardingHouseholdGen,
      });
      if (!res.ok || !res.authToken) {
        throw new Error(pairingReasonMessage(res.reason, t));
      }

      const creds: DoCredentials = {
        hubId: targetHubId,
        householdId: HOUSEHOLD_ID,
        parentId: res.parentId || clientId,
        seat: 1,
        authToken: res.authToken,
        householdGen: res.householdGen ?? hhGen ?? 1,
        displayName: res.displayName || getPhoneName(),
        ...(res.pairEpoch || pendingPairEpoch
          ? { pairEpoch: res.pairEpoch || pendingPairEpoch }
          : {}),
        ...(res.hubCmdKey ? { hubCmdKey: res.hubCmdKey } : {}),
      };
      if (creds.pairEpoch) {
        setLocalPairEpoch(creds.pairEpoch);
      }
      writeDoSession(creds);
      doSessionRef.current = creds;
      doSessionActiveRef.current = true;
      setDoSession(creds);
      setOnboardingPairMode('primary');
      setOnboardingHouseholdGen(0);
      setRevokedNotice(false);
      setHubId(targetHubId);
      setPairedHubId(targetHubId);
      setIsHubPaired(true);
      clearPendingClaimNonce();
      clearPairingHandoff();
      clearLaunchSetupDeepLink();
      restoreDefaultManifestLink();
      setPendingClaimNonce('');
      setPendingPairEpoch('');
      setPendingPairSecret('');

      try {
        if (window.history.replaceState) {
          const url = new URL(window.location.href);
          url.searchParams.delete('hub_id');
          url.searchParams.delete('hubId');
          url.searchParams.delete('nonce');
          url.searchParams.delete('token');
          url.searchParams.delete('setup');
          url.searchParams.delete('mode');
          url.searchParams.delete('hh_gen');
          url.searchParams.delete('v');
          window.history.replaceState({}, '', url.pathname + url.search);
        }
      } catch {
        /* ignore */
      }

      if (res.snapshot) {
        const map = rowsToEntityMap(res.snapshot.entities);
        lastSyncedDoEntitiesRef.current = map;
        if (res.snapshot.entities.length > 0) {
          await applyHydratedDoState(entityMapToHouseholdState(map));
        }
      }
      await doAdapter.connect(creds);

      // Best-effort Hub claim (succeeds if Hub online & QR/invite armed; otherwise Primary relays SYNC_SEATS)
      if (mqttClient.isConnected()) {
        try {
          const claimPayload = buildHubClaimPayload({
            hubId: targetHubId,
            householdId: HOUSEHOLD_ID,
            clientId: creds.parentId,
            nonce: inviteNonce.trim(),
            pairEpoch: creds.pairEpoch,
            joinMode: 'coparent',
          });
          const reqId = String(claimPayload.request_id);
          const ackP = waitForPairingAck(reqId, 5000);
          const json = JSON.stringify(claimPayload);
          await Promise.allSettled([
            mqttClient.publish(buildHubCmdTopic(HOUSEHOLD_ID, targetHubId), json),
            mqttClient.publish(buildHubAdminTopic(HOUSEHOLD_ID, targetHubId), json),
          ]);
          const ack = await ackP;
          if (ack.ok) {
            markHubPresent();
            void doAdapter.markSeat1HubSynced(ack.seat_rev);
          }
        } catch {
          /* hub offline or deferred — Primary will send SYNC_SEATS */
        }
      }

      pushToast(t('app.phonePaired'), 'success');
    },
    [
      applyHydratedDoState,
      doAdapter,
      markHubPresent,
      mqttClient,
      onboardingHouseholdGen,
      pendingPairEpoch,
      pushToast,
      setHubId,
      t,
    ]
  );

  const handleRemoveCoParent = useCallback(() => {
    confirmDangerousAction(t('family.confirmRemove'), async () => {
      const targetHubId = (hubIdRef.current || hubId || getPairedHubId() || '').trim();
      const curDo = doSessionRef.current;
      const res = await doAdapter.leaveOrRemoveSeat({ targetSeat: 1 });
      if (!res.ok) {
        pushToast(pairingReasonMessage(res.reason, t), 'error');
        return;
      }
      if (targetHubId && mqttClient.isConnected()) {
        const rel = buildV2DirectReleasePayload({
          hubId: targetHubId,
          householdId: HOUSEHOLD_ID,
          clientId: getOrCreateDeviceClientId(),
          pairEpoch: getLocalPairEpoch() || curDo?.pairEpoch || undefined,
          hubCmdKey: curDo?.hubCmdKey || undefined,
          targetSeat: 1,
        });
        const json = JSON.stringify(rel);
        await Promise.allSettled([
          mqttClient.publish(buildHubCmdTopic(HOUSEHOLD_ID, targetHubId), json),
          mqttClient.publish(buildHubAdminTopic(HOUSEHOLD_ID, targetHubId), json),
        ]);
      }
      pushToast(t('family.removedToast'), 'success');
    });
  }, [doAdapter, hubId, mqttClient, pushToast, t]);

  const handleLeaveHousehold = useCallback(() => {
    confirmDangerousAction(t('family.confirmLeave'), async () => {
      const targetHubId = (hubIdRef.current || hubId || getPairedHubId() || '').trim();
      const curDo = doSessionRef.current;
      const seatToLeave = curDo?.seat ?? 1;
      await doAdapter.leaveOrRemoveSeat({ targetSeat: seatToLeave }).catch(() => {});
      if (targetHubId && mqttClient.isConnected()) {
        const rel = buildV2DirectReleasePayload({
          hubId: targetHubId,
          householdId: HOUSEHOLD_ID,
          clientId: getOrCreateDeviceClientId(),
          pairEpoch: getLocalPairEpoch() || curDo?.pairEpoch || undefined,
          hubCmdKey: curDo?.hubCmdKey || undefined,
          targetSeat: seatToLeave,
        });
        const json = JSON.stringify(rel);
        await Promise.allSettled([
          mqttClient.publish(buildHubCmdTopic(HOUSEHOLD_ID, targetHubId), json),
          mqttClient.publish(buildHubAdminTopic(HOUSEHOLD_ID, targetHubId), json),
        ]);
      }
      await performCleanRoomWipeAndReload({ redirectTo: '/home' });
    });
  }, [doAdapter, hubId, mqttClient, performCleanRoomWipeAndReload]);

  const handleTransferPrimary = useCallback(() => {
    confirmDangerousAction(t('family.confirmTransfer'), async () => {
      unpairTransferPrimaryRef.current = true;
      await executeUnpair({ transferPrimary: true });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  const handleOpenRecoveryCode = useCallback(() => {
    setRecoveryCodeModal({ open: true, mode: 'view', code: '', busy: false, error: null });
  }, []);

  const handleGenerateRecoveryCode = useCallback(async () => {
    setRecoveryCodeModal((prev) => ({ ...prev, busy: true, error: null }));
    const res = await doAdapter.generateRecoveryCode();
    if (!res.ok || !res.recoveryCode) {
      setRecoveryCodeModal((prev) => ({
        ...prev,
        busy: false,
        error: pairingReasonMessage(res.reason, t),
      }));
      return;
    }
    setRecoveryCodeModal((prev) => ({
      ...prev,
      busy: false,
      code: res.recoveryCode!,
      error: null,
    }));
  }, [doAdapter, t]);

  const handleCreateSurfaceLink = useCallback(async () => {
    const res = await doAdapter.createSurfaceLink();
    if (!res.ok || !res.code) {
      pushToast(pairingReasonMessage(res.reason, t), 'error');
      return;
    }
    try {
      await navigator.clipboard?.writeText(res.code);
    } catch {
      /* ignore */
    }
    pushToast(t('more.surfaceLinkCodeToast', { code: res.code }), 'success');
  }, [doAdapter, pushToast, t]);

  const handleRedeemSurfaceLink = useCallback(
    async (targetHubIdRaw: string, code: string) => {
      const targetHubId = targetHubIdRaw.trim().toUpperCase();
      const res = await doAdapter.redeemSurfaceLink(targetHubId, code, getPhoneName());
      if (!res.ok || !res.authToken || !res.parentId) {
        throw new Error(pairingReasonMessage(res.reason, t));
      }
      setDeviceClientId(res.parentId);
      const creds: DoCredentials = {
        hubId: targetHubId,
        householdId: res.householdId || HOUSEHOLD_ID,
        parentId: res.parentId,
        seat: res.seat ?? 0,
        authToken: res.authToken,
        householdGen: res.householdGen ?? 1,
        displayName: res.displayName || getPhoneName(),
        ...(res.pairEpoch ? { pairEpoch: res.pairEpoch } : {}),
        ...(res.hubCmdKey ? { hubCmdKey: res.hubCmdKey } : {}),
      };
      if (creds.pairEpoch) {
        setLocalPairEpoch(creds.pairEpoch);
      }
      writeDoSession(creds);
      doSessionRef.current = creds;
      doSessionActiveRef.current = true;
      setDoSession(creds);
      setHubId(targetHubId);
      setPairedHubId(targetHubId);
      setIsHubPaired(true);
      setRevokedNotice(false);
      if (res.snapshot) {
        const map = rowsToEntityMap(res.snapshot.entities);
        lastSyncedDoEntitiesRef.current = map;
        await applyHydratedDoState(entityMapToHouseholdState(map));
      }
      await doAdapter.connect(creds);
      setIsOnboardingModalOpen(false);
      pushToast(t('app.phonePaired'), 'success');
    },
    [applyHydratedDoState, doAdapter, pushToast, setHubId, t]
  );

  /**
   * Check CDN / start hub OTA.
   * Confirm UI is **only** {@link FirmwareUpdatePromptModal} — never `window.confirm`
   * (Home banner, auto-remind, and More all open that sheet; Update Now starts OTA).
   * @param opts.skipConfirm — true when the parent already accepted the modal (start OTA)
   */
  const phoneFullyPairedForOta = isPhoneFullyPairedForOta({
    isHubPaired,
    pairFlowOpen: isOnboardingModalOpen,
    pendingClaimNonce,
    autoClaimStatus,
  });
  otaPairGateRef.current = {
    isHubPaired,
    pairFlowOpen: isOnboardingModalOpen,
    pendingClaimNonce,
    autoClaimStatus,
  };

  /** More → Check/Update: refresh CDN; open ask modal if newer, else toast. Never starts OTA. */
  const handleFirmwareCheckOrOffer = async () => {
    const targetHubId = (hubIdRef.current || hubId || getPairedHubId() || '').trim();
    if (!targetHubId) {
      pushToast(t('app.noHubIdError'), 'error');
      return;
    }
    if (!isPhoneFullyPairedForOta(otaPairGateRef.current)) {
      pushToast(t('app.pairBeforeFirmware'), 'error');
      return;
    }
    if (!mqttClient.isConnected()) {
      pushToast(t('app.brokerNoFirmware'), 'error');
      return;
    }
    if (hubPresence !== 'online') {
      pushToast(t('app.hubOfflineNoFirmware'), 'error');
      return;
    }
    // Progress sheet already owns the glass — don't stack an ask prompt on top.
    if (isOtaUpdatingRef.current || isOtaUpdating) {
      setIsOtaPromptOpen(true);
      return;
    }
    // Ask sheet already open — keep a single confirm UI.
    if (isOtaPromptOpen) return;

    const currentLive = liveHubFirmwareVersionRef.current || liveHubFirmwareVersion;
    if (!currentLive) {
      pushToast(
        t('firmware.verifyingHubVersion') ||
          'Verifying hub firmware version... Please retry in a moment.',
        'info'
      );
      void probeHubPresence();
      return;
    }

    setOtaPromptBusy(true);
    try {
      let offeredVersion = cdnFirmwareVersion;
      let manifest: Awaited<ReturnType<typeof fetchOtaManifest>> = null;
      try {
        manifest = await fetchOtaManifest();
      } catch (e) {
        console.warn('[OTA] CDN manifest check failed', e);
        pushAppLog(
          `OTA check failed: ${e instanceof Error ? e.message : String(e)}`,
          'error',
          'pwa'
        );
      }
      if (manifest) {
        setCdnFirmwareVersion(manifest.version);
        setOtaReleaseNotes(manifest.releaseNotes || '');
        offeredVersion = manifest.version;
      }
      if (!offeredVersion || !shouldOfferFirmwareUpdate(offeredVersion, currentLive)) {
        pushToast(t('app.firmwareLatest'), 'info');
        return;
      }
      otaPromptedRef.current = offeredVersion;
      setIsOtaPromptOpen(true);
    } finally {
      setOtaPromptBusy(false);
    }
  };

  const handleFirmwareUpdateHub = async (opts?: { skipConfirm?: boolean }) => {
    // Start path only — ask UI is FirmwareUpdatePromptModal (Home / auto-remind / More check).
    if (!opts?.skipConfirm) {
      await handleFirmwareCheckOrOffer();
      return;
    }

    // 1. Resolve authoritative target Hub ID
    const targetHubId = (hubIdRef.current || hubId || getPairedHubId() || '').trim();
    if (!targetHubId) {
      pushToast(t('app.noHubIdError'), 'error');
      return;
    }

    // Never start OTA while Pair QR / auto-claim / reclaim is still in flight.
    if (!isPhoneFullyPairedForOta(otaPairGateRef.current)) {
      pushToast(t('app.pairBeforeFirmware'), 'error');
      return;
    }
    if (!mqttClient.isConnected()) {
      pushToast(t('app.brokerNoFirmware'), 'error');
      return;
    }
    // Broker-up alone is not enough — FIRMWARE_UPDATE is lost if the hub is mid-pause
    // or offline. Require a recent heartbeat so Accept actually reaches the glass.
    if (hubPresence !== 'online') {
      pushToast(t('app.hubOfflineNoFirmware'), 'error');
      return;
    }

    // When the user taps "Update Now", switch immediately to the live upgrade screen.
    const currentLive = liveHubFirmwareVersionRef.current || liveHubFirmwareVersion;
    if (!currentLive) {
      pushToast(
        t('firmware.verifyingHubVersion') ||
          'Verifying hub firmware version... Please retry in a moment.',
        'info'
      );
      void probeHubPresence();
      setOtaPromptBusy(false);
      setIsOtaUpdating(false);
      return;
    }
    otaInitialVersionRef.current = currentLive;
    otaTargetVersionRef.current = cdnFirmwareVersion || '';

    // Ref must flip with state — completeOtaSuccess / safety timer / live telemetry
    // all gate on the ref. Missing this left the sheet stuck after a successful reboot.
    isOtaUpdatingRef.current = true;
    otaProgressLiveRef.current = false;
    otaLastLiveProgressAtRef.current = 0;
    otaLastLivePercentRef.current = 0;
    setOtaProgressLive(false);
    setIsOtaUpdating(true);
    setIsOtaPromptOpen(true);
    setOtaProgressPercent(5);
    setOtaProgressStatus(t('firmware.connectingToHub'));
    setOtaProgressStage('sending');
    setOtaPromptBusy(true);

    // Resolve the binary URL on the phone (CDN CORS is proxied). Sending the .bin
    // URL lets the hub skip a second HTTPS manifest GET while MQTTS is paused.
    let binaryUrl = '';
    let offeredVersion = cdnFirmwareVersion;
    let otaFileSizeBytes: number | undefined;
    let manifest: Awaited<ReturnType<typeof fetchOtaManifest>> = null;
    try {
      manifest = await fetchOtaManifest();
    } catch (e) {
      console.warn('[OTA] CDN manifest check failed', e);
      pushAppLog(
        `OTA check failed: ${e instanceof Error ? e.message : String(e)}`,
        'error',
        'pwa'
      );
    }
    if (manifest) {
      setCdnFirmwareVersion(manifest.version);
      setOtaReleaseNotes(manifest.releaseNotes || '');
      binaryUrl = manifest.downloadUrl;
      offeredVersion = manifest.version;
      otaTargetVersionRef.current = manifest.version;
      otaFileSizeBytes = manifest.fileSizeBytes;
    }

    // Real hub bins are multi‑MB; a 75s phone watchdog falsely fails while flash continues.
    const otaWatchdogMs = estimateOtaWatchdogMs(otaFileSizeBytes);
    const otaPresenceGraceMs = Math.max(HUB_OTA_PRESENCE_GRACE_MS, otaWatchdogMs);

    try {
      const clientId = getOrCreateDeviceClientId();
      const cmdTopic = buildHubCmdTopic(HOUSEHOLD_ID, targetHubId);
      const adminTopic = buildHubAdminTopic(HOUSEHOLD_ID, targetHubId);
      const payload = buildFirmwareUpdatePayload({
        hubId: targetHubId,
        householdId: HOUSEHOLD_ID,
        clientId,
        url: binaryUrl || DEFAULT_OTA_MANIFEST_URL,
      });
      const requestId = String(payload.request_id);

      // Hub ACKs ok immediately upon accepting the command
      const ackPromise = waitForPairingAck(requestId, 60000);
      const otaBytes = new TextEncoder().encode(JSON.stringify(payload));
      await Promise.allSettled([
        mqttClient.publish(cmdTopic, otaBytes, 1),
        mqttClient.publish(adminTopic, otaBytes, 1),
      ]);
      const ack = await ackPromise;
      if (!ack.ok) {
        isOtaUpdatingRef.current = false;
        otaProgressLiveRef.current = false;
        setOtaProgressLive(false);
        setIsOtaUpdating(false);
        setOtaPromptBusy(false);
        pushToast(pairingReasonMessage(ack.reason, t), 'error');
        pushAppLog(`OTA rejected: ${ack.reason ?? 'unknown'}`, 'error', 'hub');
        return;
      }

      setOtaPromptBusy(false);
      // Keep percent honest until live OTA_PROGRESS arrives. Do not invent 78%+ while
      // the hub may still be on Nest or mid HTTPS with MQTT paused.
      if (!otaProgressLiveRef.current) {
        setOtaProgressPercent((prev) => (prev && prev > 10 ? prev : 10));
        setOtaProgressStatus(t('firmware.downloadingOnHub'));
        setOtaProgressStage('downloading');
      }

      if (offeredVersion) {
        dismissOtaVersion(offeredVersion);
        clearOtaSnooze();
      }

      // MQTT goes dark for the HTTPS binary (ESP32 TLS heap). Prefer live OTA_PROGRESS
      // while ticks are flowing; after silence, estimate from CDN size so a 5–6 MB image
      // does not sit frozen then false-timeout at 75s.
      const otaAckAtMs = Date.now();
      if (otaProgressSimTimerRef.current) {
        clearInterval(otaProgressSimTimerRef.current);
      }
      otaProgressSimTimerRef.current = setInterval(() => {
        if (!isOtaUpdatingRef.current) {
          if (otaProgressSimTimerRef.current) {
            clearInterval(otaProgressSimTimerRef.current);
            otaProgressSimTimerRef.current = null;
          }
          return;
        }
        const lastLiveAt = otaLastLiveProgressAtRef.current;
        // Recent live tick → do not invent a higher percent over the hub.
        if (lastLiveAt > 0 && Date.now() - lastLiveAt < 4000) {
          return;
        }
        const floor = Math.max(10, otaLastLivePercentRef.current);
        const elapsed = Date.now() - otaAckAtMs;
        const next = estimateOtaDownloadPercent(elapsed, otaFileSizeBytes, floor);
        setOtaProgressPercent((current) => Math.max(current ?? 0, next));
        if (next >= 85) {
          setOtaProgressStatus(t('firmware.stillFlashing'));
          setOtaProgressStage('downloading');
        } else if (next >= 40) {
          setOtaProgressStatus(t('firmware.keepPluggedInWarning'));
        }
      }, 1500);

      // Expect MQTT silence while the hub streams the binary — keep chip on Updating.
      hubOtaUntilRef.current = Date.now() + otaPresenceGraceMs;
      setHubOtaInFlight(true);
      setHubPresence('connecting');
      armHubOfflineTimer();
      pushToast(t('app.firmwareStarted'), 'success');
      pushAppLog(
        `OTA started (${ack.reason ?? 'ok'}) — watchdog ${Math.round(otaWatchdogMs / 1000)}s` +
          (otaFileSizeBytes ? ` for ${Math.round(otaFileSizeBytes / 1024)} KiB` : ''),
        'info',
        'pwa'
      );

      // Hub reboots on success (no final ACK). Keep watching through full download+reboot.
      const otaSafetyTimer = setTimeout(() => {
        if (isOtaUpdatingRef.current) {
          const currentFw = liveHubFirmwareVersionRef.current || '';
          if (isOtaUpgradeApplied(currentFw)) {
            completeOtaSuccess(currentFw);
          } else {
            isOtaUpdatingRef.current = false;
            otaProgressLiveRef.current = false;
            setOtaProgressLive(false);
            setIsOtaUpdating(false);
            hubOtaUntilRef.current = 0;
            setHubOtaInFlight(false);
            if (otaProgressSimTimerRef.current) {
              clearInterval(otaProgressSimTimerRef.current);
              otaProgressSimTimerRef.current = null;
            }
            pushToast(t('app.firmwareFailed', { detail: 'OTA timed out' }), 'error');
            pushAppLog(
              `OTA timed out after ${Math.round(otaWatchdogMs / 1000)}s before hub reported upgraded firmware`,
              'error',
              'hub'
            );
          }
        }
      }, otaWatchdogMs);

      void waitForPairingAck(requestId, otaWatchdogMs)
        .then((finalAck) => {
          clearTimeout(otaSafetyTimer);
          if (!finalAck.ok) {
            isOtaUpdatingRef.current = false;
            otaProgressLiveRef.current = false;
            setOtaProgressLive(false);
            setIsOtaUpdating(false);
            hubOtaUntilRef.current = 0;
            setHubOtaInFlight(false);
            if (otaProgressSimTimerRef.current) {
              clearInterval(otaProgressSimTimerRef.current);
              otaProgressSimTimerRef.current = null;
            }
            pushToast(pairingReasonMessage(finalAck.reason, t), 'error');
            pushAppLog(`OTA failed after start: ${finalAck.reason ?? 'unknown'}`, 'error', 'hub');
          } else {
            const currentFw = liveHubFirmwareVersionRef.current || '';
            if (isOtaUpgradeApplied(currentFw)) {
              completeOtaSuccess(currentFw);
            } else {
              // Rare ok=true after start without reboot yet — keep watching via safety timer.
              setOtaProgressStatus(t('firmware.waitingForReboot'));
            }
          }
        })
        .catch(() => {
          /* Timeout is expected on success because the hub reboots instead of sending an ACK */
        });
    } catch (e) {
      isOtaUpdatingRef.current = false;
      otaProgressLiveRef.current = false;
      setOtaProgressLive(false);
      if (otaProgressSimTimerRef.current) {
        clearInterval(otaProgressSimTimerRef.current);
        otaProgressSimTimerRef.current = null;
      }
      console.warn('[Firmware Update Error]', e);
      const detail = syncErrorMessage(e, String(e), t);
      pushToast(t('app.firmwareFailed', { detail }), 'error');
      setOtaPromptBusy(false);
      setIsOtaUpdating(false);
      hubOtaUntilRef.current = 0;
      setHubOtaInFlight(false);
    }
  };

  // When an OTA was in progress and the hub re-appears online with verified upgraded firmware
  useEffect(() => {
    if (isOtaUpdating && liveHubFirmwareVersion && isOtaUpgradeApplied(liveHubFirmwareVersion)) {
      completeOtaSuccess(liveHubFirmwareVersion);
    }
  }, [isOtaUpdating, liveHubFirmwareVersion, isOtaUpgradeApplied, completeOtaSuccess]);

  // Close any OTA sheet the moment Pair re-opens (reclaim / second phone / SoftAP).
  useEffect(() => {
    if (!phoneFullyPairedForOta && isOtaPromptOpen && !isOtaUpdating) {
      setIsOtaPromptOpen(false);
      setOtaPromptBusy(false);
    }
  }, [phoneFullyPairedForOta, isOtaPromptOpen, isOtaUpdating]);

  // Industrial auto-remind: only after exclusive pair is durable (pair modal closed,
  // no reclaim nonce) + online + strictly newer than live hub telemetry.
  useEffect(() => {
    if (!phoneFullyPairedForOta || hubPresence !== 'online' || !liveHubFirmwareVersion) {
      if (isOtaPromptOpen && !isOtaUpdating) {
        setIsOtaPromptOpen(false);
      }
      return;
    }
    let cancelled = false;

    const check = async () => {
      try {
        // Pair flow may have opened while the CDN fetch was in flight.
        if (!isPhoneFullyPairedForOta(otaPairGateRef.current)) return;
        const currentLive = liveHubFirmwareVersionRef.current || liveHubFirmwareVersion;
        if (!currentLive) return;

        const manifest = await fetchOtaManifest();
        if (cancelled || !manifest) return;
        if (!isPhoneFullyPairedForOta(otaPairGateRef.current)) return;

        // Re-read latest live version in case telemetry arrived while fetch was in flight
        const verifiedLive = liveHubFirmwareVersionRef.current || currentLive;

        // Hard gate: no newer version → clear badge and never open the ask dialog.
        if (!shouldOfferFirmwareUpdate(manifest.version, verifiedLive)) {
          setCdnFirmwareVersion('');
          setOtaReleaseNotes('');
          setIsOtaPromptOpen(false);
          return;
        }

        setCdnFirmwareVersion(manifest.version);
        setOtaReleaseNotes(manifest.releaseNotes || '');

        if (!shouldAutoRemindFirmwareUpdate(manifest.version, verifiedLive)) {
          return;
        }
        // One modal per version per foreground session; snooze clear + visibility resets this.
        if (otaPromptedRef.current === manifest.version) return;
        otaPromptedRef.current = manifest.version;
        setIsOtaPromptOpen(true);
        pushAppLog(
          `OTA remind: hub ${formatFirmwareVersionLabel(verifiedLive) || verifiedLive} → ${formatFirmwareVersionLabel(manifest.version) || manifest.version}`,
          'info',
          'pwa'
        );
      } catch (e) {
        console.warn('[OTA] CDN manifest check failed', e);
      }
    };

    void check();
    // Hourly + on foreground — industrial soft-update cadence.
    const timer = window.setInterval(() => void check(), 60 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        // After snooze expires, allow the same CDN version to remind again.
        otaPromptedRef.current = '';
        void check();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [phoneFullyPairedForOta, hubPresence, liveHubFirmwareVersion]);

  /** Rewards tab owns per-kid edit/claim; keep App milestones + companion sync warm. */
  const handleMilestonesChanged = useCallback(
    (childId: string, next: MilestoneReward[]) => {
      if (!childId) return;
      if (!assertCanMutateHousehold()) return;
      // Prefer in-memory for the App-selected kid; otherwise clone ref so sync
      // re-reads localStorage for every child (claims on a non-selected sibling).
      if (selectedChild?.id === childId) {
        setMilestones(next);
      } else {
        setMilestones((prev) => prev.slice());
      }
      void publishCompanionSnapshotRef.current?.();
    },
    [selectedChild?.id]
  );

  const unreadAuditCount = executions.filter(e => e.status === 'PENDING_APPROVAL').length;

  const livingChildIds = useMemo(
    () => childrenList.map((c) => c.id),
    [childrenList]
  );
  const adventureArtInbox = useMemo(
    () => collectEvolutionInbox(tasks, livingChildIds),
    [tasks, livingChildIds]
  );
  const adventureArtPending = countAwaitingEvolutionApproval(tasks, livingChildIds);
  const adventureArtGenerating = countGeneratingEvolution(tasks, livingChildIds);

  // Auto-open the approval popup when a new look becomes ready to review.
  useEffect(() => {
    if (adventureArtPending > adventureArtAwaitingPrevRef.current) {
      setAdventureArtModalOpen(true);
    }
    adventureArtAwaitingPrevRef.current = adventureArtPending;
  }, [adventureArtPending]);

  // Close when nothing left to show (all approved / regenerated away).
  useEffect(() => {
    if (
      adventureArtModalOpen &&
      adventureArtPending === 0 &&
      adventureArtGenerating === 0 &&
      adventureArtInbox.every((i) => i.status !== 'failed')
    ) {
      setAdventureArtModalOpen(false);
    }
  }, [
    adventureArtModalOpen,
    adventureArtPending,
    adventureArtGenerating,
    adventureArtInbox,
  ]);

  const routeSearchParams = new URLSearchParams(location.search);
  const previewCoach = IS_DEV && routeSearchParams.get('previewCoach') === '1';
  const previewRewards = IS_DEV && routeSearchParams.get('previewRewards') === '1';
  const previewProgress = IS_DEV && routeSearchParams.get('previewProgress') === '1';
  const unlinkedChild = childrenList.find((c) => !c.questBandUid) ?? null;
  const handleGeneratePetPortrait = useCallback(
    async (speciesId: PetSpeciesId) => {
      const activeKid = selectedChild ?? childrenListRef.current[0];
      if (!activeKid) return;
      const targetChildId = activeKid.id;

      setChildrenList((prevList) => {
        const nextList = prevList.map((ch) => {
          if (ch.id !== targetChildId) return ch;
          const raw = ch.toJSON();
          if (!raw.petCompanion || raw.petCompanion.speciesId !== speciesId) return ch;
          return new ChildProfile({
            ...raw,
            petCompanion: {
              ...raw.petCompanion,
              portraitStatus: 'generating' as const,
            },
          });
        });
        childrenListRef.current = nextList;
        return nextList;
      });

      try {
        const kidGender = genderFromHeroSlug(activeKid.activeHeroSlug);
        const aiDataUrl = await generatePet25dPortrait(
          evolutionService.imageGenProvider,
          speciesId,
          { gender: kidGender }
        );
        if (aiDataUrl) {
          setChildrenList((prevList) => {
            const nextList = prevList.map((ch) => {
              if (ch.id !== targetChildId) return ch;
              const raw = ch.toJSON();
              if (!raw.petCompanion || raw.petCompanion.speciesId !== speciesId) return ch;
              const updatedPet = {
                ...raw.petCompanion,
                portraitDataUrl: aiDataUrl,
                portraitStatus: 'ready' as const,
              };
              const updatedCollection = (raw.petCollection || []).map((p) =>
                (p.id && updatedPet.id ? p.id === updatedPet.id : p.speciesId === speciesId)
                  ? { ...p, portraitDataUrl: aiDataUrl, portraitStatus: 'ready' as const }
                  : p
              );
              const updated = new ChildProfile({
                ...raw,
                activePetId: updatedPet.id,
                petCompanion: updatedPet,
                petCollection: updatedCollection,
              });
              void db.saveChildProfile(updated.toJSON());
              return updated;
            });
            childrenListRef.current = nextList;
            const updatedChild = nextList.find((c) => c.id === targetChildId);
            if (updatedChild && selectedChild?.id === targetChildId) {
              setSelectedChild(updatedChild);
            }
            return nextList;
          });

          // Sync newly generated 2.5D portrait to all tasks assigned to this child
          setTasks((prevTasks) => {
            const nextTasks = prevTasks.map((t) => {
              if (!t.assignedChildIds.includes(targetChildId)) return t;
              const evo = t.evolutionByChildId?.[targetChildId];
              if (!evo) return t;
              return {
                ...t,
                evolutionByChildId: {
                  ...t.evolutionByChildId,
                  [targetChildId]: {
                    ...evo,
                    previewDataUrl: aiDataUrl,
                  },
                },
              };
            });
            tasksRef.current = nextTasks;
            for (const t of nextTasks) {
              void db.saveTaskDefinition(t);
            }
            return nextTasks;
          });

          pushToast(t('app.petAiPortraitReady'), 'success');
          queueMicrotask(() => {
            void handleSyncTasksToHubRef.current?.({ silent: true });
          });
        }
      } catch (err) {
        console.warn('[App] Failed to craft pet portrait:', err);
      }
    },
    [db, evolutionService, pushToast, selectedChild, t]
  );

  const patchChildPet = useCallback(
    (
      childId: string,
      petKey: string,
      patch: Partial<PetCompanionState>,
      persist: boolean
    ) => {
      const matchesPet = (p: PetCompanionState) =>
        p.id ? p.id === petKey : p.speciesId === petKey;

      let updatedSelected: ChildProfile | undefined;
      setChildrenList((prevList) => {
        const nextList = prevList.map((ch) => {
          if (ch.id !== childId) return ch;
          const raw = ch.toJSON();
          const nextCompanion =
            raw.petCompanion && matchesPet(raw.petCompanion)
              ? { ...raw.petCompanion, ...patch }
              : raw.petCompanion;
          const nextCollection = (raw.petCollection || []).map((p) =>
            matchesPet(p) ? { ...p, ...patch } : p
          );
          const updated = new ChildProfile({
            ...raw,
            petCompanion: nextCompanion,
            petCollection: nextCollection,
          });
          if (persist) {
            void db.saveChildProfile(updated.toJSON());
          }
          updatedSelected = updated;
          return updated;
        });
        childrenListRef.current = nextList;
        return nextList;
      });
      if (updatedSelected) {
        const synced = updatedSelected;
        setSelectedChild((prev) => (prev?.id === childId ? synced : prev));
      }
    },
    [db]
  );

  const syncPetPlateToTasks = useCallback(
    (
      childId: string,
      sourceQuestId: string | undefined,
      plate: {
        previewDataUrl?: string;
        l1Url?: string;
        l1Sha256?: string;
        l1Bytes?: number;
        gearedUrl?: string;
      }
    ) => {
      setTasks((prevTasks) => {
        const nextTasks = prevTasks.map((task) => {
          if (!task.assignedChildIds.includes(childId)) return task;
          if (sourceQuestId && task.id !== sourceQuestId) return task;
          const evo = task.evolutionByChildId?.[childId];
          if (!evo) return task;
          const nextManifest =
            evo.manifest &&
            plate.l1Url &&
            plate.gearedUrl &&
            plate.l1Sha256 &&
            plate.l1Bytes
              ? {
                  ...evo.manifest,
                  manifestVersion: evo.manifest.manifestVersion + 1,
                  assets: {
                    ...evo.manifest.assets,
                    l1: {
                      url: plate.l1Url,
                      sha256: plate.l1Sha256,
                      bytes: plate.l1Bytes,
                    },
                    geared: {
                      url: plate.gearedUrl,
                      sha256: plate.l1Sha256,
                      bytes: plate.l1Bytes,
                    },
                  },
                }
              : evo.manifest;
          const updatedTask = {
            ...task,
            evolutionByChildId: {
              ...task.evolutionByChildId,
              [childId]: {
                ...evo,
                ...(plate.previewDataUrl
                  ? { previewDataUrl: plate.previewDataUrl }
                  : {}),
                manifest: nextManifest,
                updatedAt: Date.now(),
              },
            },
          };
          void db.saveTaskDefinition(updatedTask);
          return updatedTask;
        });
        tasksRef.current = nextTasks;
        return nextTasks;
      });
    },
    [db]
  );

  const handleCraft3dPet = useCallback(
    async (childId: string, petId: string) => {
      if (!assertCanMutateHousehold()) return;
      const targetChild = childrenListRef.current.find((c) => c.id === childId);
      const matchesPet = (p: PetCompanionState) =>
        p.id ? p.id === petId : p.speciesId === petId;
      const targetPet =
        targetChild?.petCollection.find(matchesPet) ||
        (targetChild?.petCompanion && matchesPet(targetChild.petCompanion)
          ? targetChild.petCompanion
          : undefined);

      if (!targetChild || !targetPet || !targetPet.portraitDataUrl) {
        pushToast(t('app.pet3dFailed'), 'error');
        return;
      }

      patchChildPet(
        childId,
        petId,
        { model3dStatus: 'generating', model3dProgress: 8 },
        false
      );

      try {
        const catalog = await loadPet3dCatalog().catch(() => null);
        const preGeneratedEntry = resolveCatalogEntryForSpecies(
          catalog,
          targetPet.speciesId
        );
        const res = await craftPet3dAndHubPlate({
          pet: targetPet,
          childId,
          householdId: targetChild.householdId || HOUSEHOLD_ID,
          portraitDataUrl: targetPet.portraitDataUrl,
          model3dProvider,
          preGeneratedEntry,
          objectStore: httpCdnObjectStoreFromEnv(),
          onProgress: (pct) =>
            patchChildPet(
              childId,
              petId,
              { model3dStatus: 'generating', model3dProgress: pct },
              false
            ),
        });

        patchChildPet(
          childId,
          petId,
          {
            model3dUrl: res.model3dUrl,
            model3dStatus: 'ready',
            model3dProgress: 100,
            model3dTaskId: res.taskId,
            ...(res.l1Url ? { l1Url: res.l1Url } : {}),
            ...(res.l1Sha256 ? { l1Sha256: res.l1Sha256 } : {}),
            ...(res.l1Bytes ? { l1Bytes: res.l1Bytes } : {}),
            ...(res.gearedUrl ? { gearedUrl: res.gearedUrl } : {}),
            ...(res.previewDataUrl
              ? { portraitDataUrl: res.previewDataUrl, portraitStatus: 'ready' as const }
              : {}),
          },
          true
        );

        if (res.syncedToHub || res.previewDataUrl) {
          syncPetPlateToTasks(childId, targetPet.sourceQuestId, {
            previewDataUrl: res.previewDataUrl,
            l1Url: res.l1Url,
            l1Sha256: res.l1Sha256,
            l1Bytes: res.l1Bytes,
            gearedUrl: res.gearedUrl,
          });
        }

        pushToast(
          t(res.syncedToHub ? 'app.pet3dReadySynced' : 'app.pet3dReadyLocal'),
          'success'
        );
        queueMicrotask(() => {
          void handleSyncTasksToHubRef.current?.({ silent: true });
        });
      } catch (err) {
        console.warn('[App] Failed to craft 3D pet:', err);
        patchChildPet(
          childId,
          petId,
          { model3dStatus: 'error', model3dProgress: undefined },
          true
        );
        pushToast(t('app.pet3dFailed'), 'error');
      }
    },
    [model3dProvider, patchChildPet, pushToast, syncPetPlateToTasks, t]
  );

  const handleSnap3dToHub = useCallback(
    async (
      childId: string,
      petId: string,
      capture: { object3d: THREE.Object3D; yawRad: number }
    ) => {
      if (!assertCanMutateHousehold()) return;
      const targetChild = childrenListRef.current.find((c) => c.id === childId);
      const matchesPet = (p: PetCompanionState) =>
        p.id ? p.id === petId : p.speciesId === petId;
      const targetPet =
        targetChild?.petCollection.find(matchesPet) ||
        (targetChild?.petCompanion && matchesPet(targetChild.petCompanion)
          ? targetChild.petCompanion
          : undefined);

      if (!targetChild || !targetPet) {
        pushToast(t('app.pet3dFailed'), 'error');
        return;
      }

      try {
        const snap = await syncLive3dSnapshotToHub({
          pet: targetPet,
          childId,
          householdId: targetChild.householdId || HOUSEHOLD_ID,
          object3d: capture.object3d,
          yawRad: capture.yawRad,
          objectStore: httpCdnObjectStoreFromEnv(),
        });

        patchChildPet(
          childId,
          petId,
          {
            ...(snap.l1Url ? { l1Url: snap.l1Url } : {}),
            l1Sha256: snap.l1Sha256,
            l1Bytes: snap.l1Bytes,
            ...(snap.gearedUrl ? { gearedUrl: snap.gearedUrl } : {}),
            portraitDataUrl: snap.previewDataUrl,
            portraitStatus: 'ready' as const,
          },
          true
        );

        syncPetPlateToTasks(childId, targetPet.sourceQuestId, {
          previewDataUrl: snap.previewDataUrl,
          l1Url: snap.l1Url,
          l1Sha256: snap.l1Sha256,
          l1Bytes: snap.l1Bytes,
          gearedUrl: snap.gearedUrl,
        });

        pushToast(t('app.pet25dSnapSynced'), 'success');
        queueMicrotask(() => {
          void handleSyncTasksToHubRef.current?.({ silent: true });
        });
      } catch (err) {
        console.warn('[App] Failed to snap 3D pet to Hub:', err);
        pushToast(t('app.pet3dFailed'), 'error');
      }
    },
    [patchChildPet, pushToast, syncPetPlateToTasks, t]
  );

  const handleSelectPetAccessory = useCallback(
    (childId: string, petId: string, accessoryId: PetAccessoryId) => {
      if (!assertCanMutateHousehold()) return;
      patchChildPet(childId, petId, { equippedAccessoryId: accessoryId }, true);
    },
    [patchChildPet]
  );

  const handleSwitchActivePet = useCallback(
    (childId: string, petIdOrSpeciesId: string) => {
      if (!assertCanMutateHousehold()) return;
      let petName = '';
      const next = childrenListRef.current.map((c) => {
        if (c.id !== childId) return c;
        const found =
          c.petCollection.find((p) => p.id === petIdOrSpeciesId || p.speciesId === petIdOrSpeciesId) ||
          ((c.petCompanion?.id === petIdOrSpeciesId || c.petCompanion?.speciesId === petIdOrSpeciesId)
            ? c.petCompanion
            : undefined);
        // Only AI quest pets may be active — never SVG/chibi fillers.
        if (!found || !isAiQuestPet(found)) return c;
        petName = found.customNickname?.trim() || getPetSpecies(found.speciesId).name;
        const raw = c.toJSON();
        const updated = new ChildProfile({
          ...raw,
          activePetId: found.id,
          petCompanion: found,
        });
        void db.saveChildProfile(updated.toJSON());
        return updated;
      });
      childrenListRef.current = next;
      setChildrenList(next);

      if (petName) {
        pushToast(`${petName} is now your active companion!`, 'success');
      }
      queueMicrotask(() => {
        void handleSyncTasksToHubRef.current?.({ silent: true });
      });
    },
    [db, pushToast]
  );

  const handleAdoptPet = useCallback(
    (_childId: string, _speciesId: PetSpeciesId) => {
      // Arena pets come only from NFC-completed quests with ready AI CDN art.
      // Catalog hatch would invent SVG chibi that must never sync to Hub Collection.
      void _childId;
      void _speciesId;
      pushToast('Finish a quest and approve its AI pet art to hatch into the Arena.', 'info');
    },
    [pushToast]
  );

  const anyChildHasBand = childrenList.some((c) => Boolean(c.questBandUid));
  const kidsNavEnabled =
    hubReadyForPremium || childrenList.length > 0 || tasks.length > 0;
  const questsNavEnabled =
    !unlinkedChild && (anyChildHasBand || tasks.length > 0);
  const unlinkedRedirectPath = unlinkedChild
    ? `/children?focus=${encodeURIComponent(unlinkedChild.id)}`
    : '/children';

  return (
    <>
      <InstallBanner />
      <AppLayout
        hubPresence={hubPresence}
        hubId={hubId}
        hubOtaInFlight={hubOtaInFlight}
        adventureArtPending={adventureArtPending}
        adventureArtGenerating={adventureArtGenerating}
        onOpenAdventureArt={() => setAdventureArtModalOpen(true)}
        onProbeHubPresence={() => {
          setHubPresence((prev) => (prev === 'online' ? prev : 'connecting'));
          armHubOfflineTimer();
          void probeHubPresence();
        }}
        kidsNavEnabled={kidsNavEnabled}
        questsNavEnabled={questsNavEnabled}
      >
        <EditLockBanner
          sessionActive={Boolean(doSession)}
          status={editLock.status}
          holderDisplayName={editLock.holderDisplayName}
          busy={editLock.busy}
          onTakeover={() => {
            void editLock.takeover('banner_takeover');
          }}
          onRelease={() => {
            activeEditHoldersRef.current.clear();
            void (async () => {
              await flushDoCommitRef.current?.();
              await editLock.release();
            })();
          }}
        />
          <Routes>
            <Route path="/" element={<Navigate to="/home" replace />} />
            <Route path="/setup" element={<RedirectSetupToHome />} />
            <Route
              path="/adventure-art"
              element={
                <HoldUntilHouseholdReady ready={householdHydrated}>
                  {unlinkedChild ? (
                    <Navigate to={unlinkedRedirectPath} replace />
                  ) : anyChildHasBand ? (
                    <Navigate to="/quests" replace />
                  ) : childrenList.length > 0 ? (
                    <Navigate to="/children" replace />
                  ) : (
                    <Navigate to="/home" replace />
                  )}
                </HoldUntilHouseholdReady>
              }
            />
            <Route
              path="/home"
              element={
                <HomeDashboard
                  childrenList={childrenList}
                  tasks={tasks}
                  executions={executions}
                  onAddChild={requestAddChild}
                  onAvatarChange={handleAvatarChange}
                  hubOnline={hubPresence === 'online'}
                  isHubPaired={isHubPaired}
                  onOpenHubSetup={openPairFlow}
                  onOpenAdventureArt={() => setAdventureArtModalOpen(true)}
                  firmwareUpdate={
                    phoneFullyPairedForOta &&
                    liveHubFirmwareVersion &&
                    shouldOfferFirmwareUpdate(cdnFirmwareVersion, liveHubFirmwareVersion)
                      ? {
                          hubVersion: liveHubFirmwareVersion,
                          cdnVersion: cdnFirmwareVersion,
                          onUpdate: () => {
                            setIsOtaPromptOpen(true);
                          },
                        }
                      : null
                  }
                  pointsByChildId={Object.fromEntries(
                    childrenList.map((c) => {
                      const cached = ledgersByChildRef.current.get(c.id);
                      const pts =
                        cached?.childBalance ??
                        (selectedChild?.id === c.id ? ledger.childBalance : 0);
                      return [c.id, pts];
                    })
                  )}
                />
              }
            />
            <Route
              path="/quests"
              element={
                <HoldUntilHouseholdReady ready={householdHydrated}>
                  {unlinkedChild ? (
                    <Navigate to={unlinkedRedirectPath} replace />
                  ) : !questsNavEnabled ? (
                    <Navigate to={childrenList.length === 0 ? '/home' : '/children'} replace />
                  ) : (
                    <QuestsPage
                      tasks={tasks}
                      executions={executions}
                      childrenList={childrenList}
                      householdId={HOUSEHOLD_ID}
                      onUpsertTask={handleUpsertTask}
                      onDeleteTask={handleDeleteTask}
                      onDeleteTasks={handleDeleteTasks}
                      onSyncTasksToHub={handleSyncTasksToHub}
                      onQuestCollapsed={handleQuestCollapsed}
                      onQuestCreated={handleQuestCreated}
                      onEnsureAdventureArt={(taskId, opts) =>
                        beginAdventureArtForTask(taskId, {
                          openModal: opts?.openModal ?? true,
                          sync: false,
                        })
                      }
                      onNotify={(msg, tone) => pushToast(msg, tone)}
                      onOpenAdventureArt={() => setAdventureArtModalOpen(true)}
                      isSyncing={isSyncing}
                      hubReadyForPremium={hubReadyForPremium}
                      canEdit={editLock.canEdit}
                      forceCollapseVersion={questForceCollapseVersion}
                      onQuestEditingChange={(editing) => setEditHolder('quest', editing)}
                      onBlockedEdit={() => {
                        assertCanMutateHousehold();
                      }}
                      parentPointsRemainingForTask={(task) => {
                        const livingIds = new Set(childrenList.map((c) => c.id));
                        const assigneeIds = (task.assignedChildIds ?? []).filter((id) =>
                          livingIds.has(id)
                        );
                        const ids =
                          assigneeIds.length > 0
                            ? assigneeIds
                            : childrenList.map((c) => c.id);
                        if (ids.length === 0) {
                          return PointLedger.TOTAL_HOUSEHOLD_ECONOMY;
                        }
                        let minRemaining = PointLedger.TOTAL_HOUSEHOLD_ECONOMY;
                        for (const id of ids) {
                          const cached = ledgersByChildRef.current.get(id);
                          const remaining =
                            cached?.parentBalance ??
                            (selectedChild?.id === id
                              ? ledger.parentBalance
                              : PointLedger.TOTAL_HOUSEHOLD_ECONOMY);
                          if (remaining < minRemaining) minRemaining = remaining;
                        }
                        return minRemaining;
                      }}
                    />
                  )}
                </HoldUntilHouseholdReady>
              }
            />
            <Route
              path="/age-guide"
              element={
                <CurriculumTab
                  activeChildBracket={selectedChild?.ageBracket ?? 'PRIMARY_6_8'}
                  hubReadyForPremium={hubReadyForPremium}
                />
              }
            />
            <Route
              path="/coach"
              element={
                <HoldUntilHouseholdReady ready={householdHydrated}>
                  {unlinkedChild ? (
                    <Navigate to={unlinkedRedirectPath} replace />
                  ) : !previewCoach && childrenList.length === 0 ? (
                    <Navigate to="/home" replace />
                  ) : (
                    <CoachTab
                      householdId={HOUSEHOLD_ID}
                      childrenList={childrenList}
                      tasks={tasks}
                      executions={executions}
                      billingGate={billingGate}
                      coachStore={coachStore}
                      onApplyPackDrafts={handleApplyCoachPack}
                      onStartMirrorWeek={handleStartMirrorWeek}
                      hubReady={hubReadyForPremium || previewCoach}
                    />
                  )}
                </HoldUntilHouseholdReady>
              }
            />
            <Route
              path="/progress"
              element={
                <HoldUntilHouseholdReady ready={householdHydrated}>
                  {unlinkedChild ? (
                    <Navigate to={unlinkedRedirectPath} replace />
                  ) : !previewProgress && childrenList.length === 0 ? (
                    <Navigate to="/home" replace />
                  ) : (
                    <PremiumHubGate
                      hubReadyForPremium={hubReadyForPremium || previewProgress}
                      isHubPaired={isHubPaired || previewProgress}
                      hubPresence={previewProgress ? 'online' : hubPresence}
                      label={t('progress.title')}
                    >
                      <ProgressTab
                        householdId={HOUSEHOLD_ID}
                        childrenList={childrenList}
                        tasks={tasks}
                        executions={executions}
                        coachStore={coachStore}
                        pointsByChildId={Object.fromEntries(
                          childrenList.map((c) => {
                            const cached = ledgersByChildRef.current.get(c.id);
                            const pts =
                              cached?.childBalance ??
                              (selectedChild?.id === c.id ? ledger.childBalance : 0);
                            return [c.id, pts];
                          })
                        )}
                      />
                    </PremiumHubGate>
                  )}
                </HoldUntilHouseholdReady>
              }
            />
            <Route path="/capsules" element={<Navigate to="/more" replace />} />
            <Route
              path="/more"
              element={
                <MoreTab
                  onFactoryResetHub={handleFactoryResetHub}
                  onClearPhoneData={handleClearPhoneData}
                  onUnpairHub={handleUnpairHub}
                  onShowPairQrOnHub={handleShowPairQrOnHub}
                  onFirmwareUpdateHub={() => {
                    // Same confirm sheet as Home / auto-remind — never window.confirm.
                    void handleFirmwareCheckOrOffer();
                  }}
                  onProbeHubFirmware={probeHubPresence}
                  firmwareUpdateAvailable={
                    phoneFullyPairedForOta &&
                    Boolean(
                      liveHubFirmwareVersion &&
                      cdnFirmwareVersion &&
                      shouldOfferFirmwareUpdate(cdnFirmwareVersion, liveHubFirmwareVersion)
                    )
                  }
                  hubFirmwareVersion={liveHubFirmwareVersion}
                  isHubPaired={isHubPaired}
                  hubReadyForPremium={hubReadyForPremium}
                  hasLinkedChild={anyChildHasBand && !unlinkedChild}
                  pendingApprovals={unreadAuditCount}
                  themeMode={themeMode}
                  onThemeModeChange={handleThemeModeChange}
                  onDevModeUnlocked={() => {
                    setDevModeOn(true);
                    pushToast(t('app.devModeOn'), 'success');
                  }}
                  onPhoneNameChanged={(newName) => {
                    pushToast(`Phone name set to "${newName}"`, 'success');
                    void doAdapter.updateSeatName(newName);
                    if (isHubPaired) {
                      void handleSyncTasksToHub({ silent: true });
                    }
                  }}
                  myParentSeat={doSession?.seat ?? null}
                  myParentId={doSession?.parentId ?? getOrCreateDeviceClientId()}
                  familyPresence={doPresence}
                  onInviteCoParent={handleInviteCoParent}
                  onRemoveCoParent={handleRemoveCoParent}
                  onTransferPrimary={handleTransferPrimary}
                  onLeaveHousehold={handleLeaveHousehold}
                  onOpenRecoveryCode={handleOpenRecoveryCode}
                  onCreateSurfaceLink={handleCreateSurfaceLink}
                />
              }
            />
            <Route
              path="/children"
              element={
                <HoldUntilHouseholdReady ready={householdHydrated}>
                  {!kidsNavEnabled ? (
                    <Navigate to="/home" replace />
                  ) : (
                    <ChildrenPage
                      childrenList={childrenList}
                      currentHubId={hubId}
                      lastScannedBand={lastScannedBand}
                      onClearLastScannedBand={() => setLastScannedBand(null)}
                      onAddChild={requestAddChild}
                      onAvatarChange={handleAvatarChange}
                      onUnassignBand={handleUnassignBandFromChild}
                      onAssignBandToChild={(child, uid, color) => handleAssignBand(uid, child, color)}
                      onRemoveChild={handleRemoveChild}
                      onSimulateHubTap={IS_DEV ? handleSimulateHubTap : undefined}
                      weekendBoss={weekendBoss}
                    />
                  )}
                </HoldUntilHouseholdReady>
              }
            />
            <Route
              path="/pets"
              element={
                <HoldUntilHouseholdReady ready={householdHydrated}>
                  {childrenList.length === 0 ? (
                    <Navigate to="/home" replace />
                  ) : (
                    <Suspense fallback={null}>
                      <PetArenaPage
                        childrenList={childrenList}
                        selectedChildId={selectedChild?.id}
                        onSelectChild={(id) => {
                          const ch = childrenList.find((c) => c.id === id);
                          if (ch) setSelectedChild(ch);
                        }}
                        onSwitchActivePet={handleSwitchActivePet}
                        onAdoptPet={handleAdoptPet}
                        onGeneratePetPortrait={handleGeneratePetPortrait}
                        onCraft3dPet={handleCraft3dPet}
                        onSnap3dToHub={handleSnap3dToHub}
                        onSelectAccessory={handleSelectPetAccessory}
                        canCraft3d={canCraft3d}
                      />
                    </Suspense>
                  )}
                </HoldUntilHouseholdReady>
              }
            />
            <Route
              path="/rewards"
              element={
                <HoldUntilHouseholdReady ready={householdHydrated}>
                  {unlinkedChild ? (
                    <Navigate to={unlinkedRedirectPath} replace />
                  ) : !previewRewards && childrenList.length === 0 ? (
                    <Navigate to="/home" replace />
                  ) : (
                    <PremiumHubGate
                      hubReadyForPremium={hubReadyForPremium || previewRewards}
                      isHubPaired={isHubPaired || previewRewards}
                      hubPresence={previewRewards ? 'online' : hubPresence}
                      label={t('rewards.title')}
                    >
                      <MilestonesTab
                        childrenList={childrenList}
                        preferredChildId={selectedChild?.id ?? null}
                        pointsByChildId={Object.fromEntries(
                          childrenList.map((c) => {
                            const cached = ledgersByChildRef.current.get(c.id);
                            const pts =
                              cached?.childBalance ??
                              (selectedChild?.id === c.id ? ledger.childBalance : 0);
                            return [c.id, pts];
                          })
                        )}
                        onMilestonesChanged={handleMilestonesChanged}
                      />
                    </PremiumHubGate>
                  )}
                </HoldUntilHouseholdReady>
              }
            />
            <Route
              path="/hub"
              element={
                <QuestBandsTab
                  bands={bands}
                  childrenList={childrenList}
                  onAssignBand={handleAssignBand}
                  onReassignBand={handleReassignBand}
                  onUnassignBand={handleUnassignBand}
                  onSyncBandsToHub={handleSyncBandsToHub}
                  isSyncing={isSyncing}
                  hubId={hubId}
                  hubPresence={hubPresence}
                  hubFirmwareVersion={liveHubFirmwareVersion}
                  lastScannedBand={lastScannedBand}
                  onSimulateHubTap={IS_DEV ? handleSimulateHubTap : undefined}
                  onOpenOnboarding={openPairFlow}
                  onProbeHubPresence={() => {
                    setHubPresence((prev) => (prev === 'online' ? prev : 'connecting'));
                    armHubOfflineTimer();
                    void probeHubPresence();
                  }}
                />
              }
            />
            <Route
              path="/review"
              element={
                <HoldUntilHouseholdReady ready={householdHydrated}>
                  {unlinkedChild ? (
                    <Navigate to={unlinkedRedirectPath} replace />
                  ) : childrenList.length === 0 && executions.length === 0 ? (
                    <Navigate to="/home" replace />
                  ) : (
                    <ReviewPage
                      childrenList={childrenList}
                      selectedChild={selectedChild}
                      executions={executions}
                      tasks={tasks}
                      ledger={ledger}
                      isSyncing={isSyncing}
                      onSelectChild={handleSelectChild}
                      onApproveTask={handleApproveTask}
                      onRevokeTask={handleRevokeTask}
                      onAutoApproveAll={handleAutoApproveAll}
                      midnightAutoApprove={midnightAutoApprove}
                      onToggleMidnightAutoApprove={handleToggleMidnightAutoApprove}
                      onDispatchReconcileToHub={handleDispatchSilentReconcile}
                      hubReadyForPremium={hubReadyForPremium}
                    />
                  )}
                </HoldUntilHouseholdReady>
              }
            />
            <Route
              path="/review/:childId"
              element={
                <HoldUntilHouseholdReady ready={householdHydrated}>
                  {unlinkedChild ? (
                    <Navigate to={unlinkedRedirectPath} replace />
                  ) : childrenList.length === 0 && executions.length === 0 ? (
                    <Navigate to="/home" replace />
                  ) : (
                    <ReviewPage
                      childrenList={childrenList}
                      selectedChild={selectedChild}
                      executions={executions}
                      tasks={tasks}
                      ledger={ledger}
                      isSyncing={isSyncing}
                      onSelectChild={handleSelectChild}
                      onApproveTask={handleApproveTask}
                      onRevokeTask={handleRevokeTask}
                      onAutoApproveAll={handleAutoApproveAll}
                      midnightAutoApprove={midnightAutoApprove}
                      onToggleMidnightAutoApprove={handleToggleMidnightAutoApprove}
                      onDispatchReconcileToHub={handleDispatchSilentReconcile}
                      hubReadyForPremium={hubReadyForPremium}
                    />
                  )}
                </HoldUntilHouseholdReady>
              }
            />
            <Route
              path="/voice-record"
              element={
                <HoldUntilHouseholdReady ready={householdHydrated}>
                  {unlinkedChild ? (
                    <Navigate to={unlinkedRedirectPath} replace />
                  ) : !questsNavEnabled ? (
                    <Navigate to="/home" replace />
                  ) : (
                    <VoiceRecordPage
                      onSave={handleSaveVoiceNote}
                      tasks={tasks}
                      childrenList={childrenList}
                      hubReadyForPremium={hubReadyForPremium}
                    />
                  )}
                </HoldUntilHouseholdReady>
              }
            />
            <Route path="*" element={<Navigate to="/home" replace />} />
          </Routes>
      </AppLayout>

      <AdventureArtModal
        open={adventureArtModalOpen}
        onClose={() => setAdventureArtModalOpen(false)}
        items={adventureArtInbox}
        nicknameFor={(childId) =>
          childrenList.find((c) => c.id === childId)?.localNickname ?? t('quests.kid')
        }
        faceFor={(childId) => {
          const c = childrenList.find((x) => x.id === childId);
          if (!c) return undefined;
          return {
            avatarDataUrl: c.avatarDataUrl,
            heroSlug: c.activeHeroSlug,
            letter: c.localNickname.charAt(0),
          };
        }}
        previewUrlFor={(taskId, childId) => {
          const evo = tasks.find((t) => t.id === taskId)?.evolutionByChildId?.[childId];
          // Prefer in-memory PNG data URL — hub .bin URLs are not browser images.
          return (
            evo?.previewDataUrl ??
            evo?.manifest?.assets?.geared?.url ??
            evo?.manifest?.assets?.l1?.url
          );
        }}
        onApprove={handleApproveEvolution}
        onRegenerate={handleRegenerateEvolution}
      />

      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      <UnpairConfirmModal
        isOpen={unpairConfirmModal.open}
        hubId={hubId || getPairedHubId() || ''}
        hubOnline={isHubConnected}
        isPrimarySeat={!doSession || doSession.seat === 0}
        hasCoParent={Boolean(doPresence?.seats.some((s) => s.seat === 1))}
        coParentName={doPresence?.seats.find((s) => s.seat === 1)?.displayName}
        busy={unpairConfirmModal.busy}
        error={unpairConfirmModal.error}
        onConfirm={(opts) => {
          void executeUnpair({
            transferPrimary: opts.transferPrimary || unpairConfirmModal.defaultTransferPrimary,
          });
        }}
        onCancel={() => {
          if (!unpairConfirmModal.busy) {
            setUnpairConfirmModal({
              open: false,
              busy: false,
              error: null,
              defaultTransferPrimary: false,
            });
          }
        }}
      />

      <RecoveryCodeModal
        isOpen={recoveryCodeModal.open}
        mode={recoveryCodeModal.mode}
        recoveryCode={recoveryCodeModal.code}
        hasExistingCode={Boolean(doPresence?.hasRecoveryCode)}
        busy={recoveryCodeModal.busy}
        error={recoveryCodeModal.error}
        onGenerate={handleGenerateRecoveryCode}
        onClose={() =>
          setRecoveryCodeModal({ open: false, mode: 'view', code: '', busy: false, error: null })
        }
      />

      <UnpairCodeModal
        isOpen={unpairCodeModal.open}
        busy={unpairCodeModal.busy}
        error={unpairCodeModal.error}
        onSubmit={submitUnpairCode}
        onCancel={cancelUnpairChallenge}
      />

      {clearHouseholdReport ? (
        <ClearHouseholdReportModal
          report={clearHouseholdReport}
          onContinue={() => {
            void finishClearPhoneData();
          }}
        />
      ) : null}

      <HardwareOnboardingModal
        isOpen={isOnboardingModalOpen}
        onClose={() => {
          setIsOnboardingModalOpen(false);
        }}
        householdId={HOUSEHOLD_ID}
        currentHubId={hubId}
        isHubConnected={isHubConnected}
        pendingNonce={pendingClaimNonce}
        pendingPairEpoch={pendingPairEpoch}
        pendingPairSecret={pendingPairSecret}
        revokedNotice={revokedNotice}
        pairMode={onboardingPairMode}
        householdGen={onboardingHouseholdGen}
        isMqttConnected={isMqttConnected}
        hubOnline={hubPresence === 'online'}
        mqttConnectError={mqttConnectError}
        autoClaimStatus={autoClaimStatus}
        autoClaimError={autoClaimError}
        hasChildren={childrenList.length > 0}
        onRetryAutoPair={() => {
          autoClaimInFlightRef.current = false;
          setAutoClaimStatus('idle');
          setAutoClaimError(null);
          setMqttConnectError(null);
          // Fresh wait — don't leave a stale "offline" chip blocking the status card.
          setHubPresence('connecting');
          setAutoClaimEpoch((n) => n + 1);
          setIsOnboardingModalOpen(true);
        }}
        onClaimHub={async (claimedHubId, nonce) => {
          // Do not set pendingClaimNonce here — that re-fires auto-claim and races waitForPairingAck.
          if (nonce) {
            rememberPendingClaimNonce(nonce);
          }
          autoClaimInFlightRef.current = true;
          setAutoClaimStatus('pairing');
          try {
            await claimHubExclusive(claimedHubId, nonce);
            setAutoClaimStatus('success');
            setAutoClaimError(null);
          } catch (err) {
            setAutoClaimStatus('error');
            setAutoClaimError(syncErrorMessage(err, t('app.pairing.failed'), t));
            throw err;
          } finally {
            autoClaimInFlightRef.current = false;
          }
        }}
        onClaimV2={async (claimedHubId, epoch, secret, recoveryCode) => {
          if (recoveryCode) setPendingRecoveryCode(recoveryCode);
          autoClaimInFlightRef.current = true;
          setAutoClaimStatus('pairing');
          try {
            await claimHubExclusive(claimedHubId, '', 15000, {
              pairEpoch: epoch,
              pairSecret: secret,
              recoveryCode,
            });
            setAutoClaimStatus('success');
            setAutoClaimError(null);
          } catch (err) {
            setAutoClaimStatus('error');
            setAutoClaimError(syncErrorMessage(err, t('app.pairing.failed'), t));
            throw err;
          } finally {
            autoClaimInFlightRef.current = false;
          }
        }}
        onDetectedQrLink={async (link, _rawUrl, recoveryCode) => {
          setHubId(link.hubId);
          if (link.mode === 'coparent' && link.nonce) {
            setOnboardingPairMode('coparent');
            setOnboardingHouseholdGen(link.householdGen || 0);
            if (link.pairEpoch) setPendingPairEpoch(link.pairEpoch);
            setAutoClaimStatus('pairing');
            try {
              await handleJoinCoParent(link.hubId, link.nonce, link.householdGen);
              setAutoClaimStatus('success');
              setAutoClaimError(null);
            } catch (err) {
              setAutoClaimStatus('error');
              setAutoClaimError(syncErrorMessage(err, t('app.pairing.failed'), t));
            }
            return;
          }
          if (link.pairEpoch && link.pairSecret) {
            pendingRecoveryCodeRef.current = recoveryCode || '';
            setPendingRecoveryCode(recoveryCode || '');
            setPendingPairEpoch(link.pairEpoch);
            setPendingPairSecret(link.pairSecret);
            setPendingClaimNonce('');
            setAutoClaimStatus('idle');
            setAutoClaimError(null);
            setAutoClaimEpoch((n) => n + 1);
            return;
          }
          if (link.nonce) {
            rememberPendingClaimNonce(link.nonce);
            setPendingClaimNonce(link.nonce);
            setAutoClaimStatus('idle');
            setAutoClaimError(null);
            setAutoClaimEpoch((n) => n + 1);
          }
        }}
        onRedeemSurfaceLink={handleRedeemSurfaceLink}
        onJoinCoParent={async (jHubId, jNonce, jGen) => {
          setAutoClaimStatus('pairing');
          setAutoClaimError(null);
          try {
            await handleJoinCoParent(jHubId, jNonce, jGen);
            setAutoClaimStatus('success');
          } catch (err) {
            setAutoClaimStatus('error');
            setAutoClaimError(syncErrorMessage(err, t('app.pairing.failed'), t));
            throw err;
          }
        }}
        onContinueToAddChild={() => {
          setIsOnboardingModalOpen(false);
          setIsAddChildModalOpen(true);
        }}
        onPhoneNameChanged={(newName) => {
          void doAdapter.updateSeatName(newName);
          if (isHubPaired) {
            void handleSyncTasksToHub({ silent: true });
          }
        }}
      />

      <CoParentInviteModal
        isOpen={coParentInviteModal.open}
        onClose={() => setCoParentInviteModal((p) => ({ ...p, open: false }))}
        hubId={hubId}
        householdGen={coParentInviteModal.householdGen}
        pairEpoch={getLocalPairEpoch() || doSession?.pairEpoch || ''}
        inviteNonce={coParentInviteModal.inviteNonce}
        expiresAt={coParentInviteModal.expiresAt}
        busy={coParentInviteModal.busy}
        error={coParentInviteModal.error}
        onRefreshInvite={handleInviteCoParent}
        onShowHubQr={handleShowCoParentQrOnHub}
      />

      <AddChildModal
        isOpen={isAddChildModalOpen}
        onClose={() => setIsAddChildModalOpen(false)}
        onCreateChild={handleCreateChild}
      />

      <FirmwareUpdatePromptModal
        isOpen={
          isOtaUpdating ||
          (phoneFullyPairedForOta &&
            isOtaPromptOpen &&
            Boolean(
              liveHubFirmwareVersion &&
              cdnFirmwareVersion &&
              shouldOfferFirmwareUpdate(cdnFirmwareVersion, liveHubFirmwareVersion)
            ))
        }
        hubVersion={liveHubFirmwareVersion}
        cdnVersion={cdnFirmwareVersion}
        releaseNotes={otaReleaseNotes || undefined}
        busy={otaPromptBusy}
        isUpdating={isOtaUpdating}
        progressPercent={otaProgressPercent}
        progressStatus={otaProgressStatus}
        progressStage={otaProgressStage}
        progressLive={otaProgressLive}
        showDevState={devModeOn}
        devStateExtra={`presence=${hubPresence}${hubOtaInFlight ? ' · otaInFlight=1' : ''}`}
        onUpdateNow={() => {
          // Re-check at click time — never start OTA from a stale/equal prompt.
          const currentLive = liveHubFirmwareVersionRef.current || liveHubFirmwareVersion;
          if (!shouldOfferFirmwareUpdate(cdnFirmwareVersion, currentLive)) {
            setIsOtaPromptOpen(false);
            pushToast(t('app.firmwareLatest'), 'info');
            return;
          }
          // Transition immediately to the live updating view
          void handleFirmwareUpdateHub({ skipConfirm: true });
        }}
        onNotNow={() => {
          if (otaPromptBusy || isOtaUpdating) return;
          // Soft snooze (24h) — industrial soft updates remind again; do not permanently dismiss.
          if (cdnFirmwareVersion) snoozeOtaPrompt(cdnFirmwareVersion);
          otaPromptedRef.current = cdnFirmwareVersion;
          setIsOtaPromptOpen(false);
          pushAppLog(
            `OTA remind snoozed 24h (${formatFirmwareVersionLabel(cdnFirmwareVersion) || cdnFirmwareVersion})`,
            'info',
            'pwa'
          );
        }}
      />

    </>
  );
}
