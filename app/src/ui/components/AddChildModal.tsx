import React, { useEffect, useMemo, useState } from 'react';
import { Camera, Loader2, X } from 'lucide-react';
import { AgeBracket } from '../../domain/entities/ChildProfile.js';
import {
  BUDDY_LOOKS,
  DEFAULT_BUDDY_LOOK,
  type BuddyLookId,
  type ChildGender,
  buddyLookPreviewUrl,
  heroStageArtUrl,
  stockBuddySlug,
} from '../../domain/heroes/HeroCatalog.js';
import { PhotoSourceModal } from './PhotoSourceModal.js';
import { useT } from '../../i18n/index.js';

export interface CreateChildRequest {
  nickname: string;
  ageBracket: AgeBracket;
  gender: ChildGender;
  look: BuddyLookId;
  avatarDataUrl?: string;
}

interface AddChildModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Saves the profile on this phone; hub sync happens later when a Quest Band is linked. */
  onCreateChild: (request: CreateChildRequest) => Promise<void>;
}

const AGE_OPTIONS: { value: AgeBracket; label: string }[] = [
  { value: 'EARLY_3_5', label: '3–5' },
  { value: 'PRIMARY_6_8', label: '6–8' },
  { value: 'PRETEEN_9_12', label: '9–12' },
];

const GENDER_OPTIONS: { value: ChildGender; labelKey: string }[] = [
  { value: 'boy', labelKey: 'kids.boy' },
  { value: 'girl', labelKey: 'kids.girl' },
];

/**
 * Create-child sheet — nickname, age, look, and boy/girl Nest buddy.
 * Quest adventure looks still come from AI Evolution (Approve → hub).
 */
