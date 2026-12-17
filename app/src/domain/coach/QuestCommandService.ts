/**
 * @file QuestCommandService.ts
 * @description Natural-language (voice & text) parser for creating, editing,
 * pausing/resuming, and deleting quests. Always returns structured preview actions
 * for 1-tap parent confirmation (never silent-mutates or silent-deletes).
 */

import type { ChildProfile } from '../entities/ChildProfile.js';
import {
  ALL_WEEKDAYS,
  type TaskCategory,
  type TaskDefinition,
  type WeekdayIndex,
} from '../entities/ChoreTask.js';
import type { ILlmProvider } from '../ports/ILlmProvider.js';
import type { AppLocale } from '../../i18n/preference.js';
import {
  coachLlmConfigFromEnv,
  type OpenAiCompatibleConfig,
} from '../../adapters/ai/OpenAiCompatibleAdapter.js';
import { beginAiTraffic } from '../../adapters/ai/aiTraffic.js';
import { FakeLlmAdapter } from '../../adapters/ai/FakeLlmAdapter.js';
import { suggestQuestFromTitleRules } from './QuestSuggestService.js';

export type QuestCommandActionKind = 'create' | 'edit' | 'delete' | 'toggle_active';

export interface ParsedQuestAction {
  id: string;
  kind: QuestCommandActionKind;
  targetQuestId?: string;
  title?: string;
  category?: TaskCategory;
  reminderTime?: string;
  repeatWeekdays?: WeekdayIndex[];
  basePoints?: number;
  estimateDurationMinutes?: number;
  assignedChildIds?: string[];
  isActive?: boolean;
  summary: string;
  /** True on `create` when the household has multiple kids and none were matched. */
  ambiguousChildren?: boolean;
}

export interface QuestCommandContext {
  children: ChildProfile[];
  existingQuests: TaskDefinition[];
  locale: AppLocale;
  defaultChildIds?: string[];
  maxPoints?: number;
}

export interface QuestCommandParseResult {
  transcript: string;
  actions: ParsedQuestAction[];
  clarification?: string;
  source: 'gemini-audio' | 'gemini-text' | 'rules';
}

export type QuestVoiceErrorCode = 'not-configured' | 'quota' | 'network' | 'bad-response';

export class QuestVoiceError extends Error {
  constructor(
    public readonly code: QuestVoiceErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'QuestVoiceError';
  }
}

const VALID_CATEGORIES = new Set<TaskCategory>([
  'HYGIENE',
  'NUTRITION',
  'RESPONSIBILITY',
  'ACADEMIC',
  'CUSTOM',
]);

const VALID_KINDS = new Set<QuestCommandActionKind>([
  'create',
  'edit',
  'delete',
  'toggle_active',
]);

function nextActionId(index: number): string {
  return `qcmd-${Date.now().toString(36)}-${index}`;
}

function getEligibleChildren(children: ChildProfile[]): ChildProfile[] {
  const linked = children.filter((c) => Boolean(c.questBandUid));
  return linked.length > 0 ? linked : children;
}

function normalizeWeekdays(raw: unknown): WeekdayIndex[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<WeekdayIndex>();
  const out: WeekdayIndex[] = [];
  for (const item of raw) {
    const n = typeof item === 'number' ? item : Number(item);
    if (!Number.isInteger(n) || n < 0 || n > 6) continue;
    const day = n as WeekdayIndex;
    if (seen.has(day)) continue;
    seen.add(day);
    out.push(day);
  }
  out.sort((a, b) => a - b);
  return out;
}

