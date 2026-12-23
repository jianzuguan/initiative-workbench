import { type ReactNode, useId } from 'react';

/** Several related settings in the Settings dialog, under one label and hint. */
export function SettingGroup({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1.5 border-t pt-3">
      <h3 id={id} className="m-0 text-sm font-medium">
        {label}
      </h3>
      {hint && <p className="m-0 text-xs break-words text-muted-foreground">{hint}</p>}
      {children}
    </section>
  );
}
