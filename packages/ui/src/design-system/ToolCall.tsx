import styles from './ToolCall.module.css';

type Props = { name: string; input: string; result?: string; isError?: boolean };

/** A tool call inside the working-out: name and compact input, with its result underneath. */
export function ToolCall({ name, input, result, isError = false }: Props) {
  return (
    <div className={styles.tool}>
      <div>
        <span className={styles.name}>{name}</span> <span>{input}</span>
      </div>
      {result === undefined ? (
        <div className={styles.pending}>running…</div>
      ) : (
        <div className={isError ? styles.error : styles.result}>→ {result}</div>
      )}
    </div>
  );
}
