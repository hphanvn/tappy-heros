/**
 * Mobile swipe-left to reveal / commit delete. Disabled while `disabled`.
 */

import React, { useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useT } from '../../i18n/index.js';

const REVEAL_PX = 76;
const COMMIT_PX = 120;

export interface SwipeToDeleteProps {
  onDelete: () => void;
  disabled?: boolean;
  children: React.ReactNode;
  className?: string;
  label?: string;
}

export const SwipeToDelete: React.FC<SwipeToDeleteProps> = ({
  onDelete,
  disabled = false,
  children,
  className = '',
  label: labelProp,
}) => {
  const tr = useT();
  const label = labelProp ?? tr('common.delete');
  const startX = useRef(0);
  const startY = useRef(0);
  const tracking = useRef(false);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);

  const reset = () => {
    setOffset(0);
    setDragging(false);
    tracking.current = false;
  };

  const onTouchStart = (e: React.TouchEvent) => {
    if (disabled) return;
    const t = e.touches[0];
    startX.current = t.clientX;
    startY.current = t.clientY;
    tracking.current = true;
    setDragging(true);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (!tracking.current || disabled) return;
    const t = e.touches[0];
    const dx = t.clientX - startX.current;
    const dy = t.clientY - startY.current;
    // Vertical scroll wins if dominant.
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) {
      tracking.current = false;
      setOffset(0);
      setDragging(false);
      return;
    }
    if (dx < 0) {
      setOffset(Math.max(dx, -COMMIT_PX - 20));
    } else {
      setOffset(0);
    }
  };

  const onTouchEnd = () => {
    if (!tracking.current || disabled) {
      reset();
      return;
    }
    if (offset <= -COMMIT_PX) {
      reset();
      onDelete();
      return;
    }
    if (offset <= -REVEAL_PX / 2) {
      setOffset(-REVEAL_PX);
      setDragging(false);
      tracking.current = false;
      return;
    }
    reset();
  };

  return (
    <div className={`relative overflow-hidden rounded-2xl ${className}`}>
      <div
        className="absolute inset-y-0 right-0 flex w-[76px] items-stretch justify-end"
        aria-hidden={offset === 0}
      >
        <button
          type="button"
          tabIndex={offset < -20 ? 0 : -1}
          onClick={() => {
            reset();
            onDelete();
          }}
          className="flex w-full flex-col items-center justify-center gap-1 bg-vibrant-coral text-white text-xs font-extrabold"
          aria-label={label}
        >
          <Trash2 className="w-4 h-4" />
          {label}
        </button>
      </div>

      {/* bg-inherit so callers can tint the whole row (e.g. selected quest highlight). */}
      <div
        className={`relative bg-inherit rounded-[inherit] ${dragging ? '' : 'transition-transform duration-200 ease-soft'}`}
        style={{ transform: `translateX(${offset}px)` }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={reset}
      >
        {children}
      </div>
    </div>
  );
};
