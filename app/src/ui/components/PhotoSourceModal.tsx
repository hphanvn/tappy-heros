import React, { useRef } from 'react';
import { Camera, Image as ImageIcon, X } from 'lucide-react';
import { fileToAvatarDataUrl } from '../../lib/avatarImage.js';
import { useT } from '../../i18n/index.js';

interface PhotoSourceModalProps {
  isOpen: boolean;
  childName: string;
  onClose: () => void;
  onPhotoSelected: (dataUrl: string) => void;
  onRemovePhoto?: () => void;
}

export const PhotoSourceModal: React.FC<PhotoSourceModalProps> = ({
  isOpen,
  childName,
  onClose,
  onPhotoSelected,
  onRemovePhoto,
}) => {
  const t = useT();
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await fileToAvatarDataUrl(file);
      onPhotoSelected(dataUrl);
      onClose();
    } catch (err) {
      console.warn('[Avatar upload failed]', err);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-in fade-in">
      <div className="w-full max-w-sm rounded-[1.75rem] bg-cream-card ring-1 ring-black/5 shadow-2xl p-5 space-y-4 animate-in slide-in-from-bottom-4 sm:slide-in-from-bottom-0">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-lg font-extrabold text-cream-ink">
              {t('photo.title', { name: childName })}
            </h3>
            <p className="text-xs text-cream-inkSoft mt-0.5">
              {t('photo.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-cream-inkSoft hover:bg-cream"
            aria-label={t('common.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Hidden native inputs */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="user"
          className="hidden"
          onChange={handleFileChange}
        />
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFileChange}
        />

        <div className="grid grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            className="forge-press flex flex-col items-center justify-center gap-2 p-4 rounded-2xl bg-cream ring-1 ring-black/5 hover:bg-cream-lavender/50 text-cream-ink transition-colors"
          >
            <span className="w-11 h-11 rounded-2xl bg-cream-mint text-vibrant-mint flex items-center justify-center">
              <Camera className="w-5 h-5" />
            </span>
            <span className="text-sm font-extrabold">{t('photo.camera')}</span>
            <span className="text-[11px] text-cream-inkSoft font-medium">{t('photo.cameraSub')}</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="forge-press flex flex-col items-center justify-center gap-2 p-4 rounded-2xl bg-cream ring-1 ring-black/5 hover:bg-cream-lavender/50 text-cream-ink transition-colors"
          >
            <span className="w-11 h-11 rounded-2xl bg-cream-sky text-vibrant-sky flex items-center justify-center">
              <ImageIcon className="w-5 h-5" />
            </span>
            <span className="text-sm font-extrabold">{t('photo.upload')}</span>
            <span className="text-[11px] text-cream-inkSoft font-medium">{t('photo.uploadSub')}</span>
          </button>
        </div>

        {onRemovePhoto && (
          <button
            type="button"
            onClick={() => {
              onRemovePhoto();
              onClose();
            }}
            className="w-full py-2.5 rounded-xl text-xs font-bold text-vibrant-coral hover:bg-cream-peach/60 transition-colors"
          >
            {t('photo.remove')}
          </button>
        )}
      </div>
    </div>
  );
};
