/**
 * @file PointLedger.ts
 * @description Pure TypeScript Domain Entity representing the immutable, append-only,
 * zero-sum closed household economy (pegged to 100,000 points per child).
 * Zero dependencies on UI, React, state managers, or cloud SDKs.
 */

export type LedgerEntryType = 
  | 'CHORE_EARNED' 
  | 'OVERNIGHT_REVOKE' 
  | 'BONUS_AWARD' 
  | 'CYCLE_SETTLEMENT_RESET';

export interface LedgerTransaction {
  id: string; // UUIDv4
  householdId: string;
  childId: string;
  entryType: LedgerEntryType;
  pointsDelta: number; // Positive = credit child (debit parent); Negative = debit child (credit parent)
  runningChildBalance: number;
  runningParentBalance: number;
  taskId?: string;
  reason: string;
  idempotencyKey: string;
  createdAt: number; // Unix Epoch Milliseconds
}

export class PointLedger {
  public static readonly TOTAL_HOUSEHOLD_ECONOMY = 100000;

  /** Idempotency keys already applied — prevents double credit across hub NFC (and parent complete). */
  private readonly _seenIdempotencyKeys = new Set<string>();

  constructor(
    public readonly childId: string,
    public readonly householdId: string,
    private _childBalance: number,
    private _parentBalance: number,
    private _cycleIndex: number = 1
  ) {
    if (_childBalance + _parentBalance !== PointLedger.TOTAL_HOUSEHOLD_ECONOMY) {
      throw new Error(
        `Closed-Economy Invariant Violated: Child (${_childBalance}) + Parent (${_parentBalance}) must equal ${PointLedger.TOTAL_HOUSEHOLD_ECONOMY}`
      );
    }
    if (_childBalance < 0 || _parentBalance < 0) {
      throw new Error("Ledger balances cannot be negative");
    }
    // Parent pool must never sit at 0 — that means the kid hit the ceiling.
    // Immediately open the next cycle: kid → 0, parent → 100000.
    if (this._parentBalance === 0) {
      this._childBalance = 0;
      this._parentBalance = PointLedger.TOTAL_HOUSEHOLD_ECONOMY;
      this._cycleIndex += 1;
    }
  }

  public hasAppliedIdempotencyKey(key: string): boolean {
    return this._seenIdempotencyKeys.has(key);
  }

  public rememberIdempotencyKey(key: string): void {
    if (key) this._seenIdempotencyKeys.add(key);
  }

  /** Copy balances + remembered idempotency keys (React state updates must not drop keys). */
  public clone(overrides?: {
    childId?: string;
    childBalance?: number;
    parentBalance?: number;
    cycleIndex?: number;
  }): PointLedger {
    const next = new PointLedger(
      overrides?.childId ?? this.childId,
      this.householdId,
      overrides?.childBalance ?? this._childBalance,
      overrides?.parentBalance ?? this._parentBalance,
      overrides?.cycleIndex ?? this._cycleIndex
    );
    for (const key of this._seenIdempotencyKeys) {
      next._seenIdempotencyKeys.add(key);
    }
    return next;
  }

  public get childBalance(): number {
    return this._childBalance;
  }

  public get parentBalance(): number {
    return this._parentBalance;
  }

  public get cycleIndex(): number {
    return this._cycleIndex;
  }