function normalizeTime(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match) return undefined;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return undefined;
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function capitalizeTitle(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function resolveAssigneesForCreate(
  rawIds: unknown,
  ctx: QuestCommandContext
): { assignedChildIds: string[]; ambiguousChildren: boolean } {
  const eligible = getEligibleChildren(ctx.children);
  const eligibleIds = new Set(eligible.map((c) => c.id));
  const filtered = Array.isArray(rawIds)
    ? Array.from(
        new Set(
          rawIds.filter((id): id is string => typeof id === 'string' && eligibleIds.has(id))
        )
      )
    : [];

  if (filtered.length > 0) {
    return { assignedChildIds: filtered, ambiguousChildren: false };
  }
  if (eligible.length === 1) {
    return { assignedChildIds: [eligible[0]!.id], ambiguousChildren: false };
  }
  const fallbackDefaults = (ctx.defaultChildIds ?? []).filter((id) => eligibleIds.has(id));
  if (fallbackDefaults.length > 0) {
    return { assignedChildIds: fallbackDefaults, ambiguousChildren: false };
  }
  return {
    assignedChildIds: [],
    ambiguousChildren: eligible.length > 1,
  };
}

/**
 * Strictly validate and sanitize raw LLM/gateway JSON into safe UI preview actions.
 * Drops hallucinated quest/child IDs and fills safe defaults for creates.
 */
export function sanitizeParsedCommandPayload(
  raw: unknown,
  ctx: QuestCommandContext,
  fallbackTranscript: string,
  source: QuestCommandParseResult['source']
): QuestCommandParseResult {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const transcript =
    typeof obj.transcript === 'string' && obj.transcript.trim()
      ? obj.transcript.trim()
      : fallbackTranscript.trim();
  const clarification =
    typeof obj.clarification === 'string' && obj.clarification.trim()
      ? obj.clarification.trim().slice(0, 240)
      : undefined;

  const maxPoints =
    typeof ctx.maxPoints === 'number' && Number.isFinite(ctx.maxPoints) && ctx.maxPoints > 0
      ? Math.floor(ctx.maxPoints)
      : 100000;

  const questMap = new Map(ctx.existingQuests.map((q) => [q.id, q]));
  const eligibleIds = new Set(getEligibleChildren(ctx.children).map((c) => c.id));

  const rawActions = Array.isArray(obj.actions) ? obj.actions : [];
  const actions: ParsedQuestAction[] = [];

  rawActions.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const row = item as Record<string, unknown>;
    const kind = row.kind as QuestCommandActionKind;
    if (!VALID_KINDS.has(kind)) return;

    if (kind === 'create') {
      const rawTitle = typeof row.title === 'string' ? capitalizeTitle(row.title) : '';
      if (!rawTitle) return;
      const suggestions = suggestQuestFromTitleRules(rawTitle, maxPoints);
      const category = VALID_CATEGORIES.has(row.category as TaskCategory)
        ? (row.category as TaskCategory)
        : (suggestions.category as TaskCategory);
      const reminderTime = normalizeTime(row.reminderTime) ?? suggestions.reminderTime;
      const repeatWeekdays = normalizeWeekdays(row.repeatWeekdays) ?? [...ALL_WEEKDAYS];
      const parsedPoints =
        typeof row.basePoints === 'number' && Number.isFinite(row.basePoints)
          ? Math.max(1, Math.min(maxPoints, Math.round(row.basePoints)))
          : suggestions.basePoints;
      const parsedMinutes =
        typeof row.estimateDurationMinutes === 'number' &&
        Number.isFinite(row.estimateDurationMinutes)
          ? Math.max(1, Math.min(240, Math.round(row.estimateDurationMinutes)))
          : suggestions.estimateDurationMinutes;
      const { assignedChildIds, ambiguousChildren } = resolveAssigneesForCreate(
        row.assignedChildIds,
        ctx
      );
      const summary =
        typeof row.summary === 'string' && row.summary.trim()
          ? row.summary.trim().slice(0, 140)
          : `${rawTitle} · ${reminderTime}`;

      actions.push({
        id: nextActionId(idx),
        kind: 'create',
        title: rawTitle.slice(0, 80),
        category,
        reminderTime,
        repeatWeekdays,
        basePoints: parsedPoints,
        estimateDurationMinutes: parsedMinutes,
        assignedChildIds,
        summary,
        ambiguousChildren,
      });
      return;
    }

    const targetQuestId =
      typeof row.targetQuestId === 'string' ? row.targetQuestId.trim() : '';
    const target = questMap.get(targetQuestId);
    if (!target) return;

    if (kind === 'delete') {
      const summary =
        typeof row.summary === 'string' && row.summary.trim()
          ? row.summary.trim().slice(0, 140)
          : target.title;
      actions.push({
        id: nextActionId(idx),
        kind: 'delete',
        targetQuestId: target.id,
        title: target.title,
        summary,
      });
      return;
    }

    if (kind === 'toggle_active') {
      const nextActive =
        typeof row.isActive === 'boolean' ? row.isActive : target.isActive === false;
      const summary =
        typeof row.summary === 'string' && row.summary.trim()
          ? row.summary.trim().slice(0, 140)
          : target.title;
      actions.push({
        id: nextActionId(idx),
        kind: 'toggle_active',
        targetQuestId: target.id,
        title: target.title,
        isActive: nextActive,
        summary,
      });
      return;
    }

    // kind === 'edit'
    const nextTitle =
      typeof row.title === 'string' && capitalizeTitle(row.title)
        ? capitalizeTitle(row.title).slice(0, 80)
        : undefined;
    const reminderTime = normalizeTime(row.reminderTime);
    const repeatWeekdays = normalizeWeekdays(row.repeatWeekdays);
    const basePoints =
      typeof row.basePoints === 'number' && Number.isFinite(row.basePoints)
        ? Math.max(1, Math.min(maxPoints, Math.round(row.basePoints)))
        : undefined;
    const estimateDurationMinutes =
      typeof row.estimateDurationMinutes === 'number' &&
      Number.isFinite(row.estimateDurationMinutes)
        ? Math.max(1, Math.min(240, Math.round(row.estimateDurationMinutes)))
        : undefined;
    const filteredAssignees = Array.isArray(row.assignedChildIds)
      ? Array.from(
          new Set(
            row.assignedChildIds.filter(
              (id): id is string => typeof id === 'string' && eligibleIds.has(id)
            )
          )
        )
      : undefined;
    const assignedChildIds =
      filteredAssignees && filteredAssignees.length > 0 ? filteredAssignees : undefined;
    const isActive = typeof row.isActive === 'boolean' ? row.isActive : undefined;

    if (
      nextTitle === undefined &&
      reminderTime === undefined &&
      repeatWeekdays === undefined &&
      basePoints === undefined &&
      estimateDurationMinutes === undefined &&
      assignedChildIds === undefined &&
      isActive === undefined
    ) {
      return;
    }

    const summary =
      typeof row.summary === 'string' && row.summary.trim()
        ? row.summary.trim().slice(0, 140)
        : nextTitle ?? target.title;

    actions.push({
      id: nextActionId(idx),
      kind: 'edit',
      targetQuestId: target.id,
      ...(nextTitle ? { title: nextTitle } : {}),
      ...(reminderTime ? { reminderTime } : {}),
      ...(repeatWeekdays !== undefined ? { repeatWeekdays } : {}),
      ...(basePoints !== undefined ? { basePoints } : {}),
      ...(estimateDurationMinutes !== undefined ? { estimateDurationMinutes } : {}),
      ...(assignedChildIds ? { assignedChildIds } : {}),
      ...(isActive !== undefined ? { isActive } : {}),
      summary,
    });
  });

  const fallbackClarification =
    actions.length === 0
      ? clarification ||
        (ctx.locale === 'vi'
          ? 'Chưa rõ yêu cầu. Thử nói ví dụ: "Thêm nhiệm vụ đánh răng cho Leo lúc 7:30 sáng" hoặc "Xóa nhiệm vụ dọn giường".'
          : 'I could not match a quest action. Try "Add brush teeth for Leo at 7:30 am" or "Delete make bed".')
      : clarification;

  return {
    transcript,
    actions,
    ...(fallbackClarification ? { clarification: fallbackClarification } : {}),
    source,
  };
}

