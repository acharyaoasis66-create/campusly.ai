import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FileText,
  HelpCircle,
  MessageSquare,
  Plus,
  Search,
  Send,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMentionInput } from '../hooks/useMentionInput';
import { useBackButtonClose } from '../lib/backNavigation';
import { formatRelativeTime, isSafeUrl } from '../lib/constants';
import {
  acceptStudyAnswer,
  addStudyAnswer,
  addStudyQuestion,
  addStudyResource,
  createStudySpace,
  subscribeStudyAnswers,
  subscribeStudyQuestions,
  subscribeStudyResources,
  subscribeStudyRoomMessages,
  subscribeStudySpaces,
  sendStudyRoomMessage,
} from '../services/campuslyService';
import type {
  StudyAnswer,
  StudyQuestion,
  StudyResource,
  StudyRoomMessage,
  StudySpace,
} from '../types/campusly';
import { MentionAutocomplete } from './MentionAutocomplete';
import { MentionText } from './MentionText';

interface StudyViewProps {
  initialSpaceId?: string | null;
  onClearInitialSpace?: () => void;
  onOpenProfile?: (uid: string) => void;
}

const SUBJECT_ACCENTS = [
  'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400',
  'bg-violet-500/12 text-violet-600 dark:text-violet-400',
  'bg-[#FF5C35]/12 text-[#FF5C35] dark:text-[#FF7A56]',
  'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
  'bg-sky-500/12 text-sky-600 dark:text-sky-400',
] as const;

function getSubjectAccent(subject: string): string {
  let hash = 0;
  for (let i = 0; i < subject.length; i += 1) {
    hash = (hash * 31 + subject.charCodeAt(i)) >>> 0;
  }
  return SUBJECT_ACCENTS[hash % SUBJECT_ACCENTS.length];
}

