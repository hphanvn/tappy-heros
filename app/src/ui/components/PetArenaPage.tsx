import React, { useState, useEffect } from 'react';
import type * as THREE from 'three';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Zap, Check, Gamepad2, Layers, Star, Sparkles } from 'lucide-react';
import type { ChildProfile } from '../../domain/entities/ChildProfile.js';
import type { PetAccessoryId, PetSpeciesId } from '../../domain/pets/PetCompanion.js';
import { getPetSpecies, isAiQuestPet } from '../../domain/pets/PetCompanion.js';
import {
  readThemeMode,
  resolveTheme,
  type ResolvedTheme,
} from '../../domain/entities/ThemePreference.js';
import { PetCompanionArena } from './PetCompanionArena.js';
import {
  Cube3dIcon,
  MoonStarlightIcon,
  MysteryEggArt,
  SunMeadowIcon,
} from './PetArenaIcons.js';
import { useT } from '../../i18n/index.js';

export interface PetArenaPageProps {
  childrenList: ChildProfile[];
  selectedChildId?: string;
  onSelectChild?: (childId: string) => void;
  onSwitchActivePet?: (childId: string, petIdOrSpeciesId: string) => void;
  onAdoptPet?: (childId: string, speciesId: PetSpeciesId) => void;
  onGeneratePetPortrait?: (speciesId: PetSpeciesId) => Promise<void>;
  onCraft3dPet?: (childId: string, petId: string) => Promise<void>;
  onSnap3dToHub?: (
    childId: string,
    petId: string,
    capture: { object3d: THREE.Object3D; yawRad: number }
  ) => Promise<void>;
  onSelectAccessory?: (
    childId: string,
    petId: string,
    accessoryId: PetAccessoryId
  ) => void;
  canCraft3d?: boolean;
}

