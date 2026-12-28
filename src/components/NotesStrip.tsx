import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Globe, Lock, Plus, Send, Trash2, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useBackButtonClose } from '../lib/backNavigation';
import { formatRelativeTime } from '../lib/constants';
import {
  deleteCampusNote,
  replyToNoteViaDM,
  subscribeActiveNotes,
  upsertCampusNote,
} from '../services/campuslyService';
import type { CampusNote, EphemeralPrivacy } from '../types/campusly';
import { Avatar } from './Avatar';

const NOTE_EMOJIS = ['☕️', '📚', '🎧', '✨', '🔥', '💻', '🏀', '😴'];
const MAX_NOTE_LENGTH = 60;

interface NotesStripProps {
  onOpenConversation: (conversationId: string) => void;
  onOpenProfile: (uid: string) => void;
}

export function NotesStrip({ onOpenConversation, onOpenProfile }: NotesStripProps) {
  const { profile } = useAuth();
  const [notes, setNotes] = useState<CampusNote[]>([]);
  const [composerOpen, setComposerOpen] = useState(false);
  const [selectedNote, setSelectedNote] = useState<CampusNote | null>(null);

  useEffect(() => {
    const unsub = subscribeActiveNotes(setNotes);
    return unsub;
  }, []);

  const activeNotes = useMemo(() => {
    const now = Date.now();
    return notes.filter((n) => !n.expiresAt || new Date(n.expiresAt).getTime() > now);
  }, [notes]);

  const myNote = activeNotes.find((n) => n.authorId === profile?.uid) || null;
  const peerNotes = activeNotes.filter((n) => n.authorId !== profile?.uid);

  if (!profile) return null;

  return (
    <>
      <div className="px-4 py-3 border-b border-slate-900/[0.06] dark:border-white/[0.07] bg-slate-50/75 dark:bg-white/[0.02]">
        <div className="flex items-end gap-4 overflow-x-auto no-scrollbar pt-7 pb-1">
          {/* Current User's Note Tile */}
          <button
            type="button"
            onClick={() => setComposerOpen(true)}
            className="relative flex flex-col items-center gap-1.5 shrink-0 w-[76px] group cursor-pointer"
          >
            {/* Floating Speech Bubble (left-aligned on first tile so scroll overflow never clips left edge) */}
            <div
              className={`absolute -top-7 left-0 max-w-[96px] px-2.5 py-1 rounded-2xl text-[11px] leading-tight shadow-sm border transition-transform group-hover:-translate-y-0.5 ${
                myNote
                  ? 'bg-white dark:bg-[#1B2436] border-[#F9632B]/30 text-[#121417] dark:text-white font-medium'
                  : 'bg-white/95 dark:bg-[#171E2C] border-slate-900/10 dark:border-white/12 text-slate-500 dark:text-slate-400'
              }`}
            >
              <span className="block truncate">{myNote ? myNote.content : 'Note...'}</span>
              <span className="absolute -bottom-1 left-7 w-2 h-2 rotate-45 bg-inherit border-r border-b border-inherit" />
            </div>

            <div className="relative">
              <Avatar src={profile.avatarUrl} name={profile.displayName} size="lg" />
              <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#2553FF] text-white ring-2 ring-white dark:ring-[#0E1422] flex items-center justify-center">
                <Plus className="w-3 h-3 stroke-[2.5]" />
              </span>
            </div>
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 truncate w-full text-center">
              Your note
            </span>
          </button>

          {/* Classmates' Active Notes */}
          {peerNotes.map((note) => (
            <button
              key={note.id}
              type="button"
              onClick={() => setSelectedNote(note)}
              className="relative flex flex-col items-center gap-1.5 shrink-0 w-[76px] group cursor-pointer"
            >
              <div className="absolute -top-7 left-1/2 -translate-x-1/2 max-w-[96px] px-2.5 py-1 rounded-2xl bg-white dark:bg-[#1B2436] border border-slate-900/10 dark:border-white/12 text-[11px] font-medium text-[#121417] dark:text-white leading-tight shadow-sm transition-transform group-hover:-translate-y-0.5">
                <span className="block truncate">{note.content}</span>
                <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 rotate-45 bg-white dark:bg-[#1B2436] border-r border-b border-slate-900/10 dark:border-white/12" />
              </div>

              <div className="p-[2px] rounded-full ring-2 ring-[#F9632B]/40">
                <Avatar src={note.authorAvatarUrl} name={note.authorDisplayName} size="lg" />
              </div>
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 truncate w-full text-center">
                {note.authorUsername || note.authorDisplayName.split(' ')[0]}
              </span>
            </button>
          ))}
        </div>
      </div>

      {composerOpen && (
        <NoteComposerModal
          existingNote={myNote}
          onClose={() => setComposerOpen(false)}
          onSaved={(saved) => {
            setNotes((prev) => [saved, ...prev.filter((n) => n.authorId !== saved.authorId)]);
            setComposerOpen(false);
          }}
          onDeleted={() => {
            setNotes((prev) => prev.filter((n) => n.authorId !== profile.uid));
            setComposerOpen(false);
          }}
        />
      )}

      {selectedNote && (
        <NoteReplyModal
          note={selectedNote}
          onClose={() => setSelectedNote(null)}
          onOpenProfile={(uid) => {
            setSelectedNote(null);
            onOpenProfile(uid);
          }}
          onReplied={(convId) => {
            setSelectedNote(null);
            onOpenConversation(convId);
          }}
        />
      )}
    </>
  );
}

function NoteComposerModal({
  existingNote,
  onClose,
  onSaved,
  onDeleted,
}: {
  existingNote: CampusNote | null;
  onClose: () => void;
  onSaved: (note: CampusNote) => void;
  onDeleted: () => void;
}) {
  const { profile } = useAuth();
  const [text, setText] = useState(existingNote?.content || '');
  const [privacy, setPrivacy] = useState<EphemeralPrivacy>(
    existingNote?.privacy || (profile?.isPrivate ? 'followers' : 'everyone'),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useBackButtonClose(true, () => {
    if (!busy) onClose();
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  if (!profile || typeof document === 'undefined') return null;

  const remaining = MAX_NOTE_LENGTH - text.length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await upsertCampusNote({ author: profile, content: text, privacy });
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post note.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await deleteCampusNote(profile.uid);
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete note.');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share a campus note"
      onClick={onClose}
      className="fixed inset-0 z-[95] h-[100dvh] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-sm bg-white dark:bg-[#121722] border border-slate-900/10 dark:border-white/12 rounded-t-[28px] sm:rounded-3xl shadow-2xl p-5 pb-sheet-safe sm:pb-5 space-y-4 max-h-[92dvh] overflow-y-auto overscroll-contain-sheet animate-sheet-up"
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto -mt-1" />
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-[#121417] dark:text-white">
              {existingNote ? 'Update your note' : 'Share a note'}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Disappears automatically after 24 hours
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Speech Bubble Preview */}
        <div className="flex flex-col items-center pt-5 pb-1">
          <div className="relative mb-2.5 max-w-[240px] px-4 py-2 rounded-2xl bg-[#F7F6F2] dark:bg-[#1B2436] border border-slate-900/10 dark:border-white/12 text-sm text-center text-[#121417] dark:text-white shadow-xs">
            <span>{text.trim() || 'What’s on your mind right now?'}</span>
            <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 rotate-45 bg-[#F7F6F2] dark:bg-[#1B2436] border-r border-b border-slate-900/10 dark:border-white/12" />
          </div>
          <Avatar src={profile.avatarUrl} name={profile.displayName} size="lg" />
        </div>

        <div className="space-y-2">
          <div className="relative">
            <input
              type="text"
              maxLength={MAX_NOTE_LENGTH}
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, MAX_NOTE_LENGTH))}
              placeholder="Library 3rd floor? Coffee run? ☕️"
              autoFocus
              className="w-full min-h-[44px] pl-3.5 pr-12 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-900/12 dark:border-white/12 bg-[#F7F6F2] dark:bg-[#0D111A] text-[#121417] dark:text-white focus:outline-none focus:border-[#2553FF]"
            />
            <span
              className={`absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[11px] tabular-nums ${
                remaining <= 8 ? 'text-[#F9632B] font-semibold' : 'text-slate-400'
              }`}
            >
              {remaining}
            </span>
          </div>

          <div className="flex items-center justify-between gap-1">
            {NOTE_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() =>
                  setText((prev) => (prev + emoji).slice(0, MAX_NOTE_LENGTH))
                }
                className="min-w-[36px] min-h-[40px] flex-1 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-base flex items-center justify-center transition-transform active:scale-90 cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPrivacy('everyone')}
            className={`flex-1 min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
              privacy === 'everyone'
                ? 'border-[#2553FF] bg-[#EEF2FF] dark:bg-[#1A2542] text-[#2553FF] dark:text-[#6E92FF]'
                : 'border-slate-900/10 dark:border-white/10 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Everyone</span>
          </button>
          <button
            type="button"
            onClick={() => setPrivacy('followers')}
            className={`flex-1 min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
              privacy === 'followers'
                ? 'border-[#2553FF] bg-[#EEF2FF] dark:bg-[#1A2542] text-[#2553FF] dark:text-[#6E92FF]'
                : 'border-slate-900/10 dark:border-white/10 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Followers</span>
          </button>
        </div>

        {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

        <div className="flex items-center gap-2">
          {existingNote && (
            <button
              type="button"
              onClick={handleDelete}
              disabled={busy}
              className="min-h-[44px] px-3.5 rounded-xl border border-rose-500/25 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Delete</span>
            </button>
          )}
          <button
            type="submit"
            disabled={!text.trim() || busy}
            className="flex-1 min-h-[44px] rounded-xl campus-btn-primary text-sm font-semibold disabled:opacity-45 cursor-pointer"
          >
            {busy ? 'Sharing...' : existingNote ? 'Update note' : 'Share note'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

function NoteReplyModal({
  note,
  onClose,
  onOpenProfile,
  onReplied,
}: {
  note: CampusNote;
  onClose: () => void;
  onOpenProfile: (uid: string) => void;
  onReplied: (convId: string) => void;
}) {
  const { profile } = useAuth();
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useBackButtonClose(true, () => {
    if (!sending) onClose();
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sending, onClose]);

  if (!profile || typeof document === 'undefined') return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reply.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      const convId = await replyToNoteViaDM(note, profile, reply);
      onReplied(convId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setSending(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Reply to ${note.authorDisplayName}'s note`}
      onClick={onClose}
      className="fixed inset-0 z-[95] h-[100dvh] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-sm bg-white dark:bg-[#121722] border border-slate-900/10 dark:border-white/12 rounded-t-[28px] sm:rounded-3xl shadow-2xl p-5 pb-sheet-safe sm:pb-5 space-y-4 max-h-[90dvh] overflow-y-auto overscroll-contain-sheet animate-sheet-up"
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto -mt-1" />
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onOpenProfile(note.authorId)}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
          >
            <Avatar src={note.authorAvatarUrl} name={note.authorDisplayName} size="sm" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#121417] dark:text-white truncate">
                {note.authorDisplayName}
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                @{note.authorUsername} · {formatRelativeTime(note.createdAt)}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] rounded-xl flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-2xl bg-[#F7F6F2] dark:bg-[#1B2436] border border-slate-900/8 dark:border-white/10 p-4 text-center">
          <p className="text-base font-medium text-[#121417] dark:text-white leading-snug">
            “{note.content}”
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            placeholder={`Reply to @${note.authorUsername}...`}
            autoFocus
            className="flex-1 min-h-[44px] px-3.5 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-900/12 dark:border-white/12 bg-[#F7F6F2] dark:bg-[#0D111A] text-[#121417] dark:text-white focus:outline-none focus:border-[#2553FF]"
          />
          <button
            type="submit"
            disabled={!reply.trim() || sending}
            aria-label="Send note reply"
            className="min-h-[44px] min-w-[46px] rounded-xl campus-btn-primary flex items-center justify-center disabled:opacity-45 cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
        {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
      </form>
    </div>,
    document.body,
  );
}
