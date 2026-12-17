/**
 * @file QuestBand.ts
 * @description Pure TypeScript Domain Entity representing an NFC Quest Band
 * in the "Tap-to-Assign" model.
 */

export interface QuestBandProps {
  uid: string; // Normalized hex UID: 4-byte (8 hex chars) or 7-byte (14 hex chars)
  householdId: string;
  childId: string | null;
  serialCode: string; // Laser-etched fallback code, e.g. "KF-7890"
  color: string; // e.g. "dragon_crimson", "phoenix_gold", "emerald_forest"
  isActive: boolean;
  assignedAt: number | null;
  createdAt: number;
}

export class QuestBand {
  private props: QuestBandProps;

  constructor(props: QuestBandProps) {
    const normalizedUid = QuestBand.normalizeUid(props.uid);
    if (!QuestBand.isValidUid(normalizedUid)) {
      throw new Error(`Invalid NFC UID format: '${props.uid}'. Must be a 4-byte (8-character) or 7-byte (14-character) hexadecimal string.`);
    }

    if (!props.serialCode || props.serialCode.trim().length === 0) {
      throw new Error("Serial code is required for manual fallback identification");
    }

    this.props = {
      ...props,
      uid: normalizedUid,
      serialCode: props.serialCode.toUpperCase().trim()
    };
  }

  public static normalizeUid(rawUid: string): string {
    // Strip colons, spaces, and convert to uppercase
    return rawUid.replace(/[:\s-]/g, '').toUpperCase();
  }

  public static isValidUid(uid: string): boolean {
    // Real-world tags in use are 4-byte (MIFARE Ultralight/NTAG, 8 hex chars) or
    // 7-byte (NTAG213/215, 14 hex chars) UIDs.
    return /^[0-9A-F]{8}$/.test(uid) || /^[0-9A-F]{14}$/.test(uid);
  }

  public get uid(): string { return this.props.uid; }
  public get householdId(): string { return this.props.householdId; }
  public get childId(): string | null { return this.props.childId; }
  public get serialCode(): string { return this.props.serialCode; }
  public get color(): string { return this.props.color; }
  public get isActive(): boolean { return this.props.isActive; }
  public get assignedAt(): number | null { return this.props.assignedAt; }
  public get isAssigned(): boolean { return this.props.childId !== null && this.props.isActive; }

  /**
   * Assigns this physical band to a specific child profile.
   */
  public assignToChild(childId: string): void {
    if (!childId || childId.trim().length === 0) {
      throw new Error("Child ID must be provided for band assignment");
    }
    this.props.childId = childId;
    this.props.isActive = true;
    this.props.assignedAt = Date.now();
  }

  /**
   * Reassigns this band to a different child (the "Oops, wrong kid" flow).
   */
  public reassign(newChildId: string, color?: string): void {
    if (!newChildId || newChildId.trim().length === 0) {
      throw new Error("New child ID must be provided for reassignment");
    }
    this.props.childId = newChildId;
    if (color) {
      this.props.color = color;
    }
    this.props.isActive = true;
    this.props.assignedAt = Date.now();
  }

  /**
   * Unassigns the band, returning it to the unlinked pool.
   */
  public unassign(): void {
    this.props.childId = null;
    this.props.assignedAt = null;
  }

  public deactivate(): void {
    this.props.isActive = false;
  }

  public toJSON(): Readonly<QuestBandProps> {
    return Object.freeze({ ...this.props });
  }
}
