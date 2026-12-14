import React, { useEffect, useState } from 'react';
import { Calendar, Check, MapPin, Plus, Users, Video, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  createCampusEvent,
  getUserEventRsvp,
  subscribeEvents,
  toggleEventRsvp,
} from '../services/firestoreService';
import type { CampusEvent } from '../types/campusly';

export function EventsView() {
  const { profile } = useAuth();
  const [events, setEvents] = useState<CampusEvent[]>([]);
  const [rsvpMap, setRsvpMap] = useState<Record<string, boolean>>({});
  const [createOpen, setCreateOpen] = useState(false);

  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const defaultStart = () => new Date(Date.now() + 86400000).toISOString().slice(0, 16);

  const [form, setForm] = useState({
    title: '',
    description: '',
    category: 'Social & Academic',
    college: profile?.college || '',
    location: '',
    isVirtual: false,
    startsAt: defaultStart(),
    endsAt: '',
  });

  useEffect(() => {
    return subscribeEvents(setEvents);
  }, []);

  useEffect(() => {
    if (!profile || events.length === 0) return;
    let active = true;
    Promise.all(
      events.map(async (evt) => {
        const r = await getUserEventRsvp(evt.id, profile.uid);
        return [evt.id, Boolean(r)] as const;
      }),
    ).then((entries) => {
      if (active) setRsvpMap(Object.fromEntries(entries));
    });
    return () => {
      active = false;
    };
  }, [events, profile]);

  if (!profile) return null;

  const handleRsvp = async (evt: CampusEvent) => {
    const currently = Boolean(rsvpMap[evt.id]);
    setActionError(null);
    setRsvpMap((prev) => ({ ...prev, [evt.id]: !currently }));
    setEvents((prev) =>
      prev.map((item) =>
        item.id === evt.id
          ? { ...item, rsvpCount: Math.max(0, item.rsvpCount + (currently ? -1 : 1)) }
          : item,
      ),
    );
    try {
      await toggleEventRsvp(evt.id, profile, currently);
    } catch (err) {
      setRsvpMap((prev) => ({ ...prev, [evt.id]: currently }));
      setEvents((prev) =>
        prev.map((item) =>
          item.id === evt.id
            ? { ...item, rsvpCount: Math.max(0, item.rsvpCount + (currently ? 1 : -1)) }
            : item,
        ),
      );
      setActionError(err instanceof Error ? err.message : 'Unable to update RSVP.');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setFormError(null);
    try {
      await createCampusEvent({ organizer: profile, ...form });
      setCreateOpen(false);
      setForm({
        title: '',
        description: '',
        category: 'Social & Academic',
        college: profile.college || '',
        location: '',
        isVirtual: false,
        startsAt: defaultStart(),
        endsAt: '',
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to schedule event.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#121417] dark:text-white tracking-tight">
            Campus Events
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Schedule study jams, club meetups, hackathons, and campus gatherings with live RSVPs.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setFormError(null);
            setCreateOpen(true);
          }}
          className="campus-btn-primary min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          <span>Schedule event</span>
        </button>
      </div>

      {actionError && <p className="text-xs text-rose-600">{actionError}</p>}

      {events.length === 0 ? (
        <div className="campus-card rounded-3xl p-10 text-center space-y-2">
          <Calendar className="w-6 h-6 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-[#121417] dark:text-white">
            No upcoming events scheduled
          </p>
          <p className="text-xs text-slate-500">
            Schedule a study jam, workshop, or club meetup for students to RSVP.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {events.map((evt) => {
            const going = Boolean(rsvpMap[evt.id]);
            const dt = new Date(evt.startsAt);
            const validDate = !Number.isNaN(dt.getTime());
            const monthShort = validDate
              ? dt.toLocaleString(undefined, { month: 'short' })
              : 'TBD';
            const dayNum = validDate ? dt.getDate() : '--';
            const timeLabel = validDate
              ? dt.toLocaleString(undefined, {
                  weekday: 'short',
                  hour: 'numeric',
                  minute: '2-digit',
                })
              : evt.startsAt;

            return (
              <div
                key={evt.id}
                className="campus-card rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-4 min-w-0">
                  <div className="w-13 h-14 rounded-2xl bg-[#EEF2FF] dark:bg-[#1A2542] border border-[#2553FF]/15 flex flex-col items-center justify-center shrink-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#2553FF] dark:text-[#6E92FF] leading-none">
                      {monthShort}
                    </span>
                    <span className="font-display text-lg font-extrabold text-[#121417] dark:text-white leading-tight tabular-nums">
                      {dayNum}
                    </span>
                  </div>

                  <div className="space-y-1.5 min-w-0">
                    <p className="text-xs text-[#2553FF] dark:text-[#6E92FF] font-semibold font-mono">
                      {timeLabel} · {evt.category}
                    </p>
                    <h3 className="font-display text-lg font-bold text-[#121417] dark:text-white">
                      {evt.title}
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {evt.description}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 pt-1">
                      <span className="inline-flex items-center gap-1">
                        {evt.isVirtual ? (
                          <Video className="w-3.5 h-3.5" />
                        ) : (
                          <MapPin className="w-3.5 h-3.5" />
                        )}
                        {evt.location}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Users className="w-3.5 h-3.5" />
                        {evt.rsvpCount} going
                      </span>
                      <span>Hosted by {evt.organizerName}</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleRsvp(evt)}
                  className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 transition-all ${
                    going
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-500/50'
                      : 'campus-btn-primary'
                  }`}
                >
                  {going && <Check className="w-4 h-4" />}
                  <span>{going ? 'Going' : 'RSVP Going'}</span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-md campus-card rounded-3xl p-6 space-y-4 my-8"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#121417] dark:text-white">
                Schedule Campus Event
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {formError && <p className="text-xs text-rose-600">{formError}</p>}
            <input
              required
              minLength={3}
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Event title"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
            />
            <textarea
              required
              minLength={4}
              rows={3}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Details, agenda, or what to bring..."
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Start Date & Time</label>
                <input
                  required
                  type="datetime-local"
                  value={form.startsAt}
                  onChange={(e) => setForm((f) => ({ ...f, startsAt: e.target.value }))}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Category</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
                >
                  <option>Social & Academic</option>
                  <option>Hackathon & Build</option>
                  <option>Workshop</option>
                  <option>Club Meetup</option>
                  <option>Career & Alumni</option>
                </select>
              </div>
            </div>
            <input
              required
              value={form.location}
              onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
              placeholder="Location or video call link"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
            />
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={form.isVirtual}
                onChange={(e) => setForm((f) => ({ ...f, isVirtual: e.target.checked }))}
              />
              <span>Virtual event</span>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 text-xs font-medium rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="campus-btn-primary px-4 py-2 text-xs font-semibold rounded-xl disabled:opacity-50"
              >
                {creating ? 'Scheduling...' : 'Schedule'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
