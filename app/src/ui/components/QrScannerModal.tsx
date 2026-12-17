import React, { useEffect, useRef, useState } from 'react';
import { Camera, Link2, X } from 'lucide-react';
import { parseHubSetupDeepLink, type HubSetupDeepLink } from '../../domain/entities/HubPairingContracts.js';
import { useT } from '../../i18n/index.js';

interface QrScannerModalProps {
  isOpen: boolean;
  onDetected: (link: HubSetupDeepLink, rawUrl: string) => void;
  onClose: () => void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  isOpen,
  onDetected,
  onClose,
}) => {
  const t = useT();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [pastedUrl, setPastedUrl] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let timerId: number | null = null;

    setCameraError(null);
    setCameraActive(false);
    setParseError(null);

    const startCamera = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraError(t('pairing.cameraUnavailable'));
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraActive(true);

        const DetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (opts: { formats: string[] }) => {
              detect: (src: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
            };
          }
        ).BarcodeDetector;

        if (!DetectorCtor) {
          setCameraError(t('pairing.qrDetectorFallback'));
          return;
        }
        const detector = new DetectorCtor({ formats: ['qr_code'] });

        const tick = async () => {
          if (cancelled || !videoRef.current) return;
          if (videoRef.current.readyState >= 2) {
            try {
              const codes = await detector.detect(videoRef.current);
              for (const item of codes) {
                const raw = item.rawValue?.trim();
                if (!raw) continue;
                try {
                  const u = new URL(raw, window.location.origin);
                  const parsed = parseHubSetupDeepLink(u.search, u.hash);
                  if (parsed) {
                    cancelled = true;
                    onDetected(parsed, raw);
                    return;
                  }
                } catch {
                  /* ignore non-URL QR */
                }
              }
            } catch {
              /* ignore transient frame error */
            }
          }
          if (!cancelled) {
            timerId = window.setTimeout(tick, 220);
          }
        };
        timerId = window.setTimeout(tick, 250);
      } catch {
        if (!cancelled) {
          setCameraError(t('pairing.cameraUnavailable'));
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (timerId !== null) clearTimeout(timerId);
      if (stream) {
        stream.getTracks().forEach((tr) => tr.stop());
      }
    };
  }, [isOpen, onDetected, t]);

  if (!isOpen) return null;

  const handlePasteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setParseError(null);
    const trimmed = pastedUrl.trim();
    if (!trimmed) return;
    try {
      const normalized = trimmed.startsWith('http')
        ? trimmed
        : trimmed.startsWith('#') || trimmed.startsWith('?')
          ? `https://app.kiddoji.com/pair${trimmed}`
          : `https://app.kiddoji.com/pair#${trimmed}`;
      const u = new URL(normalized);
      const parsed = parseHubSetupDeepLink(u.search, u.hash);
      if (!parsed) {
        setParseError(t('pairing.invalidQrLink'));
        return;
      }
      onDetected(parsed, trimmed);
    } catch {
      setParseError(t('pairing.invalidQrLink'));
    }
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-cream-ink/50 backdrop-blur-sm p-4 animate-in fade-in">
      <div className="w-full max-w-sm rounded-squircle bg-cream-card border-b-4 border-cream-border p-5 relative space-y-4">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 text-cream-inkSoft hover:text-cream-ink transition-colors"
          aria-label={t('common.close')}
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3">
          <div className="p-2 rounded-2xl bg-sky-100 text-sky-600">
            <Camera className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-extrabold text-base text-cream-ink">
              {t('pairing.scanQrTitle')}
            </h3>
            <p className="text-xs text-cream-inkSoft">{t('pairing.scanQrSubtitle')}</p>
          </div>
        </div>

        <div className="relative rounded-2xl overflow-hidden bg-slate-900 aspect-square flex items-center justify-center">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`w-full h-full object-cover ${cameraActive ? 'opacity-100' : 'opacity-20'}`}
          />
          <div className="pointer-events-none absolute inset-6 rounded-2xl border-2 border-white/70" />
          {cameraError ? (
            <div className="absolute inset-x-4 bottom-3 rounded-xl bg-black/75 px-3 py-2 text-center text-[11px] font-medium text-white">
              {cameraError}
            </div>
          ) : null}
        </div>

        <form onSubmit={handlePasteSubmit} className="space-y-2">
          <label className="block text-[11px] font-bold uppercase tracking-wide text-cream-inkSoft">
            {t('pairing.orPasteLink')}
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              data-testid="qr-paste-input"
              value={pastedUrl}
              onChange={(e) => setPastedUrl(e.target.value)}
              placeholder="https://app.kiddoji.com/pair#h=..."
              className="flex-1 rounded-xl bg-cream-butter border border-cream-border px-3 py-2 text-xs text-cream-ink focus:outline-none focus:ring-2 focus:ring-vibrant-mint"
            />
            <button
              type="submit"
              data-testid="qr-paste-submit"
              disabled={!pastedUrl.trim()}
              className="inline-flex items-center gap-1 rounded-xl bg-vibrant-mint px-3 py-2 text-xs font-extrabold text-white disabled:opacity-40"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>{t('common.continue')}</span>
            </button>
          </div>
          {parseError ? (
            <p className="text-xs font-semibold text-vibrant-coral" role="alert">
              {parseError}
            </p>
          ) : null}
        </form>
      </div>
    </div>
  );
};