// ---------------------------------------------------------------------------
// Offline deterministic rules parser (EN + VI)
// ---------------------------------------------------------------------------

function foldText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractTime(rawText: string): { time?: string; matched?: RegExp } {
  const folded = foldText(rawText);

  // 7:30 am / 7:30pm / 5pm / 5 pm
  const ampm = /\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i;
  const mAmpm = ampm.exec(folded);
  if (mAmpm) {
    let hour = Number(mAmpm[1]);
    const minute = mAmpm[2] ? Number(mAmpm[2]) : 0;
    const isPm = mAmpm[3]!.startsWith('p');
    if (hour >= 1 && hour <= 12 && minute >= 0 && minute <= 59) {
      if (isPm && hour !== 12) hour += 12;
      if (!isPm && hour === 12) hour = 0;
      return {
        time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
        matched: /\b(?:at|luc|lúc|vao|vào)?\s*\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b/i,
      };
    }
  }

  // Vietnamese: 7h30, 7h, 7 gio 30 sang/chieu/toi
  const viClock =
    /\b(\d{1,2})\s*(?:h|gio)\s*(\d{1,2})?\s*(sang|trua|chieu|toi|dem)?\b/i;
  const mVi = viClock.exec(folded);
  if (mVi) {
    let hour = Number(mVi[1]);
    const minute = mVi[2] ? Number(mVi[2]) : 0;
    const period = mVi[3];
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      if ((period === 'chieu' || period === 'toi' || period === 'dem') && hour < 12) {
        hour += 12;
      } else if (period === 'sang' && hour === 12) {
        hour = 0;
      }
      return {
        time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
        matched: /\b(?:luc|lúc|vao|vào)?\s*\d{1,2}\s*(?:h|gio|giờ)\s*\d{0,2}\s*(?:sang|sáng|trua|trưa|chieu|chiều|toi|tối|dem|đêm)?\b/i,
      };
    }
  }

  // 24-hour HH:mm (e.g. 17:30 or 07:30)
  const hhmm = /\b(\d{1,2}):(\d{2})\b/;
  const m24 = hhmm.exec(folded);
  if (m24) {
    const hour = Number(m24[1]);
    const minute = Number(m24[2]);
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      return {
        time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
        matched: /\b(?:at|luc|lúc|vao|vào)?\s*\d{1,2}:\d{2}\b/i,
      };
    }
  }

  // Natural period phrases
  if (/\b(bedtime|before bed|truoc khi ngu|di ngu)\b/i.test(folded)) {
    return { time: '20:00', matched: /\b(?:at|luc|lúc)?\s*(?:bedtime|before bed|truoc khi ngu|trước khi ngủ|di ngu|đi ngủ)\b/i };
  }
  if (/\b(after school|tan hoc|di hoc ve)\b/i.test(folded)) {
    return { time: '16:00', matched: /\b(?:after school|tan hoc|tan học|di hoc ve|đi học về)\b/i };
  }
  if (/\b(in the morning|every morning|buoi sang|moi sang)\b/i.test(folded)) {
    return { time: '07:30', matched: /\b(?:in the morning|every morning|buoi sang|buổi sáng|moi sang|mỗi sáng)\b/i };
  }
  if (/\b(in the afternoon|every afternoon|buoi chieu|moi chieu)\b/i.test(folded)) {
    return { time: '16:00', matched: /\b(?:in the afternoon|every afternoon|buoi chieu|buổi chiều|moi chieu|mỗi chiều)\b/i };
  }
  if (/\b(in the evening|every evening|at night|buoi toi|moi toi)\b/i.test(folded)) {
    return { time: '18:30', matched: /\b(?:in the evening|every evening|at night|buoi toi|buổi tối|moi toi|mỗi tối)\b/i };
  }

  return {};
}

