import React, { useState, useEffect } from 'react';
import {
  Radio,
  Plus,
  Keyboard,
  Check,
  Trash2,
  Send,
  AlertCircle,
  Zap,
  Sparkles,
} from 'lucide-react';
import { QuestBand } from '../../domain/entities/QuestBand.js';
import { ChildProfile } from '../../domain/entities/ChildProfile.js';
import { HubNewBandScannedEvent } from '../../domain/entities/HubSetupContracts.js';
import type { HubPresence } from './hubPresence.js';
import { ChildHeroAvatar } from './ChildHeroAvatar.js';
import { useT } from '../../i18n/index.js';

interface QuestBandsTabProps {
  bands: QuestBand[];
  childrenList: ChildProfile[];
  onAssignBand: (rawUid: string, child: ChildProfile, color: string, serialCode?: string) => void;
  onReassignBand: (rawUid: string, newChild: ChildProfile) => void;
  onUnassignBand: (rawUid: string) => void;
  onSyncBandsToHub: () => void;
  isSyncing?: boolean;
  hubId?: string;
  hubPresence?: HubPresence;
  hubFirmwareVersion?: string;
  lastScannedBand?: HubNewBandScannedEvent | null;
  onSimulateHubTap?: (mockUid?: string) => void;
  onOpenOnboarding?: () => void;
  /** Homescreen recovery — nudge MQTT + hub handshake while Connecting/Offline. */
  onProbeHubPresence?: () => void;
}

