import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bell,
  BookOpen,
  Briefcase,
  Calendar,
  Compass,
  Flame,
  Gamepad2,
  Home,
  MessageSquare,
  Moon,
  PackageSearch,
  PenSquare,
  Search,
  Settings,
  Sun,
  User,
  Users,
  X,
} from 'lucide-react';
import { fetchAllProfiles, subscribeCommunities } from '../services/campuslyService';
import { useBackButtonClose } from '../lib/backNavigation';
import type { AppRoute, Community, UserProfile } from '../types/campusly';
import { Avatar } from './Avatar';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  resolvedTheme: 'light' | 'dark';
  onToggleTheme: (origin?: React.MouseEvent) => void;
  onNavigate: (route: AppRoute) => void;
  onOpenProfile: (uid: string) => void;
  onOpenCommunity: (communityId: string) => void;
  onOpenQuickCompose: () => void;
}

interface ActionEntry {
  id: string;
  label: string;
  hint: string;
  Icon: React.ComponentType<{ className?: string }>;
  run: (e?: React.MouseEvent) => void;
}

export function CommandPalette({
  open,
  onClose,
  resolvedTheme,
  onToggleTheme,
  onNavigate,
  onOpenProfile,
  onOpenCommunity,
  onOpenQuickCompose,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useBackButtonClose(open, onClose);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIndex(0);
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onWindowKeyDown);

    let active = true;
    fetchAllProfiles(30)
      .then((rows) => {
        if (active) setProfiles(rows);
      })
      .catch(() => {});

    const unsub = subscribeCommunities((items) => {
      if (active) setCommunities(items);
    });

    return () => {
      active = false;
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onWindowKeyDown);
      unsub();
    };
  }, [open, onClose]);

  const actions = useMemo<ActionEntry[]>(
    () => [
      {
        id: 'compose',
        label: 'New post',
        hint: 'Write an update, photo, or poll',
        Icon: PenSquare,
        run: () => {
          onClose();
          onOpenQuickCompose();
        },
      },
      {
        id: 'theme',
        label: resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode',
        hint: 'Appearance',
        Icon: resolvedTheme === 'dark' ? Sun : Moon,
        run: (e?: React.MouseEvent) => {
          onToggleTheme(e);
          onClose();
        },
      },
      {
        id: 'nav-feed',
        label: 'Campus Feed',
        hint: 'For You · Following · Campus',
        Icon: Home,
        run: () => {
          onNavigate('feed');
          onClose();
        },
      },
      {
        id: 'nav-arena',
        label: 'Campus Arena',
        hint: 'Daily Challenge, Hot Takes, 2048, Blitz, Duel & Rankings',
        Icon: Gamepad2,
        run: () => {
          onNavigate('arena');
          onClose();
        },
      },
      {
        id: 'nav-lost-found',
        label: 'Lost & Found',
        hint: 'Report or recover lost campus items',
        Icon: PackageSearch,
        run: () => {
          onNavigate('lost_found');
          onClose();
        },
      },
      {
        id: 'nav-quests',
        label: 'Campusly Quests',
        hint: 'Mysteries, Brain Rush, Builds & XP',
        Icon: Flame,
        run: () => {
          onNavigate('quests');
          onClose();
        },
      },
      {
        id: 'nav-study',
        label: 'Study Spaces',
        hint: 'Notes, Q&A & live rooms',
        Icon: BookOpen,
        run: () => {
          onNavigate('study');
          onClose();
        },
      },
      {
        id: 'nav-messages',
        label: 'Direct Messages',
        hint: '1-to-1 campus chats',
        Icon: MessageSquare,
        run: () => {
          onNavigate('messages');
          onClose();
        },
      },
      {
        id: 'nav-communities',
        label: 'Communities',
        hint: 'Clubs & student collectives',
        Icon: Users,
        run: () => {
          onNavigate('communities');
          onClose();
        },
      },
      {
        id: 'nav-events',
        label: 'Campus Events',
        hint: 'Upcoming meetups & RSVPs',
        Icon: Calendar,
        run: () => {
          onNavigate('events');
          onClose();
        },
      },
      {
        id: 'nav-opportunities',
        label: 'Opportunities',
        hint: 'Internships, hackathons & tracker',
        Icon: Briefcase,
        run: () => {
          onNavigate('opportunities');
          onClose();
        },
      },
      {
        id: 'nav-explore',
        label: 'Explore Campusly',
        hint: 'Discover classmates & clubs',
        Icon: Compass,
        run: () => {
          onNavigate('explore');
          onClose();
        },
      },
      {
        id: 'nav-notifications',
        label: 'Notifications',
        hint: 'Activity & mentions',
        Icon: Bell,
        run: () => {
          onNavigate('notifications');
          onClose();
        },
      },
      {
        id: 'nav-profile',
        label: 'My Profile',
        hint: 'Posts, saved & campus card',
        Icon: User,
        run: () => {
          onNavigate('profile');
          onClose();
        },
      },
      {
        id: 'nav-settings',
        label: 'Settings',
        hint: 'Privacy & account',
        Icon: Settings,
        run: () => {
          onNavigate('settings');
          onClose();
        },
      },
    ],
    [onClose, onNavigate, onOpenQuickCompose, onToggleTheme, resolvedTheme],
  );

  const q = query.trim().toLowerCase();

  const filteredActions = useMemo(() => {
    if (!q) return actions.slice(0, 6);
    return actions.filter(
      (a) => a.label.toLowerCase().includes(q) || a.hint.toLowerCase().includes(q),
    );
  }, [actions, q]);

  const matchedProfiles = useMemo(() => {
    if (!q) return [];
    return profiles
      .filter(
        (p) =>
          p.displayName.toLowerCase().includes(q) ||
          p.username.toLowerCase().includes(q) ||
          p.college.toLowerCase().includes(q),
      )
      .slice(0, 4);
  }, [profiles, q]);

  const matchedCommunities = useMemo(() => {
    if (!q) return [];
    return communities
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.category.toLowerCase().includes(q) ||
          c.college.toLowerCase().includes(q),
      )
      .slice(0, 4);
  }, [communities, q]);

  const flatRunners = useMemo(() => {
    const list: Array<() => void> = [];
    for (const a of filteredActions) list.push(a.run);
    for (const p of matchedProfiles) {
      list.push(() => {
        onOpenProfile(p.uid);
        onClose();
      });
    }
    for (const c of matchedCommunities) {
      list.push(() => {
        onOpenCommunity(c.id);
        onClose();
      });
    }
    return list;
  }, [filteredActions, matchedProfiles, matchedCommunities, onOpenProfile, onOpenCommunity, onClose]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [q]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-start justify-center sm:pt-[11vh] sm:px-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSelectedIndex((i) => (flatRunners.length > 0 ? (i + 1) % flatRunners.length : 0));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSelectedIndex((i) =>
              flatRunners.length > 0 ? (i - 1 + flatRunners.length) % flatRunners.length : 0,
            );
          } else if (e.key === 'Enter' && flatRunners[selectedIndex]) {
            e.preventDefault();
            flatRunners[selectedIndex]();
          }
        }}
        className="w-full sm:max-w-lg bg-white dark:bg-[#121722] rounded-t-3xl sm:rounded-3xl border border-slate-900/12 dark:border-white/12 shadow-2xl overflow-hidden animate-sheet-up"
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-3" />

        {/* Search Input Header */}
        <div className="flex items-center gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-900/10 dark:border-white/10">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to spaces, search students or clubs..."
            className="flex-1 bg-transparent text-sm text-[#121417] dark:text-white placeholder:text-slate-400 focus:outline-none min-h-[36px]"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick jump"
            className="min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center text-slate-400 hover:text-[#121417] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Results Body */}
        <div className="max-h-[62vh] sm:max-h-[420px] overflow-y-auto p-2 space-y-3 pb-6 sm:pb-2">
          {filteredActions.length > 0 && (
            <div>
              <p className="px-3 py-1.5 text-[11px] font-medium text-slate-400">
                Quick actions
              </p>
              <div className="space-y-0.5">
                {filteredActions.map((item, idx) => {
                  const active = idx === selectedIndex;
                  const Icon = item.Icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={(e) => item.run(e)}
                      className={`w-full min-h-[46px] px-3 py-2 rounded-2xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#EEF2FF] dark:bg-[#1A2542] text-[#121417] dark:text-white'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-white/[0.05]'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="w-8 h-8 rounded-xl bg-white dark:bg-[#0D121C] border border-slate-900/[0.08] dark:border-white/[0.08] flex items-center justify-center shrink-0 text-[#2553FF] dark:text-[#6E92FF]">
                          <Icon className="w-4 h-4" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold truncate">{item.label}</span>
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {item.hint}
                          </span>
                        </span>
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {matchedProfiles.length > 0 && (
            <div>
              <p className="px-3 py-1.5 text-[11px] font-medium text-slate-400">Students</p>
              <div className="space-y-0.5">
                {matchedProfiles.map((p, i) => {
                  const flatIdx = filteredActions.length + i;
                  const active = flatIdx === selectedIndex;
                  return (
                    <button
                      key={p.uid}
                      type="button"
                      onMouseEnter={() => setSelectedIndex(flatIdx)}
                      onClick={() => {
                        onOpenProfile(p.uid);
                        onClose();
                      }}
                      className={`w-full min-h-[48px] px-3 py-2 rounded-2xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#EEF2FF] dark:bg-[#1A2542]'
                          : 'hover:bg-slate-100/80 dark:hover:bg-white/[0.05]'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <Avatar src={p.avatarUrl} name={p.displayName} size="sm" />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-[#121417] dark:text-white truncate">
                            {p.displayName}
                          </span>
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            @{p.username}
                            {p.college ? ` · ${p.college}` : ''}
                          </span>
                        </span>
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {matchedCommunities.length > 0 && (
            <div>
              <p className="px-3 py-1.5 text-[11px] font-medium text-slate-400">Communities</p>
              <div className="space-y-0.5">
                {matchedCommunities.map((c, i) => {
                  const flatIdx = filteredActions.length + matchedProfiles.length + i;
                  const active = flatIdx === selectedIndex;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onMouseEnter={() => setSelectedIndex(flatIdx)}
                      onClick={() => {
                        onOpenCommunity(c.id);
                        onClose();
                      }}
                      className={`w-full min-h-[48px] px-3 py-2 rounded-2xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#EEF2FF] dark:bg-[#1A2542]'
                          : 'hover:bg-slate-100/80 dark:hover:bg-white/[0.05]'
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-[#121417] dark:text-white truncate">
                          {c.name}
                        </span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                          {c.category} · {c.memberCount}{' '}
                          {c.memberCount === 1 ? 'member' : 'members'}
                        </span>
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {flatRunners.length === 0 && (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No matches for &ldquo;{query}&rdquo;. Try another keyword.
            </div>
          )}
        </div>

        {/* Quiet Desktop Keyboard Hint */}
        <div className="hidden sm:flex items-center justify-between px-4 py-2.5 border-t border-slate-900/[0.07] dark:border-white/[0.07] text-[11px] text-slate-400">
          <span>Use ↑ ↓ to navigate · Enter to open</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}