function extractRepeatWeekdays(rawText: string): WeekdayIndex[] | undefined {
  const folded = foldText(rawText);

  if (/\b(every day|everyday|daily|moi ngay|hang ngay|ngay nao cung)\b/.test(folded)) {
    return [...ALL_WEEKDAYS];
  }
  if (/\b(weekdays|weekday|school days|school nights|ngay thuong|trong tuan)\b/.test(folded)) {
    return [0, 1, 2, 3, 4];
  }
  if (/\b(weekends|weekend|cuoi tuan)\b/.test(folded)) {
    return [5, 6];
  }
  if (/\b(once|one time|one-shot|just today|today only|tomorrow|mot lan|hom nay|ngay mai)\b/.test(folded)) {
    return [];
  }

  const dayPatterns: Array<[RegExp, WeekdayIndex]> = [
    [/\b(mon|monday|mondays|thu 2|thu hai|t2)\b/, 0],
    [/\b(tue|tues|tuesday|tuesdays|thu 3|thu ba|t3)\b/, 1],
    [/\b(wed|wednesday|wednesdays|thu 4|thu tu|t4)\b/, 2],
    [/\b(thu|thur|thurs|thursday|thursdays|thu 5|thu nam|t5)\b/, 3],
    [/\b(fri|friday|fridays|thu 6|thu sau|t6)\b/, 4],
    [/\b(sat|saturday|saturdays|thu 7|thu bay|t7)\b/, 5],
    [/\b(sun|sunday|sundays|chu nhat|cn)\b/, 6],
  ];

  const found: WeekdayIndex[] = [];
  for (const [re, idx] of dayPatterns) {
    if (re.test(folded)) found.push(idx);
  }
  if (found.length > 0) {
    return Array.from(new Set(found)).sort((a, b) => a - b);
  }
  return undefined;
}

function extractPoints(rawText: string): number | undefined {
  const folded = foldText(rawText);
  const m = /\b(\d{1,5})\s*(?:pts?|points?|diem)\b/i.exec(folded);
  if (!m) return undefined;
  const val = Number(m[1]);
  return Number.isFinite(val) && val > 0 ? val : undefined;
}

function extractMinutes(rawText: string): number | undefined {
  const folded = foldText(rawText);
  const m = /\b(\d{1,3})\s*(?:mins?|minutes?|phut)\b/i.exec(folded);
  if (!m) return undefined;
  const val = Number(m[1]);
  return Number.isFinite(val) && val >= 1 && val <= 240 ? val : undefined;
}

