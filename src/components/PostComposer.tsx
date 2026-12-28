import React, { useEffect, useState } from 'react';
import { BarChart3, Image as ImageIcon, Link2, Plus, Send, Upload, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMentionInput } from '../hooks/useMentionInput';
import { isSafeUrl } from '../lib/constants';
import { recordLoopAction } from '../lib/retentionLoop';
import { cleanupDiscardedMediaUrl, createPost, uploadMediaFile } from '../services/campuslyService';
import type { FeedScope, Post, PostType } from '../types/campusly';
import { Avatar } from './Avatar';
import { MentionAutocomplete } from './MentionAutocomplete';

interface PostComposerProps {
  defaultScope?: FeedScope;
  communityId?: string | null;
  communityName?: string | null;
  prefill?: { text: string; nonce: number } | null;
  onPostCreated?: (post: Post) => void;
}

export function PostComposer({
  defaultScope = 'public',
  communityId = null,
  communityName = null,
  prefill = null,
  onPostCreated,
}: PostComposerProps) {
  const { profile, privateSettings } = useAuth();
  const [content, setContent] = useState('');
  const [feedScope, setFeedScope] = useState<FeedScope>(communityId ? 'community' : defaultScope);
  const [mode, setMode] = useState<PostType>('text');
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [imageInput, setImageInput] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mention = useMentionInput({ value: content, onChange: setContent });

  useEffect(() => {
    if (!prefill?.text) return undefined;
    setContent(prefill.text);
    setMode('text');
    const t = window.setTimeout(() => {
      mention.inputRef.current?.focus();
    }, 120);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill?.nonce]);

  if (!profile) return null;

  const handleAddImageUrl = () => {
    const trimmed = imageInput.trim();
    if (!isSafeUrl(trimmed)) {
      setError('Enter a valid http(s) image URL.');
      return;
    }
    if (imageUrls.length >= 4) return;
    setImageUrls((prev) => [...prev, trimmed]);
    setImageInput('');
    setError(null);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || imageUrls.length >= 4) return;
    setUploading(true);
    setError(null);
    try {
      const url = await uploadMediaFile(profile.uid, 'posts', file);
      setImageUrls((prev) => [...prev, url].slice(0, 4));
      setMode('image');
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} (You can also paste an image URL above.)`
          : 'Upload failed. Try pasting an image URL instead.',
      );
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim() || submitting) return;
    setError(null);

    if (mode === 'link' && linkUrl.trim() && !isSafeUrl(linkUrl)) {
      setError('Link URL must begin with http:// or https://');
      return;
    }
    if (mode === 'poll') {
      const validOpts = pollOptions.filter((o) => o.trim().length > 0);
      if (validOpts.length < 2) {
        setError('Polls require at least 2 options.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const effectiveType: PostType =
        mode === 'image' && imageUrls.length === 0 ? 'text' : mode;
      const created = await createPost({
        author: profile,
        feedScope: communityId ? 'community' : feedScope,
        type: effectiveType,
        content,
        imageUrls: effectiveType === 'image' ? imageUrls : [],
        linkUrl: effectiveType === 'link' ? linkUrl : '',
        linkTitle: effectiveType === 'link' ? linkTitle : '',
        pollOptions: effectiveType === 'poll' ? pollOptions : [],
        communityId,
        communityName,
        mentions: mention.mentions,
      });
      setContent('');
      mention.resetMentions();
      setMode('text');
      setImageUrls([]);
      setLinkUrl('');
      setLinkTitle('');
      setPollOptions(['', '']);
      recordLoopAction(profile.uid, 'post');
      onPostCreated?.(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish post.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="campus-card rounded-[26px] p-4 sm:p-5 space-y-3.5 focus-within:border-indigo-500/40 focus-within:ring-2 focus-within:ring-indigo-500/15 transition-all"
    >
      <div className="flex items-start gap-3">
        <Avatar src={profile.avatarUrl} name={profile.displayName} size="md" />
        <div className="flex-1 min-w-0 relative">
          <textarea
            ref={(el) => {
              mention.inputRef.current = el;
            }}
            rows={2}
            maxLength={2000}
            value={content}
            onChange={mention.handleChange}
            onClick={mention.handleSelectOrClick}
            onKeyUp={mention.handleSelectOrClick}
            onKeyDown={(e) => {
              mention.handleKeyDown(e);
            }}
            placeholder={
              communityName
                ? `Share something with ${communityName}... (type @ to mention)`
                : "What's happening on campus today? (type @ to mention)"
            }
            className="w-full bg-transparent text-[15px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none resize-none leading-relaxed"
          />
          <MentionAutocomplete
            range={mention.range}
            currentUid={profile.uid}
            blockedIds={privateSettings?.blockedUserIds}
            selectedIndex={mention.selectedIndex}
            onSelectIndexChange={mention.setSelectedIndex}
            onCandidatesChange={mention.setCandidates}
            onSelect={mention.pickCandidate}
          />
        </div>
      </div>

      {/* Mode-specific sub-editors */}
      {mode === 'image' && (
        <div className="pl-0 sm:pl-13 space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="url"
              value={imageInput}
              onChange={(e) => setImageInput(e.target.value)}
              placeholder="Paste image URL (up to 4 photos)"
              className="flex-1 min-w-[180px] px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
            />
            <button
              type="button"
              onClick={handleAddImageUrl}
              className="min-h-[42px] sm:min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 cursor-pointer"
            >
              Add URL
            </button>
            <label className="min-h-[42px] sm:min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? 'Uploading...' : 'Upload'}</span>
              <input type="file" accept="image/*" onChange={handleFileUpload} className="hidden" />
            </label>
          </div>

          {imageUrls.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {imageUrls.map((url, idx) => (
                <div key={`${url}_${idx}`} className="relative aspect-square rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800">
                  <img src={url} alt={`Attachment ${idx + 1}`} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => {
                      setImageUrls((prev) => prev.filter((_, i) => i !== idx));
                      void cleanupDiscardedMediaUrl(url);
                    }}
                    aria-label="Remove image"
                    className="absolute top-1.5 right-1.5 w-8 h-8 sm:w-6 sm:h-6 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {mode === 'link' && (
        <div className="pl-0 sm:pl-13 grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <input
            type="url"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="https://article-or-project.edu"
            className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-[16px] sm:text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
          />
          <input
            type="text"
            maxLength={160}
            value={linkTitle}
            onChange={(e) => setLinkTitle(e.target.value)}
            placeholder="Link headline (optional)"
            className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-[16px] sm:text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
          />
        </div>
      )}

      {mode === 'poll' && (
        <div className="pl-0 sm:pl-13 space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          {pollOptions.map((opt, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <input
                type="text"
                maxLength={80}
                value={opt}
                onChange={(e) =>
                  setPollOptions((prev) => prev.map((val, i) => (i === idx ? e.target.value : val)))
                }
                placeholder={`Option ${idx + 1}`}
                className="flex-1 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-[16px] sm:text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
              />
              {pollOptions.length > 2 && (
                <button
                  type="button"
                  onClick={() => setPollOptions((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label="Remove poll option"
                  className="min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
          {pollOptions.length < 6 && (
            <button
              type="button"
              onClick={() => setPollOptions((prev) => [...prev, ''])}
              className="min-h-[40px] sm:min-h-0 px-1 text-xs font-medium text-blue-700 dark:text-blue-400 flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add poll option
            </button>
          )}
        </div>
      )}

      {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-900/[0.06] dark:border-white/[0.07]">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMode((m) => (m === 'image' ? 'text' : 'image'))}
            className={`min-h-[44px] sm:min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              mode === 'image'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-indigo-50/80 dark:bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-500/20'
            }`}
          >
            <ImageIcon className="w-4 h-4" />
            <span>Photos</span>
          </button>
          <button
            type="button"
            onClick={() => setMode((m) => (m === 'link' ? 'text' : 'link'))}
            className={`min-h-[44px] sm:min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              mode === 'link'
                ? 'bg-sky-600 text-white shadow-xs'
                : 'bg-sky-50/80 dark:bg-sky-500/12 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-500/20'
            }`}
          >
            <Link2 className="w-4 h-4" />
            <span>Link</span>
          </button>
          <button
            type="button"
            onClick={() => setMode((m) => (m === 'poll' ? 'text' : 'poll'))}
            className={`min-h-[44px] sm:min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              mode === 'poll'
                ? 'bg-[#FF5C35] text-white shadow-xs'
                : 'bg-[#FFF2ED] dark:bg-[#FF5C35]/15 text-[#D9431F] dark:text-[#FF8A6B] hover:bg-[#FFE4DA] dark:hover:bg-[#FF5C35]/22'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            <span>Poll</span>
          </button>
        </div>

        <div className="flex items-center gap-2 ml-auto">
          {!communityId && (
            <select
              value={feedScope}
              onChange={(e) => setFeedScope(e.target.value as FeedScope)}
              aria-label="Post audience"
              className="min-h-[44px] sm:min-h-[38px] px-2.5 sm:px-3 py-1 text-xs font-semibold rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F5F7FB] dark:bg-[#171E30] text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <option value="public">Everyone</option>
              <option value="campus">My Campus</option>
            </select>
          )}

          <button
            type="submit"
            disabled={!content.trim() || submitting}
            className="min-h-[44px] sm:min-h-[38px] px-4 py-1.5 rounded-xl campus-btn-primary text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{submitting ? 'Posting...' : 'Post'}</span>
          </button>
        </div>
      </div>
    </form>
  );
}
