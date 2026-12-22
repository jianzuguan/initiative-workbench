import type { SessionStatus } from '@iw/shared';
import { cn } from './cn.ts';
import { Tooltip } from './Tooltip.tsx';
import { statusTone } from './tokens.ts';
import { Badge } from './ui/badge.tsx';

const label = (status: SessionStatus) => {
  const words = status.replaceAll('_', ' ');
  return words[0]?.toUpperCase() + words.slice(1);
};

const dot = {
  muted: 'bg-muted-foreground',
  working: 'bg-status-working',
  attention: 'bg-status-attention',
  success: 'bg-status-success',
  failed: 'bg-status-failed',
} as const;

const badge = {
  muted: 'border-border text-muted-foreground',
  working: 'border-status-working/30 bg-status-working/15 text-status-working',
  attention: 'border-status-attention/30 bg-status-attention/15 text-status-attention',
  success: 'border-status-success/30 bg-status-success/15 text-status-success',
  failed: 'border-status-failed/30 bg-status-failed/15 text-status-failed',
} as const;

/** A small coloured dot for a session's status (compact rows). */
export function StatusDot({ status }: { status: SessionStatus }) {
  return (
    <Tooltip hint={label(status)}>
      <span className={cn('inline-block size-2 flex-none rounded-full', dot[statusTone[status]])} />
    </Tooltip>
  );
}

/** A labelled status badge (shadcn/ui Badge), for headers and feature rows. */
export function StatusBadge({ status }: { status: SessionStatus }) {
  return (
    <Badge variant="outline" className={cn('rounded-md', badge[statusTone[status]])}>
      {label(status)}
    </Badge>
  );
}
