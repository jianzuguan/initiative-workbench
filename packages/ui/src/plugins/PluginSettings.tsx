import type { Plugin } from '@iw/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/http.ts';
import { EmptyState, PluginRow, SettingGroup } from '../design-system/index.ts';

/** The Plugins part of Settings: every plugin in the plugins folder, each with a switch. */
export function PluginSettings() {
  const plugins = useQuery({ queryKey: ['plugins'], queryFn: api.plugins });
  if (!plugins.data) {
    return <EmptyState>{plugins.error ? `Couldn't load plugins: ${plugins.error.message}` : 'Loading…'}</EmptyState>;
  }
  return (
    <SettingGroup
      label="Plugins"
      hint={`Extra panels, read from ${plugins.data.folder}. A plugin can see your nodes and inbox, so only turn on ones you trust.`}
    >
      {plugins.data.plugins.length === 0 && <EmptyState>No plugins in that folder yet.</EmptyState>}
      {plugins.data.plugins.map((plugin) => (
        <PluginSwitch key={plugin.id} plugin={plugin} />
      ))}
    </SettingGroup>
  );
}

function PluginSwitch({ plugin }: { plugin: Plugin }) {
  const queryClient = useQueryClient();
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => api.setPluginEnabled(plugin.id, enabled),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['plugins'] }),
  });
  return (
    <PluginRow
      name={plugin.name}
      description={plugin.description}
      place={plugin.place}
      enabled={plugin.enabled}
      problem={toggle.error?.message ?? plugin.problem ?? undefined}
      disabled={toggle.isPending || plugin.problem !== null}
      onEnabledChange={(enabled) => toggle.mutate(enabled)}
    />
  );
}
