import type { Timestamp } from 'firebase/firestore';
import type { OpportunityCategory, ReactionCounts, ReactionType } from '../types/campusly';

export const CAMPUS_IMAGES = {
  heroQuad: '/src/assets/images/campusly_hero_quad_1796661392624.jpg',
  codingDesk: '/src/assets/images/campus_coding_desk_1796661394161.jpg',
  studyLibrary: '/src/assets/images/campus_study_library_1796661393865.jpg',
  hackathonStudio: '/src/assets/images/campus_hackathon_studio_1796661394385.jpg',
  designClub: '/src/assets/images/campus_design_club_1796661394285.jpg',
  coffeeStudy: '/src/assets/images/campus_coffee_study_1796662826163.jpg',
  studentAvatar: '/src/assets/images/student_creator_avatar_1796662826515.jpg',
} as const;

export const CURATED_MEDIA_OPTIONS = [
  { label: 'Campus Quad', url: CAMPUS_IMAGES.heroQuad },
  { label: 'Coding Desk', url: CAMPUS_IMAGES.codingDesk },
  { label: 'Library Study', url: CAMPUS_IMAGES.studyLibrary },
  { label: 'Hackathon Studio', url: CAMPUS_IMAGES.hackathonStudio },
  { label: 'Photo & Design Club', url: CAMPUS_IMAGES.designClub },
  { label: 'Campus Coffee Lounge', url: CAMPUS_IMAGES.coffeeStudy },
  { label: 'Student Portrait', url: CAMPUS_IMAGES.studentAvatar },
];

export const REACTIONS: Array<{
  type: ReactionType;
  label: string;
  emoji: string;
  colorClass: string;
}> = [
  { type: 'like', label: 'Like', emoji: '👍', colorClass: 'text-blue-600 dark:text-blue-400' },
  { type: 'love', label: 'Love', emoji: '❤️', colorClass: 'text-rose-600 dark:text-rose-400' },
  { type: 'haha', label: 'Haha', emoji: '😂', colorClass: 'text-amber-600 dark:text-amber-400' },
  { type: 'wow', label: 'Wow', emoji: '😮', colorClass: 'text-sky-600 dark:text-sky-400' },
  { type: 'sad', label: 'Sad', emoji: '😢', colorClass: 'text-slate-600 dark:text-slate-400' },
  { type: 'celebrate', label: 'Celebrate', emoji: '🎉', colorClass: 'text-emerald-600 dark:text-emerald-400' },
];

export const EMPTY_REACTIONS: ReactionCounts = {
  like: 0,
  love: 0,
  haha: 0,
  wow: 0,
  sad: 0,
  celebrate: 0,
};

export const POPULAR_COLLEGES = [
  'Stanford University',
  'MIT',
  'UC Berkeley',
  'University of Michigan',
  'Georgia Tech',
  'University of Waterloo',
  'IIT Bombay',
  'University of Toronto',
  'NYU',
  'UT Austin',
];

export const ACADEMIC_DEPARTMENTS = [
  'Computer Science',
  'Electrical & Computer Engineering',
  'Design & Visual Arts',
  'Economics & Business',
  'Mechanical Engineering',
  'Biological Sciences',
  'Data Science & Statistics',
  'Architecture',
  'Psychology & Cognitive Science',
  'Mathematics',
];

export const ACADEMIC_YEARS = [
  'Freshman / 1st Year',
  'Sophomore / 2nd Year',
  'Junior / 3rd Year',
  'Senior / 4th Year',
  'Graduate / Masters',
  'PhD Candidate',
];

export const STUDENT_INTERESTS = [
  'Software Engineering',
  'Competitive Programming',
  'UI/UX Design',
  'Hackathons',
  'AI & ML',
  'Film Photography',
  'Indie Music',
  'Startups',
  'Campus Journalism',
  'Gaming & Esports',
  'Robotics',
  'Placement Prep',
];

export const COMMUNITY_CATEGORIES = [
  'College Specific',
  'Programming',
  'Competitive Coding',
  'Placement Prep',
  'Design & Photo',
  'Music & Arts',
  'Gaming',
  'Entrepreneurship',
  'Academics',
];

export const OPPORTUNITY_CATEGORIES: Array<{ value: OpportunityCategory; label: string }> = [
  { value: 'internship', label: 'Internship' },
  { value: 'hackathon', label: 'Hackathon' },
  { value: 'scholarship', label: 'Scholarship' },
  { value: 'job', label: 'New Grad / Job' },
  { value: 'competition', label: 'Competition' },
  { value: 'workshop', label: 'Workshop' },
  { value: 'campus_event', label: 'Campus Event' },
  { value: 'program', label: 'Student Program' },
];

export function formatRelativeTime(ts: Timestamp | Date | string | null | undefined): string {
  if (!ts) return 'Just now';
  let date: Date;
  if (typeof ts === 'string') {
    date = new Date(ts);
  } else if (ts instanceof Date) {
    date = ts;
  } else if (typeof (ts as Timestamp).toDate === 'function') {
    date = (ts as Timestamp).toDate();
  } else {
    return 'Just now';
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function isSafeUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('/src/assets/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function getInitials(name: string | undefined | null): string {
  if (!name) return 'ST';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
