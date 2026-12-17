/**
 * @file questVoiceCapture.ts
 * @description Hybrid voice capture for parent quest commands:
 *   1. Web Speech API (SpeechRecognition) on Chrome/Android/Desktop (instant transcript).
 *   2. Automatic WebAudioRecorder (16 kHz mono WAV) fallback for iOS Add-to-Home-Screen
 *      PWAs, Firefox, or when SpeechRecognition service fails — paired with Gemini audio gateway.
 */

import type { AppLocale } from '../../i18n/preference.js';
import { WebAudioRecorder } from './WebAudioRecorder.js';

export type QuestVoiceCaptureState = 'idle' | 'listening-stt' | 'recording-audio';

export type QuestVoiceCaptureResult =
  | { mode: 'transcript'; transcript: string }
  | { mode: 'audio'; wavBytes: Uint8Array }
  | { mode: 'empty' };

export type QuestVoiceCaptureErrorCode =
  | 'mic-denied'
  | 'no-speech'
  | 'unsupported'
  | 'unknown';

export class QuestVoiceCaptureError extends Error {
  constructor(
    public readonly code: QuestVoiceCaptureErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'QuestVoiceCaptureError';
  }
}

interface SpeechRecognitionAlternative {
  transcript: string;
}

interface SpeechRecognitionResult {
  0: SpeechRecognitionAlternative;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResult>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isIosStandalonePwa(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  if (!isIos) return false;
  const navStandalone = (navigator as { standalone?: boolean }).standalone === true;
  const displayStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  return navStandalone || displayStandalone;
}

export function isQuestVoiceSupported(canUseAudioGateway: boolean): boolean {
  if (typeof navigator === 'undefined') return false;
  const hasStt = Boolean(getSpeechRecognitionCtor()) && !isIosStandalonePwa();
  const hasMic = Boolean(navigator.mediaDevices?.getUserMedia);
  return hasStt || (canUseAudioGateway && hasMic);
}

export interface QuestVoiceCaptureController {
  start(): Promise<void>;
  stop(): Promise<QuestVoiceCaptureResult>;
  cancel(): void;
}

export interface CreateQuestVoiceCaptureOptions {
  locale: AppLocale;
  preferAudio?: boolean;
  canUseAudioGateway: boolean;
  maxAudioSeconds?: number;
  onInterimTranscript?: (text: string) => void;
  onTick?: (seconds: number) => void;
  onStateChange?: (state: QuestVoiceCaptureState) => void;
  onAutoResult?: (result: QuestVoiceCaptureResult) => void;
  onError?: (err: QuestVoiceCaptureError) => void;
}

export function createQuestVoiceCapture(
  opts: CreateQuestVoiceCaptureOptions
): QuestVoiceCaptureController {
  const maxSeconds = opts.maxAudioSeconds ?? 15;
  let state: QuestVoiceCaptureState = 'idle';
  let stt: SpeechRecognitionLike | null = null;
  let recorder: WebAudioRecorder | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let transcript = '';
  let cancelled = false;
  let settledStop: ((res: QuestVoiceCaptureResult) => void) | null = null;
  let sttFallbackTriggered = false;

  const setState = (next: QuestVoiceCaptureState) => {
    state = next;
    opts.onStateChange?.(next);
  };

  const clearTimer = () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };

  const cleanupStt = () => {
    if (!stt) return;
    stt.onresult = null;
    stt.onerror = null;
    stt.onend = null;
    stt = null;
  };

