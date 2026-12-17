/**
 * @file ChildProfile.ts
 * @description Pure TypeScript Domain Entity representing an isolated, Zero-PII child node.
 * Strictly avoids storing real legal names, DOBs, school info, or geolocation.
 */

import {
  heroStageFromPoints,
  type HeroStage,
} from './HeroProgression.js';
import {
  ensurePetId,
  deduplicatePetCollection,
  type PetCompanionState,
} from '../pets/PetCompanion.js';

export type AgeBracket = 'EARLY_3_5' | 'PRIMARY_6_8' | 'PRETEEN_9_12';

/** MVP household cap — matches hub `domain::kMaxChildren`. */
export const MAX_HOUSEHOLD_CHILDREN = 4;

export interface ChildProfileProps {
  id: string; // UUIDv4
  householdId: string;
  localNickname: string; // e.g. "Leo"
  ageBracket: AgeBracket;
  /** Stock Nest buddy slug (boy/girl × age). AI Evolution owns per-quest looks. */
  activeHeroSlug: string;
  activeCostumeId: number;
  currentCycleIndex: number;
  createdAt: number;
  /**
   * Optional face image as a compressed data URL (IndexedDB today).
   * Swap to a remote URL later without changing call sites that read `avatarDataUrl`.
   */
  avatarDataUrl?: string;
  /**
   * NFC UID of the Quest Band assigned to this child (normalized uppercase hex).
   * Saved with the child JSON so hub sync can bind name + band + hero together.
   */
  questBandUid?: string;
  /**
   * Buddy art stage 1..5 derived from points (Standby companion only).
   * Not a kid-facing evolve game — see game-play-design.md §9.
   */
  heroStage?: HeroStage;
  /**
   * Unique ID of the active pet companion in `petCollection`.
   */
  activePetId?: string;
  /**
   * Active cute pet companion rewarded after the 1st mission, with basic skills (1 quest)
   * and a unique special skill (3 quests) controllable via voice commands in the PWA.
   */
  petCompanion?: PetCompanionState;
  /**
   * All pets adopted by this child across completed missions.
   */
  petCollection?: PetCompanionState[];
  /**
   * Completion keys already credited to this child's pets (bounded, newest last).
   * One band tap can arrive on several paths; pet progress must apply once.
   */
  appliedPetCompletionKeys?: string[];
  /** @deprecated Nest Egg/Box retired — stripped on read, never re-persisted. */
  printableCapsule?: unknown;
}

/** Normalize legacy IndexedDB rows missing gameplay fields. */
export function normalizeChildProfileProps(
  raw: ChildProfileProps & {
    pointsHint?: number;
    /** @deprecated cosmetic loot — dropped on read */
    inventory?: string[];
    /** @deprecated cosmetic equip — dropped on read */
    activeItem?: string;
  }
): ChildProfileProps {
  const pointsHint = typeof raw.pointsHint === 'number' ? raw.pointsHint : 0;
  const heroStage =
    typeof raw.heroStage === 'number' && raw.heroStage >= 1 && raw.heroStage <= 5
      ? (Math.floor(raw.heroStage) as HeroStage)
      : heroStageFromPoints(pointsHint);
  // Strip legacy nest/cosmetic fields so they are not re-persisted.
  const {
    inventory: _inv,
    activeItem: _active,
    printableCapsule: _cap,
    ...rest
  } = raw;

  const petCompanion = rest.petCompanion ? ensurePetId(rest.petCompanion) : undefined;
  const rawCollection = rest.petCollection ?? (petCompanion ? [petCompanion] : []);
  const petCollection = rawCollection.length > 0 ? deduplicatePetCollection(rawCollection) : undefined;
  const activePetId = rest.activePetId || petCompanion?.id;

  return {
    ...rest,
    heroStage,
    ...(petCompanion ? { petCompanion } : {}),
    ...(petCollection ? { petCollection } : {}),
    ...(activePetId ? { activePetId } : {}),
  };
}

export class ChildProfile {
  private props: ChildProfileProps;

