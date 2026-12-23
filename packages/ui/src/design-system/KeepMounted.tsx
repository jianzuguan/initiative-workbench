import type { ReactNode } from 'react';

/**
 * Hides its children without unmounting them, so what they hold (an unsent prompt, a voice recording) survives
 * while something else is shown in their place. Shown, it adds no box of its own to the layout.
 */
export function KeepMounted({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  return <div className={hidden ? 'hidden' : 'contents'}>{children}</div>;
}
