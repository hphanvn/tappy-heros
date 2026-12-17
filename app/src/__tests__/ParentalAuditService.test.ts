import { describe, it, expect } from 'vitest';
import { ParentalAuditService } from '../domain/services/ParentalAuditService.js';
import { PointLedger } from '../domain/entities/PointLedger.js';
import { TaskExecution } from '../domain/entities/ChoreTask.js';

describe('ParentalAuditService', () => {
  it('approves pending task executions', () => {
    const exec: TaskExecution = {
      executionId: 'exec-1',
      taskId: 'task-101',
      childId: 'child-1',
      status: 'PENDING_APPROVAL',
      pointsAwarded: 50,
      completedAt: Date.now() - 1000,
      idempotencyKey: 'idem-1'
    };

    const approved = ParentalAuditService.approveTask(exec);
    expect(approved.status).toBe('APPROVED');
    expect(approved.verifiedAt).toBeDefined();
  });

  it('revokes tasks and deducts points from child balance back to parent pool', () => {
    const ledger = new PointLedger('child-1', 'hh-1', 500, 99500, 1);
    const exec: TaskExecution = {
      executionId: 'exec-2',
      taskId: 'task-102',
      childId: 'child-1',
      status: 'PENDING_APPROVAL',
      pointsAwarded: 50,
      completedAt: Date.now() - 2000,
      idempotencyKey: 'idem-2'
    };

    const { updatedExecution, ledgerTx } = ParentalAuditService.revokeTask(
      exec,
      'Teeth were not brushed thoroughly',
      ledger
    );

    expect(updatedExecution.status).toBe('REVOKED');
    expect(updatedExecution.revokedReason).toBe('Teeth were not brushed thoroughly');
    expect(ledger.childBalance).toBe(450);
    expect(ledger.parentBalance).toBe(99550);
    expect(ledger.childBalance + ledger.parentBalance).toBe(100000);
    expect(ledgerTx.pointsDelta).toBe(-50);
  });

  it('rejects revocation without a reason', () => {
    const ledger = new PointLedger('child-1', 'hh-1', 500, 99500, 1);
    const exec: TaskExecution = {
      executionId: 'exec-3',
      taskId: 'task-101',
      childId: 'child-1',
      status: 'PENDING_APPROVAL',
      pointsAwarded: 50,
      completedAt: Date.now() - 1000,
      idempotencyKey: 'idem-3'
    };

    expect(() => ParentalAuditService.revokeTask(exec, '', ledger)).toThrowError(/revocation reason is required/);
  });

  it('auto-approves pending tasks in bulk', () => {
    const executions: TaskExecution[] = [
      {
        executionId: 'exec-a',
        taskId: 'task-1',
        childId: 'child-1',
        status: 'PENDING_APPROVAL',
        pointsAwarded: 50,
        completedAt: Date.now(),
        idempotencyKey: 'idem-a'
      },
      {
        executionId: 'exec-b',
        taskId: 'task-2',
        childId: 'child-1',
        status: 'REVOKED',
        pointsAwarded: 40,
        completedAt: Date.now(),
        idempotencyKey: 'idem-b'
      }
    ];

    const results = ParentalAuditService.autoApprovePending(executions);
    expect(results[0].status).toBe('AUTO_APPROVED');
    expect(results[1].status).toBe('REVOKED'); // Unchanged
  });

  it('autoApprovePending returns the same array when nothing is pending', () => {
    const executions: TaskExecution[] = [
      {
        executionId: 'exec-done',
        taskId: 'task-1',
        childId: 'child-1',
        status: 'APPROVED',
        pointsAwarded: 50,
        completedAt: Date.now(),
        idempotencyKey: 'idem-done',
      },
    ];
    expect(ParentalAuditService.autoApprovePending(executions)).toBe(executions);
  });

  it('formats valid Section 11.2 AUDIT_RECONCILIATION payload for Hub', () => {
    const ledger = new PointLedger('child-1', 'hh-1', 14200, 85800, 1);
    const payload = ParentalAuditService.buildReconcilePayload(
      [
        { taskId: 'task-101', deductPoints: 50, reason: 'Teeth not brushed' }
      ],
      ledger
    );

    expect(payload.action).toBe('AUDIT_RECONCILIATION');
    expect(payload.revocations).toHaveLength(1);
    expect(payload.revocations[0].deduct_points).toBe(50);
    expect(payload.authoritative_child_balance).toBe(14200);
    expect(payload.authoritative_parent_balance).toBe(85800);
    expect(payload.cycle_index).toBe(1);
    expect(payload.child_id).toBe('child-1');
  });
});
