import type { LucideIcon } from 'lucide-react';
import { cn } from './cn.ts';
import { Branch, ContextWindow, SessionId, WorkingFolder } from './icons.ts';
import { Tooltip } from './Tooltip.tsx';

type Props = {
  /** The engine's session id (what `claude --resume` takes); null until the first message starts it. */
  sessionId: string | null;
  /** The folder the session works in. */
  folder: string;
  /** The branch, or what stands in for one ("detached at 1a2b3c4"); null outside git; undefined while loading. */
  branch: string | null | undefined;
  /** How full the context window is ("45k / 200k · 23%"); null until a turn has reported it. */
  context: string | null;
};

/**
 * Where a session is working, in a quiet row under the prompt box, in this order: folder, git
 * branch, how full its context window is, and its Claude session id. Long values are cut with an ellipsis (the folder from its start); hover for the whole value, and one click
 * selects it for copying.
 */
export function SessionPlace({ sessionId, folder, branch, context }: Props) {
  return (
    <dl className="m-0 flex min-w-0 items-center gap-3 text-xs" data-testid="session-place">
      <Item icon={WorkingFolder} label="Folder" value={folder} empty="" testId="session-place-folder" size="wide" />
      <Item
        size="keep"
        icon={Branch}
        label="Branch"
        value={branch === undefined ? '…' : branch}
        empty="not a git repo"
        testId="session-place-branch"
      />
      <Item
        size="keep"
        icon={ContextWindow}
        label="Context window"
        value={context}
        empty="no turns yet"
        testId="session-place-context"
      />
      <Item icon={SessionId} label="Claude session" value={sessionId} empty="not started" testId="session-place-id" />
    </dl>
  );
}

type ItemProps = {
  icon: LucideIcon;
  label: string;
  value: string | null;
  empty: string;
  testId: string;
  /**
   * How it gives way when the row is short of room: `normal` (the session id, last in the row)
   * shrinks first; `wide` (the folder) next, cut from the start so its last folders show; `keep`
   * (branch, context window) is cut only past a maximum width.
   */
  size?: 'wide' | 'keep' | 'normal';
};

function Item({ icon: Icon, label, value, empty, testId, size = 'normal' }: ItemProps) {
  const wide = size === 'wide';
  return (
    <div
      className={cn(
        'flex min-w-0 items-center gap-1 text-muted-foreground',
        { wide: 'shrink', keep: 'max-w-64 shrink-0', normal: 'max-w-72 shrink-[4]' }[size],
      )}
    >
      <dt className="flex-none">
        <Tooltip hint={label}>
          <Icon size={12} aria-label={label} />
        </Tooltip>
      </dt>
      <dd
        className={cn(
          'm-0 min-w-0 truncate font-mono',
          value ? 'select-all text-foreground' : 'italic',
          wide && '[direction:rtl] text-left',
        )}
        data-testid={testId}
        title={value ? `${label}: ${value}` : label}
      >
        {/* Right-to-left only moves the ellipsis to the start; the path itself still reads left to right. */}
        <span dir="ltr">{value ?? empty}</span>
      </dd>
    </div>
  );
}
