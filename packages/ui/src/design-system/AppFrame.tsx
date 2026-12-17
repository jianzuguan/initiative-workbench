import type { ReactNode } from 'react';

/**
 * Full-window column: a slim bar on top (status on the left, actions on the right), an optional
 * banner under it (such as the Claude sign-in strip), the workbench below.
 */
export function AppFrame({
  status,
  actions,
  banner,
  children,
}: {
  status: ReactNode;
  actions?: ReactNode;
  banner?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex h-screen flex-col">
      <div className="flex items-center">
        <div className="flex-1">{status}</div>
        {actions && <div className="flex items-center gap-1 px-2">{actions}</div>}
      </div>
      {banner}
      {children}
    </div>
  );
}
