import type { InboxItemType } from '@iw/shared';
import { CircleAlert, CircleCheck, CircleHelp, ShieldAlert } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from 'react';
import { clicksCard } from './clickThrough.ts';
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
  /** Opens the session: a click anywhere on the card that isn't on one of its controls. */
  onOpen(): void;
  /** Shown dimmed with this note while snoozed. */
  snoozedNote?: string;
  /** The card the keyboard acts on: outlined, and the one Tab reaches. */
  selected?: boolean;
  /** Called when the card (or anything in it) gets focus, so clicking or tabbing selects it. */
  onSelect?(): void;
  /** Change it to move focus to the selected card, for example after a key press or the "jump to the inbox" key. */
  focusSignal?: number;
};

/** One thing waiting for you in the inbox: what kind, which session, what it needs, and the ways to act. */
export function InboxCard({
  type,
  session,
  summary,
  detail,
  actions,
  onOpen,
  snoozedNote,
  selected = false,
  onSelect,
  focusSignal,
}: Props) {
  const { icon, tone, label } = look[type];
  const ref = useRef<HTMLDivElement>(null);
  const seenSignal = useRef(focusSignal);
  // Focus moves here only when asked (a changed `focusSignal`), never on its own, so the inbox
  // can't take keys meant for somewhere else.
  useEffect(() => {
    const asked = focusSignal !== seenSignal.current;
    seenSignal.current = focusSignal;
    if (asked && selected) ref.current?.focus();
  }, [selected, focusSignal]);
  return (
    <Card
      ref={ref}
      tabIndex={selected ? 0 : -1}
      onFocus={onSelect}
      onClick={(event) => {
        if (clicksCard(event.target as Element, !(window.getSelection()?.isCollapsed ?? true))) onOpen();
      }}
      className={cn(
        'cursor-pointer gap-2 px-3 py-2.5 text-sm outline-none',
        snoozedNote && 'opacity-60',
        selected && 'ring-2 ring-ring/60',
      )}
      data-testid={`inbox-${type}`}
      aria-label={`${label}: ${summary}`}
      aria-current={selected || undefined}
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

/** A column of inbox cards that scrolls. Keys pressed on a card (not in a field inside it) go to `onKeyDown`. */
export function InboxList({
  children,
  onKeyDown,
}: {
  children: ReactNode;
  onKeyDown?(event: KeyboardEvent<HTMLDivElement>): void;
}) {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the cards inside are focusable; this only hears their keys.
    <div
      className="flex flex-col gap-2 overflow-auto p-3"
      onKeyDown={(event) => {
        if (event.target === event.currentTarget || (event.target as HTMLElement).dataset.slot === 'card') {
          onKeyDown?.(event);
        }
      }}
    >
      {children}
    </div>
  );
}

/** A quiet line of keyboard shortcuts: each key and what it does. */
export function KeyHints({ keys }: { keys: [string, string][] }) {
  return (
    <p className="m-0 flex flex-wrap gap-x-3 gap-y-1 px-3 pb-3 text-[11px] text-muted-foreground">
      {keys.map(([key, what]) => (
        <span key={key}>
          <kbd className="rounded border border-border px-1 font-mono text-[10px]">{key}</kbd> {what}
        </span>
      ))}
    </p>
  );
}