  /**
   * Applies an approved chore reward by atomically transferring points from parent pool to child balance.
   * When the parent pool hits 0 (child at 100k), automatically settles the cycle:
   * child → 0, parent → 100000, cycleIndex++.
   */
  public creditChore(taskId: string, points: number, idempotencyKey: string): LedgerTransaction | null {
    if (points <= 0) throw new Error("Chore points must be positive");
    if (idempotencyKey && this._seenIdempotencyKeys.has(idempotencyKey)) {
      return null;
    }

    // Clamp reward to remaining parent balance if necessary
    const actualCredit = Math.min(this._parentBalance, points);

    this._parentBalance -= actualCredit;
    this._childBalance += actualCredit;
    if (idempotencyKey) this._seenIdempotencyKeys.add(idempotencyKey);

    // Parent pool exhausted → reset economy for the next cycle.
    if (this._parentBalance === 0) {
      return this.executeCycleSettlement();
    }

    return {
      id: crypto.randomUUID(),
      householdId: this.householdId,
      childId: this.childId,
      entryType: 'CHORE_EARNED',
      pointsDelta: actualCredit,
      runningChildBalance: this._childBalance,
      runningParentBalance: this._parentBalance,
      taskId,
      reason: `Chore reward approved: ${taskId}`,
      idempotencyKey,
      createdAt: Date.now()
    };
  }

  /**
   * Silently revokes points overnight, returning points from child balance back to parent pool.
   */
  public revokePoints(taskId: string, points: number, reason: string, idempotencyKey: string): LedgerTransaction {
    if (points <= 0) throw new Error("Revocation points must be positive");
    if (idempotencyKey && this._seenIdempotencyKeys.has(idempotencyKey)) {
      return {
        id: crypto.randomUUID(),
        householdId: this.householdId,
        childId: this.childId,
        entryType: 'OVERNIGHT_REVOKE',
        pointsDelta: 0,
        runningChildBalance: this._childBalance,
        runningParentBalance: this._parentBalance,
        taskId,
        reason: `Duplicate revocation ignored: ${reason}`,
        idempotencyKey,
        createdAt: Date.now()
      };
    }

    const actualDebit = Math.min(this._childBalance, points);

    this._childBalance -= actualDebit;
    this._parentBalance += actualDebit;
    if (idempotencyKey) this._seenIdempotencyKeys.add(idempotencyKey);

    return {
      id: crypto.randomUUID(),
      householdId: this.householdId,
      childId: this.childId,
      entryType: 'OVERNIGHT_REVOKE',
      pointsDelta: -actualDebit,
      runningChildBalance: this._childBalance,
      runningParentBalance: this._parentBalance,
      taskId,
      reason: `Parental audit revocation: ${reason}`,
      idempotencyKey,
      createdAt: Date.now()
    };
  }

  public applyChoreReward(taskId: string, points: number, idempotencyKey: string): LedgerTransaction | null {
    return this.creditChore(taskId, points, idempotencyKey);
  }

  public revokeChore(taskId: string, points: number, reason: string, idempotencyKey: string): LedgerTransaction {
    return this.revokePoints(taskId, points, reason, idempotencyKey);
  }

  /**
   * Executes cycle settlement when child reaches the 100,000-point ceiling
   * (parent pool at 0). Child → 0, parent → 100000, cycleIndex increments.
   * Prefer letting creditChore / construction do this automatically — parent
   * balance must never remain 0 in a live ledger.
   */
  public executeCycleSettlement(): LedgerTransaction {
    if (this._parentBalance !== 0) {
      throw new Error('Cycle settlement requires parent pool at 0 (kid at ceiling)');
    }
    // Invariant guarantees child is at TOTAL when parent is 0 (before construct settle).
    // After construct settle parent is never 0, so this is only reachable mid-creditChore.
    const resetDelta = -this._childBalance;
    this._childBalance = 0;
    this._parentBalance = PointLedger.TOTAL_HOUSEHOLD_ECONOMY;
    this._cycleIndex += 1;

    return {
      id: crypto.randomUUID(),
      householdId: this.householdId,
      childId: this.childId,
      entryType: 'CYCLE_SETTLEMENT_RESET',
      pointsDelta: resetDelta,
      runningChildBalance: 0,
      runningParentBalance: PointLedger.TOTAL_HOUSEHOLD_ECONOMY,
      reason: `Cycle ${this._cycleIndex - 1} completed! Ceiling reached. Economy replenished for Cycle ${this._cycleIndex}.`,
      idempotencyKey: `settlement_${this.childId}_cycle_${this._cycleIndex}`,
      createdAt: Date.now()
    };
  }
}

