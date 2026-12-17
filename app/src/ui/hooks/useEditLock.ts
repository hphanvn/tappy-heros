/**
 * @file useEditLock.ts
 * @description React hook for managing single-writer edit lock over DoHouseholdSessionAdapter.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DoHouseholdSessionAdapter } from '../../adapters/household/DoHouseholdSessionAdapter.js';
import type {
  HouseholdPresence,
  LockAcquireResult,
} from '../../domain/ports/IHouseholdSessionPort.js';

export type EditLockStatus = 'free' | 'self' | 'peer' | 'offline';

export interface EditLockController {
  status: EditLockStatus;
  holderDisplayName: string | null;
  holderSeat: 0 | 1 | null;
  lockEpoch: number;
  expiresAt: number | null;
  canEdit: boolean;
  isPeerEditing: boolean;
  isOfflineReadOnly: boolean;
  busy: boolean;
  acquire: (reason?: string) => Promise<LockAcquireResult>;
  release: () => Promise<void>;
  takeover: (reason?: string) => Promise<LockAcquireResult>;
}

export function useEditLock(opts: {
  adapter: DoHouseholdSessionAdapter;
  sessionActive: boolean;
  connected: boolean;
  presence: HouseholdPresence | null;
  onPeerTakeover?: (byDisplayName: string) => void;
}): EditLockController {
  const { adapter, sessionActive, connected, presence, onPeerTakeover } = opts;
  const [busy, setBusy] = useState(false);
  const onPeerTakeoverRef = useRef(onPeerTakeover);
  onPeerTakeoverRef.current = onPeerTakeover;

  useEffect(() => {
    const unsub = adapter.onLockRevoked((evt) => {
      onPeerTakeoverRef.current?.(evt.byDisplayName || 'Co-Parent');
    });
    return unsub;
  }, [adapter]);

  const lock = presence?.lock;
  const creds = adapter.getSession();
  const sessionId = adapter.getSessionId();

  let status: EditLockStatus = 'free';
  if (sessionActive) {
    if (!connected) {
      status = 'offline';
    } else if (lock?.locked && lock.holderParentId) {
      if (
        creds &&
        lock.holderParentId === creds.parentId &&
        lock.holderSessionId === sessionId
      ) {
        status = 'self';
      } else {
        status = 'peer';
      }
    }
  }

  // Heartbeat every 20s only while this tab/device actively holds the lock
  useEffect(() => {
    if (!sessionActive || !connected || status !== 'self') return;
    const timer = setInterval(() => {
      void adapter.heartbeatLock();
    }, 20_000);
    return () => clearInterval(timer);
  }, [adapter, sessionActive, connected, status]);

  const acquire = useCallback(
    async (reason = 'edit'): Promise<LockAcquireResult> => {
      setBusy(true);
      try {
        return await adapter.acquireLock(reason);
      } finally {
        setBusy(false);
      }
    },
    [adapter]
  );

  const release = useCallback(async (): Promise<void> => {
    setBusy(true);
    try {
      await adapter.releaseLock();
    } finally {
      setBusy(false);
    }
  }, [adapter]);

  const takeover = useCallback(
    async (reason = 'takeover'): Promise<LockAcquireResult> => {
      setBusy(true);
      try {
        return await adapter.takeoverLock(reason);
      } finally {
        setBusy(false);
      }
    },
    [adapter]
  );

  return {
    status,
    holderDisplayName: lock?.holderDisplayName ?? null,
    holderSeat: lock?.holderSeat ?? null,
    lockEpoch: lock?.lockEpoch ?? adapter.getLockEpoch(),
    expiresAt: lock?.expiresAt ?? null,
    canEdit: !sessionActive || (status !== 'peer' && status !== 'offline'),
    isPeerEditing: sessionActive && status === 'peer',
    isOfflineReadOnly: sessionActive && status === 'offline',
    busy,
    acquire,
    release,
    takeover,
  };
}
