import { type ThemeBase, type ThemeMode, themeTokens } from '@iw/shared';

type Colors = Partial<Record<string, string>>;

/** Read by public/theme-boot.js. */
const KEY = 'iw.theme';

/** Paints the page: the built-in light or dark colours, with a custom theme's colours over them. */
export function paintTheme(base: ThemeBase, colors: Colors = {}, root: HTMLElement = document.documentElement): void {
  // Buttons fade between colours on hover; on a theme change they would lag behind the page, unreadable for a moment.
  root.classList.toggle('theme-changing', true);
  root.classList.toggle('dark', base === 'dark');
  root.classList.toggle('light', base === 'light');
  for (const token of themeTokens) {
    const color = colors[token];
    if (color) root.style.setProperty(token, color);
    else root.style.removeProperty(token);
  }
  // Reading the layout applies the new colours now, while nothing may fade.
  root.getBoundingClientRect();
  root.classList.toggle('theme-changing', false);
}

/** Saves what to paint in either mode, so the next load starts in it instead of flashing the default. */
export function rememberTheme(
  theme: { mode: ThemeMode } & Partial<Record<ThemeBase, Colors>>,
  store?: Pick<Storage, 'setItem'>,
): void {
  try {
    (store ?? localStorage).setItem(KEY, JSON.stringify(theme));
  } catch {
    // Site data is blocked: the page starts in the default theme, then changes.
  }
}
