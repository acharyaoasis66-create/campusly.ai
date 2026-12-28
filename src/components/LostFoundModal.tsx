import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  ImagePlus,
  Loader2,
  MapPin,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useBackButtonClose } from '../lib/backNavigation';
import { formatRelativeTime } from '../lib/constants';
import { hapticTap } from '../lib/haptics';
import {
  contactLostFoundOwner,
  createLostFoundListing,
  deleteLostFoundListing,
  discardUnpostedLostFoundImage,
  getCategoryLabel,
  LOST_FOUND_CATEGORIES,
  SENSITIVE_LOST_FOUND_CATEGORIES,
  updateLostFoundListing,
  updateLostFoundStatus,
  uploadLostFoundImage,
} from '../services/lostFoundService';
import type {
  LostFoundCategory,
  LostFoundListing,
  LostFoundMediaItem,
  LostFoundType,
} from '../types/campusly';
import { Avatar } from './Avatar';

interface LostFoundFormModalProps {
  open: boolean;
  editingListing: LostFoundListing | null;
  onClose: () => void;
  onSaved: (listing: LostFoundListing, isEdit: boolean) => void;
}

interface DraftImageItem {
  key: string;
  existingMediaId?: string;
  imageUrl: string;
  storagePath: string;
  isNew: boolean;
}

