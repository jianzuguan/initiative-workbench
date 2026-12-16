import type { ReactNode } from 'react';
import { cn } from './cn.ts';

type Props = { selected?: boolean; onClick(): void; children: ReactNode };

/** A selectable row in a list or tree. */
export function ListItem({ selected = false, onClick, children }: Props) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2 py-1.5 text-left text-sm text-foreground hover:bg-accent/50',
        selected && 'bg-accent hover:bg-accent',
      )}
    >
      {children}
    </button>
  );
}

export function List({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-0.5 overflow-auto p-2">{children}</div>;
}
