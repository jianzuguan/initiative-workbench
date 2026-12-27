import { completeColors, type Settings, type Theme, type ThemeBase } from '@iw/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/http.ts';
import { Button, Icons, Select, SettingField, ThemeRow, ViewSwitch } from '../design-system/index.ts';
import { themeFor } from '../theme/resolve.ts';

const BUILT_IN = 'built-in';

type Props = {
  settings: Settings;
  onNew(): void;
  onPaste(): void;
  onEdit(theme: Theme): void;
};

/** The look: light, dark or the computer's own mode, a theme for each, and the themes you made. */
export function ThemeSettings({ settings, onNew, onPaste, onEdit }: Props) {
  const queryClient = useQueryClient();
  const onSuccess = (next: Settings) => queryClient.setQueryData(['settings'], next);
  const update = useMutation({ mutationFn: api.updateSettings, onSuccess });
  const remove = useMutation({ mutationFn: api.removeTheme, onSuccess });
  const slot = (base: ThemeBase) => (
    <SettingField label={base === 'light' ? 'Light theme' : 'Dark theme'}>
      {(id) => (
        <Select
          id={id}
          value={themeFor(settings, base)?.id ?? BUILT_IN}
          options={[
            { value: BUILT_IN, label: 'Workbench' },
            ...settings.customThemes.filter((t) => t.base === base).map((t) => ({ value: t.id, label: t.title })),
          ]}
          onChange={(e) => {
            const theme = e.target.value === BUILT_IN ? null : e.target.value;
            update.mutate(base === 'light' ? { lightTheme: theme } : { darkTheme: theme });
          }}
        />
      )}
    </SettingField>
  );
  const problem = update.error ?? remove.error;
  return (
    <>
      <SettingField label="Mode" hint="System follows this computer's own light or dark mode." error={problem?.message}>
        {() => (
          <ViewSwitch
            label="Mode"
            value={settings.themeMode}
            options={[
              { value: 'system', label: 'System', icon: <Icons.SystemTheme size={12} /> },
              { value: 'light', label: 'Light', icon: <Icons.LightTheme size={12} /> },
              { value: 'dark', label: 'Dark', icon: <Icons.DarkTheme size={12} /> },
            ]}
            onChange={(themeMode) => update.mutate({ themeMode })}
          />
        )}
      </SettingField>
      {slot('light')}
      {slot('dark')}
      <SettingField
        label="Your themes"
        hint="Choose your own colours, or paste a theme file such as one made for Orca."
      >
        {() => (
          <>
            <Button size="xs" onClick={onNew}>
              <Icons.Plus size={12} />
              New theme
            </Button>{' '}
            <Button size="xs" onClick={onPaste}>
              <Icons.Paste size={12} />
              Paste theme file
            </Button>
          </>
        )}
      </SettingField>
      {settings.customThemes.map((theme) => {
        const colors = completeColors(theme.tokens);
        return (
          <ThemeRow
            key={theme.id}
            title={theme.title}
            detail={theme.base === 'light' ? 'Light' : 'Dark'}
            colors={
              colors ? [colors['--background'], colors['--card'], colors['--primary'], colors['--foreground']] : []
            }
            actions={
              <>
                <Button size="xs" variant="ghost" aria-label={`Edit ${theme.title}`} onClick={() => onEdit(theme)}>
                  <Icons.Edit size={12} />
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  aria-label={`Remove ${theme.title}`}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(theme.id)}
                >
                  <Icons.Delete size={12} />
                </Button>
              </>
            }
          />
        );
      })}
    </>
  );
}
