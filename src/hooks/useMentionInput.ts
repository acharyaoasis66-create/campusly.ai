import { useCallback, useRef, useState } from 'react';
import {
  type ActiveMentionRange,
  type MentionCandidate,
  extractActiveMentionQuery,
  insertMentionIntoText,
  syncMentionsWithText,
} from '../lib/mentions';
import type { MentionRef } from '../types/campusly';

interface UseMentionInputParams {
  value: string;
  onChange: (nextValue: string) => void;
  initialMentions?: MentionRef[];
}

/**
 * Coordinates `@mention` detection, keyboard navigation, and cursor-safe
 * insertion for any `<input>` or `<textarea>`.
 */
export function useMentionInput({
  value,
  onChange,
  initialMentions = [],
}: UseMentionInputParams) {
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const [mentions, setMentions] = useState<MentionRef[]>(initialMentions);
  const [range, setRange] = useState<ActiveMentionRange | null>(null);
  const [candidates, setCandidates] = useState<MentionCandidate[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const updateFromCursor = useCallback((nextText: string, cursorPos: number | null) => {
    const pos = cursorPos ?? nextText.length;
    setRange(extractActiveMentionQuery(nextText, pos));
    setMentions((prev) => syncMentionsWithText(nextText, prev));
  }, []);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const nextText = e.target.value;
      onChange(nextText);
      updateFromCursor(nextText, e.target.selectionStart);
    },
    [onChange, updateFromCursor],
  );

  const handleSelectOrClick = useCallback(
    (e: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const target = e.currentTarget;
      updateFromCursor(target.value, target.selectionStart);
    },
    [updateFromCursor],
  );

  const pickCandidate = useCallback(
    (candidate: MentionCandidate) => {
      if (!range) return;
      const { nextText, nextCursorPos, nextMentions } = insertMentionIntoText(
        value,
        range,
        candidate,
        mentions,
      );
      onChange(nextText);
      setMentions(nextMentions);
      setRange(null);
      setCandidates([]);
      setSelectedIndex(0);

      requestAnimationFrame(() => {
        const el = inputRef.current;
        if (!el) return;
        el.focus();
        try {
          el.setSelectionRange(nextCursorPos, nextCursorPos);
        } catch {
          // Some input types ignore setSelectionRange
        }
      });
    },
    [mentions, onChange, range, value],
  );

  /**
   * Call from `onKeyDown` on the input/textarea.
   * Returns `true` if the key event was handled by the mention dropdown.
   */
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>): boolean => {
      if (!range) return false;

      if (e.key === 'Escape') {
        e.preventDefault();
        setRange(null);
        return true;
      }

      if (candidates.length === 0) return false;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % candidates.length);
        return true;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + candidates.length) % candidates.length);
        return true;
      }

      if (e.key === 'Enter' || e.key === 'Tab') {
        const picked = candidates[selectedIndex] || candidates[0];
        if (picked) {
          e.preventDefault();
          pickCandidate(picked);
          return true;
        }
      }

      return false;
    },
    [candidates, pickCandidate, range, selectedIndex],
  );

  const resetMentions = useCallback((next: MentionRef[] = []) => {
    setMentions(next);
    setRange(null);
    setCandidates([]);
    setSelectedIndex(0);
  }, []);

  const closeMenu = useCallback(() => {
    setRange(null);
  }, []);

  return {
    inputRef,
    mentions,
    setMentions,
    range,
    candidates,
    setCandidates,
    selectedIndex,
    setSelectedIndex,
    handleChange,
    handleSelectOrClick,
    handleKeyDown,
    pickCandidate,
    resetMentions,
    closeMenu,
  };
}
