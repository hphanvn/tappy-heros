/**
 * @file IPointLedgerRepository.ts
 * @description Inverted port interface for point ledger persistence.
 * Allows seamless drop-in replacement of PostgreSQL, IndexedDB, or Supabase.
 */

import { PointLedger, LedgerTransaction } from '../entities/PointLedger.js';

export interface IPointLedgerRepository {
  /**
   * Retrieves the current reconstructed PointLedger for a given child.
   */
  getLedger(householdId: string, childId: string): Promise<PointLedger>;

  /**
   * Appends an immutable transaction to the event ledger.
   */
  recordTransaction(tx: LedgerTransaction): Promise<void>;

  /**
   * Fetches paginated transaction audit history for a child profile.
   */
  getTransactionHistory(childId: string, limit: number, offset: number): Promise<LedgerTransaction[]>;
}

