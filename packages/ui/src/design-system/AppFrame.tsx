import type { ReactNode } from 'react';

/** Full-window column: a slim status bar on top, the workbench below. */
export function AppFrame({ status, children }: { status: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-screen flex-col">
      {status}
      {children}
    </div>
  );
}
