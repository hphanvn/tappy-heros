import React from 'react';
import {
  CheckCircle2,
  Cpu,
  DownloadCloud,
  Loader2,
  ShieldAlert,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { formatFirmwareVersionLabel } from '../../domain/entities/HubFirmwareUpdate.js';
import { useT } from '../../i18n/index.js';

export interface FirmwareUpdatePromptModalProps {
  isOpen: boolean;
  hubVersion: string;
  cdnVersion: string;
  releaseNotes?: string;
  /** True while the phone is sending the command or waiting for ACK. */
  busy?: boolean;
  /** True while the hub is actively downloading and flashing firmware. */
  isUpdating?: boolean;
  /** Live progress percentage (0 - 100) reported by the hub or smoothly tracked. */
  progressPercent?: number | null;
  /** Live status message received from the hub (e.g. "Pouring in magic... don't unplug!"). */
  progressStatus?: string;
  /** Stage: sending, downloading, verifying, restarting, failed. */
  progressStage?: string;
  /** True when the last percent/status came from a live hub OTA_PROGRESS event. */
  progressLive?: boolean;
  /** Developer mode — show raw OTA state under the progress bar. */
  showDevState?: boolean;
  /** Optional extra debug tokens (presence, hub id, etc.). */
  devStateExtra?: string;
  onUpdateNow: () => void;
  onNotNow: () => void;
}

/**
 * Auto-remind sheet when CDN firmware is newer than the hub,
 * and live real-time upgrade progress display during OTA.
 */
export const FirmwareUpdatePromptModal: React.FC<FirmwareUpdatePromptModalProps> = ({
  isOpen,
  hubVersion,
  cdnVersion,
  releaseNotes,
  busy = false,
  isUpdating = false,
  progressPercent = null,
  progressStatus,
  progressStage = 'downloading',
  progressLive = false,
  showDevState = false,
  devStateExtra,
  onUpdateNow,
  onNotNow,
}) => {
  const t = useT();
  if (!isOpen) return null;

  const cdnLabel = formatFirmwareVersionLabel(cdnVersion) || cdnVersion;
  const hubLabel = formatFirmwareVersionLabel(hubVersion) || hubVersion;

  // Never leave the parent staring at "Starting update…" on the confirm sheet —
  // once we have a progress value (Update Now path), flip to the live upgrade view.
  const showProgressView = isUpdating || (busy && progressPercent !== null);

  const rawPercent = progressPercent !== null ? progressPercent : busy ? 5 : 0;
  const clampedPercent = Math.max(0, Math.min(100, Math.round(rawPercent)));
  const isComplete = clampedPercent >= 100 || progressStage === 'restarting';
  const stageLabel = (progressStage || 'downloading').trim() || 'downloading';

  const stageHeadline = (() => {
    if (isComplete) return t('firmware.restartingHub');
    if (stageLabel === 'sending' || stageLabel === 'connecting') {
      return t('firmware.connectingToHub');
    }
    if (stageLabel === 'verifying') return t('firmware.verifyingOnHub');
    if (stageLabel === 'failed') return progressStatus || t('firmware.downloadingOnHub');
    return t('firmware.downloadingOnHub');
  })();

  const devStateLine = [
    `stage=${stageLabel}`,
    `percent=${clampedPercent}`,
    `live=${progressLive ? '1' : '0'}`,
    `busy=${busy ? '1' : '0'}`,
    `updating=${isUpdating ? '1' : '0'}`,
    progressStatus ? `status=${progressStatus}` : null,
    devStateExtra ? devStateExtra : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-in fade-in duration-200">
      <div
        className="w-full sm:max-w-md bg-cream-card sm:rounded-3xl rounded-t-[1.75rem] shadow-2xl ring-1 ring-black/10 overflow-hidden"
        role="dialog"
        aria-labelledby="firmware-update-title"
        aria-modal="true"
      >
        {showProgressView ? (
          /* Live Real-Time Hub Upgrade View */
          <div className="p-6 flex flex-col items-center text-center">
            {/* Cyber / Cosmic Reactor Animation matching the Hub glass upgrade screen */}
            <div className="relative w-28 h-28 my-3 flex items-center justify-center">
              {/* Outer rotating energy ring */}
              <div
                className="absolute inset-0 rounded-full border-2 border-dashed border-cyan-400/40 animate-spin"
                style={{ animationDuration: '10s' }}
              />
              {/* Counter-rotating cyan ring */}
              <div
                className="absolute inset-2 rounded-full border border-teal-300/50 animate-spin"
                style={{ animationDuration: '6s', animationDirection: 'reverse' }}
              />
              {/* Glowing aura */}
              <div className="absolute inset-3 rounded-full bg-gradient-to-tr from-cyan-500/20 via-emerald-400/20 to-teal-300/30 blur-md animate-pulse" />

              {/* Central Core Icon */}
              <div className="relative z-10 w-16 h-16 rounded-2xl bg-slate-900 border border-cyan-400/50 shadow-lg shadow-cyan-500/30 flex items-center justify-center text-cyan-300">
                {isComplete ? (
                  <CheckCircle2 className="w-8 h-8 text-emerald-400 animate-bounce" />
                ) : (
                  <Zap className="w-8 h-8 text-cyan-400 fill-cyan-400/20 animate-pulse" />
                )}
              </div>

              {/* Floating magical sparkles */}
              <Sparkles className="absolute -top-1 -right-1 w-5 h-5 text-amber-300 animate-pulse" />
              <Cpu className="absolute -bottom-1 -left-1 w-4 h-4 text-cyan-400 animate-pulse" />
            </div>

            {/* Title & Target Version */}
            <h2
              id="firmware-update-title"
              className="text-xl font-black tracking-tight text-cream-ink mt-2"
            >
              {isComplete ? t('firmware.updateSuccess') : t('firmware.updatingTitle')}
            </h2>
            <div className="mt-1 flex items-center gap-2 text-xs font-bold text-cream-inkSoft">
              <span>{hubLabel ? `v${hubLabel}` : 'N/A'}</span>
              <span className="text-cyan-600 font-extrabold">→</span>
              <span className="px-2 py-0.5 rounded-full bg-cyan-100 text-cyan-800 ring-1 ring-cyan-500/30 font-black">
                {cdnLabel ? `v${cdnLabel}` : 'N/A'}
              </span>
            </div>

            {/* Percentage Display */}
            <div className="mt-5 w-full flex items-baseline justify-between px-1">
              <span className="text-xs font-bold uppercase tracking-wider text-cream-inkSoft">
                {stageHeadline}
              </span>
              <span className="text-2xl font-black tabular-nums text-cream-ink">
                {clampedPercent}%
              </span>
            </div>

            {/* Live Animated Progress Bar */}
            <div className="mt-2 w-full h-4 bg-slate-100 rounded-full p-0.5 ring-1 ring-black/10 overflow-hidden relative shadow-inner">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-500 transition-all duration-300 ease-out relative"
                style={{ width: `${Math.max(clampedPercent, 4)}%` }}
              >
                {/* Shimmer light reflection */}
                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/40 to-transparent animate-[pulse_1.5s_infinite]" />
              </div>
            </div>

            {/* Dev-mode: raw OTA state under the progress bar */}
            {showDevState ? (
              <p
                className="mt-2 w-full text-left font-mono text-[10px] leading-snug text-cream-inkSoft/90 break-all px-0.5"
                data-testid="ota-dev-state"
              >
                {devStateLine}
              </p>
            ) : null}

            {/* Live Hub Status Message */}
            <div className="mt-4 w-full p-3 rounded-2xl bg-cream ring-1 ring-black/5 flex items-center gap-3 text-left">
              <div className="relative flex h-3 w-3 shrink-0">
                {!isComplete && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75" />
                )}
                <span
                  className={`relative inline-flex rounded-full h-3 w-3 ${
                    isComplete ? 'bg-emerald-500' : 'bg-cyan-500'
                  }`}
                />
              </div>
              <p className="text-xs font-bold text-cream-ink min-w-0 flex-1 leading-snug break-words">
                {progressStatus ||
                  (isComplete
                    ? t('firmware.restartingHub')
                    : t('firmware.downloadingOnHub'))}
              </p>
            </div>

            {/* Keep Plugged In Notice */}
            <div className="mt-3 w-full p-3 rounded-2xl bg-amber-500/10 ring-1 ring-amber-500/20 flex items-start gap-2.5 text-left">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <p className="text-[11px] font-semibold text-amber-900 leading-snug">
                {t('firmware.keepPluggedInWarning')}
              </p>
            </div>
          </div>
        ) : (
          /* Standard Update Confirmation Prompt */
          <>
            <div className="px-5 pt-5 pb-4 flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-cream-mint text-vibrant-mint flex items-center justify-center shrink-0">
                <DownloadCloud className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2
                  id="firmware-update-title"
                  className="text-lg font-extrabold tracking-tight text-cream-ink"
                >
                  {t('firmware.promptTitle')}
                </h2>
                <p className="mt-1 text-sm text-cream-inkSoft leading-snug">
                  {hubLabel
                    ? t('firmware.promptBodyWithHub', { version: cdnLabel, hubVersion: hubLabel })
                    : t('firmware.promptBody', { version: cdnLabel })}
                </p>
              </div>
              <button
                type="button"
                onClick={onNotNow}
                disabled={busy}
                className="p-2 rounded-full text-cream-inkSoft hover:text-cream-ink hover:bg-cream shrink-0 disabled:opacity-50"
                aria-label={t('common.dismiss')}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 pb-3 grid grid-cols-2 gap-2">
              <div className="rounded-2xl bg-cream ring-1 ring-black/5 px-3 py-2.5">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-cream-inkSoft">
                  {t('firmware.currentLabel')}
                </p>
                <p className="mt-0.5 text-sm font-extrabold text-cream-ink tabular-nums leading-snug break-words">
                  {hubLabel || 'N/A'}
                </p>
              </div>
              <div className="rounded-2xl bg-cream-mint/60 ring-1 ring-vibrant-mint/30 px-3 py-2.5">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-vibrant-mint">
                  {t('firmware.latestLabel')}
                </p>
                <p className="mt-0.5 text-sm font-extrabold text-cream-ink tabular-nums leading-snug break-words">
                  {cdnLabel}
                </p>
              </div>
            </div>

            {releaseNotes ? (
              <div className="px-5 pb-3">
                <p className="text-xs text-cream-inkSoft leading-relaxed whitespace-pre-wrap rounded-2xl bg-cream ring-1 ring-black/5 p-3">
                  {releaseNotes}
                </p>
              </div>
            ) : null}

            <div className="px-5 pb-5 space-y-2">
              <button
                type="button"
                onClick={onUpdateNow}
                disabled={busy}
                className="w-full py-3.5 rounded-2xl bg-vibrant-mint text-white font-extrabold text-sm active:scale-[0.98] transition-transform disabled:opacity-70 flex items-center justify-center gap-2 shadow-lg shadow-vibrant-mint/25"
              >
                {busy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
                    <span>{t('firmware.sending')}</span>
                  </>
                ) : (
                  <span>{t('firmware.updateNow')}</span>
                )}
              </button>
              <button
                type="button"
                onClick={onNotNow}
                disabled={busy}
                className="w-full py-3 rounded-2xl bg-cream ring-1 ring-black/5 text-cream-ink font-bold text-sm active:scale-[0.98] transition-transform disabled:opacity-50"
              >
                {t('firmware.remindLater')}
              </button>
              <p className="text-xs text-cream-inkSoft text-center leading-snug px-1">
                {busy ? t('firmware.sendingHint') : t('firmware.promptFooter')}
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
