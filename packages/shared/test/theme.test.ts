import { describe, expect, it } from 'vitest';
import {
  builtInColors,
  CreateThemeRequest,
  colorProblem,
  completeColors,
  contrast,
  mixColors,
  ThemeColors,
  themeProblem,
  themeTokens,
  UpdateThemeRequest,
} from '../src/theme.ts';

const midnight = { '--background': '#1b1430', '--foreground': '#e8e0ff' };

describe('colour maths', () => {
  it('mixes per channel, reading short hex too', () => {
    expect(mixColors('#ffffff', '#000000', 50)).toBe('#808080');
    expect(mixColors('#f00', '#0000ff', 25)).toBe('#4000bf');
    expect(mixColors('#050505', '#000000', 100)).toBe('#050505');
  });

  it('measures WCAG contrast either way round', () => {
    expect(contrast('#000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#ffffff', '#767676')).toBeCloseTo(4.54, 2);
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
    // Each channel weighs differently, and very dark colours are on the straight part of the curve.
    expect(contrast('#ff0000', '#000000')).toBeCloseTo(5.25, 2);
    expect(contrast('#00ff00', '#000000')).toBeCloseTo(15.3, 2);
    expect(contrast('#0000ff', '#000000')).toBeCloseTo(2.44, 2);
    expect(contrast('#0a0a0a', '#000000')).toBeCloseTo(1.0607, 4);
  });

  it('says what is wrong with a colour', () => {
    expect(colorProblem('#1b1430')).toBeUndefined();
    expect(colorProblem('#FFF')).toBeUndefined();
    for (const bad of ['red', '#12', '#1234', '#1234567', 'x#123456', '#ggg'])
      expect(colorProblem(bad)).toBe(`"${bad}" is not a hex colour, like #1b1430`);
    expect(colorProblem(3, '--card')).toBe('--card is not a hex colour, like #1b1430');
  });
});

