import type { Idea, IdeaState } from '@iw/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/http.ts';
import { Button, Dialog, EmptyState, Icons, IdeaRow, TextArea } from '../design-system/index.ts';
import { useHotkey } from '../hotkeys.ts';
import { VoiceInput } from '../voice/VoiceInput.tsx';
import { appendText } from '../voice/versions.ts';
import { ideaNote, ideasView, ideaTooLong, savesIdea } from './view.ts';

/**
 * Quick idea capture: the lightbulb in the top bar, or "n" anywhere outside a text field, opens a
 * pop-up to jot an idea down and get straight back to work. Ideas wait below for review.
 */
export function IdeasButton() {
  const [open, setOpen] = useState(false);
  const ideas = useQuery({ queryKey: ['ideas'], queryFn: api.ideas });
  const waiting = ideas.data?.filter((i) => i.state === 'new').length ?? 0;
  useHotkey('n', () => setOpen(true));
  return (
    <>
      <Button size="xs" variant="ghost" onClick={() => setOpen(true)}>
        <Icons.Idea size={12} />
        {waiting ? `Ideas (${waiting})` : 'Ideas'}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Ideas"
        description="Jot it down now, review it later. Ctrl+Enter saves."
      >
        <IdeasBody ideas={ideas.data ?? []} />
      </Dialog>
    </>
  );
}

function IdeasBody({ ideas }: { ideas: Idea[] }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  // Set while the box holds what was spoken, so the idea keeps what was heard too.
  const [heard, setHeard] = useState<string>();
  const [showReviewed, setShowReviewed] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['ideas'] });
  const save = useMutation({
    mutationFn: (value: string) =>
      api.createIdea(heard ? { text: value, source: 'voice', rawTranscript: heard } : { text: value, source: 'typed' }),
    onSuccess: () => {
      setText('');
      setHeard(undefined);
    },
    onSettled: refresh,
  });
  const review = useMutation({
    mutationFn: ({ id, state }: { id: string; state: IdeaState }) => api.updateIdea(id, { state }),
    onSettled: refresh,
  });
  const tooLong = ideaTooLong(text, heard);
  const submit = () => {
    if (text.trim() && !tooLong && !save.isPending) save.mutate(text.trim());
  };
  const { waiting, reviewed } = ideasView(ideas);
  const row = (idea: Idea) => (
    <IdeaRow
      key={idea.id}
      text={idea.text}
      when={new Date(idea.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
      note={ideaNote(idea)}
      dimmed={idea.state !== 'new'}
      actions={
        idea.state === 'new' ? (
          <>
            <Button
              size="xs"
              aria-label={`Pick up: ${idea.text}`}
              disabled={review.isPending}
              onClick={() => review.mutate({ id: idea.id, state: 'picked_up' })}
            >
              <Icons.Check size={12} />
              Pick up
            </Button>
            <Button
              size="xs"
              variant="ghost"
              aria-label={`Discard: ${idea.text}`}
              disabled={review.isPending}
              onClick={() => review.mutate({ id: idea.id, state: 'discarded' })}
            >
              <Icons.Archive size={12} />
              Discard
            </Button>
          </>
        ) : (
          <Button
            size="xs"
            variant="ghost"
            aria-label={`Back to new: ${idea.text}`}
            disabled={review.isPending}
            onClick={() => review.mutate({ id: idea.id, state: 'new' })}
          >
            <Icons.Restore size={12} />
            Back to new
          </Button>
        )
      }
    />
  );

  return (
    <>
      <TextArea
        size="compact"
        autoFocus
        aria-label="New idea"
        placeholder="What's the idea?"
        maxLength={10_000}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (!e.target.value.trim()) setHeard(undefined);
        }}
        onKeyDown={(e) => {
          if (savesIdea(e)) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <span>
        <VoiceInput
          onUse={(spoken, transcript) => {
            setText((current) => appendText(current, spoken));
            setHeard((before) => (before ? `${before}\n${transcript.raw}` : transcript.raw));
          }}
        />
        <Button size="xs" variant="primary" disabled={!text.trim() || !!tooLong || save.isPending} onClick={submit}>
          <Icons.Idea size={12} />
          Save idea
        </Button>
      </span>
      {tooLong && <EmptyState>{tooLong}</EmptyState>}
      {save.error && <EmptyState>Couldn't save it: {save.error.message}</EmptyState>}
      {review.error && <EmptyState>Couldn't update it: {review.error.message}</EmptyState>}
      {waiting.length ? waiting.map(row) : <EmptyState>No ideas waiting for review.</EmptyState>}
      {reviewed.length > 0 && (
        <span>
          <Button size="xs" variant="ghost" onClick={() => setShowReviewed(!showReviewed)}>
            {showReviewed ? 'Hide reviewed' : `Show reviewed (${reviewed.length})`}
          </Button>
        </span>
      )}
      {showReviewed && reviewed.map(row)}
    </>
  );
}
