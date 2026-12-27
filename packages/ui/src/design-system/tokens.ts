import type { SessionStatus } from '@iw/shared';

/**
 * Design tokens. Values live in theme.css (shadcn/ui's neutral palette, light and dark) as CSS variables,
 * and Tailwind turns them into classes (bg-card, text-muted-foreground, …). This object lists them
 * so the catalogue can render every swatch; change a colour in theme.css, not here.
 */
export const tokens = {
  color: {
    background: 'var(--background)',
    foreground: 'var(--foreground)',
    card: 'var(--card)',
    primary: 'var(--primary)',
    secondary: 'var(--secondary)',
    muted: 'var(--muted)',
    mutedForeground: 'var(--muted-foreground)',
    accent: 'var(--accent)',
    destructive: 'var(--destructive)',
    border: 'var(--border)',
    input: 'var(--input)',
    ring: 'var(--ring)',
    statusWorking: 'var(--status-working)',
    statusAttention: 'var(--status-attention)',
    statusSuccess: 'var(--status-success)',
    statusFailed: 'var(--status-failed)',
    indent1: 'var(--indent-1)',
    indent2: 'var(--indent-2)',
    indent3: 'var(--indent-3)',
    indent4: 'var(--indent-4)',
    indent5: 'var(--indent-5)',
    indent6: 'var(--indent-6)',
  },
  radius: {
    sm: 'calc(var(--radius) - 4px)',
    md: 'calc(var(--radius) - 2px)',
    lg: 'var(--radius)',
    xl: 'calc(var(--radius) + 4px)',
  },
} as const;

/** Which status colour each session status uses. */
export const statusTone = {
  idle: 'muted',
  working: 'working',
  needs_input: 'attention',
  ready_for_review: 'success',
  done: 'muted',
  failed: 'failed',
  stopped: 'muted',
} as const satisfies Record<SessionStatus, string>;