function extractMatchedChildren(
  rawText: string,
  children: ChildProfile[]
): { childIds: string[]; matchedExplicitly: boolean } {
  const eligible = getEligibleChildren(children);
  const folded = foldText(rawText);

  if (
    /\b(both|both kids|everyone|all kids|every kid|all children|ca hai|tat ca|moi nguoi|cac con|2 be|hai be)\b/.test(
      folded
    )
  ) {
    return {
      childIds: eligible.map((c) => c.id),
      matchedExplicitly: eligible.length > 0,
    };
  }

  const matched: string[] = [];
  for (const child of eligible) {
    const nick = foldText(child.localNickname);
    if (!nick) continue;
    const re = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(nick)}(?:$|[^a-z0-9])`, 'i');
    if (re.test(folded)) matched.push(child.id);
  }
  return {
    childIds: matched,
    matchedExplicitly: matched.length > 0,
  };
}

function detectClauseIntent(folded: string): QuestCommandActionKind {
  if (
    /^(?:please\s+|hay\s+|vui long\s+)?(?:delete|remove|drop|clear|cancel|xoa|bo|go)\b/.test(
      folded
    ) ||
    /\b(?:delete|remove|xoa|bo|go)\s+(?:the\s+)?(?:quest|nhiem vu|task)\b/.test(folded)
  ) {
    return 'delete';
  }
  if (/^(?:please\s+)?(?:pause|disable|turn off|tam dung|tat)\b/.test(folded)) {
    return 'toggle_active';
  }
  if (/^(?:please\s+)?(?:resume|enable|unpause|turn on|bat|tiep tuc)\b/.test(folded)) {
    return 'toggle_active';
  }
  if (
    /^(?:please\s+)?(?:change|edit|move|rename|update|reschedule|doi|sua|chuyen)\b/.test(
      folded
    )
  ) {
    return 'edit';
  }
  return 'create';
}

function splitCommandClauses(transcript: string): string[] {
  const trimmed = transcript.trim();
  if (!trimmed) return [];
  const rawParts = trimmed
    .split(/\s*(?:;|\band\b|\bvà\b|\bva\b)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);

  if (rawParts.length <= 1) return [trimmed];

  const verbStart =
    /^(?:add|create|new|remind|give|make|delete|remove|drop|pause|resume|change|edit|move|rename|them|tao|nhac|xoa|bo|tam dung|bat|doi|sua)\b/i;

  const merged: string[] = [rawParts[0]!];
  for (let i = 1; i < rawParts.length; i++) {
    const prev = merged[merged.length - 1]!;
    const cur = rawParts[i]!;
    const curFolded = foldText(cur);
    const prevFolded = foldText(prev);

    const curStartsWithVerb = verbStart.test(curFolded);
    const bothHaveTime = Boolean(extractTime(prev).time && extractTime(cur).time);
    const prevEndsWithPrep = /\b(?:for|to|cho|cua)\s+[a-z0-9]+$/i.test(prevFolded);

    if (!prevEndsWithPrep && (curStartsWithVerb || bothHaveTime)) {
      merged.push(cur);
    } else {
      merged[merged.length - 1] = `${prev} and ${cur}`;
    }
  }
  return merged;
}

function stripDecoratorsForTitle(
  rawClause: string,
  children: ChildProfile[]
): string {
  let cleaned = rawClause.trim();

  // Strip leading intent verbs
  cleaned = cleaned.replace(
    /^(?:please\s+|can you\s+|hãy\s+|vui lòng\s+)?(?:add|create|make|new|set up|remind|give)\s+(?:a\s+)?(?:new\s+)?(?:daily\s+)?(?:quest|task|chore|reminder)?\s*/i,
    ''
  );
  cleaned = cleaned.replace(
    /^(?:thêm|tạo|đặt|nhắc|giao)\s+(?:một\s+)?(?:nhiệm vụ\s+)?(?:mới\s+)?/i,
    ''
  );

  // Strip "for <child>" / "<child> to" / "<child1> and <child2>" / "cho <child>"
  const nickAlts = children
    .map((c) => c.localNickname.trim())
    .filter(Boolean)
    .map((n) => escapeRegExp(n));
  if (nickAlts.length > 0) {
    const anyNick = `(?:${nickAlts.join('|')})`;
    cleaned = cleaned.replace(
      new RegExp(
        `\\b(?:for|cho|của)\\s+${anyNick}(?:\\s*(?:,|and|và)\\s*${anyNick})*\\b`,
        'giu'
      ),
      ' '
    );
    cleaned = cleaned.replace(
      new RegExp(
        `^\\s*${anyNick}(?:'s|s')?(?:\\s*(?:,|and|và)\\s*${anyNick})*\\s+(?:to\\s+)?`,
        'iu'
      ),
      ' '
    );
    cleaned = cleaned.replace(new RegExp(`\\b${anyNick}\\s+to\\b`, 'giu'), ' ');
  }

  cleaned = cleaned.replace(
    /\b(?:for\s+)?(?:both(?:\s+kids)?|everyone|all\s+(?:kids|children)|cả\s+hai|tất\s+cả|mọi\s+người)\b/giu,
    ' '
  );
  cleaned = cleaned.replace(/^(?:to|để)\s+/i, '');

  // Strip points & duration
  cleaned = cleaned.replace(/\b(?:for|worth|with|với)?\s*\d{1,5}\s*(?:pts?|points?|điểm)\b/giu, ' ');
  cleaned = cleaned.replace(/\b(?:for|taking|in|trong)?\s*\d{1,3}\s*(?:mins?|minutes?|phút)\b/giu, ' ');

  // Strip repeat phrases
  cleaned = cleaned.replace(
    /\b(?:on\s+|vào\s+)?(?:every\s*day|everyday|daily|weekdays?|weekends?|school\s+days?|once|one\s+time|just\s+today|today|tomorrow|mỗi\s+ngày|hàng\s+ngày|ngày\s+thường|cuối\s+tuần|một\s+lần|hôm\s+nay|ngày\s+mai)\b/giu,
    ' '
  );
  cleaned = cleaned.replace(
    /\b(?:on\s+|vào\s+)?(?:mon(?:day)?s?|tue(?:sday)?s?|wed(?:nesday)?s?|thu(?:rsday)?s?|fri(?:day)?s?|sat(?:urday)?s?|sun(?:day)?s?|thứ\s*(?:2|3|4|5|6|7|hai|ba|tư|năm|sáu|bảy)|chủ\s+nhật)(?:\s*,?\s*(?:and\s+)?(?:mon(?:day)?s?|tue(?:sday)?s?|wed(?:nesday)?s?|thu(?:rsday)?s?|fri(?:day)?s?|sat(?:urday)?s?|sun(?:day)?s?|thứ\s*(?:2|3|4|5|6|7|hai|ba|tư|năm|sáu|bảy)|chủ\s+nhật))*\b/giu,
    ' '
  );

  // Strip time phrases
  cleaned = cleaned.replace(
    /\b(?:at|around|by|lúc|vào)?\s*\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b/giu,
    ' '
  );
  cleaned = cleaned.replace(
    /\b(?:lúc|vào)?\s*\d{1,2}\s*(?:h|giờ)\s*\d{0,2}\s*(?:sáng|trưa|chiều|tối|đêm)?\b/giu,
    ' '
  );
  cleaned = cleaned.replace(/\b(?:at|around|by|lúc|vào)?\s*\d{1,2}:\d{2}\b/giu, ' ');
  cleaned = cleaned.replace(
    /\b(?:in\s+the\s+(?:morning|afternoon|evening)|every\s+(?:morning|afternoon|evening)|at\s+night|at\s+bedtime|before\s+bed|bedtime|after\s+school|buổi\s+(?:sáng|chiều|tối)|mỗi\s+(?:sáng|chiều|tối)|đi\s+ngủ|trước\s+khi\s+ngủ|tan\s+học)\b/giu,
    ' '
  );

  cleaned = cleaned
    .replace(/\b(?:quest|task|chore|nhiệm vụ)\b/giu, ' ')
    .replace(/\s+(?:at|for|on|to|in|lúc|vào|cho)\s*$/iu, '')
    .replace(/^[\s,.;:–-]+|[\s,.;:–-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return capitalizeTitle(cleaned);
}

function findMatchingQuests(
  clause: string,
  childFilterIds: string[],
  existingQuests: TaskDefinition[],
  children: ChildProfile[]
): TaskDefinition[] {
  const foldedClause = foldText(clause);

  // Explicit "delete all quests"
  if (/\b(all quests|every quest|tat ca nhiem vu|het nhiem vu)\b/.test(foldedClause)) {
    return childFilterIds.length > 0
      ? existingQuests.filter((q) => q.assignedChildIds.some((id) => childFilterIds.includes(id)))
      : existingQuests;
  }

  let needle = foldedClause
    .replace(
      /^(?:please\s+|hay\s+)?(?:delete|remove|drop|clear|cancel|pause|resume|disable|enable|turn\s+off|turn\s+on|change|edit|move|rename|update|reschedule|xoa|bo|go|tam\s+dung|tat|bat|tiep\s+tuc|doi|sua|chuyen)\s+/,
      ''
    )
    .replace(/\b(?:the\s+)?(?:quest|task|chore|nhiem vu)\b/g, ' ')
    .replace(/\b(?:to|into|thanh|sang|luc|at)\s+\d.*$/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  for (const c of children) {
    const nick = foldText(c.localNickname);
    if (!nick) continue;
    needle = needle
      .replace(new RegExp(`\\b(?:for|cho|cua|of)\\s+${escapeRegExp(nick)}\\b`, 'g'), ' ')
      .replace(new RegExp(`\\b${escapeRegExp(nick)}(?:'s|s')?\\b`, 'g'), ' ');
  }
  needle = needle.replace(/\s+/g, ' ').trim();
  const needleTokens = new Set(
    needle.split(/\s+/).filter((w) => w.length >= 2 && !['for', 'the', 'cho', 'and', 'va'].includes(w))
  );

  let bestScore = 0;
  let scored: Array<{ quest: TaskDefinition; score: number }> = [];

  for (const q of existingQuests) {
    if (
      childFilterIds.length > 0 &&
      !q.assignedChildIds.some((id) => childFilterIds.includes(id))
    ) {
      continue;
    }
    const qTitle = foldText(q.title);
    let score = 0;
    if (needle && qTitle === needle) {
      score = 100;
    } else if (needle && (qTitle.includes(needle) || needle.includes(qTitle))) {
      score = 70;
    } else if (needleTokens.size > 0) {
      const qTokens = qTitle.split(/\s+/).filter((w) => w.length >= 2);
      let hits = 0;
      for (const qt of qTokens) {
        if (needleTokens.has(qt)) hits += 1;
      }
      if (hits > 0) {
        score = Math.round((hits / Math.max(qTokens.length, 1)) * 60);
      }
    }
    if (score > 0) {
      scored.push({ quest: q, score });
      if (score > bestScore) bestScore = score;
    }
  }

  if (bestScore < 20) return [];
  // Keep top matches within close range if plural ("delete brush teeth" might hit 1 or multiple if similar)
  return scored
    .filter((s) => s.score >= Math.max(20, bestScore - 15))
    .sort((a, b) => b.score - a.score)
    .map((s) => s.quest)
    .slice(0, 1);
}

/**
 * Deterministic offline EN/VI parser for quick text & fallback voice transcripts.
 */
export function parseQuestCommandRules(
  transcript: string,
  ctx: QuestCommandContext
): QuestCommandParseResult {
  const cleanTranscript = transcript.trim();
  if (!cleanTranscript) {
    return {
      transcript: '',
      actions: [],
      clarification:
        ctx.locale === 'vi'
          ? 'Hãy nói hoặc gõ tên nhiệm vụ bạn muốn tạo hoặc xóa.'
          : 'Speak or type a quest command to get started.',
      source: 'rules',
    };
  }

  const maxPoints =
    typeof ctx.maxPoints === 'number' && Number.isFinite(ctx.maxPoints) && ctx.maxPoints > 0
      ? Math.floor(ctx.maxPoints)
      : 100000;

  const clauses = splitCommandClauses(cleanTranscript);
  const actions: ParsedQuestAction[] = [];

  clauses.forEach((clause, idx) => {
    const folded = foldText(clause);
    const intent = detectClauseIntent(folded);
    const { childIds, matchedExplicitly } = extractMatchedChildren(clause, ctx.children);
    const timeInfo = extractTime(clause);
    const repeat = extractRepeatWeekdays(clause);
    const points = extractPoints(clause);
    const minutes = extractMinutes(clause);

    if (intent === 'delete') {
      const matches = findMatchingQuests(
        clause,
        matchedExplicitly ? childIds : [],
        ctx.existingQuests,
        ctx.children
      );
      for (const target of matches) {
        actions.push({
          id: nextActionId(actions.length + idx),
          kind: 'delete',
          targetQuestId: target.id,
          title: target.title,
          summary:
            ctx.locale === 'vi' ? `Xóa "${target.title}"` : `Delete "${target.title}"`,
        });
      }
      return;
    }

    if (intent === 'toggle_active') {
      const nextActive = !/\b(pause|disable|turn off|tam dung|tat)\b/.test(folded);
      const matches = findMatchingQuests(
        clause,
        matchedExplicitly ? childIds : [],
        ctx.existingQuests,
        ctx.children
      );
      for (const target of matches) {
        actions.push({
          id: nextActionId(actions.length + idx),
          kind: 'toggle_active',
          targetQuestId: target.id,
          title: target.title,
          isActive: nextActive,
          summary: nextActive
            ? ctx.locale === 'vi'
              ? `Tiếp tục "${target.title}"`
              : `Resume "${target.title}"`
            : ctx.locale === 'vi'
              ? `Tạm dừng "${target.title}"`
              : `Pause "${target.title}"`,
        });
      }
      return;
    }

    if (intent === 'edit') {
      const matches = findMatchingQuests(
        clause,
        matchedExplicitly ? childIds : [],
        ctx.existingQuests,
        ctx.children
      );
      const target = matches[0];
      if (!target) return;

      const renameMatch = /\b(?:rename|doi ten)\s+.+?\s+(?:to|thanh)\s+(.+)$/i.exec(clause);
      const nextTitle = renameMatch?.[1] ? capitalizeTitle(renameMatch[1]) : undefined;
      const clampedPoints =
        points !== undefined ? Math.max(1, Math.min(maxPoints, points)) : undefined;

      if (
        !nextTitle &&
        !timeInfo.time &&
        repeat === undefined &&
        clampedPoints === undefined &&
        minutes === undefined &&
        !matchedExplicitly
      ) {
        return;
      }

      actions.push({
        id: nextActionId(actions.length + idx),
        kind: 'edit',
        targetQuestId: target.id,
        ...(nextTitle ? { title: nextTitle } : {}),
        ...(timeInfo.time ? { reminderTime: timeInfo.time } : {}),
        ...(repeat !== undefined ? { repeatWeekdays: repeat } : {}),
        ...(clampedPoints !== undefined ? { basePoints: clampedPoints } : {}),
        ...(minutes !== undefined ? { estimateDurationMinutes: minutes } : {}),
        ...(matchedExplicitly ? { assignedChildIds: childIds } : {}),
        summary:
          ctx.locale === 'vi'
            ? `Cập nhật "${target.title}"`
            : `Update "${target.title}"`,
      });
      return;
    }

    // intent === 'create'
    const title = stripDecoratorsForTitle(clause, ctx.children);
    if (!title) return;
    const suggested = suggestQuestFromTitleRules(title, maxPoints);
    const { assignedChildIds, ambiguousChildren } = resolveAssigneesForCreate(
      matchedExplicitly ? childIds : [],
      ctx
    );
    const reminderTime = timeInfo.time ?? suggested.reminderTime;
    const repeatWeekdays = repeat ?? [...ALL_WEEKDAYS];
    const basePoints =
      points !== undefined ? Math.max(1, Math.min(maxPoints, points)) : suggested.basePoints;
    const estimateDurationMinutes = minutes ?? suggested.estimateDurationMinutes;

    actions.push({
      id: nextActionId(actions.length + idx),
      kind: 'create',
      title: title.slice(0, 80),
      category: suggested.category as TaskCategory,
      reminderTime,
      repeatWeekdays,
      basePoints,
      estimateDurationMinutes,
      assignedChildIds,
      summary: `${title} · ${reminderTime} · ${basePoints} pts`,
      ambiguousChildren,
    });
  });

  return {
    transcript: cleanTranscript,
    actions,
    ...(actions.length === 0
      ? {
          clarification:
            ctx.locale === 'vi'
              ? 'Không tìm thấy nhiệm vụ phù hợp. Hãy nói tên nhiệm vụ hoặc thử "Thêm đánh răng lúc 7:30 sáng".'
              : 'Could not match that command. Try "Add brush teeth for Leo at 7:30 am" or "Delete make bed".',
        }
      : {}),
    source: 'rules',
  };
}

// ---------------------------------------------------------------------------
// Hybrid Gateway + LLM + Rules orchestration
// ---------------------------------------------------------------------------

export function resolveQuestCommandUrl(baseUrl: string): string {
  const cleaned = baseUrl
    .trim()
    .replace(/\/chat\/completions\/?$/i, '')
    .replace(/\/$/, '');
  return `${cleaned}/quest-command`;
}

function buildGatewayContextPayload(ctx: QuestCommandContext) {
  const maxPoints =
    typeof ctx.maxPoints === 'number' && Number.isFinite(ctx.maxPoints) && ctx.maxPoints > 0
      ? Math.floor(ctx.maxPoints)
      : 100000;
  return {
    locale: ctx.locale,
    maxPoints,
    children: getEligibleChildren(ctx.children).map((c) => ({
      id: c.id,
      name: c.localNickname,
    })),
    existingQuests: ctx.existingQuests.slice(0, 40).map((q) => ({
      id: q.id,
      title: q.title,
      reminderTime: q.reminderTime,
      assignedChildIds: q.assignedChildIds,
      basePoints: q.basePoints,
      estimateDurationMinutes: q.estimateDurationMinutes,
      repeatWeekdays: q.repeatWeekdays,
      isActive: q.isActive !== false,
    })),
  };
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Parse a typed or Web Speech transcript using Gemini Gateway `/v1/quest-command`,
 * falling back to `/v1/chat/completions` on 404, then deterministic offline rules.
 */
export async function parseQuestCommandText(
  transcript: string,
  ctx: QuestCommandContext,
  opts?: {
    llm?: ILlmProvider | null;
    gatewayConfig?: OpenAiCompatibleConfig | null;
    fetchImpl?: typeof fetch;
  }
): Promise<QuestCommandParseResult> {
  const clean = transcript.trim();
  if (!clean) {
    return parseQuestCommandRules('', ctx);
  }

  const gw = opts?.gatewayConfig !== undefined ? opts.gatewayConfig : coachLlmConfigFromEnv();
  const fetchFn = opts?.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);

  if (gw?.baseUrl && gw?.apiKey && fetchFn) {
    const endTraffic = beginAiTraffic('llm', 'gemini-3.5-flash-lite');
    try {
      const res = await fetchFn(resolveQuestCommandUrl(gw.baseUrl), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${gw.apiKey}`,
        },
        body: JSON.stringify({
          transcript: clean,
          ...buildGatewayContextPayload(ctx),
        }),
      });
      if (res.ok) {
        const json = await res.json();
        endTraffic(true);
        return sanitizeParsedCommandPayload(json, ctx, clean, 'gemini-text');
      }
      endTraffic(false, `HTTP ${res.status}`);
      if (res.status !== 404 && !opts?.llm) {
        return parseQuestCommandRules(clean, ctx);
      }
    } catch (e) {
      endTraffic(false, e instanceof Error ? e.message : 'gateway_error');
    }
  }

  const llm = opts?.llm;
  if (llm) {
    try {
      const ping = await llm.ping();
      if (ping.ok && ping.detail !== 'FakeLlmAdapter' && !(llm instanceof FakeLlmAdapter)) {
        const payload = buildGatewayContextPayload(ctx);
        const completion = await llm.complete({
          modelAlias: 'coach-fast',
          idempotencyKey: `quest-cmd-${Date.now()}`,
          temperature: 0.2,
          maxOutputTokens: 600,
          messages: [
            {
              role: 'system',
              content:
                'Parse parent quest command into strict JSON: { "transcript": string, "clarification"?: string, "actions": [{ "kind": "create"|"edit"|"delete"|"toggle_active", "targetQuestId"?: string, "title"?: string, "category"?: "HYGIENE"|"NUTRITION"|"RESPONSIBILITY"|"ACADEMIC"|"CUSTOM", "reminderTime"?: "HH:mm", "repeatWeekdays"?: number[], "basePoints"?: number, "estimateDurationMinutes"?: number, "assignedChildIds"?: string[], "isActive"?: boolean, "summary": string }] }. Match child IDs and existingQuest targetQuestId strictly from context.',
            },
            {
              role: 'user',
              content: JSON.stringify({
                transcript: clean,
                ...payload,
              }),
            },
          ],
        });
        let json = completion.json;
        if (!json) {
          try {
            json = JSON.parse(completion.text);
          } catch {
            json = undefined;
          }
        }
        if (json) {
          return sanitizeParsedCommandPayload(json, ctx, clean, 'gemini-text');
        }
      }
    } catch {
      /* fall through to deterministic rules */
    }
  }

  return parseQuestCommandRules(clean, ctx);
}

