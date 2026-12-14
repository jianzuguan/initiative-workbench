import type { SessionStatus } from '@iw/shared';
import styles from './StatusDot.module.css';
import { cssVar, statusColor } from './tokens.ts';

export function StatusDot({ status }: { status: SessionStatus }) {
  return (
    <span
      className={styles.dot}
      style={{ background: cssVar('color', statusColor[status]) }}
      title={status.replaceAll('_', ' ')}
    />
  );
}
