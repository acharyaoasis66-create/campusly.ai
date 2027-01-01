import React, { useMemo } from 'react';
import { isSafeUrl } from '../lib/constants';
import { lookupMentionProfileByUsername } from '../lib/mentions';
import type { MentionRef } from '../types/campusly';

interface MentionTextProps {
  text: string;
  mentions?: MentionRef[];
  onOpenProfile?: (uid: string) => void;
  /** Also turn http(s) and www. URLs into safe external links */
  linkifyUrls?: boolean;
  /** Visual variant: 'default' for light/dark surfaces, 'inverted' for blue bubbles, 'onDark' for dark media overlays (stories/Flip) */
  variant?: 'default' | 'inverted' | 'onDark';
  className?: string;
}

type Segment =
  | { kind: 'text'; value: string }
  | { kind: 'url'; value: string; label: string }
  | { kind: 'mention'; raw: string; username: string; mentionRef?: MentionRef };

// Combined matcher for URLs (http/https/www.) and @mentions (pure JS parsing, zero innerHTML)
const COMBINED_RE =
  /((?:https?:\/\/|www\.)[^\s<>()]+)|((?:^|[\s([{"'])@[a-zA-Z0-9_.]{2,30})/g;

export function MentionText({
  text,
  mentions,
  onOpenProfile,
  linkifyUrls = true,
  variant = 'default',
  className,
}: MentionTextProps) {
  const mentionMap = useMemo(() => {
    const map = new Map<string, MentionRef>();
    for (const m of mentions || []) {
      if (m?.username) {
        map.set(m.username.toLowerCase(), m);
      }
    }
    return map;
  }, [mentions]);

  const segments = useMemo<Segment[]>(() => {
    if (!text) return [];
    const out: Segment[] = [];
    let lastIndex = 0;
    COMBINED_RE.lastIndex = 0;

    let match: RegExpExecArray | null;
    while ((match = COMBINED_RE.exec(text)) !== null) {
      const fullMatch = match[0];
      const matchStart = match.index;

      if (matchStart > lastIndex) {
        out.push({ kind: 'text', value: text.slice(lastIndex, matchStart) });
      }

      if (match[1] && linkifyUrls) {
        // Strip trailing punctuation from URLs
        let rawUrl = match[1];
        let trailing = '';
        while (rawUrl.length > 0 && /[.,!?;:)\]}]$/.test(rawUrl)) {
          trailing = rawUrl[rawUrl.length - 1] + trailing;
          rawUrl = rawUrl.slice(0, -1);
        }
        const href = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
        if (isSafeUrl(href)) {
          out.push({ kind: 'url', value: href, label: rawUrl });
        } else {
          out.push({ kind: 'text', value: rawUrl });
        }
        if (trailing) {
          out.push({ kind: 'text', value: trailing });
        }
      } else if (match[2]) {
        const token = match[2];
        const atPos = token.indexOf('@');
        if (atPos > 0) {
          out.push({ kind: 'text', value: token.slice(0, atPos) });
        }
        let handleWithAt = token.slice(atPos);
        let trailingDots = '';
        while (handleWithAt.endsWith('.')) {
          trailingDots = '.' + trailingDots;
          handleWithAt = handleWithAt.slice(0, -1);
        }
        const username = handleWithAt.slice(1);
        const isFollowers = username.toLowerCase() === 'followers';
        if (username.length >= 2) {
          out.push({
            kind: 'mention',
            raw: handleWithAt,
            username,
            mentionRef:
              mentionMap.get(username.toLowerCase()) ||
              (isFollowers ? { userId: 'followers', username: 'followers', displayName: 'Followers' } : undefined),
          });
        } else {
          out.push({ kind: 'text', value: handleWithAt });
        }
        if (trailingDots) {
          out.push({ kind: 'text', value: trailingDots });
        }
      } else {
        out.push({ kind: 'text', value: fullMatch });
      }

      lastIndex = COMBINED_RE.lastIndex;
    }

    if (lastIndex < text.length) {
      out.push({ kind: 'text', value: text.slice(lastIndex) });
    }

    return out;
  }, [text, mentionMap, linkifyUrls]);

  const mentionClass =
    variant === 'inverted'
      ? 'font-semibold text-white underline decoration-white/60 hover:decoration-white underline-offset-2 cursor-pointer'
      : variant === 'onDark'
        ? 'font-bold text-amber-300 hover:text-amber-200 underline decoration-amber-300/60 underline-offset-2 cursor-pointer'
        : 'font-semibold text-[#2553FF] dark:text-[#7A9CFF] hover:text-[#1B42D8] dark:hover:text-[#9BB5FF] hover:underline underline-offset-2 cursor-pointer';

  const unknownMentionClass =
    variant === 'inverted'
      ? 'font-medium text-white/90'
      : variant === 'onDark'
        ? 'font-semibold text-amber-200/95 hover:text-amber-100 underline decoration-amber-200/50 underline-offset-2 cursor-pointer'
        : 'font-medium text-slate-600 dark:text-slate-300';

  const urlClass =
    variant === 'inverted'
      ? 'underline decoration-white/65 hover:decoration-white break-all'
      : variant === 'onDark'
        ? 'text-sky-300 hover:text-sky-200 underline decoration-sky-300/75 underline-offset-2 break-all'
        : 'text-[#2553FF] dark:text-[#7A9CFF] hover:text-[#1B42D8] dark:hover:text-[#9BB5FF] underline underline-offset-2 break-all';

  const handleMentionClick = async (
    e: React.MouseEvent,
    username: string,
    mentionRef?: MentionRef,
  ) => {
    e.stopPropagation();
    if (username.toLowerCase() === 'followers' || mentionRef?.userId === 'followers') {
      return;
    }
    if (!onOpenProfile) return;
    if (mentionRef?.userId) {
      onOpenProfile(mentionRef.userId);
      return;
    }
    const resolved = await lookupMentionProfileByUsername(username);
    if (resolved?.userId) {
      onOpenProfile(resolved.userId);
    }
  };

  return (
    <span className={className}>
      {segments.map((seg, i) => {
        if (seg.kind === 'text') {
          return <React.Fragment key={i}>{seg.value}</React.Fragment>;
        }
        if (seg.kind === 'url') {
          return (
            <a
              key={i}
              href={seg.value}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className={urlClass}
            >
              {seg.label}
            </a>
          );
        }
        if (!onOpenProfile) {
          return (
            <span key={i} className={seg.mentionRef ? mentionClass : unknownMentionClass}>
              {seg.raw}
            </span>
          );
        }
        return (
          <button
            key={i}
            type="button"
            onClick={(e) => void handleMentionClick(e, seg.username, seg.mentionRef)}
            title={
              seg.mentionRef?.displayName
                ? `View ${seg.mentionRef.displayName}'s profile`
                : `Open @${seg.username}`
            }
            className={`inline p-0 border-0 bg-transparent align-baseline ${
              seg.mentionRef ? mentionClass : unknownMentionClass
            }`}
          >
            {seg.raw}
          </button>
        );
      })}
    </span>
  );
}
