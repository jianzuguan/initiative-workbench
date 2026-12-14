import type { ReactNode } from 'react';
import styles from './ListItem.module.css';

type Props = { selected?: boolean; onClick(): void; children: ReactNode };

/** A selectable row in a list or tree. */
export function ListItem({ selected = false, onClick, children }: Props) {
  return (
    <button type="button" className={[styles.item, selected ? styles.selected : ''].join(' ')} onClick={onClick}>
      {children}
    </button>
  );
}

export function List({ children }: { children: ReactNode }) {
  return <div className={styles.list}>{children}</div>;
}
