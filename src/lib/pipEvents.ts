export type PipEventType =
  | 'welcome'
  | 'quest_complete'
  | 'milestone'
  | 'notification'
  | 'message_received'
  | 'reaction_sent'
  | 'group_joined'
  | 'mention_received'
  | 'surprise'
  | 'study_break'
  | 'daily_hot_take'
  | 'hot_take_voted';

export interface PipEventDetail {
  type: PipEventType;
  message?: string;
  title?: string;
}

const PIP_EVENT_NAME = 'campusly:pip-event';

export function emitPipEvent(detail: PipEventDetail): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent<PipEventDetail>(PIP_EVENT_NAME, { detail }));
  } catch {
    // Ignore in non-browser environments
  }
}

export function subscribePipEvents(listener: (detail: PipEventDetail) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<PipEventDetail>;
    if (custom?.detail?.type) {
      listener(custom.detail);
    }
  };
  window.addEventListener(PIP_EVENT_NAME, handler);
  return () => {
    window.removeEventListener(PIP_EVENT_NAME, handler);
  };
}
