import type { ReactNode } from 'react';

/** The large buttons that fill an empty main panel, side by side and centred. */
export function StartChoices({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset
      aria-label={label}
      className="m-0 flex min-w-0 flex-1 flex-wrap items-center justify-center gap-4 border-0 p-6"
    >
      {children}
    </fieldset>
  );
}

type Props = {
  icon: ReactNode;
  label: string;
  /** One line under the label on what starting it does. */
  description?: string;
  disabled?: boolean;
  onClick(): void;
};

/** A large button for one way to start, e.g. a chat or a terminal: a big icon over a label. */
export function StartChoice({ icon, label, description, disabled, onClick }: Props) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex h-40 w-56 cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border bg-card p-4 text-card-foreground shadow-xs transition-colors outline-none hover:border-primary hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
    >
      <span className="flex text-primary">{icon}</span>
      <span className="text-base font-semibold">{label}</span>
      {description && <span className="text-center text-xs text-muted-foreground">{description}</span>}
    </button>
  );
}
