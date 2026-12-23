import type { ReactNode } from 'react';

type Props = {
  title: string;
  /** What it is for ("Dark"), after the name. */
  detail: string;
  /** A few of its colours, drawn as a strip. */
  colors: string[];
  actions?: ReactNode;
};

/** One theme in Settings: a strip of its colours, its name, and actions. */
export function ThemeRow({ title, detail, colors, actions }: Props) {
  return (
    <div className="flex items-center gap-2 rounded-md border px-2 py-1.5" data-testid="theme-row">
      <span className="flex h-5 shrink-0 overflow-hidden rounded border" aria-hidden>
        {colors.map((color, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed strip; two of its colours can be equal.
          <span key={i} className="w-4" style={{ background: color }} />
        ))}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm">
        {title} <span className="text-xs text-muted-foreground">{detail}</span>
      </span>
      {actions}
    </div>
  );
}
