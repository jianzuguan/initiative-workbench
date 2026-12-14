import styles from './ConnectionStatus.module.css';

export function ConnectionStatus({ connected }: { connected: boolean }) {
  return (
    <div className={[styles.status, connected ? '' : styles.offline].join(' ')} data-testid="connection">
      {connected ? 'Connected' : 'Reconnecting…'}
    </div>
  );
}