export const QuestBandsTab: React.FC<QuestBandsTabProps> = ({
  bands,
  childrenList,
  onAssignBand,
  onReassignBand,
  onUnassignBand,
  onSyncBandsToHub,
  isSyncing = false,
  hubId = '',
  hubPresence = 'connecting',
  lastScannedBand = null,
  onSimulateHubTap,
  onOpenOnboarding,
  onProbeHubPresence,
}) => {
  const t = useT();
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [scanMode, setScanMode] = useState<'hub' | 'manual'>('hub');
  const [scannedUid, setScannedUid] = useState('');
  const [manualSerial, setManualSerial] = useState('');
  const [selectedChildId, setSelectedChildId] = useState(childrenList[0]?.id || '');
  const [selectedColor, setSelectedColor] = useState('dragon_crimson');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (childrenList.length > 0 && !childrenList.some((c) => c.id === selectedChildId)) {
      setSelectedChildId(childrenList[0]!.id);
    }
  }, [childrenList, selectedChildId]);

  useEffect(() => {
    if (lastScannedBand?.uid) {
      setScannedUid(lastScannedBand.uid);
      if (!isAssignModalOpen && childrenList.length > 0) {
        setIsAssignModalOpen(true);
      }
    }
  }, [lastScannedBand, childrenList.length, isAssignModalOpen]);

  const handleAssignSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const child = childrenList.find((c) => c.id === selectedChildId);
    if (!child) return;

    let uidToUse = scannedUid.trim();
    if (!uidToUse && manualSerial.trim()) {
      const cleanSerial = manualSerial.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      uidToUse = `04A1B2C3${cleanSerial.slice(-6).padEnd(6, '0')}`;
    }

    if (!uidToUse) {
      setErrorMessage(t('bands.errNoBand'));
      return;
    }

    try {
      onAssignBand(uidToUse, child, selectedColor, manualSerial || undefined);
      setIsAssignModalOpen(false);
      setScannedUid('');
      setManualSerial('');
      setErrorMessage('');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : t('bands.errAssign'));
    }
  };

  const getColorBadge = (color: string) => {
    switch (color) {
      case 'dragon_crimson':
        return 'bg-red-500 text-white';
      case 'phoenix_gold':
        return 'bg-amber-400 text-cream-ink';
      case 'emerald_forest':
        return 'bg-emerald-500 text-white';
      case 'cyber_slate':
        return 'bg-sky-500 text-white';
      default:
        return 'bg-cream-inkSoft text-white';
    }
  };

  const presenceLabel =
    hubPresence === 'online'
      ? t('bands.online')
      : hubPresence === 'connecting'
        ? t('bands.connecting')
        : t('bands.offline');

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight text-cream-ink">{t('bands.title')}</h2>
          <p className="text-sm text-cream-inkSoft">{t('bands.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {onOpenOnboarding && (
            <button
              type="button"
              onClick={onOpenOnboarding}
              className="flex items-center gap-1 px-3 py-2 rounded-xl bg-cream-card ring-1 ring-black/5 text-vibrant-mint text-xs font-bold active:scale-[0.98] transition-transform duration-200 ease-soft"
              title={t('bands.pairHub')}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{t('bands.setup')}</span>
            </button>
          )}
          <button
            type="button"
            disabled={childrenList.length === 0}
            title={childrenList.length === 0 ? t('bands.addChildFirst') : t('bands.addQuestBand')}
            onClick={() => {
              if (childrenList.length === 0) return;
              setIsAssignModalOpen(true);
              setErrorMessage('');
            }}
            className="flex items-center gap-1 px-3 py-2 rounded-xl bg-cream-card ring-1 ring-black/5 text-cream-ink text-xs font-bold active:scale-[0.98] transition-transform duration-200 ease-soft disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5 text-vibrant-mint" />
            <span>{t('bands.addBand')}</span>
          </button>
          <button
            type="button"
            onClick={onSyncBandsToHub}
            disabled={isSyncing || bands.length === 0 || hubPresence !== 'online'}
            className="flex items-center gap-1 px-3 py-2 rounded-xl bg-vibrant-mint disabled:opacity-40 text-white text-xs font-bold active:scale-[0.98] transition-transform duration-200 ease-soft"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isSyncing ? t('bands.sending') : t('bands.sendBands')}</span>
          </button>
        </div>
      </div>

      <div className="p-3.5 rounded-2xl bg-cream-card ring-1 ring-black/5 flex items-center justify-between text-xs">
        <div className="flex items-center gap-2.5">
          <div className="relative flex items-center justify-center">
            {hubPresence === 'online' ? (
              <>
                <span className="w-2.5 h-2.5 rounded-full bg-vibrant-mint animate-ping absolute opacity-75" />
                <span className="w-2.5 h-2.5 rounded-full bg-vibrant-mint relative z-10" />
              </>
            ) : hubPresence === 'connecting' ? (
              <span className="w-2.5 h-2.5 rounded-full bg-vibrant-sky animate-pulse" />
            ) : (
              <span className="w-2.5 h-2.5 rounded-full bg-cream-inkSoft" />
            )}
          </div>
          <div>
            <span className="text-cream-ink font-semibold block">Hero Hub</span>
            <span className="text-xs text-cream-inkSoft">
              {presenceLabel}
              {hubPresence === 'online' ? ` · ${hubId}` : ''}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hubPresence !== 'online' && onProbeHubPresence ? (
            <button
              type="button"
              onClick={onProbeHubPresence}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cream-sky ring-1 ring-vibrant-sky/30 text-xs font-bold text-vibrant-sky"
              title={t('bands.reconnectHint')}
            >
              <Radio className="w-3 h-3" />
              <span>{t('bands.reconnect')}</span>
            </button>
          ) : null}
          {onSimulateHubTap && (
            <button
              type="button"
              onClick={() => onSimulateHubTap('04A1B2C3D4E5F6')}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cream ring-1 ring-black/5 text-xs font-medium text-cream-inkSoft"
              title={t('bands.simulateTitle')}
            >
              <Zap className="w-3 h-3 text-amber-500" />
              <span>{t('bands.testTap')}</span>
            </button>
          )}
        </div>
      </div>

      {lastScannedBand && !bands.some((b) => b.uid === lastScannedBand.uid) && (
        <div className="p-3.5 rounded-2xl bg-cream-mint ring-1 ring-black/5 flex items-center justify-between gap-3 animate-in slide-in-from-top-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Radio className="w-5 h-5 text-vibrant-mint animate-pulse flex-shrink-0" />
            <div className="text-xs min-w-0">
              <strong className="text-cream-ink block">{t('bands.newBand')}</strong>
              <span className="text-cream-inkSoft font-mono text-xs truncate block">
                {lastScannedBand.uid}
              </span>
            </div>
          </div>
          <button
            type="button"
            disabled={childrenList.length === 0}
            onClick={() => {
              if (childrenList.length === 0) return;
              setScannedUid(lastScannedBand.uid);
              setIsAssignModalOpen(true);
            }}
            className="px-3 py-1.5 rounded-xl bg-vibrant-mint text-white text-xs font-bold flex-shrink-0 disabled:opacity-40"
          >
            {t('bands.assign')}
          </button>
        </div>
      )}

      <div className="space-y-3">
        {bands.length === 0 ? (
          <div className="text-center py-10 rounded-2xl bg-cream-card ring-1 ring-black/5 p-6">
            <Radio className="w-8 h-8 text-cream-inkSoft mx-auto mb-2" />
            <p className="text-sm font-bold text-cream-ink">{t('bands.emptyTitle')}</p>
            <p className="text-xs text-cream-inkSoft mt-1">
              {t('bands.emptyBody')}
            </p>
          </div>
        ) : (
          bands.map((band) => {
            const assignedChild = childrenList.find((c) => c.id === band.childId);
            return (
              <div
                key={band.uid}
                className="rounded-2xl bg-cream-card ring-1 ring-black/5 p-4 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {assignedChild ? (
                    <ChildHeroAvatar
                      heroSlug={assignedChild.activeHeroSlug}
                      avatarDataUrl={assignedChild.avatarDataUrl}
                      stage={1}
                      fallbackLetter={assignedChild.localNickname.charAt(0)}
                      className="w-10 h-10 rounded-full"
                      imgClassName="w-full h-full object-contain p-0.5"
                    />
                  ) : (
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${getColorBadge(band.color)}`}
                    >
                      NFC
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-cream-ink truncate">{band.uid}</span>
                    </div>
                    <p className="text-xs text-cream-inkSoft mt-0.5">
                      {assignedChild?.localNickname || t('bands.unassigned')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <select
                    value={band.childId || ''}
                    onChange={(e) => {
                      const newChild = childrenList.find((c) => c.id === e.target.value);
                      if (newChild) onReassignBand(band.uid, newChild);
                    }}
                    className="text-xs bg-cream ring-1 ring-black/5 rounded-lg px-2 py-1 text-cream-ink focus:outline-none cursor-pointer"
                    title={t('bands.reassign')}
                  >
                    <option value="" disabled>
                      {t('bands.move')}
                    </option>
                    {childrenList.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.localNickname}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => onUnassignBand(band.uid)}
                    className="p-1.5 rounded-lg text-cream-inkSoft hover:text-vibrant-coral hover:bg-cream transition-colors"
                    title={t('bands.unassign')}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {isAssignModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-sm rounded-2xl bg-cream-card ring-1 ring-black/5 p-6 shadow-xl">
            <h3 className="text-lg font-bold text-cream-ink mb-1">{t('bands.assignTitle')}</h3>
            <p className="text-xs text-cream-inkSoft mb-4">
              {t('bands.assignBody')}
            </p>

            <div className="grid grid-cols-2 gap-2 bg-cream p-1 rounded-xl mb-4 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setScanMode('hub')}
                className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg transition-colors ${
                  scanMode === 'hub' ? 'bg-vibrant-mint text-white font-bold' : 'text-cream-inkSoft'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                <span>{t('bands.hubTap')}</span>
              </button>
              <button
                type="button"
                onClick={() => setScanMode('manual')}
                className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg transition-colors ${
                  scanMode === 'manual' ? 'bg-vibrant-mint text-white font-bold' : 'text-cream-inkSoft'
                }`}
              >
                <Keyboard className="w-3.5 h-3.5" />
                <span>{t('bands.code')}</span>
              </button>
            </div>

            {errorMessage && (
              <div className="p-3 rounded-xl bg-cream-peach ring-1 ring-black/5 text-vibrant-coral text-xs flex items-center gap-2 mb-4">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <form onSubmit={handleAssignSubmit} className="space-y-4">
              {scanMode === 'hub' ? (
                <div className="text-center py-5 px-3 rounded-xl bg-cream ring-1 ring-black/5 relative overflow-hidden">
                  {scannedUid ? (
                    <div className="space-y-1 animate-in zoom-in">
                      <div className="w-10 h-10 rounded-full bg-cream-mint text-vibrant-mint mx-auto flex items-center justify-center mb-1">
                        <Check className="w-5 h-5" />
                      </div>
                      <span className="text-xs text-cream-inkSoft block">{t('bands.detected')}</span>
                      <strong className="font-mono text-sm text-vibrant-mint block">{scannedUid}</strong>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="relative w-10 h-10 mx-auto flex items-center justify-center">
                        <div className="absolute inset-0 rounded-full bg-vibrant-mint/20 animate-ping opacity-75" />
                        <Radio className="w-6 h-6 text-vibrant-mint relative z-10" />
                      </div>
                      <p className="text-xs font-semibold text-cream-ink">{t('bands.tapNow')}</p>
                      <span className="text-xs text-cream-inkSoft block">{t('bands.listening', { hubId })}</span>
                      {onSimulateHubTap && (
                        <button
                          type="button"
                          onClick={() => onSimulateHubTap('04A1B2C3D4E5F6')}
                          className="mt-1 px-3 py-1 rounded-lg bg-cream-card ring-1 ring-black/5 text-xs text-cream-inkSoft"
                        >
                          {t('bands.simulateTap')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  <label className="text-xs text-cream-inkSoft font-medium block mb-1">{t('bands.serialCode')}</label>
                  <input
                    type="text"
                    value={manualSerial}
                    onChange={(e) => setManualSerial(e.target.value.toUpperCase())}
                    placeholder={t('bands.serialPlaceholder')}
                    autoFocus
                    className="w-full px-3 py-2 rounded-xl bg-cream ring-1 ring-black/5 text-cream-ink font-mono text-sm focus:ring-vibrant-mint outline-none uppercase"
                  />
                </div>
              )}

              <div>
                <label className="text-xs text-cream-inkSoft font-medium block mb-1">{t('bands.assignTo')}</label>
                <select
                  value={selectedChildId}
                  onChange={(e) => setSelectedChildId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-cream ring-1 ring-black/5 text-cream-ink text-xs focus:ring-vibrant-mint outline-none"
                >
                  {childrenList.length === 0 ? (
                    <option value="">{t('bands.addChildOnKids')}</option>
                  ) : (
                    childrenList.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.localNickname}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="text-xs text-cream-inkSoft font-medium block mb-1">{t('bands.bandColor')}</label>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { id: 'dragon_crimson', name: t('bands.colorCrimson'), bg: 'bg-red-500' },
                    { id: 'phoenix_gold', name: t('bands.colorGold'), bg: 'bg-amber-400' },
                    { id: 'emerald_forest', name: t('bands.colorEmerald'), bg: 'bg-emerald-500' },
                    { id: 'cyber_slate', name: t('bands.colorSlate'), bg: 'bg-sky-500' },
                  ].map((col) => (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => setSelectedColor(col.id)}
                      className={`py-2 rounded-lg text-xs font-bold text-white transition-all ${col.bg} ${
                        selectedColor === col.id ? 'ring-2 ring-cream-ink ring-offset-1' : ''
                      }`}
                    >
                      {col.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAssignModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl ring-1 ring-black/5 text-cream-inkSoft hover:text-cream-ink text-sm font-bold"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={(!scannedUid && !manualSerial) || childrenList.length === 0}
                  className="flex-1 py-2.5 rounded-xl bg-vibrant-mint disabled:opacity-50 text-white font-bold text-sm"
                >
                  {t('bands.linkBand')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
