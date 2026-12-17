/**
 * @file HardwareOnboardingPairStatus.test.tsx
 * @description Pair modal must not spin forever when the broker is down, and must
 * show one clear status (not duplicate Pairing… + help + status stacks).
 */

import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { HardwareOnboardingModal } from '../ui/components/HardwareOnboardingModal.js';

vi.mock('../i18n/index.js', () => ({
  useT: () => (key: string) => key,
  rich: (key: string) => key,
}));

describe('HardwareOnboardingModal pair status', () => {
  const base = {
    isOpen: true,
    onClose: () => undefined,
    householdId: 'hh-1',
    currentHubId: 'HF-HUB-8856A680ED18',
    isHubConnected: false,
    pendingNonce: 'a1b2c3',
  };

  it('shows connecting copy when broker is down', () => {
    const html = renderToStaticMarkup(
      <HardwareOnboardingModal
        {...base}
        isMqttConnected={false}
        hubOnline={false}
        autoClaimStatus="idle"
      />
    );
    expect(html).toContain('pairing.connectingThenPair');
    expect(html).toContain('pairing.scannedSubtitle');
    // Post-scan: SoftAP "Need help?" is replaced by scan-specific trouble tips.
    expect(html).toContain('pairing.troubleScan');
    expect(html).not.toContain('pairing.needHelp');
  });

  it('shows waiting-for-hub once broker is up but hub telemetry is not', () => {
    const html = renderToStaticMarkup(
      <HardwareOnboardingModal
        {...base}
        isMqttConnected={true}
        hubOnline={false}
        autoClaimStatus="idle"
      />
    );
    expect(html).toContain('pairing.waitingForHub');
    expect(html).toContain('pairing.waitingForHubHint');
    // One status card — no legacy duplicate "Pairing…" headline row.
    expect(html).not.toMatch(/pairing\.pairing(?!WithHub|Hint)/);
  });

  it('surfaces broker errors with retry instead of a stuck spinner only', () => {
    const html = renderToStaticMarkup(
      <HardwareOnboardingModal
        {...base}
        isMqttConnected={false}
        hubOnline={false}
        mqttConnectError="broker down"
        autoClaimStatus="error"
        autoClaimError="broker down"
        onRetryAutoPair={() => undefined}
      />
    );
    expect(html).toContain('pairing.couldNotPair');
    expect(html).toContain('broker down');
    expect(html).toContain('pairing.retry');
  });

  it('surfaces hub-still-offline timeout with retry (not an infinite wait spinner)', () => {
    const html = renderToStaticMarkup(
      <HardwareOnboardingModal
        {...base}
        isMqttConnected={true}
        hubOnline={false}
        autoClaimStatus="error"
        autoClaimError="pairing.hubStillOffline"
        onRetryAutoPair={() => undefined}
      />
    );
    expect(html).toContain('pairing.couldNotPair');
    expect(html).toContain('pairing.hubStillOffline');
    expect(html).toContain('pairing.retry');
  });

  it('opens manual entry when QR nonce is missing', () => {
    const html = renderToStaticMarkup(
      <HardwareOnboardingModal
        {...base}
        pendingNonce=""
        isMqttConnected={true}
        hubOnline={true}
        autoClaimStatus="idle"
      />
    );
    expect(html).toContain('pairing.pairCode');
    expect(html).toContain('pairing.pairThisPhone');
    expect(html).toContain('pairing.needHelp');
    expect(html).toContain('pairing.manualSubtitle');
    // Live telemetry must not look like an in-flight auto-claim.
    expect(html).toContain('pairing.manualReady');
    expect(html).not.toContain('pairing.pairingWithHub');
  });

  it('keeps manual entry collapsed after a post-scan error (Retry is primary)', () => {
    const html = renderToStaticMarkup(
      <HardwareOnboardingModal
        {...base}
        isMqttConnected={true}
        hubOnline={false}
        autoClaimStatus="error"
        autoClaimError="pairing.hubStillOffline"
        onRetryAutoPair={() => undefined}
      />
    );
    expect(html).toContain('pairing.retry');
    expect(html).toContain('pairing.enterManually');
    // Form fields stay behind the disclosure until the parent opens it.
    expect(html).not.toContain('pairing.pairThisPhone');
  });

  it('renders customizable phone name field in pairing step and success step', () => {
    const pairHtml = renderToStaticMarkup(
      <HardwareOnboardingModal
        {...base}
        isMqttConnected={true}
        hubOnline={true}
        autoClaimStatus="pairing"
      />
    );
    expect(pairHtml).toContain('pairing.phoneNameLabel');

    const successHtml = renderToStaticMarkup(
      <HardwareOnboardingModal
        {...base}
        isMqttConnected={true}
        hubOnline={true}
        autoClaimStatus="success"
      />
    );
    expect(successHtml).toContain('pairing.pairedAs');
    expect(successHtml).toContain('pairing.shownOnHub');
  });

  it('renders Done button instead of Add Child when household already has children', () => {
    const htmlWithKids = renderToStaticMarkup(
      <HardwareOnboardingModal
        {...base}
        isMqttConnected={true}
        hubOnline={true}
        autoClaimStatus="success"
        hasChildren={true}
      />
    );
    expect(htmlWithKids).toContain('common.done');
    expect(htmlWithKids).not.toContain('pairing.addChild');
  });
});
