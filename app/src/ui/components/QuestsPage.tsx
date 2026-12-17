import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ChevronRight,
  Clock,
  Pause,
  Plus,
  Sparkles,
  Users,
  Volume2,
} from 'lucide-react';
import {
  ALL_WEEKDAYS,
  TaskCategory,
  TaskDefinition,
  TaskExecution,
  clampQuestBasePoints,
  compareTasksByReminderTime,
  livingAssignedChildIds,
  normalizeTaskDefinition,
  questNeedsAdventureArtKick,
  shouldHideQuestFromQuestsPage,
} from '../../domain/entities/ChoreTask.js';
import { ChildProfile } from '../../domain/entities/ChildProfile.js';
import { PointLedger } from '../../domain/entities/PointLedger.js';
import { suggestQuestFromTitle } from '../../domain/coach/QuestSuggestService.js';
import {
  QuestVoiceError,
  parseQuestCommandText,
  parseQuestVoiceAudio,
  type ParsedQuestAction,
  type QuestCommandParseResult,
} from '../../domain/coach/QuestCommandService.js';
import { createCoachLlmProvider } from '../../domain/coach/createCoachPlanner.js';
import { coachLlmConfigFromEnv } from '../../adapters/ai/OpenAiCompatibleAdapter.js';
import {
  QuestVoiceCaptureError,
  createQuestVoiceCapture,
  isQuestVoiceSupported,
  type QuestVoiceCaptureController,
  type QuestVoiceCaptureState,
} from '../../adapters/audio/questVoiceCapture.js';
import type { TaskEvolutionUiStatus } from '../../domain/evolution/types.js';
import { QUICK_QUEST_TEMPLATES } from '../../domain/services/HouseholdQuestSync.js';
import {
  isDuplicateQuestTitle,
  uniqueQuestTitle,
} from '../../domain/entities/questTitles.js';
import { useI18n } from '../../i18n/index.js';
import { AiStatusChip } from './ai/AiStatusChip.js';
import { AiWorkingBanner } from './ai/AiWorkingBanner.js';
import { ChildHeroAvatar } from './ChildHeroAvatar.js';
import { SwipeToDelete } from './SwipeToDelete.js';
import type { ToastTone } from './ToastStack.js';
import { QuestCommandPreview } from './quests/QuestCommandPreview.js';
import { QuestEditorPanel } from './quests/QuestEditorPanel.js';
import { QuestQuickBar } from './quests/QuestQuickBar.js';
import {
  TimeOfDayBucket,
  formatQuestTime,
  questTimeOfDayBucket,
  repeatSummary,
  templateTitle,
} from './quests/questHelpers.js';

interface QuestsPageProps {
  tasks: TaskDefinition[];
  /** Used to hide one-shot quests after parent approval (they live on Review). */
  executions?: TaskExecution[];
  childrenList: ChildProfile[];
  householdId: string;
  onUpsertTask: (task: TaskDefinition) => void;
  onDeleteTask: (taskId: string) => void;
  /** Batch delete with a single Undo toast (falls back to onDeleteTask). */
  onDeleteTasks?: (taskIds: string[]) => void;
  /** Push quests to the hub for checked kids (called when a quest card is collapsed). */
  onSyncTasksToHub: () => void;
  /** Collapse handler — kicks evolution jobs then syncs (preferred over bare sync). */
  onQuestCollapsed?: (taskId: string) => void;
  /** Fired when a new quest is created (start adventure art early). */
  onQuestCreated?: (taskId: string) => void;
  /**
   * Fired when assignees change so newly checked kids each get their own look.
   * (Existing kids with a look already are left alone.)
   */
  onEnsureAdventureArt?: (taskId: string, opts?: { openModal?: boolean }) => void;
  /** Opens the adventure-art approval modal (canonical Use / Try another surface). */
  onOpenAdventureArt?: () => void;
  /** Optional parent toast notifier for quick-create / batch command feedback. */
  onNotify?: (message: string, tone?: ToastTone) => void;
  isSyncing?: boolean;
  /** Hide AI "Suggest points & timing" until hub is paired + online. */
  hubReadyForPremium?: boolean;
  /** Parent-pool points still available for a quest's assignees (closed economy). */
  parentPointsRemainingForTask: (task: TaskDefinition) => number;
  /** Single-writer edit-lock notifications when a quest editor opens or closes. */
  onQuestEditingChange?: (editing: boolean) => void;
  /** False when the peer parent holds the edit lock or DO session is offline. */
  canEdit?: boolean;
  /** Called when an edit action is attempted while read-only. */
  onBlockedEdit?: () => void;
  /** Incremented on peer takeover to collapse any open quest editor. */
  forceCollapseVersion?: number;
}

function primaryEvolutionStatus(
  task: TaskDefinition,
  livingChildIds: Set<string>
): TaskEvolutionUiStatus | null {
  const order: TaskEvolutionUiStatus[] = [
    'awaiting_approval',
    'generating',
    'failed',
    'ready',
    'rejected',
  ];
  const statuses = livingAssignedChildIds(task, livingChildIds)
    .map((id) => task.evolutionByChildId?.[id]?.status)
    .filter((s): s is TaskEvolutionUiStatus => Boolean(s) && s !== 'idle');
  for (const want of order) {
    if (statuses.includes(want)) return want;
  }
  return null;
}

const TIME_BUCKET_ORDER: TimeOfDayBucket[] = ['morning', 'afternoon', 'evening'];

