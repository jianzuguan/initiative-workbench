import type { SessionStatus } from '@iw/shared';

/**
 * Design tokens: the only place colours, spacing, radii and type sizes are defined.
 * `applyTokens()` exposes them as CSS variables (e.g. `--color-surface`, `--space-2`),
 * which every component stylesheet uses. The catalogue renders this object directly.
 */
export const tokens = {
  color: {
    background: '#16181d',
    surface: '#1d2027',
    surfaceRaised: '#2a2f3a',
    selected: '#2a3245',
    border: '#2c313c',
    text: '#e6e8ee',
    textMuted: '#8a93a6',
    accent: '#6ea8fe',
    warning: '#f0b35e',
    success: '#7bd88f',
    danger: '#ff6b6b',
    finalBackground: '#1f2a3a',
    finalBorder: '#3d5a80',
  },
  space: { 1: '2px', 2: '4px', 3: '6px', 4: '8px', 5: '10px' },
  radius: { small: '4px', medium: '6px', round: '50%' },
  font: {
    body: 'system-ui, sans-serif',
    mono: 'ui-monospace, monospace',
    sizeSmall: '12px',
    sizeBody: '14px',
    sizeLabel: '13px',
  },
} as const;

/** Which colour token each session status uses. */
export const statusColor: Record<SessionStatus, keyof typeof tokens.color> = {
  idle: 'textMuted',
  working: 'accent',
  needs_input: 'warning',
  ready_for_review: 'success',
  done: 'textMuted',
  failed: 'danger',
  stopped: 'textMuted',
};

const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** CSS variable name for a token, e.g. cssVar('color', 'textMuted') → 'var(--color-text-muted)'. */
export function cssVar(group: keyof typeof tokens, name: string): string {
  return `var(--${group}-${kebab(name)})`;
}

export function applyTokens(root: HTMLElement = document.documentElement): void {
  for (const [group, values] of Object.entries(tokens)) {
    for (const [name, value] of Object.entries(values)) root.style.setProperty(`--${group}-${kebab(name)}`, value);
  }
}
