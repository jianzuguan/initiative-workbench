import type { ReactNode } from 'react';
import styles from './Message.module.css';

export type MessageKind = 'user' | 'assistant' | 'tool' | 'notice';

/** One line of a conversation transcript. */
export function Message({ kind, children }: { kind: MessageKind; children: ReactNode }) {
  return <div className={[styles.message, styles[kind]].join(' ')}>{children}</div>;
}

export function Transcript({ children }: { children: ReactNode }) {
  return <div className={styles.transcript}>{children}</div>;
}
