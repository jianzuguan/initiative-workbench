import type { DirectionState } from '@iw/shared';
import { cn } from './cn.ts';
import { Badge } from './ui/badge.tsx';

const tone: Record<DirectionState, string> = {
  exploring: 'border-dashed border-border text-muted-foreground',
  chosen: 'border-status-success/30 bg-status-success/15 text-status-success',
  dropped: 'border-border text-muted-foreground line-through',
};

/** Whether a direction is being tried, is the way forward, or was dropped. Small enough for a tree row. */
export function DirectionStateBadge({ state }: { state: DirectionState }) {
  return (
    <Badge variant="outline" className={cn('h-4 rounded px-1 text-[10px] leading-none', tone[state])}>
      {state}
    </Badge>
  );
}
