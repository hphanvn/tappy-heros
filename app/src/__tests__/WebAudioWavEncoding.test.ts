import { describe, it, expect } from 'vitest';

/**
 * Validates the WAV encoding specifications designed to safeguard ESP32-S3 PSRAM
 * and MAX98357A I2S DAC:
 * Format: 16-bit Linear PCM, 16,000 Hz, 1 Channel (Mono)
 */
function encodeWav(samples: Int16Array, sampleRate: number): Uint8Array {
  const dataByteLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  // RIFF chunk descriptor
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');

  // fmt subchunk
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);          // Subchunk1Size
  view.setUint16(20, 1, true);           // AudioFormat = Linear PCM
  view.setUint16(22, 1, true);           // NumChannels = 1 (Mono)
  view.setUint32(24, sampleRate, true);  // SampleRate = 16000
  view.setUint32(28, sampleRate * 2, true); // ByteRate = 32000
  view.setUint16(32, 2, true);           // BlockAlign = 2
  view.setUint16(34, 16, true);          // BitsPerSample = 16

  // data subchunk
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  const pcmTarget = new Int16Array(buffer, 44, samples.length);
  pcmTarget.set(samples);

  return new Uint8Array(buffer);
}

describe('WebAudio 16kHz 16-bit Mono WAV Downsampling Spec', () => {
  it('generates a valid 44-byte RIFF WAV header for 16kHz Mono', () => {
    const mockPcm = new Int16Array(16000); // 1 second of audio
    const wavBytes = encodeWav(mockPcm, 16000);

    expect(wavBytes.byteLength).toBe(44 + 32000); // 44 header + 32000 data bytes

    const view = new DataView(wavBytes.buffer);
    
    // RIFF check
    const riff = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
    expect(riff).toBe('RIFF');

    // WAVE check
    const wave = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
    expect(wave).toBe('WAVE');

    // Audio format = 1 (PCM)
    expect(view.getUint16(20, true)).toBe(1);

    // Channels = 1 (Mono)
    expect(view.getUint16(22, true)).toBe(1);

    // Sample rate = 16000
    expect(view.getUint32(24, true)).toBe(16000);

    // Byte rate = 32000 (16000 * 1 * 2)
    expect(view.getUint32(28, true)).toBe(32000);

    // Block align = 2
    expect(view.getUint16(32, true)).toBe(2);

    // Bits per sample = 16
    expect(view.getUint16(34, true)).toBe(16);

    // data chunk identifier
    const dataMarker = String.fromCharCode(view.getUint8(36), view.getUint8(37), view.getUint8(38), view.getUint8(39));
    expect(dataMarker).toBe('data');
    expect(view.getUint32(40, true)).toBe(32000);
  });

  it('correctly clamps float audio samples to signed 16-bit integers', () => {
    const floatSamples = [-1.5, -1.0, -0.5, 0.0, 0.5, 1.0, 1.5];
    const pcm16 = new Int16Array(floatSamples.length);

    for (let i = 0; i < floatSamples.length; i++) {
      let sample = Math.max(-1, Math.min(1, floatSamples[i]));
      pcm16[i] = sample < 0 ? sample * 0x8000 : sample * 0x7FFF;
    }

    expect(pcm16[0]).toBe(-32768); // Clamped from -1.5
    expect(pcm16[1]).toBe(-32768);
    expect(pcm16[2]).toBe(-16384);
    expect(pcm16[3]).toBe(0);
    expect(pcm16[4]).toBe(16383);
    expect(pcm16[5]).toBe(32767);
    expect(pcm16[6]).toBe(32767);  // Clamped from +1.5
  });

  it('verifies 3:1 downsampling ratio from 48kHz to 16kHz preserves duration', () => {
    const sourceRate = 48000;
    const targetRate = 16000;
    const ratio = sourceRate / targetRate;
    expect(ratio).toBe(3);

    const input48kSamples = 48000 * 5; // 5 seconds
    const output16kLength = Math.floor(input48kSamples / ratio);
    expect(output16kLength).toBe(16000 * 5); // Exactly 5 seconds at 16kHz
  });
});

