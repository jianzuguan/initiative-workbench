import type { ReactNode } from 'react';

/** Full-window column: a slim bar on top (status on the left, actions on the right), the workbench below. */
export function AppFrame({
  status,
  actions,
  children,
}: {
  status: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex h-screen flex-col">
      <div className="flex items-center">
        <div className="flex-1">{status}</div>
        {actions && <div className="flex items-center gap-1 px-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}
