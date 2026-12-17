import { describe, expect, it, vi } from 'vitest';
import { ChildProfile } from '../domain/entities/ChildProfile.js';
import { normalizeTaskDefinition, type TaskDefinition } from '../domain/entities/ChoreTask.js';
import type { ILlmProvider, LlmCompletionRequest, LlmCompletionResult } from '../domain/ports/ILlmProvider.js';
import {
  QuestVoiceError,
  parseQuestCommandRules,
  parseQuestCommandText,
  parseQuestVoiceAudio,
  sanitizeParsedCommandPayload,
} from '../domain/coach/QuestCommandService.js';

function makeChild(id: string, name: string, band = '04AABBCCDDEEFF'): ChildProfile {
  return new ChildProfile({
    id,
    householdId: 'hh-1',
    localNickname: name,
    ageBracket: 'PRIMARY_6_8',
    activeHeroSlug: 'dragon',
    activeCostumeId: 0,
    currentCycleIndex: 1,
    createdAt: 1,
    questBandUid: band,
  });
}

function makeTask(id: string, title: string, time: string, assignees: string[]): TaskDefinition {
  return normalizeTaskDefinition({
    id,
    householdId: 'hh-1',
    title,
    reminderTime: time,
    assignedChildIds: assignees,
    basePoints: 50,
    estimateDurationMinutes: 15,
    repeatWeekdays: [0, 1, 2, 3, 4, 5, 6],
  });
}

