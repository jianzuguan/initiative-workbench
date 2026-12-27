import {
  type CreateThemeRequest,
  colorProblem,
  ThemeBase,
  type ThemeColors,
  type ThemeToken,
  themeProblem,
  themeTokens,
} from '@iw/shared';

/** A theme being edited. Colours are as typed, so they may not be colours yet. */
export type ThemeDraft = CreateThemeRequest;

/** The colours the editor offers; a pasted file may set the rest too, and keeps them. */
export const editableColors: { token: ThemeToken; label: string; required?: true }[] = [
  { token: '--background', label: 'Background', required: true },
  { token: '--foreground', label: 'Text', required: true },
  { token: '--muted-foreground', label: 'Secondary text' },
  { token: '--card', label: 'Cards' },
  { token: '--primary', label: 'Main buttons' },
  { token: '--accent', label: 'Picked rows' },
  { token: '--border', label: 'Borders' },
];

/** The colours in a draft that are colours, for the preview. */
export function validColors(colors: ThemeColors): ThemeColors {
  return Object.fromEntries(Object.entries(colors).filter(([, color]) => !colorProblem(color)));
}

export function draftProblem(draft: ThemeDraft): string | undefined {
  if (!draft.title.trim()) return 'Give the theme a name';
  const wrong = Object.values(draft.tokens).find((color) => colorProblem(color));
  if (wrong !== undefined) return colorProblem(wrong);
  return themeProblem(draft.tokens);
}

/**
 * Reads a theme file: `{ "base": "dark", "tokens": { "--background": "#…", … } }`, the format Orca's
 * app themes use. As in Orca, tokens we don't have are skipped rather than refused.
 */
export function parseThemeFile(text: string): Pick<ThemeDraft, 'base' | 'tokens'> | { problem: string } {
  let file: { base?: unknown; tokens?: unknown } | null;
  try {
    file = JSON.parse(text);
  } catch {
    return { problem: 'This is not JSON' };
  }
  const base = ThemeBase.safeParse(file?.base);
  if (!base.success) return { problem: 'A theme file needs "base": "light" or "dark"' };
  const given = (file?.tokens ?? {}) as Record<string, unknown>;
  const tokens: ThemeColors = {};
  for (const token of themeTokens) {
    const color = given[token];
    if (color === undefined) continue;
    const wrong = colorProblem(color, token);
    if (wrong) return { problem: wrong };
    tokens[token] = color as string;
  }
  const problem = themeProblem(tokens);
  return problem ? { problem } : { base: base.data, tokens };
}
