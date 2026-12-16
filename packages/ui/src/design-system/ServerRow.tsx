import type { ReactNode } from 'react';
import { cn } from './cn.ts';

/** One workbench server in the switcher: its name, address, a "this one" mark, and actions. */
export function ServerRow({
  name,
  url,
  current,
  actions,
}: {
  name: string;
  url: string;
  current?: boolean;
  actions?: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-md border px-3 py-2 text-sm',
        current ? 'border-ring' : 'border-border',
      )}
      data-testid="server"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">
          {name}
          {current && <span className="ml-2 text-xs font-normal text-muted-foreground">this one</span>}
        </span>
        <span className="truncate text-xs text-muted-foreground">{url}</span>
      </div>
      {actions}
    </div>
  );
}
