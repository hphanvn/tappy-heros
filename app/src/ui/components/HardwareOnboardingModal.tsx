import React, { useEffect, useState } from 'react';
import {
  Check,
  ArrowRight,
  Sparkles,
  X,
  Loader2,
  ChevronDown,
  ChevronUp,
  Wifi,
  Radio,
  Link2,
  Smartphone,
  QrCode,
  KeyRound,
} from 'lucide-react';
import { ExpandableDetail } from './ExpandableDetail.js';
import { QrScannerModal } from './QrScannerModal.js';
import { rich, useT } from '../../i18n/index.js';
import { getPhoneName, setPhoneName } from '../../domain/entities/DeviceIdentity.js';
import type { HubSetupDeepLink } from '../../domain/entities/HubPairingContracts.js';
import { formatRecoveryCode } from '../../domain/entities/PairingCrypto.js';

type WizardStep = 'pair' | 'success';

type PairPhase = 'connecting' | 'waiting_hub' | 'pairing' | 'error';

interface HardwareOnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  householdId: string;
  currentHubId: string;
  isHubConnected: boolean;
  /** Nonce from Pair QR deep link — when set, auto-claim runs once MQTT + hub are up. */
  pendingNonce?: string;
  pendingPairEpoch?: string;
  pendingPairSecret?: string;
  revokedNotice?: boolean;
  pairMode?: 'primary' | 'coparent';
  householdGen?: number;
  isMqttConnected?: boolean;
  /** True when telemetry from this hubId has been seen recently. */
  hubOnline?: boolean;
  /** Broker connect failure (shown instead of an infinite spinner). */
  mqttConnectError?: string | null;
  autoClaimStatus?: 'idle' | 'pairing' | 'success' | 'error';
  autoClaimError?: string | null;
  onClaimHub?: (hubId: string, nonce: string) => void | Promise<void>;
  onClaimV2?: (
    hubId: string,
    pairEpoch: string,
    pairSecret: string,
    recoveryCode?: string
  ) => void | Promise<void>;
  onDetectedQrLink?: (
    link: HubSetupDeepLink,
    rawUrl: string,
    recoveryCode?: string
  ) => void | Promise<void>;
  onRedeemSurfaceLink?: (hubId: string, code: string) => void | Promise<void>;
  onJoinCoParent?: (hubId: string, nonce: string, householdGen?: number) => void | Promise<void>;
  /** Reset stuck auto-claim / retry after broker or hub errors. */
  onRetryAutoPair?: () => void;
  /** After successful pair — continue household setup. */
  onContinueToAddChild?: () => void;
  /** Notified when parent updates the phone's friendly name */
  onPhoneNameChanged?: (newName: string) => void;
  /** Whether the household already has registered children */
  hasChildren?: boolean;
}

function resolvePairPhase(opts: {
  mqttConnectError: string | null;
  autoClaimStatus: 'idle' | 'pairing' | 'success' | 'error';
  isMqttConnected: boolean;
  hubOnline: boolean;
  hasPendingNonce: boolean;
}): PairPhase {
  if (opts.autoClaimStatus === 'error' || opts.mqttConnectError) return 'error';
  if (!opts.isMqttConnected) return 'connecting';
  // Only show "Pairing…" while auto-claim is actually in flight (or about to be,
  // once the hub is online with a QR nonce). hubOnline alone must not imply pairing —
  // a manual-entry sheet with live telemetry used to look mid-claim with an empty code.
  if (opts.autoClaimStatus === 'pairing') return 'pairing';
  if (opts.hasPendingNonce && opts.hubOnline) return 'pairing';
  // Manual path (no QR nonce): never claim "Pairing…" just because telemetry is live.
  return 'waiting_hub';
}

