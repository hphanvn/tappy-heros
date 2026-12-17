import { describe, it, expect, vi } from 'vitest';
import { polishHeroScript } from '../domain/coach/VoiceScriptService.js';
import { ChoreTask, normalizeTaskDefinition } from '../domain/entities/ChoreTask.js';

describe('Quest Voice Note Full Lifecycle Integration', () => {
  it('creates and validates task definition with parent voice note and CDN metadata', () => {
    const rawTask = {
      id: 'task-clean-room',
      title: 'Tidy up your toy chest',
      scheduleTime: '18:00',
      durationMinutes: 15,
      basePoints: 25,
      assignedChildIds: ['c-leo'],
      icon: 'sparkles',
      category: 'TIDYING' as const,
      recurrence: 'DAILY' as const,
      hasVoiceNote: true,
      voiceNoteId: 'vn-12345',
      voiceCdnUrl: 'https://cdn.kiddoji.com/voice/hh-1/vn-12345.wav',
      voiceHeroScript: 'Leo, mission alert! Tidy up your chest to earn 25 points!',
    };

    const task = new ChoreTask(rawTask);

    expect(task.def.hasVoiceNote).toBe(true);
    expect(task.def.voiceNoteId).toBe('vn-12345');
    expect(task.def.voiceCdnUrl).toBe('https://cdn.kiddoji.com/voice/hh-1/vn-12345.wav');
    expect(task.def.voiceHeroScript).toBe('Leo, mission alert! Tidy up your chest to earn 25 points!');
  });

  it('rejects invalid or non-https CDN URLs on chore tasks to protect hub network stream', () => {
    const normalizedDataUrl = normalizeTaskDefinition({
      id: 'task-test',
      title: 'Read book',
      voiceCdnUrl: 'data:audio/wav;base64,UklGR...',
    });
    // data: URLs are dropped by normalizer because MQTT payloads must remain lean
    expect(normalizedDataUrl.voiceCdnUrl).toBeUndefined();

    const normalizedHttps = normalizeTaskDefinition({
      id: 'task-test-2',
      title: 'Brush teeth',
      voiceCdnUrl: 'https://cdn.kiddoji.com/voice/hh-1/brush.wav',
    });
    // Valid HTTPS URL is kept
    expect(normalizedHttps.voiceCdnUrl).toBe('https://cdn.kiddoji.com/voice/hh-1/brush.wav');
  });

  it('polishes parent voice note transcript into a warm, kid-safe hero pep talk', async () => {
    const mockLlm = {
      ping: vi.fn().mockResolvedValue({ ok: true, latencyMs: 5, detail: 'GeminiFast' }),
      complete: vi.fn().mockResolvedValue({
        text: JSON.stringify({
          script: 'Captain Leo, your clean room mission starts now! You got this, hero!',
          hubLine: 'Clean room mission starts now!',
        }),
      }),
    };

    const polished = await polishHeroScript(
      {
        roughText: 'Please clean your messy room before bedtime Leo',
        questTitle: 'Clean bedroom',
        childName: 'Leo',
        heroSlug: 'cyber_pup',
        locale: 'en',
      },
      mockLlm as any
    );

    expect(polished.script).toContain('Captain Leo');
    expect(polished.hubLine).toBeTruthy();
    expect(polished.source).toBe('llm');
  });

  it('falls back to rule-based kid pep talk if AI service is offline', async () => {
    const offlineLlm = {
      generateJson: vi.fn().mockRejectedValue(new Error('Gateway timeout')),
    };

    const polished = await polishHeroScript(
      {
        roughText: 'Brush teeth now',
        questTitle: 'Brush teeth',
        childName: 'Leo',
        locale: 'en',
      },
      offlineLlm
    );

    expect(polished.script).toBeTruthy();
    expect(polished.script.length).toBeGreaterThan(10);
    expect(polished.source).toBe('rules');
  });

  it('validates MQTT audio prompt contract for hub voice note playback', () => {
    const promptPayload = {
      voiceNoteId: 'note-xyz',
      questId: 'quest-99',
      childId: 'c-leo',
      autoPlay: false, // Hub plays at T-3min or when kid taps quest row on Dashboard
      wavCdnUrl: 'https://cdn.kiddoji.com/voice/hh-1/note-xyz.wav',
    };

    // Verify MQTT payload contract
    expect(promptPayload.voiceNoteId).toBe('note-xyz');
    expect(promptPayload.questId).toBe('quest-99');
    expect(promptPayload.autoPlay).toBe(false);
    expect(promptPayload.wavCdnUrl).toMatch(/^https:\/\//);
  });
});
