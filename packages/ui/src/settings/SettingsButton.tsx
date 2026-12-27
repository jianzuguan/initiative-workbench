import { builtInColors, type Settings } from '@iw/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/http.ts';
import { Button, Dialog, EmptyState, Icons, SettingField, TextInput } from '../design-system/index.ts';
import { PluginSettings } from '../plugins/PluginSettings.tsx';
import type { ThemeDraft } from '../theme/draft.ts';
import { startFolderChange } from './form.ts';
import { PasteTheme, ThemeEditor } from './ThemeEditor.tsx';
import { ThemeSettings } from './ThemeSettings.tsx';

/** App-wide settings: the look, where new terminals start, and which plugins are on. */
export function SettingsButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="xs" variant="ghost" onClick={() => setOpen(true)}>
        <Icons.Settings size={12} />
        Settings
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title="Settings" description="Kept on this server, for every browser.">
        <SettingsBody />
      </Dialog>
    </>
  );
}

function SettingsBody() {
  // Making or changing a theme takes over the dialog.
  const [page, setPage] = useState<'paste' | { id?: string; start: ThemeDraft }>();
  const settings = useQuery({ queryKey: ['settings'], queryFn: api.settings });
  if (settings.error) return <EmptyState>Couldn't load settings: {settings.error.message}</EmptyState>;
  if (!settings.data) return <EmptyState>Loading…</EmptyState>;
  const close = () => setPage(undefined);
  if (page === 'paste') return <PasteTheme onRead={(start) => setPage({ start })} onClose={close} />;
  if (page) return <ThemeEditor {...page} onClose={close} />;
  return (
    <>
      <ThemeSettings
        settings={settings.data}
        onNew={() => {
          // Start in the mode on screen, so the preview changes as little as possible.
          const base = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
          setPage({ start: { title: '', base, tokens: builtInColors[base] } });
        }}
        onPaste={() => setPage('paste')}
        onEdit={(theme) => setPage({ id: theme.id, start: theme })}
      />
      <TerminalStartFolder settings={settings.data} />
      <PluginSettings />
    </>
  );
}

function TerminalStartFolder({ settings }: { settings: Settings }) {
  const queryClient = useQueryClient();
  const saved = settings.terminalStartFolder;
  const [typed, setTyped] = useState(saved ?? '');
  const save = useMutation({
    mutationFn: api.updateSettings,
    onSuccess: (next) => {
      queryClient.setQueryData(['settings'], next);
      setTyped(next.terminalStartFolder ?? '');
    },
  });
  const change = startFolderChange(typed, saved);
  const submit = () => {
    if (change && !save.isPending) save.mutate(change);
  };
  return (
    <SettingField
      label="Terminal start folder"
      hint={`New terminals open here. Leave it empty for your home folder (${settings.home}).`}
      error={save.error?.message}
      actions={
        <>
          <Button size="xs" variant="primary" disabled={!change || save.isPending} onClick={submit}>
            <Icons.Check size={12} />
            Save
          </Button>
          {saved && (
            <Button
              size="xs"
              variant="ghost"
              disabled={save.isPending}
              onClick={() => save.mutate({ terminalStartFolder: null })}
            >
              Use home folder
            </Button>
          )}
        </>
      }
    >
      {(id) => (
        <TextInput
          id={id}
          placeholder={settings.home}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            save.reset();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
        />
      )}
    </SettingField>
  );
}
