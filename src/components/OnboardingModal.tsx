import React, { useState } from 'react';
import { Check, Upload } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  ACADEMIC_DEPARTMENTS,
  ACADEMIC_YEARS,
  POPULAR_COLLEGES,
  STUDENT_INTERESTS,
} from '../lib/constants';
import { uploadMediaFile } from '../services/campuslyService';
import { Avatar } from './Avatar';

export function OnboardingModal() {
  const { profile, completeOnboarding } = useAuth();
  const [step, setStep] = useState(1);
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatarUrl || '');
  const [college, setCollege] = useState(profile?.college || '');
  const [department, setDepartment] = useState(profile?.department || '');
  const [course, setCourse] = useState(profile?.course || '');
  const [academicYear, setAcademicYear] = useState(profile?.academicYear || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [interests, setInterests] = useState<string[]>(profile?.interests || []);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!profile) return null;

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingAvatar(true);
    setError(null);
    try {
      const url = await uploadMediaFile(profile.uid, 'avatars', file);
      setAvatarUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload photo. Try pasting an image URL.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const toggleInterest = (item: string) => {
    setInterests((prev) =>
      prev.includes(item) ? prev.filter((i) => i !== item) : prev.length < 12 ? [...prev, item] : prev,
    );
  };

  const finish = async (skip = false) => {
    if (saving || uploadingAvatar) return;
    setSaving(true);
    setError(null);
    try {
      const payload = skip
        ? { onboardingCompleted: true }
        : {
            avatarUrl: avatarUrl.trim(),
            college: college.trim(),
            department: department.trim(),
            course: course.trim(),
            academicYear: academicYear.trim(),
            bio: bio.trim(),
            interests,
            onboardingCompleted: true,
          };
      await completeOnboarding(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete setup. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 h-[100dvh] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-lg campus-card rounded-t-[28px] sm:rounded-3xl p-5 sm:p-8 pb-sheet-safe sm:pb-8 space-y-5 sm:space-y-6 max-h-[92dvh] overflow-y-auto overscroll-contain-sheet animate-sheet-up">
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto -mt-1" />
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-1.5">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className={`h-1.5 rounded-full transition-colors ${
                  n <= step ? 'bg-[#2553FF] dark:bg-[#4B74FF]' : 'bg-slate-200 dark:bg-slate-800'
                }`}
              />
            ))}
          </div>
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#2553FF] dark:text-[#6E92FF]">
                Step {step} of 3 · Optional setup
              </p>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#121417] dark:text-white mt-1">
                {step === 1
                  ? 'Personalize your student card'
                  : step === 2
                    ? 'Where are you studying?'
                    : 'What are you into on campus?'}
              </h2>
            </div>
            <button
              type="button"
              disabled={saving || uploadingAvatar}
              onClick={() => finish(true)}
              className="min-h-[44px] sm:min-h-[34px] text-xs font-semibold text-slate-500 hover:text-[#121417] dark:hover:text-white whitespace-nowrap shrink-0 px-2.5 rounded-xl cursor-pointer disabled:opacity-50"
            >
              Skip for now
            </button>
          </div>
        </div>

        {step === 1 && (
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <Avatar src={avatarUrl} name={profile.displayName} size="xl" />
              <div className="flex-1 min-w-0 space-y-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Profile Photo (optional)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={avatarUrl}
                    onChange={(e) => setAvatarUrl(e.target.value)}
                    placeholder="https://..."
                    className="flex-1 min-w-0 min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
                  />
                  <label className="min-h-[44px] px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer flex items-center gap-1.5 shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingAvatar ? 'Uploading...' : 'Upload'}</span>
                    <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
                  </label>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Short Bio
              </label>
              <textarea
                rows={3}
                maxLength={320}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="CS junior building open-source tools, late-night espresso fan, photography club..."
                className="w-full px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14] resize-none"
              />
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                College or University
              </label>
              <input
                list="campusly-colleges"
                value={college}
                onChange={(e) => setCollege(e.target.value)}
                placeholder="e.g. Stanford University"
                className="w-full min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
              />
              <datalist id="campusly-colleges">
                {POPULAR_COLLEGES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Department
                </label>
                <input
                  list="campusly-depts"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="Computer Science"
                  className="w-full min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
                />
                <datalist id="campusly-depts">
                  {ACADEMIC_DEPARTMENTS.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Academic Year
                </label>
                <select
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
                >
                  <option value="">Select year</option>
                  {ACADEMIC_YEARS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Degree / Course
              </label>
              <input
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                placeholder="B.S. Computer Science & HCI"
                className="w-full min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
              />
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {STUDENT_INTERESTS.map((item) => {
                const selected = interests.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => toggleInterest(item)}
                    className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
                      selected
                        ? 'bg-[#2553FF] text-white border-[#2553FF] shadow-xs'
                        : 'bg-[#F8F7F4] dark:bg-[#0A0D13] text-slate-700 dark:text-slate-300 border-slate-900/10 dark:border-white/10 hover:border-[#2553FF]/50'
                    }`}
                  >
                    {selected && <Check className="w-3.5 h-3.5" />}
                    <span>{item}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {error && (
          <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => s - 1)}
              className="min-h-[44px] px-4 py-2 text-sm font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Back
            </button>
          ) : (
            <div />
          )}

          {step < 3 ? (
            <button
              type="button"
              onClick={() => setStep((s) => s + 1)}
              className="min-h-[44px] px-5 py-2.5 text-sm font-semibold rounded-xl campus-btn-primary cursor-pointer"
            >
              Continue
            </button>
          ) : (
            <button
              type="button"
              disabled={saving || uploadingAvatar}
              onClick={() => finish(false)}
              className="min-h-[44px] px-5 py-2.5 text-sm font-semibold rounded-xl campus-btn-primary disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Setting up...' : uploadingAvatar ? 'Uploading...' : 'Enter Campusly'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