export const QuestsPage: React.FC<QuestsPageProps> = ({
  tasks,
  executions = [],
  childrenList,
  householdId,
  onUpsertTask,
  onDeleteTask,
  onDeleteTasks,
  onSyncTasksToHub,
  onQuestCollapsed,
  onQuestCreated,
  onEnsureAdventureArt,
  onOpenAdventureArt,
  onNotify,
  isSyncing = false,
  hubReadyForPremium = false,
  parentPointsRemainingForTask,
  onQuestEditingChange,
  canEdit = true,
  onBlockedEdit,
  forceCollapseVersion = 0,
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { t, locale } = useI18n();

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selectedChildFilter, setSelectedChildFilter] = useState<string>('all');
  /** Freshly created quests — autofocus title like iOS Reminders. */
  const [freshQuestIds, setFreshQuestIds] = useState<Set<string>>(() => new Set());
  /** Draft strings while typing number fields — avoid Number('')||1 snapping to 1 mid-edit. */
  const [pointsDraftById, setPointsDraftById] = useState<Record<string, string>>({});
  const [estimateDraftById, setEstimateDraftById] = useState<Record<string, string>>({});
  const [suggestBusyId, setSuggestBusyId] = useState<string | null>(null);
  const [titleErrorById, setTitleErrorById] = useState<Record<string, string>>({});
  /** Local title drafts while editing quest names — avoids full-app re-renders & sorting on every keystroke. */
  const [titleDraftById, setTitleDraftById] = useState<Record<string, string>>({});
  /**
   * Local reminder-time drafts while the native time roller is open.
   * Committing on every `change` tick re-sorts the list (by reminderTime) and
   * remounts the input — iOS/Android dismiss the picker mid-scroll.
   */
  const [timeDraftById, setTimeDraftById] = useState<Record<string, string>>({});

  // Quick command / voice state
  const [commandText, setCommandText] = useState('');
  const [voiceState, setVoiceState] = useState<QuestVoiceCaptureState>('idle');
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [parsingCommand, setParsingCommand] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [commandPreview, setCommandPreview] = useState<QuestCommandParseResult | null>(null);

  const voiceCtrlRef = useRef<QuestVoiceCaptureController | null>(null);
  const questCardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const titleInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  const canUseAudioGateway = Boolean(coachLlmConfigFromEnv());
  const voiceSupported = useMemo(
    () => isQuestVoiceSupported(canUseAudioGateway),
    [canUseAudioGateway]
  );

  const livingChildIds = useMemo(
    () => new Set(childrenList.map((c) => c.id)),
    [childrenList]
  );

  const childById = useMemo(
    () => new Map(childrenList.map((c) => [c.id, c])),
    [childrenList]
  );

  const activeTasks = useMemo(
    () =>
      [...tasks]
        .filter((task) => !shouldHideQuestFromQuestsPage(task, executions, livingChildIds))
        .sort(compareTasksByReminderTime),
    [tasks, executions, livingChildIds]
  );

  // Reset kid filter if that child leaves the household (or household drops to <=1 kid)
  useEffect(() => {
    if (childrenList.length <= 1) {
      if (selectedChildFilter !== 'all') setSelectedChildFilter('all');
      return;
    }
    if (
      selectedChildFilter !== 'all' &&
      selectedChildFilter !== 'unassigned' &&
      !livingChildIds.has(selectedChildFilter)
    ) {
      setSelectedChildFilter('all');
    }
  }, [childrenList.length, livingChildIds, selectedChildFilter]);

  const unassignedCount = useMemo(
    () =>
      activeTasks.filter((task) => livingAssignedChildIds(task, livingChildIds).length === 0)
        .length,
    [activeTasks, livingChildIds]
  );

  const filteredTasks = useMemo(() => {
    if (childrenList.length <= 1 || selectedChildFilter === 'all') {
      return activeTasks;
    }
    if (selectedChildFilter === 'unassigned') {
      return activeTasks.filter(
        (task) => livingAssignedChildIds(task, livingChildIds).length === 0
      );
    }
    return activeTasks.filter((task) =>
      livingAssignedChildIds(task, livingChildIds).includes(selectedChildFilter)
    );
  }, [activeTasks, childrenList.length, livingChildIds, selectedChildFilter]);

  const timeBuckets = useMemo(() => {
    const groups: Record<TimeOfDayBucket, TaskDefinition[]> = {
      morning: [],
      afternoon: [],
      evening: [],
    };
    for (const task of filteredTasks) {
      groups[questTimeOfDayBucket(task.reminderTime)].push(task);
    }
    return TIME_BUCKET_ORDER.map((bucket) => ({
      id: bucket,
      label: t(`quests.${bucket}`),
      tasks: groups[bucket],
    })).filter((g) => g.tasks.length > 0);
  }, [filteredTasks, t]);

  const existingNormalizedTitles = useMemo(() => {
    const source = selectedChildFilter === 'all' ? activeTasks : filteredTasks;
    return new Set(source.map((task) => task.title.trim().toLowerCase()));
  }, [activeTasks, filteredTasks, selectedChildFilter]);

  // Deep-link from Today / Adventure art → expand that quest and ensure it's visible.
  useEffect(() => {
    const focus = searchParams.get('focus');
    if (!focus) return;
    const focused = tasks.find((task) => task.id === focus);
    if (!focused) return;
    const assignees = livingAssignedChildIds(focused, livingChildIds);
    if (
      selectedChildFilter !== 'all' &&
      !assignees.includes(selectedChildFilter)
    ) {
      setSelectedChildFilter('all');
    }
    setExpandedId(focus);
    const next = new URLSearchParams(searchParams);
    next.delete('focus');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, tasks, livingChildIds, selectedChildFilter]);

  // Keep the selected (editing) quest near the middle of the scrollable main pane.
  useEffect(() => {
    if (!expandedId) return;
    const timer = window.setTimeout(() => {
      const el = questCardRefs.current.get(expandedId);
      el?.scrollIntoView({ block: 'center', behavior: 'smooth', inline: 'nearest' });
      if (freshQuestIds.has(expandedId)) {
        titleInputRefs.current.get(expandedId)?.focus();
        titleInputRefs.current.get(expandedId)?.select();
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [expandedId, freshQuestIds]);

  const onQuestEditingChangeRef = useRef(onQuestEditingChange);
  onQuestEditingChangeRef.current = onQuestEditingChange;

  useEffect(() => {
    onQuestEditingChangeRef.current?.(Boolean(expandedId));
  }, [expandedId]);

  useEffect(() => {
    return () => {
      onQuestEditingChangeRef.current?.(false);
      voiceCtrlRef.current?.cancel();
    };
  }, []);

  useEffect(() => {
    if (forceCollapseVersion > 0) {
      setExpandedId(null);
    }
  }, [forceCollapseVersion]);

  const patchTask = (id: string, patch: Partial<TaskDefinition>) => {
    if (canEdit === false) {
      onBlockedEdit?.();
      return;
    }
    const current = tasks.find((task) => task.id === id);
    if (!current) return;

    if (typeof patch.title === 'string') {
      const trimmed = patch.title.trim();
      if (trimmed && isDuplicateQuestTitle(tasks, trimmed, id)) {
        setTitleErrorById((prev) => ({
          ...prev,
          [id]: t('quests.nameUsed'),
        }));
        return;
      }
      setTitleErrorById((prev) => {
        if (!prev[id]) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      patch = { ...patch, title: trimmed || current.title };
    }

    onUpsertTask(normalizeTaskDefinition({ ...current, ...patch, id }));
  };

  const commitReminderTime = (taskId: string, raw?: string) => {
    const draft = raw !== undefined ? raw : timeDraftById[taskId];
    if (draft === undefined) return;
    const next = draft.trim() || '08:00';
    const current = tasks.find((task) => task.id === taskId);
    if (current && current.reminderTime !== next) {
      patchTask(taskId, { reminderTime: next });
    }
    setTimeDraftById((prev) => {
      if (!(taskId in prev)) return prev;
      const copy = { ...prev };
      delete copy[taskId];
      return copy;
    });
  };

  const commitPoints = (task: TaskDefinition, raw: string, remaining: number) => {
    const parsed = Number.parseInt(raw.replace(/[^\d]/g, ''), 10);
    if (!Number.isFinite(parsed)) {
      setPointsDraftById((prev) => {
        const next = { ...prev };
        delete next[task.id];
        return next;
      });
      return;
    }
    const clamped = clampQuestBasePoints(parsed, remaining);
    patchTask(task.id, { basePoints: clamped });
    setPointsDraftById((prev) => {
      const next = { ...prev };
      delete next[task.id];
      return next;
    });
  };

  const commitEstimate = (task: TaskDefinition, raw: string) => {
    const parsed = Number.parseInt(raw.replace(/[^\d]/g, ''), 10);
    if (!Number.isFinite(parsed)) {
      setEstimateDraftById((prev) => {
        const next = { ...prev };
        delete next[task.id];
        return next;
      });
      return;
    }
    const clamped = Math.max(1, Math.min(240, parsed));
    patchTask(task.id, { estimateDurationMinutes: clamped });
    setEstimateDraftById((prev) => {
      const next = { ...prev };
      delete next[task.id];
      return next;
    });
  };

  const clearEditorDrafts = (taskId: string) => {
    setTitleDraftById((prev) => {
      if (!(taskId in prev)) return prev;
      const next = { ...prev };
      delete next[taskId];
      return next;
    });
    setTitleErrorById((prev) => {
      if (!prev[taskId]) return prev;
      const next = { ...prev };
      delete next[taskId];
      return next;
    });
    setPointsDraftById((prev) => {
      if (!(taskId in prev)) return prev;
      const next = { ...prev };
      delete next[taskId];
      return next;
    });
    setEstimateDraftById((prev) => {
      if (!(taskId in prev)) return prev;
      const next = { ...prev };
      delete next[taskId];
      return next;
    });
  };

  const toggleQuestCard = (taskId: string) => {
    if (canEdit === false && expandedId !== taskId) {
      onBlockedEdit?.();
      return;
    }
    setExpandedId((prev) => {
      if (prev === taskId) {
        commitReminderTime(taskId);
        clearEditorDrafts(taskId);
        if (onQuestCollapsed) onQuestCollapsed(taskId);
        else onSyncTasksToHub();
        return null;
      }
      const current = tasks.find((task) => task.id === taskId);
      if (current) {
        setTitleDraftById((d) => ({ ...d, [taskId]: current.title }));
      }
      return taskId;
    });
  };

  /** Prefer the active kid filter, else the single linked child — never auto-assign everyone. */
  const preferredAssigneeIds = (): string[] => {
    const linkedKids = childrenList.filter((c) => Boolean(c.questBandUid));
    if (linkedKids.length === 1) return [linkedKids[0]!.id];
    if (
      selectedChildFilter !== 'all' &&
      selectedChildFilter !== 'unassigned' &&
      linkedKids.some((c) => c.id === selectedChildFilter)
    ) {
      return [selectedChildFilter];
    }
    return linkedKids[0] ? [linkedKids[0].id] : [];
  };

  const guardHouseholdReady = (): boolean => {
    if (canEdit === false) {
      onBlockedEdit?.();
      return false;
    }
    const unlinked = childrenList.find((c) => !c.questBandUid);
    if (unlinked) {
      navigate(`/children?focus=${encodeURIComponent(unlinked.id)}`);
      return false;
    }
    if (childrenList.length === 0) {
      navigate('/home');
      return false;
    }
    return true;
  };

  const handleAddTask = (
    template?: (typeof QUICK_QUEST_TEMPLATES)[number],
    assigneeIds?: string[]
  ) => {
    if (!guardHouseholdReady()) return;
    // Reminders-style: create a row and focus the title — defaults fill the rest.
    const title = uniqueQuestTitle(
      template ? templateTitle(template.title, t) : t('quests.newQuest'),
      tasks
    );
    const assignees =
      assigneeIds && assigneeIds.length > 0 ? assigneeIds : preferredAssigneeIds();
    const task = normalizeTaskDefinition({
      id: crypto.randomUUID(),
      householdId,
      category: 'CUSTOM' as TaskCategory,
      title,
      basePoints: template?.basePoints ?? 50,
      cooldownSeconds: 0,
      estimateDurationMinutes: template?.estimateDurationMinutes ?? 15,
      iconSlug: template?.iconSlug ?? 'star',
      isActive: true,
      reminderTime: template?.reminderTime ?? '08:00',
      repeatWeekdays: [...ALL_WEEKDAYS],
      assignedChildIds: assignees,
      hasVoiceNote: false,
    });
    onUpsertTask(task);
    setFreshQuestIds((prev) => new Set(prev).add(task.id));
    setTitleDraftById((prev) => ({ ...prev, [task.id]: title }));
    setExpandedId(task.id);
    onQuestCreated?.(task.id);
  };

  /** 1-tap template creation — saves, kicks art quietly, syncs, and toasts. */
  const handleQuickTemplate = (template: (typeof QUICK_QUEST_TEMPLATES)[number]) => {
    if (!guardHouseholdReady()) return;
    const title = uniqueQuestTitle(templateTitle(template.title, t), tasks);
    const assignees = preferredAssigneeIds();
    const task = normalizeTaskDefinition({
      id: crypto.randomUUID(),
      householdId,
      category: 'CUSTOM' as TaskCategory,
      title,
      basePoints: template.basePoints,
      cooldownSeconds: 0,
      estimateDurationMinutes: template.estimateDurationMinutes,
      iconSlug: template.iconSlug,
      isActive: true,
      reminderTime: template.reminderTime,
      repeatWeekdays: [...ALL_WEEKDAYS],
      assignedChildIds: assignees,
      hasVoiceNote: false,
    });
    onUpsertTask(task);
    onQuestCreated?.(task.id);
    if (questNeedsAdventureArtKick(task, livingChildIds) && onEnsureAdventureArt) {
      onEnsureAdventureArt(task.id, { openModal: false });
    } else {
      onSyncTasksToHub();
    }
    onNotify?.(t('quests.addedToast', { title }), 'success');
  };

  const handleSaveQuest = (taskId: string) => {
    if (canEdit === false) {
      onBlockedEdit?.();
      return;
    }
    const current = tasks.find((task) => task.id === taskId);
    if (!current) return;

    const draftTitle =
      titleDraftById[taskId] !== undefined ? titleDraftById[taskId] : current.title;
    const trimmed = draftTitle.trim();
    if (!trimmed) {
      setTitleErrorById((prev) => ({ ...prev, [taskId]: t('quests.enterName') }));
      return;
    }
    if (isDuplicateQuestTitle(tasks, trimmed, taskId)) {
      setTitleErrorById((prev) => ({ ...prev, [taskId]: t('quests.nameUsed') }));
      return;
    }
    const finalTitle = trimmed;

    let basePoints = current.basePoints;
    if (pointsDraftById[taskId] !== undefined) {
      const parsed = Number.parseInt(pointsDraftById[taskId].replace(/[^\d]/g, ''), 10);
      if (Number.isFinite(parsed)) {
        const remaining = Math.max(
          0,
          Math.min(
            PointLedger.TOTAL_HOUSEHOLD_ECONOMY,
            Math.floor(parentPointsRemainingForTask(current))
          )
        );
        basePoints = clampQuestBasePoints(parsed, remaining);
      }
    }

    let estimateDurationMinutes = current.estimateDurationMinutes;
    if (estimateDraftById[taskId] !== undefined) {
      const parsed = Number.parseInt(estimateDraftById[taskId].replace(/[^\d]/g, ''), 10);
      if (Number.isFinite(parsed)) {
        estimateDurationMinutes = Math.max(1, Math.min(240, parsed));
      }
    }

    const reminderTime =
      timeDraftById[taskId] !== undefined
        ? timeDraftById[taskId].trim() || '08:00'
        : current.reminderTime;

    const updatedTask = normalizeTaskDefinition({
      ...current,
      title: finalTitle,
      basePoints,
      estimateDurationMinutes,
      reminderTime,
      id: taskId,
    });

    onUpsertTask(updatedTask);

    clearEditorDrafts(taskId);
    setTimeDraftById((prev) => {
      if (!(taskId in prev)) return prev;
      const next = { ...prev };
      delete next[taskId];
      return next;
    });
    setFreshQuestIds((prev) => {
      if (!prev.has(taskId)) return prev;
      const next = new Set(prev);
      next.delete(taskId);
      return next;
    });
    setExpandedId(null);

    if (questNeedsAdventureArtKick(updatedTask, livingChildIds) && onEnsureAdventureArt) {
      onEnsureAdventureArt(taskId, { openModal: true });
    } else {
      onSyncTasksToHub();
    }
  };

  const finishEditingQuest = (taskId: string) => {
    setFreshQuestIds((prev) => {
      if (!prev.has(taskId)) return prev;
      const next = new Set(prev);
      next.delete(taskId);
      return next;
    });
    clearEditorDrafts(taskId);
    setTimeDraftById((prev) => {
      if (!(taskId in prev)) return prev;
      const next = { ...prev };
      delete next[taskId];
      return next;
    });
    toggleQuestCard(taskId);
  };

  const patchAssignees = (task: TaskDefinition, next: string[]) => {
    const livingAssignees = livingAssignedChildIds(task, livingChildIds);
    const addedKids = next.filter((id) => !livingAssignees.includes(id));
    const draft = { ...task, assignedChildIds: next };
    const remaining = Math.max(
      0,
      Math.min(
        PointLedger.TOTAL_HOUSEHOLD_ECONOMY,
        Math.floor(parentPointsRemainingForTask(draft))
      )
    );
    const clamped = clampQuestBasePoints(task.basePoints, remaining);
    patchTask(task.id, {
      assignedChildIds: next,
      basePoints: clamped > 0 ? clamped : task.basePoints,
    });
    if (addedKids.length > 0) {
      onEnsureAdventureArt?.(task.id, { openModal: true });
    }
  };

  const deleteTasksBatch = (taskIds: string[]) => {
    if (canEdit === false) {
      onBlockedEdit?.();
      return;
    }
    if (taskIds.length === 0) return;
    if (onDeleteTasks) {
      onDeleteTasks(taskIds);
    } else {
      for (const id of taskIds) onDeleteTask(id);
    }
    if (expandedId && taskIds.includes(expandedId)) {
      setExpandedId(null);
    }
  };

  const handleDelete = (task: TaskDefinition) => {
    deleteTasksBatch([task.id]);
  };

  // --- Voice + Text Quest Command handlers ---
  const buildCommandContext = () => {
    const linked = childrenList.filter((c) => Boolean(c.questBandUid));
    const defaultChildIds =
      selectedChildFilter !== 'all' &&
      selectedChildFilter !== 'unassigned' &&
      linked.some((c) => c.id === selectedChildFilter)
        ? [selectedChildFilter]
        : undefined;
    const minRemaining = childrenList.reduce((acc, c) => {
      const rem = parentPointsRemainingForTask({
        id: 'cmd-probe',
        householdId,
        category: 'CUSTOM',
        title: 'probe',
        basePoints: 1,
        cooldownSeconds: 0,
        estimateDurationMinutes: 15,
        iconSlug: 'star',
        isActive: true,
        reminderTime: '08:00',
        repeatWeekdays: [...ALL_WEEKDAYS],
        assignedChildIds: [c.id],
        hasVoiceNote: false,
      });
      return Math.min(acc, rem);
    }, PointLedger.TOTAL_HOUSEHOLD_ECONOMY);

    return {
      children: childrenList,
      existingQuests: activeTasks,
      locale,
      defaultChildIds,
      maxPoints: Math.max(1, Math.floor(minRemaining)),
    };
  };

  const runParseText = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    setParsingCommand(true);
    setVoiceError(null);
    setCommandPreview(null);
    try {
      const parsed = await parseQuestCommandText(trimmed, buildCommandContext(), {
        llm: createCoachLlmProvider(),
      });
      setCommandPreview(parsed);
    } finally {
      setParsingCommand(false);
    }
  };

  const runParseAudio = async (wavBytes: Uint8Array) => {
    setParsingCommand(true);
    setVoiceError(null);
    setCommandPreview(null);
    try {
      const parsed = await parseQuestVoiceAudio(wavBytes, buildCommandContext());
      setCommandPreview(parsed);
    } catch (e) {
      if (e instanceof QuestVoiceError && e.code === 'not-configured') {
        setVoiceError(t('quests.voiceUnavailable'));
      } else {
        setVoiceError(e instanceof Error ? e.message : t('common.tryAgain'));
      }
    } finally {
      setParsingCommand(false);
    }
  };

  const handleVoiceResult = (res: { mode: string; transcript?: string; wavBytes?: Uint8Array }) => {
    if (res.mode === 'transcript' && res.transcript) {
      setCommandText(res.transcript);
      void runParseText(res.transcript);
      return;
    }
    if (res.mode === 'audio' && res.wavBytes) {
      void runParseAudio(res.wavBytes);
      return;
    }
    setVoiceError(t('quests.voiceEmpty'));
  };

  const handleStartVoice = async () => {
    if (canEdit === false) {
      onBlockedEdit?.();
      return;
    }
    setVoiceError(null);
    setInterimTranscript('');
    setVoiceSeconds(0);
    voiceCtrlRef.current?.cancel();

    const ctrl = createQuestVoiceCapture({
      locale,
      canUseAudioGateway,
      onInterimTranscript: (text) => setInterimTranscript(text),
      onTick: (sec) => setVoiceSeconds(sec),
      onStateChange: (s) => setVoiceState(s),
      onAutoResult: (res) => handleVoiceResult(res),
      onError: (err) => {
        setVoiceState('idle');
        if (err instanceof QuestVoiceCaptureError) {
          if (err.code === 'mic-denied') setVoiceError(t('quests.micDenied'));
          else if (err.code === 'no-speech') setVoiceError(t('quests.voiceEmpty'));
          else if (err.code === 'unsupported') setVoiceError(t('quests.voiceUnavailable'));
          else setVoiceError(err.message);
        } else {
          setVoiceError(t('common.tryAgain'));
        }
      },
    });
    voiceCtrlRef.current = ctrl;

    try {
      await ctrl.start();
    } catch (err) {
      setVoiceState('idle');
      if (err instanceof QuestVoiceCaptureError && err.code === 'mic-denied') {
        setVoiceError(t('quests.micDenied'));
      } else if (err instanceof QuestVoiceCaptureError && err.code === 'unsupported') {
        setVoiceError(t('quests.voiceUnavailable'));
      } else {
        setVoiceError(err instanceof Error ? err.message : t('common.tryAgain'));
      }
    }
  };

  const handleStopVoice = async () => {
    const ctrl = voiceCtrlRef.current;
    if (!ctrl) return;
    const res = await ctrl.stop();
    handleVoiceResult(res);
  };

  const handleCancelVoice = () => {
    voiceCtrlRef.current?.cancel();
    setVoiceState('idle');
    setInterimTranscript('');
    setVoiceSeconds(0);
  };

  const handleUpdatePreviewAction = (
    actionId: string,
    patch: Partial<ParsedQuestAction>
  ) => {
    setCommandPreview((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        actions: prev.actions.map((a) => (a.id === actionId ? { ...a, ...patch } : a)),
      };
    });
  };

  const handleRemovePreviewAction = (actionId: string) => {
    setCommandPreview((prev) => {
      if (!prev) return prev;
      const next = prev.actions.filter((a) => a.id !== actionId);
      return next.length === 0 ? null : { ...prev, actions: next };
    });
  };

  const handleConfirmPreview = () => {
    if (!commandPreview || commandPreview.actions.length === 0) return;
    if (!guardHouseholdReady()) return;

    let workingTasks = [...tasks];
    const artKickIds: string[] = [];
    const deleteIds: string[] = [];
    let nonDeleteMutations = 0;

    for (const action of commandPreview.actions) {
      if (action.kind === 'create') {
        const assignees = (action.assignedChildIds ?? []).filter((id) =>
          livingChildIds.has(id)
        );
        if (!action.title?.trim() || assignees.length === 0) continue;
        const title = uniqueQuestTitle(action.title, workingTasks);
        const task = normalizeTaskDefinition({
          id: crypto.randomUUID(),
          householdId,
          category: (action.category ?? 'CUSTOM') as TaskCategory,
          title,
          basePoints: action.basePoints ?? 50,
          cooldownSeconds: 0,
          estimateDurationMinutes: action.estimateDurationMinutes ?? 15,
          iconSlug: 'star',
          isActive: true,
          reminderTime: action.reminderTime ?? '08:00',
          repeatWeekdays: action.repeatWeekdays ?? [...ALL_WEEKDAYS],
          assignedChildIds: assignees,
          hasVoiceNote: false,
        });
        workingTasks.push(task);
        onUpsertTask(task);
        onQuestCreated?.(task.id);
        artKickIds.push(task.id);
        nonDeleteMutations += 1;
        continue;
      }

      if (action.kind === 'delete' && action.targetQuestId) {
        deleteIds.push(action.targetQuestId);
        continue;
      }

      if (!action.targetQuestId) continue;
      const target = workingTasks.find((item) => item.id === action.targetQuestId);
      if (!target) continue;

      if (action.kind === 'toggle_active') {
        const updated = normalizeTaskDefinition({
          ...target,
          isActive: action.isActive ?? target.isActive === false,
        });
        workingTasks = workingTasks.map((item) => (item.id === updated.id ? updated : item));
        onUpsertTask(updated);
        nonDeleteMutations += 1;
        continue;
      }

      if (action.kind === 'edit') {
        const nextTitle = action.title?.trim()
          ? uniqueQuestTitle(action.title, workingTasks, target.id)
          : target.title;
        const nextAssignees =
          action.assignedChildIds && action.assignedChildIds.length > 0
            ? action.assignedChildIds.filter((id) => livingChildIds.has(id))
            : target.assignedChildIds;
        const updated = normalizeTaskDefinition({
          ...target,
          title: nextTitle,
          ...(action.reminderTime ? { reminderTime: action.reminderTime } : {}),
          ...(action.repeatWeekdays !== undefined
            ? { repeatWeekdays: action.repeatWeekdays }
            : {}),
          ...(action.basePoints !== undefined ? { basePoints: action.basePoints } : {}),
          ...(action.estimateDurationMinutes !== undefined
            ? { estimateDurationMinutes: action.estimateDurationMinutes }
            : {}),
          ...(action.isActive !== undefined ? { isActive: action.isActive } : {}),
          assignedChildIds: nextAssignees,
        });
        workingTasks = workingTasks.map((item) => (item.id === updated.id ? updated : item));
        onUpsertTask(updated);
        if (questNeedsAdventureArtKick(updated, livingChildIds)) {
          artKickIds.push(updated.id);
        }
        nonDeleteMutations += 1;
      }
    }

    if (deleteIds.length > 0) {
      deleteTasksBatch(deleteIds);
    }

    if (artKickIds.length > 0 && onEnsureAdventureArt) {
      for (const id of artKickIds) {
        onEnsureAdventureArt(id, { openModal: false });
      }
      if (deleteIds.length === 0) {
        onSyncTasksToHub();
      }
    } else if (nonDeleteMutations > 0) {
      onSyncTasksToHub();
    }

    if (nonDeleteMutations > 0 && deleteIds.length === 0) {
      if (nonDeleteMutations === 1 && artKickIds.length === 1) {
        const created = workingTasks.find((item) => item.id === artKickIds[0]);
        if (created) {
          onNotify?.(t('quests.addedToast', { title: created.title }), 'success');
        }
      } else if (nonDeleteMutations === 1) {
        onNotify?.(t('quests.batchAppliedOneToast'), 'success');
      } else {
        onNotify?.(t('quests.batchAppliedToast', { count: nonDeleteMutations }), 'success');
      }
    }

    setCommandPreview(null);
    setCommandText('');
  };

  const countForChild = (childId: string) =>
    activeTasks.filter((task) =>
      livingAssignedChildIds(task, livingChildIds).includes(childId)
    ).length;

  const selectedChildObj =
    selectedChildFilter !== 'all' && selectedChildFilter !== 'unassigned'
      ? childById.get(selectedChildFilter) ?? null
      : null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="min-w-0 flex items-baseline gap-2">
          <h2 className="ui-large-title">{t('quests.title')}</h2>
          {isSyncing ? (
            <span className="ui-footnote text-vibrant-mint">{t('quests.syncing')}</span>
          ) : null}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/coach')}
            className="forge-press flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-cream-lavender/90 text-cream-ink text-sm font-bold ring-1 ring-black/5"
          >
            <Sparkles className="w-4 h-4 text-vibrant-mint" aria-hidden />
            {t('quests.askCoach')}
          </button>
          <button
            type="button"
            onClick={() => handleAddTask()}
            className="forge-press forge-btn-mint flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl text-base font-bold shrink-0 shadow-forge"
          >
            <Plus className="w-4 h-4" aria-hidden />
            {t('common.add')}
          </button>
        </div>
      </div>

      {childrenList.length === 0 ? (
        <div className="animate-forge-rise rounded-3xl bg-cream-butter/85 ring-1 ring-black/5 px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-extrabold text-cream-ink">{t('quests.noKidsYet')}</p>
            <p className="text-xs text-cream-inkSoft mt-0.5">{t('quests.noKidsBody')}</p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/children')}
            className="forge-press shrink-0 px-3.5 py-2 rounded-xl bg-cream-card text-xs font-extrabold text-cream-ink ring-1 ring-black/10"
          >
            {t('kids.addChild')} →
          </button>
        </div>
      ) : (
        <>
          <QuestQuickBar
            commandText={commandText}
            onCommandTextChange={(val) => {
              setCommandText(val);
              if (voiceError) setVoiceError(null);
            }}
            onSubmitText={() => void runParseText(commandText)}
            voiceState={voiceState}
            voiceSeconds={voiceSeconds}
            interimTranscript={interimTranscript}
            parsing={parsingCommand}
            voiceError={voiceError}
            voiceSupported={voiceSupported}
            onStartVoice={() => void handleStartVoice()}
            onStopVoice={() => void handleStopVoice()}
            onCancelVoice={handleCancelVoice}
            onQuickTemplate={handleQuickTemplate}
            existingTitles={existingNormalizedTitles}
            disabled={canEdit === false}
          />

          {commandPreview ? (
            <QuestCommandPreview
              result={commandPreview}
              childrenList={childrenList}
              existingQuests={activeTasks}
              voiceSupported={voiceSupported}
              onUpdateAction={handleUpdatePreviewAction}
              onRemoveAction={handleRemovePreviewAction}
              onConfirm={handleConfirmPreview}
              onCancel={() => setCommandPreview(null)}
              onTryExample={(ex) => {
                setCommandText(ex);
                void runParseText(ex);
              }}
              onRetryMic={() => {
                setCommandPreview(null);
                void handleStartVoice();
              }}
            />
          ) : null}

          {childrenList.length > 1 ? (
            <div
              className="flex items-center gap-2 overflow-x-auto pb-0.5 px-0.5"
              role="tablist"
              aria-label={t('common.chooseChild')}
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedChildFilter === 'all'}
                onClick={() => setSelectedChildFilter('all')}
                className={`forge-press shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] rounded-full text-sm font-extrabold transition-colors ${
                  selectedChildFilter === 'all'
                    ? 'bg-cream-mint text-vibrant-mint ring-1 ring-vibrant-mint/40 shadow-forge'
                    : 'bg-cream-card/85 text-cream-inkSoft ring-1 ring-cream-border'
                }`}
              >
                <Users className="w-4 h-4" aria-hidden />
                <span>{t('quests.filterAll')}</span>
                <span className="text-xs opacity-75 tabular-nums">{activeTasks.length}</span>
              </button>

              {childrenList.map((child) => {
                const selected = selectedChildFilter === child.id;
                return (
                  <button
                    key={child.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setSelectedChildFilter(child.id)}
                    className={`forge-press shrink-0 inline-flex items-center gap-2 pl-1.5 pr-3 py-1.5 min-h-[42px] rounded-full text-sm font-extrabold transition-colors ${
                      selected
                        ? 'bg-cream-mint text-vibrant-mint ring-1 ring-vibrant-mint/40 shadow-forge'
                        : 'bg-cream-card/85 text-cream-inkSoft ring-1 ring-cream-border'
                    }`}
                  >
                    <ChildHeroAvatar
                      heroSlug={child.activeHeroSlug}
                      avatarDataUrl={child.avatarDataUrl}
                      stage={1}
                      fallbackLetter={child.localNickname.charAt(0)}
                      className="w-7 h-7 rounded-full"
                      imgClassName="w-full h-full object-contain p-0.5"
                    />
                    <span className="truncate max-w-[7rem]">{child.localNickname}</span>
                    <span className="text-xs opacity-75 tabular-nums">
                      {countForChild(child.id)}
                    </span>
                  </button>
                );
              })}

              {unassignedCount > 0 ? (
                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedChildFilter === 'unassigned'}
                  onClick={() => setSelectedChildFilter('unassigned')}
                  className={`forge-press shrink-0 inline-flex items-center gap-1.5 px-3 py-2 min-h-[42px] rounded-full text-sm font-extrabold transition-colors ${
                    selectedChildFilter === 'unassigned'
                      ? 'bg-cream-butter text-vibrant-sun ring-1 ring-vibrant-sun/40'
                      : 'bg-cream-card/85 text-cream-inkSoft ring-1 ring-cream-border'
                  }`}
                >
                  <span>{t('quests.unassigned')}</span>
                  <span className="text-xs opacity-75 tabular-nums">{unassignedCount}</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      )}

      {filteredTasks.length === 0 ? (
        <div className="animate-forge-rise rounded-4xl forge-surface p-8 text-center space-y-4">
          <Sparkles className="w-8 h-8 text-vibrant-mint mx-auto" aria-hidden />
          <div className="space-y-1">
            <p className="ui-title">
              {selectedChildObj
                ? t('quests.noQuestsYet')
                : t('quests.emptyTitle')}
            </p>
            <p className="text-sm text-cream-inkSoft">{t('quests.emptyBody')}</p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() =>
                handleAddTask(
                  undefined,
                  selectedChildObj ? [selectedChildObj.id] : undefined
                )
              }
              className="forge-press forge-btn-solid inline-flex items-center gap-2 px-5 py-3 min-h-[44px] rounded-2xl text-sm font-extrabold"
            >
              <Plus className="w-4 h-4" aria-hidden />
              {selectedChildObj
                ? t('quests.addQuestFor', { name: selectedChildObj.localNickname })
                : t('quests.addQuest')}
            </button>
            <button
              type="button"
              onClick={() => navigate('/coach')}
              className="forge-press forge-btn-mint inline-flex items-center gap-2 px-5 py-3 min-h-[44px] rounded-2xl text-sm font-extrabold"
            >
              <Sparkles className="w-4 h-4" aria-hidden />
              {t('quests.askCoach')}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {timeBuckets.map((bucket) => (
            <section key={bucket.id} className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h3 className="ui-section flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-vibrant-mint" aria-hidden />
                  <span>{bucket.label}</span>
                </h3>
                <span className="ui-footnote tabular-nums">{bucket.tasks.length}</span>
              </div>

              <div className="space-y-2.5">
                {bucket.tasks.map((task) => {
                  const open = expandedId === task.id;
                  const evoStatus = primaryEvolutionStatus(task, livingChildIds);
                  const livingAssignees = livingAssignedChildIds(task, livingChildIds);
                  const awaitingKids = livingAssignees.filter(
                    (id) => task.evolutionByChildId?.[id]?.status === 'awaiting_approval'
                  );
                  const generatingKids = livingAssignees.filter(
                    (id) => task.evolutionByChildId?.[id]?.status === 'generating'
                  );
                  const suggestBusy = suggestBusyId === task.id;
                  const isPaused = task.isActive === false;
                  const showAvatarStack =
                    livingAssignees.length > 0 &&
                    (selectedChildFilter === 'all' || livingAssignees.length > 1);

                  return (
                    <SwipeToDelete
                      key={task.id}
                      disabled={open}
                      onDelete={() => handleDelete(task)}
                      label={t('common.delete')}
                      className={
                        open
                          ? 'bg-cream-mint ring-2 ring-inset ring-vibrant-mint shadow-forge'
                          : suggestBusy || generatingKids.length > 0
                            ? 'forge-surface forge-surface-interactive ring-1 ring-inset ring-vibrant-sky/35'
                            : 'forge-surface forge-surface-interactive'
                      }
                    >
                      <div
                        ref={(node) => {
                          if (node) questCardRefs.current.set(task.id, node);
                          else questCardRefs.current.delete(task.id);
                        }}
                        className="rounded-2xl overflow-hidden bg-inherit"
                        data-quest-selected={open ? 'true' : undefined}
                      >
                        <button
                          type="button"
                          onClick={() => toggleQuestCard(task.id)}
                          aria-expanded={open}
                          className={`w-full flex items-center gap-3 p-3.5 min-h-[64px] text-left ${
                            open ? 'bg-cream-mint/80' : ''
                          } ${isPaused && !open ? 'opacity-70' : ''}`}
                        >
                          <span className="shrink-0 rounded-xl bg-cream px-2.5 py-1.5 text-xs font-extrabold tabular-nums text-cream-ink ring-1 ring-black/5">
                            {formatQuestTime(task.reminderTime, locale)}
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <p className="text-sm font-extrabold text-cream-ink truncate">
                                {task.title}
                              </p>
                              {isPaused ? (
                                <span className="inline-flex items-center gap-1 shrink-0 px-2 py-0.5 rounded-lg bg-cream-butter text-vibrant-sun text-[11px] font-extrabold">
                                  <Pause className="w-2.5 h-2.5" aria-hidden />
                                  {t('quests.paused')}
                                </span>
                              ) : null}
                              {evoStatus ? <AiStatusChip status={evoStatus} /> : null}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-xs font-semibold text-cream-inkSoft">
                              <span>{repeatSummary(task.repeatWeekdays, t)}</span>
                              <span aria-hidden>·</span>
                              <span className="tabular-nums">
                                {t('quests.metaPoints', { points: task.basePoints })}
                              </span>
                              <span aria-hidden>·</span>
                              <span className="tabular-nums">
                                {t('quests.metaMinutes', {
                                  minutes: task.estimateDurationMinutes ?? 15,
                                })}
                              </span>
                              {task.hasVoiceNote ? (
                                <span
                                  className="inline-flex items-center gap-0.5 text-vibrant-mint font-bold"
                                  title={t('quests.metaVoice')}
                                >
                                  <Volume2 className="w-3 h-3" aria-hidden />
                                  <span>{t('quests.metaVoice')}</span>
                                </span>
                              ) : null}
                            </div>
                          </div>

                          {showAvatarStack ? (
                            <span className="flex items-center shrink-0 pl-1">
                              {livingAssignees.slice(0, 4).map((cid, i) => {
                                const child = childById.get(cid);
                                if (!child) return null;
                                return (
                                  <span
                                    key={cid}
                                    className={i > 0 ? '-ml-2' : ''}
                                    title={child.localNickname}
                                  >
                                    <ChildHeroAvatar
                                      heroSlug={child.activeHeroSlug}
                                      avatarDataUrl={child.avatarDataUrl}
                                      stage={1}
                                      fallbackLetter={child.localNickname.charAt(0)}
                                      className="w-7 h-7 rounded-full ring-2 ring-[var(--cream-card)] text-xs"
                                    />
                                  </span>
                                );
                              })}
                            </span>
                          ) : null}

                          <ChevronRight
                            className={`w-4 h-4 text-cream-inkSoft shrink-0 transition-transform duration-200 ease-soft ${
                              open ? 'rotate-90' : ''
                            }`}
                            aria-hidden
                          />
                        </button>

                        {!open && generatingKids.length > 0 ? (
                          <div className="px-4 pb-3">
                            <AiWorkingBanner
                              trackLive
                              variant="compact"
                              title={
                                generatingKids.length === 1
                                  ? t('quests.creatingLookFor', {
                                      name:
                                        childById.get(generatingKids[0]!)?.localNickname ??
                                        t('coach.kid'),
                                    })
                                  : t('quests.creatingLooks', {
                                      count: generatingKids.length,
                                    })
                              }
                              steps={[
                                t('coach.stepPreparing'),
                                t('coach.stepCalling'),
                                t('coach.stepWaiting'),
                              ]}
                            />
                          </div>
                        ) : null}

                        {!open && awaitingKids.length > 0 && onOpenAdventureArt ? (
                          <div className="px-4 pb-3">
                            <button
                              type="button"
                              data-testid="review-look-btn"
                              onClick={() => onOpenAdventureArt()}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl bg-vibrant-mint text-white text-xs font-extrabold"
                            >
                              <Sparkles className="w-3.5 h-3.5" aria-hidden />
                              {t('quests.reviewLook')}
                              {awaitingKids.length > 1 ? ` (${awaitingKids.length})` : ''}
                            </button>
                          </div>
                        ) : null}

                        {open ? (
                          <QuestEditorPanel
                            task={task}
                            childrenList={childrenList}
                            livingChildIds={livingChildIds}
                            titleInputRef={(node) => {
                              if (node) titleInputRefs.current.set(task.id, node);
                              else titleInputRefs.current.delete(task.id);
                            }}
                            titleDraft={titleDraftById[task.id]}
                            titleError={titleErrorById[task.id]}
                            timeDraft={timeDraftById[task.id]}
                            pointsDraft={pointsDraftById[task.id]}
                            estimateDraft={estimateDraftById[task.id]}
                            suggestBusy={suggestBusy}
                            hubReadyForPremium={hubReadyForPremium}
                            parentPointsRemaining={parentPointsRemainingForTask(task)}
                            generatingKids={generatingKids}
                            awaitingKids={awaitingKids}
                            onTitleChange={(nextTitle) => {
                              setTitleDraftById((prev) => ({
                                ...prev,
                                [task.id]: nextTitle,
                              }));
                              const dup =
                                Boolean(nextTitle.trim()) &&
                                isDuplicateQuestTitle(tasks, nextTitle, task.id);
                              setTitleErrorById((prev) => {
                                if (dup) return { ...prev, [task.id]: t('quests.nameUsed') };
                                if (!prev[task.id]) return prev;
                                const next = { ...prev };
                                delete next[task.id];
                                return next;
                              });
                            }}
                            onTimeDraftChange={(nextTime) => {
                              setTimeDraftById((prev) => ({
                                ...prev,
                                [task.id]: nextTime,
                              }));
                            }}
                            onTimeCommit={(nextTime) => commitReminderTime(task.id, nextTime)}
                            onPointsDraftChange={(nextPoints) => {
                              setPointsDraftById((prev) => ({
                                ...prev,
                                [task.id]: nextPoints,
                              }));
                            }}
                            onPointsCommit={(raw, rem) => commitPoints(task, raw, rem)}
                            onEstimateDraftChange={(nextEstimate) => {
                              setEstimateDraftById((prev) => ({
                                ...prev,
                                [task.id]: nextEstimate,
                              }));
                            }}
                            onEstimateCommit={(raw) => commitEstimate(task, raw)}
                            onPatchTask={(patch) => patchTask(task.id, patch)}
                            onPatchAssignees={(nextIds) => patchAssignees(task, nextIds)}
                            onSuggest={() => {
                              const currentTitle =
                                (titleDraftById[task.id] ?? task.title).trim() || task.title;
                              void (async () => {
                                setSuggestBusyId(task.id);
                                try {
                                  const remaining = Math.max(
                                    1,
                                    Math.floor(parentPointsRemainingForTask(task))
                                  );
                                  const suggestion = await suggestQuestFromTitle(currentTitle, {
                                    llm: createCoachLlmProvider(),
                                    maxPoints: remaining,
                                    locale,
                                  });
                                  patchTask(task.id, {
                                    title: suggestion.title,
                                    category: suggestion.category as TaskCategory,
                                    basePoints: suggestion.basePoints,
                                    estimateDurationMinutes: suggestion.estimateDurationMinutes,
                                    reminderTime: suggestion.reminderTime,
                                  });
                                  setTitleDraftById((prev) => ({
                                    ...prev,
                                    [task.id]: suggestion.title,
                                  }));
                                  setPointsDraftById((prev) => {
                                    const next = { ...prev };
                                    delete next[task.id];
                                    return next;
                                  });
                                  setEstimateDraftById((prev) => {
                                    const next = { ...prev };
                                    delete next[task.id];
                                    return next;
                                  });
                                  setTimeDraftById((prev) => {
                                    const next = { ...prev };
                                    delete next[task.id];
                                    return next;
                                  });
                                } finally {
                                  setSuggestBusyId(null);
                                }
                              })();
                            }}
                            onOpenAdventureArt={onOpenAdventureArt}
                            onOpenVoiceNote={() =>
                              navigate(`/voice-record?taskId=${encodeURIComponent(task.id)}`)
                            }
                            onRemoveVoiceNote={() =>
                              patchTask(task.id, {
                                hasVoiceNote: false,
                                voiceNoteId: undefined,
                                voiceCdnUrl: undefined,
                              })
                            }
                            onSave={() => handleSaveQuest(task.id)}
                            onCancel={() => finishEditingQuest(task.id)}
                            onDelete={() => handleDelete(task)}
                          />
                        ) : null}
                      </div>
                    </SwipeToDelete>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
