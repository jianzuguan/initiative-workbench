import { builtInColors, completeColors, type Settings, type ThemeToken } from '@iw/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '../api/http.ts';
import {
  Button,
  ColorField,
  EmptyState,
  Icons,
  SettingField,
  TextArea,
  TextInput,
  ViewSwitch,
} from '../design-system/index.ts';
import { draftProblem, editableColors, parseThemeFile, type ThemeDraft, validColors } from '../theme/draft.ts';
import { useThemePreview } from '../theme/ThemeProvider.tsx';

type Props = {
  /** The theme being changed, or undefined for a new one. */
  id?: string;
  start: ThemeDraft;
  onClose(): void;
};

/** Names a theme and picks its colours, painting the whole app in them until it is saved or cancelled. */
export function ThemeEditor({ id, start, onClose }: Props) {
  const queryClient = useQueryClient();
  const preview = useThemePreview();
  const [draft, setDraft] = useState(start);
  const save = useMutation({
    mutationFn: () => (id ? api.updateTheme(id, draft) : api.createTheme(draft)),
    onSuccess: (next: Settings) => {
      queryClient.setQueryData(['settings'], next);
      onClose();
    },
  });

  // Colours that can't be read are not previewed, or the editor itself would be unreadable.
  const problem = draftProblem(draft);
  const { base, tokens } = draft;
  const colorsWork = draftProblem({ ...draft, title: 'any' }) === undefined;
  useEffect(() => {
    if (colorsWork) preview({ base, tokens });
  }, [colorsWork, base, tokens, preview]);
  useEffect(() => () => preview(undefined), [preview]);

  const setColor = (token: ThemeToken, color: string | undefined) => {
    const { [token]: _, ...rest } = draft.tokens;
    setDraft({ ...draft, tokens: color === undefined ? rest : { ...rest, [token]: color } });
  };
  const automatic = completeColors({ ...builtInColors[base], ...validColors(tokens) });

  return (
    <>
      <SettingField label="Theme name">
        {(fieldId) => (
          <TextInput
            id={fieldId}
            maxLength={60}
            placeholder="e.g. Midnight"
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          />
        )}
      </SettingField>
      {!id && (
        <ViewSwitch
          label="Used in"
          value={base}
          options={[
            { value: 'light', label: 'Light mode', icon: <Icons.LightTheme size={12} /> },
            { value: 'dark', label: 'Dark mode', icon: <Icons.DarkTheme size={12} /> },
          ]}
          // Colours chosen for one mode rarely suit the other, so switching starts from that mode's own.
          onChange={(next) => setDraft({ ...draft, base: next, tokens: builtInColors[next] })}
        />
      )}
      {editableColors.map(({ token, label, required }) => (
        <ColorField
          key={token}
          label={label}
          value={tokens[token]}
          automatic={automatic?.[token] ?? ''}
          onChange={(color) => setColor(token, color.trim() || (required ? '' : undefined))}
          onClear={required ? undefined : () => setColor(token, undefined)}
        />
      ))}
      {problem && <EmptyState>{problem}</EmptyState>}
      {save.error && <EmptyState>Couldn't save it: {save.error.message}</EmptyState>}
      <span>
        <Button size="xs" variant="primary" disabled={Boolean(problem) || save.isPending} onClick={() => save.mutate()}>
          <Icons.Check size={12} />
          Save theme
        </Button>
        <Button size="xs" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </span>
    </>
  );
}

/** Takes a theme file's text and hands its colours on to the editor, where it gets a name. */
export function PasteTheme({ onRead, onClose }: { onRead(draft: ThemeDraft): void; onClose(): void }) {
  const [text, setText] = useState('');
  const file = text.trim() ? parseThemeFile(text) : undefined;
  return (
    <>
      <TextArea
        size="compact"
        aria-label="Theme file"
        placeholder={'{ "base": "dark", "tokens": { "--background": "…", "--foreground": "…" } }'}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <EmptyState>
        {file && 'problem' in file
          ? file.problem
          : 'Themes made for Orca work here. Colours the workbench lacks are skipped.'}
      </EmptyState>
      <span>
        <Button
          size="xs"
          variant="primary"
          disabled={!file || 'problem' in file}
          onClick={() => {
            if (file && !('problem' in file)) onRead({ title: '', ...file });
          }}
        >
          Continue
        </Button>
        <Button size="xs" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </span>
    </>
  );
}
