import { type ReactNode, useId } from 'react';

type Props = {
  label: string;
  /** One line under the label: what the setting does, or its default. */
  hint?: ReactNode;
  /** The control, given the id the label points to. */
  children(id: string): ReactNode;
  /** Buttons after the control, such as Save. */
  actions?: ReactNode;
  /** A problem with what was typed, shown under the control. */
  error?: string;
};

/** One setting in the Settings dialog: a label, a hint, the control with its buttons, and any problem. */
export function SettingField({ label, hint, children, actions, error }: Props) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5" data-testid="setting">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {hint && <p className="m-0 text-xs text-muted-foreground">{hint}</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="min-w-48 flex-1">{children(id)}</div>
        {actions}
      </div>
      {error && (
        <p className="m-0 text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
