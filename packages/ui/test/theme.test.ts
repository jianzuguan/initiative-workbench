import { completeColors, type Theme } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { paintTheme, rememberTheme } from '../src/design-system/index.ts';
import { draftProblem, editableColors, parseThemeFile, validColors } from '../src/theme/draft.ts';
import { colorsFor, currentBase, type ThemeSettings, themeFor } from '../src/theme/resolve.ts';

const tokens = { '--background': '#1b1430', '--foreground': '#e8e0ff' };
const midnight: Theme = { id: 'custom:1', title: 'Midnight', base: 'dark', tokens };
const settings: ThemeSettings = {
  themeMode: 'system',
  lightTheme: null,
  darkTheme: 'custom:1',
  customThemes: [{ ...midnight, id: 'custom:0' }, midnight],
};

describe('which theme shows', () => {
  it('follows the computer only under "system"', () => {
    expect(currentBase('system', true)).toBe('dark');
    expect(currentBase('system', false)).toBe('light');
    expect(currentBase('light', true)).toBe('light');
    expect(currentBase('dark', false)).toBe('dark');
  });

  it("uses the mode's own theme, and the built-in one when there is none", () => {
    expect(themeFor(settings, 'dark')).toBe(midnight);
    expect(themeFor(settings, 'light')).toBeUndefined();
    const paper: Theme = { ...midnight, id: 'custom:2', base: 'light' };
    const both = { ...settings, lightTheme: 'custom:2', customThemes: [midnight, paper] };
    expect(themeFor(both, 'light')).toBe(paper);
    expect(colorsFor(settings, 'dark')).toEqual(completeColors(tokens));
    expect(colorsFor(settings, 'light')).toBeUndefined();
  });

  it('ignores a theme that is gone or made for the other mode', () => {
    expect(themeFor({ ...settings, darkTheme: 'plugin:gone' }, 'dark')).toBeUndefined();
    expect(themeFor({ ...settings, lightTheme: 'custom:1' }, 'light')).toBeUndefined();
  });
});

describe('a theme being edited', () => {
  const draft = { title: 'Midnight', base: 'dark', tokens } as const;

  it('says what stops it being saved', () => {
    expect(draftProblem(draft)).toBeUndefined();
    expect(draftProblem({ ...draft, title: '  ' })).toBe('Give the theme a name');
    expect(draftProblem({ ...draft, tokens: { ...tokens, '--card': '#12' } })).toBe(
      '"#12" is not a hex colour, like #1b1430',
    );
    expect(draftProblem({ ...draft, tokens: { ...tokens, '--foreground': '' } })).toBe(
      '"" is not a hex colour, like #1b1430',
    );
    expect(draftProblem({ ...draft, tokens: { ...tokens, '--foreground': '#1b1430' } })).toMatch(/too faint/);
  });

  it('keeps only finished colours for the preview', () => {
    expect(validColors({ ...tokens, '--card': '#12' })).toEqual(tokens);
  });

  it('must have a background and text; the rest can be automatic', () => {
    expect(editableColors.map((c) => [c.label, c.token, c.required ?? false])).toEqual([
      ['Background', '--background', true],
      ['Text', '--foreground', true],
      ['Secondary text', '--muted-foreground', false],
      ['Cards', '--card', false],
      ['Main buttons', '--primary', false],
      ['Picked rows', '--accent', false],
      ['Borders', '--border', false],
    ]);
  });
});

describe('parseThemeFile', () => {
  it("reads Orca's format, skipping colours the workbench lacks", () => {
    const file = {
      schemaVersion: 1,
      base: 'dark',
      tokens: { ...tokens, '--sidebar': 'oklch(0.2 0 0)', '--card': '#000000' },
      tokenColors: [],
    };
    expect(parseThemeFile(JSON.stringify(file))).toEqual({ base: 'dark', tokens: { ...tokens, '--card': '#000000' } });
  });

  it('says why a file cannot be used', () => {
    const problem = (file: unknown) => parseThemeFile(typeof file === 'string' ? file : JSON.stringify(file));
    expect(problem('{')).toEqual({ problem: 'This is not JSON' });
    const noBase = { problem: 'A theme file needs "base": "light" or "dark"' };
    expect(problem({ tokens })).toEqual(noBase);
    expect(problem('null')).toEqual(noBase);
    expect(problem({ base: 'dark' })).toEqual({ problem: 'A theme needs a background and a text colour' });
    expect(problem({ base: 'dark', tokens: { ...tokens, '--card': 'red' } })).toEqual({
      problem: '--card is not a hex colour, like #1b1430',
    });
    expect(problem({ base: 'dark', tokens: { ...tokens, '--card': 3 } })).toEqual({
      problem: '--card is not a hex colour, like #1b1430',
    });
  });
});

describe('painting', () => {
  it('sets the mode and colours, and clears the ones a theme no longer sets', () => {
    const classes = new Set<string>();
    const style = new Map<string, string>();
    const whilePainting: string[][] = [];
    const root = {
      getBoundingClientRect: () => whilePainting.push([...classes].sort()),
      classList: { toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)) },
      style: {
        setProperty: (name: string, value: string) => style.set(name, value),
        removeProperty: (name: string) => style.delete(name),
      },
    } as unknown as HTMLElement;
    paintTheme('dark', { ...tokens, '--not-ours': '#ffffff' }, root);
    expect([...classes]).toEqual(['dark']);
    expect(Object.fromEntries(style)).toEqual(tokens);
    paintTheme('light', undefined, root);
    expect([...classes]).toEqual(['light']);
    expect(style.size).toBe(0);
    // Fades are off exactly while the new colours are applied.
    expect(whilePainting).toEqual([
      ['dark', 'theme-changing'],
      ['light', 'theme-changing'],
    ]);
  });

  it('remembers the theme for the next load, and copes with blocked storage', () => {
    const saved: string[] = [];
    rememberTheme({ mode: 'system', dark: tokens }, { setItem: (key, value) => saved.push(key, value) });
    expect(saved).toEqual(['iw.theme', JSON.stringify({ mode: 'system', dark: tokens })]);
    const blocked = {
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(() => rememberTheme({ mode: 'dark' }, blocked)).not.toThrow();
  });
});
