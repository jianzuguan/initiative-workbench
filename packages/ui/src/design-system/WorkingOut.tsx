import { type ReactNode, useState } from 'react';
import styles from './WorkingOut.module.css';

type Props = { summary: string; running?: boolean; defaultOpen?: boolean; children: ReactNode };

/**
 * Everything between a prompt and its answer, folded into one dimmed row.
 * Click (or Enter/Space) to expand. Shows a pulsing dot while the turn is running.
 */
export function WorkingOut({ summary, running = false, defaultOpen = false, children }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={styles.workingOut} data-testid="working-out">
      <button type="button" className={styles.summary} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={styles.chevron} aria-hidden>
          {open ? '▾' : '▸'}
        </span>
        {running && <span className={styles.pulse} aria-hidden />}
        {summary}
      </button>
      {open && <div className={styles.items}>{children}</div>}
    </div>
  );
}
