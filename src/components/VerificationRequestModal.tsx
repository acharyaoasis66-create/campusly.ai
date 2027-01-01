import React, { useState } from 'react';
import { BadgeCheck, CheckCircle2, Clock, X, XCircle } from 'lucide-react';
import { useBackButtonClose } from '../lib/backNavigation';
import { formatRelativeTime } from '../lib/constants';
import { submitVerificationRequest } from '../services/campuslyService';
import type { VerificationRequestRecord } from '../types/campusly';

interface VerificationRequestModalProps {
  open: boolean;
  existingRequest: VerificationRequestRecord | null;
  onClose: () => void;
  onSubmitted: (req: VerificationRequestRecord) => void;
  userId: string;
}

export function VerificationRequestModal({
  open,
  existingRequest,
  onClose,
  onSubmitted,
  userId,
}: VerificationRequestModalProps) {
  const [reason, setReason] = useState('');
  const [portfolioUrl, setPortfolioUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useBackButtonClose(open, () => {
    if (!submitting) onClose();
  });

  if (!open) return null;

  const isPending = existingRequest?.status === 'pending';
  const wasRejected = existingRequest?.status === 'rejected';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await submitVerificationRequest(reason, portfolioUrl);
      onSubmitted({
        id: res.id,
        userId,
        username: '',
        displayName: '',
        avatarUrl: '',
        college: '',
        department: '',
        isVerified: false,
        isFounder: false,
        reason: reason.trim(),
        portfolioUrl: portfolioUrl.trim(),
        status: 'pending',
        reviewerNote: '',
        reviewedBy: null,
        reviewedAt: null,
        createdAt: new Date().toISOString(),
      });
      setReason('');
      setPortfolioUrl('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={() => {
        if (!submitting) onClose();
      }}
      className="fixed inset-0 z-50 h-[100dvh] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white dark:bg-[#131822] border border-slate-200 dark:border-slate-800 rounded-t-[28px] sm:rounded-3xl p-5 sm:p-6 pb-sheet-safe sm:pb-6 space-y-4 max-h-[90dvh] overflow-y-auto overscroll-contain-sheet animate-sheet-up"
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto -mt-1" />

        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-sky-500/12 text-sky-500 flex items-center justify-center shrink-0">
              <BadgeCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Verification Badge
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Reviewed directly by the Campusly founder
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isPending ? (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-4 space-y-2">
            <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 text-sm font-semibold">
              <Clock className="w-4 h-4 shrink-0" />
              <span>Application under review</span>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              Submitted {formatRelativeTime(existingRequest.createdAt)}. You will receive a notification as soon as the founder approves or responds to your request.
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 italic">
              “{existingRequest.reason}”
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {wasRejected && (
              <div className="rounded-2xl bg-rose-500/10 border border-rose-500/25 p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-rose-700 dark:text-rose-300 text-xs font-semibold">
                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Previous request was not approved</span>
                </div>
                {existingRequest.reviewerNote && (
                  <p className="text-xs text-slate-700 dark:text-slate-300">
                    Note: {existingRequest.reviewerNote}
                  </p>
                )}
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  You can submit a new request with updated details below.
                </p>
              </div>
            )}

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Apply for the blue verification tick mark if you represent a campus club, creator account, student body, or want to verify your identity on Campusly.
            </p>

            {error && (
              <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{error}</p>
            )}

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                Why should your account be verified? *
              </label>
              <textarea
                required
                minLength={10}
                maxLength={500}
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Example: President of the Robotics Club, official college media lead, or verified student creator..."
                className="w-full px-3 py-2.5 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white placeholder:text-slate-400"
              />
              <p className="text-[11px] text-slate-400 text-right">{reason.length}/500</p>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                Proof or profile link (optional)
              </label>
              <input
                type="url"
                maxLength={300}
                value={portfolioUrl}
                onChange={(e) => setPortfolioUrl(e.target.value)}
                placeholder="https://linkedin.com/in/... or club page"
                className="w-full min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-white placeholder:text-slate-400"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || reason.trim().length < 10}
                className="min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-semibold rounded-xl bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{submitting ? 'Submitting...' : 'Submit request'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
