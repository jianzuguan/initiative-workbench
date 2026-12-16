import type { SessionStatus } from '@iw/shared';
import { cn } from './cn.ts';
import { statusTone } from './tokens.ts';

/** The statuses worth a glance on a collapsed node, most urgent first. Idle, done and stopped stay quiet. */
const shown: SessionStatus[] = ['needs_input', 'failed', 'working', 'ready_for_review'];

const text = {
  muted: 'text-muted-foreground',
  working: 'text-status-working',
  attention: 'text-status-attention',
  success: 'text-status-success',
  failed: 'text-status-failed',
} as const;

const label = (status: SessionStatus) => status.replaceAll('_', ' ');

/** How many sessions under a tree node are in each status that needs a look. Renders nothing when none do. */
export function StatusCounts({ counts }: { counts: Partial<Record<SessionStatus, number>> }) {
  const items = shown.filter((status) => (counts[status] ?? 0) > 0);
  if (!items.length) return null;
  return (
    <span className="flex items-center gap-1.5 text-xs tabular-nums">
      {items.map((status) => (
        <span
          key={status}
          title={`${counts[status]} ${label(status)}`}
          className={cn('flex items-center gap-0.5', text[statusTone[status]])}
        >
          <span className="inline-block size-1.5 rounded-full bg-current" />
          {counts[status]}
        </span>
      ))}
    </span>
  );
}
