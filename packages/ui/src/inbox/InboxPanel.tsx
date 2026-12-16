import type { AnswerRequest, InboxItem, Session } from '@iw/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/http.ts';
import { Button, EmptyState, Icons, InboxCard, InboxList, Panel, TextInput } from '../design-system/index.ts';
import { inboxView } from './view.ts';

type Action = { item: InboxItem } & (
  | { kind: 'answer'; answer: AnswerRequest }
  | { kind: 'snooze'; minutes: number }
  | { kind: 'done' }
);

/** The queue of things waiting for you, oldest first; snoozed ones sink to the bottom until they wake. */
export function InboxPanel({ onOpen }: { onOpen(sessionId: string): void }) {
  const queryClient = useQueryClient();
  // Snoozes wake on the server's clock; a periodic refetch brings them back.
  const inbox = useQuery({ queryKey: ['inbox'], queryFn: api.inbox, refetchInterval: 60_000 });
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: api.sessions });
  const act = useMutation({
    mutationFn: async (action: Action): Promise<void> => {
      if (action.kind === 'answer') await api.answer(action.item.id, action.answer);
      else if (action.kind === 'snooze') await api.snooze(action.item.id, action.minutes);
      else await api.done(action.item.id);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['inbox'] }),
  });
  const { open, snoozed } = inboxView(inbox.data ?? []);
  const title = (id: string) => sessions.data?.find((s: Session) => s.id === id)?.title ?? 'Session';

  const card = (item: InboxItem) => (
    <InboxCard
      key={item.id}
      type={item.type}
      session={title(item.sessionId)}
      summary={item.summary}
      detail={item.payload.type === 'permission' ? item.payload.reason : undefined}
      onOpen={() => onOpen(item.sessionId)}
      snoozedNote={item.state === 'snoozed' && item.snoozedUntil ? `until ${time(item.snoozedUntil)}` : undefined}
      actions={
        <>
          <Answers
            item={item}
            busy={act.isPending}
            onAnswer={(answer) => act.mutate({ item, kind: 'answer', answer })}
          />
          {(item.type === 'review' || item.type === 'error') && (
            <>
              <Button size="xs" onClick={() => onOpen(item.sessionId)}>
                Open
              </Button>
              <Button size="xs" disabled={act.isPending} onClick={() => act.mutate({ item, kind: 'done' })}>
                <Icons.Check size={12} />
                Done
              </Button>
            </>
          )}
          {item.state === 'open' && (
            <Button
              size="xs"
              variant="ghost"
              aria-label={`Snooze for an hour: ${item.summary}`}
              disabled={act.isPending}
              onClick={() => act.mutate({ item, kind: 'snooze', minutes: 60 })}
            >
              <Icons.Snooze size={12} />
              1h
            </Button>
          )}
        </>
      }
    />
  );

  return (
    <Panel title={open.length ? `Inbox (${open.length})` : 'Inbox'} testId="panel-inbox">
      {act.error && <EmptyState>Couldn't do that: {act.error.message}</EmptyState>}
      {open.length === 0 && snoozed.length === 0 ? (
        <EmptyState>Nothing waiting. Questions, permission requests, errors and finished work land here.</EmptyState>
      ) : (
        <InboxList>
          {open.map(card)}
          {snoozed.map(card)}
        </InboxList>
      )}
    </Panel>
  );
}

/** The ways to answer a request: allow / deny for a permission, the options (or a text box) for each question. */
function Answers({ item, busy, onAnswer }: { item: InboxItem; busy: boolean; onAnswer(answer: AnswerRequest): void }) {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const { payload } = item;
  if (payload.type === 'permission') {
    const decide = (decision: 'allow' | 'deny', remember = false) =>
      onAnswer({ kind: 'permission', decision, ...(remember ? { remember } : {}) });
    return (
      <>
        <Button size="xs" variant="primary" disabled={busy} onClick={() => decide('allow')}>
          Allow
        </Button>
        <Button size="xs" disabled={busy} onClick={() => decide('allow', true)}>
          Always allow
        </Button>
        <Button size="xs" variant="danger" disabled={busy} onClick={() => decide('deny')}>
          Deny
        </Button>
      </>
    );
  }
  if (payload.type !== 'question') return null;
  const { questions } = payload;
  const choose = (question: string, answer: string) => {
    const next = { ...chosen, [question]: answer };
    setChosen(next);
    // One question with options: a click is the answer.
    if (questions.length === 1 && questions[0]?.options.length) onAnswer({ kind: 'question', answers: next });
  };
  const complete = questions.every((q) => chosen[q.question]?.trim());
  return (
    <>
      {questions.map((q) =>
        q.options.length ? (
          q.options.map((option) => (
            <Button
              key={`${q.question}:${option}`}
              size="xs"
              variant={chosen[q.question] === option ? 'primary' : 'default'}
              aria-label={questions.length > 1 ? `${q.question} ${option}` : option}
              disabled={busy}
              onClick={() => choose(q.question, option)}
            >
              {option}
            </Button>
          ))
        ) : (
          <TextInput
            key={q.question}
            aria-label={q.question}
            placeholder={q.question}
            value={chosen[q.question] ?? ''}
            onChange={(e) => setChosen({ ...chosen, [q.question]: e.target.value })}
          />
        ),
      )}
      {!(questions.length === 1 && questions[0]?.options.length) && (
        <Button
          size="xs"
          variant="primary"
          disabled={busy || !complete}
          onClick={() => onAnswer({ kind: 'question', answers: chosen })}
        >
          <Icons.Send size={12} />
          Answer
        </Button>
      )}
    </>
  );
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
