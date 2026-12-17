/**
 * Lightweight validators (no Zod dependency) for Evolution domain DTOs.
 */

import {
  CLASS_CATALOG,
  MAX_CLASS_LABEL,
  MAX_CONGRATS_LINE,
  type ClassAssignment,
  type EvolutionClassId,
  type EvolutionManifest,
  type EvolutionStatus,
  type EvolutionSyncWire,
} from './types.js';

const MIDJOURNEY_WEIGHT = /--(v|ar|stylize|iw|s)\b|::\d/i;

export function clampCongratsLine(raw: string): string {
  const cleaned = raw.replace(/[\u{1F300}-\u{1FAFF}]/gu, '').trim();
  if (cleaned.length <= MAX_CONGRATS_LINE) return cleaned || 'Quest complete!';
  return `${cleaned.slice(0, MAX_CONGRATS_LINE - 1)}…`;
}

export function clampClassLabel(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return 'Hero';
  return cleaned.slice(0, MAX_CLASS_LABEL);
}

export function assertNoVendorPromptSyntax(brief: string): void {
  if (MIDJOURNEY_WEIGHT.test(brief)) {
    throw new Error('image brief must not contain vendor weight syntax');
  }
}

function isClassId(v: unknown): v is EvolutionClassId {
  return typeof v === 'string' && (CLASS_CATALOG as string[]).includes(v);
}

function isStatus(v: unknown): v is EvolutionStatus {
  return (
    v === 'generating' ||
    v === 'partial_ready' ||
    v === 'ready' ||
    v === 'failed' ||
    v === 'rejected'
  );
}

export function parseClassAssignmentJson(
  raw: unknown,
  defaults: { promptPackId: string; assigner: 'LLM' | 'RULES'; llmMeta?: ClassAssignment['llmMeta'] }
): ClassAssignment {
  if (!raw || typeof raw !== 'object') {
    throw new Error('class assignment must be an object');
  }
  const o = raw as Record<string, unknown>;
  const classId = o.class_id ?? o.classId;
  if (!isClassId(classId)) throw new Error('invalid class_id');

  const imageBriefL1 = String(o.image_brief_l1 ?? o.imageBriefL1 ?? '');
  const imageBriefGeared = String(o.image_brief_geared ?? o.imageBriefGeared ?? '');
  assertNoVendorPromptSyntax(imageBriefL1);
  assertNoVendorPromptSyntax(imageBriefGeared);

  const congratsRaw = String(o.congrats_line ?? o.congratsLine ?? 'Quest complete!');
  if (congratsRaw.length > MAX_CONGRATS_LINE * 4) {
    // Absurd overflow → template (EV-U-05)
  }

  return {
    classId,
    classLabel: clampClassLabel(String(o.class_label ?? o.classLabel ?? classId)),
    gearMotif: String(o.gear_motif ?? o.gearMotif ?? '').slice(0, 80),
    environmentBefore: String(o.environment_before ?? o.environmentBefore ?? '').slice(0, 80),
    environmentAfter: String(o.environment_after ?? o.environmentAfter ?? '').slice(0, 80),
    congratsLine: clampCongratsLine(congratsRaw),
    imageBriefL1: imageBriefL1.slice(0, 600) || '2.5D kid hero, casual clothes',
    imageBriefGeared: imageBriefGeared.slice(0, 600) || '2.5D kid hero with class gear',
    promptPackId: defaults.promptPackId,
    assigner: defaults.assigner,
    llmMeta: defaults.llmMeta,
  };
}

export function validateEvolutionManifest(m: EvolutionManifest): EvolutionManifest {
  if (m.schemaVersion !== 1) throw new Error('unsupported schemaVersion');
  if (!isStatus(m.status)) throw new Error('invalid status');
  if (!isClassId(m.classId)) throw new Error('invalid classId');
  if (m.congratsLine.length > MAX_CONGRATS_LINE) {
    m = { ...m, congratsLine: clampCongratsLine(m.congratsLine) };
  }
  if (m.classLabel.length > MAX_CLASS_LABEL) {
    m = { ...m, classLabel: clampClassLabel(m.classLabel) };
  }
  if (!m.assets.l1.url.startsWith('http') || !m.assets.geared.url.startsWith('http')) {
    throw new Error('asset urls must be http(s)');
  }
  if (m.assets.l1.bytes <= 0 || m.assets.geared.bytes <= 0) {
    throw new Error('asset bytes must be positive');
  }
  if (m.assets.l1.sha256.length < 16 || m.assets.geared.sha256.length < 16) {
    throw new Error('sha256 too short');
  }
  return m;
}

export function toEvolutionSyncWire(
  m: EvolutionManifest,
  opts?: { includeAssets?: boolean; inCollection?: boolean }
): EvolutionSyncWire {
  const valid = validateEvolutionManifest(m);
  const wire: EvolutionSyncWire = {
    schema_version: valid.schemaVersion,
    status: valid.status,
    class_id: valid.classId,
    class_label: valid.classLabel,
    manifest_version: valid.manifestVersion,
    congrats_line: valid.congratsLine,
    plate: valid.plate,
    ...(opts?.inCollection !== undefined ? { in_collection: opts.inCollection } : {}),
  };
  const shouldIncludeAssets = opts?.includeAssets ?? true;
  if (valid.status === 'ready' && shouldIncludeAssets) {
    wire.assets = {
      l1: { ...valid.assets.l1 },
      geared: { ...valid.assets.geared },
      ...(valid.assets.congratsWav
        ? {
            congrats_wav: {
              url: valid.assets.congratsWav.url,
              sha256: valid.assets.congratsWav.sha256,
              bytes: valid.assets.congratsWav.bytes,
              sample_rate: valid.assets.congratsWav.sample_rate ?? 16000,
              channels: valid.assets.congratsWav.channels ?? 1,
            },
          }
        : {}),
    };
  }
  return wire;
}