/**
 * Pair-only modal. Wi-Fi setup lives on the hub (SoftAP / Kiddoji-Setup + captive portal),
 * including retries after wrong password — the app never configures hub Wi‑Fi.
 *
 * One status card, one primary action. SoftAP tips and manual Hub ID stay behind
 * progressive disclosure so a post-scan wait is not a wall of duplicate chrome.
 */
export const HardwareOnboardingModal: React.FC<HardwareOnboardingModalProps> = ({
  isOpen,
  onClose,
  currentHubId,
  isHubConnected: _isHubConnected,
  pendingNonce = '',
  pendingPairEpoch = '',
  pendingPairSecret = '',
  revokedNotice = false,
  pairMode = 'primary',
  householdGen = 0,
  isMqttConnected = false,
  hubOnline = false,
  mqttConnectError = null,
  autoClaimStatus = 'idle',
  autoClaimError = null,
  onClaimHub,
  onClaimV2,
  onDetectedQrLink,
  onRedeemSurfaceLink,
  onJoinCoParent,
  onRetryAutoPair,
  onContinueToAddChild,
  onPhoneNameChanged,
  hasChildren = false,
}) => {
  const t = useT();
  const [currentStep, setCurrentStep] = useState<WizardStep>(() =>
    autoClaimStatus === 'success' ? 'success' : 'pair'
  );
  const [hubIdInput, setHubIdInput] = useState(currentHubId);
  const [nonceInput, setNonceInput] = useState(pendingNonce);
  const [phoneNameInput, setPhoneNameInput] = useState(() => getPhoneName());
  const [joinAsCoParent, setJoinAsCoParent] = useState(() => pairMode === 'coparent');
  // Open manual immediately when QR did not carry a nonce or joining as co-parent.
  const [showManual, setShowManual] = useState(
    () => !(pendingNonce.trim() || (pendingPairEpoch.trim() && pendingPairSecret.trim())) || pairMode === 'coparent'
  );
  const [pairingBusy, setPairingBusy] = useState(false);
  const [pairingError, setPairingError] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [recoveryCodeInput, setRecoveryCodeInput] = useState('');
  const [showRecoveryInput, setShowRecoveryInput] = useState(false);
  const [surfaceCodeInput, setSurfaceCodeInput] = useState('');
  const [showSurfaceLink, setShowSurfaceLink] = useState(false);
  const [surfaceBusy, setSurfaceBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setCurrentStep(autoClaimStatus === 'success' ? 'success' : 'pair');
    setHubIdInput(currentHubId);
    setNonceInput(pendingNonce);
    setPhoneNameInput(getPhoneName());
    setJoinAsCoParent(pairMode === 'coparent');
    setPairingError(null);
    const hasV2Scan = Boolean(pendingPairEpoch.trim() && pendingPairSecret.trim());
    // Keep manual open when nonce is missing or joining as Co-Parent so name/code can be confirmed.
    setShowManual((!pendingNonce && !hasV2Scan) || pairMode === 'coparent');
  }, [isOpen, currentHubId, pendingNonce, pendingPairEpoch, pendingPairSecret, autoClaimStatus, pairMode]);

  const handlePhoneNameChange = (val: string) => {
    setPhoneNameInput(val);
    const trimmed = val.trim();
    setPhoneName(trimmed);
    onPhoneNameChanged?.(trimmed || getPhoneName());
  };

  // If a deep-link nonce arrives while the modal is already open, never leave the
  // pair-code field blank (iOS often expands manual before state settles).
  useEffect(() => {
    if (!isOpen || !pendingNonce) return;
    setNonceInput((prev) => (prev.trim() ? prev : pendingNonce));
  }, [isOpen, pendingNonce]);

  useEffect(() => {
    if (!isOpen) return;
    if (autoClaimStatus === 'success') {
      setCurrentStep('success');
    }
    if (autoClaimStatus === 'error' && autoClaimError) {
      setPairingError(autoClaimError);
      setCurrentStep('pair');
      // Keep manual collapsed after a QR scan failure — Retry is the primary path.
      // Only force manual open when there was never a nonce (typed-entry flow).
      if (!pendingNonce) setShowManual(true);
    }
  }, [isOpen, autoClaimStatus, autoClaimError, pendingNonce]);

  if (!isOpen) return null;

  const handlePairHubSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPairingError(null);
    const hub = hubIdInput.trim().toUpperCase();
    const nonce = nonceInput.trim() || pendingNonce.trim();
    const v2Epoch = pendingPairEpoch.trim();
    const v2Secret = pendingPairSecret.trim();
    const rcFormatted = recoveryCodeInput.trim() ? formatRecoveryCode(recoveryCodeInput) : undefined;

    if (!joinAsCoParent && v2Epoch && v2Secret && onClaimV2 && hub) {
      if (!isMqttConnected) {
        setPairingError(mqttConnectError || t('pairing.brokerNotReady'));
        return;
      }
      setPairingBusy(true);
      try {
        await onClaimV2(hub, v2Epoch, v2Secret, rcFormatted);
        setCurrentStep('success');
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setPairingError(message);
      } finally {
        setPairingBusy(false);
      }
      return;
    }

    if (!hub || !nonce) {
      setPairingError(t('pairing.needHubAndCode'));
      setShowManual(true);
      return;
    }
    if (joinAsCoParent && onJoinCoParent) {
      setPairingBusy(true);
      try {
        await onJoinCoParent(hub, nonce, householdGen);
        setCurrentStep('success');
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setPairingError(message);
      } finally {
        setPairingBusy(false);
      }
      return;
    }
    if (!onClaimHub) {
      onClose();
      return;
    }
    if (!isMqttConnected) {
      setPairingError(mqttConnectError || t('pairing.brokerNotReady'));
      return;
    }
    setPairingBusy(true);
    try {
      await onClaimHub(hub, nonce);
      setCurrentStep('success');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setPairingError(message);
    } finally {
      setPairingBusy(false);
    }
  };

  const handleSurfaceLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onRedeemSurfaceLink || surfaceBusy) return;
    const hub = hubIdInput.trim().toUpperCase();
    const code = surfaceCodeInput.trim();
    if (!hub || !code) return;
    setPairingError(null);
    setSurfaceBusy(true);
    try {
      await onRedeemSurfaceLink(hub, code);
      setCurrentStep('success');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setPairingError(message);
    } finally {
      setSurfaceBusy(false);
    }
  };

  const handleContinueChild = () => {
    onClose();
    if (!hasChildren) {
      onContinueToAddChild?.();
    }
  };

  const hasScan = Boolean(
    pendingNonce.trim() || (pendingPairEpoch.trim() && pendingPairSecret.trim())
  );
  const phase = resolvePairPhase({
    mqttConnectError,
    autoClaimStatus,
    isMqttConnected,
    hubOnline,
    hasPendingNonce: hasScan,
  });
  const displayHubId = (currentHubId || hubIdInput).trim();
  const statusTitle =
    phase === 'error'
      ? t('pairing.couldNotPair')
      : phase === 'connecting'
        ? t('pairing.connectingThenPair')
        : phase === 'pairing'
          ? t('pairing.pairingWithHub')
          : hasScan
            ? t('pairing.waitingForHub')
            : t('pairing.manualReady');
  const statusHint =
    phase === 'connecting'
      ? t('pairing.connectingHint')
      : phase === 'pairing' && hasScan
        ? t('pairing.pairingHint')
        : phase === 'waiting_hub' && hasScan
          ? t('pairing.waitingForHubHint')
          : phase === 'waiting_hub' && !hasScan
            ? t('pairing.manualReadyHint')
            : null;
  // Lock while busy, mid auto-claim, or broker still down (co-parent join uses DO HTTP first).
  const pairButtonLocked =
    pairingBusy ||
    (!joinAsCoParent && !isMqttConnected) ||
    (!joinAsCoParent && autoClaimStatus === 'pairing' && isMqttConnected);
  const errorText = pairingError || autoClaimError || (!joinAsCoParent ? mqttConnectError : null);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4 animate-in fade-in">
      <div className="w-full max-w-md rounded-3xl bg-cream-card ring-1 ring-black/5 shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 pt-5 pb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cream-mint text-vibrant-mint flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="ui-headline truncate">
                {joinAsCoParent ? t('pairing.coparentTitle') : t('pairing.title')}
              </h2>
              {joinAsCoParent ? (
                <p className="ui-footnote mt-0.5 truncate">{t('pairing.coparentSubtitle')}</p>
              ) : hasScan ? (
                <p className="ui-footnote mt-0.5 truncate">{t('pairing.scannedSubtitle')}</p>
              ) : (
                <p className="ui-footnote mt-0.5 truncate">{t('pairing.manualSubtitle')}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-cream-inkSoft hover:text-cream-ink hover:bg-cream transition-colors shrink-0"
            aria-label={t('common.close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pb-5 overflow-y-auto space-y-4 flex-1">
          {currentStep === 'pair' && (
            <div className="space-y-4 animate-in fade-in">
              {revokedNotice && !errorText ? (
                <div
                  data-testid="hub-revoked-banner"
                  className="rounded-2xl bg-cream-butter border border-vibrant-sun/40 px-3.5 py-2.5 text-xs font-semibold text-cream-ink"
                >
                  {t('pairing.hubRevokedNotice')}
                </div>
              ) : null}

              {!hasScan && !joinAsCoParent ? (
                <button
                  type="button"
                  data-testid="scan-hub-qr-btn"
                  onClick={() => setScannerOpen(true)}
                  className="w-full py-3 rounded-2xl bg-vibrant-mint text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-forge active:scale-[0.98] transition-transform"
                >
                  <QrCode className="w-4 h-4" aria-hidden />
                  <span>{t('pairing.scanQrBtn')}</span>
                </button>
              ) : null}

              {/* Single status surface — no duplicate “Pairing…” header above this. */}
              <div
                className={`rounded-2xl p-4 ring-1 ${
                  phase === 'error'
                    ? 'bg-cream-peach/60 ring-vibrant-coral/20'
                    : 'bg-cream ring-black/5'
                }`}
                role="status"
                aria-live="polite"
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      phase === 'error'
                        ? 'bg-cream-peach text-vibrant-coral'
                        : 'bg-cream-mint text-vibrant-mint'
                    }`}
                  >
                    {phase === 'error' ? (
                      <X className="w-5 h-5" />
                    ) : (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-sm font-bold text-cream-ink leading-snug">{statusTitle}</p>
                    {displayHubId ? (
                      <p className="text-xs text-cream-inkSoft font-mono break-all">
                        {t('pairing.hubLabel', { id: displayHubId })}
                      </p>
                    ) : null}
                    {statusHint ? (
                      <p className="text-xs text-cream-inkSoft leading-relaxed pt-0.5">
                        {statusHint}
                      </p>
                    ) : null}
                  </div>
                </div>

                {phase !== 'error' ? (
                  <ol className="mt-4 grid grid-cols-3 gap-2" aria-hidden>
                    {(
                      [
                        ['connecting', t('pairing.stepCloud'), Wifi],
                        ['waiting_hub', t('pairing.stepHub'), Radio],
                        ['pairing', t('pairing.stepPair'), Link2],
                      ] as const
                    ).map(([key, label, Icon]) => {
                      const order = { connecting: 0, waiting_hub: 1, pairing: 2, error: -1 } as const;
                      const current = order[phase];
                      const step = order[key];
                      const done = current > step;
                      const active = current === step;
                      return (
                        <li
                          key={key}
                          className={`rounded-xl px-2 py-2 text-center ${
                            active
                              ? 'bg-cream-mint/80 text-vibrant-mint'
                              : done
                                ? 'bg-cream-card text-cream-inkSoft'
                                : 'bg-cream-card/60 text-cream-inkSoft/70'
                          }`}
                        >
                          <Icon
                            className={`w-3.5 h-3.5 mx-auto mb-1 ${active ? 'opacity-100' : 'opacity-50'}`}
                          />
                          <span className="block text-[10px] font-semibold leading-tight">
                            {label}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                ) : null}
              </div>

              {/* Friendly phone name input */}
              <div className="rounded-2xl bg-cream p-3.5 ring-1 ring-black/5 space-y-1.5">
                <label className="text-xs font-semibold text-cream-ink flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-vibrant-mint" />
                    {t('pairing.phoneNameLabel')}
                  </span>
                  <span className="text-[10px] text-cream-inkSoft font-normal">
                    {t('pairing.phoneNameHint')}
                  </span>
                </label>
                <input
                  type="text"
                  maxLength={32}
                  data-testid="pairing-phone-name-input"
                  value={phoneNameInput}
                  onChange={(e) => handlePhoneNameChange(e.target.value)}
                  placeholder={joinAsCoParent ? t('pairing.yourNamePlaceholder') : t('pairing.phoneNamePlaceholder')}
                  className="w-full px-3 py-2 text-xs bg-cream-card rounded-xl border border-cream-border text-cream-ink font-semibold focus:outline-none focus:ring-1 focus:ring-vibrant-mint placeholder:text-cream-inkSoft/50"
                />
              </div>

              {errorText ? (
                <p className="text-xs text-vibrant-coral font-medium leading-snug px-0.5">
                  {errorText}
                </p>
              ) : null}

              {phase === 'error' && onRetryAutoPair ? (
                <button
                  type="button"
                  onClick={onRetryAutoPair}
                  className="w-full py-3 rounded-2xl bg-vibrant-mint text-white font-bold text-sm active:scale-[0.98] transition-transform"
                >
                  {t('pairing.retry')}
                </button>
              ) : null}

              <ExpandableDetail
                label={hasScan ? t('pairing.troubleScan') : t('pairing.needHelp')}
                defaultOpen={!hasScan && !showManual}
              >
                <ol className="list-decimal list-inside space-y-1.5">
                  {hasScan ? (
                    <>
                      <li>{t('pairing.scanHelp1')}</li>
                      <li>{t('pairing.scanHelp2')}</li>
                      <li>{t('pairing.scanHelp3')}</li>
                    </>
                  ) : (
                    <>
                      <li>
                        {rich(t('pairing.help1'), {
                          ssid: <span className="font-mono text-cream-ink">Kiddoji-Setup</span>,
                        })}
                      </li>
                      <li>{t('pairing.help2')}</li>
                      <li>{t('pairing.help3')}</li>
                    </>
                  )}
                </ol>
              </ExpandableDetail>

              <div className="rounded-2xl ring-1 ring-black/5 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowManual((v) => !v)}
                  className="w-full flex items-center justify-between px-3.5 py-3 text-xs font-semibold text-cream-inkSoft hover:text-cream-ink hover:bg-cream transition-colors"
                  aria-expanded={showManual}
                >
                  <span>{t('pairing.enterManually')}</span>
                  {showManual ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>

                {showManual ? (
                  <form
                    onSubmit={handlePairHubSubmit}
                    className="space-y-3 px-3.5 pb-3.5 pt-0 border-t border-cream-border"
                  >
                    <div className="pt-3">
                      <label className="text-xs text-cream-inkSoft font-medium block mb-1">
                        {t('pairing.hubId')}
                      </label>
                      <input
                        type="text"
                        value={hubIdInput}
                        onChange={(e) => setHubIdInput(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-cream ring-1 ring-black/5 text-cream-ink font-mono text-xs focus:ring-vibrant-mint outline-none"
                      />
                    </div>

                    <div>
                      <label className="text-sm text-cream-inkSoft font-medium block mb-1">
                        {t('pairing.pairCode')}
                      </label>
                      <input
                        type="text"
                        value={nonceInput}
                        onChange={(e) => setNonceInput(e.target.value)}
                        placeholder={t('pairing.pairCodePlaceholder')}
                        autoCapitalize="off"
                        autoCorrect="off"
                        spellCheck={false}
                        className="w-full px-3 py-2.5 rounded-xl bg-cream ring-1 ring-black/5 text-cream-ink font-mono text-base focus:ring-vibrant-mint outline-none"
                      />
                      <p className="ui-footnote mt-1.5">{t('pairing.pairCodeHint')}</p>
                    </div>

                    {onJoinCoParent ? (
                      <label className="flex items-center gap-2 pt-1 text-xs text-cream-inkSoft cursor-pointer select-none">
                        <input
                          type="checkbox"
                          data-testid="toggle-coparent-mode"
                          checked={joinAsCoParent}
                          onChange={(e) => setJoinAsCoParent(e.target.checked)}
                          className="rounded border-cream-border text-vibrant-mint focus:ring-vibrant-mint"
                        />
                        <span>{t('pairing.joinCoParentToggle')}</span>
                      </label>
                    ) : null}

                    {!joinAsCoParent ? (
                      <div className="space-y-1.5">
                        <button
                          type="button"
                          data-testid="recovery-toggle-btn"
                          onClick={() => setShowRecoveryInput((v) => !v)}
                          className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-cream-inkSoft hover:text-cream-ink"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-vibrant-sun" aria-hidden />
                          <span>{t('pairing.recoveryCodeLabel')}</span>
                        </button>
                        {showRecoveryInput ? (
                          <div className="space-y-1">
                            <input
                              type="text"
                              data-testid="pairing-recovery-code-input"
                              value={recoveryCodeInput}
                              onChange={(e) => setRecoveryCodeInput(e.target.value)}
                              placeholder={t('pairing.recoveryCodePlaceholder')}
                              className="w-full px-3 py-2 rounded-xl bg-cream ring-1 ring-black/5 text-cream-ink font-mono text-xs uppercase focus:ring-vibrant-mint outline-none"
                            />
                            <p className="text-[10px] text-cream-inkSoft leading-snug">
                              {t('pairing.recoveryCodeHint')}
                            </p>
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    <button
                      type="submit"
                      data-testid={joinAsCoParent ? 'join-coparent-submit' : 'pair-primary-submit'}
                      disabled={
                        pairButtonLocked ||
                        !hubIdInput.trim() ||
                        (!joinAsCoParent &&
                          !(pendingPairEpoch.trim() && pendingPairSecret.trim()) &&
                          !(nonceInput.trim() || pendingNonce.trim())) ||
                        (joinAsCoParent && !(nonceInput.trim() || pendingNonce.trim()))
                      }
                      className="w-full py-2.5 rounded-xl bg-cream-ink text-white font-bold text-xs active:scale-[0.98] transition-transform disabled:opacity-60"
                    >
                      {pairingBusy
                        ? t('pairing.pairing')
                        : joinAsCoParent
                          ? t('pairing.joinAsCoParent')
                          : t('pairing.pairThisPhone')}
                    </button>
                  </form>
                ) : null}
              </div>

              {!joinAsCoParent && onRedeemSurfaceLink ? (
                <div className="rounded-2xl ring-1 ring-black/5 overflow-hidden">
                  <button
                    type="button"
                    data-testid="surface-link-toggle"
                    onClick={() => setShowSurfaceLink((v) => !v)}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-cream-inkSoft hover:text-cream-ink hover:bg-cream transition-colors"
                    aria-expanded={showSurfaceLink}
                  >
                    <span>{t('pairing.surfaceLinkTitle')}</span>
                    {showSurfaceLink ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                  {showSurfaceLink ? (
                    <form
                      onSubmit={handleSurfaceLinkSubmit}
                      className="space-y-2.5 px-3.5 pb-3.5 pt-2 border-t border-cream-border"
                    >
                      <p className="text-[11px] text-cream-inkSoft leading-snug">
                        {t('pairing.surfaceLinkDesc')}
                      </p>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          data-testid="surface-link-code-input"
                          inputMode="numeric"
                          maxLength={8}
                          value={surfaceCodeInput}
                          onChange={(e) => setSurfaceCodeInput(e.target.value)}
                          placeholder={t('pairing.surfaceLinkCodePlaceholder')}
                          className="flex-1 px-3 py-2 rounded-xl bg-cream ring-1 ring-black/5 text-cream-ink font-mono text-xs tracking-widest focus:ring-vibrant-mint outline-none"
                        />
                        <button
                          type="submit"
                          data-testid="surface-link-submit"
                          disabled={surfaceBusy || !hubIdInput.trim() || !surfaceCodeInput.trim()}
                          className="px-3.5 py-2 rounded-xl bg-vibrant-sky text-white font-bold text-xs disabled:opacity-50"
                        >
                          {surfaceBusy ? t('common.working') : t('pairing.surfaceLinkRedeemBtn')}
                        </button>
                      </div>
                    </form>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}

          {currentStep === 'success' && (
            <div className="space-y-5 animate-in fade-in text-center py-2">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-cream-mint text-vibrant-mint flex items-center justify-center">
                <Check className="w-7 h-7" />
              </div>
              <div>
                <h3 className="text-base font-bold text-cream-ink">{t('pairing.successTitle')}</h3>
                <p className="text-xs text-cream-inkSoft mt-1">{t('pairing.successBody')}</p>
              </div>

              <div className="rounded-2xl bg-cream p-3 ring-1 ring-black/5 text-left flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-cream-mint text-vibrant-mint flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" />
                </span>
                <div className="flex-1 min-w-0">
                  <span className="text-[10px] font-semibold text-cream-inkSoft uppercase tracking-wider block">
                    {t('pairing.pairedAs')}
                  </span>
                  <input
                    type="text"
                    maxLength={32}
                    value={phoneNameInput}
                    onChange={(e) => handlePhoneNameChange(e.target.value)}
                    placeholder={t('pairing.phoneNamePlaceholder')}
                    className="w-full mt-0.5 px-2.5 py-1 text-xs bg-cream-card rounded-lg border border-cream-border text-cream-ink font-bold focus:outline-none focus:ring-1 focus:ring-vibrant-mint"
                  />
                  <span className="text-[11px] text-vibrant-mint font-medium block mt-0.5">
                    {t('pairing.shownOnHub')}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleContinueChild}
                className="w-full py-3 rounded-2xl bg-vibrant-mint text-white font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
              >
                <span>{hasChildren ? t('common.done') : t('pairing.addChild')}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="text-xs font-semibold text-cream-inkSoft hover:text-cream-ink"
              >
                {t('pairing.later')}
              </button>
            </div>
          )}
        </div>
      </div>

      <QrScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(link, rawUrl) => {
          setScannerOpen(false);
          const rcFormatted = recoveryCodeInput.trim()
            ? formatRecoveryCode(recoveryCodeInput)
            : undefined;
          if (onDetectedQrLink) {
            void onDetectedQrLink(link, rawUrl, rcFormatted);
            return;
          }
          if (link.mode === 'coparent' && link.nonce && onJoinCoParent) {
            void onJoinCoParent(link.hubId, link.nonce, link.householdGen);
            return;
          }
          if (link.pairEpoch && link.pairSecret && onClaimV2) {
            void onClaimV2(link.hubId, link.pairEpoch, link.pairSecret, rcFormatted);
            return;
          }
          if (link.nonce && onClaimHub) {
            void onClaimHub(link.hubId, link.nonce);
          }
        }}
      />
    </div>
  );
};
