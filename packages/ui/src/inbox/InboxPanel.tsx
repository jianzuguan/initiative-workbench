import type { AnswerRequest, InboxItem, Session } from '@iw/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState } from 'react';
import { api } from '../api/http.ts';
import {
  Button,
  EmptyState,
  Icons,
  InboxCard,
  InboxList,
  KeyHints,
  Panel,
  ResearchNote,
  TextArea,
} from '../design-system/index.ts';
import { canResearch, INBOX_KEYS, inboxCommand, keepSelection, moveSelection, neighbour } from './keys.ts';
import { researchMessage } from './research.ts';
import { inboxView } from './view.ts';

type Action = { item: InboxItem } & (
  | { kind: 'answer'; answer: AnswerRequest }
  | { kind: 'snooze'; minutes: number }
  | { kind: 'done' }
  | { kind: 'research' }
  | { kind: 'send'; text: string }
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
      else if (action.kind === 'research') await api.research(action.item.id);
      else if (action.kind === 'send') await api.send(action.item.sessionId, { text: action.text });
      else await api.done(action.item.id);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['inbox'] }),
  });
  const { open, snoozed } = inboxView(inbox.data ?? []);
  const items = [...open, ...snoozed];
  const ids = items.map((i) => i.id);
  const [selectedId, setSelectedId] = useState<string>();
  const [focusSignal, setFocusSignal] = useState(0);
  // When the selected item goes (answered, done), the next one takes its place.
  const previousIds = useRef<string[]>([]);
  const current = keepSelection(ids, previousIds.current, selectedId);
  useEffect(() => {
    previousIds.current = ids;
    if (current !== selectedId) setSelectedId(current);
  });
  const selected = items.find((i) => i.id === current);
  useJumpKey(() => {
    if (!current) setSelectedId(ids[0]);
    setFocusSignal((n) => n + 1);
  });

  // Focus follows a keyboard action only while you are still in the inbox (or nowhere), so it
  // never pulls keys away from a field you moved to meanwhile.
  const refocus = () => {
    const active = document.activeElement;
    if (!active || active === document.body || active.closest('[data-testid="panel-inbox"]')) {
      setFocusSignal((n) => n + 1);
    }
  };
  const onKeyDown = (event: ReactKeyboardEvent) => {
    const command = inboxCommand(event, selected);
    if (!command) return;
    event.preventDefault();
    if (command.kind === 'move') {
      setSelectedId(moveSelection(ids, current, command.by));
      setFocusSignal((n) => n + 1);
      return;
    }
    if (!selected) return;
    if (command.kind === 'open') return onOpen(selected.sessionId);
    if (act.isPending) return;
    if (command.kind === 'research') return act.mutate({ item: selected, kind: 'research' });
    // The item leaves (or, snoozed, sinks to the bottom): carry on with the next one.
    setSelectedId(neighbour(ids, selected.id));
    setFocusSignal((n) => n + 1);
    const action: Action =
      command.kind === 'answer'
        ? { item: selected, kind: 'answer', answer: command.answer }
        : command.kind === 'snooze'
          ? { item: selected, kind: 'snooze', minutes: 60 }
          : { item: selected, kind: 'done' };
    act.mutate(action, { onSettled: refocus });
  };
  const title = (id: string) => sessions.data?.find((s: Session) => s.id === id)?.title ?? 'Session';

  const card = (item: InboxItem) => (
    <InboxCard
      key={item.id}
      type={item.type}
      session={title(item.sessionId)}
      summary={item.summary}
      detail={detail(item, onOpen)}
      onOpen={() => onOpen(item.sessionId)}
      selected={item.id === current}
      onSelect={() => setSelectedId(item.id)}
      focusSignal={focusSignal}
      snoozedNote={item.state === 'snoozed' && item.snoozedUntil ? `until ${time(item.snoozedUntil)}` : undefined}
      actions={
        <>
          <Answers
            item={item}
            busy={act.isPending}
            onAnswer={(answer) => act.mutate({ item, kind: 'answer', answer })}
          />
          {item.research?.answer && (item.type === 'review' || item.type === 'error') && (
            <Button
              size="xs"
              disabled={act.isPending}
              onClick={() => act.mutate({ item, kind: 'send', text: researchMessage(item.research?.answer ?? '') })}
            >
              <Icons.Send size={12} />
              Send to session
            </Button>
          )}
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
          {canResearch(item) && (
            <Button
              size="xs"
              variant="ghost"
              aria-label={`Research: ${item.summary}`}
              disabled={act.isPending}
              onClick={() => act.mutate({ item, kind: 'research' })}
            >
              <Icons.Research size={12} />
              Research
            </Button>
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
        <>
          <InboxList onKeyDown={onKeyDown}>{items.map(card)}</InboxList>
          <KeyHints keys={INBOX_KEYS} />
        </>
      )}
    </Panel>
  );
}

/** The ways to answer a request: allow / deny for a permission, the options (or a text box) for each question. */
function Answers({ item, busy, onAnswer }: { item: InboxItem; busy: boolean; onAnswer(answer: AnswerRequest): void }) {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const { payload } = item;
  const suggestion = item.research?.answer;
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
          <TextArea
            key={q.question}
            size="compact"
            aria-label={q.question}
            placeholder={q.question}
            value={chosen[q.question] ?? ''}
            onChange={(e) => setChosen({ ...chosen, [q.question]: e.target.value })}
          />
        ),
      )}
      {suggestion && questions.length === 1 && questions[0] && !questions[0].options.length && (
        <Button size="xs" onClick={() => setChosen({ [questions[0]?.question ?? '']: suggestion })}>
          <Icons.Research size={12} />
          Use research
        </Button>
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

/** Under the summary: a permission's reason, and what research found. */
function detail(item: InboxItem, onOpen: (sessionId: string) => void) {
  const reason = item.payload.type === 'permission' ? item.payload.reason : undefined;
  const { research } = item;
  if (!reason && !research) return undefined;
  return (
    <>
      {reason}
      {research && (
        <ResearchNote
          title={research.title}
          state={research.state}
          answer={research.answer}
          onOpen={() => onOpen(research.sessionId)}
        />
      )}
    </>
  );
}

/** Pressing "i" anywhere outside a text field jumps to the inbox. */
function useJumpKey(jump: () => void) {
  const latest = useRef(jump);
  latest.current = jump;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'i' || event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return;
      event.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** Whether keys are going into something you type in: a field, a text area, or the terminal. */
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
