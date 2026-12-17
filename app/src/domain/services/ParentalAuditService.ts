/**
 * @file ParentalAuditService.ts
 * @description Domain Service managing the asynchronous parental verification queue,
 * nocturnal revocation calculations, and generation of Section 11.2 AUDIT_RECONCILIATION
 * wire payloads for the physical ESP32-S3 Hero Hub.
 */

import { PointLedger } from '../entities/PointLedger.js';
import { TaskExecution } from '../entities/ChoreTask.js';

export interface AuditRevocationItem {
  taskId: string;
  deductPoints: number;
  reason: string;
}

export interface HubPointsReconcilePayload {
  action: 'AUDIT_RECONCILIATION';
  reconciliation_id: string;
  timestamp: number;
  /** Target child for authoritative_child_balance (required for multi-child households). */
  child_id?: string;
  revocations: Array<{
    task_id: string;
    deduct_points: number;
    reason: string;
  }>;
  authoritative_child_balance: number;
  authoritative_parent_balance: number;
  cycle_index: number;
  client_id?: string;
}

export class ParentalAuditService {
  /**
   * Approves a pending task execution.
   */
  public static approveTask(execution: TaskExecution): TaskExecution {
    if (execution.status !== 'PENDING_APPROVAL') {
      throw new Error(`Cannot approve task in '${execution.status}' status`);
    }
    return {
      ...execution,
      status: 'APPROVED',
      verifiedAt: Date.now()
    };
  }

  /**
   * Revokes a chore execution, deducts points from the child balance,
   * and returns the updated execution and ledger transaction.
   */
  public static revokeTask(
    execution: TaskExecution,
    reason: string,
    ledger: PointLedger
  ): { updatedExecution: TaskExecution; ledgerTx: ReturnType<typeof ledger.revokeChore> } {
    if (execution.status !== 'PENDING_APPROVAL' && execution.status !== 'APPROVED') {
      throw new Error(`Cannot revoke task in '${execution.status}' status`);
    }
    if (!reason || reason.trim().length === 0) {
      throw new Error("A revocation reason is required for parental audit records");
    }

    const idempotencyKey = `audit_revoke_${execution.executionId}`;
    const ledgerTx = ledger.revokeChore(
      execution.taskId,
      execution.pointsAwarded,
      reason,
      idempotencyKey
    );

    const updatedExecution: TaskExecution = {
      ...execution,
      status: 'REVOKED',
      verifiedAt: Date.now(),
      revokedReason: reason
    };

    return { updatedExecution, ledgerTx };
  }

  /**
   * Automatically approves all remaining pending tasks (e.g. at midnight settlement).
   * Returns the same array reference when nothing is pending (no-op for callers).
   */
  public static autoApprovePending(executions: TaskExecution[]): TaskExecution[] {
    if (!executions.some((ex) => ex.status === 'PENDING_APPROVAL')) {
      return executions;
    }
    const now = Date.now();
    return executions.map((ex) => {
      if (ex.status === 'PENDING_APPROVAL') {
        return {
          ...ex,
          status: 'AUTO_APPROVED' as const,
          verifiedAt: now,
        };
      }
      return ex;
    });
  }

  /**
   * Builds the Section 11.2 AUDIT_RECONCILIATION payload to synchronize the Hub silently.
   */
  public static buildReconcilePayload(
    revocations: AuditRevocationItem[],
    ledger: PointLedger,
    clientId?: string
  ): HubPointsReconcilePayload {
    return {
      action: 'AUDIT_RECONCILIATION',
      reconciliation_id: crypto.randomUUID(),
      timestamp: Math.floor(Date.now() / 1000),
      child_id: ledger.childId,
      revocations: revocations.map(r => ({
        task_id: r.taskId,
        deduct_points: r.deductPoints,
        reason: r.reason
      })),
      authoritative_child_balance: ledger.childBalance,
      authoritative_parent_balance: ledger.parentBalance,
      cycle_index: ledger.cycleIndex,
    ...(clientId ? { client_id: clientId } : {})
    };
  }
}