describe('completeColors', () => {
  it('works out every other colour from the background and text', () => {
    const all = completeColors(midnight);
    expect(Object.keys(all ?? {}).sort()).toEqual([...themeTokens].sort());
    expect(all).toMatchObject({
      '--card': mixColors('#e8e0ff', '#1b1430', 5),
      '--popover': mixColors('#e8e0ff', '#1b1430', 5),
      '--secondary': mixColors('#e8e0ff', '#1b1430', 10),
      '--muted': mixColors('#e8e0ff', '#1b1430', 10),
      '--accent': mixColors('#e8e0ff', '#1b1430', 12),
      '--border': mixColors('#e8e0ff', '#1b1430', 16),
      '--input': mixColors('#e8e0ff', '#1b1430', 16),
      '--muted-foreground': mixColors('#e8e0ff', '#1b1430', 70),
      '--primary': '#e8e0ff',
      '--primary-foreground': '#1b1430',
      '--card-foreground': '#e8e0ff',
      '--ring': '#e8e0ff',
    });
  });

  it('follows the nearest colour that is set, and keeps every one that is', () => {
    const some = completeColors({
      ...midnight,
      '--card': '#000000',
      '--muted': '#222222',
      '--primary': '#ff7ad9',
      '--border': '#333333',
    });
    expect(some).toMatchObject({
      '--popover': '#000000',
      '--secondary': '#222222',
      '--input': '#333333',
      '--ring': '#ff7ad9',
    });
    const every = Object.fromEntries(themeTokens.map((t, i) => [t, `#0000${(16 + i).toString(16)}`]));
    expect(completeColors(every)).toEqual(every);
  });

  it("picks black or white text where the theme's own cannot be read", () => {
    expect(completeColors({ ...midnight, '--primary': '#3b2a70' })?.['--primary-foreground']).toBe('#ffffff');
    expect(completeColors({ ...midnight, '--card': '#ffffff' })?.['--card-foreground']).toBe('#000000');
  });

  it('strengthens secondary text until it reads', () => {
    const quiet = (background: string, foreground: string) =>
      completeColors({ '--background': background, '--foreground': foreground })?.['--muted-foreground'] ?? '';
    const color = quiet('#ffffff', '#666666');
    expect(contrast(color, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(color).not.toBe('#666666');
    expect(quiet('#ffffff', '#767676')).toBe('#767676');
  });

  it('needs both a background and a text colour', () => {
    expect(completeColors({ '--background': '#000000' })).toBeUndefined();
    expect(completeColors({ '--foreground': '#ffffff' })).toBeUndefined();
  });
});

describe('themeProblem', () => {
  it('accepts the built-in starting points and a readable theme', () => {
    expect(themeProblem(midnight)).toBeUndefined();
    expect(themeProblem(builtInColors.light)).toBeUndefined();
    expect(themeProblem(builtInColors.dark)).toBeUndefined();
  });

  it('accepts themes shipped with Orca', () => {
    // GitHub Light Default and VS Code Dark Modern, from stablyai/orca (MIT).
    const github = {
      '--background': '#ffffff',
      '--card': '#f6f8fa',
      '--primary': '#1f883d',
      '--primary-foreground': '#ffffff',
      '--secondary': '#ebecf0',
      '--muted-foreground': '#656d76',
      '--foreground': '#1f2328',
    };
    const vscode = {
      '--background': '#1f1f1f',
      '--primary': '#0078d4',
      '--primary-foreground': '#ffffff',
      '--foreground': '#cccccc',
      '--muted-foreground': '#9d9d9d',
    };
    expect(themeProblem(github)).toBeUndefined();
    expect(themeProblem(vscode)).toBeUndefined();
  });

  it('names the pair that cannot be read, rounding its contrast down', () => {
    expect(themeProblem({ '--background': '#ffffff', '--foreground': '#777777' })).toBe(
      'Text on the background is too faint: contrast 4.4, needs 4.5',
    );
    const pairs = [
      ['--muted-foreground', 'Secondary text on the background'],
      ['--card-foreground', 'Text on cards'],
      ['--popover-foreground', 'Text on menus'],
      ['--primary-foreground', 'Text on main buttons'],
      ['--secondary-foreground', 'Text on quiet fills'],
      ['--accent-foreground', 'Text on picked rows'],
    ] as const;
    for (const [token, words] of pairs) {
      const surface = token === '--primary-foreground' ? '#e8e0ff' : '#1b1430';
      expect(themeProblem({ ...midnight, [token]: surface })).toMatch(new RegExp(`^${words} is too faint`));
    }
    expect(themeProblem({})).toBe('A theme needs a background and a text colour');
  });
});

describe('theme contract', () => {
  it('takes known colours in hex that can be read', () => {
    expect(ThemeColors.parse(midnight)).toEqual(midnight);
    expect(ThemeColors.safeParse({ ...midnight, '--nope': '#ffffff' }).success).toBe(false);
    expect(ThemeColors.safeParse({ ...midnight, '--card': 'red' }).success).toBe(false);
    expect(ThemeColors.safeParse({ '--background': '#000000' }).success).toBe(false);
  });

  it('needs a name, trimmed, of at most 60 characters', () => {
    const theme = { title: ' Midnight ', base: 'dark', tokens: midnight };
    expect(CreateThemeRequest.parse(theme)).toEqual({ ...theme, title: 'Midnight' });
    expect(CreateThemeRequest.safeParse({ ...theme, title: ' ' }).error?.issues[0]?.message).toBe(
      'Give the theme a name',
    );
    expect(CreateThemeRequest.safeParse({ ...theme, title: 'a'.repeat(60) }).success).toBe(true);
    expect(CreateThemeRequest.safeParse({ ...theme, title: 'a'.repeat(61) }).success).toBe(false);
    expect(UpdateThemeRequest.parse(theme)).toEqual({ title: 'Midnight', tokens: midnight });
  });
});
