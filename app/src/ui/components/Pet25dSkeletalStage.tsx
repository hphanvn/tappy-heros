import React, { useEffect, useState } from 'react';
import type { PetAnimationType } from '../../domain/pets/PetTypes.js';
import {
  evaluatePetSkeletalPose,
  type BoneTransform,
  type PetLayeredRigManifest,
  type PetSkeletalPose,
} from '../../domain/pets/petSkeletalRig.js';

export interface Pet25dSkeletalStageProps {
  portraitSrc: string;
  altText: string;
  speciesEmoji: string;
  animation: PetAnimationType;
  animClassName: string;
  /** Real-time lip-sync mouth openness (0..1) driven by PetVoiceEngine */
  mouthOpenness?: number;
  layeredRig?: PetLayeredRigManifest;
  onTapPet?: () => void;
}

function boneToCss(b: BoneTransform): string {
  return `translate3d(${b.tx.toFixed(1)}px, ${b.ty.toFixed(1)}px, 0px) rotate(${b.rotDeg.toFixed(1)}deg) scale(${b.sx.toFixed(3)}, ${b.sy.toFixed(3)})`;
}

/**
 * Clean single-mesh 2.5D skeletal stage (no overlapping clip-path ghost seams).
 */
export const Pet25dSkeletalStage: React.FC<Pet25dSkeletalStageProps> = ({
  portraitSrc,
  altText,
  speciesEmoji,
  animation,
  animClassName,
  mouthOpenness = 0,
  layeredRig,
  onTapPet,
}) => {
  const [pose, setPose] = useState<PetSkeletalPose>(() =>
    evaluatePetSkeletalPose(animation, 0, mouthOpenness)
  );
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [portraitSrc]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      return;
    }
    let rafId = 0;
    const startMs = performance.now();

    const tick = (nowMs: number) => {
      const elapsedSec = (nowMs - startMs) / 1000;
      setPose(evaluatePetSkeletalPose(animation, elapsedSec, mouthOpenness));
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [animation, mouthOpenness]);

  return (
    <div
      data-testid="pet-animated-avatar"
      data-animation={animation}
      data-mouth-open={mouthOpenness > 0.05 ? 'true' : 'false'}
      data-rig-mode={layeredRig ? 'segmented-layers' : 'single-mesh-25d'}
      onClick={onTapPet}
      className={`relative w-44 h-44 sm:w-48 sm:h-48 mx-auto cursor-pointer select-none flex items-center justify-center ${animClassName}`}
      style={{
        transform: boneToCss(pose.root),
      }}
      title="Tap pet to interact!"
    >
      <img
        src={portraitSrc}
        alt={altText}
        data-testid="pet-25d-portrait-img"
        className={`w-full h-full object-contain filter drop-shadow-[0_16px_26px_rgba(0,0,0,0.45)] rounded-3xl ${
          imgError ? 'hidden' : ''
        }`}
        style={{
          transformOrigin: '50% 82%',
          transform: boneToCss(pose.torso),
        }}
        onError={() => setImgError(true)}
      />

      <div
        aria-hidden="true"
        data-testid="pet-skeletal-bone-layers"
        className="sr-only pointer-events-none"
      />

      {mouthOpenness > 0.08 && (
        <div
          data-testid="pet-vocal-lipsync-aura"
          className="absolute left-1/2 top-[42%] -translate-x-1/2 -translate-y-1/2 pointer-events-none flex items-center justify-center"
          style={{
            opacity: Math.min(1, mouthOpenness * 1.1),
            transform: `translate(-50%, -50%) scale(${0.85 + mouthOpenness * 0.45})`,
          }}
        >
          <div className="w-16 h-10 rounded-full border-2 border-amber-300/75 shadow-[0_0_14px_rgba(251,191,36,0.75)]" />
        </div>
      )}

      <span
        data-testid="pet-emoji-fallback"
        className={`${imgError ? 'block' : 'hidden'} text-8xl leading-none select-none filter drop-shadow-lg`}
      >
        {speciesEmoji}
      </span>
      <span className="sr-only">2.5D</span>
    </div>
  );
};
