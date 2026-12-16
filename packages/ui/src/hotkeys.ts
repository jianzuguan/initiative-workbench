import { useEffect, useRef } from 'react';

/**
 * Runs `action` when `key` is pressed anywhere in the app, except while typing (a field, a text
 * area, the terminal) or inside a dialog, and never with Ctrl, Cmd or Alt held.
 */
export function useHotkey(key: string, action: () => void): void {
  const latest = useRef(action);
  latest.current = action;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A key something else already handled (the inbox's own keys) isn't a hotkey.
      if (event.defaultPrevented || event.key !== key || event.ctrlKey || event.metaKey || event.altKey) return;
      if (busy(event.target)) return;
      event.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [key]);
}

/** Whether keys are going into something you type in, or into an open dialog. */
function busy(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest('[role="dialog"]')) return true;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}