  const startWavRecorder = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new QuestVoiceCaptureError(
        'unsupported',
        'Microphone capture is unavailable in this browser.'
      );
    }
    const rec = new WebAudioRecorder();
    recorder = rec;
    try {
      await rec.startRecording();
    } catch (e) {
      recorder = null;
      const name = e instanceof Error ? e.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        throw new QuestVoiceCaptureError('mic-denied', 'Microphone permission denied.');
      }
      throw new QuestVoiceCaptureError(
        'unknown',
        e instanceof Error ? e.message : 'Could not start microphone.'
      );
    }

    if (cancelled) {
      try {
        await rec.stopRecording();
      } catch {
        /* ignore */
      }
      recorder = null;
      return;
    }

    setState('recording-audio');
    let elapsed = 0;
    opts.onTick?.(0);
    timer = setInterval(() => {
      elapsed += 1;
      opts.onTick?.(elapsed);
      if (elapsed >= maxSeconds) {
        clearTimer();
        void stop().then((res) => {
          if (!cancelled) opts.onAutoResult?.(res);
        });
      }
    }, 1000);
  };

  const start = async (): Promise<void> => {
    cancelled = false;
    transcript = '';
    sttFallbackTriggered = false;
    settledStop = null;

    const Ctor = getSpeechRecognitionCtor();
    const useStt = Boolean(Ctor) && !isIosStandalonePwa() && !opts.preferAudio;

    if (!useStt) {
      if (!opts.canUseAudioGateway) {
        throw new QuestVoiceCaptureError(
          'unsupported',
          'Voice recognition is not supported on this browser.'
        );
      }
      await startWavRecorder();
      return;
    }

    const rec = new Ctor!();
    stt = rec;
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = opts.locale === 'vi' ? 'vi-VN' : 'en-US';

    rec.onresult = (ev) => {
      if (cancelled) return;
      let combined = '';
      for (let i = 0; i < ev.results.length; i++) {
        combined += (ev.results[i]?.[0]?.transcript ?? '') + ' ';
      }
      transcript = combined.trim();
      if (transcript) opts.onInterimTranscript?.(transcript);
    };

    rec.onerror = (ev) => {
      if (cancelled) return;
      const errCode = ev.error || '';
      if (
        (errCode === 'service-not-allowed' ||
          errCode === 'language-not-supported' ||
          errCode === 'network') &&
        opts.canUseAudioGateway &&
        !sttFallbackTriggered
      ) {
        sttFallbackTriggered = true;
        cleanupStt();
        void startWavRecorder().catch((err) => {
          setState('idle');
          const mapped =
            err instanceof QuestVoiceCaptureError
              ? err
              : new QuestVoiceCaptureError('unknown', 'Microphone failed');
          opts.onError?.(mapped);
        });
        return;
      }

      cleanupStt();
      setState('idle');
      if (errCode === 'not-allowed' || errCode === 'audio-capture') {
        const err = new QuestVoiceCaptureError('mic-denied', 'Microphone permission denied.');
        if (settledStop) {
          const resolve = settledStop;
          settledStop = null;
          resolve({ mode: 'empty' });
        }
        opts.onError?.(err);
        return;
      }
      if (errCode === 'no-speech') {
        const err = new QuestVoiceCaptureError('no-speech', 'No speech detected.');
        if (settledStop) {
          const resolve = settledStop;
          settledStop = null;
          resolve({ mode: 'empty' });
        }
        opts.onError?.(err);
        return;
      }
      if (settledStop) {
        const resolve = settledStop;
        settledStop = null;
        resolve(
          transcript.trim()
            ? { mode: 'transcript', transcript: transcript.trim() }
            : { mode: 'empty' }
        );
      }
    };

    rec.onend = () => {
      if (sttFallbackTriggered) return;
      cleanupStt();
      if (cancelled) return;
      setState('idle');
      const finalResult: QuestVoiceCaptureResult = transcript.trim()
        ? { mode: 'transcript', transcript: transcript.trim() }
        : { mode: 'empty' };
      if (settledStop) {
        const resolve = settledStop;
        settledStop = null;
        resolve(finalResult);
      } else {
        opts.onAutoResult?.(finalResult);
      }
    };

    setState('listening-stt');
    try {
      rec.start();
    } catch (e) {
      cleanupStt();
      setState('idle');
      if (opts.canUseAudioGateway) {
        await startWavRecorder();
        return;
      }
      throw new QuestVoiceCaptureError(
        'unknown',
        e instanceof Error ? e.message : 'Could not start speech recognition.'
      );
    }
  };

  const stop = async (): Promise<QuestVoiceCaptureResult> => {
    clearTimer();

    if (state === 'recording-audio' && recorder) {
      const activeRec = recorder;
      recorder = null;
      setState('idle');
      try {
        const wavBytes = await activeRec.stopRecording();
        return wavBytes.length > 44 ? { mode: 'audio', wavBytes } : { mode: 'empty' };
      } catch {
        return { mode: 'empty' };
      }
    }

    if (state === 'listening-stt' && stt) {
      const activeStt = stt;
      return new Promise<QuestVoiceCaptureResult>((resolve) => {
        settledStop = resolve;
        const safety = setTimeout(() => {
          if (settledStop === resolve) {
            settledStop = null;
            cleanupStt();
            setState('idle');
            resolve(
              transcript.trim()
                ? { mode: 'transcript', transcript: transcript.trim() }
                : { mode: 'empty' }
            );
          }
        }, 800);
        const origResolve = resolve;
        settledStop = (res) => {
          clearTimeout(safety);
          origResolve(res);
        };
        try {
          activeStt.stop();
        } catch {
          clearTimeout(safety);
          settledStop = null;
          cleanupStt();
          setState('idle');
          resolve(
            transcript.trim()
              ? { mode: 'transcript', transcript: transcript.trim() }
              : { mode: 'empty' }
          );
        }
      });
    }

    setState('idle');
    return transcript.trim()
      ? { mode: 'transcript', transcript: transcript.trim() }
      : { mode: 'empty' };
  };

  const cancel = () => {
    cancelled = true;
    clearTimer();
    if (stt) {
      try {
        stt.abort?.();
        stt.stop();
      } catch {
        /* ignore */
      }
      cleanupStt();
    }
    if (recorder) {
      const activeRec = recorder;
      recorder = null;
      void activeRec.stopRecording().catch(() => {});
    }
    settledStop = null;
    transcript = '';
    setState('idle');
  };

  return { start, stop, cancel };
}
