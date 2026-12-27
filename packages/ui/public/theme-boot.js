// Runs before the first paint, from <head>: paints the theme this browser last used, saved by
// rememberTheme (src/design-system/theme-paint.ts). The app then checks it against the server's settings.
(() => {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem('iw.theme'));
  } catch {
    // Storage is blocked or the value is broken: use the default.
  }
  const mode = saved?.mode ?? 'dark';
  const dark = mode === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : mode !== 'light';
  const root = document.documentElement;
  root.classList.add(dark ? 'dark' : 'light');
  for (const [token, color] of Object.entries(saved?.[dark ? 'dark' : 'light'] ?? {})) {
    root.style.setProperty(token, color);
  }
})();
