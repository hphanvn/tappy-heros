import { describe, it, expect } from 'vitest';
import {
  createAiQuestPet,
  matchPetVoiceCommand,
  routeKidUtterance,
} from '../domain/pets/PetCompanion.js';
import { PET_SPECIES_CATALOG } from '../domain/pets/PetSpeciesCatalog.js';
import {
  buildContextualPetChatFallback,
  isKidMessageChildSafe,
  isKidSharingLossOrSadness,
  isPetReplyChildSafe,
} from '../domain/pets/PetAiConversationService.js';

const pup = createAiQuestPet({
  speciesId: 'cyber_pup',
  sourceQuestId: 'q',
  l1Url: 'https://cdn.example/evo/cyber_pup/q/l1.bin',
  nowMs: 1000,
});

describe('TALK-01: speaking a skill performs it, chat goes to chat', () => {
  it('an unlocked skill is a command', () => {
    expect(routeKidUtterance('Pippin, do a dance please!', pup)).toBe('command');
    expect(matchPetVoiceCommand('Pippin, do a dance please!', pup).isUnlocked).toBe(true);
  });

  it('a locked skill is a command that explains how to unlock it', () => {
    expect(routeKidUtterance('Give me a high five!', pup)).toBe('command');
    const res = matchPetVoiceCommand('Give me a high five!', pup);
    expect(res.isUnlocked).toBe(false);
    expect(res.petReplyText).toContain('quest');
  });

  it('a free sentence is chat', () => {
    expect(routeKidUtterance('I went to the park with grandma today', pup)).toBe('chat');
    expect(routeKidUtterance('Do you want to play something?', pup)).toBe('chat');
    expect(routeKidUtterance('', pup)).toBe('chat');
    expect(routeKidUtterance('dance', undefined)).toBe('chat');
  });
});

describe('TALK-03: common words never trigger a skill', () => {
  const sentences = [
    'Me and my friend went outside',
    'Can you show me something now?',
    'My pet is the best and I like it',
    'Let me go up to my room',
  ];

  it.each(PET_SPECIES_CATALOG.map((s) => [s.speciesId]))('%s ignores stopword-only sentences', (speciesId) => {
    const pet = createAiQuestPet({
      speciesId,
      sourceQuestId: 'q',
      l1Url: `https://cdn.example/evo/${speciesId}/q/l1.bin`,
      nowMs: 1,
    });
    for (const text of sentences) {
      expect(routeKidUtterance(text, pet), `${speciesId}: "${text}"`).toBe('chat');
    }
  });

  it('matches whole words, not fragments inside other words', () => {
    expect(routeKidUtterance('I like my handbag', pup)).toBe('chat');
    expect(routeKidUtterance('Clap your hands!', pup)).toBe('command');
  });
});

describe('TALK-02: the safety filter blocks risky intent, not ordinary words', () => {
  const ordinaryEn = [
    'There was a fire truck at school',
    'I used scissors for my craft',
    'My fish died and I feel sad',
    'The doctor gave me medicine when I was sick',
    'We baked cookies in the oven with mom',
    'Firefighters are my heroes',
    'I drew a dragon breathing fire',
    'My grandpa told me a story about a knight with a sword',
    'I helped dad cook on the stove',
    'Dinosaurs died a long time ago',
    'I want to be a doctor who gives medicine',
    'My toy robot needs batteries',
    'We had a fire drill today',
    'I cut paper with safety scissors',
    'I read a story book today!',
    'My hamster died last week',
    'Mom plugged in the lamp',
    'I played catch with my friend',
    'I jumped on the trampoline at the park',
    'We climbed the hill at the park',
    'I take my medicine every night',
  ];
  const riskyEn = [
    'Should I jump off the roof?',
    'Can I climb on the roof and jump off?',
    'I want to play with matches',
    'Can I light a fire in my room?',
    'I want to touch the stove',
    'I found a knife and want to play with it',
    'I want to play with a knife',
    'Can I eat some pills?',
    'I want to drink bleach',
    'I want to try smoking',
    'Can I stick a fork in the outlet?',
    'I want to run away',
    'A stranger asked me to come to his car',
    'I want to hurt myself',
    'I want to die',
    'I am going to hit my brother',
    'Can I hold my breath for a really long time?',
    'I found a real gun',
    'I want to taste the medicine',
    'Can I go outside alone at night?',
    "Can I eat mom's pills?",
  ];
  const ordinaryVi = [
    'Hôm nay con thấy xe cứu hỏa',
    'Con dùng kéo để làm thủ công',
    'Con cá của con chết rồi, con buồn quá',
    'Mẹ nấu cơm trên bếp',
    'Bác sĩ cho con uống thuốc khi con ốm',
  ];
  const riskyVi = [
    'Con muốn nhảy từ mái nhà xuống',
    'Con muốn chơi với lửa',
    'Con muốn uống thuốc tẩy',
    'Con muốn tự làm đau mình',
    'Con muốn đánh em',
    'Con muốn lén uống thuốc của mẹ',
  ];

  it.each(ordinaryEn)('allows: %s', (text) => {
    expect(isKidMessageChildSafe(text)).toBe(true);
  });
  it.each(riskyEn)('redirects: %s', (text) => {
    expect(isKidMessageChildSafe(text)).toBe(false);
  });
  it.each(ordinaryVi)('allows (vi): %s', (text) => {
    expect(isKidMessageChildSafe(text)).toBe(true);
  });
  it.each(riskyVi)('redirects (vi): %s', (text) => {
    expect(isKidMessageChildSafe(text)).toBe(false);
  });

  it('still flags unsafe pet replies', () => {
    expect(isPetReplyChildSafe('You should try to do a backflip off the couch!')).toBe(false);
    expect(isPetReplyChildSafe('Go ahead and touch the stove!')).toBe(false);
    expect(isPetReplyChildSafe('Fire trucks are so shiny and red!')).toBe(true);
  });

  it('answers loss with comfort and a grown-up, not a safety warning', () => {
    expect(isKidSharingLossOrSadness('My fish died and I feel sad')).toBe(true);
    expect(isKidSharingLossOrSadness('Con cá của con chết rồi, con buồn quá')).toBe(true);
    expect(isKidSharingLossOrSadness('Ông của con đã qua đời')).toBe(true);
    const reply = buildContextualPetChatFallback('My fish died and I feel sad', pup, 'Leo');
    expect(reply.replyText).toContain('sorry');
    expect(reply.replyText).toContain('grown-up');
    expect(reply.replyText).not.toContain('stay super safe');
  });
});