export const AddChildModal: React.FC<AddChildModalProps> = ({
  isOpen,
  onClose,
  onCreateChild,
}) => {
  const t = useT();
  const [nickname, setNickname] = useState('');
  const [ageBracket, setAgeBracket] = useState<AgeBracket>('PRIMARY_6_8');
  const [gender, setGender] = useState<ChildGender>('boy');
  const [look, setLook] = useState<BuddyLookId>(DEFAULT_BUDDY_LOOK);
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | undefined>(undefined);
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [error, setError] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);

  const previewSlug = useMemo(
    () => stockBuddySlug(gender, ageBracket, look),
    [gender, ageBracket, look]
  );
  const previewSrc = heroStageArtUrl(previewSlug, 1);

  useEffect(() => {
    if (!isOpen) return;
    setNickname('');
    setAgeBracket('PRIMARY_6_8');
    setGender('boy');
    setLook(DEFAULT_BUDDY_LOOK);
    setAvatarDataUrl(undefined);
    setPhotoModalOpen(false);
    setError('');
    setIsSyncing(false);
  }, [isOpen]);

  if (!isOpen) return null;

  const canCreate = nickname.trim().length > 0 && !isSyncing;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nickname.trim();
    if (!trimmed) {
      setError(t('kids.errNickname'));
      return;
    }
    if (trimmed.length > 32) {
      setError(t('kids.errNicknameLength'));
      return;
    }

    setError('');
    setIsSyncing(true);
    try {
      await onCreateChild({
        nickname: trimmed,
        ageBracket,
        gender,
        look,
        avatarDataUrl,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : t('common.couldNotSave');
      setError(message);
      setIsSyncing(false);
    }
  };

  const handleClose = () => {
    if (isSyncing) return;
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4">
      <div
        className="w-full sm:max-w-sm bg-cream-card sm:rounded-3xl rounded-t-[1.75rem] shadow-2xl animate-in fade-in slide-in-from-bottom-4 sm:slide-in-from-bottom-0 max-h-[92dvh] overflow-y-auto"
        role="dialog"
        aria-labelledby="add-child-title"
      >
        <div className="relative px-5 pt-5 pb-4 bg-gradient-to-b from-sky-100/80 via-cream-card to-cream-card">
          <button
            type="button"
            onClick={handleClose}
            disabled={isSyncing}
            className="absolute top-3 right-3 p-2 rounded-full bg-white/70 text-cream-inkSoft hover:text-cream-ink disabled:opacity-40"
            aria-label={t('common.close')}
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex flex-col items-center text-center pt-1">
            <div className="relative w-28 h-28 mb-3 flex items-center justify-center">
              {avatarDataUrl ? (
                <div className="relative w-24 h-24 rounded-full overflow-hidden ring-4 ring-white shadow-md bg-cream-mint">
                  <img
                    src={avatarDataUrl}
                    alt={t('kids.childFaceAlt')}
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setAvatarDataUrl(undefined)}
                    className="absolute top-1 right-1 p-1 rounded-full bg-black/50 text-white hover:bg-black/70"
                    title={t('kids.removePhoto')}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <div className="w-28 h-28 flex items-end justify-center">
                  <img
                    src={previewSrc}
                    alt=""
                    className="max-h-28 w-auto object-contain drop-shadow-sm"
                    draggable={false}
                  />
                </div>
              )}
              <button
                type="button"
                onClick={() => setPhotoModalOpen(true)}
                className="forge-press absolute -bottom-1 -right-1 flex items-center gap-1 px-2.5 py-1.5 rounded-full forge-btn-solid text-xs font-bold ring-2 ring-white shadow-sm"
                title={t('kids.addPhotoTitle')}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{avatarDataUrl ? t('kids.changePhoto') : t('kids.addPhotoChip')}</span>
              </button>
            </div>
            <h2
              id="add-child-title"
              className="text-xl font-extrabold tracking-tight text-cream-ink"
            >
              {t('kids.addKidTitle')}
            </h2>
            <p className="mt-1.5 text-sm font-semibold text-cream-inkSoft max-w-[18rem] leading-snug">
              {t('kids.addKidBody')}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="px-5 pt-4 pb-6 space-y-5">
          <div>
            <input
              type="text"
              value={nickname}
              onChange={(e) => {
                setNickname(e.target.value);
                setError('');
              }}
              placeholder={t('kids.nickname')}
              autoFocus
              autoComplete="off"
              disabled={isSyncing}
              maxLength={32}
              className="w-full px-4 py-3.5 rounded-2xl bg-cream ring-1 ring-black/5 text-cream-ink text-base font-semibold placeholder:font-medium placeholder:text-cream-inkSoft/70 focus:ring-2 focus:ring-vibrant-mint/40 outline-none disabled:opacity-50"
            />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-cream-inkSoft px-0.5">
              {t('kids.buddy')}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {GENDER_OPTIONS.map((opt) => (
                <button
                  type="button"
                  key={opt.value}
                  disabled={isSyncing}
                  onClick={() => setGender(opt.value)}
                  className={`py-3 rounded-2xl text-sm font-extrabold ring-1 transition-all duration-200 ease-soft disabled:opacity-50 active:scale-[0.97] ${
                    gender === opt.value
                      ? 'forge-btn-solid ring-cream-border shadow-sm'
                      : 'bg-cream text-cream-inkSoft ring-black/5 hover:text-cream-ink'
                  }`}
                >
                  {t(opt.labelKey)}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-cream-inkSoft px-0.5">
              {t('kids.buddyLook')}
            </p>
            <p className="text-[11px] font-semibold text-cream-inkSoft/80 px-0.5 -mt-1 leading-snug">
              {t('kids.buddyLookHint')}
            </p>
            <div
              className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 snap-x snap-mandatory"
              role="listbox"
              aria-label={t('kids.buddyLook')}
            >
              {BUDDY_LOOKS.map((lookId) => {
                const selected = look === lookId;
                const thumb = buddyLookPreviewUrl(lookId, gender, ageBracket);
                return (
                  <button
                    type="button"
                    key={lookId}
                    role="option"
                    aria-selected={selected}
                    disabled={isSyncing}
                    onClick={() => setLook(lookId)}
                    className={`snap-start shrink-0 w-[4.5rem] h-[4.5rem] rounded-2xl overflow-hidden ring-2 transition-all duration-200 ease-soft disabled:opacity-50 active:scale-[0.96] bg-cream flex items-end justify-center ${
                      selected
                        ? 'ring-vibrant-mint shadow-sm'
                        : 'ring-black/5 hover:ring-black/15'
                    }`}
                  >
                    <img
                      src={thumb}
                      alt=""
                      className="max-h-[4.25rem] w-auto object-contain"
                      draggable={false}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-cream-inkSoft px-0.5">
              {t('kids.age')}
            </p>
            <div className="grid grid-cols-3 gap-2">
              {AGE_OPTIONS.map((opt) => (
                <button
                  type="button"
                  key={opt.value}
                  disabled={isSyncing}
                  onClick={() => setAgeBracket(opt.value)}
                  className={`py-3 rounded-2xl text-sm font-extrabold ring-1 transition-all duration-200 ease-soft disabled:opacity-50 active:scale-[0.97] ${
                    ageBracket === opt.value
                      ? 'bg-vibrant-mint text-white ring-vibrant-mint shadow-sm'
                      : 'bg-cream text-cream-inkSoft ring-black/5 hover:text-cream-ink'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <p className="text-sm font-semibold text-vibrant-coral text-center" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!canCreate}
            className="w-full py-3.5 rounded-2xl forge-btn-solid disabled:opacity-35 font-extrabold text-base transition-all duration-200 ease-soft inline-flex items-center justify-center gap-2 active:scale-[0.98]"
          >
            {isSyncing ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                {t('common.saving')}
              </>
            ) : (
              t('common.add')
            )}
          </button>
        </form>
      </div>

      <PhotoSourceModal
        isOpen={photoModalOpen}
        childName={nickname.trim() || t('kids.yourChild')}
        onClose={() => setPhotoModalOpen(false)}
        onPhotoSelected={(dataUrl) => setAvatarDataUrl(dataUrl)}
      />
    </div>
  );
};
