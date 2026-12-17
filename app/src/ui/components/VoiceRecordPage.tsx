import React, { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Mic, Square, Check, Sparkles } from 'lucide-react';
import { WebAudioRecorder } from '../../adapters/audio/WebAudioRecorder.js';
import type { TaskDefinition } from '../../domain/entities/ChoreTask.js';
import type { ChildProfile } from '../../domain/entities/ChildProfile.js';
import { polishHeroScript } from '../../domain/coach/VoiceScriptService.js';
import { createCoachLlmProvider } from '../../domain/coach/createCoachPlanner.js';
import { useI18n } from '../../i18n/index.js';

interface VoiceRecordPageProps {
  onSave: (
    taskId: string,
    noteId: string,
    dataUrl: string,
    heroScript?: string
  ) => Promise<void>;
  tasks: TaskDefinition[];
  childrenList: ChildProfile[];
  /** Hide AI "Make hero script" until hub is paired + online. */
  hubReadyForPremium?: boolean;
}

function uint8ToDataUrl(bytes: Uint8Array, mime = 'audio/wav'): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

type SpeechRec = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onerror: (() => void) | null;
};

function getSpeechRecognition(): (new () => SpeechRec) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRec;
    webkitSpeechRecognition?: new () => SpeechRec;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export const VoiceRecordPage: React.FC<VoiceRecordPageProps> = ({
  onSave,
  tasks,
  hubReadyForPremium = false,
  childrenList,
}) => {
  const { t, locale } = useI18n();
  const [params] = useSearchParams();
  const taskId = params.get('taskId') || '';
  const navigate = useNavigate();
  const [recorder] = useState(() => new WebAudioRecorder());
  const [isRecording, setIsRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [phase, setPhase] = useState<'record' | 'polish'>('record');
  const [pendingWav, setPendingWav] = useState<Uint8Array | null>(null);
  const [roughText, setRoughText] = useState('');
  const [heroScript, setHeroScript] = useState('');
  const [polishBusy, setPolishBusy] = useState(false);
  const [polishHint, setPolishHint] = useState('');
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const savingRef = useRef(false);
  const speechRef = useRef<SpeechRec | null>(null);
  const transcriptRef = useRef('');

  const task = tasks.find((t) => t.id === taskId) ?? null;
  const child =
    (task &&
      childrenList.find((c) => task.assignedChildIds.includes(c.id))) ||
    childrenList[0] ||
    null;

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      try {
        speechRef.current?.stop();
      } catch {
        /* ignore */
      }
    };
  }, []);

  const stopTimer = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  };

  const stopSpeech = () => {
    try {
      speechRef.current?.stop();
    } catch {
      /* ignore */
    }
    speechRef.current = null;
  };

  const handleStopAndPrepare = async () => {
    if (savingRef.current) return;
    if (!recorder.isRecording()) return;
    savingRef.current = true;
    stopTimer();
    stopSpeech();
    setIsRecording(false);
    if (!taskId) {
      setError(t('voice.errMissingTask'));
      savingRef.current = false;
      return;
    }
    try {
      const wav = await recorder.stopRecording();
      setPendingWav(wav);
      const heard = transcriptRef.current.trim();
      if (heard) setRoughText(heard);
      setPhase('polish');
      setHeroScript(task?.voiceHeroScript || '');
    } catch (e) {
      setError(e instanceof Error ? e.message : t('voice.errFinish'));
    } finally {
      savingRef.current = false;
    }
  };

  const handleStart = async () => {
    setError('');
    transcriptRef.current = '';
    try {
      await recorder.startRecording();
      setIsRecording(true);
      setSeconds(0);
      const SR = getSpeechRecognition();
      if (SR) {
        const rec = new SR();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = locale === 'vi' ? 'vi-VN' : navigator.language || 'en-US';
        rec.onresult = (ev) => {
          let text = '';
          for (let i = 0; i < ev.results.length; i++) {
            text += ev.results[i][0].transcript + ' ';
          }
          transcriptRef.current = text.trim();
        };
        rec.onerror = () => {
          /* optional */
        };
        speechRef.current = rec;
        try {
          rec.start();
        } catch {
          /* ignore */
        }
      }
      timerRef.current = setInterval(() => {
        setSeconds((s) => {
          if (s >= 14) {
            void handleStopAndPrepare();
            return 15;
          }
          return s + 1;
        });
      }, 1000);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('voice.errMic'));
    }
  };

  const runPolish = async () => {
    setPolishBusy(true);
    setPolishHint('');
    try {
      const result = await polishHeroScript(
        {
          roughText,
          questTitle: task?.title || t('voice.yourQuest'),
          childName: child?.localNickname,
          heroSlug: child?.activeHeroSlug,
          locale,
        },
        createCoachLlmProvider()
      );
      setHeroScript(result.script);
      setPolishHint(
        t('voice.scriptReady', {
          source: result.source === 'llm' ? t('voice.sourceAi') : t('voice.sourceRules'),
        })
      );
    } finally {
      setPolishBusy(false);
    }
  };

  const handleSaveAll = async () => {
    if (!pendingWav || !taskId) return;
    setSaving(true);
    setError('');
    try {
      const noteId = crypto.randomUUID();
      const dataUrl = uint8ToDataUrl(pendingWav);
      await onSave(taskId, noteId, dataUrl, heroScript.trim() || undefined);
      navigate('/quests');
    } catch (e) {
      setError(e instanceof Error ? e.message : t('voice.errSave'));
    } finally {
      setSaving(false);
    }
  };

  if (!taskId || !task) {
    return <Navigate to="/quests" replace />;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 px-1">
        <button
          type="button"
          onClick={() => navigate('/quests')}
          className="p-2 rounded-xl bg-cream-card ring-1 ring-black/5"
          aria-label={t('common.back')}
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <h2 className="text-xl font-extrabold text-cream-ink">{t('voice.title')}</h2>
          <p className="text-xs text-cream-inkSoft">
            {phase === 'record'
              ? t('voice.subtitleRecord')
              : t('voice.subtitlePolish')}
          </p>
        </div>
      </div>

      <p className="text-xs text-cream-inkSoft px-1">
        {t('voice.questLabel')} <span className="font-bold text-cream-ink">{task.title}</span>
        {child ? ` · ${child.localNickname}` : ''}
      </p>

      {phase === 'record' ? (
        <div className="rounded-2xl bg-cream-card ring-1 ring-black/5 p-8 flex flex-col items-center gap-4">
          <div className="text-3xl font-mono font-bold tabular-nums text-cream-ink">
            0:{String(seconds).padStart(2, '0')}
          </div>
          {isRecording ? (
            <button
              type="button"
              onClick={() => void handleStopAndPrepare()}
              disabled={saving}
              className="flex items-center gap-2 px-5 py-3 rounded-2xl bg-vibrant-coral text-white font-bold text-sm"
            >
              <Square className="w-4 h-4" />
              {t('voice.stopContinue')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleStart()}
              disabled={!taskId || saving}
              className="flex items-center gap-2 px-5 py-3 rounded-2xl bg-vibrant-mint text-white font-bold text-sm disabled:opacity-50"
            >
              <Mic className="w-4 h-4" />
              {t('voice.record')}
            </button>
          )}
          {hubReadyForPremium && (
            <p className="text-xs text-cream-inkSoft text-center">
              {t('voice.speechHint')}
            </p>
          )}
          {error && <p className="text-sm text-vibrant-coral text-center">{error}</p>}
        </div>
      ) : (
        <div className="rounded-2xl bg-cream-card ring-1 ring-black/5 p-5 space-y-4">
          {hubReadyForPremium && (
            <>
              <label className="block text-xs font-bold text-cream-inkSoft">
                {t('voice.roughWords')}
                <textarea
                  value={roughText}
                  onChange={(e) => setRoughText(e.target.value)}
                  rows={3}
                  placeholder={t('voice.roughPlaceholder')}
                  className="mt-1 w-full rounded-xl bg-cream px-3 py-2 text-sm text-cream-ink ring-1 ring-black/5 focus:outline-none focus:ring-vibrant-mint/40"
                />
              </label>
              <button
                type="button"
                disabled={polishBusy}
                onClick={() => void runPolish()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 text-amber-900 text-xs font-bold ring-1 ring-amber-200/80 disabled:opacity-40"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {polishBusy ? t('voice.polishing') : t('voice.makeScript')}
              </button>
              {polishHint && <p className="text-xs text-cream-inkSoft">{polishHint}</p>}
            </>
          )}
          <label className="block text-xs font-bold text-cream-inkSoft">
            {t('voice.heroScript')}
            <textarea
              value={heroScript}
              onChange={(e) => setHeroScript(e.target.value)}
              rows={4}
              className="mt-1 w-full rounded-xl bg-cream px-3 py-2 text-sm text-cream-ink ring-1 ring-black/5 focus:outline-none focus:ring-vibrant-mint/40"
            />
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setPhase('record');
                setPendingWav(null);
              }}
              className="flex-1 py-2.5 rounded-xl ring-1 ring-black/5 text-xs font-bold text-cream-inkSoft"
            >
              {t('voice.reRecord')}
            </button>
            <button
              type="button"
              disabled={saving || !pendingWav}
              onClick={() => void handleSaveAll()}
              className="flex-1 py-2.5 rounded-xl bg-vibrant-mint text-white text-xs font-bold disabled:opacity-50 inline-flex items-center justify-center gap-1"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? t('common.savingEllipsis') : t('voice.saveAll')}
            </button>
          </div>
          {error && <p className="text-sm text-vibrant-coral text-center">{error}</p>}
        </div>
      )}
    </div>
  );
};
