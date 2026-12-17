import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  scoreVoice,
  getBestNaturalHumanVoice,
  getBestKidVoice,
  resolveKidVoiceProsody,
  getAvailableHumanVoices,
  cleanSpeechText,
  formatForNaturalSpokenCadence,
  speakNaturalHumanReply,
  VOICE_PERSONAS,
  isSpeechSynthesisSupported,
} from '../adapters/audio/speechVoiceHelper.js';

describe('speechVoiceHelper - Natural Human Voice Synthesis', () => {
  const mockVoices: SpeechSynthesisVoice[] = [
    {
      name: 'Microsoft David Desktop - English (United States)',
      lang: 'en-US',
      default: true,
      localService: true,
      voiceURI: 'urn:david',
    },
    {
      name: 'Microsoft Zira Desktop - English (United States)',
      lang: 'en-US',
      default: false,
      localService: true,
      voiceURI: 'urn:zira',
    },
    {
      name: 'Microsoft Ana Online (Natural) - English (United States)',
      lang: 'en-US',
      default: false,
      localService: false,
      voiceURI: 'urn:ana-natural',
    },
    {
      name: 'Microsoft Jenny Online (Natural) - English (United States)',
      lang: 'en-US',
      default: false,
      localService: false,
      voiceURI: 'urn:jenny-natural',
    },
    {
      name: 'Google US English',
      lang: 'en-US',
      default: false,
      localService: false,
      voiceURI: 'urn:google-us',
    },
    {
      name: 'Samantha (Enhanced)',
      lang: 'en-US',
      default: false,
      localService: false,
      voiceURI: 'urn:samantha-enhanced',
    },
    {
      name: 'eSpeak English (robotic)',
      lang: 'en-US',
      default: false,
      localService: true,
      voiceURI: 'urn:espeak',
    },
  ];

  it('correctly scores natural neural human voices far higher than legacy robotic synthesizers', () => {
    const anaVoice = mockVoices.find((v) => v.name.includes('Ana'))!;
    const jennyVoice = mockVoices.find((v) => v.name.includes('Jenny'))!;
    const googleVoice = mockVoices.find((v) => v.name.includes('Google'))!;
    const samanthaVoice = mockVoices.find((v) => v.name.includes('Samantha'))!;
    const davidVoice = mockVoices.find((v) => v.name.includes('David'))!;
    const espeakVoice = mockVoices.find((v) => v.name.includes('eSpeak'))!;

    const anaScore = scoreVoice(anaVoice);
    const jennyScore = scoreVoice(jennyVoice);
    const googleScore = scoreVoice(googleVoice);
    const samanthaScore = scoreVoice(samanthaVoice);
    const davidScore = scoreVoice(davidVoice);
    const espeakScore = scoreVoice(espeakVoice);

    // Natural / Neural models score > 900
    expect(anaScore).toBeGreaterThan(900);
    expect(jennyScore).toBeGreaterThan(900);
    expect(googleScore).toBeGreaterThan(500);
    expect(samanthaScore).toBeGreaterThan(500);

    // Legacy robotic voices are severely penalized
    expect(davidScore).toBeLessThan(0);
    expect(espeakScore).toBeLessThan(0);
  });

  it('selects the best natural human voice (e.g. Ana / Jenny) automatically', () => {
    const bestVoice = getBestNaturalHumanVoice(undefined, mockVoices);
    expect(bestVoice).toBeDefined();
    expect(bestVoice?.name).toContain('Natural');
    expect(bestVoice?.name).toContain('Ana');
  });

  it('respects preferred voice selection when specified', () => {
    const match = getBestNaturalHumanVoice('Jenny', mockVoices);
    expect(match).toBeDefined();
    expect(match?.name).toContain('Jenny');

    const googleMatch = getBestNaturalHumanVoice('Google', mockVoices);
    expect(googleMatch).toBeDefined();
    expect(googleMatch?.name).toContain('Google');
  });

  it('cleans dialogue text by stripping emojis, stage asterisks, and markdown', () => {
    const raw =
      '🐶 *woof woof* Hi buddy! ✨ I am your **super** companion! [wags tail] Let\'s do this! 🚀';
    const cleaned = cleanSpeechText(raw);

    // Should not contain asterisks or bracketed stage directions
    expect(cleaned).not.toContain('*');
    expect(cleaned).not.toContain('woof woof');
    expect(cleaned).not.toContain('[');
    expect(cleaned).not.toContain('wags tail');

    // Should not contain emojis
    expect(cleaned).not.toContain('🐶');
    expect(cleaned).not.toContain('✨');
    expect(cleaned).not.toContain('🚀');

    // Should contain spoken words
    expect(cleaned).toContain('Hi buddy!');
    expect(cleaned).toContain('I am your super companion!');
    expect(cleaned).toContain("Let's do this!");
  });

  it('ensures all voice personas operate in natural human pitch ranges to prevent robotic chipmunk artifacts', () => {
    expect(VOICE_PERSONAS.length).toBeGreaterThanOrEqual(3);

    for (const persona of VOICE_PERSONAS) {
      // Natural human speech formants distort above 1.15 pitch.
      expect(persona.pitch).toBeGreaterThanOrEqual(0.95);
      expect(persona.pitch).toBeLessThanOrEqual(1.1);

      // Cadence should remain comfortable and human (0.9 to 1.15)
      expect(persona.rate).toBeGreaterThanOrEqual(0.9);
      expect(persona.rate).toBeLessThanOrEqual(1.15);
    }
  });

  it('handles empty or missing speech synthesis environments gracefully without crashing', () => {
    expect(() => {
      speakNaturalHumanReply('Hello world!');
    }).not.toThrow();

    const fallback = getBestNaturalHumanVoice(undefined, []);
    expect(fallback).toBeNull();
  });

  it('formats synthetic SFX hyphens and stretched vowels into clear, natural spoken words', () => {
    const formatted = formatForNaturalSpokenCadence(
      'Woof-bzzt! PAW-SOME! Wheeeee! Supersonic Rocket Paws engaged! WOOOOOSH!'
    );
    expect(formatted).toContain('Woof!');
    expect(formatted).not.toContain('bzzt');
    expect(formatted).toContain('Pawsome!');
    expect(formatted).toContain('Whee!');
    expect(formatted).toContain('Woosh!');
  });

  it('selects distinct kid-friendly voices and prosody when swapping between boy and girl kid voice', () => {
    const girlVoice = getBestKidVoice('girl', mockVoices);
    const boyVoice = getBestKidVoice('boy', mockVoices);

    expect(girlVoice?.name).toContain('Ana');
    expect(boyVoice?.name).toContain('Jenny');
    expect(boyVoice?.name).not.toContain('David');
    expect(girlVoice?.name).not.toBe(boyVoice?.name);

    const girlProsody = resolveKidVoiceProsody('girl', girlVoice, 'starlight_owl');
    const boyProsody = resolveKidVoiceProsody('boy', boyVoice, 'cyber_pup');
    expect(girlProsody.rate).toBeLessThanOrEqual(0.92);
    expect(boyProsody.rate).toBeLessThanOrEqual(0.92);
    expect(boyProsody.pitch).toBeGreaterThan(1.15);
    expect(girlProsody.pitch).toBeGreaterThanOrEqual(1.2);
    expect(boyProsody.pitch).toBeGreaterThanOrEqual(1.35);
  });
});

