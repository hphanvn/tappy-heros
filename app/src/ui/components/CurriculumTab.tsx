import React, { useState } from 'react';
import { Play, Clock, X, Shield } from 'lucide-react';
import { AgeBracket } from '../../domain/entities/ChildProfile.js';
import { useT } from '../../i18n/index.js';

interface VideoLesson {
  id: string;
  /** Catalog key under `curriculum.lessons.*` (title, creator, description). */
  copyKey: string;
  ageBracket: AgeBracket;
  durationMinutes: number;
  isPremium: boolean;
  thumbnailColor: string;
}

const SAMPLE_LESSONS: VideoLesson[] = [
  {
    id: 'vid-1',
    copyKey: 'vid1',
    ageBracket: 'EARLY_3_5',
    durationMinutes: 6,
    isPremium: false,
    thumbnailColor: 'from-sky-400 to-teal-500',
  },
  {
    id: 'vid-2',
    copyKey: 'vid2',
    ageBracket: 'PRIMARY_6_8',
    durationMinutes: 9,
    isPremium: true,
    thumbnailColor: 'from-indigo-400 to-slate-600',
  },
  {
    id: 'vid-3',
    copyKey: 'vid3',
    ageBracket: 'PRIMARY_6_8',
    durationMinutes: 5,
    isPremium: false,
    thumbnailColor: 'from-amber-400 to-orange-500',
  },
  {
    id: 'vid-4',
    copyKey: 'vid4',
    ageBracket: 'PRETEEN_9_12',
    durationMinutes: 12,
    isPremium: true,
    thumbnailColor: 'from-emerald-400 to-teal-600',
  },
];

export const CurriculumTab: React.FC<{
  activeChildBracket?: AgeBracket;
  /** When false, hide Premium-tagged lessons (money-making teaser content). */
  hubReadyForPremium?: boolean;
}> = ({ activeChildBracket = 'PRIMARY_6_8', hubReadyForPremium = false }) => {
  const t = useT();
  const lessonText = (lesson: VideoLesson, field: 'title' | 'creator' | 'description') =>
    t(`curriculum.lessons.${lesson.copyKey}.${field}`);
  const [selectedAge, setSelectedAge] = useState<AgeBracket | 'ALL'>(activeChildBracket);
  const [activeVideo, setActiveVideo] = useState<VideoLesson | null>(null);

  const filteredVideos = SAMPLE_LESSONS.filter((v) => {
    if (!hubReadyForPremium && v.isPremium) return false;
    if (selectedAge !== 'ALL' && v.ageBracket !== selectedAge) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="px-1">
        <h2 className="text-2xl font-extrabold tracking-tight text-cream-ink">{t('curriculum.title')}</h2>
        <p className="text-sm text-cream-inkSoft mt-0.5">
          {t('curriculum.subtitle')}
        </p>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1 text-xs">
        {(['ALL', 'EARLY_3_5', 'PRIMARY_6_8', 'PRETEEN_9_12'] as const).map((bracket) => (
          <button
            key={bracket}
            type="button"
            onClick={() => setSelectedAge(bracket)}
            className={`px-3 py-1.5 rounded-xl font-bold transition-colors whitespace-nowrap ${
              selectedAge === bracket
                ? 'bg-vibrant-mint text-white'
                : 'bg-cream-card ring-1 ring-black/5 text-cream-inkSoft'
            }`}
          >
            {bracket === 'ALL' ? t('curriculum.allAges') : t(`ageBrackets.${bracket}`)}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {filteredVideos.map((lesson) => (
          <button
            key={lesson.id}
            type="button"
            onClick={() => setActiveVideo(lesson)}
            className="w-full text-left rounded-2xl bg-cream-card ring-1 ring-black/5 overflow-hidden active:scale-[0.99] transition-transform duration-200 ease-soft"
          >
            <div
              className={`h-28 bg-gradient-to-tr ${lesson.thumbnailColor} p-4 flex flex-col justify-between relative`}
            >
              <div className="flex justify-between items-start">
                <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-black/40 text-white">
                  {t(`ageBrackets.${lesson.ageBracket}`)}
                </span>
                {lesson.isPremium && (
                  <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-cream-card text-cream-ink">
                    {t('curriculum.premium')}
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-full bg-black/40 text-white flex items-center justify-center">
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                </div>
                <span className="text-xs font-mono text-white/90 flex items-center gap-1 bg-black/40 px-2 py-0.5 rounded-lg">
                  <Clock className="w-3 h-3" /> {t('common.minutesShort', { count: lesson.durationMinutes })}
                </span>
              </div>
            </div>

            <div className="p-4 space-y-1.5">
              <h3 className="font-bold text-sm text-cream-ink">{lessonText(lesson, 'title')}</h3>
              <p className="text-xs text-cream-inkSoft line-clamp-2 leading-relaxed">
                {lessonText(lesson, 'description')}
              </p>
              <p className="pt-2 text-xs text-vibrant-mint font-medium border-t border-cream-border">
                {lessonText(lesson, 'creator')}
              </p>
            </div>
          </button>
        ))}
      </div>

      {activeVideo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4 animate-in fade-in">
          <div className="w-full max-w-lg rounded-2xl bg-cream-card ring-1 ring-black/5 overflow-hidden shadow-xl relative">
            <button
              type="button"
              onClick={() => setActiveVideo(null)}
              className="absolute top-3 right-3 z-10 w-8 h-8 rounded-full bg-cream-ink/80 text-white flex items-center justify-center"
              aria-label={t('common.close')}
            >
              <X className="w-4 h-4" />
            </button>

            <div className="w-full aspect-video bg-cream-ink flex flex-col items-center justify-center relative p-6 text-center">
              <div className="w-16 h-16 rounded-full bg-white/10 text-white flex items-center justify-center mb-3">
                <Play className="w-8 h-8 fill-current ml-1" />
              </div>
              <span className="text-xs text-white/60 block">{t('curriculum.previewPlaceholder')}</span>
              <span className="text-sm font-bold text-white mt-1">{lessonText(activeVideo, 'title')}</span>
            </div>

            <div className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-cream-ink">{lessonText(activeVideo, 'title')}</h3>
                  <p className="text-xs text-vibrant-mint font-medium">{lessonText(activeVideo, 'creator')}</p>
                </div>
                <span className="text-xs font-mono text-cream-inkSoft shrink-0">
                  {t('common.minutes', { count: activeVideo.durationMinutes })}
                </span>
              </div>

              <p className="text-xs text-cream-inkSoft leading-relaxed">{lessonText(activeVideo, 'description')}</p>

              <div className="bg-cream p-3 rounded-xl ring-1 ring-black/5 text-xs text-cream-inkSoft flex items-start gap-2">
                <Shield className="w-4 h-4 text-vibrant-mint flex-shrink-0 mt-0.5" />
                <span>{t('curriculum.noAds')}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
