import './theme.css';
import type { ReactNode } from 'react';

/**
 * Wraps the app and the catalogue. Importing it loads theme.css (Tailwind + shadcn/ui's
 * neutral palette); the wrapper gives the page its background and type.
 */
export function ThemeRoot({ children }: { children: ReactNode }) {
  return (
    <div className="bg-background font-sans text-sm text-foreground" data-testid="theme-root">
      {children}
    </div>
  );
}
