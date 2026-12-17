/**
 * HubSetupContracts.ts
 * 
 * Formal data contracts and wire serialization helpers for the bidirectional
 * Hub setup topic: households/{household_id}/hubs/{hub_id}/setup
 * as specified in docs/app-design/system-architecture.md (§11.5).
 */

export type TagType = 'NTAG213' | 'NTAG215' | 'NTAG216' | 'MIFARE_ULTRALIGHT' | 'UNKNOWN';

export interface HubNewBandScannedEvent {
  action: 'new_band_scanned';
  hub_id: string;
  household_id: string;
  uid: string;
  tag_type: TagType;
  timestamp: string; // ISO 8601
  rssi_dbm?: number;
}

export interface CloudBandAssignedEvent {
  action: 'band_assigned';
  hub_id: string;
  household_id: string;
  uid: string;
  child_id: string;
  nickname: string;
  color: string;
  assigned_at: string; // ISO 8601
  status: 'ACTIVE' | 'REVOKED';
  client_id?: string;
}

/**
 * Builds the canonical MQTT setup topic for a given household and hub.
 */
export function buildHubSetupTopic(householdId: string, hubId: string): string {
  return `households/${householdId}/hubs/${hubId}/setup`;
}

/**
 * Normalizes a scanned NFC tag UID string: removes colons, spaces, and forces uppercase.
 * Supports standard 4-byte (8 hex chars) and 7-byte (14 hex chars) UIDs.
 */
export function normalizeNfcUid(rawUid: string): string {
  const cleaned = rawUid.replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
  if (cleaned.length < 8) {
    throw new Error(`Invalid NFC UID length: ${rawUid}. Expected at least 8 hex characters.`);
  }
  return cleaned;
}

/**
 * Validates and safely parses an incoming raw MQTT payload into a HubNewBandScannedEvent.
 * Returns null if the payload does not match the 'new_band_scanned' contract.
 */
export function parseHubNewBandScannedEvent(payload: string | Uint8Array): HubNewBandScannedEvent | null {
  try {
    const jsonString = typeof payload === 'string' 
      ? payload 
      : new TextDecoder().decode(payload);
    
    const parsed = JSON.parse(jsonString);

    if (parsed && parsed.action === 'new_band_scanned' && typeof parsed.uid === 'string') {
      return {
        action: 'new_band_scanned',
        hub_id: String(parsed.hub_id || ''),
        household_id: String(parsed.household_id || ''),
        uid: normalizeNfcUid(parsed.uid),
        tag_type: (parsed.tag_type as TagType) || 'NTAG213',
        timestamp: parsed.timestamp || new Date().toISOString(),
        rssi_dbm: typeof parsed.rssi_dbm === 'number' ? parsed.rssi_dbm : undefined
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Serializes a CloudBandAssignedEvent into a JSON wire string ready for MQTT dispatch.
 */
export function serializeBandAssignedPayload(params: {
  hubId: string;
  householdId: string;
  uid: string;
  childId: string;
  nickname: string;
  color: string;
  status?: 'ACTIVE' | 'REVOKED';
  assignedAt?: string;
  clientId?: string;
}): string {
  const event: CloudBandAssignedEvent = {
    action: 'band_assigned',
    hub_id: params.hubId,
    household_id: params.householdId,
    uid: normalizeNfcUid(params.uid),
    child_id: params.childId,
    nickname: params.nickname,
    color: params.color,
    assigned_at: params.assignedAt || new Date().toISOString(),
    status: params.status || 'ACTIVE',
    ...(params.clientId ? { client_id: params.clientId } : {}),
  };

  return JSON.stringify(event);
}
