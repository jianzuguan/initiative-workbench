import type { PromptTemplate } from '@iw/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/http.ts';
import { Button, Dialog, EmptyState, Icons, TemplateRow, TextArea, TextInput } from '../design-system/index.ts';
import { LABEL_MAX, TEXT_MAX, templateProblem } from './form.ts';

/** Opens the template editor: add, change and remove the composer's prompt templates. */
export function TemplatesButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="xs"
        variant="ghost"
        aria-label="Edit templates"
        title="Edit templates"
        onClick={() => setOpen(true)}
      >
        <Icons.Settings size={12} />
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Prompt templates"
        description="Buttons above the message box. A click inserts the text; you still send it yourself."
      >
        <TemplatesBody />
      </Dialog>
    </>
  );
}

function TemplatesBody() {
  const queryClient = useQueryClient();
  const templates = useQuery({ queryKey: ['templates'], queryFn: api.templates });
  // The template being edited, or undefined when the form adds a new one.
  const [editing, setEditing] = useState<string>();
  const [label, setLabel] = useState('');
  const [text, setText] = useState('');
  const reset = () => {
    setEditing(undefined);
    setLabel('');
    setText('');
  };
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['templates'] });
  const save = useMutation({
    mutationFn: () => {
      const body = { label: label.trim(), text: text.trim() };
      return editing ? api.updateTemplate(editing, body) : api.createTemplate(body);
    },
    onSuccess: reset,
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: api.removeTemplate,
    onSuccess: (_, id) => {
      if (id === editing) reset();
    },
    onSettled: refresh,
  });
  const edit = (t: PromptTemplate) => {
    setEditing(t.id);
    setLabel(t.label);
    setText(t.text);
  };
  const problem = templateProblem(label, text);
  const touched = Boolean(label || text);

  return (
    <>
      <TextInput
        aria-label="Template label"
        placeholder="Label, e.g. Wrap up"
        maxLength={LABEL_MAX}
        value={label}
        onChange={(e) => setLabel(e.target.value)}
      />
      <TextArea
        size="compact"
        aria-label="Template text"
        placeholder="The text it inserts"
        maxLength={TEXT_MAX}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <span>
        <Button size="xs" variant="primary" disabled={Boolean(problem) || save.isPending} onClick={() => save.mutate()}>
          {editing ? <Icons.Check size={12} /> : <Icons.Plus size={12} />}
          {editing ? 'Save changes' : 'Add template'}
        </Button>
        {editing && (
          <Button size="xs" variant="ghost" onClick={reset}>
            Cancel
          </Button>
        )}
      </span>
      {touched && problem && <EmptyState>{problem}</EmptyState>}
      {save.error && <EmptyState>Couldn't save it: {save.error.message}</EmptyState>}
      {remove.error && <EmptyState>Couldn't remove it: {remove.error.message}</EmptyState>}
      {templates.data?.length ? (
        templates.data.map((t) => (
          <TemplateRow
            key={t.id}
            label={t.label}
            text={t.text}
            actions={
              <>
                <Button size="xs" variant="ghost" aria-label={`Edit ${t.label}`} onClick={() => edit(t)}>
                  <Icons.Edit size={12} />
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  aria-label={`Remove ${t.label}`}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(t.id)}
                >
                  <Icons.Delete size={12} />
                </Button>
              </>
            }
          />
        ))
      ) : (
        <EmptyState>No templates yet.</EmptyState>
      )}
    </>
  );
}
