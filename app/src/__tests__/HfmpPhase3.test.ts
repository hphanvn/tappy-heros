/**
 * @file HfmpPhase3.test.ts — preferred cmd/evt topics
 */

import { describe, it, expect } from 'vitest';
import { buildHubCmdTopic, buildHubEvtTopic } from '../domain/entities/HfmpContracts.js';
import {
  buildBandsSyncTopic,
  buildTasksInboundTopic,
  buildTasksOutboundTopic,
} from '../domain/entities/SyncContracts.js';
import { buildHubAdminTopic } from '../domain/entities/HubPairingContracts.js';

describe('HFMP Phase 3 topics', () => {
  it('builds preferred cmd/evt planes', () => {
    expect(buildHubCmdTopic('hh-1', 'HF-HUB-1')).toBe('households/hh-1/hubs/HF-HUB-1/cmd');
    expect(buildHubEvtTopic('hh-1', 'HF-HUB-1')).toBe('households/hh-1/hubs/HF-HUB-1/evt');
  });

  it('keeps legacy topic helpers for alias / migration tests', () => {
    expect(buildTasksOutboundTopic('hh-1', 'HF-HUB-1')).toBe(
      'households/hh-1/hubs/HF-HUB-1/tasks/outbound'
    );
    expect(buildTasksInboundTopic('hh-1', 'HF-HUB-1')).toBe(
      'households/hh-1/hubs/HF-HUB-1/tasks/inbound'
    );
    expect(buildBandsSyncTopic('hh-1', 'HF-HUB-1')).toBe(
      'households/hh-1/hubs/HF-HUB-1/bands/sync'
    );
    expect(buildHubAdminTopic('hh-1', 'HF-HUB-1')).toBe('households/hh-1/hubs/HF-HUB-1/admin');
  });
});
