import { X } from 'lucide-react';
import { Dialog as Radix } from 'radix-ui';
import type { ReactNode } from 'react';

type Props = {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: string;
  /** One line under the title. */
  description?: string;
  children: ReactNode;
};

/** A centred pop-up over the workbench (Radix Dialog): Escape or the cross closes it, focus stays inside. */
export function Dialog({ open, onOpenChange, title, description, children }: Props) {
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Radix.Content className="fixed top-[12vh] left-1/2 z-50 flex max-h-[76vh] w-[min(36rem,92vw)] -translate-x-1/2 flex-col gap-3 rounded-lg border border-border bg-card p-4 text-card-foreground shadow-xl outline-none">
          <div className="flex items-start gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <Radix.Title className="m-0 text-base font-semibold">{title}</Radix.Title>
              {description ? (
                <Radix.Description className="m-0 text-xs text-muted-foreground">{description}</Radix.Description>
              ) : (
                <Radix.Description className="sr-only">{title}</Radix.Description>
              )}
            </div>
            <Radix.Close
              aria-label="Close"
              className="flex size-6 cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0 text-muted-foreground hover:text-foreground"
            >
              <X size={14} />
            </Radix.Close>
          </div>
          <div className="flex min-h-0 flex-col gap-3 overflow-auto">{children}</div>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
