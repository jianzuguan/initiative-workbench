import { ToggleGroup } from 'radix-ui';
import type { ReactNode } from 'react';

type Option<T extends string> = { value: T; label: string; icon?: ReactNode };

type Props<T extends string> = {
  /** What is being switched, for screen readers ("Chat or terminal"). */
  label: string;
  value: T;
  options: Option<NoInfer<T>>[];
  onChange(value: NoInfer<T>): void;
  disabled?: boolean;
  /** Why it is disabled, shown on hover. */
  title?: string;
  /** Why the last switch failed, shown beside it. */
  error?: string;
};

/**
 * Two or three ways to show the same thing, side by side in a title bar (like Orca's
 * chat/terminal switch). The chosen one looks raised; arrow keys move between them.
 */
export function ViewSwitch<T extends string>({ label, value, options, onChange, disabled, title, error }: Props<T>) {
  return (
    <span className="inline-flex items-center gap-2">
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
      <ToggleGroup.Root
        type="single"
        aria-label={label}
        title={title}
        value={value}
        disabled={disabled}
        // Clicking the chosen one again would clear it: a view is always chosen, so that is ignored.
        onValueChange={(next) => {
          if (next) onChange(next as T);
        }}
        className="inline-flex items-center gap-0.5 rounded-md border bg-muted p-0.5"
      >
        {options.map((option) => (
          <ToggleGroup.Item
            key={option.value}
            value={option.value}
            className="inline-flex h-6 items-center gap-1 rounded-sm px-2 text-xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-xs"
          >
            {option.icon}
            {option.label}
          </ToggleGroup.Item>
        ))}
      </ToggleGroup.Root>
    </span>
  );
}
