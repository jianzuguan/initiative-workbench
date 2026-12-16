import { cn } from './cn.ts';

/** Server connection indicator for the status bar. */
export function ConnectionStatus({ connected }: { connected: boolean }) {
  return (
    <div
      className={cn(
        'flex items-center gap-1.5 px-3 py-1 text-xs',
        connected ? 'text-muted-foreground' : 'text-status-attention',
      )}
      data-testid="connection"
    >
      <span className={cn('size-1.5 rounded-full', connected ? 'bg-status-success' : 'bg-status-attention')} />
      {connected ? 'Connected' : 'Reconnecting…'}
    </div>
  );
}
