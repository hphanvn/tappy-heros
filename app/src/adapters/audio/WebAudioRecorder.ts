/**
 * @file WebAudioRecorder.ts
 * @description In-browser Web Audio API adapter that downsamples high-bitrate microphone audio
 * to 16-bit Mono, 16kHz Little-Endian PCM WAV.
 * Protects ESP32-S3 internal PSRAM and MAX98357A I2S DAC from buffer overrun.
 */

import { IAudioRecorderPort } from '../../domain/ports/IAudioRecorderPort.js';

export class WebAudioRecorder implements IAudioRecorderPort {
  private audioContext: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private pcmChunks: Int16Array[] = [];
  private _isRecording: boolean = false;

  public isRecording(): boolean {
    return this._isRecording;
  }

  public async startRecording(): Promise<void> {
    if (this._isRecording) return;
    this.pcmChunks = [];

    // Request mono audio from microphone with hardware AEC/NS
    this.mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
      },
    });

    // Create audio context at hardware rate or 48kHz
    this.audioContext = new AudioContext();
    const source = this.audioContext.createMediaStreamSource(this.mediaStream);
    const actualSampleRate = this.audioContext.sampleRate || 48000;

    // Dynamic worklet downsampler processor code with anti-aliasing window averaging
    const processorCode = `
      class DownsamplerProcessor extends AudioWorkletProcessor {
        constructor() {
          super();
          this.targetSampleRate = 16000;
          this.sourceSampleRate = typeof sampleRate === 'number' && sampleRate > 0 ? sampleRate : ${actualSampleRate};
          this.ratio = this.sourceSampleRate / this.targetSampleRate;
        }

        process(inputs, outputs, parameters) {
          const input = inputs[0];
          if (!input || !input[0]) return true;
          const channel = input[0];
          const inputLen = channel.length;
          if (inputLen === 0) return true;

          const ratio = this.ratio;
          const outputCount = Math.floor(inputLen / ratio);
          if (outputCount === 0) return true;

          const pcm16 = new Int16Array(outputCount);
          for (let i = 0; i < outputCount; i++) {
            const startIdx = Math.floor(i * ratio);
            const endIdx = Math.min(inputLen, Math.floor((i + 1) * ratio));
            let sum = 0;
            const count = Math.max(1, endIdx - startIdx);
            for (let j = startIdx; j < endIdx; j++) {
              sum += channel[j];
            }
            let avg = sum / count;
            avg = Math.max(-1, Math.min(1, avg));
            pcm16[i] = avg < 0 ? avg * 0x8000 : avg * 0x7FFF;
          }

          this.port.postMessage(pcm16.buffer, [pcm16.buffer]);
          return true;
        }
      }
      registerProcessor('esp32-downsampler', DownsamplerProcessor);
    `;

    try {
      const blob = new Blob([processorCode], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      await this.audioContext.audioWorklet.addModule(blobUrl);

      this.workletNode = new AudioWorkletNode(this.audioContext, 'esp32-downsampler');
      this.workletNode.port.onmessage = (e: MessageEvent) => {
        this.pcmChunks.push(new Int16Array(e.data));
      };

      source.connect(this.workletNode);
    } catch {
      // ScriptProcessor fallback for environments where AudioWorklet is unavailable
      const bufferSize = 4096;
      const scriptNode = this.audioContext.createScriptProcessor(bufferSize, 1, 1);
      const ratio = actualSampleRate / 16000;
      scriptNode.onaudioprocess = (e: AudioProcessingEvent) => {
        const inputData = e.inputBuffer.getChannelData(0);
        const outputLength = Math.floor(inputData.length / ratio);
        const pcm16 = new Int16Array(outputLength);
        for (let i = 0; i < outputLength; i++) {
          const startIdx = Math.floor(i * ratio);
          const endIdx = Math.min(inputData.length, Math.floor((i + 1) * ratio));
          let sum = 0;
          const count = Math.max(1, endIdx - startIdx);
          for (let j = startIdx; j < endIdx; j++) {
            sum += inputData[j];
          }
          let avg = Math.max(-1, Math.min(1, sum / count));
          pcm16[i] = avg < 0 ? avg * 0x8000 : avg * 0x7FFF;
        }
        this.pcmChunks.push(pcm16);
      };
      source.connect(scriptNode);
      scriptNode.connect(this.audioContext.destination);
    }

    this._isRecording = true;
  }

  public async stopRecording(): Promise<Uint8Array> {
    if (!this._isRecording) {
      throw new Error("Cannot stop: No active recording");
    }

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }

    if (this.audioContext) {
      await this.audioContext.close();
      this.audioContext = null;
    }

    this._isRecording = false;

    // Concatenate all 16-bit PCM chunks
    const totalSamples = this.pcmChunks.reduce((acc, chunk) => acc + chunk.length, 0);
    const combinedPcm = new Int16Array(totalSamples);
    let writeOffset = 0;
    for (const chunk of this.pcmChunks) {
      combinedPcm.set(chunk, writeOffset);
      writeOffset += chunk.length;
    }

    return this.encodeWavHeader(combinedPcm, 16000);
  }

  /**
   * Encodes raw 16-bit PCM samples into a standard 44-byte RIFF WAV container.
   */
  private encodeWavHeader(samples: Int16Array, sampleRate: number): Uint8Array {
    const dataByteLength = samples.length * 2;
    const buffer = new ArrayBuffer(44 + dataByteLength);
    const view = new DataView(buffer);

    // RIFF identifier
    this.writeAsciiString(view, 0, 'RIFF');
    view.setUint32(4, 36 + dataByteLength, true); // Overall file size minus 8 bytes
    this.writeAsciiString(view, 8, 'WAVE');

    // fmt subchunk
    this.writeAsciiString(view, 12, 'fmt ');
    view.setUint32(16, 16, true);          // Subchunk1Size (16 bytes for PCM)
    view.setUint16(20, 1, true);           // AudioFormat (1 = Linear PCM)
    view.setUint16(22, 1, true);           // NumChannels (1 = Mono)
    view.setUint32(24, sampleRate, true);  // SampleRate (16000)
    view.setUint32(28, sampleRate * 2, true); // ByteRate (16000 * 1 channel * 2 bytes)
    view.setUint16(32, 2, true);           // BlockAlign (1 channel * 2 bytes)
    view.setUint16(34, 16, true);          // BitsPerSample (16-bit)

    // data subchunk
    this.writeAsciiString(view, 36, 'data');
    view.setUint32(40, dataByteLength, true);

    // Copy PCM sample bytes
    const pcmTarget = new Int16Array(buffer, 44, samples.length);
    pcmTarget.set(samples);

    return new Uint8Array(buffer);
  }

  private writeAsciiString(view: DataView, offset: number, str: string): void {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  }
}

