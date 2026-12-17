/**
 * @file HubCompletedAt.test.ts
 * Hub QUEST_OUTCOME timestamp normalization + midnight catch-up gating.
 */
import { describe, expect, it } from 'vitest';
import {
  isDuplicateInboundCompletion,
  isStalePendingForMidnightCatchUp,
  normalizeHubCompletedAt,
} from '../App.js';
import type { TaskExecution } from '../domain/entities/ChoreTask.js';

function ex(partial: Partial<TaskExecution> & Pick<TaskExecution, 'executionId' | 'status'>): TaskExecution {
  return {
    taskId: 'q1',
    childId: 'c-leo',
    completedAt: Date.now(),
    pointsAwarded: 50,
    idempotencyKey: partial.executionId,
    ...partial,
  };
}

describe('normalizeHubCompletedAt', () => {
  const noonToday = (() => {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    return d.getTime();
  })();

  it('keeps hub time when same local day and within 12h', () => {
    const hub = noonToday - 30 * 60 * 1000; // 30 min ago
    expect(normalizeHubCompletedAt(hub, noonToday)).toBe(hub);
  });

  it('uses now when hub clock is on a prior local day (midnight skew)', () => {
    const yesterdayEve = noonToday - 18 * 3600 * 1000;
    expect(normalizeHubCompletedAt(yesterdayEve, noonToday)).toBe(noonToday);
  });

  it('uses now when hub clock drifted more than 12h', () => {
    const farPast = noonToday - 20 * 3600 * 1000;
    expect(normalizeHubCompletedAt(farPast, noonToday)).toBe(noonToday);
  });

  it('uses now for invalid hub timestamps', () => {
    expect(normalizeHubCompletedAt(0, noonToday)).toBe(noonToday);
    expect(normalizeHubCompletedAt(Number.NaN, noonToday)).toBe(noonToday);
  });
});

describe('isStalePendingForMidnightCatchUp', () => {
  const now = (() => {
    const d = new Date();
    d.setHours(10, 0, 0, 0);
    return d.getTime();
  })();

  it('does not catch up same-day pending rows', () => {
    expect(isStalePendingForMidnightCatchUp(now - 60 * 60 * 1000, now)).toBe(false);
  });

  it('does not catch up yesterday rows younger than 12h (hub skew)', () => {
    // 8h ago that still might be "yesterday" calendar — not old enough.
    const eightHoursAgo = now - 8 * 3600 * 1000;
    expect(isStalePendingForMidnightCatchUp(eightHoursAgo, now)).toBe(false);
  });

  it('catches up prior-day rows older than 12h', () => {
    const old = now - 30 * 3600 * 1000;
    expect(isStalePendingForMidnightCatchUp(old, now)).toBe(true);
  });
});

describe('isDuplicateInboundCompletion', () => {
  const now = Date.now();

  it('dedupes exact idempotency / event id even when already approved', () => {
    const prior = [
      ex({
        executionId: 'evt-qout-9',
        status: 'APPROVED',
        idempotencyKey: 'inbound_evt-qout-9',
        completedAt: now,
      }),
    ];
    expect(
      isDuplicateInboundCompletion(prior, {
        childId: 'c-leo',
        taskId: 'q1',
        completedAt: now,
        idempotencyKey: 'inbound_evt-qout-9',
        executionId: 'evt-qout-9',
      })
    ).toBe(true);
  });

  it('dedupes same-day PENDING_APPROVAL rows', () => {
    const prior = [
      ex({
        executionId: 'evt-old',
        status: 'PENDING_APPROVAL',
        idempotencyKey: 'inbound_evt-old',
        completedAt: now - 60_000,
      }),
    ];
    expect(
      isDuplicateInboundCompletion(prior, {
        childId: 'c-leo',
        taskId: 'q1',
        completedAt: now,
        idempotencyKey: 'inbound_evt-new',
        executionId: 'evt-new',
      })
    ).toBe(true);
  });

  it('allows a new Review pending after same-day APPROVED with a new event id', () => {
    // Stale outbox normalized onto today + parent approved must not hide today's NFC.
    const prior = [
      ex({
        executionId: 'evt-stale',
        status: 'APPROVED',
        idempotencyKey: 'inbound_evt-stale',
        completedAt: now - 120_000,
      }),
    ];
    expect(
      isDuplicateInboundCompletion(prior, {
        childId: 'c-leo',
        taskId: 'q1',
        completedAt: now,
        idempotencyKey: 'inbound_evt-live-nfc',
        executionId: 'evt-live-nfc',
      })
    ).toBe(false);
  });
});
