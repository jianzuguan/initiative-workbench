import { completeColors, type ThemeBase, type ThemeColors } from '@iw/shared';
import { useQuery } from '@tanstack/react-query';
import { createContext, type ReactNode, useContext, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { api } from '../api/http.ts';
import { paintTheme, rememberTheme } from '../design-system/index.ts';
import { colorsFor, currentBase } from './resolve.ts';

type Preview = { base: ThemeBase; tokens: ThemeColors };

const PreviewContext = createContext<(preview: Preview | undefined) => void>(() => {});

/** Shows a theme over the saved one while it is being edited; undefined ends it. */
export const useThemePreview = () => useContext(PreviewContext);

const systemDark = () => matchMedia('(prefers-color-scheme: dark)');
const onSystemChange = (changed: () => void) => {
  const query = systemDark();
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
};

/** Keeps the page painted in the theme from Settings, following the computer's mode under "system". */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: api.settings });
  const dark = useSyncExternalStore(onSystemChange, () => systemDark().matches);
  const [preview, setPreview] = useState<Preview>();

  useLayoutEffect(() => {
    if (preview) return paintTheme(preview.base, completeColors(preview.tokens));
    // Until the settings arrive, theme-boot.js has painted what this browser last used.
    if (!settings) return;
    const base = currentBase(settings.themeMode, dark);
    paintTheme(base, colorsFor(settings, base));
  }, [settings, dark, preview]);

  useLayoutEffect(() => {
    if (!settings) return;
    rememberTheme({
      mode: settings.themeMode,
      light: colorsFor(settings, 'light'),
      dark: colorsFor(settings, 'dark'),
    });
  }, [settings]);

  return <PreviewContext value={setPreview}>{children}</PreviewContext>;
}
