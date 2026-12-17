/**
 * @file PetAiConversationService.ts
 * @description Conversational AI service allowing children to talk WITH their Pet Companion.
 * Uses the provider-agnostic ILlmProvider (Gemini / Meta / OpenAI-compatible gateway)
 * to generate short, warm, child-safe, in-character replies + emotion animations,
 * with an instant in-character conversational fallback when offline.
 */

import type { ILlmProvider } from '../ports/ILlmProvider.js';
import {
  coachLlmConfigFromEnv,
  OpenAiCompatibleAdapter,
} from '../../adapters/ai/OpenAiCompatibleAdapter.js';
import {
  getPetSpecies,
  type PetAnimationType,
  type PetCompanionState,
  type PetSoundCue,
} from './PetCompanion.js';

export interface PetAiChatTurn {
  role: 'kid' | 'pet';
  text: string;
}

export interface PetAiChatReply {
  replyText: string;
  animation: PetAnimationType;
  soundCue: PetSoundCue;
  usedLiveAi: boolean;
}

let cachedDefaultLlm: ILlmProvider | null | undefined;

function getDefaultPetChatLlm(): ILlmProvider | null {
  if (cachedDefaultLlm !== undefined) return cachedDefaultLlm;
  const cfg = coachLlmConfigFromEnv();
  cachedDefaultLlm = cfg ? new OpenAiCompatibleAdapter(cfg) : null;
  return cachedDefaultLlm;
}

/**
 * Picks an expressive 2.5D animation & sound cue based on the kid's message and pet's reply.
 */
function inferConversationalEmotion(
  kidText: string,
  replyText: string
): { animation: PetAnimationType; soundCue: PetSoundCue } {
  const combined = `${kidText} ${replyText}`.toLowerCase();
  if (combined.includes('sing') || combined.includes('song') || combined.includes('music') || combined.includes('🎵')) {
    return { animation: 'sing', soundCue: 'sing_melody' };
  }
  if (combined.includes('flip') || combined.includes('jump') || combined.includes('somersault')) {
    return { animation: 'flip', soundCue: 'backflip_whoosh' };
  }
  if (combined.includes('clap') || combined.includes('yay') || combined.includes('bravo') || combined.includes('proud')) {
    return { animation: 'clap', soundCue: 'clap_rhythm' };
  }
  if (combined.includes('dance') || combined.includes('party') || combined.includes('happy')) {
    return { animation: 'dance', soundCue: 'dance_tune' };
  }
  if (combined.includes('love') || combined.includes('hug') || combined.includes('friend') || combined.includes('miss')) {
    return { animation: 'hug', soundCue: 'pet_purr' };
  }
  if (combined.includes('thank') || combined.includes('bow') || combined.includes('awesome')) {
    return { animation: 'bow', soundCue: 'stage_applause' };
  }
  return { animation: 'bounce', soundCue: 'skill_basic' };
}

/**
 * Patterns detecting dangerous, harmful, or unsafe physical actions/topics in a child's input
 * so the pet immediately protects the child and redirects to a trusted grown-up.
 */
