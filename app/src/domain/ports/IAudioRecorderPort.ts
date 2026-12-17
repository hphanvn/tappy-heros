/**
 * @file IAudioRecorderPort.ts
 * @description Inverted port interface for hardware-safe voice prompt capture and downsampling.
 */

export interface IAudioRecorderPort {
  /**
   * Starts capturing microphone input with downsampling active.
   */
  startRecording(): Promise<void>;

  /**
   * Stops capture and returns the downsampled 16kHz 16-bit Mono PCM RIFF WAV payload.
   */
  stopRecording(): Promise<Uint8Array>;

  /**
   * Returns whether recording is currently in progress.
   */
  isRecording(): boolean;
}

