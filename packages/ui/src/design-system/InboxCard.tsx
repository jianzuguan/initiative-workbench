import type { InboxItemType } from '@iw/shared';
import { CircleAlert, CircleCheck, CircleHelp, ShieldAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from './cn.ts';
import { Card } from './ui/card.tsx';

const look: Record<InboxItemType, { icon: ReactNode; tone: string; label: string }> = {
  question: { icon: <CircleHelp size={14} />, tone: 'text-status-attention', label: 'Question' },
  permission: { icon: <ShieldAlert size={14} />, tone: 'text-status-attention', label: 'Permission' },
  error: { icon: <CircleAlert size={14} />, tone: 'text-status-failed', label: 'Error' },
  review: { icon: <CircleCheck size={14} />, tone: 'text-status-success', label: 'Review' },
};

type Props = {
  type: InboxItemType;
  /** Which session it is about. */
  session: string;
  summary: string;
  /** Extra context under the summary, such as the tool input. */
  detail?: ReactNode;
  /** Answer, snooze, done… */
  actions: ReactNode;
  /** Opens the session. */
  onOpen(): void;
  /** Shown dimmed with this note while snoozed. */
  snoozedNote?: string;
};

/** One thing waiting for you in the inbox: what kind, which session, what it needs, and the ways to act. */
export function InboxCard({ type, session, summary, detail, actions, onOpen, snoozedNote }: Props) {
  const { icon, tone, label } = look[type];
  return (
    <Card
      className={cn('gap-2 px-3 py-2.5 text-sm', snoozedNote && 'opacity-60')}
      data-testid={`inbox-${type}`}
      aria-label={`${label}: ${summary}`}
    >
      <div className="flex items-center gap-2 text-xs">
        <span className={cn('flex items-center gap-1 font-medium', tone)}>
          {icon}
          {label}
        </span>
        <button
          type="button"
          onClick={onOpen}
          className="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-muted-foreground hover:text-foreground hover:underline"
          title={`Open ${session}`}
        >
          {session}
        </button>
        {snoozedNote && <span className="text-muted-foreground">{snoozedNote}</span>}
      </div>
      <p className="m-0 break-words">{summary}</p>
      {detail && <div className="text-xs text-muted-foreground">{detail}</div>}
      <div className="flex flex-wrap gap-1.5">{actions}</div>
    </Card>
  );
}

/** A column of inbox cards that scrolls. */
export function InboxList({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-2 overflow-auto p-3">{children}</div>;
}
