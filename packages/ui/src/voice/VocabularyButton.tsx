import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/http.ts';
import { Button, Dialog, EmptyState, Icons, Tag, TextInput } from '../design-system/index.ts';

/** The words voice input should expect and spell your way: names, jargon, project words. */
export function VocabularyButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="xs" variant="ghost" onClick={() => setOpen(true)}>
        <Icons.Mic size={12} />
        Vocabulary
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Vocabulary"
        description="Words voice input should expect, spelled the way you want them."
      >
        <VocabularyBody />
      </Dialog>
    </>
  );
}

function VocabularyBody() {
  const queryClient = useQueryClient();
  const terms = useQuery({ queryKey: ['vocabulary'], queryFn: api.vocabulary });
  const [term, setTerm] = useState('');
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['vocabulary'] });
  const add = useMutation({
    mutationFn: (value: string) => api.addVocabulary({ term: value }),
    onSuccess: () => setTerm(''),
    onSettled: refresh,
  });
  const remove = useMutation({ mutationFn: api.removeVocabulary, onSettled: refresh });
  const submit = () => {
    if (term.trim() && !add.isPending) add.mutate(term.trim());
  };
  return (
    <>
      <span>
        <TextInput
          aria-label="New word"
          placeholder="A word, e.g. TanStack"
          maxLength={100}
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
        />
        <Button size="xs" variant="primary" disabled={!term.trim() || add.isPending} onClick={submit}>
          <Icons.Plus size={12} />
          Add
        </Button>
      </span>
      {add.error && <EmptyState>Couldn't add it: {add.error.message}</EmptyState>}
      {terms.data?.length ? (
        <span>
          {terms.data.map((t) => (
            <span key={t.id}>
              <Tag>{t.term}</Tag>
              <Button
                size="xs"
                variant="ghost"
                aria-label={`Remove ${t.term}`}
                disabled={remove.isPending}
                onClick={() => remove.mutate(t.id)}
              >
                <Icons.Close size={12} />
              </Button>
            </span>
          ))}
        </span>
      ) : (
        <EmptyState>No words yet.</EmptyState>
      )}
    </>
  );
}