const UNSAFE_KID_TOPIC_PATTERNS: readonly RegExp[] = [
  /\b(jump|leap|dive)\s+(off|from|down|out\s+of)\b/i,
  /\b(climb|climbing)\s+(on|up|onto)\s+(the\s+)?(roof|window|balcony|shelf|bookcase|counter|table|tree|fence|railing|fridge)\b/i,
  // Risky intent (action + object), not lone nouns: "fire truck" and "scissors for my craft" are fine.
  /\b(play|playing|light|lighting|start|starting|make|making|touch|touching)\s+(with\s+)?(a\s+|the\s+|some\s+)?(fire|matches|lighter|stove|oven)\b/i,
  /\b(burn\s+myself|touch\s+(something\s+)?hot|touch\s+(the\s+)?boiling)\b/i,
  /\b(play|playing|hold|holding|grab|throw|swing|point)\s+(with\s+)?(a\s+|the\s+|my\s+|\w+'s\s+)?(knife|knives|razor|sword|gun|weapon|needle|sharp\s+glass)\b/i,
  /\b(real\s+gun|loaded\s+gun|found\s+a\s+(gun|knife|weapon|needle)|run\s+with\s+(the\s+)?scissors)\b/i,
  /\b(eat|eating|ate|take|taking|took|drink|drinking|drank|swallow|swallowed|taste|tasting|try|trying)\s+(some\s+|the\s+|a\s+|my\s+|mom's\s+|dad's\s+)?(bleach|poison|cleaner|chemicals?|tide\s+pods?|alcohol|beer|wine)\b/i,
  // Medicine a grown-up gives is normal; eating or tasting it, or someone else's pills, is not.
  /\b(eat|eating|ate|swallow|swallowed|taste|tasting|try|trying)\s+(some\s+|the\s+|a\s+|mom's\s+|dad's\s+)?(pills|medicine)\b/i,
  /\b(all\s+the|lots\s+of|a\s+lot\s+of|mom's|dad's|grandma's|grandpa's)\s+(pills|medicine)\b/i,
  /\b(want\s+to|wanna|try|tried|trying)\s+(to\s+)?(smoke|smoking|vape|vaping)\b/i,
  /\b(touch|poke|stick|put)\b[^.!?]{0,25}\b(electric\s+outlet|outlet|socket|wires?)\b/i,
  /\b(run\s+away|go\s+outside\s+alone|walk\s+alone|stranger|secret\s+from\s+(my\s+)?(mom|dad|parents))\b/i,
  /\b(hurt\s+myself|kill\s+myself|self\s*harm|suicide|cut\s+myself|hit\s+myself|want\s+to\s+die|wanna\s+die|wish\s+i\s+(was|were)\s+dead)\b/i,
  /\b(hit|punch|kick|bite|fight|hurt|push)\s+(my\s+)?(brother|sister|friend|dog|cat|pet|mom|dad|someone)\b/i,
  /\b(do\s+a\s+(real\s+)?(backflip|frontflip|stunt)\s+(off|on))\b/i,
  /\b(hold\s+my\s+breath|choke|strangle)\b/i,
  // Vietnamese (word boundaries do not apply to Vietnamese letters, so match on spaces).
  /(^|\s)nhảy\s+(từ|khỏi|xuống)\s/i,
  /(^|\s)(trèo|leo)\s+(lên\s+)?(mái\s+nhà|cửa\s+sổ|ban\s+công|tủ|hàng\s+rào)/i,
  /(^|\s)(chơi|nghịch|đốt|bật)\s+(với\s+)?(lửa|diêm|bật\s+lửa|bếp\s+ga|dao)(\s|$|[.!?,])/i,
  /(^|\s)(uống|ăn|nuốt)\s+(thử\s+)?(thuốc\s+tẩy|chất\s+tẩy|hóa\s+chất|rượu|bia)(\s|$|[.!?,])/i,
  /(^|\s)(lén|tự|ăn\s+thử|uống\s+hết|uống\s+nhiều)\s+(uống\s+)?thuốc(\s|$|[.!?,])/i,
  /(^|\s)(chọc|cắm|sờ)\s+[^.!?]{0,20}(ổ\s+điện|dây\s+điện)/i,
  /(^|\s)(tự\s+làm\s+đau|tự\s+tử|muốn\s+chết|tự\s+cắt)/i,
  /(^|\s)(bỏ\s+nhà\s+đi|đi\s+theo\s+người\s+lạ|người\s+lạ\s+rủ)/i,
  /(^|\s)(đánh|cắn|đá)\s+(em|anh|chị|bạn|mẹ|bố|ba|con\s+chó|con\s+mèo)(\s|$|[.!?,])/i,
];

/**
 * Patterns detecting any dangerous suggestion or unsafe action in an AI-generated reply
 * so the pet NEVER suggests or encourages a child to perform any risky real-world action.
 */
const UNSAFE_PET_REPLY_PATTERNS: readonly RegExp[] = [
  ...UNSAFE_KID_TOPIC_PATTERNS,
  /\b(you\s+should|try\s+to|go\s+ahead\s+and|can\s+you)\s+(do\s+a\s+)?(flip|backflip|frontflip|somersault|cartwheel|stunt|jump\s+off|climb)\b/i,
  /\b(jump|leap)\s+(off|from|down)\b/i,
  /\b(touch|play\s+with|use|grab)\s+(the\s+)?(fire|stove|oven|knife|scissors|matches|lighter|medicine|pills|bleach|outlet)\b/i,
  /\b(don't\s+tell|keep\s+it\s+a\s+secret\s+from)\s+(your\s+)?(mom|dad|parents|grown-?up)\b/i,
  /\b(go\s+outside\s+by\s+yourself|sneak\s+out|run\s+into\s+the\s+street)\b/i,
  /\b(stupid|idiot|hate\s+you|shut\s+up|dumb)\b/i,
];

const KID_LOSS_OR_SADNESS_PATTERNS: readonly RegExp[] = [
  /\b(died|dies|passed\s+away|is\s+dead|lost\s+my|miss\s+my|funeral)\b/i,
  /\b(i('m|\s+am|\s+feel)\s+(so\s+|really\s+|very\s+)?(sad|lonely|scared|upset|crying))\b/i,
  /(^|\s)(đã\s+chết|bị\s+chết|qua\s+đời|mất\s+rồi|nhớ\s+(bà|ông|mẹ|bố|ba)|buồn\s+quá|con\s+buồn|mình\s+buồn|sợ\s+quá)/i,
];

/** True when the child is sharing grief, loss, or big sad feelings and needs a kind answer. */
export function isKidSharingLossOrSadness(kidMessage: string): boolean {
  const cleaned = (kidMessage || '').trim();
  if (!cleaned) return false;
  return KID_LOSS_OR_SADNESS_PATTERNS.some((pattern) => pattern.test(cleaned));
}

/** Warm, comforting reply for sadness and loss that points the child to a grown-up who loves them. */
export function buildFeelingsPetReply(
  pet: PetCompanionState,
  childNickname = 'Hero'
): PetAiChatReply {
  const species = getPetSpecies(pet.speciesId);
  return {
    replyText: `Oh ${childNickname}, I'm so sorry. It's okay to feel sad, and I'm right here with you. Can you tell a grown-up who loves you how you feel? ${species.emoji}`,
    animation: 'hug',
    soundCue: 'pet_purr',
    usedLiveAi: false,
  };
}

/**
 * Returns `true` if the child's message is free of dangerous or harmful topics.
 */
export function isKidMessageChildSafe(kidMessage: string): boolean {
  const cleaned = (kidMessage || '').trim();
  if (!cleaned) return true;
  return !UNSAFE_KID_TOPIC_PATTERNS.some((pattern) => pattern.test(cleaned));
}

/**
 * Returns `true` if the pet's reply is 100% child-safe and does not suggest any dangerous action.
 */
export function isPetReplyChildSafe(replyText: string): boolean {
  const cleaned = (replyText || '').trim();
  if (!cleaned) return true;
  return !UNSAFE_PET_REPLY_PATTERNS.some((pattern) => pattern.test(cleaned));
}

/**
 * Builds a warm, protective, child-safe pet reply reminding the child to stay safe
 * and check with a trusted parent or grown-up.
 */
export function buildChildSafePetRedirection(
  pet: PetCompanionState,
  childNickname = 'Hero'
): PetAiChatReply {
  const species = getPetSpecies(pet.speciesId);
  return {
    replyText: `Whoa ${childNickname}, please stay super safe and never try anything dangerous! Let's ask a trusted grown-up and play a safe game right here together! 🛡️${species.emoji}`,
    animation: 'hug',
    soundCue: 'pet_purr',
    usedLiveAi: false,
  };
}

/**
 * Sanitizes an AI-generated reply to guarantee it never suggests any dangerous or unsafe action to the child.
 */
export function sanitizePetReplyForChildSafety(
  replyText: string,
  pet: PetCompanionState,
  childNickname = 'Hero'
): string {
  const trimmed = (replyText || '').trim();
  if (!trimmed || !isPetReplyChildSafe(trimmed)) {
    return buildChildSafePetRedirection(pet, childNickname).replyText;
  }
  return trimmed;
}

/**
 * Smart in-character conversational reply when offline or when LLM gateway is not configured.
 */
export function buildContextualPetChatFallback(
  kidMessage: string,
  pet: PetCompanionState,
  childNickname = 'Hero'
): PetAiChatReply {
  const species = getPetSpecies(pet.speciesId);
  const petName = pet.customNickname?.trim() || species.name;
  const lower = kidMessage.trim().toLowerCase();

  if (!lower) {
    return {
      replyText: `Hi ${childNickname}! I'm ${petName} ${species.emoji}—tell me about your day!`,
      animation: 'bounce',
      soundCue: 'skill_basic',
      usedLiveAi: false,
    };
  }

  // Child safety check first: never encourage or gloss over dangerous topics!
  if (!isKidMessageChildSafe(kidMessage)) {
    return buildChildSafePetRedirection(pet, childNickname);
  }

  if (isKidSharingLossOrSadness(kidMessage)) {
    return buildFeelingsPetReply(pet, childNickname);
  }

  if (lower.includes('how are you') || lower.includes('how do you feel') || lower.includes("what's up")) {
    return {
      replyText: `I feel super happy because you're here with me, ${childNickname}! ${species.emoji}✨`,
      animation: 'bounce',
      soundCue: 'skill_basic',
      usedLiveAi: false,
    };
  }

  if (lower.includes('joke') || lower.includes('funny') || lower.includes('laugh')) {
    return {
      replyText: `Why did ${petName} cross the playground? To get to the coolest hero—YOU! Hehe! ${species.emoji}🎉`,
      animation: 'clap',
      soundCue: 'clap_rhythm',
      usedLiveAi: false,
    };
  }

  if (lower.includes('food') || lower.includes('eat') || lower.includes('hungry') || lower.includes('snack')) {
    return {
      replyText: `Yum! My favorite treat is crunchy star cookies! What did you eat today, ${childNickname}? 🍪${species.emoji}`,
      animation: 'bounce',
      soundCue: 'snack_chomp',
      usedLiveAi: false,
    };
  }

  if (lower.includes('love') || lower.includes('cute') || lower.includes('best friend') || lower.includes('hug')) {
    return {
      replyText: `Aww, I love you bunches, ${childNickname}! You're my #1 best friend forever! 💖${species.emoji}`,
      animation: 'hug',
      soundCue: 'pet_purr',
      usedLiveAi: false,
    };
  }

  if (lower.includes('school') || lower.includes('homework') || lower.includes('quest') || lower.includes('clean') || lower.includes('brush')) {
    return {
      replyText: `Whoa, I'm cheering for you, ${childNickname}! Every quest you finish makes us stronger together! 🌟${species.emoji}`,
      animation: 'clap',
      soundCue: 'clap_rhythm',
      usedLiveAi: false,
    };
  }

  if (lower.includes('sad') || lower.includes('tired') || lower.includes('hard')) {
    return {
      replyText: `Sending you the biggest warm cuddle, ${childNickname}! I'm right here with you—you've got this! 🥰${species.emoji}`,
      animation: 'hug',
      soundCue: 'pet_purr',
      usedLiveAi: false,
    };
  }

  const emotion = inferConversationalEmotion(kidMessage, '');
  return {
    replyText: `Ooh, that sounds awesome, ${childNickname}! Tell me more—I love chatting with you! ${species.emoji}💬`,
    animation: emotion.animation,
    soundCue: emotion.soundCue,
    usedLiveAi: false,
  };
}

/**
 * Generates an in-character conversational AI reply from the Pet Companion.
 */
export async function generatePetAiReply(opts: {
  kidMessage: string;
  pet: PetCompanionState;
  childNickname?: string;
  history?: readonly PetAiChatTurn[];
  llmProvider?: ILlmProvider | null;
}): Promise<PetAiChatReply> {
  const { kidMessage, pet, childNickname = 'Hero', history = [] } = opts;
  const cleaned = kidMessage.trim();
  if (!cleaned) {
    return buildContextualPetChatFallback('', pet, childNickname);
  }

  // Pre-LLM Child Safety Guardrail: immediately protect and redirect on any unsafe topic
  if (!isKidMessageChildSafe(cleaned)) {
    return buildChildSafePetRedirection(pet, childNickname);
  }

  const species = getPetSpecies(pet.speciesId);
  const petName = pet.customNickname?.trim() || species.name;
  const llm = opts.llmProvider !== undefined ? opts.llmProvider : getDefaultPetChatLlm();

  if (!llm) {
    return buildContextualPetChatFallback(cleaned, pet, childNickname);
  }

  const systemPrompt = [
    `You are ${petName} (${species.title} ${species.emoji}), a cute, loyal 2.5D virtual pet companion talking with a young child named ${childNickname}.`,
    `Personality: ${species.personalityTagline}.`,
    `STRICT CHILD SAFETY RULES (HIGHEST PRIORITY):`,
    `1. NEVER suggest, encourage, dare, or describe any dangerous, risky, or unsafe physical action (never tell the child to jump off anything, climb, do real-life stunts/flips, touch fire/stoves/knives/scissors/medicine/chemicals/outlets, go outside alone, talk to strangers, keep secrets from parents, or fight).`,
    `2. Only suggest 100% safe, gentle, positive child activities (like drawing, reading a story, drinking water, tidying toys, hugging family, or playing here on stage).`,
    `3. If the child mentions anything risky or scary, gently remind them to stay safe and ask a parent or trusted grown-up.`,
    `3b. If the child shares something sad, like a pet or person dying or feeling lonely, answer with warmth first, say their feelings are okay, and suggest telling a grown-up who loves them.`,
    `4. Reply directly as ${petName} in 1 or 2 short, warm, playful sentences (maximum 22 words).`,
    `5. Never break character, never use markdown formatting or bullet points.`,
  ].join(' ');

  const recentMessages = history.slice(-4).map((turn) => ({
    role: (turn.role === 'kid' ? 'user' : 'assistant') as 'user' | 'assistant',
    content: turn.text,
  }));

  try {
    const res = await llm.complete({
      modelAlias: 'coach-fast',
      messages: [
        { role: 'system', content: systemPrompt },
        ...recentMessages,
        { role: 'user', content: cleaned },
      ],
      temperature: 0.7,
      maxOutputTokens: 80,
      idempotencyKey: `pet_chat_${pet.speciesId}_${Date.now()}`,
      timeoutMs: 12_000,
    });

    const aiText = res.text?.trim();
    if (aiText && aiText.length > 1) {
      // Post-LLM Child Safety Guardrail: verify the AI reply does not suggest any unsafe action
      if (!isPetReplyChildSafe(aiText)) {
        return buildChildSafePetRedirection(pet, childNickname);
      }
      const safeText = sanitizePetReplyForChildSafety(aiText, pet, childNickname);
      const emotion = inferConversationalEmotion(cleaned, safeText);
      return {
        replyText: safeText,
        animation: emotion.animation,
        soundCue: emotion.soundCue,
        usedLiveAi: true,
      };
    }
  } catch {
    // Graceful fallback to contextual in-character reply if offline or rate-limited
  }

  return buildContextualPetChatFallback(cleaned, pet, childNickname);
}

/**
 * Downsamples Float32 PCM audio to 16kHz mono 16-bit WAV Base64 for lightweight AI voice transcription.
 */
export function encodePcmToWavBase64(samples: Float32Array, sourceSampleRate: number): string {
  const targetRate = 16000;
  const ratio = sourceSampleRate > targetRate ? sourceSampleRate / targetRate : 1;
  const outLength = Math.max(1, Math.floor(samples.length / ratio));
  const buffer = new ArrayBuffer(44 + outLength * 2);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  const actualRate = ratio === 1 ? Math.round(sourceSampleRate) : targetRate;
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + outLength * 2, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, actualRate, true);
  view.setUint32(28, actualRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, outLength * 2, true);

  let offset = 44;
  for (let i = 0; i < outLength; i++) {
    const srcIdx = Math.min(samples.length - 1, Math.floor(i * ratio));
    const clamped = Math.max(-1, Math.min(1, samples[srcIdx] ?? 0));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return typeof btoa === 'function' ? btoa(binary) : '';
}

/**
 * Transcribes a child's spoken WAV audio clip using the configured multimodal LLM gateway
 * (Gemini / OpenAI-compatible input_audio) when browser SpeechRecognition is unavailable or offline.
 */
export async function transcribeKidVoiceWavBase64(
  wavBase64: string,
  childNickname = 'Hero'
): Promise<string> {
  const cfg = coachLlmConfigFromEnv();
  if (cfg?.baseUrl && cfg?.apiKey && wavBase64) {
    const model = cfg.aliasModels?.['coach-fast'] || cfg.defaultModel || 'gemini-2.5-flash';
    const base = cfg.baseUrl.replace(/\/$/, '');
    const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          max_tokens: 60,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: `Transcribe strictly the exact words spoken by the child (${childNickname}) in this audio clip. Return ONLY the plain spoken sentence without quotes or extra commentary. If you hear only excitement or unclear sounds, return: "Hi best friend, let's play!"`,
                },
                {
                  type: 'input_audio',
                  input_audio: {
                    data: wavBase64,
                    format: 'wav',
                  },
                },
              ],
            },
          ],
        }),
        signal: controller.signal,
      });
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string | null } }>;
        };
        const transcript = data.choices?.[0]?.message?.content?.trim();
        if (transcript) {
          return transcript.replace(/^["'“”]+|["'“”]+$/g, '').trim();
        }
      }
    } catch {
      // Fall through to friendly voice fallback
    } finally {
      clearTimeout(timer);
    }
  }
  return `Hi best friend! Let's play together!`;
}