export const PetArenaPage: React.FC<PetArenaPageProps> = ({
  childrenList,
  selectedChildId,
  onSelectChild,
  onSwitchActivePet,
  onGeneratePetPortrait,
  onCraft3dPet,
  onSnap3dToHub,
  onSelectAccessory,
  canCraft3d = false,
}) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const t = useT();

  const queryChildId = searchParams.get('childId');
  const [activeChildId, setActiveChildId] = useState<string>(() => {
    if (queryChildId && childrenList.some((c) => c.id === queryChildId)) {
      return queryChildId;
    }
    if (selectedChildId && childrenList.some((c) => c.id === selectedChildId)) {
      return selectedChildId;
    }
    return childrenList[0]?.id ?? '';
  });

  const [activeTab, setActiveTab] = useState<'arena' | 'pack'>('arena');
  const [themeMode, setThemeMode] = useState<ResolvedTheme>(() =>
    resolveTheme(readThemeMode())
  );

  useEffect(() => {
    if (queryChildId && childrenList.some((c) => c.id === queryChildId)) {
      setActiveChildId(queryChildId);
    }
  }, [queryChildId, childrenList]);

  const handleSelectChild = (id: string) => {
    setActiveChildId(id);
    setSearchParams({ childId: id }, { replace: true });
    onSelectChild?.(id);
  };

  const currentChild = childrenList.find((c) => c.id === activeChildId) ?? childrenList[0];
  const pet =
    currentChild?.petCompanion && isAiQuestPet(currentChild.petCompanion)
      ? currentChild.petCompanion
      : undefined;
  const activePetKey = pet ? pet.id || pet.speciesId : undefined;

  // AI quest pets only — never SVG/catalog chibi fillers.
  const collection = React.useMemo(() => {
    if (!currentChild) return [];
    const raw = currentChild.petCollection || [];
    const map = new Map<string, (typeof raw)[0]>();
    for (const p of raw) {
      if (p && isAiQuestPet(p)) {
        const key = p.id || p.speciesId;
        if (key) map.set(key, p);
      }
    }
    if (currentChild.petCompanion && isAiQuestPet(currentChild.petCompanion)) {
      const activeKey = currentChild.petCompanion.id || currentChild.petCompanion.speciesId;
      if (activeKey && !map.has(activeKey)) {
        map.set(activeKey, currentChild.petCompanion);
      }
    }
    return Array.from(map.values());
  }, [currentChild]);

  const isDay = themeMode === 'day';

  return (
    <div
      data-testid="pet-arena-page"
      data-theme-mode={themeMode}
      className="relative min-h-[calc(100dvh-5.5rem)] max-w-xl mx-auto pb-20 px-2 sm:px-3 overflow-hidden"
    >
      {/* Hub KidTheme.h Day ("Sunny Meadow") & Night ("Cozy Starlight") shell */}
      <div
        aria-hidden
        className={`pointer-events-none absolute inset-0 -mx-2 sm:-mx-4 rounded-[2rem] transition-colors duration-500 ${
          isDay
            ? 'bg-[linear-gradient(180deg,#CBEBFF_0%,#EBF7FF_46%,#FFF8EB_82%,#DDF5E5_100%)]'
            : 'bg-[radial-gradient(ellipse_at_top,#1E294D_0%,#0F172E_58%,#070b14_100%)]'
        }`}
      />
      <div
        aria-hidden
        className={`pointer-events-none absolute -top-10 left-1/2 -translate-x-1/2 w-[28rem] h-[18rem] rounded-full blur-3xl transition-colors duration-500 ${
          isDay ? 'bg-[#FDE68A]/55' : 'bg-[#FBBF24]/15'
        }`}
      />
      <div
        aria-hidden
        className={`pointer-events-none absolute bottom-10 -left-10 w-52 h-52 rounded-full blur-3xl transition-colors duration-500 ${
          isDay ? 'bg-[#A7E8C3]/55' : 'bg-[#38BDF8]/14'
        }`}
      />

      <div className="relative z-10 space-y-3 pt-2">
        {/* Game HUD: Back + Play / My Pets + Day/Night toggle + kid picker */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/children')}
              className={`inline-flex items-center justify-center w-11 h-11 rounded-2xl active:scale-95 transition-all cursor-pointer shrink-0 ${
                isDay
                  ? 'bg-white/85 hover:bg-white text-slate-900 ring-2 ring-amber-200/80 shadow-[0_6px_14px_rgba(15,23,42,0.08)]'
                  : 'bg-white/12 hover:bg-white/20 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_8px_18px_rgba(0,0,0,0.35)] ring-2 ring-white/15'
              }`}
              aria-label={t('common.back')}
              title={t('kids.title')}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <div
              role="tablist"
              aria-label="Pet Arena modes"
              className={`flex items-center gap-1 p-1 rounded-[1.25rem] ring-2 shadow-inner ${
                isDay
                  ? 'bg-white/75 ring-sky-200/80'
                  : 'bg-black/35 ring-white/10'
              }`}
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'arena'}
                data-testid="tab-pet-arena"
                onClick={() => setActiveTab('arena')}
                className={`inline-flex items-center gap-1.5 min-h-10 px-3.5 rounded-2xl text-xs font-black transition-all cursor-pointer active:scale-95 ${
                  activeTab === 'arena'
                    ? 'bg-[#FBBF24] text-slate-950 shadow-[0_5px_0_#B45309]'
                    : isDay
                      ? 'text-slate-700 hover:text-slate-950 hover:bg-white'
                      : 'text-white/75 hover:text-white hover:bg-white/10'
                }`}
              >
                <Gamepad2 className="w-4 h-4" />
                <span>Play</span>
                <span className="sr-only">Pet Arena</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'pack'}
                data-testid="tab-pet-pack"
                onClick={() => setActiveTab('pack')}
                className={`inline-flex items-center gap-1.5 min-h-10 px-3.5 rounded-2xl text-xs font-black transition-all cursor-pointer active:scale-95 ${
                  activeTab === 'pack'
                    ? 'bg-[#FBBF24] text-slate-950 shadow-[0_5px_0_#B45309]'
                    : isDay
                      ? 'text-slate-700 hover:text-slate-950 hover:bg-white'
                      : 'text-white/75 hover:text-white hover:bg-white/10'
                }`}
              >
                <Layers className="w-4 h-4" />
                <span>My Pets</span>
                <span className="sr-only">My Pet Pack ({collection.length})</span>
                <span
                  aria-hidden="true"
                  className={`ml-0.5 inline-flex min-w-[1.25rem] h-5 items-center justify-center rounded-full px-1.5 text-[10px] font-black ${
                    activeTab === 'pack'
                      ? 'bg-black/15 text-slate-950'
                      : isDay
                        ? 'bg-sky-100 text-slate-800'
                        : 'bg-black/25 text-white'
                  }`}
                >
                  {collection.length}
                </span>
                <span className="sr-only">Pet Pack ({collection.length})</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              data-testid="pet-arena-theme-toggle"
              onClick={() => setThemeMode((prev) => (prev === 'day' ? 'night' : 'day'))}
              className={`inline-flex items-center justify-center w-11 h-11 rounded-2xl ring-2 active:scale-95 transition-all cursor-pointer shrink-0 ${
                isDay
                  ? 'bg-amber-100/90 hover:bg-amber-100 ring-amber-300 text-amber-900 shadow-[0_4px_12px_rgba(245,158,11,0.2)]'
                  : 'bg-indigo-950/80 hover:bg-indigo-900/90 ring-indigo-400/35 text-amber-200 shadow-[0_6px_14px_rgba(0,0,0,0.4)]'
              }`}
              aria-label={isDay ? t('arena.nightMode') : t('arena.dayMode')}
              title={isDay ? t('arena.dayMode') : t('arena.nightMode')}
            >
              {isDay ? (
                <SunMeadowIcon className="w-6 h-6" />
              ) : (
                <MoonStarlightIcon className="w-6 h-6" />
              )}
            </button>

            {childrenList.length > 1 && (
              <div
                className={`flex items-center gap-1 p-1 rounded-[1.25rem] ring-2 max-w-[10.5rem] overflow-x-auto scrollbar-none ${
                  isDay
                    ? 'bg-white/75 ring-sky-200/80'
                    : 'bg-black/35 ring-white/10'
                }`}
              >
                {childrenList.map((c) => {
                  const isSelected = c.id === currentChild?.id;
                  const species = c.petCompanion
                    ? getPetSpecies(c.petCompanion.speciesId)
                    : null;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      data-testid={`pet-arena-child-${c.id}`}
                      onClick={() => handleSelectChild(c.id)}
                      className={`inline-flex items-center gap-1 min-h-10 px-2.5 rounded-2xl text-[11px] font-black transition-all cursor-pointer active:scale-95 shrink-0 ${
                        isSelected
                          ? 'bg-[#34D399] text-slate-950 shadow-[0_4px_0_#047857]'
                          : isDay
                            ? 'text-slate-700 hover:bg-white'
                            : 'text-white/80 hover:bg-white/10'
                      }`}
                      title={c.localNickname}
                    >
                      {c.petCompanion?.portraitDataUrl ? (
                        <img
                          src={c.petCompanion.portraitDataUrl}
                          alt=""
                          className="w-4 h-4 rounded-full object-cover shrink-0"
                        />
                      ) : species ? (
                        <span aria-hidden>{species.emoji}</span>
                      ) : (
                        <MysteryEggArt className="w-4 h-4 shrink-0" />
                      )}
                      <span className="truncate max-w-[4rem]">{c.localNickname}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {activeTab === 'arena' && (
          <PetCompanionArena
            childrenList={childrenList}
            selectedChildId={activeChildId}
            themeMode={themeMode}
            onSwitchActivePet={onSwitchActivePet}
            onGenerateAiPortrait={onGeneratePetPortrait}
            onCraft3dPet={
              onCraft3dPet && currentChild && activePetKey
                ? () => onCraft3dPet(currentChild.id, activePetKey)
                : undefined
            }
            onSnap3dToHub={
              onSnap3dToHub && currentChild && activePetKey
                ? (capture) => onSnap3dToHub(currentChild.id, activePetKey, capture)
                : undefined
            }
            onSelectAccessory={
              onSelectAccessory && currentChild && activePetKey
                ? (accId) => onSelectAccessory(currentChild.id, activePetKey, accId)
                : undefined
            }
            canCraft3d={canCraft3d}
            onStartFirstQuest={() => navigate('/quests')}
            onOpenPetPack={() => setActiveTab('pack')}
          />
        )}

        {activeTab === 'pack' && (
          <div data-testid="pet-pack-view" className="space-y-4">
            <div
              className={`rounded-[1.75rem] p-4 ring-2 ${
                isDay
                  ? 'bg-white/85 ring-amber-200/90 shadow-[0_10px_24px_rgba(15,23,42,0.08)]'
                  : 'bg-white/10 ring-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p
                    className={`text-[10px] font-black uppercase tracking-[0.18em] ${
                      isDay ? 'text-amber-700' : 'text-[#FBBF24]/90'
                    }`}
                  >
                    {t('arena.chooseBuddy')}
                  </p>
                  <h2
                    className={`text-xl font-black leading-tight mt-0.5 ${
                      isDay ? 'text-slate-900' : 'text-white'
                    }`}
                  >
                    {t('arena.packTitle', { name: currentChild?.localNickname ?? '' })}
                  </h2>
                  <p
                    className={`text-xs font-semibold mt-1 ${
                      isDay ? 'text-slate-600' : 'text-white/70'
                    }`}
                  >
                    {t('arena.packSubtitle')}
                  </p>
                </div>
                <div className="inline-flex items-center gap-1.5 rounded-2xl bg-[#FBBF24] text-slate-950 px-3 py-2 text-xs font-black shadow-[0_4px_0_#B45309] shrink-0">
                  <Sparkles className="w-3.5 h-3.5" />
                  {t('arena.packCount', { n: collection.length })}
                </div>
              </div>
            </div>

            {collection.length === 0 && (
              <div
                data-testid="pet-pack-empty"
                className={`rounded-[1.75rem] p-8 text-center ring-2 ring-dashed ${
                  isDay
                    ? 'bg-white/80 ring-amber-400/70 text-slate-900'
                    : 'bg-black/30 ring-[#FBBF24]/40 text-white'
                }`}
              >
                <div className="mx-auto mb-3 w-16 h-16 rounded-full bg-[#FBBF24]/20 flex items-center justify-center">
                  <MysteryEggArt className="w-12 h-12" />
                </div>
                <p className={`text-base font-black ${isDay ? 'text-slate-900' : 'text-white'}`}>
                  {t('arena.packEmptyTitle')}
                </p>
                <p
                  className={`text-xs font-semibold mt-1 max-w-xs mx-auto ${
                    isDay ? 'text-slate-600' : 'text-white/70'
                  }`}
                >
                  {t('arena.packEmptyBody')}
                </p>
                <button
                  type="button"
                  onClick={() => navigate('/quests')}
                  className="mt-4 inline-flex items-center gap-2 min-h-11 px-5 rounded-2xl bg-[#FBBF24] text-slate-950 font-black text-sm shadow-[0_6px_0_#B45309] active:translate-y-0.5 active:shadow-[0_3px_0_#B45309] cursor-pointer"
                >
                  {t('arena.packEmptyCta')}
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {collection.map((ownedPet) => {
                const petDef = getPetSpecies(ownedPet.speciesId);
                const petKey = ownedPet.id || ownedPet.speciesId;
                const isCurrent =
                  pet &&
                  (pet.id && ownedPet.id
                    ? ownedPet.id === pet.id
                    : ownedPet.speciesId === pet.speciesId);
                const skillsLearned =
                  ownedPet.unlockedBasicSkillIds.length +
                  (ownedPet.specialSkillUnlocked ? 1 : 0);

                return (
                  <div
                    key={petKey}
                    data-testid={`pet-pack-card-${ownedPet.speciesId}`}
                    data-pet-id={petKey}
                    className={`group relative rounded-[1.75rem] p-1.5 transition-transform duration-200 ${
                      isCurrent ? 'scale-[1.01]' : 'hover:scale-[1.01]'
                    }`}
                  >
                    <div
                      className={`relative rounded-[1.4rem] p-4 h-full flex flex-col gap-3 ring-2 ${
                        isCurrent
                          ? isDay
                            ? 'bg-gradient-to-b from-[#FEF3C7] to-[#D1FAE5] ring-[#F59E0B] shadow-[0_10px_24px_rgba(245,158,11,0.18)]'
                            : 'bg-gradient-to-b from-[#FBBF24]/35 to-[#162035] ring-[#FBBF24] shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_12px_28px_rgba(0,0,0,0.35)]'
                          : isDay
                            ? 'bg-white/90 ring-slate-200 shadow-[0_8px_20px_rgba(15,23,42,0.08)]'
                            : 'bg-white/10 ring-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_12px_28px_rgba(0,0,0,0.35)]'
                      }`}
                    >
                      <div className="absolute top-3 right-3 flex items-center gap-1">
                        {ownedPet.model3dUrl && (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-indigo-500 text-white font-black text-[10px] uppercase tracking-wide shadow-sm">
                            <Cube3dIcon className="w-3 h-3" />
                            <span>{t('arena.ready3dBadge')}</span>
                          </span>
                        )}
                        {isCurrent && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#34D399] text-slate-950 font-black text-[10px] uppercase tracking-wide shadow-md">
                            <Check className="w-3 h-3" />
                            <span>{t('arena.activeBadge')}</span>
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3 pr-16">
                        <div
                          className="w-[4.5rem] h-[4.5rem] rounded-[1.25rem] flex items-center justify-center text-3xl shadow-lg ring-2 ring-white/30 shrink-0 overflow-hidden"
                          style={{ background: petDef.bgGradient }}
                        >
                          {ownedPet.portraitDataUrl ? (
                            <img
                              src={ownedPet.portraitDataUrl}
                              alt={petDef.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="select-none drop-shadow-md">{petDef.emoji}</span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <h3
                            className={`text-lg font-black leading-tight truncate ${
                              isDay ? 'text-slate-900' : 'text-white'
                            }`}
                          >
                            {ownedPet.customNickname || petDef.name}
                          </h3>
                          <p
                            className={`text-xs font-semibold truncate ${
                              isDay ? 'text-slate-600' : 'text-white/70'
                            }`}
                          >
                            {petDef.title}
                          </p>
                          <div
                            className={`mt-1.5 inline-flex items-center gap-1 text-[11px] font-black ${
                              isDay ? 'text-amber-700' : 'text-[#FBBF24]'
                            }`}
                          >
                            <Star className="w-3.5 h-3.5 fill-[#FBBF24] text-[#FBBF24]" />
                            <span>{t('arena.skillsLearned', { n: skillsLearned })}</span>
                          </div>
                          {ownedPet.id && (
                            <span
                              data-testid={`pet-card-id-badge-${petKey}`}
                              className="sr-only"
                            >
                              #{ownedPet.id.length > 8 ? ownedPet.id.slice(-6) : ownedPet.id}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {petDef.basicSkills.map((sk) => {
                          const isUnlocked = ownedPet.unlockedBasicSkillIds.includes(sk.id);
                          return (
                            <span
                              key={sk.id}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-bold ${
                                isUnlocked
                                  ? isDay
                                    ? 'bg-sky-100 text-sky-900 ring-1 ring-sky-300'
                                    : 'bg-[#38BDF8]/25 text-sky-100 ring-1 ring-[#38BDF8]/40'
                                  : isDay
                                    ? 'bg-slate-100 text-slate-400'
                                    : 'bg-black/25 text-white/40'
                              }`}
                            >
                              <span aria-hidden>{sk.emoji}</span>
                              <span>{sk.name}</span>
                            </span>
                          );
                        })}
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-bold ${
                            ownedPet.specialSkillUnlocked
                              ? isDay
                                ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-300'
                                : 'bg-[#FBBF24]/25 text-amber-100 ring-1 ring-[#FBBF24]/50'
                              : isDay
                                ? 'bg-slate-100 text-slate-400'
                                : 'bg-black/25 text-white/40'
                          }`}
                        >
                          <span aria-hidden>{petDef.specialSkill.emoji}</span>
                          <span>{petDef.specialSkill.name}</span>
                        </span>
                      </div>

                      {isCurrent ? (
                        <button
                          type="button"
                          onClick={() => setActiveTab('arena')}
                          className="mt-auto w-full min-h-11 rounded-2xl bg-[#FBBF24] hover:bg-amber-300 text-slate-950 font-black text-sm shadow-[0_6px_0_#B45309] active:translate-y-0.5 active:shadow-[0_3px_0_#B45309] transition-all flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Gamepad2 className="w-4 h-4" />
                          <span>{t('arena.playInArena')}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid={`equip-pet-btn-${ownedPet.speciesId}`}
                          data-pet-id={petKey}
                          onClick={() => {
                            if (currentChild) {
                              onSwitchActivePet?.(currentChild.id, petKey);
                            }
                          }}
                          className={`mt-auto w-full min-h-11 rounded-2xl font-black text-sm active:translate-y-0.5 transition-all flex items-center justify-center gap-2 cursor-pointer ${
                            isDay
                              ? 'bg-slate-900 text-white hover:bg-[#059669] shadow-[0_5px_0_#334155] active:shadow-[0_2px_0_#334155]'
                              : 'bg-white text-slate-950 hover:bg-[#34D399] shadow-[0_6px_0_rgba(15,23,42,0.35)] active:shadow-[0_3px_0_rgba(15,23,42,0.35)]'
                          }`}
                        >
                          <Zap className="w-4 h-4" />
                          <span>{t('arena.pickThisBuddy')}</span>
                          <span className="sr-only">Set as Active Companion</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
