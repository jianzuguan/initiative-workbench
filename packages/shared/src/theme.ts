import { z } from 'zod';

/** Which built-in colours a theme sits on, and so which slot (light or dark) it can fill. */
export const ThemeBase = z.enum(['light', 'dark']);
export type ThemeBase = z.infer<typeof ThemeBase>;

export const ThemeMode = z.enum(['system', 'light', 'dark']);
export type ThemeMode = z.infer<typeof ThemeMode>;

/** The colours a theme may set, named as in Orca's theme files so those can be pasted in. */
export const themeTokens = [
  '--background',
  '--foreground',
  '--card',
  '--card-foreground',
  '--popover',
  '--popover-foreground',
  '--primary',
  '--primary-foreground',
  '--secondary',
  '--secondary-foreground',
  '--muted',
  '--muted-foreground',
  '--accent',
  '--accent-foreground',
  '--border',
  '--input',
  '--ring',
] as const;
export type ThemeToken = (typeof themeTokens)[number];

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const NOT_HEX = 'is not a hex colour, like #1b1430';

/** What is wrong with a colour as typed, or undefined. `name` says which one it is. */
export const colorProblem = (color: unknown, name = `"${color}"`): string | undefined =>
  typeof color === 'string' && HEX.test(color) ? undefined : `${name} ${NOT_HEX}`;

const Hex = z.string().regex(HEX, { error: (issue) => `"${issue.input}" ${NOT_HEX}` });

/** Background and text are required; anything left out is worked out from the ones that are set. */
export const ThemeColors = z.partialRecord(z.enum(themeTokens), Hex).superRefine((colors, context) => {
  const problem = themeProblem(colors);
  if (problem) context.addIssue({ code: 'custom', message: problem });
});
export type ThemeColors = Partial<Record<ThemeToken, string>>;

const title = z.string().trim().min(1, 'Give the theme a name').max(60);

export const Theme = z.object({ id: z.string(), title, base: ThemeBase, tokens: ThemeColors });
export type Theme = z.infer<typeof Theme>;

export const CreateThemeRequest = Theme.omit({ id: true });
export type CreateThemeRequest = z.infer<typeof CreateThemeRequest>;

/** A theme keeps its base: it may be filling that slot. */
export const UpdateThemeRequest = Theme.pick({ title: true, tokens: true });
export type UpdateThemeRequest = z.infer<typeof UpdateThemeRequest>;

type Rgb = [number, number, number];

function rgb(hex: string): Rgb {
  const digits = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, '$&$&') : hex;
  return [1, 3, 5].map((at) => Number.parseInt(digits.slice(at, at + 2), 16)) as Rgb;
}

/** `percent` of `over` mixed into `under`. */
export function mixColors(over: string, under: string, percent: number): string {
  const below = rgb(under);
  const mixed = rgb(over).map((v, i) => Math.round((v * percent + (below[i] as number) * (100 - percent)) / 100));
  return `#${mixed.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast, from 1 (the same colour) to 21 (black on white). */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** WCAG AA for body text. */
const READABLE = 4.5;

/** Secondary text: 70% text colour, or the least more that can still be read. */
function quietText(foreground: string, background: string): string {
  for (let percent = 70; percent < 100; percent++) {
    const color = mixColors(foreground, background, percent);
    if (contrast(color, background) >= READABLE) return color;
  }
  return foreground;
}

/** The text colour if it can be read on this fill, else black or white, whichever reads better. */
function textOn(fill: string, preferred: string): string {
  if (contrast(fill, preferred) >= READABLE) return preferred;
  return contrast(fill, '#000000') >= contrast(fill, '#ffffff') ? '#000000' : '#ffffff';
}

/** Every colour of a theme: the ones it sets, and the rest worked out from them (Orca's fallbacks). */
export function completeColors(colors: ThemeColors): Record<ThemeToken, string> | undefined {
  const background = colors['--background'];
  const foreground = colors['--foreground'];
  if (!background || !foreground) return undefined;
  const lift = (percent: number) => mixColors(foreground, background, percent);
  const card = colors['--card'] ?? lift(5);
  const popover = colors['--popover'] ?? card;
  const primary = colors['--primary'] ?? foreground;
  const secondary = colors['--secondary'] ?? colors['--muted'] ?? lift(10);
  const accent = colors['--accent'] ?? lift(12);
  const border = colors['--border'] ?? lift(16);
  return {
    '--background': background,
    '--foreground': foreground,
    '--card': card,
    '--card-foreground': colors['--card-foreground'] ?? textOn(card, foreground),
    '--popover': popover,
    '--popover-foreground': colors['--popover-foreground'] ?? textOn(popover, foreground),
    '--primary': primary,
    '--primary-foreground': colors['--primary-foreground'] ?? textOn(primary, background),
    '--secondary': secondary,
    '--secondary-foreground': colors['--secondary-foreground'] ?? textOn(secondary, foreground),
    '--muted': colors['--muted'] ?? secondary,
    '--muted-foreground': colors['--muted-foreground'] ?? quietText(foreground, background),
    '--accent': accent,
    '--accent-foreground': colors['--accent-foreground'] ?? textOn(accent, foreground),
    '--border': border,
    '--input': colors['--input'] ?? border,
    '--ring': colors['--ring'] ?? primary,
  };
}

const readablePairs: [text: ThemeToken, surface: ThemeToken, words: string][] = [
  ['--foreground', '--background', 'Text on the background'],
  ['--muted-foreground', '--background', 'Secondary text on the background'],
  ['--card-foreground', '--card', 'Text on cards'],
  ['--popover-foreground', '--popover', 'Text on menus'],
  ['--primary-foreground', '--primary', 'Text on main buttons'],
  ['--secondary-foreground', '--secondary', 'Text on quiet fills'],
  ['--accent-foreground', '--accent', 'Text on picked rows'],
];

/** Why these colours can't be a theme, or undefined. Text must stay readable, so a theme can't lock you out. */
export function themeProblem(colors: ThemeColors): string | undefined {
  const all = completeColors(colors);
  if (!all) return 'A theme needs a background and a text colour';
  for (const [text, surface, words] of readablePairs) {
    const ratio = contrast(all[text], all[surface]);
    if (ratio < READABLE) {
      // Rounded down, so 4.49 never reads as "4.5, needs 4.5".
      return `${words} is too faint: contrast ${(Math.floor(ratio * 10) / 10).toFixed(1)}, needs ${READABLE}`;
    }
  }
  return undefined;
}

/** Where a new theme starts: the built-in background and text (theme.css has the full palettes). */
export const builtInColors: Record<ThemeBase, ThemeColors> = {
  light: { '--background': '#ffffff', '--foreground': '#0a0a0a' },
  dark: { '--background': '#0a0a0a', '--foreground': '#fafafa' },
};
