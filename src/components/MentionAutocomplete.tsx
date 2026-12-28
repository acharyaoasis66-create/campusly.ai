import React, { useEffect, useState } from 'react';
import { AtSign, Loader2 } from 'lucide-react';
import {
  type ActiveMentionRange,
  type MentionCandidate,
  searchMentionableUsers,
} from '../lib/mentions';
import { Avatar } from './Avatar';

interface MentionAutocompleteProps {
  range: ActiveMentionRange | null;
  currentUid?: string;
  blockedIds?: string[];
  priorityUsers?: MentionCandidate[];
  placement?: 'top' | 'bottom';
  selectedIndex: number;
  onSelectIndexChange: (index: number) => void;
  onCandidatesChange: (candidates: MentionCandidate[]) => void;
  onSelect: (candidate: MentionCandidate) => void;
}

export function MentionAutocomplete({
  range,
  currentUid,
  blockedIds,
  priorityUsers,
  placement = 'bottom',
  selectedIndex,
  onSelectIndexChange,
  onCandidatesChange,
  onSelect,
}: MentionAutocompleteProps) {
  const [candidates, setCandidates] = useState<MentionCandidate[]>([]);
  const [loading, setLoading] = useState(false);

  const query = range?.query ?? null;

  useEffect(() => {
    if (query === null) {
      setCandidates([]);
      onCandidatesChange([]);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      void searchMentionableUsers({
        query,
        currentUid,
        blockedIds,
        priorityUsers,
        limit: 6,
      })
        .then((items) => {
          if (!active) return;
          setCandidates(items);
          onCandidatesChange(items);
          onSelectIndexChange(0);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, query.length === 0 ? 0 : 120);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, currentUid]);

  if (!range) return null;

  const posClass =
    placement === 'top'
      ? 'bottom-full mb-2 left-0 right-0'
      : 'top-full mt-1.5 left-0 right-0';

  return (
    <div
      role="listbox"
      aria-label="Mention a classmate"
      className={`absolute ${posClass} z-50 rounded-2xl bg-white dark:bg-[#141A26] border border-slate-900/12 dark:border-white/14 shadow-xl overflow-hidden max-w-sm campus-modal-enter`}
    >
      <div className="px-3 py-1.5 border-b border-slate-900/[0.06] dark:border-white/[0.07] flex items-center justify-between gap-2 bg-[#F8F7F2] dark:bg-[#0E131D]">
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400">
          <AtSign className="w-3 h-3 text-[#2553FF] dark:text-[#7A9AFF]" />
          <span>{range.query ? `Matching "${range.query}"` : 'Mention someone'}</span>
        </span>
        {loading && <Loader2 className="w-3 h-3 animate-spin text-[#2553FF]" />}
      </div>

      {candidates.length === 0 && !loading ? (
        <p className="px-3.5 py-3 text-xs text-slate-500 dark:text-slate-400">
          No students matched @{range.query}
        </p>
      ) : (
        <div className="max-h-56 overflow-y-auto py-1">
          {candidates.map((item, index) => {
            const active = index === selectedIndex;
            return (
              <button
                key={item.uid}
                type="button"
                role="option"
                aria-selected={active}
                onPointerDown={(e) => {
                  if (e.pointerType === 'mouse' && e.button !== 0) return;
                  // Prevent textarea/input blur before insertion runs
                  e.preventDefault();
                  onSelect(item);
                }}
                onMouseEnter={() => onSelectIndexChange(index)}
                className={`w-full px-3 py-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#EEF2FF] dark:bg-[#1C2847]'
                    : 'hover:bg-[#F6F5F0] dark:hover:bg-white/5'
                }`}
              >
                <Avatar src={item.avatarUrl} name={item.displayName} size="xs" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#121417] dark:text-white truncate">
                    {item.displayName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    @{item.username}
                    {item.college ? ` · ${item.college}` : ''}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
