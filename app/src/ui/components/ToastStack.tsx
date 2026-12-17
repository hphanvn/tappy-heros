import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useT } from '../../i18n/index.js';

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface AppToast {
  id: number;
  message: string;
  tone: ToastTone;
  action?: ToastAction;
  durationMs?: number;
}

interface ToastStackProps {
  toasts: AppToast[];
  onDismiss: (id: number) => void;
}

export const ToastStack: React.FC<ToastStackProps> = ({ toasts, onDismiss }) => {
  const t = useT();
  useEffect(() => {
    if (toasts.length === 0) return;
    const timers = toasts.map((toast) =>
      window.setTimeout(
        () => onDismiss(toast.id),
        toast.durationMs ?? (toast.action ? 6500 : 4200)
      )
    );
    return () => timers.forEach(clearTimeout);
  }, [toasts, onDismiss]);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-24 left-0 right-0 z-[60] pointer-events-none flex flex-col items-center gap-2 px-4 max-w-md md:max-w-lg mx-auto">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={`pointer-events-auto animate-toast-in w-full flex items-center gap-3 rounded-2xl px-4 py-3 forge-surface backdrop-blur-md ${
            toast.tone === 'error'
              ? 'bg-cream-peach text-vibrant-coral'
              : toast.tone === 'success'
                ? 'bg-cream-mint text-vibrant-mint'
                : 'bg-cream-card/95 text-cream-ink'
          }`}
        >
          <p className="flex-1 text-sm font-semibold leading-snug">{toast.message}</p>
          {toast.action ? (
            <button
              type="button"
              onClick={() => {
                toast.action?.onClick();
                onDismiss(toast.id);
              }}
              className="forge-press shrink-0 px-3 py-1.5 rounded-xl bg-cream-ink text-white text-xs font-extrabold"
            >
              {toast.action.label}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            className="shrink-0 p-1 rounded-lg opacity-70 hover:opacity-100 transition-opacity duration-200 ease-soft"
            aria-label={t('common.dismiss')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
};
