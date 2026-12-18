import { Tooltip as Radix } from 'radix-ui';
import type { ReactNode } from 'react';

/**
 * A short hint that pops up when the pointer rests on something (or keyboard focus reaches it): what an icon is
 * or what an icon button does (Radix Tooltip). Icon buttons get one from their label (see Button), so feature
 * code rarely needs this directly. The trigger is a wrapping span, so a disabled button still shows its hint. The
 * hint never takes the pointer, so it can't cover the row below it.
 */
export function Tooltip({ hint, children }: { hint: ReactNode; children: ReactNode }) {
  return (
    <Radix.Provider delayDuration={300} disableHoverableContent>
      <Radix.Root>
        <Radix.Trigger asChild>
          <span className="inline-flex">{children}</span>
        </Radix.Trigger>
        <Radix.Portal>
          <Radix.Content
            data-slot="tooltip-content"
            side="bottom"
            sideOffset={4}
            collisionPadding={8}
            className="pointer-events-none z-50 max-w-72 rounded-md bg-foreground px-2 py-1 text-xs text-background shadow-md"
          >
            {hint}
          </Radix.Content>
        </Radix.Portal>
      </Radix.Root>
    </Radix.Provider>
  );
}
