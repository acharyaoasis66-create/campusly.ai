import { useEffect, useRef } from 'react';

type BackCloseEntry = {
  id: number;
  close: () => void;
};

let nextEntryId = 1;
const backCloseStack: BackCloseEntry[] = [];

/**
 * Consumes the topmost registered modal/sheet/overlay close handler.
 * Returns true if an overlay was closed (so the caller should keep the current screen).
 */
export function consumeTopBackCloseHandler(): boolean {
  const top = backCloseStack[backCloseStack.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

/**
 * Registers a modal, bottom sheet, lightbox, or overlay so pressing the mobile
 * hardware/gesture Back button dismisses it instead of navigating away or exiting the app.
 */
export function useBackButtonClose(isOpen: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    const id = nextEntryId++;
    const entry: BackCloseEntry = {
      id,
      close: () => onCloseRef.current(),
    };
    backCloseStack.push(entry);

    return () => {
      const idx = backCloseStack.findIndex((item) => item.id === id);
      if (idx !== -1) {
        backCloseStack.splice(idx, 1);
      }
    };
  }, [isOpen]);
}
