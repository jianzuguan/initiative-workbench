import type { ReactNode } from 'react';
import styles from './AppFrame.module.css';

/** Full-window column: a slim status bar on top, the workbench below. */
export function AppFrame({ status, children }: { status: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.frame}>
      {status}
      {children}
    </div>
  );
}
