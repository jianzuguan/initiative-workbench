import type { ReactNode } from 'react';
import styles from './Panel.module.css';

type Props = {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
  testId?: string;
  /** Lay children out in a padded row instead of a column (e.g. the composer). */
  row?: boolean;
};

/** A full-height surface with an optional title bar. Every workbench panel is one of these. */
export function Panel({ title, actions, children, testId, row = false }: Props) {
  return (
    <section className={[styles.panel, row ? styles.row : ''].join(' ')} data-testid={testId}>
      {title !== undefined && (
        <header className={styles.header}>
          <h2 className={styles.title}>{title}</h2>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}
