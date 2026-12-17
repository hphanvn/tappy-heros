import React from 'react';
import { ArrowUp, Check, Loader2, Mic, Square, X } from 'lucide-react';
import { QUICK_QUEST_TEMPLATES } from '../../../domain/services/HouseholdQuestSync.js';
import type { QuestVoiceCaptureState } from '../../../adapters/audio/questVoiceCapture.js';
import { useI18n } from '../../../i18n/index.js';
import { formatQuestTime, templateTitle } from './questHelpers.js';

export type QuickTemplateItem = (typeof QUICK_QUEST_TEMPLATES)[number];

interface QuestQuickBarProps {
  commandText: string;
  onCommandTextChange: (value: string) => void;
  onSubmitText: () => void;
  voiceState: QuestVoiceCaptureState;
  voiceSeconds: number;
  interimTranscript: string;
  parsing: boolean;
  voiceError: string | null;
  voiceSupported: boolean;
  onStartVoice: () => void;
  onStopVoice: () => void;
  onCancelVoice: () => void;
  onQuickTemplate: (tmpl: QuickTemplateItem) => void;
  existingTitles: Set<string>;
  disabled?: boolean;
}

export const QuestQuickBar: React.FC<QuestQuickBarProps> = ({
  commandText,
  onCommandTextChange,
  onSubmitText,
  voiceState,
  voiceSeconds,
  interimTranscript,
  parsing,
  voiceError,
  voiceSupported,
  onStartVoice,
  onStopVoice,
  onCancelVoice,
  onQuickTemplate,
  existingTitles,
  disabled = false,
}) => {
  const { t, locale } = useI18n();
  const isListening = voiceState !== 'idle';
  const canSendText = Boolean(commandText.trim()) && !parsing && !isListening && !disabled;

  return (
    <section className="space-y-2.5" aria-label={t('quests.quickAddLabel')}>
      <div className="rounded-3xl forge-surface p-2.5 space-y-2">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={commandText}
            disabled={disabled || parsing}
            onChange={(e) => onCommandTextChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && commandText.trim()) {
                e.preventDefault();
                onSubmitText();
              }
            }}
            placeholder={t('quests.quickPlaceholder')}
            aria-label={t('quests.quickAddLabel')}
            className="min-w-0 flex-1 rounded-2xl bg-cream px-3.5 py-2.5 min-h-[44px] text-sm font-semibold text-cream-ink placeholder:text-cream-inkSoft/80 ring-1 ring-black/5 focus:outline-none focus:ring-vibrant-mint/40 disabled:opacity-50"
          />

          {commandText.trim() && !isListening ? (
            <button
              type="button"
              disabled={!canSendText}
              onClick={onSubmitText}
              aria-label={t('common.continue')}
              className="forge-press forge-btn-mint shrink-0 w-11 h-11 min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-white disabled:opacity-45"
            >
              {parsing ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
              ) : (
                <ArrowUp className="w-4 h-4" aria-hidden />
              )}
            </button>
          ) : null}

          {voiceSupported ? (
            <button
              type="button"
              disabled={disabled || parsing}
              onClick={isListening ? onStopVoice : onStartVoice}
              aria-label={
                isListening ? t('quests.stopRecording') : t('quests.speakCommand')
              }
              aria-pressed={isListening}
              className={`forge-press shrink-0 w-11 h-11 min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-colors disabled:opacity-45 ${
                isListening
                  ? 'bg-vibrant-coral text-white shadow-forge animate-pulse'
                  : 'bg-cream-mint text-vibrant-mint ring-1 ring-vibrant-mint/30'
              }`}
            >
              {parsing ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
              ) : isListening ? (
                <Square className="w-4 h-4 fill-current" aria-hidden />
              ) : (
                <Mic className="w-5 h-5" aria-hidden />
              )}
            </button>
          ) : null}
        </div>

        {isListening ? (
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-cream-peach/65 px-3 py-2 text-xs font-bold text-vibrant-coral">
            <span className="min-w-0 flex-1 truncate">
              {voiceState === 'recording-audio'
                ? t('quests.recording', { seconds: voiceSeconds })
                : interimTranscript
                  ? `“${interimTranscript}”`
                  : t('quests.listening')}
            </span>
            <button
              type="button"
              onClick={onCancelVoice}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-cream-card/90 text-cream-ink text-xs font-extrabold ring-1 ring-black/5"
            >
              <X className="w-3 h-3" aria-hidden />
              {t('common.cancel')}
            </button>
          </div>
        ) : parsing ? (
          <div className="flex items-center gap-2 rounded-2xl bg-cream-sky/75 px-3 py-2 text-xs font-bold text-vibrant-sky">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden />
            <span>{t('quests.understanding')}</span>
          </div>
        ) : voiceError ? (
          <p className="px-1 text-xs font-semibold text-vibrant-coral">{voiceError}</p>
        ) : null}
      </div>

      {/* Persistent 1-tap quick routine strip */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 px-0.5">
        {QUICK_QUEST_TEMPLATES.map((tmpl) => {
          const localized = templateTitle(tmpl.title, t);
          const alreadyAdded = existingTitles.has(localized.trim().toLowerCase());
          return (
            <button
              key={tmpl.title}
              type="button"
              disabled={disabled}
              onClick={() => onQuickTemplate(tmpl)}
              className={`forge-press shrink-0 inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-full text-xs font-extrabold ring-1 transition-colors disabled:opacity-45 ${
                alreadyAdded
                  ? 'bg-cream-card/70 text-cream-inkSoft ring-black/5'
                  : 'bg-cream-card text-cream-ink ring-black/10 shadow-sm'
              }`}
            >
              {alreadyAdded ? (
                <Check className="w-3 h-3 text-vibrant-mint shrink-0" aria-hidden />
              ) : (
                <span className="text-vibrant-mint font-black">+</span>
              )}
              <span>{localized}</span>
              <span className="text-[11px] font-semibold text-cream-inkSoft">
                {formatQuestTime(tmpl.reminderTime, locale)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};

