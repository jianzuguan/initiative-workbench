import type { ReactNode } from 'react';
import { Badge } from './ui/badge.tsx';

/** A small, quiet label beside a tree row, such as "aside" on a temporary branch. */
export function Tag({ children }: { children: ReactNode }) {
  return (
    <Badge
      variant="outline"
      className="h-4 rounded border-dashed border-border px-1 text-[10px] leading-none text-muted-foreground"
    >
      {children}
    </Badge>
  );
}