  constructor(props: ChildProfileProps) {
    if (!props.localNickname || props.localNickname.trim().length === 0) {
      throw new Error("Local nickname must not be empty");
    }
    if (props.localNickname.length > 32) {
      throw new Error("Local nickname must not exceed 32 characters");
    }
    const questBandUid = props.questBandUid
      ? ChildProfile.normalizeBandUid(props.questBandUid)
      : undefined;
    const normalized = normalizeChildProfileProps({ ...props, questBandUid });
    this.props = {
      ...normalized,
      heroStage: normalized.heroStage ?? 1,
    };
  }

  public static normalizeBandUid(rawUid: string): string {
    const cleaned = rawUid.replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
    if (cleaned.length < 8) {
      throw new Error(`Invalid Quest Band UID: '${rawUid}'. Expected at least 8 hex characters.`);
    }
    return cleaned;
  }

  public get id(): string { return this.props.id; }
  public get householdId(): string { return this.props.householdId; }
  public get localNickname(): string { return this.props.localNickname; }
  public get ageBracket(): AgeBracket { return this.props.ageBracket; }
  public get activeHeroSlug(): string { return this.props.activeHeroSlug; }
  public get activeCostumeId(): number { return this.props.activeCostumeId; }
  public get currentCycleIndex(): number { return this.props.currentCycleIndex; }
  public get createdAt(): number { return this.props.createdAt; }
  public get avatarDataUrl(): string | undefined { return this.props.avatarDataUrl; }
  public get questBandUid(): string | undefined { return this.props.questBandUid; }
  public get heroStage(): HeroStage { return this.props.heroStage ?? 1; }
  public get activePetId(): string | undefined {
    return this.props.activePetId ?? this.props.petCompanion?.id;
  }
  public get petCompanion(): PetCompanionState | undefined { return this.props.petCompanion; }
  public get petCollection(): PetCompanionState[] { return this.props.petCollection ?? (this.props.petCompanion ? [this.props.petCompanion] : []); }

  public getPetById(id: string): PetCompanionState | undefined {
    if (!id) return undefined;
    return this.petCollection.find((p) => p.id === id || p.speciesId === id);
  }

  public switchActivePet(petIdOrSpeciesId: string): boolean {
    const found = this.getPetById(petIdOrSpeciesId);
    if (!found) return false;
    this.props.petCompanion = found;
    this.props.activePetId = found.id;
    return true;
  }

  public setPetCompanion(pet: PetCompanionState, collection?: PetCompanionState[]): void {
    const ensured = ensurePetId(pet);
    this.props.petCompanion = ensured;
    this.props.activePetId = ensured.id;
    if (collection) {
      this.props.petCollection = deduplicatePetCollection(collection.map(ensurePetId));
    } else {
      const existing = this.props.petCollection ?? [];
      const idx = existing.findIndex((p) => (p.id && ensured.id ? p.id === ensured.id : p.speciesId === ensured.speciesId));
      if (idx >= 0) {
        const next = [...existing];
        next[idx] = ensured;
        this.props.petCollection = deduplicatePetCollection(next);
      } else {
        this.props.petCollection = deduplicatePetCollection([...existing, ensured]);
      }
    }
  }

  public updateActiveHero(heroSlug: string, costumeId: number = 0): void {
    this.props.activeHeroSlug = heroSlug;
    this.props.activeCostumeId = costumeId;
  }

  public updateAvatarDataUrl(dataUrl: string | undefined): void {
    if (dataUrl !== undefined && dataUrl.length > 400_000) {
      throw new Error("Avatar image is too large");
    }
    this.props.avatarDataUrl = dataUrl;
  }

  public assignQuestBand(rawUid: string): void {
    this.props.questBandUid = ChildProfile.normalizeBandUid(rawUid);
  }

  /** Clears the linked Quest Band while keeping the child profile. */
  public clearQuestBand(): void {
    this.props.questBandUid = undefined;
  }

  public setHeroStage(stage: HeroStage): void {
    this.props.heroStage = stage;
  }

  public toJSON(): Readonly<ChildProfileProps> {
    return Object.freeze({
      ...this.props,
      heroStage: this.props.heroStage ?? 1,
    });
  }
}