/**
 * Send recorded 16 kHz mono WAV audio directly to Gemini Gateway `/v1/quest-command`
 * (supports iOS PWA / Safari / Firefox where Web Speech API is unavailable).
 */
export async function parseQuestVoiceAudio(
  wavBytes: Uint8Array,
  ctx: QuestCommandContext,
  opts?: {
    gatewayConfig?: OpenAiCompatibleConfig | null;
    fetchImpl?: typeof fetch;
  }
): Promise<QuestCommandParseResult> {
  const gw = opts?.gatewayConfig !== undefined ? opts.gatewayConfig : coachLlmConfigFromEnv();
  const fetchFn = opts?.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);

  if (!gw?.baseUrl || !gw?.apiKey || !fetchFn) {
    throw new QuestVoiceError(
      'not-configured',
      'Voice audio understanding needs the AI gateway configured.'
    );
  }

  const endTraffic = beginAiTraffic('llm', 'gemini-3.5-flash-lite');
  try {
    const res = await fetchFn(resolveQuestCommandUrl(gw.baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${gw.apiKey}`,
      },
      body: JSON.stringify({
        audioBase64: uint8ToBase64(wavBytes),
        audioMime: 'audio/wav',
        ...buildGatewayContextPayload(ctx),
      }),
    });
    if (!res.ok) {
      endTraffic(false, `HTTP ${res.status}`);
      if (res.status === 429) {
        throw new QuestVoiceError('quota', 'AI voice quota reached.');
      }
      throw new QuestVoiceError('bad-response', `Voice gateway HTTP ${res.status}`);
    }
    const json = await res.json();
    endTraffic(true);
    return sanitizeParsedCommandPayload(json, ctx, '', 'gemini-audio');
  } catch (e) {
    endTraffic(false, e instanceof Error ? e.message : 'audio_failed');
    if (e instanceof QuestVoiceError) throw e;
    throw new QuestVoiceError(
      'network',
      e instanceof Error ? e.message : 'Could not reach voice service.'
    );
  }
}