describe('QuestCommandService', () => {
  const leo = makeChild('c-leo', 'Leo', '04AABBCCDDEE01');
  const mia = makeChild('c-mia', 'Mia', '04AABBCCDDEE02');
  const existing: TaskDefinition[] = [
    makeTask('q-brush', 'Brush teeth', '07:30', ['c-leo']),
    makeTask('q-bed', 'Make bed', '08:00', ['c-leo', 'c-mia']),
    makeTask('q-hw', 'Homework time', '16:00', ['c-mia']),
  ];

  describe('parseQuestCommandRules (EN + VI)', () => {
    it('parses English create with child, 12h time, points, minutes, and repeat', () => {
      const res = parseQuestCommandRules(
        'Remind Leo to practice piano at 5:30 pm on weekdays for 75 points 20 minutes',
        { children: [leo, mia], existingQuests: existing, locale: 'en' }
      );
      expect(res.source).toBe('rules');
      expect(res.actions).toHaveLength(1);
      const a = res.actions[0]!;
      expect(a.kind).toBe('create');
      expect(a.title).toBe('Practice piano');
      expect(a.assignedChildIds).toEqual(['c-leo']);
      expect(a.reminderTime).toBe('17:30');
      expect(a.repeatWeekdays).toEqual([0, 1, 2, 3, 4]);
      expect(a.basePoints).toBe(75);
      expect(a.estimateDurationMinutes).toBe(20);
      expect(a.ambiguousChildren).toBe(false);
    });

    it('parses multi-kid commands ("both kids" and "Leo and Mia") cleanly', () => {
      const both = parseQuestCommandRules('Add tidy room for both kids at 6pm on weekends', {
        children: [leo, mia],
        existingQuests: existing,
        locale: 'en',
      });
      expect(both.actions[0]?.assignedChildIds).toEqual(['c-leo', 'c-mia']);
      expect(both.actions[0]?.reminderTime).toBe('18:00');
      expect(both.actions[0]?.repeatWeekdays).toEqual([5, 6]);

      const pair = parseQuestCommandRules('Give Leo and Mia put away toys at 6pm once', {
        children: [leo, mia],
        existingQuests: existing,
        locale: 'en',
      });
      expect(pair.actions[0]?.title).toBe('Put away toys');
      expect(pair.actions[0]?.assignedChildIds).toEqual(['c-leo', 'c-mia']);
      expect(pair.actions[0]?.repeatWeekdays).toEqual([]);
    });

    it('marks ambiguousChildren when multi-kid household has no kid named', () => {
      const res = parseQuestCommandRules('Add feed the dog at 7:00 am', {
        children: [leo, mia],
        existingQuests: existing,
        locale: 'en',
      });
      expect(res.actions[0]?.assignedChildIds).toEqual([]);
      expect(res.actions[0]?.ambiguousChildren).toBe(true);
    });

    it('parses Vietnamese create and delete commands', () => {
      const createVi = parseQuestCommandRules(
        'Thêm đánh răng cho Leo lúc 7h30 sáng mỗi ngày 40 điểm',
        { children: [leo, mia], existingQuests: existing, locale: 'vi' }
      );
      expect(createVi.actions).toHaveLength(1);
      expect(createVi.actions[0]?.kind).toBe('create');
      expect(createVi.actions[0]?.assignedChildIds).toEqual(['c-leo']);
      expect(createVi.actions[0]?.reminderTime).toBe('07:30');
      expect(createVi.actions[0]?.basePoints).toBe(40);

      const delVi = parseQuestCommandRules('Xóa nhiệm vụ dọn giường', {
        children: [leo, mia],
        existingQuests: [makeTask('q-vi-bed', 'Dọn giường', '08:00', ['c-leo'])],
        locale: 'vi',
      });
      expect(delVi.actions).toHaveLength(1);
      expect(delVi.actions[0]?.kind).toBe('delete');
      expect(delVi.actions[0]?.targetQuestId).toBe('q-vi-bed');
    });

    it('parses delete, pause, resume, and edit time commands against existing quests', () => {
      const del = parseQuestCommandRules('Delete make bed', {
        children: [leo, mia],
        existingQuests: existing,
        locale: 'en',
      });
      expect(del.actions[0]).toMatchObject({ kind: 'delete', targetQuestId: 'q-bed' });

      const pause = parseQuestCommandRules('Pause brush teeth', {
        children: [leo, mia],
        existingQuests: existing,
        locale: 'en',
      });
      expect(pause.actions[0]).toMatchObject({
        kind: 'toggle_active',
        targetQuestId: 'q-brush',
        isActive: false,
      });

      const resume = parseQuestCommandRules('Resume brush teeth', {
        children: [leo, mia],
        existingQuests: existing,
        locale: 'en',
      });
      expect(resume.actions[0]).toMatchObject({
        kind: 'toggle_active',
        targetQuestId: 'q-brush',
        isActive: true,
      });

      const edit = parseQuestCommandRules('Move homework to 4:30 pm', {
        children: [leo, mia],
        existingQuests: existing,
        locale: 'en',
      });
      expect(edit.actions[0]).toMatchObject({
        kind: 'edit',
        targetQuestId: 'q-hw',
        reminderTime: '16:30',
      });
    });

    it('returns clarification when delete target does not exist', () => {
      const res = parseQuestCommandRules('Delete watering cactus on Mars', {
        children: [leo, mia],
        existingQuests: existing,
        locale: 'en',
      });
      expect(res.actions).toHaveLength(0);
      expect(res.clarification).toBeTruthy();
    });
  });

  describe('sanitizeParsedCommandPayload', () => {
    it('drops hallucinated targetQuestId and unknown childIds', () => {
      const clean = sanitizeParsedCommandPayload(
        {
          transcript: 'Test',
          actions: [
            { kind: 'delete', targetQuestId: 'non-existent', summary: 'Delete ghost' },
            {
              kind: 'create',
              title: 'read books',
              assignedChildIds: ['c-leo', 'ghost-kid'],
              basePoints: 999999,
              summary: 'Read books',
            },
          ],
        },
        { children: [leo, mia], existingQuests: existing, locale: 'en', maxPoints: 200 },
        'Test',
        'gemini-text'
      );

      expect(clean.actions).toHaveLength(1);
      expect(clean.actions[0]?.kind).toBe('create');
      expect(clean.actions[0]?.title).toBe('Read books');
      expect(clean.actions[0]?.assignedChildIds).toEqual(['c-leo']);
      expect(clean.actions[0]?.basePoints).toBe(200);
    });
  });

  describe('parseQuestCommandText & parseQuestVoiceAudio', () => {
    it('calls POST /v1/quest-command when gateway is configured', async () => {
      const fetchImpl = vi.fn(async (url: string) => {
        expect(url).toBe('https://gw.example/v1/quest-command');
        return new Response(
          JSON.stringify({
            transcript: 'Add read a book at 7pm',
            actions: [
              {
                kind: 'create',
                title: 'Read a book',
                reminderTime: '19:00',
                assignedChildIds: ['c-mia'],
                summary: 'Read a book · 19:00',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const res = await parseQuestCommandText(
        'Add read a book at 7pm',
        { children: [leo, mia], existingQuests: existing, locale: 'en' },
        {
          gatewayConfig: { baseUrl: 'https://gw.example/v1', apiKey: 'tok' },
          fetchImpl: fetchImpl as unknown as typeof fetch,
        }
      );

      expect(res.source).toBe('gemini-text');
      expect(res.actions[0]?.title).toBe('Read a book');
      expect(res.actions[0]?.assignedChildIds).toEqual(['c-mia']);
    });

    it('falls back to ILlmProvider when gateway returns 404, then rules if offline', async () => {
      const fetch404 = vi.fn(async () => new Response('Not found', { status: 404 }));
      const mockLlm: ILlmProvider = {
        providerId: 'mock',
        async ping() {
          return { ok: true, detail: 'live' };
        },
        async complete(_req: LlmCompletionRequest): Promise<LlmCompletionResult> {
          return {
            text: JSON.stringify({
              transcript: 'Delete make bed',
              actions: [{ kind: 'delete', targetQuestId: 'q-bed', summary: 'Delete Make bed' }],
            }),
            meta: { providerId: 'mock', modelId: 'm', latencyMs: 5, requestId: '1' },
          };
        },
      };

      const viaLlm = await parseQuestCommandText(
        'Delete make bed',
        { children: [leo, mia], existingQuests: existing, locale: 'en' },
        {
          gatewayConfig: { baseUrl: 'https://gw.example/v1', apiKey: 'tok' },
          fetchImpl: fetch404 as unknown as typeof fetch,
          llm: mockLlm,
        }
      );
      expect(viaLlm.source).toBe('gemini-text');
      expect(viaLlm.actions[0]).toMatchObject({ kind: 'delete', targetQuestId: 'q-bed' });

      const offline = await parseQuestCommandText(
        'Add tidy desk for Leo at 5pm',
        { children: [leo, mia], existingQuests: existing, locale: 'en' },
        { gatewayConfig: null, llm: null }
      );
      expect(offline.source).toBe('rules');
      expect(offline.actions[0]?.title).toBe('Tidy desk');
      expect(offline.actions[0]?.reminderTime).toBe('17:00');
    });

    it('sends WAV audio base64 to /v1/quest-command and rejects unconfigured gateway', async () => {
      await expect(
        parseQuestVoiceAudio(
          new Uint8Array([1, 2, 3]),
          { children: [leo], existingQuests: existing, locale: 'en' },
          { gatewayConfig: null }
        )
      ).rejects.toThrow(QuestVoiceError);

      const fetchAudio = vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          audioBase64?: string;
          audioMime?: string;
        };
        expect(body.audioMime).toBe('audio/wav');
        expect(body.audioBase64).toBe(btoa('RIFF'));
        return new Response(
          JSON.stringify({
            transcript: 'Brush teeth at 7:30',
            actions: [
              {
                kind: 'create',
                title: 'Brush teeth',
                reminderTime: '07:30',
                assignedChildIds: ['c-leo'],
                summary: 'Brush teeth · 07:30',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const parsed = await parseQuestVoiceAudio(
        new Uint8Array([82, 73, 70, 70]),
        { children: [leo], existingQuests: existing, locale: 'en' },
        {
          gatewayConfig: { baseUrl: 'https://gw.example/v1', apiKey: 'tok' },
          fetchImpl: fetchAudio as unknown as typeof fetch,
        }
      );
      expect(parsed.source).toBe('gemini-audio');
      expect(parsed.transcript).toBe('Brush teeth at 7:30');
      expect(parsed.actions[0]?.title).toBe('Brush teeth');
    });
  });
});
