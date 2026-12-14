import { useState } from 'react';
import { Check, Sparkles } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  ACADEMIC_DEPARTMENTS,
  ACADEMIC_YEARS,
  CURATED_MEDIA_OPTIONS,
  POPULAR_COLLEGES,
  STUDENT_INTERESTS,
} from '../lib/constants';
import { seedStarterCampusContent } from '../lib/seedData';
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
  const [includeStarterPack, setIncludeStarterPack] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!profile) return null;

  const toggleInterest = (item: string) => {
    setInterests((prev) =>
      prev.includes(item) ? prev.filter((i) => i !== item) : prev.length < 12 ? [...prev, item] : prev,
    );
  };

  const finish = async (skip = false) => {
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
      if (includeStarterPack) {
        await seedStarterCampusContent({
          ...profile,
          ...payload,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete setup. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-lg campus-card rounded-3xl p-6 sm:p-8 space-y-6 my-8">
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
              <h2 className="font-display text-2xl font-bold text-[#121417] dark:text-white mt-1">
                {step === 1
                  ? 'Personalize your student card'
                  : step === 2
                    ? 'Where are you studying?'
                    : 'What are you into on campus?'}
              </h2>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => finish(true)}
              className="text-xs font-semibold text-slate-500 hover:text-[#121417] dark:hover:text-white whitespace-nowrap shrink-0 py-1 px-2"
            >
              Skip for now
            </button>
          </div>
        </div>

        {step === 1 && (
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <Avatar src={avatarUrl} name={profile.displayName} size="xl" />
              <div className="flex-1 space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Profile Photo URL (optional)
                </label>
                <input
                  type="url"
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
                />
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                Or pick a campus photo avatar:
              </p>
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {CURATED_MEDIA_OPTIONS.map((opt) => (
                  <button
                    key={opt.url}
                    type="button"
                    onClick={() => setAvatarUrl(opt.url)}
                    className={`shrink-0 rounded-xl overflow-hidden border-2 transition-colors ${
                      avatarUrl === opt.url
                        ? 'border-blue-600'
                        : 'border-transparent hover:border-slate-300'
                    }`}
                  >
                    <img
                      src={opt.url}
                      alt={opt.label}
                      referrerPolicy="no-referrer"
                      className="w-14 h-14 object-cover"
                    />
                  </button>
                ))}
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
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14] resize-none"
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
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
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
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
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
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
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
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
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
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1.5 ${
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

            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0E14] cursor-pointer">
              <input
                type="checkbox"
                checked={includeStarterPack}
                onChange={(e) => setIncludeStarterPack(e.target.checked)}
                className="mt-0.5 rounded"
              />
              <div className="text-xs">
                <p className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                  Create starter communities, study space & sample opportunities
                </p>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                  Seeds initial clubs, an algorithms study space, an upcoming campus event, and clearly
                  labeled sample opportunities so your campus feels alive right away.
                </p>
              </div>
            </label>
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
              className="px-4 py-2 text-sm font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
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
              className="px-5 py-2.5 text-sm font-semibold rounded-xl campus-btn-primary"
            >
              Continue
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => finish(false)}
              className="px-5 py-2.5 text-sm font-semibold rounded-xl campus-btn-primary disabled:opacity-60"
            >
              {saving ? 'Setting up...' : 'Enter Campusly'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
