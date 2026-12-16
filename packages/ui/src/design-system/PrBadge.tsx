import type { PrState } from '@iw/shared';
import { cn } from './cn.ts';
import { Badge } from './ui/badge.tsx';

const tone: Record<PrState, string> = {
  draft: 'border-border text-muted-foreground',
  open: 'border-status-working/30 text-status-working',
  review_requested: 'border-status-success/30 bg-status-success/15 text-status-success',
  approved: 'border-status-success/30 bg-status-success/15 text-status-success',
  changes_requested: 'border-status-attention/30 bg-status-attention/15 text-status-attention',
  merged: 'border-border text-muted-foreground',
  closed: 'border-status-failed/30 text-status-failed',
};

const label = (state: PrState) => state.replaceAll('_', ' ');

type Props = { number: number | null; url: string | null; state: PrState | null };

/** A branch's PR: number and state, linking to GitHub. "No PR" until GitHub has one. */
export function PrBadge({ number, url, state }: Props) {
  if (number === null || state === null) {
    return (
      <Badge
        variant="outline"
        className="h-4 rounded border-border px-1 text-[10px] leading-none text-muted-foreground"
      >
        no PR
      </Badge>
    );
  }
  const badge = (
    <Badge variant="outline" className={cn('h-4 rounded px-1 text-[10px] leading-none', tone[state])}>
      #{number} {label(state)}
    </Badge>
  );
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className="no-underline" title={`Open PR #${number} on GitHub`}>
      {badge}
    </a>
  ) : (
    badge
  );
}
