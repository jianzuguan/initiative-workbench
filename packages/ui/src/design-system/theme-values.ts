import { tokens } from './tokens.ts';

/** The colour variables the theme defines, such as `--background`, plus the corner radius. */
const names = [...Object.values(tokens.color).map((value) => value.slice('var('.length, -1)), '--radius'];

/** The current theme's values by CSS name, for a page that can't inherit them (SandboxedPage). */
export function readTheme(): Record<string, string> {
  const style = getComputedStyle(document.documentElement);
  return Object.fromEntries(['color-scheme', ...names].map((name) => [name, style.getPropertyValue(name).trim()]));
}

/** Calls back when the theme changes: attributes on <html>, or the system switching light/dark. Returns a stop. */
export function watchTheme(onChange: (theme: Record<string, string>) => void): () => void {
  const changed = () => onChange(readTheme());
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributes: true });
  const system = matchMedia('(prefers-color-scheme: dark)');
  system.addEventListener('change', changed);
  return () => {
    observer.disconnect();
    system.removeEventListener('change', changed);
  };
}
