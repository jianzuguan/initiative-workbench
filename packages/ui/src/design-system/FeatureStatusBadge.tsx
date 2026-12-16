import type { FeatureStatus } from '@iw/shared';
import { cn } from './cn.ts';
import { Badge } from './ui/badge.tsx';

const tone: Record<FeatureStatus, string> = {
  needs_input: 'border-status-attention/30 bg-status-attention/15 text-status-attention',
  working: 'border-status-working/30 bg-status-working/15 text-status-working',
  pr_ready: 'border-status-success/30 bg-status-success/15 text-status-success',
  in_review: 'border-status-working/30 text-status-working',
  merged: 'border-border text-muted-foreground',
  planned: 'border-border text-muted-foreground',
};

const label = (status: FeatureStatus) => (status === 'pr_ready' ? 'PR ready' : status.replaceAll('_', ' '));

/** A feature's derived status, small enough for a tree row. */
export function FeatureStatusBadge({ status }: { status: FeatureStatus }) {
  return (
    <Badge variant="outline" className={cn('h-4 rounded px-1 text-[10px] leading-none', tone[status])}>
      {label(status)}
    </Badge>
  );
}
