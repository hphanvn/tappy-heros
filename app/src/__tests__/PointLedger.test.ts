import { describe, it, expect } from 'vitest';
import { PointLedger } from '../domain/entities/PointLedger.js';

describe('PointLedger Domain Entity', () => {
  const householdId = 'hh-12345';
  const childId = 'child-67890';

  it('initializes successfully with exact 100,000 points balance sum', () => {
    const ledger = new PointLedger(childId, householdId, 0, 100000, 1);
    expect(ledger.childBalance).toBe(0);
    expect(ledger.parentBalance).toBe(100000);
    expect(ledger.cycleIndex).toBe(1);
    expect(ledger.childBalance + ledger.parentBalance).toBe(PointLedger.TOTAL_HOUSEHOLD_ECONOMY);
  });

  it('throws an error if total economy does not equal 100,000 points', () => {
    expect(() => new PointLedger(childId, householdId, 500, 90000)).toThrow(
      /Closed-Economy Invariant Violated/
    );
    expect(() => new PointLedger(childId, householdId, 50000, 50001)).toThrow(
      /Closed-Economy Invariant Violated/
    );
  });

  it('throws an error if any balance is negative', () => {
    expect(() => new PointLedger(childId, householdId, -100, 100100)).toThrow(
      /balances cannot be negative/
    );
  });

  it('credits chore points from parent pool to child balance atomically', () => {
    const ledger = new PointLedger(childId, householdId, 1000, 99000, 1);
    const tx = ledger.creditChore('task-brush-teeth', 150, 'idemp-1');
    expect(tx).not.toBeNull();

    expect(ledger.childBalance).toBe(1150);
    expect(ledger.parentBalance).toBe(98850);
    expect(ledger.childBalance + ledger.parentBalance).toBe(100000);

    expect(tx!.entryType).toBe('CHORE_EARNED');
    expect(tx!.pointsDelta).toBe(150);
    expect(tx!.runningChildBalance).toBe(1150);
    expect(tx!.runningParentBalance).toBe(98850);
    expect(tx!.taskId).toBe('task-brush-teeth');
    expect(tx!.idempotencyKey).toBe('idemp-1');
  });

  it('never leaves parent pool at 0 — constructs settle into the next cycle', () => {
    const ledger = new PointLedger(childId, householdId, 100000, 0, 1);
    expect(ledger.childBalance).toBe(0);
    expect(ledger.parentBalance).toBe(100000);
    expect(ledger.cycleIndex).toBe(2);
  });

  it('clamps reward if parent balance is less than chore points', () => {
    const ledger = new PointLedger(childId, householdId, 99950, 50, 1);
    const tx = ledger.creditChore('task-big-chore', 200, 'idemp-2');
    expect(tx).not.toBeNull();

    // Hitting parent 0 auto-settles: kid → 0, parent → 100k, cycle++.
    expect(ledger.childBalance).toBe(0);
    expect(ledger.parentBalance).toBe(100000);
    expect(ledger.cycleIndex).toBe(2);
    expect(tx!.entryType).toBe('CYCLE_SETTLEMENT_RESET');
    expect(tx!.pointsDelta).toBe(-100000);
    expect(ledger.childBalance + ledger.parentBalance).toBe(100000);
  });

  it('auto-settles the cycle when a credit empties the parent pool', () => {
    const ledger = new PointLedger(childId, householdId, 99900, 100, 1);
    const tx = ledger.creditChore('task-finale', 100, 'idemp-settle');
    expect(tx!.entryType).toBe('CYCLE_SETTLEMENT_RESET');
    expect(ledger.childBalance).toBe(0);
    expect(ledger.parentBalance).toBe(100000);
    expect(ledger.cycleIndex).toBe(2);
  });

  it('rejects non-positive points for chore rewards', () => {
    const ledger = new PointLedger(childId, householdId, 0, 100000);
    expect(() => ledger.creditChore('task-1', 0, 'idemp-0')).toThrow(/must be positive/);
    expect(() => ledger.creditChore('task-1', -50, 'idemp-neg')).toThrow(/must be positive/);
  });

  it('silently revokes points overnight from child back to parent pool', () => {
    const ledger = new PointLedger(childId, householdId, 500, 99500, 1);
    const tx = ledger.revokePoints('task-brush-teeth', 100, 'Teeth were not brushed', 'idemp-rev-1');

    expect(ledger.childBalance).toBe(400);
    expect(ledger.parentBalance).toBe(99600);
    expect(ledger.childBalance + ledger.parentBalance).toBe(100000);

    expect(tx!.entryType).toBe('OVERNIGHT_REVOKE');
    expect(tx!.pointsDelta).toBe(-100);
    expect(tx!.reason).toContain('Teeth were not brushed');
  });

  it('clamps revocation if child balance is less than revocation amount', () => {
    const ledger = new PointLedger(childId, householdId, 30, 99970, 1);
    const tx = ledger.revokePoints('task-1', 100, 'Audit correction', 'idemp-rev-2');

    expect(ledger.childBalance).toBe(0);
    expect(ledger.parentBalance).toBe(100000);
    expect(tx!.pointsDelta).toBe(-30);
  });

  it('rejects non-positive points for revocation', () => {
    const ledger = new PointLedger(childId, householdId, 500, 99500);
    expect(() => ledger.revokePoints('task-1', 0, 'reason', 'idemp')).toThrow(/must be positive/);
    expect(() => ledger.revokePoints('task-1', -20, 'reason', 'idemp')).toThrow(/must be positive/);
  });

  it('executes cycle settlement when a credit empties the parent pool', () => {
    const ledger = new PointLedger(childId, householdId, 99900, 100, 1);
    const tx = ledger.creditChore('task-finale-2', 100, 'idemp-settle-2');

    expect(ledger.childBalance).toBe(0);
    expect(ledger.parentBalance).toBe(100000);
    expect(ledger.cycleIndex).toBe(2);
    expect(ledger.childBalance + ledger.parentBalance).toBe(100000);

    expect(tx!.entryType).toBe('CYCLE_SETTLEMENT_RESET');
    expect(tx!.pointsDelta).toBe(-100000);
    expect(tx!.runningChildBalance).toBe(0);
    expect(tx!.runningParentBalance).toBe(100000);
    expect(tx!.reason).toContain('Cycle 1 completed');
  });

  it('throws if cycle settlement is attempted while parent pool still has points', () => {
    const ledger = new PointLedger(childId, householdId, 99999, 1, 1);
    expect(() => ledger.executeCycleSettlement()).toThrow(/parent pool at 0/);
  });

  it('maintains invariant across a 200-transaction random stress simulation', () => {
    const ledger = new PointLedger(childId, householdId, 0, 100000, 1);

    for (let i = 0; i < 200; i++) {
      const isCredit = Math.random() > 0.35;
      const amount = Math.floor(Math.random() * 500) + 1;
      const key = `fuzz-${i}`;

      if (isCredit) {
        ledger.creditChore(`task-${i}`, amount, key);
      } else {
        ledger.revokePoints(`task-${i}`, amount, 'random test', key);
      }

      // Assert invariant holds on EVERY single step!
      expect(ledger.childBalance + ledger.parentBalance).toBe(PointLedger.TOTAL_HOUSEHOLD_ECONOMY);
      expect(ledger.childBalance).toBeGreaterThanOrEqual(0);
      // Parent pool must never remain at 0 — cycle settlement opens the next pool.
      expect(ledger.parentBalance).toBeGreaterThan(0);
    }
  });

  it('returns null and does not double-credit on duplicate idempotency keys', () => {
    const ledger = new PointLedger(childId, householdId, 1000, 99000, 1);
    const first = ledger.creditChore('task-brush-teeth', 150, 'idemp-dup');
    const second = ledger.creditChore('task-brush-teeth', 150, 'idemp-dup');
    expect(first).not.toBeNull();
    expect(second).toBeNull();
    expect(ledger.childBalance).toBe(1150);
    expect(ledger.parentBalance).toBe(98850);
  });

  it('clone preserves balances and seen idempotency keys', () => {
    const ledger = new PointLedger(childId, householdId, 1000, 99000, 1);
    ledger.creditChore('task-1', 50, 'keep-me');
    const cloned = ledger.clone();
    expect(cloned.childBalance).toBe(1050);
    expect(cloned.hasAppliedIdempotencyKey('keep-me')).toBe(true);
    expect(cloned.creditChore('task-1', 50, 'keep-me')).toBeNull();
  });

  it('revoke is idempotent on the same key', () => {
    const ledger = new PointLedger(childId, householdId, 1000, 99000, 1);
    const first = ledger.revokePoints('task-1', 200, 'missed', 'audit_revoke_ex1');
    const second = ledger.revokePoints('task-1', 200, 'missed', 'audit_revoke_ex1');
    expect(first.pointsDelta).toBe(-200);
    expect(second.pointsDelta).toBe(0);
    expect(ledger.childBalance).toBe(800);
    expect(ledger.parentBalance).toBe(99200);
  });

});

