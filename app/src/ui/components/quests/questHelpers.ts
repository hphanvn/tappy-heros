import type { WeekdayIndex } from '../../../domain/entities/ChoreTask.js';
import type { TranslateFn } from '../../../i18n/index.js';
import type { AppLocale } from '../../../i18n/preference.js';

export type TimeOfDayBucket = 'morning' | 'afternoon' | 'evening';

export const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

export const TIME_PRESETS = [
  { key: 'morning', labelKey: 'quests.presetMorning', time: '07:30' },
  { key: 'afterSchool', labelKey: 'quests.presetAfterSchool', time: '16:00' },
  { key: 'evening', labelKey: 'quests.presetEvening', time: '18:00' },
  { key: 'bedtime', labelKey: 'quests.presetBedtime', time: '20:00' },
] as const;

export const REPEAT_PRESETS: ReadonlyArray<{
  key: 'everyDay' | 'weekdays' | 'weekends' | 'once';
  labelKey: string;
  days: WeekdayIndex[];
}> = [
  { key: 'everyDay', labelKey: 'quests.repeatEveryDay', days: [0, 1, 2, 3, 4, 5, 6] },
  { key: 'weekdays', labelKey: 'quests.repeatWeekdays', days: [0, 1, 2, 3, 4] },
  { key: 'weekends', labelKey: 'quests.repeatWeekends', days: [5, 6] },
  { key: 'once', labelKey: 'quests.repeatOnce', days: [] },
];

export const POINTS_PRESETS = [25, 50, 75, 100] as const;
export const DURATION_PRESETS = [5, 10, 15, 30] as const;

const QUICK_TEMPLATE_KEYS: Record<string, string> = {
  'Brush teeth': 'brushTeeth',
  'Make your bed': 'makeBed',
  'Put toys away': 'putToysAway',
  'Homework time': 'homework',
  'Read a book': 'readBook',
  'Help set table': 'helpSetTable',
  'Practice instrument': 'practiceInstrument',
  'Pack school bag': 'packBag',
};

export function templateTitle(title: string, t: TranslateFn): string {
  const key = QUICK_TEMPLATE_KEYS[title];
  return key ? t(`quests.templates.${key}`) : title;
}

export function questTimeOfDayBucket(reminderTime: string): TimeOfDayBucket {
  const match = /^(\d{1,2}):(\d{2})$/.exec((reminderTime || '').trim());
  const hour = match ? Number(match[1]) : 8;
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

export function formatQuestTime(hhmm: string, locale: AppLocale): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!match) return hhmm || '08:00';
  const hour24 = Math.max(0, Math.min(23, Number(match[1])));
  const minute = Math.max(0, Math.min(59, Number(match[2])));
  if (locale === 'vi') {
    return `${String(hour24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

export function repeatSummary(days: WeekdayIndex[], t: TranslateFn): string {
  if (days.length === 0) return t('quests.repeatOnce');
  if (days.length === 7) return t('quests.repeatEveryDay');
  const set = new Set(days);
  if (days.length === 5 && [0, 1, 2, 3, 4].every((d) => set.has(d as WeekdayIndex))) {
    return t('quests.repeatWeekdays');
  }
  if (days.length === 2 && set.has(5) && set.has(6)) return t('quests.repeatWeekends');
  return days.map((d) => t(`weekdays.${WEEKDAY_KEYS[d]}`)).join(' ');
}

export function sameWeekdaySet(a: WeekdayIndex[], b: WeekdayIndex[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((d) => setA.has(d));
}

