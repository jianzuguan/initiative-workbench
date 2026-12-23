import type { Settings } from '@iw/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/http.ts';
import { Button, Dialog, EmptyState, Icons, SettingField, TextInput } from '../design-system/index.ts';
import { PluginSettings } from '../plugins/PluginSettings.tsx';
import { startFolderChange } from './form.ts';

/** App-wide settings: where new terminals start, and which plugins are on. */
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
  const settings = useQuery({ queryKey: ['settings'], queryFn: api.settings });
  if (settings.error) return <EmptyState>Couldn't load settings: {settings.error.message}</EmptyState>;
  if (!settings.data) return <EmptyState>Loading…</EmptyState>;
  return (
    <>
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
