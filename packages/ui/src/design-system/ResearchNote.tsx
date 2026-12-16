import { Search } from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

type Props = {
  /** The research session's title; click to open it. */
  title: string;
  state: 'working' | 'answered' | 'stopped';
  /** Its answer once a turn finishes. */
  answer: string | null;
  onOpen(): void;
};

/** What a side session found out about an inbox item, shown on its card (or that it is still looking). */
export function ResearchNote({ title, state, answer, onOpen }: Props) {
  return (
    <div
      className="flex flex-col gap-1 rounded-md border border-border bg-background px-2 py-1.5"
      data-testid="research"
    >
      <button
        type="button"
        onClick={onOpen}
        className="flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-left text-xs text-muted-foreground hover:text-foreground hover:underline"
        title={`Open ${title}`}
      >
        <Search size={12} />
        {state === 'working' ? 'Researching…' : state === 'stopped' ? 'Research stopped without an answer' : 'Research'}
      </button>
      {answer !== null && (
        <div className="max-h-40 overflow-auto text-xs leading-relaxed text-foreground [&>:first-child]:mt-0 [&>:last-child]:mb-0 [&_p]:my-1 [&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-4 [&_code]:font-mono">
          <Markdown remarkPlugins={[remarkGfm]}>{answer}</Markdown>
        </div>
      )}
    </div>
  );
}