export function LostFoundFormModal({
  open,
  editingListing,
  onClose,
  onSaved,
}: LostFoundFormModalProps) {
  const { profile } = useAuth();

  const [listingType, setListingType] = useState<LostFoundType>('lost');
  const [itemName, setItemName] = useState('');
  const [category, setCategory] = useState<LostFoundCategory>('electronics');
  const [collegeName, setCollegeName] = useState('');
  const [location, setLocation] = useState('');
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [additionalDetails, setAdditionalDetails] = useState('');
  const [images, setImages] = useState<DraftImageItem[]>([]);
  const [privacyConfirmed, setPrivacyConfirmed] = useState(false);

  const [uploadingCount, setUploadingCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const newlyUploadedRef = useRef<string[]>([]);
  const savedSuccessfullyRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    savedSuccessfullyRef.current = false;
    newlyUploadedRef.current = [];
    setErrorMsg(null);
    setSubmitting(false);
    setUploadingCount(0);

    if (editingListing) {
      setListingType(editingListing.listingType);
      setItemName(editingListing.itemName);
      setCategory(editingListing.category);
      setCollegeName(editingListing.collegeName);
      setLocation(editingListing.location);
      setEventDate(editingListing.eventDate || new Date().toISOString().slice(0, 10));
      setDescription(editingListing.description);
      setAdditionalDetails(editingListing.additionalDetails);
      setImages(
        editingListing.media.map((m) => ({
          key: m.id,
          existingMediaId: m.id,
          imageUrl: m.imageUrl,
          storagePath: m.storagePath,
          isNew: false,
        })),
      );
      setPrivacyConfirmed(true);
    } else {
      setListingType('lost');
      setItemName('');
      setCategory('electronics');
      setCollegeName(profile?.college || '');
      setLocation('');
      setEventDate(new Date().toISOString().slice(0, 10));
      setDescription('');
      setAdditionalDetails('');
      setImages([]);
      setPrivacyConfirmed(false);
    }
  }, [editingListing, open, profile?.college]);

  const handleCloseWithCleanup = () => {
    if (submitting || uploadingCount > 0) return;
    if (!savedSuccessfullyRef.current && newlyUploadedRef.current.length > 0) {
      const toDiscard = [...newlyUploadedRef.current];
      newlyUploadedRef.current = [];
      for (const url of toDiscard) {
        void discardUnpostedLostFoundImage(url);
      }
    }
    onClose();
  };

  useBackButtonClose(open, handleCloseWithCleanup);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting && uploadingCount === 0) {
        handleCloseWithCleanup();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!open || !profile) return null;

  const requiresPrivacyConfirm =
    listingType === 'found' || SENSITIVE_LOST_FOUND_CATEGORIES.has(category);

  const willCarryVerifiedBadge =
    Boolean(profile.collegeVerified) &&
    profile.college.trim().toLowerCase() === collegeName.trim().toLowerCase() &&
    collegeName.trim().length >= 2;

  const handlePickFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remainingSlots = Math.max(0, 5 - images.length);
    const batch = files.slice(0, remainingSlots);
    if (batch.length === 0) {
      setErrorMsg('You can attach up to 5 photos per listing.');
      return;
    }

    setErrorMsg(null);
    setUploadingCount((c) => c + batch.length);

    for (const file of batch) {
      try {
        const uploaded = await uploadLostFoundImage(profile.uid, file);
        newlyUploadedRef.current.push(uploaded.imageUrl);
        setImages((prev) => {
          if (prev.length >= 5) {
            void discardUnpostedLostFoundImage(uploaded.imageUrl);
            return prev;
          }
          return [
            ...prev,
            {
              key: `new_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              imageUrl: uploaded.imageUrl,
              storagePath: uploaded.storagePath,
              isNew: true,
            },
          ];
        });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to upload photo.');
      } finally {
        setUploadingCount((c) => Math.max(0, c - 1));
      }
    }
  };

  const handleRemoveImage = (img: DraftImageItem) => {
    setImages((prev) => prev.filter((item) => item.key !== img.key));
    if (img.isNew) {
      newlyUploadedRef.current = newlyUploadedRef.current.filter((u) => u !== img.imageUrl);
      void discardUnpostedLostFoundImage(img.imageUrl);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);

    if (itemName.trim().length < 2) {
      setErrorMsg('Please enter an item name (at least 2 characters).');
      return;
    }
    if (collegeName.trim().length < 2) {
      setErrorMsg('Please specify the campus or college name.');
      return;
    }
    if (description.trim().length < 5) {
      setErrorMsg('Please add a helpful description (at least 5 characters).');
      return;
    }
    if (requiresPrivacyConfirm && !privacyConfirmed) {
      setErrorMsg('Please confirm that sensitive personal details are hidden in photos and text.');
      return;
    }
    if (uploadingCount > 0) {
      setErrorMsg('Please wait for image uploads to finish.');
      return;
    }

    setSubmitting(true);
    try {
      let saved: LostFoundListing;
      if (editingListing) {
        const keptMediaIds = images
          .filter((i) => !i.isNew && i.existingMediaId)
          .map((i) => i.existingMediaId!);
        const keptSet = new Set(keptMediaIds);
        const removedMediaUrls = editingListing.media
          .filter((m) => !keptSet.has(m.id))
          .map((m) => m.imageUrl);
        const newlyUploadedImages = images
          .filter((i) => i.isNew)
          .map((i) => ({ imageUrl: i.imageUrl, storagePath: i.storagePath }));

        saved = await updateLostFoundListing({
          owner: profile,
          listingId: editingListing.id,
          listingType,
          itemName,
          category,
          collegeName,
          location,
          eventDate,
          description,
          additionalDetails,
          keptMediaIds,
          removedMediaUrls,
          newlyUploadedImages,
        });
      } else {
        saved = await createLostFoundListing({
          owner: profile,
          listingType,
          itemName,
          category,
          collegeName,
          location,
          eventDate,
          description,
          additionalDetails,
          uploadedImages: images.map((i) => ({
            imageUrl: i.imageUrl,
            storagePath: i.storagePath,
          })),
        });
      }

      savedSuccessfullyRef.current = true;
      newlyUploadedRef.current = [];
      hapticTap('medium');
      onSaved(saved, Boolean(editingListing));
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save listing.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={handleCloseWithCleanup}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl bg-white dark:bg-[#101522] rounded-t-[28px] sm:rounded-[28px] border border-slate-900/10 dark:border-white/10 shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden animate-sheet-up"
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-3 shrink-0" />

        {/* Sticky Modal Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-900/[0.07] dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <h2 className="font-display text-base sm:text-lg font-bold text-[#0F172A] dark:text-white truncate">
            {editingListing ? 'Edit Lost & Found Listing' : 'Report Lost or Found Item'}
          </h2>
          <button
            type="button"
            disabled={submitting || uploadingCount > 0}
            onClick={handleCloseWithCleanup}
            aria-label="Close dialog"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body + Pinned Thumb-Zone Action Bar */}
        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto overscroll-contain-sheet px-4 sm:px-5 py-4 space-y-4">
          {/* Lost vs Found Toggle */}
          <div className="grid grid-cols-2 gap-2.5">
            {(
              [
                {
                  id: 'lost',
                  title: 'I Lost Something',
                  desc: 'Looking for an item I misplaced',
                  activeClass:
                    'border-[#FF5C35] bg-[#FFF3EE] dark:bg-[#2A1713] text-[#D93F1E] dark:text-[#FF8464]',
                },
                {
                  id: 'found',
                  title: 'I Found Something',
                  desc: 'Helping return an item to owner',
                  activeClass:
                    'border-emerald-500 bg-[#ECFDF5] dark:bg-[#102721] text-emerald-700 dark:text-emerald-300',
                },
              ] as const
            ).map((opt) => {
              const active = listingType === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setListingType(opt.id)}
                  className={`min-h-[58px] px-3.5 py-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                    active
                      ? opt.activeClass
                      : 'border-slate-900/10 dark:border-white/10 bg-[#F6F8FC] dark:bg-[#161D2F] text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <p className="text-xs font-extrabold">{opt.title}</p>
                  <p className="text-[11px] opacity-80 mt-0.5 leading-snug">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          {/* Item Name & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Item Name *
              </span>
              <input
                type="text"
                required
                value={itemName}
                onChange={(e) => setItemName(e.target.value.slice(0, 120))}
                placeholder="e.g. Black Hydro Flask / Sony Earbuds"
                className="w-full min-h-[44px] rounded-xl border border-slate-900/12 dark:border-white/12 bg-[#F6F8FC] dark:bg-[#161D2F] px-3.5 text-[16px] sm:text-sm text-[#0F172A] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Category *
              </span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as LostFoundCategory)}
                className="w-full min-h-[44px] rounded-xl border border-slate-900/12 dark:border-white/12 bg-[#F6F8FC] dark:bg-[#161D2F] px-3 text-[16px] sm:text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
              >
                {LOST_FOUND_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* College / Campus Name with honest Verification Status note */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="lf-college-input"
                className="text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Campus / College *
              </label>
              <span
                className={`text-[11px] font-semibold inline-flex items-center gap-1 ${
                  willCarryVerifiedBadge
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-400'
                }`}
              >
                {willCarryVerifiedBadge ? (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Verified college</span>
                  </>
                ) : (
                  <span>Self-reported campus</span>
                )}
              </span>
            </div>
            <input
              id="lf-college-input"
              type="text"
              required
              value={collegeName}
              onChange={(e) => setCollegeName(e.target.value.slice(0, 120))}
              placeholder="e.g. IIT Delhi / Stanford University"
              className="w-full min-h-[44px] rounded-xl border border-slate-900/12 dark:border-white/12 bg-[#F6F8FC] dark:bg-[#161D2F] px-3.5 text-[16px] sm:text-sm text-[#0F172A] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
            />
          </div>

          {/* Location & Event Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Exact Area / Spot
              </span>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value.slice(0, 160))}
                placeholder="e.g. Central Library 3rd Floor"
                className="w-full min-h-[44px] rounded-xl border border-slate-900/12 dark:border-white/12 bg-[#F6F8FC] dark:bg-[#161D2F] px-3.5 text-[16px] sm:text-sm text-[#0F172A] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Date {listingType === 'found' ? 'Found' : 'Lost'}
              </span>
              <input
                type="date"
                value={eventDate}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-900/12 dark:border-white/12 bg-[#F6F8FC] dark:bg-[#161D2F] px-3.5 text-[16px] sm:text-sm text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
              />
            </label>
          </div>

          {/* Description */}
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Description *
            </span>
            <textarea
              required
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value.slice(0, 2000))}
              placeholder={
                listingType === 'found'
                  ? 'Describe general appearance & safe pickup instructions (do NOT post sensitive ID or card numbers)...'
                  : 'Describe color, stickers, brand, or distinguishing marks so a finder can recognize it...'
              }
              className="w-full rounded-xl border border-slate-900/12 dark:border-white/12 bg-[#F6F8FC] dark:bg-[#161D2F] px-3.5 py-2.5 text-[16px] sm:text-sm text-[#0F172A] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
            />
          </label>

          {/* Additional Details */}
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Verification Clue / Additional Notes (optional)
            </span>
            <input
              type="text"
              value={additionalDetails}
              onChange={(e) => setAdditionalDetails(e.target.value.slice(0, 600))}
              placeholder="e.g. Turned in to Security Desk or ask owner for lockscreen wallpaper"
              className="w-full min-h-[44px] rounded-xl border border-slate-900/12 dark:border-white/12 bg-[#F6F8FC] dark:bg-[#161D2F] px-3.5 text-[16px] sm:text-sm text-[#0F172A] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
            />
          </label>

          {/* Multi-Image Upload with Preview & Progress */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Photos ({images.length}/5)
              </span>
              {uploadingCount > 0 && (
                <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Uploading {uploadingCount}...</span>
                </span>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handlePickFiles}
              className="hidden"
            />

            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
              {images.map((img) => (
                <div
                  key={img.key}
                  className="relative aspect-square rounded-xl overflow-hidden border border-slate-900/10 dark:border-white/10 bg-slate-100 dark:bg-slate-800"
                >
                  <img
                    src={img.imageUrl}
                    alt="Item attachment"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveImage(img)}
                    aria-label="Remove photo"
                    className="absolute top-1 right-1 min-w-[36px] min-h-[36px] rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-rose-600 transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}

              {images.length < 5 && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="aspect-square rounded-xl border-2 border-dashed border-slate-300 dark:border-white/15 hover:border-indigo-500/60 flex flex-col items-center justify-center gap-1 text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-5 h-5" />
                  <span className="text-[11px] font-semibold">Add Photo</span>
                </button>
              )}
            </div>
          </div>

          {/* Sensitive Item & Found Privacy Warning */}
          {requiresPrivacyConfirm && (
            <div className="rounded-2xl p-3.5 bg-amber-50 dark:bg-amber-500/12 border border-amber-500/35 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <p className="font-bold text-amber-900 dark:text-amber-200">
                    Privacy &amp; Safety Reminder
                  </p>
                  <p className="text-amber-800 dark:text-amber-300 leading-relaxed">
                    Never upload unredacted student ID numbers, bank cards, phone numbers, or home addresses. Cover or crop sensitive details before publishing, and verify ownership safely in Direct Messages.
                  </p>
                </div>
              </div>

              <label className="min-h-[48px] p-2.5 rounded-xl bg-white/60 dark:bg-black/20 flex items-start gap-3 text-xs font-semibold text-amber-950 dark:text-amber-100 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={privacyConfirmed}
                  onChange={(e) => setPrivacyConfirmed(e.target.checked)}
                  className="mt-0.5 w-5 h-5 shrink-0 rounded border-amber-400 text-indigo-600 focus:ring-indigo-500"
                />
                <span>
                  I confirm no private ID numbers, financial details, or phone numbers are exposed in photos or text.
                </span>
              </label>
            </div>
          )}

          {errorMsg && (
            <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-500/10 px-3.5 py-2.5 rounded-xl">
              {errorMsg}
            </p>
          )}
          </div>

          {/* Sticky Bottom Sheet Action Bar */}
          <div className="shrink-0 px-4 sm:px-5 pt-3 pb-sheet-safe sm:pb-4 border-t border-slate-900/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#101522] flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={submitting || uploadingCount > 0}
              onClick={handleCloseWithCleanup}
              className="min-h-[44px] px-4 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || uploadingCount > 0}
              className="flex-1 sm:flex-initial min-h-[46px] px-5 rounded-xl campus-btn-primary text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {submitting
                  ? 'Saving...'
                  : editingListing
                    ? 'Save Changes'
                    : 'Publish Listing'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface LostFoundDetailModalProps {
  listing: LostFoundListing | null;
  onClose: () => void;
  onOpenProfile: (uid: string) => void;
  onOpenChat: (conversationId: string) => void;
  onEdit: (listing: LostFoundListing) => void;
  onUpdated: (listing: LostFoundListing) => void;
  onDeleted: (listingId: string) => void;
}

export function LostFoundDetailModal({
  listing,
  onClose,
  onOpenProfile,
  onOpenChat,
  onEdit,
  onUpdated,
  onDeleted,
}: LostFoundDetailModalProps) {
  const { profile } = useAuth();
  const [photoIdx, setPhotoIdx] = useState(0);
  const [busyAction, setBusyAction] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionErr, setActionErr] = useState<string | null>(null);

  useEffect(() => {
    setPhotoIdx(0);
    setConfirmDelete(false);
    setActionErr(null);
    setBusyAction(false);
  }, [listing?.id]);

  useBackButtonClose(Boolean(listing), () => {
    if (!busyAction) onClose();
  });

  useEffect(() => {
    if (!listing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyAction) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [listing, busyAction, onClose]);

  if (!listing || !profile) return null;

  const isOwner = listing.userId === profile.uid;
  const mediaList: LostFoundMediaItem[] = listing.media || [];
  const activeMedia = mediaList[photoIdx] ?? null;

  const handleContact = async () => {
    setBusyAction(true);
    setActionErr(null);
    try {
      const { conversationId } = await contactLostFoundOwner({ actor: profile, listing });
      hapticTap('medium');
      onClose();
      onOpenChat(conversationId);
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Unable to start chat.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleStatusChange = async (nextStatus: 'active' | 'resolved' | 'closed') => {
    setBusyAction(true);
    setActionErr(null);
    try {
      const updated = await updateLostFoundStatus(listing.id, profile.uid, nextStatus);
      hapticTap('light');
      onUpdated(updated);
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Unable to update status.');
    } finally {
      setBusyAction(false);
    }
  };

  const handlePermanentDelete = async () => {
    setBusyAction(true);
    setActionErr(null);
    try {
      await deleteLostFoundListing(listing.id);
      hapticTap('medium');
      onDeleted(listing.id);
      onClose();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Unable to delete listing.');
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div
      onClick={() => {
        if (!busyAction) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl bg-white dark:bg-[#101522] rounded-t-[28px] sm:rounded-[28px] border border-slate-900/10 dark:border-white/10 shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden animate-sheet-up"
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-3 shrink-0" />

        {/* Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-900/[0.07] dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`text-xs font-extrabold uppercase tracking-wider shrink-0 ${
                listing.listingType === 'found'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-[#E04322] dark:text-[#FF7D5D]'
              }`}
            >
              {listing.listingType === 'found' ? 'FOUND ITEM' : 'LOST ITEM'}
            </span>
            <span className="text-slate-300 dark:text-slate-600">·</span>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">
              {getCategoryLabel(listing.category)}
            </span>
          </div>

          <button
            type="button"
            disabled={busyAction}
            onClick={() => {
              if (!busyAction) onClose();
            }}
            aria-label="Close details"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain-sheet px-4 sm:px-5 py-4 space-y-4">
          {/* Image Gallery Carousel */}
          {activeMedia && (
            <div className="space-y-2">
              <div className="relative rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-900 aspect-[4/3] sm:aspect-[16/10] flex items-center justify-center">
                <img
                  src={activeMedia.imageUrl}
                  alt={listing.itemName}
                  className="w-full h-full object-contain"
                />
                {mediaList.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setPhotoIdx((i) => (i - 1 + mediaList.length) % mediaList.length)
                      }
                      aria-label="Previous photo"
                      className="absolute left-2 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/55 text-white flex items-center justify-center cursor-pointer"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPhotoIdx((i) => (i + 1) % mediaList.length)}
                      aria-label="Next photo"
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/55 text-white flex items-center justify-center cursor-pointer"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                    <span className="absolute bottom-2.5 right-2.5 px-2.5 py-0.5 rounded-full bg-black/65 text-white text-[11px] font-bold tabular-nums">
                      {photoIdx + 1} / {mediaList.length}
                    </span>
                  </>
                )}
              </div>

              {mediaList.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                  {mediaList.map((m, idx) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPhotoIdx(idx)}
                      className={`w-14 h-14 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer ${
                        idx === photoIdx
                          ? 'border-indigo-600'
                          : 'border-transparent opacity-65 hover:opacity-100'
                      }`}
                    >
                      <img src={m.imageUrl} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Title + Status */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A] dark:text-white">
                {listing.itemName}
              </h3>
              {listing.status !== 'active' && (
                <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" />
                  {listing.status === 'resolved'
                    ? listing.listingType === 'found'
                      ? 'Returned'
                      : 'Found'
                    : 'Closed'}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                {listing.collegeVerified ? (
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : null}
                <span>{listing.collegeName}</span>
                <span className="text-[11px] font-normal text-slate-400">
                  ({listing.collegeVerified ? 'Verified' : 'Self-reported'})
                </span>
              </span>

              {listing.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-indigo-500" />
                  <span>{listing.location}</span>
                </span>
              )}

              {listing.eventDate && (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  <span>
                    {listing.listingType === 'found' ? 'Found' : 'Lost'} {listing.eventDate}
                  </span>
                </span>
              )}
            </div>
          </div>

          {/* Description */}
          <div className="rounded-2xl bg-[#F6F8FC] dark:bg-[#161D2F] p-4 space-y-2.5 text-sm text-[#0F172A] dark:text-slate-100 leading-relaxed">
            <p className="whitespace-pre-wrap break-words">{listing.description}</p>
            {listing.additionalDetails && (
              <div className="pt-2.5 border-t border-slate-900/[0.06] dark:border-white/[0.07] text-xs text-slate-600 dark:text-slate-300">
                <strong className="text-[#0F172A] dark:text-white">Additional note:</strong>{' '}
                {listing.additionalDetails}
              </div>
            )}
          </div>

          {/* Poster Info */}
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenProfile(listing.userId);
            }}
            className="w-full p-3 rounded-2xl border border-slate-900/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-3 hover:border-indigo-500/40 text-left cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Avatar src={listing.ownerAvatarUrl} name={listing.ownerDisplayName} size="sm" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#0F172A] dark:text-white truncate">
                  {listing.ownerDisplayName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  @{listing.ownerUsername} · Posted {formatRelativeTime(listing.createdAt)}
                </p>
              </div>
            </div>
            <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 shrink-0">
              View Profile
            </span>
          </button>

          {actionErr && (
            <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-500/10 px-3.5 py-2.5 rounded-xl">
              {actionErr}
            </p>
          )}
        </div>

        {/* Sticky Bottom Sheet Action Bar */}
        <div className="shrink-0 px-4 sm:px-5 pt-3 pb-sheet-safe sm:pb-4 border-t border-slate-900/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#101522]">
          {!isOwner ? (
            <button
              type="button"
              disabled={busyAction || listing.status !== 'active'}
              onClick={handleContact}
              className="w-full min-h-[48px] px-5 rounded-2xl campus-btn-primary text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {busyAction ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <MessageSquare className="w-4 h-4" />
              )}
              <span>
                {listing.listingType === 'found' ? 'Contact Finder in Chat' : 'Contact Owner in Chat'}
              </span>
            </button>
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {listing.status === 'active' ? (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleStatusChange('resolved')}
                    className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {listing.listingType === 'found' ? 'Mark Returned' : 'Mark Found'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleStatusChange('active')}
                    className="min-h-[44px] px-4 rounded-xl campus-btn-primary text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Reopen Listing</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => {
                    onClose();
                    onEdit(listing);
                  }}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-900/12 dark:border-white/12 text-xs font-bold text-[#0F172A] dark:text-white inline-flex items-center justify-center gap-1.5 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" />
                  <span>Edit Listing</span>
                </button>
              </div>

              {!confirmDelete ? (
                <div className="flex items-center justify-between gap-2">
                  {listing.status === 'active' && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleStatusChange('closed')}
                      className="min-h-[44px] px-3 rounded-xl text-xs font-semibold text-slate-500 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                    >
                      Close Listing
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => setConfirmDelete(true)}
                    className="ml-auto min-h-[44px] px-3 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Permanently</span>
                  </button>
                </div>
              ) : (
                <div className="rounded-2xl p-3.5 bg-rose-500/10 border border-rose-500/30 space-y-2.5">
                  <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                    Permanently delete this listing and all attached photos from database &amp; storage?
                  </p>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="min-h-[44px] px-3 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={handlePermanentDelete}
                      className="min-h-[44px] px-4 rounded-xl bg-rose-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {busyAction && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Confirm Delete</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