export function StudyView({
  initialSpaceId = null,
  onClearInitialSpace,
  onOpenProfile,
}: StudyViewProps = {}) {
  const { profile, privateSettings } = useAuth();
  const [spaces, setSpaces] = useState<StudySpace[]>([]);
  const [selectedSpaceId, setSelectedSpaceId] = useState<string | null>(initialSpaceId);
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const [newSpace, setNewSpace] = useState({
    subject: '',
    courseCode: '',
    title: '',
    description: '',
  });

  // Active space tabs
  const [spaceTab, setSpaceTab] = useState<'resources' | 'qa' | 'room'>('resources');
  const [resources, setResources] = useState<StudyResource[]>([]);
  const [questions, setQuestions] = useState<StudyQuestion[]>([]);
  const [roomMessages, setRoomMessages] = useState<StudyRoomMessage[]>([]);

  // Resource form
  const [resFormOpen, setResFormOpen] = useState(false);
  const [resForm, setResForm] = useState({
    title: '',
    description: '',
    type: 'notes' as StudyResource['type'],
    topic: '',
    url: '',
  });

  // Question form
  const [qFormOpen, setQFormOpen] = useState(false);
  const [qTitle, setQTitle] = useState('');
  const [qBody, setQBody] = useState('');
  const [activeQuestion, setActiveQuestion] = useState<StudyQuestion | null>(null);
  const [answers, setAnswers] = useState<StudyAnswer[]>([]);
  const [answerDraft, setAnswerDraft] = useState('');

  // Discussion room input
  const [roomDraft, setRoomDraft] = useState('');
  const roomMention = useMentionInput({ value: roomDraft, onChange: setRoomDraft });
  const [creatingSpace, setCreatingSpace] = useState(false);
  const [submittingResource, setSubmittingResource] = useState(false);
  const [submittingQuestion, setSubmittingQuestion] = useState(false);
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [acceptingAnswerId, setAcceptingAnswerId] = useState<string | null>(null);
  const [sendingRoomMsg, setSendingRoomMsg] = useState(false);
  const [spaceFormError, setSpaceFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useBackButtonClose(createOpen, () => {
    if (!creatingSpace) setCreateOpen(false);
  });

  useEffect(() => {
    if (!createOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !creatingSpace) {
        setCreateOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [createOpen, creatingSpace]);

  useEffect(() => {
    if (initialSpaceId) {
      setSelectedSpaceId(initialSpaceId);
      setSpaceTab('room');
      onClearInitialSpace?.();
    }
  }, [initialSpaceId, onClearInitialSpace]);

  useEffect(() => {
    return subscribeStudySpaces(setSpaces);
  }, []);

  const activeSpace = spaces.find((s) => s.id === selectedSpaceId) || null;

  useEffect(() => {
    setResFormOpen(false);
    setQFormOpen(false);
    setActionError(null);
    setActiveQuestion(null);
    if (!selectedSpaceId) return;
    const u1 = subscribeStudyResources(selectedSpaceId, setResources);
    const u2 = subscribeStudyQuestions(selectedSpaceId, setQuestions);
    const u3 = subscribeStudyRoomMessages(selectedSpaceId, setRoomMessages);
    return () => {
      u1();
      u2();
      u3();
    };
  }, [selectedSpaceId]);

  useEffect(() => {
    if (!selectedSpaceId || !activeQuestion) {
      setAnswers([]);
      return;
    }
    return subscribeStudyAnswers(selectedSpaceId, activeQuestion.id, setAnswers);
  }, [selectedSpaceId, activeQuestion]);

  if (!profile) return null;

  const handleCreateSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingSpace) return;
    if (newSpace.subject.trim().length < 2 || newSpace.title.trim().length < 2) {
      setSpaceFormError('Subject and title must each be at least 2 characters.');
      return;
    }
    setCreatingSpace(true);
    setSpaceFormError(null);
    try {
      const id = await createStudySpace({ creator: profile, ...newSpace });
      setCreateOpen(false);
      setNewSpace({ subject: '', courseCode: '', title: '', description: '' });
      setSelectedSpaceId(id);
    } catch (err) {
      setSpaceFormError(err instanceof Error ? err.message : 'Unable to create study space.');
    } finally {
      setCreatingSpace(false);
    }
  };

  if (activeSpace) {
    return (
      <div className="space-y-5">
        <button
          type="button"
          onClick={() => {
            setSelectedSpaceId(null);
            setActiveQuestion(null);
          }}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>All study spaces</span>
        </button>

        <div className="campus-card rounded-[26px] p-5 sm:p-6 space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                {activeSpace.courseCode ? `${activeSpace.courseCode} · ` : ''}
                {activeSpace.subject}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0F172A] dark:text-white tracking-tight mt-0.5">
                {activeSpace.title}
              </h1>
            </div>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{activeSpace.description}</p>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EEF1F7] dark:bg-[#0B0F1A] rounded-2xl w-fit border border-slate-900/[0.05] dark:border-white/[0.07]">
            <button
              type="button"
              onClick={() => setSpaceTab('resources')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                spaceTab === 'resources'
                  ? 'bg-white dark:bg-[#1A2236] text-[#0F172A] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Notes & Resources ({resources.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSpaceTab('qa')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                spaceTab === 'qa'
                  ? 'bg-white dark:bg-[#1A2236] text-[#0F172A] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Q&A ({questions.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSpaceTab('room')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                spaceTab === 'room'
                  ? 'bg-white dark:bg-[#1A2236] text-[#0F172A] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Discussion Room</span>
            </button>
          </div>

          {actionError && <p className="text-xs text-rose-600">{actionError}</p>}
        </div>

        {/* Resources Tab */}
        {spaceTab === 'resources' && (
          <div className="space-y-4">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setResFormOpen((o) => !o)}
                className="campus-btn-primary px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Share study resource</span>
              </button>
            </div>

            {resFormOpen && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (submittingResource) return;
                  setActionError(null);
                  if (resForm.title.trim().length < 2) {
                    setActionError('Resource title must be at least 2 characters.');
                    return;
                  }
                  if (resForm.url.trim() && !isSafeUrl(resForm.url.trim())) {
                    setActionError('Please enter a valid https:// link or leave the URL blank.');
                    return;
                  }
                  setSubmittingResource(true);
                  try {
                    await addStudyResource(activeSpace.id, profile, resForm);
                    setResForm({ title: '', description: '', type: 'notes', topic: '', url: '' });
                    setResFormOpen(false);
                  } catch (err) {
                    setActionError(
                      err instanceof Error ? err.message : 'Unable to share study resource.',
                    );
                  } finally {
                    setSubmittingResource(false);
                  }
                }}
                className="campus-card rounded-3xl p-5 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    required
                    minLength={2}
                    value={resForm.title}
                    onChange={(e) => setResForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="Resource title (e.g. Week 4 Lecture Notes)"
                    className="px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
                  />
                  <select
                    value={resForm.type}
                    onChange={(e) =>
                      setResForm((f) => ({ ...f, type: e.target.value as StudyResource['type'] }))
                    }
                    className="px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
                  >
                    <option value="notes">Class Notes</option>
                    <option value="guide">Study Guide</option>
                    <option value="past_paper">Practice / Past Paper</option>
                    <option value="link">External Reference</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    value={resForm.topic}
                    onChange={(e) => setResForm((f) => ({ ...f, topic: e.target.value }))}
                    placeholder="Topic (e.g. Dynamic Programming)"
                    className="px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
                  />
                  <input
                    type="url"
                    value={resForm.url}
                    onChange={(e) => setResForm((f) => ({ ...f, url: e.target.value }))}
                    placeholder="Document or Drive link (optional)"
                    className="px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
                  />
                </div>
                <textarea
                  rows={2}
                  value={resForm.description}
                  onChange={(e) => setResForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Summary or key takeaways..."
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={submittingResource}
                    onClick={() => setResFormOpen(false)}
                    className="px-3.5 py-2 text-xs font-medium rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] hover:bg-slate-50 dark:hover:bg-slate-800/60 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingResource}
                    className="campus-btn-primary px-4 py-2 text-xs font-semibold rounded-xl disabled:opacity-50"
                  >
                    {submittingResource ? 'Sharing...' : 'Share'}
                  </button>
                </div>
              </form>
            )}

            {resources.length === 0 ? (
              <div className="campus-card rounded-3xl p-8 text-center text-sm text-slate-500">
                No study resources shared yet. Upload or link helpful notes for your peers!
              </div>
            ) : (
              <div className="space-y-3">
                {resources.map((r) => (
                  <div
                    key={r.id}
                    className="campus-card rounded-3xl p-4 sm:p-5 flex items-start justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs text-slate-500 capitalize">
                        <span className="font-semibold text-[#2553FF] dark:text-[#6E92FF]">
                          {r.type.replace('_', ' ')}
                        </span>
                        {r.topic ? ` · ${r.topic}` : ''} · Shared by {r.authorName}
                      </p>
                      <h3 className="text-sm font-bold text-[#121417] dark:text-white">
                        {r.title}
                      </h3>
                      {r.description && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{r.description}</p>
                      )}
                    </div>
                    {isSafeUrl(r.url) && (
                      <a
                        href={r.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 px-3 py-1.5 rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] text-xs font-semibold flex items-center gap-1 hover:border-[#2553FF] hover:text-[#2553FF] dark:hover:text-[#6E92FF] transition-colors"
                      >
                        <span>Open</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Academic Q&A Tab */}
        {spaceTab === 'qa' && (
          <div className="space-y-4">
            {activeQuestion ? (
              <div className="campus-card rounded-3xl p-5 sm:p-6 space-y-4">
                <button
                  type="button"
                  onClick={() => setActiveQuestion(null)}
                  className="text-xs font-semibold text-[#2553FF] dark:text-[#6E92FF] hover:underline"
                >
                  ← Back to questions
                </button>
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span>Asked by {activeQuestion.authorName}</span>
                    <span>·</span>
                    <span>{formatRelativeTime(activeQuestion.createdAt)}</span>
                    {activeQuestion.resolved && (
                      <>
                        <span>·</span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          Resolved
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="font-display text-lg font-bold text-[#121417] dark:text-white mt-1">
                    {activeQuestion.title}
                  </h3>
                  <p className="text-sm text-slate-700 dark:text-slate-300 mt-2 whitespace-pre-wrap leading-relaxed">
                    {activeQuestion.body}
                  </p>
                </div>

                <div className="border-t border-[#ECEAE3] dark:border-[#1E2433] pt-4 space-y-3">
                  <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                    Peer Answers ({answers.length})
                  </h4>
                  {answers.map((ans) => (
                    <div
                      key={ans.id}
                      className={`p-3.5 rounded-2xl border ${
                        ans.isAccepted
                          ? 'border-emerald-500/60 bg-emerald-50/40 dark:bg-emerald-950/20'
                          : 'border-[#ECEAE3] dark:border-[#1E2433] bg-[#F7F6F2] dark:bg-[#0D111A]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {ans.authorName}
                        </span>
                        <div className="flex items-center gap-2">
                          {ans.isAccepted ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Accepted
                            </span>
                          ) : (
                            activeQuestion.authorId === profile.uid && (
                              <button
                                type="button"
                                disabled={acceptingAnswerId === ans.id}
                                onClick={async () => {
                                  if (acceptingAnswerId) return;
                                  setAcceptingAnswerId(ans.id);
                                  setActionError(null);
                                  try {
                                    await acceptStudyAnswer(
                                      activeSpace.id,
                                      activeQuestion.id,
                                      ans.id,
                                    );
                                  } catch (err) {
                                    setActionError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Unable to mark accepted.',
                                    );
                                  } finally {
                                    setAcceptingAnswerId(null);
                                  }
                                }}
                                className="text-blue-700 dark:text-blue-400 hover:underline font-medium disabled:opacity-50"
                              >
                                Mark accepted
                              </button>
                            )
                          )}
                        </div>
                      </div>
                      <p className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                        <MentionText text={ans.body} onOpenProfile={onOpenProfile} />
                      </p>
                    </div>
                  ))}

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (submittingAnswer) return;
                      if (answerDraft.trim().length < 2) {
                        setActionError('Answer must be at least 2 characters.');
                        return;
                      }
                      setSubmittingAnswer(true);
                      setActionError(null);
                      try {
                        await addStudyAnswer(
                          activeSpace.id,
                          activeQuestion.id,
                          profile,
                          answerDraft,
                        );
                        setAnswerDraft('');
                      } catch (err) {
                        setActionError(
                          err instanceof Error ? err.message : 'Unable to post answer.',
                        );
                      } finally {
                        setSubmittingAnswer(false);
                      }
                    }}
                    className="space-y-2 pt-2"
                  >
                    <textarea
                      rows={2}
                      required
                      minLength={2}
                      value={answerDraft}
                      onChange={(e) => setAnswerDraft(e.target.value)}
                      placeholder="Write a helpful explanation..."
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={submittingAnswer}
                        className="campus-btn-primary px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
                      >
                        {submittingAnswer ? 'Posting...' : 'Post answer'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            ) : (
              <>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setQFormOpen((o) => !o)}
                    className="campus-btn-primary px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Ask a question</span>
                  </button>
                </div>

                {qFormOpen && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (submittingQuestion) return;
                      setSubmittingQuestion(true);
                      setActionError(null);
                      try {
                        await addStudyQuestion(activeSpace.id, profile, qTitle, qBody);
                        setQTitle('');
                        setQBody('');
                        setQFormOpen(false);
                      } catch (err) {
                        setActionError(
                          err instanceof Error ? err.message : 'Unable to post question.',
                        );
                      } finally {
                        setSubmittingQuestion(false);
                      }
                    }}
                    className="campus-card rounded-3xl p-5 space-y-3"
                  >
                    <input
                      required
                      minLength={4}
                      value={qTitle}
                      onChange={(e) => setQTitle(e.target.value)}
                      placeholder="Question headline"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
                    />
                    <textarea
                      required
                      minLength={4}
                      rows={3}
                      value={qBody}
                      onChange={(e) => setQBody(e.target.value)}
                      placeholder="Describe what you've tried or where you got stuck..."
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={submittingQuestion}
                        onClick={() => setQFormOpen(false)}
                        className="px-3.5 py-2 text-xs font-medium rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] hover:bg-slate-50 dark:hover:bg-slate-800/60 disabled:opacity-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submittingQuestion}
                        className="campus-btn-primary px-4 py-2 text-xs font-semibold rounded-xl disabled:opacity-50"
                      >
                        {submittingQuestion ? 'Posting...' : 'Post question'}
                      </button>
                    </div>
                  </form>
                )}

                {questions.length === 0 ? (
                  <div className="campus-card rounded-3xl p-8 text-center text-sm text-slate-500">
                    No questions asked yet. Post a problem set question for peers to help!
                  </div>
                ) : (
                  <div className="space-y-3">
                    {questions.map((q) => (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => setActiveQuestion(q)}
                        className="w-full campus-card-interactive rounded-3xl p-4 sm:p-5 text-left space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                          <span>
                            {q.authorName} · {formatRelativeTime(q.createdAt)}
                          </span>
                          <span className="tabular-nums font-medium">
                            {q.resolved ? (
                              <span className="text-emerald-600 dark:text-emerald-400">Resolved · </span>
                            ) : null}
                            {q.answersCount} {q.answersCount === 1 ? 'answer' : 'answers'}
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-[#121417] dark:text-white">
                          {q.title}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                          {q.body}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Live Discussion Room */}
        {spaceTab === 'room' && (
          <div className="campus-card rounded-3xl overflow-hidden flex flex-col h-[min(64dvh,520px)] lg:h-[min(70dvh,640px)] min-h-[340px]">
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {roomMessages.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-12">
                  Live study room is open. Say hi and share what you are working on!
                </p>
              ) : (
                roomMessages.map((m) => (
                  <div key={m.id} className="space-y-0.5">
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => onOpenProfile?.(m.authorId)}
                        className="font-semibold text-slate-900 dark:text-slate-100 hover:underline cursor-pointer"
                      >
                        {m.authorName}
                      </button>
                      <span className="text-[11px] text-slate-400">
                        {formatRelativeTime(m.createdAt)}
                      </span>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-300">
                      <MentionText
                        text={m.text}
                        mentions={m.mentions}
                        onOpenProfile={onOpenProfile}
                      />
                    </p>
                  </div>
                ))
              )}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (sendingRoomMsg || !roomDraft.trim()) return;
                setSendingRoomMsg(true);
                const text = roomDraft.trim();
                const pickedMentions = [...roomMention.mentions];
                setRoomDraft('');
                roomMention.resetMentions();
                setActionError(null);
                try {
                  await sendStudyRoomMessage(activeSpace.id, profile, text, {
                    mentions: pickedMentions,
                    spaceTitle: activeSpace.title,
                  });
                } catch (err) {
                  setRoomDraft(text);
                  setActionError(
                    err instanceof Error ? err.message : 'Unable to send room message.',
                  );
                } finally {
                  setSendingRoomMsg(false);
                }
              }}
              className="p-3 border-t border-[#ECEAE3] dark:border-[#1E2433] flex items-center gap-2 relative"
            >
              <div className="flex-1 relative min-w-0">
                <input
                  ref={(el) => {
                    roomMention.inputRef.current = el;
                  }}
                  value={roomDraft}
                  onChange={roomMention.handleChange}
                  onClick={roomMention.handleSelectOrClick}
                  onKeyUp={roomMention.handleSelectOrClick}
                  onKeyDown={(e) => {
                    roomMention.handleKeyDown(e);
                  }}
                  placeholder="Message the study room... (type @ to mention)"
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
                />
                <MentionAutocomplete
                  range={roomMention.range}
                  currentUid={profile.uid}
                  blockedIds={privateSettings?.blockedUserIds}
                  placement="top"
                  selectedIndex={roomMention.selectedIndex}
                  onSelectIndexChange={roomMention.setSelectedIndex}
                  onCandidatesChange={roomMention.setCandidates}
                  onSelect={roomMention.pickCandidate}
                />
              </div>
              <button
                type="submit"
                disabled={sendingRoomMsg || !roomDraft.trim()}
                className="campus-btn-primary min-h-[42px] px-4 rounded-xl text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>Send</span>
              </button>
            </form>
          </div>
        )}
      </div>
    );
  }

  const filteredSpaces = spaces.filter((s) => {
    const q = search.toLowerCase();
    return (
      !q ||
      s.title.toLowerCase().includes(q) ||
      s.subject.toLowerCase().includes(q) ||
      s.courseCode.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-[30px] font-bold text-[#0F172A] dark:text-white tracking-tight leading-tight">
            Study Spaces
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Subject rooms for notes, peer Q&A, and live study sessions—without formal LMS clutter.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="campus-btn-primary min-h-[42px] px-4 py-2 rounded-2xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>New study space</span>
        </button>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by subject, course code (e.g. CS 261), or topic..."
          className="w-full min-h-[46px] pl-11 pr-4 py-2 text-sm rounded-2xl border border-slate-900/[0.08] dark:border-white/[0.09] bg-white/90 dark:bg-[#101522]/90 backdrop-blur-md shadow-xs focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all"
        />
      </div>

      {filteredSpaces.length === 0 ? (
        <div className="campus-card rounded-[26px] p-10 text-center space-y-2">
          <BookOpen className="w-6 h-6 text-indigo-400 mx-auto" />
          <p className="font-display text-base font-bold text-[#0F172A] dark:text-white">No study spaces yet</p>
          <p className="text-xs text-slate-500">
            Create a space for your next midterm, lab, or study group.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {filteredSpaces.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSelectedSpaceId(s.id)}
              className="campus-card campus-card-interactive rounded-[26px] p-5 text-left space-y-2.5 cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${getSubjectAccent(s.subject)}`}>
                  <BookOpen className="w-4 h-4" />
                </div>
                <p className="text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-400 truncate">
                  {s.courseCode ? `${s.courseCode} · ` : ''}
                  {s.subject}
                </p>
              </div>
              <h3 className="font-display text-base font-bold text-[#0F172A] dark:text-white">
                {s.title}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                {s.description}
              </p>
              <p className="text-[11px] text-slate-500 pt-1">Started by {s.creatorName}</p>
            </button>
          ))}
        </div>
      )}

      {createOpen && (
        <div
          onClick={() => {
            if (!creatingSpace) setCreateOpen(false);
          }}
          className="fixed inset-0 z-50 h-[100dvh] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleCreateSpace}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md campus-card rounded-t-[28px] sm:rounded-3xl p-5 sm:p-6 pb-sheet-safe sm:pb-6 space-y-4 max-h-[92dvh] overflow-y-auto overscroll-contain-sheet animate-sheet-up"
          >
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto -mt-1" />
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-lg font-bold text-[#121417] dark:text-white">
                New Study Space
              </h3>
              <button
                type="button"
                disabled={creatingSpace}
                onClick={() => setCreateOpen(false)}
                aria-label="Close modal"
                className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {spaceFormError && <p className="text-xs text-rose-600">{spaceFormError}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                minLength={2}
                value={newSpace.subject}
                onChange={(e) => setNewSpace((s) => ({ ...s, subject: e.target.value }))}
                placeholder="Subject (e.g. Calculus)"
                className="w-full min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
              />
              <input
                value={newSpace.courseCode}
                onChange={(e) => setNewSpace((s) => ({ ...s, courseCode: e.target.value }))}
                placeholder="Course Code (MATH 201)"
                className="w-full min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
              />
            </div>
            <input
              required
              minLength={2}
              value={newSpace.title}
              onChange={(e) => setNewSpace((s) => ({ ...s, title: e.target.value }))}
              placeholder="Study Space Title"
              className="w-full min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
            />
            <textarea
              rows={3}
              value={newSpace.description}
              onChange={(e) => setNewSpace((s) => ({ ...s, description: e.target.value }))}
              placeholder="What topics or exams is this group focusing on?"
              className="w-full px-3.5 py-2.5 text-[16px] sm:text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={creatingSpace}
                onClick={() => setCreateOpen(false)}
                className="min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-medium rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingSpace}
                className="campus-btn-primary min-h-[44px] sm:min-h-[38px] px-5 py-2 text-xs font-semibold rounded-xl disabled:opacity-50 cursor-pointer"
              >
                {creatingSpace ? 'Creating...' : 'Create space'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
