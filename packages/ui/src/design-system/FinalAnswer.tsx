import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import styles from './FinalAnswer.module.css';

/** The answer to a turn, highlighted and rendered as Markdown. */
export function FinalAnswer({ markdown }: { markdown: string }) {
  return (
    <article className={styles.card} data-testid="final-answer">
      <Markdown remarkPlugins={[remarkGfm]}>{markdown}</Markdown>
    </article>
  );
}
